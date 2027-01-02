/*
  How much of a bot's chat is drawn. The chat never ends, and one of a year's messages took half a second to open and as long at every
  send with all of it on the page, so it opens with its newest turns and Show earlier brings more. Always whole turns, and never a cut
  through what stands as one: the work it started together and what it read in one app are drawn at the first of them (page-words.ts
  workGroups, app-words.ts readGroups), so a group cut in two would lose its card. No React, so the tests run it
  (engine/test/bots-drawn-turns.test.ts); use-drawn.ts keeps the cut for the page.
*/
import type { BotPlan, BotTask, Item } from "../../../../contracts/src/index.ts";
import { anyWaits } from "./telegram/customer-words.ts";

type Said = { id: string; turn: number };

const turnsIn = (items: readonly Said[]) => [...new Set(items.map((x) => x.turn))].sort((a, b) => a - b);

/** How many turns a chat opens with, and how many more Show earlier brings. */
export const DRAWN = 60;

/**
  The turn to draw from so that the newest `count` turns show, or everything down from the turn `upTo`, whichever is more; nothing when
  that is all there is. `groups`: the lists of items that stand on one card or line, each by its first item.
*/
export function drawnFrom(items: readonly Said[], count: number, o: { upTo?: number; groups?: readonly (readonly Said[])[] } = {}): number | undefined {
  const turns = turnsIn(items);
  if (turns.length <= count) return undefined;
  let from = Math.min(turns[turns.length - count], o.upTo ?? Infinity);
  // Taken back until it splits none: a group taken in whole can bring another with it.
  const groups = (o.groups ?? []).map((g) => g.map((x) => x.turn)).filter((g) => g.some((t) => t !== g[0]));
  for (let split: number[] | undefined; (split = groups.find((g) => g.some((t) => t < from) && g.some((t) => t >= from))); ) from = Math.min(...split);
  return from > turns[0] ? from : undefined;
}

/**
  The first turn with a card that waits for the person still: what the bot's face says it waits for (words.ts botWaits) is there as the
  chat opens, however much was said since. Left out of it, nothing on the page said what it asked, and words sent to it answered a
  question nobody saw. A routine it only offers is left out, as its face says nothing of one.
*/
export function waitsFrom(items: readonly Item[], plans: readonly BotPlan[], tasks: readonly BotTask[]): number | undefined {
  const asked = tasks.filter((t) => t.ask && t.state === "line" && !t.helper);
  const newest = new Map(items.flatMap((x) => (x.kind === "customerask" ? [[x.customer, x.id] as const] : [])));
  const waits = (x: Item) =>
    x.kind === "question" || x.kind === "skilloffer" || x.kind === "tooloffer" || x.kind === "botmake" || x.kind === "botproposal" || x.kind === "appask" || x.kind === "appoffer" || x.kind === "deskask" ? x.state === "asking"
    : x.kind === "customerask" ? newest.get(x.customer) === x.id && anyWaits([x])
    : x.kind === "botplan" ? plans.some((p) => p.id === x.planId && p.state === "asking") || asked.some((t) => t.planIn && t.planId === x.planId)
    : x.kind === "work" && asked.some((t) => t.id === x.taskId);
  const turns = items.filter(waits).map((x) => x.turn);
  return turns.length ? Math.min(...turns) : undefined;
}

/** As drawnFrom, with `DRAWN` turns more than `from` shows now. */
export const earlierThan = (items: readonly Said[], from: number, groups: readonly (readonly Said[])[]) => drawnFrom(items, turnsIn(items).filter((t) => t >= from).length + DRAWN, { groups });

/** What is drawn of a chat from that turn on; the same list when that is all of it. */
export const drawnOf = <T extends Said>(items: T[], from: number | undefined): T[] => (from !== undefined && items.some((x) => x.turn < from) ? items.filter((x) => x.turn >= from) : items);
/** Whether a cut still has something under it. A chat taken back past it (its last turns let go) would show nothing at all, so it is worked out anew. */
export const cutHolds = (items: readonly Said[], from: number | undefined) => from === undefined || !items.length || items.findLast((x) => x.turn >= from) !== undefined;
