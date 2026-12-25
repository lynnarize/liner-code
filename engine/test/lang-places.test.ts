// What the app shows, sends and goes by, in both languages: real files of the app are run in English and in Indonesian with a small dictionary
// (lang-load.ts). An answer goes back as it was offered, an agent reads one language, and no rule of the code turns on a word that changed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Item, Thread } from "../../contracts/src/index.ts";
import { ROOT, readDictionary, shelve, type Dictionary } from "../../ui/lang/dictionary.ts";
import { bare, parse, piecesOf } from "../../ui/lang/pieces.ts";
import { readSites, wrap } from "../../ui/lang/transform.ts";
import { inBoth } from "./lang-load.ts";

const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
/** A file as the build makes it, with every piece it has in brackets: what is still bare is what the build leaves alone. */
function allWrapped(path: string): string {
  const source = read(path);
  const d: Dictionary = { words: new Map(piecesOf(parse(path, source)).map((s) => [s.key, `[${bare(s.key)}]`])), here: new Map(), nots: new Map(), same: readDictionary().same, areas: new Map(), hash: "" };
  return wrap(path, source, d, shelve(d), { plain: "./lang.ts", parts: "./lang-parts.ts" }, readSites()) ?? source;
}
const question = (labels: string[], text = "Which file should I look at first?") => ({ id: "q", kind: "question", at: 1, turn: 1, state: "asking", questions: [{ question: text, options: labels.map((label) => ({ label })) }] }) as unknown as Extract<Item, { kind: "question" }>;
const waiting = { id: "t", projectId: "p", title: "Tide", status: "waiting", updatedAt: 1 } as unknown as Thread;
const turn = (it: Item) => [{ id: "u", kind: "user", turn: 1, text: "hi", at: 1 } as Item, it];

type Cards = typeof import("../../ui/src/app/card-live-logic.ts");
type InboxList = typeof import("../../ui/src/app/inbox-list.ts");
type PageWords = typeof import("../../ui/src/app/bots/page-words.ts");
/** An answer Liner offers itself, which it says in the language, and two an agent wrote. */
const OWN = { "Trust this project": "Percayai proyek ini", "Not now": "Nanti saja" };

test("In Indonesian an answer pressed in the Inbox or on a session's card goes back in the words it was offered in, whatever the button says.", async () => {
  const cards = await inBoth<Cards>("ui/src/app/card-live-logic.ts", OWN);
  const inbox = await inBoth<InboxList>("ui/src/app/inbox-list.ts", OWN);
  const items = turn(question(["Trust this project", "Not now"]));
  for (const [plan, en] of [[cards.id.cardAskOf(waiting, items)!, cards.en.cardAskOf(waiting, items)!], [inbox.id.rowAskOf(waiting, items)!, inbox.en.rowAskOf(waiting, items)!]] as const) {
    assert.deepEqual(plan.choices.map((c) => c.label), ["Percayai proyek ini", "Nanti saja"], "the buttons are in the language");
    assert.deepEqual(plan.choices.map((c) => c.call), en.choices.map((c) => c.call), "and send what they always did");
    assert.deepEqual((plan.choices[0].call.params as { answers: Record<string, string> }).answers, { "Which file should I look at first?": "Trust this project" });
  }
});

test("What an agent wrote is shown as it wrote it, though the app has words of its own that begin the same.", async () => {
  const words = { "The {0}{1}": "{0}{1}", "Run {0}": "Jalankan {0}", "Delete {0}?": "Hapus {0}?", "This {0}": "{0} ini", "Couldn't read {0}.": "Tidak bisa membaca {0}.", Yes: "Ya" };
  const inbox = await inBoth<InboxList>("ui/src/app/inbox-list.ts", words, ["Couldn't read {0}."]);
  const items = turn(question(["The tide table", "Run the tests first", "Yes"], "Delete the old tests?"));
  assert.deepEqual(inbox.id.rowAskOf(waiting, items), inbox.en.rowAskOf(waiting, items));
  // Even were they all the engine's own.
  const all = await inBoth<InboxList>("ui/src/app/inbox-list.ts", words);
  assert.deepEqual(all.id.rowAskOf(waiting, items), all.en.rowAskOf(waiting, items));
});

