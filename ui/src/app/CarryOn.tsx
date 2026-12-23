/*
  Carry on: work that's already yours to pick up and isn't in Liner Code's list. The work not committed in the project
  you were last in (none offered when that isn't a code project: never another project's), and the sessions in Claude
  Code and Codex in your projects not brought in yet, newest first (sessions.recent, one read of both tools for every
  project). Sessions that wait on you are in the list's own groups already, so they aren't here.
  It shows in two places, from one list (useCarry): the sessions as an import banner at the foot of Home, which opens a
  pop-up to bring them in (HomeImport), and the whole list as a panel beside the sidebar, from its Folders menu, Sessions
  while grouped by status (CarryOn). A switch in Settings ("Show Carry on on Home", Settings.carryOn, on unless turned
  off) takes both away, and with them every read behind them: neither is mounted while it is off.
*/
import { useEffect, useId, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import type { RecentSession } from "@contracts";
import { carryOnOn } from "@contracts";
import { Checkbox } from "@liner/components/checkbox/checkbox";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "./engine";
import { I, ModelMark, type MarkKind } from "./icons";
import { ago, codeProjects, plural, since } from "./model";
import { MOTION } from "./motion";
import { Pop, usePresence } from "./ui";
import { Chip, Dialog, type Done } from "./system";

/**
  What Carry on found last, kept while the app is open: within a minute nothing is asked again. The
  sessions go by your code projects, the work not committed by project. A project whose sessions
  change what they've left uncommitted (a turn ends, a commit goes in) has its count marked old, so
  the next look asks Git again; the old count stands until it answers. The reads out are kept here
  too, so Home's cards and the sidebar's panel, both up at once, ask once between them.
*/
let recentFound: { at: number; key: string; theirs: RecentSession[] } | null = null;
let recentPending: { key: string; p: Promise<RecentSession[]> } | null = null;
type Changed = { at: number; n: number; added: number; removed: number; branch?: string };
const changedFound = new Map<string, Changed>();
// The sessions on their way in, by tool and id, for Home's cards and the sidebar's panel together.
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
    // A second press while it is still coming in (a double click on Home's card, which stays until it lands) sends nothing.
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
  // Those brought in from the import's pop-up, so its longer list lets them go as well.
  const [brought, setBrought] = useState<ReadonlySet<string>>(() => new Set());
  /**
    The import's pop-up brings several in one after another: each brought in leaves Carry on. One opens; more land in the
    sidebar, with a toast to say so. True when every one came in.
  */
  const bringAll = async (xs: RecentSession[]) => {
    const ids: string[] = [];
    const got = new Set<string>();
    let failed = 0;
    for (const x of xs) {
      const key = `${x.tool}:${x.id}`;
      if (bringing.has(key)) continue;
      bringing.add(key);
      try {
        ids.push((await rpc("sessions.import", { projectId: x.projectId, tool: x.tool, id: x.id })).id);
        got.add(key);
      } catch (e) {
        failed++;
        toast.error((e as Error).message);
      } finally {
        bringing.delete(key);
      }
    }
    if (got.size) {
      const left = (list: RecentSession[]) => list.filter((y) => !got.has(`${y.tool}:${y.id}`));
      if (recentFound) recentFound = { ...recentFound, theirs: left(recentFound.theirs) };
      setFound((f) => f && left(f));
      setBrought((b) => new Set([...b, ...got]));
    }
    if (ids.length === 1 && !failed) onOpen(ids[0]);
    else if (ids.length) toast.success(`Brought in ${plural(ids.length, "session")}`, { description: "They're in the sidebar." });
    return !failed;
  };
  const carry = canCarry && project ? (changed?.n ?? 0) : 0;
  const theirs = found ? found.slice(0, RECENT_MAX - (carry ? 1 : 0)) : [];
  const nameOf = (id: string) => projects.find((p) => p.id === id)?.name ?? "a project";
  // Known once the sessions are; until then, or with nothing to carry on, it counts none.
  const count = found ? theirs.length + (carry ? 1 : 0) : 0;
  return { project, carry, changed, theirs, count, nameOf, bring, bringAll, brought, again: () => setAsked((a) => a + 1) };
}
type Carry = ReturnType<typeof useCarry>;

/** The words that ask an agent to finish the work not committed in a project. */
const carryAsk = (files: string) => `Carry on the work that isn't committed here (${files}): read what changed, then finish it.`;

