/*
  Bots waking up, in the app (bots step 4): what a routine's row says about when it runs and how its last run went, token
  counts, a routine's card and what an offer to change one says, the turns a quiet run leaves out of the chat and
  the label over the ones it shows, a wait's words, and While you were away (when it counts as away, shown once per time
  away). The pure rules (ui/src/app/bots/wake-words.ts, away-time.ts) run as they are; the wiring is read from the source,
  as the other UI tests do.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Bot, BotRoutine, Item, WakeRun, WakeWhen } from "../../contracts/src/index.ts";
import { capAsks, sameWeek, weekFrom, WAKE_BOT_WEEK } from "../../contracts/src/wakes.ts";
import { awayIcon, awayRange, awayTokens, barOf, botWeek, commandLine, dailyClock, hideQuiet, hourTicks, lastWords, nextWords, offerLines, tokenWords, waitWords, wakeLabels, whenWords, windowWords } from "../../ui/src/app/bots/wake-words.ts";
import { capCard, capLine } from "../../ui/src/app/bots/safety-words.ts";
import { askBot, changeAsk, onAskBot, routineAsk, withAsk } from "../../ui/src/app/bots/ask-bot.ts";
import { AWAY_MS, awayFor, cameBack, claim, readHere, seen, wentAway, type HereState } from "../../ui/src/app/bots/away-time.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
/** Friday 18 December 2026, 10:00 local. */
const NOW = new Date(2026, 11, 18, 10, 0).getTime();
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
const routine = (o: Partial<BotRoutine> = {}) => ({ id: "r1", botId: "gull", title: "Morning note", what: "Write me a morning note", when: { kind: "daily", at: "07:00", days: [1, 2, 3, 4, 5] }, on: true, atLimit: "wait", missed: "once", weekCap: 1_000_000, failures: [], week: { from: 0, tokens: 0 }, sizes: [], by: "you", createdAt: 0, updatedAt: 0, ...o }) as BotRoutine;
const run = (o: Partial<WakeRun> = {}) => ({ id: "w1", botId: "gull", routineId: "r1", dueAt: at(18, 7), at: at(18, 7), endedAt: at(18, 7, 2), state: "posted", ...o }) as WakeRun;

test("A routine's row says when it runs in plain words, for every kind of time and check", () => {
  assert.equal(whenWords({ kind: "daily", at: "07:00" }, NOW), "Every day at 7:00");
  assert.equal(whenWords({ kind: "daily", at: "07:00", days: [0, 1, 2, 3, 4, 5, 6] }, NOW), "Every day at 7:00");
  assert.equal(whenWords({ kind: "daily", at: "07:00", days: [5, 4, 3, 2, 1] }, NOW), "Weekdays at 7:00");
  assert.equal(whenWords({ kind: "daily", at: "10:30", days: [6, 0] }, NOW), "Weekends at 10:30");
  assert.equal(whenWords({ kind: "daily", at: "08:00", days: [1] }, NOW), "Mondays at 8:00");
  assert.equal(whenWords({ kind: "daily", at: "18:00", days: [4, 1] }, NOW), "Mondays and Thursdays at 18:00");
  assert.equal(whenWords({ kind: "every", minutes: 180 }, NOW), "Every 3 hours");
  assert.equal(whenWords({ kind: "every", minutes: 60 }, NOW), "Every hour");
  assert.equal(whenWords({ kind: "every", minutes: 90 }, NOW), "Every 90 minutes");
  assert.equal(whenWords({ kind: "once", at: at(19, 9) }, NOW), "Once, tomorrow 9:00");
  assert.equal(whenWords({ kind: "once", at: at(22, 9) }, NOW), "Once, Tuesday 9:00");
  assert.equal(whenWords({ kind: "once", at: new Date(2027, 0, 18, 9).getTime() }, NOW), "Once, 18 January 2027 9:00");
  assert.equal(whenWords({ kind: "check", command: ["x"], minutes: 15 }, NOW), "Checks every 15 minutes");
  assert.equal(whenWords({ kind: "check", command: ["x"], minutes: 240 }, NOW), "Checks every 4 hours");
  assert.equal(dailyClock("07:05"), "7:05");
});

