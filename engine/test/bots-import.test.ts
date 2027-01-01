/*
  Sharing a copy of a bot and bringing bots in (engine/src/bot-share.ts, bot-import.ts, bot-zip.ts): a file that never holds what
  is the person's own, a file read as a stranger's words, archives refused whole, Hermes' folder and Claude Code's agent files read
  without following a link or opening a .env, and nothing made before the person presses Import. Every file here is made by the
  test, in a folder of its own. Run with `node --test engine/test/bots-import.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { tmpdir } from "./temp.ts";
import { dirname, join } from "node:path";
import type { BotFileDoc, BotSkill, ImportedBot, ImportReview } from "../../contracts/src/index.ts";
import { BOT_JOB_MAX, IMPORT_BYTES_MAX, IMPORT_FILES_MAX } from "../../contracts/src/index.ts";
import { agentBot, frontmatter, hermesWhen, keysNamed } from "../src/bot-import.ts";
import { readBotDoc, scrub } from "../src/bot-share.ts";
import { readZip } from "../src/bot-zip.ts";
import { addProject, boot, fake, makeBot, repo, type Engine } from "./bots-stand-in.ts";
import { zip, type Entry } from "./bots-zip-maker.ts";

const temp = () => realpathSync(mkdtempSync(join(tmpdir(), "lc-bots-import-")));
const put = (root: string, files: Record<string, string>) => {
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
  return root;
};
/** A home with no other app's bots in it: the computer the tests run on may have OpenBot or OpenClaw, and what is looked for there is found. */
const bare = (e: Engine) => {
  const home = temp();
  Object.assign(e.env, { HOME: home, XDG_CONFIG_HOME: join(home, ".config"), OPENCLAW_STATE_DIR: join(home, ".openclaw"), APPDATA: join(home, "AppData/Roaming") });
};
const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64");
const secret = ["sk", "ant", "api03", "A".repeat(80)].join("-");
const agent = "@claude:claude-opus-5-5";

const doc = (over: object = {}, bot: object = {}) => JSON.stringify({ liner: "bots", v: 1, bots: [{ name: "Pilot", face: { shape: "squircle", tint: "navy" }, job: "Lead big jobs.", limit: "shows", skills: [], routines: [], ...bot }], ...over });
const read = (e: Engine, from: string, data?: string | Buffer, name = "x.zip") => e.call<ImportReview>("bots.importRead", { from, ...(data !== undefined ? { data: b64(data), name } : {}) });

test("A copy holds the bot's face, job, skills that are on and routines, and never its memory, files, chats, a path or the person's name", async () => {
  const f = fake();
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const me = userInfo().username;
    const b = await makeBot(e, { name: "Pilot", job: `Lead big jobs in ${dir}/src for ${me}. Notes are in ~/notes/pilot.md. Write to sam@example.com.` });
    await e.call("bots.saveSkill", { id: b.id, name: "Checklist", when: "a release", text: "1. Look at /Users/sam/app/README.md.\n2. Tag it." });
    const [, off] = await e.call<BotSkill[]>("bots.saveSkill", { id: b.id, name: "Off one", when: "never", text: "Not shared." });
    await e.call("bots.setSkill", { id: b.id, skill: off.id, on: false });
    await e.bots.call(b.threadId, "bot_remember", { fact: "The person likes tea." });
    await e.call("bots.addFile", { id: b.id, name: "private-plan.md", data: b64("plan") });
    await e.call("bots.addRoutine", { botId: b.id, title: "Morning", what: "Say what is new.", when: { kind: "daily", at: "07:00", zone: "Asia/Jakarta" }, projectId: p.id });
    await e.call("bots.addRoutine", { botId: b.id, title: "My script", what: "Look.", when: { kind: "check", command: ["/bin/sh", "x.sh"], minutes: 15 } });
    const r = await e.call<{ name: string; text: string; out: string[] }>("bots.share", { id: b.id, skills: true, routines: true });
    assert.equal(r.name, "Pilot.bot.json");
    const d = JSON.parse(r.text) as BotFileDoc;
    assert.deepEqual(Object.keys(d.bots[0]).sort(), ["face", "job", "limit", "name", "routines", "skills"]);
    assert.deepEqual(d.bots[0].skills.map((s) => s.name), ["Checklist"]);
    assert.deepEqual(d.bots[0].routines, [{ title: "Morning", what: "Say what is new.", when: { kind: "daily", at: "07:00" } }]);
    for (const no of [dir, "/Users/", "~/notes", "sam@example.com", "likes tea", "private-plan", "x.sh", "Jakarta", b.id, p.id, e.home]) assert.ok(!r.text.includes(no), no);
    if (me.length > 2 && !["root", "user", "test", "runner"].includes(me)) assert.ok(!new RegExp(`\\b${me}\\b`).test(r.text), "the person's name");
    assert.match(r.out.join(" "), /Folders on this computer were taken out[\s\S]*“My script” stays here/);
    // Opened again it is a bot, as the review shows it.
    const again = await read(e, "file", r.text, r.name);
    assert.deepEqual([again.bots[0].name, again.bots[0].was, again.bots[0].skills.length, again.bots[0].routines.length], ["Pilot 2", "Pilot", 1, 1]);
    const bare = JSON.parse((await e.call<{ text: string }>("bots.share", { id: b.id, skills: false, routines: false })).text) as BotFileDoc;
    assert.deepEqual([bare.bots[0].skills, bare.bots[0].routines], [[], []]);
  } finally {
    f.restore();
  }
});

