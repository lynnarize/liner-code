/*
  The page's own words: how a bot stands, when something was said, and what is wrong when there is no way in. What the door writes comes in
  the language of the Mac's app already, and what a bot or a person wrote stays as it is.
  No React here, so plain Node can test it (engine/test/phone-page-words.test.ts).
*/
import type { PhoneBot, PhoneItem } from "../../../contracts/src/phone.ts";
import { locale } from "../app/lang.ts";
import { hhmm, whenText } from "../app/when.ts";
import type { Out } from "./outbox.ts";
import type { Press, View, Way } from "./store.ts";

/* ---------- When ---------- */

const dayOf = (at: number) => {
  const d = new Date(at);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
const daysAgo = (at: number, now: number) => Math.round((dayOf(now) - dayOf(at)) / 86_400_000);
const date = (at: number, now: number, month: "short" | "long") => whenText(at, locale("en-GB"), { day: "numeric", month, ...(new Date(at).getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }) });
const weekday = (at: number) => whenText(at, locale("en-GB"), { weekday: "long" });

/** At a row's end in the list: "21:42", "Yesterday", "Friday", "2 Dec". */
export function rowWhen(at: number, now = Date.now()): string {
  const days = daysAgo(at, now);
  return days <= 0 ? hhmm(at) : days === 1 ? "Yesterday" : days < 7 ? weekday(at) : date(at, now, "short");
}
/** Over what was said: "Today 17:40", "Friday 08:23", "2 December 10:12". */
export function lineWhen(at: number, now = Date.now()): string {
  const days = daysAgo(at, now);
  const day = days <= 0 ? "Today" : days === 1 ? "Yesterday" : days < 7 ? weekday(at) : date(at, now, "long");
  return `${day} ${hhmm(at)}`;
}

/* ---------- How it stands ---------- */

/** The computer's name, or what to call it before the page knows. */
const at = (computer: string) => computer || "your computer";
const At = (computer: string) => computer || "Your computer";

/** What stands under a bot's name in the list. `lit`: it waits for the person. */
export function rowLine(b: PhoneBot): { text: string; lit?: true } {
  if (b.now === "away") return { text: "On your Mac" };
  if (b.now === "needs") return { text: b.last ? `Asks: ${b.last}` : "Asks you something", lit: true };
  if (b.now === "working") return { text: "Working…" };
  if (b.now === "paused") return { text: "Paused" };
  return { text: b.last ?? "Nothing said yet" };
}
/** The line under its name over its chat. Whatever is wrong with the way comes first, as nothing else can be known then. */
export function chatLine(b: PhoneBot, way: Way, computer: string): string {
  if (way !== "up") return wayLine(way, computer);
  return b.now === "needs" ? "Waits for your answer" : b.now === "working" ? "Working…" : b.now === "paused" ? "Paused" : "Always on";
}
export const wayLine = (way: Exclude<Way, "up">, computer: string): string => (way === "offline" ? "No internet on this phone" : way === "barred" ? "This phone needs a new picture" : way === "waking" ? `Waking ${at(computer)}…` : `${At(computer)} doesn’t answer`);

/** What a phone knows that isn't let through any more: it may have been another one that was removed, or this one. */
const ANEW = "The way in was made anew, as it is when a phone is removed. On your Mac, open Your phone under Where bots live, and point this phone’s camera at a new picture.";
/** The card over the message box while a message can't go: why, and what becomes of what is written. Nothing for a computer that only wakes: that is short, and said under the name. */
export function boxNote(b: PhoneBot, way: Way, computer: string): { title: string; text: string } | undefined {
  if (way === "offline") return { title: "No internet on this phone", text: `What you write goes to ${b.name} once it is back.` };
  if (way === "barred") return { title: "This phone needs a new picture", text: ANEW };
  if (way === "away") return { title: `${At(computer)} doesn’t answer`, text: `It is tried again by itself. What you write goes to ${b.name} once it answers.` };
  if (b.now === "paused") return { title: `${b.name} is paused`, text: "Turn it on again on your Mac, and it reads what you write." };
  return undefined;
}

