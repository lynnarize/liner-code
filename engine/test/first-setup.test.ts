/*
  The first-time setup (ui/src/app/Setup.tsx), as the owner approved it on 2026-12-23: an opening, then Welcome, Look, Agents and Projects,
  with one mark and one main button that travel between them, and a way into the app that leaves nothing behind. What can be run
  apart from React is run here (the first launch's rule, who works, the way out); the rest is read from the source.
  Run with `node --test engine/test/first-setup.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { castOf } from "../../contracts/src/cast.ts";
import { LOOK_FOR_MS, LOOK_MS } from "../../ui/src/app/sign-in-wait.ts";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const page = read("ui/src/app/Setup.tsx");
const css = read("ui/src/app/setup.css");
const app = read("ui/src/app/App.tsx");
const between = (s: string, from: string, to: string) => {
  const a = s.indexOf(from);
  const b = s.indexOf(to, a + from.length);
  assert.ok(a >= 0 && b > a, `${from} isn't where this test reads it`);
  return s.slice(a, b);
};
/** A function of Setup.tsx that draws nothing, run with what it uses stood in for. */
const run = <T>(name: string, around: Record<string, unknown>) => {
  const code = stripTypeScriptTypes(`${between(page, `function ${name}(`, "\n}\n")}\n}`);
  return new Function(...Object.keys(around), `${code}\nreturn ${name};`)(...Object.values(around)) as T;
};

/* ---------- The first launch ---------- */

/** The page head's own line, run in a window made up for it: whether it says this is the first launch ever. */
const first = (o: { keys?: string[]; shell?: Record<string, unknown>; framed?: boolean; search?: string; shut?: boolean }) => {
  const line = read("ui/index.html").split("\n").filter((l) => l.includes('setAttribute("data-first"'));
  assert.equal(line.length, 1, "the rule isn't one line of the page's head");
  const set: string[] = [];
  const win: Record<string, unknown> = { __LINER__: o.shell };
  win.parent = o.framed ? {} : win;
  // Object.keys of the storage is its keys, as in a browser.
  const storage = o.shut ? new Proxy({}, { ownKeys: () => { throw new Error("SecurityError"); } }) : Object.fromEntries((o.keys ?? []).map((k) => [k, "1"]));
  new Function("window", "location", "localStorage", "document", line[0])(win, { search: o.search ?? "" }, storage, { documentElement: { setAttribute: (k: string) => set.push(k) } });
  return set.length > 0;
};

test("The page opens on the cover only on the very first launch: none of the app's own keys kept, and the shell doesn't say it has run before", () => {
  assert.equal(first({}), true, "a browser with nothing kept isn't a first launch");
  assert.equal(first({ shell: { base: "http://127.0.0.1:1", token: "t", first: true } }), true);
  assert.equal(first({ keys: ["other-site", "theme", "lcd"] }), true, "another page's key counts as the app's");
  for (const key of ["liner-code:look", "liner.security-page", "lc:sidebar", "lc:drafts:v1"]) assert.equal(first({ keys: ["theme", key] }), false, `${key} is kept, so the app has run here`);
  assert.equal(first({ shell: { first: false } }), false, "an old install whose engine changed its address sees the cover");
  assert.equal(first({ shut: true }), false, "storage that throws takes the page down or opens the cover");
});

test("A server's page and a bot's own window never open on the cover, even with nothing kept", () => {
  assert.equal(first({ framed: true }), false);
  assert.equal(first({ framed: true, search: "?at=srv_1" }), false);
  assert.equal(first({ search: "?bot=bot_1" }), false);
  // Those are the words the shell and the window put in their addresses.
  assert.match(read("desktop/src/main.ts"), /url\.searchParams\.set\("bot", b\.bot\)/);
});

test("The shell says it is the first launch only with no shell.json and no engine data, asked before anything writes one, and the page is told", () => {
  const main = read("desktop/src/main.ts");
  const ran = between(main, "const ranBefore = ", ";\n");
  const asks = (files: string[]) => new Function("existsSync", "prefsFile", "join", "homedir", "process", `${ran};\nreturn ranBefore();`)((f: string) => files.includes(f), () => "/data/shell.json", (...p: string[]) => p.join("/"), () => "/home", { env: {} }) as boolean;
  assert.equal(asks([]), false);
  assert.equal(asks(["/data/shell.json"]), true, "an update of an install shows the cover");
  assert.equal(asks(["/home/.liner-code/state.json"]), true, "an install from the older shell shows the cover");
  const load = between(main, "const loadPrefs = () => {", "\n};");
  assert.ok(load.indexOf("boot.first = !ranBefore();") < load.indexOf("readFileSync(") && load.includes("boot.first = "), "it is asked after the prefs are read or written");
  assert.match(main, /encodeURIComponent\(boot\.first \? coverPage\(\) : bootPage\(/, "the first launch shows a mark on a plain window first");
  assert.match(read("desktop/src/preload.ts"), /exposeInMainWorld\("__LINER__", \{[^}]*first: boot\.first \}\)/, "the page isn't told");
  assert.match(read("SECURITY_MODEL.md"), /exposes `__LINER__` \([^)]*whether the app has never run here before\)/);
});

test("On the first launch the shell, the page's first frame, its boot screen and the setup's cover are one gradient, and the page has the rule in one place", () => {
  const gradient = between(read("desktop/src/main.ts"), 'const COVER = "', '";').slice('const COVER = "'.length);
  const sheet = read("ui/src/app/app.css");
  assert.ok(sheet.includes(`--lc-cover: ${gradient};`), "the page's cover isn't the shell's, so the window changes colour as the page takes over");
  assert.match(sheet, /html\[data-first\] body,\n:root \.lc-boot\[data-cover\] \{[^}]*background: var\(--lc-cover\);/);
  assert.match(css, /\.lc-wel-cover > span \{[^}]*background: var\(--lc-cover\);/);
  assert.match(app, /const FIRST = typeof document !== "undefined" && document\.documentElement\.hasAttribute\("data-first"\);/);
  assert.match(app, /if \(!ready\) return <Boot label=\{[^}]*\} cover=\{FIRST\} \/>;/);
  assert.match(app, /<Suspense fallback=\{<Boot label="Opening" still cover=\{cover\} \/>\}>\s*<Setup cover=\{cover\} /, "a mark shows between the cover and the setup's opening");
  assert.doesNotMatch(app, /Object\.keys\(localStorage\)/, "App.tsx works the first launch out a second time");
});

