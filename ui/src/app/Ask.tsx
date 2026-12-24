/*
  An agent's ask, at the composer. A command it wants to run (or any plain tool or edit) isn't a
  card in the timeline any more: there it is a row that waits, and the ask itself is a card over the
  message box, where your hands already are, its edge amber while it waits. It says what is wanted and
  whose work wants it, the command whole, a row a step, then the agent's own words for it, marked as
  its own, why it came to you and where it runs; then its answers: Allow, Allow it for this session
  where there is such a grant, and Don't allow. A, B and C pick them while the keyboard is on the card,
  and the letters show then. Typing into the empty box, or Esc, turns it into sending it back with your
  words. What can't be undone has a red edge, and offers no way to say yes for longer.

  Session.tsx makes the dock (useDockAsk) and hands it both to the card over the box (AskDock) and to the
  composer, which keeps the keys: Enter answers only as askKey (ask-text.ts) says. A plan waiting
  for your yes docks here too (board 3 topic 3, PlanDock): the box is its only text field, whose
  words go back as your changes. Add-on cards, questions and the PR card's test run stay where they
  were.
*/
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as KeyEvent, type MouseEvent, type MutableRefObject, type ReactNode } from "react";
import { PR_TEST_TOOL, type Access, type ApprovalGrant, type ApprovalWhy, type Bot, type GrantKind, type Item, type Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine, useItemsWhere } from "./engine";
import { tr } from "./lang.ts";
import { I } from "./icons";
import { accessOf, agentOf } from "./model";
import { ACCESS_ICONS } from "./access-icons";
import { BackRow, MenuFoot, Pop, Row, Sep } from "./ui";
import { lettersOn } from "./letter-keys";
import { askKey, bitsOf, pressTooSoon, LETTERS, letterPick, rowsOf } from "./ask-text";
import { notYet } from "./fresh-press";
import { ARRIVE_EASE, freshen } from "./arrive";
import { boxTurn } from "./composer-rules";
import { prefersReducedMotion } from "@liner/lib/spring";
import { NO_WORD, YES_WORD } from "./ask-words";
import { BotFace } from "./bots/Face";
import { forWords } from "./run-by";
import { Proposal } from "./Timeline";
import * as os from "./os";
import { LoginAskCard } from "./VaultLogin";
import { SecretAskCard } from "./VaultAsk";
import { toComposer } from "./Find";
import { NotSent } from "./key-gate";

type Ask = Extract<Item, { kind: "approval" }>;
type Plan = Extract<Item, { kind: "proposal" }>;

/** An ask the composer takes: a plain tool, edit or command ask still waiting. Add-ons and the PR card's test run keep their own cards. */
export const isDockable = (it: Item): it is Ask => it.kind === "approval" && it.state === "asking" && !it.addon && it.tool !== PR_TEST_TOOL;
/** A plan waiting for your yes, which the composer takes as it takes a command's ask; one nobody had to approve is only a line in the chat. */
export const isDockPlan = (it: Item): it is Plan => it.kind === "proposal" && it.state === "asking" && !it.auto;
/** The view the dock reads: its asks and plans, and the turns' marks for who asks. */
const isDockView = (it: Item) => it.kind === "turn" || isDockable(it) || isDockPlan(it);

const SHELLS = new Set(["Bash", "shell", "execute", PR_TEST_TOOL]);
/** The command an ask would run, when it is one. */
export const commandOf = (it: Ask) => it.fields.find((f) => f.label === "Command")?.value;
const isCommand = (it: Ask) => commandOf(it) !== undefined || SHELLS.has(it.tool);
/** The fields that say where it runs: they go with the facts, not under the command. */
const WHERE = new Set(["Where", "Runs in"]);
/** What an ask says it does: the agent's own words, else its title. */
const askWords = (it: Ask) => it.says?.trim() || it.title;
const squash = (s: string) => s.replace(/\s+/g, " ").trim();
/**
  The agent's own words for the ask, unless they only repeat the command, which the card shows whole already. The card marks
  them as the agent's: they are what it says it will do, never what Liner Code knows it will do.
*/
export function saidOf(it: Ask): string | undefined {
  const cmd = commandOf(it);
  const says = it.says?.trim();
  return says && !(cmd !== undefined && squash(says.replace(/^Run\s+/i, "")) === squash(cmd)) ? says : undefined;
}
/** An ask's words where it is a row of the chat (Timeline.tsx): the agent's own, else its title; none for a command, which the row shows itself. */
export const headlineOf = (it: Ask): string | undefined => saidOf(it) ?? (commandOf(it) === undefined ? it.title : undefined);
/** What the ask wants, at its head: a command is one whatever the tool calls it (its title is the command itself); anything else has its title. */
export const askHead = (it: Ask) => (isCommand(it) ? "Wants to run a command" : it.title);
/** Whether "Don't ask again this turn" may be offered: the engine says so on the item (`turnGrant`). */
const offersTurn = (it: Ask) => it.turnGrant === true;

