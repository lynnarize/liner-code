/*
  The words and rules of Instabox's screens (settings/Instabox.tsx, InstaboxParts.tsx, Computers.tsx), kept apart from their React so a
  test can read them with plain Node: what a size and a plan cost, which choices a plan has, the warning about bots on the free plan and
  why, how a computer stands, what each step of making one says, and the one thing to do when making one stops. The contract is
  contracts/src/instabox.ts. Prices are Instabox's own list prices, said as "about": what a month really cost is asked of it.
*/
import { botsSuit, INSTABOX_SIZES, instaboxHour, type InstaboxAccount, type InstaboxBox, type InstaboxProblem, type InstaboxSize, type InstaboxState, type InstaboxStepKey, type InstaboxTier } from "../../../../contracts/src/instabox.ts";
import { point } from "../lang.ts";
import { andList } from "../list-words.ts";
import type { EnvState } from "./environments.ts";

export const TIERS: Record<InstaboxTier, string> = { free: "Free plan", pro: "Pro plan", builder: "Builder plan", team: "Team plan", enterprise: "Enterprise plan" };

/** A size's name and its memory, as the pop-up's tiles say them. */
export function sizeWords(id: InstaboxSize): { cores: string; memory: string; short: string } {
  const s = INSTABOX_SIZES.find((x) => x.id === id)!;
  const gb = s.memMiB / 1024;
  return { cores: `${s.vcpus} cores`, memory: `${gb} GB memory`, short: `${s.vcpus} cores, ${gb} GB` };
}

/** A month in hours, as a cloud's price list counts one. */
const MONTH_H = 730;
/** What the computer in the form costs, in the pop-up's foot. The free plan pays nothing, and rests after a while at work: how long grows with use, so no number is given here. */
export function priceLine(tier: InstaboxTier, size: InstaboxSize, staysOn: boolean): string {
  if (tier === "free") return "Free on your plan. It rests after a few hours at work.";
  if (staysOn) return `About $${Math.round(instaboxHour(size) * MONTH_H)} a month, on Instabox’s bill.`;
  return `About ${point(String(Math.round(instaboxHour(size) * 1000) / 10))}¢ an hour while awake.`;
}

/** What is picked in New computer; `sized`: the person picked the size themselves. */
export type Form = { size: InstaboxSize; sized: boolean; staysOn: boolean };
export const canSize = (a: Pick<InstaboxAccount, "sizes">, size: InstaboxSize) => a.sizes.includes(size);
/** What the form starts on: the middle size, or the first one the plan has. */
export const firstForm = (a: Pick<InstaboxAccount, "sizes">): Form => ({ size: canSize(a, "medium") ? "medium" : (a.sizes[0] ?? "medium"), sized: false, staysOn: false });
/**
  It stays on, or it sleeps, picked. One that stays on is paid for around the clock, so while no size was picked it goes to the smallest,
  and back to the usual one with It sleeps. A size the person picked is left as it is.
*/
export function withStays(f: Form, on: boolean, a: Pick<InstaboxAccount, "sizes" | "staysOn">): Form {
  if (on && !a.staysOn) return f;
  if (f.sized) return { ...f, staysOn: on };
  return { ...f, staysOn: on, size: on && canSize(a, "small") ? "small" : firstForm(a).size };
}

/** Said in place of Make it when the plan has no room for another, or undefined while it has. */
export function fullLine(a: Pick<InstaboxAccount, "max" | "have">): string | undefined {
  if (a.max === undefined || a.have === undefined || a.have < a.max) return undefined;
  return a.max === 1 ? "Your plan allows 1 computer, and you have it." : `Your plan allows ${a.max} computers, and you have them.`;
}

/* ---------- Bots on the free plan ---------- */