test("A routine's row says how its last run went, for every state a run ends in, and why Liner stopped it in the warning colour", () => {
  const r = routine();
  assert.deepEqual(lastWords(r, [run()], NOW), { text: "Last: today, 7:00" });
  assert.deepEqual(lastWords(r, [run({ dueAt: at(17, 7), at: at(17, 7) })], NOW), { text: "Last: yesterday, 7:00" });
  assert.deepEqual(lastWords(r, [run({ state: "quiet", endedAt: at(18, 9, 12) })], NOW), { text: "Checked 9:12, nothing new" });
  assert.deepEqual(lastWords(r, [run({ state: "failed", note: "the repository has no remote" })], NOW), { text: "Failed: the repository has no remote", tone: "warn" });
  assert.deepEqual(lastWords(r, [run({ state: "stopped", note: "it ran past 20 minutes" })], NOW), { text: "Stopped: it ran past 20 minutes", tone: "warn" });
  assert.deepEqual(lastWords(r, [run({ state: "skipped", note: "your plan was at 93%" })], NOW), { text: "Skipped: your plan was at 93%" });
  // The engine's own notes, said once and in a sentence's flow: no "Skipped: Skipped:", no capital mid-line.
  assert.deepEqual(lastWords(r, [run({ state: "skipped", note: "Skipped: its plan was out." })], NOW), { text: "Skipped: its plan was out" });
  assert.deepEqual(lastWords(r, [run({ state: "failed", note: "Its turn failed." })], NOW), { text: "Failed: its turn failed", tone: "warn" });
  assert.deepEqual(lastWords(r, [run({ state: "failed" })], NOW), { text: "Failed", tone: "warn" });
  assert.deepEqual(lastWords(r, [run({ state: "running" })], NOW), { text: "Running now" });
  assert.deepEqual(lastWords(r, [run({ state: "due" })], NOW), { text: "Waits for its turn" });
  assert.deepEqual(lastWords(r, [run({ state: "waiting" })], NOW), { text: "Waits for your plan" });
  // The newest run speaks, not the first in the list.
  assert.deepEqual(lastWords(r, [run({ id: "w2", dueAt: at(18, 7), state: "failed", note: "x" }), run({ id: "w1", dueAt: at(17, 7), at: at(17, 7) })], NOW).text, "Failed: x");
  assert.deepEqual(lastWords(routine({ waiting: { until: at(18, 13, 5), tries: 1, since: at(18, 7) } }), [run()], NOW), { text: "Waits for your plan until 13:05" });
  assert.deepEqual(lastWords(routine({ stopped: { by: "failures", why: "it failed the same way three times", at: 0 } }), [run()], NOW), { text: "Paused: failed 3 times", tone: "warn" });
  assert.deepEqual(lastWords(routine({ on: false }), [run()], NOW), { text: "Off" });
  // A routine that ran once turned itself off after it: its row says how that run went, not just "Off".
  const once = routine({ on: false, when: { kind: "once", at: at(18, 9, 12) } });
  assert.deepEqual(lastWords(once, [run({ state: "quiet", endedAt: at(18, 9, 12) })], NOW), { text: "Checked 9:12, nothing new" });
  assert.deepEqual(lastWords(once, [], NOW), { text: "Off" });
  // A check that ran since its last wake, and found nothing, says when it looked.
  const check = routine({ when: { kind: "check", command: ["x"], minutes: 15 }, checkedAt: at(18, 9, 12) });
  assert.deepEqual(lastWords(check, [run({ dueAt: at(18, 6), at: at(18, 6), endedAt: at(18, 6, 3) })], NOW), { text: "Checked 9:12, nothing new" });
  assert.deepEqual(lastWords(check, [], NOW), { text: "Checked 9:12, nothing new" });
  assert.deepEqual(lastWords(routine({ nextAt: at(19, 7) }), [], NOW), { text: "Next: tomorrow, 7:00" });
  assert.deepEqual(lastWords(routine(), [], NOW), { text: "Not run yet" });
});

test("A routine's row says the day a wait of days ends, not only the hour, and what else than its plan it waits for", () => {
  const waits = (until: number) => routine({ waiting: { until, tries: 1, since: at(18, 7) } });
  assert.equal(lastWords(waits(at(21, 10)), [run({ state: "waiting" })], NOW).text, "Waits for your plan until Monday, 10:00");
  assert.equal(lastWords(waits(at(18, 13, 5)), [run({ state: "waiting" })], NOW).text, "Waits for your plan until 13:05", "today needs no day");
  assert.equal(windowWords({ label: "Weekly", usedPercent: 80, resetsAt: at(21, 10) }, NOW), "Weekly 80%, resets Monday, 10:00");
  assert.equal(lastWords(waits(at(18, 10, 5)), [run({ state: "waiting", busy: 1, goAt: at(18, 10, 5) })], NOW).text, "Its model was busy. Tries again at 10:05");
});

