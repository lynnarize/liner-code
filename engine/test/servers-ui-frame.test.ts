/*
  The app talks to two engines at once (ui/src/app/place.ts says how): the window to this Mac's alone, and a server's page, in a frame
  of it, to that server's alone. Here the app's own engine.ts is bundled as the build does and run as both pages side by side, against
  two engines that hold the same ids, as a moved bot's frozen copy and the bot itself do; every request each page makes is read. Then
  the few words the two pages say to each other (bots/server-page.ts), and which bots the window shows on which server.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { build } from "esbuild";
import type { Bot, BotServer, ServerBot } from "../../contracts/src/index.ts";
import { countNeedsYou, inboxRows } from "../../ui/src/app/inbox-list.ts";
import { NO_BROWSER, onThisComputer, placeOf, startsIn } from "../../ui/src/app/place.ts";
import { botRows, heardFrom, newlyAsking, offMiddle, ofRow, readShow, readToPage, readToWindow, serverShows, thereOnly, thereWaits, whereLives, windowsKey } from "../../ui/src/app/bots/server-page.ts";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const ui = (f: string) => readFileSync(at(`../../ui/src/app/${f}`), "utf8");

type Call = { url: string; method?: string; params?: unknown; token?: string };
type Page = { calls: Call[]; engine: Record<string, never> & { rpc: (m: string, p: unknown) => Promise<unknown>; rpcMac: (m: string, p: unknown) => Promise<unknown>; loadItems: (id: string) => Promise<void>; startEngine: () => void; getState: () => { place: string; items: Record<string, { text: string }[]>; bots: { job: string }[]; connected: boolean } }; push: (e: unknown) => void };

const BASE = "http://127.0.0.1:7317";
let code: Promise<string> | undefined;
const bundled = () => (code ??= build({ entryPoints: [at("../../ui/src/app/engine.ts")], bundle: true, format: "iife", globalName: "app", write: false, platform: "browser", define: { "import.meta.env.DEV": "false", "process.env.NODE_ENV": '"production"' }, alias: { "@contracts": at("../../contracts/src/index.ts"), "@liner": at("../../ui/src/liner") } }).then((r) => r.outputFiles[0].text));

/** One page of the app: engine.ts run in a world of its own, as a browser gives each page, with its address and whether it is a frame. `says`: the text each engine holds under the one thread id. */
async function page(address: string, framed: boolean, says: Record<"mac" | "server", string>): Promise<Page> {
  const calls: Call[] = [];
  const streams: ReadableStreamDefaultController<Uint8Array>[] = [];
  const enc = new TextEncoder();
  const world: Record<string, unknown> = {
    location: { search: address, origin: BASE }, __LINER__: { base: BASE, token: "mac-token" }, console, setTimeout: (f: () => void, ms: number) => { const t = setTimeout(f, ms); t.unref?.(); return t; }, clearTimeout, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: (f: () => void) => setTimeout(f, 0), cancelAnimationFrame: clearTimeout, URLSearchParams, AbortController, TextDecoderStream, CustomEvent: class {}, dispatchEvent: () => true, navigator: {},
    localStorage: { getItem: () => null, setItem() {} },
    // What the whole window's switch kept before a server's bot had a page of its own: it must say nothing any more.
    sessionStorage: { getItem: (k: string) => (k === "lc:place" ? "srv_other" : null), setItem() {} },
    fetch: async (url: string, o: { body?: string; headers: Record<string, string> }) => {
      const b = o.body ? (JSON.parse(o.body) as { method: string; params: unknown }) : undefined;
      calls.push({ url, method: b?.method, params: b?.params, token: o.headers["x-liner-token"] });
      const who = url.startsWith(`${BASE}/remote/`) ? "server" : "mac";
      if (/\/events(\?opened=1)?$/.test(url)) {
        const body = new ReadableStream<Uint8Array>({
          start(c) {
            streams.push(c);
            c.enqueue(enc.encode(`${JSON.stringify({ type: "hello", snapshot: { version: "1", home: "/", projects: [], threads: [{ id: "th_1", bot: "bot_1" }], agents: [], providers: [], settings: {}, keys: [], bots: [{ id: "bot_1", job: says[who] }] } })}\n`));
          },
        });
        return { ok: true, status: 200, body };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, result: b!.method === "thread.load" ? { items: [{ id: "i1", kind: "text", text: says[who] }], seq: 1 } : b!.method === "servers.list" ? { servers: [], links: {} } : [] }) };
    },
  };
  world.window = world;
  world.self = world;
  // As ServerPage.tsx makes a server's frame: a frame of the window itself, by its class.
  world.parent = framed ? {} : world;
  world.top = world.parent;
  world.frameElement = framed ? { className: "lc-srvp-f" } : null;
  world.globalThis = world;
  vm.runInNewContext(`${await bundled()}\nthis.app = app;`, world);
  return { calls, engine: world.app as Page["engine"], push: (e) => streams.forEach((c) => c.enqueue(enc.encode(`${JSON.stringify(e)}\n`))) };
}
const settle = () => new Promise((r) => setTimeout(r, 60));
/** Every call the app knows, by the names the contracts give them. */
const methods = ["index.ts", "bot-kit.ts"].flatMap((f) => [...readFileSync(at(`../../contracts/src/${f}`), "utf8").matchAll(/^ {2}"([a-zA-Z]+\.[a-zA-Z.]+)": \[/gm)].map((m) => m[1]));

test("Every call of a server's page goes to that server's engine and every call of the window's to this Mac's, whatever id it is about", async () => {
  const says = { mac: "frozen here", server: "live there" };
  const [win, frame] = await Promise.all([page("?bot=bot_1", false, says), page("?at=srv_1", true, says)]);
  assert.ok(methods.length > 200, `the calls were read from the contracts (${methods.length})`);
  for (const p of [win, frame]) for (const m of methods) await p.engine.rpc(m, { id: "th_1", threadId: "th_1", botId: "bot_1" });
  assert.deepEqual([...new Set(win.calls.map((c) => c.url))], [`${BASE}/rpc`]);
  assert.deepEqual([...new Set(frame.calls.map((c) => c.url))], [`${BASE}/remote/srv_1/rpc`]);
  // The page never has a token but the Mac's: the Mac's engine puts the server's in its place (servers.ts proxy).
  for (const c of [...win.calls, ...frame.calls]) assert.equal(c.token, "mac-token");
});

test("Each page keeps the events and the chat of its own engine under an id both engines hold", async () => {
  const says = { mac: "frozen here", server: "live there" };
  const [win, frame] = await Promise.all([page("", false, says), page("?at=srv_1", true, says)]);
  for (const p of [win, frame]) p.engine.startEngine();
  await settle();
  for (const p of [win, frame]) await p.engine.loadItems("th_1");
  assert.equal(win.engine.getState().items.th_1[0].text, "frozen here");
  assert.equal(frame.engine.getState().items.th_1[0].text, "live there");
  assert.equal(win.engine.getState().bots[0].job, "frozen here");
  assert.equal(frame.engine.getState().bots[0].job, "live there");
  // A word that streams in one lands in that one alone.
  frame.push({ type: "delta", threadId: "th_1", itemId: "i1", text: ", now", seq: 2 });
  await settle();
  assert.equal(frame.engine.getState().items.th_1[0].text, "live there, now");
  assert.equal(win.engine.getState().items.th_1[0].text, "frozen here");
  const streams = (p: Page) => p.calls.filter((c) => /\/events(\?|$)/.test(c.url)).map((c) => c.url);
  assert.deepEqual(streams(win), [`${BASE}/events`]);
  assert.deepEqual(streams(frame), [`${BASE}/remote/srv_1/events?opened=1`], "a server's page says once that the person opened it");
  // What a server's page asks this Mac's engine for by itself is the list of servers, their moves, how its Instabox computers stand (one that sleeps can't say so itself) and how its bots stand with the computer that keeps them on, with what was written to one on its way, and no more.
  assert.deepEqual([...new Set(frame.calls.filter((c) => c.url === `${BASE}/rpc`).map((c) => c.method))].sort(), ["alwaysOn.state", "instabox.state", "servers.backups", "servers.list", "servers.moves"]);
  assert.ok(!win.calls.some((c) => c.url.includes("/remote/")), "the window asks no server's engine for anything");
});

test("The window is this Mac's whatever its address or an old choice says, and only a frame's address names a server", async () => {
  const says = { mac: "m", server: "s" };
  assert.equal((await page("?at=srv_1", false, says)).engine.getState().place, "");
  assert.equal((await page("", true, says)).engine.getState().place, "");
  assert.equal((await page("?at=../../rpc", true, says)).engine.getState().place, "");
  assert.equal((await page("?at=srv_1", true, says)).engine.getState().place, "srv_1");
});

test("From a server's page only servers.*, vps.*, instabox.*, alwaysOn.*, phones.*, a login of Vault for a bot's computer and its set-up, Land here, the languages you speak in and whether there is internet are asked of this Mac's engine, and only New bot, a message to a bot on its way and that set-up name another place at a call", () => {
  const mac = new Set<string>();
  const named: string[] = [];
  const walk = (dir: URL) => {
    for (const f of readdirSync(dir)) {
      const u = new URL(f, dir);
      if (statSync(u).isDirectory()) walk(new URL(`${f}/`, dir));
      else if (/\.tsx?$/.test(f)) {
        const s = readFileSync(u, "utf8");
        for (const m of s.matchAll(/\brpcMac\(\s*("[^"]+"|\w+)/g)) mac.add(m[1]);
        if (/\brpcAt\(/.test(s)) named.push(f);
      }
    }
  };
  walk(new URL("../../ui/src/app/", import.meta.url));
  // voice.* because the microphone is this Mac's, and what you say isn't sent to the server to be heard.
  // `method` is MoveCard's own choice of retryMove, keepHere and takeBack, and Instabox.tsx's of the calls that change one of its computers.
  assert.deepEqual([...mac].filter((m) => m !== "method" && !/^"(servers\.\w+|vps\.\w+|instabox\.\w+|alwaysOn\.\w+|phones\.\w+|voice\.\w+|desk\.(setUp|logins|signIn)|net\.online)"$/.test(m)), []);
  assert.match(ui("bots/MoveCard.tsx"), /const act = \(method: "servers\.retryMove" \| "servers\.keepHere" \| "servers\.takeBack"\)/);
  // language.ts tells each server the language its bots write to you in.
  assert.deepEqual(named.sort(), ["DeskSetUp.tsx", "Moving.tsx", "NewBot.tsx", "ServerTools.tsx", "language.ts"]);
});

test("The two pages hear only each other, on the app's own origin, and only the few messages there are", () => {
  const other = {};
  assert.equal(heardFrom({ source: other, origin: BASE }, other, BASE), true);
  assert.equal(heardFrom({ source: {}, origin: BASE }, other, BASE), false, "another frame of the window's");
  assert.equal(heardFrom({ source: other, origin: "https://evil.example" }, other, BASE), false);
  assert.equal(heardFrom({ source: undefined, origin: BASE }, undefined, BASE), false, "nobody, before the frame is there");

  assert.deepEqual(readToWindow({ liner: "open", show: { bot: "bot_1", page: { kind: "session", id: "th_9", tab: "changes", method: "thread.send" }, rpc: 1 } }), { liner: "open", show: { bot: "bot_1", page: { kind: "session", id: "th_9", tab: "changes" } } });
  assert.deepEqual(readToWindow({ liner: "move", bot: "bot_1", serverId: "srv_2" }), { liner: "move", bot: "bot_1" }, "which server it moves from is the window's to say");
  assert.deepEqual(readToWindow({ liner: "notice", title: "t".repeat(500), body: "b" }), { liner: "notice", title: "t".repeat(200), body: "b" });
  for (const bad of [null, "open", { liner: "rpc", method: "thread.send" }, { liner: "open", show: { bot: "../x" } }, { liner: "window", ask: "quit" }, { liner: "go", place: "a/b", bot: "bot_1" }, { liner: "notice" }]) assert.equal(readToWindow(bad), undefined, JSON.stringify(bad));
  assert.deepEqual(readToWindow({ liner: "bar", bar: [{ x: 1.4, y: 0, w: 10, h: 46 }, null, { x: "a", y: 0, w: 5, h: 5, hole: true }] }), { liner: "bar", bar: [{ x: 1, y: 0, w: 10, h: 46 }, { x: 0, y: 0, w: 5, h: 5, hole: true }] });
  assert.deepEqual(readToPage({ liner: "show", show: { bot: "bot_1" }, sidebar: true, keys: "x" }), { liner: "show", show: { bot: "bot_1" }, sidebar: true, keys: [] });
  assert.equal(readToPage({ liner: "show", show: { bot: 4 } }), undefined);
  assert.equal(readShow({ bot: "bot_1", page: { kind: "settings" } }), undefined);
});

const srv = (id: string, name: string) => ({ id, name, target: name, home: "/", addedAt: 0 }) as BotServer;
const bot = (id: string, lives?: Bot["lives"]) => ({ id, name: id, threadId: `th_${id}`, ...(lives ? { lives } : {}) }) as Bot;
const far = (id: string, now: ServerBot["now"] = "idle") => ({ id, name: id, face: { shape: "ghost", tint: "teal" }, now, groupIds: [], threadId: `th_${id}` }) as ServerBot;

test("A bot opens on the server it lives on once it is there, on this Mac while it moves, and one made on a server is found by that server's list", () => {
  const servers = [srv("srv_1", "harbor")];
  const lives = (state: "leaving" | "gone" | "arriving", on = "srv_1") => ({ on, name: "harbor", state, moveId: "m", at: 0 });
  const s = { bots: [bot("a"), bot("b", lives("gone")), bot("c", lives("leaving")), bot("d", lives("arriving")), bot("e", lives("gone", "srv_9"))], servers, serverBots: { srv_1: [far("b"), far("made")] } };
  assert.equal(whereLives("a", s), undefined);
  assert.equal(whereLives("b", s)?.id, "srv_1");
  assert.equal(whereLives("c", s), undefined);
  assert.equal(whereLives("d", s), undefined);
  assert.equal(whereLives("e", s), undefined, "a server no longer in the list: its chat is read here");
  assert.equal(whereLives("made", s)?.id, "srv_1");
  assert.equal(whereLives("new", s, "srv_1")?.id, "srv_1", "one just made, before the list has it");
  const two = { bots: [], servers: [srv("srv_copy", "copy"), srv("srv_1", "harbor")], serverBots: { srv_copy: [far("made")], srv_1: [far("made")] } };
  assert.equal(whereLives("made", two, "srv_1")?.id, "srv_1", "two servers list one id: the one asked for");
  assert.equal(whereLives("a", s, "srv_1"), undefined, "this Mac's own record says it lives here, whatever was asked");
  assert.match(ui("bots/BotList.tsx"), /if \(first && !liveBots\(bots\)\.length\)/, "with none on this Mac, a server's are still the list");
  const rows = thereOnly(s);
  assert.deepEqual(rows.map((b) => [b.id, b.lives?.name, b.threadId]), [["made", "harbor", "th_made"]], "one this Mac has a record of has its row already");
});

test("Two servers that list one bot each have a row that opens on that server, and one deleted here that a server still runs has its row back", () => {
  const servers = [srv("srv_1", "harbor"), srv("srv_2", "copy")];
  const gone = { on: "srv_1", name: "harbor", state: "gone" as const, moveId: "m", at: 0 };
  const s = { bots: [bot("mine"), bot("moved", gone), { ...bot("deleted"), retired: 5 } as Bot], servers, serverBots: { srv_1: [far("made"), far("moved"), far("deleted")], srv_2: [far("made"), far("moved"), far("mine")] } };
  const rows = botRows(s);
  assert.deepEqual(rows.map((b) => [b.id, b.lives?.name]), [["mine", undefined], ["moved", "harbor"], ["made", "harbor"], ["deleted", "harbor"], ["made@srv_2", "copy"], ["moved@srv_2", "copy"]]);
  assert.equal(new Set(rows.map((b) => b.id)).size, rows.length);
  const opens = (row: string) => ((r) => whereLives(r.id, s, r.at)?.name)(ofRow(row));
  assert.deepEqual(["made", "made@srv_2", "moved", "moved@srv_2", "deleted", "mine"].map(opens), ["harbor", "copy", "harbor", "copy", "harbor", undefined]);
  // Its server left the list, and another in it runs it now.
  assert.equal(whereLives("moved", { ...s, servers: [servers[1]] })?.name, "copy");
  assert.match(ui("App.tsx"), /onBot=\{\(row\) => go\(\{ kind: "bot", \.\.\.ofRow\(row\) \}\)\}/);
});

test("A server's bot that begins to ask is news once, and one that asked already as the list was first read is not", () => {
  assert.deepEqual(newlyAsking({}, { s: [far("a", "needs")] }), []);
  assert.deepEqual(newlyAsking({ s: [far("a")] }, { s: [far("a", "needs")] }).map((x) => x.bot.id), ["a"]);
  assert.deepEqual(newlyAsking({ s: [far("a", "needs")] }, { s: [far("a", "needs")] }), []);
});

test("A server's bot that asks is in Inbox under Needs you and in its count, one that wrote is under From bots, and an unreachable server's say nothing", () => {
  const s = { servers: [srv("srv_1", "harbor")], serverBots: { srv_1: [{ ...far("a", "needs"), at: 50 }, { ...far("b"), unread: true as const, at: 60 }, far("c", "working")] } };
  const there = thereWaits({ ...s, serverLinks: { srv_1: { state: "connected" } } });
  const state = { threads: [], chats: [], bots: [], botTasks: [], botPlans: [], botTalks: [], botRoutines: [], botGroups: [], there };
  assert.equal(countNeedsYou(state), 1);
  assert.deepEqual(inboxRows(state, {}, 100).map((r) => [r.botId, r.tab, r.at, r.far?.server]), [["a", "needs", 50, "harbor"], ["b", "bots", 60, "harbor"]]);
  assert.deepEqual(thereWaits({ ...s, serverLinks: { srv_1: { state: "offline" } } }), []);
});

test("The window's shortcuts work from a server's page, and what you type or do to your words there stays there", () => {
  const key = (k: string, o: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean; defaultPrevented: boolean }> = {}) => ({ key: k, metaKey: false, ctrlKey: false, altKey: false, defaultPrevented: false, ...o });
  assert.equal(windowsKey(key("k", { metaKey: true }), true), true);
  assert.equal(windowsKey(key("1", { metaKey: true }), true), true);
  assert.equal(windowsKey(key("Meta", { metaKey: true }), true), true);
  assert.equal(windowsKey(key("F6"), true), true);
  assert.equal(windowsKey(key("a"), true), false);
  assert.equal(windowsKey(key("v", { metaKey: true }), true), false);
  assert.equal(windowsKey(key("ArrowLeft", { metaKey: true }), true), false);
  assert.equal(windowsKey(key("å", { altKey: true }), true), false);
  assert.equal(windowsKey(key("k", { metaKey: true, defaultPrevented: true }), false), false, "the page took it itself");
});

test("The app starts in a window of its own and in the frame the window made for a server, and in no other frame", () => {
  const top = {};
  const frame = (search: string, o: object = {}) => ({ location: { search }, parent: top, top, self: {}, frameElement: { className: "lc-srvp-f" }, ...o });
  const own = { location: { search: "?at=srv_1" } } as { location: { search: string }; parent?: unknown; self?: unknown };
  own.parent = own.self = own;
  assert.equal(startsIn(own), true);
  assert.equal(placeOf(own), "", "a window is this Mac's");
  assert.equal(startsIn(frame("?at=srv_1")), true);
  assert.equal(placeOf(frame("?at=srv_1")), "srv_1");
  // The Browser's frame on the app's own address, a page inside a server's page, another site's frame, a frame with no server.
  for (const [why, w] of Object.entries({ browser: frame("?at=srv_1", { frameElement: { className: "lc-br-frame" } }), deeper: frame("?at=srv_1", { top: {} }), outside: frame("?at=srv_1", { frameElement: null }), none: frame(""), bad: frame("?at=../x") })) {
    assert.equal(startsIn(w), false, why);
    assert.equal(placeOf(w), "", why);
  }
  const main = ui("../main.tsx");
  assert.match(main, /if \(startsIn\(window\)\) createRoot/);
});

test("An address on this computer is known however it is written, so a page a server names never opens as one of this Mac's", () => {
  for (const u of ["http://localhost:5173/", "https://LOCALHOST./x", "http://127.0.0.1:7317/", "http://127.9.9.9", "http://2130706433/", "http://0x7f.1/", "http://0.0.0.0:80", "http://[::1]:3000", "http://[::ffff:127.0.0.1]/", "http://app.localhost"]) assert.equal(onThisComputer(u), true, u);
  for (const u of ["https://example.com/", "http://localhost.example.com", "mailto:a@b.c", "not an address", "http://10.0.0.2"]) assert.equal(onThisComputer(u), false, u);
});

test("A server's engine that asks for the Browser or for a picture of a page hears that there is none, and nothing of it reaches the shell", async () => {
  const code = (await build({ stdin: { contents: 'export { startAgentBrowser, browseTo } from "./agentBrowser"; export { bridge } from "./bridge"; export { startEngine } from "./engine";', resolveDir: at("../../ui/src/app/"), loader: "ts" }, bundle: true, format: "iife", globalName: "app", write: false, outdir: "out", platform: "browser", jsx: "automatic", loader: { ".woff2": "empty", ".svg": "empty", ".png": "empty" }, define: { "import.meta.env.DEV": "false", "process.env.NODE_ENV": '"production"' }, alias: { "@contracts": at("../../contracts/src/index.ts"), "@liner": at("../../ui/src/liner") } })).outputFiles.find((o) => o.path.endsWith(".js"))!.text;
  const replies: { url: string; params: { id: string; ok: boolean; error?: string } }[] = [];
  const shell: string[] = [];
  const opened: string[] = [];
  let push: (e: unknown) => void = () => {};
  const world: Record<string, unknown> = {
    location: { search: "?at=srv_1", origin: BASE }, __LINER__: { base: BASE, token: "mac-token" }, console, URL, crypto, setTimeout: (f: () => void, ms: number) => { const t = setTimeout(f, ms); t.unref?.(); return t; }, clearTimeout, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: (f: () => void) => setTimeout(f, 0), cancelAnimationFrame: clearTimeout, URLSearchParams, AbortController, TextDecoderStream, CustomEvent: class {}, dispatchEvent: () => true, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), navigator: { userAgent: "Mac" },
    localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} }, document: { documentElement: { dataset: {}, style: {} }, addEventListener() {}, createElement: () => ({ style: {}, setAttribute() {}, append() {} }), head: { append() {}, appendChild() {} }, body: { append() {} }, querySelector: () => null },
    linerShell: { platform: "darwin", call: async (m: string) => (shell.push(m), { png: "secret" }), onCommand() {} }, open: (u: string) => opened.push(u),
    fetch: async (url: string, o: { body?: string }) => {
      if (/\/events(\?opened=1)?$/.test(url)) return { ok: true, status: 200, body: new ReadableStream<Uint8Array>({ start(c) { push = (e) => c.enqueue(new TextEncoder().encode(`${JSON.stringify(e)}\n`)); push({ type: "hello", snapshot: { version: "1", home: "/", projects: [], threads: [{ id: "th_1" }], agents: [], providers: [], settings: {}, keys: [], bots: [] } }); } }) };
      const b = JSON.parse(o.body!) as { method: string; params: never };
      if (b.method === "agent.browser.reply") replies.push({ url, params: b.params });
      return { ok: true, status: 200, json: async () => ({ ok: true, result: b.method === "servers.list" ? { servers: [], links: {} } : [] }) };
    },
  };
  Object.assign(world, { window: world, self: world, parent: {}, frameElement: { className: "lc-srvp-f" }, globalThis: world });
  world.top = world.parent;
  vm.runInNewContext(`${code}\nthis.app = app;`, world);
  const a = world.app as { startEngine: () => void; startAgentBrowser: () => void; browseTo: (t: string, u: string) => Promise<void>; bridge: { openExternal: (u: string) => void } };
  a.startAgentBrowser();
  a.startEngine();
  await settle();
  push({ type: "agent.browser", id: "ab_1", threadId: "th_1", op: "shot", args: { url: "http://127.0.0.1:7317/", width: 800, height: 600 } });
  push({ type: "agent.browser", id: "ab_2", threadId: "th_1", op: "open", args: { url: "http://localhost:7317/" } });
  await settle();
  assert.deepEqual(replies.map((r) => ({ ...r, params: { ...r.params } })), ["ab_1", "ab_2"].map((id) => ({ url: `${BASE}/remote/srv_1/rpc`, params: { id, ok: false, error: NO_BROWSER } })));
  await assert.rejects(a.browseTo("th_1", "http://localhost:3000"), /can't be shown here yet/);
  // Open in your browser, and any address: only the web's and the mail app's, by the window's own way, never one of this Mac's.
  for (const u of ["http://localhost:7317/", "javascript:alert(1)", "file:///etc/passwd", "https://example.com/", "mailto:a@b.c"]) a.bridge.openExternal(u);
  assert.deepEqual(opened, ["https://example.com/", "mailto:a@b.c"]);
  assert.deepEqual(shell, [], "no picture, no address, nothing asked of the shell");
});

test("A pop-up in a server's page stands in the middle of the window, not of the sheet that page covers beside the lists", () => {
  // Lists of 300 beside a page of 1100, in a window of 1410 with 10 past the page: its middle is 145 right of the window's.
  assert.equal(offMiddle({ left: 300, width: 1100 }, 1410), 145);
  assert.equal(offMiddle({ left: 0, width: 1410 }, 1410), 0, "with the lists hidden");
  const css = ui("bots/server-page.css");
  assert.match(css, /html\[data-framed\] dialog\.lc-sheet \{\s*translate: calc\(-1 \* clamp\([^;]*var\(--lc-mid-x, 0px\)[^;]*\)\) 0;/);
  const frame = ui("bots/ServerFrame.tsx");
  assert.match(frame, /setProperty\("--lc-mid-x", `\$\{offMiddle\(f, window\.parent\.innerWidth\)\}px`\)/);
  assert.match(frame, /useMiddle\(show\);/, "read again as the page is shown, since it may rest somewhere else");
});

test("Read that chat shows the chat from before the move, also for a bot its server answered it doesn't have any more", () => {
  assert.equal(serverShows({ shown: true, gone: true, reading: true }), "before", "deleted there: the page answered, and has nothing of it to show");
  assert.equal(serverShows({ shown: false, gone: false, reading: true }), "before", "while the server can't be reached");
  assert.equal(serverShows({ shown: true, gone: false, reading: true }), "frame", "the bot's own page is never covered by an old copy");
  assert.equal(serverShows({ shown: true, gone: true, reading: false }), "gone");
  assert.equal(serverShows({ shown: true, gone: false, reading: false }), "frame");
  assert.equal(serverShows({ shown: false, gone: false, reading: false }), "waits");
  const page = ui("bots/ServerPage.tsx");
  assert.match(page, /const what = serverShows\(\{ shown, gone: at\.gone, reading \}\);[\s\S]*?\{what === "before" && \(\s*<div className="lc-srvp-came">\s*<Suspense fallback=\{null\}>\{before\}<\/Suspense>/);
  // A wait further out would put the page away while the chat's code comes, and its frame with it.
  assert.doesNotMatch(page, /if \(what === "before"\) return/);
});
