/*
  The bot screens in the app (ui/src/app/bots): the words their rows and cards say, the faces' shapes and colours, which
  lists leave bots out, and the rules that keep a code session as it was. The pure rules run as they are; the wiring is read
  from the source, as the other UI tests do.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Bot, BotTask, Project, Thread } from "../../contracts/src/index.ts";
import { BOT_LIMITS, BOT_NAME_TAKEN, BOT_SHAPES, BOT_TINTS, botNamed } from "../../contracts/src/bots.ts";
import { botAsks, botLine, botState, BOTS_SHOWN, copyNote, dayWords, jobEdit, liveBots, memoryFrom, saidWords, sendBlock, shownBots, taskWords } from "../../ui/src/app/bots/words.ts";
import { EYE_PATH, SHAPE_NAME, SHAPE_PATH, TINT_COLOUR, TINT_NAME, shapeOf, tintOf } from "../../ui/src/app/bots/faces.ts";
import { moveTargets } from "../../ui/src/app/move-project.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const NOW = new Date(2026, 11, 17, 15, 0).getTime();
const bot = (o: Partial<Bot> = {}) => ({ id: "keel", name: "Keel", face: { shape: "hex", tint: "teal" }, job: "", limit: "shows", threadId: "c_keel", projectId: "p_bots", createdAt: 0, ...o }) as unknown as Bot;
const chat = (o: Partial<Thread> = {}) => ({ id: "c_keel", projectId: "p_bots", title: "Keel", status: "idle", items: [], bot: "keel", ...o }) as unknown as Thread;
const task = (o: Partial<BotTask> = {}) => ({ id: "k1", botId: "keel", title: "Read pull request 43", projectId: "p_fore", state: "working", createdAt: 0, ...o }) as unknown as BotTask;

test("A bot's row says its question first, even when it is paused or has work going", () => {
  const asking = chat({ status: "waiting", asking: { text: "Land the tide fix?" } } as Partial<Thread>);
  const line = botLine(bot({ paused: true }), asking, [task()], { now: NOW });
  assert.deepEqual(line, { text: "Land the tide fix?", asks: true });
  assert.equal(botAsks(asking), true);
});

test("A paused bot's row says Paused, ahead of the work it has going", () => {
  assert.equal(botLine(bot({ paused: true }), chat(), [task()], { now: NOW }).text, "Paused");
});

test("A bot's row names the work it is at, then what came back within a day, then its job, then that it is learning its job", () => {
  assert.equal(botLine(bot(), chat(), [task()], { now: NOW }).text, "Working on Read pull request 43");
  const done = task({ state: "done", endedAt: NOW - 3600_000 } as Partial<BotTask>);
  assert.equal(botLine(bot(), chat(), [done], { now: NOW }).text, "Done: Read pull request 43");
  const old = task({ state: "done", endedAt: NOW - 3 * 86400_000 } as Partial<BotTask>);
  assert.equal(botLine(bot({ job: "Read every pull request before I do.\nBe blunt." }), chat(), [old], { now: NOW }).text, "Read every pull request before I do.");
  assert.equal(botLine(bot(), chat(), [], { now: NOW }).text, "Getting to know its job");
});

test("A deleted bot leaves the lists and the pickers", () => {
  assert.deepEqual(liveBots([bot(), bot({ id: "mast", retired: NOW } as Partial<Bot>)]).map((b) => b.id), ["keel"]);
});

test("A bot's face asks before anything else, sleeps when paused and works while its work runs", () => {
  assert.equal(botState(bot({ paused: true }), chat({ status: "waiting" }), [task()]), "needs");
  assert.equal(botState(bot({ paused: true }), chat(), [task()]), "asleep");
  assert.equal(botState(bot(), chat(), [task()]), "working");
});

test("A piece of work says how it stands in plain words, and read-only work that finished is Done, not waiting to land", () => {
  const at = () => "13:05";
  assert.equal(taskWords(task({ state: "line", after: "after Read pull request 43" } as Partial<BotTask>), undefined), "Waiting after Read pull request 43");
  assert.equal(taskWords(task(), chat({ status: "waiting" })), "Asks you");
  assert.equal(taskWords(task(), chat({ status: "limited", limit: { until: NOW } } as Partial<Thread>), at), "Out of plan until 13:05");
  assert.equal(taskWords(task({ state: "done" }), { ...chat(), toReview: 2 }), "Ready for you");
  assert.equal(taskWords(task({ state: "done" }), chat()), "Done", "it changed no file, so there is nothing to land");
  assert.equal(taskWords(task({ state: "done" }), chat({ work: { botId: "keel", taskId: "k1", reads: true } } as Partial<Thread>)), "Done");
  assert.equal(taskWords(task({ state: "done", landed: { at: NOW, files: 2 } } as Partial<BotTask>), chat()), "Landed");
  assert.equal(taskWords(task({ state: "gone" } as Partial<BotTask>), undefined), "Deleted");
});

test("A copy tells you which of your files it left out, in words without jargon", () => {
  assert.equal(copyNote({ left: 1 }), "1 file you haven't committed isn't in its copy.");
  assert.equal(copyNote({ left: 3 }), "3 files you haven't committed aren't in its copy.");
  assert.equal(copyNote({ inFolder: true }), "Works in the folder itself: it has no commits to copy.");
  assert.equal(copyNote({}), undefined);
  // What the screens say: their quoted words and the text between tags, never the field names in the code.
  const said = (src: string) => [...src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").matchAll(/"([^"\n]*)"|`([^`]*)`|>\s*([^<>{}=;()]+?)\s*</g)].map((m) => m[1] ?? m[2] ?? m[3]).join("\n");
  for (const f of ["bots/words.ts", "bots/BotChat.tsx", "bots/BotPage.tsx", "bots/NewBot.tsx", "bots/BotWork.tsx", "bots/ChatItems.tsx", "bots/StartBots.tsx"]) assert.doesNotMatch(said(ui(f)), /\b(worktree|merge)\b/i, f);
});

test("A memory line says where it came from, and a paused or deleted bot's box says why it can't send", () => {
  assert.equal(memoryFrom({ by: "work", from: "Fix the login crash", at: 0 }), "Learned from Fix the login crash");
  assert.equal(memoryFrom({ by: "you", at: new Date(2026, 11, 2).getTime() }), "You said so, 2 December");
  assert.equal(sendBlock(bot({ paused: true })), "Keel is paused");
  assert.equal(sendBlock(undefined), "This bot was deleted.");
  assert.equal(sendBlock(bot()), undefined);
});

test("The chat's day lines say Today, Yesterday, else the weekday and date", () => {
  assert.equal(dayWords(NOW - 3600_000, NOW), "Today");
  assert.equal(dayWords(NOW - 86400_000, NOW), "Yesterday");
  assert.match(dayWords(NOW - 5 * 86400_000, NOW), /^\w+day \d+ December$/);
});

test("Every face shape has its drawing and its name, every colour its paint and its name, and an unknown one falls back", () => {
  assert.equal(BOT_SHAPES.length, 14);
  assert.equal(BOT_TINTS.length, 11);
  for (const s of BOT_SHAPES) assert.ok(SHAPE_PATH[s]?.startsWith("M") && SHAPE_NAME[s], s);
  for (const t of BOT_TINTS) assert.ok(TINT_COLOUR[t] && TINT_NAME[t], t);
  for (const st of ["awake", "working", "asleep", "needs", "glad"] as const) assert.ok(EYE_PATH[st], st);
  assert.equal(shapeOf("nope"), BOT_SHAPES[0]);
  assert.equal(tintOf(undefined), BOT_TINTS[0]);
});

test("A bot's home never shows as a project: not in code lists, not as a place to move a session", () => {
  assert.match(ui("model.ts"), /export const codeProjects = \(ps: Project\[\]\) => ps\.filter\(\(p\) => !p\.kind\)/);
  const projects = [{ id: "p_fore", name: "Foreshore", path: "/f" }, { id: "p_tide", name: "Tide data", path: "/t" }, { id: "p_bots", name: "Bots", path: "/b", kind: "bot" }] as unknown as Project[];
  assert.deepEqual(moveTargets({ projectId: "p_fore" }, projects).map((p) => p.id), ["p_tide"]);
});

test("Bot chats are kept apart from sessions in the app's state, so every list of sessions leaves them out", () => {
  const engine = ui("engine.ts");
  assert.match(engine, /chats: Thread\[\]/);
  assert.match(engine, /threads: [^\n]*!t\.bot/);
});

test("A code session looks as it did: the bot's parts show only for a bot's own work", () => {
  const s = ui("Session.tsx");
  assert.match(s, /\{thread\.work && <TalkChip thread=\{thread\} \/>\}/);
  assert.match(s, /accessLock=\{thread\.work\?\.reads \?/);
  assert.match(s, /: thread\.work \? <LandRow thread=\{thread\} \/> : undefined/);
  assert.match(ui("Env.tsx"), /const lands = Boolean\(thread\.work && thread\.worktree\)/);
  assert.match(ui("Home.tsx"), /liveBots\(/);
});

test("New opens on a code session each time, and offers bots only once you have one", () => {
  const h = ui("Home.tsx");
  assert.match(h, /useState\(false\)/);
  assert.match(h, /title="New"/);
  assert.match(h, /data-kinds=\{[^}]*\}/);
});

test("The bot screens move nothing under reduced motion and draw no dotted lines", () => {
  const css = readFileSync(new URL("../../ui/src/app/bots/bots.css", import.meta.url), "utf8");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*animation: none/);
  assert.doesNotMatch(css, /dotted|dashed/);
  assert.doesNotMatch(css, /color: var\(--l-ink-5\)|--lc-ink-5/);
});

test("A bot's chat reads as a chat: no time line or Copy row under a turn, its own tools never show as steps, and one rhythm between messages", () => {
  const tl = ui("Timeline.tsx");
  assert.match(tl, /if \(words && marker && !chat\)/, "a Copy row still ends each turn in a chat");
  assert.match(tl, /&& !\(chat && ended === "done"\)\) \{/, "a turn that ended well still draws its time line in a chat");
  assert.match(ui("bots/BotChat.tsx"), /const ownTool = \(it: Item\) => it\.kind === "tool" && \/\(\^\|\[_\.:\]\)bot_\[a-z\]\+\$\/\.test\(it\.tool\);/);
  const css = readFileSync(new URL("../../ui/src/app/bots/bots.css", import.meta.url), "utf8");
  assert.match(css, /\.lc-botchat \.lc-turn \{\s*display: contents;/);
  assert.match(css, /\.lc-botchat \.lc-tl \{\s*gap: 6px;/);
  assert.match(css, /border-radius: 18px 18px 5px 18px;/, "your bubble's corner points at you");
  assert.match(css, /border-radius: 18px 18px 18px 5px;/, "its bubble's corner points at it");
  assert.match(css, /\[data-theme="dark"\] \.lc-botchat \{\s*--lc-bot-b1: rgba\(255, 255, 255, 0\.09\);/, "its bubble fades into the dark paper");
});

test("Its question docks at the box with its answers as pills, and what you type there answers it in your words", () => {
  const chat = ui("bots/BotChat.tsx");
  assert.match(chat, /if \(question && !asking && m\.text\.trim\(\) && !m\.files\.length\) await rpc\("question\.answer"/);
  assert.match(chat, /question && !asking \? "Or say it your way"/);
  assert.match(ui("bots/ChatItems.tsx"), /it\.questions\.length === 1 && !it\.questions\[0\]\.multiSelect/, "several questions keep the app's card");
  // The engine sends "question\nanswer" when no turn waited: the bubble shows the answer alone.
  assert.match(chat, /x\.text === `\$\{q\}\\n\$\{a\}`/);
});

test("Land is said once: the Landed row has no amber edge and no toast follows", () => {
  const w = ui("bots/BotWork.tsx");
  assert.doesNotMatch(w, /toast\.success/);
  assert.match(w, /data-done="" aria-label="Landed"/);
  assert.match(readFileSync(new URL("../../ui/src/app/bots/bots.css", import.meta.url), "utf8"), /\.lc-tray:has\(> \.lc-tray-head > \.lc-bw-land\[data-done\]\) \{\s*--lc-tray-ring: var\(--lc-card-ring\);/);
});

test("Its page says its job once, ends its card with Delete, and shows the tool's mark in its colours", () => {
  const page = ui("bots/BotPage.tsx");
  assert.match(page, /\{!jobLine\(bot\.job\) && <p className="lc-bp-job">Getting to know its job<\/p>\}/);
  assert.match(page, /<button type="button" className="lc-bp-row lc-bp-del l-focus"/);
  assert.match(page, /<ColourMarks\.Provider value>/);
  assert.match(ui("Models.tsx"), /useContext\(ColourMarks\) \? <ColourMark kind=\{kind\} size=\{size\} \/> : <ModelMark kind=\{kind\} size=\{size\} \/>/);
});

test("Where its page would cover the chat, it never opens by itself", () => {
  assert.match(ui("bots/BotChat.tsx"), /if \(open && narrow\(\)\) setOpen\(false\);/);
});

test("A narrow sidebar's Sessions tag says the number alone, so the heading stays whole", () => {
  assert.match(ui("Sidebar.tsx"), /<span className="lc-sb-needs-w"> \{waits === 1 \? "needs" : "need"\} you<\/span>/);
  assert.match(readFileSync(new URL("../../ui/src/app/app.css", import.meta.url), "utf8"), /@container lc-sb-head \(max-width: 216px\) \{\s*\.lc-sb-needs-w \{\s*display: none;/);
});

/** White's contrast on an oklch colour (WCAG), worked out from the colour itself. */
function whiteOn(oklch: string) {
  const [L, C, H] = (oklch.match(/[\d.]+/g) ?? []).map(Number);
  const h = (H * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map((x) => Math.min(1, Math.max(0, x)));
  return 1.05 / (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] + 0.05);
}

