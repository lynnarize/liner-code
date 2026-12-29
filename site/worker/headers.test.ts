/*
  What browsers are told to keep (public/_headers). Cloudflare sends those words with a missing file as well, and a new version
  reaches its servers one by one, so a page can meet a file that isn't there yet. Run with `node --test site/worker/headers.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const rules = read("../public/_headers").split("\n").filter((l) => l.trim() && !l.startsWith("#"));

test("A file that was missing while a new version rolled out is asked for again within the hour, not kept as missing for a year", () => {
  const kept = rules.filter((l) => /^\s+cache-control:/i.test(l));
  assert.ok(kept.length, "the site's files have a rule");
  for (const rule of kept) {
    assert.doesNotMatch(rule, /immutable/i);
    const age = Number(/max-age=(\d+)/i.exec(rule)?.[1]);
    assert.ok(age <= 3600, `${rule.trim()} keeps a 404 for ${age} seconds`);
  }
});

test("The rule for the site's files names the folder Astro puts them in", () => {
  const folder = /assets: '([^']+)'/.exec(read("../astro.config.mjs"))?.[1];
  assert.ok(folder, "astro.config.mjs names the folder");
  assert.ok(rules.includes(`/${folder}/*`), `public/_headers has a rule for /${folder}/*`);
});
