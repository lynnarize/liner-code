/*
  A sign-in page of the web inside the window (signin-page.ts), where a person types a password into somebody else's page: in real
  Electron, the shell as it ships on a throwaway home, against sites that are all one server on this computer. What is held here is what
  the page can't do, by trying it: reach the engine, know the app, open a window, take a file, get a permission, leave something behind,
  or have what is typed in it seen. The rules by themselves (signin-rules.ts) are first, and need no Electron.
*/
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "../../engine/test/temp.ts";
import { join } from "node:path";
import { before, test } from "node:test";
import { comesBack, hostOf, mayLoad, mayShow, needsBrowser, ownerOf, placeIn, plainAgent, standInOf } from "../src/signin-rules.ts";

const here = import.meta.dirname;
const src = (f: string) => readFileSync(join(here, `../src/${f}`), "utf8");

/* ---------- The rules ---------- */

test("A sign-in page loads https from sites of the web by their names, and nothing from this computer or its network, however that is written", () => {
  for (const u of ["https://composio.dev/x", "https://connect.composio.dev:8443/", "wss://slack.com/live", "data:image/png;base64,AA", "blob:https://notion.so/1"]) assert.ok(mayLoad(u), u);
  for (const u of ["http://notion.so/", "ws://notion.so/", "https://localhost/", "https://localhost./", "https://a.localhost/", "https://127.0.0.1/", "https://127.1/", "https://0x7f.1/", "https://2130706433/", "https://[::1]/", "https://[::ffff:127.0.0.1]/", "https://192.168.1.4/", "https://8.8.8.8/", "https://printer.local/", "https://nas/", "https://wiki.corp/", "https://x.internal/", "https://router.home.arpa/", "https://me:pw@notion.so/", "file:///etc/hosts", "ftp://notion.so/", "chrome://gpu", "slack://open", "javascript:1", "", "nonsense"]) assert.ok(!mayLoad(u), u);
  // A page it wrote itself has an address that says nothing of whose it is, so it never stands under one.
  for (const u of ["data:text/html,x", "blob:https://notion.so/1", "wss://slack.com/"]) assert.ok(!mayShow(u), u);
  assert.ok(mayShow("https://notion.so/"));
});

test("A stand-in on this computer is let in by its own address alone, in a copy run from source, and never in an app as it ships", () => {
  const env = { LINER_COMPOSIO_URL: "http://127.0.0.1:7815/mcp" };
  assert.equal(standInOf(env, false), "http://127.0.0.1:7815");
  assert.equal(standInOf(env, true), "", "packaged");
  for (const u of [undefined, "", "http://localhost:7815/", "https://127.0.0.1:1/", "http://192.168.0.2/", "http://a:b@127.0.0.1:1/"]) assert.equal(standInOf({ LINER_COMPOSIO_URL: u }, false), "", String(u));
  assert.ok(mayShow("http://127.0.0.1:7815/link/1", "http://127.0.0.1:7815"));
  for (const u of ["http://127.0.0.1:7317/", "http://localhost:7815/", "https://127.0.0.1:7815/"]) assert.ok(!mayLoad(u, "http://127.0.0.1:7815"), u);
});

test("A sign-in comes back to one address of the engine's alone, and what gets to Google goes on in the browser", () => {
  const engine = "http://127.0.0.1:7317";
  assert.ok(comesBack(`${engine}/apps/signed-in?code=1&state=2`, engine));
  for (const u of [`${engine}/`, `${engine}/rpc`, `${engine}/apps/signed-in/x`, "http://127.0.0.1:7318/apps/signed-in", "http://localhost:7317/apps/signed-in", "https://127.0.0.1:7317/apps/signed-in", "https://evil.example.com/apps/signed-in"]) assert.ok(!comesBack(u, engine), u);
  assert.ok(!comesBack("http://127.0.0.1:7317/apps/signed-in", ""));
  for (const u of ["https://accounts.google.com/o/oauth2/v2/auth?x", "https://accounts.google.co.id/", "https://accounts.youtube.com/x"]) assert.ok(needsBrowser(u), u);
  for (const u of ["https://accounts.google.com.evil.example/", "https://notaccounts.google.com/", "https://www.google.com/", "https://slack.com/accounts.google.com", "http://accounts.google.com/"]) assert.ok(!needsBrowser(u), u);
});

