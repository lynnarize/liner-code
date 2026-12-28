/*
  Carry on: work that's already yours to pick up and isn't in Liner Code's list. The work not committed in the project
  you were last in (none offered when that isn't a code project: never another project's), and the sessions of your other
  agent tools in your projects, newest first (sessions.recent, one read of every tool for every project). Only of tools you have
  not brought in: those wait in the Imported row (Imported.tsx), which Home's offer fills (ImportCard.tsx). Sessions that wait on
  you are in the list's own groups already, so they aren't here.
  It is a panel beside the sidebar, from its Folders menu, Sessions while grouped by status (CarryOn). A switch in Settings
  (Settings.carryOn, on unless turned off) takes it away, and with it every read behind it: it isn't mounted while it is off.
*/
import { useEffect, useId, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import type { ImportSource, RecentSession } from "@contracts";
import { carryOnOn } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "./engine";
import { I, ModelMark, type MarkKind } from "./icons";
import { ago, codeProjects, plural, since } from "./model";
import { useImports } from "./imported-store";
import { PanelHead, Pop, PopTitle, Row, Sep } from "./ui";

/**
  What Carry on found last, kept while the app is open: within a minute nothing is asked again. The
  sessions go by your code projects, the work not committed by project. A project whose sessions
  change what they've left uncommitted (a turn ends, a commit goes in) has its count marked old, so
  the next look asks Git again; the old count stands until it answers. The reads out are kept here
  too, so two windows of the panel, both up at once, ask once between them.
*/
let recentFound: { at: number; key: string; theirs: RecentSession[] } | null = null;
let recentPending: { key: string; p: Promise<RecentSession[]> } | null = null;
type Changed = { at: number; n: number; added: number; removed: number; branch?: string };
const changedFound = new Map<string, Changed>();
// The sessions on their way in, by tool and id.
const bringing = new Set<string>();
const changedPending = new Map<string, Promise<Changed>>();
/** How long what Carry on found stands before it asks again. */
const RECENT_FOR = 60_000;
/** Rows Carry on holds at most. */
const RECENT_MAX = 6;
const fresh = (x: { at: number } | null | undefined) => Boolean(x && Date.now() - x.at < RECENT_FOR);
/** The tools Carry on knows by name, in the order their groups come; any other is named after its id and comes after them. */
const TOOLS: Record<string, { name: string; mark: MarkKind }> = { claude: { name: "Claude Code", mark: "claudecode" }, codex: { name: "Codex", mark: "codex" }, opencode: { name: "OpenCode", mark: "opencode" }, hermes: { name: "Hermes", mark: "hermes" } };
const toolOf = (tool: string) => TOOLS[tool] ?? { name: tool.charAt(0).toUpperCase() + tool.slice(1), mark: "other" as const };
const toolOrder = (tool: string) => (tool in TOOLS ? Object.keys(TOOLS).indexOf(tool) : 99);

/** "just now", "4 min ago", "2 hours ago", "yesterday". */
const agoLong = (at: number, now: number) => {
  const m = Math.floor((now - at) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : since(at, now);
};

/**
  The list Carry on builds, for one place that shows it. It needs its count before it's opened, so it asks once the app
  has been still a moment after it comes up, and again when `again` is called (its panel opens) or the window comes back
  to the front, when what it has is over a minute old (so a row hidden for want of anything, or after a failed read,
  comes back by itself). sessions.recent is a read of the tools' folders on the engine (each project's Claude Code folder
  listed, Codex's whole tree walked, the first 96 KB of the newest few dozen files read), so nothing asks it on a timer.
  Moving to another project asks only Git again, for that project, once a minute at most, or sooner after its sessions
  changed what's uncommitted.
*/
function useCarry(projectId: string | undefined, canCarry: boolean, onOpen: (id: string) => void) {
  const all = useEngine((s) => s.projects);
  const projects = useMemo(() => codeProjects(all), [all]);
  const project = projects.find((p) => p.id === projectId);
  // The sessions are asked again when your code projects change (and on opening or coming back, once a minute old).
  const key = projects.map((p) => p.id).sort().join();
  const gitHere = project?.git ? project.id : undefined;
  const gitRef = useRef(gitHere);
  gitRef.current = gitHere;
  const [found, setFound] = useState(() => (recentFound?.key === key ? recentFound.theirs : null));
  const [changed, setChanged] = useState<Changed | undefined>(() => (gitHere ? changedFound.get(gitHere) : undefined));
  // 0 until the app has been still a moment after it comes up (at once when it has asked before, as after Design); each opening of the panel, or return of the window, counts one more.
  const [asked, setAsked] = useState(() => (recentFound ? 1 : 0));
  // Bumped when this project's count was marked old, so Git is asked again.
  const [stale, setStale] = useState(0);
  const keyRef = useRef(key);
  keyRef.current = key;
  useEffect(() => {
    if (asked) return;
    const go = () => setAsked((a) => a || 1);
    let idle = 0;
    const t = window.setTimeout(() => (typeof requestIdleCallback === "function" ? (idle = requestIdleCallback(go, { timeout: 3000 })) : go()), 1200);
    return () => {
      window.clearTimeout(t);
      if (idle) cancelIdleCallback(idle);
    };
  }, []);
  // Back to the window (from a terminal, from Claude Code): what's over a minute old is asked again.
  useEffect(() => {
    const again = () => {
      if (document.visibilityState !== "visible" || recentPending) return;
      const git = gitRef.current;
      if (!fresh(recentFound) || (git && !fresh(changedFound.get(git)))) setAsked((a) => a + 1);
    };
    window.addEventListener("focus", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.removeEventListener("focus", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, []);
  // A turn ending or a commit going in changes what a session has left uncommitted (Thread.toReview): that project's count is old.
  const marks = useEngine((s) => s.threads.map((t) => `${t.projectId}\t${t.id}=${t.status === "running" ? "r" : (t.toReview ?? 0)}`).join("\n"));
  const seen = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    const by = new Map<string, string>();
    for (const m of marks.split("\n")) if (m) by.set(m.split("\t")[0], `${by.get(m.split("\t")[0]) ?? ""}${m}\n`);
    const was = seen.current;
    seen.current = by;
    if (!was) return;
    for (const [p, v] of by) {
      if (was.get(p) === v) continue;
      const had = changedFound.get(p);
      if (had) changedFound.set(p, { ...had, at: 0 });
      if (p === gitRef.current) setStale((n) => n + 1);
    }
  }, [marks]);
  useEffect(() => {
    if (!asked) return;
    if (recentFound?.key === key && fresh(recentFound)) return setFound(recentFound.theirs);
    let live = true;
    // A read already out for this list is waited on, not asked twice.
    let ask = recentPending?.key === key ? recentPending.p : null;
    if (!ask) {
      const p: Promise<RecentSession[]> = rpc("sessions.recent", { limit: RECENT_MAX }).then((theirs) => {
        // A late answer for a list that has since moved on is let go, not kept.
        if (keyRef.current === key) recentFound = { at: Date.now(), key, theirs };
        return theirs;
      });
      const out = { key, p };
      recentPending = out;
      const done = () => void (recentPending === out && (recentPending = null));
      p.then(done, done);
      ask = p;
    }
    ask.then(
      (theirs) => live && setFound(theirs),
      // Nothing kept: the next look asks again.
      () => live && setFound([]),
    );
    return () => {
      live = false;
    };
  }, [asked, key]);
  useEffect(() => {
    if (!gitHere) return setChanged(undefined);
    // What it found here last stands while it asks again.
    const had = changedFound.get(gitHere);
    setChanged(had);
    if (!asked || fresh(had)) return;
    let live = true;
    // A moment's wait, so running through sessions in several projects asks Git only where you stop.
    const t = window.setTimeout(() => {
      let p = changedPending.get(gitHere);
      if (!p) {
        p = rpc("git.status", { projectId: gitHere }).then((g) => {
          const c: Changed = { at: Date.now(), n: g.changes.length, added: g.changes.reduce((n, x) => n + (x.added || 0), 0), removed: g.changes.reduce((n, x) => n + (x.removed || 0), 0), branch: g.branch };
          changedFound.set(gitHere, c);
          return c;
        });
        changedPending.set(gitHere, p);
        const done = () => void changedPending.delete(gitHere);
        p.then(done, done);
      }
      p.then(
        (c) => live && setChanged(c),
        () => live && setChanged(undefined),
      );
    }, 400);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [asked, gitHere, stale]);
  const bring = (x: RecentSession) => {
    // A second press while it is still coming in sends nothing.
    const key = `${x.tool}:${x.id}`;
    if (bringing.has(key)) return;
    bringing.add(key);
    void rpc("sessions.import", { projectId: x.projectId, tool: x.tool, id: x.id })
      .then(
        (t) => {
          // Brought in, it's in the list now: Carry on lets it go.
          const left = (list: RecentSession[]) => list.filter((y) => !(y.tool === x.tool && y.id === x.id));
          if (recentFound) recentFound = { ...recentFound, theirs: left(recentFound.theirs) };
          setFound((f) => f && left(f));
          onOpen(t.id);
        },
        (e: Error) => toast.error(e.message),
      )
      .finally(() => bringing.delete(key));
  };
  const carry = canCarry && project ? (changed?.n ?? 0) : 0;
  // A tool that was brought in has its sessions in Imported, all of them, so none is offered here a second time.
  const brought = useImports().sources;
  const theirs = found ? found.filter((x) => !brought.includes(x.tool as ImportSource)).slice(0, RECENT_MAX - (carry ? 1 : 0)) : [];
  const nameOf = (id: string) => projects.find((p) => p.id === id)?.name ?? "a project";
  // Known once the sessions are; until then, or with nothing to carry on, it counts none.
  const count = found ? theirs.length + (carry ? 1 : 0) : 0;
  return { project, carry, changed, theirs, count, nameOf, bring, again: () => setAsked((a) => a + 1) };
}
type Carry = ReturnType<typeof useCarry>;

/** The words that ask an agent to finish the work not committed in a project. */
const carryAsk = (files: string) => `Carry on the work that isn't committed here (${files}): read what changed, then finish it.`;

/**
  The whole list, by where the work is: what isn't committed first, then each tool's sessions, newest first in each, as the menus' own
  rows under the group's name: the source's mark, the title and the time since it last moved at its end. What pressing one does, and
  the project it goes to, are in its tooltip. It has no state to mark and no facts to give: it isn't a session here yet.
*/
function CarryList({ c, now, intro, close, onCarryOn }: { c: Carry; now: number; intro: string; close: () => void; onCarryOn?: (projectId: string, text: string) => void }) {
  const { project, carry, theirs, count, nameOf, bring } = c;
  const files = plural(carry, "file");
  const sources = [...new Set(theirs.map((x) => x.tool))].sort((a, b) => toolOrder(a) - toolOrder(b));
  return (
    <>
      <PopTitle>Carry on</PopTitle>
      {/* What the panel is, read after its name (aria-describedby); the groups' names say it to the eye. */}
      <span id={intro} className="l-sr-only">
        Work you can pick up here: changes not committed, and sessions in your other agent tools.
      </span>
      {/* The row the keyboard was on went with the rest: it lands here, so Escape and Tab still start from the panel. */}
      {!count && (
        <p className="lc-pop-none" tabIndex={-1} ref={(el) => void (el && (!document.activeElement || document.activeElement === document.body) && el.focus({ preventScroll: true }))}>
          Nothing to carry on right now
        </p>
      )}
      {carry > 0 && project && (
        <div role="group" aria-label="Not committed">
          <PanelHead>Not committed</PanelHead>
          <Row title={project.name} icon={<I.changes size={16} />} end={files} note={`Continue the work not committed in ${project.name}`} onPick={() => (close(), onCarryOn?.(project.id, carryAsk(files)))} />
        </div>
      )}
      {sources.map((tool, n) => {
        const { name, mark } = toolOf(tool);
        return (
          <div key={tool} role="group" aria-label={`From ${name}`}>
            {(n > 0 || carry > 0) && <Sep />}
            <PanelHead>From {name}</PanelHead>
            {theirs
              .filter((x) => x.tool === tool)
              .map((x) => (
                <Row key={x.id} title={x.title} icon={<ModelMark kind={mark} size={16} />} end={x.at === undefined ? undefined : ago(x.at, now)} note={`Bring it in from ${name} · ${nameOf(x.projectId)} · ${agoLong(x.at, now)}`} onPick={() => (close(), bring(x))} />
              ))}
          </div>
        );
      })}
    </>
  );
}

/**
  Carry on beside the sidebar: one row in the Folders menu (Sessions while grouped by status) with the count at its end (`onCount` tells
  the sidebar the count): pressing it opens a panel beside the sidebar, by where the work is, so however much there is
  your sessions don't move. The panel hangs from a button kept out of sight at the heading's end (`opener` presses it),
  so it opens level with the heading. Pressing one there brings it in and opens it, or for the work not committed,
  writes the ask to finish it into Home's box. With nothing to carry on the heading's menu has no row; More's Carry on
  still opens the panel, which says so, and it stays until you close it.
*/
type CarryOnProps = { projectId?: string; now: number; onOpen: (id: string) => void; onCarryOn?: (projectId: string, text: string) => void; side: () => HTMLElement | null; onCount: (n: number) => void; opener: MutableRefObject<(() => void) | null> };
export function CarryOn(props: CarryOnProps) {
  // Turned off in Settings, nothing of it is mounted: no panel, and no read of the tools' folders or of Git behind it.
  const on = useEngine((s) => carryOnOn(s.settings));
  return on ? <CarryOnPanel {...props} /> : null;
}

function CarryOnPanel({ projectId, now, onOpen, onCarryOn, side, onCount, opener }: CarryOnProps) {
  const c = useCarry(projectId, Boolean(onCarryOn), onOpen);
  const intro = useId();
  // The panel is open: the row stays while it is, even with nothing left in it.
  const [showing, setShowing] = useState(false);
  const { count } = c;
  useEffect(() => onCount(count), [count]);
  // Turned off in Settings, it goes: the menus' rows count nothing and the panel has nothing to open from.
  useEffect(
    () => () => {
      onCount(0);
      opener.current = null;
    },
    [],
  );
  // The button the panel hangs from is out of sight: once the panel closes, the keyboard goes back to the menu it was opened from (the "Folders" menu button over the sidebar's list), rather than to it or to nowhere.
  const holder = useRef<HTMLSpanElement>(null);
  const back = useRef<HTMLElement | null>(null);
  opener.current = () => {
    back.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    holder.current?.querySelector<HTMLButtonElement>("button")?.click();
  };
  const wasOpen = useRef(false);
  useEffect(() => {
    if (showing) return void (wasOpen.current = true);
    const at = document.activeElement;
    if (wasOpen.current && (!at || at === document.body || holder.current?.contains(at))) (back.current?.isConnected ? back.current : side()?.querySelector<HTMLElement>(".lc-sb-vw"))?.focus({ preventScroll: true });
    wasOpen.current = false;
  }, [showing, count]);
  return (
    // Only an anchor for the panel: the menu's row is the way in, so assistive tech is not shown a second Carry on (focus never stays in it: the effect above moves it on).
    <span ref={holder} className="lc-sb-carry-at" aria-hidden>
      <Pop
        label={count ? `Carry on: ${count} to pick up here` : "Carry on"}
        describedBy={intro}
        menu
        side="right"
        within={side}
        triggerClass="lc-sb-carry"
        // Out of the Tab order: the menu's Carry on row is the way in.
        triggerAttrs={{ tabIndex: "-1" }}
        trigger="Carry on"
      >
        {(close) => (
          <CarryPanel
            onShow={() => {
              setShowing(true);
              c.again();
            }}
            onHide={() => setShowing(false)}
          >
            <CarryList c={c} now={now} intro={intro} close={close} onCarryOn={onCarryOn} />
          </CarryPanel>
        )}
      </Pop>
    </span>
  );
}

/** Carry on's panel: opening it is what asks again, when what Carry on has is over a minute old; while it's up, the row stays. */
function CarryPanel({ onShow, onHide, children }: { onShow: () => void; onHide: () => void; children: ReactNode }) {
  useEffect(() => {
    onShow();
    return onHide;
  }, []);
  return <>{children}</>;
}
