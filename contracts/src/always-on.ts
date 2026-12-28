/*
  Always on: a bot of the person's lives on a computer that stays awake, so it goes on with this Mac off, and the same chat is on this
  Mac and on their phone (contracts/src/phone.ts). Nothing moves as a Mac goes down, which has seconds for it, or none: the bots live there
  before, all the time.

  The Mac's engine looks after it (engine/src/always-on.ts). Once there is a computer that suits it, a server of the person's or one at
  Instabox on a paid plan, their bots go there by themselves, each at a quiet moment, by the same move the person can press
  (contracts/src/servers.ts): frozen here first, awake there last, so never on both. A bot goes by itself only where it loses nothing by it.
  Whatever would be missing there keeps it here, with the reason, and it goes once that is mended.

  Their chats and the keys they think with leave this Mac with them, so the person is told before the first one goes: as they add the
  computer, or, for one that was there before this, by one card with one press (BotServer.told). A bot they switch off stays here
  (Bot.staysHere) until they switch it on again.
*/
import type { BotFace } from "./bots.ts";

/** Why no computer of theirs keeps bots on now. `none`: there is none; `plan`: it is at Instabox on the free plan, which can't stay on; `told`: one suits, and the person hasn't been told yet; `off`: they turned it off (Settings.alwaysOn). */
export type AlwaysOnLacks = "none" | "plan" | "told" | "off";

/** What a bot that stays here for now waits for. `signin`: its tool's sign-in there; `lose`: something it uses can't go along; `cant`: its model or project can't be used there; `quiet`: only a quiet moment; `away`: that computer doesn't answer. */
export type AlwaysOnWait = "quiet" | "away" | "signin" | "lose" | "cant";
/**
  How one bot stands. `on`: it lives there; `moving`: on its way, or, with `why`, coming back to this Mac; `waits`: it will go by itself (`wait` says after what, `why` in one sentence);
  `here`: the person wants it here, or there is no computer for it.
*/
export type AlwaysOnBot = { id: string; is: "on" | "moving" | "waits" | "here"; wait?: AlwaysOnWait; why?: string; /** The tool to sign in to there, for `signin`. */ tool?: { id: "claude" | "codex"; label: string } };

/** Always on as the Mac's engine has it now. */
export type AlwaysOn = {
  /** The computer bots live on: the person's pick, else the first that suits. Named also while something is still missing (`lacks`). */
  home?: { serverId: string; name: string; /** It never pauses. An Instabox computer on a paid plan that still does wakes as it is written to, but no routine wakes it with this Mac off. */ staysOn: boolean; /** Its id at Instabox (InstaboxBox.id), for one that is there. */ box?: string };
  lacks?: AlwaysOnLacks;
  bots: AlwaysOnBot[];
  /** Messages the person wrote to a bot while it moved, kept here until it is there. `failed`: its answer was lost, so it isn't sent again by itself. */
  held: { id: string; botId: string; text: string; at: number; failed?: string }[];
  /** What went by itself and hasn't been put away: for one quiet card. */
  went?: { serverId: string; name: string; bots: { id: string; name: string; face: BotFace }[]; at: number };
};

/** What the pop-up over the switch says before the person presses Keep on. */
export type AlwaysOnPlan = {
  home?: { serverId: string; name: string };
  lacks?: AlwaysOnLacks;
  /** The bots that would go, and those that stay with why. */
  go: { id: string; name: string; face: BotFace }[];
  stay: { id: string; name: string; face: BotFace; why: string; wait: AlwaysOnWait; tool?: { id: "claude" | "codex"; label: string } }[];
  /** The keys of this Mac's that go with them for the first time, by name. */
  gives: string[];
  /** Add-ons of this Mac's that are on for those that go and stay here, by name. None of them used one lately, so it keeps none of them. */
  leaves?: string[];
};

export type AlwaysOnEvent = { type: "alwaysOn"; state: AlwaysOn };
export type AlwaysOnRpc = {
  "alwaysOn.state": [Record<string, never>, AlwaysOn];
  /** What a press on Keep on takes: for one bot, or for all of them (no botId). */
  "alwaysOn.plan": [{ botId?: string }, AlwaysOnPlan];
  /** The person's yes: for one bot or for all, on `serverId` or the home there is. It counts as told (BotServer.told), and takes Bot.staysHere away. They go one by one from here. For one of several, on a computer they weren't told of before, only that one goes: Settings.alwaysOn then says that the others don't by themselves. */
  "alwaysOn.on": [{ botId?: string; serverId?: string }, AlwaysOn];
  /** Switched off for one bot: it comes back to this Mac, or never goes, and stays. */
  "alwaysOn.off": [{ botId: string }, AlwaysOn];
  /** Whether bots go by themselves at all (Settings.alwaysOn), and which computer they live on. */
  "alwaysOn.set": [{ auto?: boolean; serverId?: string }, AlwaysOn];
  /** The card of what went by itself is put away. */
  "alwaysOn.seen": [Record<string, never>, null];
  /** A message to a bot that is on its way (Bot.lives leaving or arriving): kept, and sent once it is there, or here if the move fails. */
  "alwaysOn.hold": [{ botId: string; text: string; files?: { name: string; data: string }[] }, { id: string }];
  /** A held message is taken out, or one that failed is sent after all. */
  "alwaysOn.held": [{ id: string; do: "drop" | "send" }, null];
};
