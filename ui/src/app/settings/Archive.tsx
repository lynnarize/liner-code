/*
  Settings › About and upkeep › Archive, a page of its own inside that place (the approved board, 2026-12-11): the sessions you put away, to find one, look inside it and bring it
  back. Its own head (the title, its line, a find field and the project menu), filter chips by how each ended, then two
  cards side by side: the list, grouped by when each was archived, and a preview of the one picked. A row's box ticks it
  for acting on many (a dark bar at the list's foot); hovering a row trades its age for Bring back. ↑ ↓ move the pick, Space
  ticks it, Enter opens it. The reading of it all is settings/archive-list.ts, so plain Node tests it. Below 640px the
  preview goes under the list.
*/
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import type { Item, Thread } from "@contracts";
import { splitModel } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { DeleteSession } from "../DeleteSession";
import { rpc, useEngine } from "../engine";
import { I, ModelMark } from "../icons";
import { agentOf, ago, markOf, modelLabel, plural } from "../model";
import { SideMark } from "../SideList";
import { ConfirmDialog, Empty } from "../system";
import { Pop, Row, Sep, usePresence } from "../ui";
import { useGlide } from "../glide";
import * as os from "../os";
import { archivedAt, archivedOf, countsOf, deleteManyAsk, ENDING_WORDS, endingOf, ENDINGS, FILTER_WORDS, foundOf, groupsOf, keepPick, previewOf, stamp, stepPick, type Ending } from "./archive-list";
import "./archive.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
/** The mark each ending draws, the sidebar's own (icons.tsx StateMark). */
const MARK: Record<Ending, "done" | "problem" | "limit" | "stopped"> = { finished: "done", problem: "problem", limit: "limit", stopped: "stopped" };
const TONE: Record<Ending, string | undefined> = { finished: undefined, problem: "danger", limit: "warn", stopped: undefined };
/** How long the selection's bar takes to go (archive.css .lc-ar-bar). */
const BAR_OUT_MS = 120;
/** The timelines read for the preview, by session: an archived session doesn't change, so one read stays good while Settings is open. */
const read = new Map<string, Item[]>();

