/*
  Inbox's detail and answer box: a pull request's checks one by one, a failing check's log, the comments, and posting a
  comment or a review as you, through gh for GitHub and the Linear key for Linear. No real gh, GitHub or Linear: a fake
  runner and fetch stand in. Run with `node --test engine/test/inbox-answer.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { scmKey } from "../../contracts/src/index.ts";
import type { Runner } from "../src/sourcecontrol.ts";
import { Store } from "../src/store.ts";
import { checkOf, LINEAR_PROJECT, logTail, Worklists } from "../src/worklists.ts";

function rig() {
  const home = mkdtempSync(join(tmpdir(), "lc-inbox-"));
  const store = new Store(home);
  store.putProject({ id: "p1", name: "foreshore", path: "/work/foreshore", git: true, remote: "o/foreshore", createdAt: 1 });
  return { home, store };
}

const CHECKS = [
  { name: "Linux", bucket: "fail", state: "FAILURE", startedAt: "2026-12-10T09:00:00Z", completedAt: "2026-12-10T09:04:12Z", link: "https://github.com/o/foreshore/actions/runs/77/job/901", workflow: "CI" },
  { name: "macOS", bucket: "pass", state: "SUCCESS", startedAt: "2026-12-10T09:00:00Z", completedAt: "2026-12-10T09:06:03Z", link: "https://github.com/o/foreshore/actions/runs/77/job/902", workflow: "CI" },
  { name: "deploy", bucket: "pending", state: "QUEUED", startedAt: "0001-01-01T00:00:00Z", completedAt: "0001-01-01T00:00:00Z", link: "" },
];

/** A gh signed in as harbour-dev that answers Inbox's questions and keeps what it was asked, and what came on its stdin. */
function fakeGh(o: { checksExit?: number; noChecks?: boolean; postFails?: string } = {}) {
  const calls: { args: string[]; cwd?: string; input?: string }[] = [];
  const run: Runner = async (cmd, args, opt) => {
    calls.push({ args, cwd: opt.cwd, input: opt.input });
    const a = args.join(" ");
    if (cmd === "git") return { code: 1, stdout: "", stderr: "" };
    if (a === "auth status") return { code: 0, stdout: "", stderr: "" };
    if (a.startsWith("api user")) return { code: 0, stdout: "harbour-dev\n", stderr: "" };
    if (a.startsWith("pr checks")) return o.noChecks ? { code: 1, stdout: "", stderr: "no checks reported on the 'liner/alerts' branch" } : { code: o.checksExit ?? 1, stdout: JSON.stringify(CHECKS), stderr: "" };
    if (a.startsWith("run view --job 901 --log-failed")) return { code: 0, stdout: "Linux\tRun tests\t2026-12-10T09:04:10.1234567Z \u001b[31mFAIL\u001b[0m test/alerts.test.ts\nLinux\tRun tests\t2026-12-10T09:04:11.0000000Z   expected 1 harbour, got 2\n", stderr: "" };
    if (/^(pr|issue) view \d+ --json comments$/.test(a)) return { code: 0, stdout: JSON.stringify({ comments: [{ author: { login: "kai" }, body: "first", createdAt: "2026-12-10T08:00:00Z" }, { author: { login: "mara" }, body: "last", createdAt: "2026-12-10T10:00:00Z" }, { author: { login: "rui" }, body: "middle", createdAt: "2026-12-10T09:00:00Z" }, { author: null, body: "oldest", createdAt: "2026-12-09T09:00:00Z" }] }), stderr: "" };
    if (/^(pr|issue) comment /.test(a) || a.startsWith("pr review")) return o.postFails ? { code: 1, stdout: "", stderr: o.postFails } : { code: 0, stdout: "https://github.com/o/foreshore/pull/131#issuecomment-1\n", stderr: "" };
    return { code: 1, stdout: "", stderr: "unknown" };
  };
  return { calls, run };
}

const lists = (run: Runner, extra: Partial<ConstructorParameters<typeof Worklists>[0]> = {}) => new Worklists({ env: {}, keys: new Map(), run, which: () => "/opt/bin/gh", ...extra });

test("A pull request's checks come one by one with their state, times and page, even as gh exits 1 for a failing one", async () => {
  const { store } = rig();
  const gh = fakeGh();
  const checks = await lists(gh.run).checks(store, "p1", 131);
  assert.deepEqual(checks.map((c) => [c.name, c.state]), [["Linux", "fail"], ["macOS", "pass"], ["deploy", "pending"]]);
  assert.equal(checks[0].completedAt! - checks[0].startedAt!, 252_000, "4m 12s");
  assert.equal(checks[0].url, "https://github.com/o/foreshore/actions/runs/77/job/901");
  assert.equal(checks[2].startedAt, undefined, "gh's year-1 time for a step not run yet is no time");
  assert.equal(checks[2].url, undefined);
  assert.equal(gh.calls.find((c) => c.args[1] === "checks")?.cwd, "/work/foreshore");
  assert.deepEqual(await lists(fakeGh({ noChecks: true }).run).checks(store, "p1", 131), [], "none reported yet is no checks, not a failure");
  await assert.rejects(lists(gh.run).checks(store, "p1", 0), /isn't a pull request's number/);
});