test("The setup opens on its cover only from the cover or from the app, never over the boot screen: not one left half way, nor one that comes back in another language", () => {
  const rule = between(app, "  if (ready && onboarded) seenApp.current = true;", "\n  const endSetup");
  /** A page as it goes: what the engine says at each draw, and whether the setup would open on its cover there. */
  const goes = (first: boolean, ...says: [ready: boolean, onboarded: boolean][]) => {
    const seenApp = { current: false };
    return says.map(([ready, onboarded]) => new Function("FIRST", "seenApp", "ready", "onboarded", `${rule}\nreturn cover;`)(first, seenApp, ready, onboarded) as boolean);
  };
  assert.deepEqual(goes(true, [false, false], [true, false]), [true, true], "the very first launch has no opening");
  assert.deepEqual(goes(false, [false, false], [true, false]), [false, false], "a later launch, or the page loaded again for its language, flashes blue over the boot screen");
  assert.deepEqual(goes(false, [false, false], [true, true], [true, false]), [false, true, true], "Start setup in Settings has no opening");
  // The setup goes by the same, and one that comes back on its step doesn't play it either way.
  const covered = (cover: boolean, step?: number) => new Function("useState", "cover", "was", `${between(page, "  const [covered, setCovered] = ", "\n")}\nreturn covered;`)((v: unknown) => [v], cover, { step }) as boolean;
  assert.deepEqual([covered(true), covered(false), covered(false, 1), covered(true, 1)], [true, false, false, false]);
});

test("A slow first launch says it is starting after a moment, and a quick one shows only the cover", () => {
  const main = read("desktop/src/main.ts");
  const code = stripTypeScriptTypes(between(main, "const COVER = ", "const bootPage = "));
  const cover = new Function(`${code}\nreturn coverPage();`)() as string;
  assert.match(cover, /<body[^>]*><p>Starting…<\/p><\/body>/);
  const line = between(cover, "p{", "}");
  assert.match(line, /opacity:0;/, "it is there from the first frame");
  assert.ok(Number(/animation:say \d+ms ease (\d+)ms forwards/.exec(line)?.[1]) >= 2000, "a usual launch shows a word before the opening");
  // It fades in, and under Reduce motion is simply there, no sooner.
  assert.match(cover, /@media \(prefers-reduced-motion:reduce\)\{p\{animation-duration:1ms\}\}/);
  assert.doesNotMatch(cover, /<svg|<img/, "a mark shows before the one the opening brings in");
});

test("What the page's head painted comes off as the app draws its first frame, whatever that frame is, so no way out leaves the cover behind the app", () => {
  const start = between(app, "export function App() {", "const ready = useEngine");
  assert.match(start, /useLayoutEffect\(\(\) => document\.documentElement\.removeAttribute\("data-first"\), \[\]\);/);
  assert.equal(app.match(/data-first/g)?.length, 2, "something else in the app keeps or sets it");
});

/** How much a selector weighs, for the plain ones used here: classes, attributes and :root, then element names; :is() takes its heaviest. */
const weight = (sel: string): [number, number] => {
  const flat = sel.replace(/:is\(([^)]*)\)/g, (_m, list: string) => list.split(",")[0].trim());
  return [flat.match(/\.[\w-]+|\[[^\]]+\]|:root/g)?.length ?? 0, flat.replace(/\.[\w-]+|\[[^\]]+\]|:root/g, " ").match(/[a-z][\w-]*/g)?.length ?? 0];
};