/** A page of its own, where there is no list to show. */
export function gateWords(v: Pick<View, "at" | "way" | "computer">): { title: string; text: string } | undefined {
  if (v.at === "stranger") return { title: "This phone isn’t added", text: "On your Mac, open Where bots live in Liner Code and press Add by Your phone. Then point this phone’s camera at the picture." };
  if (v.at === "removed") return { title: "This phone was removed", text: "It can’t open your bots any more. To add it again, open Where bots live in Liner Code on your Mac, press Add by Your phone, and point this phone’s camera at the picture." };
  if (v.at === "shut") return { title: "This browser can’t stay added", text: "It keeps no cookies, as a private window does. Make a new picture on your Mac, and open it in an ordinary window of Safari or Chrome." };
  if (v.way === "offline") return { title: "No internet on this phone", text: "Your bots are here again once it is back." };
  if (v.way === "barred") return { title: "This phone needs a new picture", text: ANEW };
  if (v.way === "waking") return { title: `Waking ${at(v.computer)}…`, text: "This can take up to a minute." };
  if (v.way === "away") return { title: `${At(v.computer)} doesn’t answer`, text: "It is tried again by itself. If it stays like this, look at it on your Mac under Where bots live." };
  return undefined;
}

/* ---------- What the person sent ---------- */

/** Under a message that isn't in the chat yet: nothing while all is well. */
export function outLine(o: Out, way: Way, computer: string): { text: string; wrong?: true; /** Only after a moment: most are there before it could be read. */ late?: true } | undefined {
  if (o.is === "there") return undefined;
  if (o.is === "no") return { text: o.why ?? "It didn’t go.", wrong: true };
  if (o.is === "lost") return { text: "Looking whether it arrived…" };
  if (o.is === "waits" && way === "offline") return { text: "Goes once the internet is back" };
  if (o.is === "waits" && way !== "up") return { text: `Goes once ${at(computer)} answers` };
  return { text: "Sending…", late: true };
}

/* ---------- Cards ---------- */

/** Why a press on a card came to nothing. */
export function pressLine(p: Press | undefined, computer: string): string | undefined {
  if (!p || p.is === "going") return undefined;
  if (p.is === "no") return p.why ?? "That didn’t work. Try again.";
  if (p.is === "clean") return `${At(computer)} can’t take it now, so nothing was sent. Try again in a moment.`;
  return "No answer came, and it still waits here. Try again.";
}
/** What a card that is over says, when the door said nothing of its own. `elsewhere`: it closed here without a press of this phone's. */
export function overLine(i: PhoneItem, elsewhere: boolean): string {
  if (i.kind === "ask") return i.answers ? (elsewhere ? "Answered on another screen" : "This was answered") : "It doesn’t wait for this any more";
  if (i.kind === "customer") return i.note ?? (elsewhere ? "Answered on another screen" : "This was answered");
  if (i.kind === "app") return i.outcome ?? (elsewhere ? "Answered on another screen" : "This was answered");
  return "It doesn’t wait for this any more";
}
/** Why there is no yes to a card here. */
export const noYes = (why: "none" | "much" | "odd"): string => (why === "none" ? "It doesn’t say who gets this. Look at it on your Mac." : why === "much" ? "This goes to more than can be shown here. Look at it on your Mac." : "Some letters of who gets this only look like plain ones. Look at it on your Mac.");
/** The two buttons of what a bot wants to do in an app. */
export const appWords = (i: Extract<PhoneItem, { kind: "app" }>): { yes: string; going: string; no: string } =>
  i.public ? { yes: "Post", going: "Posting…", no: "Don’t post" } : i.verb === "delete" ? { yes: "Delete", going: "Deleting…", no: "Don’t delete" } : i.verb === "send" || (i.sends && !i.verb) ? { yes: "Send", going: "Sending…", no: "Don’t send" } : { yes: "Do it", going: "Doing it…", no: "Don’t" };