test("The address over the page is its whole host, in the letters that tell a look-alike from the real one", () => {
  assert.equal(hostOf("https://user.slack.com/a?token=1#x"), "user.slack.com");
  assert.equal(hostOf("https://notion.so:8443/"), "notion.so:8443");
  assert.equal(hostOf("https://nоtion.so/"), "xn--ntion-jye.so", "a Cyrillic letter in place of the o");
  for (const u of ["data:text/html,x", "about:blank", "blob:https://notion.so/1", ""]) assert.equal(hostOf(u), "", u);
});

test("A page is named only where its address and its frame's own origin say the same site", () => {
  assert.equal(ownerOf("https://bank.example.org/login?x=1", "https://bank.example.org"), "bank.example.org");
  assert.equal(ownerOf("https://bank.example.org:8443/", "https://bank.example.org:8443"), "bank.example.org:8443");
  for (const [url, origin] of [["about:blank", "https://evil.example.com"], ["", "https://evil.example.com"], ["https://bank.example.org/", "null"], ["https://bank.example.org/", "https://evil.example.com"], ["https://bank.example.org/", ""], ["blob:https://bank.example.org/1", "https://bank.example.org"], ["data:text/html,x", "null"], ["about:srcdoc", "https://bank.example.org"]]) assert.equal(ownerOf(url, origin), "", `${url} of ${origin}`);
});

test("The page stands where the pop-up left room for it, at the window's zoom and never past the window", () => {
  const size = { width: 1280, height: 820 };
  assert.deepEqual(placeIn({ x: 426, y: 250.4, width: 428, height: 372 }, 1, size), { x: 426, y: 250, width: 428, height: 372 });
  assert.deepEqual(placeIn({ x: 100, y: 100, width: 200, height: 100 }, 1.5, size), { x: 150, y: 150, width: 300, height: 150 });
  assert.deepEqual(placeIn({ x: -50, y: 700, width: 4000, height: 4000 }, 1, size), { x: 0, y: 700, width: 1280, height: 120 });
  for (const r of [{ x: 0, y: 0, width: 0, height: 10 }, { x: 2000, y: 0, width: 10, height: 10 }, { x: NaN, y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: Infinity, height: 10 }]) assert.equal(placeIn(r, 1, size), undefined);
});