test("A week begun on one clock is the same week on another, so a bot at its cap still asks after you travel, and not a week on", () => {
  // The Monday as two computers wrote it: seven hours ahead of UTC in Jakarta, nine in Tokyo.
  const [jakarta, tokyo] = ["2026-12-14T00:00:00+07:00", "2026-12-14T00:00:00+09:00"].map((x) => Date.parse(x));
  assert.deepEqual([sameWeek(jakarta, tokyo), sameWeek(tokyo, jakarta), sameWeek(undefined, tokyo)], [true, true, false]);
  assert.deepEqual([sameWeek(jakarta, tokyo + 7 * 86400000), sameWeek(tokyo, jakarta - 7 * 86400000)], [false, false]);
  const own = [{ botId: "gull" }];
  for (const away of [-12, -2, 2, 14]) {
    const from = weekFrom(NOW) + away * 3600000;
    const bot = { id: "gull", wakeWeek: { from, tokens: 3_000_000 } };
    assert.equal(capAsks(bot, own, NOW), true, `written ${away} hours off`);
    assert.deepEqual([capAsks({ ...bot, capGo: from }, own, NOW), capAsks({ ...bot, capWait: from }, own, NOW)], [false, false], "and what the person said of it holds");
    assert.equal(capAsks(bot, own, NOW + 7 * 86400000), false);
    assert.equal(botWeek(bot, NOW).used, 3_000_000);
    assert.deepEqual([capLine(bot, NOW).text, capLine({ ...bot, capGo: from }, NOW).text], ["Reached", "Goes on this week"]);
  }
});

test("A bot with customers and no routine asks too as its week is used up, and its card says that they wait", () => {
  const telegram = { answers: true, needs: [] } as unknown as NonNullable<Bot["telegram"]>;
  const bot = { id: "gull", name: "Gull", wakeWeek: { from: weekFrom(NOW), tokens: 3_000_000 } };
  assert.equal(capAsks(bot, [], NOW), false, "with neither, it does nothing by itself");
  assert.equal(capAsks({ ...bot, telegram }, [], NOW), true);
  assert.equal(capAsks({ ...bot, telegram: { ...telegram, answers: false } }, [], NOW), false, "its replies are off");
  assert.equal(capAsks({ ...bot, telegram: { ...telegram, needs: ["start"] } }, [], NOW), false, "nor is one that isn't connected yet");
  assert.equal(capCard({ ...bot, telegram }, [], NOW)?.text, "It used 3M tokens, the most you allowed for a week. It writes customers no replies until Monday; it still answers you.");
  assert.equal(capCard({ ...bot, telegram }, [{ botId: "gull" }], NOW)?.text, "It used 3M tokens, the most you allowed for a week. It writes customers no replies until Monday, and its routines wait too; it still answers you.");
  assert.equal(capCard(bot, [{ botId: "gull" }], NOW)?.text, "Its wakes used 3M tokens, the most you allowed for a week. Its routines wait until Monday; it still answers you.");
  assert.match(ui("bots/BotRoutines.tsx"), /answersCustomers\(bot\) \? "Wakes and replies to customers use at most" : "Wakes use at most"/);
});

test("A press that asks a bot for a routine puts the words in its chat's box: alone there, in place of an ask nobody touched, or after what you were writing", () => {
  const first = routineAsk();
  assert.equal(withAsk("", first, undefined), first);
  assert.equal(withAsk("  \n", first, undefined), first);
  assert.equal(withAsk(first, changeAsk("Morning note"), first), "Change the routine “Morning note”: ", "the one before it, as it was put");
  assert.equal(withAsk("Half a thought ", first, first), `Half a thought\n\n${first}`, "your own words stay");
  const got: string[] = [];
  const stop = onAskBot("gull", (w) => got.push(w));
  askBot("gull", "one");
  askBot("heron", "two");
  stop();
  askBot("gull", "three");
  assert.deepEqual(got, ["one"], "only that bot's chat, and only while it is there");
  // Every way to a routine goes through the chat, and none opens a form.
  assert.match(ui("bots/BotPage.tsx"), /askBot\(bot\.id, routineAsk\(\)\)[\s\S]{0,200}Create a routine/);
  assert.match(ui("bots/BotRoutines.tsx"), /aria-label="Add a routine" onClick=\{\(\) => askBot\(bot\.id, routineAsk\(\)\)\}/);
  assert.match(ui("bots/RoutineCard.tsx"), /done\(\(\) => askBot\(bot\.id, changeAsk\(r\.title\)\)\)/);
  assert.match(ui("bots/BotChat.tsx"), /useEffect\(\(\) => onAskBot\(bot\.id, askFor\), \[bot\.id\]\);/);
});

