/*
  The app's dates and times in words (ui/src/app/when.ts): the same words the browser's own calls give, from formatters that are made
  once and kept, and right again once the computer is in another time zone. Run with `node --test engine/test/when.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dayWords } from "../../ui/src/app/bots/words.ts";
import { whenWords } from "../../ui/src/app/library-ui.ts";
import { hhmm, whenText } from "../../ui/src/app/when.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const DAY = 86_400_000;
const NOW = new Date(2026, 11, 24, 15, 30).getTime();

/** Runs `fn` and says how many formatters it made, and how often it went to the calls that make one each time. */
function counted(fn: () => void) {
  const made = Intl.DateTimeFormat;
  const date = Date.prototype.toLocaleDateString;
  const time = Date.prototype.toLocaleTimeString;
  let formatters = 0;
  let calls = 0;
  Intl.DateTimeFormat = new Proxy(made, { construct: (t, a) => (formatters++, Reflect.construct(t, a)), apply: (t, _, a) => (formatters++, Reflect.apply(t, undefined, a)) });
  Date.prototype.toLocaleDateString = function (...a: Parameters<typeof date>) { return calls++, date.apply(this, a); };
  Date.prototype.toLocaleTimeString = function (...a: Parameters<typeof time>) { return calls++, time.apply(this, a); };
  try {
    fn();
  } finally {
    Intl.DateTimeFormat = made;
    Date.prototype.toLocaleDateString = date;
    Date.prototype.toLocaleTimeString = time;
  }
  return { formatters, calls };
}

test("Five hundred time lines of a bot's chat are worded by a formatter or two, so a reply isn't held up by the dates of every old message", () => {
  const { formatters, calls } = counted(() => {
    for (let i = 0; i < 500; i++) `${dayWords(NOW - i * DAY, NOW)} ${hhmm(NOW - i * DAY)}`;
  });
  assert.ok(formatters <= 3, `${formatters} formatters were made for 500 lines`);
  assert.equal(calls, 0, "a line is worded by a call that makes a formatter of its own");
});

test("The Library words the dates of five hundred things by a few formatters, in the words it always had", () => {
  const { formatters, calls } = counted(() => {
    for (let i = 0; i < 500; i++) whenWords(NOW - i * DAY, NOW);
  });
  assert.ok(formatters <= 3, `${formatters} formatters were made for 500 things`);
  assert.equal(calls, 0);
  assert.deepEqual([10_000, 12 * 60_000, 3 * 3_600_000, DAY, 3 * DAY, 20 * DAY, 400 * DAY].map((ms) => whenWords(NOW - ms, NOW)), ["Just now", "12 min ago", "3 hours ago", "Yesterday", "Monday", "4 Dec", "19 Nov 2025"]);
});

test("A kept formatter says what the browser's own call says, through a year of days and hours, in English, Indonesian and the computer's own way", () => {
  const days: Intl.DateTimeFormatOptions[] = [{ weekday: "long", day: "numeric", month: "long" }, { day: "numeric", month: "short", year: "numeric" }, { weekday: "short" }];
  const hours: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" };
  for (const loc of ["en-GB", "en-US", "id-ID", undefined])
    for (let at = NOW - 365 * DAY; at < NOW; at += 7 * 3_600_000 + 60_000) {
      for (const o of days) assert.equal(whenText(at, loc, o), new Date(at).toLocaleDateString(loc, o));
      assert.equal(whenText(at, loc, hours), new Date(at).toLocaleTimeString(loc, hours));
    }
});

test("Once the computer is in another time zone the same moment is said in that one's time, not in the zone the formatter was made in", () => {
  const was = process.env.TZ;
  const at = Date.UTC(2026, 11, 24, 20, 5);
  try {
    process.env.TZ = "Asia/Jakarta";
    assert.equal(hhmm(at), "03:05");
    assert.equal(whenText(at, "en-GB", { weekday: "long" }), "Friday");
    process.env.TZ = "America/New_York";
    assert.equal(hhmm(at), "15:05");
    assert.equal(whenText(at, "en-GB", { weekday: "long" }), "Thursday");
  } finally {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
});

test("A time that is no moment at all is said as the browser says it, and takes no page down", () => {
  assert.equal(hhmm(Number.NaN), "Invalid Date");
});

test("A bot's chat, its plan's card and the times in the lists are worded by the kept formatters", () => {
  for (const file of ["bots/BotChat.tsx", "bots/PlanCard.tsx", "bots/plan-words.ts", "model.ts", "library-ui.ts"]) assert.doesNotMatch(ui(file), /toLocale(Date|Time)String/, `${file} makes a formatter for each time it words`);
});
