/*
  What a live session's card in the sidebar reads from its timeline: the ask one press answers, and its plan's steps. The
  rules are the Wall's (card-live-logic.ts, where plain Node tests them), so a card and a tile answer the same asks the
  same way. A card reads a timeline only while it has something to show from it, so a sidebar of live sessions holds a
  handful of timelines, and lets each go (engine.ts holdItems) once its card is gone or has nothing more to ask.
*/
import { useEffect, useMemo } from "react";
import type { McpAsk, Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { getState, loadItems, rpc, useItemsWhere } from "./engine";
import { answerLedger, cardAskOf, isAskItem, isPlanItem, planStepsOf, type CardCall } from "./card-live-logic";

export { aloneQuestion, answersHere, asksOf, cardAskOf, lastTurnOf, planStepsOf, stepsOf, waitingOn, type Asks } from "./card-live-logic";

export type CardChoice = { label: string; primary?: boolean; send: () => Promise<void> };
/** The ask a session is waiting on, when it may be answered without opening it; otherwise null. */
export type CardAsk = { itemId: string; kind: "approval" | "question"; choices: CardChoice[] } | null;
/** A session's plan, counted: how many steps are done, which one is running (0-based, or null), how many there are. */
export type CardSteps = { done: number; current: number | null; total: number } | null;

/** Fetches a timeline no one has fetched yet, while `id` is set; the reader's hold (useItemsWhere) keeps it up from then on. */
function useLoaded(id: string | undefined) {
  useEffect(() => {
    if (id && !getState().items[id]) void loadItems(id).catch(() => {});
  }, [id]);
}

// The sidebar's cards' answers, by item (card-live-logic.ts answerLedger): a second press on any card for the same item, while
// one is on its way or after the engine took it, sends nothing. The Wall's tiles send their own and are not counted here.
const ledger = answerLedger();

/** Whether a card's buttons for this item stay off: its answer is on its way, or taken and not yet off the stream. */
export const answerHeld = (itemId: string) => ledger.held(itemId);

/** Sends one press's answer. A refusal is said as the Wall says it, in a toast, and never thrown into the card that pressed it. */
function answer(call: CardCall): Promise<void> {
  return ledger.send(call.params.itemId, () =>
    (call.method === "approval.answer" ? rpc("approval.answer", call.params) : rpc("question.answer", call.params)).then(
      () => true,
      (e: unknown) => (toast.error(e instanceof Error ? e.message : String(e)), false),
    ),
  );
}

/** The ask a waiting session's card may answer in place, by the Wall's gate; null otherwise, and then its timeline isn't read. */
export function useCardAsk(t: Thread, appAsk?: McpAsk): CardAsk {
  // An add-on's ask is answered on Liner MCP's card, so the session's own timeline has nothing for this card.
  const id = t.status === "waiting" && !appAsk ? t.id : undefined;
  const items = useItemsWhere(id, isAskItem);
  useLoaded(id);
  const plan = useMemo(() => (id ? cardAskOf(t, items, appAsk) : null), [id, t.status, items, appAsk]);
  return useMemo(() => plan && { itemId: plan.itemId, kind: plan.kind, choices: plan.choices.map((c) => ({ label: c.label, primary: c.primary, send: () => answer(c.call) })) }, [plan]);
}

/** A session's plan counted, read while `on` (a working session's card); null with no plan, or while off. */
export function useCardSteps(threadId: string, on: boolean): CardSteps {
  const id = on ? threadId : undefined;
  const items = useItemsWhere(id, isPlanItem);
  useLoaded(id);
  return useMemo(() => (id ? planStepsOf(items) : null), [id, items]);
}
