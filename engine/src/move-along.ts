/*
  What a bot uses that isn't in a move's bundle and goes along all the same (contracts/src/servers.ts MoveAlong): its Telegram bot with the
  customers' chats, and its apps where the person's Composio account is opened by a key. This is the part of the engine that drives the move
  (servers.ts); what each side gives and takes is bot-move.ts, telegram/telegram.ts and apps-composio/service.ts.

  - Before anything moves the target is asked what it takes (settleAlong). What it doesn't, and all of it with a target that is too old to be
    asked, stays where it is, and the plan says so with the reason.
  - What it said it takes is handed over once the bots are frozen here and arriving there, right before the source is told that they are gone
    (handOver). It goes from the one to the other through this engine's memory alone: it holds a token and customers' words, so it is in no file
    of the move's, no log and no error. Asked again after a crash or a lost answer, both sides do the same again.
  - The source keeps all of it until the target has it, and lets go of it at `gone`; where the target is a server, only once the bots are awake
    there, so a server that dies in between leaves this Mac with everything (bot-move.ts handed).
*/
import type { MoveAlong, MoveCarry, MovePlan, MoveTakes, MoveTook } from "../../contracts/src/servers.ts";
import { plainWords } from "./plain-words.ts";

/** One engine's half of it, beside the rest of a move (servers.ts MoveSide). */
export type AlongSide = {
  takes?(p: MoveAlong): MoveTakes | Promise<MoveTakes>;
  carry?(p: { moveId: string; give: MoveTakes; after?: string }): MoveCarry | null | Promise<MoveCarry | null>;
  take?(p: { moveId: string; carry: MoveCarry }): MoveTook | Promise<MoveTook>;
};

/** A sentence another engine says, as this Mac shows it. */
const said = (x: unknown) => (typeof x === "string" ? plainWords(x).replace(/\s+/g, " ").trim().slice(0, 300) || undefined : undefined);
const names = (l: readonly string[]) => (l.length < 2 ? (l[0] ?? "") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);
/** What an engine says to a call it doesn't know (api.ts call). */
const unknownCall = (e: unknown) => e instanceof Error && /^Unknown method\b/.test(e.message);