/** The warning where a bot would come to live on a free account's computer: it warns, and never stops anyone. */
export const BOTS_WARN = "Instabox’s free plan is only good for cloud projects. Bots aren’t supported, but you can try.";
/** Why, in plain lines, each true of the free plan by contracts/src/instabox.ts. A last line, with the ways that do suit bots, is drawn by the component, as one of them is a link. */
export const botsWhy = (here: string): string[] => [
  "It pauses after 30 minutes with nothing running, and the free plan can’t switch that off.",
  "It runs 2 hours at a time at first, up to 8 with use, then rests before it can start again.",
  `Nothing there can wake it, so a bot’s routine waits until ${here} is awake to wake it.`,
  "A coding session is fine: it wakes when you send a message, and its files stay.",
];
type Known = Pick<InstaboxState, "account" | "boxes"> | undefined;
/** The Instabox computer a server or a computer of the list is, if it is one. */
export const boxOf = (s: Known, id: string | undefined): InstaboxBox | undefined => (id ? s?.boxes.find((b) => b.serverId === id || b.computerId === id || b.id === id) : undefined);
/** Whether bots on that server want the warning: it is an Instabox computer, and its account is known to be a free one. With no account here nothing is claimed. */
export const warnBots = (s: Known, serverId: string | undefined): boolean => Boolean(boxOf(s, serverId)) && s?.account !== undefined && !botsSuit(s.account);

/* ---------- One computer ---------- */

/** It can't work now, and using it wakes it. */
export const sleeps = (b: Pick<InstaboxBox, "stands"> | undefined) => b?.stands === "asleep" || b?.stands === "off" || b?.stands === "sleeping";
/** It can't be woken now, whoever asks: the free plan rests it. `why` says so. A `why` with no time is only something to know. */
export const rests = (b: Pick<InstaboxBox, "until"> | undefined, now = Date.now()) => b?.until !== undefined && b.until > now;
const STANDS: Record<InstaboxBox["stands"], EnvState> = {
  making: { word: "Being made", mark: "working" },
  awake: { word: "Awake", mark: "done" },
  sleeping: { word: "Going to sleep", mark: "stopped" },
  asleep: { word: "Asleep", mark: "stopped" },
  waking: { word: "Waking up", mark: "working" },
  off: { word: "Off", mark: "stopped" },
  gone: { word: "Not in your account any more", mark: "stopped" },
  elsewhere: { word: "In another account", mark: "stopped" },
  error: { word: "Something is wrong", mark: "stopped" },
};
/** How it stands, for its card on the map and its page. Its own word goes before its link's, which is down whenever it sleeps. */
export const boxState = (b: InstaboxBox): EnvState => STANDS[b.stands];
/** Whether it was set up to its end: sessions run there and bots can live there. One left half way can be gone on with. */
export const isSetUp = (b: InstaboxBox) => b.setUp === true;
/** Under its state on its page: why it can't be used, else what works there, or what sleeping means. */
export function boxLine(b: InstaboxBox, working: number): string {
  if (b.stands === "gone") return "It was deleted there. Forget it here.";
  if (b.why) return b.why;
  if (sleeps(b)) return "Files are kept. Using it wakes it.";
  if (b.stands === "making" || b.stands === "waking") return "It takes a moment.";
  return working ? `${working} working there.` : "Nothing works there now.";
}
/**
  One that turned up by itself after the person pressed Stop (InstaboxBox.late): what it costs as it is, since they never saw it made. The
  price is said only while the account is known.
*/
export const lateLine = (b: Pick<InstaboxBox, "size" | "staysOn">, a: Pick<InstaboxAccount, "tier"> | undefined): string => `Instabox made it after you pressed Stop.${a ? ` ${priceLine(a.tier, b.size, b.staysOn)}` : ""}`;
/** The foot of its card on the map. */
export function boxFoot(b: InstaboxBox, working: number): string {
  if (sleeps(b)) return rests(b) ? "Can’t wake yet" : "Wakes when you use it";
  return working ? `${working} running` : b.stands === "awake" ? "Nothing running" : "";
}
/** It belongs to another account than the one connected: nothing can be done with it, or said of it, until that one is connected again. */
export const elsewhere = (b: Pick<InstaboxBox, "stands"> | undefined) => b?.stands === "elsewhere";
/** Under Forget where that account's word is needed first: its bots may still run there, and a copy woken here would be a second one. */
export const ELSEWHERE_FORGET = "Bots live there. Connect its account again first.";
/** Where a bot can be made or moved to: a computer that is set up and still there. One that sleeps is woken for it. */
export const takesBots = (b: InstaboxBox) => isSetUp(b) && b.stands !== "gone" && b.stands !== "elsewhere" && b.stands !== "error" && !rests(b);
/** How it stands as a home for a bot, in New bot and on a bot's own page. */
export const homeNote = (b: InstaboxBox) => (rests(b) && b.why ? b.why : sleeps(b) ? "Asleep. A new bot wakes it." : b.staysOn ? "Always awake" : "Sleeps when nothing runs");
/** What When nothing runs means for a bot there. */
export const idleLine = (staysOn: boolean, here: string) => (staysOn ? "Bots’ routines run day and night." : `Bots’ routines need ${here} awake.`);
/** Under Delete: what goes, or who has to leave first. */
export function deleteLine(names: string[]): string {
  if (names.length) return names.length === 1 ? `${names[0]} lives there. Move it home first.` : `${andList(names)} live there. Move them home first.`;
  return "Its files go too. This can’t be undone.";
}
/** A cost of this month in dollars. */
export const money = (usd: number) => `About $${point(usd.toFixed(2))}`;

