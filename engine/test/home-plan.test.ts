/*
  Home's greeting, its Plan button and where its permissions went (the owner's pick of four boards, 2027-01-02). The greeting and what Plan adds
  are run from greeting.ts; the rest is read from the sources, which draw it. Run with `node --test engine/test/home-plan.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { shownOf } from "../src/runtime.ts";

const { greetingAt, planned } = await import(new URL("../../ui/src/app/greeting.ts", import.meta.url).href);
const src = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const home = src("Home.tsx");
const composer = src("Composer.tsx");
const RULE = "Plan this first.";

test("The greeting goes by the time of day and your first name, and is whole without a name", () => {
  const said = [0, 4, 5, 11, 12, 17, 18, 23].map((h) => greetingAt(h, "Ana"));
  assert.deepEqual(said, ["Good evening, Ana", "Good evening, Ana", "Good morning, Ana", "Good morning, Ana", "Good afternoon, Ana", "Good afternoon, Ana", "Good evening, Ana", "Good evening, Ana"]);
  assert.deepEqual([6, 13, 20].map((h) => greetingAt(h, "")), ["Good morning", "Good afternoon", "Good evening"]);
});

test("With Plan on your words go first and the rule after them, and the chat shows your words alone", () => {
  const out = planned("  /review the login page  ", RULE);
  assert.deepEqual(out, { text: "/review the login page\n\nPlan this first.", shown: { text: "/review the login page" } });
  assert.deepEqual(shownOf(out.shown), out.shown, "the engine keeps something else as what the chat shows");
  // A picture with no words: the rule is all there is to say.
  assert.deepEqual(planned(" ", RULE), { text: RULE });
});

test("A planned ask too long for what the chat may show in its place is shown as it was sent, never cut", () => {
  const long = "a".repeat(2000);
  assert.equal(shownOf(planned(long, RULE).shown)?.text, long);
  assert.equal(planned(`${long}b`, RULE).shown, undefined);
  assert.equal(shownOf({ text: `${long}b` })?.text.length, 2000, "the engine keeps more now: greeting.ts SHOWN_MAX can follow it");
});

test("A planned Claude Code session that would start on Auto starts at Read only, its plan mode, and one at any other level stays there", () => {
  assert.match(home, /const planning = plan && mode_ !== "creator";/);
  assert.match(home, /const planHeld = planning && settings\.access === "auto" && settings\.agent\.startsWith\("@claude:"\) && !env && !comparing;/);
  assert.match(home, /const access_ = planHeld \? \("read" as const\) : settings\.access;/);
  // Its plan is a card there, so it isn't told to stop before it has shown one.
  assert.match(home, /const PLAN_HELD = "[^"]*show me the plan to approve\.";/);
  assert.doesNotMatch(/const PLAN_HELD = "([^"]*)"/.exec(home)![1], /stop/);
  // What is opened ahead for the draft is what it is started with, or the tool would be opened twice.
  assert.match(home, /fast: settings\.fast, access: access_, worktree: Boolean\(/);
  assert.match(home, /fast: settings\.fast, access: tw \? settings\.access : access_, worktree: worktree && project\.git/);
  // A yes to the plan takes it on to Auto, which is where it would have started.
  const runtime = readFileSync(new URL("../src/runtime.ts", import.meta.url), "utf8");
  assert.match(runtime, /if \(approve && this\.store\.thread\(threadId\)\.access === "read" && !heldRead\([^\n]*\) this\.store\.patchThread\(threadId, \{ access: "auto" \}\);/);
});

test("Plan goes with the ask wherever it is sent: this computer, another one, a comparison and a team's goal", () => {
  assert.match(home, /const ask = planning \? planned\(m\.text, PLAN_THIS\) : \{ text: m\.text \};/);
  assert.match(home, /envStart\(env\.id, project\.id, ask\.text, /);
  assert.match(home, /"compare\.start", \{ projectId: project\.id, text: ask\.text, /);
  assert.match(home, /const out = planning && \(goal\.trim\(\) \|\| m\.files\.length\) \? planned\(goal, planHeld && !tw \? PLAN_HELD : PLAN_THIS\) : \{ text: goal \};/);
  assert.match(home, /rpc\("thread\.send", \{ id: t\.id, \.\.\.out, files: m\.files \}\)/);
});

test("Plan is one button that says whether it is on, straight after the +, and isn't offered in Workshop", () => {
  const row = composer.slice(composer.indexOf('<div className="lc-card-row" ref={tray}>'), composer.indexOf("<input ref={clip}"));
  assert.equal([...row.matchAll(/plus\}\s*\{plan && <PlanSwitch \{\.\.\.plan\} \/>\}/g)].length, 2, "Plan isn't after the + on this computer and on another");
  assert.match(composer, /<button type="button" className="lc-plan l-focus" aria-pressed=\{on\}/);
  assert.match(home, /plan=\{mode_ === "creator" \? undefined : \{ on: plan, onChange: setPlan \}\}/);
});

test("On a Home the permissions are a row of the + menu, and the box says them in words only where they aren't the usual ones, and Full access always", () => {
  assert.match(composer, /const accessInPlus = homeRow && !accessLock && !remoteWho;/);
  assert.match(composer, /const accessSaid = !accessInPlus \|\| settings\.access === "full" \|\| settings\.access !== usualAccess;/);
  assert.match(composer, /\{ key: "access", label: "Permissions", icon: <LevelIcon size=\{16\} \/>, value: lev\.short, say: lev\.label, body: permissionRows \}/);
  // With no icon to fall back on, the words stay where the row gets narrow.
  assert.match(src("app.css"), /\.lc-card-row\[data-give~="access"\] \.lc-access:has\(> svg\) \.lc-ctl-label,/);
});

test("Under Plan a new idea, which turns Plan on, the quick starts begin your words, and one you added nothing to makes way for the next", () => {
  const chips = home.slice(home.indexOf('<div className="lc-home-chips">'), home.indexOf('className="lc-home-foot"'));
  assert.match(chips, /onClick=\{\(\) => \(setPlan\(true\), [^\n]*focus\(\)\)\}>\s*<I\.plan size=\{16\} \/>\s*Plan a new idea/);
  assert.deepEqual([...chips.matchAll(/beginWith\(BEGIN\.(\w+)\)/g)].map((m) => m[1]), ["fix", "add", "explain"]);
  assert.match(chips, /\{!isNoProject\(project\) && \(\s*<button [^\n]*BEGIN\.explain/, "No project offers to explain itself");
  assert.match(home, /writeFor\("home", \(had\) => \(!had\.trim\(\) \|\| Object\.values\(BEGIN\)\.some\(\(b\) => b\.trim\(\) === had\.trim\(\)\) \? text : /);
});
