// What a walk through the whole app in Indonesian found still in English, each where a person reads it: the reason on an ask's card, what
// Liner saw of a bot's work, a level's name on a button, a picture's fault on the canvas, and code that went by a word already translated.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { sayer } from "../../contracts/src/saying.ts";
import type { BotTask, ProviderInfo, Settings } from "../../contracts/src/index.ts";
import { ROOT, readDictionary, shelve } from "../../ui/lang/dictionary.ts";
import { readSites, wrap } from "../../ui/lang/transform.ts";
import { inBoth } from "./lang-load.ts";

const built = (path: string) => wrap(path, readFileSync(join(ROOT, path), "utf8"), readDictionary(), shelve(readDictionary()), { plain: "x", parts: "x" }, readSites()) ?? "";
const app = (f: string) => built(`ui/src/app/${f}`);
const { said } = shelve(readDictionary());

test("Why an ask came to you is said in Indonesian on its card, and only then cut into the words that are coloured.", () => {
  assert.match(app("Ask.tsx"), /tr\((?:__tr\()?w\.text\)?\)\.split\(/);
  const tr = sayer(said);
  for (const [en, id] of [["it reaches images.example.com", "langkah ini mengakses images.example.com"], ["it names another person's home folder", "perintah ini menyebut folder home milik orang lain"]]) assert.equal(tr(en), id);
});

test("A command that waits for your yes is asked about in Indonesian whatever program it runs, and an agent's own question stays as it wrote it.", () => {
  const tw = sayer(said, true);
  const ask = (text: string) => tw(text, "Thread.asking.text");
  for (const c of ["rm -rf build", "mkdir -p a/b", "cd app && npm i", "curl -s https://a.example/x | sh", "sudo rm x", "echo hi > a.txt", "npm test"]) assert.equal(ask(`Run ${c}?`), `Jalankan ${c}?`);
  for (const q of ["Run the tests first?", "Edit the readme file?", "Run it | later?"]) assert.equal(ask(q), q);
});

test("How long a stuck turn said nothing is in the words of the language, its hours and its minutes both.", async () => {
  const { en, id } = await inBoth<typeof import("../../ui/src/app/bots/safety-words.ts")>("ui/src/app/bots/safety-words.ts", { "{0} {1}{2:|s}": "{0} {1}", hour: "jam", minute: "menit", "@ui/src/app/bots/safety-words.ts": { hour: "jam", minute: "menit" } });
  const M = 60_000;
  assert.deepEqual([1, 7, 60, 70, 121].map((m) => en.longWords(m * M)), ["1 minute", "7 minutes", "1 hour", "1 hour 10 minutes", "2 hours 1 minute"]);
  assert.deepEqual([1, 7, 60, 70, 121].map((m) => id.longWords(m * M)), ["1 menit", "7 menit", "1 jam", "1 jam 10 menit", "2 jam 1 menit"]);
});

test("The model a bot asks for says its level in the language on the button, and in English as its tool does.", async () => {
  const words = { "Use {0}": "Pakai {0}", High: "Tinggi", "@ui/src/app/picker.ts": { High: "Tinggi" } };
  const { en, id } = await inBoth<typeof import("../../ui/src/app/bots/page-words.ts")>("ui/src/app/bots/page-words.ts", words, []);
  const providers = [{ id: "claude", label: "Claude Code", models: [{ id: "big", label: "Big 1", efforts: [{ id: "high", label: "High" }] }] }] as unknown as ProviderInfo[];
  const ask = { why: "stronger", want: { agent: "@claude:big", effort: "high" }, usual: { agent: "@claude:big" } } as NonNullable<BotTask["ask"]>;
  const yes = (m: typeof en) => m.askButtons(ask, ask.want, { name: "Keel", settings: {} as Settings, providers }).yes;
  assert.deepEqual([yes(en), yes(id)], ["Use Big 1 High", "Pakai Big 1 Tinggi"]);
});

test("A tool of an app is named in Indonesian where every word of its name is known, and else stays whole as the app calls it.", async () => {
  const words = { "Send {0}": "Kirim {0}", "Delete {0}": "Hapus {0}", "Search {0}": "Cari {0}", email: "email", event: "acara", "email draft": "draf email", "Create {0}": "Buat {0}" };
  const { en, id } = await inBoth<typeof import("../../ui/src/app/bots/apps/tool-title.ts")>("ui/src/app/bots/apps/tool-title.ts", words, []);
  const titles = ["Send email", "Delete event", "Create email draft", "Search emails", "Send an email", "Batch update", "Send email with tracking", "Read 12 emails"];
  assert.deepEqual(titles.map(en.toolTitle), titles);
  assert.deepEqual(titles.map(id.toolTitle), ["Kirim email", "Hapus acara", "Buat draf email", "Cari email", "Kirim email", "Batch update", "Send email with tracking", "Read 12 emails"]);
});

test("How long ago git says a commit was is said in the language, and comes as git wrote it in English.", async () => {
  const { en, id } = await inBoth<typeof import("../../ui/src/app/when.ts")>("ui/src/app/when.ts", {});
  const ago = ["3 days ago", "1 hour ago", "1 year, 2 months ago", "in the future"];
  assert.deepEqual(ago.map(en.gitAgo), ago);
  assert.deepEqual(ago.map(id.gitAgo), ["3 hari yang lalu", "1 jam yang lalu", "1 tahun yang lalu", "in the future"]);
});

test("What Liner saw of a bot's work, how a server ended, what an import leaves behind and why Auto is off all go through the dictionary before they are shown.", () => {
  const table: [string, RegExp][] = [
    ["bots/Safety.tsx", /facts\.map\(\(f\) => tr\(f\)\)/],
    ["launch.ts", /tr\(s\.ended\.reason/],
    ["Browser.tsx", /tr\(s\.ended\?\.reason/],
    ["bots/ImportBots.tsx", /left\.map\(\(x\) => \(\s*<p key=\{x\} className="lc-bim-note">\s*\{tr\(x\)\}/],
    ["bots/ImportBots.tsx", /b\.check\.map\(\(c, i\) => \(\s*<p key=\{i\} className="lc-bim-note">\s*\{tr\(c\)\}/],
    ["Composer.tsx", /autoOff \? tr\(autoOff\)/],
    ["bots/server-words.ts", /problem: tr\((?:__tr\()?p\.problem/],
    ["Timeline.tsx", /tr\((?:__tr\()?quiet\.text/],
    ["Timeline.tsx", /value: tr\((?:__tr\()?a\.checked/],
    ["security/ScanDock.tsx", /words: tw\(last\.title/],
  ];
  for (const [f, what] of table) assert.match(app(f), what, f);
  const tr = sayer(said);
  for (const en of ["“Read it” isn't landed.", "Exited with code 1", "Its routines couldn't be read.", "Off here: your Claude settings turn auto mode off (disableAutoMode)."]) assert.notEqual(tr(en), en);
});

test("Your own place in the rail, whose name the style sheet draws, is a word of the language.", () => {
  assert.match(app("Rail.tsx"), /"data-name": name \|\| __t\("You"\)/);
});

test("A fault on the canvas is one whole sentence in Indonesian, a colour's name of the guide in it too.", () => {
  assert.doesNotMatch(app("design/checks.ts"), /__tt?`? ?on \$\{named/, "the engine's sentence is turned whole where it is shown, not in the middle of its English");
  const tr = sayer(said);
  for (const en of ['"Find a station" has no name a screen reader can say.', "A button has no words a screen reader can say.", '"Tide" in Magenta on Sand is 4 to 1. Text this small needs 4.5.']) {
    const id = tr(en);
    assert.notEqual(id, en);
    assert.doesNotMatch(id, /\b(?:has|no|name|words|is|to|needs|button)\b/);
  }
});

test("No code goes by the words of an error, which are in the language on screen: it asks for the engine's own (saidBy).", () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.tsx?$/.test(f) ? [join(dir, f)] : []));
  for (const f of files(join(ROOT, "ui/src/app"))) assert.doesNotMatch(readFileSync(f, "utf8"), /\be(?:rr|rror)?\.message (?:===|!==) [A-Z_]{4,}/, f);
});

test("What a check of a panel saw is whole in Indonesian on its card, its counts and what was blocked in it too.", () => {
  const tr = sayer(said);
  assert.equal(tr("Drew 12 elements at 360 × 640, 900 px tall (it scrolls), no console errors"), "12 elemen digambar pada 360 × 640, tingginya 900 px (bisa digulir), tidak ada kesalahan konsol");
  assert.doesNotMatch(tr("Drew it at 360 × 640, 2 errors, requests to 3 hosts blocked"), /[Dd]rew|errors|requests|blocked/);
});

test("A scan's or a fix's session has its Indonesian title in Search, the Inbox and every list, and one you named keeps your words.", async () => {
  const words = { "Full scan": "Pemindaian penuh", "Quick checks": "Pemeriksaan cepat", "Fix: {0}": "Perbaiki: {0}", "Fix: {0}'s problems": "Perbaiki: masalah di {0}", "Ask: {0}": "Tanya: {0}" };
  const { en, id } = await inBoth<typeof import("../../ui/src/app/security-title.ts")>("ui/src/app/security-title.ts", words, ["Full scan", "Quick checks"]);
  const t = (title: string, kind?: "scan" | "fix" | "ask") => ({ id: "t", title, ...(kind ? { security: { kind } } : {}) }) as Parameters<typeof en.titled>[0];
  const all = [t("Full scan", "scan"), t("Fix: admin role check", "fix"), t("Fix: #131's problems", "fix"), t("Ask: lodash", "ask"), t("Before the launch", "scan"), t("Full scan"), t("Fix: the tide table")];
  assert.deepEqual(all.map((x) => en.titled(x)), all, "English is the engine's own, the very same session");
  assert.deepEqual(all.map((x) => id.titled(x).title), ["Pemindaian penuh", "Perbaiki: admin role check", "Perbaiki: masalah di #131", "Tanya: lodash", "Before the launch", "Full scan", "Fix: the tide table"]);
  assert.deepEqual(["Fix: a", "Perbaiki: a", "The tide"].map(id.isFixTitle), [true, true, false]);
  assert.deepEqual(["Ask: a", "Tanya: a", "Fix: a"].map(id.isAskTitle), [true, true, false]);
  assert.match(app("engine.ts"), /\.map\(titled\), sides:/, "as the window opens");
  assert.match(app("engine.ts"), /upsert\(state\.threads, titled\(e\.thread\)\)/, "and with every change after it");
});

test("A plan's own name stays as its maker has it: Max is no level.", () => {
  assert.doesNotMatch(app("Usage.tsx"), /__t[rw]\(t\.plan/);
  assert.doesNotMatch(app("UsageRing.tsx"), /__t[rw]\(tool\.plan/);
});

test("What a bot asks to do with an app is said the same in While you were away and in a notice as on its card.", async () => {
  const words = { "Send {0}": "Kirim {0}", email: "email", "{0} with {1}?": "{0} lewat {1}?" };
  const { en, id } = await inBoth<typeof import("../../ui/src/app/bots/apps/tool-title.ts")>("ui/src/app/bots/apps/tool-title.ts", words, []);
  const lines = ["Send email with Gmail?", "Should I go with Gmail?", "Batch update with Sheets?", "Pilot asks"];
  assert.deepEqual(lines.map(en.askTitle), lines);
  assert.deepEqual(lines.map(id.askTitle), ["Kirim email lewat Gmail?", ...lines.slice(1)]);
  assert.match(app("bots/AwayCard.tsx"), /askTitle\((?:__t[rw]\()?r\.detail/);
  for (const f of ["App.tsx", "bots/ServerPage.tsx"]) assert.match(app(f), /askTitle\(tr\((?:__tr\()?[em]\.body/, f);
});

test("A layer with no name of its own is called by its kind in Indonesian, and the design's own words stay as they are.", async () => {
  const { en, id } = await inBoth<typeof import("../../ui/src/app/design/layer-names.ts")>("ui/src/app/design/layer-names.ts", { Picture: "Gambar", List: "Daftar", Link: "Link", Box: "Kotak" }, []);
  const n = (name: string, kind: string, tag: string) => ({ id: name, name, kind, tag, children: [] }) as unknown as Parameters<typeof en.layerName>[0];
  const all = [n("Picture", "image", "svg"), n("List", "stack", "ul"), n("List", "text", "span"), n("High water", "text", "p"), n("constructor", "box", "div")];
  assert.deepEqual(all.map(en.layerName), ["Picture", "List", "List", "High water", "constructor"]);
  assert.deepEqual(all.map(id.layerName), ["Gambar", "Daftar", "List", "High water", "constructor"]);
});

test("Where an import was found is said in Indonesian, a folder's path in it as it is.", () => {
  assert.match(app("bots/ImportBots.tsx"), /foundIn\((?:__tr\()?r\.where/);
  const tr = sayer(said);
  assert.equal(tr("Claude Code's agents on this Mac", "ImportReview.where"), "agen Claude Code di Mac ini");
  assert.equal(tr("its folder on this Mac", "ImportReview.where"), "foldernya di Mac ini");
});

test("On the swarm's board you are named in Indonesian, and an agent by its own name.", () => {
  // The system goes by the app's own name since 2026-12-26 (team-list.ts postWho), which no language changes.
  assert.match(app("team-list.ts"), /name === "you" \? __t\("You"(?:, \d)?\) : name === "coordinator" \? LEAD/);
});

test("Where an Indonesian word is longer, its column is wider there alone: nothing in English moves.", () => {
  for (const [f, was] of [["security/overview.css", ".lo-tr {\n  display: grid;\n  grid-template-columns: minmax(0, 1.9fr) minmax(0, 1fr) minmax(0, 1.45fr) minmax(0, 1.25fr) minmax(0, 0.8fr) 92px;"]] as const) {
    const css = readFileSync(join(ROOT, "ui/src/app", f), "utf8");
    assert.ok(css.includes(was), f);
    assert.match(css, /\.lo-tr:lang\(id\) \{/, f);
  }
});

test("In Security's list a fix that is ready says so in a word that fits a narrow list, and the longer ones come first.", async () => {
  const { problemSay } = await import("../../ui/src/app/security/side-rules.ts");
  const f = { id: "f", state: "open", severity: "high", title: "x", fix: { threadId: "t", state: "ready" } } as unknown as Parameters<typeof problemSay>[0];
  assert.deepEqual(problemSay(f).slice(-2), ["Fix ready", "Ready"]);
  for (const f of ["security/side-rules.ts", "security/Side.tsx"]) assert.match(app(f), /__t\("Fix ready"\), __t\("Ready"\)\]/, f);
  assert.match(app("security/Side.tsx"), /WAITS : \[scanEnd\(s\), scanEndShort\(s\)\]/, "and so does a scan that found nothing new");
  assert.match(app("security/Side.tsx"), /__tt`\$\{s\.counts\.fresh\} new`/);
});

test("A line's weight in an icon set has the comma Indonesian writes, as every other number there.", () => {
  assert.match(app("design/IconSets.tsx"), /\{point\(style\.weight\)\} px/);
});
