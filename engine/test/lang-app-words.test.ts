// Sentences the app builds from pieces (names in a list, a count and what was done with it, a short number, a line the engine writes in
// one of a few shapes) are whole in Indonesian: no English word is left standing in one, and in English each reads as it always did.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ideaCount, ideaStyle, NO_PROJECT, type BotTask, type LimitWindow, type PanelAccess } from "../../contracts/src/index.ts";
import { ROOT, readDictionary, shelve, wordFor } from "../../ui/lang/dictionary.ts";
import { bare, parse, piecesOf } from "../../ui/lang/pieces.ts";
import { readSites, wrap } from "../../ui/lang/transform.ts";
import { programWhere, widerAccess } from "../src/addons.ts";
import { ownJobFirst } from "../src/bot-groups.ts";
import { PAUSED_AFTER } from "../src/bot-pause.ts";
import { waitWhy } from "../src/bot-rules.ts";
import { say } from "../src/say.ts";
import { inBoth } from "./lang-load.ts";

const built = (path: string) => wrap(path, readFileSync(join(ROOT, path), "utf8"), readDictionary(), shelve(readDictionary()), { plain: "x", parts: "x" }, readSites()) ?? "";
const NOW = new Date(2026, 11, 24, 12, 0).getTime();

test("Names in a list are joined by the word of the language, with the comma Indonesian has before it once there are three.", async () => {
  const { en, id } = await inBoth<typeof import("../../ui/src/app/list-words.ts")>("ui/src/app/list-words.ts", { "{0} and {1}": "{0} dan {1}", "{0} or {1}": "{0} atau {1}" });
  const lists = [[], ["Ana"], ["Ana", "Budi"], ["Ana", "Budi", "Citra"]];
  assert.deepEqual(lists.map(en.andList), ["", "Ana", "Ana and Budi", "Ana, Budi and Citra"]);
  assert.deepEqual(lists.map(id.andList), ["", "Ana", "Ana dan Budi", "Ana, Budi, dan Citra"]);
  assert.deepEqual([en.orList(lists[3]), id.orList(lists[3])], ["Ana, Budi or Citra", "Ana, Budi, atau Citra"]);
});

test("Every list of names in the app goes through the one helper, so none is joined with an English word.", () => {
  for (const f of ["bots/first-run.ts", "bots/page-words.ts", "bots/ServerTools.tsx", "bots/Chain.tsx", "usage-words.ts", "vault-catch.ts", "Home.tsx", "Session.tsx", "Crew.tsx", "AddonsPage.tsx", "Setup.tsx", "Usage.tsx", "Sidebar.tsx", "security/StartScan.tsx", "settings/General.tsx", "design/Ways.tsx"])
    assert.doesNotMatch(readFileSync(join(ROOT, "ui/src/app", f), "utf8"), /\.join\("(?:’s)? (?:and|or) "\)/, f);
});

test("A short number says rb and jt in Indonesian everywhere, never a k or an M that reads as a thousand million.", async () => {
  const model = await inBoth<{ compact: (n: number) => string }>("ui/src/app/model.ts", {});
  const wake = await inBoth<typeof import("../../ui/src/app/bots/wake-words.ts")>("ui/src/app/bots/wake-words.ts", {});
  assert.deepEqual([950, 7500, 152_000, 1_234_567].map(model.en.compact), ["950", "7.5k", "152k", "1.2M"]);
  assert.deepEqual([950, 7500, 152_000, 1_234_567].map(model.id.compact), ["950", "7,5 rb", "152 rb", "1,2 jt"]);
  assert.deepEqual([1500, 140_000, 3_000_000].map(wake.en.tokenWords), ["1.5k", "140k", "3M"]);
  assert.deepEqual([1500, 140_000, 3_000_000].map(wake.id.tokenWords), ["1,5 rb", "140 rb", "3 jt"]);
  assert.equal(wake.id.dailyClock("07:00"), "7.00", "a time of day as every other one is written there");
});

test("A size and a load with a decimal have the comma of the language in the notice of a full disk too, as in Settings.", async () => {
  const { en, id } = await inBoth<typeof import("../../ui/src/app/load-notice.ts")>("ui/src/app/load-notice.ts", {});
  assert.deepEqual([6.7, 24].map((gb) => en.sizeWords(gb * 1024 ** 3)), ["6.7 GB", "24 GB"]);
  assert.deepEqual([6.7, 24].map((gb) => id.sizeWords(gb * 1024 ** 3)), ["6,7 GB", "24 GB"]);
  const busy = { warn: "cpu", load1: 14.38, cpus: 10 } as Parameters<typeof id.loadNoticeWords>[0];
  assert.match(en.loadNoticeWords(busy)!.body, /14\.4 /);
  assert.match(id.loadNoticeWords(busy)!.body, /14,4 /);
});

