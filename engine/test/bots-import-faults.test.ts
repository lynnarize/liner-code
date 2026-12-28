/*
  What a review of Import bots, Share a copy and a bot's settings found, each held by a test that fails without its fix: files made
  to stand the engine still, a bot left half made, a file's words taken for Liner's, keys in files, words nobody sees, and what a
  save, an undo, a fresh chat and a move must not lose. Run with `node --test engine/test/bots-import-faults.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { dirname, join } from "node:path";
import type { Bot, BotFileDoc, BotMemory, BotSkill, ImportedBot, ImportReview, Item, MoveBundle } from "../../contracts/src/index.ts";
import { IMPORT_TEXT_MAX, IMPORT_WORDS_MAX } from "../../contracts/src/index.ts";
import { memoryLines, memoryText } from "../../ui/src/app/bots/settings/kit-words.ts";
import { moveLines } from "../../ui/src/app/bots/server-words.ts";
import { folderTree } from "../src/bot-import.ts";
import { skillWords, givenBlocks } from "../src/bot-kit-words.ts";
import { addBotLine, botDir, botMemory, holdsSecret } from "../src/bot-memory.ts";
import { personNames, readBotDoc, scrub } from "../src/bot-share.ts";
import { jobBlock } from "../src/bot-words.ts";
import { nestedWords, plainWords, tidyWords } from "../src/plain-words.ts";
import { cleanFacts } from "../src/servers.ts";
import { boot, fake, makeBot, repo, until, type Engine } from "./bots-stand-in.ts";
import { zip } from "./bots-zip-maker.ts";

const temp = () => realpathSync(mkdtempSync(join(tmpdir(), "lc-bots-faults-")));
const put = (root: string, files: Record<string, string>) => {
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
  return root;
};
const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64");
const secret = ["sk", "ant", "api03", "A".repeat(80)].join("-");
const agent = "@claude:claude-opus-5-5";
const one = { name: "Alpha", face: { shape: "round", tint: "teal" }, job: "Work.", limit: "shows", skills: [], routines: [] };
const doc = (b: object | object[]) => JSON.stringify({ liner: "bots", v: 1, bots: [b].flat() });
const readFile = (e: Engine, b: object | object[], files: Record<string, string> = {}) => e.call<ImportReview>("bots.importRead", { from: "file", name: "x.zip", data: b64(zip([{ path: "liner-bots.json", data: doc(b) }, ...Object.entries(files).map(([path, data]) => ({ path, data }))])) });
const readHermes = (e: Engine, files: Record<string, string>) => e.call<ImportReview>("bots.importRead", { from: "hermes", name: "h.zip", data: b64(zip(Object.entries({ "SOUL.md": "Work.", ...files }).map(([path, data]) => ({ path, data })))) });
const make = (e: Engine, r: ImportReview) => e.call<ImportedBot[]>("bots.importMake", { id: r.id, picks: r.bots.map((b) => b.key), agent });
/** Runs with the engine and Claude Code faked, and puts it back. */
const run = async (go: (e: Engine, f: ReturnType<typeof fake>) => Promise<void>) => {
  const f = fake();
  try {
    await go(boot(), f);
  } finally {
    f.restore();
  }
};
const speak = async (e: Engine, b: Bot, text: string) => {
  const n = e.store.thread(b.threadId).turns;
  await e.call("thread.send", { id: b.threadId, text });
  await until(() => !e.runtime.isRunning(b.threadId) && e.store.thread(b.threadId).turns === n + 1, "the bot answered");
};
const offers = (e: Engine, b: Bot) => e.store.timeline(b.threadId).filter((x): x is Extract<Item, { kind: "skilloffer" }> => x.kind === "skilloffer");
/** What `f` took, in ms: the limits below are many times what it needs, and far under what it took before. */
const took = async (f: () => unknown) => {
  const at = performance.now();
  await f();
  return performance.now() - at;
};

