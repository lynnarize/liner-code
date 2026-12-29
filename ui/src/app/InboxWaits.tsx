/*
  The Inbox's rows (board SInbox): one card of what waits for you, and under it Earlier, what you have seen. A row is its mark (a
  bot's face, a session's state, a pull request's), what it asks in a title that opens it, a line on where it is, and its
  answers when one press can give them (inbox-list.ts rowAskOf): Allow once, a question's lettered answers, or Land for a bot's
  work. Every press sends the call the session's own button sends. A command that isn't short stands whole under the title,
  never cut, with why it asks; one too long for a row has no answer here, only Open.
  Nothing moves under the pointer: while it (or the keyboard) is on the list the rows keep their places, an answered one stays
  where it was and says so, and new ones wait; a press within PRESS_SETTLE of anything moving is let go by.
  Styles: inbox.css, the block headed "What waits" (class prefix lc-iw-).
*/
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import type { AwayView, Item, RpcResult, Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { openSession } from "./Addon";
import { pressTooSoon } from "./ask-text";
import { notYet } from "./fresh-press";
import { answerLedger, isAskItem, type CardCall } from "./card-live-logic";
import { goPlace, getState, loadItems, rpc, threadOf, useEngine, useItemsWhere } from "./engine";
import { I } from "./icons";
import { tr } from "./lang.ts";
import { clock, plural } from "./model";
import { computerOf, useEvery } from "./mirror";
import { SideSign } from "./SideList";
import * as os from "./os";
import { Unfold, UnfoldRows } from "./ui";
import { endWords, markStateOf, type MarkState } from "./session-state";
import { READ_IT } from "./same-words";
import { age } from "./worklists-logic";
import { listKeys } from "./worklists-parts";
import { askLine, askTitle, awayWords, cardWords, denyOf, finishedWords, heldRows, lastWords, pressCounts, rowAskOf, type HeldRow, type RowAsk, type RowChoice, type WaitRow } from "./inbox-list.ts";
import { awayFor, claim, hereNow, setHere, subscribeHere } from "./bots/away-time";
import { BotFace, GroupFaces, helperMark } from "./bots/Face";
import { tintColour } from "./bots/faces";
import { groupById, groupFaceList, groupLine } from "./bots/groups";
import { serverName } from "./bots/server-words";
import { botById, botState, jobLine } from "./bots/words";
import { useStops } from "./bots/stops";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const isText = (it: Item) => it.kind === "text" && Boolean(it.text.trim());
/** How long the list is held after the pointer or the keyboard last moved on it: a pointer left lying there lets it go. */
const HOLD_MS = 8000;

/* ---------- While you were away ---------- */

/** The last time away with what the bots did in it, for its row: nothing while there was none, it was closed, or nothing happened. */
export function useAwayRow(): { view: AwayView; seen: boolean; chat?: string } | undefined {
  const here = useSyncExternalStore(subscribeHere, hereNow, hereNow);
  const away = here?.away && !here.away.closed ? here.away : undefined;
  const any = useEngine((s) => s.bots.some((b) => !b.retired));
  const [got, setGot] = useState<{ since: number; view: AwayView } | null>(null);
  useEffect(() => {
    if (!away || !any || got?.since === away.since) return;
    let live = true;
    void rpc("bots.away", { since: away.since }).then(
      (view) => live && setGot({ since: away.since, view }),
      // An engine that can't say leaves the row out, as the chat's card does.
      () => {},
    );
    return () => void (live = false);
  }, [away?.since, any]);
  return useMemo(() => (away && got?.since === away.since && (got.view.rows.length > 0 || got.view.lanes.some((l) => l.runs.length > 0)) ? { view: got.view, seen: Boolean(away.chat), chat: away.chat } : undefined), [away?.since, away?.chat, got]);
}

/** Marks what is new as read, as opening each would: a finished session and a bot's chat, and the time away, whose card then waits in the bot's chat. What asks you still asks. */
export function markWaitsRead(rows: readonly WaitRow[]) {
  for (const r of rows) {
    if (r.seen || r.tab === "needs") continue;
    if (r.kind === "away") {
      const h = hereNow();
      if (h && r.threadId && awayFor(h, r.threadId)) setHere(claim(h, r.threadId));
    } else if (r.threadId && threadOf(getState(), r.threadId)?.unread) void rpc("thread.update", { id: r.threadId, unread: false }).catch(fail);
  }
}

/* ---------- The list ---------- */

export function WaitList({ rows, view, bar, onItem }: { rows: WaitRow[]; /** In the panel under the menu bar item (tray/TrayPanel.tsx): a row is a name and what it wants, and a press on it shows the ask whole with its answers, one row at a time; an approval has Deny too. */ bar?: boolean; /** What the bots did while you were away, for its row. */ view?: AwayView; /** Opens a pull request or an issue in its own tab. */ onItem: (key: string, kind: "pr" | "issue") => void }) {
  const now = useEvery(30_000);
  const [holding, setHolding] = useState(false);
  // The panel's open row: none until you press one, or the only one there is. Put away and opened again, it starts over.
  const [picked, setPicked] = useState<string | null>();
  useEffect(() => {
    if (!bar) return;
    const over = () => document.visibilityState === "hidden" && setPicked(undefined);
    document.addEventListener("visibilitychange", over);
    return () => document.removeEventListener("visibilitychange", over);
  }, [bar]);
  const shown = useRef<HeldRow[]>(rows);
  const { rows: drawn, fresh } = holding && shown.current.length ? heldRows(shown.current, rows) : { rows: rows as HeldRow[], fresh: 0 };
  shown.current = drawn;
  const box = useRef<HTMLDivElement>(null);
  const idle = useRef(0);
  const letGo = () => (window.clearTimeout(idle.current), setHolding(false));
  const hold = () => {
    setHolding(true);
    window.clearTimeout(idle.current);
    idle.current = window.setTimeout(() => setHolding(false), HOLD_MS);
  };
  useEffect(() => () => window.clearTimeout(idle.current), []);
  // When anything on the list last moved: a press aimed at what stood there before is let go by.
  const movedAt = useRef(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => void (movedAt.current = Date.now()));
    for (const part of el.children) ro.observe(part);
    return () => ro.disconnect();
  }, [drawn.length > 0, drawn.some((r) => r.seen)]);
  const keys = drawn.map((r) => r.key).join("\n");
  useLayoutEffect(() => void (movedAt.current = Date.now()), [keys]);
  const stood = useCallback(() => pressCounts(Date.now(), movedAt.current), []);
  // The keyboard on a row that went when the list was let go: it lands on the row now in its place, not on nothing.
  const at = useRef<{ key: string; i: number } | null>(null);
  useLayoutEffect(() => {
    const was = at.current;
    const on = document.activeElement;
    // The row that went is still in the page while it folds away (UnfoldRows), out of reach: the keyboard on it is lost all the same.
    if (!was || (on && on !== document.body && !on.closest("[inert]"))) return;
    const titles = [...(box.current?.querySelectorAll<HTMLElement>("[data-pick]") ?? [])].filter((x) => !x.closest("[inert]"));
    at.current = null;
    (titles[Math.min(was.i, titles.length - 1)] ?? box.current)?.focus({ preventScroll: true });
  }, [keys]);
  const main = drawn.filter((r) => !r.seen);
  const seen = drawn.filter((r) => r.seen);
  const opened = picked === undefined ? (drawn.length === 1 ? drawn[0].key : null) : picked;
  const toggle = useCallback((key: string, open: boolean) => setPicked(open ? key : null), []);
  const row = (r: HeldRow) => <Waiting key={r.key} row={r} view={view} bar={bar} opened={bar && r.key === opened} onToggle={toggle} now={now} stood={stood} onItem={onItem} />;
  return (
    <div
      ref={box}
      className="lc-iw-list"
      tabIndex={-1}
      onPointerMove={hold}
      onPointerLeave={letGo}
      onKeyDown={(e) => (hold(), listKeys(e))}
      onFocus={(e) => {
        const li = (e.target as HTMLElement).closest<HTMLElement>("[data-row]");
        at.current = li ? { key: li.dataset.row!, i: shown.current.findIndex((r) => r.key === li.dataset.row) } : null;
      }}
      onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node) && (at.current = null)}
    >
      {/* Let go, the rows that went fold away and those that came unroll, so the rest slide to their places (never under the pointer: held above). */}
      <ul className="lc-iw-card">
        <UnfoldRows>{main.map(row)}</UnfoldRows>
      </ul>
      <Unfold open={seen.length > 0}>
        <section className="lc-iw-early" aria-labelledby="lc-iw-early">
          <h2 id="lc-iw-early">Earlier</h2>
          <ul className="lc-iw-card">
            <UnfoldRows>{seen.map(row)}</UnfoldRows>
          </ul>
        </section>
      </Unfold>
      {/* Rows that came while the list is held: said over the page's foot, taking no room, and in their places as soon as you look away. */}
      <p className="lc-iw-fresh" role="status">
        {fresh > 0 && <span>{fresh} new, shown when you move off the list</span>}
      </p>
    </div>
  );
}