/**
  A plan as the engine that drives the move goes by it: what the target takes beside the bundle is off `stays`, what it doesn't is there with
  why (`staysWhy`), and what the engines ask of each other is off it. `along`: what to hand over, for the move to keep (MoveState.along); none when there is nothing.
  `lost`: whether an error says that no answer came (servers.ts Lost), which is passed on. A plan that can't go now asks nothing.
*/
export async function settleAlong(plan: MovePlan, target: Pick<AlongSide, "takes">, o: { from: string; to: string; lost: (e: unknown) => boolean }): Promise<{ plan: MovePlan; along?: MoveTakes }> {
  const { along: ask, staysWhy: _w, ...rest } = plan;
  const next: MovePlan = rest;
  if (!plan.can || (!plan.stays && !ask)) return { plan: next };
  const who = plan.bots.length === 1 ? plan.bots[0].name : "one of them";
  let got: MoveTakes = { telegram: [] };
  let why: string | undefined;
  const mine = ask?.telegram?.filter((t) => plan.botIds.includes(t.bot)) ?? [];
  if (mine.length || ask?.apps) {
    try {
      if (!target.takes) throw new Error("Unknown method move.takes");
      const t = await target.takes({ ...(mine.length ? { telegram: mine } : {}), ...(ask?.apps ? { apps: ask.apps } : {}) });
      got = { telegram: (Array.isArray(t?.telegram) ? t.telegram : []).filter((id) => mine.some((x) => x.bot === id)), ...(ask?.apps && (t?.apps === "new" || t?.apps === "same") ? { apps: t.apps } : {}) };
      why = said(t?.why);
    } catch (e) {
      if (o.lost(e)) throw e;
      why = unknownCall(e) ? `Liner Code on ${o.to} is too old to take ${mine.length ? "its Telegram" : "its apps"} along. Update it in Where bots live first.` : `${o.to} couldn't say whether it takes what ${who} uses.`;
    }
  }
  const taken = mine.filter((t) => got.telegram.includes(t.bot)).map((t) => t.name);
  const stays: NonNullable<MovePlan["stays"]> = {};
  const telegram = (plan.stays?.telegram ?? []).filter((n) => !taken.includes(n));
  const apps = (plan.stays?.apps ?? []).filter((n) => !got.apps || !ask?.apps?.names.includes(n));
  if (telegram.length) stays.telegram = telegram;
  if (apps.length) stays.apps = apps;
  if (plan.stays?.connections?.length) stays.connections = plan.stays.connections;
  // An add-on is on for every bot until it is switched off for it: only one that was really used is missed there, and is worth a word.
  const used = plan.stays?.used ?? [];
  if (used.length) stays.used = used;
  if (Object.keys(stays).length) next.stays = stays;
  else delete next.stays;
  const left = telegram.length || apps.length ? (why ?? said(ask?.apart) ?? (telegram.length ? `The Telegram bot of ${names(telegram)} stays on ${o.from}.` : `${names(apps)} ${apps.length === 1 ? "stays" : "stay"} on ${o.from}.`)) : used.length ? `${plan.bots.length === 1 ? who : "One of them"} used ${names(used)} in the last 30 days, which ${used.length === 1 ? "is an add-on" : "are add-ons"} of ${o.from} alone. Switch ${used.length === 1 ? "it" : "them"} off in the bot's settings to go without.` : undefined;
  if (left) next.staysWhy = left;
  // The key goes there for the first time: said before the press, as the others are.
  if (got.apps === "new") next.gives = [...(next.gives ?? []), "Composio"];
  return { plan: next, ...(got.telegram.length || got.apps ? { along: got } : {}) };
}

/**
  What a plan's bots work from and use, as one line to hold a later plan against (servers.ts asPlanned, bot-move.ts out): who goes, the projects that
  have to be there, and what stays or goes along. Nothing of it is made anew with each plan. An add-on that is only on isn't among it.
*/
export const usesOf = (p: MovePlan) => JSON.stringify([[...p.botIds].sort(), p.projects.flatMap((x) => (x.ticked ? [] : [x.projectId])).sort(), p.stays?.telegram ?? [], (p.along?.telegram ?? []).map((t) => [t.bot, t.tg]), p.stays?.apps ?? [], Boolean(p.along?.apps), [...(p.stays?.used ?? [])].sort()]);

/** The most calls one hand-over makes: a source that never says it is done isn't asked for ever. */
const MOST = 10_000;

/**
  Hands over what the target said it takes. `took`: what it has now. `no`: one of them refused, in words, and nothing is awake yet, so the move
  is undone. Neither: the source holds nothing for this move, which it says itself at the next step. A lost answer (`lost`) is thrown as it is.
*/
export async function handOver(moveId: string, give: MoveTakes, source: Pick<AlongSide, "carry">, target: Pick<AlongSide, "take">, lost: (e: unknown) => boolean): Promise<{ took?: MoveTook; no?: string }> {
  try {
    let took: MoveTook | undefined;
    let after: string | undefined;
    for (let n = 0; n < MOST; n++) {
      const carry = await source.carry!({ moveId, give, ...(after === undefined ? {} : { after }) });
      if (!carry) return {};
      took = await target.take!({ moveId, carry });
      if (typeof carry.next !== "string" || !carry.next) return { took: { ...(took?.telegram?.length ? { telegram: took.telegram.map(String) } : {}), ...(took?.apps ? { apps: true as const } : {}) } };
      after = carry.next;
    }
    throw new Error("What goes along never came to an end.");
  } catch (e) {
    if (lost(e)) throw e;
    return { no: said(e instanceof Error ? e.message : String(e)) ?? "What it uses couldn't go along." };
  }
}
