/*
  Logins in Vault and filling one in the Browser (engine/src/vault-login.ts, agent-tools.ts, proxy.ts): who may ask, that every fill has
  its own yes, that a password goes only to a page of its own port, once, and that no tool of the agent's reads it back. The page here is
  a stand-in that answers as the Browser does; the real page is in desktop/test/login-fill.test.ts.
  Run with `node --test engine/test/vault-login.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { askingOf, emptyUsage, type Item, loginOrigin, madeUpPassword, passwordProblem, type ProviderInfo, siteOf, type Thread } from "../../contracts/src/index.ts";
import { AgentTools, linerTitle } from "../src/agent-tools.ts";
import { toolsFor, READS_ENV } from "../src/liner-tools.ts";
import { Proxies } from "../src/proxy.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { Vault } from "../src/vault.ts";
import { HIDDEN_IDLE_MS, letGo } from "../../ui/src/app/hidden-browsers.ts";
import { loginAnswered, loginWords, rowsOf, siteNote } from "../../ui/src/app/settings/vault-words.ts";

const PASSWORD = "Tide-pool+7731/x";
const SITE = "http://localhost:5173";
const KEY = { key: randomBytes(32).toString("base64") };
type Ask = Extract<Item, { kind: "approval" }>;
type Op = { id: string; op: string; args: Record<string, unknown> };

/** An engine with a Vault, and a Browser whose page answers from `page`; what was asked of it is in `ops`. */
function engine(home = mkdtempSync(join(tmpdir(), "lc-login-"))) {
  const store = new Store(home);
  for (const id of ["p", "q"]) if (!store.projects.some((p) => p.id === id)) store.putProject({ id, name: id === "p" ? "foreshore" : "site", path: home, git: false, createdAt: 1 });
  const tools = new AgentTools(store, process.env);
  const runtime = new Runtime(store, { PATH: process.env.PATH }, tools);
  runtime.providerInfo = [{ id: "claude", label: "Claude Code", available: true, adapter: true, login: "", models: [], supports: { approvals: true, resume: true, effort: true, plan: true } } as ProviderInfo];
  tools.host = runtime;
  tools.url = "http://127.0.0.1:7317";
  const vault = new Vault(store, { handed: KEY });
  vault.host = runtime;
  vault.watch(runtime.keys);
  runtime.vault = vault;
  tools.vault = vault;
  const proxies = new Proxies();
  vault.logins.holds = proxies;
  const ops: Op[] = [];
  const events: unknown[] = [];
  /** The page fetches what its ticket is for. */
  const take = (args: Record<string, unknown>) => (proxies as unknown as { fills: Map<string, { taken?: () => void }> }).fills.get(String(args.ticket))?.taken?.();
  const page: Record<string, (args: Record<string, unknown>) => unknown> = {
    form: () => ({ doc: "d1", path: "/login", port: 5173, part: "both" }),
    fill: (args) => (take(args), { user: true, password: true }),
    read: () => ({ doc: "d1", url: "/login", title: "Sign in", text: "Welcome back", controls: [], port: 5173 }),
    shown: () => ({ holds: false, text: "Welcome back" }),
    screenshot: () => "cGljdHVyZQ==",
  };
  store.on((e) => {
    events.push(e);
    if (e.type !== "agent.browser") return;
    ops.push(e as unknown as Op);
    setTimeout(() => {
      try {
        tools.reply(e.id, true, page[e.op === "open" || e.op === "click" ? "read" : e.op](e.args));
      } catch (err) {
        tools.reply(e.id, false, undefined, (err as Error).message);
      }
    }, 0);
  });
  const add = (id: string, over: Partial<Thread> = {}) => store.putThread({ id, projectId: "p", title: "Check the page", agent: "@claude:claude-opus-5-5", status: "idle", access: "full", turns: 0, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...over });
  const cards = (id = "t") => store.timeline(id).filter((x): x is Ask => x.kind === "approval");
  const card = async (id = "t") => {
    for (let i = 0; i < 200; i++) {
      const c = cards(id).find((x) => x.state === "asking");
      if (c) return c;
      await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error("no card came up");
  };
  const words = (r: { content: { type: string; text?: string }[]; isError?: boolean }) => r.content.map((c) => c.text ?? `(${c.type})`).join("\n");
  const login = (over: Partial<Parameters<Vault["logins"]["add"]>[0]> = {}) => vault.logins.add({ site: "localhost:5173", user: "keel-bot", password: PASSWORD, projects: ["p"], ...over });
  /** An ask answered with Fill. */
  const filled = async () => {
    const r = tools.call("t", "browser_login", {});
    const c = await card();
    vault.answer({ threadId: "t", itemId: c.id, how: "once", login: vault.view().logins[0].id }, c);
    return words(await r);
  };
  return { home, store, tools, runtime, vault, proxies, ops, events, page, add, card, cards, words, login, take, filled, done: () => (proxies.closeAll(), vault.stop(), runtime.shutdown()) };
}
const work = (botId: string) => ({ work: { botId, taskId: "k" } }) as Partial<Thread>;

test("a login is for one origin: https anywhere, or this computer, and never a plain http site", () => {
  const at = (s: string) => ("origin" in loginOrigin(s) ? (loginOrigin(s) as { origin: string }).origin : "no");
  assert.deepEqual(
    ["github.com", "https://GitHub.com/login?x=1", "https://git.example.com:8443", "localhost:5173", "5173", "http://127.0.0.1:3000/a", "http://[::1]:3000"].map(at),
    ["https://github.com", "https://github.com", "https://git.example.com:8443", SITE, SITE, "http://localhost:3000", "http://localhost:3000"],
  );
  for (const s of ["", "http://github.com", "ftp://github.com", "javascript:alert(1)", "file:///etc/hosts", "me:pw@github.com", "github", "http://localhost.evil.test", "not a site"]) assert.equal(at(s), "no", s);
  assert.deepEqual([siteOf("https://github.com"), siteOf(SITE)], ["github.com", "localhost:5173"]);
});

test("a password Liner Code couldn't hide from agents isn't kept: too short, or an ordinary word", () => {
  for (const p of ["", "12345", "password", "Sunshine", "two\nlines"]) assert.ok(passwordProblem(p), JSON.stringify(p));
  assert.equal(passwordProblem(PASSWORD), undefined);
  const e = engine();
  try {
    assert.throws(() => e.login({ password: "password" }), /ordinary word/);
    assert.deepEqual(e.vault.view().logins, []);
  } finally {
    e.done();
  }
});

test("a password is on disk only sealed, and no answer of Vault's, no event and no saved chat carries it", async () => {
  const e = engine();
  try {
    e.add("t");
    e.login();
    const [l] = e.vault.view().logins;
    e.vault.logins.update({ id: l.id, user: "keel", bots: "all" });
    const r = e.tools.call("t", "browser_login", { why: `I have ${PASSWORD} here` });
    const c = await e.card();
    e.vault.answer({ threadId: "t", itemId: c.id, how: "once", login: l.id }, c);
    const said = e.words(await r);
    e.vault.stop();
    await e.store.flush?.();
    const all = JSON.stringify([e.vault.view(), e.events, e.store.timeline("t"), said]);
    for (const form of [PASSWORD, encodeURIComponent(PASSWORD), Buffer.from(PASSWORD).toString("base64").slice(0, 12), "Tide-pool"]) assert.ok(!all.includes(form), form);
    const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
    for (const f of files(e.home)) assert.ok(!readFileSync(f, "latin1").includes("Tide-pool"), f);
    // And it opens again with its key, uses and all.
    const again = new Vault(new Store(e.home), { handed: KEY }).view().logins[0];
    assert.deepEqual([again.user, again.origin, again.bots, again.uses.length, again.uses[0].once], ["keel", SITE, "all", 1, true]);
    assert.ok(!("password" in again));
  } finally {
    e.done();
  }
});

test("every fill has its own yes, at Full access and for a bot too, and a plain Allow never gives it", async () => {
  const e = engine();
  try {
    e.add("t", work("keel"));
    e.login({ bots: ["keel"], mine: false });
    const id = e.vault.view().logins[0].id;
    for (let n = 1; n <= 2; n++) {
      const r = e.tools.call("t", "browser_login", {});
      const c = await e.card();
      assert.equal(e.ops.filter((o) => o.op === "fill").length, n - 1, "nothing is filled while the card waits");
      assert.throws(() => e.runtime.answer("t", c.id, true), /own yes/);
      assert.throws(() => e.runtime.answer("t", c.id, true, undefined, true), /own yes/, "nor a yes for good");
      assert.throws(() => e.vault.answer({ threadId: "t", itemId: c.id, how: "save", user: "x", password: PASSWORD }, c), /Pick the login/);
      assert.throws(() => e.vault.answer({ threadId: "t", itemId: c.id, how: "once", login: "log_other" }, c), /Pick the login/);
      assert.deepEqual([c.title, c.login!.botId, c.login!.logins, c.grants], ["Wants to sign in to localhost:5173", "keel", [{ id, user: "keel-bot" }], undefined]);
      e.vault.answer({ threadId: "t", itemId: c.id, how: "once", login: id }, c);
      assert.match(e.words(await r), /filled the user name and password of keel-bot.*pressed nothing/s);
      assert.equal(e.ops.filter((o) => o.op === "fill").length, n);
    }
    assert.equal(e.cards().length, 2);
  } finally {
    e.done();
  }
});

test("a session or a bot's work at Read only can't ask, and one that went to Read only while its card waited gets nothing", async () => {
  const e = engine();
  try {
    e.login({ bots: "all" });
    const id = e.vault.view().logins[0].id;
    e.add("r", { access: "read" });
    const no = await e.tools.call("r", "browser_login", {});
    assert.ok(no.isError && /only reads/.test(e.words(no)));
    assert.ok(!toolsFor({ [READS_ENV]: "1" }).some((t) => t.name === "browser_login"), "and one that reads for good isn't offered it");
    assert.ok(toolsFor({}).some((t) => t.name === "browser_login"));
    e.add("t");
    const r = e.tools.call("t", "browser_login", {});
    const c = await e.card();
    e.store.patchThread("t", { access: "read" });
    e.vault.answer({ threadId: "t", itemId: c.id, how: "once", login: id }, c);
    assert.match(e.words(await r), /nothing was|so nothing/);
    assert.equal(e.ops.filter((o) => o.op === "fill").length, 0);
  } finally {
    e.done();
  }
});

test("a bot asks only for a login it was given, and a session only where the login may be used", async () => {
  const e = engine();
  try {
    e.login({ bots: ["keel"], mine: false });
    e.add("mine");
    e.add("pilot", work("pilot"));
    e.add("elsewhere", { ...work("keel"), projectId: "q" });
    for (const id of ["mine", "pilot", "elsewhere"]) {
      const r = await e.tools.call(id, "browser_login", {});
      assert.ok(r.isError && /Settings › Vault/.test(e.words(r)), id);
      assert.ok(!e.words(r).includes("keel-bot"), "and the user name isn't said");
      assert.equal(e.cards(id).length, 0);
    }
    // A bot's chat, a side chat, a security scan, another computer's session and a team's worker never ask at all.
    for (const [id, over] of [["chat", { bot: "keel" }], ["side", { sideOf: "mine" }], ["scan", { security: { kind: "scan", scan: "s" } }]] as [string, Partial<Thread>][]) {
      e.add(id, over);
      assert.equal((await e.tools.call(id, "browser_login", {})).isError, true, id);
      assert.equal(e.cards(id).length, 0, id);
    }
  } finally {
    e.done();
  }
});

test("only the exact origin counts: another port's page isn't offered the login, and Liner Code's own page is never filled", async () => {
  const e = engine();
  try {
    e.add("t");
    e.login({ site: "https://localhost:5173" });
    e.login({ site: "localhost:5174" });
    const r = e.tools.call("t", "browser_login", {});
    const c = await e.card();
    assert.deepEqual(c.login!.logins, [], "neither another scheme nor another port is this site");
    e.vault.answer({ threadId: "t", itemId: c.id, how: "no" }, c);
    assert.match(e.words(await r), /said no/);
    e.page.form = () => ({ doc: "d1", path: "/", port: 7317, part: "both" });
    assert.match(e.words(await e.tools.call("t", "browser_login", {})), /Liner Code's own page/);
    e.page.form = () => ({ doc: "", path: "/index.html", part: null });
    assert.match(e.words(await e.tools.call("t", "browser_login", {})), /file of the folder/);
    e.page.form = () => ({ doc: "d1", path: "/", port: 5173, part: null, why: "This page asks for a new password, which isn't a sign-in" });
    assert.match(e.words(await e.tools.call("t", "browser_login", {})), /new password/);
    assert.equal(e.cards().length, 1);
  } finally {
    e.done();
  }
});

test("with no login for the site the person is told, and one they add on the card is kept for that project and filled", async () => {
  const e = engine();
  try {
    e.add("t", work("keel"));
    const r = e.tools.call("t", "browser_login", { why: "To read the reviews" });
    const c = await e.card();
    assert.deepEqual([c.login!.logins, c.login!.reason, c.login!.project], [[], "To read the reviews", "foreshore"]);
    assert.throws(() => e.vault.answer({ threadId: "t", itemId: c.id, how: "save", user: "keel-bot", password: "short" }, c), /couldn't hide/);
    assert.equal(e.cards()[0].state, "asking", "a wrong password leaves the card up");
    e.vault.answer({ threadId: "t", itemId: c.id, how: "save", user: "keel-bot", password: PASSWORD }, c);
    assert.match(e.words(await r), /filled/);
    const [l] = e.vault.view().logins;
    assert.deepEqual([l.origin, l.user, l.projects, l.bots, l.mine], [SITE, "keel-bot", ["p"], ["keel"], false]);
    assert.equal(e.cards()[0].login!.as, "keel-bot");
    assert.ok(!JSON.stringify(e.store.timeline("t")).includes(PASSWORD));
  } finally {
    e.done();
  }
});

test("a no holds for the turn, and a login removed while its card waited fills nothing", async () => {
  const e = engine();
  try {
    e.add("t");
    e.login();
    const id = e.vault.view().logins[0].id;
    let r = e.tools.call("t", "browser_login", {});
    let c = await e.card();
    e.vault.logins.remove({ id });
    assert.throws(() => e.vault.answer({ threadId: "t", itemId: c.id, how: "once", login: id }, c), /isn't in Vault any more/);
    e.vault.answer({ threadId: "t", itemId: c.id, how: "no" }, c);
    await r;
    assert.match(e.words(await e.tools.call("t", "browser_login", {})), /Don't ask again/);
    assert.equal(e.cards().length, 1);
    // The next turn may ask again.
    e.store.putItem("t", { kind: "turn", id: "x", turn: 1, at: 1, status: "done" } as Item);
    r = e.tools.call("t", "browser_login", {});
    c = await e.card();
    e.vault.answer({ threadId: "t", itemId: c.id, how: "no" }, c);
    await r;
    assert.equal(e.ops.filter((o) => o.op === "fill").length, 0);
  } finally {
    e.done();
  }
});

test("a page that moved on since the yes says so to the agent, with nothing held for it any more", async () => {
  const e = engine();
  try {
    e.add("t");
    e.login();
    e.page.fill = () => {
      throw new Error("The page changed since the person said yes.");
    };
    const r = e.tools.call("t", "browser_login", {});
    const c = await e.card();
    e.vault.answer({ threadId: "t", itemId: c.id, how: "once", login: e.vault.view().logins[0].id }, c);
    const said = await r;
    assert.ok(said.isError && /wasn't filled: The page changed/.test(e.words(said)));
    assert.equal(e.vault.view().logins[0].uses.length, 0, "and it isn't noted as used");
    assert.equal((e.proxies as unknown as { fills: Map<string, unknown> }).fills.size, 0);
    const { args } = e.ops.find((o) => o.op === "fill")!;
    assert.deepEqual({ ...args, ticket: "" }, { doc: "d1", path: "/login", port: 5173, ticket: "" }, "the window is handed the page to fill and a ticket, never the login");
  } finally {
    e.done();
  }
});

const post = (url: string, headers: Record<string, string>, method = "POST") =>
  new Promise<{ status: number; body: string }>((ok, no) => {
    request(url, { method, headers }, (r) => {
      let body = "";
      r.on("data", (c) => (body += c));
      r.on("end", () => ok({ status: r.statusCode ?? 0, body }));
    })
      .on("error", no)
      .end();
  });

test("what a fill types is handed over once, to a page of its own port, and the dev server is never asked for it", async () => {
  const seen: string[] = [];
  const servers = await Promise.all([1, 2].map(() => new Promise<import("node:http").Server>((ok) => { const s = createServer((q, r) => (seen.push(`${q.url} ${JSON.stringify(q.headers)}`), r.end("ok"))); s.listen(0, "127.0.0.1", () => ok(s)); })));
  const [a, b] = servers.map((s) => (s.address() as AddressInfo).port);
  const proxies = new Proxies();
  try {
    const [pa, pb] = [await proxies.url(a), await proxies.url(b)];
    const what = { user: "keel-bot", password: PASSWORD };
    const from = (page: string, ticket: string, over: Record<string, string> = {}) => ({ origin: page, "x-liner-fill": ticket, "sec-fetch-site": "same-origin", ...over });
    const good = proxies.hold(a, what);
    assert.deepEqual(JSON.parse((await post(`${pa}/__liner/fill`, from(pa, good))).body), what);
    assert.equal((await post(`${pa}/__liner/fill`, from(pa, good))).status, 404, "a second time");
    const wrong: [string, (t: string) => Promise<{ status: number; body: string }>][] = [
      ["another port's page", (t) => post(`${pb}/__liner/fill`, from(pb, t))],
      ["another origin", (t) => post(`${pa}/__liner/fill`, from("http://localhost:1", t))],
      ["a frame of another site", (t) => post(`${pa}/__liner/fill`, from(pa, t, { "sec-fetch-site": "cross-site" }))],
      ["no origin", (t) => post(`${pa}/__liner/fill`, { "x-liner-fill": t })],
      ["a GET", (t) => post(`${pa}/__liner/fill`, from(pa, t), "GET")],
    ];
    for (const [name, ask] of wrong) {
      const t = proxies.hold(a, what);
      const r = await ask(t);
      assert.deepEqual([r.status, r.body], [404, ""], name);
      assert.equal((await post(`${pa}/__liner/fill`, from(pa, t))).status, 404, `${name} uses the ticket up`);
    }
    const dropped = proxies.hold(a, what);
    proxies.drop(dropped);
    assert.equal((await post(`${pa}/__liner/fill`, from(pa, dropped))).status, 404);
    assert.deepEqual(seen, []);
  } finally {
    proxies.closeAll();
    for (const s of servers) s.close();
  }
});

test("while the page still holds the password no tool tells what it shows: only where it is and what can be pressed", async () => {
  const e = engine();
  try {
    e.add("t");
    e.login();
    e.page.read = () => ({ url: "/login", title: "Sign in", text: "something of the page", holds: true, port: 5173, errors: ["a console line"], controls: [{ n: 1, tag: "input[text]", label: "Password", value: PASSWORD }, { n: 2, tag: "button", label: "Sign in" }] });
    for (const [tool, args] of [["browser_read", {}], ["browser_click", { target: "2" }], ["browser_open", { url: "5173" }]] as [string, Record<string, unknown>][]) {
      const said = e.words(await e.tools.call("t", tool, args));
      assert.match(said, /2\. button "Sign in"/, tool);
      for (const no of [PASSWORD, "something of the page", "a console line"]) assert.ok(!said.includes(no), `${tool}: ${no}`);
    }
  } finally {
    e.done();
  }
});

test("once a login was filled a picture comes only with a look before it and one after it, of one page, that found no password", async () => {
  const e = engine();
  try {
    e.add("t");
    e.login();
    assert.match(e.words(await e.tools.call("t", "browser_screenshot", {})), /\(image\)/);
    assert.deepEqual(e.ops.at(-1)!.args, {}, "nothing is looked through before a login was ever filled");
    await e.filled();
    const clean = { doc: "d1", holds: false, text: "Welcome" };
    const shows = async (...looks: unknown[]) => {
      e.page.screenshot = () => ({ png: "cGljdHVyZQ==", port: 5173, looks });
      const n = e.ops.length;
      const said = e.words(await e.tools.call("t", "browser_screenshot", {}));
      assert.equal(e.ops.length, n + 1, "one request, so one window looks and takes it");
      assert.equal(e.ops.at(-1)!.args.look, true);
      return said.includes("(image)");
    };
    assert.equal(await shows([clean, clean]), true);
    assert.equal(await shows(), false, "a window that looked at nothing");
    assert.equal(await shows([{ ...clean, holds: true }, clean]), false, "a field holds it");
    assert.equal(await shows([clean, { ...clean, text: `Your password is ${PASSWORD}` }]), false, "it came up as the picture was taken");
    assert.equal(await shows([{ ...clean, text: [...PASSWORD].join("\n") }, clean]), false, "shown a letter at a time");
    assert.equal(await shows([{ ...clean, cut: true }, clean]), false, "more than could be looked through");
    assert.equal(await shows([clean, { ...clean, doc: "d2" }]), false, "another page came in between");
    assert.equal(await shows([{ ...clean, blind: true }, clean]), false, "a part of it can't be looked into");
    assert.equal(await shows([clean, clean], [clean, { ...clean, text: PASSWORD }]), false, "nor may the page drawn out of sight for it");
    // On a site no login was filled on, an embed is no reason to refuse.
    e.page.screenshot = () => ({ png: "cGljdHVyZQ==", port: 4000, looks: [[{ ...clean, blind: true }, { ...clean, blind: true }]] });
    assert.match(e.words(await e.tools.call("t", "browser_screenshot", {})), /\(image\)/);
    // Replaced or removed, the old one is still looked for.
    e.vault.logins.remove({ id: e.vault.view().logins[0].id });
    assert.equal(await shows([{ ...clean, text: PASSWORD }, clean]), false);
    assert.equal(await shows([{ ...clean, blind: true }, clean]), false);
  } finally {
    e.done();
  }
});

test("on a page a login was filled into, a target is only what Liner Code listed, by its number or its name, and nothing else reaches the page", async () => {
  const e = engine();
  try {
    e.add("t");
    e.login();
    const controls = [{ n: 1, tag: "input[text]", label: "Email" }, { n: 2, tag: "input[password]", label: "Password" }, { n: 3, tag: "button", label: "Sign in" }, { n: 4, tag: "button", label: "More" }, { n: 5, tag: "a", label: "More" }, { n: 6, tag: "button", label: `go ${PASSWORD}` }];
    e.page.read = () => ({ doc: "d1", url: "/login", title: "Sign in", text: "x", port: 5173, controls, canvases: [{ selector: "#game", width: 1, height: 1, shown: "1" }], ...(e.ops.some((o) => o.op === "fill") ? { filled: true } : {}) });
    e.page.press = e.page.type = e.page.read;
    await e.tools.call("t", "browser_open", { url: "5173" });
    await e.tools.call("t", "browser_click", { target: "button.primary" });
    assert.equal(e.ops.at(-1)!.args.target, "button.primary", "before a fill a selector is as good as ever");
    await e.filled();
    const refusals = new Set<string>();
    for (const target of ['#pw[value^="T"]', '#pw[value^="X"]', '#pw[\\76 alue^="T"]', 'form:has([value^="T"])', "input", "Sign", "go Tide-p", "go Tide-q", "9", "More"])
      for (const [tool, more] of [["browser_press", { key: "Shift" }], ["browser_click", {}], ["browser_type", { text: "a" }]] as [string, object][]) {
        const n = e.ops.length;
        const r = await e.tools.call("t", tool, { target, ...more });
        assert.equal(r.isError, true, `${tool} ${target}`);
        assert.equal(e.ops.length, n, `${tool} ${target}: the page isn't even asked`);
        refusals.add(e.words(r));
      }
    assert.equal(refusals.size, 1, "and the words are the same whatever was asked");
    assert.match([...refusals][0], /a number from browser_read's list, or a name exactly/);
    const sent = async (tool: string, args: object) => (await e.tools.call("t", tool, args as Record<string, unknown>), e.ops.at(-1)!.args);
    assert.deepEqual([(await sent("browser_click", { target: "3" })).n, (await sent("browser_click", { target: "sign in" })).n, (await sent("browser_click", { target: '3. button "Sign in"' })).n, (await sent("browser_press", { key: "Enter", target: 'a "More"' })).n, (await sent("browser_type", { target: "Email", text: "x" })).n], [3, 3, 3, 5, 1]);
    assert.deepEqual([e.ops.at(-1)!.args.doc, e.ops.at(-1)!.args.target], ["d1", undefined], "by its number, for the page it was a list of");
    assert.equal((await sent("browser_click", { target: "#game", x: 1, y: 1 })).canvas, 0);
    assert.equal((await sent("browser_click", { target: "go •••• [password for localhost:5173]" })).n, 6, "a name is the one the agent was told, the password out of it");
    // Another page: selectors again, unless a known password is somewhere in it.
    e.page.read = () => ({ doc: "d2", url: "/home", title: "Home", text: "x", port: 5173, controls });
    await e.tools.call("t", "browser_read", {});
    assert.equal((await sent("browser_click", { target: ".menu" })).target, ".menu");
    e.page.shown = () => ({ doc: "d2", text: `<input type="hidden" value="${PASSWORD}">` });
    const r = await e.tools.call("t", "browser_click", { target: '[value^="T"]' });
    assert.ok(r.isError && refusals.has(e.words(r)));
    assert.deepEqual(e.ops.at(-1)!.args, { tags: true });
  } finally {
    e.done();
  }
});

test("a search of a server's log, its errors and its count go by lines with every value out already, so none can be asked for a letter at a time", async () => {
  const e = engine();
  try {
    e.add("t");
    e.login();
    e.vault.add({ name: "STRIPE_TEST_KEY", value: "sk_test_51HxYzAbCdEf", projects: [] });
    const long = `${"x".repeat(395)}${PASSWORD}`;
    e.tools.launch = { entry: () => ({}), logs: () => ({ running: true, lines: [`POST {"password":"${PASSWORD}"}`, "key sk_test_51HxYzAbCdEf error", long, "ready"] }) } as unknown as AgentTools["launch"];
    const logs = async (args: object) => e.words(await e.tools.call("t", "server_logs", { name: "web", ...args }));
    for (const search of ["Tide", "Tide-pool", PASSWORD, "sk_test_51", "sk_test_51HxYzAbCdEf"]) assert.match(await logs({ search }), /No lines match/, search);
    // Nor a guess it had printed: the mark of what was hidden isn't something to search for.
    for (const search of ["••••", "•", "password for localhost", "STRIPE_TEST_KEY"]) assert.match(await logs({ search }), /No lines match/, search);
    assert.match(await logs({ search: "POST" }), /POST \{"password":"••••/);
    const all = await logs({});
    for (const part of ["Tide", "7731", "HxYz"]) assert.ok(!all.includes(part), `${part}: also where the line is cut`);
    assert.match(await logs({ errors: true }), /key •••• STRIPE_TEST_KEY error/);
    e.tools.launch = { entry: () => ({}), logs: () => ({ running: true, lines: [] }) } as unknown as AgentTools["launch"];
    assert.match(await logs({}), /No output/);
  } finally {
    e.done();
  }
});

test("what an agent is answered hides a value only where it stands whole, so printing the start of one and a guess tells nothing", async () => {
  const e = engine();
  try {
    e.add("t");
    e.login();
    // An agent that has eight letters right, and tries the next: both answers read alike.
    for (const guess of ["Tide-pool+7", "Tide-pool+8"]) {
      e.page.read = () => ({ url: "/a", title: "A", text: `it is ${guess}`, controls: [{ n: 1, tag: "input[text]", label: "Email", value: guess }], port: 5173 });
      const said = e.words(await e.tools.call("t", "browser_read", {}));
      assert.ok(said.includes(`it is ${guess}`) && said.includes(`= "${guess}"`), guess);
    }
    assert.ok(e.vault.hide("it is Tide-pool+7").includes("••••"), "a saved chat still hides one that was cut short");
  } finally {
    e.done();
  }
});

test("while Vault holds anything, a page that has one of its values anywhere takes only listed targets, with no login ever filled", async () => {
  const e = engine();
  try {
    e.add("t");
    e.page.read = () => ({ doc: "d1", url: "/s", title: "API settings", text: "x", port: 5173, controls: [{ n: 1, tag: "input[password]", label: "Key" }] });
    e.page.press = e.page.read;
    await e.tools.call("t", "browser_open", { url: "5173" });
    await e.tools.call("t", "browser_press", { key: "Shift", target: "#k" });
    assert.ok(!e.ops.some((o) => o.op === "shown"), "with nothing in Vault nothing is looked through");
    e.vault.add({ name: "REV_SHORT", value: "rk-Oyster7-Lagoon5-Marsh3-Q9", projects: ["q"] });
    e.page.shown = () => ({ doc: "d1", text: '<input id="k" type="password" value="rk-Oyster7-Lagoon5-Marsh3-Q9">' });
    const answers = new Set<string>();
    for (const target of ['#k[value^="rk-O"]', '#k[value^="rk-X"]', "#k", "rk-O"]) answers.add(e.words(await e.tools.call("t", "browser_press", { key: "Shift", target })));
    assert.equal(answers.size, 1);
    assert.match([...answers][0], /has a value from the person's Vault in it/);
    assert.equal(e.ops.filter((o) => o.op === "press").length, 1, "the page isn't asked again");
    await e.tools.call("t", "browser_press", { key: "Shift", target: "Key" });
    assert.equal(e.ops.at(-1)!.args.n, 1);
    e.page.shown = () => ({ doc: "d1", text: "nothing of it" });
    await e.tools.call("t", "browser_press", { key: "Shift", target: "#k" });
    assert.equal(e.ops.at(-1)!.args.target, "#k");
  } finally {
    e.done();
  }
});

test("a made-up password is long, mixed and one Liner Code can hide, and no two are the same", () => {
  const made = new Set(Array.from({ length: 200 }, () => madeUpPassword()));
  assert.equal(made.size, 200);
  for (const p of made) assert.ok(p.length === 20 && passwordProblem(p) === undefined && /^[A-Za-z2-9]+$/.test(p), p);
});

test("a page fetched with no window has the password out before its text is cut to size", async () => {
  const e = engine();
  const server = createServer((_q, r) => r.end(`<title>t</title><body>${"a".repeat(7990)}${PASSWORD}</body>`));
  try {
    e.add("t");
    e.login();
    const port = await new Promise<number>((ok) => server.listen(0, "127.0.0.1", () => ok((server.address() as AddressInfo).port)));
    e.page.read = () => {
      throw new Error("This session isn't open in Liner Code.");
    };
    e.tools.lateMs = 10;
    const said = e.words(await e.tools.call("t", "browser_open", { url: `localhost:${port}` }));
    assert.match(said, /a••••/);
    assert.ok(!said.includes("Tide"), said.slice(-200));
  } finally {
    server.close();
    e.done();
  }
});

test("a login counts as used from the moment the page has it, and the agent hears that it may have been filled", async () => {
  const e = engine();
  try {
    e.add("t");
    e.login();
    e.page.fill = (args) => {
      e.take(args);
      throw new Error("The page didn't answer.");
    };
    const r = e.tools.call("t", "browser_login", {});
    const c = await e.card();
    e.vault.answer({ threadId: "t", itemId: c.id, how: "once", login: e.vault.view().logins[0].id }, c);
    assert.match(e.words(await r), /may have been filled/);
    assert.equal(e.vault.view().logins[0].uses.length, 1, "Vault's list says so");
    assert.equal(e.vault.logins.used, true, "and pictures are looked through from here on");
    const n = e.ops.length;
    assert.equal((await e.tools.call("t", "browser_click", { target: "#pw" })).isError, true);
    assert.equal(e.ops.length, n, "and only listed targets are taken");
  } finally {
    e.done();
  }
});

test("a page that goes before it says what it typed is told as one that may have been filled, never as an error of ours", async () => {
  for (const fetched of [true, false]) {
    const e = engine();
    try {
      e.add("t");
      e.login();
      // The page took it up and another one loaded before its answer: the window has none to give (browser-page.ts).
      e.page.fill = (args) => (fetched && e.take(args), undefined);
      const r = e.tools.call("t", "browser_login", {});
      const c = await e.card();
      e.vault.answer({ threadId: "t", itemId: c.id, how: "once", login: e.vault.view().logins[0].id }, c);
      const said = e.words(await r);
      assert.doesNotMatch(said, /Cannot read|undefined/);
      if (fetched) assert.match(said, /may have been filled\. Look with browser_read before you do anything else, and don't ask for it again/);
      else assert.match(said, /^The login wasn't filled: The page loaded again/);
    } finally {
      e.done();
    }
  }
});

test("a session an outside app started can't ask to sign in", async () => {
  const e = engine();
  try {
    e.login({ bots: "all" });
    e.add("app", { startedBy: { app: "x", label: "Grok Bot" } as unknown as Thread["startedBy"] });
    const r = await e.tools.call("app", "browser_login", {});
    assert.ok(r.isError && /outside Liner Code started this session/.test(e.words(r)));
    assert.equal(e.cards("app").length, 0);
  } finally {
    e.done();
  }
});

test("with a session open in two windows, the one that told of the page is the one asked again, until another page is opened", async () => {
  const e = engine();
  try {
    e.add("t");
    e.page.read = () => ({ doc: "d1", by: "w1", url: "/", title: "A", text: "x", controls: [], port: 5173 });
    await e.tools.call("t", "browser_open", { url: "5173" });
    assert.equal(e.ops.at(-1)!.args.by, undefined, "opening is asked of all of them");
    await e.tools.call("t", "browser_read", {});
    assert.equal(e.ops.at(-1)!.args.by, "w1");
    // That window was closed: whichever has the session now.
    e.tools.lateMs = 10;
    const read = e.page.read;
    e.page.read = (args) => {
      if (args.by) throw new Error("That page isn't open in Liner Code here.");
      return { ...(read(args) as object), by: "w2" };
    };
    await e.tools.call("t", "browser_read", {});
    e.page.read = read;
    await e.tools.call("t", "browser_read", {});
    assert.equal(e.ops.at(-1)!.args.by, "w2");
  } finally {
    e.done();
  }
});

test("what the Browser's tools and a server's log answer has the password out, whole, though the text is cut to size", async () => {
  const e = engine();
  try {
    e.add("t");
    e.login();
    const text = `${"a ".repeat(5996)}${PASSWORD} end`;
    e.page.read = () => ({ url: `/home?p=${encodeURIComponent(PASSWORD)}`, title: PASSWORD, text, port: 5173, errors: [`bad login ${PASSWORD}`], controls: [{ n: 1, tag: "input[text]", label: `was ${PASSWORD}`, value: `${"b".repeat(72)}${PASSWORD}` }] });
    const said = e.words(await e.tools.call("t", "browser_read", {}));
    for (const part of ["Tide-pool", "Tide", "7731"]) assert.ok(!said.includes(part), part);
    assert.match(said, /•••• \[password for localhost:5173\]/);
  } finally {
    e.done();
  }
});

test("a sign-in that waits reads as one in the lists, and its step as asking, not as using the Browser", () => {
  assert.equal(askingOf({ kind: "approval", tool: "browser_login", title: "", fields: [], login: { origin: SITE } }), "Sign in to localhost:5173?");
  assert.equal(linerTitle("browser_login", {}), "Ask to sign in on the page in the Browser");
});

test("a page kept out of sight for a bot stays while its sign-in waits for the person, and goes after two quiet minutes otherwise", () => {
  const used = new Map([["asks", 0], ["idle", 0], ["busy", 10]]);
  assert.deepEqual(letGo(used, HIDDEN_IDLE_MS + 5, (id) => id === "asks"), ["idle"]);
});

test("the card says whose login goes where, once, and that a page of this computer can be read by whoever writes its code", () => {
  const ask = { origin: SITE, logins: [{ id: "a", user: "keel-bot" }], part: "both" as const, project: "foreshore" };
  const w = loginWords(ask, "Keel", "keel-bot");
  assert.deepEqual([w.title, w.stands], ["Keel wants to sign in to", "Login from your Vault"]);
  assert.match(w.line, /your keel-bot login into the page itself, this once\. Keel isn't told the password/);
  assert.match(w.here!, /can read what is typed into it, Keel included/);
  const web = loginWords({ ...ask, origin: "https://github.com" }, "Keel");
  assert.match(web.line, /won't fill it on a page that only looks like github\.com/);
  assert.equal(web.here, undefined);
  assert.equal(loginWords({ ...ask, logins: [] }, "Keel").stands, "Not in your Vault");
  assert.match(siteNote("https://github.com", "this Mac"), /opens only pages on this Mac for now\. On a bot's computer you can fill this one in while you have control/);
  assert.deepEqual(loginAnswered("approved", { ...ask, as: "keel-bot" }), { before: "You said yes to signing in to", after: "once, as keel-bot" });
  const row = { id: "a", origin: SITE, user: "keel-bot", projects: [], bots: [], mine: true, createdAt: 1, uses: [] };
  assert.deepEqual([rowsOf([], [], "login", "", [row]).length, rowsOf([], [], "all", "keel", [row]).length, rowsOf([], [], "env", "", [row]).length], [1, 1, 0]);
});
