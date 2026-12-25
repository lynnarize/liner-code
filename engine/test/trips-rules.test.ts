/*
  Which sessions stay on this Mac and why, what one is held to on a server, and what its agent is told (trip-rules.ts).
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Item, ServerFacts, Thread, TripRules } from "../../contracts/src/index.ts";
import { heldCap, heldRule, homeNote, levelThere, macProgram, mayGo, needsMac, rulesAt, rulesFrom, staysWhy, thereNote, type StayFacts } from "../src/trip-rules.ts";
import { temp } from "./trips-temp.ts";

const facts: ServerFacts = { host: "harbor", os: "Debian", arch: "x86_64", uptime: 1, memTotal: 8e9, memFree: 4e9, version: "1", zone: "UTC", bots: 0, busy: 0, room: 3, trips: true, tools: [{ id: "claude", label: "Claude Code", installed: true, signedIn: true }, { id: "codex", label: "Codex", installed: true, signedIn: true }] };
const thread = (o: Partial<Thread> = {}): Thread => ({ id: "t", projectId: "p", title: "A week view", agent: "@claude:claude-opus-5-5", status: "running", access: "auto", turns: 3, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0 }, createdAt: 1, updatedAt: 1, ...o }) as Thread;
const could = (o: Partial<StayFacts> = {}): StayFacts => ({ by: "sleep", auto: true, thread: thread(), project: { id: "p", trips: { s_1: { yes: true, at: 1 } } }, provider: "claude", named: false, server: { id: "s_1", connected: true, facts }, asks: true, asking: false, running: true, cut: false, busy: false, ...o });
const why = (o: Partial<StayFacts>) => staysWhy(could(o));

test("A session at work on a tool the server has, in a project with a yes, can go", () => {
  assert.equal(staysWhy(could()), undefined);
  assert.equal(why({ provider: "codex" }), undefined);
});

test("Each reason to stay is told by its own id, what a session is before what it waits for", () => {
  assert.deepEqual(why({ auto: false }), { stays: "off" });
  assert.deepEqual(why({ thread: thread({ staysHere: true }) }), { stays: "here" });
  for (const t of [{ bot: "b" }, { work: { botId: "b", taskId: "x" } }, { sidekick: "codex:gpt" }, { swarm: { enabled: true } }, { goal: { text: "x", status: "active", turns: 1, max: 3 } }, { sideOf: "x" }, { forkSession: "" }, { compare: { id: "c", base: "x" } }, { security: { kind: "scan" } }, { design: { file: "x" } }, { mode: "creator" }, { routine: { id: "r", run: "1" } }] as Partial<Thread>[]) assert.deepEqual(why({ thread: thread(t) }), { stays: "kind" }, JSON.stringify(t));
  assert.deepEqual(why({ named: true }), { stays: "kind" });
  assert.deepEqual(why({ project: { id: "p", kind: "design" } }), { stays: "kind" });
  for (const p of ["opencode", "claude.work", "claude.api-x", "demo", "hermes"]) assert.deepEqual(why({ provider: p }), { stays: "tool" }, p);
  assert.deepEqual(why({ mac: "xcodebuild" }), { stays: "mac", detail: "xcodebuild" });
  assert.deepEqual(why({ git: "This project has no commit yet." }), { stays: "git", detail: "This project has no commit yet." });
  assert.deepEqual(why({ server: undefined }), { stays: "server", detail: "none" });
  assert.deepEqual(why({ server: { id: "s_1", connected: false, facts } }), { stays: "server", detail: "away" });
  assert.deepEqual(why({ server: { id: "s_1", connected: true, facts: { ...facts, trips: undefined } } }), { stays: "server", detail: "old" });
  assert.deepEqual(why({ server: { id: "s_1", connected: true, facts: { ...facts, tools: [] } } }), { stays: "server", detail: "tool" });
  assert.deepEqual(why({ server: { id: "s_1", connected: true, facts: { ...facts, tools: [{ id: "claude", label: "", installed: true, signedIn: false }] } } }), { stays: "server", detail: "signin" });
  assert.equal(why({ server: { id: "s_1", connected: true, facts: { ...facts, tools: [{ id: "claude", label: "", installed: true, signedIn: false, key: true }] } } }), undefined);
  assert.deepEqual(why({ server: { id: "s_1", connected: true, facts: { ...facts, room: 0 } } }), { stays: "server", detail: "room" });
  assert.deepEqual(why({ shared: "Another" }), { stays: "shared", detail: "Another" });
  assert.deepEqual(why({ thread: thread({ status: "limited" }) }), { stays: "limit" });
  assert.deepEqual(why({ asking: true }), { stays: "asks" });
  assert.deepEqual(why({ busy: true }), { stays: "busy" });
  assert.deepEqual(why({ running: false }), { stays: "idle" });
});

test("A session the person sends goes with Automatic off, and from a turn that was cut, but not with nothing to go on with", () => {
  assert.equal(why({ by: "hand", auto: false }), undefined);
  assert.equal(why({ by: "hand", running: false, cut: true }), undefined);
  assert.deepEqual(why({ by: "hand", running: false }), { stays: "idle" });
  assert.deepEqual(why({ running: false, cut: true }), { stays: "idle" });
});

test("Code goes only after the person's yes for that very server, and no answer is no", () => {
  assert.deepEqual(why({ project: { id: "p" } }), { stays: "ask" });
  assert.deepEqual(why({ project: { id: "p", trips: { s_2: { yes: true, at: 1 } } } }), { stays: "ask" });
  assert.deepEqual(why({ project: { id: "p", trips: { s_1: { yes: false, at: 1 } } } }), { stays: "no" });
  // With the asking off, no answer lets it go and a no stays one.
  assert.equal(why({ asks: false, project: { id: "p" } }), undefined);
  assert.deepEqual(why({ asks: false, project: { id: "p", trips: { s_1: { yes: false, at: 1 } } } }), { stays: "no" });
  assert.equal(mayGo(undefined, "s_1", false), false);
});

test("What only a Mac can do is seen in the last three turns: its programs, the app's own tools and add-ons, files elsewhere, a secret, an Xcode project", () => {
  assert.equal(macProgram("cd app && xcodebuild -scheme App"), "xcodebuild");
  assert.equal(macProgram("FOO=1 sudo -n codesign -s x"), "codesign");
  assert.equal(macProgram("/usr/bin/open index.html"), "open");
  for (const c of ["npm test", "grep -r 'open the door' src", "echo open", "git commit -m 'open; security'"]) assert.equal(macProgram(c), undefined, c);
  const cwd = temp("rules");
  const tool = (o: Partial<Extract<Item, { kind: "tool" }>>): Item => ({ kind: "tool", id: "x", turn: 3, at: 1, tool: "Bash", toolKind: "exec", title: "Run", status: "done", ...o });
  const asks = (items: Item[], turns = 3) => needsMac({ items, turns, cwd, secrets: false });
  assert.equal(asks([tool({ input: JSON.stringify({ command: "xcrun simctl list" }) })]), "xcrun");
  assert.equal(asks([tool({ input: "xcrun simctl list", turn: 1 })], 4), undefined, "three turns back is far enough");
  assert.equal(asks([tool({ tool: "mcp__liner__browser_open", toolKind: "other" })]), "browser open");
  assert.equal(asks([tool({ tool: "liner.device_list", toolKind: "other" })]), "device list");
  assert.equal(asks([tool({ tool: "mcp__github__create_issue", toolKind: "other" })]), "github create issue");
  assert.equal(asks([tool({ tool: "mcp__liner__show_page", toolKind: "other" })]), undefined);
  assert.equal(asks([tool({ tool: "Edit", toolKind: "edit", path: "src/a.ts" }), tool({ tool: "Edit", toolKind: "edit", path: join(cwd, "src/a.ts") })]), undefined);
  assert.equal(asks([tool({ tool: "Edit", toolKind: "edit", path: "/etc/hosts" })]), "hosts");
  assert.equal(asks([tool({ tool: "Edit", toolKind: "edit", path: `${cwd}-other/x.ts` })]), "x.ts");
  assert.equal(needsMac({ items: [], turns: 1, cwd, secrets: true }), "Vault");
  mkdirSync(join(cwd, "App.xcodeproj"));
  assert.equal(asks([]), "App.xcodeproj");
});

test("A step on the server meets the stricter of the Mac's rules and its own, and goes by without asking only where both let it", () => {
  const rules: TripRules = { person: [{ kind: "command", pattern: "npm *", action: "allow" }, { kind: "command", pattern: "npm publish*", action: "deny" }], project: [{ kind: "command", pattern: "make *", action: "ask" }], guard: true, capUsd: 5 };
  const rule = (action: "allow" | "ask" | "deny") => ({ action, rule: { kind: "command" as const, pattern: "*", action } });
  const on = (own: Parameters<typeof heldRule>[0], command: string) => heldRule(own, rules, { command })?.action;
  assert.equal(on(null, "npm publish"), "deny");
  assert.equal(on(rule("allow"), "npm publish"), "deny");
  assert.equal(on(rule("allow"), "npm test"), "allow");
  assert.equal(on(null, "npm test"), undefined, "the server's own level judges it");
  assert.equal(on(rule("allow"), "curl x"), undefined, "nothing on the Mac let it by");
  assert.equal(on(rule("deny"), "npm test"), "deny");
  assert.equal(on(null, "make all"), "ask");
  assert.equal(heldRule(rule("allow"), undefined, { command: "x" })?.action, "allow", "a session of the server's own is judged as ever");
  assert.equal(heldCap(0, rules), 5);
  assert.equal(heldCap(2, rules), 2);
  assert.equal(heldCap(9, rules), 5);
  assert.equal(heldCap(0, undefined), 0);
  assert.deepEqual(rulesAt({ ...rules, person: [{ kind: "path", pattern: "/Users/me/app/secret/**", action: "deny" }] }, "/Users/me/app", "/home/me/w").person[0].pattern, "/home/me/w/secret/**");
});

test("No level is higher on the server: Full access works as Auto, and Reviewer decides too where nobody there reviews", () => {
  assert.equal(levelThere("full", true), "auto");
  assert.equal(levelThere("review", true), "review");
  assert.equal(levelThere("review", false), "auto");
  for (const a of ["read", "ask", "edits", "auto"] as const) assert.equal(levelThere(a, true), a);
});

test("Rules that come from the other computer are kept to what rules are, and a guard nobody spoke of is on", () => {
  assert.deepEqual(rulesFrom({ person: [{ kind: "command", pattern: "rm *", action: "deny" }, { kind: "x", pattern: "y", action: "deny" }, null, { kind: "path", pattern: "", action: "deny" }], capUsd: "x" }), { person: [{ kind: "command", pattern: "rm *", action: "deny" }], project: [], guard: true, capUsd: 0 });
  assert.equal(rulesFrom({ guard: false }).guard, false);
});

test("The agent is told where it works, what stayed on the Mac and not to commit, and as it comes back whether its changes are in the folder", () => {
  const there = thereNote({ left: [".env"], wait: 60_000 });
  assert.match(there, /as their Mac went to sleep/);
  assert.match(there, /these files: \.env\./);
  assert.match(there, /Don't commit, switch branches or push/);
  assert.match(thereNote({ left: [], wait: 0 }, "midstep"), /as they asked.*Your last step was stopped/);
  assert.match(homeNote({ ran: true, beside: true }), /isn't in this folder/);
  assert.match(homeNote({ ran: false, cut: "midstep" }), /nothing ran there.*stopped before it finished/);
});
