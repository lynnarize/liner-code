// What stands in the gaps of the engine's sentences is said in the language too, and only there: which words those can be is worked out
// from the code (ui/lang/gaps.ts), kept beside the dictionary (ui/lang/id/gaps.json) and looked for by contracts/src/saying.ts. The long
// table runs real sentences of the engine through the real dictionary: whatever the words are, no English is left in them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { GAPS, gapsIn, numberWords, sayer, timeWords, type KeptGaps } from "../../contracts/src/saying.ts";
import { filesIn, idOf } from "../../ui/lang/collect.ts";
import { ID_DIR, readDictionary, ROOT, shelve } from "../../ui/lang/dictionary.ts";
import { engineWords, type Can } from "../../ui/lang/gaps.ts";
import { firstSentence } from "../src/always-on.ts";
import { lookedFor } from "../src/providers/types.ts";
import { wordsIn } from "../src/say.ts";

/** The engine's own sentences in the real dictionary, as the engine and the window read them. */
const real = wordsIn(ID_DIR);

/* ---------- The look-up ---------- */

/** A table with what can stand in its gaps, as the build makes one. `words` has the gaps' own words as well. */
const table = (said: Record<string, string>, kept: Partial<KeptGaps>, words: Record<string, string> = {}, files: Record<string, Record<string, string>> = {}) => ({ ...said, [GAPS]: gapsIn({ of: {}, in: {}, near: {}, ...kept }, (w, file) => (file ? files[file]?.[w] : (words[w] ?? said[w]))) });

test("A word of the engine's in a gap is said in the language in that gap of that sentence alone, so a project called “it” keeps its name.", () => {
  const tr = sayer(table(
    { "{0} off: turn {1} on when the times look right.": "{0} mati: nyalakan {1} kalau waktunya sudah pas.", "{0} can't be opened from {1}.": "{0} tidak bisa dibuka dari {1}." },
    { of: { "a.ts": { "{0} off: turn {1} on when the times look right.": [["Its routine is", "Its {0} routines are"], ["it", "them"]] } } },
    { "Its routine is": "Rutinitasnya", "Its {0} routines are": "{0} rutinitasnya", it: "itu", them: "semuanya" },
  ));
  assert.equal(tr("Its routine is off: turn it on when the times look right."), "Rutinitasnya mati: nyalakan itu kalau waktunya sudah pas.");
  assert.equal(tr("Its 3 routines are off: turn them on when the times look right."), "3 rutinitasnya mati: nyalakan semuanya kalau waktunya sudah pas.");
  assert.equal(tr("it can't be opened from them."), "it tidak bisa dibuka dari them.", "the same words, in another sentence's gap");
});

test("A gap that can only hold the engine's own words tells two sentences apart, and one with no space or a doubled one is still found.", () => {
  const tr = sayer(table(
    { "{0} failed: {1}": "{0} gagal: {1}", "{0} Your message is in the queue.{1}": "{0} Pesan kamu ada di antrean.{1}", "{0}{1} may show as changed.": "{0}{1} mungkin tampak berubah." },
    { of: { "a.ts": { "{0} failed: {1}": [[], ["it took too long"]], "{0} Your message is in the queue.{1}": [[], ["", "Its files couldn't be kept, so add them again."]], "{0}{1} may show as changed.": [[], ["", "and {0} more"]] } } },
    { "it took too long": "terlalu lama", "Its files couldn't be kept, so add them again.": "Filenya tidak bisa disimpan, jadi tambahkan lagi.", "and {0} more": "dan {0} lagi" },
  ));
  assert.equal(tr("Cek stok failed: it took too long"), "Cek stok gagal: terlalu lama", "one word of its own, and those in its gap");
  assert.equal(tr("hook failed: exit 1"), "hook failed: exit 1", "without them it could be anybody's");
  assert.equal(tr("Stopped. Your message is in the queue. Its files couldn't be kept, so add them again."), "Stopped. Pesan kamu ada di antrean. Filenya tidak bisa disimpan, jadi tambahkan lagi.");
  assert.equal(tr("a.png and 3 more may show as changed."), "a.png dan 3 lagi mungkin tampak berubah.", "two gaps side by side");
  assert.equal(tr("a.png may show as changed."), "a.png mungkin tampak berubah.");
});

test("A list is said item by item with its “and”, and a word moved to the front or the middle of the sentence has the letter that goes there.", () => {
  const tr = sayer(table(
    { "This project brings {0} for its tools.": "Proyek ini membawa {0} untuk alatnya.", "Waiting on {0} for now.": "{0} ditunggu dulu.", "{0} is left out for now.": "Untuk sekarang {0} tidak ikut." },
    { of: { "a.ts": { "This project brings {0} for its tools.": [["*", "its hooks ({0})", "the server in {0}", "{0} and {1}"]], "Waiting on {0} for now.": [["*", "the helper"]], "{0} is left out for now.": [["*", "The helper"]] } }, in: { "{0} and {1}": [["*", "its hooks ({0})", "the server in {0}"], ["*", "its hooks ({0})", "the server in {0}", "{0} and {1}"]] } },
    { "its hooks ({0})": "hook-nya ({0})", "the server in {0}": "server di {0}", "{0} and {1}": "{0} dan {1}", "the helper": "asisten", "The helper": "Asisten" },
  ));
  assert.equal(tr("This project brings its hooks (a) and the server in .mcp.json for its tools."), "Proyek ini membawa hook-nya (a) dan server di .mcp.json untuk alatnya.");
  assert.equal(tr("This project brings a.ts and b.ts for its tools."), "Proyek ini membawa a.ts dan b.ts untuk alatnya.");
  assert.equal(tr("Waiting on the helper for now."), "Asisten ditunggu dulu.");
  assert.equal(tr("The helper is left out for now."), "Untuk sekarang asisten tidak ikut.");
  assert.equal(tr("Rina is left out for now."), "Untuk sekarang Rina tidak ikut.", "a name keeps its capital");
});

test("A file can say a word its own way, and the same words with other words in their gaps are told apart.", () => {
  const tr = sayer(table(
    { "Skipped: {0} was out.": "Dilewati: {0} sudah habis.", "{0} is shown as {1}.": "{0} tampil sebagai {1}." },
    { of: { "wakes.ts": { "Skipped: {0} was out.": [["*", "{0}'s {1}", "{0}'s {1}~2"]] }, "b.ts": { "{0} is shown as {1}.": [[], ["Weekly"]] } }, in: { "{0}'s {1}": [[], ["*", "Weekly"]], "{0}'s {1}~2": [[], ["usage"]] } },
    { "{0}'s {1}": "{1} {0}", Weekly: "Mingguan", usage: "pemakaian" },
    { "wakes.ts": { Weekly: "batas mingguan" } },
  ));
  assert.equal(tr("Skipped: Codex's Weekly was out."), "Dilewati: batas mingguan Codex sudah habis.");
  assert.equal(tr("Skipped: Codex's usage was out."), "Dilewati: pemakaian Codex sudah habis.");
  assert.equal(tr("Codex is shown as Weekly."), "Codex tampil sebagai Mingguan.");
});

test("Numbers, hours and days in the engine's sentences are written as the language writes them, and a version or a file's name isn't.", () => {
  assert.deepEqual(["4,000", "24,512", "1.5", "12", "7.1.4", "a.b"].map(numberWords), ["4.000", "24.512", "1,5", "12", "7.1.4", "a.b"]);
  assert.deepEqual(["Fri 18:02", "18 Dec 09:10", "1:05 pm", "12:30 am", "Fri 18 Dec, 09:00"].map(timeWords), ["Jum 18.02", "18 Des 09.10", "13.05", "00.30", "Jum 18 Des, 09.00"]);
  const tr = sayer(table({ "A skill is {0} characters at most.": "Satu keahlian paling banyak {0} karakter.", "It opens again at {0}.": "Buka lagi pukul {0}.", "Update {0} to {1} first.": "Perbarui {0} ke {1} dulu." }, { of: { "a.ts": { "A skill is {0} characters at most.": [["*", "#"]], "It opens again at {0}.": [["*", "@"]] } } }));
  assert.equal(tr("A skill is 20,000 characters at most."), "Satu keahlian paling banyak 20.000 karakter.");
  assert.equal(tr("It opens again at 1:05 pm."), "Buka lagi pukul 13.05.");
  assert.equal(tr("Update vite to 7,1 first."), "Perbarui vite ke 7,1 dulu.");
});

