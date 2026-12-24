/*
  When a snooze ends, as the Snooze until menu offers it and a snoozed row says it: in an hour, tomorrow at nine, Monday at
  nine, or never by itself (SNOOZE_FOREVER), until you bring it back. A snoozed session also wakes when it turns busy (the
  engine clears its snooze as a turn starts) and, snoozed until its pull request's checks or a reply, when that comes. No React
  and no alias imports, so plain Node can test it (engine/test/snooze-forever.test.ts).
*/
import { SNOOZE_FOREVER, type Thread } from "../../../contracts/src/index.ts";
import { locale } from "./lang.ts";
import { inShapes } from "./shapes.ts";

export type SnoozeTime = { label: string; at: number; note: string; forever?: boolean };

/** A snooze with no end: nothing wakes it but you, or a turn starting in it. */
export const snoozedForever = (until: number | undefined) => until !== undefined && until >= SNOOZE_FOREVER;

/** The times Snooze until offers, the hour first (the row's S key snoozes for it), and the one with no end last. */
export function snoozeTimes(now = new Date()): SnoozeTime[] {
  const hour = new Date(now.getTime() + 3600000);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  const monday = new Date(now);
  monday.setDate(now.getDate() + ((8 - now.getDay()) % 7 || 7));
  monday.setHours(9, 0, 0, 0);
  const t = (d: Date) => d.toLocaleTimeString(locale("en-GB"), { hour: "2-digit", minute: "2-digit" });
  return [
    { label: "In an hour", at: hour.getTime(), note: t(hour) },
    { label: "Tomorrow morning", at: tomorrow.getTime(), note: t(tomorrow) },
    { label: "Monday", at: monday.getTime(), note: t(monday) },
    { label: "Until I bring it back", at: SNOOZE_FOREVER, note: "", forever: true },
  ];
}

/** Whether a session is snoozed now: until a time still ahead, or with no end. */
export const snoozedNow = (t: Pick<Thread, "snoozedUntil">, now = Date.now()) => Boolean(t.snoozedUntil && t.snoozedUntil > now);

/** What a snoozed row says of its snooze's end: "Until 09:00", or "Snoozed" alone for one with no end. */
export const snoozeWords = (until: number, clock: (at: number) => string) => (snoozedForever(until) ? "Snoozed" : `Until ${clock(until)}`);

/** Why a rule settled a session, as the engine says it (watch.ts), in the window's language. */
export const settledWords = inShapes([
  [/^Nothing happened for (\d+) days$/, (n) => `Nothing happened for ${n} days`],
  [/^#(\d+) merged$/, (n) => `#${n} merged`],
]);
/** Where a snooze puts a session, for its toast: "to Snoozed, until Tue 09:00", or "to Snoozed, until you bring it back". */
export const snoozeWhere = (until: number) => `to Snoozed, until ${snoozedForever(until) ? "you bring it back" : new Date(until).toLocaleString(locale("en-GB"), { weekday: "short", hour: "2-digit", minute: "2-digit" })}`;