/**
  The whole list, by where the work is: what isn't committed first, then each tool's sessions, newest first in each. A row
  is in the list's order (SideRow's parts, as a menu item): the source's mark in the mark column, the title and the time
  since it last moved at its end, and under it the tool and the project. What pressing it does is in its tooltip. It has
  no state to mark and no facts to give: it isn't a session here yet.
*/
function CarryList({ c, now, intro, close, onCarryOn }: { c: Carry; now: number; intro: string; close: () => void; onCarryOn?: (projectId: string, text: string) => void }) {
  const { project, carry, theirs, count, nameOf, bring } = c;
  const files = plural(carry, "file");
  const sources = [...new Set(theirs.map((x) => x.tool))].sort((a, b) => toolOrder(a) - toolOrder(b));
  const line = (key: string, mark: ReactNode, title: string, where: string, at: number | undefined, tip: string, onPick: () => void) => (
    <button key={key} type="button" role="menuitem" className="lc-carry-row l-focus" title={tip} onClick={onPick}>
      <span className="lc-carry-mk">{mark}</span>
      <b>{title}</b>
      {at !== undefined && <span className="lc-carry-ago">{ago(at, now)}</span>}
      <span className="lc-carry-s">{where}</span>
    </button>
  );
  return (
    <>
      {/* Its title is the panel's label already; the line under it is its description (aria-describedby). */}
      <div className="lc-carry-h">
        <b aria-hidden>Carry on</b>
        <span id={intro}>Work you can pick up here: changes not committed, and sessions in your other agent tools.</span>
      </div>
      {/* The row the keyboard was on went with the rest: it lands here, so Escape and Tab still start from the panel. */}
      {!count && (
        <p className="lc-carry-none" tabIndex={-1} ref={(el) => void (el && (!document.activeElement || document.activeElement === document.body) && el.focus({ preventScroll: true }))}>
          Nothing to carry on right now
        </p>
      )}
      {carry > 0 && project && (
        <div className="lc-carry-g" role="group" aria-label="Not committed">
          <div className="lc-carry-gh" aria-hidden>
            <span>Not committed</span>
            <span>1</span>
          </div>
          {line("carry", <I.changes size={14} />, "Continue uncommitted work", `${project.name} · ${files}`, undefined, `${files} not committed in ${project.name}`, () => {
            close();
            onCarryOn?.(project.id, carryAsk(files));
          })}
        </div>
      )}
      {sources.map((tool) => {
        const { name, mark } = toolOf(tool);
        const xs = theirs.filter((x) => x.tool === tool);
        return (
          <div key={tool} className="lc-carry-g" role="group" aria-label={`From ${name}`}>
            <div className="lc-carry-gh" aria-hidden>
              <span>From {name}</span>
              <span>{xs.length}</span>
            </div>
            {xs.map((x) =>
              line(`${x.tool}:${x.id}`, <ModelMark kind={mark} size={14} />, x.title, `${name} · ${nameOf(x.projectId)}`, x.at, `Bring it in from ${name} · ${nameOf(x.projectId)} · ${agoLong(x.at, now)}`, () => {
                close();
                bring(x);
              }),
            )}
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
        width={276}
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
  return <div className="lc-carry">{children}</div>;
}

/** The time, once a minute, for the ages in the import's list. */
function useMinute() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

/** Liner Code's mark, the slanted ribbon (site/public/brand/logo-mono.svg), in one ink with its second stroke lighter. */
function Ribbon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="currentColor" aria-hidden>
      <g transform="translate(32 32) skewX(-22) translate(-32 -32)">
        <path d="M17.6 12H22.9A2.6 2.6 0 0 1 25.5 14.6V40A1.5 1.5 0 0 0 27 41.5H46.4A2.6 2.6 0 0 1 49 44.1V49.4A2.6 2.6 0 0 1 46.4 52H18A3 3 0 0 1 15 49V14.6A2.6 2.6 0 0 1 17.6 12Z" />
        <rect x="30.5" y="12" width="10.5" height="40" rx="2.6" fillOpacity="0.52" />
      </g>
    </svg>
  );
}

/**
  Where the sessions come from and where they go: the tools' marks in one tile (one mark alone; several overlap as small
  rounds, three at most and the count of the rest), a dotted line, and Liner Code's mark in the other.
*/
function ImportPair({ tools, size }: { tools: string[]; size: "sm" | "lg" }) {
  const mark = size === "sm" ? 14 : 20;
  const shown = tools.slice(0, 3);
  return (
    <span className="lc-imp-pair" data-size={size} aria-hidden>
      <span className="lc-imp-tile" data-many={tools.length > 1 || undefined}>
        {tools.length > 1
          ? shown.map((t) => (
              <span key={t} className="lc-imp-round">
                <ModelMark kind={toolOf(t).mark} size={mark - 2} />
              </span>
            ))
          : shown.map((t) => <ModelMark key={t} kind={toolOf(t).mark} size={mark} />)}
        {tools.length > 3 && <span className="lc-imp-round lc-imp-more">+{tools.length - 3}</span>}
      </span>
      <span className="lc-imp-dots" />
      <span className="lc-imp-tile">
        <Ribbon size={mark + 2} />
      </span>
    </span>
  );
}

/** What the banner says, by how many tools have sessions: one or two by name, more as "other tools". */
const offerOf = (tools: string[]) => {
  const names = tools.map((t) => toolOf(t).name);
  if (names.length === 1) return `Import your ${names[0]} sessions`;
  if (names.length === 2) return `Import your ${names[0]} and ${names[1]} sessions`;
  return "Import your sessions from other tools";
};
const toolsIn = (xs: RecentSession[]): string[] => [...new Set(xs.map((x) => x.tool))].sort((a, b) => toolOrder(a) - toolOrder(b));

/**
  Closing the banner keeps which sessions it offered: it comes back only once a session it hasn't offered turns up in
  one of your agent tools. Not by time, as a session still going on in Claude Code moves on every turn and would bring it
  straight back. Kept on this computer, as it's only about what Home offers.
*/
const SHUT = "lc.import.shut";
const SHUT_MAX = 200;
const shutOnes = (): ReadonlySet<string> => {
  try {
    const xs: unknown = JSON.parse(localStorage.getItem(SHUT) ?? "[]");
    return new Set(Array.isArray(xs) ? xs.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
};

/** Sessions the import's list holds at most from each tool: the engine reads no more than this many in one go. */
const IMPORT_MAX = 50;

/**
  Carry on on Home (the owner's ruling of 2026-12-03, after another app's import offer): no cards under the box, one
  quiet banner at the foot of Home while an agent tool (Claude Code, Codex, OpenCode, Hermes) has sessions not brought in
  yet: the tools' marks, a dotted line, Liner Code's mark, what it offers, and a close at its end. Pressing it opens the import as a
  pop-up (ImportDialog). Closed, it stays away until a newer session turns up. The work not committed stays in the
  sidebar's Carry on panel, where it always was.
*/
export function HomeImport({ projectId, onOpen }: { projectId?: string; onOpen: (id: string) => void }) {
  const c = useCarry(undefined, false, onOpen);
  const [shut, setShut] = useState(shutOnes);
  const [open, setOpen] = useState(false);
  const keyOf = (x: RecentSession) => `${x.tool}:${x.id}`;
  const fresh_ = c.theirs.filter((x) => !shut.has(keyOf(x)));
  // Closed, or everything in it brought in: the banner fades from its place.
  const life = usePresence(fresh_.length > 0, MOTION.menuOut);
  // The pop-up stays while it is open, even once everything in it has been brought in.
  if (!life.mounted && !open) return null;
  const tools = toolsIn(c.theirs);
  const close = () => {
    const ones = [...new Set([...c.theirs.map(keyOf), ...shut])].slice(0, SHUT_MAX);
    try {
      localStorage.setItem(SHUT, JSON.stringify(ones));
    } catch {}
    setShut(new Set(ones));
  };
  return (
    <>
      {life.mounted && (
        <section className="lc-imp" aria-label="Import sessions" data-closing={life.closing || undefined} inert={life.closing || undefined} onTransitionEnd={life.onEnd}>
          <button type="button" className="lc-imp-open l-focus" onClick={() => setOpen(true)}>
            <ImportPair tools={tools} size="sm" />
            <span className="lc-imp-words">
              <b>{offerOf(tools)}</b>
              <span>Bring them into Liner Code and carry on where you left off</span>
            </span>
          </button>
          <button type="button" className="lc-imp-x l-focus" aria-label="Not now" title="Not now: it comes back when there's a newer session" onClick={close}>
            <I.close size={16} />
          </button>
        </section>
      )}
      {open && <ImportDialog c={c} here={projectId} picked={fresh_} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
  The import's pop-up, for any number of tools, on the one dialog (system.tsx Dialog, board 5): "Import sessions" and one
  line at its top left, then (only when more than one tool has sessions) a row of chips to show one tool's sessions or
  all of them; the tools' marks are on the chips, so no picture leads it. Under them, one quiet list, newest first, up to
  fifty from each tool (read when it opens, so a busy tool doesn't crowd the others out). A row is a box to tick, the
  title and its age; the tool's mark shows only where tools are mixed, and the project only when it isn't the one open
  on Home. The first row ticks what's shown. The ones the banner offered come ticked. The foot says how many are ticked
  and brings them in from its right end, after Cancel: one opens, several land in the sidebar.
*/
function ImportDialog({ c, here, picked, onClose }: { c: Carry; here?: string; picked: RecentSession[]; onClose: () => void }) {
  const now = useMinute();
  const keyOf = (x: RecentSession) => `${x.tool}:${x.id}`;
  const [list, setList] = useState<RecentSession[] | null>(null);
  const [ticked, setTicked] = useState(() => new Set(picked.map(keyOf)));
  const [only, setOnly] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    rpc("sessions.recent", { limit: IMPORT_MAX, each: true }).then(
      (xs) => live && setList(xs),
      (e: Error) => live && (toast.error(e.message), setList([])),
    );
    return () => {
      live = false;
    };
  }, []);
  // Until the whole list is read, the sessions the banner had stand in for it.
  const rows = (list ?? c.theirs).filter((x) => !c.brought.has(keyOf(x)));
  const from = toolsIn(rows.length ? rows : c.theirs);
  // A chip whose tool has nothing left shows all again.
  const tool = from.includes(only) ? only : "";
  const shown = tool ? rows.filter((x) => x.tool === tool) : rows;
  const on = rows.filter((x) => ticked.has(keyOf(x)));
  const onHere = shown.filter((x) => ticked.has(keyOf(x)));
  const mixed = !tool && from.length > 1;
  // Three tools or more, a chip is the tool's mark and its count, its name in the tooltip, so the row stays one line.
  const named = from.length <= 2;
  const tick = (ks: string[], yes: boolean) =>
    setTicked((t) => {
      const n = new Set(t);
      for (const k of ks) yes ? n.add(k) : n.delete(k);
      return n;
    });
  const go = async (done: Done) => {
    setBusy(true);
    const all = await c.bringAll(on);
    setBusy(false);
    if (all) done();
  };
  const chip = (id: string, icon: ReactNode, label: ReactNode, n: number, name?: string) => (
    <Chip key={id || "all"} icon={icon} count={n} on={tool === id} aria-pressed={tool === id} aria-label={name && `${name}, ${n}`} title={name} onClick={() => setOnly(id)}>
      {label}
    </Chip>
  );
  return (
    <Dialog
      onClose={onClose}
      locked={busy}
      width={480}
      className="lc-imp-dlg"
      title="Import sessions"
      description="Bring sessions in from your other agent tools, then send a follow-up to carry on with the conversation so far."
      summary={on.length ? `${on.length} selected` : list ? plural(shown.length, "session") : ""}
      primary={{ label: busy ? "Bringing in…" : on.length ? `Bring in ${plural(on.length, "session")}` : "Bring in", disabled: !on.length || busy, onClick: (done) => void go(done) }}
    >
      {from.length > 1 && (
        <div className="lc-imp-chips" role="group" aria-label="Show sessions from">
          {chip("", undefined, "All", rows.length)}
          {from.map((t) => chip(t, <ModelMark kind={toolOf(t).mark} size={14} />, named && toolOf(t).name, rows.filter((x) => x.tool === t).length, toolOf(t).name))}
        </div>
      )}
      <div className="lc-imp-box">
        <Checkbox
          className="lc-imp-row lc-imp-all"
          checked={shown.length > 0 && onHere.length === shown.length ? true : onHere.length ? "mixed" : false}
          disabled={!shown.length || busy}
          onCheckedChange={(yes) => tick(shown.map(keyOf), yes)}
          label={
            <>
              <span className="lc-imp-t">Select all</span>
            </>
          }
        />
        <div className="lc-imp-list">
          {!shown.length && list && <p className="lc-imp-none">Nothing left to bring in</p>}
          {shown.map((x) => {
            const k = keyOf(x);
            return (
              <Checkbox
                key={k}
                className="lc-imp-row"
                checked={ticked.has(k)}
                disabled={busy}
                onCheckedChange={(yes) => tick([k], yes)}
                label={
                  <>
                    {mixed && <ModelMark kind={toolOf(x.tool).mark} size={14} />}
                    <span className="lc-imp-t">
                      <b>{x.title}</b>
                      {x.projectId !== here && <span>{c.nameOf(x.projectId)}</span>}
                    </span>
                    <span className="lc-imp-n">{ago(x.at, now)}</span>
                  </>
                }
              />
            );
          })}
        </div>
      </div>
    </Dialog>
  );
}
