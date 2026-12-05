/*
  What a live session's card and its Wall tile read from the session's timeline, with no React and no alias imports, so
  plain Node can test it (engine/test/card-live.test.ts): which item it waits on, whether one press may answer it where
  it shows (the one gate the Wall and the sidebar's cards share), the buttons that answer it, and its plan counted as
  steps. The hooks that load the timeline and send the answers are in card-live.ts.
*/
import type { Item, McpAsk, RpcParams, Thread } from "../../../contracts/src/index.ts";
import { isCommandAsk, NO_WORD, yesWord } from "./ask-words.ts";

type Ask = Extract<Item, { kind: "approval" }>;
type Asked = Extract<Item, { kind: "question" }>;
type Proposal = Extract<Item, { kind: "proposal" }>;
type Mark = Extract<Item, { kind: "turn" }>;
type Question = Asked["questions"][number];

/** What a session's timeline asks you, each the newest of its kind still asking. */
export type Asks = { ask?: Ask; question?: Asked; plan?: Proposal };

/** The items an ask is read from: the asks and the turns' marks (which say where the last turn starts), a view of the timeline that stays the same while a reply streams (engine.ts itemsWhere). */
export const isAskItem = (it: Item) => it.kind === "approval" || it.kind === "question" || it.kind === "proposal" || it.kind === "turn";

/*
  The last turn, as model.ts turnsOf groups the timeline (a turn that carries on the one before it, its mark's `part`, joins
  it), without grouping all of it: it finds where the last group starts, the newest turn whose first mark isn't a part, and
  keeps what's from there on, turn by turn. The Wall's tile and the sidebar's card both read their asks from it, so an older
  turn's question left asking is never offered over what the session waits on now.
*/
export function lastTurnOf(items: Item[]): Item[] {
  if (!items.length) return [];
  const first = new Map<number, Mark | null>();
  for (const it of items) {
    const had = first.get(it.turn);
    if (had === undefined) first.set(it.turn, it.kind === "turn" ? it : null);
    else if (had === null && it.kind === "turn") first.set(it.turn, it);
  }
  const turns = [...first.keys()].sort((a, b) => b - a);
  const start = turns.find((n) => !first.get(n)?.part) ?? turns[turns.length - 1];
  const kept = items.filter((x) => x.turn >= start);
  return turns.filter((n) => n >= start).reverse().flatMap((n) => kept.filter((x) => x.turn === n));
}

/** The newest approval, question and plan still asking, in the items given (the Wall gives its last turn's). */
export function asksOf(items: Item[]): Asks {
  return {
    ask: items.findLast((x): x is Ask => x.kind === "approval" && x.state === "asking"),
    question: items.findLast((x): x is Asked => x.kind === "question" && x.state === "asking"),
    plan: items.findLast((x): x is Proposal => x.kind === "proposal" && x.state === "asking"),
  };
}

/** The one thing a waiting session shows it waits on: a step to allow before a question, a question before a plan; nothing while it doesn't wait. */
export function waitingOn(t: Thread, asks: Asks): Asks {
  if (t.status !== "waiting") return {};
  if (asks.ask) return { ask: asks.ask };
  if (asks.question) return { question: asks.question };
  return asks.plan ? { plan: asks.plan } : {};
}

/** A step that's high risk is read whole in the session (its command, what can't be undone), and so is an add-on's install card: neither is answered from a card. */
export const answersHere = (ask: Ask) => ask.risk !== "high" && !ask.addon;

/** Only a question asked alone is answered in one press; several open the session, as a high-risk step does. */
export const aloneQuestion = (asked: Asked | undefined): Question | undefined => (asked?.questions.length === 1 ? asked.questions[0] : undefined);

/** The most choices a card draws: more than this and the question is read in the session. */
export const CARD_CHOICES = 3;