/* ---------- One row ---------- */

/** The answers sent from here, by item: one on its way, or one the engine took, is never sent again (card-live-logic.ts). */
const ledger = answerLedger();
const sendCall = (call: CardCall) => (call.method === "approval.answer" ? rpc("approval.answer", call.params) : call.method === "question.answer" ? rpc("question.answer", call.params) : rpc("proposal.answer", call.params));

/** What a row says, kept as it was once it no longer waits, so an answered row keeps its height and its words. */
type Said = { mark: ReactNode; title: string; code?: string; sub?: string; tone?: "warn" | "danger"; /** The panel's two lines (`bar`): whose it is, and what it wants. */ name?: string; line?: ReturnType<typeof askLine>; ask?: RowAsk; landing?: boolean };
type RowProps = { row: HeldRow; view?: AwayView; bar?: boolean; /** This row shows its ask and its answers (`bar`). */ opened?: boolean; onToggle: (key: string, open: boolean) => void; now: number; /** Nothing moved under the pointer just now, so a press is meant. */ stood: () => boolean; onItem: (key: string, kind: "pr" | "issue") => void };

const Waiting = memo(function Waiting(p: RowProps) {
  const { row } = p;
  if (row.kind === "pr" || row.kind === "issue") return <WorkItem {...p} />;
  if (row.kind === "away") return <Away {...p} />;
  if (row.kind === "far") return <Far {...p} />;
  return <Session {...p} />;
});

