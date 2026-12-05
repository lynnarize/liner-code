/*
  Settings › Agent tools (ui/src/app/settings/AgentTools.tsx): what a tool's page may draw. An account's sign-in line is
  built with its variables and their values in front (engine/src/providers/added.ts accountProvider), so a router's token
  typed in Variables would be on screen if that line were shown.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const span = (src: string, from: string, to: string) => {
  const at = src.indexOf(from);
  assert.ok(at >= 0, `marker not found: ${from}`);
  return src.slice(at, src.indexOf(to, at) + to.length);
};

test("An account's sign-in line, which carries its variables with their values, is never drawn on its page in Agent tools", () => {
  const src = read("settings/AgentTools.tsx");
  const tech = span(src, "function Technical(", "\n}\n");
  const drawn = tech.split("\n").filter((l) => /\{p\??\.login\}/.test(l));
  assert.ok(drawn.length >= 1, "Technical details no longer shows a tool's own sign-in command, or it moved");
  for (const l of drawn) assert.match(l, /!account\b/, "an account's sign-in line (VAR='value' claude /login) is drawn in Technical details");
  // Nowhere else on the page is a sign-in line drawn as words: elsewhere it is only run in the Terminal.
  assert.deepEqual(src.split("\n").filter((l) => /\{p\??\.login\}/.test(l)), drawn, "a sign-in line is drawn outside Technical details");
});
