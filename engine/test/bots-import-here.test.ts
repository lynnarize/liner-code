/*
  Import bots from every app on this computer at once (engine/src/bot-imports): OpenBot's and OpenClaw's bots, the last conversation of a
  bot, and the servers it connects to, which come for its own work alone and with no key in them; any part left out stays out. Every
  database and folder here is made by the test. Run with `node --test engine/test/bots-import-here.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { zstdCompressSync } from "node:zlib";
import type { AddonInfo, ConnectionManifest, ImportedBot, ImportMemory, ImportReview } from "../../contracts/src/index.ts";
import { addonKey } from "../../contracts/src/index.ts";
import { Addons } from "../src/addons.ts";
import { chatFits } from "../src/bot-imports/chat.ts";
import { wired } from "../src/bot-imports/connections.ts";
import { json5, yamlPart } from "../src/bot-imports/loose.ts";
import { openbotWhen } from "../src/bot-imports/openbot.ts";
import { openclawSaid, openclawWhen } from "../src/bot-imports/openclaw.ts";
import { botMemory } from "../src/bot-memory.ts";
import { addProject, boot, fake, makeBot, repo, until, type Engine } from "./bots-stand-in.ts";
import { zip } from "./bots-zip-maker.ts";
import { tmpdir } from "./temp.ts";

const temp = () => realpathSync(mkdtempSync(join(tmpdir(), "lc-import-here-")));
const put = (root: string, files: Record<string, string>) => {
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
  return root;
};
const agent = "@claude:claude-opus-5-5";
const secret = ["sk", "ant", "api03", "A".repeat(80)].join("-");
const day = (d: number, m = 0) => new Date(Date.UTC(2026, 11, d, 9, m)).toISOString();

/** A person's home with OpenBot in it, as OpenBot lays it out on this platform. */
function openbot(home: string) {
  const at = process.platform === "darwin" ? "Library/Application Support/OpenBot" : process.platform === "win32" ? "AppData/Roaming/OpenBot" : ".config/OpenBot";
  mkdirSync(join(home, at), { recursive: true });
  const db = new DatabaseSync(join(home, at, "openbot.db"));
  db.exec(`
    CREATE TABLE projection_agents (agent_id TEXT PRIMARY KEY, thread_id TEXT, model TEXT, updated_at TEXT, sort_order INTEGER, agent_json TEXT);
    CREATE TABLE projection_agent_memories (memory_id TEXT PRIMARY KEY, agent_id TEXT, text TEXT, origin TEXT, updated_at TEXT, archived_at TEXT);
    CREATE TABLE projection_agent_routines (routine_id TEXT PRIMARY KEY, agent_id TEXT, name TEXT, instruction TEXT, active INTEGER, timezone TEXT, created_at TEXT, check_script TEXT);
    CREATE TABLE projection_routine_triggers (trigger_id TEXT PRIMARY KEY, routine_id TEXT, schedule_json TEXT);
    CREATE TABLE projection_mcp_servers (name TEXT, transport TEXT, enabled INTEGER, command TEXT, args_json TEXT, env_json TEXT, env_passthrough_json TEXT, working_directory TEXT, url TEXT, headers_json TEXT, position INTEGER);
    CREATE TABLE projection_agent_threads (thread_id TEXT, agent_id TEXT, origin TEXT, title TEXT, updated_at TEXT, archived_at TEXT);
    CREATE TABLE projection_thread_messages (thread_id TEXT, message_id TEXT, author TEXT, item_type TEXT, created_at TEXT, ordinal INTEGER, message_json TEXT);
  `);
  const workspace = join(home, "OpenBot", "Agents", "agent-1");
  const add = (table: string, rows: unknown[][]) => rows.forEach((r) => db.prepare(`INSERT INTO ${table} VALUES (${r.map(() => "?").join(", ")})`).run(...(r as string[])));
  add("projection_agents", [
    ["agent-1", "t-main", "gpt", day(1), 0, JSON.stringify({ id: "agent-1", name: "Atlas", title: "Travel planner", description: "Plan trips and keep them cheap.", workspacePath: workspace })],
    ["agent-2", "t-two", "gpt", day(1), 1, JSON.stringify({ id: "agent-2", name: "Quill", title: "", description: "Write the newsletter." })],
  ]);
  add("projection_agent_memories", [
    ["m1", "agent-1", "Flies from Jakarta.", "automatic", day(5), null],
    ["m2", "agent-1", "Never books a red-eye.", "manual", day(1), null],
    ["m3", "agent-1", "Something it has put away.", "manual", day(2), day(3)],
    ["m4", "agent-1", `The key is ${secret}`, "manual", day(2), null],
  ]);
  add("projection_agent_routines", [
    ["r1", "agent-1", "Fares", "Look for cheap fares.", 1, "Asia/Jakarta", day(1), null],
    ["r2", "agent-1", "Rent", "Say the rent is due.", 1, "Asia/Jakarta", day(2), null],
    ["r3", "agent-1", "Watch", "Look at the page.", 1, "Asia/Jakarta", day(3), "curl example.com"],
  ]);
  add("projection_routine_triggers", [
    ["x1", "r1", JSON.stringify({ kind: "weekdays", time: "07:30" })],
    ["x2", "r2", JSON.stringify({ kind: "monthly", day: 1, time: "09:00" })],
    ["x3", "r3", JSON.stringify({ kind: "daily", time: "09:00" })],
  ]);
  add("projection_mcp_servers", [
    ["Linear", "http", 1, "", "[]", "[]", "[]", "", "https://mcp.linear.app/mcp", JSON.stringify([{ key: "Authorization", value: `Bearer ${secret}` }]), 0],
    ["Maps", "stdio", 1, "npx", JSON.stringify(["-y", "maps-mcp"]), JSON.stringify([{ key: "MAPS_API_KEY", value: "abc123def456" }, { key: "REGION", value: "id" }]), "[]", "", "", "[]", 1],
    ["Old", "stdio", 0, "npx", "[]", "[]", "[]", "", "", "[]", 2],
  ]);
  add("projection_agent_threads", [["t-side", "agent-1", "user", "Lisbon", day(8), null], ["t-shut", "agent-1", "user", "Archived", day(9), day(9)]]);
  const say = (thread: string, n: number, author: string, text: string, at: string, more: object = {}, type: string | null = null) => add("projection_thread_messages", [[thread, `${thread}-${n}`, author, type, at, n, JSON.stringify({ id: `${thread}-${n}`, author, text, ...more })]]);
  say("t-main", 1, "user", "Old question", day(2));
  say("t-main", 2, "assistant", "Old answer", day(2, 1));
  say("t-side", 1, "user", "Where should I stay in Lisbon?", day(7));
  say("t-side", 2, "assistant", "Looking it up", day(7, 1), {}, "commentary");
  say("t-side", 3, "assistant", "Alfama is close to the tram.", day(7, 2), {}, "agentMessage");
  say("t-side", 4, "user", "Check the fares again", day(7, 3), { source: "routine" });
  say("t-side", 5, "user", `My key is ${secret}`, day(7, 4));
  say("t-side", 6, "user", "And for four nights?", day(7, 5));
  say("t-side", 7, "assistant", "Then two in Alfama and two in Graça.", day(7, 6));
  say("t-shut", 1, "user", "Newer, but put away", day(9));
  db.close();
  put(workspace, {
    ".agents/skills/packing/SKILL.md": "---\nname: packing\ndescription: a trip is booked\n---\nMake a list.",
    ".claude/skills/packing/SKILL.md": "---\nname: packing\ndescription: a trip is booked\n---\nMake a list.",
    ".agents/skills/browser/SKILL.md": "---\nname: browser\n---\nOpenBot's own.",
    ".agents/skills/browser/.openbot-managed.json": "{}",
  });
  return home;
}