/** A bot on one of your servers: what it asks is read and answered in its chat there, which this row opens. */
function Far({ row, bar, now }: RowProps) {
  const b = row.far;
  if (!b) return null;
  const open = () => goPlace(b.on, { kind: "bot", id: b.id });
  if (bar) return <BarFrame row={row} said={{ mark: <BotFace face={b.face} who={b.id} size={16} />, title: b.name, name: b.name, line: { text: `On ${b.server}` } }} now={now} over={row.gone ? "Done" : undefined} onPress={open} />;
  return (
    <RowFrame row={row} said={{ mark: <BotFace face={b.face} who={b.id} size={20} />, title: b.asks ? `${b.name} asks you` : `${b.name} wrote to you`, sub: `On ${b.server}` }} now={now} over={row.gone ? "Done" : undefined} onOpen={open}>
      <div className="lc-iw-acts">
        <button type="button" className="lc-btn l-focus" data-kind="plain" aria-label={`Open ${b.name}`} onClick={open}>
          {b.asks ? "Open" : READ_IT}
        </button>
      </div>
    </RowFrame>
  );
}

/** A session's row, a bot's or a group's: they are all a session underneath, opened and answered the same way. */
function Session({ row, bar, opened, onToggle, now, stood }: RowProps) {
  const t = useEngine((s) => (row.threadId ? threadOf(s, row.threadId) : undefined));
  const bots = useEngine((s) => s.bots);
  const tasks = useEngine((s) => s.botTasks);
  const plans = useEngine((s) => s.botPlans);
  const stops = useStops();
  const bot = botById(bots, row.botId ?? t?.work?.botId);
  const group = useEngine((s) => (row.groupId ? groupById(s.botGroups, row.groupId) : undefined));
  const project = useEngine((s) => s.projects.find((x) => x.id === t?.projectId)?.name);
  const chat = row.kind !== "session";
  const asking = !row.gone && row.tab === "needs" && t?.status === "waiting";
  const items = useItemsWhere(asking ? t.id : undefined, isAskItem);
  // A bot's own last words say more than that it wrote: its chat is read for them, while they are new.
  const newWords = chat && row.tab === "bots" && !row.seen && !row.gone;
  const words = useItemsWhere(newWords ? t?.id : undefined, isText);
  const need = asking || newWords ? t?.id : undefined;
  useEffect(() => {
    if (need && !getState().items[need]) void loadItems(need).catch(() => {});
  }, [need]);
  const ask = useMemo(() => (asking && t ? rowAskOf(t, items, chat) : null), [asking, t?.status, t?.turns, items, chat]);
  const [done, setDone] = useState<string | null>(null);
  // Another ask in the same row isn't answered by the last one's press.
  const askId = ask?.itemId;
  useEffect(() => {
    if (askId && !ledger.held(askId)) setDone(null);
  }, [askId]);
  const kept = useRef<Said | null>(null);
  // Answered here and on its way: the item is settled a moment before the session moves on, and the row holds what it said meanwhile.
  const between = asking && !ask && kept.current?.ask !== undefined && ledger.held(kept.current.ask.itemId);
  if (t && !row.gone && !between) {
    const name = chat ? (group?.name ?? bot?.name ?? t.title) : t.title;
    const face = group ? <GroupFaces faces={groupFaceList(group, bots)} helper={helperMark(botById(bots, group.leadId))} size={15} /> : <BotFace face={bot?.face} who={bot?.id} state={bot ? botState(bot, t, tasks, undefined, undefined, plans, stops) : "awake"} size={bar ? 16 : 20} />;
    // The sign its row in the list of sessions ends with, so one session never reads two ways.
    const mark = (state: MarkState, label?: string) => <SideSign state={state} label={label} />;
    const where = [t.remote ? computerOf(t)?.name : undefined, chat ? undefined : project, chat ? (group ? "Group chat" : jobLine(bot?.job ?? "") || "Getting to know its job") : bot ? `${bot.name}'s work` : undefined].filter(Boolean).join(" · ");
    if (row.tab === "needs") {
      const ended = endWords(t, (at) => clock(at, now));
      const line = group && t.status !== "waiting" ? groupLine(group, bots, t, tasks, getState().threads).text : undefined;
      const card = bot && chat && !group ? cardWords(bot, t, tasks, plans, stops) : undefined;
      const said = line ? { text: `${name} asks: ${line}` } : card ? { text: card.title } : askTitle(name, t, ask);
      kept.current = { mark: chat ? face : mark(t.status === "error" ? "problem" : t.status === "limited" ? "limit" : "needs", "Needs you"), title: said.text, code: "code" in said ? said.code : undefined, sub: [where, ended?.text].filter(Boolean).join(" · "), tone: ended?.tone ?? "warn", name, line: line ? { text: line } : card ? { text: card.line } : askLine(t, ask), ask: ask ?? undefined };
    } else if (row.tab === "ready") {
      const pr = markStateOf({ ...t, unread: false }) === "ready";
      kept.current = { mark: mark("ready", "Ready"), title: `${t.title} is ready to ${pr ? "merge" : "land"}`, sub: [where, pr && t.pr ? `#${t.pr.number}, checks passed` : t.toReview ? plural(t.toReview, "file") : undefined].filter(Boolean).join(" · "), landing: !pr };
    } else if (chat) {
      const last = words.at(-1);
      const said = last?.kind === "text" ? lastWords(last.text) : "";
      kept.current = { mark: face, title: said ? `${name}: ${said}` : `${name} wrote to you`, sub: where };
    } else kept.current = { mark: mark(row.seen ? "done" : "fresh"), title: t.title, sub: [where, finishedWords(t)].filter(Boolean).join(" · ") };
  }
  const said = kept.current;
  if (!said) return null;
  const open = () => row.threadId && openSession(row.threadId);
  const over = row.gone ? (done ?? "Done") : done && between ? done : undefined;
  const answers = said.ask ? [...said.ask.choices, ...(bar && row.threadId ? denyOf(row.threadId, said.ask) : [])] : [];
  if (bar) {
    // With nothing to answer here, a press goes straight to the session.
    const more = said.ask && answers.length > 0;
    const body = said.ask && { ...said.ask, ...(said.ask.usual ? { why: undefined } : {}), ...(said.line?.says ? { says: undefined } : {}) };
    return (
      <BarFrame row={row} said={said} now={now} over={over} opened={more ? Boolean(opened) : undefined} onPress={() => (more ? onToggle(row.key, !opened) : open())}>
        {body && <AskBody ask={body} />}
        <div className="lc-iw-acts">
          {said.ask && <Choices ask={said.ask} choices={answers} off={Boolean(over)} stood={stood} title={said.title} onSent={setDone} />}
          <button type="button" className="lc-btn lc-iw-go l-focus" data-kind="ghost" aria-label={`Open ${t?.title ?? said.title}`} onClick={open}>
            Open
          </button>
        </div>
      </BarFrame>
    );
  }
  return (
    <RowFrame row={row} said={said} now={now} over={over} onOpen={open}>
      {/* Let go, an answered row says what it is now, and what it asked folds away. */}
      <Unfold open={Boolean(said.ask)}>{said.ask && <AskBody ask={said.ask} />}</Unfold>
      {!row.seen && (
        <div className="lc-iw-acts">
          {said.ask && answers.length > 0 && <Choices ask={said.ask} choices={answers} tint={bot && chat ? tintColour(bot.face.tint) : undefined} off={Boolean(over)} stood={stood} title={said.title} onSent={setDone} />}
          {said.landing && t && <Land t={t} off={Boolean(row.gone)} stood={stood} onLanded={setDone} />}
          <button type="button" className="lc-btn l-focus" data-kind="plain" aria-label={`Open ${t?.title ?? said.title}`} onClick={open}>
            {said.landing ? "Look" : row.tab === "bots" ? READ_IT : said.ask?.kind === "plan" ? "Read the plan" : "Open"}
          </button>
        </div>
      )}
    </RowFrame>
  );
}

