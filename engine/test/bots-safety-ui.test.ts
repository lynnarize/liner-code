/*
  What the app says of bots kept in hand (ui/src/app/bots/safety-words.ts), and that its screens press what they say: the strip and
  the box while all are paused, a stuck turn's card, who has the Browser, the backup model's lines and card, the week's cap, Test
  now in a person's words, and Pause all's shortcut, which is no other command's. Run with `node --test engine/test/bots-safety-ui.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import type { Bot, BotHold, BotTask, Thread } from "../../contracts/src/index.ts";
import { weekFrom } from "../../contracts/src/index.ts";
import { backWords, capCard, capLine, holdCard, holdLine, longWords, movedWords, pausedBox, pauseWords, saidPlain, sharesHead, stuckCard, testWords, usageRow } from "../../ui/src/app/bots/safety-words.ts";
import { formOf, mergesOf, prMerges, whenOf, whenWords } from "../../ui/src/app/bots/wake-words.ts";
import { botLine, botState } from "../../ui/src/app/bots/words.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
/** Tuesday 22 December 2026, 14:03. */
const NOW = new Date(2026, 11, 22, 14, 3).getTime();
const MIN = 60_000;
const DAY = 86_400_000;
const bots = [{ id: "p", name: "Pilot" }, { id: "k", name: "Keel" }];
const bot = (o: Partial<Bot> = {}): Bot => ({ id: "p", name: "Pilot", face: { shape: "round", tint: "navy" }, job: "Fixes bugs", version: 1, agent: "@claude:claude-opus-5-5", limit: "shows", projectId: "x", threadId: "t", createdAt: 1, updatedAt: 1, ...o });

test("While all bots are paused the strip says when, whose turn stopped, and which computer couldn't be reached; the rows and faces sleep", () => {
  const at = NOW - MIN;
  assert.equal(pauseWords({ at, stopped: ["p"] }, bots, NOW), "You paused all bots at 14:02. Pilot stopped mid-turn and goes on from there; nothing was lost.");
  assert.equal(pauseWords({ at, stopped: ["p", "k"] }, bots, NOW), "You paused all bots at 14:02. Pilot and Keel stopped mid-turn and go on from there; nothing was lost.");
  assert.equal(pauseWords({ at: at - DAY, stopped: [], elsewhere: ["harbor"] }, bots, NOW), "You paused all bots yesterday at 14:02. Nothing was lost. harbor didn't answer, so bots there may still run.");
  assert.equal(pausedBox("Cove"), "Bots are paused. Writing to Cove wakes only Cove.");
  const pause = { at, stopped: [] };
  const task = { id: "1", botId: "p", title: "Add a week view", state: "working" } as BotTask;
  assert.deepEqual(botLine(bot(), undefined, [task], { pause }), { text: "Paused · Add a week view waits" });
  assert.equal(botState(bot(), undefined, [], [], true), "asleep");
  const asks = { id: "t", status: "waiting", asking: { text: "Which one?" } } as unknown as Thread;
  assert.equal(botLine(bot(), asks, [], { pause }).asks, true, "what it asked stays");
  assert.equal(botState(bot(), asks, [], [], true), "awake", "it sleeps while it asks");
  const answers = { id: "t", status: "running" } as Thread;
  assert.equal(botState(bot(), answers, [], [], true), "working", "a paused bot the person wrote to answers");
});

test("A stuck turn's card names how long, what it was at and what is still there, and its row says so in the warning colour", () => {
  assert.equal(longWords(5 * MIN), "5 minutes");
  assert.equal(longWords(70 * MIN), "1 hour 10 minutes");
  assert.deepEqual(stuckCard({ tool: "Claude Code", quietMs: 5 * MIN, title: "Fix it" }, "Pilot"), { head: "Pilot was stopped", side: "No progress for 5 minutes", text: "Nothing came from Claude Code any more. Nothing was lost; the session is still there." });
  assert.match(stuckCard({ tool: "Codex", quietMs: MIN, command: "npm test" }, "Pilot").text, /^A command kept running and nothing came from it any more\./);
  assert.deepEqual(botLine(bot({ stuck: { item: "i", at: 1 } }), undefined, []), { text: "Stopped: no progress", tone: "warn" });
});

test("A bot that waits says who has the Browser, or whose turn it is in the folder", () => {
  const h: BotHold = { id: "h", botId: "k", taskId: "1", what: "browser", by: { threadId: "x", title: "Add a week view", botId: "p", since: NOW - 2 * MIN }, since: NOW };
  const c = holdCard(h, bots, NOW);
  assert.deepEqual([c.head, c.side, c.first], ["Keel waits for the Browser", "Pilot has it, 2 minutes", "Let Keel go first"]);
  assert.equal(holdLine(h, bots), "Waits: Pilot has the Browser");
  const f: BotHold = { ...h, what: "folder", project: "foreshore", by: { threadId: "x", title: "Write the readme", since: NOW } };
  assert.equal(holdCard(f, bots, NOW).first, undefined, "the person's own session is never put after a bot");
  assert.equal(holdLine(f, bots), "Waits: you are in foreshore");
});

