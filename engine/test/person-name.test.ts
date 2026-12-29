/*
  The person's name (Settings.name): how it is kept (engine/src/person-name.ts), how the window draws it (ui/src/app/person-name.ts, the rail and the
  foot of Settings), and that it stays on this computer. Run with `node --test engine/test/person-name.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { RESTORED, type Settings, type UsageRecord } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { nameIn, NAME_MAX } from "../src/person-name.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { UsagePing } from "../src/usage-ping.ts";
import { firstName, initialOf } from "../../ui/src/app/person-name.ts";

const ui = (p: string) => readFileSync(new URL(`../../ui/src/app/${p}`, import.meta.url), "utf8");

function boot(extras: object = {}) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-name-")));
  process.env.LINER_HOME = home;
  const store = new Store(home);
  const env = { PATH: "/usr/bin:/bin", LINER_HOME: home };
  const api = createApi(store, new Runtime(store, env), env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, ...extras } as never);
  return { store, save: (patch: object) => api.call("settings.save", patch) };
}

test("A name is kept trimmed and on one line, 60 long at most and never cut through a character, and an empty one is no name", async () => {
  assert.equal(nameIn("  Lynnarize   Seven\n"), "Lynnarize Seven");
  assert.equal(nameIn("Lyn\u0000n\u001b[31m"), "Lyn n [31m");
  assert.equal(nameIn("\u202eneveS\u2066"), "neveS", "a mark that turns the text round is kept");
  assert.equal(nameIn("a".repeat(200))?.length, NAME_MAX);
  assert.equal(nameIn(`${"a".repeat(58)}👩‍🚀`), "a".repeat(58), "half of a picture is kept");
  for (const none of ["", "  \t ", undefined, null]) assert.equal(nameIn(none), undefined);
  for (const wrong of [7, {}, ["Lynn"]]) assert.throws(() => nameIn(wrong), /Your name is text\./);
  const e = boot();
  await e.save({ name: " Lynnarize Seven " });
  assert.equal(e.store.settings.name, "Lynnarize Seven");
  await e.save({ notify: false });
  assert.equal(e.store.settings.name, "Lynnarize Seven", "another setting saved takes it away");
  await assert.rejects(e.save({ name: 7 }), /Your name is text\./);
  await e.save({ name: "" });
  assert.equal(e.store.settings.name, undefined);
});

test("The tile has one whole character: the first letter in upper case, or a picture or a letter of any script as it is", () => {
  for (const [name, one] of [["lynnarize seven", "L"], ["  éva", "É"], ["👩‍🚀 Sally", "👩‍🚀"], ["🇮🇩 Budi", "🇮🇩"], ["李雷", "李"], ["নীলা", "নী"], ["ßeta", "ß"], ["“Bo” Diddley", "B"], ["7of9", "7"], ["-", "-"], ["", ""]]) assert.equal(initialOf(name), one, name);
  assert.equal(firstName("Lynnarize Seven"), "Lynnarize");
  assert.equal(firstName(" 李雷 "), "李雷");
});

test("No count, agent, bot, computer or server is given the name: the ping has no word of it, a server keeps none, and nothing in the engine reads it", async () => {
  const sent: string[] = [];
  let now = Date.parse("2026-12-25T10:00:00Z");
  const ping = new UsagePing({ home: mkdtempSync(join(tmpdir(), "lc-name-ping-")), url: "https://usage.example/api/usage", version: "1", settings: () => ({ name: "Lynnarize Seven" }) as Settings, fetch: (async (url: string, init: RequestInit) => (sent.push(`${url} ${JSON.stringify(init.headers)} ${init.body}`), new Response(null, { status: 204 }))) as unknown as typeof fetch, now: () => now, platform: "darwin", arch: "arm64" });
  ping.add({ at: now, threadId: "t", projectId: "p", agent: "a", provider: "claude", model: "opus", inputTokens: 100, outputTokens: 40, cacheReadTokens: 0, costUsd: 0 } as unknown as UsageRecord);
  now += 2 * 86_400_000;
  await ping.tick();
  assert.equal(sent.length, 1);
  assert.doesNotMatch(sent[0], /Lynnarize|Seven/);
  const there = boot({ server: {} });
  await there.save({ name: "Lynnarize Seven" });
  assert.equal(there.store.settings.name, undefined, "a server's engine keeps your name");
  // The settings go out whole to the window alone (api.ts, the snapshot; store.ts, the event). Everything else reads the fields it needs, and none of them is this one.
  const dir = new URL("../src/", import.meta.url);
  const files = (readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith(".ts"));
  assert.ok(files.length > 150, "the engine's files weren't found");
  for (const f of files) {
    const code = readFileSync(new URL(f.replaceAll("\\", "/"), dir), "utf8");
    assert.doesNotMatch(code, /\bsettings(?:\(\))?\??\.name\b|settings\["name"\]/, `${f} reads the name`);
    const whole = code.match(/\.\.\.(?:this\.)?(?:\w+\.)*store\.settings\b|\bsettings: (?:this\.)?(?:\w+\.)*store\.settings\b(?!\.)|JSON\.stringify\((?:this\.)?(?:\w+\.)*store\.settings\)/g) ?? [];
    assert.equal(whole.length, f === "api.ts" ? 1 : 0, `${f} hands the settings on whole: ${whole.join(", ")}`);
  }
});

test("Your name is a row of General that saves on Enter and on leaving, and Restore defaults leaves it alone", () => {
  const general = ui("settings/General.tsx");
  assert.match(general, /<ChoiceRow title="Language"[^\n]*\n\s*<NameRow \/>/, "it isn't the second row");
  const row = general.slice(general.indexOf("function NameRow()"), general.indexOf("/** What a new session starts with"));
  const keep = row.slice(row.indexOf("  const keep = "), row.indexOf("  if (away)")).replace("(el: HTMLInputElement)", "(el)");
  const saved: object[] = [];
  const leave = (value: string, dropped = false) => {
    const el = { value };
    new Function("name", "dropped", "save", `${keep}\nreturn keep;`)("Lynn", { current: dropped }, (p: object) => saved.push(p))(el);
    return el.value;
  };
  leave(" Lynnarize Seven ");
  leave("");
  assert.equal(leave(" Lynn "), "Lynn");
  assert.equal(leave("Nope", true), "Lynn", "Escape keeps what was typed");
  assert.deepEqual(saved, [{ name: "Lynnarize Seven" }, { name: "" }]);
  assert.match(row, /maxLength=\{60\}/);
  assert.match(row, /onBlur=\{\(e\) => keep\(e\.currentTarget\)\}[^\n]*e\.key === "Enter" && !e\.nativeEvent\.isComposing \? e\.currentTarget\.blur\(\)/);
  assert.match(row, /if \(away\) return null;/, "a server's page asks for a name");
  assert.ok(!RESTORED.has("name"));
});

test("You stand at the foot of Settings' list, under its last places, and a press goes to the name's row with the keyboard in it", () => {
  const st = ui("Settings.tsx");
  assert.match(st, /<\/nav>\s*(?:\{\/\*[^\n]*\*\/\}\s*)?\{!onServer && <YouFoot onName=\{toName\} \/>\}\s*<\/div>\s*<main/);
  assert.match(st, /const toName = \(\) => \(go\("general", "basics"\), setNaming\(\(n\) => n \+ 1\)\);/);
  assert.match(st, /querySelector<HTMLInputElement>\('\[data-page="general"\] \[data-your-name\]'\)/);
  const foot = st.slice(st.indexOf("function YouFoot("), st.indexOf("What a search finds: the settings themselves"));
  assert.match(foot, /\{name \|\| "Add your name"\}/);
  assert.match(foot, /`\$\{firstName\(name\)\}'s workspace`/);
  assert.match(foot, /name \? initialOf\(name\) : <I\.person /);
});

test("The rail has the letter of your name on a tile, and with none it is the circle it was", () => {
  const rail = ui("Rail.tsx");
  assert.match(rail, /const name = given \|\| \(window\.__LINER__\?\.user\?\.trim\(\) \?\? ""\);/);
  assert.match(rail, /<b className="lc-rail-mark" data-tile=\{given \? "" : undefined\} aria-hidden>\s*\{name \? initialOf\(name\) : <N\.you \/>\}/);
  assert.match(rail, /label=\{p\.shown \? `\$\{name \|\| "You"\}: Settings, usage and more` : circleSays\(name \|\| "You", inside\)\}/);
  // The six taps go by the button, whichever of the two is on it.
  assert.match(rail, /closest\("\.lc-rail-me"\)/);
  assert.match(ui("rail.css"), /\.lc-rail-mark\[data-tile\] \{\s*border-radius: 28%;/);
});