/** A home with OpenClaw in it: its newest layout, chats and jobs in SQLite. */
function openclaw(home: string) {
  put(home, {
    ".openclaw/openclaw.json": `{ // mine
      agents: { defaults: { workspace: "~/.openclaw/workspace" }, entries: { main: { identity: { name: "Molty" } }, desk: { name: 'Desk' } } },
      mcp: { servers: { docs: { url: "https://docs.example/mcp" }, off: { command: "x", enabled: false } } },
      channels: { telegram: { botToken: "${secret}" } },
    }`,
    ".openclaw/workspace/SOUL.md": "You are Molty. Be brief.",
    ".openclaw/workspace/AGENTS.md": "# Rules\n\nWrite notes to memory/.",
    ".openclaw/workspace/IDENTITY.md": "- **Name:** Clawd",
    ".openclaw/workspace/MEMORY.md": "# Long-term\n\n- The shop opens at nine.\n- **Bank:** ends in 12",
    ".openclaw/workspace/USER.md": "# USER.md\n\n- Always answer in English.\n- **Name:**",
    ".openclaw/workspace/memory/2026-12-01.md": "A day.",
    ".openclaw/workspace/skills/invoice/SKILL.md": "---\nname: invoice\ndescription: a bill is due\n---\nMake the PDF.",
    ".openclaw/workspace-desk/SOUL.md": "You sort the desk.",
    ".openclaw/credentials/oauth.json": secret,
  });
  mkdirSync(join(home, ".openclaw/state"), { recursive: true });
  const state = new DatabaseSync(join(home, ".openclaw/state/openclaw.sqlite"));
  state.exec("CREATE TABLE cron_jobs (store_key TEXT, job_id TEXT, owner_agent_id TEXT, name TEXT, agent_id TEXT, job_json TEXT, sort_order INTEGER)");
  const job = (id: string, agentId: string | null, j: object, n: number) => state.prepare("INSERT INTO cron_jobs VALUES ('s', ?, NULL, ?, ?, ?, ?)").run(id, id, agentId, JSON.stringify(j), n);
  job("Opening", null, { schedule: { kind: "cron", expr: "0 9 * * *", tz: "Asia/Jakarta" }, payload: { kind: "agentTurn", message: "Say the shop opens." } }, 0);
  job("Tidy", "desk", { schedule: { kind: "every", everyMs: 7_200_000 }, payload: { kind: "systemEvent", text: "Tidy up." } }, 1);
  job("Script", null, { schedule: { kind: "every", everyMs: 7_200_000 }, payload: { kind: "command", message: "rm" } }, 2);
  state.close();
  mkdirSync(join(home, ".openclaw/agents/main/agent"), { recursive: true });
  const db = new DatabaseSync(join(home, ".openclaw/agents/main/agent/openclaw-agent.sqlite"));
  db.exec("CREATE TABLE session_nodes (session_key TEXT, current_session_id TEXT); CREATE TABLE transcript_events (session_id TEXT, seq INTEGER, event_json TEXT, event_zstd BLOB); CREATE TABLE session_transcript_active_events (session_id TEXT, active_position INTEGER, event_seq INTEGER)");
  db.exec("INSERT INTO session_nodes VALUES ('agent:main:main', 's1'), ('agent:main:telegram:group:9', 's2')");
  const event = (session: string, seq: number, role: string, text: string, zstd = false) => {
    const e = JSON.stringify({ type: "message", id: `e${seq}`, timestamp: day(3, seq), message: { role, content: [{ type: "thinking", thinking: "hm" }, { type: "text", text }] } });
    db.prepare("INSERT INTO transcript_events VALUES (?, ?, ?, ?)").run(session, seq, zstd ? null : e, zstd ? zstdCompressSync(Buffer.from(e)) : null);
  };
  event("s1", 1, "user", "[WhatsApp +1555 Mon 2026-01-05 16:26:34 PST] What do we sell?");
  event("s1", 2, "assistant", "Taken back");
  event("s1", 3, "assistant", "Bread.", true);
  event("s1", 4, "user", "System: [2026-01-12 12:19:17 PST] Model switched.");
  event("s1", 5, "assistant", "HEARTBEAT_OK");
  event("s2", 1, "user", "A group's words");
  [1, 3, 4, 5].forEach((seq, i) => db.prepare("INSERT INTO session_transcript_active_events VALUES ('s1', ?, ?)").run(i, seq));
  db.close();
  return home;
}