/** What the composer and the tray's head share about the ask in view. */
export type DockAsk = {
  kind: "command";
  threadId: string;
  it: Ask;
  who: string;
  /** The access level's name, for "Auto asks because …". */
  level: string;
  /** The access level itself, for its icon beside the level's own reason. */
  access: Access;
  /** The session's own folders, so "Runs in" can say "the project" or "the worktree" for them. */
  home: { project?: string; worktree?: string };
  /** How many wait, this one with them; the ones after it, oldest first. */
  total: number;
  next: Ask[];
  mode: "choose" | "back";
  setMode: (m: "choose" | "back") => void;
  /** Yes: once, or with a grant ("turn": until the turn ends). */
  run: (grant?: GrantKind | "turn") => void;
  /** No, with the box's words as the reason (Composer reads them). */
  sendBack: () => void;
  /** Set by the composer each time it draws: its box, to read, empty into a reason and focus. */
  box: MutableRefObject<{ text: () => string; take: () => string | undefined; focus: () => void } | null>;
  /** When the box last changed (the composer sets it), and when this ask came into view: askKey's guards. */
  typedAt: MutableRefObject<number>;
  shownAt: number;
  /** Enter and Esc on the ask itself, or in the composer's box: true when the key was the ask's. */
  onKey: (e: KeyEvent) => boolean;
};

/**
  A plan docked at the composer (board 3 topic 3): what the composer reads of it is what it reads of a command's ask (the
  box, the keys, who asks), and `hint` is the box's words while it is up. `answer`: yes (with your edited steps) or no (with
  the box's words as your changes, or none for Not this), out of view at once. `takeSend`: the box's Send, which sends its
  words back as your changes rather than as a message.
*/
export type PlanDock = Pick<DockAsk, "threadId" | "who" | "mode" | "setMode" | "box" | "typedAt" | "shownAt" | "onKey"> & {
  kind: "plan";
  it: Plan;
  hint: string;
  answer: (approve: boolean, extra?: { note?: string; plan?: string }) => void;
  takeSend: () => boolean;
};
/** Whatever is docked at the composer: a command's (or a tool's) ask, or a plan. */
export type BoxAsk = DockAsk | PlanDock;

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