/** A row of the panel under the menu bar item: a name and what it wants, all of it one button, and what it holds once open. `opened` undefined: it has nothing to open, and a press goes to it. */
function BarFrame({ row, said, now, over, opened, onPress, children }: { row: HeldRow; said: Said; now: number; over?: string; opened?: boolean; onPress: () => void; children?: ReactNode }) {
  return (
    <li className="lc-iw-row" data-row={row.key} data-over={over ? "" : undefined} data-open={opened || undefined}>
      <button type="button" className="lc-iw-head l-focus" data-pick aria-expanded={opened} title={opened ? undefined : [said.title, said.sub].filter(Boolean).join("\n")} onClick={onPress}>
        <span className="lc-iw-mark">{said.mark}</span>
        <span className="lc-iw-two">
          <span className="lc-iw-n">{said.name}</span>
          <span className="lc-iw-l" data-code={said.line?.code}>
            {said.line?.text}
          </span>
        </span>
        <span className="lc-iw-w" role={over ? "status" : undefined}>
          {over ?? (row.at ? age(row.at, now) : null)}
        </span>
      </button>
      {opened && <div className="lc-iw-more">{children}</div>}
    </li>
  );
}

/** The row every kind shares: the mark, the title that opens it, where it is, its age (or how it was answered), and what it holds. */
function RowFrame({ row, said, now, over, onOpen, children }: { row: HeldRow; said: Said; now: number; over?: string; onOpen: () => void; children?: ReactNode }) {
  return (
    <li className="lc-iw-row" data-row={row.key} data-seen={row.seen || undefined} data-over={over ? "" : undefined}>
      <span className="lc-iw-mark">{said.mark}</span>
      <div className="lc-iw-body">
        <button type="button" className="lc-iw-t l-focus" data-pick onClick={onOpen}>
          {said.title}
          {said.code && (
            <>
              {" "}
              <code className="lc-code">{said.code}</code>
            </>
          )}
        </button>
        {said.sub && (
          <span className="lc-iw-s" data-tone={over ? undefined : said.tone}>
            {said.sub}
          </span>
        )}
        {children}
      </div>
      <span className="lc-iw-w" role={over ? "status" : undefined}>
        {over ?? (row.at ? age(row.at, now) : null)}
      </span>
    </li>
  );
}

