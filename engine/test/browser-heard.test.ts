/*
  An agent's Browser tools from the engine's side (agent-tools.ts): a request no window heard, a window that was closed, and what a
  model calls things; and the page's own script (proxy.ts), run in a stand-in window: a click asked for too long ago isn't done, and
  a point further down than what shows is brought into view. What lives only in the window's files is read from them as written. Run
  with `node --test engine/test/browser-heard.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { AgentTools } from "../src/agent-tools.ts";
import { TOOLS } from "../src/liner-tools.ts";

const PAGE = { url: "/index.html", title: "Tides", text: "High water 14:32", controls: [], errors: [] };
type Asked = { id: string; op: string; args: Record<string, unknown> };
/** The tools, with a stand-in for the windows: each request goes to `hear`, or to nobody. */
function engine(hear?: (e: Asked, tools: AgentTools, nth: number) => void) {
  const sent: Asked[] = [];
  const tools: AgentTools = new AgentTools({ emit: (e: Asked) => (sent.push(e), hear?.(e, tools, sent.length)) } as never, process.env);
  return { tools, sent };
}
const words = (r: { content: unknown[] }) => (r.content[0] as { text: string }).text;

test("A request that no window heard, its stream being down for a moment, is said again under the same name and answered", async () => {
  const { tools, sent } = engine((e, t, nth) => nth === 2 && setTimeout(() => t.reply(e.id, true, PAGE), 0));
  tools.unheardMs = { again: [20, 40], over: 2000 };
  const r = await tools.call("th", "browser_read", {});
  assert.match(words(r), /High water 14:32/);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].id, sent[1].id, "a second name would have a window do it twice");
});

test("With no window open a read is given up in seconds, not after twenty-five, and says what still works", async () => {
  const { tools } = engine();
  tools.unheardMs = { again: [], over: 40 };
  const from = Date.now();
  const r = await tools.call("th", "browser_read", {});
  assert.ok(Date.now() - from < 2000);
  assert.equal(r.isError, true);
  assert.match(words(r), /window didn't answer, so nothing can be done in the Browser now[^.]*\. browser_open still gives a page's text\./);
});

test("A window that heard a request is waited for however long its page takes, and a click is never given up early", async () => {
  const { tools } = engine((e, t) => {
    t.reply(e.id, true, { heard: true });
    setTimeout(() => t.reply(e.id, true, PAGE), 120);
  });
  tools.unheardMs = { again: [10], over: 40 };
  assert.match(words(await tools.call("th", "browser_read", {})), /High water/);
  // A window too busy to say that it heard may still do the click: saying that nobody was there would have it done twice.
  const slow = engine((e, t, nth) => nth === 1 && setTimeout(() => t.reply(e.id, true, PAGE), 120));
  slow.tools.unheardMs = { again: [], over: 40 };
  assert.match(words(await slow.tools.call("th", "browser_click", { target: "3" })), /High water/);
});

test("The window that has the page is waited for while it is busy, though another one says at once that it isn't there or shows none", async () => {
  // Asked of the second window instead, the agent heard that no page is open, or went on in another page than the one it knew.
  let busy = 0;
  // How long the one with the page takes over it, and when the other says that it isn't there.
  let [answers, no] = [0, 0];
  const { tools, sent } = engine((e, t) => {
    if (e.args.by === undefined || e.args.by === "one") {
      setTimeout(() => t.reply(e.id, true, { heard: true, ...(e.args.by ? { coming: true } : {}) }), busy);
      setTimeout(() => t.reply(e.id, true, { ...PAGE, by: "one" }), answers);
    }
    if (e.args.by !== undefined) setTimeout(() => t.reply(e.id, false, undefined, "That page isn't open in Liner Code here."), no);
    else if (busy) t.reply(e.id, false, undefined, "No page is open in the Browser.");
  });
  tools.lateMs = 400;
  await tools.call("th", "browser_read", {});
  // Heard well after the other's no, and answered later than any window is waited for that hasn't said that its answer is coming.
  [busy, answers] = [300, 600];
  assert.match(words(await tools.call("th", "browser_read", {})), /High water/);
  // And the other's no after the word that the answer is coming.
  [busy, answers, no] = [0, 600, 50];
  assert.match(words(await tools.call("th", "browser_read", {})), /High water/);
  assert.deepEqual(sent.map((e) => e.args.by), [undefined, "one", "one"]);
});