test("What a piece of work in line waits for is said whole in Indonesian, in every shape the engine writes it.", async () => {
  const words = {
    "After “{0}”, its own job": "Setelah “{0}”, tugasnya sendiri", "After “{0}”, {1} part": "Setelah “{0}”, bagian {1}", "{0}'s": "{0}", "the helper's": "asisten", "After “{0}” in {1}": "Setelah “{0}” di {1}", "After “{0}”": "Setelah “{0}”",
    "Waits for “{0}”, which failed": "Menunggu “{0}”, yang gagal", "Waits for “{0}”, whose bot was deleted": "Menunggu “{0}”, yang botnya dihapus", "Resume, as all bots are paused": "dilanjutkan, karena semua bot dijeda", "Waiting {0}": "Menunggu giliran {0}", "Waiting for {0}": "Menunggu {0}", Waiting: "Menunggu",
  };
  const { en, id } = await inBoth<typeof import("../../ui/src/app/bots/words.ts")>("ui/src/app/bots/words.ts", words, []);
  const said = (m: typeof en, after?: string) => m.taskWords({ id: "t", botId: "b", state: "line", after } as never, undefined);
  const table: [string | undefined, string, string][] = [
    [undefined, "Waiting", "Menunggu"],
    ["After “Read it”, its own job", "Waiting after “Read it”, its own job", "Menunggu giliran setelah “Read it”, tugasnya sendiri"],
    ["After “Read it”, Keel's part", "Waiting after “Read it”, Keel's part", "Menunggu giliran setelah “Read it”, bagian Keel"],
    ["After “Read it”, the helper's part", "Waiting after “Read it”, the helper's part", "Menunggu giliran setelah “Read it”, bagian asisten"],
    ["After “Read it” in foreshore", "Waiting after “Read it” in foreshore", "Menunggu giliran setelah “Read it” di foreshore"],
    ["After “Read it”", "Waiting after “Read it”", "Menunggu giliran setelah “Read it”"],
    ["Waits for “Read it”, which failed", "Waits for “Read it”, which failed", "Menunggu “Read it”, yang gagal"],
    ["Waits for “Read it”, whose bot was deleted", "Waits for “Read it”, whose bot was deleted", "Menunggu “Read it”, yang botnya dihapus"],
    ["Resume, as all bots are paused", "Waiting for Resume, as all bots are paused", "Menunggu dilanjutkan, karena semua bot dijeda"],
  ];
  for (const [after, english, indonesian] of table) assert.deepEqual([said(en, after), said(id, after)], [english, indonesian]);
});

test("Every line the engine writes in those shapes is known here, so a changed sentence of its own is noticed.", async () => {
  // Each piece of the two files in brackets: a line that comes back without them is one no shape was made for.
  const marked = (path: string) => Object.fromEntries(piecesOf(parse(path, readFileSync(join(ROOT, path), "utf8"))).filter((s) => s.shown === "yes").map((s) => [s.key, `[${bare(s.key)}]`]));
  const after = await inBoth<typeof import("../../ui/src/app/bots/after-words.ts")>("ui/src/app/bots/after-words.ts", marked("ui/src/app/bots/after-words.ts"), []);
  const on = { title: "Read it", state: "failed" } as BotTask;
  const waits = [ownJobFirst("Read it"), PAUSED_AFTER, waitWhy({ ...on, state: "working" }, "Keel", ""), waitWhy({ ...on, state: "line" }, undefined, ""), waitWhy(on, "Keel", ""), waitWhy({ ...on, state: "gone" }, "Keel", ""), waitWhy({ ...on, state: "stopped" }, "Keel", ""), ...["whose bot was taken out", "whose bot was deleted", "as the helper left the group"].map((gone) => waitWhy({ ...on, state: "stopped", stoppedBy: "out" }, "Keel", gone))];
  for (const line of waits) assert.deepEqual([after.en.afterWords(line), after.id.afterWords(line).startsWith("[")], [line, true], line);
  const wider = await inBoth<typeof import("../../ui/src/app/wider-words.ts")>("ui/src/app/wider-words.ts", marked("ui/src/app/wider-words.ts"), []);
  const none = {} as PanelAccess;
  const all = { files: true, sessions: "all", composer: true, storage: 2048, ai: true, network: "a.com" } as unknown as PanelAccess;
  const more = [...widerAccess(none, all), ...widerAccess({ ...all, storage: 100, network: "b.com" } as PanelAccess, all), ...widerAccess(none, { sessions: "this" } as unknown as PanelAccess), ...(["darwin", "win32"] as const).map((p) => `Run its own program ${programWhere(p)}`), "Give your agents web_search, weather"];
  assert.equal(more.length, 12);
  for (const line of more) assert.deepEqual([wider.en.widerWords(line), wider.id.widerWords(line).startsWith("[")], [line, true], line);
});