/** A Hermes folder with one bot, a server in its settings and a session in its database. */
function hermes(home: string) {
  put(home, { ".hermes/SOUL.md": "You are Scout.", ".hermes/config.yaml": `model:\n  default: x\nmcp_servers:\n  notion:\n    url: https://mcp.notion.example/mcp\n    headers:\n      Authorization: Bearer \${NOTION_KEY}\n  files:\n    command: npx\n    args:\n    - -y\n    - files-mcp\nother: 1\n` });
  const db = new DatabaseSync(join(home, ".hermes/state.db"));
  db.exec("CREATE TABLE sessions (id TEXT, source TEXT, model TEXT, title TEXT, started_at REAL); CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT, tool_calls TEXT, timestamp REAL)");
  db.exec("INSERT INTO sessions VALUES ('old', 'cli', 'x', 'Old', 1000), ('new', 'cli', 'x', 'News today', 2000), ('tg', 'telegram', 'x', 'Chat', 3000)");
  const say = db.prepare("INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)");
  for (const [s, r, c, t] of [["old", "user", "Before", 1000], ["new", "user", "What is new?", 2000], ["new", "assistant", "Rain.", 2001], ["tg", "user", "From a phone", 3000]] as const) say.run(s, r, c, t);
  db.close();
  return home;
}

function rig(...make: ((home: string) => string)[]) {
  const e = boot();
  const home = temp();
  for (const f of make) f(home);
  Object.assign(e.env, { HOME: home, HERMES_HOME: join(home, ".hermes"), CLAUDE_CONFIG_DIR: join(home, ".claude"), ...(process.platform === "win32" ? { APPDATA: join(home, "AppData/Roaming") } : {}) });
  e.runtime.addons = new Addons(e.home);
  return { e, home };
}
const read = (e: Engine, from: string) => e.call<ImportReview>("bots.importRead", { from });
const addons = (e: Engine) => e.runtime.addons!.list() as AddonInfo[];