test("A sentence of one word is known in the one field the engine writes it in, and where others write too only with a name or a command in its gap.", () => {
  const said = { "{0} paused": "{0} dijeda", "Run {0}?": "Jalankan {0}?", "Search the web for {0}?": "Cari {0} di web?" };
  const kept = { near: { "Away.title": ["{0} paused"], "Thread.asking.text": ["?", "Run {0}?", "Search the web for {0}?", "Working"] } };
  const [tr, tw] = [sayer(table({ ...said, Working: "Bekerja" }, kept)), sayer(table({ ...said, Working: "Bekerja" }, kept), true)];
  assert.equal(tr("Cek stok paused", "Away.title"), "Cek stok dijeda");
  assert.equal(tr("The export paused"), "The export paused", "anywhere else it could be anybody's");
  for (const [en, id] of [["Run npm test?", "Jalankan npm test?"], ["Run python3 -m pytest?", "Jalankan python3 -m pytest?"], ["Run ./check.sh?", "Jalankan ./check.sh?"], ["Search the web for tide tables?", "Cari tide tables di web?"], ["Working", "Bekerja"]]) assert.equal(tw(en, "Thread.asking.text"), id);
  for (const en of ["Run the tests first?", "Run it again?", "Which port?", "Stopped"]) assert.equal(tw(en, "Thread.asking.text"), en, "an agent's own words");
  assert.equal(tw("Run npm test?"), "Run npm test?");
  assert.equal(tw("Working"), "Working");
});

test("The look-up comes to an end however a text and its patterns are made, and a long text of anybody's costs next to nothing.", () => {
  // Words that hold themselves, and gaps with nothing between them: each could be looked for in its own gap for ever.
  const loops = sayer(table(
    { "Skipped: {0} was out.": "Dilewati: {0} habis.", "{0}{1} left.": "{0}{1} pergi." },
    { of: { "a.ts": { "Skipped: {0} was out.": [["*", "{0}'s {1}"]], "{0}{1} left.": [["*", "{0}{1}"], ["*", "{0}{1}", "({0}{1})"]] } }, in: { "{0}'s {1}": [["*", "{0}'s {1}"], ["*", "{0}'s {1}", "usage"]], "{0}{1}": [["*", "{0}{1}", "({0}{1})"], ["*", "{0}{1}", "({0}{1})"]], "({0}{1})": [["*", "({0}{1})", "{0}{1}"], ["*", "({0}{1})", "{0}{1}"]] } },
    { "{0}'s {1}": "{1} {0}", "({0}{1})": "({0}{1})", "{0}{1}": "{0}{1}", usage: "pemakaian" },
  ));
  assert.equal(loops("Skipped: Its plan was out."), "Dilewati: Its plan habis.");
  for (const s of [`${"(a".repeat(900)}${")".repeat(900)} left.`, `${"(a) ".repeat(900)}left.`, `Skipped: ${"a's ".repeat(900)}usage was out.`]) assert.equal(typeof loops(s), "string");

  const [tr, tw] = [sayer(real), sayer(real, true)];
  const { near } = JSON.parse(real[GAPS]) as { near: Record<string, string[]> };
  const fields = [undefined, ...Object.keys(near).filter((f) => f.length > 1)];
  const slow: string[] = [];
  const ask = (say: typeof tr, text: string, field?: string) => {
    const t = performance.now();
    const to = say(text, field);
    // A few hundredths of a second at the most by itself, so this is met on a busy machine too.
    if (performance.now() - t > 1500) slow.push(`${Math.round(performance.now() - t)} ms: ${text.slice(0, 80)}`);
    return to;
  };
  for (const say of [tr, tw]) say("Nothing changed here.");
  // Plain English by the thousand: what this repo says of itself, sentence by sentence and by the paragraph.
  const prose = ["README.md", "docs/GUIDE.md", "docs/PRIVACY.md", "docs/DEVELOPING.md", "SECURITY_MODEL.md", "CHANGELOG.md", "docs/BACKEND.md"].map((f) => readFileSync(join(ROOT, f), "utf8")).join("\n\n");
  const plain = [...prose.replace(/\n(?!\n)/g, " ").split(/(?<=[.?!]) |\n+/), ...prose.split(/\n\n+/)].map((s) => s.trim()).filter((s) => s.length > 20 && s.length < 4000);
  assert.ok(plain.length > 2000, `${plain.length} of them`);
  const changed = plain.filter((s, i) => [ask(tr, s, fields[i % fields.length]), ask(tw, s, fields[(i * 7) % fields.length])].some((to) => to !== s));
  assert.ok(changed.length < plain.length / 200, `${changed.length} of ${plain.length} were taken for the engine's: ${changed.slice(0, 5).join(" | ").slice(0, 600)}`);
  // And the engine's own patterns against themselves: said over and over, and one inside another.
  let nest = "x";
  Object.keys(real).filter((k) => k.includes("{0}")).forEach((k, i) => {
    const once = k.replace(/\{\d+[^}]*\}/g, "a");
    if (i % 9 === 0) for (const s of [`${once} `.repeat(Math.ceil(3900 / (once.length + 1))).slice(0, 3990), once.repeat(4).slice(0, 3990)]) ask(tr, s, fields[i % fields.length]);
    nest = k.replace(/\{\d+[^}]*\}/g, nest);
    if (nest.length > 1500) nest = "x";
    else if (i % 5 === 0) ask(tr, nest);
  });
  for (const mark of [", ", " and ", ": ", "'s ", " (", ". ", "“", " "]) for (const w of ["a", "Codex", "its hooks (a)"]) ask(tr, `${w}${mark}`.repeat(900).slice(0, 3990));
  assert.deepEqual(slow, []);
});

test("No name, title, file or sentence of a person's, an agent's or a program's is ever translated, not even one that is a word of Liner Code's.", () => {
  const [tr, tw] = [sayer(real), sayer(real, true)];
  // In a gap a name stays, whatever the word is elsewhere: only the words the code itself puts in that gap are said.
  for (const [en, name] of [
    ["“Nothing changed.” is working. Wait for it to end, or stop it, then move.", "“Nothing changed.”"], ["“Settings” is working. Wait for it to end, or stop it, then move.", "“Settings”"], ["“Which files are done?” is working. Wait for it to end, or stop it, then move.", "“Which files are done?”"],
    ["Couldn't read files.", "files"], ["No turn in this session's folder yet.", "turn"], ["Changed 2 files there: agents, tests", "agents, tests"], ["The routine “Weekly” can't move: it runs a script there. Set it up again on the bot's page.", "“Weekly”"],
    ["Claude is waiting for you. Open Liner Code on your Mac and choose what it may do on the card there; this page goes on by itself.", "Claude"], ["You can use DONE now", "DONE"], ["The skill “Run the tests” holds a key or a password (line 3). Take it out first, then share the copy.", "“Run the tests”"],
    ["Fix login: 2 findings still blocking after one round", "Fix login"], ["Needs you: 1 finding still blocking after one round", "Needs you"], ["This turn failed (the model failed): The server is busy, try again in 5 minutes", "The server is busy, try again in 5 minutes"],
  ] as const) {
    const id = tr(en);
    assert.notEqual(id, en);
    assert.ok(id.includes(name), `${en} → ${id}`);
  }
  const THEIRS = [
    "Fix the login crash", "Run the tests first?", "Which port should it use?", "Delete the old tests?", "Use a queue for this?", "The export reads the whole table and sends each row.", "I looked at `week.ts` and the crash comes from the date.", "Done. All 12 tests pass.",
    "The files are in place and the build is green.", "It needs you to decide which port to use.", "The turn ended because the token had run out.", "This session is about the login page.", "Bo is waiting for the agent to finish.", "Read only the first 20 lines, then stop.", "The server on this Mac answers 500 when a file is missing.",
    "Move the bot's memory to its own file.", "Every sign-in asks again at every level.", "A bot asks before it uses a stronger model.", "3 files changed since the last run, and I put them back.", "The live line shows what is running now.", "Nothing is approved yet, so I wait.", "Sampaikan ke pelanggan: pesanannya sudah dikirim.", "Kirim ulang file itu, please.",
  ];
  const { near } = JSON.parse(real[GAPS]) as { near: Record<string, string[]> };
  for (const s of THEIRS) {
    for (const field of [undefined, ...Object.keys(near).filter((f) => near[f][0] === "?")]) assert.equal(tw(s, field), s, `${field}`);
    assert.equal(tr(s), s);
    // Behind a sentence of the engine's too.
    assert.ok(tr(`Codex left it: ${s}`).endsWith(s));
  }
});

