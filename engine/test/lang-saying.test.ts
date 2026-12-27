// Liner's own words in the language chosen: the engine's whole sentences found by their patterns (contracts/src/saying.ts), the app's
// calls (ui/src/app/lang.ts) in both languages, and what the engine says outside the window (engine/src/say.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { PLURALS, sayer } from "../../contracts/src/saying.ts";
import { say, wordsIn } from "../src/say.ts";

const table = {
  "That folder doesn't exist.": "Folder itu tidak ada.",
  "{0} isn't ready on this computer right now.": "{0} belum siap di komputer ini sekarang.",
  "{0} needs you": "{0} butuh kamu",
  "Couldn't start it: {0}": "Tidak bisa memulainya: {0}",
  "{0} {1} changed since": "{0} file berubah sejak itu",
  "{0} of {1} {2} landed": "{0} dari {1} {2} digabungkan",
  file: "file",
  files: "file",
  Done: "Selesai",
  "{0}m": "{0} mnt",
  [PLURALS]: "file|files",
};

test("A whole sentence of the engine's is said in the language, with a name, a path or a person's words in it as they were.", () => {
  const tr = sayer(table);
  assert.equal(tr("That folder doesn't exist."), "Folder itu tidak ada.");
  assert.equal(tr("Claude Code isn't ready on this computer right now."), "Claude Code belum siap di komputer ini sekarang.");
  assert.equal(tr("3 files changed since"), "3 file berubah sejak itu");
  assert.equal(tr("2 of 3 files landed"), "2 dari 3 file digabungkan");
  assert.equal(tr("Couldn't start it: That folder doesn't exist."), "Tidak bisa memulainya: Folder itu tidak ada.", "a sentence inside a sentence too");
  assert.equal(tr("That folder doesn't exist. Done needs you"), "Folder itu tidak ada. Done butuh kamu", "several, one after the other");
});

test("What isn't Liner's comes back untouched: a path, code, a title that happens to be a word of the app, a unit alone.", () => {
  const tr = sayer(table);
  for (const s of ["src/tides.js", "fix: 3 files", "Fix the login crash", "15m", "", "const a = 1;\nreturn a;"]) assert.equal(tr(s), s);
  assert.equal(tr("Done needs you"), "Done butuh kamu", "a session called Done keeps its name");
});

test("A long text is looked up at once, however many sentences with gaps there are: a window never waits on it.", () => {
  // As many patterns as the real table has, most with nothing at their start or end to turn a text away by.
  const many: Record<string, string> = {};
  for (let i = 0; i < 3000; i++) many[`{0} said word${i} of {1} and then {2} for the {3}`] = "{3} {2} {1} {0}";
  const paragraph = "The export reads the whole table and then sends each row for the page to draw, and of the rows said to be new it keeps the last. ";
  for (const text of [paragraph.repeat(30).slice(0, 3999), "word said of and then for the ".repeat(130).slice(0, 3990), `${"a and then b for the c ".repeat(170).slice(0, 3900)}.`, "`x` of **y** and then _z_ for the w, ".repeat(100).slice(0, 3999), " ".repeat(1900) + "a" + " ".repeat(1900) + "b"]) {
    for (const written of [false, true]) {
      const tr = sayer(many, written);
      tr("ready");
      const t = performance.now();
      assert.equal(tr(text), text);
      const took = performance.now() - t;
      assert.ok(took < 400, `${Math.round(took)} ms for ${text.length} characters`);
    }
  }
});

test("A gap holds a name or a sentence, never a line break, and what comes after an error's first line stays as it was.", () => {
  const tr = sayer({ "The push was turned down: {0}": "Push ditolak: {0}", "{0} left {1} behind": "{0} meninggalkan {1}" });
  assert.equal(tr("The push was turned down: hook failed\nremote: main left it behind\nerror: 1"), "Push ditolak: hook failed\nremote: main meninggalkan it\nerror: 1");
  assert.equal(tr("main left a\nb behind"), "main left a\nb behind");
  assert.equal(tr("Bo left the key behind"), "Bo meninggalkan the key");
  assert.equal(tr("Bo left  behind"), "Bo meninggalkan ", "an empty gap is one too");
  assert.equal(tr("left behind"), "left behind");
});

test("A pattern needs words of its own: one word and a gap, or only small words, would fit what anybody writes.", () => {
  const loose = { "Run {0}": "Jalankan {0}", "Delete {0}?": "Hapus {0}?", "{0} is in {1}": "{0} ada di {1}", "The {0}{1}": "{0}{1}", "{0}: {1}": "{0}: {1}" };
  for (const s of ["Run the tests first", "Delete the old tests?", "The key is in config.ts", "The export has no sign-in check."]) assert.equal(sayer(loose)(s), s);
});