test("Every bot of every app on this computer is in one review, each said to be of its app, and no key of theirs is in it", async () => {
  const f = fake();
  try {
    const { e, home } = rig(openbot, openclaw, hermes, (h) => put(h, { ".claude/agents/reviewer.md": "---\nname: reviewer\n---\nReview it." }));
    assert.deepEqual(await e.call("bots.importFound", {}), { hermes: 1, claude: 1, openbot: true, openclaw: true });
    const before = readdirSync(home, { recursive: true }).sort();
    const r = await read(e, "here");
    assert.deepEqual(r.bots.map((b) => [b.app, b.name]), [["openbot", "Atlas"], ["openbot", "Quill"], ["hermes", "Hermes"], ["openclaw", "Molty"], ["openclaw", "Desk"], ["claude", "Reviewer"]]);
    assert.ok(!JSON.stringify(r).includes(secret) && !JSON.stringify(r).includes("abc123def456"));
    // Reading leaves nothing beside another app's database.
    assert.deepEqual(readdirSync(home, { recursive: true }).sort(), before);
    assert.equal(e.store.bots.length, 0);
  } finally {
    f.restore();
  }
});

test("An app that can't be read is said, and the others' bots still come", async () => {
  const f = fake();
  try {
    const { e, home } = rig(openbot, hermes);
    const at = readdirSync(home, { recursive: true }).map(String).find((p) => p.endsWith("openbot.db"))!;
    writeFileSync(join(home, at), "not a database at all, though it has the name of one");
    const r = await read(e, "here");
    assert.deepEqual(r.bots.map((b) => b.name), ["Hermes"]);
    assert.match(r.left.join(" "), /OpenBot: OpenBot's bots can't be read right now/);
    await assert.rejects(read(e, "openbot"), /can't be read right now/);
    await assert.rejects(read(rig().e, "here"), /There are no bots in OpenBot, Hermes, OpenClaw or Claude Code/);
  } finally {
    f.restore();
  }
});

test("An OpenBot bot comes with its job, its own memories first, its own skills, the times that can move, its servers and its newest conversation", async () => {
  const f = fake();
  try {
    const { e } = rig(openbot);
    const [b, quill] = (await read(e, "openbot")).bots;
    assert.equal(b.job, "Travel planner\n\nPlan trips and keep them cheap.");
    assert.deepEqual(b.memory, ["Never books a red-eye.", "Flies from Jakarta."]);
    assert.deepEqual(b.skills, [{ name: "packing", when: "a trip is booked", text: "Make a list." }]);
    assert.deepEqual(b.routines, [{ title: "Fares", what: "Look for cheap fares.", when: { kind: "daily", at: "07:30", days: [1, 2, 3, 4, 5], zone: "Asia/Jakarta" } }]);
    assert.match(b.left.join(" "), /“Rent” can't move: it doesn't run at a time/);
    assert.match(b.left.join(" "), /“Watch” can't move: it runs a script there/);
    assert.deepEqual(b.connections, [
      { name: "Linear", kind: "http", reaches: "https://mcp.linear.app/mcp", keys: ["LINEAR_TOKEN"] },
      { name: "Maps", kind: "stdio", reaches: "npx -y maps-mcp", keys: ["MAPS_API_KEY"] },
    ]);
    // Neither a step told as it went, nor a routine's words, nor the one with a key in it.
    assert.deepEqual([b.chat!.title, b.chat!.last.map((l) => `${l.who}: ${l.text}`)], ["Lisbon", ["you: Where should I stay in Lisbon?", "bot: Alfama is close to the tram.", "you: And for four nights?", "bot: Then two in Alfama and two in Graça."]]);
    assert.match(b.left.join(" "), /1 message of its chat that held a key or a password was left out/);
    assert.deepEqual([quill.job, quill.chat, quill.connections?.length], ["Write the newsletter.", undefined, 2]);
  } finally {
    f.restore();
  }
});

test("OpenBot's bots come though their skills are more files than an import reads, and the ones left are said", async () => {
  const { e } = rig(openbot, (h) => {
    put(join(h, "OpenBot", "Agents", "agent-1"), Object.fromEntries(Array.from({ length: 210 }, (_, i) => [`.agents/skills/s${String(i).padStart(3, "0")}/SKILL.md`, `---\nname: s${i}\n---\nDo ${i}.`])));
    return h;
  });
  const r = await read(e, "openbot");
  assert.deepEqual(r.bots.map((b) => b.name), ["Atlas", "Quill"]);
  assert.match(r.bots[0].left.join(" "), /Some of its skills stayed behind/);
  assert.equal(r.bots[0].chat!.messages > 0, true);
});

test("An OpenClaw agent comes from its workspace, its jobs and its main conversation, as the person wrote it, and a group's stays", async () => {
  const f = fake();
  try {
    const { e } = rig(openclaw);
    const r = await read(e, "openclaw");
    const [molty, desk] = r.bots;
    assert.deepEqual([molty.name, molty.job], ["Molty", "You are Molty. Be brief."]);
    assert.deepEqual(molty.memory, ["The shop opens at nine.", "Bank: ends in 12", "About the person: Always answer in English."]);
    assert.deepEqual(molty.skills.map((s) => s.name), ["How it worked in OpenClaw", "invoice"]);
    assert.deepEqual(molty.routines, [{ title: "Opening", what: "Say the shop opens.", when: { kind: "daily", at: "09:00", zone: "Asia/Jakarta" } }]);
    assert.deepEqual(molty.chat!.last, [{ who: "you", text: "What do we sell?" }, { who: "bot", text: "Bread." }]);
    assert.deepEqual(molty.connections, [{ name: "docs", kind: "http", reaches: "https://docs.example/mcp", keys: [] }]);
    assert.match(molty.left.join(" "), /“Script” can't move: it runs a script there[\s\S]*daily notes stay in OpenClaw/);
    assert.deepEqual([desk.name, desk.routines.map((x) => x.when), desk.chat], ["Desk", [{ kind: "every", minutes: 120 }], undefined]);
    // An older OpenClaw keeps both in files.
    const old = rig((h) => put(h, {
      ".openclaw/workspace/SOUL.md": "Old one.",
      ".openclaw/cron/jobs.json": JSON.stringify({ version: 1, jobs: [{ name: "Hi", schedule: { kind: "every", everyMs: 3_600_000 }, payload: { kind: "agentTurn", message: "Say hi." } }] }),
      ".openclaw/agents/main/sessions/sessions.json": JSON.stringify({ ...Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [`agent:main:telegram:group:${i}`, { sessionId: `g${i}`, note: "x".repeat(100) }])), "agent:main:main": { sessionId: "abc-1" } }),
      ".openclaw/agents/main/sessions/abc-1.jsonl": [{ type: "session", id: "abc-1" }, { type: "message", timestamp: day(1), message: { role: "user", content: "Hello" } }, { type: "message", timestamp: day(1, 1), message: { role: "assistant", content: [{ type: "text", text: "Hi." }] } }].map((x) => JSON.stringify(x)).join("\n"),
    }));
    const [b] = (await read(old.e, "openclaw")).bots;
    assert.deepEqual([b.name, b.routines.length, b.chat!.messages], ["OpenClaw", 1, 2]);
  } finally {
    f.restore();
  }
});

test("A bot goes on from its last conversation in the other app: its chat shows it, and its first turn here is told it", async () => {
  const f = fake();
  try {
    const { e } = rig(hermes);
    const r = await read(e, "hermes");
    assert.deepEqual([r.bots[0].chat!.title, r.bots[0].chat!.messages], ["News today", 2]);
    const [made] = await e.call<ImportedBot[]>("bots.importMake", { id: r.id, picks: [0], agent });
    const chat = e.store.bot(made.id).threadId;
    assert.deepEqual(e.store.timeline(chat).map((x) => [x.kind, x.turn, "text" in x ? x.text : ""]), [["notice", 1, "This conversation came from Hermes. It goes on here from its last message."], ["user", 1, "What is new?"], ["turn", 1, ""], ["text", 1, "Rain."]]);
    assert.equal(f.opened.length, 0, "importing spends no turn");
    await e.call("thread.send", { id: chat, text: "And tomorrow?" });
    await until(() => f.texts.length > 0 && !e.runtime.isRunning(chat), "the bot's answer");
    assert.match(f.texts[0].text, /What is new\?[\s\S]*Rain\.[\s\S]*And tomorrow\?/);
    assert.equal(e.store.thread(chat).turns, 2);
  } finally {
    f.restore();
  }
});

test("Each part left out of a bot stays out, and what didn't fit in its job comes all the same", async () => {
  const f = fake();
  try {
    const { e, home } = rig(hermes);
    put(home, { ".hermes/SOUL.md": `Lead the big jobs of this project from start to end.\n\n${"Work in small steps and say what you did. ".repeat(80)}`, ".hermes/skills/mine/digest/SKILL.md": "---\nname: digest\ndescription: news\n---\nNeeds NEWS_API_KEY.", ".hermes/memories/MEMORY.md": "Ships on Fridays.", ".hermes/cron/jobs.json": JSON.stringify([{ name: "Morning", prompt: "Read.", schedule: { kind: "cron", expr: "0 7 * * *" } }]) });
    const r = await read(e, "here");
    assert.deepEqual([r.bots[0].ofJob, r.bots[0].skills.length], [1, 2]);
    const [made] = await e.call<ImportedBot[]>("bots.importMake", { id: r.id, picks: [0], agent, without: { 0: ["skills", "memory", "routines", "files", "chat", "connections"] } });
    const b = e.store.bot(made.id);
    assert.deepEqual((await e.call<{ name: string }[]>("bots.skills", { id: b.id })).map((s) => s.name), ["How Hermes works"]);
    assert.deepEqual([botMemory(e.home, b.id).lines.length, e.store.botRoutines.length, e.store.timeline(b.threadId).length, e.store.thread(b.threadId).turns, addons(e).length], [0, 0, 0, 0, 0]);
    assert.doesNotMatch(made.check.join(" "), /NEWS_API_KEY|routine is off/);
  } finally {
    f.restore();
  }
});

test("A server a bot connected to is for its own work alone: no other session and no other bot gets it, and it goes with the bot", async () => {
  const f = fake((_t, sink) => sink.text("Done."));
  try {
    const { e } = rig(openbot);
    const p = await addProject(e, await repo());
    const other = await makeBot(e, { name: "Other" });
    const r = await read(e, "openbot");
    const made = await e.call<ImportedBot[]>("bots.importMake", { id: r.id, picks: [0, 1], agent, without: { 1: ["connections"] } });
    const [atlas, quill] = made.map((m) => e.store.bot(m.id));
    assert.deepEqual(addons(e).map((a) => [a.id, a.bots, a.by.from]), [["linear", [atlas.id], "OpenBot"], ["maps", [atlas.id], "OpenBot"]]);
    assert.match(made[0].check.join(" "), /“Linear” needs LINEAR_TOKEN: type it in Settings › MCP and add-ons/);
    assert.ok(made[0].todo.keys >= 1, "the keys to type in are counted for its short line");
    const names = (o: object) => {
      const t = e.store.thread(atlas.threadId);
      return (e.runtime as unknown as { connectionsOf(t: object): { name: string }[] }).connectionsOf({ ...t, id: "th_x", bot: undefined, projectId: p.id, ...o }).map((c) => c.name);
    };
    const work = (botId: string) => ({ work: { botId, taskId: "x" } });
    assert.deepEqual([names({}), names(work(atlas.id)), names(work(quill.id)), names(work(other.id))], [[], ["linear", "maps"], [], []]);
    // Only the value the person typed is ever sent, in the place the key had.
    e.runtime.keys.set(addonKey("linear", "LINEAR_TOKEN"), "typed");
    assert.deepEqual(e.runtime.addons!.connections(p.id, e.runtime.keys, atlas.id)[0].http, { url: "https://mcp.linear.app/mcp", headers: { Authorization: "Bearer typed" } });
    // A second bot of the same app shares it, and it goes once the last of them has.
    const again = await read(e, "openbot");
    assert.deepEqual(again.bots[1].connections!.map((c) => c.have), ["Linear", "Maps"]);
    const [quill2] = await e.call<ImportedBot[]>("bots.importMake", { id: again.id, picks: [1], agent });
    assert.deepEqual(addons(e).map((a) => a.bots), [[atlas.id, quill2.id], [atlas.id, quill2.id]]);
    await e.call("bots.remove", { id: atlas.id });
    assert.deepEqual(addons(e).map((a) => [a.bots, a.enabled]), [[[quill2.id], true], [[quill2.id], true]]);
    await e.call("bots.remove", { id: quill2.id });
    assert.ok(addons(e).every((a) => a.removed && !a.enabled));
  } finally {
    f.restore();
  }
});

test("A connection the person adds by hand is for every session, also where a bot had brought it for its own work", async () => {
  const { e } = rig(openbot);
  const r = await read(e, "openbot");
  await e.call("bots.importMake", { id: r.id, picks: [0], agent });
  const { manifest } = await e.call<{ manifest: string }>("addons.read", { id: "maps" });
  assert.equal(addons(e).find((a) => a.id === "maps")!.bots?.length, 1);
  await e.call("addons.add", { manifest });
  assert.equal(addons(e).find((a) => a.id === "maps")!.bots, undefined);
});

test("A connection the person has already is used as it is, and an add-on of the same name that is another one is never written over", () => {
  const a = new Addons(temp());
  const m = (url: string): ConnectionManifest => ({ apiVersion: 1, id: "docs", kind: "connection", name: "docs", server: { http: { url } } });
  const by = { agent: "You", at: 1 };
  a.install(m("https://docs.example/mcp"), { by });
  assert.equal(a.giveBot(m("https://docs.example/mcp"), "bot_1", by), "docs");
  assert.equal(a.get("docs")!.bots, undefined, "it stays for every session");
  assert.equal(a.giveBot(m("https://other.example/mcp"), "bot_1", by), "docs-2");
  assert.deepEqual([a.get("docs")!.reaches, a.get("docs-2")!.bots], ["https://docs.example/mcp", ["bot_1"]]);
  // A new version of one that is a bot's is no wider, until the person says so.
  a.install({ ...m("https://other.example/v2"), id: "docs-2" }, { by });
  assert.deepEqual(a.get("docs-2")!.bots, ["bot_1"]);
  a.update("docs-2", { bots: null });
  assert.equal(a.get("docs-2")!.bots, undefined);
});

test("A server with a key in its command or its address stays behind, and a value that may be a key is asked for by its name", () => {
  const why = (r: Parameters<typeof wired>[0]) => ((w) => ("why" in w ? w.why : JSON.stringify(w.wire.manifest)))(wired(r));
  assert.match(why({ name: "a", command: "npx", args: ["x", "--api-key", "hunter2hunter2"] }), /a key or a password is written in its command/);
  assert.match(why({ name: "a", url: `https://x.example/mcp?token=${secret}` }), /a key or a password is written/);
  assert.match(why({ name: "a", url: "http://x.example/mcp" }), /can't run it as it is written/);
  assert.match(why({ name: "a", url: "https://x.example/sse", other: true }), /SSE/);
  const m = JSON.parse(why({ name: "Liner thing", command: "uvx", args: ["pg"], env: { DATABASE_URL: "postgres://me:hunter2@db/x", MODE: "read", GH: "${env:GITHUB_TOKEN}" }, passes: ["HOME_KEY"] })) as ConnectionManifest;
  assert.equal(m.id, "mcp-liner-thing");
  assert.deepEqual("stdio" in m.server && m.server.stdio.env, { DATABASE_URL: "${DATABASE_URL}", MODE: "read", GH: "${GITHUB_TOKEN}", HOME_KEY: "${HOME_KEY}" });
  assert.deepEqual(m.secrets!.map((s) => [s.name, s.optional ?? false]), [["DATABASE_URL", false], ["GITHUB_TOKEN", false], ["HOME_KEY", true]]);
});

test("A server that runs a file from a folder of its own stays behind, so a repository's file of that name is never run in its place", () => {
  const stays = (r: Omit<Parameters<typeof wired>[0], "name">) => {
    const w = wired({ name: "a", ...r });
    if (!("why" in w)) return false;
    assert.match(w.why, /runs a file from a folder of its own/);
    return true;
  };
  for (const r of [
    { command: "node", args: ["server.js"] },
    { command: "node", args: ["server.js"], folder: "/home/me/mcp" },
    { command: "node", args: ["."], folder: "/home/me/mcp" },
    { command: "node", args: ["dist/index"], folder: "/home/me/mcp" },
    { command: "./run.sh" },
    { command: "bin/run" },
    { command: "tools\\run.exe" },
    { command: "/usr/bin/python3", args: ["-u", "server.py"] },
    { command: "uv", args: ["run", "server.py"] },
    { command: "npm", args: ["start"], folder: "/home/me/mcp" },
    { command: "python", args: ["-m", "server"], folder: "/home/me/mcp" },
    { command: "npx", args: ["tsx", "../server.ts"] },
  ]) assert.equal(stays(r), true, JSON.stringify(r));
  for (const r of [
    { command: "npx", args: ["-y", "@scope/mcp.js"] },
    { command: "npx", args: ["-y", "maps-mcp"], folder: "/home/me" },
    { command: "node", args: ["/home/me/mcp/server.js"], folder: "/home/me/mcp" },
    { command: "node", args: ["C:\\mcp\\server.js"] },
    { command: "uvx", args: ["pg"] },
    { command: "npx", args: ["mcp-remote", "https://x.example/app.js"] },
    { command: "/opt/mcp/run" },
  ]) assert.equal(stays(r), false, JSON.stringify(r));
});

test("A schedule comes as the same time here or not at all", () => {
  const all = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  assert.deepEqual(
    [{ kind: "hourly", minute: 5 }, { kind: "weekly", weekday: 0, time: "08:00" }, { kind: "interval", amount: 1, unit: "days" }, { kind: "interval", amount: 5, unit: "minutes" }, { kind: "custom", expression: "15 6 * * 1" }, { kind: "monthly", day: 1, time: "08:00" }, { kind: "once", date: "2027-01-01", time: "08:00" }, { kind: "advanced", months: all, days: { kind: "days-of-week", days: [6, 0] }, time: { kind: "at-time", time: "10:00" } }, { kind: "advanced", months: [1], days: { kind: "every-day" }, time: { kind: "at-time", time: "10:00" } }, { kind: "daily", time: "25:00" }].map((s) => openbotWhen(s)),
    [{ kind: "every", minutes: 60 }, { kind: "daily", at: "08:00", days: [0] }, { kind: "every", minutes: 1440 }, undefined, { kind: "daily", at: "06:15", days: [1] }, undefined, undefined, { kind: "daily", at: "10:00", days: [0, 6] }, undefined, undefined],
  );
  assert.deepEqual([{ kind: "cron", expr: "0 30 7 * * 1-5" }, { kind: "at", at: "2027-01-01" }, { kind: "every", everyMs: 60_000 }].map(openclawWhen), [{ kind: "daily", at: "07:30", days: [1, 2, 3, 4, 5] }, undefined, undefined]);
});

test("A long chat keeps its newest messages, and says how many stayed behind", () => {
  const c = chatFits({ title: "", lines: Array.from({ length: 1200 }, (_, i) => ({ who: i % 2 ? ("bot" as const) : ("you" as const), text: `Line ${i}`, at: i })) })!;
  assert.deepEqual([c.lines.length, c.lines[0].text, c.lines.at(-1)!.text, c.shown.last.length], [1000, "Line 200", "Line 1199", 6]);
  assert.match(c.left[0], /200 oldest messages stayed behind/);
  assert.equal(openclawSaid("you", "[1] is the first note"), "[1] is the first note");
});

test("Settings files are read as plain values, and anything in them this reader doesn't know is refused rather than guessed", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(json5("{ /* a */ a: 1, 'b': [true, null, 'x\\'y',], c: { \"d\": -2.5 }, }"))), { a: 1, b: [true, null, "x'y"], c: { d: -2.5 } });
  for (const bad of ["{ a: 1", "{ a: b }", "[1 2]", "{} x", "[".repeat(100)]) assert.throws(() => json5(bad), Error, bad);
  const yaml = (t: string) => JSON.parse(JSON.stringify(yamlPart(t, "s") ?? null)) as unknown;
  assert.deepEqual(yaml("a: 1\ns:\n  x:\n    command: npx # run\n    args: [-y, \"@a/b\"]\n    env: {}\n    note: a long one\n      that goes on\n  'y z':\n    args:\n    - --port\n    - '8080'\n    list:\n      - k: 1\n        l: https://x.example:8080/a#b\nb: 2\n"), { x: { command: "npx", args: ["-y", "@a/b"], env: {}, note: "a long one that goes on" }, "y z": { args: ["--port", "8080"], list: [{ k: "1", l: "https://x.example:8080/a#b" }] } });
  assert.equal(yaml("a: 1\n"), null);
  for (const bad of ["s:\n  a: &x 1\n", "s:\n  a: |\n    text\n", "s:\n  a: !!python/object x\n", "s:\n  a: *x\n"]) assert.throws(() => yaml(bad), Error, bad);
});