test("White words on every bot colour read at 4.6:1 or more, the amber too", () => {
  for (const t of BOT_TINTS) assert.ok(whiteOn(TINT_COLOUR[t]) >= 4.6, `${t}: ${whiteOn(TINT_COLOUR[t]).toFixed(2)}:1`);
});

test("Shows you first says what happens where no copy can be made", () => {
  assert.equal(BOT_LIMITS.shows.note, "It works in its own copy. Nothing reaches your folder until you press Land. Where no copy can be made, it asks you first.");
});

test("A job changed while you edit it is never saved over unseen", () => {
  // Nothing typed: the editor takes the new words.
  assert.deepEqual(jobEdit("Old job", "Old job", "New job"), { take: "New job", changed: false, canSave: false, label: "Save" });
  // Something typed: the typed words stay, the change is said, and the button says Save anyway.
  assert.deepEqual(jobEdit("Old job", "My job", "New job"), { changed: true, canSave: true, label: "Save anyway" });
  // No change meanwhile: Save, and off with nothing typed.
  assert.deepEqual(jobEdit("Old job", "Old job", "Old job"), { changed: false, canSave: false, label: "Save" });
  assert.deepEqual(jobEdit("Old job", "My job", "Old job"), { changed: false, canSave: true, label: "Save" });
  const page = ui("bots/BotPage.tsx");
  assert.match(page, /The job changed meanwhile/);
  assert.match(page, /disabled=\{busy \|\| !st\?\.canSave\}/);
});