test("A login is never given up early: a window too slow to say that it heard may still type it", async () => {
  const { tools, sent } = engine((e, t) => setTimeout(() => t.reply(e.id, true, { user: true, password: true }), 120));
  tools.unheardMs = { again: [], over: 30 };
  const browser = (op: string) => (tools as unknown as { browser(threadId: string, op: string, args: object): Promise<unknown> }).browser("th", op, {});
  assert.deepEqual(await browser("fill"), { user: true, password: true });
  await assert.rejects(browser("form"), /window didn't answer/);
  assert.equal(sent.length, 2);
});

test("A space is a key to press, and a button's text or number is a target, whatever a model calls it", async () => {
  const { tools, sent } = engine((e, t) => t.reply(e.id, true, PAGE));
  assert.equal((await tools.call("th", "browser_press", { key: " " })).isError, undefined);
  assert.equal(sent[0].args.key, "Space");
  await tools.call("th", "browser_click", { text: "Start" });
  await tools.call("th", "browser_click", { number: 3 });
  assert.deepEqual(sent.slice(1).map((e) => e.args.target), ["Start", "3"]);
  assert.match(words(await tools.call("th", "browser_press", {})), /Say which key/);
});

test("A page of the web is refused before the Browser comes up, with what to use instead; this Mac's own pages aren't", async () => {
  const { tools, sent } = engine((e, t) => t.reply(e.id, true, PAGE));
  for (const url of ["https://example.com", "http://example.com/index.html", "https://localhost.example.com:3000/", "http://127.0.0.1.example.com"]) {
    const r = await tools.call("th", "browser_open", { url });
    assert.equal(r.isError, true, url);
    assert.match(words(r), /only pages on this Mac[\s\S]*your own web tools, or curl/);
  }
  assert.equal(sent.length, 0);
  for (const url of ["http://localhost:5173/a", "localhost:5173", "5173", "http://127.0.0.1:3000", "http://[::1]:3000/", "http://0.0.0.0:8000", "index.html", "file:///tmp/a.html"]) await tools.call("th", "browser_open", { url });
  assert.equal(sent.length, 8);
});

test("What every session is told of the Browser's tools costs no more than it did", () => {
  // Measured before this was written: a word here is sent with every session of every tool.
  assert.ok(JSON.stringify(TOOLS.filter((t) => t.name.startsWith("browser_"))).length <= 3762);
});

/* ---------- The page's own script ---------- */

/** The page's script in a window with only what these asks reach for: a button that has the focus, and a canvas `top` px down a page 600 tall. */
function probe(top = 0) {
  const source = readFileSync(new URL("../src/proxy.ts", import.meta.url), "utf8");
  const from = source.indexOf("const PROBE = `") + "const PROBE = `".length;
  const script = vm.runInNewContext("`" + source.slice(from, source.indexOf("})();`;", from) + "})();".length) + "`") as string;
  const posted: Record<string, any>[] = [];
  const did: string[] = [];
  const heard: ((e: unknown) => void)[] = [];
  let at = top;
  class Event_ {
    type: string;
    constructor(type: string, o: object = {}) {
      this.type = type;
      Object.assign(this, o);
    }
  }
  const el = (name: string) => ({ tagName: name, isConnected: true, form: null, closest: () => null, focus() {}, dispatchEvent: (e: any) => void did.push(`${name} ${e.type}${e.clientY === undefined ? "" : ` ${e.clientX},${e.clientY}`}`) });
  const button = el("BUTTON");
  const canvas = { ...el("CANVAS"), width: 400, height: 300, getBoundingClientRect: () => ({ left: 0, top: at, width: 400, height: 300 }), scrollIntoView: () => void (at = 150) };
  const page: Record<string, unknown> = {
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    location: { pathname: "/a", search: "", hash: "" },
    document: { title: "A", activeElement: button, body: button, querySelector: (s: string) => (s === "#game" ? canvas : null), querySelectorAll: () => [], elementFromPoint: () => canvas },
    history: { pushState() {}, replaceState() {} },
    fetch() {},
    Response: { prototype: {} },
    Element: { prototype: {} },
    XMLHttpRequest: Object.assign(function () {}, { prototype: { send() {} } }),
    KeyboardEvent: Event_, PointerEvent: Event_, MouseEvent: Event_,
    innerWidth: 800, innerHeight: 600, scrollBy() {},
    MessageChannel: class {
      port1 = { onmessage: () => {} };
      port2 = { postMessage: () => void setImmediate(() => this.port1.onmessage()) };
    },
    addEventListener: (k: string, f: (e: unknown) => void) => void (k === "message" && heard.push(f)),
    removeEventListener() {},
    parent: { postMessage: (m: Record<string, unknown>) => void posted.push(m) },
  };
  page.window = page;
  vm.createContext(page);
  vm.runInContext(script, page);
  const tell = (data: Record<string, unknown>) => heard.forEach((f) => f({ source: page.parent, data: { __linerCmd: "agent", reqId: "r", ...data } }));
  const ask = async (data: Record<string, unknown>) => {
    tell(data);
    await new Promise((r) => setTimeout(r, 30));
    return posted.filter((m) => m.kind === "agent");
  };
  return { ask, tell, did, posted, page };
}

test("Keys the Browser gave up on while the page was busy aren't pressed late, and ones taken up in time say so before they are", async () => {
  const late = probe();
  assert.deepEqual(await late.ask({ op: "press", key: "Enter", until: Date.now() - 1 }), []);
  assert.deepEqual(late.did, [], "pressed after the agent was told that nothing was");
  const p = probe();
  const told = await p.ask({ op: "press", key: "Enter", until: Date.now() + 5000 });
  assert.deepEqual(told.map((m) => [m.took, m.ok]), [[true, undefined], [undefined, true]]);
  assert.deepEqual(p.did, ["BUTTON keydown", "BUTTON keyup"]);
  assert.equal(typeof told[0].doc, "string", "a page's words don't name the page, so another one that takes its place can't be told from it");
});

test("A page that sets its own clock back gets no late keys done all the same", async () => {
  const p = probe();
  vm.runInContext("Date.now = () => 0", p.page);
  assert.deepEqual(await p.ask({ op: "press", key: "Enter", until: Date.now() - 1 }), []);
  assert.deepEqual(p.did, []);
});

test("The page's word that it took keys up leaves it before they are pressed, since a handler that never ends would hold it back", async () => {
  // A message to the app is on its way only once the step that posted it is over (Electron 44.9.3): done in that step, a click whose
  // handler looped was told as never taken up, so the agent did it again.
  const p = probe();
  p.tell({ op: "press", key: "Enter", until: Date.now() + 5000 });
  assert.equal(p.posted.at(-1)?.took, true);
  for (let i = 0; i < 20; i++) await Promise.resolve();
  assert.deepEqual(p.did, [], "pressed in the same step");
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(p.did, ["BUTTON keydown", "BUTTON keyup"]);
});

test("A point on a canvas further down than what shows is brought into view and clicked; one on the page itself says where to count from", async () => {
  const p = probe(2000);
  const told = await p.ask({ op: "click", target: "#game", x: 200, y: 100 });
  assert.equal(told[0].ok, true, String(told[0].error));
  assert.deepEqual({ ...told[0].value.at }, { x: 200, y: 250 });
  assert.ok(p.did.includes("CANVAS click 200,250"));
  const off = await probe().ask({ op: "click", x: 20, y: 1900 });
  assert.match(String(off[0].error), /off the page as it's shown \(800×600\): x and y count from the top left of what shows, not of the whole page\. Give something further down as target/);
});

/* ---------- The window's own files ---------- */

const ui = (name: string) => readFileSync(new URL(`../../ui/src/app/${name}`, import.meta.url), "utf8");

test("A picture of the page is as large as the page on any screen, so a point on it is the point that is clicked", () => {
  // Seen in Electron 44.9.3 on a Mac's own screen: a picture of 400 by 300 of the page came as 800 by 600, and every point on it was twice as far.
  const src = ui("Browser.tsx");
  assert.match(src, /const otherSize = window\.devicePixelRatio !== 1 \|\|/);
  assert.match(src, /bridge\.snapshot\(\{[^}]*\}, otherSize \? own : undefined\)/);
});

test("A window does what it is asked once, however often it is said, and says that it heard before it does it", () => {
  const src = ui("agentBrowser.ts");
  const [dropped, kept, told, done] = [/if \(heard\.has\(e\.id\)\) return;/, /heard\.add\(e\.id\);/, /value: \{ heard: true,/, /await h\(e\.op, args\)/].map((r) => src.search(r));
  assert.ok(dropped >= 0 && dropped < kept && kept < told && told < done, `${[dropped, kept, told, done]}`);
});