export function ArchivePlace({ heading, onOpen }: { heading: RefObject<HTMLHeadingElement | null>; onOpen?: (threadId: string) => void }) {
  const threads = useEngine((x) => x.threads);
  const projects = useEngine((x) => x.projects);
  const agents = useEngine((x) => x.agents);
  const providers = useEngine((x) => x.providers);
  const all = useMemo(() => archivedOf(threads), [threads]);
  const [query, setQuery] = useState("");
  const [project, setProject] = useState<string | undefined>();
  const [ending, setEnding] = useState<Ending | "all">("all");
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [picked, setPicked] = useState<string | null>(null);
  const [items, setItems] = useState<{ id: string; items: Item[] } | null>(null);
  // Delete's ask: one session in DeleteSession's own dialog, or the ticked ones in one ask.
  const [deleting, setDeleting] = useState<Thread | null>(null);
  const [deletingMany, setDeletingMany] = useState<Thread[] | null>(null);
  // The sessions the engine found the typed words said in (sessions.search, archived ones alone), for the words typed.
  const [said, setSaid] = useState<{ query: string; ids: ReadonlySet<string> }>({ query: "", ids: new Set() });
  const list = useRef<HTMLDivElement>(null);
  const now = Date.now();

  const projectName = (t: Thread) => projects.find((p) => p.id === t.projectId)?.name ?? "No project";
  const refOf = (t: Thread) => t.model ?? agentOf(t.agent, agents, providers).model;
  const found = foundOf(all, { query, project, projectName, said: said.query === query.trim() ? said.ids : undefined });
  const counts = countsOf(found);
  const shown = ending === "all" ? found : found.filter((t) => endingOf(t) === ending);
  const groups = groupsOf(shown, now);
  const ids = groups.flatMap((g) => g.rows.map((t) => t.id));
  // What the bar acts on: ticked rows that are shown. One hidden by the find field or a filter stays ticked for when it shows
  // again, but Bring back and Delete never reach a session the person can't see.
  const tickedShown = all.filter((t) => ticked.has(t.id) && ids.includes(t.id));
  // Let go of (the ticks cleared, or what they were on brought back or deleted), the bar fades with the count it had.
  const bar = usePresence(tickedShown.length > 0, BAR_OUT_MS);
  const lastTicked = useRef(0);
  if (tickedShown.length) lastTicked.current = tickedShown.length;
  // A session that leaves fades where it stood and the rest closes up, so you see which one went. Another filter, project or search is another list.
  const view = `${ending}|${project ?? ""}|${query}|${said.query}`;
  useGlide(() => list.current, () => ({ pick: "[data-id], [data-head]", key: (el) => (el.dataset.id ? `row:${el.dataset.id}` : `head:${el.dataset.head}`), view, scroller: list.current, went: {} }), [ids.join(), view]);
  const pick = all.find((t) => t.id === picked);

  // Words said are looked for in each project that has archived sessions (or the one picked), once typing pauses.
  const asked = query.trim();
  const where = [...new Set(all.map((t) => t.projectId))].filter((id) => !project || id === project).join(",");
  useEffect(() => {
    if (!/[\p{L}\p{N}_.-]{3,}/u.test(asked) || !where) return setSaid({ query: asked, ids: new Set() });
    let live = true;
    const wait = setTimeout(() => {
      void Promise.all(where.split(",").map((projectId) => rpc("sessions.search", { projectId, query: asked, archived: true }).catch(() => [])))
        .then((hits) => live && setSaid({ query: asked, ids: new Set(hits.flat().map((h) => h.threadId)) }));
    }, 220);
    return () => ((live = false), clearTimeout(wait));
  }, [asked, where]);

  // The pick stays while its row is shown; when it goes (brought back, deleted, found out) the row in its place takes it.
  const wasAt = useRef(0);
  const nextPick = keepPick(ids, picked, wasAt.current);
  if (nextPick !== picked) setPicked(nextPick);
  if (picked && ids.includes(picked)) wasAt.current = ids.indexOf(picked);
  // Ticks of sessions no longer archived (brought back elsewhere, deleted) are let go.
  if ([...ticked].some((id) => !all.some((t) => t.id === id))) setTicked(new Set([...ticked].filter((id) => all.some((t) => t.id === id))));

  // The picked one's timeline, for the preview's changes, why and last words.
  useEffect(() => {
    if (!picked) return;
    const had = read.get(picked);
    if (had) return setItems({ id: picked, items: had });
    let live = true;
    void rpc("thread.items", { id: picked })
      .then((got) => (read.set(picked, got), live && setItems({ id: picked, items: got })))
      .catch(() => live && setItems({ id: picked, items: [] }));
    return () => void (live = false);
  }, [picked]);

  const tick = (id: string) => setTicked((was) => {
    const next = new Set(was);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const bringBack = (list: Thread[]) => {
    if (!list.length) return;
    setTicked(new Set());
    void Promise.all(list.map((t) => rpc("thread.update", { id: t.id, archived: false })))
      .then(() => toast(list.length === 1 ? `Brought ${list[0].title || "the session"} back` : `Brought ${plural(list.length, "session")} back`, { description: "Out of Archive, back in the list." }))
      .catch(fail);
  };
  const deleteMany = (list: Thread[]) => {
    setDeletingMany(null);
    setTicked(new Set());
    void Promise.allSettled(list.map((t) => rpc("thread.remove", { id: t.id }))).then((done) => {
      const gone = done.filter((d) => d.status === "fulfilled").length;
      const kept = done.flatMap((d) => (d.status === "fulfilled" && d.value?.kept ? [d.value.kept] : []));
      const failed = done.find((d): d is PromiseRejectedResult => d.status === "rejected");
      if (gone) toast(`Deleted ${plural(gone, "session")}`, kept.length ? { description: `${kept.length === 1 ? "A worktree with changes is kept" : `${kept.length} worktrees with changes are kept`}: ${kept.join(", ")}` } : undefined);
      if (failed) fail(failed.reason);
    });
  };
  const askDelete = (list: Thread[]) => (list.length === 1 ? setDeleting(list[0]) : list.length > 1 ? setDeletingMany(list) : undefined);

  // ↑ ↓ move the pick, Space ticks it, Enter opens it; Escape lets go of the ticks before it closes Settings.
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button") && e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const to = stepPick(ids, picked, e.key === "ArrowDown" ? 1 : -1);
      setPicked(to);
      if (to) list.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(to)}"]`)?.focus();
    } else if (e.key === " " && picked) {
      e.preventDefault();
      tick(picked);
    } else if (e.key === "Enter" && picked && onOpen) {
      e.preventDefault();
      onOpen(picked);
    } else if (e.key === "Escape" && ticked.size) {
      e.preventDefault();
      setTicked(new Set());
    }
  };

  const head = (
    <div className="lc-ar-what">
      <h1 ref={heading} tabIndex={-1}>
        Archive
      </h1>
      <p>Sessions you put away. Find one, look inside it, bring it back.</p>
    </div>
  );
  if (!all.length)
    return (
      <div className="lc-ar" data-empty>
        <header className="lc-st-head lc-ar-head">{head}</header>
        <Empty icon={<I.box size={16} />} title="Nothing archived" line={`Archive a session from its row's ··· or the command menu (${os.mod}K) to put it away without deleting it.`} />
      </div>
    );

  const where1 = projects.filter((p) => all.some((t) => t.projectId === p.id));
  const noProject = all.some((t) => !projects.some((p) => p.id === t.projectId));
  const p = pick && previewOf(pick, items?.id === pick.id ? items.items : undefined, now);
  const pRef = pick && refOf(pick);
  const pTool = pRef ? providers.find((x) => x.id === splitModel(pRef).provider)?.label : undefined;

  return (
    <div className="lc-ar">
      <header className="lc-st-head lc-ar-head">
        {head}
        <label className="lc-ar-find">
          <I.search size={14} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && query && (e.preventDefault(), setQuery(""))}
            placeholder="Find by title, project or words said"
            aria-label="Find in Archive"
          />
        </label>
        <Pop label="Which project" menu align="end" width={240} triggerClass="lc-ar-proj" trigger={<>{project ? (projects.find((x) => x.id === project)?.name ?? "No project") : "All projects"}<I.chevD size={12} /></>}>
          {(close) => (
            <>
              <Row title="All projects" on={!project} onPick={() => (close(), setProject(undefined))} />
              <Sep />
              {where1.map((x) => (
                <Row key={x.id} title={x.name} on={project === x.id} onPick={() => (close(), setProject(x.id))} />
              ))}
              {/* Sessions of a project since removed have no project to pick; All projects still lists them. */}
              {noProject && !where1.length && <Row title="No project" disabled />}
            </>
          )}
        </Pop>
      </header>

      <div className="lc-ar-chips" role="group" aria-label="Show">
        {(["all", ...ENDINGS] as const).map((e) => (
          <button key={e} type="button" className="lc-ar-chip l-focus" aria-pressed={ending === e} onClick={() => setEnding(e)}>
            {e !== "all" && <i className="lc-ar-dot" data-e={e} aria-hidden />}
            {FILTER_WORDS[e]}
            <small>{counts[e]}</small>
          </button>
        ))}
        <span className="lc-grow" />
        <button type="button" className="lc-ar-chip lc-ar-all l-focus" disabled={!ids.length && !ticked.size} onClick={() => setTicked(ticked.size ? new Set() : new Set(ids))}>
          {ticked.size ? "Clear selection" : "Select all shown"}
        </button>
      </div>

      <div className="lc-ar-two">
        <div className="lc-ar-card lc-ar-listcard" data-ticking={ticked.size > 0 || undefined}>
          <div ref={list} className="lc-ar-list" role="listbox" aria-label="Archived sessions" aria-multiselectable onKeyDown={onKey}>
            {groups.map((g) => (
              <div key={g.name} role="group" aria-label={g.name}>
                <div className="lc-ar-when" data-head={g.name} aria-hidden>
                  {g.name}
                </div>
                {g.rows.map((t) => {
                  const e = endingOf(t);
                  const ref = refOf(t);
                  const on = ticked.has(t.id);
                  return (
                    <div
                      key={t.id}
                      data-id={t.id}
                      className="lc-ar-row l-focus"
                      role="option"
                      aria-selected={on}
                      tabIndex={t.id === picked ? 0 : -1}
                      onClick={() => setPicked(t.id)}
                      onDoubleClick={() => onOpen?.(t.id)}
                    >
                      {/* A box for the pointer alone: the row says it is ticked (aria-selected), and Space ticks the one picked. */}
                      <span className="lc-ar-cb" data-on={on || undefined} aria-hidden onClick={(ev) => (ev.stopPropagation(), tick(t.id))}>
                        <I.check size={10} />
                      </span>
                      <SideMark state={MARK[e]} />
                      <span className="lc-ar-words">
                        <span className="lc-ar-t">{t.title || "New session"}</span>
                        <span className="lc-ar-sub" data-tone={TONE[e]}>
                          {projectName(t)}
                          {e !== "finished" && ` · ${ENDING_WORDS[e]}`}
                        </span>
                      </span>
                      <span className="lc-ar-age" title={stamp(archivedAt(t), now)}>
                        {ago(archivedAt(t), now)}
                      </span>
                      <button type="button" className="lc-btn lc-ar-back" data-kind="outline" data-size="sm" aria-hidden tabIndex={-1} onClick={(ev) => (ev.stopPropagation(), bringBack([t]))}>
                        Bring back
                      </button>
                      <span className="lc-ar-model" title={ref ? modelLabel(ref, providers) : undefined}>
                        {ref && <ModelMark kind={markOf(ref)} size={14} />}
                      </span>
                    </div>
                  );
                })}
              </div>
            ))}
            {!groups.length && <p className="lc-ar-none">Nothing in Archive matches that.</p>}
          </div>
          {bar.mounted && (
            <div className="lc-ar-bar" role="toolbar" aria-label="Selected sessions" data-closing={bar.closing || undefined} inert={bar.closing} onTransitionEnd={bar.onEnd}>
              <span>{lastTicked.current} selected</span>
              <span className="lc-grow" />
              <button type="button" className="lc-btn lc-ar-bar-back" onClick={() => bringBack(tickedShown)}>
                Bring back
              </button>
              <button type="button" className="lc-btn lc-ar-bar-del" onClick={() => askDelete(tickedShown)}>
                Delete…
              </button>
              <button type="button" className="lc-btn lc-ar-bar-x" aria-label="Clear the selection" onClick={() => setTicked(new Set())}>
                <I.close size={16} />
              </button>
            </div>
          )}
        </div>

        <div className="lc-ar-card lc-ar-peek" aria-live="polite">
          {pick && p ? (
            <>
              <div className="lc-ar-from">
                <I.folder size={13} />
                <span>{projectName(pick)}</span>
                {pTool && pRef && (
                  <>
                    <span aria-hidden>·</span>
                    {/* The tool and its model, once when they share a name (the Demo's). */}
                    <span>{pTool === modelLabel(pRef, providers) ? pTool : `${pTool} · ${modelLabel(pRef, providers)}`}</span>
                  </>
                )}
              </div>
              <h2>{pick.title || "New session"}</h2>
              <div className="lc-ar-end" data-e={endingOf(pick)}>
                <b>{p.head}</b>
                <span>{p.why}</span>
              </div>
              <dl className="lc-ar-facts">
                <div>
                  <dt>Started</dt>
                  <dd>{stamp(pick.createdAt, now)}</dd>
                </div>
                <div>
                  <dt>Archived</dt>
                  <dd>{stamp(archivedAt(pick), now)}</dd>
                </div>
                <div>
                  <dt>Turns · tokens</dt>
                  <dd>{p.turns}</dd>
                </div>
                <div>
                  <dt>Changes</dt>
                  <dd>{p.changes}</dd>
                </div>
              </dl>
              <div className="lc-ar-lastlabel">Last from the agent</div>
              <p className="lc-ar-last" data-wait={!p.last || undefined}>{p.last || "Reading…"}</p>
              <span className="lc-grow" />
              <div className="lc-ar-acts">
                <button type="button" className="lc-btn" data-kind="primary" onClick={() => bringBack([pick])}>
                  <I.undo size={14} />
                  Bring back
                </button>
                {onOpen && (
                  <button type="button" className="lc-btn" data-kind="outline" onClick={() => onOpen(pick.id)}>
                    Open to read
                  </button>
                )}
                <span className="lc-grow" />
                <button type="button" className="lc-btn lc-ar-del" data-kind="ghost" onClick={() => setDeleting(pick)}>
                  <I.trash size={14} />
                  Delete…
                </button>
              </div>
            </>
          ) : (
            <p className="lc-ar-pickone">Pick a session to look inside it.</p>
          )}
        </div>
      </div>
      <p className="lc-ar-foot">Hover a row for Bring back, tick rows to act on many. Nothing here is deleted by itself.</p>

      {/* Deleting can't be undone, so it asks: one session in the dialog the command menu's Delete opens, many in one ask. */}
      {deleting && <DeleteSession thread={deleting} onClose={() => setDeleting(null)} onGone={() => setTicked((was) => new Set([...was].filter((id) => id !== deleting.id)))} />}
      {deletingMany && <ConfirmDialog {...deleteManyAsk(deletingMany)} onClose={() => setDeletingMany(null)} onConfirm={() => deleteMany(deletingMany)} />}
    </div>
  );
}
