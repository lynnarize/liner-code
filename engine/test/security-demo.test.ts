/*
  Liner Security's Demo, end to end through the engine's own API, runtime, agent tools and /surface, on the Demo tool only
  (no other tool can be found on the PATH it runs with, and no account is touched): with the Demo shown and nothing of
  Security's own, the mockup's sample is put in place (three projects, the four findings, the history board A draws); a
  scripted scan reads, asks its three questions with its guesses and waits for the answers, reports two findings
  (lodash, open already, isn't raised again), and ends with the second look as board F draws it. Nothing of the sample
  goes into a project that isn't the Demo's. Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { FileDiff, Item, ScanChoices, ScanRecord, SecurityFinding, SecurityOverview, SecurityProject, Thread } from "../../contracts/src/index.ts";
import { problemGroup } from "../../contracts/src/index.ts";
import { AgentTools } from "../src/agent-tools.ts";
import { createApi } from "../src/api.ts";
import { gitStatus } from "../src/files.ts";
import { Runtime } from "../src/runtime.ts";
import { Security } from "../src/security.ts";
import { demoOnUse, demoWanted } from "../src/security-demo.ts";
import { Store } from "../src/store.ts";

const until = async (ok: () => boolean, ms = 30_000, what = "it") => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
};

async function engine(o: { demo?: boolean; real?: boolean } = {}) {
  // Not resolved: on a Mac the temp folder is reached through a link (/var → /private/var), as a home can be.
  const home = mkdtempSync(join(tmpdir(), "lc-secdemo-"));
  const store = new Store(home);
  if (o.demo !== false) store.setSettings({ showDemo: true });
  // A real project of the person's, which the sample must never touch.
  const mine = realpathSync(mkdtempSync(join(tmpdir(), "lc-secdemo-mine-")));
  store.putProject({ id: "mine", name: "mine", path: mine, git: false, createdAt: 1 });
  const env = { PATH: "/usr/bin:/bin", HOME: home };
  const tools = new AgentTools(store, env);
  const runtime = new Runtime(store, env, tools);
  tools.host = runtime;
  const sec = new Security(store, env);
  tools.security = sec;
  if (o.real) sec.add("mine", { title: "Something real", severity: "low", source: "agent" });
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, tools, security: sec } as never);
  // The engine's /surface, as main.ts serves it.
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", async () => {
      const { tool, args } = JSON.parse(body) as { tool: string; args: Record<string, unknown> };
      const threadId = tools.threadOf(String(req.headers["x-liner-surface"]));
      res.end(JSON.stringify(threadId ? { ok: true, result: await tools.call(threadId, tool, args) } : { ok: false, error: "no key" }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  tools.url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const call = <T>(m: string, p: unknown) => api.call(m, p) as Promise<T>;
  const close = async () => {
    server.close();
    await runtime.shutdown();
  };
  return { home, store, sec, runtime, call, close, mine };
}

test("security demo: the sample is put in place once, only in the Demo's own folders, as board A reads", async () => {
  const e = await engine();
  try {
    assert.equal(demoWanted(e.sec), true);
    await e.call("security.side", {});
    await until(() => e.sec.projects().length === 4 && e.sec.findings().length === 6 && e.store.threads.some((t) => t.security?.kind === "fix" && t.status === "done"), 30_000, "the sample");
    const projects = await e.call<SecurityProject[]>("security.projects", {});
    assert.deepEqual(projects.map((p) => p.name).sort(), ["Sample project", "harbour-notes", "liner-site", "mine"]);
    const sample = projects.find((p) => p.name === "Sample project")!;
    assert.equal(sample.open, 4);
    assert.deepEqual(sample.bySeverity, { critical: 0, high: 1, medium: 2, low: 1 });
    assert.deepEqual(sample.threatModel.areas.map((a) => [a.name, a.open]), [["The API", 2], ["Sign-in", 1], ["Saved alerts", 0], ["File uploads", 0]]);
    assert.deepEqual(sample.scans.map((s) => s.title), ["Full scan", "Branch scan · fix/tide-midnight", "Quick checks"]);
    assert.equal(projects.find((p) => p.name === "liner-site")!.lastScan?.title, "Quick checks");
    assert.equal(projects.find((p) => p.name === "harbour-notes")!.lastScan, undefined);
    // Nothing of the sample in the person's own project.
    assert.deepEqual(e.sec.findings("mine"), []);
    assert.deepEqual(e.sec.scans("mine"), []);
    const o = await e.call<SecurityOverview>("security.overview", { days: 30 });
    assert.equal(o.open, 4);
    assert.equal(o.openWeekAgo, 1);
    assert.equal(o.found, 6);
    assert.equal(o.scans, 4);
    assert.equal(o.fixed, 1);
    assert.equal(o.dismissed, 1);
    assert.deepEqual(o.dismissReasons, { "accepted-risk": 1 });
    // The admin role check's fix is ready to review (boards A and F): Fixing counts it once.
    assert.deepEqual([o.fixing, o.beingFixed, o.fixesReady], [1, 0, 1]);
    assert.deepEqual(o.byLook, { confirmed: 2, unconfirmed: 1, none: 1 });
    assert.deepEqual(o.series.map((d) => d.open).slice(-25), [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 1, 1, 0, 4]);
    assert.deepEqual(o.worst.map((f) => f.title), ["The station id goes into the database query as text", "The admin page checks your role in the browser only", "lodash 4.17.20 has a known problem", "Error pages show where in the code it failed"].sort((a, b) => o.worst.findIndex((f) => f.title === a) - o.worst.findIndex((f) => f.title === b)));
    assert.equal(o.worst[0].severity, "high");
    assert.equal(o.worst.at(-1)?.severity, "low");
    assert.deepEqual(o.checks.map((c) => [c.check, c.state, c.count]).sort(), [["files", "clean", 0], ["packages", "found", 1], ["secrets", "clean", 0]]);
    // Every finding has its short name and how to fix it, with the change itself where it is code.
    assert.deepEqual(e.sec.findings().map((f) => [f.short, Boolean(f.explain?.fix?.how), Boolean(f.explain?.fix?.change)]).sort(), [["API key in config", true, true], ["admin role check", true, true], ["alert limit", true, true], ["error page details", true, true], ["lodash", true, true], ["station id query", true, true]]);
    // The worst is left for you to fix, as board A's "Fix it" says: the admin role check is the one being fixed.
    assert.deepEqual(o.worst.map((f) => problemGroup(f)).sort(), ["fix", "fix", "fixing", "unsure"]);
    assert.deepEqual([o.worst[0].title, problemGroup(o.worst[0])], ["The station id goes into the database query as text", "fix"]);
    // Once only: put in place again would need the marker gone.
    assert.equal(demoWanted(e.sec), false);
  } finally {
    await e.close();
  }
});

test("security demo: not put in place when the Demo is hidden, or when Security has something of its own", async () => {
  for (const o of [{ demo: false }, { real: true }]) {
    const e = await engine(o);
    try {
      assert.equal(demoWanted(e.sec), false);
      await e.call("security.side", {});
      await new Promise((r) => setTimeout(r, 300));
      assert.equal(e.sec.projects().length, 1);
      assert.ok(!existsSync(join(e.home, "Demo projects")));
    } finally {
      await e.close();
    }
  }
});

test("security demo: the scripted scan asks and waits, finds two, leaves lodash alone, and ends with Codex's second look", async () => {
  const e = await engine();
  try {
    await e.call("security.side", {});
    await until(() => e.sec.findings().length === 6 && e.store.threads.some((t) => t.security?.kind === "fix" && t.status === "done"), 30_000, "the sample");
    const sample = e.sec.projects().find((p) => p.name === "Sample project")!;
    const c = await e.call<ScanChoices>("security.scan.options", { projectId: sample.id });
    assert.deepEqual(c.branch, { name: "fix/tide-midnight", base: "main", files: 6 });
    assert.equal(c.depths[1].cost, "About 3 min");
    assert.deepEqual(c.defaults.reader, { kind: "own", agent: "demo" }, "the Sample project starts with the Demo");
    assert.equal(c.defaults.secondLook, "demo:demo");
    assert.equal(c.defaults.threatModel?.write, false, "SECURITY.md is there");
    const { scan, thread } = await e.call<{ scan: ScanRecord; thread: Thread }>("security.scan.start", { ...c.defaults, depth: "branch", lookFirst: "the new alerts API", stopsAfter: 10 });
    assert.equal(e.store.thread(thread.id).access, "read");
    // It asks its three questions, its guess first, and waits.
    const asking = () => e.store.timeline(thread.id).find((x): x is Extract<Item, { kind: "question" }> => x.kind === "question" && x.state === "asking");
    await until(() => Boolean(asking()), 30_000, "the questions");
    assert.equal(e.sec.scan(scan.id).state, "asking");
    const q = asking()!;
    assert.deepEqual(q.questions.map((x) => [x.question, x.options[0].label, x.options[0].guess]), [
      ["Can anyone sign up, or only people you invite?", "Anyone can sign up", "the sign-up form asks for no invite"],
      ["Should one person ever see another person's alerts?", "No, never", "every alert is saved with its owner"],
      ["May an alert's text hold links or formatting?", "No, plain text only", "the alert form has a plain text box"],
    ]);
    assert.deepEqual(e.sec.scan(scan.id).areasUntouched, ["Sign-in", "File uploads"]);
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(e.sec.findings(sample.id).filter((f) => f.scan === scan.id).length, 0, "paused: nothing found while it waits");
    await e.call("question.answer", { threadId: thread.id, itemId: q.id, answers: { "Can anyone sign up, or only people you invite?": "Anyone can sign up", "Should one person ever see another person's alerts?": "No, never" } });
    await until(() => ["done", "stopped", "failed"].includes(e.sec.scan(scan.id).state), 60_000, "the scan's end");
    const done = e.sec.scan(scan.id);
    assert.equal(done.state, "done", done.error);
    assert.deepEqual([done.counts.found, done.counts.fresh, done.counts.already], [3, 2, 1]);
    assert.deepEqual(done.areasRead?.sort(), ["Saved alerts", "The API"]);
    assert.equal(done.summary, "This branch lets anyone who is signed in read another person's alerts.");
    const mine = e.sec.findings(sample.id).filter((f) => f.scan === scan.id).sort((a, b) => a.foundAt - b.foundAt) as SecurityFinding[];
    assert.deepEqual(mine.map((f) => [f.title, f.severity, f.file, f.line, f.look.state, f.look.by]), [
      ["Anyone signed in can read another person's alert", "medium", "src/routes/alerts.js", 27, "confirmed", "demo:demo"],
      ["An alert's text may reach the page as HTML", "low", "src/components/AlertCard.tsx", 19, "unconfirmed", "demo:demo"],
    ]);
    // The chat: the answers saved, three findings (one already open), the second voice, the end.
    const lines = e.store.timeline(thread.id).filter((x): x is Extract<Item, { kind: "security" }> => x.kind === "security").map((x) => x.event);
    assert.deepEqual(lines.map((l) => l.type), ["answers", "finding", "finding", "finding", "look", "done"]);
    const answers = lines[0];
    assert.ok(answers.type === "answers" && answers.answered === 2 && answers.skipped === 1 && answers.saved === "SECURITY.md");
    assert.deepEqual(lines.slice(1, 4).map((l) => l.type === "finding" && l.outcome), ["already-open", "new", "new"]);
    const look = lines[4];
    assert.ok(look.type === "look" && look.state === "done" && look.by === c.defaults.secondLook, "named as Start a scan offered it");
    assert.match(look.type === "look" ? (look.words ?? "") : "", /The first problem holds/);
    const end = lines[5];
    assert.ok(end.type === "done" && end.state === "done" && end.confirmed === 1);
    assert.match(readFileSync(join(sample.path, "SECURITY.md"), "utf8"), /## Answers to the scan's questions\n\n- Can anyone sign up, or only people you invite\? The person answered: Anyone can sign up\.[^\n]*\n- Should one person ever see another person's alerts\? The person answered: No, never\./);
    // The plan ticked off, as board F shows it.
    const plan = e.store.timeline(thread.id).findLast((x) => x.kind === "plan");
    assert.ok(plan?.kind === "plan" && plan.entries.length === 5 && plan.entries.every((x) => x.status === "completed"));
    assert.equal(plan.kind === "plan" && plan.entries[4].title, "Hand what I found to Demo to double-check", "the plan names who really looks again");
    assert.equal(e.store.thread(thread.id).access, "read");
    // Liner's own append to SECURITY.md isn't the scan's change: no checkpoint, nothing to review.
    assert.deepEqual(e.store.timeline(thread.id).filter((x) => x.kind === "checkpoint"), []);
    // A scan changes nothing, so it leaves nothing in the repository it read: no snapshots under refs/liner/.
    assert.equal(execFileSync("git", ["for-each-ref", `refs/liner/${thread.id}`], { cwd: sample.path, encoding: "utf8" }).trim(), "");
    // On the Demo the sample's free checks stay as seeded: nothing ran npm audit on it.
    assert.deepEqual(e.sec.checks(sample.id)?.results.map((r) => [r.check, r.state, r.count, r.note]), [["secrets", "clean", 0, undefined], ["packages", "found", 1, "from npm audit"], ["files", "clean", 0, undefined]]);
    // The stand-ins are marked as the Demo's, for Code's lists to leave out; switched off, Security leaves them out too.
    assert.deepEqual(e.store.projects.filter((p) => p.demoFor).map((p) => p.name).sort(), ["harbour-notes", "liner-site"]);
    // A second scan doesn't ask what SECURITY.md now answers (the two answered; the skipped one is asked again).
    const again = await e.call<{ scan: ScanRecord; thread: Thread }>("security.scan.start", { ...c.defaults, depth: "branch", stopsAfter: 10 });
    const q2 = () => e.store.timeline(again.thread.id).find((x): x is Extract<Item, { kind: "question" }> => x.kind === "question" && x.state === "asking");
    await until(() => Boolean(q2()), 30_000, "the second scan's question");
    assert.deepEqual(q2()!.questions.map((x) => x.question), ["May an alert's text hold links or formatting?"]);
    await e.call("question.answer", { threadId: again.thread.id, itemId: q2()!.id });
    await until(() => ["done", "stopped", "failed"].includes(e.sec.scan(again.scan.id).state), 60_000, "the second scan's end");
    // Switched off, Security leaves the Sample project out too: someone who added it to try the app never sees it there.
    e.store.setSettings({ showDemo: false });
    assert.deepEqual((await e.call<SecurityProject[]>("security.projects", {})).map((p) => p.name).sort(), ["mine"]);
    await assert.rejects(e.call("security.scan.options", { projectId: e.store.projects.find((p) => p.agent === "demo")!.id }), /Sample project/);
  } finally {
    await e.close();
  }
});

test("security demo: a question waits however long you take, and Stop ends it as stopped, never as your skipping it", async () => {
  const e = await engine();
  try {
    await e.call("security.side", {});
    await until(() => e.sec.findings().length === 6, 30_000, "the sample");
    const sample = e.sec.projects().find((p) => p.name === "Sample project")!;
    const c = await e.call<ScanChoices>("security.scan.options", { projectId: sample.id });
    const { scan, thread } = await e.call<{ scan: ScanRecord; thread: Thread }>("security.scan.start", { ...c.defaults, depth: "branch", stopsAfter: 10 });
    const question = () => e.store.timeline(thread.id).find((x): x is Extract<Item, { kind: "question" }> => x.kind === "question");
    await until(() => question()?.state === "asking", 30_000, "the questions");
    // A long idle: no timer anywhere answers or skips it.
    await new Promise((r) => setTimeout(r, 4000));
    assert.equal(question()!.state, "asking");
    assert.equal(e.sec.scan(scan.id).state, "asking");
    const stopped = await e.call<ScanRecord>("security.scan.stop", { id: scan.id });
    assert.equal(stopped.state, "stopped");
    await until(() => question()!.state !== "asking", 5000, "the question to end");
    assert.equal(question()!.state, "expired", "ended, not skipped");
    assert.equal(e.sec.scan(scan.id).state, "stopped");
    assert.equal(e.sec.scan(scan.id).error, "You stopped it.");
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(!e.store.timeline(thread.id).some((x) => x.kind === "security" && x.event.type === "answers"), "no answers line");
  } finally {
    await e.close();
  }
});

test("security demo: the seeded fix opens with its whole turn (your brief, its work and words, the files it changed) and is ready", async () => {
  const e = await engine();
  try {
    await e.call("security.side", {});
    await until(() => e.sec.findings().length === 6 && e.store.threads.some((t) => t.security?.kind === "fix" && t.status === "done"), 30_000, "the sample");
    const fix = e.store.threads.find((t) => t.security?.kind === "fix")!;
    const f = e.sec.finding(fix.security!.finding!);
    assert.equal(f.title, "The admin page checks your role in the browser only");
    assert.equal(fix.title, "Fix: admin role check");
    assert.equal(f.fix?.state, "ready");
    assert.deepEqual([fix.status, fix.turns], ["done", 1]);
    const tl = e.store.timeline(fix.id);
    const you = tl.find((x): x is Extract<Item, { kind: "user" }> => x.kind === "user")!;
    assert.equal(you.shown?.text, "Fix this: The admin page checks your role in the browser only");
    assert.match(you.text, /^## Fix a security finding/);
    assert.deepEqual(tl.filter((x) => x.kind === "turn").map((x) => x.kind === "turn" && x.status), ["done"]);
    assert.deepEqual(tl.filter((x) => x.kind === "tool").map((x) => x.kind === "tool" && x.title), ["Read src/pages/admin.tsx", "Read src/routes/admin.js", "Edit src/routes/admin.js", "Write src/routes/admin.test.js", "Run npm test"]);
    assert.match(tl.findLast((x) => x.kind === "text")!.kind === "text" ? (tl.findLast((x) => x.kind === "text") as { text: string }).text : "", /src\/routes\/admin\.test\.js/);
    // The files it changed: on the timeline, in its copy, and in the diff Review opens.
    const cp = tl.find((x): x is Extract<Item, { kind: "checkpoint" }> => x.kind === "checkpoint")!;
    assert.deepEqual(cp.files.map((x) => [x.path, x.status]), [["src/routes/admin.js", "modified"], ["src/routes/admin.test.js", "added"]]);
    assert.deepEqual(cp.files.map((x) => [x.added > 0, x.removed > 0]), [[true, true], [true, false]]);
    assert.ok(cp.from && cp.to);
    const st = await gitStatus(fix.worktree!.path);
    assert.deepEqual(st.changes.map((x) => [x.path, x.status]).sort(), [["src/routes/admin.js", "modified"], ["src/routes/admin.test.js", "added"]]);
    const diff = await e.call<{ files: FileDiff[] }>("checkpoint.diff", { threadId: fix.id, itemId: cp.id });
    assert.match(JSON.stringify(diff.files), /req\.user\?\.role === \\"admin\\"/);
    assert.equal(e.store.thread(fix.id).toReview, 2);
    // Nothing of it in the sample's own folder.
    assert.ok(!existsSync(join(e.store.projects.find((p) => p.agent === "demo")!.path, "src/routes/admin.js")));
  } finally {
    await e.close();
  }
});

test("security demo: a whole-project scan reads every area and talks of the whole project, never of this branch or of what you didn't ask for", async () => {
  const e = await engine();
  try {
    await e.call("security.side", {});
    await until(() => e.sec.findings().length === 6 && e.store.threads.some((t) => t.security?.kind === "fix" && t.status === "done"), 30_000, "the sample");
    const sample = e.sec.projects().find((p) => p.name === "Sample project")!;
    const c = await e.call<ScanChoices>("security.scan.options", { projectId: sample.id });
    const { scan, thread } = await e.call<{ scan: ScanRecord; thread: Thread }>("security.scan.start", { ...c.defaults, depth: "project", stopsAfter: 10 });
    const asking = () => e.store.timeline(thread.id).find((x): x is Extract<Item, { kind: "question" }> => x.kind === "question" && x.state === "asking");
    await until(() => Boolean(asking()), 30_000, "the questions");
    await e.call("question.answer", { threadId: thread.id, itemId: asking()!.id, answers: { "Can anyone sign up, or only people you invite?": "Anyone can sign up", "Should one person ever see another person's alerts?": "No, never", "May an alert's text hold links or formatting?": "No, plain text only" } });
    await until(() => ["done", "stopped", "failed"].includes(e.sec.scan(scan.id).state), 60_000, "the scan's end");
    const done = e.sec.scan(scan.id);
    assert.equal(done.state, "done", done.error);
    assert.equal(done.title, "Full scan");
    assert.deepEqual(done.areasRead?.sort(), ["File uploads", "Saved alerts", "Sign-in", "The API"]);
    assert.deepEqual(done.areasUntouched ?? [], []);
    assert.deepEqual([done.counts.found, done.counts.fresh, done.counts.already], [3, 2, 1]);
    const tl = e.store.timeline(thread.id);
    const said = [
      done.summary,
      ...(done.read ?? []),
      ...(done.missed ?? []),
      ...tl.map((x) => (x.kind === "text" || x.kind === "reasoning" ? x.text : x.kind === "plan" ? x.entries.map((p) => p.title).join("\n") : x.kind === "tool" ? x.title : "")),
    ].join("\n");
    assert.doesNotMatch(said, /this branch|which you asked for first/i);
    assert.doesNotMatch(said, /\bfindings?\b|second look|free checks/i, "in the words the person reads");
    assert.match(done.summary ?? "", /^Anyone who is signed in can read another person's alerts/);
    // What it found carries its short name and how to fix it, as a real scan's report does.
    const mine = e.sec.findings(sample.id).filter((f) => f.scan === scan.id).sort((a, b) => a.foundAt - b.foundAt);
    assert.deepEqual(mine.map((f) => [f.short, Boolean(f.explain?.fix?.how)]), [["alert owner check", true], ["alert text as HTML", true]]);
  } finally {
    await e.close();
  }
});

test("security demo: a sample seeded by an earlier build gets each finding's short name and how to fix it, and keeps what was done since", async () => {
  const e = await engine();
  try {
    await e.call("security.side", {});
    await until(() => e.sec.findings().length === 6 && e.store.threads.some((t) => t.security?.kind === "fix" && t.status === "done"), 30_000, "the sample");
    const sample = e.sec.projects().find((p) => p.name === "Sample project")!;
    // As an earlier build left it: no way to fix anything, and a note of yours since.
    e.sec.updateMany(sample.id, (f) => (f.explain?.fix ? { ...f, ...(f.short === "lodash" ? { short: "lodash 4.17.20" } : {}), explain: { ...f.explain, fix: undefined } } : null));
    const station = e.sec.findings(sample.id).find((f) => f.short === "station id query")!;
    e.sec.note(station.id, { kind: "note", text: "Look at this first", by: "you" });
    const later = new Security(e.store, {});
    assert.ok(later.findings(sample.id).every((f) => !f.explain?.fix));
    demoOnUse(later);
    assert.ok(later.findings(sample.id).every((f) => f.explain?.fix?.how), "each has how to fix it again");
    assert.deepEqual(later.findings(sample.id).find((f) => f.short === "lodash")?.explain?.fix?.update, { name: "lodash", to: "4.17.21" }, "a package named by itself, and what to update it to, as a new seed has them");
    assert.equal(later.finding(station.id).activity.at(-1)?.text, "Look at this first");
  } finally {
    await e.close();
  }
});

test("security demo: a pull request's scan says what it read in today's words", async () => {
  const e = await engine();
  try {
    await e.call("security.side", {});
    await until(() => e.sec.findings().length === 6 && e.store.threads.some((t) => t.security?.kind === "fix" && t.status === "done"), 30_000, "the sample");
    const sample = e.sec.projects().find((p) => p.name === "Sample project")!;
    const { scanId } = await e.call<{ scanId: string; threadId: string }>("security.scanTarget", { target: { kind: "pr", projectId: sample.id, number: 131 }, look: false });
    await until(() => ["done", "stopped", "failed"].includes(e.sec.scan(scanId).state), 60_000, "the pull request's scan");
    const done = e.sec.scan(scanId);
    assert.equal(done.state, "done", done.error);
    assert.equal(done.title, "Scan of #131");
    const said = [done.summary, ...(done.read ?? []), ...(done.missed ?? [])].join("\n");
    assert.match(said, /The quick checks on the lines it adds/);
    assert.doesNotMatch(said, /free checks|second look|\bfindings?\b/i);
  } finally {
    await e.close();
  }
});

test("security: a fix that can't have a separate copy says so in plain words, never 'worktree'", async () => {
  const e = await engine({ demo: false });
  try {
    const plain = realpathSync(mkdtempSync(join(tmpdir(), "lc-secdemo-plain-")));
    const empty = realpathSync(mkdtempSync(join(tmpdir(), "lc-secdemo-empty-")));
    execFileSync("git", ["init", "-q"], { cwd: empty });
    // Marked as a repository, but the folder isn't one (any more); and a repository with no commits.
    e.store.putProject({ id: "plain", name: "plain", path: plain, git: true, createdAt: 1 });
    e.store.putProject({ id: "empty", name: "empty", path: empty, git: true, createdAt: 1 });
    await assert.rejects(e.call("thread.create", { projectId: "plain", worktree: true, security: { kind: "fix", finding: "sf_x" } }), /^Error: A fix works in a separate copy of the project, and this folder isn't a git repository\.$/);
    await assert.rejects(e.call("thread.create", { projectId: "empty", worktree: true, security: { kind: "fix", finding: "sf_x" } }), /^Error: A fix works in a separate copy of the project, and this repository has no commits yet/);
  } finally {
    await e.close();
  }
});