test("A line the engine wrote for you over what an agent was sent is said in Indonesian, and your own words stay as you wrote them.", async () => {
  const { en, id } = await inBoth<typeof import("../../ui/src/app/chat-cards.ts")>("ui/src/app/chat-cards.ts", { "You can use {0} now": "{0} sekarang bisa dipakai", "The team reported: {0} {1:post|posts}": "Tim melapor: {0} kiriman" });
  const wrote = { text: "$STRIPE_KEY is in your commands' environment now. Go on with what needed it.", shown: { text: "You can use STRIPE_KEY now" } };
  assert.deepEqual([en.shownWords(wrote), id.shownWords(wrote)], ["You can use STRIPE_KEY now", "STRIPE_KEY sekarang bisa dipakai"]);
  const typed = { text: "You can use Chart.js now\n\nThat's about this part of the design", shown: { text: "You can use Chart.js now" } };
  assert.equal(id.shownWords(typed), "You can use Chart.js now");
  const team = { text: "[Swarm board update]", shown: { text: "The team reported: 3 posts", reports: [] } };
  assert.deepEqual([en.shownWords(team), id.shownWords(team)], ["The team reported: 3 posts", "Tim melapor: 3 kiriman"]);
});

test("An agent's step is said as done or as going on in either language, whole where it is known and turned only before a name", async () => {
  const words = { "@ui/src/app/team-list.ts": { "Read {0}": "Membaca {0} selesai", "Reading {0}": "Membaca {0}", "Edited {0}": "Sudah mengubah {0}", "Editing {0}": "Mengubah {0}", "Listed {0}": "Sudah mendaftar {0}" } };
  const { en, id } = await inBoth<typeof import("../../ui/src/app/team-list.ts")>("ui/src/app/team-list.ts", words, ["Look at the servers"]);
  assert.deepEqual([en.stepWords("Read a.ts", false), en.stepWords("Edit a.ts", true), en.stepWords("List the dev servers", false), en.stepWords("Look at the servers", true)], ["Read a.ts", "Editing a.ts", "Listed the dev servers", "Look at the servers"]);
  assert.deepEqual([id.stepWords("Read a.ts", false), id.stepWords("Edit a.ts", false), id.stepWords("Edit a.ts", true)], ["Membaca a.ts selesai", "Sudah mengubah a.ts", "Mengubah a.ts"], "a step reads as a command");
  assert.equal(id.stepWords("List the dev servers", false), "List the dev servers", "half of it is English");
  // A command shown without its "cd": its verb is the engine's still, never one written (and so translated) in the app.
  assert.doesNotMatch(readFileSync(new URL("../../ui/src/app/Crew.tsx", import.meta.url), "utf8"), /`Run \$\{/);
});

test("A team member's role is looked up by the engine's own name for it and said last, so it is found in either language", async () => {
  const { en, id } = await inBoth<typeof import("../../ui/src/app/agent-rows.ts")>("ui/src/app/agent-rows.ts", { "@ui/src/app/agent-rows.ts": { Writer: "Penulis", Orchestrator: "Pengatur", Lead: "Pemimpin" } });
  assert.deepEqual(["Writer", "Project Orchestrator", "Swarm Coordinator", "Chart person"].map((role) => en.roleSaid({ role })), ["Writer", "Orchestrator", "Lead", "Chart person"]);
  assert.deepEqual(["Writer", "Project Orchestrator", "Swarm Coordinator", "Chart person"].map((role) => id.roleSaid({ role })), ["Penulis", "Pengatur", "Pemimpin", "Chart person"]);
  // Handed the word itself, the build would translate it on the way in and the list would miss it.
  for (const f of ["Crew.tsx", "team-list.ts"]) assert.doesNotMatch(readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8"), /roleSaid\([\w.]*role\)/);
});

test("The live line says who an agent is and what it was given from the agent's own row, in the window's language, and not from the engine's title", async () => {
  const { en, id } = await inBoth<{ agentSent: (t: unknown) => string | undefined }>("ui/src/app/Crew.tsx", { "@ui/src/app/agent-rows.ts": { Writer: "Penulis" } });
  const row = { kind: "tool", title: "Writer: Writes the labels next", agent: { name: "Writer", task: "Writes the labels next" } };
  assert.equal(en.agentSent(row), "Writer: Writes the labels next");
  assert.equal(id.agentSent(row), "Penulis: Writes the labels next");
  assert.equal(id.agentSent({ kind: "tool", title: "Explore: Look at a.ts" }), "Explore: Look at a.ts", "a row from before agents had one of their own");
  assert.match(readFileSync(new URL("../../ui/src/app/Timeline.tsx", import.meta.url), "utf8"), /isSidekick\(agent\) \? at\(SIDEKICK_WORDS\[on\]\) : at\(KIND_WORDS\.task\[on\], agentSent\(agent\)\)/);
});

test("What a customer sent, and what still comes to you, are words of the language and not the names the engine keeps them by.", async () => {
  const c = await inBoth<typeof import("../../ui/src/app/bots/telegram/customer-words.ts")>("ui/src/app/bots/telegram/customer-words.ts", { "{0} and {1}": "{0} dan {1}", "a {0}": "{0}", "an {0}": "{0}", "The {0}": "{0}", "voice message": "pesan suara", ...Object.fromEntries(["The {0} {1}", "messages it can't read", "messages with no words in them"].map((k) => [k, readDictionary().words.get(k)!])), "@ui/src/app/bots/telegram/customer-words.ts": { photo: "foto", invoice: "tagihan", "{0} {1}s": "{0} {1}" } });
  assert.deepEqual([c.en.mediaWords(["photo", "voice message", "voice message"]), c.id.mediaWords(["photo", "voice message", "voice message"])], ["a photo and 2 voice messages", "foto dan 2 pesan suara"]);
  assert.deepEqual([c.en.mediaWords(["invoice", "photo"], true), c.id.mediaWords(["invoice", "photo"], true)], ["The invoice and a photo", "Tagihan dan foto"]);
  const two = ["message with no words in it", "message with no words in it", "message it can't read", "message it can't read"];
  assert.deepEqual([c.id.mediaWords(two), c.id.mediaWords(two, true)], ["2 pesan tanpa kata-kata dan 2 pesan yang tidak bisa dibacanya", "2 pesan tanpa kata-kata dan 2 pesan yang tidak bisa dibacanya"], "Indonesian has one word for one and for many");
  const t = await inBoth<typeof import("../../ui/src/app/bots/telegram/telegram-words.ts")>("ui/src/app/bots/telegram/telegram-words.ts", { "{0} and {1}": "{0} dan {1}", "{0} still come to you": "{0} tetap diteruskan ke kamu", "@ui/src/app/bots/telegram/telegram-words.ts": { refunds: "refund", complaints: "keluhan", discounts: "diskon", doubts: "yang meragukan" } });
  const all = { refunds: true, complaints: true, discounts: true };
  assert.deepEqual([t.en.stillWords(all), t.id.stillWords(all)], ["Refunds, complaints and doubts still come to you", "Refund, keluhan, dan yang meragukan tetap diteruskan ke kamu"]);
});

test("The folder for work with no project has its name in the language wherever a project's name is drawn, and another project keeps its own.", async () => {
  const { en, id } = await inBoth<{ named: (p: { name: string }) => { name: string } }>("ui/src/app/engine.ts", { "No project": "Tanpa proyek" });
  assert.equal(en.named({ name: NO_PROJECT }).name, "No project");
  assert.equal(id.named({ name: NO_PROJECT }).name, "Tanpa proyek");
  assert.equal(id.named({ name: "foreshore" }).name, "foreshore");
});

test("A level a tool sends in small letters is known by its name, and one with no list beside it says a word and not its id.", async () => {
  const { en, id } = await inBoth<typeof import("../../ui/src/app/picker.ts")>("ui/src/app/picker.ts", { Medium: "Sedang", "Extra high": "Sangat tinggi" });
  assert.deepEqual([en.levelName("medium"), en.levelWord("xhigh"), en.levelName("turbo")], ["Medium", "xhigh", "Turbo"]);
  assert.deepEqual([id.levelName("medium"), id.levelWord("xhigh"), id.levelName("turbo")], ["Sedang", "sangat tinggi", "Turbo"]);
});

test("What a pair's sidekick does is said whole in Indonesian, a mix of jobs too, with the models' names as they are.", async () => {
  const words = {
    "Your mix": "Campuran kamu", "All the code": "Semua kode", Yours: "Milikmu", "tests and builds": "test dan build", "small or tricky edits": "edit kecil atau sulit", "{0}: {1}. {2}: the rest.": "{0}: {1}. {2}: sisanya.",
    "{0} writes every change. {1} plans, hands over and reviews.": "{0} menulis semua kode. {1} merencanakan, menyerahkan, dan meninjau.",
  };
  const { en, id } = await inBoth<typeof import("../../ui/src/app/fusion-words.ts")>("ui/src/app/fusion-words.ts", words);
  assert.deepEqual([en.doesName("all"), id.doesName("all"), id.doesName("runs-small")], ["All the code", "Semua kode", "Campuran kamu"]);
  assert.equal(id.doesLine("all", "Opus", "DeepSeek Flash"), "DeepSeek Flash menulis semua kode. Opus merencanakan, menyerahkan, dan meninjau.");
  assert.equal(id.doesLine("runs-small", "Opus", "DeepSeek Flash"), "DeepSeek Flash: test dan build, edit kecil atau sulit. Opus: sisanya.");
  assert.equal(en.howEnd({ own: ["brief"], handOver: "default" }), "Yours");
  assert.equal(id.howEnd({ own: ["brief"], handOver: "default" }), "Milikmu");
});

test("A plan's window has its name in the language in the limits pop-up.", async () => {
  const { en, id } = await inBoth<{ windowName: (w: LimitWindow) => string }>("ui/src/app/UsageRing.tsx", { "5-hour window": "Batas 5 jam", Weekly: "Mingguan" });
  assert.deepEqual(["5-hour window", "Weekly", "Weekly, Opus"].map((label) => en.windowName({ label } as LimitWindow)), ["5-hour", "Weekly", "Weekly · Opus"]);
  assert.deepEqual(["5-hour window", "Weekly"].map((label) => id.windowName({ label } as LimitWindow)), ["Batas 5 jam", "Mingguan"]);
});

test("While you were away reads whole in Indonesian in the Inbox and to a screen reader, and a bot's post stays the bot's.", async () => {
  const { en, id } = await inBoth<typeof import("../../ui/src/app/bots/wake-words.ts")>("ui/src/app/bots/wake-words.ts", { "Its plan was out.": "Paketnya habis.", "Your morning check was skipped": "Pemeriksaan pagimu dilewati" });
  const row = { at: NOW, botId: "b", kind: "skipped", text: "Morning check: Skipped: its plan was out.", title: "Your morning check was skipped", detail: "Its plan was out." } as const;
  assert.equal(en.awaySaid(row), row.text);
  assert.equal(id.awaySaid(row), "Pemeriksaan pagimu dilewati: Paketnya habis.");
  assert.equal(id.awaySaid({ ...row, kind: "posted", text: "Morning check: two things need you" }), "Morning check: two things need you");
});

test("An error in Indonesian sets the command it names as code, and never plain words after the same verb.", async () => {
  const { errorRuns } = await import("../../ui/src/app/trail-words.ts");
  const code = (s: string) => errorRuns(s).filter((r) => r.code).map((r) => r.text);
  assert.deepEqual(code("Belum masuk (jalankan codex login). Jalankan gh auth login di Terminal, lalu coba lagi."), ["codex login", "gh auth login"]);
  assert.deepEqual(code("Jalankan ulang aplikasinya, lalu jalankan pemeriksaan lagi."), []);
  assert.deepEqual(code("Run claude auth login in a terminal, then send your message again."), ["claude auth login"]);
});

test("An icon set asked for in Indonesian keeps its count and its style, as one asked for in English does.", () => {
  assert.equal(ideaCount("12 weather icons, 2px stroke"), 12);
  assert.equal(ideaCount("12 ikon cuaca, garis 2px, sudut membulat"), 12);
  assert.throws(() => ideaCount("40 ikon cuaca"), /1 to 12/);
  assert.deepEqual(ideaStyle("6 ikon perjalanan, garis 1,25 px, ujung siku, tanpa isian"), ideaStyle("6 travel icons, 1.25 px stroke, square ends, no fill"));
  assert.equal(ideaCount("ikon pesawat 16 px"), undefined);
});

test("What the Browser refuses is told to an agent in English and to you in the language on screen.", () => {
  const page = built("ui/src/app/Browser.tsx");
  assert.match(page, /new Refused\(`Only pages on this [^`]*`, __tt`Only pages on /);
  assert.match(page, /new Refused\(`Only pages on this \$\{os\.machine\}:/);
  assert.match(readFileSync(join(ROOT, "ui/src/app/agentBrowser.ts"), "utf8"), /error: err instanceof Refused \? err\.told : saidBy\(err\)/);
});

test("What was done with several sessions is one sentence for each deed, so the count can stand first.", () => {
  const bar = readFileSync(join(ROOT, "ui/src/app/Sidebar.tsx"), "utf8");
  for (const did of ["Settled", "Snoozed", "Archived", "Moved"]) assert.ok(bar.includes(`bulk((n) => \`${did} \${n}\``), did);
  assert.match(bar, /toast\(said\(plural\(ts\.length, "session"\)\)/);
});

test("Why a routine's run was skipped or stopped follows the word for it in small letters in Indonesian too, and a bot's own reason keeps its first letter.", async () => {
  const { en, id } = await inBoth<typeof import("../../ui/src/app/bots/wake-words.ts")>("ui/src/app/bots/wake-words.ts", { Skipped: "Dilewati", Failed: "Gagal", "Its routine was removed.": "Rutinitasnya sudah dihapus.", "Skipped: its plan was out.": "Dilewati: paketnya sudah habis." }, ["Its routine was removed.", "Skipped: its plan was out."]);
  const said = (m: typeof en, state: string, note: string) => m.lastWords({ id: "r", botId: "b", title: "x", on: true, when: { kind: "daily", at: "07:00" }, week: { from: NOW, tokens: 0 }, weekCap: 1e6 } as never, [{ id: "u", routineId: "r", botId: "b", dueAt: NOW - 1000, state, note } as never], NOW)?.text;
  assert.deepEqual([said(en, "skipped", "Skipped: its plan was out."), said(id, "skipped", "Skipped: its plan was out.")], ["Skipped: its plan was out", "Dilewati: paketnya sudah habis"]);
  assert.deepEqual([said(en, "skipped", "Its routine was removed."), said(id, "skipped", "Its routine was removed.")], ["Skipped: its routine was removed", "Dilewati: rutinitasnya sudah dihapus"]);
  assert.equal(said(id, "failed", "Codex menolak kuncinya."), "Gagal: Codex menolak kuncinya");
});

test("What an ask in the Inbox says beside its command is named in the language, as on its card in the session.", () => {
  assert.match(readFileSync(join(ROOT, "ui/src/app/InboxWaits.tsx"), "utf8"), /<dt>\{tr\(f\.label\)\}<\/dt>/);
});

test("Naming the folder with no project never fails a call whose answer leaves its projects out.", async () => {
  const engine = readFileSync(join(ROOT, "ui/src/app/engine.ts"), "utf8");
  assert.match(engine, /"security\.overview": \(r\) => \(Array\.isArray\(r\.byProject\) \? /);
  assert.match(engine, /"security\.projects": \(r\) => \(Array\.isArray\(r\) \? /);
});

test("A word that is two things in one file has an answer for each, and in English both read as they did.", async () => {
  const { en } = await inBoth<typeof import("../../ui/src/app/same-words.ts")>("ui/src/app/same-words.ts", {});
  assert.deepEqual([en.COMMENT_IT, en.READ_IT, en.CHANGED_FILE, en.ARCHIVE_LIST, en.REMOVE_IT], ["Comment", "Read", "Changed", "Archive", "Remove"]);
  const d = readDictionary();
  const said = (file: string, key: string) => wordFor(d, `ui/src/app/${file}`, { key });
  // Where it stands, what it is there, and what the same word is beside it in that file.
  const table: [string, string, string, string][] = [
    ["Inbox.tsx", "Comment", "COMMENT_IT", "Kirim komentar"],
    ["InboxWaits.tsx", "Read", "READ_IT", "Baca"],
    ["Timeline.tsx", "Changed", "CHANGED_FILE", "Diubah"],
    ["Sidebar.tsx", "Archive", "ARCHIVE_LIST", "Arsip"],
    ["settings/Projects.tsx", "Remove", "REMOVE_IT", "Hapus"],
  ];
  for (const [file, word, name, one] of table) {
    assert.equal(said("same-words.ts", word), one, file);
    assert.notEqual(said(file, word), one, `${word} in ${file} is two things with one answer`);
    assert.match(readFileSync(join(ROOT, "ui/src/app", file), "utf8"), new RegExp(`[{(:? ]${name}\\b`), file);
  }
  // A script of a project is deleted; the project itself is only taken off the list.
  const projects = readFileSync(join(ROOT, "ui/src/app/settings/Projects.tsx"), "utf8");
  assert.match(projects, /<MenuRow title=\{REMOVE_IT\} [^\n]*list\.filter/);
  assert.match(projects, /<ActionRow title=\{`Remove \$\{p\.name\}`\}/);
});

test("A key that is kept elsewhere has its name in the language, in Vault's list and where one is caught in a message.", async () => {
  const words = { "Anthropic API key": "Kunci API Anthropic", "{0} key": "Kunci {0}", "Telegram token of {0}": "Token Telegram {0}", "{0} and {1}": "{0} dan {1}", "That is your {0}": "Itu {0} kamu", "That is {0} from your Vault": "Itu {0} dari Vault kamu" };
  const vault = await inBoth<typeof import("../../ui/src/app/settings/vault-words.ts")>("ui/src/app/settings/vault-words.ts", words, []);
  const names = ["Anthropic API key", "OpenRouter key", "Telegram token of Pilot"];
  assert.deepEqual(names.map(vault.en.keyNameSaid), names);
  assert.deepEqual(names.map(vault.id.keyNameSaid), ["Kunci API Anthropic", "Kunci OpenRouter", "Token Telegram Pilot"]);
  const row = { id: "endpoint.x", label: "OpenRouter key", kind: "api", what: "API endpoint", place: "tools" } as const;
  assert.deepEqual(["kunci open", "openrouter key"].map((q) => vault.id.rowsOf([], [row], "all", q).length), [1, 1], "found by either name");
  const { en, id } = await inBoth<typeof import("../../ui/src/app/vault-catch.ts")>("ui/src/app/vault-catch.ts", words, []);
  const title = (m: typeof en, ...found: string[]) => m.catchWords(found.map((name) => ({ from: 0, to: 9, what: "", name, known: true })), { who: "Pilot", vault: true, where: "session" }).title;
  assert.deepEqual([title(en, "[OpenRouter key]", "[Telegram token of Pilot]"), title(id, "[OpenRouter key]", "[Telegram token of Pilot]")], ["That is your OpenRouter key and Telegram token of Pilot", "Itu kunci OpenRouter dan token Telegram Pilot kamu"]);
  assert.deepEqual([title(en, "STRIPE_KEY"), title(id, "STRIPE_KEY")], ["That is STRIPE_KEY from your Vault", "Itu STRIPE_KEY dari Vault kamu"]);
});

test("No word stays English for the name of the key or the code it stands beside.", async () => {
  // "type", "code" and var() are the code's own to the build (ui/lang/pieces.ts), which left these three behind.
  assert.match(built("ui/src/app/Timeline.tsx"), /a === "type" \? __t\("typed"\) : __t\("pressed keys"\)/);
  assert.match(built("ui/src/app/design/CodeTab.tsx"), /html: __tt`This is the layer itself, .* stay names \(\$\{A_TOKEN\}, not 12\)/);
  const { en, id } = await inBoth<typeof import("../../ui/src/app/rail-rules.ts")>("ui/src/app/rail-rules.ts", { "@ui/src/app/rail-rules.ts": { Home: "Beranda" }, Bots: "Bot" });
  assert.deepEqual([en.PLACE_NAME.code, en.PLACE_NAME.bots, id.PLACE_NAME.code, id.PLACE_NAME.bots], ["Home", "Bots", "Beranda", "Bot"]);
  assert.equal(wordFor(readDictionary(), "ui/src/app/rail-rules.ts", { key: "Home", here: true }), "Beranda");
});

test("A run that was stopped says so once in Indonesian, and a bot's name at the start of a reason keeps its capital.", async () => {
  const words = { Stopped: "Dihentikan", Skipped: "Dilewati", "It was stopped.": "Dihentikan.", "{0} was stopped": "{0} dihentikan", "{0} failed": "{0} gagal", "Its turn failed.": "Gilirannya gagal.", "{0}'s wakes used their {1} tokens for this week.": "{0} sudah menghabiskan {1} token minggu ini." };
  const { en, id } = await inBoth<typeof import("../../ui/src/app/bots/wake-words.ts")>("ui/src/app/bots/wake-words.ts", words, ["It was stopped.", "{0} was stopped", "{0} failed", "Its turn failed.", "{0}'s wakes used their {1} tokens for this week."]);
  const last = (m: typeof en, state: string, note: string) => m.lastWords({ id: "r", botId: "b", title: "x", on: true, when: { kind: "daily", at: "07:00" }, week: { from: NOW, tokens: 0 }, weekCap: 1e6 } as never, [{ id: "u", routineId: "r", botId: "b", dueAt: NOW - 1000, state, note } as never], NOW)?.text;
  assert.deepEqual([last(en, "stopped", "It was stopped."), last(id, "stopped", "It was stopped.")], ["Stopped: it was stopped", "Dihentikan"]);
  assert.equal(last(id, "skipped", "Pilot's wakes used their 40 tokens for this week."), "Dilewati: Pilot sudah menghabiskan 40 token minggu ini");
  const row = { at: NOW, botId: "b", kind: "skipped", text: "Morning check: It was stopped.", title: "Morning check was stopped", detail: "It was stopped." } as const;
  assert.deepEqual([en.awaySaid(row), id.awaySaid(row)], [row.text, "Morning check dihentikan"]);
  assert.equal(id.awaySaid({ ...row, kind: "failed", title: "Morning check failed", detail: "Its turn failed." }), "Morning check gagal: Gilirannya gagal.");
});

test("Why a routine's run failed is said whole in Indonesian, with what its tool said as it came.", () => {
  assert.equal(say("Its turn failed: 401 invalid key", "id"), "Gilirannya gagal: 401 invalid key");
  assert.equal(say("Its turn failed: 401 invalid key", "en"), "Its turn failed: 401 invalid key");
  // The engine's two sentences, as it writes them (bot-wakes.ts).
  assert.match(readFileSync(join(ROOT, "engine/src/bot-wakes.ts"), "utf8"), /note = o\.failed \?\? \(chat\?\.problem\?\.message \? `Its turn failed: \$\{clip\(chat\.problem\.message, 200\)\}` : "Its turn failed\."\);/);
});

test("While you were away says in Indonesian too which bot asks.", async () => {
  const { en, id } = await inBoth<typeof import("../../ui/src/app/bots/wake-words.ts")>("ui/src/app/bots/wake-words.ts", { "{0} asks: {1}": "{0} bertanya: {1}", "Waits for you": "Menunggu kamu" }, ["Waits for you"]);
  const row = { at: NOW, botId: "b", kind: "asks", text: "Pilot asks: Boleh saya kirim ini?", title: "Waits for you", detail: "Boleh saya kirim ini?" } as const;
  assert.deepEqual([en.awaySaid(row), id.awaySaid(row)], [row.text, "Pilot bertanya: Boleh saya kirim ini?"]);
});

test("The folder with no project is called the same where the engine names it itself: in a wait, on an ask, and in a list of designs.", async () => {
  const words = { "No project": "Tanpa proyek", "After “{0}” in {1}": "Setelah “{0}” di {1}", "In your Vault, not allowed for {0} yet": "Ada di Vault kamu, belum diizinkan untuk {0}", "Waits: {0} in {1}": "Menunggu: {0} di {1}", "you are": "kamu", "From {0}": "Dari {0}" };
  const after = await inBoth<typeof import("../../ui/src/app/bots/after-words.ts")>("ui/src/app/bots/after-words.ts", words, []);
  assert.deepEqual([after.en, after.id].map((m) => m.afterWords(`After “Read it” in ${NO_PROJECT}`)), ["After “Read it” in No project", "Setelah “Read it” di Tanpa proyek"]);
  assert.equal(after.id.afterWords("After “No project” in foreshore"), "Setelah “No project” di foreshore", "a title of yours is never taken for it");
  const vault = await inBoth<typeof import("../../ui/src/app/settings/vault-words.ts")>("ui/src/app/settings/vault-words.ts", words, []);
  const ask = { name: "STRIPE_KEY", have: true, project: NO_PROJECT } as never;
  assert.deepEqual([vault.en, vault.id].map((m) => m.askWords(ask, "Pilot").stands), ["In your Vault, not allowed for No project yet", "Ada di Vault kamu, belum diizinkan untuk Tanpa proyek"]);
  for (const [file, shown] of [["VaultAsk.tsx", "`Allow for ${projectSaid(secret.project)}`"], ["AppAsk.tsx", "<dd>{projectSaid(a.project)}</dd>"], ["worklists-parts.tsx", "<b>{projectSaid(u.project)}</b>"], ["bots/settings/kit-words.ts", "`From ${projectSaid(project) ?? \"a project\"}`"], ["bots/safety-words.ts", "projectSaid(h.project) ?? \"the folder\""], ["engine.ts", "\"design.all\": (r) => (Array.isArray(r) ? r.map((x) => (x.project ? { ...x, project: named(x.project) } : x)) : r),"]])
    assert.ok(readFileSync(join(ROOT, "ui/src/app", file), "utf8").includes(shown), file);
});

test("The short line of a message is said in the language in every place that shows one, never as the engine wrote it.", () => {
  for (const f of ["Timeline.tsx", "Composer.tsx", "bots/ChatItems.tsx", "security/ScanSession.tsx", "security/ScanDock.tsx"]) {
    const source = readFileSync(join(ROOT, "ui/src/app", f), "utf8");
    assert.match(source, /shownWords\(/, f);
    assert.doesNotMatch(source, /shown\??\.text (?:\?\?|\|\|)|\{(?:it|last|q)\.shown\.text\}/, f);
  }
});

test("The card of a session on a server says why it stays, what it does there and what went wrong in the language, and a program's name as it is.", async () => {
  const words = { "This project has submodules.": "Proyek ini punya submodule.", "Working on its plan": "Mengerjakan rencananya", "Pick whose files stay.": "Pilih file siapa yang dipakai.", "It needs {0}: {1}.": "Butuh {0}: {1}.", "On {0}": "Di {0}" };
  const { en, id } = await inBoth<typeof import("../../ui/src/app/trip-card.ts")>("ui/src/app/trip-card.ts", words);
  const at = { server: "harbor", here: "this Mac" };
  assert.deepEqual([en, id].map((m) => m.stayWords("git", "This project has submodules.", at)), ["This project has submodules.", "Proyek ini punya submodule."]);
  assert.equal(id.stayWords("mac", "xcodebuild", at), "Butuh this Mac: xcodebuild.");
  const trip = { id: "t", threadId: "s", serverId: "h", server: "harbor", step: "away", there: { state: "running", at: 1, doing: "Working on its plan" } } as never;
  const o = { here: "this Mac", connected: true, running: false, seen: () => false };
  assert.deepEqual([en, id].map((m) => m.tripCardOf(trip, o)!.doing), ["Working on its plan", "Mengerjakan rencananya"]);
  assert.equal(id.tripCardOf({ ...(trip as object), step: "taking", error: "Pick whose files stay." } as never, o)!.line, "Pilih file siapa yang dipakai.");
});
