/*
  A bot's chat reads as talking to someone (the owner, 2026-12-23): no "Working" and its clock, no "Worked for" and its steps; while
  the bot works its own face and "Thinking" stand where its next words will. Read from the source, as the page isn't run here.
  Run with `node --test engine/test/bots-thinking.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const timeline = read("Timeline.tsx");
const turn = timeline.slice(timeline.indexOf("const Turn = memo("), timeline.indexOf("const whoOf = "));

test("A bot's chat never shows a turn's clock, steps or cost, neither while the bot works nor after", () => {
  assert.match(turn, /if \(busyPart !== undefined && !chat\) blocks\.splice\([^\n]*<TurnLive /, "the Working line is in a bot's chat");
  assert.match(turn, /if \(part !== busyPart && !chat\) blocks\.splice\([^\n]*trail: all \}\);/, "Worked for and its steps are in a bot's chat");
  assert.match(turn, /if \(!running && marker && !chat && !gathered\.size && \(leadWords \|\| cost > 0\)\)/, "a turn with no step says how long it took");
  for (const f of ["bots/BotChat.tsx", "bots/GroupChat.tsx"]) assert.doesNotMatch(read(f), /LiveLine/, `${f} pins the live line over the message box`);
});

test("While a bot works its face and Thinking are the last row of the chat, after the last thing said, not while it asks you or its words arrive", () => {
  const row = turn.slice(turn.indexOf("const asksNow = "), turn.indexOf("// Over, a turn one agent answered"));
  assert.match(row, /if \(running && thinking && !asksNow && !items\.some\(\(x\) => x\.kind === "text" && x\.streaming\)\)/);
  assert.match(row, /blocks\.push\(\{ key: `thinking-\$\{saidLast\?\.id \?\? ""\}`/, "the row isn't the last, or keeps standing under words that end the turn");
  assert.ok(turn.indexOf("thinking-${") > turn.indexOf("<PlanCard threadId"), "something is drawn after it");
  assert.match(read("bots/BotChat.tsx"), /<Timeline [^\n]* chat [^\n]*thinking=\{thinking\} \/>/);
  assert.match(read("bots/GroupChat.tsx"), /<Timeline [^\n]* chat [^\n]*thinking=\{thinking\} sayHead/);
  const thinking = read("bots/Thinking.tsx");
  assert.match(thinking, /<BotFace face=\{bot\.face\} who=\{bot\.id\} state="thinking" size=\{24\} \/>/);
  assert.match(thinking, /<span className="l-shimmer">\{quiet \? "Still thinking" : "Thinking"\}<\/span>/);
  assert.match(thinking, /useState\(!after\)/, "it doesn't show at once after your message");
});

test("A chat's turn that stopped or failed still says so, in its own words", () => {
  assert.match(turn, /chat && it\.text === "You stopped this turn\." \? "You stopped it here\." : it\.text/);
  assert.match(turn, /if \(chat && \(ended === "stopped" \|\| ended === "error"\) && !items\.some\(\(x\) => x\.kind === "notice" \|\| x\.kind === "error" \|\| x\.kind === "limit"\)\)/, "one stopped with no notice ends without a word");
});

test("A bot's message box has no choice of Queue or Steer: what you send while it works waits for it, whatever a session was last set to", () => {
  const box = read("Composer.tsx");
  assert.match(box, /busy && !bot \? \(\s*<button type="button" className="lc-ib l-focus" aria-label="Steer"/, "the Steer icon shows in a bot's chat");
  assert.match(box, /const enterMode = canSteer && !bot \? mode : "queue";/, "Enter steers a bot when a session was last set to Steer");
  assert.match(box, /const send = async \(how: Outgoing\["mode"\] = bot \? "queue" : mode,/);
  assert.match(box, /const otherMode = enterMode === "steer" \? "queue" : "steer";/);
  assert.match(box, /void send\(!busy \? "queue" : e\.metaKey \|\| e\.ctrlKey \? otherMode : enterMode\);/, "⌘Enter no longer goes into the turn");
});
