/*
  Tools a bot installs when the person asks it to (engine/src/bot-installs.ts): what its card shows, who gets the tool, what runs and when,
  and what the bot hears of it. npm is faked twice over: the registry by the answers given here, and npx and npm by small scripts.
  Run with `node --test engine/test/bots-installs.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AddonInfo, Bot, Item } from "../../contracts/src/index.ts";
import { addonFor, addonKey, ALL_BOTS } from "../../contracts/src/index.ts";
import { Addons } from "../src/addons.ts";
import type { McpResult } from "../src/agent-tools.ts";
import { lookNpm, lookPypi } from "../src/package-look.ts";
import { logoOf, whoWords } from "../../ui/src/app/bots/tools/tool-words.ts";
import { boot, fake, makeBot, until, type Engine } from "./bots-stand-in.ts";

type Offer = Extract<Item, { kind: "tooloffer" }>;
const said = (r: McpResult) => r.content.map((c) => (c.type === "text" ? c.text : "")).join("\n");
const offers = (e: Engine, b: Bot) => e.store.timeline(b.threadId).filter((x): x is Offer => x.kind === "tooloffer");

/** The registry: a package's latest version as npm gives it, by its name. */
const PACKAGES: Record<string, Record<string, unknown>> = {
  "@playwright/mcp": { version: "0.0.88", bin: { "playwright-mcp": "cli.js" } },
  "@sentry/mcp-server": { version: "1.2.0", bin: { "sentry-mcp": "dist/index.js" } },
  vercel: { version: "54.1.0", bin: { vercel: "x.js" }, dependencies: { "@modelcontextprotocol/sdk": "1.0.0" }, description: "The command-line interface for Vercel" },
  lodash: { version: "4.17.21" },
};
const registry = (asked: string[] = []) =>
  (async (at: string | URL | Request) => {
    const url = String(at);
    asked.push(url);
    const name = decodeURIComponent(/registry\.npmjs\.org\/([^/]+)\//.exec(url)?.[1] ?? "");
    const d = PACKAGES[name];
    return d ? Response.json(d) : new Response("{}", { status: 404 });
  }) as typeof fetch;

/** An MCP server of two tools, and an npm, as programs on the PATH. Each writes down what it was started with; `broken`: the server ends at once, saying its key. */
function programs(e: Engine, o: { broken?: boolean; npm?: string } = {}) {
  const dir = join(e.home, "programs");
  const log = join(e.home, "ran.txt");
  mkdirSync(dir, { recursive: true });
  const put = (name: string, body: string) => (writeFileSync(join(dir, name), `#!${process.execPath}\n${body}`), chmodSync(join(dir, name), 0o755));
  const note = `require("node:fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify([process.argv.slice(2), process.env.SENTRY_ACCESS_TOKEN ?? null]) + "\\n");\n`;
  put("npx", note + (o.broken ? `console.error("Error: bad token " + process.env.SENTRY_ACCESS_TOKEN); process.exit(1);` : `
let b = "";
process.stdin.on("data", (d) => {
  b += d;
  for (let i; (i = b.indexOf("\\n")) >= 0; b = b.slice(i + 1)) {
    const m = JSON.parse(b.slice(0, i));
    if (m.id === 1) console.log(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { capabilities: {} } }));
    if (m.id === 2) console.log(JSON.stringify({ jsonrpc: "2.0", id: 2, result: { tools: [{ name: "open" }, { name: "click" }] } }));
  }
});`));
  put("npm", note + (o.npm ?? "process.exit(0);"));
  e.env.PATH = `${dir}:/usr/bin:/bin`;
  return () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as [string[], string | null]) : []);
}

