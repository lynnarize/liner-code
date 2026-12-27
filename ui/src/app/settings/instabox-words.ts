/*
  The words and rules of Instabox's screens (settings/Instabox.tsx, InstaboxParts.tsx, Computers.tsx), kept apart from their React so a
  test can read them with plain Node: what a size and a plan cost, which choices a plan has, the warning about bots on the free plan and
  why, how a computer stands, what each step of making one says, and the one thing to do when making one stops. The contract is
  contracts/src/instabox.ts. Prices are Instabox's own list prices, said as "about": what a month really cost is asked of it.
*/
import type { Computer, Endpoint } from "../../../../contracts/src/index.ts";
import { botsSuit, INSTABOX_IDLE_SEC, INSTABOX_SIZES, instaboxHour, type InstaboxAccount, type InstaboxBox, type InstaboxOther, type InstaboxProblem, type InstaboxSize, type InstaboxSpec, type InstaboxState, type InstaboxStepKey, type InstaboxTier } from "../../../../contracts/src/instabox.ts";
import { LOCALE, point } from "../lang.ts";
import { andList } from "../list-words.ts";
import { REVOKE, type EnvState } from "./environments.ts";

export const TIERS: Record<InstaboxTier, string> = { free: "Free plan", pro: "Pro plan", builder: "Builder plan", team: "Team plan", enterprise: "Enterprise plan" };

/** What one has, whatever its size, as the pop-up's tiles and its page say it. */
export function specWords(s: InstaboxSpec): { cores: string; memory: string; short: string } {
  const gb = point(String(Math.round((s.memMiB / 1024) * 10) / 10));
  const cores = s.vcpus === 1 ? "1 core" : `${s.vcpus} cores`;
  const type = (s.gpuType ?? "").toUpperCase();
  const gpu = !s.gpus ? "" : s.gpus === 1 ? (type ? `${type} GPU` : "1 GPU") : type ? `${s.gpus} ${type} GPUs` : `${s.gpus} GPUs`;
  return { cores, memory: `${gb} GB memory`, short: gpu ? `${cores}, ${gb} GB, ${gpu}` : `${cores}, ${gb} GB` };
}
export const sizeWords = (id: InstaboxSize) => specWords(INSTABOX_SIZES.find((x) => x.id === id)!);

/** A month in hours, as a cloud's price list counts one. */
const MONTH_H = 730;
/** What a computer costs, in the pop-up's foot and beside one that can be added. The free plan pays nothing, and rests after a while at work: how long grows with use, so no number is given here. Nor for a GPU, whose price is Instabox's to say. */
export function priceLine(tier: InstaboxTier, size: InstaboxSize | InstaboxSpec, staysOn: boolean): string {
  if (tier === "free") return "Free on your plan. It rests after a few hours at work.";
  if (typeof size !== "string" && size.gpus) return staysOn ? "Billed by Instabox day and night. A GPU costs more." : "Billed by Instabox while awake. A GPU costs more.";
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
export const lateLine = (b: Pick<InstaboxBox, "spec" | "staysOn">, a: Pick<InstaboxAccount, "tier"> | undefined): string => `Instabox made it after you pressed Stop.${a ? ` ${priceLine(a.tier, b.spec, b.staysOn)}` : ""}`;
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
const timeOf = (at: number) => new Date(at).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });
/** The day of it, or nothing where that is today. */
const dayOf = (at: number, now: number) => (new Date(at).toDateString() === new Date(now).toDateString() ? undefined : new Date(at).toLocaleDateString(LOCALE, { day: "numeric", month: "short" }));
/** When Instabox deletes one by itself: whoever made it set it so. */
export function endsLine(at: number, now = Date.now()): string {
  const day = dayOf(at, now);
  return day ? `Deletes itself on ${day} at ${timeOf(at)}` : `Deletes itself at ${timeOf(at)}`;
}
/** Said wherever a bot would come to live on such a one. */
export function endsBots(name: string, at: number, now = Date.now()): string {
  const day = dayOf(at, now);
  return day ? `${name} deletes itself on ${day} at ${timeOf(at)}, with every bot there.` : `${name} deletes itself at ${timeOf(at)}, with every bot there.`;
}
/** Its sessions can't run there though it is set up (InstaboxBox.apart): in a word on the map, and on its page and in the place picker as a sentence, with the way back. */
export function apartWords(apart: "taken" | "lost", here: string): { short: string; line: string; note: string; action: string } {
  if (apart === "taken") return { short: "Used by another computer", line: "Another computer uses it for sessions.", note: "Use it here, and that one can’t any more.", action: "Use it here" };
  return { short: "Not linked any more", line: `It isn’t linked to ${here} any more.`, note: "Your sessions can’t run there until it is.", action: "Link it again" };
}
/** The person's keys a computer was given, as a sentence names them. */
export const keysGiven = (c: Pick<Computer, "endpoints" | "opencodeGo">, endpoints: readonly Pick<Endpoint, "id" | "label">[]): string[] => [...c.endpoints.map((id) => endpoints.find((e) => e.id === id)?.label ?? id), ...(c.opencodeGo ? ["your OpenCode Go key"] : [])];
/** Under Forget once it is pressed: what becomes of the keys it was given. An awake one gives them up. One that sleeps, or another account's, keeps them. */
export const forgetKeys = (keys: string[], kept: boolean, asleep: boolean): string => (!kept ? `Forget also removes what it was given: ${andList(keys)}.` : asleep ? `It sleeps, so what it was given stays on it: ${andList(keys)}.` : `What it was given stays on it: ${andList(keys)}. ${REVOKE}`);
/** Under It sleeps on its page: after how long. One of the person's own waits as long as they set it to. */
export function idleHint(idle: number | undefined): string {
  const n = Math.max(1, Math.round((idle ?? INSTABOX_IDLE_SEC) / 60));
  return n === 1 ? "After 1 minute" : `After ${n} minutes`;
}
/** Under Delete: what goes, or who has to leave first. One the person made themselves had their own things on it before Liner Code came. */
export function deleteLine(names: string[], yours?: boolean): string {
  if (names.length) return names.length === 1 ? `${names[0]} lives there. Move it home first.` : `${andList(names)} live there. Move them home first.`;
  return yours ? "The whole computer goes, with all you have on it. This can’t be undone." : "Its files go too. This can’t be undone.";
}
/** A cost of this month in dollars. */
export const money = (usd: number) => `About $${point(usd.toFixed(2))}`;