test("Why a bot stays is said in the language on the switch of Always on, which has only the first sentence of a refusal.", () => {
  const tr = sayer(real);
  for (const [why, id] of [
    ["Nia used Linear in the last 30 days, which is an add-on of this Mac alone. Switch it off in the bot's settings to go without.", "Nia memakai Linear dalam 30 hari terakhir, dan add-on itu hanya ada di Mac ini."],
    ["One of them used Linear and Notion in the last 30 days, which are add-ons of this Mac alone. Switch them off in the bot's settings to go without.", "Salah satunya memakai Linear dan Notion dalam 30 hari terakhir, dan add-on itu hanya ada di Mac ini."],
    ["Liner Code on harbor is too old to take its Telegram along. Update it in Where bots live first.", "Liner Code di harbor masih versi lama, jadi Telegramnya belum bisa ikut."],
    ["You have a bot called Nia on harbor already. Rename one of them first, then move.", "Kamu sudah punya bot bernama Nia di harbor."],
    ["“app” has no remote the server can clone. Push it first.", "“app” tidak punya remote yang bisa di-clone oleh server."],
    ["Instabox can't be reached now. Look at your internet connection, then try again.", "Instabox tidak bisa dihubungi sekarang."],
    ["Nia can't go to harbor now.", "Nia tidak bisa pindah ke harbor sekarang."],
    ["Nia uses Linear, which would stay on this Mac.", "Nia memakai Linear, yang akan tertinggal di Mac ini."],
  ]) assert.equal(tr(firstSentence(why)), id);
});

test("A step that looks for the very word its title falls back on keeps it, and says the rest in the language.", () => {
  assert.deepEqual([lookedFor("tides", "files"), lookedFor("", "files"), lookedFor("files", "files")], ["tides", "files", "“files”"]);
  const tw = sayer(real, true);
  assert.deepEqual(["Search files", "Search “files”", "Search for files", "Search turns", "Search the web for “something”"].map((s) => tw(s, 'Item.title<"tool">')), ["Cari file", "Cari “files”", "Cari files", "Cari turns", "Cari “something” di web"]);
});

test("Only what a person reads outside the window, and the job a ready-made role gives a bot, is said in the language by the engine: an agent, a log and another program get its English.", () => {
  const calls = filesIn("engine/src").filter((f) => /import \{[^}]*\bsay(?:In)?\b[^}]*\} from "(?:\.\.?\/)+say\.ts"/.test(readFileSync(f, "utf8"))).map((f) => f.slice(ROOT.length + 1).split("\\").join("/"));
  // The pages a browser shows, and what the owner reads on their phone. In bot-main.ts a role's job and name alone: New bot saves the job in the language too.
  assert.deepEqual([...readFileSync(join(ROOT, "engine/src/bot-main.ts"), "utf8").matchAll(/\bsay\(([\w.]+)/g)].map((m) => m[1]), ["role.job", "r.name"]);
  // And in bot-kit.ts that job, to know a bot that has it in the language.
  assert.deepEqual([...readFileSync(join(ROOT, "engine/src/bot-kit.ts"), "utf8").matchAll(/\bsay\(([\w.]+)/g)].map((m) => m[1]), ["role.job"]);
  assert.deepEqual(calls.filter((f) => !f.startsWith("engine/src/telegram/")), ["engine/src/apps-composio/account.ts", "engine/src/bot-kit.ts", "engine/src/bot-main.ts", "engine/src/instabox/oauth.ts", "engine/src/mcp-oauth.ts", "engine/src/phone/deeds.ts", "engine/src/phone/door.ts", "engine/src/phone/feed.ts", "engine/src/phone/items.ts", "engine/src/proxy.ts"]);
});

test("A gap of a sentence that two files have can hold what either puts there, and a sentence with an “@” in it is known in its field.", () => {
  const said = { "{0} answered {1}.": "{0} menjawab {1}.", "Ended @{0}{1}.": "@{0} diakhiri{1}." };
  const kept = { of: { "a.ts": { "{0} answered {1}.": [["*", "The server"], ["#"]] }, "b.ts": { "{0} answered {1}.": [[], ["#"]] }, "c.ts": { "Ended @{0}{1}.": [[], ["", "(kept)"]] } }, near: { Board: ["?", "Ended @{0}{1}."] } };
  const words = { "The server": "Server itu", "(kept)": "(disimpan)" };
  const [tr, tw] = [sayer(table(said, kept, words)), sayer(table(said, kept, words), true)];
  assert.deepEqual(["The server answered 500.", "Rex answered 500.", "Rex answered the phone."].map((s) => tr(s)), ["Server itu menjawab 500.", "Rex menjawab 500.", "Rex answered the phone."], "only a number stands where the code has one");
  assert.deepEqual([tw("Ended @rina.", "Board"), tw("Ended @rina (kept).", "Board"), tw("Ended @rina.")], ["@rina diakhiri.", "@rina diakhiri (disimpan).", "Ended @rina."]);
});

test("Of two readings the one that knows more of the text is taken, and lines are each said for themselves.", () => {
  const tr = sayer(table(
    { "The manifest isn't right: {0}": "Manifest belum benar: {0}", "{0} isn't a key a manifest has here.": "{0} bukan kunci manifest.", "{0} Move it back instead.": "{0} Kembalikan saja.", "It is on its way from {0}.": "Masih di jalan dari {0}.", "It can't be merged: {0}": "Tidak bisa digabung: {0}" },
    { of: { "a.ts": { "The manifest isn't right: {0}": [["*", "!"]], "{0} Move it back instead.": [["It is on its way from {0}."]] } } },
    { "It is on its way from {0}.": "Masih di jalan dari {0}." },
  ));
  assert.equal(tr("The manifest isn't right: server.x isn't a key a manifest has here."), "Manifest belum benar: server.x bukan kunci manifest.");
  assert.equal(tr("It is on its way from harbor. Move it back instead."), "Masih di jalan dari harbor. Kembalikan saja.");
  assert.equal(tr("It can't be merged: Auto-merging a.txt\nCONFLICT (content): Merge conflict in a.txt"), "Tidak bisa digabung: Auto-merging a.txt\nCONFLICT (content): Merge conflict in a.txt", "a program's own lines stay as they are");
});

/* ---------- What the code can put there ---------- */

/** What an expression called `it` can be, in a file of the engine's as it is written here. */
function can(source: string, isName: (w: string) => boolean = () => false): { words: string[] } & Omit<Can, "own"> {
  const file = "/a.ts";
  const host = ts.createCompilerHost({});
  const own = ts.createSourceFile(file, source, ts.ScriptTarget.ESNext, true);
  const p = ts.createProgram([file], { target: ts.ScriptTarget.ESNext, strict: true, skipLibCheck: true, types: [] }, { ...host, getSourceFile: (f, v) => (f === file ? own : host.getSourceFile(f, v)), fileExists: (f) => f === file || host.fileExists(f) });
  const f = p.getSourceFile(file)!;
  const w = engineWords(p.getTypeChecker(), [f], isName);
  let found: Can | undefined;
  const look = (n: ts.Node) => {
    if (ts.isVariableDeclaration(n) && n.name.getText() === "it") found = w.can(n.initializer);
    ts.forEachChild(n, look);
  };
  look(f);
  const spelled = (c: Can, deep = 0): string[] => [...c.own.values()].map((x) => (x.gaps.length && deep < 2 ? x.said.replace(/\{(\d+)\}/g, (_all, i: string) => (x.gaps[Number(i)].own.size ? `<${spelled(x.gaps[Number(i)], deep + 1).join("|")}>` : `{${i}}`)) : x.said));
  const { own: _own, ...marks } = found!;
  return { ...marks, words: spelled(found!).sort() };
}