/** An engine with add-ons and that registry, and a bot. */
async function ready(o: Parameters<typeof programs>[1] = {}) {
  const e = boot();
  e.runtime.addons = new Addons(e.home);
  const asked: string[] = [];
  e.bots.installs.fetch = registry(asked);
  const ran = programs(e, o);
  return { e, asked, ran, b: await makeBot(e), list: () => e.runtime.addons!.list() };
}
/** What the bot is told by its tool, called in a turn the person's own words began. */
async function ask(f: ReturnType<typeof fake>, e: Engine, b: Bot, args: Record<string, unknown>, words = "Can you install it?") {
  const was = f.work;
  let r: McpResult | undefined;
  f.work = async (_t, sink) => {
    r = await e.bots.call(b.threadId, "bot_install", args);
    sink.text("Asked.");
    f.work = was;
  };
  await e.call("thread.send", { id: b.threadId, text: words });
  await until(() => r !== undefined && !e.runtime.isRunning(b.threadId), "the bot asked");
  return r!;
}
const press = (e: Engine, b: Bot, it: Offer, p: { yes?: boolean; who?: "one" | "all" } = {}) => e.call("bots.answerTool", { threadId: b.threadId, item: it.id, yes: true, ...p });
const settled = (e: Engine, b: Bot, i = -1) => until(() => !["asking", "adding"].includes(offers(e, b).at(i)!.state), "the install ended");
const playwright = { package: "@playwright/mcp", name: "Playwright", does: "Opens and clicks web pages" };

test("An MCP server the person asks for is a card with its exact command and version, and nothing runs or is added before they press", async () => {
  const f = fake();
  try {
    const { e, b, asked, ran, list } = await ready();
    const r = await ask(f, e, b, playwright);
    assert.equal(r.isError, undefined, said(r));
    const [o] = offers(e, b);
    assert.equal(o.state, "asking");
    assert.equal(o.draft.line, "npx -y @playwright/mcp@0.0.88");
    assert.equal(o.draft.does, "Opens and clicks web pages");
    assert.deepEqual(asked, ["https://registry.npmjs.org/@playwright%2fmcp/latest"]);
    assert.deepEqual(ran(), []);
    assert.deepEqual(list(), []);
    assert.equal(e.store.bot(b.id).toolAsk, "Playwright", "its row says what it asks");
  } finally {
    f.restore();
  }
});

test("Just this bot gives the tool to that bot's work alone, and the bot is told in a turn of its own so it can go on", async () => {
  const f = fake();
  try {
    const { e, b, ran, list } = await ready();
    const other = await makeBot(e, { name: "Other" });
    await ask(f, e, b, playwright);
    await press(e, b, offers(e, b)[0], { who: "one" });
    await settled(e, b);
    const [o] = offers(e, b);
    assert.deepEqual([o.state, o.who, o.tools], ["added", "one", 2]);
    assert.deepEqual(ran(), [[["-y", "@playwright/mcp@0.0.88"], null]], "started once, as its sessions will start it");
    const [a] = list();
    assert.deepEqual([a.id, a.name, a.bots, a.enabled], ["playwright", "Playwright", [b.id], true]);
    assert.deepEqual([addonFor(a, b.id), addonFor(a, other.id), addonFor(a)], [true, false, false]);
    assert.equal(e.store.bot(b.id).toolAsk, undefined);
    await until(() => f.texts.some((t) => /The person added Playwright for you alone: it gives 2 tools/.test(t.text)), "the bot was told");
    await until(() => !e.runtime.isRunning(b.threadId), "its turn ended");
    const n = f.texts.length;
    await e.call("thread.send", { id: b.threadId, text: "Thanks" });
    await until(() => f.texts.length > n, "the next turn");
    assert.doesNotMatch(f.texts.at(-1)!.text, /The person added Playwright/, "and told once");
    await assert.rejects(press(e, b, o), /answered already/);
  } finally {
    f.restore();
  }
});

test("All bots gives the tool to every bot, one made later too, and to no session the person started", async () => {
  const f = fake();
  try {
    const { e, b, list } = await ready();
    await ask(f, e, b, playwright);
    await press(e, b, offers(e, b)[0], { who: "all" });
    await settled(e, b);
    const later = await makeBot(e, { name: "Later" });
    const [a] = list();
    assert.deepEqual(a.bots, [ALL_BOTS]);
    assert.deepEqual([addonFor(a, b.id), addonFor(a, later.id), addonFor(a)], [true, true, false]);
    assert.equal(e.runtime.addons!.connections("p", new Map(), later.id).length, 1);
    assert.equal(e.runtime.addons!.connections("p", new Map()).length, 0);
    // A bot that goes takes nothing from the others.
    e.runtime.addons!.botGone(b.id);
    assert.equal(list()[0].removed, undefined);
  } finally {
    f.restore();
  }
});

