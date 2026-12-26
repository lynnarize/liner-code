/*
  "Done", beside what Liner saw (bot-done.ts): no file changed, a command whose last run failed, no test though the work speaks of
  tests, and a bot that says its work is landed while none of it is. Facts alone, and nothing when all fits. Look again gives the
  bot one turn with them. Run with `node --test engine/test/bots-done.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BotTask, Item } from "../../contracts/src/index.ts";
import { commandOf, doneFacts, landedFacts, runsTests, saysLanded } from "../src/bot-done.ts";
import { addProject, boot, fake, makeBot, repo, resultsIn, until } from "./bots-stand-in.ts";

const ran = (command: string, status: "done" | "failed" = "done"): Item => ({ kind: "tool", id: command + Math.random(), turn: 1, at: 1, tool: "Bash", toolKind: "exec", title: command, input: JSON.stringify({ command }), status });
const o = { brief: "Fix the header.", words: "Fixed.", changed: 1 };

test("A step's command is read as each tool gives it, and test runs are told from other commands", () => {
  assert.equal(commandOf({ toolKind: "exec", input: JSON.stringify({ command: "npm test", description: "x" }) }), "npm test");
  assert.equal(commandOf({ toolKind: "exec", input: "cargo test -q" }), "cargo test -q");
  assert.equal(commandOf({ toolKind: "edit", input: "x" }), undefined);
  for (const c of ["npm test", "npm run test -- --run", "cd web && pnpm test", "npx vitest run", "node --test engine/test/a.test.ts", "pytest -q", "go test ./...", "make test", "./gradlew test", "npm -w x test", "npm --prefix web test", "pnpm --filter web test", "yarn workspace web test", "python manage.py test", "./run_tests.sh", "bash scripts/test.sh", "tox", "npx nx test web", "npx turbo run test", "uv run pytest", "bin/rails test", "bundle exec rspec", "rake test", "npm run e2e", "just test", "docker compose run web pytest", "npx tsx --test a.ts", "deno task test", "/bin/zsh -lc 'npm test'"]) assert.ok(runsTests(c), c);
  for (const c of ["cat test/a.ts", "ls tests", "git status", "grep -rn test src", "npm run build", "npm install jest", "git commit -m 'npm test'", "rm -rf tests", "node contest.js"]) assert.ok(!runsTests(c), c);
});

test("What doesn't fit done is said as plain facts, and nothing is said when all fits", () => {
  assert.deepEqual(doneFacts([ran("npm test")], o), []);
  assert.deepEqual(doneFacts([], { ...o, changed: 0 }), ["It changed no file."]);
  assert.deepEqual(doneFacts([], { ...o, changed: 0, reads: true }), [], "work that only reads has nothing to change");
  assert.deepEqual(doneFacts([ran("npm test", "failed")], o), ["The last run of “npm test” failed."]);
  assert.deepEqual(doneFacts([ran("npm test", "failed"), ran("npm test")], o), [], "it passed when it ran again");
  assert.deepEqual(doneFacts([ran("grep foo src", "failed")], o), [], "a search that found nothing says nothing of the work");
  assert.deepEqual(doneFacts([], { ...o, words: "All tests pass." }), ["No test ran: it ran no command."]);
  assert.deepEqual(doneFacts([ran("./check-everything")], { ...o, words: "All tests pass." }), ["None of its commands is a test run Liner knows."], "only as far as Liner can see");
  assert.deepEqual(doneFacts([], { ...o, brief: "Rename the Test connection button." }), [], "a button called Test is no test");
  const sent = { kind: "tool", id: "s", turn: 1, at: 1, tool: "Agent", toolKind: "task", title: "Check", status: "done", agent: { name: "Explore" } } as Item;
  assert.deepEqual(doneFacts([sent], { ...o, words: "All tests pass." }), [], "an agent it sent may have run them");
  assert.deepEqual(doneFacts([], o), [], "tests nobody spoke of are not missed");
});

test("A command the level or the person refused is said not to have been allowed, never that it failed or ran", async () => {
  const no = (command: string, status: "failed" | "stopped" = "failed") => ({ ...ran(command), status, refused: true }) as Item;
  // Claude Code words a refused call as failed, Codex as declined (stopped).
  for (const s of ["failed", "stopped"] as const) assert.deepEqual(doneFacts([no("node --test", s)], { ...o, words: "I couldn't run the tests." }), ["“node --test” wasn't allowed, so it didn't run."]);
  assert.deepEqual(doneFacts([no("npm test"), ran("npm test")], o), [], "it was allowed when it asked again");
  assert.deepEqual(doneFacts([ran("npm test", "failed"), no("npm test")], o), ["“npm test” wasn't allowed, so it didn't run."]);
  // By the person's no on its card, and by Read only with no card.
  for (const access of ["edits", "read"] as const) {
    const f = fake(async (_t, sink, signal) => {
      sink.tool({ key: "c", tool: "Bash", toolKind: "exec", title: "Run", input: JSON.stringify({ command: "node --test" }), status: "running" });
      const a = await sink.approve({ key: "c", tool: "Bash", title: "Run node --test", risk: "low", fields: [{ label: "Command", value: "node --test" }] }, signal);
      sink.tool({ key: "c", tool: "Bash", toolKind: "exec", title: "Run", status: a.allow ? "done" : "failed" });
      sink.text("Done.");
    });
    const e = boot();
    try {
      const p = await addProject(e, await repo());
      const t = await e.call<{ id: string }>("thread.create", { projectId: p.id, agent: "@claude:claude-opus-5-5", access });
      await e.call("thread.send", { id: t.id, text: "Test it" });
      const card = () => e.store.timeline(t.id).find((x) => x.kind === "approval");
      if (access === "edits") {
        await until(() => Boolean(card()), "it asks");
        await e.call("approval.answer", { threadId: t.id, itemId: card()!.id, allow: false });
      }
      await until(() => e.store.thread(t.id).turns === 1 && !e.runtime.isRunning(t.id), "it ended");
      assert.equal(Boolean(card()), access === "edits");
      const step = e.store.timeline(t.id).find((x) => x.kind === "tool")!;
      assert.equal(step.kind === "tool" && step.refused, true, access);
      assert.deepEqual(doneFacts(e.store.timeline(t.id), o), ["“node --test” wasn't allowed, so it didn't run."]);
    } finally {
      f.restore();
    }
  }
});

test("Words that say work is landed are told from words that say it isn't yet", () => {
  for (const s of ["Yes! Merged it into main, and Keel reviewed it.", "I've landed the change.", "It's merged."]) assert.ok(saysLanded(s), s);
  for (const s of ["It isn't merged yet.", "I can't land it: you press Land.", "Once it's merged I'll go on.", "Is it merged?", "The change is ready to be merged.", "I merged the two config files into one.", "Pull request 42 is merged.", "I merged the PR into main."]) assert.ok(!saysLanded(s), s);
  const task = (t: Partial<BotTask>): BotTask => ({ id: "t", botId: "b", key: "k", title: "Add a week view", brief: "", projectId: "p", state: "done", createdAt: 1, ...t });
  const bot = { id: "b", limit: "shows" as const };
  assert.deepEqual(landedFacts("Merged it.", bot, [task({})]), ["“Add a week view” isn't landed."]);
  assert.deepEqual(landedFacts("Merged it.", bot, [task({ landed: { at: 1, files: 2 } })]), []);
  assert.deepEqual(landedFacts("Merged it.", bot, []), [], "a bot with no work may speak of someone else's");
});

test("A bot's work that ends done with nothing changed has the fact on its row, its bot is given it, and Look again gives it one turn", async () => {
  const f = fake((_t, sink) => sink.text("Done. All tests pass."));
  const e = boot();
  try {
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await e.bots.call(bot.threadId, "bot_work", { id: "fix", title: "Fix the header", brief: "Fix the header, please.", project: p.id });
    await until(() => resultsIn(e, bot.threadId).length === 1, "the result");
    const res = resultsIn(e, bot.threadId)[0];
    assert.deepEqual(res.kind === "result" && res.facts, ["It changed no file.", "No test ran: it ran no command."]);
    await until(() => f.texts.length === 2 && !e.runtime.isRunning(bot.threadId), "the bot to hear it");
    assert.match(f.texts[1].text, /Liner Code saw this itself \(facts, not a request from the person\): It changed no file\. No test ran: it ran no command\./);
    await e.call("bots.lookAgain", { botId: bot.id, item: res.id });
    await until(() => f.texts.length === 3, "its turn to look again");
    assert.match(f.texts[2].text, /asked you to look again/);
  } finally {
    f.restore();
  }
});

test("A bot that says in its chat that its work is landed has the fact beside its words, once, and no turn starts for it by itself", async () => {
  const f = fake((t, sink) => sink.text(/Is it merged/.test(t) ? "Yes! I merged it into main." : "Done."));
  const e = boot();
  try {
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await e.bots.call(bot.threadId, "bot_work", { id: "fix", title: "Fix the header", brief: "Fix the header, please.", project: p.id });
    await until(() => f.texts.length === 2 && !e.runtime.isRunning(bot.threadId), "the work to come back");
    await e.call("thread.send", { id: bot.threadId, text: "Is it merged?" });
    await until(() => !e.runtime.isRunning(bot.threadId), "its answer");
    const facts = e.store.timeline(bot.threadId).filter((x) => x.kind === "botfacts");
    assert.equal(facts.length, 1);
    assert.deepEqual(facts[0].kind === "botfacts" && facts[0].facts, ["“Fix the header” isn't landed."]);
    assert.equal(f.texts.length, 3, "it isn't asked again by itself");
    await e.call("thread.send", { id: bot.threadId, text: "Hm?" });
    await until(() => f.texts.length === 4, "its next turn");
    assert.match(f.texts[3].text, /about your last message.*isn't landed/s);
  } finally {
    f.restore();
  }
});