/** What an ask shows before it can be answered: the agent's own words, the command whole, its other facts, and why it came to you. */
function AskBody({ ask }: { ask: RowAsk }) {
  if (ask.kind !== "approval") return null;
  const block = ask.command !== undefined && !ask.inline;
  if (!block && !ask.cut && !ask.says && !ask.facts.length && !ask.why) return null;
  return (
    <div className="lc-iw-ask" data-high={ask.high || undefined}>
      {ask.says && <p className="lc-iw-says">{ask.says}</p>}
      {block && !ask.cut && (
        <pre className="lc-iw-cmd" aria-label="The command">
          {ask.command}
        </pre>
      )}
      {ask.cut && <p className="lc-iw-why">It can't be shown whole here. Read it in the session before you answer.</p>}
      {!ask.cut && ask.facts.length > 0 && (
        <dl className="lc-iw-facts">
          {ask.facts.map((f, i) => (
            <div key={i}>
              <dt>{tr(f.label)}</dt>
              <dd>{os.tilde(f.value)}</dd>
            </div>
          ))}
        </dl>
      )}
      {ask.why && (
        <p className="lc-iw-why" data-high={ask.high || undefined}>
          {ask.why}
        </p>
      )}
    </div>
  );
}

/** The answers one press gives. Off while one is on its way and once it was taken; a press as the ask came, or as the list moved, answers nothing. */
function Choices({ ask, choices, tint, off, stood, title, onSent }: { ask: RowAsk; choices: RowChoice[]; tint?: string; off: boolean; stood: () => boolean; title: string; onSent: (word: string | null) => void }) {
  const [sending, setSending] = useState(false);
  const shown = useRef({ id: "", at: 0 });
  if (shown.current.id !== ask.itemId) shown.current = { id: ask.itemId, at: Date.now() };
  const press = (c: RowChoice, e: MouseEvent<HTMLButtonElement>) => {
    const now = Date.now();
    if (!stood() || !pressCounts(now, shown.current.at) || pressTooSoon(e.detail, now, shown.current.at)) return notYet(e.currentTarget);
    setSending(true);
    onSent(c.main ? "Allowed" : ask.kind === "approval" ? "Denied" : "Answered");
    void ledger
      .send(ask.itemId, () =>
        sendCall(c.call).then(
          () => true,
          (err: unknown) => (fail(err), onSent(null), false),
        ),
      )
      .finally(() => setSending(false));
  };
  const once = (e: KeyboardEvent) => void (e.repeat && (e.key === "Enter" || e.key === " ") && e.preventDefault());
  const stacked = choices.some((c) => c.note);
  return (
    <span className="lc-iw-choices" data-stacked={stacked || undefined} data-tint={tint ? "" : undefined} role="group" aria-label={`Answer: ${title}`} style={tint ? ({ "--lc-iw-tint": tint } as CSSProperties) : undefined}>
      {choices.map((c) => (
        <button key={c.letter ?? c.label} type="button" className={c.main ? "lc-btn lc-iw-main l-focus" : "lc-btn l-focus"} data-kind={c.main ? "ink" : "plain"} disabled={off || sending || ledger.held(ask.itemId)} onKeyDown={once} onClick={(e) => press(c, e)}>
          {c.letter && (
            <span className="lc-iw-ltr" aria-hidden>
              {c.letter}
            </span>
          )}
          <span className="lc-iw-cl">{c.label}</span>
          {c.note && <small>{c.note}</small>}
        </button>
      ))}
    </span>
  );
}

type Landing = RpcResult<"bots.landing">;
/**
  Land for a bot's work, the session's own (bots/BotWork.tsx LandRow): asked first whether it can land now, and pressed once.
  Why it can't is said in the button's place. On a server it pushes the work's branch, as it does there.
*/
function Land({ t, off, stood, onLanded }: { t: Thread; off: boolean; stood: () => boolean; onLanded: (word: string) => void }) {
  const taskId = t.work?.taskId;
  const onServer = useEngine((s) => serverName(s));
  const landedAt = useEngine((s) => s.botTasks.find((x) => x.id === taskId)?.landed?.at);
  const othersRunning = useEngine((s) => s.threads.reduce((n, x) => n + (x.projectId === t.projectId && x.id !== t.id && x.status === "running" ? 1 : 0), 0));
  const [landing, setLanding] = useState<Landing | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!taskId || off || !t.worktree) return;
    let live = true;
    void rpc("bots.landing", { taskId }).then(
      (l) => live && setLanding(l),
      () => live && setLanding(null),
    );
    return () => void (live = false);
  }, [taskId, off, t.turns, landedAt, othersRunning]);
  if (!taskId || !t.worktree || !landing) return null;
  if (!landing.can)
    return landing.why ? <span className="lc-iw-cant">{landing.why}</span> : null;
  const land = () => {
    if (!stood()) return;
    setBusy(true);
    void rpc("bots.land", { taskId })
      .then(() => onLanded(onServer ? "Pushed" : "Landed"))
      .catch(fail)
      .finally(() => setBusy(false));
  };
  return (
    <button type="button" className="lc-btn lc-iw-main l-focus" data-kind="ink" disabled={busy || off} title={`${plural(landing.files, "file")}, as Land in its session`} onClick={land}>
      {onServer ? "Push" : landing.onto ? `Land on ${landing.onto}` : "Land"}
    </button>
  );
}