test("An ordinary program is installed on the computer with npm, after the press, and isn't among the bot's tools", async () => {
  const f = fake();
  try {
    const { e, b, ran, list } = await ready();
    await ask(f, e, b, { package: "npm i -g vercel", name: "Vercel CLI", does: "Puts sites online" });
    const [o] = offers(e, b);
    assert.equal(o.draft.line, "npm install -g vercel@54.1.0");
    assert.equal(o.draft.add, undefined, "a program that only uses the protocol's library isn't an MCP server");
    await press(e, b, o);
    await settled(e, b);
    assert.equal(offers(e, b)[0].state, "added");
    assert.deepEqual(ran()[0][0].slice(0, 3), ["install", "-g", "vercel@54.1.0"]);
    assert.deepEqual(list(), []);
  } finally {
    f.restore();
  }
});

test("Not now installs nothing, and the bot hears it with its next turn", async () => {
  const f = fake();
  try {
    const { e, b, ran, list } = await ready();
    await ask(f, e, b, playwright);
    await press(e, b, offers(e, b)[0], { yes: false });
    assert.equal(offers(e, b)[0].state, "declined");
    assert.deepEqual([ran(), list()], [[], []]);
    await e.call("thread.send", { id: b.threadId, text: "Go on." });
    await until(() => /said not now to installing Playwright/.test(f.texts.at(-1)!.text), "the bot heard");
  } finally {
    f.restore();
  }
});

