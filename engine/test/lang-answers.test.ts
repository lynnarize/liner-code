// What the Indonesian dictionary answers where one English word has more than one meaning, or stands inside another sentence: a word that
// is right on its button can be wrong in a sentence of the engine (ui/lang/id/*.json, the answers kept for one file, "@path").
import { test } from "node:test";
import assert from "node:assert/strict";
import { ACCESS_NAMES } from "../../contracts/src/index.ts";
import { readDictionary, readGaps } from "../../ui/lang/dictionary.ts";
import { say } from "../src/say.ts";

const d = readDictionary();

test("A search word, which holds both languages, never stands in a sentence.", () => {
  // The command menu's words are "komputer, computer", so typing either finds the row. They are answered for the menu's file alone.
  const gaps = readGaps();
  const both = (w: string, file?: string) => ((file && d.here.get(file)?.get(w)) || d.words.get(w) || "").toLowerCase().split(", ").includes(w.toLowerCase()) && (d.words.get(w) ?? "").includes(", ");
  const wrong = [
    ...Object.entries(gaps.of).flatMap(([file, said]) => Object.entries(said).flatMap(([k, slots]) => slots.flat().filter((w) => both(w, file)).map((w) => `${file}: ${w} in “${k}”`))),
    ...Object.entries(gaps.in).flatMap(([k, slots]) => slots.flat().filter((w) => both(w)).map((w) => `${w} in “${k}”`)),
  ];
  assert.deepEqual(wrong, [], "give the plain word, and the pair only for App.tsx or bots-menu.tsx");
  for (const [w, to] of [["computer", "komputer"], ["plugins", "plugin"], ["sessions", "sesi"], ["findings", "masalah"]]) assert.equal(d.words.get(w), to);
  assert.equal(d.here.get("ui/src/app/bots-menu.tsx")!.get("computer"), "komputer, computer", "and the menu is still found by both");
});

test("A sentence of the engine names an access level as the message box does.", () => {
  // The engine has shorter names for two of them there ("Ask", "Edits"), which alone would read as a question and as changes.
  for (const [word, level] of [["Ask", "ask"], ["Edits", "edits"], ["Auto", "auto"], ["Read only", "read"]] as const) {
    const shown = d.words.get(ACCESS_NAMES[level])!;
    assert.equal(say(`opencode left its “plan” mode by itself, so Liner Code put it back, as ${word} needs.`, "id"), `opencode keluar sendiri dari mode “plan”, jadi Liner Code mengembalikannya, seperti yang dibutuhkan tingkat ${shown}.`);
    assert.match(say(`Access went down to ${word} during this turn, which Claude Code can't be held to part-way, so Liner Code stopped the turn.`, "id"), new RegExp(`^Akses turun ke ${shown} saat`));
  }
});

test("A design's own name and folder stay as they are, and a frame that was deleted is called that.", () => {
  // "design" is what a design with no name of its own is kept as: a folder on the disk, not the word.
  assert.equal(say("There's a design file “design” here already.", "id"), "Sudah ada file desain “design” di sini.");
  assert.equal(say("There's no frame “f1” in “Design”. It has no frames yet.", "id"), "Tidak ada frame “f1” di “Design”. Belum ada frame.");
  assert.equal(say("There's no removed frame “f1” of this design file to put back.", "id"), "Tidak ada frame “f1” yang sudah dihapus dari file desain ini untuk dikembalikan.");
});

test("A word that stands for a command, a reason or a list of variables is said as that.", () => {
  assert.equal(say("Not signed in. Run its sign-in in a terminal, or press Sign in above.", "id"), "Belum masuk. Jalankan perintah masuknya di terminal, atau tekan Masuk di atas.");
  assert.equal(say("Not a problem (other)", "id"), "Bukan masalah (alasan lain)");
  assert.equal(d.words.get("With {0}"), "Dengan {0}", "a tool started with variables of its own");
  assert.equal(d.here.get("ui/src/app/Crew.tsx")!.get("With {0}"), "Bersama {0}", "an agent at work with others");
});
