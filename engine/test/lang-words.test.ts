// The dictionary against the source as it is now: every piece a person reads has its Indonesian or a reason it has none, what the app
// both shows and compares is settled, and what the build was told about the source still holds (`npm run words` prints each and writes
// ui/lang/sites.json, ui/lang/id/said.json and gaps.json). Taking translations in keeps every gap (ui/lang/merge.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collect, missing, unsettled, type Piece } from "../../ui/lang/collect.ts";
import { areaFiles, ID_DIR, readDictionary, readGaps, readNots, readSaid, type Words } from "../../ui/lang/dictionary.ts";
import { faults, merge, tidy } from "../../ui/lang/merge.ts";
import { readSites } from "../../ui/lang/transform.ts";

const d = readDictionary();
const { pieces, clashes, sites, said, gaps } = collect();
const todo = missing(pieces, d);
// Until the first translations are in, the list is what is being worked through, not a fault.
const early = todo.length > pieces.length / 2;

test("Every piece of English a person reads has its Indonesian, or a reason it has none.", { todo: early ? "the translations aren't in yet" : false }, () => {
  assert.ok(pieces.length > 9000, "the pieces were found");
  assert.deepEqual(todo.map((p) => `${p.where[0].file}:${p.where[0].line} ${p.key}`), [], "npm run words -- --json todo.json --missing gives them with what a translator needs");
});

test("Every word the app shows and also compares with one in its code is settled, so neither side changes without the other.", () => {
  assert.deepEqual(unsettled(clashes, d).map((c) => `${c.by} “${c.meets}” meets “${c.word}” from ${c.at}`), [], "npm run words -- --clashes");
});

test("A field looked up and then compared, cut or sent is found, and so is a shown constant compared with what the engine keeps.", () => {
  // The kinds of trouble above, as the list of clashes has them (`npm run words -- --clashes`), before anybody settles them.
  const raw = unsettled(clashes, { words: new Map(), here: new Map(), nots: new Map(), same: new Map(), areas: new Map(), hash: "" }, { reasons: {}, same: {}, settled: {} });
  const has = (file: string, meets: string | RegExp) => raw.some((c) => c.file === file && (typeof meets === "string" ? c.meets === meets : meets.test(c.meets)));
  assert.ok(has("ui/src/app/settings/Maintenance.tsx", "what !== name"), "a field looked up, compared with another value");
  assert.ok(has("ui/src/app/Home.tsx", "project.name !== NO_PROJECT_SAID"), "a constant's shown words, compared with a name the engine keeps");
  assert.ok(has("ui/src/app/addon-ideas.ts", /^Make a panel beside my sessions/), "a piece shown and sent");
  assert.ok(has("ui/src/app/side-folders.ts", "Finished"), "a compared word that is shown elsewhere");
});

test("What the build knows of the source is of the source as it is now.", () => {
  // By file, and only what differs: the whole of it is too long to read.
  const [had, now] = [readSites(), sites] as Record<string, Record<string, string[]>>[];
  const stale = Object.keys(now).flatMap((part) => [...new Set([...Object.keys(now[part]), ...Object.keys(had[part] ?? {})])].filter((f) => JSON.stringify(now[part][f]) !== JSON.stringify(had[part]?.[f])).map((f) => `${part} of ${f}`));
  assert.deepEqual(stale, [], "npm run words writes ui/lang/sites.json again");
  assert.deepEqual([said.filter((k) => !readSaid().includes(k)), readSaid().filter((k) => !said.includes(k))], [[], []], "and ui/lang/id/said.json");
  const flat = (k: typeof gaps) => new Map([...Object.entries(k.of).flatMap(([f, o]) => Object.entries(o).map(([s, slots]) => [`${f}: ${s}`, JSON.stringify(slots)] as const)), ...Object.entries(k.in).map(([w, slots]) => [`in ${w}`, JSON.stringify(slots)] as const), ...Object.entries(k.near).map(([f, l]) => [`near ${f}`, JSON.stringify(l)] as const)]);
  const [kept, is] = [flat(readGaps()), flat(gaps)];
  assert.deepEqual([...new Set([...kept.keys(), ...is.keys()])].filter((k) => kept.get(k) !== is.get(k)), [], "and ui/lang/id/gaps.json");
});

test("What the engine keeps in a table, a constant or a function's answer is asked for too, the strongest warnings among it.", () => {
  const all = new Set([...said, ...pieces.map((p) => p.key)]);
  for (const k of [
    "deletes files for good", "writes over a disk", "runs a script straight from the web", "deletes a database table",
    "git checkout with a name puts back a file of that name, throwing its changes away, and the text can't tell a file from a branch",
    "your organization's Claude settings turn auto mode off", "weekly limit", "Weekly, Opus", "Kept: local files", "Kept: edited files", "Undo points", "The manifest isn't right: {0}", "Its manifest isn't right: {0}",
    "Your connections", "This session's folder", "a second", "a minute", "Editing {0}", "Allow it in Liner Code", "You're signed in", "An AWS access key", "{0}, retrying ({1} of {2})", "Compacted the conversation{0}.",
  ]) assert.ok(all.has(k), k);
  // And only where it stands: a word of a gap isn't one of the sentences looked for anywhere.
  for (const k of ["a second", "a minute", "weekly limit", "This session's folder"]) assert.ok(!said.includes(k), k);
});

