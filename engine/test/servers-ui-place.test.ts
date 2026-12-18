/*
  Your server in the app (bots step 5): which engine a window looks at and how it gets there. The place is kept per window
  (place.ts); a server's engine is reached through the Mac's own at /remote/<id>, with the Mac's token, while servers.* and the
  moves always go to the Mac's own engine; the strip says how the link stands; a server that doesn't answer is said in words,
  not an endless spinner; While you were away keeps one moment per place. The pure rules run as they are; the wiring is read
  from the source, as the other UI tests do.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { AWAY_SAY_MS, awayWords, hereKey, keyRefusal, linkWords, macOnlyWords, PLACE_KEY, PLACE_OPEN_MS, placeBase, placeOpenThere, placeOpenValue, readPlace, readPlaceOpen, takePlaceOpen } from "../../ui/src/app/place.ts";
import { AWAY_MS, hereNow, setEngineUp, setHere, watchHere } from "../../ui/src/app/bots/away-time.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const store = (o: Record<string, string> = {}) => ({ data: { ...o } as Record<string, string>, getItem(k: string) { return this.data[k] ?? null; }, setItem(k: string, v: string) { this.data[k] = v; } });

test("A window looks at this Mac unless its place names a server, and anything else kept there reads as this Mac", () => {
  assert.equal(readPlace(store()), "");
  assert.equal(readPlace(store({ [PLACE_KEY]: "srv_harbor-1" })), "srv_harbor-1");
  assert.equal(readPlace(store({ [PLACE_KEY]: "../../rpc" })), "", "a path is no server's id");
  assert.equal(readPlace(store({ [PLACE_KEY]: '"srv"' })), "", "JSON is not how the place is kept");
  assert.equal(readPlace(undefined), "");
  assert.equal(readPlace({ getItem() { throw new Error("blocked"); }, setItem() {} }), "", "storage that throws is this Mac");
});

test("A server's engine is reached through the Mac's own at /remote/<id>, and this Mac's at its own base", () => {
  assert.equal(placeBase("http://127.0.0.1:7317", ""), "http://127.0.0.1:7317");
  assert.equal(placeBase("http://127.0.0.1:7317", "srv1"), "http://127.0.0.1:7317/remote/srv1");
  assert.equal(placeBase("", "srv1"), "/remote/srv1", "in development the page's own origin, through Vite's proxy");
});

test("The window's calls go to the place's engine with the Mac's token, and servers.* and the moves to the Mac's own engine, from any window", () => {
  const engine = ui("engine.ts");
  assert.match(engine, /const base = \(\) => placeBase\(macBase\(\), PLACE\);/);
  assert.match(engine, /const token = \(\) => window\.__LINER__\?\.token \?\? "liner-dev";/, "the page keeps the Mac's token and never holds a server's");
  assert.match(engine, /export const rpc = <M extends RpcMethod>\(method: M, params: RpcParams<M>\): Promise<RpcResult<M>> => call\(base\(\), method, params\);/);
  assert.match(engine, /export const rpcMac = <M extends RpcMethod>\(method: M, params: RpcParams<M>\): Promise<RpcResult<M>> => call\(macBase\(\), method, params\);/);
  assert.match(engine, /fetch\(`\$\{base\(\)\}\/events`/, "the event stream is the place's");
  // No screen sends a servers.* call to the place's engine: on a server's window that engine has none.
  const bad: string[] = [];
  const walk = (dir: URL) => {
    for (const f of readdirSync(dir)) {
      const u = new URL(f, dir);
      if (statSync(u).isDirectory()) {
        if (f !== "liner") walk(new URL(`${f}/`, dir));
      } else if (/\.tsx?$/.test(f) && /\brpc\("servers\./.test(readFileSync(u, "utf8"))) bad.push(f);
    }
  };
  walk(new URL("../../ui/src/app/", import.meta.url));
  assert.deepEqual(bad, []);
});

test("Switching place keeps it per window and reloads there, with the bot's or group's chat to open", () => {
  const engine = ui("engine.ts");
  assert.match(engine, /sessionStorage\.setItem\(PLACE_KEY, place\);/);
  assert.match(engine, /keptWrite\(sessionStorage, "lc:view", open \?\? \{ kind: "home" \}\);[\s\S]{0,300}location\.reload\(\);/);
  // A server's window reads the Mac's servers, links and moves on its own clock: the Mac's events don't reach it.
  assert.match(engine, /if \(PLACE\) watchMac\(\);/);
  assert.match(engine, /if \(!PLACE\) readServers\(\);/);
  assert.match(engine, /case "servers":[\s\S]{0,40}return set\(\{ servers: e\.servers, serverLinks: e\.links \}\);/);
  assert.match(engine, /case "server\.move":[\s\S]{0,40}return set\(\{ moves: upsert\(state\.moves, e\.move\) \}\);/);
  assert.match(engine, /server: s\.server \}\);/, "the snapshot says when the engine is a server's");
});

test("The strip says how the server's link stands, with the link's own sentence while it is down", () => {
  assert.deepEqual(linkWords({ state: "connected" }), { word: "Connected" });
  assert.deepEqual(linkWords({ state: "connecting" }), { word: "Connecting" });
  assert.deepEqual(linkWords(undefined), { word: "Connecting" }, "before its first word");
  assert.deepEqual(linkWords({ state: "offline", error: "harbor doesn't answer." }), { word: "Offline", line: "harbor doesn't answer." });
});

test("A server that doesn't answer is said in words: the Mac's engine first, then the link down, then a wait that went on too long", () => {
  assert.equal(awayWords("harbor", { state: "offline" }, false, 0).title, "This Mac's engine isn't answering");
  assert.deepEqual(awayWords("harbor", { state: "offline", error: "Host key changed." }, true, 0), { title: "harbor can't be reached", line: "Host key changed.", working: false });
  assert.deepEqual(awayWords("harbor", { state: "connecting" }, true, 1000), { title: "Connecting to harbor", working: true });
  assert.equal(awayWords("harbor", undefined, undefined, AWAY_SAY_MS).title, "harbor isn't answering yet");
  assert.deepEqual(awayWords("harbor", { state: "connected" }, true, 1000), { title: "Opening harbor", working: true });
  const stuck = awayWords("harbor", { state: "connected" }, true, AWAY_SAY_MS + 1);
  assert.equal(stuck.title, "Liner Code on harbor isn't answering");
  assert.equal(stuck.working, false);
  // The app shows that, under the strip, in place of the boot spinner.
  const app = ui("App.tsx");
  assert.match(app, /if \(!ready\)\s*return place \? \(/);
  assert.match(app, /<PlaceAway \/>/);
  assert.match(app, /return place \? \(\s*<div className="lc-placed">\s*<Suspense fallback=\{<div className="lc-pstrip" data-drag \/>\}>\s*<PlaceStrip \/>/);
  assert.match(ui("bots/Places.tsx"), /onClick=\{\(\) => goPlace\(""\)\}>\s*<I\.laptop size=\{14\} \/>\s*Back to this Mac/);
});

test("While you were away keeps its last moment per place, and this Mac keeps the key it had", () => {
  assert.equal(hereKey(""), "lc:bots-here");
  assert.equal(hereKey("srv1"), "lc:bots-here:srv1");
  const win = (session: ReturnType<typeof store>) => {
    const local = store();
    const doc = { visibilityState: "visible", hasFocus: () => true, addEventListener() {}, removeEventListener() {} };
    return { local, w: { localStorage: local, sessionStorage: session, document: doc, setInterval: () => 0, clearInterval() {}, addEventListener() {}, removeEventListener() {} } };
  };
  const server = win(store({ [PLACE_KEY]: "srv1" }));
  const stop = watchHere(server.w);
  setHere({ ...hereNow()!, here: 42 });
  stop();
  assert.ok(server.local.data["lc:bots-here:srv1"], "a server's window keeps its own moment");
  assert.equal(server.local.data["lc:bots-here"], undefined, "and leaves the Mac's alone");
  const mac = win(store());
  watchHere(mac.w)();
  assert.ok(mac.local.data["lc:bots-here"]);
});

test("In development the proxy takes the server's engine too, behind the same guard as /rpc", async () => {
  const { default: config } = await import("../../ui/vite.config.ts");
  const plugin = (config as { plugins: { name?: string; configureServer?: (s: unknown) => void }[] }).plugins.flat().find((p) => p?.name === "own-callers");
  let guard: ((req: unknown, res: unknown, next: () => void) => void) | undefined;
  plugin?.configureServer?.({ middlewares: { use: (fn: typeof guard) => (guard = fn) } });
  const through = (url: string, origin?: string) => {
    let passed = false;
    const res = { statusCode: 200, end() {} };
    guard!({ url, headers: origin ? { origin } : {}, socket: { localPort: 5179 } }, res, () => (passed = true));
    return passed ? "proxied" : res.statusCode;
  };
  assert.equal(through("/remote/srv1/rpc", "https://evil.example"), 403);
  assert.equal(through("/remote/srv1/events", "https://evil.example"), 403);
  assert.equal(through("/remote/srv1/anything", "https://evil.example"), 403, "nothing under /remote passes with the token for another site");
  assert.equal(through("/remote/srv1/rpc", "http://localhost:5179"), "proxied");
  assert.match(ui("../../vite.config.ts"), /"\/remote": proxy/);
});

test("A server's window never has this Mac's shell pick a folder, open a path, run a command or keep a key for it", () => {
  const bridge = ui("bridge.ts");
  assert.match(bridge, /const PLACE = readPlace\(/);
  const method = (name: string) => new RegExp(`\\n  (?:async )?${name}\\([^)]*\\)[^{]*\\{\\n([\\s\\S]*?)\\n  \\},?\\n`).exec(bridge)?.[1] ?? "";
  for (const name of ["pickFolder", "reveal", "openIn", "runInTerminal"]) {
    const body = method(name);
    assert.ok(body, `bridge has ${name}`);
    assert.match(body.split("\n").find((l) => !l.trim().startsWith("//")) ?? "", /if \(onServer\(\)\) return/, `${name} does nothing on a server's window, first thing`);
  }
  assert.match(method("pickFolder"), /if \(onServer\(\)\) return null;/, "no Mac path reaches project.add on the server");
  assert.match(method("keychainSet"), /^\s*(?:\/\/[^\n]*\n\s*)?const no = keyRefused\(\);\s*if \(no\) throw new Error\(no\);/, "a key never goes into this Mac's keychain from a server's window");
  assert.match(method("openFile"), /if \(PLACE\) return Promise\.reject\(new Error\(macOnlyWords\(placeName\(\)\)\)\);/);
  // Said where someone pressed for it.
  assert.match(bridge, /toast\(macOnlyWords\(placeName\(\)\)\);/);
  assert.equal(macOnlyWords("harbor"), "That opens on this Mac, not on harbor.");
  assert.match(keyRefusal("harbor"), /^Keys are kept on this Mac\./);
});

test("A key for a source host is refused on a server's window before it reaches any engine", () => {
  const bridge = ui("bridge.ts");
  assert.match(bridge, /export const keyRefused = \(\) => \(PLACE \? keyRefusal\(placeName\(\)\) : undefined\);/);
  const sc = ui("settings/SourceControl.tsx");
  const refuse = sc.indexOf("const no = keyRefused();\n    if (no) return fail(new Error(no));");
  const send = sc.indexOf('rpc("sourcecontrol.setToken"');
  assert.ok(refuse > 0, "SourceControl asks first whether a key may be kept from this window");
  assert.ok(refuse < send, "and asks it before the key goes to the engine");
  // The other places that take a key keep it in the keychain first, which refuses on a server's window before the engine hears of it.
  for (const f of ["Settings.tsx", "AddonsPage.tsx", "Timeline.tsx", "settings/AgentTools.tsx", "settings/LinerMcp.tsx"]) {
    const src = ui(f);
    let at = src.indexOf('rpc("keys.set"');
    while (at >= 0) {
      const before = src.slice(Math.max(0, at - 200), at);
      if (!/key: null/.test(src.slice(at, at + 80))) assert.match(before, /bridge\.keychainSet\(/, `${f}: a key goes to the engine only after the keychain took it`);
      at = src.indexOf('rpc("keys.set"', at + 1);
    }
  }
});

test("Opening a moved bot from the other side opens its chat once the server's window has it, even when its list comes late", () => {
  const now = 1_000_000;
  const kept = placeOpenValue({ kind: "bot", id: "pilot" }, now);
  assert.deepEqual(readPlaceOpen(kept, now + 1000), { kind: "bot", id: "pilot", until: now + PLACE_OPEN_MS });
  assert.equal(readPlaceOpen(kept, now + PLACE_OPEN_MS + 1), null, "past its time the window stays where it is");
  assert.equal(readPlaceOpen('{"bot":"pilot"}', now), null, "only what goPlace writes is read");
  assert.equal(readPlaceOpen("not json", now), null);
  assert.equal(readPlaceOpen(null, now), null);
  assert.equal(placeOpenThere({ kind: "bot", id: "pilot" }, [], []), false);
  assert.equal(placeOpenThere({ kind: "bot", id: "pilot" }, [{ id: "pilot" }], []), true);
  assert.equal(placeOpenThere({ kind: "bot", id: "pilot" }, [{ id: "pilot", retired: 1 }], []), false);
  assert.equal(placeOpenThere({ kind: "group", id: "g1" }, [], [{ id: "g1" }]), true);
  assert.equal(placeOpenThere({ kind: "group", id: "g1" }, [], [{ id: "g1", ended: 5 }]), false);
  const engine = ui("engine.ts");
  assert.match(engine, /if \(open\) sessionStorage\.setItem\(PLACE_OPEN_KEY, placeOpenValue\(open, Date\.now\(\)\)\);/);
  const app = ui("App.tsx");
  assert.match(app, /useState<PlaceOpenKept \| null>\(\(\) => takePlaceOpen\(sessionStorage, Date\.now\(\)\)\)/);
  // Taken once: a later reload doesn't open it again.
  const s = { data: { "lc:place-open": kept } as Record<string, string>, getItem(k: string) { return this.data[k] ?? null; }, removeItem(k: string) { delete this.data[k]; } };
  assert.deepEqual(takePlaceOpen(s, now), { kind: "bot", id: "pilot", until: now + PLACE_OPEN_MS });
  assert.equal(takePlaceOpen(s, now), null);
  // The window doesn't send a bot or group it waits for to Home while its list hasn't come in.
  assert.equal(app.match(/if \(view\.id === placeOpen\?\.id\) return;/g)?.length, 2);
  assert.match(app, /if \(placeOpenThere\(placeOpen, bots, botGroups\)\) \{\s*setPlaceOpen\(null\);[\s\S]{0,120}go\(\{ kind: placeOpen\.kind, id: placeOpen\.id \}\);/);
  assert.match(app, /\}, \[placeOpen, ready, bots, botGroups\]\);/, "it looks again as the bots and groups come in");
});

test("While the engine the window looks at doesn't answer, the person isn't counted as here, and coming back after long enough is a time away", () => {
  setEngineUp(false);
  const long = Date.now() - 2 * AWAY_MS;
  const local = { data: { "lc:bots-here": JSON.stringify({ here: long }) } as Record<string, string>, getItem(k: string) { return this.data[k] ?? null; }, setItem(k: string, v: string) { this.data[k] = v; } };
  const doc = { visibilityState: "visible", hasFocus: () => true, addEventListener() {}, removeEventListener() {} };
  const stop = watchHere({ localStorage: local, sessionStorage: store(), document: doc, setInterval: () => 0, clearInterval() {}, addEventListener() {}, removeEventListener() {} });
  assert.equal(hereNow()!.here, long, "a window in front of an engine that is down doesn't move the moment on");
  assert.equal(hereNow()!.away, undefined);
  setEngineUp(true);
  assert.ok(hereNow()!.here >= Date.now() - 1000, "the engine answers: the person is here");
  assert.equal(hereNow()!.away?.since, long, "and the time it was down, with the time before, is one time away");
  setEngineUp(false);
  assert.ok(hereNow()!.left !== undefined, "the engine went down: from now the person is away");
  stop();
  assert.match(ui("engine.ts"), /if \(patch\.connected !== undefined && patch\.connected !== state\.connected\) setEngineUp\(patch\.connected\);/);
});