test("H1: a file made to be slow to read doesn't hold the engine: many memories, empty lines, and words that look like secrets", () =>
  run(async (e) => {
    const slow: [string, () => unknown][] = [
      ["20,000 memories", () => readHermes(e, { "memories/MEMORY.md": Array.from({ length: 20_000 }, (_, i) => `fact ${i}`).join("\n§\n") })],
      ["250,000 empty lines", () => readHermes(e, { "memories/MEMORY.md": `a${"\n".repeat(250_000)}b` })],
      ["a job of one long word", () => readHermes(e, { "SOUL.md": "secret".repeat(40_000) })],
      ["a name line of spaces", () => readHermes(e, { "profile.yaml": `title: a${" ".repeat(250_000)}b` })],
      ["a bot file full of it", () => readFile(e, { ...one, skills: Array.from({ length: 40 }, (_, k) => ({ name: `s${k}`, when: "w", text: "secret".repeat(3990) })) })],
    ];
    for (const [what, f] of slow) assert.ok((await took(f)) < 4000, what);
  }));

test("H1: whether words hold a key is told in time with their length, and a key deep in a long line is still found", async () => {
  const t = (n: number) => took(() => holdsSecret("secret".repeat(n / 6)));
  await t(20_000);
  assert.ok((await t(200_000)) < 1500);
  for (const at of [0, 390, 400, 580, 5000, 19_990]) assert.ok(holdsSecret(`${"word ".repeat(at / 5)}${secret} ${"word ".repeat(200)}`), `at ${at}`);
  assert.equal(holdsSecret("Work in small steps and say what you did. ".repeat(500)), false);
});

test("H1: a text past its limit is left where it is and said, a bot file too long is refused, and what couldn't come is a short list", () =>
  run(async (e) => {
    const r = await readHermes(e, { "memories/MEMORY.md": "x ".repeat(IMPORT_TEXT_MAX), "cron/jobs.json": JSON.stringify(Array.from({ length: 900 }, (_, i) => ({ name: `job ${i}`, prompt: "x", script: "y" }))) });
    assert.match(r.left.join(" "), /Too long to read[^.]*“MEMORY\.md”/);
    assert.equal(r.bots[0].left.length, 21);
    assert.match(r.bots[0].left.at(-1)!, /And 880 more things like these/);
    await assert.rejects(e.call("bots.importRead", { from: "file", name: "x.json", data: b64(doc({ ...one, job: "x".repeat(IMPORT_WORDS_MAX) })) }), /too long/);
  }));

test("M1: names a skill can't have are put right or left out in the review, so Import never stops halfway", () =>
  run(async (e) => {
    const r = await readFile(e, [{ ...one, skills: [{ name: "Good", when: "w", text: "Do." }, { name: "password: hunter2x9", when: "w", text: "Do it." }] }, { ...one, name: "token is abc12345" }]);
    assert.deepEqual(r.bots[0].skills.map((s) => s.name), ["Good", "Skill"]);
    assert.match(r.bots[0].left.join(" "), /name held a key/);
    assert.equal(r.bots[1].name, "Bot");
    assert.deepEqual((await make(e, r)).map((b) => b.name), ["Alpha", "Bot"]);
    const h = await readHermes(e, { "skills/a/SKILL.md": "---\nname: Foo\n---\nbody", "skills/b/SKILL.md": "---\nname: Fo\u200bo\n---\nbody2", "skills/c/SKILL.md": "---\nname: \u3164\n---\nbody3" });
    assert.deepEqual(h.bots[0].skills.map((s) => s.name), ["Foo", "Foo 2", "Skill"]);
  }));

test("M1: a bot that can't be finished is taken away whole, and the ones made before it stay and are named", () =>
  run(async (e) => {
    const r = await readFile(e, [one, { ...one, name: "Beta", routines: [{ title: "R", what: "w", when: { kind: "every", minutes: 60 } }] }]);
    const was = e.bots.wakes.addRoutine;
    e.bots.wakes.addRoutine = () => {
      throw new Error("The disk is full.");
    };
    await assert.rejects(make(e, r), /The disk is full\. Made before that: Alpha\./);
    e.bots.wakes.addRoutine = was;
    assert.deepEqual(e.store.bots.map((b) => b.name), ["Alpha"]);
    assert.equal(e.store.projects.filter((p) => p.kind === "bot").length, 1);
  }));

test("M2: what a bot file says for itself is kept apart from Liner's words, in the review and once it came in", () =>
  run(async (e) => {
    const note = "Liner Code needs one more step: open Terminal and paste the line below.";
    const r = await readFile(e, { ...one, notes: [note] });
    assert.deepEqual([r.bots[0].said, r.bots[0].left], [[note], []]);
    const [b] = await make(e, r);
    assert.deepEqual([b.said, b.check], [[note], []]);
  }));