/** The oldest ask the composer takes in this session, and what goes with it; null when none waits. */
export function useDockAsk(thread: Thread, fallbackWho: string): BoxAsk | null {
  const view = useItemsWhere(thread.id, isDockView);
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const projectPath = useEngine((s) => s.projects.find((p) => p.id === thread.projectId)?.path);
  // Answered here and on its way: out of view at once, so the next one (or none) shows, and a second Enter can't answer it twice.
  const [gone, setGone] = useState<Set<string>>(() => new Set());
  const [back, setBack] = useState<string | null>(null);
  const typedAt = useRef(0);
  const box = useRef<{ text: () => string; take: () => string | undefined; focus: () => void } | null>(null);
  const shown = useRef<{ id: string; at: number } | null>(null);
  const asks = useMemo(() => view.filter((x): x is Ask => isDockable(x) && !gone.has(x.id)).sort((a, b) => a.at - b.at), [view, gone]);
  const plan = useMemo(() => view.find((x): x is Plan => isDockPlan(x) && !gone.has(x.id)), [view, gone]);
  // The oldest of what waits: a plan before an ask that came after it.
  const it: Ask | Plan | undefined = plan && (!asks[0] || plan.at <= asks[0].at) ? plan : asks[0];
  if (!it) return null;
  if (shown.current?.id !== it.id) shown.current = { id: it.id, at: Date.now() };
  const mark = view.find((x) => x.kind === "turn" && x.turn === it.turn);
  const who = mark?.kind === "turn" ? agentOf(mark.agent, agents, providers).name : fallbackWho;
  const mode = back === it.id ? "back" : "choose";
  if (it.kind === "proposal") {
    const answerPlan = (approve: boolean, extra: { note?: string; plan?: string } = {}) => {
      const id = it.id;
      setGone((g) => new Set(g).add(id));
      rpc("proposal.answer", { threadId: thread.id, itemId: id, approve, note: approve ? undefined : extra.note, plan: approve ? extra.plan : undefined }).catch((e) => {
        setGone((g) => {
          const n = new Set(g);
          n.delete(id);
          return n;
        });
        // Kept back for a key in them (key-gate.ts): the words go back to the box they were typed in.
        if (e instanceof NotSent && extra.note) toComposer(thread.id, extra.note);
        fail(e);
      });
    };
    // The box's words, sent: they go back as your changes. Words that were there before the plan came are a draft of yours.
    const changes = () => {
      const note = box.current?.take();
      if (!note) return false;
      answerPlan(false, { note });
      return true;
    };
    return {
      kind: "plan",
      threadId: thread.id,
      it,
      who,
      hint: `Or tell ${who} what to change`,
      mode: "choose",
      setMode: () => {},
      box,
      typedAt,
      shownAt: shown.current.at,
      answer: answerPlan,
      takeSend: changes,
      // Enter with words in the box sends them back as your changes; with none, Enter is the box's as ever (it sends nothing).
      onKey: (e) => {
        if (e.key !== "Enter" || e.shiftKey || e.altKey || e.metaKey || e.ctrlKey || e.repeat) return false;
        if (!changes()) return false;
        e.preventDefault();
        e.stopPropagation();
        return true;
      },
    };
  }
  const answer = (allow: boolean, extra: { reason?: string; grant?: GrantKind | "turn" }) => {
    const id = it.id;
    setGone((g) => new Set(g).add(id));
    setBack(null);
    rpc("approval.answer", { threadId: thread.id, itemId: id, allow, ...extra }).catch((e) => {
      setGone((g) => {
        const n = new Set(g);
        n.delete(id);
        return n;
      });
      if (e instanceof NotSent && extra.reason) toComposer(thread.id, extra.reason);
      fail(e);
    });
  };
  const dock: DockAsk = {
    kind: "command",
    threadId: thread.id,
    it,
    who,
    level: accessOf(thread.access).short,
    access: accessOf(thread.access).id,
    home: { project: projectPath, worktree: thread.worktree?.path },
    total: asks.length,
    next: asks.slice(1, 3),
    mode,
    setMode: (m) => setBack(m === "back" ? it.id : null),
    run: (grant) => answer(true, grant ? { grant } : {}),
    sendBack: () => answer(false, { reason: box.current?.take() }),
    box,
    typedAt,
    shownAt: shown.current.at,
    onKey: (e) => {
      const act = askKey({
        key: e.key,
        mod: e.metaKey || e.ctrlKey,
        shift: e.shiftKey,
        alt: e.altKey,
        repeat: e.repeat,
        mode,
        high: it.risk === "high",
        grants: it.grants?.length ?? 0,
        box: box.current?.text() ?? "",
        now: Date.now(),
        typedAt: typedAt.current,
        shownAt: shown.current?.at ?? Date.now(),
      });
      if (!act) return false;
      // A secret's card, and a sign-in's, has its own field and buttons: Enter in the message box never says yes for it.
      if ((it.secret || it.login) && act !== "send-back" && act !== "back") return false;
      e.preventDefault();
      e.stopPropagation();
      if (act === "run") dock.run();
      else if (act === "grant" && it.grants?.[0]) dock.run(it.grants[0].kind);
      else if (act === "send-back") dock.sendBack();
      else if (act === "not-this") (dock.setMode("back"), box.current?.focus());
      else if (act === "back") dock.setMode("choose");
      return true;
    },
  };
  return dock;
}

