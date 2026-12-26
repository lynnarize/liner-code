/*
  How a tool that ended mid-turn is kept, as the real-tool check before 0.3.8 found it: a tool killed by a signal is a
  "runner" problem whatever its last words were, an ACP agent killed by a signal says so rather than "exited with null",
  and what Claude Code wrote on stderr is scrubbed of keys and your home before it joins the error a session keeps.
  Read from the source. Run with `node --test engine/test/runner-exit-words.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

test("A tool that exited mid-turn is kept as the tool ending, even by a signal and with stderr words of its own", () => {
  assert.match(src("runtime.ts"), /said\?\.why === "overloaded" \? \{ kind: "rate-limit" as const \} : said\?\.why === "refusal" \? \{ kind: "model" as const \} : exited \? \{ kind: "runner" as const \} : \{\}/);
});

test("An ACP agent killed by a signal says the signal, not that it exited with null", () => {
  assert.match(src("providers/acp.ts"), /code !== null \? `\$\{bin\} exited with \$\{code\}\.` : `\$\{bin\} was ended by signal \$\{signal \?\? "unknown"\}\.`/);
  assert.doesNotMatch(src("providers/acp.ts"), /unstarted \|\| `\$\{bin\} exited with \$\{code\}\.`, \{ exitCode/);
});

test("What Claude Code wrote on stderr is scrubbed before it joins the error a session keeps", () => {
  const claude = src("providers/claude.ts");
  assert.match(claude, /const said = this\.marks\.get\(q\)\?\.said\?\.trim\(\);/);
  // The person's secrets go before it is cut to its last thousand letters, so half of one can't stay at the cut (vault-tools.test.ts).
  assert.match(claude, /stderr: \$\{scrub\(this\.shown\(said\)\.slice\(-1000\), this\.o\.env\)\}/);
  assert.match(claude, /import \{[^}]*\bscrub\b[^}]*\} from "\.\/types\.ts";/);
});
