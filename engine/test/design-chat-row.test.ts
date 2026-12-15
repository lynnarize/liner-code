/*
  Liner Design's message box on the canvas (the redraw of 2026-12-13, boards Main, Picked and Working): its one quiet row
  says the last turn in a few words with its time, the lean is a chip in its tray, and the chat is the panel's Chat tab
  with the same box at its foot. The words are run (ui/src/app/design/chat-words.ts); the rest is read from the source.
  Run with `node --test engine/test/design-chat-row.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Item } from "../../contracts/src/index.ts";
import { counted, leanName, turnSaid } from "../../ui/src/app/design/chat-words.ts";

const read = (p: string) => readFileSync(new URL(`../../ui/src/app/${p}`, import.meta.url), "utf8");
const base = { threadId: "t", at: 0 };
const mark = (turn: number, status: "running" | "done" | "stopped" | "error", seconds?: number): Item => ({ ...base, id: `m${turn}${status}`, turn, kind: "turn", agent: "demo", model: "demo", status, ...(seconds !== undefined ? { seconds } : {}) }) as Item;
const write = (turn: number, frame: string, toolKind: "write" | "edit" = "write", id = `${turn}${frame}${toolKind}`): Item => ({ ...base, id, turn, kind: "tool", tool: toolKind === "write" ? "Write" : "Edit", toolKind, title: `Draw ${frame}`, path: `.liner/designs/tides/frames/${frame}.html`, status: "done" }) as Item;
const canvas = (turn: number, kind: string, input: object, id = `${turn}${kind}${JSON.stringify(input)}`): Item => ({ ...base, id, turn, kind: "tool", tool: `mcp__liner__design_${kind}`, toolKind: "other", title: kind, input: JSON.stringify(input), status: "done" }) as Item;

test("The quiet row says how many frames the last turn drew and how long it worked, small counts in words", () => {
  const items = [mark(1, "done", 134), ...["desktop", "brand", "phone", "station", "week", "dark", "web", "dial", "ribbon", "night"].map((f) => write(1, f))];
  assert.deepEqual(turnSaid(items), { turn: 1, running: false, status: "done", words: "Drew ten frames", seconds: 134 });
  assert.equal(counted(1, "frame"), "one frame");
  assert.equal(counted(14, "frame"), "14 frames");
});

test("A frame met in an earlier turn is changed, not drawn, and one frame is called by its name", () => {
  const names = (id: string) => ({ week: "Phone / Week", desktop: "Desktop / Today" })[id];
  const items = [mark(1, "done", 20), write(1, "desktop"), write(1, "week"), mark(2, "done", 4), write(2, "week", "write", "again")];
  assert.equal(turnSaid(items, names).words, "Changed Phone / Week");
  // Drawn and changed in one turn, and a picture made: one sentence.
  const more = [...items, mark(3, "done", 9), write(3, "station"), write(3, "night"), write(3, "desktop", "edit"), canvas(3, "picture", { frame: "web" })];
  assert.equal(turnSaid(more, names).words, "Drew two frames, changed Desktop / Today and made one picture");
});

test("A turn's parts add up their time, a sidekick's frames count, and a turn that touched no frame has no words of its own", () => {
  const side = { ...base, id: "sk", turn: 1, kind: "tool", tool: "mcp__liner__sidekick", toolKind: "task", title: "Sidekick", status: "done", agent: { frames: [{ name: "Phone / Empty", path: ".liner/designs/tides/frames/phone-empty.html" }] } } as unknown as Item;
  const said = turnSaid([mark(1, "done", 30), { ...(mark(1, "done", 12) as object), id: "fix" } as Item, canvas(1, "frame", { name: "Phone / Week" }), side]);
  assert.equal(said.seconds, 42);
  assert.equal(said.words, "Drew two frames");
  assert.equal(turnSaid([mark(1, "done", 2)]).words, undefined);
  assert.equal(turnSaid([mark(1, "running")]).running, true);
  assert.equal(turnSaid([]).turn, -1);
});

test("The lean's chip is named by its DESIGN.md's title, and says No lean quietly when there is none", () => {
  assert.equal(leanName({ off: "root", path: "DESIGN.md", text: "# Foreshore\n\nTide tables." }), "Foreshore lean");
  assert.equal(leanName({ off: "root", path: "DESIGN.md", text: "# Foreshore design system\n" }), "Foreshore lean");
  assert.equal(leanName({ off: "root", path: "docs/brand.md", text: "No heading here" }), "brand.md");
  assert.equal(leanName({ off: "builtin", text: "" }), "Liner 2.0 lean");
  assert.equal(leanName(null), "No lean");
  const skills = read("design/Skills.tsx");
  assert.match(skills, /data-none=\{lean \? undefined : true\}/, "No lean is not drawn quietly");
  assert.match(skills, /onClick=\{\(\) => openPanelTab\("lean"\)\}/, "the lean's chip does not open the panel's Lean tab");
  // In the tray straight after the model and the mode: the first of the dock's choices, whose chips follow them.
  const dock = read("design/Dock.tsx");
  assert.ok(dock.indexOf('{ key: "lean"') > 0 && dock.indexOf('{ key: "lean"') < dock.indexOf('{ key: "skills"'), "the lean is not the first chip after the mode");
  // A narrow box gives up the lean's words first.
  assert.match(read("design/chat.css"), /\.lc-card-row\[data-give~="short"\] \.ld-lean-b > \.ld-ell \{\s*display: none;/);
});

test("The chat is the panel's Chat tab with the one box at its foot, and the box leaves the canvas while it shows", () => {
  const chat = read("design/Chat.tsx");
  // Two states: on the canvas (min) or in the panel (open), read from the panel's tab and whether the panel shows.
  assert.match(chat, /return \{ size: open && tab === "chat" \? "open" : "min", minimise \};/);
  // The canvas's dock draws nothing while the chat is in the panel; the tab holds the composer's host and the conversation's.
  assert.match(chat, /if \(!hosts \|\| hosts\.size === "open"\) return null;/, "the box stays on the canvas while the Chat tab shows");
  const panel = chat.slice(chat.indexOf("export function ChatPanel("), chat.indexOf("const QUEUE_MAX"));
  assert.match(panel, /<Slot host=\{hosts\.body\}/);
  assert.match(panel, /<div className="ld-dock" data-place="panel"[^>]*>\s*<Slot host=\{hosts\.composer\}/);
  assert.match(read("design/panel/Chat.tsx"), /return <ChatPanel \/>;/, "the panel's Chat tab is still a stub");
  // No conversation opens inside the box on the canvas any more, and no column beside the canvas.
  assert.doesNotMatch(chat, /export function ChatOpen\(/);
  assert.doesNotMatch(chat, /setChat\(/, "something still keeps the old three sizes");
  // Every way in lands on the tab: the row's Open the chat, and an ask that waits in the conversation (once each).
  assert.match(chat, /export const openChat = \(\) => openPanelTab\("chat"\);/);
  assert.match(chat, /if \(fresh\.length\) openChat\(\);/);
  // The row on the canvas only: in the tab the conversation over the box says it.
  assert.match(read("design/Dock.tsx"), /const chat = thread && size === "min" \? <ChatMin thread=\{thread\} \/> : null;/);
  // One quiet row on the box: what is ahead of the code is the Build pill's and the Build tab's, not a second row with Update code.
  assert.doesNotMatch(read("design/Dock.tsx"), /<WaitRow\b/, "the box still stacks the ahead-of-the-code row under its quiet row");
});

test("A picked picture makes the box that picture's own, and the plain box stands in if it fails", () => {
  const dock = read("design/Dock.tsx");
  // Pictures.tsx says what a picture box is (a picture layer, or a box whose picture is its background).
  assert.match(dock, /const picture = Boolean\(usePictureLayer\(\)\);/);
  // The rows on top go with it, so an agent's ask still docks while a picture box is picked.
  assert.match(dock, /<PictureBox thread=\{thread\} project=\{project\} tab=\{tab\} top=\{top\} fallback=\{composer\} \/>/);
  // Drawn at once (no lazy step that shows the plain box first), in a boundary that falls back to the plain box.
  assert.match(dock, /<PictureFail fallback=\{fallback\}>\s*<PictureAsk \{\.\.\.p\} \/>/);
  assert.doesNotMatch(dock, /lazy\(/);
  assert.match(dock, /return this\.state\.failed \? this\.props\.fallback : this\.props\.children;/);
});