test("What ChatGPT or Claude remembers is shown as lines first, then given to the bot the person picked, once each", async () => {
  const f = fake();
  try {
    const { e } = rig();
    const b = await makeBot(e);
    const m = await e.call<ImportMemory>("bots.importMemory", { text: `Here is what I remember:\n\n## About you\n- **Name:** Sam\n- [2026-01-05] - Lives in Bandung.\n2. Has a cat.\n- The key is ${secret}` });
    assert.deepEqual(m.lines, ["Name: Sam", "Lives in Bandung.", "Has a cat."]);
    assert.match(m.left.join(" "), /1 line that held a key/);
    assert.equal(botMemory(e.home, b.id).lines.length, 0);
    const z = await e.call<ImportMemory>("bots.importMemory", { name: "memory.zip", data: zip([{ path: "memory/profile.md", data: "---\nname: x\n---\n# Me\n- Drinks tea." }, { path: "memory/x.json", data: "{}" }]).toString("base64") });
    assert.deepEqual(z.lines, ["Drinks tea."]);
    await assert.rejects(e.call("bots.importMemory", { text: "\n" }), /no memories in that/);
    assert.deepEqual(await e.call("bots.addMemory", { id: b.id, lines: ["Has a cat.", "Has a cat.", "Drinks tea."], from: "ChatGPT" }), { added: 2, full: 0 });
    assert.deepEqual(botMemory(e.home, b.id).lines.map((l) => [l.text, l.from]), [["Has a cat.", "ChatGPT"], ["Drinks tea.", "ChatGPT"]]);
    await assert.rejects(e.call("bots.addMemory", { id: b.id, lines: ["x"], from: "Elsewhere" }), /can't be brought in from there/);
  } finally {
    f.restore();
  }
});
