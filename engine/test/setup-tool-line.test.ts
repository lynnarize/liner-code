/*
  What a tool's row says in the first-time setup's Agents step (ui/src/app/setup-tool-line.ts), from what the real tools print, and how the row
  keeps that line out of the column its state stands in. Run with `node --test engine/test/setup-tool-line.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readyLine, versionNumber } from "../../ui/src/app/setup-tool-line.ts";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const page = read("Setup.tsx");
const css = read("setup.css");
const block = (sel: string) => {
  const at = css.indexOf(`\n${sel} {`);
  assert.ok(at >= 0, `no rule for ${sel}`);
  return css.slice(at, css.indexOf("}", at));
};

test("Of what a tool says of its version only the number is shown", () => {
  const said: [string | undefined, string][] = [
    ["codex-cli 0.180.0", "0.180.0"],
    ["Hermes Agent v1.0.3+257.g08b86d1 (2026.9.24) · upstream 01d014af", "1.0.3"],
    ["2.1.358 (Claude Code)", "2.1.358"],
    ["opencode v2.6.7", "2.6.7"],
    ["1.6.4", "1.6.4"],
    ["a build of my own", ""],
    ["", ""],
    [undefined, ""],
  ];
  for (const [from, to] of said) assert.equal(versionNumber(from), to, String(from));
});

test("The line says whose account a tool uses and its version, and nothing of how it is driven", () => {
  assert.equal(readyLine({ name: "Codex", version: "codex-cli 0.180.0", signedIn: true }), "Your Codex sign-in · 0.180.0");
  assert.equal(readyLine({ name: "Hermes", version: "Hermes Agent v1.0.3+257.g08b86d1 (2026.9.24) · upstream 01d014af" }), "Your Hermes setup · 1.0.3", "a sign-in is claimed that the tool never spoke of");
  assert.equal(readyLine({ name: "Claude Code", version: "2.1.358 (Claude Code)", signedIn: false, key: "Anthropic" }), "Your Anthropic key · 2.1.358");
  assert.equal(readyLine({ name: "Codex", signedIn: true }), "Your Codex sign-in");
  // The tool's own full words are the tooltip, not the line.
  const line = page.slice(page.indexOf("  const lineOf = "), page.indexOf("  const wholeOf = "));
  assert.doesNotMatch(line, /\.detail/, "the engine's own words are in the line again");
  assert.match(page, /const wholeOf = [^\n]*r\.p\?\.version, r\.p\?\.detail/);
});

test("A key is named only where the tool runs on it: with no sign-in of its own, or Claude Code set to bill a key", () => {
  const rule = page.slice(page.indexOf("  const keyOf = "), page.indexOf("\n", page.indexOf("  const keyOf = "))).replace("(r: ToolRow)", "(r)");
  const name = (r: object, keys: string[], billing = "plan") => new Function("KEYS", "KEY_OF", "keys", "billing", `${rule}\nreturn keyOf;`)([{ id: "anthropic", name: "Anthropic" }, { id: "openai", name: "OpenAI" }], { claude: "anthropic", codex: "openai" }, keys, billing)(r) as string | undefined;
  assert.equal(name({ id: "codex", p: { signedIn: false } }, ["openai"]), "OpenAI");
  assert.equal(name({ id: "codex", p: { signedIn: true } }, ["openai"]), undefined);
  assert.equal(name({ id: "claude", p: { signedIn: true } }, ["anthropic"]), undefined);
  assert.equal(name({ id: "claude", p: { signedIn: true } }, ["anthropic"], "key"), "Anthropic");
  assert.equal(name({ id: "claude", p: { signedIn: true } }, [], "key"), undefined);
  assert.equal(name({ id: "hermes", p: {} }, ["anthropic", "openai"], "key"), undefined);
});

test("A long line is cut where its column ends and never runs on under Ready: what is cut is a block, in a column that can give way", () => {
  // It was a span: inline, so the cut never held.
  assert.match(block(".lc-wel-cut"), /display: block;[^}]*overflow: hidden;[^}]*text-overflow: ellipsis;/);
  assert.match(block(".lc-wel-row"), /display: grid;\s*grid-template-columns: 28px minmax\(0, 1fr\) auto;/);
  assert.match(page, /<div className=\{cut \? "lc-wel-line lc-wel-cut" : "lc-wel-line"\} title=\{whole\}>/);
  assert.match(page, /line=\{lineOf\(r\)\} cut whole=\{wholeOf\(r\)\}/);
});

test("Tools that aren't here are rows on the same columns, so every Install stands under the last, with an odd number of them too", () => {
  const gone = page.slice(page.indexOf('<div className="lc-wel-gone">'), page.indexOf('<div className="lc-wel-last">'));
  assert.match(gone, /<Row key=\{r\.id\} off /);
  assert.doesNotMatch(css, /\.lc-wel-gone \{[^}]*grid-template-columns/, "they stand two to a line again");
  assert.match(block(".lc-wel-end > .lc-wel-tb"), /min-width: 76px;/);
});