/* ---------- Making one ---------- */

/** Each step in the pop-up. A step that is done keeps its name: its tick says so. */
export function makeWords(key: InstaboxStepKey, here: string): string {
  const words: Record<InstaboxStepKey, string> = {
    make: "Making the computer",
    install: "Putting Liner Code on it",
    link: `Linking it to ${here}`,
    tools: "Looking at its agent tools",
  };
  return words[key];
}
export type Fix = "card" | "again" | "finish" | "key" | "open" | "none";
/** Why making one stopped, the one thing to do about it, and, where a computer was made all the same, that it is there. */
export function fixFor(p: InstaboxProblem, name: string): { line: string; made?: string; label: string; do: Fix } {
  const line = p.message;
  const made = p.boxId ? { made: `${name} was made, and is in your list. Finish it later or delete it there.` } : {};
  if (p.kind === "card") return { line, ...made, label: "Add a card", do: "card" };
  if (p.kind === "account") return { line, ...made, label: "Connect again", do: "key" };
  if (p.kind === "package") return { line, ...made, label: "Close", do: "none" };
  if (p.boxId) return { line, ...made, label: "Finish setting up", do: "finish" };
  if (p.kind === "limit") return { line, label: "Open Instabox", do: "open" };
  return { line, label: "Try again", do: "again" };
}
/** What the pop-up shows of a run: none, its steps (or why it stopped), or that the computer is ready. */
export const runMode = (run: InstaboxState["run"]): "none" | "making" | "ready" => (!run ? "none" : run.done ? "ready" : "making");

/** A name as Instabox takes one: small letters, digits and hyphens, from a letter or a digit on, 63 at most. What is typed is turned into one as it is typed. */
export const boxName = (typed: string) => typed.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+/, "").slice(0, 63);
/** The name the form starts with: cloud, or the next of it that no computer here has. */
export function freshName(taken: string[]): string {
  const has = new Set(taken.map((n) => n.toLowerCase()));
  let name = "cloud";
  for (let n = 2; has.has(name); n++) name = `cloud-${n}`;
  return name;
}

/**
  The computers on the map with what Instabox knows of them: a machine it made is one row, whichever of its two parts it has, and one that has
  neither yet (its set-up stopped half way) is a row too, since it is there and can be billed.
*/
export function withBoxes<C extends { id: string }, S extends { id: string }>(rows: { computer?: C; server?: S }[], boxes: readonly InstaboxBox[]): { computer?: C; server?: S; box?: InstaboxBox }[] {
  const out: { computer?: C; server?: S; box?: InstaboxBox }[] = rows.map((r) => ({ ...r }));
  for (const box of boxes) {
    const mine = out.filter((r) => !r.box && ((r.computer && r.computer.id === box.computerId) || (r.server && r.server.id === box.serverId)));
    const [first, ...more] = mine;
    if (!first) {
      out.push({ box });
      continue;
    }
    first.box = box;
    for (const r of more) {
      first.computer ??= r.computer;
      first.server ??= r.server;
      out.splice(out.indexOf(r), 1);
    }
  }
  return out;
}
