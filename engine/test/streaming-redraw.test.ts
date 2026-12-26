/*
  A reply that streams redraws as little as it can: the turn keeps one shape while only the words of what streams grow
  (ui/src/app/turn-shape.ts), the block that streams reads its own words (Timeline.tsx), and a streaming answer reads
  again only its last block (the vendored Liner UI markdown, bundled here with esbuild as the app's build does). Run with
  `node --test engine/test/streaming-redraw.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { Item } from "../../contracts/src/index.ts";
import { latestIn, liveText, liveThoughts, turnShape } from "../../ui/src/app/turn-shape.ts";

const ui = fileURLToPath(new URL("../../ui/src/", import.meta.url));
const source = (file: string) => readFileSync(`${ui}${file}`, "utf8");

type Text = Extract<Item, { kind: "text" }>;
type Thinking = Extract<Item, { kind: "reasoning" }>;
const mark = (status: "running" | "done", more: Partial<Extract<Item, { kind: "turn" }>> = {}): Item => ({ kind: "turn", id: "m1", turn: 1, at: 0, agent: "builder", model: "demo:demo", status, ...more });
const you: Item = { kind: "user", id: "u1", turn: 1, at: 0, text: "Write it up" } as Item;
const reply = (text: string, streaming = true): Text => ({ kind: "text", id: "r1", turn: 1, at: 5, text, streaming });
const thinking = (text: string, streaming = true): Thinking => ({ kind: "reasoning", id: "t1", turn: 1, at: 3, text, streaming });

test("A turn's shape stays the same array while only the words of its streaming reply grow, and the reply's words read from the timeline are the newest", () => {
  const first = [you, mark("running"), reply("Hello")];
  const shape = turnShape(first);
  const next = [you, first[1], reply("Hello, world")];
  assert.equal(turnShape(next, shape), shape, "a frame of words gave the turn a new shape, so the whole turn redraws");
  assert.equal(turnShape([you, first[1], reply("Hello, world, again")], shape), shape);
  assert.equal(liveText(next, shape[2] as Text), "Hello, world", "the block that streams reads the words the turn's shape keeps from an older frame");
  assert.equal(liveText(undefined, shape[2] as Text), "Hello", "with no timeline to read, the item's own words stand");
});

test("A turn's shape changes when the reply finishes, an item comes, or the turn ends, so nothing it shows is left behind", () => {
  const shape = turnShape([you, mark("running"), reply("Hello")]);
  const done = turnShape([you, shape[1], reply("Hello, world", false)], shape);
  assert.notEqual(done, shape, "a reply that finished kept the words it had while streaming");
  assert.equal((done[2] as Text).text, "Hello, world");
  assert.notEqual(turnShape([you, shape[1], reply("Hello"), { kind: "notice", id: "n1", turn: 1, at: 9, text: "Note" } as Item], shape), shape, "a new item didn't change the shape");
  const ended = turnShape([you, mark("done"), reply("Hello, world")], shape);
  assert.equal((ended[2] as Text).text, "Hello, world", "a turn that ended keeps an older frame of its words, and Copy would take those");
});

test("A lead writing its plan keeps its words in the turn's shape, since the turn splits them around the plan", () => {
  const shape = turnShape([you, mark("running", { planning: true }), reply("Plan: <plan>")]);
  const next = turnShape([you, shape[1], reply("Plan: <plan>1. Read")], shape);
  assert.notEqual(next, shape);
  assert.equal((next[2] as Text).text, "Plan: <plan>1. Read");
});

test("Thinking's first words change the turn's shape and its later words don't, and the live line still reads the newest", () => {
  const empty = turnShape([you, mark("running"), thinking("")]);
  const started = turnShape([you, empty[1], thinking("Look")], empty);
  assert.notEqual(started, empty, "thinking that got its first words has a row now, and the shape kept it empty");
  const later = [you, empty[1], thinking("Look at the store first.")];
  assert.equal(turnShape(later, started), started);
  const live = liveThoughts(later, started);
  assert.notEqual(live, started);
  assert.equal((live[2] as Thinking).text, "Look at the store first.", "the live line said an older frame of the thought");
  assert.equal(liveThoughts(later, started, live), live, "the live line read the same thought again as a new list");
  const words = [you, empty[1], thinking("Look", false), reply("Hi")];
  const shape = turnShape(words);
  assert.equal(liveThoughts([you, empty[1], words[2], reply("Hi there")], shape), shape, "a reply's words made the live line read the turn again");
});

test("The timeline draws each turn from its shape, and a reply and a thought read their own words while they stream", () => {
  const timeline = source("app/Timeline.tsx");
  assert.match(timeline, /turnShape\(t\.items, kept\.current\.get\(t\.turn\)\)/, "the turns are drawn from their items as they come, so a frame of words redraws every turn");
  assert.match(timeline, /<Answer it=\{it\} planning=\{planning\}/, "a reply is drawn by the turn from its own words, which the shape keeps from an older frame");
  assert.match(timeline, /const Answer = memo\(function Answer[\s\S]{0,200}useWords\(it\)/, "a reply's block doesn't read its own words");
  assert.match(timeline, /function Thought\([\s\S]{0,200}useWords\(shaped\)/, "a thought doesn't read its own words");
  assert.match(timeline, /liveThoughts\(list, shape/, "the live line says the thought from the turn's shape");
});

test("Your messages select only what they use of the session, so a session that changes as it works doesn't redraw every one of them", () => {
  const timeline = source("app/Timeline.tsx");
  const at = timeline.indexOf("function You(");
  const you = timeline.slice(at, timeline.indexOf("\n}\n", at));
  for (const m of you.matchAll(/useEngine\(\(s\) => ([^;]+)\);/g)) assert.doesNotMatch(m[1], /^threadOf\(s, threadId\)\)?$/, "a message selects the whole session, which is a new object many times a turn");
  assert.match(you, /useEngine\(\(s\) => threadOf\(s, threadId\)\?\.status === "running"\)/, "a message doesn't know whether its session is working");
});

test("A message sent in a long session redraws the turn it starts and none before it: only the newest turn is told that it is", () => {
  const old: Item[] = [you, mark("done"), reply("Hello", false)];
  assert.equal(latestIn(old, 3), undefined);
  assert.equal(latestIn(old, 4), latestIn(old, 3), "an old turn is told another number with every message, and is drawn again");
  assert.equal(latestIn(old, 1), 1);
  assert.equal(latestIn(old, undefined), undefined);
  const timeline = source("app/Timeline.tsx");
  const at = timeline.indexOf("const Turn = memo(function Turn(");
  const turn = timeline.slice(at, timeline.indexOf("\n});\n", at));
  assert.doesNotMatch(turn, /useEngine\(\(s\) => threadOf\(s, threadId\)\?\.turns\)/, "each turn asks for the session's count itself");
  assert.match(timeline, /latest=\{latestIn\(list, newest\)\}/);
});

test("A turn's tags are measured by the observer alone, in the frame they are drawn in, so opening a long session lays out no turn that is out of sight", () => {
  const timeline = source("app/Timeline.tsx");
  const at = timeline.indexOf("function DidTags(");
  const tags = timeline.slice(at, timeline.indexOf("\n}\n", at));
  assert.doesNotMatch(tags, /^\s*measure\(\);/m, "a width is read as each turn is drawn, which lays that turn out");
  assert.match(tags, /new ResizeObserver\(\(\) => flushSync\(measure\)\)/, "tags that don't fit are painted for a frame before they are cut");
});

/** The vendored markdown parser, bundled as the app's build bundles it. */
async function loadMarkdown() {
  const out = await build({ entryPoints: [`${ui}liner/pro/ai-kit/markdown.tsx`], bundle: true, write: false, format: "esm", platform: "node", logLevel: "error", loader: { ".css": "empty" }, jsx: "automatic" });
  return (await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`)) as { parseMarkdown: (src: string, partial?: boolean) => { start: number }[]; createMarkdownParser: () => (src: string, partial?: boolean) => { start: number }[] };
}

test("A streaming answer keeps its finished blocks as the same objects when only its tail grows", async () => {
  const { createMarkdownParser } = await loadMarkdown();
  const parse = createMarkdownParser();
  const a = parse("One.\n\nTwo.\n\nThr", true);
  const b = parse("One.\n\nTwo.\n\nThree, and more", true);
  assert.equal(b.length, 3);
  assert.equal(b[0], a[0], "a finished block was read again, and it redraws with every step");
  assert.equal(b[1], a[1]);
  assert.notEqual(b[2], a[2]);
});

test("Reading an answer block by block as it grows gives what reading it whole gives, with an open fence, a list and a blank line inside a fence", async () => {
  const { createMarkdownParser, parseMarkdown } = await loadMarkdown();
  const reply = "Intro **bold\n\n1. one\n2. two\n\n3. three\n\nAfter the list.\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\n- a\n  - nested\n\n  more of a\n- b\n\n> quote\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n## Head\n\n```\nan open fence\n\nstill in it";
  const parse = createMarkdownParser();
  for (let i = 0; i <= reply.length; i++) {
    const shown = reply.slice(0, i);
    assert.deepEqual(parse(shown, true), parseMarkdown(shown, true), `the answer read in steps differs at ${JSON.stringify(shown.slice(-24))}`);
  }
  assert.deepEqual(parse(reply, false), parseMarkdown(reply, false), "the finished answer differs from reading it whole");
});

test("The streamed answer parses with the parser that keeps its finished blocks, not the whole text on every step", () => {
  const streamed = source("liner/pro/ai-kit/streamed.tsx");
  assert.doesNotMatch(streamed, /parseMarkdown\(shown/, "every reveal step reads the answer again from its start");
  assert.match(streamed, /useState\(createMarkdownParser\)/);
});