test("A key is asked for on the card by its name, reaches only the server, and is taken out of what a failed start says", async () => {
  const f = fake();
  try {
    const { e, b, ran, list } = await ready({ broken: true });
    const secret = "tok-9f8e7d6c5b";
    await ask(f, e, b, { package: "@sentry/mcp-server", name: "Sentry", does: "Reads your errors", keys: ["SENTRY_ACCESS_TOKEN: Access token"] });
    const [o] = offers(e, b);
    assert.deepEqual(o.draft.add?.secrets, [{ name: "SENTRY_ACCESS_TOKEN", label: "Access token" }]);
    await assert.rejects(press(e, b, o), /Paste its Access token first/);
    await e.call("keys.set", { provider: addonKey("sentry", "SENTRY_ACCESS_TOKEN"), key: secret });
    await press(e, b, o, { who: "one" });
    await settled(e, b);
    assert.equal(ran()[0][1], secret, "the server got it");
    const [done] = offers(e, b);
    assert.equal(done.state, "failed");
    assert.match(done.error!, /bad token/);
    assert.deepEqual(list(), [], "one that doesn't start isn't added");
    await until(() => f.texts.some((t) => /it isn't installed/.test(t.text)), "the bot was told");
    assert.ok(!f.texts.some((t) => t.text.includes(secret)) && !JSON.stringify(e.store.timeline(b.threadId)).includes(secret), "nor is it in the chat or told to the bot");
    // Put right, its own card tries again.
    programs(e);
    await press(e, b, done, { who: "one" });
    await settled(e, b);
    assert.deepEqual([offers(e, b)[0].state, offers(e, b)[0].error, list()[0].id], ["added", undefined, "sentry"]);
  } finally {
    f.restore();
  }
});

test("A bot can't ask to install anything in a turn the person's own words didn't begin, nor pass a key, a library or a made-up name", async () => {
  const f = fake();
  try {
    const { e, b, asked } = await ready();
    const alone = await e.bots.call(b.threadId, "bot_install", playwright);
    assert.match(said(alone), /Only the person has you install/);
    assert.deepEqual(asked, [], "and nothing is looked up for it");
    assert.match(said(await ask(f, e, b, { ...playwright, keys: ["TOKEN: sk-ant-api03-abcdefghijk"] })), /never a value/);
    assert.match(said(await ask(f, e, b, { package: "lodash", name: "Lodash", does: "Helpers" })), /is a library/);
    assert.match(said(await ask(f, e, b, { package: "no-such-mcp", name: "Nothing", does: "Nothing" })), /There's no package called no-such-mcp on npm/);
    assert.match(said(await ask(f, e, b, { package: "vercel; rm -rf ~", name: "Bad", does: "Bad" })), /isn't the name of an npm package/);
    assert.match(said(await ask(f, e, b, { ...playwright, url: "https://mcp.example.com/mcp" })), /Say one/);
    assert.deepEqual(offers(e, b), []);
  } finally {
    f.restore();
  }
});

test("A tool the person has already for another bot is given to this one as it is, with no second copy, and one this bot has isn't asked for again", async () => {
  const f = fake();
  try {
    const { e, b, ran, list } = await ready();
    const other = await makeBot(e, { name: "Other" });
    await ask(f, e, b, playwright);
    await press(e, b, offers(e, b)[0], { who: "one" });
    await settled(e, b);
    await until(() => !e.runtime.isRunning(b.threadId) && offers(e, b)[0].heard === true, "told");
    await until(() => !e.runtime.isRunning(b.threadId), "ended");
    assert.match(said(await ask(f, e, b, playwright)), /Playwright is there already/);
    assert.equal(offers(e, b).length, 1);
    await ask(f, e, other, { ...playwright, package: "@playwright/mcp@latest" });
    assert.equal(offers(e, other)[0].draft.add?.has, true);
    await press(e, other, offers(e, other)[0], { who: "one" });
    await settled(e, other);
    assert.deepEqual(list().map((a: AddonInfo) => a.bots), [[b.id, other.id]]);
    assert.equal(ran().length, 1, "it works already, so it isn't started again");
  } finally {
    f.restore();
  }
});

test("Removed and asked for again, a tool comes back under its own id, with the key it had", async () => {
  const f = fake();
  try {
    const { e, b, list } = await ready();
    await ask(f, e, b, playwright);
    await press(e, b, offers(e, b)[0], { who: "one" });
    await settled(e, b);
    await until(() => offers(e, b)[0].heard === true && !e.runtime.isRunning(b.threadId), "told");
    await e.call("addons.update", { id: "playwright", removed: true });
    await ask(f, e, b, playwright);
    await press(e, b, offers(e, b)[1], { who: "all" });
    await settled(e, b);
    assert.deepEqual(list().map((a: AddonInfo) => [a.id, a.removed, a.bots]), [["playwright", undefined, [ALL_BOTS]]]);
  } finally {
    f.restore();
  }
});

test("Who has a tool is changed from the bot's panel: one bot, all of them, and never a bot that isn't there or nobody at all", async () => {
  const f = fake();
  try {
    const { e, b, list } = await ready();
    await ask(f, e, b, playwright);
    await press(e, b, offers(e, b)[0], { who: "one" });
    await settled(e, b);
    await e.call("addons.update", { id: "playwright", bots: [b.id, ALL_BOTS] });
    assert.deepEqual(list()[0].bots, [ALL_BOTS]);
    await e.call("addons.update", { id: "playwright", bots: [b.id] });
    assert.deepEqual(list()[0].bots, [b.id]);
    await assert.rejects(e.call("addons.update", { id: "playwright", bots: ["nobody"] }), /no such bot/);
    await assert.rejects(e.call("addons.update", { id: "playwright", bots: [] }), /remove it/);
    assert.deepEqual(list()[0].bots, [b.id]);
  } finally {
    f.restore();
  }
});

test("An install the engine stopped in the middle of is said not to have worked, and the chat's fresh start closes a card that waits", async () => {
  const f = fake();
  try {
    const { e, b } = await ready();
    await ask(f, e, b, playwright);
    const [o] = offers(e, b);
    e.store.putItem(b.threadId, { ...o, state: "adding" });
    e.bots.installs.cutAtOnce();
    assert.deepEqual([offers(e, b)[0].state, offers(e, b)[0].error], ["failed", "Liner Code restarted before it was done."]);
    e.store.putItem(b.threadId, { ...o, state: "asking" });
    await e.call("bots.freshChat", { id: b.id });
    assert.equal(offers(e, b)[0].state, "declined");
    assert.equal(e.store.bot(b.id).toolAsk, undefined);
  } finally {
    f.restore();
  }
});

test("An address is asked with the key it was given and followed nowhere else, and one that wants a sign-in isn't added", async () => {
  const f = fake();
  try {
    const { e, b, list } = await ready();
    const sent: { url: string; auth: string | null; redirect?: string }[] = [];
    let status = 401;
    e.bots.installs.fetch = (async (at: string, o: RequestInit) => (sent.push({ url: String(at), auth: new Headers(o.headers).get("authorization"), redirect: o.redirect }), new Response("", { status }))) as unknown as typeof fetch;
    await ask(f, e, b, { url: "https://mcp.example.com/mcp", name: "Example", does: "Reads examples", keys: ["EXAMPLE_KEY: Key"] });
    await e.call("keys.set", { provider: addonKey("example", "EXAMPLE_KEY"), key: "abc12345" });
    await press(e, b, offers(e, b)[0], { who: "one" });
    await settled(e, b);
    assert.deepEqual([offers(e, b)[0].state, offers(e, b)[0].error, list().length], ["failed", "It didn't take that key.", 0]);
    assert.deepEqual(sent, [{ url: "https://mcp.example.com/mcp", auth: "Bearer abc12345", redirect: "manual" }]);
    status = 200;
    await press(e, b, offers(e, b)[0], { who: "one" });
    await settled(e, b);
    assert.deepEqual([offers(e, b)[0].state, list()[0].reaches], ["added", "https://mcp.example.com/mcp"]);
  } finally {
    f.restore();
  }
});

test("What a package is comes from the registry: a server by its name or its own words, and a program that only uses the protocol stays a program", async () => {
  const of = (d: Record<string, unknown>) => (async () => Response.json(d)) as unknown as typeof fetch;
  assert.equal((await lookNpm("@modelcontextprotocol/server-filesystem", of({ version: "1.0.0", bin: { x: "x" } }))).kind, "mcp");
  assert.equal((await lookNpm("firecrawl", of({ version: "1.0.0", bin: "x", mcpName: "io.github.x/firecrawl" }))).kind, "mcp");
  assert.equal((await lookNpm("some-tool", of({ version: "1.0.0", bin: { x: "x" }, dependencies: { "@modelcontextprotocol/sdk": "1" }, keywords: ["mcp"], description: "An MCP server for x" }))).kind, "mcp");
  assert.equal((await lookNpm("some-agent", of({ version: "1.0.0", bin: { x: "x" }, dependencies: { "@modelcontextprotocol/sdk": "1" }, description: "A coding agent" }))).kind, "program");
  assert.equal((await lookNpm("@x/mcp", of({ version: "1.0.0" }))).kind, "library");
  await assert.rejects(lookNpm("x", of({ version: "1.0.0 && rm", bin: "x" })), /gave no version/);
  assert.deepEqual(await lookPypi("mcp-server-git==2.0.0", of({ info: { version: "2.0.0" } })), { from: "pypi", name: "mcp-server-git", version: "2.0.0", kind: "mcp" });
  assert.equal((await lookPypi("ruff", of({ info: { version: "0.9.0", summary: "A linter" } }))).kind, "program");
  await assert.rejects(lookPypi("git+https://x", of({})), /isn't the name/);
});

test("A bot's Tools say who has each one, and a maker's logo shows only where the command itself names it", () => {
  const nova = { name: "Nova" };
  assert.deepEqual([undefined, [ALL_BOTS], ["a", "b"], ["a"]].map((bots) => whoWords({ id: "x", bots }, nova)), ["Everywhere", "All bots", "2 bots", "Just Nova"]);
  assert.equal(whoWords({ id: "x", bots: [ALL_BOTS] }, { ...nova, connectionsOff: ["x"] }), "Off");
  assert.equal(logoOf("Playwright", "npx -y @playwright/mcp@0.0.88"), "playwright");
  assert.equal(logoOf("Sentry", "npx -y totally-other-mcp@1.0.0"), "");
});