test("A routine's card says when it runs next, and what it waits for or stopped at in its place", () => {
  assert.deepEqual(nextWords(routine({ nextAt: at(19, 7) }), [], false, NOW), { label: "Next run", text: "Tomorrow, 7:00" });
  assert.deepEqual(nextWords(routine({ when: { kind: "check", command: ["x"], minutes: 15 }, nextAt: at(18, 10, 15) }), [], false, NOW), { label: "Next check", text: "Today, 10:15" });
  assert.equal(nextWords(routine({ on: false }), [], false, NOW), undefined, "one that is off runs at no time");
  assert.deepEqual(nextWords(routine({ nextAt: at(19, 7) }), [], true, NOW), { label: "Status", text: "Waits for Resume" });
  assert.deepEqual(nextWords(routine({ nextAt: at(19, 7), stopped: { by: "failures", why: "No remote", at: NOW } }), [], false, NOW), { label: "Status", text: "Paused: failed 3 times", tone: "warn" });
});

test("An offer card says what a routine doesn't do as every other does, and of a change only what it changes", () => {
  const d = { title: "Morning note", what: "Write me a note", when: { kind: "daily", at: "07:00" } as WakeWhen, atLimit: "wait" as const, missed: "once" as const };
  const named = (id: string) => (id === "p1" ? "shop" : undefined);
  assert.deepEqual(offerLines(d, named), []);
  assert.deepEqual(offerLines({ ...d, atLimit: "skip", missed: "skip", weekCap: 250_000 }, named), ["Skips a run at a plan limit", "Skips a time it missed", "Uses at most 250k tokens a week"]);
  const changes = { id: "r1", was: { ...d, atLimit: "skip" as const, weekCap: 250_000, projectId: "p1" } };
  assert.deepEqual(offerLines({ ...d, atLimit: "skip", projectId: "p1", weekCap: 250_000, changes }, named), [], "as it was");
  assert.deepEqual(offerLines({ ...d, changes }, named), ["In no project", "Waits at a plan limit"]);
  assert.deepEqual(offerLines({ ...d, atLimit: "skip", projectId: "p1", changes: { ...changes, was: { ...changes.was, projectId: undefined } } }, named), ["In shop"]);
});

test("Token counts read short: under a thousand as they are, then k and M with one decimal while it matters", () => {
  assert.equal(tokenWords(950), "950");
  assert.equal(tokenWords(1500), "1.5k");
  assert.equal(tokenWords(2000), "2k");
  assert.equal(tokenWords(140_000), "140k");
  assert.equal(tokenWords(999_999), "1M");
  assert.equal(tokenWords(1_200_000), "1.2M");
  assert.equal(tokenWords(3_000_000), "3M");
  assert.equal(tokenWords(12_400_000), "12M");
  assert.equal(tokenWords(-5), "0");
});

test("What a bot's wakes used counts only this week's tokens, against its cap or the default", () => {
  assert.deepEqual(botWeek({ wakeWeek: { from: weekFrom(NOW), tokens: 140_000 } }, NOW).words, "Wakes this week: 140k of 3M tokens");
  assert.equal(botWeek({ wakeWeek: { from: weekFrom(NOW) - 7 * 86400000, tokens: 900_000 } }, NOW).used, 0, "last week's count is no count this week");
  assert.equal(botWeek({ wakeCap: 10_000_000 }, NOW).words, "Wakes this week: 0 of 10M tokens");
  assert.equal(botWeek({}, NOW).cap, WAKE_BOT_WEEK);
  assert.equal(windowWords({ label: "5-hour window", usedPercent: 34, resetsAt: at(18, 13, 5) }, NOW), "5-hour window 34%, resets 13:05");
  assert.equal(windowWords({ label: "Weekly", usedPercent: 12 }, NOW), "Weekly 12%");
  assert.equal(windowWords({ label: "Weekly", usedPercent: 80, resetsAt: at(18, 9) }, NOW), "Weekly 0%", "a window past its reset is empty");
});