/** While you were away: Read opens the chat its card waits in, which takes it (AwayCard.tsx). */
function Away({ row, view, now }: RowProps) {
  const bot = useEngine((s) => botById(s.bots, row.botId));
  const kept = useRef<Said | null>(null);
  if (view) {
    const w = awayWords(view);
    kept.current = { mark: <BotFace face={bot?.face} who={bot?.id} size={20} />, title: w.title, sub: [bot?.name, w.when].filter(Boolean).join(" · ") };
  }
  if (!kept.current) return null;
  const open = () => row.threadId && openSession(row.threadId);
  return (
    <RowFrame row={row} said={kept.current} now={now} over={row.gone ? "Read" : undefined} onOpen={open}>
      {!row.seen && (
        <div className="lc-iw-acts">
          <button type="button" className="lc-btn l-focus" data-kind="plain" onClick={open}>
            {READ_IT}
          </button>
        </div>
      )}
    </RowFrame>
  );
}

/** A review asked of you, or an issue assigned to you: its button opens it in its own tab, with everything that page does. */
function WorkItem({ row, now, onItem }: RowProps) {
  const it = row.item!;
  const open = () => onItem(row.key, it.kind);
  const said: Said =
    it.kind === "pr"
      ? { mark: <I.pr size={16} />, title: `#${it.pr.number} ${it.pr.title}`, sub: `${it.pr.project} · your review is asked for` }
      : { mark: <I.issue size={16} />, title: `${it.issue.key} ${it.issue.title}`, sub: `${it.issue.project} · assigned to you` };
  return (
    <RowFrame row={row} said={said} now={now} over={row.gone ? "Read" : undefined} onOpen={open}>
      {!row.seen && (
        <div className="lc-iw-acts">
          <button type="button" className="lc-btn l-focus" data-kind="plain" onClick={open}>
            {it.kind === "pr" ? "Open the pull request" : "Open the issue"}
          </button>
        </div>
      )}
    </RowFrame>
  );
}