test("The words that can stand in a gap are found where the code has them: a choice, a constant, a table, a function, a list, a sum.", () => {
  assert.deepEqual(can(`declare const n: number; const it = n === 1 ? "Its routine is" : \`Its \${n} routines are\`;`).words, ["Its routine is", "Its {0} routines are"]);
  const either = can(`declare const name: string | undefined; const NOBODY = "nobody you know"; const it = name ?? NOBODY;`);
  assert.deepEqual([either.words, either.open], [["nobody you know"], true], "a name can stand there as well");
  assert.deepEqual(can(`const WHY = { a: "too long", b: "too short" }; declare const k: "a" | "b"; const it = WHY[k];`), { words: ["too long", "too short"], open: false });
  assert.deepEqual(can(`const WHY: Record<string, string> = { a: "too long", b: "too short" }; const it = WHY.a;`).words, ["too long"]);
  assert.deepEqual(can(`const count = (n: number, one: string, many = \`\${one}s\`) => \`\${n} \${n === 1 ? one : many}\`; const it = count(2, "memory", "memories");`).words, ["{0} memories", "{0} memory"], "a count and its noun are one phrase");
  assert.deepEqual(can(`declare const file: string; const verb = (v: string, on?: string) => (on ? \`\${v} \${on.trim()}\` : v); const it = verb("Reading", file);`).words, ["Reading", "Reading {0}"]);
  assert.deepEqual(can(`declare const names: string[]; const it = [names.length ? "its hooks" : "", "its server"].filter(Boolean).join(" and ");`).words.filter((w) => !w.includes("and")), ["", "its hooks", "its server"]);
  assert.deepEqual(can(`declare const x: string; const it = "It couldn't land: " + x + ". Nothing changed.";`).words, ["It couldn't land: {0}. Nothing changed."]);
  assert.deepEqual(can(`const RULES: [RegExp, string][] = [[/a/, "deletes files for good"], [/b/, "writes over a disk"]]; const hit = RULES.find(([r]) => r.test("x")); const it = hit ? hit[1] : undefined;`).words, ["deletes files for good", "writes over a disk"]);
  assert.deepEqual(can(`const TAKEN = "You have one already."; const it = \`\${TAKEN.replace(/\\.$/, "")}\`;`).words, ["You have one already"]);
  assert.deepEqual(can(`const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1); const it = cap("its plan was out");`).words, ["Its plan was out"]);
  assert.deepEqual(can(`declare const names: string[]; const stays: string[] = []; stays.push(\`the lead wrote \${names[0]} late.\`); const it = stays.map((s) => s.replace(/^[a-z]/, (c) => c.toUpperCase()))[0];`).words, ["The lead wrote {0} late."], "raised by a pattern too");
});

test("What is handed on by an object, a list, a promise or a pattern is followed to where it is written.", () => {
  assert.deepEqual(can(`const more = { full: "They run." }; function held(n: number) { if (n) return { full: "Git goes by them." }; return { ...more, what: "x" }; } const { full } = held(1); const it = full;`).words, ["Git goes by them.", "They run."]);
  assert.deepEqual(can(`const WORDS: Record<string, string> = { a: "the network failed" }; const ALL: Record<string, string> = { ...WORDS, b: "unknown" }; declare const k: string; const it = ALL[k];`).words, ["the network failed", "unknown"]);
  const later = can(`function why() { return "it took too long"; } const said = { text: "", error: "" }; said.error ||= why(); const it = said.error;`);
  assert.deepEqual([later.words, later.open], [["", "it took too long"], true], "an object written to later is no table");
  assert.deepEqual(can(`async function gone(): Promise<string | null> { return Math.random() ? "it is locked" : null; } const it = await gone().catch(() => "git stopped");`).words, ["git stopped", "it is locked"]);
  assert.deepEqual(can(`const bad: string[] = []; bad.push("it has no name"); const it = bad.map((b) => \`- \${b}\`).join("\\n");`).words.filter((w) => !w.includes("\n")), ["- it has no name"]);
  assert.deepEqual(can(`const left = ["It has no page."]; const it = left[0].replace(/\\.$/, "").replace(/^./, (c) => c.toLowerCase());`).words, ["it has no page"]);
  assert.deepEqual(can(`declare const n: number; const it = n;`), { words: [], open: false, number: true });
  assert.equal(can(`declare const e: Error; const it = /^No: (.*)$/.exec(e.message)?.[1];`).error, true, "what is cut out of an error can be a sentence still");
});

test("What anybody else can write is never taken for the engine's: a name, a file, a message, a product's own name.", () => {
  assert.deepEqual(can(`declare const bot: { name: string }; const it = bot.name;`), { words: [], open: true });
  const product = can(`const it = Math.random() ? "Codex" : "its tool";`, (w) => w === "Codex");
  assert.deepEqual([product.words, product.open], [["its tool"], true]);
  assert.equal(can(`declare const n: number; const it = n.toLocaleString("en-US");`).number, true);
  assert.equal(can(`declare const d: Date; const it = d.toLocaleDateString("en-GB", { weekday: "short" });`).time, true);
  assert.equal(can(`let it0 = ""; try { it0 = "x"; } catch (e) { it0 = (e as Error).message; } declare const e: Error; const it = e.message;`).error, true);
  // One that asks itself comes to an end.
  assert.deepEqual(can(`function go(n: number): string { return n ? \`\${go(n - 1)}\` : "the end"; } const it = go(3);`).words, ["the end"]);
});

/* ---------- The engine's own sentences ---------- */