test("The move to a backup is one line by the plan's name, and the card says when its own model is back and how full the plan is", () => {
  assert.equal(movedWords({ from: "claude:a", to: "codex:b", why: "plan", percent: 90 }), "Claude plan at 90% · now on");
  assert.equal(movedWords({ from: "codex:b", to: "claude:a", why: "limit" }), "ChatGPT plan is used up · now on");
  assert.equal(movedWords({ from: "codex:b", to: "claude:a", why: "plan", back: true }), "Claude plan has room again · back on");
  assert.equal(backWords({ until: NOW + 3 * DAY }, NOW), "Back on Friday");
  assert.equal(backWords({ until: NOW + 60 * MIN }, NOW), "Back today, 15:03");
  assert.equal(backWords({}, NOW), "Back when its plan has room");
  assert.deepEqual(usageRow([{ label: "5-hour", usedPercent: 99, resetsAt: NOW - 1 }, { label: "Weekly", usedPercent: 62, resetsAt: NOW + 3 * DAY }], NOW), { percent: 62, line: "Weekly limit resets Friday" });
  assert.equal(usageRow([], NOW), undefined);
  assert.equal(sharesHead({ plan: "Claude plan", label: "Weekly" }), "Your Claude plan, this week");
});

test("At its week's cap a bot asks once a week whether it may go on, and the page says it is reached", () => {
  const week = weekFrom(NOW);
  const at = bot({ wakeWeek: { from: week, tokens: 3_000_000 } });
  const own = [{ botId: at.id }];
  assert.equal(capCard(at, [], NOW), undefined, "with no routine it wakes for nothing");
  assert.equal(capCard(at, own, NOW)?.head, "Pilot reached its part of your plan");
  assert.deepEqual(capLine(at, NOW), { text: "Reached", tone: "warn" });
  assert.equal(capCard({ ...at, capWait: week }, own, NOW), undefined);
  assert.equal(capCard({ ...at, capGo: week }, own, NOW), undefined);
  assert.equal(capLine({ ...at, capGo: week }, NOW).text, "Goes on this week");
  assert.equal(capCard({ ...at, wakeWeek: { from: week - 7 * DAY, tokens: 3_000_000 } }, own, NOW), undefined, "last week's count is over");
});

test("Test now says what a check saw in a person's words, and what the bot would do", () => {
  assert.equal(saidPlain('{"wakeAgent":false,"number":42,"title":"Add a week view","state":"OPEN","url":"https://x"}'), "number: 42, title: Add a week view, state: open");
  const t = { ok: true, seconds: 1 };
  assert.equal(testWords({ ...t, said: "", wakes: false }, "Pilot", false), "Test: nothing there now. Pilot would stay quiet.");
  assert.equal(testWords({ ...t, said: "run 41 failed", wakes: true }, "Pilot", false), "Test: run 41 failed. Pilot wakes when this changes.");
  assert.equal(testWords({ ...t, said: "merged", wakes: true }, "Pilot", true), "Test: merged. Pilot would wake now.");
  assert.equal(testWords({ ok: false, said: "gh: not logged in", wakes: false, seconds: 1 }, "Pilot", true), "Test: it failed. gh: not logged in");
});

test("A watch for a pull request to merge and a routine for the plan's new week open again on the choice they were made with", () => {
  const w = whenOf({ ...formOf({ kind: "reset" }), pick: "merged", pr: "#42" });
  assert.deepEqual(w, { kind: "check", command: prMerges(42), minutes: 15, once: true });
  assert.equal(mergesOf(prMerges(42)), "42");
  assert.ok(!("missing" in w) && formOf(w).pick === "merged" && formOf(w).pr === "42");
  assert.ok("missing" in whenOf({ ...formOf({ kind: "reset" }), pick: "merged", pr: "week view" }));
  assert.deepEqual(whenOf(formOf({ kind: "reset" })), { kind: "reset" });
  assert.equal(whenWords({ kind: "reset" }), "When your plan starts a new week");
});

test("Pause all bots has a shortcut that is no other command's, a row in Search, and one strip in a bot's chat with Resume", () => {
  const map = ui("keymap.ts");
  assert.match(map, /\{ id: "pause-bots", label: "Pause all bots, or resume them", group: "Anywhere", keys: \["mod\+alt\+p"\] \}/);
  assert.equal([...map.matchAll(/"mod\+alt\+p"/g)].length, 1);
  assert.match(ui("App.tsx"), /is\(e, "pause-bots"\)[\s\S]{0,120}togglePauseAll\(\)/);
  // Search and the Bots icon's menu take it from one list.
  assert.match(ui("bots-menu.tsx"), /id: "pause-bots", label: pause\.title/);
  assert.match(ui("App.tsx"), /botsMenu\(\{[^}]*pause: pauseMenu/);
  const chat = ui("bots/BotChat.tsx");
  assert.match(chat, /<PauseLine \/>/);
  assert.match(ui("bots/Safety.tsx"), /pauseAllBots\(false\)/);
  assert.match(ui("bots/BotPage.tsx"), /<ThinksWith bot=\{bot\} \/>/);
  // Its own file, with nothing dotted and no colour of its own.
  const css = ui("bots/safety.css");
  assert.doesNotMatch(css, /dotted|dashed|#[0-9a-f]{3,8}\b/i);
  assert.doesNotMatch(css, /animation|transition/, "nothing here moves, so there is nothing for Reduce Motion to stop");
});

test("No bot screen reads the engine's state in the middle of what it draws: a part that isn't drawn would change the order of its hooks and break the page", () => {
  for (const f of readdirSync(new URL("../../ui/src/app/bots/", import.meta.url)).filter((x) => x.endsWith(".tsx"))) assert.doesNotMatch(ui(`bots/${f}`), /=\{[^\n]*\buse(?:Engine|Items|State|Ref|Effect)\(/, f);
});