test("Where an agent or a person may have written it, only a sentence that is surely Liner's changes.", () => {
  const tw = sayer({ ...table, "Trust this project": "Percayai proyek ini", Settings: "Pengaturan", "Files like these can run programs without asking, so {0} leaves them out until you trust this project.": "File seperti ini bisa menjalankan program tanpa bertanya, jadi {0} melewatkannya sampai kamu mempercayai proyek ini." }, true);
  assert.equal(tw("Trust this project"), "Percayai proyek ini");
  assert.equal(tw("Files like these can run programs without asking, so Codex leaves them out until you trust this project."), "File seperti ini bisa menjalankan program tanpa bertanya, jadi Codex melewatkannya sampai kamu mempercayai proyek ini.");
  for (const s of ["Settings", "The login needs you", "Couldn't start it: the port is taken", "Look at it. That folder doesn't exist."]) assert.equal(tw(s), s);
});

test("In English the app's calls give back exactly what they were given, and in Indonesian what the table has, white space at the ends as it was.", async () => {
  // The same file run anew for each: what it speaks is settled as it loads.
  const file = "../../ui/src/app/lang.ts";
  const en = (await import(`${file}?en`)) as typeof import("../../ui/src/app/lang.ts");
  assert.equal(en.LANG, "en");
  assert.equal(en.LOCALE, undefined);
  assert.equal(en.t(" Save "), " Save ");
  assert.equal(en.tt`${3} files in ${"a"}`, "3 files in a");
  assert.equal(en.tr("That folder doesn't exist."), "That folder doesn't exist.");
  assert.equal(en.point("1.2"), "1.2");
  const g = globalThis as { __LC_WORDS__?: unknown; __LC_SAID__?: unknown };
  g.__LC_WORDS__ = { ...table, Save: "Simpan", "Save\u00011": "Hemat", "{0} files in {1}": "{1}: {0} file", "The {0}{1}": "{0}{1}" };
  g.__LC_SAID__ = table;
  try {
    const id = (await import(`${file}?id`)) as typeof import("../../ui/src/app/lang.ts");
    assert.equal(id.LANG, "id");
    assert.equal(id.locale("en-GB"), "id-ID");
    assert.equal(id.t(" Save "), " Simpan ");
    assert.equal(id.t("Save", 1), "Hemat", "another meaning of the same English");
    assert.equal(id.t("Never translated"), "Never translated");
    assert.equal(id.tt`${3} files in ${"a"}`, "a: 3 file", "the gaps change places");
    assert.equal(id.tr("Codex needs you"), "Codex butuh kamu");
    assert.equal(id.tr("The tide table"), "The tide table", "the app's own templates aren't looked for in what the engine sends");
    assert.equal(id.tw("Codex needs you"), "Codex needs you", "nor a short one of the engine's where an agent may have written it");
    assert.equal(id.tw("That folder doesn't exist."), "Folder itu tidak ada.");
    assert.equal(id.point("1.2"), "1,2");
    assert.equal(id.tr(undefined), undefined);
  } finally {
    delete g.__LC_WORDS__;
    delete g.__LC_SAID__;
  }
});

test("The engine speaks English outside the window unless Indonesian is chosen, and an unknown language is English.", () => {
  assert.equal(say("Sent to Rina", undefined), "Sent to Rina");
  assert.equal(say("Sent to Rina", "en"), "Sent to Rina");
  assert.equal(say("Sent to Rina", "fr" as "en"), "Sent to Rina");
  assert.equal(typeof say("Sent to Rina", "id"), "string");
});

test("The dictionary's plural gaps are found by the engine as the window finds them, and one file's own words are left out.", () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-words-"));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "engine.json"), JSON.stringify({ "{0} {1:photo|photos} arrived": "{0} foto masuk", "@ui/src/app/Home.tsx": { Open: "Terbuka" } }));
  writeFileSync(join(dir, "not-words.json"), JSON.stringify({ reasons: { "A name": ["Codex"] } }));
  const words = wordsIn(dir);
  assert.deepEqual(words, { "{0} {1} arrived": "{0} foto masuk", [PLURALS]: "photo|photos" });
  assert.equal(sayer({ "{0} {1} arrived today": "{0} foto masuk hari ini", [PLURALS]: "photo|photos" })("2 photos arrived today"), "2 foto masuk hari ini");
  // Beside the list of what the engine says, only that: the app's own templates would fit what a customer writes.
  writeFileSync(join(dir, "app.json"), JSON.stringify({ "The {0}{1}": "{0}{1}", "Sent to {0}": "Terkirim ke {0}" }));
  writeFileSync(join(dir, "said.json"), JSON.stringify(["Sent to {0}"]));
  assert.deepEqual(wordsIn(dir), { "Sent to {0}": "Terkirim ke {0}" });
});
