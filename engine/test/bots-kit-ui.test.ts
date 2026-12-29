/*
  A bot's settings, New bot's roles, the skill card and Import bots in the app: what they say and work out from data
  (ui/src/app/bots/settings/kit-words.ts), and the few rules of the screens a test can hold by reading them. Run with
  `node --test engine/test/bots-kit-ui.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import type { Bot, BotMemoryChange, ImportBot, Thread } from "../../contracts/src/index.ts";
import { agoWords, botsWith, fileLine, firstPicks, keyRows, kitWhenWords, lastChange, lineChanges, memoryLines, memoryText, modelThere, partsOf, shuffled, sizeWords, skillChanges, skillFrom, skillsLine, todoLine, warnsOf } from "../../ui/src/app/bots/settings/kit-words.ts";
import { EXPORT_ASK, EXPORT_EXAMPLE, EXPORT_HELPER, EXPORT_HOW, EXPORT_SKILL } from "../../ui/src/app/bots/export-skill.ts";
import { MEMORY_SHOWN_MAX } from "../../ui/src/app/bots/settings/kit-words.ts";
import { botLine, botState } from "../../ui/src/app/bots/words.ts";
import { NEW_SHAPES, NEW_TINTS } from "../../ui/src/app/bots/faces.ts";
import { BOT_MEMORY_MAX } from "../src/bot-memory.ts";
import { readBots } from "../src/bot-import.ts";
import { readBotDoc } from "../src/bot-share.ts";
import { zip } from "./bots-zip-maker.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const now = new Date("2026-12-22T15:00:00").getTime();
const day = 86_400_000;

test("A changed skill shows the lines taken out and put in where they stand, and what stayed as it was", () => {
  assert.deepEqual(lineChanges("a\nb\nc", "a\nx\nc\nd").map((l) => `${l.k[0]}${l.text}`), ["sa", "ob", "ix", "sc", "id"]);
  assert.deepEqual(lineChanges("same", "same"), [{ k: "same", text: "same" }]);
  const long = Array.from({ length: 700 }, (_, i) => `line ${i}`).join("\n");
  assert.equal(lineChanges(long, `${long}!`).length, 1400, "past the limit all of the old and all of the new show, never a part");
  const d = { name: "Ship", when: "a release", text: "1. Go" };
  assert.deepEqual(skillChanges(d, { ...d, when: "any release" }).map((l) => l.text), ["For: a release", "For: any release", "1. Go"]);
});

test("Memory as a file is a line each and comes back the same, whichever way its lines are written", () => {
  const lines = [{ text: "Weeks start on Monday." }, { text: "Ships on Fridays." }];
  assert.deepEqual(memoryLines(memoryText(lines)), lines.map((l) => l.text));
  assert.deepEqual(memoryLines("* one\n\n   two  \n- \n-three"), ["one", "two", "-three"]);
  assert.equal(MEMORY_SHOWN_MAX, BOT_MEMORY_MAX, "the page counts to the engine's own limit");
});

test("The change Undo takes back is the newest one still standing, of the last week", () => {
  const c = (id: string, at: number, o: { who?: "you" | "bot"; op?: "add" | "forget"; undone?: boolean } = {}): BotMemoryChange => ({ id, at, op: "add", who: "bot", line: { id, text: id, at, by: "work" }, ...o });
  assert.equal(lastChange([c("a", now - day), c("b", now - 1000, { undone: true })], "Pilot", now)?.id, "a");
  assert.match(lastChange([c("b", now - 1000, { who: "you", op: "forget" })], "Pilot", now)!.words, /^You removed a line · 14:59$/);
  assert.equal(lastChange([c("a", now - 8 * day)], "Pilot", now), undefined);
});

test("Days, sizes, versions and schedules read as a person says them", () => {
  assert.deepEqual([0, 1, 3, 8].map((d) => agoWords(now - d * day, now)), ["today", "yesterday", "3 days ago", "last week"]);
  assert.deepEqual([12, 48_000, 2_100_000, 10_000_000].map(sizeWords), ["12 B", "48 KB", "2.1 MB", "10 MB"]);
  assert.equal(skillFrom({ by: "bot", v: 3 }, "Pilot"), "Pilot wrote it, you saved it · v3");
  assert.deepEqual([skillsLine([]), skillsLine([{ on: true }]), skillsLine([{ on: true }, { on: false }]), skillsLine(undefined)], ["None yet, all optional", "1 on", "1 on, 1 off", ""]);
  assert.equal(kitWhenWords({ kind: "event", event: "build", minutes: 15 }), "When a build fails");
});

test("An import's chips name every part it brings, and the person is warned of a key it names and a name they have already", () => {
  const b: ImportBot = { key: 0, app: "file", name: "Pilot 2", was: "Pilot", face: { shape: "round", tint: "teal" }, job: "Lead.", limit: "shows", skills: [{ name: "a", when: "b", text: "c" }], routines: [], memory: ["x", "y"], files: [], said: [], keys: ["MARKET_API_KEY"], left: [] };
  assert.deepEqual(partsOf(b).map((p) => p.label), ["Its job", "1 skill", "2 memories"]);
  assert.deepEqual(partsOf({ ...b, job: " ", skills: [], memory: [] }).map((p) => p.label), ["No job"]);
  assert.match(warnsOf(b).join(" "), /MARKET_API_KEY[\s\S]*You already have a Pilot: this one comes as Pilot 2/);
});

test("A bot's chat and connections are parts of their own in an import, its job always comes, and so do skills that only hold the rest of it", () => {
  const b: ImportBot = { key: 0, name: "Deno", face: { shape: "round", tint: "blue" }, job: "Ships.", limit: "shows", skills: [{ name: "The rest", when: "always", text: "x" }], ofJob: 1, memory: [], routines: [], files: [], left: [], app: "openbot", chat: { title: "Ship", at: 1, messages: 1, last: [{ who: "you", text: "Hi" }] }, connections: [{ name: "Notes", kind: "http", reaches: "https://notes.example/mcp", keys: [] }] } as unknown as ImportBot;
  assert.deepEqual(partsOf(b).map((p) => [p.label, Boolean(p.fixed)]), [["Its job", true], ["Chat", false], ["1 skill", true], ["1 connection", false]]);
  assert.equal(partsOf({ ...b, ofJob: undefined }).find((p) => p.k === "skills")!.fixed, undefined, "skills of its own can stay behind");
});

test("A review of every app starts with all its bots ticked but Claude Code's agents, and with those when there is nothing else", () => {
  const bots = [{ key: 0, app: "openbot" as const }, { key: 1, app: "claude" as const }, { key: 2, app: "hermes" as const }];
  assert.deepEqual(firstPicks(bots, true), [0, 2]);
  assert.deepEqual(firstPicks(bots, false), [0, 1, 2]);
  assert.deepEqual(firstPicks([bots[1]], true), [1]);
});

test("What waits for you on a bot that came in is one short line, and nothing waiting says Ready", () => {
  const none = { job: false, off: 0, keys: 0, signIns: 0 };
  assert.equal(todoLine(none), "Ready");
  assert.equal(todoLine({ ...none, off: 1, keys: 2 }), "2 keys to add · 1 routine off");
  assert.equal(todoLine({ job: true, off: 3, keys: 1, signIns: 1 }), "Needs a job · 1 key to add · 3 routines off · 1 connection may not work");
});

test("What is said of a bot in a review is one line that opens to the sentences, but a file somebody gave you shows all of it, and what was unticked is what the engine is told to leave", () => {
  const box = ui("bots/ImportBots.tsx");
  assert.match(box, /<Notes label=\{plural\(notes, "note"\)\} whole=\{whole\}>/);
  assert.match(box, /whole=\{r\.from === "file"\}/);
  assert.match(box, /<WontCome left=\{step\.r\.left\} whole=\{step\.r\.from === "file"\} \/>/);
  assert.match(box, /rpc\("bots\.importMake", \{ id: step\.r\.id, picks, without,/);
  assert.match(ui("bots/ImportRow.tsx"), /\(whole \? parts\.map\(\(p\) => p\.k\) : \[\]\)/);
});

test("Shuffle gives another body and another colour that no bot of yours has, while there is one", () => {
  const at = { shape: "ghost", tint: "red" };
  for (const roll of [0, 0.3, 0.7, 0.9999, 1]) {
    const f = shuffled(NEW_SHAPES, NEW_TINTS, [{ shape: "squircle", tint: "navy" }], at, roll);
    assert.ok(f.shape !== at.shape && f.tint !== at.tint && !(f.shape === "squircle" && f.tint === "navy"));
  }
  assert.ok(shuffled(["ghost"], ["red"], [], at, 0.5), "with one face there is, that one");
});

test("A skill offer waiting for you shows on the bot's row as a question it asks, and its face stays as it was", () => {
  const bot = { id: "b", name: "Pilot", job: "Lead.", skillAsk: "Release checklist" } as Bot;
  const chat = { status: "idle" } as Thread;
  assert.deepEqual(botLine(bot, chat, []), { text: "Make “Release checklist” a skill?", asks: true });
  assert.equal(botState(bot, chat, []), "awake");
  assert.equal(botState({ ...bot, skillAsk: undefined }, chat, []), "awake");
});

test("The file Liner's export skill asks for is one Liner reads, and the skill says never to write a key", () => {
  const doc = readBotDoc(JSON.stringify(EXPORT_EXAMPLE));
  assert.equal(doc.bots[0].routines.length, 2);
  assert.ok(EXPORT_SKILL.includes(JSON.stringify(EXPORT_EXAMPLE, null, 2)));
  assert.match(EXPORT_SKILL, /Never write a key, a password, a token/);
  assert.match(EXPORT_SKILL, /Export my bots for Liner/);
});

test("Show me how says of the export file only what Liner does with one: packed it brings the files, unpacked it brings the bots without them, and it is refused whole for what the steps name", () => {
  const line = (name: string) => EXPORT_HOW.find((x) => x.name.startsWith(name))!.line;
  const json = JSON.stringify(EXPORT_EXAMPLE);
  const read = (data: Buffer, name: string) => readBots({ from: "grok", name, data, env: {}, projects: [], have: [] });
  const packed = [{ path: "liner-bots.json", data: json }, { path: "files/1/guide.md", data: "Read me." }];
  assert.deepEqual(read(zip(packed), "liner-bots.zip").bots[0].bot.files.map((f) => f.name), ["guide.md"]);
  assert.match(line("Download the .zip"), /choose liner-bots\.json instead: the bots still come, without their files/);
  const bare = read(Buffer.from(json), "liner-bots.json");
  assert.equal(bare.bots[0].bot.name, "Scout");
  assert.deepEqual(bare.bots[0].bot.files, []);
  const no = line("If Liner won't take it");
  assert.match(no, /another archive or a \.env in it, over 200 files or over 20 MB, is refused whole/);
  assert.throws(() => read(zip([...packed, { path: "files/1/more.zip", data: "x" }]), "x.zip"), /another archive/);
  assert.throws(() => read(zip([...packed, { path: "files/1/.env", data: "x" }]), "x.zip"), /\.env/);
  assert.throws(() => read(zip([...packed, ...Array.from({ length: 200 }, (_, i) => ({ path: `files/1/n${i}.md`, data: "x" }))]), "x.zip"), /200 files/);
  // The name and the words to say are the ones the skill itself goes by.
  assert.ok(EXPORT_SKILL.startsWith(`# ${EXPORT_HELPER}\n`));
  assert.ok(EXPORT_SKILL.includes(`"${EXPORT_ASK}"`));
  assert.ok(line("Ask it for the file").includes(EXPORT_ASK));
  const pop = ui("bots/ImportBots.tsx");
  assert.match(pop, /aria-expanded=\{how\}[^\n]*onClick=\{\(\) => setHow\(!how\)\}>\s*<I\.external size=\{14\} \/>\s*Show me how/);
  assert.match(pop, /EXPORT_HOW\.map/);
});

test("The skill card shows all of the bot's words before Save, and says whose offer it is", () => {
  const card = ui("bots/settings/SkillOffer.tsx");
  assert.match(card, /\{it\.draft\.text\}/);
  assert.match(card, /For: \{it\.draft\.when\}/);
  assert.match(card, /rpc\("bots\.answerSkill"/);
  assert.doesNotMatch(card, /dangerouslySetInnerHTML|bots\.saveSkill/);
  const css = ui("bots/settings/settings.css");
  assert.match(card, /<Whole label="Its words" lines=\{linesIn\(it\.draft\.text\)\}/, "with how many lines there are");
  assert.match(css, /\.lc-whole-b \{[^}]*overflow: auto;/, "a long one scrolls, it is never cut");
  assert.match(ui("bots/settings/Whole.tsx"), /\{more && \([\s\S]{0,240}More below/, "and says there is more below");
});

test("The panel, the skill card and the pop-ups have an ink main button, and red stays Send's", () => {
  const inked = [...["bots/bots.css", "bots/newbot.css", "bots/settings/settings.css"].map(ui).join("\n").replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /--lc-act: var\(--l-ink\);/.test(m[2])).flatMap((m) => m[1].split(",").map((x) => x.trim()));
  for (const c of [".lc-newbot", ".lc-bs", ".lc-sko"]) assert.ok(inked.includes(c), c);
  for (const f of ["ImportBots.tsx", "NewBot.tsx", "settings/ShareCopy.tsx"]) assert.match(ui(`bots/${f}`), /className="lc-newbot/, f);
});

test("Typed words are never lost to Escape or Back without a question, and a bot that lives elsewhere is still there to read", () => {
  for (const f of ["Skills", "Memory"]) {
    const s = ui(`bots/settings/${f}.tsx`);
    assert.match(s, /useInner\(inner, leaving\.leave\);/, `${f}: the panel's back arrow asks too`);
    assert.match(s, /leaving\.asking \? leaving\.stay\(\) : leaving\.leave\(\)/, `${f}: Escape asks, and Escape again keeps writing`);
    assert.match(s, /readOnly=\{locked\}/, f);
  }
  assert.match(ui("bots/settings/Leaving.tsx"), /autoFocus onClick=\{of\.stay\}/, "the safe way has the focus");
  assert.match(ui("bots/BotSettings.tsx"), /disabled=\{Boolean\(bot\.lives\) && part !== "skills" && part !== "memory"\}/);
  // The job is written on a page of the same settings, and was dropped without a word by the arrow and the ×.
  assert.match(ui("bots/settings/About.tsx"), /useInner\(inner, typed \? leaving\.leave : null\);/, "the job is asked about too");
});

test("Quick asks don't show while the bot asks you something, as what you send then is your answer", () => {
  // Not while it asks you something: they fold away with the box standing on them, and come back once you answered.
  assert.match(ui("bots/BotChat.tsx"), /<QuickAsks bot=\{bot\} asks=\{Boolean\(question \|\| asking\)\}/);
  assert.match(ui("bots/settings/QuickAsks.tsx"), /<Unfold open=\{quick\.length > 0 && !asks && !bot\.paused && !bot\.lives\}>/);
});

test("A double click on a quick ask, or Enter held down on it, sends it once", () => {
  // One at a time (busy.ts whileBusy, ui-polish-port.test.ts), and the second click by its count, as the first may be over by then.
  assert.match(ui("bots/settings/QuickAsks.tsx"), /const going = useRef\(false\);[\s\S]*onClick=\{\(e\) => e\.detail < 2 && void whileBusy\(going, \(\) => \{\}, \(\) => onAsk\(q\)\)\.catch\(\(\) => \{\}\)\}/);
  assert.match(ui("bots/settings/QuickAsks.tsx"), /onKeyDown=\{\(e\) => e\.repeat && e\.key === "Enter" && e\.preventDefault\(\)\}/);
});

test("Import bots opens from its own event and from Search, and New bot sends the role it started from", () => {
  const app = ui("App.tsx");
  assert.match(app, /window\.addEventListener\(IMPORT_EVENT, on\)/);
  // In the menu of all your bots, which Search shows whole (rail.test.ts), so it is there once.
  assert.match(ui("bots-menu.tsx"), /id: "import-bots", label: "Import bots"[^\n]*onPick: openImportBots/);
  assert.match(ui("bots/import-nav.ts"), /export const openImportBots = \(\) => window\.dispatchEvent\(new CustomEvent\(IMPORT_EVENT\)\)/);
  assert.match(ui("bots/NewBot.tsx"), /\.\.\.\(role \? \{ role: role\.id \} : \{\}\)/);
});

test("A role with several skills shows them all without a scroll, each a row that unfolds its words, one at a time, and one skill is there whole", () => {
  const form = ui("bots/ComesWith.tsx");
  const rows = form.slice(form.indexOf("function SkillRows("));
  assert.match(form, /const skills = roleSkills\(role, ASKED\);/, "every skill of the role in the app's language, not its first");
  assert.match(form, /const rows = open === "skill" && skills\.length > 1;/);
  assert.match(form, /\{open === "skill" && !rows && \(\s*<>\s*<b>\{role\.skill\.name\}<\/b>\s*<span>For when \{role\.skill\.when\}<\/span>\s*<p>\{role\.skill\.text\}<\/p>/, "one skill has no row to press");
  // One name is kept, so a row that opens shuts the other, and what a row says it opens is drawn by the app's own fold.
  assert.match(rows, /const \[row, setRow\] = useState<string \| null>\(null\);/);
  assert.match(rows, /className="lc-nb-sk l-focus" aria-expanded=\{row === s\.name\} onClick=\{\(\) => setRow\(row === s\.name \? null : s\.name\)\}/);
  assert.match(rows, /<b>\{s\.name\}<\/b>\s*<span>For when \{s\.when\}<\/span>[\s\S]*<Unfold open=\{row === s\.name\}>\s*<p>\{s\.text\}<\/p>/);
  // The last of five stands at the foot of the list, where its words unfold out of sight.
  assert.match(rows, /ref=\{row === s\.name \? at : undefined\}/);
  assert.match(rows, /if \(low > 0\) box\.scrollBy\(\{ top: low, behavior: prefersReducedMotion\(\) \? "auto" : "smooth" \}\);\s*\}, MOTION\.fold\);/, "the list moves to them once they are there");
  // Among Indonesian words the English ones are said to be meant, and in English nothing is.
  assert.match(form, /\{ASKED === "id" && \(open === "skill" \|\| open === "routine"\) && <span className="lc-nb-en">/);
  const css = ui("bots/newbot.css");
  assert.match(css, /\.lc-nb-sks \{[^}]*max-height: none;/, "as tall as its rows while no words are open");
  assert.match(css, /\.lc-nb-sks:has\(\.lc-unfold\) \{[^}]*max-height: \d+px;/, "and it scrolls once some are");
  assert.match(css, /\.lc-nb-sks > \.lc-unfold \{[^}]*overflow-anchor: none;/, "the row pressed stays in sight while the words above it fold away");
});

test("Nothing on these screens is a class another screen has already, so neither changes the other's look", () => {
  const mine = ["bots/import.css", "bots/newbot.css", "bots/settings/settings.css", "bots/settings/page.css"].map(ui).join("\n");
  const names = new Set([...mine.matchAll(/\.(lc-(?:bim|bs-|rl|sko|qa|share|roles|tick|whole)[a-z0-9-]*)/g)].map((m) => m[1]));
  // Every other stylesheet the app has: a leftover rule for the same name in one of them once squashed the fields here to a line.
  const root = new URL("../../ui/src/app/", import.meta.url);
  // bring.css is the same import in the whole window, which draws these very rows and dresses them for it.
  const own = ["bots/import.css", "bots/bring.css", "bots/newbot.css", "bots/settings/settings.css", "bots/settings/page.css"];
  const others = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".css") && !own.includes(f.split("\\").join("/"))).map(ui).join("\n");
  assert.deepEqual([...names].filter((n) => new RegExp(`\\.${n}(?![\\w-])`).test(others)), []);
});

test("A file's line says when the bot read it, or that its work was given it, and only when neither when you added it", () => {
  const now = new Date(2026, 11, 23, 12).getTime();
  const f = { name: "a.md", size: 48_000, at: now - 9 * 86_400_000 };
  assert.equal(fileLine(f, now), "48 KB · added last week");
  assert.equal(fileLine({ ...f, read: { at: now, by: "chat" } }, now), "48 KB · read today");
  assert.equal(fileLine({ ...f, read: { at: now - 86_400_000, by: "work" } }, now), "48 KB · given to its work yesterday");
});

test("A skill says whose it is, a project's by the project's name", () => {
  assert.equal(skillFrom({ by: "project", v: 1 }, "Pilot", "foreshore"), "From foreshore");
  assert.equal(skillFrom({ by: "project", v: 2 }, "Pilot"), "From a project · v2");
  assert.equal(skillFrom({ by: "liner", v: 1 }, "Pilot"), "Comes with Liner");
});

test("A bot's keys are the ones for a project it may work in, each with whether its work may use it and when it asks, and never one that could go nowhere", () => {
  const e = { projects: ["p1"], mine: true, createdAt: 0, uses: [] };
  const entries = [
    { ...e, id: "1", name: "STRIPE", bots: ["pilot"], ask: "first" as const },
    { ...e, id: "2", name: "TIDE", bots: "all" as const, ask: "each" as const, projects: ["p1", "p2", "p3"] },
    { ...e, id: "3", name: "OTHER", bots: ["pilot"], ask: "never" as const, projects: ["elsewhere"] },
    { ...e, id: "4", name: "PATH", bots: ["pilot"], ask: "never" as const, unusable: "Not a name." },
  ];
  const logins = [{ ...e, id: "5", origin: "https://github.com", user: "sam", bots: ["keel"] }];
  const rows = keyRows({ entries, logins }, { id: "pilot" }, [{ id: "p1", name: "foreshore" }, { id: "p2", name: "site" }, { id: "p3", name: "notes" }]);
  assert.deepEqual(rows.map((r) => [r.name, r.on, r.every, r.line]), [["STRIPE", true, false, "Asks the first time · foreshore"], ["TIDE", true, true, "Asks every time · 3 projects"], ["github.com", false, false, "Login · asks every time · foreshore"]]);
});

test("Taking a key from one bot leaves it with every other that had it, one every bot could use included", () => {
  assert.deepEqual(botsWith(["pilot", "keel"], "pilot", false, []), ["keel"]);
  assert.deepEqual(botsWith("all", "pilot", false, ["pilot", "keel", "cove"]), ["keel", "cove"]);
  assert.deepEqual(botsWith(["keel"], "pilot", true, []), ["keel", "pilot"]);
  assert.equal(botsWith("all", "pilot", true, ["pilot"]), "all");
});

test("New bot says why a model can't be thought with on another computer, and only what is known stops it", () => {
  const tools = [{ id: "claude" as const, label: "Claude Code", installed: true, signedIn: false }, { id: "codex" as const, label: "Codex", installed: false }];
  assert.equal(modelThere("claude:opus", "harbor", undefined), undefined);
  assert.deepEqual([modelThere("claude:opus", "harbor", tools)?.stops, modelThere("codex:gpt", "harbor", tools)?.stops], [false, true]);
  assert.match(modelThere("claude.work:opus", "harbor", undefined)!.words, /only on this computer/);
  assert.equal(modelThere("claude:opus", "harbor", [{ id: "claude", label: "Claude Code", installed: true, signedIn: false, key: true }]), undefined, "on a key you gave it there, it needs no sign-in");
});