test("On a see-through window the cover is still the cover, and the setup's ground is the app's own tint until the app itself is under it", () => {
  const sheet = read("ui/src/app/app.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const tint = "html[data-bg=\"desktop\"] :is(.lc-app, .lc-boot)";
  const cover = /^([^\n]*\.lc-boot\[data-cover\]) \{/m.exec(sheet)![1];
  assert.ok(sheet.includes(`${tint} {`), "the see-through ground's rule isn't where this test reads it");
  const heavier = (a: string, b: string) => { const [x, y] = [weight(a), weight(b)]; return x[0] - y[0] || x[1] - y[1]; };
  assert.ok(heavier(cover, tint) > 0, `${cover} loses to ${tint}, so the cover is a see-through nothing`);
  const setup = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const ground = between(sheet, `${tint} {`, "}").split("{")[1].trim();
  assert.equal(between(setup, 'html[data-bg="desktop"] .lc-wel {', "}").split("{")[1].trim(), ground, "the window changes as the setup comes and goes");
  // Over the app it has no ground of its own, whatever the window, or the two tints lie on each other.
  assert.ok(heavier("html .lc-wel[data-over]", 'html[data-bg="desktop"] .lc-wel') >= 0 && setup.indexOf("html .lc-wel[data-over]") > setup.lastIndexOf('html[data-bg="desktop"] .lc-wel'));
  assert.doesNotMatch(setup, /data-native="mac"/, "on a Mac the setup's ground is thinner than the app's");
});

test("The first launch is over for the shell once the app's page has loaded, so a reload, another window or an engine back at another address never opens on the cover", () => {
  const main = read("desktop/src/main.ts");
  const loaded = stripTypeScriptTypes(between(main, '  wc.on("did-finish-load", () => {', "\n  });").replace('  wc.on("did-finish-load", () => {', "")).replace(/if \(pendingTarget[\s\S]*$/, "");
  const boot = { first: true };
  const at = (url: string) => new Function("ours", "wc", "boot", "syncLights", "emitWindowState", "w", loaded)((u: string) => u.startsWith("http://127.0.0.1:7317"), { getURL: () => url }, boot, () => {}, () => {}, {});
  at("data:text/html;charset=utf-8,cover");
  assert.equal(boot.first, true, "the shell's own boot page ends the first launch before the app's page has read it");
  at("http://127.0.0.1:7317/");
  assert.equal(boot.first, false, "it is the first launch until the app is quit");
  // What the page then hears keeps the cover away, with nothing kept at the new address.
  assert.equal(first({ shell: { first: boot.first } }), false);
});

/* ---------- The steps ---------- */

test("The setup is Welcome, Look, Agents and Projects in that order, all of them mounted, and the ones not shown are inert", () => {
  assert.match(page, /export const STEPS = \["Welcome", "Look", "Agents", "Projects"\] as const;/);
  assert.deepEqual([...page.matchAll(/<Page \{\.\.\.page\((\d)\)\} label=\{STEPS\[(\d)\]\}[^>]*? title=(?:"([^"]+)"|\{agents\.title\})/g)].map((m) => [m[1], m[2], m[3]]), [["0", "0", "Welcome to Liner Code"], ["1", "1", "Make it yours"], ["2", "2", undefined], ["3", "3", "Bring in a project"]]);
  assert.match(page, /<section ref=\{ref\} [^>]*data-at=\{at\}[^>]*inert=\{at !== "on" \|\| [^}]*undefined\}>/, "a step you left can be reached with the keyboard");
  assert.doesNotMatch(page, /\{step === \d && </, "a step is mounted only while it shows, so a pick is lost on the way back");
  assert.match(page, /inert=\{covered \|\| leaving \|\| undefined\}/, "the welcome can be pressed through the cover, or while it leaves");
});

test("One mark and one main button go through every step: each step only keeps their place, and they travel to it", () => {
  assert.equal(page.match(/data-kind="accent"/g)?.length, 1, "there is more than one main button, or none");
  assert.equal(page.match(/className="lc-wel-mk"/g)?.length, 1);
  assert.equal(page.match(/className="lc-wel-back l-focus"/g)?.length, 1);
  assert.equal(page.match(/<Foot \/>/g)?.length, 4, "a step keeps no place for the main button");
  assert.match(page, /const Foot = \(\) => <div data-foot \/>;/);
  assert.match(css, /--wel-go: 460ms cubic-bezier\(0\.22, 1, 0\.36, 1\);/);
  // The curve never goes past its end, so neither the mark nor the button overshoots.
  assert.doesNotMatch(css, /cubic-bezier\([^)]*, (?:1\.\d+|-)|spring|linear\(/);
});

test("Skip for now saves that you have been here and nothing else, and what the setup saves goes after Home is where the app opens", () => {
  const finish = between(page, "const finish = async (skipped: boolean) => {", "\n  };");
  assert.match(finish, /if \(!skipped\) await adds\.run\(\);/, "Skip brings projects in");
  assert.match(finish, /const who = skipped \? undefined : startNow\(start\);/, "Skip saves who works");
  assert.match(finish, /rpc\("settings\.save", \{ onboarded: true, \.\.\.\(who && \{ start: who \}\) \}\)/);
  assert.equal(finish.match(/rpc\(/g)?.length, 1);
  assert.ok(finish.indexOf("onDone();") > finish.indexOf("adds.run()") && finish.indexOf("onDone();") < finish.indexOf('rpc("settings.save"'), "the app is mounted on another page and changes to Home under the setup's feet");
  // An error keeps you on the page.
  assert.match(finish, /catch \(e\) \{\s*toast\.error\([^;]+;\s*setBusy\(false\);/);
});

test("The second press of a double click never lands on what came under the pointer: one guard over the whole window, for 600ms after the cover goes, a step turns or the app is asked for", () => {
  const before = run<(detail: number, since: number) => boolean>("meantForBefore", { SECOND_MS: 600 });
  assert.match(page, /const SECOND_MS = 600;/);
  for (const since of [0, 90, 240, 599]) assert.equal(before(2, since), true, `the second press ${since}ms after the page changed saves a canvas, or the whole setup`);
  assert.equal(before(3, 300), true);
  // One made on purpose later, a single press at once, the keyboard's and a screen reader's all go through.
  for (const [detail, since] of [[2, 600], [2, Infinity], [1, 0], [0, 0]]) assert.equal(before(detail, since), false, `a press meant for the page is lost (${detail}, ${since}ms)`);
  // Run as it is mounted: what it listens to, first of all, and what it does with each press.
  const code = between(page, "    const second = (e: MouseEvent) => {", "\n  }, []);");
  const heard = new Map<string, (e: unknown) => void>();
  const later: (() => void)[] = [];
  let now = 1000;
  const went = { current: 900 };
  const win = { addEventListener: (k: string, f: (e: unknown) => void, first: boolean) => first && heard.set(k, f), removeEventListener: (k: string) => heard.delete(k), setTimeout: (f: () => void) => later.push(f) };
  const undo = new Function("window", "performance", "went", "meantForBefore", "SECOND_MS", stripTypeScriptTypes(`(() => {${code}\n})()`).replace("(() =>", "return (() =>"))(win, { now: () => now }, went, before, 600) as () => void;
  assert.deepEqual([...heard.keys()], ["mousedown", "click", "dblclick"], "something under the setup hears the press before the guard does");
  const press = (detail: number) => { let held = 0; heard.get("click")!({ detail, preventDefault: () => held++, stopPropagation: () => held++ }); return held === 2; };
  assert.deepEqual([press(2), press(1), press(0)], [true, false, false]);
  now = 1600;
  assert.equal(press(2), false);
  // Gone at once under Reduce motion, it still holds that press back from the app.
  undo();
  assert.equal(heard.size, 3);
  later.forEach((f) => f());
  assert.equal(heard.size, 0, "it stays in the app for good");
  // Each of the three changes says when it was.
  assert.match(between(page, "const uncover = useCallback(() => {", "}, []);"), /went\.current = performance\.now\(\);/);
  assert.match(page, /if \(travel\) went\.current = performance\.now\(\);/);
  assert.match(between(page, "const finish = async (", "try {"), /went\.current = performance\.now\(\);/, "a double click on Skip or Start presses what the app has there");
  // A held key presses the main button once.
  assert.match(page, /onKeyDown=\{\(e\) => e\.repeat && e\.preventDefault\(\)\} onClick=\{next\}/);
});

test("While what you chose is brought in the step is held, so nothing ticked or unticked then is lost or added against your word, and it is given back after", () => {
  assert.match(page, /const page = \(i: number\) => \(\{[^\n]* held: busy \}\) as const;/, "the steps don't know the setup is busy");
  assert.match(between(page, "function Page(", "\n}\n"), /<section [^>]*inert=\{at !== "on" \|\| held \|\| undefined\}>/, "the rows can be ticked while they are added");
  assert.match(between(page, "const finish = async (", "\n  };"), /catch \(e\) \{[^}]*setBusy\(false\);/);
});

test("After a save or an add that failed, the button that was pressed has the keyboard back, the main one and Skip alike", () => {
  const code = between(page, "    if (busy || !pressed.current) return;", "\n  }, [busy]);");
  const body = {};
  const back = (busy: boolean, active: unknown, has = true) => {
    const got: string[] = [];
    const pressed = { current: has ? { focus: () => got.push("focus") } : null };
    new Function("busy", "pressed", "document", code)(busy, pressed, { activeElement: active, body });
    return [got.length, pressed.current === null];
  };
  assert.deepEqual(back(false, body), [1, true], "the keyboard is left on the page");
  assert.deepEqual(back(true, body), [0, false], "a button that is still off is asked for the keyboard");
  assert.deepEqual(back(false, { other: true }), [0, true], "it takes the keyboard from where you have gone since");
  assert.deepEqual(back(false, body, false), [0, true]);
  assert.match(page, /pressed\.current = skipped \? skip\.current : main\.current;/);
  assert.match(page, /<button ref=\{skip\} type="button" className="lc-wel-skip l-focus"/);
});

test("Told again that you haven't been through the setup while it leaves, the app starts a new run of it from the start, never the old one's half-gone sheet", () => {
  const code = `${between(app, "function setupRun(", "\n}\n")}\n}`;
  const next = new Function(`${stripTypeScriptTypes(code)}\nreturn setupRun;`)() as (was: { n: number; up: boolean; over: boolean }, ready: boolean, onboarded: boolean) => { n: number; up: boolean; over: boolean };
  const none = { n: 0, up: false, over: false };
  assert.equal(next(none, false, false), none, "the setup is up before the engine has said a word");
  assert.equal(next(none, true, true), none, "someone who has been through it sees it");
  const one = next(none, true, false);
  assert.deepEqual(one, { n: 1, up: true, over: false });
  assert.equal(next(one, true, false), one, "it starts again while you are in it");
  const leaving = next(one, true, true);
  assert.deepEqual(leaving, { n: 1, up: true, over: true });
  assert.equal(next(leaving, true, true), leaving);
  assert.deepEqual(next(leaving, true, false), { n: 2, up: true, over: false }, "the run that was leaving is the one you are given back");
  // And one that has left, from Settings.
  assert.deepEqual(next({ ...leaving, up: false }, true, false), { n: 2, up: true, over: false });
  // Each run is a part of its own, and an old one's end isn't the new one's.
  assert.match(app, /<Boundary key=\{`setup-\$\{setupIs\.n\}`\} label="Setup" place="page">/);
  assert.match(app, /const endSetup = \(n: number\) => setSetupRun\(\(r\) => \(r\.n === n \? \{ \.\.\.r, up: false \} : r\)\);/);
  // Set back in the moment it was saved, the app never hears of it at all: the step is given back.
  assert.match(between(page, "const finish = async (", "catch (e)"), /await rpc\("settings\.save"[^\n]*\n[^\n]*\n\s*window\.setTimeout\(\(\) => setBusy\(false\), 2000\);/);
});

test("Who works starts as what was saved, is saved as you said it, and stays unset while no model is ready", () => {
  const model = (id: string) => ({ id, label: id, description: "", efforts: [] });
  const tool = (id: string, ...models: string[]) => ({ id, label: id, available: true, adapter: true, login: "", models: models.map(model), supports: {} });
  const none = { providers: [], settings: {} };
  const two = { providers: [tool("claude", "claude-opus-5-5", "claude-sonnet-5-5")], settings: {} };
  const one = { providers: [tool("claude", "claude-opus-5-5")], settings: {} };
  const now = run<(said: string | undefined, s: unknown) => string | undefined>("startNow", { castOf, pairReady: (p: { lead: string; sidekick: string } | null) => Boolean(p && p.lead !== p.sidekick), getState: () => none });
  assert.equal(now(undefined, none), undefined, "a start is saved for a model that isn't there, so Fusion doesn't come once two are ready");
  assert.equal(now(undefined, two), "pair");
  assert.equal(now(undefined, one), "best");
  for (const saved of ["pair", "fast", "@codex:gpt-5.5"]) assert.equal(now(undefined, { ...one, settings: { start: saved } }), saved, "running the setup again changes who works");
  assert.equal(now("@claude:claude-opus-5-5", { ...two, settings: { start: "pair" } }), "@claude:claude-opus-5-5");
  // A saved start that is none of the three choices keeps the picker it came from.
  assert.match(page, /choices\.some\(\(c\) => c\.value === one\) \? <Segmented aria-label="Who works"[^\n]* : pair && <StartPick /);
});

test("Every choice on Look goes through the look Settings reads, so the window changes at once and Settings agrees, and none is the app icon", () => {
  const looks = between(page, "function Looks() {", "\n}\n");
  assert.match(looks, /const pick = \(p: Partial<Look>\) => void updateLook\(\{ \.\.\.p, custom: undefined \}\);/);
  assert.match(looks, /<CanvasPick look=\{look\} side=\{side\} onPick=/);
  assert.match(looks, /\{canvasFor\(side\)\}/);
  assert.doesNotMatch(looks, /localStorage|AppIcon/);
  // One of your own themes holds the mode, the accent and the canvas, but not the main buttons' colour: its pick is marked with one on, as in Settings.
  assert.match(looks, /const accent = !own && /);
  assert.match(looks, /const action = ACTIONS\.some\(\(a\) => a\.id === look\.action\);/, "with your own theme on, no main button colour is marked as yours");
  assert.match(read("ui/src/app/settings/Appearance.tsx"), /<Swatches label="Main buttons" [^\n]*value=\{look\.action\}/, "Settings has another rule now");
  assert.match(page, /import \{ ACCENTS, ACTIONS \} from "\.\/look-choices";/);
});

test("A colour to pick has a hairline at rest, so the ink one shows its edge on a dark canvas, and the picked one keeps its own ring", () => {
  assert.match(between(css, "\n.lc-wel-sw {", "}"), /box-shadow: inset 0 0 0 0\.5px var\(--l-line-strong\);/, "the ink swatch goes into the panel on a black canvas");
  assert.match(between(css, '\n.lc-wel-sw[aria-checked="true"] {', "}"), /box-shadow:\s*0 0 0 2px var\(--lc-card\),\s*0 0 0 3\.5px var\(--l-ink-2\);/);
});

test("On Windows the setup says this PC: its own words name no Mac", () => {
  const words = page.replace(/\/\*[\s\S]*?\*\/|\{\/\*[\s\S]*?\*\/\}|^\s*\/\/[^\n]*|\/\/ [^\n]*$/gm, "");
  assert.deepEqual(words.match(/[^\n]*\bMac\b[^\n]*/g)?.filter((l) => !/os\.keyStore\("this Mac's keychain"\)/.test(l)) ?? [], []);
});

test("Agents has one Look again, which looks for the tools and checks the computer again, and is busy until both have answered", async () => {
  // One purpose, one control: it stood on each of the computer's rows as well as at the panel's foot.
  assert.equal(page.match(/<LookAgain /g)?.length, 1, "there is more than one Look again");
  assert.match(page, /<LookAgain looking=\{!loaded \|\| checking\} onLook=\{look\} \/>/);
  const code = between(page, '  const checkMac = () => rpc("system.check"', "\n  // Back from the Terminal").replace(/^\s*useEffect[^\n]*\n/m, "");
  const asked: string[] = [];
  const answer: Record<string, { ok: (v: unknown) => void; no: (e: Error) => void }> = {};
  const busy: boolean[] = [];
  let mac: unknown;
  const rpc = (method: string) => new Promise((ok, no) => (asked.push(method), (answer[method] = { ok, no })));
  const look = new Function("rpc", "setMac", "setChecking", `${stripTypeScriptTypes(code)}\nreturn look;`)(rpc, (m: unknown) => (mac = m), (on: boolean) => busy.push(on)) as () => void;
  const turn = () => new Promise((r) => setImmediate(r));
  look();
  assert.deepEqual(asked, ["providers.refresh", "system.check"], "one of the two isn't looked at again");
  answer["providers.refresh"].ok({});
  await turn();
  assert.deepEqual(busy, [true], "it says it is done while the computer is still being checked");
  answer["system.check"].ok({ rg: true });
  await turn();
  assert.deepEqual([busy, mac], [[true, false], { rg: true }]);
  // A check of the computer that fails ends the wait too, and says nothing, as when the page opened.
  look();
  answer["system.check"].no(new Error("no"));
  answer["providers.refresh"].ok({});
  await turn();
  assert.equal(busy.at(-1), false);
});

/** The part of Tools that looks by itself, in a window and with a clock made up for it. `draw` is one draw with the tools as they are then. */
function looksItself() {
  const code = stripTypeScriptTypes(between(page, "  // Back from the Terminal, where one was signed in", "\n  // What a tool's row says"));
  const [looks, asked, opened]: [number[], string[], string[]] = [[], [], []];
  const heard = new Map<string, () => void>();
  let [now, n, timer]: [number, number, { f: () => void; at: number } | undefined] = [0, 0, undefined];
  const refs: { current: unknown }[] = [];
  const effects: { on: unknown[]; undo?: () => void }[] = [];
  const window = { addEventListener: (k: string, f: () => void) => heard.set(k, f), removeEventListener: (k: string) => heard.delete(k), setInterval: (f: () => void) => ((timer = { f, at: now + LOOK_MS }), 1), clearInterval: () => (timer = undefined) };
  const draw = (tools: { id: string; state: string }[], signIn: string[] = [], checking = false) => {
    let [r, e] = [0, 0];
    const useRef = (v: unknown) => (refs[r] ??= { current: v }, refs[r++]);
    const useEffect = (f: () => (() => void) | undefined, on: unknown[]) => {
      const was = effects[e];
      if (!was || on.some((x, i) => x !== was.on[i])) (was?.undo?.(), (effects[e] = { on, undo: f() }));
      e++;
    };
    return new Function("useRef", "useEffect", "window", "bridge", "rpc", "look", "checking", "tools", "asked", "Date", "LOOK_MS", "LOOK_FOR_MS", `${code}\nreturn inTerminal;`)(useRef, useEffect, window, { runInTerminal: (c: string) => opened.push(c) }, (m: string) => (asked.push(m), Promise.resolve()), () => looks.push(++n), checking, tools, askedSet(signIn), { now: () => now }, LOOK_MS, LOOK_FOR_MS) as (command: string) => void;
  };
  const sets = new Map<string, Set<string>>();
  const askedSet = (ids: string[]) => sets.get(ids.join()) ?? sets.set(ids.join(), new Set(ids)).get(ids.join())!;
  const wait = (ms: number) => { for (const end = now + ms; now < end; ) { now += 1000; if (timer && now >= timer.at) { timer.at = now + LOOK_MS; timer.f(); } } };
  return { draw, wait, focus: () => heard.get("focus")?.(), looks, asked, opened, ticking: () => Boolean(timer) };
}

test("Back from the Terminal the setup looks for the tools by itself, once for each return, and asks nothing before anything was opened there", () => {
  const out = [{ id: "claude", state: "signin" }];
  const w = looksItself();
  const run = w.draw(out);
  w.focus();
  w.wait(60_000);
  assert.deepEqual([w.looks.length, w.asked.length], [0, 0], "it looks though nothing was opened from here");
  // Sign in was pressed: back in the window it looks, and while it is waited for it asks every few seconds.
  run("claude auth login");
  assert.deepEqual(w.opened, ["claude auth login"]);
  w.draw(out, ["claude"]);
  w.focus();
  assert.equal(w.looks.length, 1, "the row says it waits, and nothing looks");
  w.draw(out, ["claude"], true);
  w.focus();
  assert.equal(w.looks.length, 1, "it looks twice at once");
  w.wait(LOOK_MS);
  assert.deepEqual(w.asked, ["providers.refresh"]);
  w.wait(LOOK_MS);
  assert.equal(w.asked.length, 2);
  // Signed in: no more is asked. And not for ever for one that never is.
  w.draw([{ id: "claude", state: "ready" }], ["claude"]);
  assert.equal(w.ticking(), false);
  w.draw(out, ["claude"]);
  w.wait(LOOK_FOR_MS + 60_000);
  assert.equal(w.ticking(), false, "it asks as long as the page is up");
  // An install is a return like it, with nothing to wait for.
  const other = looksItself();
  other.draw([{ id: "claude", state: "install" }])("curl …");
  other.focus();
  assert.deepEqual([other.looks.length, other.ticking()], [1, false]);
  // Every way to the Terminal from here goes by it.
  assert.equal(page.match(/bridge\.runInTerminal\(/g)?.length, 1);
});

test("A key typed on Agents is saved by Continue, and one the engine turns down keeps you on the step", async () => {
  const code = stripTypeScriptTypes(`${between(page, "  const next = async () => {", "\n  };")}\n  };`);
  const press = async (step: number, save: (() => Promise<boolean>) | null, busy = false) => {
    const did: string[] = [];
    const next = new Function("busy", "step", "LAST", "STEPS", "unsaved", "pressed", "main", "setBusy", "go", "finish", `${code}\nreturn next;`)(busy, step, 3, ["Welcome", "Look", "Agents", "Projects"], { current: save && (async () => (did.push("keys.set"), save())) }, {}, { current: {} }, (on: boolean) => did.push(on ? "busy" : "free"), (to: number) => did.push(`step ${to}`), () => did.push("finish")) as () => Promise<void>;
    await next();
    return did;
  };
  assert.deepEqual(await press(2, async () => true), ["busy", "keys.set", "free", "step 3"], "the page goes on without the key");
  assert.deepEqual(await press(2, async () => false), ["busy", "keys.set", "free"], "a key that wasn't kept is left behind");
  assert.deepEqual(await press(2, null), ["step 3"]);
  assert.deepEqual(await press(1, async () => true), ["step 2"], "a key is saved from another step");
  assert.deepEqual(await press(3, async () => true), ["finish"]);
  assert.deepEqual(await press(2, async () => true, true), [], "a second press saves it twice");
  // It is there to be saved while one is typed, and only then.
  assert.match(page, /unsaved\.current = keyFor && value\.trim\(\) \? save : null;/);
  assert.match(between(page, "  const save = async () => {", "\n  };"), /if \(!key \|\| !keyFor\) return false;[\s\S]*rpc\("keys\.set"[\s\S]*return true;\s*\} catch \(e\) \{[\s\S]*return false;/);
});

test("The setup offers a key only where an installed tool can use it, in its line as in its panel", () => {
  const code = stripTypeScriptTypes(between(page, "const KEY_OF:", "\n") + "\n" + between(page, "const KEYS:", "/** The steps, in order."));
  const { keysFor, noAgent } = new Function(`${code}\nreturn { keysFor, noAgent };`)() as { keysFor: (t: { id: string; state: string }[]) => { id: string }[]; noAgent: (t: { id: string; state: string }[]) => string };
  const tools = (o: Record<string, string>) => ["claude", "codex", "cursor", "opencode"].map((id) => ({ id, state: o[id] ?? "install" }));
  const of = (o: Record<string, string>) => [keysFor(tools(o)).map((k) => k.id), /API key/.test(noAgent(tools(o)))];
  assert.deepEqual(of({}), [[], false], "with nothing installed a key is offered, and saved it leaves you with no agent");
  assert.deepEqual(of({ claude: "signin" }), [["anthropic"], true]);
  assert.deepEqual(of({ codex: "signin" }), [["openai"], true]);
  assert.deepEqual(of({ cursor: "signin" }), [[], false], "a key can't stand in for Cursor's sign-in");
  assert.deepEqual(keysFor(tools({ claude: "ready", codex: "signin" })).map((k) => k.id), ["anthropic", "openai"]);
  assert.match(noAgent(tools({})), /^Install one to start\./);
  assert.match(noAgent(tools({ cursor: "signin" })), /^Sign in to one, or install another\./);
  assert.match(page, /line: noAgent\(tools\) \}/);
  // One being typed stays open whatever a look finds meanwhile, and the first offered is the one it opens on.
  assert.match(page, /\{\(usable\.length > 0 \|\| keyFor\) && \(/);
  assert.match(page, /setKeyFor\(\(k\) => \(k \? null : usable\[0\]\.id\)\)/);
  assert.match(page, /KEYS\.filter\(\(k\) => usable\.includes\(k\) \|\| k\.id === keyFor\)\.map/);
});

test("On a PC without Node, where Claude Code and Codex have no Install to press, the setup says that is what they need, and never on a Mac", () => {
  const rule = between(page, "  const needsNode = ", "\n");
  const needs = (windows: boolean, ...gone: object[]) => new Function("os", "gone", `${rule}\nreturn needsNode;`)({ windows }, gone) as boolean;
  assert.equal(needs(true, { id: "codex", p: {} }), true);
  assert.equal(needs(true, { id: "codex", p: { install: "npm install -g @openai/codex" } }, { id: "antigravity", p: {} }), false);
  assert.equal(needs(true, { id: "claude" }), false, "it is said before the tools were looked for");
  assert.equal(needs(false, { id: "claude", p: {} }), false);
  assert.match(page, /\{needsNode && <Row [^\n]*needs Node\.js`\}/);
});

test("A repository's path is never a scrap: a long branch is cut at a width of its own, and a path with less than 56px of room isn't shown", () => {
  const px = (sel: string) => Number(/max-width: (\d+)px/.exec(between(css, `\n${sel} {`, "}"))?.[1] ?? 0);
  const [name, branch] = [px(".lc-wel-repo b"), px(".lc-wel-grey > .lc-wel-cut")];
  assert.ok(name > 0 && branch > 0, "a long name or a long branch has no width of its own");
  // The row is 560 wide, less its padding, the tick box and three gaps; the age and its dot take about 90 at the most ("11 months ago").
  assert.ok(560 - 2 * 14 - 16 - 3 * 12 - name - branch - 90 >= 56, "the longest name beside the longest branch leaves the path a scrap");
  assert.match(css, /\.lc-wel-path \{\s*container: lc-wel-path \/ inline-size;/);
  assert.match(css, /@container lc-wel-path \(max-width: 55\.9px\) \{\s*\.lc-wel-path > span \{\s*display: none;/, "a path with no room is cut to a scrap");
  assert.equal(page.match(/<small className="lc-wel-path">/g)?.length, 2);
  assert.doesNotMatch(page, /<small className="lc-wel-mono">/);
});

/* ---------- The opening and the way out ---------- */

test("The opening goes no more than 50ms a frame, a press or any key skips it, and it stands still for 700ms under Reduce motion", () => {
  const opening = between(page, "function Opening(", "\n}\n");
  assert.match(opening, /t \+= Math\.min\(STEP_MAX, now - last\);/, "a stalled frame makes it jump");
  assert.match(read("ui/src/app/bend-fold.ts"), /export const STEP_MAX = 50;/);
  assert.match(opening, /if \(still\) timer = window\.setTimeout\(onOpen, 700\);/);
  assert.match(opening, /onClick=\{onOpen\}/);
  assert.match(opening, /window\.addEventListener\("keydown", key\);/);
  assert.match(opening, /window\.removeEventListener\("keydown", key\);/);
  assert.doesNotMatch(opening, /useState/, "React draws the opening's frames");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.lc-wel,\s*\.lc-wel \* \{\s*animation: none !important;\s*transition: none !important;/);
});

type Leave = (root: unknown, sheet: unknown, onGone: () => void) => (() => void) | undefined;
/** The way out in a window made up for it: a clock of its own, elements that keep what is done to them. */
function wayOut(o: { reduced?: boolean; paper?: boolean; slow?: boolean } = {}) {
  let now = 0;
  const frames: ((t: number) => void)[] = [];
  const timers: { at: number; f: () => void }[] = [];
  const el = (box = { left: 0, top: 0, right: 0, bottom: 0 }) => {
    const attrs = new Set<string>();
    const moves: { frames: Record<string, unknown>[]; o: Record<string, unknown>; cancelled: boolean }[] = [];
    return { attrs, moves, children: [] as unknown[], getBoundingClientRect: () => box, setAttribute: (k: string) => attrs.add(k), removeAttribute: (k: string) => attrs.delete(k), animate: (f: Record<string, unknown>[], opt: Record<string, unknown>) => { const m = { frames: f, o: opt, cancelled: false }; moves.push(m); return { cancel: () => (m.cancelled = true) }; } };
  };
  const [root, sheet, paper, home, rail, list] = [el(), el({ left: 8, top: 8, right: 1192, bottom: 772 }), el({ left: 304, top: 8, right: 1192, bottom: 772 }), el(), el(), el()];
  paper.children = [home];
  const document = { querySelector: () => (o.paper === false ? null : paper), querySelectorAll: () => [rail, list] };
  const leave = run<Leave>("leave", { prefersReducedMotion: () => Boolean(o.reduced), document, performance: { now: () => now }, requestAnimationFrame: (f: (t: number) => void) => frames.push(f), cancelAnimationFrame: () => (frames.length = 0), window: { setTimeout: (f: () => void, ms: number) => timers.push({ at: now + ms, f }) }, clearTimeout: () => (timers.length = 0), LEAVE_MS: 520, LEAVE_EASE: "cubic-bezier(0.2, 0, 0, 1)" });
  let gone = 0;
  const undo = leave(root, sheet, () => gone++);
  const go = (ms: number) => { for (const end = now + ms; now < end; ) { now += o.slow ? 100 : 16; for (const f of frames.splice(0)) f(now); for (const t of timers.splice(0)) t.at <= now ? t.f() : timers.push(t); } };
  return { root, sheet, home, rail, list, go, undo, gone: () => gone };
}

test("On the way out the setup's sheet narrows to where the app's own page stands and the lists slide in, and the setup is gone after 520ms with nothing left behind", () => {
  const w = wayOut();
  w.go(100);
  assert.ok(w.root.attrs.has("data-leaving"));
  assert.equal(w.sheet.moves[0].frames[1].clipPath, "inset(0.0px 0.0px 0.0px 296.0px round 12px)", "it isn't the page's own place");
  for (const el of [w.rail, w.list, w.home]) assert.ok(el.attrs.has("data-arriving"), "Quick motion ends what moves in the app");
  assert.deepEqual(w.rail.moves.map((m) => m.frames[0]), [{ opacity: 0 }, { translate: "-28px 0" }]);
  for (const m of [...w.sheet.moves, ...w.rail.moves, ...w.home.moves]) assert.ok(Number(m.o.duration) + Number(m.o.delay ?? 0) <= 520, "something still moves when the setup is taken away");
  assert.equal(w.gone(), 0);
  w.go(600);
  assert.equal(w.gone(), 1, "it doesn't go, or goes twice");
  w.undo!();
  for (const el of [w.rail, w.list, w.home]) assert.equal(el.attrs.size, 0, "the app keeps a mark of the setup");
  assert.ok([...w.sheet.moves, ...w.rail.moves].every((m) => m.cancelled));
});

test("The way out is skipped under Reduce motion and when there is no page to go to, and a slow machine still gets one", () => {
  const still = wayOut({ reduced: true });
  assert.equal(still.gone(), 1);
  assert.equal(still.rail.moves.length, 0);
  const lost = wayOut({ paper: false });
  lost.go(100);
  assert.equal(lost.gone(), 1, "the setup stays over an app it can't find the page of");
  const slow = wayOut({ slow: true });
  slow.go(1500);
  assert.equal(slow.gone(), 1, "frames that never come on time keep the setup up for good");
});

test("The setup is over the app only while it leaves: it takes no press, and one that can't take itself away is taken away", () => {
  assert.match(app, /const setupIs = setupRun\(setupWas, ready, onboarded\);\s*if \(setupIs !== setupWas\) setSetupRun\(setupIs\);/);
  assert.match(app, /if \(!setupIs\.up \|\| !setupIs\.over\) return;\s*const t = window\.setTimeout\(\(\) => endSetup\(setupIs\.n\), 2500\);/);
  // One element in both of the app's drawings, by its key, so the setup that leaves is the one you were in.
  assert.match(app, /const setup = setupIs\.up && \(\s*<Boundary key=/);
  assert.equal(app.match(/\{setup\}/g)?.length, 2);
  assert.match(css, /html \.lc-wel\[data-over\] \{\s*z-index: 900;\s*background: none;\s*pointer-events: none;/);
});