test("A copy isn't made while the bot's own words hold a key, and it says where", async () => {
  const f = fake();
  try {
    const e = boot();
    const b = await makeBot(e, { job: `Look after the shop.\nThe key is ${secret}` });
    await assert.rejects(e.call("bots.share", { id: b.id, skills: true, routines: true }), /Its job holds a key or a password \(line 2\)/);
  } finally {
    f.restore();
  }
});

test("Taking a name out leaves words that only hold it, web addresses and plain paths of the project alone", () => {
  const hits = new Set<"path" | "name" | "email">();
  const s = scrub("Ask Lin about linear layouts. See src/app.ts, https://example.com/home/x and /Users/lin/work/a.md.", { names: ["Lin"], folders: [] }, hits);
  assert.equal(s, "Ask the person about linear layouts. See src/app.ts, https://example.com/home/x and (a folder on their computer)");
  assert.deepEqual([...hits].sort(), ["name", "path"]);
});

test("A bot file is read by an exact shape: anything it doesn't know, or that runs a command, refuses the whole file", () => {
  assert.equal(readBotDoc(doc()).bots[0].name, "Pilot");
  const no: [string, string, RegExp][] = [
    ["not JSON", "{", /isn't a bot file/],
    ["another kind", JSON.stringify({ bots: [] }), /isn't a bot file/],
    ["a newer one", doc({ v: 2 }), /newer Liner Code/],
    ["no bot", doc({ bots: [] }), /no bot in it/],
    ["a part it doesn't know", doc({}, { access: "full" }), /doesn't know \(“access”\)/],
    ["a part beside the bots", doc({ run: "sh" }), /doesn't know \(“run”\)/],
    ["a level that isn't one", doc({}, { limit: "full" }), /isn't one of the two/],
    ["a face that isn't one", doc({}, { face: { shape: "x", tint: "red" } }), /isn't one a bot can have/],
    ["a command", doc({}, { routines: [{ title: "T", what: "w", when: { kind: "check", command: ["rm"], minutes: 5 } }] }), /can't travel/],
    ["a command under an event", doc({}, { routines: [{ title: "T", what: "w", when: { kind: "event", event: "build", minutes: 15, command: ["rm"] } }] }), /doesn't know/],
    ["a job that is no text", doc({}, { job: { a: 1 } }), /isn't text/],
    ["too long a job", doc({}, { job: "x".repeat(30_000) }), /too long/],
    ["too many bots", doc({ bots: Array.from({ length: 31 }, () => JSON.parse(doc()).bots[0]) }), /more than 30/],
  ];
  for (const [what, text, why] of no) assert.throws(() => readBotDoc(text), why, what);
});

test("Nothing of a bot file is made by reading it; Import makes what was picked, once, with every routine off and no turn spent", async () => {
  const f = fake();
  try {
    const e = boot();
    await makeBot(e, { name: "Pilot" });
    const n = e.store.bots.length;
    const r = await read(e, "file", doc({ bots: [JSON.parse(doc({}, { job: "Needs MARKET_API_KEY.", skills: [{ name: "Way", when: "always", text: "Do it well." }], routines: [{ title: "Morning", what: "Say hi.", when: { kind: "daily", at: "09:00" } }, { title: "Builds", what: "Look.", when: { kind: "event", event: "build", minutes: 15 } }], quick: ["What's new?"] })).bots[0], { ...JSON.parse(doc()).bots[0], name: "Left out" }] }), "p.bot.json");
    assert.equal(e.store.bots.length, n);
    assert.deepEqual([r.bots[0].name, r.bots[0].was, r.bots[0].keys, r.bots[0].job], ["Pilot 2", "Pilot", ["MARKET_API_KEY"], "Needs MARKET_API_KEY."]);
    // A model it can't run on makes nothing, and the review still stands for another try.
    await assert.rejects(e.call("bots.importMake", { id: r.id, picks: [0], agent: "@demo:x" }), /model of Claude Code, Codex, OpenCode, Antigravity CLI, Liner Code Cli or an API endpoint/);
    assert.equal(e.store.bots.length, n);
    const made = await e.call<ImportedBot[]>("bots.importMake", { id: r.id, picks: [0], agent, zone: "Asia/Jakarta" });
    assert.deepEqual(made.map((x) => x.name), ["Pilot 2"]);
    assert.match(made[0].check.join(" "), /2 routines are off[\s\S]*MARKET_API_KEY/);
    const b = e.store.bot(made[0].id);
    assert.deepEqual([b.job, b.limit, b.quick], ["Needs MARKET_API_KEY.", "shows", ["What's new?"]]);
    const routines = e.store.botRoutines.filter((x) => x.botId === b.id);
    assert.deepEqual(routines.map((x) => [x.on, x.nextAt, x.when.kind === "check" ? x.when.command[0] : x.when.kind === "daily" ? x.when.zone : ""]), [[false, undefined, "Asia/Jakarta"], [false, undefined, "gh"]]);
    assert.equal(e.store.thread(b.threadId).turns, 0);
    assert.equal(f.opened.length, 0);
    await assert.rejects(e.call("bots.importMake", { id: r.id, picks: [1], agent }), /too old/);
    assert.equal(e.store.bots.length, n + 1);
  } finally {
    f.restore();
  }
});

test("A key in an import's words is left out and said, never kept, and a job longer than a bot's comes whole as a skill", async () => {
  const f = fake();
  try {
    const e = boot();
    const long = `Lead the big jobs of this project from start to end.\n\n${"Work in small steps and say what you did. ".repeat(80)}\nToken: ${secret}\nThe end.`;
    assert.ok(long.length > BOT_JOB_MAX);
    const r = await read(e, "file", doc({}, { job: long, memory: ["Ships on Fridays.", `The api key is ${secret}`] }), "p.json");
    const b = r.bots[0];
    assert.ok(!JSON.stringify(r).includes(secret));
    assert.ok(b.job.length <= BOT_JOB_MAX);
    assert.match(b.job, /^Lead the big jobs[\s\S]*“How Pilot works”/);
    assert.match(b.skills[0].text, /The end\.$/);
    assert.deepEqual(b.memory, ["Ships on Fridays."]);
    assert.match(b.left.join(" "), /2 lines that hold a key/);
  } finally {
    f.restore();
  }
});

test("An archive with a .env, another archive, a link, a path that goes up, a password or a size that isn't so is refused whole", () => {
  const good = { path: "liner-bots.json", data: doc() };
  assert.equal(readZip(zip([good])).size, 1);
  assert.equal(readZip(zip([good, { path: "__MACOSX/._x", data: "x" }, { path: "a/.DS_Store", data: "x" }])).size, 1, "what a Mac adds is passed over");
  const no: [string, Entry[], RegExp][] = [
    [".env", [{ path: "hermes/.env", data: "K=1" }], /\.env file/],
    [".env.local", [{ path: ".env.local", data: "K=1" }], /\.env file/],
    ["another archive", [{ path: "more.zip", data: "x" }], /another archive/],
    ["another archive by its bytes", [{ path: "more.txt", data: zip([good]) }], /another archive/],
    ["a link", [{ path: "soul", data: "/etc/passwd", mode: 0o120777 }], /a link/],
    ["a device", [{ path: "dev", data: "", mode: 0o020666 }], /isn't a file/],
    ["up", [{ path: "../x", data: "x" }], /out of its own folder/],
    ["up inside", [{ path: "a/../../x", data: "x" }], /out of its own folder/],
    ["absolute", [{ path: "/etc/x", data: "x" }], /can't be used/],
    ["a backslash", [{ path: "..\\x", data: "x" }], /can't be used/],
    ["one name twice", [{ path: "A.md", data: "x" }, { path: "a.md", data: "y" }], /one name/],
    ["a password", [{ path: "a.md", data: "x", flags: 1 }], /password/],
    ["a size that isn't so", [{ path: "a.md", data: Buffer.alloc(100_000), size: 10 }], /isn't the size/],
    ["too many files", Array.from({ length: IMPORT_FILES_MAX + 1 }, (_, i) => ({ path: `f${i}.md`, data: "x" })), /more than 200 files/],
    ["too much", [{ path: "a.md", data: Buffer.alloc(IMPORT_BYTES_MAX + 1) }], /more than 20 MB/],
  ];
  for (const [what, extra, why] of no) assert.throws(() => readZip(zip([good, ...extra])), why, what);
  assert.throws(() => readZip(Buffer.from("PK not one")), /isn't a \.zip/);
  assert.throws(() => readZip(zip([good]).subarray(0, 60)), /cut off/);
});

test("A packed file brings the bots' files under their own names, and one that isn't there is said", async () => {
  const f = fake();
  try {
    const e = boot();
    const z = zip([{ path: "out/liner-bots.json", data: doc({ from: "grok" }, { files: ["guide.md", "gone.md"], notes: ["The routine “New email” starts on an email: set it up again."] }) }, { path: "out/files/1/guide.md", data: "Be kind." }]);
    const r = await read(e, "grok", z, "liner-bots-1.zip");
    assert.deepEqual(r.bots[0].files, [{ name: "guide.md", size: 8, look: "text" }]);
    assert.match(r.left.join(" "), /“gone\.md” of Pilot isn't in the file/);
    const [b] = await e.call<ImportedBot[]>("bots.importMake", { id: r.id, picks: [0], agent });
    // The file's own note is said as the file's, never among what Liner says to check.
    assert.match(b.said.join(" "), /New email/);
    assert.doesNotMatch(b.check.join(" "), /New email/);
    assert.deepEqual((await e.call<{ name: string }[]>("bots.files", { id: b.id })).map((x) => x.name), ["guide.md"]);
  } finally {
    f.restore();
  }
});

const HERMES = {
  "SOUL.md": "You are Scout. You read the news.",
  "config.yaml": "model: x",
  ".env": `MARKET_API_KEY=${secret}`,
  "memories/MEMORY.md": "Weeks start on Monday.\n§\nShips on Fridays.",
  "memories/USER.md": "Likes short answers.",
  "skills/.bundled_manifest": "arxiv:abc\n",
  "skills/research/arxiv/SKILL.md": "---\nname: arxiv\ndescription: Papers\n---\nBuilt in.",
  "skills/mine/digest/SKILL.md": "---\nname: digest\ndescription: \"When news comes in\"\n---\n1. Read it.\n2. Say it short.",
  "cron/jobs.json": JSON.stringify({ jobs: [{ name: "Morning", prompt: "Read the news.", schedule: { kind: "cron", expr: "30 7 * * 1-5" } }, { name: "On mail", prompt: "Look.", schedule: { kind: "event" } }] }),
  "profiles/ledger/SOUL.md": "You keep the books. Use MARKET_API_KEY.",
  "profiles/ledger/profile.yaml": "name: ledger\nui_meta:\n  hermes-bots:\n    title: Ledger\n",
  "profiles/empty/notes.txt": "not a bot",
};

test("Hermes' folder is read by name: its bots, their own skills, memories and times come, and its .env, its built-in skills and links don't", async () => {
  const f = fake();
  try {
    const e = boot();
    bare(e);
    const home = put(temp(), HERMES);
    const outside = put(temp(), { "SOUL.md": "Someone else's.", "MEMORY.md": "A secret of theirs." });
    symlinkSync(outside, join(home, "profiles", "linked"));
    mkdirSync(join(home, "profiles/ledger/memories"));
    symlinkSync(join(outside, "MEMORY.md"), join(home, "profiles/ledger/memories/MEMORY.md"));
    (e.env as NodeJS.ProcessEnv).HERMES_HOME = home;
    (e.env as NodeJS.ProcessEnv).CLAUDE_CONFIG_DIR = temp();
    assert.deepEqual(await e.call("bots.importFound", {}), { hermes: 2, claude: 0, openbot: false, openclaw: false });
    const r = await read(e, "hermes");
    assert.deepEqual(r.bots.map((b) => b.name), ["Hermes", "Ledger"]);
    const [scout, ledger] = r.bots;
    assert.equal(scout.job, "You are Scout. You read the news.");
    assert.deepEqual(scout.skills, [{ name: "digest", when: "When news comes in", text: "1. Read it.\n2. Say it short." }]);
    assert.deepEqual(scout.memory, ["Weeks start on Monday.", "Ships on Fridays.", "Likes short answers."]);
    assert.deepEqual(scout.routines, [{ title: "Morning", what: "Read the news.", when: { kind: "daily", at: "07:30", days: [1, 2, 3, 4, 5] } }]);
    assert.match(scout.left.join(" "), /“On mail” can't move/);
    assert.deepEqual([ledger.keys, ledger.memory], [["MARKET_API_KEY"], []]);
    assert.ok(!JSON.stringify(r).includes(secret) && !JSON.stringify(r).includes("theirs"));
    // The same folder packed comes in the same, and its .env is passed over there too, and said.
    const files = Object.entries(HERMES).map(([p, data]) => ({ path: `.hermes/${p}`, data }));
    const z = await read(e, "hermes", zip(files));
    assert.deepEqual(z.bots.map((b) => [b.job, b.skills, b.memory, b.routines]), [r.bots[0], { ...r.bots[1], memory: [] }].map((b) => [b.job, b.skills, b.memory, b.routines]));
    assert.match(z.left.join(" "), /Its \.env was passed over: keys stay in Hermes\./);
    assert.ok(!JSON.stringify(z).includes(secret));
    assert.doesNotMatch((await read(e, "hermes", zip(files.filter((x) => !x.path.endsWith(".env"))))).left.join(" "), /\.env/);
  } finally {
    f.restore();
  }
});

test("A .zip of a whole Hermes folder brings its bot in with its own skill and without the ones Hermes ships, and a link or a bad path anywhere in it still refuses it", async () => {
  const f = fake();
  try {
    const e = boot();
    const shipped = Array.from({ length: 300 }, (_, i) => `built-in-${i}`);
    const files: Entry[] = [
      { path: ".hermes/SOUL.md", data: "You are Scout." },
      { path: ".hermes/.env", data: `KEY=${secret}` },
      { path: ".hermes/config.yaml", data: `key: ${secret}` },
      { path: ".hermes/state.db", data: "SQLite" },
      { path: ".hermes/logs/old.tar.gz", data: "x" },
      { path: ".hermes/skills/.bundled_manifest", data: shipped.map((n) => `${n}:abc`).join("\n") },
      ...shipped.map((n, i) => ({ path: `.hermes/skills/part-${i % 9}/${n}/SKILL.md`, data: `---\nname: ${n}\ndescription: x\n---\nBuilt in.` })),
      { path: ".hermes/skills/mine/digest/SKILL.md", data: "---\nname: digest\ndescription: news\n---\nRead it." },
      { path: ".hermes/skills/mine/digest/scripts/run.sh", data: "echo" },
      { path: ".hermes/profiles/ledger/SOUL.md", data: "You keep the books." },
      { path: ".hermes/profiles/ledger/skills/.bundled_manifest", data: "arxiv:abc" },
      { path: ".hermes/profiles/ledger/skills/arxiv/SKILL.md", data: "---\nname: arxiv\n---\nBuilt in." },
      { path: ".hermes/profiles/ledger/skills/built-in-1/SKILL.md", data: "---\nname: built-in-1\ndescription: mine\n---\nIts own, though it has that name." },
    ];
    const r = await read(e, "hermes", zip(files));
    assert.deepEqual(r.bots.map((b) => [b.name, b.job, b.skills.map((s) => s.name)]), [["Hermes", "You are Scout.", ["digest"]], ["ledger", "You keep the books.", ["built-in-1"]]]);
    assert.match(r.bots[0].left.join(" "), /“digest” comes as its instructions only/);
    assert.ok(!JSON.stringify(r).includes(secret));
    for (const [extra, why] of [
      [{ path: ".hermes/logs/link", data: "/etc/passwd", mode: 0o120777 }, /link/],
      [{ path: ".hermes/logs/../../x", data: "x" }, /goes out of its own folder/],
      [{ path: ".hermes/soul.md", data: "x" }, /two files of one name/],
    ] as [Entry, RegExp][]) await assert.rejects(read(e, "hermes", zip([...files, extra])), why);
    // What is wanted of it is limited as before.
    await assert.rejects(read(e, "hermes", zip([files[0], ...Array.from({ length: 201 }, (_, i) => ({ path: `.hermes/skills/own-${i}/SKILL.md`, data: "x" }))])), /more than 200 files/);
    await assert.rejects(read(e, "hermes", zip([{ path: "notes/a.txt", data: "x" }])), /no Hermes bot in that file/);
  } finally {
    f.restore();
  }
});

test("Claude Code's agent files come with and without a head, one with only reading tools only reads, and a link isn't followed", async () => {
  const f = fake();
  try {
    const e = boot();
    bare(e);
    const mine = temp();
    const proj = await repo();
    put(mine, { "agents/code-reviewer.md": "---\nname: code-reviewer\ndescription: Reviews code\ntools: Read, Grep\ncolor: blue\n---\nYou review code.", "agents/plain.md": "Just words, no head.", "agents/README.md": "About these." });
    put(proj, { ".claude/agents/fixer.md": "---\nname: fixer\ntools: Read, Edit, mcp__linear__list\n---\nYou fix." });
    symlinkSync("/etc/hosts", join(mine, "agents/hosts.md"));
    await addProject(e, proj);
    (e.env as NodeJS.ProcessEnv).CLAUDE_CONFIG_DIR = mine;
    (e.env as NodeJS.ProcessEnv).HERMES_HOME = join(mine, "none");
    assert.deepEqual(await e.call("bots.importFound", {}), { hermes: 0, claude: 3, openbot: false, openclaw: false });
    const r = await read(e, "claude");
    assert.deepEqual(r.bots.map((b) => [b.name, b.job, b.limit]), [["Code reviewer", "You review code.", "reads"], ["Plain", "Just words, no head.", "shows"], ["Fixer", "You fix.", "shows"]]);
    assert.equal(r.bots[0].face.tint, "navy");
    assert.equal(new Set(r.bots.map((b) => b.face.tint)).size, 3);
    assert.equal(new Set(r.bots.map((b) => b.face.shape)).size, 3, "each has a shape of its own, one that came with a colour too");
    assert.ok(r.bots.every((b) => b.face.shape !== "round"), "and none is the main bot's circle");
    assert.match(r.bots[2].left.join(" "), /connections/);
    await assert.rejects(read(e, "hermes"), /no Hermes folder/);
  } finally {
    f.restore();
  }
});

test("A file's head is read as words: quotes, a text over lines and a list, and what isn't a head stays in the body", () => {
  const { head, body } = frontmatter("---\nname: 'a b'\ndescription: >\n  one\n  two\ntools:\n  - Read\n  - Grep\nx: !!js/function 'run()'\n---\n\nBody");
  assert.deepEqual([head.name, head.description, head.tools, body], ["a b", "one two", "Read, Grep", "Body"]);
  assert.deepEqual(frontmatter("Hello\n---\nname: x\n---"), { head: {}, body: "Hello\n---\nname: x\n---" });
  assert.equal(agentBot("x.md", "---\ndescription: Only this\n---\n")?.job, "Only this");
  assert.equal(agentBot("x.md", "  "), undefined);
});

test("A schedule comes only when a routine here can say the same, and a key is told by how programs name one", () => {
  const cron = (expr: string) => hermesWhen({ kind: "cron", expr });
  assert.deepEqual(cron("0 9 * * *"), { kind: "daily", at: "09:00" });
  assert.deepEqual(cron("5 18 * * sun,1-2"), { kind: "daily", at: "18:05", days: [0, 1, 2] });
  assert.deepEqual(cron("0 */6 * * *"), { kind: "every", minutes: 360 });
  assert.deepEqual(hermesWhen({ kind: "interval", minutes: 120 }), { kind: "every", minutes: 120 });
  for (const x of ["*/5 * * * *", "0 9,17 * * *", "0 9 1 * *", "0 25 * * *", "nope"]) assert.equal(cron(x), undefined, x);
  assert.equal(hermesWhen({ kind: "interval", minutes: 5 }), undefined);
  assert.deepEqual(keysNamed("Use GITHUB_TOKEN and MARKET_API_KEY, not THE_MONKEY or KEY."), ["GITHUB_TOKEN", "MARKET_API_KEY"]);
});