test("A site is told which browser draws it and not which program it is in", () => {
  assert.equal(plainAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Liner Code/0.3.5 Chrome/152.0.7977.167 Electron/44.9.3 Safari/537.36"), "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.7977.167 Safari/537.36");
});

test("Of what is pressed in a sign-in page the shell knows Escape alone, and has no ear for its console, puts no script in it, and has no picture and no debugger", () => {
  const code = src("signin-page.ts").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  for (const no of ["before-mouse-event", "console-message", "executeJavaScript", "insertCSS", "insertText", "sendInputEvent", "capturePage", "beginFrameSubscription", ".debugger", "openDevTools", "devtools-", "preload", "context-menu", "selectionText", "console.", "getURL", "getTitle", "page-title"]) assert.ok(!code.includes(no), no);
  assert.match(code, /devTools: false/);
  // One look at each key, for its name against that one, and nothing else of it.
  assert.equal(code.match(/input-event/g)!.length, 1);
  assert.match(code, /wc\.on\("before-input-event", \(_e, k\) => \{\s*if \(k\.key === "Escape" && k\.type === "keyDown" && !k\.isComposing && on\(\)\) setImmediate/);
  assert.deepEqual([...new Set(code.match(/\bk\.\w+/g))].sort(), ["k.isComposing", "k.key", "k.type"]);
  // What it tells the app's page is these words and no other.
  assert.match(code, /return \{ id: s\.id, host, nameless: Boolean\(top\?\.drawn\) && !host, loading: top\?\.loading \?\? false, over: s\.pages\.length > 1, \.\.\.\(left \? \{ left \} : \{\}\) \};/);
  // Whose page it is, is asked of its frame in that moment, and kept nowhere.
  assert.match(code, /const \{ url, origin \} = p\.wc\.mainFrame;\s*return ownerOf\(url, origin\);/);
  assert.doesNotMatch(code, /\bp\.host\b/);
});

/* ---------- In Electron ---------- */

const require = createRequire(import.meta.url);
const electron = (() => {
  try {
    return require("electron") as string;
  } catch {
    return "";
  }
})();
const openssl = spawnSync("openssl", ["version"], { encoding: "utf8" }).status === 0;
const noDisplay = process.platform === "linux" && !process.env.DISPLAY;
const skip = !electron || !existsSync(electron) ? "Electron isn't installed" : noDisplay ? "no display for Electron" : !openssl ? "no openssl to make a certificate with" : false;
const opts = { skip };

const DIALOG = `
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ConnectApps } from "./bots/apps/Connect";
import { ModelTag } from "./ui";
import "./app.css";
import "./settings.css";
import "./agentic.css";
import "./settings/pictures.css";
function All() {
  const [ask, set] = useState(null);
  Object.assign(self, { openIt: (a) => set({ ...a }), closeIt: () => set(null) });
  return (
    <div className="l-root l-scope">
      <button id="from">Apps</button>
      {ask && <ConnectApps ask={ask} onClose={() => ((self.shuts = (self.shuts ?? 0) + 1), set(null))} />}
      <div id="models" className="lc-st-paper"><div className="lc-node" style={{ width: 160 }}><button className="lc-mpop"><ModelTag kind="openai" label="Configured model of a long name" /></button></div></div>
    </div>
  );
}
createRoot(document.getElementById("root")).render(<All />);
`;

const cases = new Map<string, any>();
let out = "";
const at = (name: string) => {
  assert.ok(cases.has(name), `no result for "${name}"`);
  return cases.get(name);
};

before(
  async () => {
    if (skip) return;
    const dir = mkdtempSync(join(tmpdir(), "lc-signin-"));
    mkdirSync(join(dir, "downloads"));
    for (const n of ["good", "bad"]) execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(dir, `${n}.key`), "-out", join(dir, `${n}.pem`), "-days", "2", "-subj", `/CN=${n}.example.com`], { stdio: "ignore" });
    const esbuild = require("esbuild") as typeof import("esbuild");
    for (const f of ["main", "preload"]) esbuild.buildSync({ entryPoints: [join(here, `../src/${f}.ts`)], bundle: true, format: "cjs", platform: "node", external: ["electron"], outfile: join(dir, `${f}.cjs`), logLevel: "error" });
    // The app's own pop-up (Connect.tsx) with all it is made of, on a page of its own: only what its engine client knows is set from here.
    const root = join(here, "../..");
    const store = { name: "store", setup: (b: import("esbuild").PluginBuild) => b.onLoad({ filter: /ui\/src\/app\/engine\.ts$/ }, (a) => ({ contents: `${readFileSync(a.path, "utf8")}\nObject.assign(self, { setEngine: (p: object) => ((state = { ...state, ...p }), listeners.forEach((f) => f())) });`, loader: "ts" })) };
    await esbuild.build({ stdin: { contents: DIALOG, resolveDir: join(root, "ui/src/app"), loader: "tsx", sourcefile: "dialog.tsx" }, bundle: true, format: "esm", platform: "browser", jsx: "automatic", plugins: [store], alias: { "@liner": join(root, "ui/src/liner"), "@contracts": join(root, "contracts/src/index.ts") }, loader: { ".woff2": "empty", ".png": "empty", ".svg": "empty", ".webp": "empty", ".jpg": "empty", ".mp3": "empty" }, define: { "import.meta.env": "{}" }, outfile: join(dir, "dialog.js"), logLevel: "error" });
    const { ELECTRON_RUN_AS_NODE: _, LINER_COMPOSIO_URL: __, ...env } = process.env;
    const r = spawnSync(electron, [join(here, "signin-page.app.cjs")], { encoding: "utf8", timeout: 100_000, env: { ...env, SHELL_BUNDLE: join(dir, "main.cjs"), LINER_HOME: join(dir, "home"), SIGNIN_DIR: dir, DIALOG_JS: join(dir, "dialog.js"), DIALOG_CSS: join(dir, "dialog.css") } });
    out = `${r.stdout}\n${r.stderr}`;
    const lines = r.stdout.split("\n");
    for (const l of lines) if (l.startsWith("CASE ")) (({ name, v }: { name: string; v: unknown }) => cases.set(name, v))(JSON.parse(l.slice(5)));
    assert.equal(r.status, 0, r.stdout.slice(r.stdout.indexOf("FAILED")).slice(0, 2000) || r.stderr.slice(-2000));
  },
  { timeout: 120_000 },
);

test("a sign-in page is a page of the web and nothing more: no preload, no Node, sandboxed, in a session of its own that is never on the disk", opts, () => {
  const h = at("held");
  assert.deepEqual(h.prefs, { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, webSecurity: true, disableDialogs: true, preload: null, preloads: 0 });
  assert.deepEqual([h.own, h.kept, h.disk, h.process], [true, false, null, true]);
  assert.deepEqual(h.knows, ["undefined", "undefined", "undefined", "undefined", null, true, 0], "it knows nothing of the app");
  assert.match(h.agent, /Chrome\//);
  assert.doesNotMatch(h.agent, /Electron|Liner/i);
  assert.deepEqual(h.bounds, { x: 100, y: 120, width: 420, height: 372 }, "where the pop-up left room for it, and no further");
});

test("it reaches neither the engine nor anything else on this computer, by a call, a picture, a socket, a frame or a worker", opts, () => {
  const r = at("reach");
  for (const t of r.tries.slice(0, 9)) assert.deepEqual(t.slice(1), ["no", "no"], t[0]);
  assert.deepEqual(r.tries.slice(9), ["no", "no", "no", "tried", "tried"]);
  assert.deepEqual([r.engine, r.calls], [[], 0], "the engine had no request, and nothing here had a datagram");
  assert.deepEqual(r.sites, []);
});

test("it reaches the rest of the web as a sign-in page needs to: other sites' calls and scripts, on any port, and sockets", opts, () => {
  const w = at("web");
  assert.deepEqual(w.got, ["got", "got", "got"]);
  assert.deepEqual(w.asked, ["live.example.org/socket", "api.example.org/a", "api.example.org:8443/b", "cdn.example.org/c.js"]);
});

test("it goes on to other sites of the web, over https, and nowhere else, and each address it is at is told as its host alone", opts, () => {
  const g = at("goes");
  for (const [name, hosts] of Object.entries(g.places)) assert.deepEqual(hosts, ["site.example.com", "site.example.com"], name);
  assert.equal(g.then, "other.example.org");
  assert.deepEqual([g.engine, g.opened], [[], []], "nothing went out to the browser or the mail app by its own word");
  const t = at("told");
  assert.deepEqual(t.words, ["host", "id", "loading", "nameless", "over"]);
  assert.deepEqual(t.said, []);
});

test("what it opens stays inside, held as it is and with its own address told, goes back to it, and is never a window", opts, () => {
  const p = at("pop-ups");
  assert.deepEqual(p.over, { id: 0, host: "pop.example.net", nameless: false, loading: false, over: true });
  assert.deepEqual(p.prefs, { sandbox: true, contextIsolation: true, nodeIntegration: false, disableDialogs: true });
  assert.deepEqual(p.dialog, ["false", 0]);
  assert.equal(p.session, true);
  assert.deepEqual(p.bounds, [{ x: 100, y: 120, width: 420, height: 372 }]);
  assert.deepEqual(p.back, { over: false, got: ["yes"], pages: 1 }, "a sign-in that answers its opener and closes goes on");
  assert.deepEqual(p.link, { over: false, pages: 1 });
  assert.deepEqual(p.empty, ["", "", "late.example.net"], "an empty page is nobody's to name until it is somewhere, and it can't be sent to the engine");
  assert.deepEqual(p.most, { pages: 3, host: "third.example.net" });
  assert.deepEqual(p.refused, { pages: 1, over: false });
  assert.deepEqual([p.windows, p.opened, p.engine], [1, [], []]);
});

test("the name over it is the site's whose document is on screen, whatever pages do to one another, and nobody's where none can be named", opts, () => {
  const w = at("whose");
  const nobody = { host: "", nameless: true, screen: ["about:blank"] };
  const is = (host: string) => ({ host, nameless: false, screen: [host] });
  assert.deepEqual(w.real, is("bank.example.org"));
  assert.equal(w.wrote, "it wrote in it", "the attack itself works, as in any browser: the name is what tells");
  assert.deepEqual(w.emptied, nobody, "a real site its opener emptied and wrote in");
  assert.deepEqual(w.written, [nobody, "evil.example.com"], "the same by document.write");
  assert.deepEqual(w.loading, is("bank.example.org"));
  assert.deepEqual(w.emptiedLoading, nobody, "emptied while the site was still loading");
  assert.deepEqual(w.under, is("evil2.example.net"), "a page under another changes nothing of what is said");
  assert.deepEqual(w.openerEmptied, nobody, "and is asked whose it is as it comes back to the front");
  assert.deepEqual([w.third, w.middle], [nobody, nobody], "three over one another");
  assert.deepEqual(w.back, is("evil.example.com"), "back in its history");
  assert.deepEqual(w.chain, ["evil.example.com", "evil2.example.net"], "those a redirect only goes by are never named");
  assert.deepEqual(w.onTheWay, is("evil.example.com"), "a site that hasn't answered isn't there yet");
  assert.deepEqual(w.slow, is("bank.example.org"), "the page under one that is still loading is never on screen by its name");
  assert.deepEqual([w.frames, w.made], [is("evil.example.com"), is("evil.example.com")], "frames are a part of the page that holds them, and a page it made itself isn't taken");
  assert.deepEqual(w.srcdoc, { host: "", nameless: false, screen: [], left: "failed" }, "sent to no page at all, it ends");
  assert.deepEqual(w.boxed, { host: "", nameless: true, screen: ["evil.example.com"] }, "held apart from its own site");
  assert.deepEqual(w.fromBoxed, { host: "", nameless: true, screen: ["bank.example.org"] });
  assert.deepEqual(w.lookAlike, is("xn--ntion-jye.so"), "a Cyrillic letter in place of the o");
  assert.deepEqual(w.broken, { host: "", nameless: false, screen: [], left: "failed" });
});

test("it gets no permission, no picture of the screen, no dialog of the system's and no certificate, and can't fill the screen", opts, () => {
  const a = at("asks");
  assert.equal(a.note, "denied");
  assert.equal(a.place, "code 1");
  for (const k of ["camera", "screen", "clipboard"]) assert.equal(a[k], "NotAllowedError", k);
  assert.notEqual(a.full, "got");
  assert.deepEqual([a.full2, a.dialogs], [false, 0]);
  assert.deepEqual(a.dialog, ["undefined", "false"], "answered at once, with nothing shown");
  assert.deepEqual(at("certificate"), { page: ["held", "none"], app: [] });
});

test("it downloads nothing", opts, () => {
  assert.deepEqual(at("downloads"), { files: [], host: "other.example.org", still: 1 });
});

test("what is typed in it is seen by nobody but that site: no key reaches the app's page, nothing is told, and a picture of the window hasn't the page in it", opts, () => {
  assert.deepEqual(at("typed"), { keys: 0, told: 0, picture: "the app's page" });
  assert.doesNotMatch(out, /s3cr3t/);
});

test("Escape in the page is the page's, and the pop-up hears that it was pressed, also from one that hangs; no other key is told of", opts, () => {
  const e = at("escape");
  assert.deepEqual(e.other, [0, 0, 0, 0]);
  assert.equal(e.plain, 1);
  assert.deepEqual(e.got, ["a", "Enter", "Tab", "Backspace", "Escape"], "the page had each of its keys once, Escape too");
  assert.equal(e.menu, false, "a menu of its own closed with it");
  assert.equal(e.hangs, 1);
});

test("what went wrong with a press in the pop-up stays to be read until the person does something, or it works after all", opts, () => {
  const d = at("dialog");
  const AWAY = "Composio can't be reached now.";
  assert.deepEqual([d.first.why, d.first.buttons], ["", ["Paste a key instead", "Continue"]]);
  for (const s of d.refused) assert.deepEqual([s.open, s.title, s.why, s.buttons], [true, "Connect Notion", AWAY, ["Paste a key instead", "Continue"]]);
  assert.equal(d.asking.why, "", "asked again, the old reason goes");
  assert.equal(d.again.why, AWAY);
  assert.equal(d.other.why, "", "another way is taken");
  for (const s of d.app) assert.deepEqual([s.title, s.why, s.buttons], ["Connect Notion", AWAY, ["Cancel", "Connect Notion"]], "and the same with Composio there and the app's page refused");
  assert.deepEqual([d.there.title, d.there.why], ["Notion is connected", ""]);
});

test("From inside the page it takes two: the first Escape gives the keyboard to the pop-up's ×, with its ring, and the next closes it", opts, () => {
  const d = at("dialog");
  assert.deepEqual([d.page.open, d.name], [true, "site.example.com"]);
  assert.deepEqual(d.one, { open: true, page: 1, on: "Close", ring: true, given: 1, shuts: 0, asked: ["apps.connect"] });
  assert.deepEqual(d.two, { shuts: 1, on: "from", asked: ["apps.connect", "apps.cancel"] });
  assert.equal(d.gone, 1, "a page that goes with the keyboard in it gives it back too");
});

test("a model's name with no room in its box ends in an ellipsis inside it and is whole in its tooltip", opts, () => {
  assert.deepEqual(at("dialog").model, { cut: true, dots: "ellipsis", tip: "Configured model of a long name", inside: true });
});

test("closed, all it kept is gone: opened again, no site knows who was there", opts, () => {
  const c = at("cleared");
  assert.ok(c.had.cookies > 0 && c.had.sent, "there was something to clear");
  assert.deepEqual(c.again, [null]);
  assert.deepEqual(c.storage, [0, false]);
  assert.deepEqual(c.parts, []);
});

test("it goes when the app's page does, and there is one at a time", opts, () => {
  assert.deepEqual(at("goes with"), { first: "closed", reload: 0 });
  assert.equal(at("closed early"), 0);
  assert.equal(at("windows"), 1);
});

test("one that gets to Google ends before anything is asked there, by a redirect, a pop-up or a link, and no browser opens by itself", opts, () => {
  assert.deepEqual(at("google"), { redirect: "google", popup: "google", link: "google", first: "google", asked: 0, opened: [] });
});

test("the code a sign-in ends with goes to the engine once, from the shell and as nobody, and is in no log", opts, () => {
  const b = at("back");
  assert.equal(b.came, "back");
  assert.deepEqual(b.back, [{ url: "/apps/signed-in?code=SECRET-CODE&state=SECRET-STATE", method: "GET", from: [] }]);
  assert.deepEqual(b.madeUp, ["back", "failed"], "one the engine turns down is said, and nothing waits for it");
  assert.deepEqual([b.other, b.others], ["failed", []], "no other address of the engine's is a way back");
  assert.doesNotMatch(out.replace(/^CASE .*$/gm, ""), /SECRET|in-the-address/, "Electron itself says a failed address in the log, with the code in it");
});

test("a page that can't be shown says so, and an address that is no page of the web is refused before anything is asked", opts, () => {
  const c = at("can't");
  assert.deepEqual([c.certificate, c.crashed], ["failed", "failed"]);
  assert.deepEqual(c.refused, Array(9).fill(true));
  assert.deepEqual([c.asked, c.pages], [0, 0]);
  assert.match(at("server's page"), /can't do that/);
});