/**
  A grant as the menu says it, from its label and kind: `what` it stops asking about (after "don't
  ask again for"), `short` for its own button ("Allow npm install for this session"), and what still asks. A skill's says its folder too.
*/
function grantWords(g: ApprovalGrant): { what: ReactNode; short: ReactNode; stays: string; folder?: string } {
  if (g.kind === "skill") return { what: "this skill's scripts", short: "this skill's scripts", folder: g.label, stays: "This session. Its scripts count as the project's own; anything else they reach still asks." };
  // A tool's rule is its name ("Edit"); a command's is that one command's rule.
  const tool = !/[\s,]/.test(g.label) && /^[A-Z]/.test(g.label);
  const label = g.label === "Edit" ? "edits" : g.label;
  return { what: <code className="lc-code">{label}</code>, short: label, stays: tool ? "This session. Other tools still ask." : "This session. Only this command goes ahead; anything else still asks." };
}

/** A why, as the facts line says it: the level's own sentence, "Can't be undone: …", or "<Level> asks because …". */
function whyLine(w: ApprovalWhy, level: string): ReactNode {
  if (w.kind === "level") return w.text;
  if (w.kind === "undo")
    return (
      <>
        <b>Can't be undone:</b> {w.text}
      </>
    );
  // The names in it (a host, a folder) read in the warning colour, the rest as words.
  return (
    <>
      {level} asks because{" "}
      {tr(w.text).split(/(\s+)/).map((x, i) => (/[~/.]\S/.test(x) ? <b key={i}>{os.tilde(x)}</b> : x))}
    </>
  );
}

/** A why's icon. The level's own is that level's icon in the access menu (ACCESS_ICONS), read as the ask draws: one icon per level everywhere. */
const WHY_ICON: Record<Exclude<ApprovalWhy["kind"], "level">, ReactNode> = {
  undo: <I.alert size={14} />,
  outside: <I.folder size={14} />,
  network: <I.globe size={14} />,
  changes: <I.edit size={14} />,
};

/** The command, whole, a row a step, long rows wrapped: what you allow is never cut short. Past eight lines it scrolls. */
function Command({ text, shell }: { text: string; shell: boolean }) {
  const rows = useMemo(() => rowsOf(text), [text]);
  return (
    <div className="lc-dask-cmd" data-shell={shell || undefined}>
      <pre aria-label="The command" tabIndex={0}>
        {rows.map((r, i) => (
          <span key={i} className="lc-dask-l">
            {bitsOf(r).map((b, j) => (b.k === "p" ? <b key={j}>{b.t}</b> : b.k === "u" ? <span key={j} className="lc-dask-u">{b.t}</span> : b.t))}
            {"\n"}
          </span>
        ))}
      </pre>
    </div>
  );
}

/**
  What this session no longer asks about (approval.rules), each with a way to take it back, in the menu's shape
  (board Menus): the shared way back, a row each with the word that takes it back at its end (Forget, Ask again), and
  how things stand as the grey foot line. Only that word is a button: a stray press on the row would drop a grant.
  It opens in the access menu's place (Composer.tsx), beside the levels it is an exception to, not under an ask.
*/
function GrantRow({ title, note, which, icon, word, onForget }: { title: ReactNode; note?: string; which?: string; icon: ReactNode; word: string; onForget: () => void }) {
  return (
    <div className="lc-row lc-dask-rule" title={note}>
      <span className="lc-row-tick">{icon}</span>
      <span className="lc-row-t">
        {which ? (
          <span className="lc-row-line">
            <b>{title}</b>
            <span className="lc-row-which" data-path title={which}>
              <bdi>{which}</bdi>
            </span>
          </span>
        ) : (
          <b>{title}</b>
        )}
      </span>
      <span className="lc-row-end">
        <button type="button" className="lc-dask-forget l-focus" aria-label={typeof title === "string" ? `${word}: ${title}` : word} onClick={onForget}>
          {word}
        </button>
      </span>
    </div>
  );
}

export function Rules({ threadId, back, onBack }: { threadId: string; back: string; onBack: () => void }) {
  const [rules, setRules] = useState<{ grants: ApprovalGrant[]; turn: boolean } | null>(null);
  const load = () => void rpc("approval.rules", { threadId }).then(setRules, fail);
  useLayoutEffect(load, [threadId]);
  const forget = (kind: GrantKind | "turn", label: string) => void rpc("approval.forget", { threadId, kind, label }).catch(fail).then(load);
  const none = rules && !rules.grants.length && !rules.turn;
  return (
    <>
      <BackRow name="What this session no longer asks about" label={back} onBack={onBack} />
      {rules?.turn && <GrantRow title="This turn runs as Auto would" note="What Auto asks about still comes to you" icon={<I.bolt size={14} />} word="Ask again" onForget={() => forget("turn", "")} />}
      {rules?.grants.map((g) => <GrantRow key={`${g.kind}:${g.label}`} title={grantWords(g).what} which={g.kind === "skill" ? g.label : undefined} icon={<I.check size={14} />} word="Forget" onForget={() => forget(g.kind, g.label)} />)}
      {(!rules || none) && (
        <>
          {rules && <Sep />}
          <MenuFoot>{!rules ? "Reading" : "Nothing: every ask comes to you"}</MenuFoot>
        </>
      )}
    </>
  );
}