test("A check's bucket decides its state: cancelled counts as failed and skipping as skipped", () => {
  assert.equal(checkOf({ name: "a", bucket: "cancel" }).state, "fail");
  assert.equal(checkOf({ name: "a", bucket: "skipping" }).state, "skipped");
  assert.equal(checkOf({ name: "a", state: "SUCCESS" }).state, "pass", "without a bucket, its state is read as the PR card reads it");
  assert.equal(checkOf({ name: "a", bucket: "pass", link: "javascript:alert(1)" }).url, undefined, "only an https page is kept to open");
});

test("A failing check's log is its job's last lines, without gh's job, step, time or colours", async () => {
  const { store } = rig();
  const gh = fakeGh();
  const log = await lists(gh.run).checkLog(store, "p1", 131, "Linux");
  assert.equal(log, "FAIL test/alerts.test.ts\n  expected 1 harbour, got 2");
  assert.ok(gh.calls.some((c) => c.args.join(" ") === "run view --job 901 --log-failed"));
  assert.equal(await lists(gh.run).checkLog(store, "p1", 131, "deploy"), "", "a check with no Actions job has no log");
  assert.equal(logTail("a\nb\nc\n", 2), "b\nc");
});

test("Comments are counted and the latest three come newest first", async () => {
  const { store } = rig();
  const c = await lists(fakeGh().run).comments(store, { projectId: "p1", kind: "issue", key: "#42" });
  assert.equal(c.count, 4);
  assert.deepEqual(c.latest.map((x) => x.body), ["last", "middle", "first"]);
  assert.equal(c.latest[0].author, "mara");
});

test("A comment goes to gh on its stdin, never in its arguments, and an empty one never reaches gh", async () => {
  const { store } = rig();
  const gh = fakeGh();
  const w = lists(gh.run);
  const words = "--delete-branch; can you add a test? $(rm -rf ~)";
  await w.comment(store, { projectId: "p1", kind: "pr", key: "#131" }, `  ${words}\n`);
  const posted = gh.calls.find((c) => c.args[1] === "comment")!;
  assert.deepEqual(posted.args, ["pr", "comment", "131", "--body-file", "-"]);
  assert.equal(posted.input, words);
  assert.equal(posted.cwd, "/work/foreshore");
  await w.comment(store, { projectId: "p1", kind: "issue", key: "42" }, "Taking this one.");
  assert.deepEqual(gh.calls.filter((c) => c.args[1] === "comment").at(-1)!.args, ["issue", "comment", "42", "--body-file", "-"]);
  const before = gh.calls.length;
  await assert.rejects(w.comment(store, { projectId: "p1", kind: "pr", key: "#131" }, "   "), /Write something first/);
  await assert.rejects(w.comment(store, { projectId: "p1", kind: "pr", key: "main" }, "hi"), /isn't a pull request's number/);
  await assert.rejects(w.comment(store, { projectId: "p1", kind: "pr", key: "#131" }, "x".repeat(65_537)), /longer than GitHub takes/);
  assert.equal(gh.calls.length, before, "gh was never asked");
  await assert.rejects(lists(fakeGh({ postFails: "GraphQL: Could not resolve to a PullRequest with the number of 131." }).run).comment(store, { projectId: "p1", kind: "pr", key: "#131" }, "hi"), /Could not resolve/, "gh's own words come back");
});

test("A review approves without words, and requests changes or comments only with them", async () => {
  const { store } = rig();
  const gh = fakeGh();
  const w = lists(gh.run);
  await w.review(store, "p1", 131, "approve", "");
  assert.deepEqual(gh.calls.at(-1)!.args, ["pr", "review", "131", "--approve"]);
  assert.equal(gh.calls.at(-1)!.input, undefined);
  await w.review(store, "p1", 131, "request-changes", "Add a test, please.");
  assert.deepEqual(gh.calls.at(-1)!.args, ["pr", "review", "131", "--request-changes", "--body-file", "-"]);
  assert.equal(gh.calls.at(-1)!.input, "Add a test, please.");
  await assert.rejects(w.review(store, "p1", 131, "comment", ""), /Write something first/);
  await assert.rejects(w.review(store, "p1", 131, "merge" as never, "x"), /approves, requests changes or comments/);
});