test("Many bots never push Sessions away: six show, and any that asks and the open one, the rest behind N more", () => {
  const many = Array.from({ length: 10 }, (_, i) => bot({ id: `b${i}`, name: `B${i}` }));
  const { shown, more } = shownBots(many, (b) => b.id === "b8", "b9", false);
  assert.deepEqual(shown.map((b) => b.id), ["b0", "b1", "b2", "b3", "b4", "b5", "b8", "b9"]);
  assert.equal(more, 2);
  assert.equal(shownBots(many, () => false, null, true).more, 0);
  assert.equal(shownBots(many.slice(0, BOTS_SHOWN), () => false, null, false).more, 0);
  assert.match(ui("App.tsx"), /row\.scrollIntoView\(\{ block: "nearest" \}\);/, "⌘1–9 leaves its row out of sight");
});

test("The chat's live region says the bot's words, cut, or why its turn ended", () => {
  const long = "word ".repeat(80);
  const said = saidWords("Keel", { status: "idle" } as Thread, [{ kind: "turn", status: "done" }, { kind: "text", text: long }]);
  assert.ok(said.startsWith("Keel: word") && said.endsWith("…") && said.length <= 210, said);
  assert.equal(saidWords("Keel", { status: "idle" } as Thread, [{ kind: "text", text: "Hi" }, { kind: "turn", status: "stopped" }]), "Keel stopped");
  assert.equal(saidWords("Keel", { status: "limited" } as Thread, []), "Keel is out of plan");
  assert.equal(saidWords("Keel", { status: "waiting", asking: { text: "Land it?" } } as unknown as Thread, []), "Keel asks: Land it?");
});