/* ---------- One you have there already ---------- */

/** Over the list of the account's own computers: what a press on one does. In a workspace with others theirs are in it too, and Instabox doesn't say which. */
/** In a workspace with others, before one is used or made there: what is put on it is theirs to open too, but for one that Instabox says is private. */
export const SHARED_OPEN = "People in your workspace may be able to open it, with the files and keys you put there.";
export function yoursLine(n: number, shared: boolean | undefined): string {
  if (shared) return "Your workspace’s computers, other people’s too. Pick one that is yours. What is on it stays as it is.";
  return n === 1 ? "You have this one at Instabox already. Liner Code sets itself up on it, and what is on it stays as it is." : "You have these at Instabox already. Liner Code sets itself up on the one you pick, and what is on it stays as it is.";
}
/** Under its name: what it has, how it stands, and in a shared workspace that it is the person's alone. Why it can't be used now goes under that. */
export const otherLine = (o: InstaboxOther, shared?: boolean) => [specWords(o.spec).short, STANDS[o.stands].word, shared && o.private ? "Only you can open it" : ""].filter(Boolean).join(" · ");
/** One that is in the list here and was left half way, which can be gone on with. */
export const halfWay = (boxes: readonly InstaboxBox[]) => boxes.find((b) => !isSetUp(b) && !["making", "gone", "elsewhere", "error"].includes(b.stands));

/* ---------- Making one ---------- */

/** Each step in the pop-up. A step that is done keeps its name: its tick says so. `there`: the computer was there already, so the first one only wakes it. */
export function makeWords(key: InstaboxStepKey, here: string, there?: boolean): string {
  const words: Record<InstaboxStepKey, string> = {
    make: there ? "Waking the computer" : "Making the computer",    install: "Putting Liner Code on it",
    link: `Linking it to ${here}`,
    tools: "Looking at its agent tools",
  };
  return words[key];
}
export type Fix = "card" | "again" | "finish" | "take" | "key" | "open" | "none";
/** Why making one stopped, the one thing to do about it, and, where a computer was made all the same or was there before, that it is in the list. */
export function fixFor(p: InstaboxProblem, name: string, there?: boolean): { line: string; made?: string; label: string; do: Fix } {
  const line = p.message;
  const made = p.boxId ? { made: there ? `${name} is in your list. Finish it later, or forget it there.` : `${name} was made, and is in your list. Finish it later or delete it there.` } : {};
  if (p.kind === "taken") return { line, made: "Use it here, and that one can’t any more. What is on it stays.", label: "Use it here", do: "take" };
  if (p.kind === "gone") return { line, made: "Forget it in your list.", label: "Close", do: "none" };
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
