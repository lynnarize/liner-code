/*
  What the app says of a bot's computer and what a key pressed over it is there (ui/src/app/bots/desk/desk-words.ts).
*/
import assert from "node:assert/strict";
import { test } from "node:test";
import { deskRow, deskSays, deskUsed, keyHand, keysym, pastes } from "../../ui/src/app/bots/desk/desk-words.ts";
import { onOpenDesk, openDesk } from "../../ui/src/app/bots/desk/open-desk.ts";

const b = { id: "bot_1" };
const row = (desks: Parameters<typeof deskRow>[1], bot: Parameters<typeof deskRow>[0] = b) => deskRow(bot, desks, "this Mac");
const key = (key: string, o: Partial<Parameters<typeof keyHand>[0]> = {}) => ({ key, code: "", keyCode: 65, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...o });

test("The row says how the computer is, and its press gets what is missing first", () => {
  assert.deepEqual(row({ why: "set-up", list: [] }), { title: "Its own computer", line: "A desktop it can use here", does: "set-up" });
  assert.equal(row({ why: "old", list: [] })!.does, "update");
  assert.deepEqual(row({ why: "chrome", list: [] }), { title: "Its own browser", line: "Needs Google Chrome on this Mac", does: "chrome" });
  assert.deepEqual(row({ kind: "browser", list: [] }), { title: "Its own browser", line: "Asleep", does: "open" });
  assert.deepEqual(row({ kind: "desktop", list: [{ botId: "bot_1", state: "awake", on: "shop.example", seen: 1 }] }), { title: "Its own computer", line: "On shop.example", does: "open", picture: true });
  assert.equal(row({ kind: "desktop", list: [{ botId: "bot_2", state: "awake", seen: 1 }] })!.line, "Asleep", "another bot's isn't its own");
  assert.equal(row({ kind: "desktop", list: [] }, { ...b, deskAsk: "Sign in to Shop" })!.tip, "Sign in to Shop");
  assert.deepEqual(row({ kind: "desktop", list: [] }, { ...b, desk: false }), { title: "Its own computer", line: "Off" });
  assert.equal(row({ kind: "desktop", list: [] }, { ...b, lives: { on: "srv_1", state: "gone", at: 1 } as never }), undefined, "one that lives elsewhere is spoken of there");
  assert.equal(row({ list: [] }), undefined);
});

test("Under the screen it says whose hand is on it", () => {
  const d = { botId: "bot_1", state: "awake" as const, seen: 1 };
  assert.equal(deskSays(d, false), "Watching");
  assert.equal(deskSays({ ...d, control: "dv_1" }, true), "You’re in control");
  assert.equal(deskSays({ ...d, control: "dv_1" }, false), "Open in another window");
  assert.equal(deskSays({ ...d, control: "dv_1", showing: 1 }, true), "Show it the task");
  assert.equal(deskUsed(["a.example", "b.example", "c.example"]), "Was on a.example and 2 other sites");
});

test("On a Mac ⌘ is what Ctrl is on a desktop there, and a letter ⌥ makes is written and is no shortcut", () => {
  assert.equal(keysym("Meta", true), 0xffe3);
  assert.equal(keysym("Alt", true), undefined);
  assert.equal(keysym("Alt", false), 0xffe9);
  assert.equal(keysym("ü", true), 0xfc);
  assert.equal(keysym("€", true), 0x010020ac);
  assert.equal(keysym("Dead", true), undefined);
  assert.deepEqual(keyHand(key("å", { altKey: true }), true), { t: "key", down: true, key: "å", code: "", n: 65, text: "å" });
  assert.deepEqual(keyHand(key("a", { metaKey: true }), true), { t: "key", down: true, key: "a", code: "", n: 65, mods: 4 });
  assert.equal((keyHand(key("Enter"), true) as { text?: string }).text, "\r");
  assert.ok(pastes(key("v", { metaKey: true }), true) && !pastes(key("v", { ctrlKey: true }), true) && pastes(key("v", { ctrlKey: true }), false));
});

test("Opening a bot's computer is heard by that bot's chat alone", () => {
  const heard: string[] = [];
  const off = onOpenDesk("bot_1", (a) => heard.push(a.take ? "take" : "look"));
  openDesk("bot_2");
  openDesk("bot_1", { take: true });
  off();
  openDesk("bot_1");
  assert.deepEqual(heard, ["take"]);
});