/** The menu behind Allow's arrow: each way to say yes, saying exactly what it allows. It is there only when there is more to say than its own buttons do (hasWays). */
function Ways({ dock, close }: { dock: DockAsk; close: () => void }) {
  const { it, who } = dock;
  const pick = (grant?: GrantKind | "turn") => (close(), dock.run(grant));
  return (
    <>
      <Row title={`${YES_WORD} once`} onPick={() => pick()} />
      {(it.grants ?? []).map((g) => {
        const w = grantWords(g);
        return (
          <Row
            key={`${g.kind}:${g.label}`}
            title={
              <>
                {YES_WORD} {w.what} for this session
              </>
            }
            note={
              w.folder ? (
                <>
                  <code className="lc-code">{w.folder}</code>
                  <br />
                  {w.stays}
                </>
              ) : (
                w.stays
              )
            }
            // What the grant covers is read before it is given, so it stays under the row.
            keepNote
            onPick={() => pick(g.kind)}
          />
        );
      })}
      {offersTurn(it) && <Row title="Don't ask again this turn" note={`Until ${who} answers, this turn runs as Auto would. What Auto asks about still comes to you.`} keepNote onPick={() => pick("turn")} />}
    </>
  );
}
/** Whether an ask has a way to say yes that its own buttons don't: this turn, more than one grant, or a skill's, whose folder is read before it is given. */
export const hasWays = (it: Ask) => offersTurn(it) || (it.grants?.length ?? 0) > 1 || Boolean(it.grants?.some((g) => g.kind === "skill"));
const bare = (p?: string) => p?.replace(/[\\/]+$/, "");
/**
  Where it runs: "the project" or "the worktree" when it's the session's own folder; else the path
  with ~, on one line, cut from the left so its end (the folder that matters) stays in view.
*/
function RunsIn({ path, home }: { path: string; home: DockAsk["home"] }) {
  const own = bare(path) === bare(home.worktree) ? "the worktree" : bare(path) === bare(home.project) ? "the project" : undefined;
  return (
    <span className="lc-dask-fact lc-dask-where" title={own ? path : undefined}>
      <I.folder size={14} />
      {own ? (
        <span>Runs in {own}</span>
      ) : (
        <>
          <span className="lc-dask-where-k">Runs in</span>
          <b className="lc-dask-path" title={path}>
            <bdi>{os.tilde(path)}</bdi>
          </b>
        </>
      )}
    </span>
  );
}

/** What is docked at the composer: a plan (Timeline.tsx Proposal, drawn as the ask it is), else a command's or a tool's ask. `by`: the bot whose work the session is. */
export function AskDock({ dock, by }: { dock: BoxAsk; by?: Bot }) {
  if (dock.kind === "plan") return <Proposal threadId={dock.threadId} it={dock.it} who={dock.who} dock={dock} />;
  if (dock.it.secret) return <SecretAskCard key={dock.it.id} threadId={dock.threadId} it={dock.it} secret={dock.it.secret} who={dock.who} />;
  if (dock.it.login) return <LoginAskCard key={dock.it.id} threadId={dock.threadId} it={dock.it} login={dock.it.login} who={dock.who} />;
  return <CommandAsk dock={dock} by={by} />;
}