test("A check's command is shown as it will run, a word with a space or a quote in it in quotes", () => {
  assert.equal(commandLine(["grep", "-c", "TODO later", "my file.txt"]), "grep -c 'TODO later' 'my file.txt'");
  assert.equal(commandLine(["echo", "it's", ""]), `echo "it's" ""`);
});

test("A wait says what it waits for, how long, and how it ended, live from the wait", () => {
  assert.equal(waitWords({ for: "the build ends", state: "waiting", until: at(18, 22) }, NOW).title, "Waits until the build ends");
  assert.equal(waitWords({ for: "the build to end", state: "waiting", until: at(18, 22) }, NOW).title, "Waits for the build to end");
  assert.equal(waitWords({ for: "the nightly build", state: "waiting", until: at(18, 22) }, NOW).title, "Waits for the nightly build");
  assert.equal(waitWords({ for: "x", state: "waiting", until: new Date(2027, 0, 18, 10).getTime() }, NOW).until, "until 18 January 2027");
  assert.equal(waitWords({ for: "x", state: "waiting", until: at(18, 22) }, NOW).until, "until 22:00");
  assert.equal(waitWords({ for: "x", state: "woken", until: 0, wokenAt: at(18, 2, 16) }, NOW).state, "Woken at 2:16");
  assert.equal(waitWords({ for: "x", state: "dropped", until: 0 }, NOW).state, "Dropped");
  assert.equal(waitWords({ for: "x", state: "expired", until: 0 }, NOW).state, "Ran out");
});

const turn = (n: number, wake?: { runId: string; routineId?: string; quiet?: true }) => ({ id: `t${n}`, kind: "turn", turn: n, at: n * 1000, agent: "@claude", model: "sonnet", status: "done", ...(wake ? { wake } : {}) }) as unknown as Item;
const said = (n: number, from?: object) => ({ id: `u${n}`, kind: "user", turn: n, at: n * 1000, text: "…", ...(from ? { from } : {}) }) as unknown as Item;
const words = (n: number) => ({ id: `x${n}`, kind: "text", turn: n, at: n * 1000 + 1, text: "Done." }) as unknown as Item;

