/*
  What is looked at every few seconds is asked one at a time (ui/src/app/one-ask.ts), and the looks of Where bots live go through it.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { oneAsk } from "../../ui/src/app/one-ask.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");

test("A look every few seconds never asks again while an answer is due, and a change meanwhile is asked for once after it", async () => {
  const waits: { ok: () => void; no: () => void }[] = [];
  const look = oneAsk(() => new Promise<void>((ok, no) => void waits.push({ ok, no: () => no(new Error("gone")) })));
  const over = async (how: "ok" | "no") => (waits.at(-1)![how](), await new Promise((r) => setTimeout(r, 0)));
  look();
  look();
  look();
  assert.equal(waits.length, 1);
  await over("ok");
  assert.equal(waits.length, 1, "the ticks that came meanwhile are let go");
  look();
  look("after");
  look("after");
  assert.equal(waits.length, 2);
  await over("no");
  assert.equal(waits.length, 3, "one that failed is over as well, and what changed is asked for once");
  await over("ok");
  look();
  assert.equal(waits.length, 4);
});

test("The phones, the bots and the facts of a computer are looked at one question at a time", () => {
  const phone = ui("bots/AddPhone.tsx");
  assert.equal(phone.match(/oneAsk\(\(\) => rpcMac\("phones\.state"/g)?.length, 2, "the row's and the pop-up's");
  for (const timer of phone.match(/setInterval\([\s\S]{0,240}?LOOK_MS\)/g)!) assert.doesNotMatch(timer, /rpcMac/);
  assert.match(ui("engine.ts"), /oneAsk\(\(\) => rpcMac\("servers\.bots", \{ id \}\)/);
  assert.match(ui("bots/server-bots.ts"), /readServerBots\(id, true\)/);
  assert.match(ui("bots/ServerPage.tsx"), /setInterval\(\(\) => document\.visibilityState === "visible" && readServerBots\(server\.id, true\)/);
  const tools = ui("bots/ServerTools.tsx");
  assert.match(tools, /oneAsk\(\(\) => rpcMac\("servers\.facts", \{ id \}\)/);
  assert.match(tools, /setUntil\(0\) : ask\(\)\), AGAIN_MS\)/);
});
