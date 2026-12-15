/*
  The Wall: every session at once, as a board of three columns, Needs you, Working and Finished, by By status's own test
  (statusKind), so the Wall and the sidebar never disagree. A session is on it while it works, waits on you, or has
  finished and isn't settled yet. Each card is only as tall as what it says: its title and the time since it last did
  something, its project and its model's mark, then by its column what it asks with the buttons that answer it, its
  live line with its plan's count and bar, or the lead of its answer with the files it changed, Review and Settle. What
  one press settles is done on the card (allow it or say no, pick an answer, approve a plan, try again, settle it);
  anything longer opens the session. Cards draw text only, no live pictures, so a wall of them costs about what one
  session does. At the top one pill filters the board to one project (wall-board.ts holds the board's rules).
  Inside a column the order is the Wall's (wallOrder): unread answers ahead, newest first; while the pointer is over the
  board the cards don't move at all, so a card that changes doesn't slide out from under a click.
  While it's up: 1 to 9 open the card with that number, counted down the columns left to right; ↑ ↓ pick within a
  column and ← → the nearest card in the next; Enter opens the one picked, typing writes to it, and Esc goes back to
  where you were. The pick is a session, not a place: it stays with its card as cards change column, so words you're
  writing never change session.
*/
import { memo, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as PressEvent } from "react";
import { type FileChange, type Item, type Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { addToDraft, SendBox } from "./Composer";
import { getState, loadItems, rpc, useEngine, useItems } from "./engine";
import { I, MARK_WORD, ModelMark, StateMark } from "./icons";
import { agentOf, ago, clock, isModelAgent, markOf, mergeFiles, modelLabel, onTheWall, plural, providerLabel, sumLines, threadModel, wallShown } from "./model";
import { markLabelOf, markStateOf, needsReview, reviewHeld, seenAsk, statusKind, wallKind, type WallKind } from "./session-state";
import { LiveLine } from "./Timeline";
import { pairOf } from "./Crew";
import { ProjectTile } from "./SideCards";
import { Lines, Pop, Row, ShowSidebar } from "./ui";
import { ChipFace, Empty, PageHead } from "./system";
import { aloneQuestion, answersHere, asksOf, lastTurnOf, PLAN_YES, waitingOn } from "./card-live";
import { keepDock, keptDock } from "./Surfaces";
import { openTab } from "./dock";
import * as os from "./os";
import { textRead, wordWrite } from "./kept";
import { settingsOver } from "./menu-keys";
import { keyPressTooSoon } from "./ask-text";
import { isCommandAsk, NO_WORD, yesWord } from "./ask-words";
import { columnIds, COLUMNS, filesWords, leadOf, offersReview, stepLine, wallColumns, wallFilter, wallPick, wallProject, wallProjects, wallStep } from "./wall-board.ts";
import "./wall.css";


type Ask = Extract<Item, { kind: "approval" }>;
type Asked = Extract<Item, { kind: "question" }>;
type Plan = Extract<Item, { kind: "proposal" }>;
type Limit = Extract<Item, { kind: "limit" }>;
type Checkpoint = Extract<Item, { kind: "checkpoint" }>;
type Mark = Extract<Item, { kind: "turn" }>;

export type { WallKind };

export { wallKind, wallFilter };
const RANK: Record<WallKind, number> = { needs: 0, working: 1, done: 2 };

/** Sessions waiting for review (session-state.ts, where plain Node tests it). */
export { needsReview };

/** The sessions on the Wall, in its order: By status's three (statusKind), each newest first, unread answers ahead of read ones. */
export function wallOrder(threads: Thread[], now = Date.now()) {
  return threads.filter((t) => onTheWall(t, now)).sort((a, b) => RANK[statusKind(a, now)] - RANK[statusKind(b, now)] || Number(Boolean(b.unread)) - Number(Boolean(a.unread)) || b.createdAt - a.createdAt);
}

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
/** What Retry says to a session that stopped with a problem. */
const RETRY = "Try again from where you stopped.";

const firstLine = (s: string) => s.split("\n").map((l) => l.trim()).find(Boolean) ?? "";

/*
  What you've written to each card, while the app runs: a card's field comes and goes with the pick
  and with how its session stands, its words don't. Opening the session takes them to its composer,
  and so does a session that leaves the Wall with words waiting for it.
*/
const drafts = new Map<string, string>();
const toComposer = (id: string) => {
  const text = drafts.get(id);
  drafts.delete(id);
  if (text?.trim()) addToDraft(id, text);
  return Boolean(text?.trim());
};

/** Words with their `code` in mono, as the card sets them. */
const Words = ({ s }: { s: string }) => (
  <>
    {s.split(/`([^`]+)`/).map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))}
  </>
);

/** A session's last turn as a card shows it: what it waits on, how it ended, and what it changed. */
type Info = {
  ask?: Ask;
  question?: Asked;
  plan?: Plan;
  limit?: Limit;
  error?: string;
  lead?: string;
  changed: FileChange[];
  agent: string;
  model?: string;
};

/** A working or waiting card shows no lead, so its reply's words aren't read for one on every frame. */
function infoOf(t: Thread, items: Item[], lead: boolean): Info {
  const last = lastTurnOf(items);
  const mark = last.filter((x): x is Mark => x.kind === "turn").at(-1);
  const cps = last.filter((x): x is Checkpoint => x.kind === "checkpoint" && !x.reverted);
  const files = cps.length > 1 ? mergeFiles(cps.flatMap((c) => c.files)) : (cps[0]?.files ?? []);
  // What it asks is read as the sidebar's cards read it (card-live.ts), so a card here and a card there answer the same asks.
  const { ask, question, plan } = asksOf(last);
  const text = last.findLast((x): x is Extract<Item, { kind: "text" }> => x.kind === "text" && Boolean(x.text.trim()));
  return {
    ask,
    question,
    plan,
    limit: last.findLast((x): x is Limit => x.kind === "limit"),
    error: last.findLast((x): x is Extract<Item, { kind: "error" }> => x.kind === "error")?.message,
    lead: lead && text ? leadOf(text.text) : undefined,
    changed: files,
    agent: mark?.agent ?? t.turnBy ?? t.agent,
    model: mark?.model,
  };
}

/** The mark each column's head draws, the state mark of what it holds. */
const COLUMN_MARK = { needs: "needs", working: "working", done: "done" } as const;

type Props = { sidebar: boolean; onSidebar: () => void; onOpen: (id: string) => void; onBack: () => void; onNew: () => void };

export function Wall({ sidebar, onSidebar, onOpen, onBack, onNew }: Props) {
  const threads = useEngine((s) => s.threads);
  const projects = useEngine((s) => s.projects);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  // While the pointer is over the board the cards hold their places: one that finishes or starts to wait doesn't move
  // from under a click. They take their order when it leaves; a new one joins at the end of its column.
  const held = useRef<string[] | null>(null);
  const [holding, setHolding] = useState(false);
  const all = useMemo(() => {
    const order = wallOrder(threads, now);
    const was = holding ? held.current : null;
    if (!was) return order;
    const at = (id: string) => (was.includes(id) ? was.indexOf(id) : was.length);
    return [...order].sort((a, b) => at(a.id) - at(b.id));
  }, [threads, now, holding]);
  const hold = (on: boolean) => {
    held.current = on ? all.map((t) => t.id) : null;
    setHolding(on);
  };

  // The project filter, kept for the window through kept.ts, so a window whose storage throws still opens the Wall, on All projects.
  // All projects is kept as "*", since "" is the sessions in no project.
  const [chosen, setChosen] = useState<string | null>(() => {
    const kept = textRead(sessionStorage, "lc:wall-project", null);
    return kept === "*" ? null : kept;
  });
  const choices = useMemo(() => wallProjects(all, projects), [all, projects]);
  const project = wallProject(chosen, choices);
  const pickProject = (id: string | null) => {
    setChosen(id);
    wordWrite(sessionStorage, "lc:wall-project", id ?? "*");
  };
  const shown = useMemo(() => wallFilter(all, project, projects), [all, project, projects]);
  const cols = useMemo(() => wallColumns(shown, now), [shown, now]);
  const lists = columnIds(cols);
  const ids = lists.flat();
  const key = ids.join(",");
  useEffect(() => void (wallShown.ids = key ? key.split(",") : []), [key]);

  // Each card reads its session's timeline: fetched once, then kept up by the event stream as an open session's is.
  const every = all.map((t) => t.id).join(",");
  useEffect(() => {
    const have = getState().items;
    for (const t of all) if (!have[t.id]) void loadItems(t.id).catch(() => {});
  }, [every]);

  /*
    The pick is a session's id (wall-board.ts wallPick). With none picked yet it's the first card, held by its id from
    then on; one hidden by the filter gives way to the first shown, and comes back with the filter. One that leaves the
    Wall hands the pick to the card that takes its place, unless you were writing to it: then nothing is picked until
    you pick, so what you type next goes to no one you didn't choose.
  */
  const [picked, setPicked] = useState<string | null>(() => wallShown.picked);
  const [adrift, setAdrift] = useState(false);
  // The pick is drawn only once a key is pressed on the Wall, as a focus ring is: coming in with the pointer, card 1
  // isn't ringed for nothing. A press of the pointer puts it away again (wall.css, data-keys).
  const [keys, setKeys] = useState(false);
  const lastAt = useRef(0);
  const onWall = (id: string) => all.some((t) => t.id === id);
  // Gone with words written to it: no pick from the render it goes, not a frame later.
  const lost = picked !== null && !onWall(picked) && Boolean(drafts.get(picked)?.trim());
  const pick = wallPick(ids, picked, { onWall: picked !== null && onWall(picked), lastAt: lastAt.current, adrift: adrift || lost });
  // The same function for every render, so a card redraws for its own session's changes only.
  const opener = useRef(onOpen);
  opener.current = onOpen;
  const open = useCallback((id: string) => {
    wallShown.picked = id;
    // Words started on its card go on in its composer.
    toComposer(id);
    opener.current(id);
  }, []);
  const choose = useCallback((id: string) => {
    wallShown.picked = id;
    setPicked(id);
    setAdrift(false);
  }, []);
  useEffect(() => {
    if (pick) lastAt.current = ids.indexOf(pick);
    if (pick && pick !== picked && !(picked && onWall(picked))) choose(pick);
  });
  // A session that leaves the Wall (settled, archived, snoozed from the sidebar) with words written to it takes them to its composer, and says so.
  useEffect(() => {
    if (!threads.length) return;
    for (const id of [...drafts.keys()]) {
      if (onWall(id) || !toComposer(id)) continue;
      if (id === picked) setAdrift(true);
      toast(`Kept what you wrote to ${threads.find((t) => t.id === id)?.title ?? "a session"}`, { description: "It left the Wall. Your words wait in its message box." });
    }
  }, [every]);

  // Each picked card's field, for typing into it from anywhere on the Wall.
  const fields = useRef(new Map<string, HTMLInputElement | HTMLTextAreaElement>());
  const field = useCallback((id: string, el: HTMLInputElement | HTMLTextAreaElement | null) => void (el ? fields.current.set(id, el) : fields.current.delete(id)), []);

  const live = useRef({ ids, pick, cols: lists, open, onBack });
  live.current = { ids, pick, cols: lists, open, onBack };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Settings open over the Wall has its keys: Esc closes it rather than leaving the Wall, and 1 to 9 and the arrows pick nothing under it.
      if (e.defaultPrevented || e.isComposing || document.querySelector("dialog[open]") || settingsOver(e.target, document)) return;
      const { ids, pick, cols, open, onBack } = live.current;
      const t = e.target instanceof HTMLElement ? e.target : null;
      if (t?.closest("input, textarea, select, [contenteditable='true'], [contenteditable=''], .xterm")) {
        // Esc in a card's field lets go of it first; a second goes back.
        if (e.key === "Escape" && t.closest(".lc-wall")) (e.preventDefault(), t.blur());
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // The pick's ring shows for keys the Wall itself takes: not for typing in a field (a card's, the terminal's), nor a shortcut.
      if (!/^(Escape|Shift|Meta|Control|Alt|CapsLock)$/.test(e.key)) setKeys(true);
      if (e.key === "Escape") return void (e.preventDefault(), onBack());
      if (/^[1-9]$/.test(e.key)) {
        const id = ids[Number(e.key) - 1];
        if (id) (e.preventDefault(), open(id));
        return;
      }
      if (/^Arrow(Up|Down|Left|Right)$/.test(e.key)) {
        if (!ids.length) return;
        e.preventDefault();
        // ← and → go to the card nearest on screen in the next column, by the middle of each card.
        const cardOf = (id: string) => document.querySelector<HTMLElement>(`.lc-wall [data-tile="${CSS.escape(id)}"]`);
        const centre = (id: string) => {
          const r = cardOf(id)?.getBoundingClientRect();
          return r ? r.top + r.height / 2 : undefined;
        };
        const next = wallStep(cols, pick, e.key, centre);
        if (!next) return;
        choose(next);
        cardOf(next)?.scrollIntoView({ block: "nearest" });
        return;
      }
      if (e.key === "Enter") {
        if (t?.closest("button, a, [role='button']") || !pick) return;
        e.preventDefault();
        return open(pick);
      }
      // A letter starts a message to the picked card: its field takes the key as it comes, and the pick
      // is held to that session from here. So does an input method's first key, Process or 229 (the
      // test an input method's keys are known by), and an accent's
      // (Dead): with the field focused now, what it composes lands there.
      if (((e.key.length === 1 && e.key !== " ") || e.key === "Process" || e.keyCode === 229 || e.key === "Dead") && pick) {
        const f = fields.current.get(pick);
        if (!f) return;
        choose(pick);
        f.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [choose, open]);

  const projectOf = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const empty = all.length === 0;
  const named = choices.find((p) => p.id === project)?.name;
  const numberOf = new Map(ids.map((id, i) => [id, i + 1]));

  return (
    <div className="lc-wall" data-keys={keys || undefined} onPointerDown={() => setKeys(false)}>
      {/* Its keys are in its title's tooltip, and Esc is the way back, as on every page with no Back of its own. */}
      <PageHead
        className="lc-wall-top"
        title={<span title="1 to 9 opens a card. Esc goes back to where you were">The Wall</span>}
        lead={!sidebar && <ShowSidebar onShow={onSidebar} />}
      >
        {!empty && (
          // One quiet pill for the one choice the board offers: which project it shows.
          <Pop menu align="end" label={`Show: ${named ?? "All projects"}. Change it`} width={240} triggerClass="lc-chip lc-wall-proj" trigger={<ChipFace caret>{named ?? "All projects"}</ChipFace>}>
            {(close) => (
              <>
                <Row title="All projects" on={project === null} onPick={() => (pickProject(null), close())} />
                {choices.map((p) => (
                  <Row key={p.id || "none"} title={p.name} icon={<ProjectTile id={p.id || undefined} name={p.name} />} on={project === p.id} onPick={() => (pickProject(p.id), close())} />
                ))}
              </>
            )}
          </Pop>
        )}
      </PageHead>
      {empty ? (
        // The one empty state (system.tsx Empty), centred on the page.
        <div className="lc-wall-empty">
          <Empty icon={<I.wall size={16} />} title="Nothing on the Wall yet" line="Sessions come here while they work, wait on you, or wait for you to settle them." action={{ label: "New chat", onClick: onNew }} />
        </div>
      ) : (
        <div className="lc-wall-board" onPointerEnter={(e) => e.pointerType === "mouse" && hold(true)} onPointerLeave={() => hold(false)}>
          {COLUMNS.map((c) => (
            <section key={c.kind} className="lc-wall-col" data-col={c.kind} aria-label={`${c.name}, ${cols[c.kind].length}`}>
              <h2 className="lc-wall-ch">
                <StateMark state={COLUMN_MARK[c.kind]} />
                <b>{c.name}</b>
                <span className="l-num">{cols[c.kind].length}</span>
              </h2>
              <div className="lc-wall-cards">
                {cols[c.kind].length ? (
                  cols[c.kind].map((t) => <Card key={t.id} t={t} col={c.kind} n={numberOf.get(t.id) ?? 0} picked={t.id === pick} now={now} project={projectOf.get(t.projectId)} onPick={choose} onOpen={open} field={field} />)
                ) : (
                  <p className="lc-wall-none">{c.none}</p>
                )}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

type CardProps = { t: Thread; col: WallKind; n: number; picked: boolean; now: number; project?: { id: string; name: string }; onPick: (id: string) => void; onOpen: (id: string) => void; field: (id: string, el: HTMLInputElement | HTMLTextAreaElement | null) => void };

const Card = memo(function Card({ t, col, n, picked, now, project, onPick, onOpen, field }: CardProps) {
  const items = useItems(t.id);
  const loaded = useEngine((s) => s.items[t.id] !== undefined);
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  // Its buttons still go by where the session stands of itself (wallKind), as the tiles' did; its column is By status's.
  const kind = wallKind(t);
  const info = useMemo(() => infoOf(t, items, col === "done"), [t, items, col]);
  const [busy, setBusy] = useState(false);
  const [draft, setDraftState] = useState(() => drafts.get(t.id) ?? "");
  // Its reply field, handed to the Wall while it shows, so typing anywhere on the Wall lands in the picked card's field.
  const box = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  const setDraft = (v: string) => {
    setDraftState(v);
    if (v) drafts.set(t.id, v);
    else drafts.delete(t.id);
  };
  const act = (run: () => Promise<unknown>) => {
    setBusy(true);
    void run()
      .catch(fail)
      .finally(() => setBusy(false));
  };

  const ref = info.model || threadModel(t, agents, providers);
  const model = ref ? modelLabel(ref, providers) : "";
  // A pair as one ("Opus 5.5 + Sol"); a model on its own by its tool and name; your agent by its name and model. Said in the model mark's tooltip.
  const pair = pairOf(t, agents, providers);
  const who = (pair ? [pair.name] : isModelAgent(info.agent) ? [ref && providerLabel(ref, providers), model] : [agentOf(info.agent, agents, providers).name, model])
    // A named agent on a model of the same name (Demo on Demo) says it once.
    .filter((x, i, all) => x && x !== all[i - 1])
    .join(" · ");
  const mark = markStateOf(t, { busy: kind === "working" });

  // What it waits on, said on the card with what one press can do about it.
  const { ask, question, plan } = waitingOn(t, info);
  // A session the Reviewer holds waits on its changes, not on an answer: it is a finished card, with Review.
  const waits = Boolean(ask || question || plan) || (t.status === "waiting" && !reviewHeld(t));
  // What it asks is amber until you have seen it, then grey (session-state.ts seenAsk), as the sidebar's words are.
  const seen = seenAsk(t);
  // Run it for a command, Allow for any other step, and Not this: the chat's and the sidebar cards' words (ask-words.ts).
  const shell = ask ? isCommandAsk(ask) : false;
  // A step that's high risk is read whole in the session, and so is an add-on's card: here they open it (card-live.ts, the sidebar's cards' gate too).
  const askHere = ask && answersHere(ask);
  const command = ask?.fields.find((f) => f.label === "Command" || f.label === "File")?.value;
  const first = question?.questions[0];
  // Only a question asked alone is answered here; several open the session, as a high-risk step does.
  const q = aloneQuestion(question);
  // When what it asks came into view: a key press on a button too soon after was meant for the ask before it (ask-text.ts keyPressTooSoon).
  const came = useRef({ id: "", at: 0 });
  const asking = ask?.id ?? question?.id ?? plan?.id;
  if (asking && came.current.id !== asking) came.current = { id: asking, at: Date.now() };
  const answer = (allow: boolean) => act(() => rpc("approval.answer", { threadId: t.id, itemId: ask!.id, allow }));
  const choose = (label: string) => act(() => rpc("question.answer", { threadId: t.id, itemId: question!.id, answers: { [q!.question]: label } }));
  // A plan as the plan docked on the box answers it with the box empty and its steps as proposed (card-live-logic.ts planCall): Edit steps is the session's.
  const decide = (approve: boolean) => act(() => rpc("proposal.answer", { threadId: t.id, itemId: plan!.id, approve }));

  const settle = () =>
    act(() =>
      rpc("thread.update", { id: t.id, done: true, unread: false }).then(() =>
        toast(`Settled ${t.title}`, { action: { label: "Undo", onClick: () => void rpc("thread.update", { id: t.id, done: false }).catch(fail) }, duration: 5000 }),
      ),
    );
  // Review opens the session with Changes, as "1 file to review" does elsewhere (App.tsx openSession with a tab).
  const review = () => {
    keepDock(t.id, openTab(keptDock(t.id), "changes"));
    onOpen(t.id);
  };
  const retry = () => act(() => rpc("thread.send", { id: t.id, text: RETRY }));
  const fallback = t.status === "limited" ? info.limit?.fallback : undefined;

  // Writing to it: an answer to what it asks (a no with your reason, your own words for its question), else a message.
  const placeholder = askHere ? "Or tell it what to do instead" : q ? "Or answer in your own words" : t.status === "running" ? "Steer it, or ask something" : "Write to it";
  const send = () => {
    const text = draft.trim();
    if (!text || busy) return;
    const go = askHere
      ? () => rpc("approval.answer", { threadId: t.id, itemId: ask!.id, allow: false, reason: text })
      : q && question
        ? () => rpc("question.answer", { threadId: t.id, itemId: question.id, answers: { [q.question]: text } })
        : () => rpc("thread.send", { id: t.id, text, mode: t.status === "running" ? "steer" : undefined });
    act(() => go().then(() => setDraft("")));
  };

  const live = t.status === "running";
  const write = picked && (t.status === "running" || t.status === "waiting" || kind === "working");
  useEffect(() => {
    if (!write) return;
    field(t.id, box.current);
    return () => field(t.id, null);
  }, [write]);
  // Anywhere on the card does what its head does, except on its own controls and when you were selecting its words.
  const own = (e: PressEvent) => e.target instanceof Element && e.target.closest("button, a, input, textarea, select, label, [role='button']") !== null;
  const cardClick = (e: PressEvent) => {
    if (own(e) || String(window.getSelection() ?? "").trim()) return;
    picked ? onOpen(t.id) : onPick(t.id);
  };
  const steps = col === "working" ? stepLine(t) : null;
  const files = col === "done" ? filesWords(info.changed) : null;
  const lines = sumLines(info.changed);
  const name = project?.name ?? "No project";

  return (
    <article className="lc-wt" data-tile={t.id} data-kind={col} data-picked={picked || undefined} aria-label={`${t.title}, ${seen ? "waits for your answer" : (markLabelOf(t, mark) ?? MARK_WORD[mark]).toLowerCase()}`} onClick={cardClick} onDoubleClick={(e) => !own(e) && onOpen(t.id)}>
      <button
        type="button"
        className="lc-wt-head l-focus"
        aria-pressed={picked}
        title={picked ? `Open it${n <= 9 ? ` (${n} or Enter)` : " (Enter)"}` : `Pick it${n <= 9 ? `, or press ${n} to open it` : ""}`}
        onClick={() => (picked ? onOpen(t.id) : onPick(t.id))}
        onDoubleClick={() => onOpen(t.id)}
      >
        <span className="lc-wt-title">{t.title}</span>
        <span className="lc-wt-ago l-num">{ago(t.updatedAt, now)}</span>
        {/* The key that opens it, after the time, drawn only while the keyboard drives the Wall (wall.css, data-keys). */}
        {n >= 1 && n <= 9 && (
          <span className="lc-wt-n l-num" aria-hidden>
            {n}
          </span>
        )}
      </button>
      <div className="lc-wt-sub">
        <ProjectTile id={project?.id} name={name} />
        <span className="lc-wt-pj">{name}</span>
        {ref && (
          <span className="lc-wt-who" role="img" aria-label={who ? `On ${who}` : "Its model"} title={who}>
            <ModelMark kind={markOf(ref)} size={12} />
          </span>
        )}
      </div>

      {!loaded ? (
        <span className="lc-wt-wait l-shimmer">Reading its timeline</span>
      ) : (
        <>
          {t.status === "error" && (
            <>
              <p className="lc-wt-ask" data-tone="danger">
                {firstLine(info.error ?? "") || "It ran into a problem and stopped."}
              </p>
              <div className="lc-wt-acts">
                <button type="button" className="lc-btn" data-size="sm" disabled={busy} title={`Sends “${RETRY}”`} onClick={retry}>
                  <I.refresh size={14} />
                  Try again
                </button>
              </div>
            </>
          )}
          {t.status === "limited" && (
            <>
              <p className="lc-wt-ask">{firstLine(t.limit?.message ?? info.limit?.message ?? "") || "It reached its usage limit."}</p>
              <div className="lc-wt-acts">
                <span className="lc-wt-note">{t.limit?.until && t.limit.until > now ? `Opens again at ${clock(t.limit.until, now)}` : "Waits for its plan's window"}</span>
                {fallback && (
                  <button type="button" className="lc-btn" data-size="sm" disabled={busy} title="Another tool takes over, with the conversation so far" onClick={() => act(() => rpc("thread.carryOn", { id: t.id, model: fallback }))}>
                    Carry on with {modelLabel(fallback, providers)}
                  </button>
                )}
              </div>
            </>
          )}
          {ask && (
            <>
              <div className="lc-wt-ask" data-seen={seen || undefined}>
                <span className="lc-wt-lead">{shell ? "Wants to run" : "Asks before it goes on"}</span>
                {command ? <code className="lc-wt-cmd">{os.tilde(command)}</code> : <span className="lc-wt-what">{ask.title}</span>}
              </div>
              <div className="lc-wt-acts">
                {askHere ? (
                  <>
                    <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" disabled={busy} onClick={(e) => !keyPressTooSoon(e.detail, Date.now(), came.current.at) && answer(false)}>
                      {NO_WORD}
                    </button>
                    {/* The yes is the card's one main button, in the action colour. */}
                    <button type="button" className="lc-btn" data-kind="accent" data-size="sm" disabled={busy} onClick={(e) => !keyPressTooSoon(e.detail, Date.now(), came.current.at) && answer(true)}>
                      {yesWord(shell)}
                    </button>
                  </>
                ) : (
                  <button type="button" className="lc-btn" data-size="sm" onClick={() => onOpen(t.id)}>
                    Open to decide
                  </button>
                )}
              </div>
            </>
          )}
          {question && (
            <>
              <div className="lc-wt-ask" data-seen={seen || undefined}>
                {first ? <span className="lc-wt-q">{first.question}</span> : <span className="lc-wt-lead">Asks you something it didn't say</span>}
                {question.questions.length > 1 && <span className="lc-wt-more">{plural(question.questions.length, "question")}</span>}
              </div>
              <div className="lc-wt-acts">
                {q && q.options.length > 0 ? (
                  q.options.slice(0, 4).map((o) => (
                    <button key={o.label} type="button" className="lc-wt-chip l-focus" title={o.description} disabled={busy} onClick={(e) => !keyPressTooSoon(e.detail, Date.now(), came.current.at) && choose(o.label)}>
                      {o.label}
                    </button>
                  ))
                ) : (
                  !q && (
                    <button type="button" className="lc-btn" data-size="sm" onClick={() => onOpen(t.id)}>
                      Open to decide
                    </button>
                  )
                )}
              </div>
            </>
          )}
          {plan && (
            <>
              <div className="lc-wt-ask" data-seen={seen || undefined}>
                <span className="lc-wt-lead">Wrote a plan</span>
                <span className="lc-wt-what">{plan.title}</span>
              </div>
              {/* Read the plan opens it whole in the session; the pair answers it here in the docked plan's words: Not this as words alone, then Approve and start. */}
              <div className="lc-wt-acts">
                <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => onOpen(t.id)}>
                  Read the plan
                </button>
                <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" disabled={busy} onClick={(e) => !keyPressTooSoon(e.detail, Date.now(), came.current.at) && decide(false)}>
                  {NO_WORD}
                </button>
                <button type="button" className="lc-btn" data-kind="accent" data-size="sm" disabled={busy} onClick={(e) => !keyPressTooSoon(e.detail, Date.now(), came.current.at) && decide(true)}>
                  {PLAN_YES}
                </button>
              </div>
            </>
          )}
          {t.status === "waiting" && !reviewHeld(t) && !ask && !question && !plan && (
            <>
              <p className="lc-wt-ask" data-seen={seen || undefined}>
                {t.asking?.text ?? "It waits on you"}
              </p>
              <div className="lc-wt-acts">
                <button type="button" className="lc-btn" data-size="sm" onClick={() => onOpen(t.id)}>
                  Open to decide
                </button>
              </div>
            </>
          )}
          {/* The session's own live line (Timeline.tsx LiveLine): its moving mark and newest step; with a plan, its count at the right and a bar under it. */}
          {col === "working" && !waits && (
            <>
              {live ? (
                <LiveLine threadId={t.id} items={items} className="lc-wt-ll" end={steps && <span className="lc-wt-step l-num">{steps.text}</span>} />
              ) : (
                <div className="lc-wt-bg">
                  <StateMark state="working" />
                  <span className="lc-wt-bg-t">{`${plural(t.agentsAtWork ?? 0, "agent")} working in the background`}</span>
                  {steps && <span className="lc-wt-step l-num">{steps.text}</span>}
                </div>
              )}
              {steps && (
                <span className="lc-wt-bar" role="progressbar" aria-label={steps.text} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(steps.done * 100)}>
                  <i style={{ width: `${steps.done * 100}%` }} />
                </span>
              )}
            </>
          )}
          {col === "done" && !waits && t.status !== "error" && t.status !== "limited" && (
            <>
              {info.lead ? (
                <p className="lc-wt-lead-line">
                  <Words s={info.lead} />
                </p>
              ) : (
                !files && <p className="lc-wt-lead-line lc-quiet">It finished without a word.</p>
              )}
              <div className="lc-wt-acts" data-foot>
                {files && (
                  <span className="lc-wt-files" title={info.changed.map((f) => f.path).join("\n")}>
                    {files.text} <Lines added={lines.added} removed={lines.removed} />
                  </span>
                )}
                <span className="lc-grow" />
                {offersReview(t) && (
                  <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={review}>
                    Review
                  </button>
                )}
                <button type="button" className="lc-btn" data-size="sm" disabled={busy} title="Out of the way, under Settled, until it's busy again" onClick={settle}>
                  <I.check size={12} />
                  Settle
                </button>
              </div>
            </>
          )}
        </>
      )}

      {write && (
        // The reply is the box every place to write to an agent has (Composer.tsx SendBox): the field with its Send in it, Stop while it works.
        <SendBox
          className="lc-wt-field"
          field={box}
          value={draft}
          onChange={setDraft}
          onSend={send}
          placeholder={placeholder}
          label={`Write to ${t.title}`}
          disabled={busy}
          stop={live ? { onStop: () => act(() => rpc("thread.stop", { id: t.id })) } : undefined}
          // Esc lets go of the field first; a second goes back (the Wall's keys).
          onEscape={() => box.current?.blur()}
        />
      )}
    </article>
  );
});