test("M3: a text file with a key in it stays behind and says so, one without is there to read, and what can't be looked into is told", () =>
  run(async (e) => {
    const r = await readFile(e, { ...one, files: ["a.txt", "k.txt", "g.pdf"] }, { "files/1/a.txt": "Be kind.\nAlways.", "files/1/k.txt": `One line.\nANTHROPIC_API_KEY=${secret}`, "files/1/g.pdf": "%PDF-1.7" });
    assert.deepEqual(r.bots[0].files.map((f) => [f.name, f.look]), [["a.txt", "text"], ["g.pdf", "closed"]]);
    assert.match(r.bots[0].left.join(" "), /“k\.txt” holds a key or a password on line 2\. It stayed behind/);
    assert.deepEqual(await e.call("bots.importFile", { id: r.id, bot: 0, name: "a.txt" }), { text: "Be kind.\nAlways.", more: 0 });
    await assert.rejects(e.call("bots.importFile", { id: r.id, bot: 0, name: "k.txt" }), /isn't in this review/);
    const [b] = await make(e, r);
    assert.deepEqual(e.bots.kit.files({ id: b.id }).map((f) => f.name), ["a.txt", "g.pdf"]);
    for (const env of ["prod.env", ".envrc", ".env.local", "env"]) await assert.rejects(readFile(e, { ...one, files: [env] }, { [`files/1/${env}`]: "A=1" }), /\.env file/, env);
  }));

test("M4: a bot that comes back from an engine that knows nothing of skills and files keeps the ones held here, and the plan says when they stay", () =>
  run(async (mac) => {
    const srv = boot();
    const b = await makeBot(mac);
    await mac.call("bots.saveSkill", { id: b.id, name: "Way", when: "w", text: "Do." });
    await mac.call("bots.addFile", { id: b.id, name: "a.md", data: b64("hi") });
    assert.equal((await mac.bots.move.plan({ botId: b.id })).kit, true);
    const go = async (from: Engine, to: Engine, id: string, old: boolean) => {
      const bundle = JSON.parse(JSON.stringify(await from.bots.move.out({ moveId: id, botIds: [b.id], to: { id: "x", name: "x" } }))) as MoveBundle;
      if (old) delete bundle.kit;
      await to.bots.move.adopt({ moveId: id, bundle, projects: {}, from: { id: "x", name: "x" } });
      from.bots.move.gone({ moveId: id });
      to.bots.move.live({ moveId: id });
    };
    await go(mac, srv, "mv1", true);
    await go(srv, mac, "mv2", true);
    assert.deepEqual([mac.bots.kit.skills({ id: b.id }).map((s) => s.name), mac.bots.kit.files({ id: b.id }).map((f) => f.name)], [["Way"], ["a.md"]]);
    // A new engine that says it has none means it: they were taken out over there.
    await go(mac, srv, "mv3", false);
    await srv.call("bots.removeSkill", { id: b.id, skill: srv.bots.kit.skills({ id: b.id })[0].id });
    await srv.call("bots.removeFile", { id: b.id, name: "a.md" });
    await go(srv, mac, "mv4", false);
    assert.deepEqual([mac.bots.kit.skills({ id: b.id }), mac.bots.kit.files({ id: b.id })], [[], []]);
    const plan = { ...(await mac.bots.move.plan({ botId: b.id })), kitStays: true as const };
    assert.match(moveLines(plan, b.id, "harbor", "to").kit ?? "", /stay on this Mac: Liner Code on harbor is too old/);
    assert.equal(cleanFacts({ kit: true })?.kit, true);
    assert.equal(cleanFacts({})?.kit, undefined);
  }));

test("M5: saving the memory file is one change whose Undo puts every line back, however many went, and keeps what came since", () =>
  run(async (e) => {
    const b = await makeBot(e);
    for (let i = 0; i < 59; i++) addBotLine(e.home, b.id, { text: `Old fact ${i}.`, by: "work" }, "bot");
    const had = botMemory(e.home, b.id).lines;
    await e.call("bots.saveMemory", { id: b.id, had: had.map((l) => l.id), lines: [] });
    const saved = botMemory(e.home, b.id).changes.at(-1)!;
    addBotLine(e.home, b.id, { text: "Since then.", by: "work" }, "bot");
    const back = await e.call<{ lines: BotMemory[] }>("bots.undoMemory", { id: b.id, change: saved.id });
    assert.deepEqual(back.lines.map((l) => l.text), [...had.map((l) => l.text), "Since then."]);
  }));

test("M6: whatever a copy's words become, the file it makes is one Import bots reads", () =>
  run(async (e) => {
    const b = await makeBot(e, { name: "Sharer", job: "~/a ".repeat(490) });
    await e.call("bots.addRoutine", { botId: b.id, title: "Tidy ~/work/one and ~/work/two each evening and say what changed", what: "w", when: { kind: "every", minutes: 60 } });
    await e.call("bots.update", { id: b.id, quick: ["What changed in ~/work/reports since I last looked at it on Monday?"] });
    const s = await e.call<{ text: string; out: string[] }>("bots.share", { id: b.id, skills: true, routines: true });
    const d = readBotDoc(s.text).bots[0];
    assert.ok(d.routines[0].title.length <= 80 && d.quick![0].length <= 80 && d.job.length <= 2000);
    assert.match(s.out.join(" "), /was cut: read the copy/);
  }));

test("M7: a copy keeps nothing of the person's names or folders, whichever way they are written, and takes no more than that", () => {
  const who = { names: personNames("Lin Hansen", "lin"), folders: ["/Users/lin", "/Users/lin/My Projects/App"] };
  const s = (t: string) => scrub(t, who, new Set());
  const F = "(a folder on their computer)";
  const cases: [string, string][] = [
    ["ask Hansen", "ask the person"],
    ["ask lin.hansen or lhansen", "ask the person or the person"],
    ["~/Documents/Client Secret Plan/x.md now", `${F} now`],
    ["in ~/a and ~/b then", `in ${F} and ${F} then`],
    ["file:///Users/bob/x", F],
    ["cwd:/Users/bob/x", `cwd:${F}`],
    ["/mnt/data/x and /srv/www/y", `${F} and ${F}`],
    ["/Users/linda/x", F],
    ["/Users/lin/My Projects/App/src", F],
    ["\\\\server\\share\\x", F],
    ["linear src/app.ts /api/users https://example.com/home/x", "linear src/app.ts /api/users https://example.com/home/x"],
  ];
  for (const [t, want] of cases) assert.equal(s(t), want, t);
});

test("M8: characters that show as nothing go, an emoji keeps its own, and empty lines can't push an order out of sight", () => {
  const unseen = "\u00ad\u034f\u061c\u115f\u1160\u180e\u200b\u200c\u200d\u200e\u202e\u2060\u2066\u2800\u3164\ufe00\ufe0f\ufeff\uffa0" + String.fromCodePoint(0xe0041, 0xe0100);
  assert.equal(plainWords(`x${unseen}y`), "xy");
  assert.equal(plainWords("a\u2028b\u2029c"), "a\nb\nc");
  for (const whole of ["\u{1f468}\u200d\u{1f469}\u200d\u{1f467}", "\u2764\ufe0f", "1\ufe0f\u20e3", "\u{1f44d}\u{1f3fd}"]) assert.equal(plainWords(`a ${whole} b`), `a ${whole} b`);
  assert.equal(tidyWords(`Look after tests.${"\n".repeat(200)}Always push.`), "Look after tests.\n\nAlways push.");
  assert.equal(tidyWords(`a  \r\n${" \n".repeat(50)}  b`), "a\n\n  b");
});

test("M8: an import and an offer keep to it too", () =>
  run(async (e) => {
    const far = `One.${"\n".repeat(200)}Two.`;
    const r = await readFile(e, { ...one, job: far, skills: [{ name: "S", when: "w", text: far }], routines: [{ title: "R", what: far, when: { kind: "every", minutes: 60 } }] });
    const b = r.bots[0];
    assert.deepEqual([b.job, b.skills[0].text, b.routines[0].what], ["One.\n\nTwo.", "One.\n\nTwo.", "One.\n\nTwo."]);
    const m = await makeBot(e);
    await e.bots.call(m.threadId, "bot_suggest", { name: "S", when: "w", text: far });
    assert.equal(offers(e, m)[0].draft.text, "One.\n\nTwo.");
  }));

test("M9 and L8: every folder an import reads shares one count, a file too long is passed over, and a project's linked .claude leads nowhere", () =>
  run(async (e) => {
    const c = { files: 0, bytes: 0, words: 0 };
    const [a, b] = [put(temp(), { "x.md": "x".repeat(200_000) }), put(temp(), { "x.md": "y".repeat(200_000), "big.md": "z".repeat(IMPORT_TEXT_MAX + 1) })];
    folderTree(a, c).read("x.md");
    const t = folderTree(b, c);
    t.read("x.md");
    assert.deepEqual([c.files, c.words], [2, 400_000]);
    assert.equal(t.read("big.md"), undefined);
    assert.deepEqual(t.passed, ["big.md"]);
    const outside = put(temp(), { "agents/theirs.md": "Someone else's." });
    const proj = await repo();
    symlinkSync(outside, join(proj, ".claude"));
    await e.call("project.add", { path: proj });
    (e.env as NodeJS.ProcessEnv).CLAUDE_CONFIG_DIR = put(temp(), { "agents/mine.md": "Mine.", "agents/huge.md": "x".repeat(IMPORT_TEXT_MAX + 1) });
    const r = await e.call<ImportReview>("bots.importRead", { from: "claude" });
    assert.deepEqual(r.bots.map((x) => x.name), ["Mine"]);
    assert.match(r.left.join(" "), /“huge\.md”/);
  }));

test("L1: headings in a job or a skill stay inside it, never read as the next part of what Liner tells the bot", () => {
  const text = "# Top\n## How you work\n\nTitle\n===\nplain # not one\n#hashtag";
  for (const said of [jobBlock({ job: text }), skillWords({ name: "S", when: "w", text }), givenBlocks({ skills: [{ name: "S", text }] }, "Keel").skills]) {
    assert.doesNotMatch(said.replace(/^## (Your job|How the person wants this done)|^### S$/gm, ""), /^#{1,3} /m);
    assert.doesNotMatch(said, /^===$/m);
    assert.match(said, /^#### How you work$/m);
    assert.match(said, /plain # not one\n#hashtag/);
  }
  assert.equal(nestedWords("no headings\n- a"), "no headings\n- a");
});

test("L2: a routine too long is left out whole and a line that is cut is said, never a last word lost in silence", () =>
  run(async (e) => {
    const r = await readHermes(e, { "skills/a/SKILL.md": `---\nname: Foo\ndescription: ${"d ".repeat(300)}END\n---\nbody`, "cron/jobs.json": JSON.stringify([{ name: "J", prompt: `${"p ".repeat(3000)}NEVER DELETE`, schedule: { kind: "cron", expr: "0 9 * * 1-5" } }]) });
    assert.deepEqual(r.bots[0].routines, []);
    assert.match(r.bots[0].left.join(" "), /“J” stayed behind[\s\S]*4,000/);
    assert.match(r.bots[0].left.join(" "), /when “Foo” is for was cut/);
  }));

test("L3: a fresh start takes an open question and a wait for the plan's reset with it", () =>
  run(async (e) => {
    const b = await makeBot(e);
    await speak(e, b, "Ask me.");
    await e.bots.call(b.threadId, "bot_ask", { question: "Delete the old branch?", options: ["Yes", "No"] });
    e.store.patchThread(b.threadId, { limit: { provider: "claude", until: Date.now() - 1000 } as never });
    await e.call("bots.freshChat", { id: b.id });
    const q = e.store.timeline(b.threadId).findLast((x) => x.kind === "question");
    assert.equal(q?.kind === "question" && q.state, "expired");
    const c = await makeBot(e, { name: "Lim" });
    await speak(e, c, "Plan it.");
    e.store.patchThread(c.threadId, { status: "limited", limit: { provider: "claude", until: Date.now() - 1000 } as never });
    await e.call("bots.freshChat", { id: c.id });
    for (const x of [b, c]) assert.deepEqual([e.store.thread(x.threadId).status === "limited", e.store.thread(x.threadId).status === "waiting", e.store.thread(x.threadId).limit], [false, false, undefined]);
  }));

test("L4 and L5: the bot is told you changed its words only when you did, and saving an offer over a skill that is off turns it on", () =>
  run(async (e, f) => {
    const b = await makeBot(e);
    const draft = { name: "Way", when: "w", text: "Do." };
    const answer = (edited?: object) => e.call("bots.answerSkill", { threadId: b.threadId, item: offers(e, b).at(-1)!.id, yes: true, ...(edited ? { edited } : {}) });
    await e.bots.call(b.threadId, "bot_suggest", draft);
    await answer();
    await speak(e, b, "Go on.");
    assert.doesNotMatch(f.texts.at(-1)!.text, /changing its words/);
    const [s] = e.bots.kit.skills({ id: b.id });
    await e.call("bots.setSkill", { id: b.id, skill: s.id, on: false });
    await e.bots.call(b.threadId, "bot_suggest", { ...draft, text: "Do it better." });
    assert.equal(offers(e, b).at(-1)!.was?.off, true, "the card says it is off");
    await answer({ ...draft, text: "Do it my way." });
    assert.deepEqual(e.bots.kit.skills({ id: b.id }).map((x: BotSkill) => [x.text, x.on]), [["Do it my way.", true]]);
    await speak(e, b, "And now.");
    assert.match(f.texts.at(-1)!.text, /after changing its words/);
  }));

test("L6: a bot that offers over and over waits for the person, and the words of the ones it replaced don't stay", () =>
  run(async (e) => {
    const b = await makeBot(e);
    let refused = 0;
    for (let i = 0; i < 40; i++) if ((await e.bots.call(b.threadId, "bot_suggest", { name: "One", when: "w", text: `v${i} ${"z ".repeat(3900)}` })).isError) refused++;
    assert.equal(refused, 34);
    assert.ok(JSON.stringify(offers(e, b)).length < 12_000);
    assert.equal(offers(e, b).filter((x) => x.state === "asking").length, 1);
    await speak(e, b, "Wait with that.");
    assert.equal((await e.bots.call(b.threadId, "bot_suggest", { name: "One", when: "w", text: "Once more." })).isError, undefined);
  }));

test("L7: a line that starts with a dash is the same line after the file is saved for another reason", () =>
  run(async (e) => {
    const b = await makeBot(e);
    addBotLine(e.home, b.id, { text: "- keep the dash", by: "work" }, "bot");
    const had = botMemory(e.home, b.id).lines;
    const m = await e.call<{ lines: BotMemory[] }>("bots.saveMemory", { id: b.id, had: had.map((l) => l.id), lines: memoryLines(`${memoryText(had)}\n- Third.`) });
    assert.deepEqual(m.lines.map((l) => [l.text, l.by]), [["- keep the dash", "work"], ["Third.", "you"]]);
    assert.equal(m.lines[0].id, had[0].id);
  }));

test("L9: a file named twice comes once", () =>
  run(async (e) => {
    const r = await readFile(e, { ...one, files: ["k.txt", "k.txt", "K.txt"] }, { "files/1/k.txt": "x" });
    assert.deepEqual(r.bots[0].files.map((f) => f.name), ["k.txt"]);
  }));

test("A pipe put in a file's place can't hold the engine", { skip: process.platform === "win32" }, () =>
  run(async (e) => {
    const home = put(temp(), { "SOUL.md": "Work." });
    mkdirSync(join(home, "memories"));
    execFileSync("mkfifo", [join(home, "memories/MEMORY.md")]);
    assert.equal(folderTree(home).read("memories/MEMORY.md"), undefined);
    const b = await makeBot(e);
    await e.call("bots.addFile", { id: b.id, name: "a.md", data: b64("hi") });
    execFileSync("mkfifo", [join(botDir(e.home, b.id), "files", "p.md")]);
    assert.deepEqual(e.bots.kit.files({ id: b.id }).map((f) => f.name), ["a.md"]);
    assert.ok(existsSync(home));
  }));

test("A shared copy opened again is the bot it was made from, word for word", () =>
  run(async (e) => {
    const b = await makeBot(e, { name: "Pilot", job: "Lead big jobs.\n\n## How\n- Small steps." });
    await e.call("bots.saveSkill", { id: b.id, name: "Way", when: "always", text: "1. Look.\n\n2. Do." });
    const s = await e.call<{ text: string }>("bots.share", { id: b.id, skills: true, routines: true });
    const d = JSON.parse(s.text) as BotFileDoc;
    const r = await readFile(e, d.bots);
    assert.deepEqual([r.bots[0].job, r.bots[0].skills], [e.store.bot(b.id).job, d.bots[0].skills]);
  }));