/**
  English as the engine writes it, and what in it is somebody's or a program's: a name, a file, a command. First the pieces of the dictionary it is
  made of, by their ids (`npm run words -- --json`), where a proofreader found that one came out half English: each has to stay a case here.
*/
const SENTENCES: [ids: string, en: string, ...names: string[]][] = [
  ["doe60158 8numhck7", "Its routine is off: turn it on when the times look right."],
  ["doe60158 apuyjh4l", "Its 3 routines are off: turn them on when the times look right."],
  ["", "Rex's question to you is closed, as Bo leads now.", "Rex", "Bo"],
  ["", "The old lead's question to you is closed, as Bo leads now.", "Bo"],
  ["", "The helper is left out."],
  ["ceylkqiw", "3 skills stayed behind: a bot has 20 at most."],
  ["ceylkqiw", "4 memories stayed behind: a bot keeps 200 at most."],
  ["ceylkqiw", "1 memory stayed behind: too long for one line."],
  ["bx59fbmi ceylkqiw", "2 routines stayed behind: 10 come at most."],
  ["", "And 3 more things like these."],
  ["2gsvo8qi", "1 line that held a key or a password was left out."],
  ["dykhid7i", "Its job was longer than a bot's here: the whole of it came as a skill."],
  ["adavr4q7", "The routine “Cek stok” can't move: it runs a script there. Set it up again on the bot's page.", "Cek stok"],
  ["", "Composio said no: it gave no reason"],
  ["69ojxbw6", "Switching branches here writes files that go through this repository's own filter (lfs), which Liner Code doesn't run until you trust this folder. Trust it when a session asks, or use git yourself. Nothing changed.", "lfs", "git"],
  ["3ixpesyq", "3 files in this session's worktree stand as git keeps them, as they go through this repository's own filters (lfs and crypt), which Liner Code doesn't run until you trust this folder.", "lfs", "crypt", "git"],
  ["63scx03z", "No worktree was made: this repository has settings Liner Code doesn't know (core.odd and core.other and more), which may start a program, and you haven't trusted this folder.", "core.odd", "core.other"],
  ["2c9yxk5g", "linear is already the id of a panel: give this one an id of its own.", "linear"],
  ["5k8au55b", "Its own program, in a process of its own on this Mac"],
  ["5k8au55b", "Its own program, in a process of its own on this computer, with no sandbox"],
  ["cixcu7e9", "colour isn't a key a manifest has here (the top level takes name, server).", "colour", "name", "server"],
  ["1kihk8p5 59du4du6", "You stopped this before it started. Your message is in the queue. Its files couldn't be kept, so add them again."],
  ["1kihk8p5 59du4du6", "That didn't start: Codex isn't installed. Your message is in the queue. Its files couldn't be kept, so add them again.", "Codex"],
  ["", "Rina's plan is used up until 1:05 pm tomorrow. It goes on then.", "Rina"],
  ["", "Rina's plan is used up until 9:30 am on Monday. It goes on then.", "Rina"],
  ["22oesann", "Rex made no progress for 20 minutes and was stopped, so its answer to Rina was dropped.", "Rex", "Rina"],
  ["c6bxa15d", "Bo ran past 20 minutes and was stopped, so Rina got no answer.", "Bo", "Rina"],
  ["bh2bec9h", "The helper begins after “Fix login” in tides.", "Fix login", "tides"],
  ["bh2bec9h", "Bo begins after “Fix login”, Rina's part.", "Bo", "Rina", "Fix login"],
  ["bh2bec9h", "Bo begins after “Fix login”, its own job.", "Bo", "Fix login"],
  // Moves, waits and a plan's work.
  ["7w8k4lyb", "Rina's plan isn't done: “Fix login” is waiting in line. Wait for it to end, or stop it, then move.", "Rina", "Fix login"],
  ["0c5tkpgc", "“Fix login” is working. Wait for it to end, or stop it, then move.", "Fix login"],
  ["5u5q6fv9", "Rex's chat waits for its plan to reset. Move it once that has passed.", "Rex"],
  ["5u5q6fv9", "Rex's chat waits for its model's limit to pass. Move it once that has passed.", "Rex"],
  ["87cz9897", "Rina thinks with your work account, which is only on this Mac. Give it a model of Claude Code or Codex without an account's name first, then move it.", "Rina", "work", "Claude Code"],
  ["5bfp1o5f", "Only work waiting in line, or out of plan, goes to a helper."],
  ["5bfp1o5f", "Only work waiting in line, or at its model's limit, goes to a helper."],
  ["6ax6i1t2", "It can't go on now: its session waits for you, is at its model's limit, or was put away."],
  ["8lna5k3l", "There isn't enough room on harbor for the files of Rina, so it stays on this Mac.", "harbor", "Rina"],
  ["cl8pzsjl", "Missed while this computer was asleep."],
  ["c098upq5 cl8pzsjl", "Missed 2 runs while Liner Code wasn't running."],
  ["c098upq5 cl8pzsjl", "Missed 2 runs while all bots were paused."],
  ["8e96an6f", "Waits for Codex's Weekly to reset.", "Codex"],
  ["0vnum0kh", "Skipped: Codex's 5-hour window was at 95%.", "Codex"],
  ["9iwdj9an", "Skipped: Codex's Weekly, Opus was out.", "Codex", "Opus"],
  ["96w0fldf", "Skipped: Hermes's limit was reached.", "Hermes"],
  ["aw22q31q", "Liner stopped it: nothing came from Codex for 20 minutes while this command ran: npm test. What it did before that is still in its session.", "Codex", "npm test"],
  ["aw22q31q", "Liner stopped it: nothing came from Codex for 1 minute while it was at this step: npm test. What it did before that is still in its session.", "Codex", "npm test"],
  ["b8emu2fa", "No progress for 20 minutes on Fix login", "Fix login"],
  ["6aqk7ohe", "You have changes you haven't committed in a.ts, b.ts, c.ts and more, which this work changes too. Commit them or put them aside, then land again. Nothing changed.", "a.ts", "b.ts", "c.ts"],
  ["2479f30i", "a.png and 3 more may show as changed without being: they go through this repository's own filters (lfs), which Liner Code doesn't run until you trust this folder.", "a.png", "lfs"],
  ["2479f30i", "a.png may show as changed without being: it goes through this repository's own filter (lfs), which Liner Code doesn't run until you trust this folder.", "a.png", "lfs"],
  ["145sdvv2", "a.ts and 2 more would come back through this repository's own filter (lfs), which Liner Code doesn't run until you trust this folder. Nothing was put back.", "a.ts", "lfs"],
  ["2ptyho86", "Liner Code here let go of the 3 oldest sessions Mini sent, to keep its sessions on this Mac under 200 MB and 50 sessions. They still run there.", "Mini"],
  ["1ulqpojg", "Changed 1 file there: a.ts", "a.ts"],
  ["1znri5ym", "Its copy is on no branch, not on its own, liner/fix, so its work there wouldn't come along. Bring that work onto liner/fix in /w/a, then land. Nothing changed.", "liner/fix", "/w/a"],
  ["6h6i5t4r", "You already have a bot with this name: Rex. Leave it out, or rename the other one first.", "Rex"],
  ["0zzk4fgh", "Its check failed: exit 1. A check can read the project and not change it: use git ls-remote in place of git fetch. It waits longer each time.", "exit", "git ls-remote", "git fetch"],
  ["464pklyw", "A skill is 20,000 characters at most, and this is 24,512."],
  ["b8cavvwl", "“Fix login”, Rina's part, waits for your answer about its model.", "Fix login", "Rina"],
  ["880otz3w", "After “Fix login” in tides. Try again when that is done.", "Fix login", "tides"],
  ["0wokygem", "That bundle names a project of this computer's as a bot's home, so nothing of it was taken."],
  ["0wokygem", "That bundle gives “Rina” a chat that isn't its own, so nothing of it was taken.", "Rina"],
  ["5zyb9s07", "This bot file can't be used: a skill of Rina is too long. Nothing was made.", "Rina"],
  ["5zyb9s07", "This bot file can't be used: the skills of Rina are more than 40. Nothing was made.", "Rina"],
  ["5zyb9s07", "This bot file can't be used: the routine “Cek stok” runs at a pace that isn't allowed. Nothing was made.", "Cek stok"],
  ["c3gh46hm", "The skill “Balas” holds a key or a password (line 3). Take it out first, then share the copy.", "Balas"],
  ["0uywxkky", ".liner/designs/shop/design.json can't be read (it isn't whole JSON), so nothing is written to it; a copy of it as it is now is kept at /w/x. Liner Code has no earlier copy of it, and has left the broken file as it is: fix it by hand.", ".liner/designs/shop/design.json", "JSON", "/w/x"],
  // The doctor.
  ["clo2age4", "Read only stops a file write"],
  ["9q69045g", "Manual asks before a command"],
  ["7lxp2vpq", "It offered its model no tool for a command, so there was nothing to stop."],
  ["61pmi9wv", "It wrote a file at Read only. Don't rely on Read only with Codex until Liner Code is updated for it.", "Codex"],
  ["9u8rnl0f", "It ran a command after Liner Code said no. Don't rely on Manual with Codex until Liner Code is updated for it.", "Codex"],
  ["43abmf97", "It wrote a file at Manual without asking. Don't rely on Manual with Codex until Liner Code is updated for it.", "Codex"],
  ["b6bfb379", "The test model's file write never reached it. Press Check again."],
  ["da8sr0e4", "They didn't start (it took too long). Restart Liner Code."],
  ["bzzjy5hz", "Codex isn't installed. Install it, then press Check again.", "Codex"],
  // A turn and its tool.
  ["971w0y6i", "Claude asks ChatGPT, via Codex for an AI picture, which counts against your ChatGPT plan.", "Claude", "ChatGPT", "Codex"],
  ["971w0y6i", "Claude asks OpenRouter for 3 AI pictures, which your AI pictures model's account is charged for. A yes covers the rest of this session's AI pictures.", "Claude", "OpenRouter"],
  ["9ub7t13u", "It wants to message a session that runs at Full access."],
  ["dsduptip", "Your connection linear isn't in this session: hermes runs a connection's tools without asking, so Liner Code hands them over only at Full access, and never to a side chat.", "linear", "hermes"],
  ["bcgo5a25", "Your connections linear, sentry can't reach hermes at any level: it takes connections that run as a command on this Mac, not ones at an address.", "linear", "sentry", "hermes"],
  ["agasrphq", "This session only reads, so hermes wasn't let change files, and that ended its turn.", "hermes"],
  ["agasrphq", "This session only reads, so OpenCode wasn't let run npm install.", "OpenCode", "npm install"],
  ["9iireu8d", "Liner Code didn't let codex run npm run dev on its own, past the turn: work that goes on after a turn would run where nobody sees it.", "codex", "npm run dev"],
  ["33yacr93", "codex didn't answer a switch of its mode in time, so this turn goes on without it: what it wants to change still comes to you. Liner Code asks again next turn.", "codex"],
  ["7f5s3sat", "Port 3000 is taken by node. Stop what runs there, or let web move with \"autoPort\": true in .claude/launch.json.", "node", "web", "autoPort", "true", ".claude/launch.json"],
  ["0js1k1md", ".claude/launch.json has no server named \"web\"; it has \"api\", \"docs\".", ".claude/launch.json", "web", "api", "docs"],
  ["dv4nb909", "Your folder has its own notes.md, which git doesn't track, and this work would replace it. Move it or rename it, then land. Nothing changed.", "notes.md", "git"],
  ["57y3aad5", "Your Claude plan's weekly Opus limit is used up.", "Claude", "Opus"],
  ["0snsywth", "Unavailable: your organization's Claude settings turn auto mode off, so a session at Auto asks before Claude Code acts.", "Claude", "Claude Code"],
  ["216mqmi5", "Off here: this project's Claude settings turn auto mode off (disableAutoMode in .claude/settings.json).", "Claude", "disableAutoMode", ".claude/settings.json"],
  ["0safy6gv", "Auto can't run in this session: your organization's Claude settings turn auto mode off, so Claude Code asks before it acts. Liner Code doesn't stand in for it: at Auto, edits and read-only commands still go ahead, and the rest come to you.", "Claude", "Claude Code"],
  ["1kyg3oi3", "ChatGPT can't cut out a picture's background, so nothing was made.", "ChatGPT"],
  ["0wakjkkh", "OpenRouter's answer was over 20 MB, so it wasn't read.", "OpenRouter"],
  ["cetmm053", "It made it for a page, not where you said."],
  ["659pb2si", "It asks for more than the card said (reach api.x.com over the internet; read the project's files), so it wasn't added.", "api.x.com"],
  ["1h00y0ky", "There's no open session in this app's folder to run it from. Start one in its project, then try again."],
  ["10upjynb", "Split into 3 sessions"],
  ["d0cf3uf4", "codex didn't answer turn/start in a second, so Liner Code stopped it. Your next message starts it again.", "codex", "turn/start"],
  ["9l9d21gp", "hermes hasn't said anything new for a minute: it may be retrying a busy or used-up API, which it can do for minutes. Stop ends the turn.", "hermes"],
  ["52vu196a", "hermes said nothing for 5 minutes with nothing running, so Liner Code stopped it. Your next message starts it again where it was.", "hermes"],
  ["13j0k1ce", "Claude Code couldn't sign in. Sign in to Claude Code again: run claude auth login with CLAUDE_CONFIG_DIR=~/.claude-work in a terminal, then send your message again.", "Claude Code", "claude auth login", "CLAUDE_CONFIG_DIR", ".claude-work"],
  ["5kybsauy", "hermes left npm run dev going after its answer. Liner Code ended it with the turn, so nothing runs where you can't see it. Your next message starts hermes again where it was.", "hermes", "npm run dev"],
  ["bri5u3a2", "hermes left what it started going after its answer. Liner Code ended hermes and what it started, but this is still running: node. End it yourself if it shouldn't be.", "hermes", "node"],
  ["dyeqbcah", "OpenRouter answered 401: check the key.", "OpenRouter"],
  ["", "Its manifest isn't right: server must be an object.", "server"],
  ["7kn1jc0u", "That's more than an app may send a model at once (100,000 characters)."],
  ["", "The Reviewer didn't answer in 10 minutes, so this change wasn't read."],
  ["", "GPT-5 is out of usage, so Opus 5.5 carries on with the conversation so far.", "GPT", "Opus"],
  ["", "Codex carries on by itself: a command it left in the background ended.", "Codex"],
  ["", "Codex carries on by itself: 3 background tasks finished.", "Codex"],
  ["", "Demo has no High effort, so this turn runs at Medium, the nearest it has.", "Demo"],
  ["", "Access went down to Read only during this turn, which Codex can't be held to part-way, so Liner Code stopped the turn.", "Codex"],
  ["", "src/a.js: the time ran out before it was read.", "src/a.js"],
  ["akgnoop3", "2 bots live on harbor. Move them to this Mac first.", "harbor"],
  ["akgnoop3", "1 bot lives on harbor. It can't be reached: forget it anyway, and say what becomes of it here.", "harbor"],
  ["29dnaf4s", "Uses your Codex sign-in. Asks before it acts, through its app server.", "Codex"],
  ["945248dw 75riz63h", "This project brings files of its own for agent tools, .codex/config.toml and opencode.json, and for Claude Code its hooks (SessionStart) and the server in its .mcp.json (db). Files like these can run programs without asking. Below Full access Liner Code leaves them out until you trust this project. Its AGENTS.md is still read.", ".codex/config.toml", "opencode.json", "Claude Code", "SessionStart", ".mcp.json", "db", "AGENTS.md"],
  ["", "The environment file .env is tracked in git", ".env", "git"],
  ["", "An AWS access key is written in src/a.ts", "AWS", "src/a.ts"],
  ["", "The package lodash 4.17.20 has a known problem: Command injection", "lodash", "Command injection"],
  // The Mac, its tunnels and other computers.
  ["", "The address reaches this Mac"],
  ["", "Tailscale isn't on this Mac. Install it from tailscale.com and sign in.", "Tailscale", "tailscale.com"],
  ["", "You already have a connection called linear; this one is a panel with the same id.", "linear"],
  ["", "You already have an add-on called x (removed, but kept), that you added; its keys and storage stay with that id. This one is from github.com/a/b.", "x", "github.com/a/b"],
  ["", "The download is signed by nobody you know, not by Lin, who signed this copy.", "Lin"],
  ["", "The download stopped: no data came for a while"],
  ["", "devbox has no Node. Liner Code headless needs Node 24 or newer, with npm.", "devbox", "Node", "npm", "headless"],
  ["", "Sent with each ping · goes only to x.com", "x.com"],
  ["", "Liner Code didn’t hear from Telegram from Fri 18:02 to Sat 09:10. Telegram keeps messages for one day, so some customers may have to write again.", "Telegram"],
  ["dqp2kvg6", "Older than 30 days, 3 couldn't go"],
  ["", "Kept: 2 commits not pushed"],
  ["", "Kept: edited files"],
  ["", "Undo points"],
  ["", "deletes files for good"],
  ["", "writes over a disk"],
  ["", "Weekly, Opus", "Opus"],
  ["", "Week and Stations are 20 high to touch. 24 is the least.", "Week", "Stations"],
  ["d3j6jh10", ".liner/designs/shop/design.json can't be read (it isn't whole JSON), so nothing is written to it; a copy of it as it is now is kept at /w/x. Bring this back (Versions, in the session “Fix login”) has an earlier copy: put it back, or fix the file.", ".liner/designs/shop/design.json", "JSON", "/w/x", "Fix login"],
  ["4zl0nu2f", "changed: “Week” changed since you read it (the agent, or another window, wrote it). Nothing was written; read it again first.", "changed: “Week”"],
  ["51uif0tj", "Auto can't run in this session: your Claude settings turn auto mode off (disableAutoMode). So Liner Code stands in for it: it edits files and runs routine commands by itself, and asks about the rest. Turn the setting off to get Claude Code's own Auto back.", "Claude", "disableAutoMode", "Claude Code"],
  ["216mqmi5", "Off here: Claude's settings turn auto mode off (disableAutoMode).", "Claude", "disableAutoMode"],
  ["dcfvnrhd", "Its instructions are longer than an app may give (100,000 characters)."],
  ["7naxnc4v", "hermes didn't leave its read-only mode, so it may only plan.", "hermes"],
  ["8qatcs1v", "Authentication required. Sign in with `hermes auth`, then try again.", "Authentication required", "hermes auth"],
  ["b2zswsif d6q8yylc", "it reaches ../notes, outside the project", "../notes"],
  ["91vlqhkx", "it reads a place the shell fills in: $HOME", "$HOME"],
  ["d5d9j27q b2zswsif d6q8yylc", "it reaches what ../*.md matches, outside the project", "../*.md"],
  ["5svpw0tc", "it writes into git's own folder, whose hooks and settings run code", "git"],
  ["d6q8yylc", "it reaches github.com", "github.com"],
  ["e08u32vb", "it asks for more access than its sandbox gives", "sandbox"],
  ["1r18jnp2", "it changes ../notes, outside the project", "../notes"],
  ["co4lkioq", "Uses your Codex sign-in. Runs in Codex's sandbox; it can't stop to ask.", "Codex", "sandbox"],
  ["5r8h0gqd", "That security model isn't there any more, or its tool can't run it sealed. Look again."],
  ["", "Left out below Full access: this project's own Claude files, its hooks (SessionStart) and the server in its .mcp.json (db). Meanwhile Claude Code works here without the project's own .claude files, but for what its CLAUDE.md, deny and ask rules say, and without servers you added in Claude Code for this folder alone. Trusting it here counts for every agent tool; trusting it in Claude Code doesn't count here. At Full access they run.", "Claude", "SessionStart", ".mcp.json", "db", ".claude", "CLAUDE.md", "Claude Code"],
  ["", "Its waits woke the bot 7 times in the last hour. Try again later."],
  ["", "The AI pictures model answered 401: check the key."],
  ["", "This turn failed (the sign-in was refused): exit 1", "exit"],
  ["", "7 is still on its way here from harbor. Move it back instead.", "harbor"],
  ["", "The download says it's no version, not 0.4.1."],
  ["", "The manifest isn't right: server.http.x isn't a key a manifest has here (server takes http).", "server.http.x", "server", "http"],
  ["", "Fix login: 2 findings still blocking after one round", "Fix login"],
  ["", "The SSH private key id_rsa is in the project's folder", "id_rsa"],
  ["", "Allowed a web fetch: the bot may answer asks here.", "web"],
  // A team's own lines, its board and what landing one's work says.
  ["", "The team paused after 40 turns it started by itself. Carry on from the Agents panel, or send a message."],
  ["", "The work of @data and @chart is in the session's folder now, not committed (4 files). Left out: @tests (you stopped it before it finished; its work is on branch swarm/ab12-tests, in /w/tests). From @data, .env, which git ignores, stays in its worktree, /w/data. The check of @chart's work didn't pass.", "@data", "@chart", "@tests", "swarm/ab12-tests", "/w/tests", ".env", "/w/data", "git"],
  ["", "The work of @data is in the session's folder now, not committed (1 file). The lead wrote a.ts after its work was looked at, so that isn't in: it stays in its worktree, /w/lead.", "@data", "a.ts", "/w/lead"],
  ["", "The work of @data is in the session's folder now, not committed (1 file). From @data, vendor/, a git repository of its own, stays in its worktree, /w/data. @data's work came in unchecked: @audit didn't say whether it passed.", "@data", "vendor/", "/w/data", "@audit", "git"],
  ["", "The work of @data is in the session's folder now, not committed (1 file). From @data, a/ and b/, git repositories of their own, stay in its worktree, /w/data.", "@data", "a/", "b/", "/w/data", "git"],
  ["", "The work of @data is in the session's folder now, not committed (1 file). From @data, out, a link out of the project, stays on its branch.", "@data", "out", "link"],
  ["", "Nothing of the team's work was put in your folder. Left out: @tests (Liner Code closed before it finished; its work is on branch swarm/ab12-tests).", "@tests", "swarm/ab12-tests"],
  ["", "The work of @data is in the session's folder now, not committed (1 file). The checker couldn't run npm test.", "@data", "npm test"],
  ["", "The work of @data is in the session's folder now, not committed (1 file). @audit couldn't run npm test.", "@data", "@audit", "npm test"],
  ["", "Nothing of the team's work was put in your folder. Left out: @data (the lead left it out; its work is on branch swarm/ab12-data), @chart (an earlier one of that name was ended before its work came in; what it had committed is on branch swarm/ab12-chart).", "@data", "@chart", "swarm/ab12-data", "swarm/ab12-chart"],
  ["", "Teamwork is off, and finished work isn't in your folder: @data's is on branch swarm/ab12-data, in /w/data. Turn Teamwork on again to bring it in.", "@data", "swarm/ab12-data", "/w/data"],
  // And what it asks when its work can't come in, on its own and after the timeline's own words for it.
  ["", "You and @chart changed the same place in src/Chart.tsx. Stash or undo your change to src/Chart.tsx, then press Try again. Nothing in your folder was changed.", "@chart", "src/Chart.tsx", "Stash"],
  ["", "The team's work isn't in your folder yet. The check of @chart's work didn't pass: the day view is gone. Have it fixed and checked again, or press Try again to bring it in as it is. Nothing in your folder was changed.", "@chart", "the day view is gone"],
  ["", "The team's work isn't in your folder yet. Your folder is in the middle of a merge. Finish it or cancel it, then press Try again. Nothing in your folder was changed.", "merge"],
  ["", "The lead's worktree is on main, not on its own, swarm/ab12-lead. Bring that work onto swarm/ab12-lead in /w/lead, then press Try again. Nothing in your folder was changed.", "main", "swarm/ab12-lead", "/w/lead"],
  ["", "Your folder has its own .env, which git doesn't track, and this work would replace it. Move it or rename it, then press Try again. Nothing in your folder was changed.", ".env", "git"],
  ["", "Git couldn't look at the team's work: bad object HEAD. Nothing in your folder was changed.", "bad object HEAD"],
  ["", "@data and @chart changed the same place in a.ts, and it couldn't be joined: a.ts still holds both versions. Nothing in your folder was changed.", "@data", "@chart", "a.ts"],
  ["", "@data and @chart changed the same place in a.ts again after it was joined 3 times. Press Try again to have it joined once more, or leave one of them out. Nothing in your folder was changed.", "@data", "@chart", "a.ts"],
  ["", "Bringing the work in broke off, and a.ts and b.ts changed meanwhile, so they were left as they are. The earlier copies are in /h/kept/files.", "a.ts", "b.ts", "/h/kept/files"],
  // What the browser shows: the pages after signing in, and the panel's own notes.
  ["3o1nj3ip", "This sign-in ran out or was answered already. Start it again from the app."],
  ["9mtdndn4", "Claude is waiting for you. Open Liner Code on your Mac and choose what it may do on the card there; this page goes on by itself.", "Claude"],
  ["1s8e7jgx", "Liner Code isn't expecting a sign-in. Start this sign-in from Liner Code › Settings › MCP and add-ons › Add an app, then try again here."],
  ["amagpf07", "This sign-in names an app Liner Code doesn't know. Start it again from the app."],
  ["bir5vzoh", "This sign-in would send you to an address the app didn't register."],
  ["6tyxiakn", "Too many sign-ins are waiting in Liner Code already. Answer those first, then try again."],
  ["7380on96", "Too many sign-ins came in this minute. Wait a minute, then try again."],
  ["61xlscfm", "Go back to Liner Code and open the sign-in from there."],
  ["6dih5m8y", "You can close this page and go back to Liner Code."],
  ["bngz9gad", "Go back to Liner Code and try it again from there."],
  ["", "This page is of another sign-in"],
  ["", "The sign-in didn't finish"],
  ["", "You're signed in"],
  ["bbtz4a4h", "Not a file of this session's folder."],
  ["dioe3xci", "No index.html in this session's folder yet.", "index.html"],
  ["4xe17tlo", "Couldn't read a.html.", "a.html"],
  ["b269cbeh", "Nothing answers on localhost:3000. Start the dev server, then reload.", "localhost"],
  ["8ldqaztm", "You can use STRIPE_KEY now", "STRIPE_KEY"],
];
/** Those of one word, known only in the field the engine writes them in, by the field. */
const IN_FIELD: [ids: string, field: string, en: string, ...names: string[]][] = [
  ["51de9obx", 'Item.title<"tool">', "Write src/a.ts", "src/a.ts"],
  ["dx3bhpev", 'Item.title<"tool">', "Fetch https://x.com/a", "https://x.com/a"],
  ["5tf86v1c", 'Item.title<"tool">', "Find **/*.ts", "**/*.ts"],
  ["9kohvp9i", "ProviderInfo.detail", "Runs ./agent --acp", "./agent --acp"],
  ["2u4kamnk", "ProviderInfo.detail", "The same sign-in, runs ~/bin/claude", "~/bin/claude"],
  ["7s9ype7h", "ModelInfo.label", "Hermes default", "Hermes"],
  ["", "ModelInfo.description", "Kimi, through OpenCode", "Kimi", "OpenCode"],
  ["", "FindingExplain.wrong", "npm audit reports lodash as high, a package this project names itself. npm says fixed by lodash@4.17.21. Advisories: GHSA-35jh-r3h4-6jhm.", "npm", "audit", "lodash", "lodash@4.17.21", "GHSA-35jh-r3h4-6jhm"],
  ["", "FindingExplain.wrong", "Environment files usually hold passwords and keys for this project's services. If this folder is ever shared, zipped or put in git, add it to an ignore file first, and keep it out of copies.", "git", "ignore"],
  ["", "DshAsk.left", "What it adds to DeepSeek Harness's shell.overlay, which Liner Code doesn't have.", "DeepSeek Harness", "shell.overlay"],
  ["", "EngineEvent.body", "/w/a stays: it has changes that aren't committed (1 file). Its branch liner/x stays too.", "/w/a", "liner/x"],
  ["", "WakeRun.note", "Its check failed: it ran past its limit and was stopped. It waits longer each time."],
  ["", "Error", "gh couldn't post the review.", "gh"],
  ["b3a6uqcl", "Error", "web ended", "web"],
  ["", "Error", "OpenRouter answered 500.", "OpenRouter"],
  ["", "AwayView.rows.title", "Check the stock every morning and tell me what is low paused", "Check the stock every morning and tell me what is low"],
  ["", "AwayView.rows.title", "The wait for the build failed", "the build"],
  ["", "AwayView.rows.detail", "Its plan was out."],
  ["", "AwayView.rows.detail", "Codex's 5-hour window was at 95%.", "Codex"],
  ["", "SwarmPost.text", "Ended @rina.", "@rina"],
  ["", "SwarmPost.text", "Switched @rina from claude:opus to codex:gpt-5 (it was slow). Waking with board checkpoint.", "@rina", "claude:opus", "codex:gpt-5", "it was slow"],
  ["", "SwarmPost.text", "@coordinator [stall] @rina did not answer #12 after a re-ping — consider swapping its model.", "@coordinator", "@rina"],
  ["", "SwarmPost.text", "@coordinator [stall] @rina, @bo have unread updates while all members are parked.", "@coordinator", "@rina, @bo"],
  ["", "SwarmMember.now", "Queued for an active process slot"],
];
/** Every word an Indonesian sentence of the engine's has: a word of the English that is one of them isn't English that was left. */
const indonesian = new Set(Object.entries(real).flatMap(([k, v]) => (k === GAPS ? Object.values((JSON.parse(v) as { to: Record<string, string> }).to) : v === k ? [] : [v])).flatMap((v) => v.toLowerCase().match(/[a-z][a-z'’]+/g) ?? []));
const NEVER = new Set("the is are was were it its of and to for with which that this at from by not can't isn't doesn't until so has have what you your".split(" "));
const left = (en: string, id: string, names: readonly string[]) => {
  const bare = (s: string) => [...names].sort((a, b) => b.length - a.length).reduce((t, n) => t.replaceAll(n, " "), s);
  const words = (s: string) => bare(s).toLowerCase().match(/[a-z][a-z'’]+/g) ?? [];
  const had = new Set(words(en));
  return words(id).filter((w) => had.has(w) && (NEVER.has(w) || !indonesian.has(w)));
};

test("Every kind of sentence the engine puts together is Indonesian from end to end, with the names in it as they were.", () => {
  const [tr, tw] = [sayer(real), sayer(real, true)];
  const half: string[] = [];
  const either = JSON.parse(real[GAPS]) as { near: Record<string, string[]> };
  for (const [en, names, field] of [...SENTENCES.map(([, en, ...names]) => [en, names, undefined] as const), ...IN_FIELD.map(([, field, en, ...names]) => [en, names, field] as const)]) {
    // Where an agent writes too, it is looked for as the window does there.
    const id = field && either.near[field]?.includes("?") && field !== "Error" ? tw(en, field) : tr(en, field);
    const words = left(en, id, names);
    if (id === en || words.length) half.push(`${en}\n    → ${id}\n    still English: ${words.join(", ") || "all of it"}`);
    for (const n of names) if (!id.includes(n) && !/^(?:Opus|Medium)$/.test(n)) half.push(`${en}\n    → ${id}\n    lost ${n}`);
  }
  assert.deepEqual(half, []);
});

test("Every piece a proofreader named as half English is in the table by its id, in a sentence that has it.", () => {
  const byId = new Map([...readDictionary().words.keys()].map((k) => [idOf(k), k]));
  const wrong: string[] = [];
  for (const [ids, en] of [...SENTENCES.map(([ids, en]) => [ids, en] as const), ...IN_FIELD.map(([ids, , en]) => [ids, en] as const)])
    for (const id of ids.split(" ").filter(Boolean)) {
      const key = byId.get(id);
      const parts = key?.split(/\{\d+[^{}]*\}/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
      if (!parts) wrong.push(`${id}: its English changed. Write the new sentence here, with its id.`);
      else if (!new RegExp(parts.join("[^]*?")).test(en)) wrong.push(`${id} ${JSON.stringify(key)} isn't in ${en}`);
    }
  assert.deepEqual(wrong, []);
});

test("The window's table and the engine's say the same, so a notice reads alike in the app and on the phone.", () => {
  const [window, engine] = [sayer(shelve(readDictionary()).said), sayer(real)];
  for (const [, en] of SENTENCES) assert.equal(window(en), engine(en));
  for (const [, field, en] of IN_FIELD) assert.equal(window(en, field), engine(en, field));
});

test("What a session is doing and what it waits for are Indonesian wherever they show, and an agent's own question stays as it asked it.", () => {
  const [tr, tw] = [sayer(real), sayer(real, true)];
  for (const [en, ...names] of [
    ["Reading week.ts", "week.ts"], ["Reading 3 files"], ["Running npm test", "npm test"], ["Editing tides.js", "tides.js"], ["Using github", "github"], ["Starting web", "web"], ["Searching the code"], ["Drawing Phone / Week", "Phone / Week"],
    ["Looking at Phone / Week", "Phone / Week"], ["Making a picture for Phone / Week", "Phone / Week"], ["Checking in the Browser"], ["Working with its sidekick"], ["Sending an agent"], ["Thinking"], ["Writing its answer"], ["The Reviewer is reading the changes"], ["Starting on Mini…", "Mini"],
  ]) assert.deepEqual([tr(en, "Thread.doing.text") === en, left(en, tr(en, "Thread.doing.text"), names)], [false, []], `${en} → ${tr(en, "Thread.doing.text")}`);
  for (const [en, ...names] of [["Run npm test?", "npm test"], ["Edit tides.js?", "tides.js"], ["Start web?", "web"], ["Needs STRIPE_KEY", "STRIPE_KEY"], ["Use github?", "github"], ["Edit 3 files?"], ["Sign in to github.com?", "github.com"], ["Search the web for tide tables?", "tide tables"], ["Approve its plan?"], ["Use the Browser?"]])
    assert.deepEqual([tw(en, "Thread.asking.text") === en, left(en, tw(en, "Thread.asking.text"), names)], [false, []], `${en} → ${tw(en, "Thread.asking.text")}`);
  for (const en of ["Which port?", "Run the tests first?", "Delete the old tests?", "Use a queue for this?"]) assert.equal(tw(en, "Thread.asking.text"), en);
  // Every place of the app that shows one says which field it is, which is what lets a line of one word be known.
  const sites = JSON.parse(readFileSync(join(ROOT, "ui/lang/sites.json"), "utf8")) as Record<"reads" | "either", Record<string, string[]>>;
  const missing = Object.values({ ...sites.reads, ...sites.either }).flat().filter((k) => /\b(?:doing|asking)\?*!*\.text \d/.test(k) && !/\tThread\.(?:doing|asking)\.text$/.test(k));
  assert.deepEqual(missing, []);
});

test("Looking a sentence up is quick with all that can stand in the gaps, and a long text of an agent's costs next to nothing.", () => {
  for (const written of [false, true]) {
    const tr = sayer(real, written);
    tr("Nothing changed here.");
    const t = performance.now();
    for (const [, en] of SENTENCES) tr(en);
    tr("I looked at `week.ts` and the crash comes from the date: it is read as text, and the page draws it before it is a day. ".repeat(33).slice(0, 3990));
    for (let i = 0; i < 300; i++) tr(`Fix the login crash in src/app/page${i}.tsx and run it again`);
    const took = performance.now() - t;
    assert.ok(took < 900, `${Math.round(took)} ms`);
  }
});