test("A quiet wake leaves nothing of its turn in the chat, and every other wake has a label over its first item", () => {
  const wake = { kind: "wake", botId: "gull", why: "routine", runId: "w2", routineId: "r1" };
  const items = [said(1), turn(1), words(1), said(2, wake), turn(2, { runId: "w2", routineId: "r1", quiet: true }), words(2), said(3, { ...wake, runId: "w3" }), turn(3, { runId: "w3", routineId: "r1" }), words(3), turn(4, { runId: "w4", routineId: "r1" }), words(4)];
  const shown = hideQuiet(items);
  assert.deepEqual(shown.map((x) => x.id), ["u1", "t1", "x1", "u3", "t3", "x3", "t4", "x4"], "what the quiet turn said goes");
  const none = [said(1), turn(1), words(1)];
  assert.equal(hideQuiet(none), none, "with no quiet turn the chat keeps its very list, so nothing draws again");
  const labels = wakeLabels(shown);
  assert.deepEqual([...labels.keys()], ["u3", "t4"], "the label goes over Liner Code's hidden words, else over the turn's mark");
  assert.deepEqual(labels.get("u3"), { runId: "w3", routineId: "r1", waitId: undefined, at: 3000 });
  // The chat hides the quiet turns before it draws or counts its day lines, and draws the label in the words' place.
  const chat = ui("bots/BotChat.tsx");
  assert.match(chat, /const items = useMemo\(\(\) => hideQuiet\(all\), \[all\]\);/);
  // The part of the chat that is drawn (use-drawn.ts) is taken from what is left.
  assert.match(chat, /useDrawn\(\{ chatId: chat\.id, items, /);
  assert.match(chat, /<Timeline threadId=\{chat\.id\} items=\{drawn\}/);
  assert.match(chat, /dayLines\(items, \(it\) => it\.id === hello \|\| wakes\.has\(it\.id\) \|\| \(OWN\.has\(it\.kind\) && !\(it\.kind === "user" && it\.from\)\)\)/);
  assert.match(chat, /const node = wake \? <WakeLabel label=\{wake\} \/>/);
  assert.match(chat, /const hello = items\[0\]\?\.kind === "turn" && !wakes\.has\(items\[0\]\.id\)/, "a chat that starts with a wake keeps its label");
  // Its face reads the chat's status, never the shortened list.
  assert.match(chat, /const state = botState\(bot, chat, tasks, threads, Boolean\(pause\), plans, stops\);/);
});

test("A quiet wake hides only what it said itself: work that came back, notices, cards and the person's own words in its turn stay", () => {
  const wake = { kind: "wake", botId: "gull", why: "routine", runId: "w2", routineId: "r1" };
  const item = (id: string, kind: string, more: object = {}) => ({ id, kind, turn: 2, at: 2000, ...more }) as unknown as Item;
  const items = [
    said(1), turn(1), words(1),
    said(2, wake), turn(2, { runId: "w2", routineId: "r1", quiet: true }),
    item("think", "reasoning", { text: "Looking.", streaming: false }),
    item("call", "tool", { tool: "Read", status: "done" }),
    words(2),
    item("steer", "user", { text: "Also check the docs." }),
    item("work", "work", { taskId: "t1", title: "Fix it", projectId: "p1" }),
    item("res", "result", { taskId: "t0", title: "Read the tests", state: "done", text: "All pass." }),
    item("offer", "routineoffer", { draft: {}, state: "asking" }),
    item("wait", "botwait", { waitId: "w_1" }),
    item("ask", "question", { questions: [], state: "asking" }),
    item("ran", "notice", { text: "The wait for the build ran out, so its command wakes nothing now." }),
  ];
  assert.deepEqual(hideQuiet(items).map((x) => x.id), ["u1", "t1", "x1", "steer", "work", "res", "offer", "wait", "ask", "ran"]);
});

test("Coming back after half an hour away makes one away period, shown in the first bot chat opened until its card is closed", () => {
  const s0: HereState = { here: at(17, 23, 40) };
  const away = wentAway(s0, at(17, 23, 40));
  assert.equal(away.left, at(17, 23, 40));
  assert.equal(wentAway(away, at(18, 1)).left, at(17, 23, 40), "leaving again while away keeps when you left");
  const back = cameBack(away, at(18, 7, 2));
  assert.deepEqual(back.away, { since: at(17, 23, 40), to: at(18, 7, 2) });
  assert.equal(back.left, undefined);
  // Under half an hour is no time away.
  assert.equal(cameBack(wentAway({ here: NOW }, NOW), NOW + AWAY_MS - 1000).away, undefined);
  // A tick long after the last one (the Mac slept with the window in front) is a time away too.
  assert.ok(cameBack({ here: NOW }, NOW + AWAY_MS).away);
  // The first chat opened takes it; no other chat shows it; closed, it is seen until the next time away.
  assert.ok(awayFor(back, "c_gull"));
  const taken = claim(back, "c_gull");
  assert.ok(awayFor(taken, "c_gull"));
  assert.equal(awayFor(taken, "c_keel"), undefined);
  assert.equal(claim(taken, "c_keel").away?.chat, "c_gull");
  const closed = seen(taken);
  assert.equal(awayFor(closed, "c_gull"), undefined);
  assert.equal(cameBack(closed, at(18, 7, 30)).away?.closed, true, "coming back soon after keeps it seen");
  const next = cameBack(wentAway(closed, at(18, 12)), at(18, 13));
  assert.deepEqual(next.away, { since: at(18, 12), to: at(18, 13) }, "the next time away is a new period, shown again");
  assert.deepEqual(readHere("not json", NOW), { here: NOW });
  assert.deepEqual(readHere(JSON.stringify(back), NOW), back);
  // The app watches from its start, and a bot chat shows the card at its end, above the box.
  assert.match(ui("App.tsx"), /useEffect\(\(\) => watchHere\(window\), \[\]\);/);
  assert.match(ui("bots/BotChat.tsx"), /\{loaded && !opening && <AwayCard chatId=\{chat\.id\} \/>\}/);
  assert.match(ui("bots/AwayCard.tsx"), /rpc\("bots\.away", \{ since: away\.since \}\)/);
});

test("While you were away says the time in words, draws each wake as a bar on an hour scale, and marks what went wrong", () => {
  assert.equal(awayRange(at(17, 23, 40), at(18, 7, 2)), "23:40 to 7:02");
  assert.equal(awayRange(at(15, 23, 40), at(18, 7, 2)), "Tuesday 23:40 to today 7:02");
  assert.equal(awayTokens(140_000), "Wakes used 140k tokens · Liner's count");
  assert.equal(awayTokens(0), undefined);
  const ticks = hourTicks(at(17, 23, 40), at(18, 7, 2));
  assert.deepEqual(ticks.map((t) => t.label), ["0:00", "2:00", "4:00", "6:00"]);
  assert.ok(ticks.length <= 7);
  assert.deepEqual(hourTicks(at(18, 9, 10), at(18, 11, 50)).map((t) => t.label), ["10:00", "11:00"]);
  // Past a few days a mark is a day, by its date: every midnight reads the same.
  assert.deepEqual(hourTicks(at(14, 9), at(18, 10)).map((t) => t.label), ["15 Dec", "16 Dec", "17 Dec", "18 Dec"]);
  for (const days of [1, 2, 3, 4, 7, 8, 24, 60, 400]) for (const from of [NOW - days * 86400000, at(18, 0) - days * 86400000]) {
    const marks = hourTicks(from, from + days * 86400000);
    assert.ok(marks.length > 0 && marks.length <= 7, `${days} days: ${marks.length} marks`);
    if (days >= 4) assert.deepEqual([new Set(marks.map((t) => t.label)).size, marks.some((t) => /:/.test(t.label))], [marks.length, false], `${days} days`);
  }
  assert.deepEqual(barOf({ at: at(18, 2), endedAt: at(18, 3) }, at(18, 0), at(18, 10)), { left: 20, width: 10 });
  assert.deepEqual(barOf({ at: at(17, 22), endedAt: at(18, 1) }, at(18, 0), at(18, 10)), { left: 0, width: 10 }, "a bar from before the scale starts at its edge");
  assert.equal(awayIcon("failed"), "alert");
  assert.equal(awayIcon("skipped"), "alert");
  assert.equal(awayIcon("paused"), "alert");
  assert.equal(awayIcon("asks"), "ask");
  assert.equal(awayIcon("posted"), "check");
  assert.equal(awayIcon("result"), "check");
});

test("The app keeps the bots' routines, waits and wakes from the snapshot and the events, and a deleted bot's go with it", () => {
  const engine = ui("engine.ts");
  assert.match(engine, /botRoutines: s\.botRoutines \?\? \[\], botWaits: s\.botWaits \?\? \[\], wakeRuns: s\.wakeRuns \?\? \[\]/);
  assert.match(engine, /case "bot\.routine":\s*return set\(\{ botRoutines: upsert\(state\.botRoutines, e\.routine\) \}\);/);
  assert.match(engine, /case "bot\.routine\.removed":\s*return set\(\{ botRoutines: state\.botRoutines\.filter\(\(r\) => r\.id !== e\.id\) \}\);/);
  assert.match(engine, /case "bot\.wait":\s*return set\(\{ botWaits: upsert\(state\.botWaits, e\.wait\) \}\);/);
  assert.match(engine, /case "wake\.run":[\s\S]{0,120}return set\(\{ wakeRuns: upsert\(state\.wakeRuns, e\.run\)\.slice\(-WAKE_RUNS_MAX\) \}\);/);
  assert.match(engine, /botRoutines: state\.botRoutines\.filter\(\(r\) => r\.botId !== e\.id\), botWaits: state\.botWaits\.filter\(\(w\) => w\.botId !== e\.id\)/);
});

test("A bot's page has its Routines with a named switch each, its Waits, and what its wakes used under Limits; the offer card and the wait row are drawn in its chat", () => {
  assert.match(ui("bots/BotPage.tsx"), /<RoutinesCard bot=\{bot\} short \/>/);
  // Its limits are settings, behind the gear.
  assert.match(ui("bots/settings/Overview.tsx"), /<Group name="Limits">\s*<WakeLimits bot=\{bot\} \/>/);
  const r = ui("bots/BotRoutines.tsx");
  assert.match(r, /<NamedSwitch name=\{`Routine: \$\{r\.title\}`\}/);
  assert.match(r, /rpc\("bots\.update", \{ id: bot\.id, wakeCap: cap \}\)/);
  assert.match(r, /At 90% bots pause, or go on with their backup: the last tenth is yours\. What each bot used is Liner's estimate\./);
  const card = ui("bots/RoutineCard.tsx");
  assert.match(card, /rpc\("bots\.updateRoutine", \{ id: r\.id, on \}\)/);
  assert.match(card, /rpc\("bots\.removeRoutine", \{ id: r\.id \}\)/);
  // Run now says why a run didn't go, by how the engine left it, never that it runs.
  assert.match(card, /if \(run\.state === "skipped" \|\| run\.state === "waiting"\) return setError\(tr\(run\.note/);
  const items = ui("bots/ChatItems.tsx");
  assert.match(items, /rpc\("bots\.answerRoutine", \{ threadId, item: it\.id, yes, zone: appZone\(\) \}\)/);
  assert.match(items, /it\.state === "added" \? \(was \? "routine changed" : "routine added"\) : "you said no"/);
  assert.match(items, /rpc\("bots\.dropWait", \{ id: wait\.id \}\)/);
  const chat = ui("bots/BotChat.tsx");
  assert.match(chat, /const OWN = new Set<Item\["kind"\]>\(\["user", "work", "result", "botchange", "routineoffer", "skilloffer", "tooloffer", "botwait", "question", "botmake", "botproposal", "botfolders", "botstuck", "botbackup", "botfacts", "botplan", "botline", "customerask", "customersdone", "appask", "appoffer", "appuse", "deskask", "deskuse"\]\);/);
  // Its words carry no word of git's machinery, as the other bot screens don't.
  const shown = (src: string) => [...src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").matchAll(/"([^"\n]*)"|`([^`]*)`|>\s*([^<>{}=;()]+?)\s*</g)].map((m) => m[1] ?? m[2] ?? m[3]).join("\n");
  for (const f of ["bots/wake-words.ts", "bots/BotRoutines.tsx", "bots/RoutineCard.tsx", "bots/AwayCard.tsx"]) assert.doesNotMatch(shown(ui(f)), /\b(worktree|merge)\b/i, f);
});

test("What a bot asks in its chat is a small card with large buttons, and long words on it are cut with a way to the rest", () => {
  const items = ui("bots/ChatItems.tsx");
  const offer = items.slice(items.indexOf("export function RoutineOffer"), items.indexOf("const Was ="));
  assert.doesNotMatch(offer, /until you (change|add) it/);
  assert.match(offer, /<Cut text=\{d\.what\} lines=\{2\} tight all=\{all\} onAll=\{setAll\} \/>/);
  // The command a check runs is never cut: it is what the press allows.
  assert.match(offer, /<code className="lc-mono">\{commandLine\(d\.when\.command\)\}<\/code>/);
  assert.match(ui("bots/Cut.tsx"), /\{all \? "Show less" : "Show more"\}/);
  const team = ui("bots/BotCards.tsx").split('className="lc-bk-acts"')[1].split("</div>")[0];
  const safety = ui("bots/Safety.tsx");
  const cards = { offer, team, safety: safety.slice(safety.indexOf("export function StuckCard")), skill: ui("bots/settings/SkillOffer.tsx"), apps: ui("bots/apps/AppCards.tsx"), telegram: ui("bots/telegram/ConnectCard.tsx"), customer: ui("bots/telegram/CustomerCard.tsx"), move: ui("bots/MoveCard.tsx"), twice: ui("bots/TwiceCard.tsx"), desk: ui("bots/desk/DeskItems.tsx") };
  for (const [name, card] of Object.entries(cards)) {
    const buttons = card.match(/className="lc-btn l-focus"[^>]*/g) ?? [];
    assert.ok(buttons.length > 0, name);
    for (const b of buttons) assert.match(b, /data-size="lg"/, `${name}: ${b}`);
  }
  for (const [sheet, card] of [["bots/settings/settings.css", ".lc-sko"], ["bots/safety.css", ".lc-sf-card"], ["bots/server-page.css", ".lc-mvc"], ["bots/apps/apps.css", ".lc-app-offer"]]) assert.match(ui(sheet), new RegExp(`\\n\\${card} \\{[^}]*width: 440px`), card);
});
