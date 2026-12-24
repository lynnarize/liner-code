/*
  A date or a time in words. toLocaleDateString and toLocaleTimeString make a formatter anew at every call, some 20 µs of work, so a
  chat or a list that words hundreds of them, at every frame of a reply, stuttered for nothing else. Here one is made for each language
  and shape, and kept.
  A formatter goes on in the time zone it was made in, so a kept one would say every time wrong once the computer is in another zone.
  Each is made for UTC instead and is given the moment as the clock here shows it, which is worked out at every call.
*/
import { LOCALE, locale } from "./lang.ts";

const kept = new Map<string, Intl.DateTimeFormat>();

/**
  A moment in words, the same words toLocaleDateString (a `shape` of days) and toLocaleTimeString (one of hours) give. `loc` is what
  they take first (lang.ts LOCALE, locale). `shape` says what is written and never a time zone: that is always the one here (bots/zone.ts
  words another's).
*/
export function whenText(at: number, loc: string | undefined, shape: Omit<Intl.DateTimeFormatOptions, "timeZone" | "timeZoneName">): string {
  const key = `${loc ?? ""} ${JSON.stringify(shape)}`;
  let f = kept.get(key);
  if (!f) kept.set(key, (f = new Intl.DateTimeFormat(loc, { ...shape, timeZone: "UTC" })));
  const here = new Date(at - new Date(at).getTimezoneOffset() * 60_000);
  // A formatter throws on what is no moment at all, where those two only say so.
  return Number.isNaN(here.getTime()) ? String(here) : f.format(here);
}

/** "13:05". */
export const hhmm = (at: number) => whenText(at, locale("en-GB"), { hour: "2-digit", minute: "2-digit" });

/** How long ago git says a commit was ("3 days ago", "1 year, 2 months ago"), which it says in English alone: in another language, by the largest part of it. */
export function gitAgo(said: string): string {
  const m = LOCALE ? /^(\d+) (second|minute|hour|day|week|month|year)s?\b.* ago$/.exec(said) : null;
  return m ? new Intl.RelativeTimeFormat(LOCALE).format(-Number(m[1]), m[2] as Intl.RelativeTimeFormatUnit) : said;
}