test("Every translation has the gaps of its English, and no word stands in two files of the dictionary.", () => {
  const wrong: string[] = [];
  const check = (w: Words, f: string) => {
    for (const [k, v] of Object.entries(w)) {
      if (typeof v !== "string") check(v, f);
      else {
        const gaps = [...k.matchAll(/\{(\d+)(?::([^{}|]*)\|([^{}|]*))?\}/g)].map((m) => ({ code: "", ...(m[2] !== undefined && { plural: [m[2], m[3]] as [string, string] }) }));
        for (const x of faults({ key: k, gaps }, v)) wrong.push(`${f}: ${k} → ${v}: ${x}`);
      }
    }
  };
  for (const f of areaFiles()) check(JSON.parse(readFileSync(join(ID_DIR, f), "utf8")) as Words, f);
  assert.deepEqual(wrong, []);
  // Kept in one language: the other's own name, the app's and its faces' names.
  for (const w of ["English", "Bahasa Indonesia", "Liner Code", "Claude Code"]) assert.ok(!d.words.has(w) && Object.values(readNots().reasons).some((l) => l.includes(w)), `${w} is the same in both`);
});

const piece = (id: string, key: string, gaps: Piece["gaps"] = [], more: Partial<Piece> = {}): Piece => ({ id, key, area: "app", gaps, where: [{ file: "ui/src/app/Home.tsx", line: 1, code: "" }], times: 1, ...more });

test("A translation that lost a gap is refused with what the gap holds, one that leaves an English plural out isn't, and the rest go in.", () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-merge-"));
  const list = [
    piece("a", "Save"),
    piece("b", "{0} {1:file|files} changed in {2}", [{ code: "n" }, { code: "n === 1 ? …", plural: ["file", "files"] }, { code: "project.name" }]),
    piece("c", "{0} step{1:|s}", [{ code: "n" }, { code: "n === 1 ? …", plural: ["", "s"] }]),
    piece("d", "done", [], { file: "ui/src/app/Crew.tsx", ask: "a word for a person, or a value" }),
    piece("e", "Open"),
    piece("f", "Adding…"),
  ];
  const r = merge({ a: "Simpan", b: "{0} file berubah", c: "{0} langkah{1}", d: null, e: { "*": "Buka", "ui/src/app/Home.tsx": "Terbuka" }, f: "Menambahkan", gone: "x" }, list, dir);
  assert.equal(r.refused.length, 3);
  assert.match(r.refused[0], /\{2\} is missing: it holds project\.name/);
  assert.match(r.refused[1], /\{1\} is an English ending \("" or "s"\): leave it out/);
  assert.match(r.refused[2], /ends in another mark/);
  assert.deepEqual(r.gone, ["gone"]);
  const now = readDictionary(dir);
  assert.equal(now.words.get("Save"), "Simpan");
  assert.equal(now.words.get("Open"), "Buka");
  assert.equal(now.here.get("ui/src/app/Home.tsx")!.get("Open"), "Terbuka");
  assert.equal(now.nots.get("ui/src/app/Crew.tsx\ndone"), "asked: a word for a person, or a value");
  const again = merge({ b: "{2}: {0} file berubah", c: "{0} langkah", d: "selesai" }, list, dir);
  assert.deepEqual(again.refused, []);
  assert.equal(again.left.length, 2, "said, so somebody can look");
  const after = readDictionary(dir);
  assert.equal(after.words.get("{0} {1:file|files} changed in {2}"), "{2}: {0} file berubah");
  assert.equal(after.here.get("ui/src/app/Crew.tsx")!.get("done"), "selesai");
  assert.equal(after.nots.size, 0, "an answer takes the reason it had none away");
});

test("Words whose English left the source are taken out of the dictionary, one file's own too, and the rest stay as they were.", () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-tidy-"));
  writeFileSync(join(dir, "app.json"), JSON.stringify({ "@ui/src/app/Home.tsx": { Open: "Terbuka", th: "ke" }, "@ui/src/app/Usage.tsx": { st: "ke" }, "A{0}": "S{0}", Open: "Buka", Save: "Simpan" }));
  assert.deepEqual(tidy([piece("a", "Save"), piece("b", "Open")], dir), ['@ui/src/app/Home.tsx "th"', '@ui/src/app/Usage.tsx "st"', '"A{0}"']);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "app.json"), "utf8")), { "@ui/src/app/Home.tsx": { Open: "Terbuka" }, Open: "Buka", Save: "Simpan" });
  assert.deepEqual(tidy([piece("a", "Save"), piece("b", "Open")], dir), []);
});
