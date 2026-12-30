/*
  docs/PRIVACY.md's table "Every file Liner Code keeps, and where" says every: the names the engine joins to its data folder, and to a bot's
  own folder in it, are read out of the source here and each has to stand in the table. Run with
  `node --test engine/test/kept-files.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "../..");
const privacy = readFileSync(join(root, "docs/PRIVACY.md"), "utf8");
const table = privacy.slice(privacy.indexOf("<summary>Every file Liner Code keeps, and where</summary>")).split("</details>")[0];

/** Where a plain `home` is another tool's folder, or the person's own. Liner Code headless, on another computer, has a folder of its own. */
const NOT_OURS = /^(?:headless\/.*|(?:bot-)?imports\/.*|tool-address\.ts|dsh-hosts\.ts|providers\/(?:acp|claude)\.ts)$/;
/** How those that use Liner Code's folder as well name it. */
const OURS = /store\.home$|^linerHome$/;
/** Kept only while Liner Code is run from its source. */
const FROM_SOURCE = new Set(["dev-token"]);

function kept(): { home: string[]; bot: string[] } {
  const src = join(root, "engine/src");
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts")).map((f) => ({ f: f.replaceAll("\\", "/"), text: readFileSync(join(src, f), "utf8") }));
  const named = new Map(files.flatMap(({ text }) => [...text.matchAll(/^(?:export )?const ([A-Z][A-Z_]*) = "([^"]+)";/gm)].map((m): [string, string] => [m[1], m[2]])));
  const [home, bot] = [new Set<string>(), new Set<string>()];
  for (const { f, text } of files) {
    // A name of the file's own first: FILE is another in each.
    const own = new Map([...text.matchAll(/^const ([A-Z][A-Z_]*) = "([^"]+)";/gm)].map((m): [string, string] => [m[1], m[2]]));
    const name = (said: string) => (said.startsWith('"') ? said.slice(1, -1) : (own.get(said) ?? named.get(said)));
    for (const [, at, said] of text.matchAll(/\bjoin\(((?:\w+\.)*(?:home|linerHome)), *("[^"]+"|[A-Z][A-Z_]*\b)/g)) {
      const n = name(said);
      // A name with a dot in front, or a path, stands in the person's home: a tool's folder there.
      if (n !== undefined && !/^\.|\//.test(n) && (!NOT_OURS.test(f) || OURS.test(at))) home.add(n);
    }
    for (const [, said] of text.matchAll(/\bjoin\(botDir\([^)]*\), *("[^"]+"|[A-Z][A-Z_]*\b)/g)) if (name(said) !== undefined) bot.add(name(said)!);
  }
  return { home: [...home].sort(), bot: [...bot].sort() };
}

test("Every file and folder Liner Code keeps in its data folder, and in a bot's, has a row in docs/PRIVACY.md", () => {
  const { home, bot } = kept();
  assert.ok(home.includes("state.json") && home.includes("servers") && home.length > 40 && bot.includes("memory.json") && bot.includes("apps.json"), "the names were read");
  const says = (path: string) => [`${path}\``, `${path}/`].some((p) => table.includes(p));
  assert.deepEqual(home.filter((n) => !FROM_SOURCE.has(n) && !says(`~/.liner-code/${n}`) && !says(`~/.liner-server/${n}`)), []);
  assert.deepEqual(bot.filter((n) => !says(`~/.liner-code/bots/<id>/${n}`)), []);
});