test("An answered question of a bot's still shows which answer you picked in Indonesian.", async () => {
  const { en, id } = await inBoth<PageWords>("ui/src/app/bots/page-words.ts", OWN);
  const it = { ...question(["Trust this project", "Not now"]), state: "answered", answers: { "Which file should I look at first?": "Not now" } } as Extract<Item, { kind: "question" }>;
  assert.deepEqual(id.questionRows(it), en.questionRows(it));
  assert.deepEqual(id.questionRows(it)[0].options, [{ label: "Not now", letter: "B" }]);
  assert.match(read("ui/src/app/bots/BotCards.tsx"), /<Kept key=\{o\.label\} \{\.\.\.o\} label=\{tw\(o\.label\)\}/, "the card says it in the language as it draws it");
});

test("A turn that can't be put back because its files changed offers to do it anyway in Indonesian too.", async () => {
  const { en, id } = await inBoth<{ undoTurn: (threadId: string, cp: unknown) => Promise<void> }>("ui/src/app/undo.ts", { "Undo anyway": "Tetap urungkan", "Changed after that turn: {0}. Putting the turn back would overwrite {1:that change|those changes}, so nothing was put back.": "Berubah setelah giliran itu: {0}. Mengembalikannya akan menimpa {1}, jadi tidak ada yang dikembalikan.", "that change": "perubahan itu" });
  const g = globalThis as unknown as { fetch: unknown; TOASTS: { k: string; description?: string; action?: { label: string } }[] };
  const was = g.fetch;
  g.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: false, error: "Changed after that turn: src/a.ts. Putting the turn back would overwrite that change, so nothing was put back." }) });
  try {
    for (const [m, label, says] of [[en, "Undo anyway", /^Changed after that turn: src\/a\.ts/], [id, "Tetap urungkan", /^Berubah setelah giliran itu: src\/a\.ts\./]] as const) {
      g.TOASTS = [];
      await m.undoTurn("t", { id: "c", turn: 2, files: [] });
      assert.equal(g.TOASTS[0].action?.label, label);
      assert.match(g.TOASTS[0].description!, says);
    }
  } finally {
    g.fetch = was;
  }
  // The other places that read a refusal go by the engine's own English as well.
  for (const f of ["Timeline.tsx", "DesignMini.tsx", "design/Skills.tsx", "design/store.ts", "security/Projects.tsx"]) assert.doesNotMatch(read(`ui/src/app/${f}`), /message\)?\.startsWith\((?:FRAME_CHANGED|DESIGN_UNREADABLE)|that turn:\/\.test\(message\)/, f);
});