test("Opening a bot from Design or Security switches to Code, as a session does", () => {
  assert.match(ui("App.tsx"), /if \(v\.kind === "bot" && getFace\(\) !== "code"\) setFace\("code"\);/);
});

test("New bot stands last in ⌘K's Actions, and the Bots section is drawn over the folders only", () => {
  const app = ui("App.tsx");
  assert.ok(app.indexOf('id: "new-bot"') > app.indexOf('id: "project", label: "Add a project"'), "New bot moves the actions of someone with no bot");
  assert.match(ui("Sidebar.tsx"), /\{onBot && onNewBot && view === "folder" && \(/);
});

test("A bot's box: the + is Attach files, a switch keeps the draft, and the pick is kept while the window lives", () => {
  assert.match(ui("Composer.tsx"), /aria-label="Attach files" title="Attach files" onClick=\{\(\) => clip\.current\?\.click\(\)\}/);
  assert.match(ui("Composer.tsx"), /window\.addEventListener\("lc:flush-draft", flushDraft\)/);
  assert.match(ui("Home.tsx"), /window\.dispatchEvent\(new Event\("lc:flush-draft"\)\), setWithBots/);
  assert.match(ui("bots/StartBots.tsx"), /let lastPicked: string\[\] = \[\];/);
});

test("Its page gives the focus back to the pill, and as a sheet takes it and closes on Esc", () => {
  const chat = ui("bots/BotChat.tsx");
  assert.match(chat, /const closePage = \(\) => \(setPageOpen\(false\), requestAnimationFrame\(\(\) => pill\.current\?\.focus\(\)\)\);/);
  const page = ui("bots/BotPage.tsx");
  assert.match(page, /if \(sheet\) shut\.current\?\.focus\(\);/);
  assert.match(page, /sheet && e\.key === "Escape" && !e\.defaultPrevented/);
});

test("What came back is cut by height with a fade, drawn as markdown", () => {
  const items = ui("bots/ChatItems.tsx");
  assert.match(items, /<StreamedMarkdown className="lc-md" text=\{it\.text\}/);
  assert.match(items, /setLong\(el\.scrollHeight > CUT_PX \+ 2\)/);
  assert.match(readFileSync(new URL("../../ui/src/app/bots/bots.css", import.meta.url), "utf8"), /\.lc-bc-rx\[data-cut\] \{[^}]*mask-image/);
});

test("A chat not in yet shows its pill, the chat's boundary is its own, a late tool still gives New bot a model, and Land asks again", () => {
  const app = ui("App.tsx");
  assert.match(app, /\) : shownBot \? \(\s*\/\/[^\n]*\n\s*<BotWaits bot=\{shownBot\} \/>/);
  assert.match(app, /view\.kind === "session" \|\| view\.kind === "bot" \|\| view\.kind === "group" \? view\.id : ""/);
  assert.match(ui("bots/NewBot.tsx"), /if \(!byHand\) setModelNow\(/);
  assert.doesNotMatch(ui("bots/ChatItems.tsx"), /s\.items\[/, "a change row reads the whole chat on every update");
  // A push on a server's window asks again too: the row then turns into Pushed with Land here.
  assert.match(ui("bots/BotWork.tsx"), /\[taskId, thread\.turns, running, task\?\.landed\?\.at, task\?\.pushed\?\.at, othersRunning\]/);
});

test("Tab and Shift+Tab go round inside New bot, even with Create off", () => {
  const nb = ui("bots/NewBot.tsx");
  assert.match(nb, /else if \(!e\.shiftKey && document\.activeElement === last\) \(e\.preventDefault\(\), first\.focus\(\)\);/);
  assert.match(nb, /if \(e\.shiftKey && document\.activeElement === first\) \(e\.preventDefault\(\), last\.focus\(\)\);/);
});

test("A name another bot of yours has is refused whatever its capitals and spaces, on a new bot and a rename, and a deleted bot's name is free again", () => {
  const all = [bot({ id: "gull", name: "Gull" }), bot({ id: "bh", name: "Bug Hunter" }), bot({ id: "mast", name: "Mast", retired: 5 })];
  for (const n of ["Gull", "gull", "  GULL ", "bug   hunter"]) assert.ok(botNamed(all, n), n);
  for (const n of ["", "  ", "Gulls", "Mast"]) assert.equal(botNamed(all, n), undefined, n);
  assert.equal(botNamed(all, "gull", "gull"), undefined, "its own name with other capitals");
  assert.equal(botNamed(all, "Gull", "bh")?.id, "gull");
  const dialog = ui("bots/NewBot.tsx");
  assert.match(dialog, /const taken = !busy && botNameOf\(name\) !== edit\?\.name && Boolean\(botNamed\(bots, name, edit\?\.id\)\);/);
  assert.match(dialog, /const can = Boolean\(name\.trim\(\)\) && !taken && !busy/);
  assert.match(dialog, /\{taken \? \([\s\S]{0,160}\{BOT_NAME_TAKEN\}/);
  assert.equal(BOT_NAME_TAKEN, "You already have a bot with this name.");
});

test("The line that says why work can't land wraps and is read whole, never cut to one line as an ask's own is", () => {
  assert.match(ui("surfaces.css"), /\n\.lc-dask-who \{[^}]*white-space: nowrap;/);
  const rule = ui("bots/bots.css").match(/\n\.lc-bw-land \.lc-dask-who \{([^}]*)\}/)?.[1] ?? "";
  assert.match(rule, /white-space: normal;/);
  assert.match(rule, /overflow: visible;/);
  assert.match(rule, /overflow-wrap: anywhere;/);
  assert.match(ui("bots/BotWork.tsx"), /<p className="lc-dask-who">[\s\S]{0,260}landing\.why/);
});

test("What starts something new in Code is called New everywhere it isn't in a project named beside it", () => {
  const named = (f: string) => [...ui(f).matchAll(/(?:label: |title=|aria-label=|label=)"New chat[^"]*"/g)].map((m) => m[0]);
  for (const f of ["Sidebar.tsx", "App.tsx", "keymap.ts", "ui.tsx", "Home.tsx"]) assert.deepEqual(named(f), [], f);
  assert.match(ui("Sidebar.tsx"), /"No sessions yet", "A session you start shows up here\.", \{ label: "New", /);
});
