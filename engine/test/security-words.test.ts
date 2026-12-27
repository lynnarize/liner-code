/*
  Liner Security's words, as the person reads them (the plain-words redesign): a scan is named by what it read ("Full scan",
  "Branch scan · fix/tide-midnight", "Quick checks", "Scan of #128", "Issue LIN-12"), old records included; a problem has a
  short name of a few words, cut at a word and never with "…"; the labels the app reads say Quick checks, Not a problem's
  reasons, Double-checked and Not sure; the history the engine writes uses the same words, and what an earlier build wrote
  reads in them too (eventText). Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { cleanShort, DEPTH_LABEL, DISMISS_LABEL, eventText, FREE_CHECK_LABEL, fixName, askName, lookText, scanName, SECOND_LOOK_LABEL, shortFrom, shortOf, SOURCE_LABEL } from "../../contracts/src/index.ts";
import { SECRET_PATTERNS, secretShort, shortIn } from "../src/security-checks.ts";
import { Security } from "../src/security.ts";
import { Store } from "../src/store.ts";

test("words: a scan is named by what it read, never by its project, and an old record reads the same", () => {
  assert.equal(scanName({ depth: "project" }), "Full scan");
  assert.equal(scanName({ depth: "branch", branch: "fix/tide-midnight" }), "Branch scan · fix/tide-midnight");
  assert.equal(scanName({ depth: "branch" }), "Branch scan", "a record saved before the branch was kept");
  assert.equal(scanName({ depth: "checks" }), "Quick checks");
  assert.equal(scanName({ depth: "pr", target: { kind: "pr", projectId: "p", number: 128 } }), "Scan of #128");
  assert.equal(scanName({ depth: "issue", target: { kind: "issue", projectId: "p", key: "LIN-12" } }), "Issue LIN-12");
  assert.equal(scanName({ depth: "issue", target: { kind: "issue", projectId: "p", key: "42" } }), "Issue #42");
  // As saved by an earlier build: its title said the project, its name doesn't.
  assert.equal(scanName({ depth: "project", title: "Sample project, in full" } as never), "Full scan");
});

test("words: a short name is a few words of the title, cut at a word, never with an ellipsis, and the scan's own when it gave one", () => {
  assert.equal(shortFrom("The station id goes into the database query as text"), "station id goes");
  assert.equal(shortFrom("lodash 4.17.20 has a known problem"), "lodash 4.17.20");
  assert.equal(shortFrom("Error pages show where in the code it failed."), "error pages show");
  assert.equal(shortFrom("A GitHub token is written in src/x.js"), "GitHub token is written");
  assert.equal(shortFrom("SQL built from the harbour id"), "SQL built");
  for (const t of ["The station id goes into the database query as text", "x".repeat(300), "An extraordinarily long-winded description of a problem"]) {
    const s = shortFrom(t);
    assert.ok(s.length <= 32 && s.split(" ").length <= 4 && !s.includes("…"), s);
  }
  assert.equal(cleanShort("  admin role check…\n"), "admin role check");
  assert.equal(cleanShort("one two three four five six seven"), "one two three four five");
  assert.equal(cleanShort("   "), undefined);
  assert.equal(cleanShort(42), undefined);
  assert.equal(shortOf({ title: "The admin page checks your role in the browser only" }), "admin page checks");
  assert.equal(shortOf({ short: "admin role check", title: "x" }), "admin role check");
  assert.equal(fixName({ short: "admin role check", title: "x" }), "Fix: admin role check");
  assert.equal(askName({ short: "admin role check", title: "x" }), "Ask: admin role check");
});

test("words: the labels the app reads are the plain words, their keys as stored", () => {
  assert.deepEqual(Object.values(DISMISS_LABEL), ["Already listed", "Not real", "Can't act on it", "We accept the risk", "Already handled", "Other"]);
  assert.deepEqual(Object.keys(DISMISS_LABEL), ["duplicate", "false-positive", "not-actionable", "accepted-risk", "mitigated", "other"]);
  assert.deepEqual(SOURCE_LABEL, { agent: "A scan", checks: "Quick checks", github: "GitHub alerts", sarif: "A report file (.sarif)" });
  assert.deepEqual(FREE_CHECK_LABEL, { secrets: "Passwords and keys in your files", packages: "Packages with known problems", files: "Files that shouldn't be in git" });
  assert.equal(DEPTH_LABEL.checks, "Quick checks only");
  assert.deepEqual(SECOND_LOOK_LABEL, { none: "Not checked yet", confirmed: "Double-checked", unconfirmed: "Not sure" });
  const all = [...Object.values(DISMISS_LABEL), ...Object.values(SOURCE_LABEL), ...Object.values(FREE_CHECK_LABEL), ...Object.values(DEPTH_LABEL), ...Object.values(SECOND_LOOK_LABEL)].join("\n");
  assert.doesNotMatch(all, /\bfindings?\b|free checks|second look|worktree/i);
  assert.doesNotMatch(all, /SARIF/, "a report file (.sarif), never SARIF alone");
});

test("words: the history the engine writes reads in the new words, and an earlier build's history reads in them too", () => {
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-words-home-")));
  store.putProject({ id: "p", name: "Sample project", path: mkdtempSync(join(tmpdir(), "lc-words-p-")), git: false, createdAt: 1 });
  const sec = new Security(store, {});
  const first = (source: "checks" | "github" | "sarif", file: string) => sec.add("p", { title: `A problem in ${file}`, severity: "low", source, file }).finding.activity[0].text;
  assert.deepEqual([first("checks", "a.js"), first("github", "b.js"), first("sarif", "c.js")], ["Found by the quick checks", "Imported from GitHub", "Imported from a report file (.sarif)"]);
  const f = sec.add("p", { title: "A problem in a.js", severity: "low", source: "sarif", file: "a.js" }).finding;
  assert.equal(f.activity.at(-1)?.text, "Raised again by a report file (.sarif)");
  assert.equal(sec.dismiss(f.id, "accepted-risk").activity.at(-1)?.text, "Not a problem (we accept the risk)");
  sec.reopen(f.id);
  assert.equal(sec.dismiss(f.id, "mitigated", "Only on the dev server").activity.at(-1)?.text, "Not a problem: Only on the dev server");
  // What earlier builds wrote, as the person reads it now.
  const old = ["Found by the free checks", "Brought in from GitHub", "Brought in from a SARIF report", "Raised again by the free checks", "Raised again by a SARIF report", "Confirmed by a second look", "A second look couldn't confirm it", "Dismissed", "Dismissed: Only on the dev server", "Fixed: the free checks no longer find it", "A fix started, in a worktree of its own", "Found by a scan", "Raised again by GitHub"];
  assert.deepEqual(old.map((text) => eventText({ text })), ["Found by the quick checks", "Imported from GitHub", "Imported from a report file (.sarif)", "Raised again by the quick checks", "Raised again by a report file (.sarif)", "Double-checked: it holds", "Double-checked: not sure it holds", "Marked as not a problem", "Not a problem: Only on the dev server", "Fixed: the quick checks no longer find it", "A fix started, in a separate copy", "Found by a scan", "Raised again by GitHub"]);
  // The new words are what they are.
  for (const e of sec.findings("p").flatMap((x) => x.activity)) assert.equal(eventText(e), e.text);
});


test("words: a short name never ends on a small word, and a secret in a long-named file is named without where it is", () => {
  assert.equal(cleanShort("Stripe live key in a-very-long-settings-file.json"), "Stripe live key");
  assert.equal(cleanShort("Anthropic API key in"), "Anthropic API key");
  assert.equal(cleanShort("admin role check and the"), "admin role check");
  // "sign in" and "logged in" are one phrase: the "in" stays.
  assert.equal(cleanShort("bypass sign in"), "bypass sign in");
  assert.equal(shortFrom("Anyone signed in can read another person's alert"), "anyone signed in");
  const pattern = (id: string) => SECRET_PATTERNS.find((p) => p.id === id)!;
  assert.equal(secretShort(pattern("anthropic-key"), "config/production-environment-settings.json"), "Anthropic API key");
  assert.equal(secretShort(pattern("stripe-live-key"), "src/payments/stripe-webhook-handler.ts"), "Stripe live key");
  assert.equal(secretShort(pattern("aws-access-key"), "src/config.js"), "AWS access key in config.js");
  assert.equal(shortIn("an-extraordinarily-long-file-name.pem", "in git"), "an-extraordinarily-long-file-name.pem");
  for (const s of [secretShort(pattern("anthropic-key"), "x".repeat(30)), secretShort(pattern("generic-secret"), "y".repeat(25) + ".env")]) assert.doesNotMatch(s, /\s(?:in|the|and|of|to)$/, s);
});

test("words: the double-check's stored words read in today's words", () => {
  assert.equal(lookText({ words: "Couldn't confirm: the second look didn't finish (it timed out)." }), "Not sure: the double-check didn't finish (it timed out).");
  assert.equal(lookText({ words: "It read station.js: the id reaches the query as text." }), "It read station.js: the id reaches the query as text.");
  assert.equal(lookText({}), undefined);
  assert.equal(lookText(undefined), undefined);
});
