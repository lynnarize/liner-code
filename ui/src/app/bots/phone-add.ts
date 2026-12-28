/*
  What the pop-up that adds a phone shows when (AddPhone.tsx), apart from React and with no alias imports, so plain Node can test it
  (engine/test/phone-page-add.test.ts).
*/
import type { Phone, PhonesState } from "../../../../contracts/src/phone.ts";
import { andList } from "../list-words.ts";
import { hhmm } from "../when.ts";
import { dayWords } from "./words.ts";

/** How often the phones are looked at while a picture shows, for the one that comes in with it. */
export const LOOK_MS = 2_500;
/** A picture is made anew a little before its code runs out, so none that is pointed at is over. */
export const EARLY_MS = 5_000;
/** How long until it is made anew: never so soon that one runs after another. A moment that is past, after the Mac slept, is now. */
export const anewIn = (until: number, now: number) => Math.max(1_000, until - now - EARLY_MS);

/** The phones that weren't there as the picture was made, and those that needed one and came in again. */
export const cameIn = (before: readonly Phone[], now: readonly Phone[]) => now.filter((p) => !before.some((x) => x.id === p.id) || (!p.again && before.some((x) => x.id === p.id && x.again)));

const names = (phones: readonly Phone[]) => `${andList(phones.map((p) => p.name).slice(0, 3))}${phones.length > 3 ? ` +${phones.length - 3}` : ""}`;
/** The row's second line in Where bots live. `fresh`: those that came in since the person last looked, which go first: whoever saw a picture can be among them. */
export const rowNote = (phones: readonly Phone[], fresh: readonly Phone[] = []) => (fresh.length ? `Came in since you last looked: ${names(fresh)}` : phones.length ? names(phones) : "Talk to them from anywhere");
/** Under a phone's name in the pop-up: what it can do, and when it was last here, which tells two of one name apart. One that is stopped at Instabox's gate says what it needs. */
export const phoneNote = (p: Phone, now = Date.now()) => (p.again ? "Needs a new picture to come in again" : p.seenAt ? `Chats and answers only. Last here: ${dayWords(p.seenAt, now)} ${hhmm(p.seenAt)}` : "Chats and answers only");

/** Whether the person can give an address of their own instead: for any computer but one at Instabox, which has its address from there, and not while they are giving it. */
export const mayOwn = (box: boolean, reach: PhonesState["reach"], giving: boolean) => !box && !giving && reach !== "own";
/** An address as the engine takes it: "bots.example.com" was meant as a page of the web. */
export const asAddress = (typed: string) => ((t) => (t && !/^[a-z][a-z0-9+.-]*:/i.test(t) ? `https://${t}` : t))(typed.trim());

/* ---------- Which of them the person has seen ---------- */

/** By computer, the phones that were in the list as the person last put it away. In this window's storage. */
export const SEEN_KEY = "lc:phones-seen";
type Seen = Record<string, string[]>;
export function readSeen(raw: string | null): Seen {
  try {
    const x = JSON.parse(raw ?? "{}") as unknown;
    return x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).flatMap(([k, v]) => (Array.isArray(v) ? [[k, v.filter((i): i is string => typeof i === "string")]] : []))) : {};
  } catch {
    return {};
  }
}
/** The phones the person hasn't seen in the list yet: one that came in while nobody looked stays marked until they have. */
export const newOnes = (seen: Seen, serverId: string, phones: readonly Phone[]) => phones.filter((p) => !seen[serverId]?.includes(p.id));
/** What is kept once the list was looked at and put away. */
export const withSeen = (seen: Seen, serverId: string, phones: readonly Phone[]): Seen => ({ ...seen, [serverId]: phones.map((p) => p.id) });