test("What the app writes for an agent is the same text in both languages.", async () => {
  const frame = { id: "f1", name: "Phone / Home", w: 390, h: 844 };
  const words = { "this frame": "frame ini", it: "itu", "the page's file": "file halaman itu", "with {0}": "dengan {0}", "{0} checks": "{0} pemeriksaan", check: "pemeriksaan", Passed: "Lulus", "All {0} passed": "Semua {0} lulus", "{0} of {1} failing": "{0} dari {1} gagal" };
  const build = await inBoth<{ buildAsk: (list: unknown[]) => string }>("ui/src/app/design/BuildTab.tsx", words);
  const compare = await inBoth<{ fixAsk: (f: unknown, file: string | undefined, url: string) => string }>("ui/src/app/design/Compare.tsx", words);
  const lists = await inBoth<typeof import("../../ui/src/app/worklists-logic.ts")>("ui/src/app/worklists-logic.ts", words);
  const place = await inBoth<typeof import("../../ui/src/app/place.ts")>("ui/src/app/place.ts", { "The Browser isn't open in Liner Code: pages on this server can't be shown there yet. Go on without it.": "Browser belum terbuka." });
  assert.equal(build.id.buildAsk([frame]), build.en.buildAsk([frame]));
  assert.match(build.en.buildAsk([frame]), /^Build this frame of the design file .* so Liner keeps it in step/s);
  assert.equal(compare.id.fixAsk(frame, undefined, "http://localhost:1"), compare.en.fixAsk(frame, undefined, "http://localhost:1"));
  const pr = { number: 4, title: "Tides", author: "mara", branch: "a", base: "main", url: "https://x", body: "", checks: { passed: 3, failed: 0, pending: 0, failing: [] } };
  assert.equal(lists.id.prBrief(pr as never), lists.en.prBrief(pr as never));
  assert.equal(place.id.NO_BROWSER, place.en.NO_BROWSER);
  // A report another program reads has what was found in the words it was found in.
  assert.match(allWrapped("ui/src/app/security/Findings.tsx"), /message: \{ text: \[f\.title, f\.explain\?\.lead, f\.explain\?\.wrong\]/);
  // Those whose text is made where it is sent.
  const [checks, ways, lean] = ["checks.ts", "Ways.tsx", "LeanPage.tsx"].map((f) => allWrapped(`ui/src/app/design/${f}`));
  assert.match(checks, /await ask\(`Fix these \$\{rest\.length === 1 \? "check" : `\$\{rest\.length\} checks`\} on the canvas:/);
  assert.match(checks, /const askLine = \(f: Finding\) => `- \$\{frameName\(f\.frame\)\} \(\$\{f\.kind\}/);
  for (const [text, name] of [[checks, "RULE"], [ways, "RULES"], [lean, "SECTIONS"]]) assert.match(text, new RegExp(`const ${name} = "`));
});

test("Search keeps its limits, its order and a command first in Indonesian.", async () => {
  const { en, id } = await inBoth<typeof import("../../ui/src/app/search-rules.ts")>("ui/src/app/search-rules.ts", { Sessions: "Sesi", "Security sessions": "Sesi Keamanan", Messages: "Pesan", Files: "File", Do: "Lakukan", Bots: "Bot" });
  for (const m of [en, id]) {
    const rows = [...Array.from({ length: 100 }, (_, i) => ({ id: `s${i}`, label: `new tide page ${i}`, group: m.ORDER[0] })), { id: "n", label: "New session", group: m.ORDER[4] }];
    assert.deepEqual(m.shown(rows, "new").map((g) => [g.group, g.rows.length]), [[m.ORDER[4], 1], [m.ORDER[0], 20]]);
  }
  assert.equal(id.ORDER[0], "Sesi");
});

test("What the export page tells you to say to the helper is what its skill waits for, in both languages.", async () => {
  const { en, id } = await inBoth<typeof import("../../ui/src/app/bots/export-skill.ts")>("ui/src/app/bots/export-skill.ts", { "Export my bots for Liner": "Ekspor bot saya untuk Liner", "Liner export": "Ekspor Liner", "Ask it for the file": "Minta filenya" });
  for (const m of [en, id]) {
    assert.ok(m.EXPORT_SKILL.includes(`only when the person says "${m.EXPORT_ASK}"`));
    assert.ok(m.EXPORT_SKILL.startsWith(`# ${m.EXPORT_HELPER}\n`));
    assert.ok(m.EXPORT_HOW.some((x) => x.line.includes(`“${m.EXPORT_ASK}”`)));
  }
  assert.ok(id.EXPORT_HOW.some((x) => x.name === "Minta filenya"), "the page itself is in the language");
});

test("A bot made in one language still has the way to its safety skill when the app speaks the other.", async () => {
  const { en, id } = await inBoth<typeof import("../../ui/src/app/bots/telegram/telegram-words.ts")>("ui/src/app/bots/telegram/telegram-words.ts", { "Answer a customer safely": "Balas pelanggan dengan aman" });
  assert.deepEqual([en.SAFE_SKILL, id.SAFE_SKILL], ["Answer a customer safely", "Answer a customer safely"], "the one name it is saved under");
  assert.match(read("ui/src/app/bots/settings/Telegram.tsx"), /skills\?\.find\(\(s\) => s\.name === SAFE_SKILL && s\.on\)/);
});

test("Lines that are cut or chosen by the engine's English are still cut and chosen by it in Indonesian.", async () => {
  const words = { "Search for {0}": "Cari {0}", Searched: "Mencari", "Sending an agent": "Mengirim agen", "{0} {1:agent|agents} working": "{0} agen bekerja", "{0} {1}{2:|s}": "{0} {1}", Finished: "Selesai", Answered: "Dijawab", Read: "Membaca", Edited: "Mengubah", Skipped: "Dilewati", "a guess from its size": "perkiraan dari ukurannya" };
  const line = await inBoth<{ trailSteps: (tools: unknown[]) => { verb: string; target?: string }[] }>("ui/src/app/Timeline.tsx", words);
  const tool = { id: "a", kind: "tool", at: 1, turn: 1, status: "done", tool: "Grep", toolKind: "search", title: "Search for nextHigh(", input: "", output: "a\nb" };
  assert.deepEqual(line.id.trailSteps([tool]).map((s) => [s.verb, s.target]), [["Mencari", "nextHigh("]]);
  const list = await inBoth<{ rowWords: (t: unknown, o: { busy: boolean; agents?: number }) => { text: string } }>("ui/src/app/SideList.tsx", words);
  const busy = { id: "t", status: "running", doing: { text: "Sending an agent" } };
  assert.match(list.en.rowWords(busy, { busy: true, agents: 2 }).text, /^2 agents working$/);
  assert.doesNotMatch(list.id.rowWords(busy, { busy: true, agents: 2 }).text, /Mengirim agen/, "only how many are at work");
  const rows = await inBoth<typeof import("../../ui/src/app/side-folders.ts")>("ui/src/app/side-folders.ts", words);
  // A row's sign is an id, never a word: translated, it would find no picture.
  const signs = await inBoth<typeof import("../../ui/src/app/side-folders.ts")>("ui/src/app/side-folders.ts", { ...words, needs: "perlu", seen: "dilihat", working: "bekerja", problem: "masalah", new: "baru", fresh: "segar", merged: "digabung", here: "sini" });
  const rest = { id: "t", turns: 1, status: "done" };
  for (const [t, o] of [[{ ...rest, status: "waiting" }, { mark: "needs" }], [{ ...rest, status: "waiting" }, { mark: "seen" }], [{ ...rest, status: "running" }, { busy: true }], [{ ...rest, status: "error" }, {}], [{ ...rest, turns: 0 }, {}], [rest, { mark: "fresh" }], [{ ...rest, pr: { number: 1, state: "MERGED" } }, {}], [rest, {}]] as [object, object][]) {
    const sign = (m: typeof signs.en) => m.rowLine(t as never, { text: "x" }, { busy: false, mark: "done", here: "Mac", ...o }).sign;
    assert.equal(sign(signs.id), sign(signs.en), JSON.stringify([t, o]));
  }
  // How a session ended is on its card, told from the session itself and never from the word its row was given.
  assert.equal(rows.en.cardState({ id: "t", turns: 1 } as never, { text: "Finished" }, { busy: false }), "Answered");
  assert.equal(rows.id.cardState({ id: "t", turns: 1 } as never, { text: "Selesai" }, { busy: false }), "Dijawab");
  const trail = await inBoth<typeof import("../../ui/src/app/trail-words.ts")>("ui/src/app/trail-words.ts", words);
  const reads = ["a.ts", "a.ts"].map((path, i) => ({ id: `r${i}`, kind: "tool", at: i, turn: 1, status: "done", tool: "Read", toolKind: "read", title: "Read", path }) as never);
  assert.deepEqual([trail.en.didTags(reads), trail.id.didTags(reads)], [["Read 1"], ["Membaca 1"]], "files, not calls");
  const over = await inBoth<typeof import("../../ui/src/app/pr-over.ts")>("ui/src/app/pr-over.ts", words);
  assert.equal(over.id.checksOfCard([{ id: "1", label: "lint", state: "passed", result: "Dilewati" }])[0].state, "skipped", "the card's own word for it");
  const contracts = await inBoth<typeof import("../../contracts/src/index.ts")>("contracts/src/index.ts", { "No project": "Tanpa proyek", "(Skipped)": "(Dilewati)" });
  assert.equal(contracts.id.NO_PROJECT, "No project", "the name the engine saved");
  assert.equal(contracts.id.SKIPPED, contracts.en.SKIPPED);
  // Every project comes through the store under the name it has on screen (engine.ts named), so Home compares with that one.
  assert.match(read("ui/src/app/Home.tsx"), /const inOne = project\.name !== NO_PROJECT_SAID;/);
  assert.match(allWrapped("ui/src/app/security/StartScan.tsx"), /: whole\.costNote\.startsWith\("a guess from its size"\) \? __t\("a guess from its size"\) : __tr\(whole\.costNote\)/);
});
