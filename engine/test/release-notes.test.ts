/*
  What a release brings (engine/src/release-notes.ts, updates.ts): its two files and what is wrong with a bad one, notes made from the text
  of our own releases (CHANGELOG.md), which notes are still to be told and for how long, and what is asked of the release feed and when.
  The feed is a server on 127.0.0.1. Run with `node --test engine/test/release-notes.test.ts`.
*/
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { deflateSync } from "node:zlib";
import { join } from "node:path";
import { tmpdir } from "./temp.ts";
import { NOTE_ICONS } from "../../contracts/src/index.ts";
import { folderProblems, LONGEST, notesFromText, pictureOk, whatsNew } from "../src/release-notes.ts";
import { Store } from "../src/store.ts";
import { Updater } from "../src/updates.ts";

/** A PNG of that size, grey, with `extra` bytes of nothing in it. */
function png(w = 960, h = 504, extra = 0) {
  const chunk = (type: string, data: Buffer) => {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    return Buffer.concat([size, Buffer.from(type, "latin1"), data, Buffer.alloc(4)]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", Buffer.concat([deflateSync(Buffer.alloc((w + 1) * h)), Buffer.alloc(extra)])), chunk("IEND", Buffer.alloc(0))]);
}
const good = { line: "One folder, one row, and your sessions from other tools.", points: [{ icon: "folder", title: "One folder, one row", words: "A folder you work in shows once." }, { icon: "shield-check", title: "A project's settings wait", words: "They ask once." }] };

type Rel = { tag: string; body?: string; files?: Record<string, Buffer>; draft?: boolean; prerelease?: boolean; /** What the release says a file weighs or sums to, where that isn't so. */ says?: { size?: number; digest?: string } };
/** GitHub's releases of o/n, the newest first, and every address that was asked for. */
async function feed(t: TestContext, all: Rel[]) {
  const state = { all, asked: [] as string[], down: false, /** A file whose connection is cut. */ lost: "", /** The release answered with, whichever was asked for by its tag. */ says: "" };
  const server = createServer((req, res) => {
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    state.asked.push(req.url!);
    if (state.down || (state.lost && req.url!.endsWith(state.lost))) return void req.socket.destroy();
    const json = (r: Rel) => ({ tag_name: r.tag, html_url: `https://github.com/o/n/releases/tag/${r.tag}`, body: r.body, published_at: "2026-12-29T02:00:00Z", draft: r.draft, prerelease: r.prerelease, assets: Object.entries(r.files ?? {}).map(([name, b], i) => ({ id: i, name, size: r.says?.size ?? b.length, url: `${base}/asset/${r.tag}/${name}`, digest: r.says?.digest ?? `sha256:${createHash("sha256").update(b).digest("hex")}` })) });
    const send = (x: unknown) => void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(x));
    const latest = state.all.find((r) => !r.draft && !r.prerelease);
    if (req.url === "/repos/o/n/releases/latest" && latest) return send(json(latest));
    if (req.url!.startsWith("/repos/o/n/releases?")) return send(state.all.map(json));
    const tag = /^\/repos\/o\/n\/releases\/tags\/(.+)$/.exec(req.url!)?.[1];
    const one = tag && state.all.find((r) => r.tag === (state.says || tag));
    if (one) return send(json(one));
    const [, of, name] = /^\/asset\/([^/]+)\/(.+)$/.exec(req.url!) ?? [];
    const file = state.all.find((r) => r.tag === of)?.files?.[name];
    if (file) return void res.writeHead(200).end(file);
    res.writeHead(404).end("{}");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  t.after(() => (server.closeAllConnections(), server.close()));
  return Object.assign(state, { api: `http://127.0.0.1:${(server.address() as { port: number }).port}` });
}
const files = (words: unknown = good, picture: Buffer | null = png()) => ({ "whats-new.json": Buffer.from(typeof words === "string" ? words : JSON.stringify(words)), ...(picture ? { "whats-new.png": picture } : {}) });
const idle = { working: () => 0, restartIdle: () => {} };
const home = () => mkdtempSync(join(tmpdir(), "liner-notes-"));
/** An installed copy of `version` that keeps its things in `dir`; `source`, one that runs from the repo. */
function copy(dir: string, api: string, version: string, o: { settings?: object; source?: boolean; away?: boolean } = {}) {
  const store = new Store(dir);
  Object.assign(store.settings, { updateTools: "off" }, o.settings);
  const up = new Updater(store, { PATH: "/usr/bin:/bin", LINER_UPDATE_REPO: "o/n", LINER_UPDATE_API: api, LINER_APP_VERSION: version, ...(o.source ? {} : { LINER_APP_PACKAGED: "1" }) }, idle, () => {}, { away: o.away });
  return { up, store };
}
const told = (up: Updater) => up.state.unread;
const looked = async (up: Updater) => (await up.check(), await up.noting, up.state);

/* ---------- The two files ---------- */

test("A release's own words are taken as they are: a line and up to four points, each with an icon of the app's", () => {
  assert.deepEqual(whatsNew(JSON.stringify(good)), good);
  assert.deepEqual(whatsNew(JSON.stringify({ ...good, later: "a field of a later version" })), good, "what it doesn't know is passed over");
});

test("Words with HTML, a link, Markdown or an unknown icon, or more of them than there is room for, are refused with what is wrong", () => {
  const point = (p: object) => JSON.stringify({ line: "A line.", points: [{ icon: "folder", title: "A title", words: "Words.", ...p }] });
  for (const [text, why] of [
    ["not json", /isn't JSON/],
    ["[]", /isn't one object/],
    [JSON.stringify({ ...good, line: "" }), /line is missing/],
    [JSON.stringify({ ...good, line: "x".repeat(LONGEST.line + 1) }), /120 is the most/],
    [JSON.stringify({ ...good, points: [] }), /no points/],
    [JSON.stringify({ ...good, points: Array(5).fill(good.points[0]) }), /5 points, and 4/],
    [JSON.stringify({ ...good, points: [null] }), /Point 1 isn't/],
    [point({ title: "<b>Bold</b>" }), /title has HTML/],
    [point({ words: "Tom &amp; Jerry" }), /words has HTML/],
    [point({ words: "See https://example.com" }), /words has a link/],
    [point({ words: "See [here](javascript:x)" }), /words has a link/],
    [point({ words: "See www.example.com" }), /words has a link/],
    [point({ title: "**Bold**" }), /title has Markdown/],
    [point({ title: "Two\nlines" }), /line break/],
    [point({ title: "Turned\u202e round" }), /can't be seen/],
    [point({ title: 4 }), /title is missing/],
    [point({ title: "x".repeat(LONGEST.title + 1) }), /60 is the most/],
    [point({ words: "x".repeat(LONGEST.words + 1) }), /180 is the most/],
    [point({ title: "A\u061cb" }), /can't be seen/],
    [point({ title: "A\u00adb" }), /can't be seen/],
    [point({ title: "A\u{e0041}\u{e0042}b" }), /can't be seen/],
    [point({ title: "\u3164\u3164" }), /can't be seen/],
    [point({ title: "A\u200db" }), /can't be seen/],
    [point({ words: "Go to evil.example.com/x now" }), /words has a link/],
    [point({ words: "Go to (evil.example.com:80)" }), /words has a link/],
    [point({ words: "Go to evil.com." }), /words has a link/],
    [point({ words: "Go to 10.0.0.1/x" }), /words has a link/],
    [point({ icon: "bell-pepper" }), /isn't one of the app's: bell-pepper/],
    [point({ icon: "toString" }), /isn't one of the app's/],
    [JSON.stringify({ ...good, pad: "x".repeat(17_000) }), /larger than 16 KB/],
  ] as const)
    assert.throws(() => whatsNew(text), why, text.slice(0, 80));
});

test("Every icon a release may name is one of the set's drawings", () => {
  for (const name of NOTE_ICONS) assert.ok(existsSync(new URL(`../../docs/brand/icons/svg/${name}.svg`, import.meta.url)), name);
});

test("A picture is a whole PNG of about the shape it is shown in, and at most 2 MB", () => {
  pictureOk(png());
  assert.throws(() => pictureOk(Buffer.from("<svg onload=alert(1)>".padEnd(100))), /isn't a PNG/);
  assert.throws(() => pictureOk(png().subarray(0, -20)), /cut short/);
  assert.throws(() => pictureOk(png(200, 105)), /960 by 504 is the size/);
  assert.throws(() => pictureOk(png(960, 960)), /too much of it would be cut/);
  assert.throws(() => pictureOk(png(960, 504, 2 * 1024 * 1024)), /2 is the most/);
});

test("The release script is told what is missing or wrong in its folder, by the check the app itself uses", () => {
  const dir = home();
  assert.deepEqual(folderProblems(dir), ["whats-new.json: It isn't there.", "whats-new.png: It isn't there."]);
  writeFileSync(join(dir, "whats-new.json"), JSON.stringify({ ...good, line: "See https://example.com" }));
  writeFileSync(join(dir, "whats-new.png"), png());
  assert.deepEqual(folderProblems(dir), ["whats-new.json: The line has a link in it: plain words only."]);
  writeFileSync(join(dir, "whats-new.json"), JSON.stringify(good));
  assert.deepEqual(folderProblems(dir), []);
});

/* ---------- Notes from a release's text ---------- */

const CHANGELOG = readFileSync(new URL("../../CHANGELOG.md", import.meta.url), "utf8");
const entries = CHANGELOG.split(/^## /m).slice(1).map((e) => ({ version: /^\S+/.exec(e)![0], text: e.slice(e.indexOf("\n") + 1) }));
const of = (v: string) => notesFromText(entries.find((e) => e.version === v)!.text);

test("Each of our releases so far has a line and points made from its text, in plain words that fit", () => {
  assert.ok(entries.length > 20, "the entries weren't found");
  for (const e of entries) {
    const n = notesFromText(e.text);
    assert.ok(n.line.length > 5 && n.line.length <= LONGEST.line + 1, `${e.version}: ${n.line}`);
    assert.doesNotMatch(n.line, /^Update from|Restart to update/, `${e.version} tells how to update, not what is new`);
    // The first alpha is a paragraph and a list of what works, with no headings of ours.
    if (e.version !== "0.1.0") assert.ok(n.points.length >= 1 && n.points.length <= 4, `${e.version}: ${n.points.length} points`);
    for (const p of n.points) {
      assert.ok(p.title && p.title.length <= LONGEST.title + 31, `${e.version}: ${p.title}`);
      assert.ok(p.words.length <= LONGEST.words + 1, `${e.version}: ${p.words}`);
      assert.doesNotMatch(p.title + p.words + n.line, /\*\*|`|\]\(|https?:|\n/, `${e.version}: ${p.title}`);
      assert.equal(p.title.split("(").length, p.title.split(")").length + (p.title.endsWith("…") && p.title.includes("(") && !p.title.includes(")") ? 1 : 0), `${e.version} is cut inside its brackets: ${p.title}`);
    }
  }
});

test("The line is the first sentence with bold in it, and a point is a bullet under Added cut at its first colon or full stop", () => {
  const n = of("0.3.9");
  assert.equal(n.line, "Your own server as an environment over SSH, in one press with no code and no open port.");
  assert.deepEqual(n.points.map((p) => p.title), ["Add your own server as an environment over SSH", "Home's place chip lists your environments under Run on", "liner service install brings Liner headless back after the server restarts", "Liner Design makes pictures"]);
  assert.equal(n.points[1].words, "Pick one and your words start a session there, on that computer's own model.", "the wrapped line joins its bullet");
  assert.equal(n.points[2].words, "As a user service or a launch agent, never with sudo.");
  assert.equal(of("0.3.8").line, "One Inbox for pull requests and issues you can answer from.");
});

test("A release with nothing under Added takes its bullets from Changed, and a stop inside a version or a key ends no sentence", () => {
  const n = notesFromText("Fixes for 0.3.9 and later. More to come.\n\n### Changed\n\n- Works with macOS 27.1 too. It asks once.\n- ⌃⇧, and ⌃⇧. step the thinking level.\n\n### Fixed\n\n- A crash.\n");
  assert.equal(n.line, "Fixes for 0.3.9 and later.");
  assert.deepEqual(n.points, [{ title: "Works with macOS 27.1 too", words: "It asks once." }, { title: "⌃⇧, and ⌃⇧. step the thinking level", words: "" }]);
});

test("The notes GitHub writes by itself give no link and no name to the points, and an empty text gives no made-up words", () => {
  const n = notesFromText("## What's Changed\r\n* Add <b>dark</b> mode by @someone in https://github.com/o/n/pull/4\r\n* Fix [the box](https://example.com/x) &amp; more by @a-b in https://github.com/o/n/pull/5\r\n\r\n**Full Changelog**: https://github.com/o/n/compare/v1...v2");
  assert.deepEqual(n.points, [{ title: "Add dark mode", words: "" }, { title: "Fix the box & more", words: "" }]);
  assert.equal(n.line, "Add dark mode");
  assert.deepEqual(notesFromText(""), { line: "", points: [] });
  assert.deepEqual(notesFromText("**Full Changelog**: https://github.com/o/n/compare/v1...v2"), { line: "", points: [] });
});

test("An emoji made of two keeps its joiner, and a version, a file and either/or are no address", () => {
  const point = { icon: "folder", title: "For \u{1f469}\u{1f3fd}\u200d\u{1f4bb} and \u2764\ufe0f", words: "Reads opencode.json, Node.js/npm and 0.3.9 and/or 0.4.0." };
  assert.deepEqual(whatsNew(JSON.stringify({ line: "A line.", points: [point] })).points, [point]);
  assert.equal(notesFromText("- Hid\u00adden\u061c \u{e0041}letters\u3164 go, evil.example.com/x too").points[0].title, "Hidden letters go, too");
});

test("The longest and worst text a release can have is read within 50 ms, whatever mark it is made of", () => {
  const worst = ["[", "![", "[a](", "<!--", "<a", " *a", " _a", " __a__", "a+", "a.", "-", "#", "# ", " ", "\t", "&a", "A b. ", "**a ", "`", "\"", "(", "a, ", "x.com/", "www.", " by @a in ", "\u{1f468}\u200d", "\n- a", "\n# "];
  const slow: string[] = [];
  for (const w of worst)
    for (const [before, after] of [["## Added\n- ", ""], ["## Added\n- a", "b"], ["", ""], ["## ", ""]]) {
      const text = before + w.repeat(Math.floor(125_000 / w.length)) + after;
      // The best of three: another test's work beside this one isn't what is measured.
      const took = Math.min(...[0, 1, 2].map(() => ((from) => (notesFromText(text), performance.now() - from))(performance.now())));
      if (took > 50) slow.push(`${JSON.stringify(before + w)}: ${Math.round(took)} ms`);
    }
  assert.deepEqual(slow, []);
});

test("A long bullet is parted only where what stands before the comma is said whole, never inside a list or an aside", () => {
  const point = (v: string) => notesFromText(`- ${v}`).points[0];
  assert.equal(notesFromText(entries.find((e) => e.version === "0.1.1")!.text).points[1].title, "Tools that nvm, Volta, pnpm, mise or asdf put on PATH in .zshrc are found");
  const library = readFileSync(new URL("../../docs/CHANGELOG-next.md", import.meta.url), "utf8").split("\n").find((l) => l.includes("The Library shows what your agents made"))?.slice(2) ?? "The Library shows what your agents made — apps, pages, designs, documents and pictures — with a preview of each.";
  assert.deepEqual([point(library).title, point(library).words.slice(0, 20)], ["The Library shows what your agents made", "Apps, pages, designs"]);
  assert.equal(point("When an update downloads but can't replace the app, the next launch says why and links the release page.").title, "When an update downloads but can't replace the app, the…");
  assert.deepEqual(point("Every card is white on the paper of the window you work in, with a 1px ring round it."), { title: "Every card is white on the paper of the window you work in", words: "With a 1px ring round it." });
});

/* ---------- Read beside the look, and kept ---------- */

test("A look keeps the release's words and picture, so they are there after a restart with no connection, and the same release is read once", async (t) => {
  const gh = await feed(t, [{ tag: "v0.4.0", body: "Text", files: files() }]);
  const dir = home();
  const { up } = copy(dir, gh.api, "0.3.9");
  const s = await looked(up);
  assert.deepEqual(s.unread, { version: "0.4.0", line: good.line, picture: true });
  assert.deepEqual(up.picture("0.4.0"), { mime: "image/png", data: png().toString("base64") });
  const before = gh.asked.length;
  await looked(up);
  assert.deepEqual(gh.asked.slice(before), ["/repos/o/n/releases/latest"], "nothing of it is read twice");
  gh.down = true;
  const again = copy(dir, gh.api, "0.3.9").up;
  assert.deepEqual(again.state.unread, s.unread);
  const v = await again.notes();
  assert.deepEqual(v.notes?.points, good.points);
  assert.equal(v.notes?.url, "https://github.com/o/n/releases/tag/v0.4.0");
  assert.equal(v.older, "0.3.9", "the one before it by its number is this copy's");
  assert.ok(again.picture("0.4.0"));
});

test("A file that is wrong, isn't what the release says it is, or weighs more than it says leaves notes made from the release's text", async (t) => {
  const text = "**A real change.**\n\n### Added\n\n- One thing: it works.\n";
  for (const [what, r] of [
    ["bad words", { files: files({ ...good, line: "<img src=x>" }, null) }],
    ["another sum", { files: files(), says: { digest: `sha256:${"0".repeat(64)}` } }],
    ["a size over the limit", { files: files(), says: { size: 3 * 1024 * 1024 } }],
    ["more than it says", { files: { "whats-new.json": Buffer.alloc(40_000, 32), "whats-new.png": Buffer.concat([png(), Buffer.alloc(3 * 1024 * 1024)]) }, says: { size: 10 } }],
  ] as [string, Partial<Rel>][]) {
    const gh = await feed(t, [{ tag: "v0.4.0", body: text, ...r }]);
    const { up } = copy(home(), gh.api, "0.3.9");
    const s = await looked(up);
    assert.deepEqual(s.unread, { version: "0.4.0", line: "A real change." }, what);
    assert.equal(up.picture("0.4.0"), null, what);
    assert.deepEqual((await up.notes()).notes?.points, [{ title: "One thing", words: "It works." }], what);
  }
});

test("A file that didn't come is asked for again at the next look, and one replaced on the release is read again", async (t) => {
  const gh = await feed(t, [{ tag: "v0.4.0", body: "Text.", files: files() }]);
  const { up } = copy(home(), gh.api, "0.3.9");
  gh.lost = "whats-new.png";
  assert.deepEqual((await looked(up)).unread, { version: "0.4.0", line: good.line }, "the words are there without their picture");
  gh.lost = "";
  assert.equal((await looked(up)).unread?.picture, true);
  gh.all = [{ ...gh.all[0], files: files({ ...good, line: "Said better, and longer." }) }];
  assert.equal((await looked(up)).unread?.line, "Said better, and longer.");
});

/* ---------- Which notes are still to be told ---------- */

test("Notes read or put away stay so over a restart, going back to older ones takes nothing of that back, and a newer version is told again", async (t) => {
  const gh = await feed(t, [{ tag: "v0.4.0", body: "Four." }, { tag: "v0.3.9", body: "Three." }]);
  const dir = home();
  const { up, store } = copy(dir, gh.api, "0.3.8");
  await looked(up);
  assert.equal(up.state.unread?.version, "0.4.0");
  const told: unknown[] = [];
  store.on((e) => e.type === "updates" && told.push(e.updates.unread));
  assert.equal(up.notesSeen("0.4.0").unread, undefined);
  assert.deepEqual(told, [undefined], "every window hears of it");
  up.notesSeen("0.3.9");
  const again = copy(dir, gh.api, "0.3.8").up;
  assert.equal(again.state.unread, undefined);
  gh.all = [{ tag: "v0.4.1", body: "Five." }, ...gh.all];
  assert.equal((await looked(again)).unread?.version, "0.4.1");
  assert.throws(() => again.notesSeen("../../x"), /isn't a version/);
});

test("After the app has updated, its notes are told until they are read, and not again", async (t) => {
  const gh = await feed(t, [{ tag: "v0.4.0", body: "Four." }]);
  const dir = home();
  await looked(copy(dir, gh.api, "0.3.9").up);
  // The update went in: the next start is 0.4.0, and what it brings is here from the look before.
  gh.down = true;
  assert.equal(copy(dir, gh.api, "0.4.0").up.state.unread?.version, "0.4.0");
  const { up } = copy(dir, gh.api, "0.4.0");
  assert.equal(up.state.unread?.version, "0.4.0", "still unread at the start after");
  up.notesSeen("0.4.0");
  assert.equal(copy(dir, gh.api, "0.4.0").up.state.unread, undefined);
});

test("An app that kept no version yet was an older one, so its first start as this one looks soon and tells what it brings", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const gh = await feed(t, [{ tag: "v0.4.0", body: "Four." }]);
  const dir = home();
  mkdirSync(join(dir, "updates"), { recursive: true });
  // What 0.3.9 left, a minute ago.
  writeFileSync(join(dir, "updates/state.json"), JSON.stringify({ dismissed: {}, checkedAt: Date.now() - 60_000, found: { tools: [] } }));
  const { up } = copy(dir, gh.api, "0.4.0");
  assert.equal(up.state.unread, undefined, "nothing is known of it yet");
  up.start();
  t.after(() => up.stop());
  t.mock.timers.tick(8000);
  assert.equal(up.state.checking, true, "it waits six hours for its notes");
  await up.check();
  await up.noting;
  assert.equal(told(up)?.version, "0.4.0");
});

test("A first install, and a copy run from the source, say nothing of the version they are", async (t) => {
  const gh = await feed(t, [{ tag: "v0.4.0", body: "Four." }]);
  const dir = home();
  assert.equal((await looked(copy(dir, gh.api, "0.4.0").up)).unread, undefined);
  assert.equal(copy(dir, gh.api, "0.4.0").up.state.unread, undefined, "nor at the start after");
  const src = home();
  mkdirSync(join(src, "updates"), { recursive: true });
  writeFileSync(join(src, "updates/state.json"), JSON.stringify({ dismissed: {} }));
  assert.equal((await looked(copy(src, gh.api, "0.4.0", { source: true }).up)).unread, undefined);
  // Pulled to a version that has no release: there is nothing to tell, and the start after doesn't look again for it.
  await looked(copy(src, gh.api, "0.5.0", { source: true }).up);
  assert.equal(copy(src, gh.api, "0.5.0", { source: true }).up.state.unread, undefined);
  assert.equal(JSON.parse(readFileSync(join(src, "updates/state.json"), "utf8")).arrived, undefined);
});

test("An update put away with Not now, or updates switched off, takes its card away, and they come back with it", async (t) => {
  const gh = await feed(t, [{ tag: "v0.4.0", body: "Four." }]);
  const { up, store } = copy(home(), gh.api, "0.3.9");
  await looked(up);
  store.settings.updateApp = "off";
  assert.equal(up.state.unread, undefined);
  store.settings.updateApp = "notify";
  assert.equal(told(up)?.version, "0.4.0");
  assert.equal(up.dismiss("app").unread, undefined);
});

test("A folder the notes can't be written to holds up neither the start nor the notes of this run", async (t) => {
  const gh = await feed(t, [{ tag: "v0.4.0", body: "Four." }]);
  const dir = home();
  mkdirSync(join(dir, "updates"));
  chmodSync(join(dir, "updates"), 0o555);
  t.after(() => chmodSync(join(dir, "updates"), 0o755));
  const { up } = copy(dir, gh.api, "0.3.9");
  await up.check().catch(() => {});
  await up.noting;
  assert.equal(up.state.unread?.line, "Four.");
});

test("A start looks sooner for this version's notes only while its updates are on, and once: with no release of it the next start waits its time", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const gh = await feed(t, []);
  const old = () => {
    const dir = home();
    mkdirSync(join(dir, "updates"), { recursive: true });
    writeFileSync(join(dir, "updates/state.json"), JSON.stringify({ dismissed: {}, checkedAt: Date.now() - 60_000 }));
    return dir;
  };
  const soon = (dir: string, settings: object) => {
    const { up } = copy(dir, gh.api, "0.4.0", { settings });
    let looks = 0;
    up.check = async () => (looks++, up.state);
    up.start();
    t.mock.timers.tick(8000);
    up.stop();
    return looks;
  };
  assert.equal(soon(old(), { updateApp: "off", updateTools: "notify" }), 0, "it asks after every tool at each start");
  const dir = old();
  assert.equal(soon(dir, {}), 1);
  // GitHub answers that there is none.
  await looked(copy(dir, gh.api, "0.4.0").up);
  assert.equal(soon(dir, {}), 0, "it looks again at every start");
});

test("What's new opened before the launch look keeps the notes for the start after, also with no network by then", async (t) => {
  const gh = await feed(t, [{ tag: "v0.4.0", body: "Four.", files: files() }]);
  const dir = home();
  const first = copy(dir, gh.api, "0.3.9").up;
  (first as unknown as { app: { latest: string; state: string } }).app.latest = "0.4.0";
  assert.equal((await first.notes()).notes?.version, "0.4.0");
  gh.down = true;
  assert.equal((await copy(dir, gh.api, "0.4.0").up.notes()).notes?.line, good.line);
  // Read as an older or unknown one first, and only then found to be the latest.
  gh.down = false;
  const other = home();
  const { up } = copy(other, gh.api, "0.3.9");
  await up.notes({ version: "0.4.0" });
  assert.equal(existsSync(join(other, "updates/notes/0.4.0.json")), false);
  await looked(up);
  assert.ok(existsSync(join(other, "updates/notes/0.4.0.json")) && existsSync(join(other, "updates/notes/0.4.0.png")));
});

/* ---------- What is asked, and when ---------- */

test("A feed that answers with another release than the one asked for hasn't answered", async (t) => {
  const gh = await feed(t, [{ tag: "v0.4.0", body: "Four." }]);
  gh.says = "v0.4.0";
  assert.deepEqual(await copy(home(), gh.api, "0.3.9").up.notes({ version: "0.3.8" }), { missing: "none" });
});

test("On one of your servers What's new asks nothing, as nothing there looks for updates", async (t) => {
  const gh = await feed(t, [{ tag: "v0.4.0", body: "Four." }]);
  const { up } = copy(home(), gh.api, "0.4.0", { away: true });
  assert.deepEqual(await up.notes(), { missing: "off" });
  assert.deepEqual(await up.notes({ version: "0.4.0", step: "older" }), { missing: "off" });
  assert.deepEqual(gh.asked, []);
  assert.match(readFileSync(new URL("../src/api.ts", import.meta.url), "utf8"), /new Updater\([^\n]*\{ away: Boolean\(x\.server\) \}\)/);
});

test("Older releases are asked for only when you go back, one page of the list once, without drafts and pre-releases", async (t) => {
  const gh = await feed(t, [{ tag: "v0.5.0-beta.1", prerelease: true }, { tag: "v0.4.0", body: "Four." }, { tag: "v0.3.9", body: "Three.", files: files() }, { tag: "v0.3.8", draft: true }, { tag: "v0.3.7", body: "Two." }]);
  const { up } = copy(home(), gh.api, "0.3.9");
  await looked(up);
  await up.notes();
  assert.deepEqual(gh.asked.splice(0), ["/repos/o/n/releases/latest"], "a list was asked for before anyone went back");
  const back = await up.notes({ version: "0.4.0", step: "older" });
  assert.deepEqual([back.notes?.version, back.older, back.newer], ["0.3.9", "0.3.7", "0.4.0"]);
  assert.deepEqual(back.notes?.points, good.points);
  assert.ok(up.picture("0.3.9"));
  assert.deepEqual(gh.asked.splice(0).filter((u) => !u.startsWith("/asset/")), ["/repos/o/n/releases?per_page=20"]);
  const last = await up.notes({ version: "0.3.9", step: "older" });
  assert.deepEqual([last.notes?.version, last.older, last.newer], ["0.3.7", undefined, "0.3.9"]);
  // Kept for this run: back and forth again asks for nothing.
  const forth = await up.notes({ version: "0.3.9" });
  assert.deepEqual([forth.notes?.version, forth.older, forth.newer], ["0.3.9", "0.3.7", "0.4.0"]);
  await up.notes({ version: "0.4.0", step: "older" });
  assert.deepEqual(gh.asked, []);
  assert.deepEqual((await up.notes({ version: "0.3.7", step: "older" })).missing, "none");
});

test("With no network the notes stay where they are and say so, and going back works once it is there", async (t) => {
  const gh = await feed(t, [{ tag: "v0.4.0", body: "Four." }, { tag: "v0.3.9", body: "Three." }]);
  const { up } = copy(home(), gh.api, "0.3.9");
  await looked(up);
  gh.down = true;
  const v = await up.notes({ version: "0.4.0", step: "older" });
  assert.deepEqual([v.notes?.version, v.missing, v.older], ["0.4.0", "offline", "0.3.9"]);
  // This one's own were never asked for: nothing is made up in their place.
  assert.deepEqual(await up.notes({ version: "0.3.9" }), { missing: "offline" });
  gh.down = false;
  assert.equal((await up.notes({ version: "0.4.0", step: "older" })).notes?.version, "0.3.9");
});

test("With updates off nothing at all is asked for the notes: not at the start, not as they are opened, not going back", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const gh = await feed(t, [{ tag: "v0.4.0", body: "Four.", files: files() }]);
  const dir = home();
  mkdirSync(join(dir, "updates"), { recursive: true });
  writeFileSync(join(dir, "updates/state.json"), JSON.stringify({ dismissed: {} }));
  const { up } = copy(dir, gh.api, "0.4.0", { settings: { updateApp: "off" } });
  up.start();
  t.after(() => up.stop());
  t.mock.timers.tick(7 * 3600_000);
  assert.deepEqual(await up.notes(), { missing: "off" });
  assert.deepEqual(await up.notes({ version: "0.4.0", step: "older" }), { missing: "off" });
  assert.equal(up.picture("0.4.0"), null);
  assert.deepEqual(gh.asked, []);
});

test("A copy with no release of its own shows the last release's notes, and a version that isn't one is refused", async (t) => {
  const gh = await feed(t, [{ tag: "v0.4.0", body: "Four." }]);
  const { up } = copy(home(), gh.api, "0.5.0", { source: true });
  await looked(up);
  assert.equal((await up.notes()).notes?.version, "0.4.0");
  await assert.rejects(() => up.notes({ version: "../../../etc/passwd" }), /isn't a version/);
  assert.equal(up.picture("../state"), null);
});

test("Only the newest five releases' notes stay on disk", async (t) => {
  const gh = await feed(t, [{ tag: "v0.4.0", body: "One." }]);
  const dir = home();
  const { up } = copy(dir, gh.api, "0.3.9");
  for (let i = 0; i < 8; i++) (gh.all = [{ tag: `v0.4.${i}`, body: "One.", files: files() }]), await looked(up);
  const kept = readdirSync(join(dir, "updates/notes")).sort();
  assert.deepEqual(kept, [3, 4, 5, 6, 7].flatMap((i) => [`0.4.${i}.json`, `0.4.${i}.png`]));
});