test("A comment on a Linear issue goes to Linear with the key alone, to the issue's own id", async () => {
  const { store } = rig();
  const key = "lin_api_0123456789abcdefghij";
  const sent: { auth: string; body: { query: string; variables: Record<string, unknown> } }[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.linear.app/graphql");
    const body = JSON.parse(String(init.body));
    sent.push({ auth: String((init.headers as Record<string, string>).authorization), body });
    const data = body.query.startsWith("mutation") ? { commentCreate: { success: true } } : body.query.includes("comments") ? { issue: { comments: { nodes: [{ body: "Read both places.", createdAt: "2026-12-10T10:00:00Z", user: { displayName: "lin" } }] } } } : { issue: { id: "uuid-12" } };
    return new Response(JSON.stringify({ data }), { status: 200 });
  }) as unknown as typeof globalThis.fetch;
  const gh = fakeGh();
  const w = lists(gh.run, { keys: new Map([[scmKey("linear"), key]]), fetch });
  await w.comment(store, { projectId: LINEAR_PROJECT, kind: "issue", key: "LIN-12" }, "On it.");
  assert.deepEqual(sent.at(-1)!.body.variables, { input: { issueId: "uuid-12", body: "On it." } });
  assert.ok(sent.every((s) => s.auth === key));
  const c = await w.comments(store, { projectId: LINEAR_PROJECT, kind: "issue", key: "LIN-12" });
  assert.deepEqual(c, { count: 1, latest: [{ author: "lin", body: "Read both places.", at: Date.parse("2026-12-10T10:00:00Z") }] });
  assert.ok(!gh.calls.length, "gh is never asked for a Linear issue");
  await assert.rejects(lists(gh.run).comment(store, { projectId: LINEAR_PROJECT, kind: "issue", key: "LIN-12" }, "hi"), /Linear isn't connected/);
});

test("In the Demo, checks, comments and a comment said all stay on this Mac", async () => {
  const { store, home } = rig();
  store.putProject({ id: "ps", name: "Sample project", path: join(home, "Sample project"), git: true, createdAt: 4 });
  store.setSettings({ showDemo: true });
  const gh = fakeGh();
  const w = lists(gh.run);
  const checks = await w.checks(store, "ps", 131);
  assert.deepEqual(checks.filter((c) => c.state === "fail").map((c) => c.name), ["lint"]);
  assert.equal(checks.filter((c) => c.state === "pass").length, 5);
  assert.match(await w.checkLog(store, "ps", 131, "lint"), /no-unused-vars/);
  const before = await w.comments(store, { projectId: "ps", kind: "issue", key: "#42" });
  assert.equal(before.count, 4, "as many as its row says");
  await w.comment(store, { projectId: "ps", kind: "issue", key: "#42" }, "Taking this one.");
  const after = await w.comments(store, { projectId: "ps", kind: "issue", key: "#42" });
  assert.equal(after.count, 5);
  assert.equal(after.latest[0].body, "Taking this one.");
  await w.review(store, "ps", 131, "approve", "");
  assert.ok(!gh.calls.length, "gh is never asked for the Demo");
});

test("The Demo's pull requests and issues keep their times from one read to the next, so one you've read stays read", async () => {
  const { store, home } = rig();
  store.putProject({ id: "ps", name: "Sample project", path: join(home, "Sample project"), git: true, createdAt: 4 });
  store.setSettings({ showDemo: true });
  let now = 1_800_000_000_000;
  const w = lists(fakeGh().run, { now: () => now });
  const first = await w.prs(store);
  const issues = await w.issues(store);
  now += 90_000;
  const again = await w.prs(store, { fresh: true });
  const issuesAgain = await w.issues(store, { fresh: true });
  assert.deepEqual(again.items.map((p) => p.updatedAt), first.items.map((p) => p.updatedAt), "Inbox's read marks went unread at every read");
  assert.deepEqual(issuesAgain.items.map((i) => i.updatedAt), issues.items.map((i) => i.updatedAt));
  assert.equal((await w.pr(store, "ps", 131)).updatedAt, first.items.find((p) => p.number === 131)!.updatedAt, "a pull request's detail tells another time than its row");
});

test("A Linear issue with a full page of 100 comments says there are more (100+), and one with fewer says how many", async () => {
  const { store } = rig();
  let many = 100;
  const fetch = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    assert.match(body.query, /comments\(first: 100\)/);
    const nodes = Array.from({ length: many }, (_, i) => ({ body: `c${i}`, createdAt: new Date(Date.UTC(2026, 11, 1) + i * 60_000).toISOString(), user: { name: "lin" } }));
    return new Response(JSON.stringify({ data: { issue: { comments: { nodes } } } }), { status: 200 });
  }) as unknown as typeof globalThis.fetch;
  const w = lists(fakeGh().run, { keys: new Map([[scmKey("linear"), "lin_api_0123456789abcdefghij"]]), fetch });
  const full = await w.comments(store, { projectId: LINEAR_PROJECT, kind: "issue", key: "LIN-12" });
  assert.equal(full.count, 100);
  assert.equal(full.more, true);
  many = 99;
  const some = await w.comments(store, { projectId: LINEAR_PROJECT, kind: "issue", key: "LIN-12" });
  assert.equal(some.count, 99);
  assert.equal(some.more, undefined);
  const inbox = (await import("node:fs")).readFileSync(new URL("../../ui/src/app/Inbox.tsx", import.meta.url), "utf8");
  assert.match(inbox, /Comments \(\{comments\.count\}\{comments\.more \? "\+" : ""\}\)/, "the detail says 100+");
});