/** One press's answer, as the call that sends it. */
export type CardCall = { method: "approval.answer"; params: RpcParams<"approval.answer"> } | { method: "question.answer"; params: RpcParams<"question.answer"> } | { method: "proposal.answer"; params: RpcParams<"proposal.answer"> };
/** A card's ask before its buttons are wired to the engine: the same shape as card-live.ts CardAsk, with each press as its call. */
export type CardAskPlan = { itemId: string; kind: "approval" | "question" | "plan"; choices: { label: string; primary?: boolean; call: CardCall }[] } | null;

/** A plan's yes, in the words of the plan docked on the message box (Timeline.tsx Proposal), where its Not this is NO_WORD too. */
export const PLAN_YES = "Approve and start";

/*
  A plan's answer from a card or a tile, the call the docked plan's own buttons send (Ask.tsx useDockAsk's answerPlan) with
  the box empty and no step edited: a yes that takes the plan as proposed, or a plain no with no changes. Edit steps and
  words to send back are the session's.
*/
export const planCall = (threadId: string, itemId: string, approve: boolean): CardCall => ({ method: "proposal.answer", params: { threadId, itemId, approve } });

/*
  The ask a card may answer in place, by the Wall's own gate, or null when it opens the session instead: an approval
  that isn't high risk or an add-on's gives the chat's own pair (ask-words.ts: Run it or Allow, and Not this); a question asked alone gives its options, when it has one to
  three; a plan the docked plan's own pair, Approve and start and Not this (the owner, 2026-12-05), its steps edited in the
  session. An add-on's own ask (Liner MCP's card, `appAsk`) and a session that doesn't wait give null.
*/
export function cardAskOf(t: Thread, items: Item[], appAsk?: McpAsk): CardAskPlan {
  if (appAsk) return null;
  const { ask, question, plan } = waitingOn(t, asksOf(lastTurnOf(items)));
  if (ask) {
    if (!answersHere(ask)) return null;
    const call = (allow: boolean): CardCall => ({ method: "approval.answer", params: { threadId: t.id, itemId: ask.id, allow } });
    return { itemId: ask.id, kind: "approval", choices: [{ label: yesWord(isCommandAsk(ask)), primary: true, call: call(true) }, { label: NO_WORD, call: call(false) }] };
  }
  if (plan) return { itemId: plan.id, kind: "plan", choices: [{ label: PLAN_YES, primary: true, call: planCall(t.id, plan.id, true) }, { label: NO_WORD, call: planCall(t.id, plan.id, false) }] };
  const q = aloneQuestion(question);
  if (!question || !q || !q.options.length || q.options.length > CARD_CHOICES) return null;
  return {
    itemId: question.id,
    kind: "question",
    choices: q.options.map((o, i) => ({ label: o.label, primary: i === 0 || undefined, call: { method: "question.answer", params: { threadId: t.id, itemId: question.id, answers: { [q.question]: o.label } } } })),
  };
}

/*
  The answers a card has sent, by item: one on its way, or one the engine took, is never sent again. An answer taken stays
  held after the call returns, because the item's new state reaches the card a moment later on the stream, and until then
  the card still shows it asking (its buttons stay off rather than offering a second press that the engine refuses). Item
  ids are never reused, so a held one is let go of only by the card no longer showing that item.
*/
export function answerLedger() {
  const going = new Set<string>();
  const taken = new Set<string>();
  return {
    /** Sends an item's answer once; `go` says whether the engine took it, and a refused one may be pressed again. */
    async send(itemId: string, go: () => Promise<boolean>) {
      if (going.has(itemId) || taken.has(itemId)) return;
      going.add(itemId);
      try {
        if (await go()) taken.add(itemId);
      } finally {
        going.delete(itemId);
      }
    },
    /** Its answer is on its way or was taken: its buttons stay off. */
    held: (itemId: string) => going.has(itemId) || taken.has(itemId),
  };
}

// A plan counted: the engine counts it for the card (Thread.steps), by these rules from contracts, said here with the rest of the card's rules.
export { isPlanItem, planStepsOf, stepsOf, type Steps } from "../../../contracts/src/plan-steps.ts";