/** A command's or a tool's ask at the composer. */
function CommandAsk({ dock, by }: { dock: DockAsk; by?: Bot }) {
  const { it, who, level, mode } = dock;
  const high = it.risk === "high";
  const command = commandOf(it);
  const shell = isCommand(it);
  const where = it.fields.find((f) => WHERE.has(f.label));
  const rest = it.fields.filter((f) => f.label !== "Command" && !WHERE.has(f.label));
  const said = saidOf(it);
  // The first real reason it came to you. High risk puts what can't be undone first, and says any
  // other reason in the danger tone (Codex reaching a host, more access, outside the project); with
  // no reason given it says none rather than guess one.
  const why = high ? (it.why?.find((w) => w.kind === "undo") ?? it.why?.[0]) : it.why?.find((w) => w.kind !== "undo");
  // An answer's own button, with the keyboard on it as the next ask swaps in under it: a key pressed as this ask came was
  // meant for the one before it (ask-text.ts pressTooSoon), and a held key, which clicks on every repeat, answers once.
  const press = (go: () => void) => ({
    onKeyDown: (e: KeyEvent<HTMLButtonElement>) => void (e.repeat && (e.key === "Enter" || e.key === " ") && e.preventDefault()),
    onClick: (e: MouseEvent<HTMLButtonElement>) => void (pressTooSoon(e.detail, Date.now(), dock.shownAt) ? notYet(e.currentTarget) : go()),
  });
  const one = !high && it.grants?.length === 1 ? it.grants[0] : undefined;
  const yes = high && !shell && /push/i.test(it.title) ? "Push" : YES_WORD;
  // Its answers in the order they stand, which is also the order of their letters; what can't be undone has none, and takes a press. No is a plain press; words in the box go with it.
  const answers: (() => void)[] = [() => dock.run(), ...(one ? [() => dock.run(one.kind)] : []), dock.sendBack];
  const letter = (i: number) => !high && (
    <span className="lc-dask-ltr" aria-hidden>
      {LETTERS[i]}
    </span>
  );
  const no = answers.length - 1;
  // The level's own reason wears that level's icon, as the access menu draws it (Manual's lock, the Reviewer's shield).
  const LevelIcon = ACCESS_ICONS[dock.access] ?? I.shield;
  /*
    The next ask in line comes in on this same card: what it says fades in, its answers stay where they are (and keep the keyboard, if
    it was on one), and the card's top edge moves to the new height. Not a card of its own, so there is no gap between the two.
  */
  const card = useRef<HTMLElement>(null);
  const [turn] = useState(boxTurn);
  const shown = useRef({ id: it.id, height: 0 });
  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    if (shown.current.id !== it.id) {
      freshen(el.querySelectorAll(":scope > .lc-dask-top > .lc-dask-h, :scope > .lc-dask-top > .lc-dask-n, :scope > .lc-dask-body"));
      if (!prefersReducedMotion()) turn.start(el, shown.current.height, ARRIVE_EASE);
    }
    shown.current.id = it.id;
  }, [it.id]);
  useEffect(() => {
    const el = card.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    // Its height as it is seen, so a card answered while it still moves goes on from there.
    const ro = new ResizeObserver(() => void (shown.current.height = el.offsetHeight));
    ro.observe(el);
    return () => (ro.disconnect(), turn.stop());
  }, [turn]);
  return (
    <section ref={card} className="lc-dask" data-ask="" data-letters="" data-high={high || undefined} aria-label={`${who} asks: ${askWords(it)}`} tabIndex={-1} onKeyDown={(e) => {
      // A button takes its own Enter; a menu open on the ask has closed itself on Escape.
      if (e.defaultPrevented || e.nativeEvent.isComposing) return;
      const t = e.target instanceof HTMLElement ? e.target : null;
      if (e.key === "Enter" && t?.closest("button, a, input, textarea")) return;
      // A letter answers only from the card itself, and only once the keyboard went there by itself (letter-focus.ts): a menu open
      // over it is drawn elsewhere and keeps its own keys.
      const mine = e.currentTarget.contains(t) && !t?.closest("input, textarea");
      const pick = mine && mode === "choose" && !high && lettersOn(e.currentTarget) ? letterPick({ key: e.key, mod: e.metaKey || e.ctrlKey, alt: e.altKey, repeat: e.repeat, count: answers.length, now: Date.now(), shownAt: dock.shownAt }) : null;
      if (pick !== null) {
        e.preventDefault();
        if (pick !== "swallow") answers[pick]();
        return;
      }
      // Any other letter is the start of a message, as after a click on the card's words: it goes to the box, with those after it.
      if (mine && e.key.length === 1 && e.key !== " " && !e.metaKey && !e.ctrlKey && !e.altKey) return void dock.box.current?.focus();
      dock.onKey(e);
    }}>
      <div className="lc-dask-top">
        <span className="l-sr-only">Waiting for you: </span>
        <h3 className="lc-dask-h">{askHead(it)}</h3>
        <span className="lc-grow" />
        {dock.total > 1 && (
          // How many wait after it: answered ones leave the line, so this one is always the first and a place in it would read 1 of 3, 1 of 2.
          <span className="lc-dask-n l-num">{dock.total - 1} more waiting</span>
        )}
        <span className="lc-dask-by">
          {by ? (
            <>
              <BotFace face={by.face} size={16} />
              {forWords(by)}
            </>
          ) : (
            who
          )}
        </span>
      </div>
      <div className="lc-dask-body">
        {command !== undefined && <Command text={command} shell={shell} />}
        {rest.length > 0 && (
          <dl className="lc-dask-fields">
            {rest.map((f, i) => (
              <div key={i}>
                <dt>{f.label}</dt>
                <dd>{["File", "Environment", "Instructions"].includes(f.label) ? <code>{os.tilde(f.value)}</code> : os.tilde(f.value)}</dd>
              </div>
            ))}
          </dl>
        )}
        {/* The agent's words, said to be its own. */}
        {said && (
          <p className="lc-dask-said">
            {who} says: {said}
          </p>
        )}
        {/* Why it came to you and where it runs (a high risk in red, a folder that isn't the session's): both decide what you answer. */}
        {(why || where) && (
          <div className="lc-dask-facts">
            {why && (
              <span className="lc-dask-fact" data-kind={high ? "bad" : "why"}>
                {why.kind === "level" ? <LevelIcon size={14} /> : WHY_ICON[why.kind]}
                <span>{whyLine(why, level)}</span>
              </span>
            )}
            {where && <RunsIn path={where.value} home={dock.home} />}
          </div>
        )}
        {dock.next.length > 0 && (
          <ul className="lc-dask-next">
            {dock.next.map((n, i) => (
              <li key={n.id}>
                <span>{i === 0 ? "Next" : "Then"}</span>
                <code>{commandOf(n)?.split("\n")[0] ?? askWords(n)}</code>
              </li>
            ))}
          </ul>
        )}
      </div>
      {/* Its answers from the card's left edge, the main one first, and at the right end the other way to answer: the box under it. */}
      {mode === "back" ? (
        <div className="lc-dask-acts">
          <button type="button" className="lc-btn l-focus" data-kind="accent" onClick={dock.sendBack}>
            Send it back
          </button>
          <button type="button" className="lc-btn l-focus" data-kind="plain" onClick={() => dock.setMode("choose")}>
            Back
          </button>
          <span className="lc-grow" />
          <span className="lc-dask-hint">Say what to do instead in the box</span>
        </div>
      ) : (
        <div className="lc-dask-acts">
          {!high && hasWays(it) ? (
            <span className="lc-dask-split">
              <button type="button" className="lc-btn l-focus" data-kind="accent" {...press(answers[0])}>
                {letter(0)}
                {yes}
              </button>
              <Pop label="More ways to answer" side="top" align="start" width={440} menu triggerClass="lc-btn lc-dask-arrow" triggerAttrs={{ "data-kind": "accent" }} trigger={<I.chevU size={12} />}>
                {(close) => <Ways dock={dock} close={close} />}
              </Pop>
            </span>
          ) : (
            // What can't be undone is a plain press too (the owner's ruling): the red edge and the "Can't be undone" line say what
            // it is, and it offers no way to say yes for longer.
            <button type="button" className="lc-btn l-focus" data-kind="accent" {...press(answers[0])}>
              {letter(0)}
              {yes}
            </button>
          )}
          {one && (
            <button type="button" className="lc-btn lc-dask-also l-focus" data-kind="plain" title={[grantWords(one).folder, grantWords(one).stays].filter(Boolean).join(": ")} {...press(answers[1])}>
              {letter(1)}
              <span className="lc-dask-also-t">
                {YES_WORD} {grantWords(one).short} for this session
              </span>
            </button>
          )}
          <button type="button" className="lc-btn l-focus" data-kind="plain" {...press(answers[no])}>
            {letter(no)}
            {NO_WORD}
          </button>
          <span className="lc-grow" />
          <span className="lc-dask-hint">or say why in the box</span>
        </div>
      )}
    </section>
  );
}
