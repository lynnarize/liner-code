/*
  The 2026-11-29 pre-release audit's Design engine findings: the canvas's kept copies, the lean's file, design_picture's
  placing, design_show's path, and the build diff's reading of a frame. Everything on temp folders. Run with
  `node --test engine/test/audit-1129-design-engine.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Item, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import * as canvas from "../src/canvas.ts";
import { designCtx } from "../src/canvas.ts";
import { attr, byId, decode, parse } from "../src/canvas-html.ts";
import * as lean from "../src/lean.ts";
import { diffFrames, elementsOf } from "../src/buildlinks.ts";
import { Designs } from "../src/designs.ts";
import { leanTarget } from "../src/lean.ts";
import { placeInto } from "../src/pictures.ts";
import { Store } from "../src/store.ts";

const thread = (id: string): Thread => ({ id, projectId: "p", title: "Canvas", agent: "forge", status: "running", access: "edits", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1 });
const page = (h: string) => `<!doctype html><html><body><h1>${h}</h1></body></html>`;

function setup() {
  const root = mkdtempSync(join(tmpdir(), "lc-a1129-de-"));
  const home = mkdtempSync(join(tmpdir(), "lc-a1129-de-home-"));
  const store = new Store(home);
  store.putProject({ id: "p", name: "p", path: root, git: false, createdAt: 1 });
  store.putThread(thread("t"));
  const ctx = designCtx(store, { whoIs: () => "Opus 5.5" });
  const api = { ...canvas.rpc(() => ctx), ...lean.rpc(() => ctx) };
  return { root, home, store, ctx, api };
}

/** A drawing session's turns, driven by their items as the runtime puts them, each step waited out as the engine would. */
function turns(store: Store, ctx: ReturnType<typeof designCtx>) {
  const it = (n: number, status: "running" | "done"): Item => ({ kind: "turn", id: `turn${n}`, turn: n, at: Date.now(), agent: "forge", model: "demo:x", status });
  return async (n: number, work: () => void = () => {}) => {
    store.putItem("t", it(n, "running"));
    await canvas.canvasIdle(ctx);
    work();
    store.putItem("t", it(n, "done"));
    await canvas.canvasIdle(ctx);
  };
}

const headline = (html: string | undefined) => /<h1[^>]*>(.*?)<\/h1>/.exec(html ?? "")?.[1];

test("A person's edit to a frame between two turns of a drawing session is kept as a copy that can be brought back after the agent redraws it", async () => {
  const { root, store, ctx } = setup();
  const f = canvas.createFile(ctx, root, "Tide", "phone", "tide");
  store.patchThread("t", { design: { file: f.id } });
  canvas.attach(ctx);
  const turn = turns(store, ctx);
  await turn(1, () => void canvas.writeFrame(ctx, root, f.id, "phone", page("Agent one"), { by: "agent", threadId: "t" }));
  canvas.writeFrame(ctx, root, f.id, "phone", page("PERSON EDIT"), { by: "you" });
  await turn(2, () => void canvas.writeFrame(ctx, root, f.id, "phone", page("Agent two"), { by: "agent", threadId: "t" }));
  const vs = canvas.versions(ctx, "t", f.id);
  const yours = vs.find((v) => headline(canvas.versionRead(ctx, "t", f.id, v.key).html.phone) === "PERSON EDIT");
  assert.ok(yours, `the person's edit is in a kept copy (kept: ${vs.map((v) => v.key).join(", ")})`);
  assert.equal(yours.kind, "before");
  assert.equal(yours.back, 2, "taken as turn 2 began");
  assert.equal(yours.backKind as string, "yours");
  assert.deepEqual(vs.filter((v) => v.kind === "turn").map((v) => v.key), ["t0", "t1", "t2"], "the turns' own copies are as they were");
  canvas.restore(ctx, "t", f.id, yours.key);
  assert.equal(headline(canvas.readFrame(ctx, root, f.id, "phone")), "PERSON EDIT");
  ctx.close();
});

test("A drawing session whose design nobody touched between two turns takes no extra copy", async () => {
  const { root, store, ctx } = setup();
  const f = canvas.createFile(ctx, root, "Tide", "phone", "tide");
  store.patchThread("t", { design: { file: f.id } });
  canvas.attach(ctx);
  const turn = turns(store, ctx);
  await turn(1, () => void canvas.writeFrame(ctx, root, f.id, "phone", page("Agent one"), { by: "agent", threadId: "t" }));
  await turn(2, () => void canvas.writeFrame(ctx, root, f.id, "phone", page("Agent two"), { by: "agent", threadId: "t" }));
  await turn(3);
  assert.deepEqual(canvas.versions(ctx, "t", f.id).map((v) => v.key), ["t0", "t1", "t2"], "one copy per turn that changed it, and no before copy");
  assert.ok(!existsSync(join(store.home, "designs/t/canvas/tide/p2")), "no provisional copy left behind");
  ctx.close();
});

test("A person's edit between two turns that the next turn leaves alone is kept once, as that turn's copy, not twice", async () => {
  const { root, store, ctx } = setup();
  const f = canvas.createFile(ctx, root, "Tide", "phone", "tide");
  store.patchThread("t", { design: { file: f.id } });
  canvas.attach(ctx);
  const turn = turns(store, ctx);
  await turn(1, () => void canvas.writeFrame(ctx, root, f.id, "phone", page("Agent one"), { by: "agent", threadId: "t" }));
  canvas.writeFrame(ctx, root, f.id, "phone", page("PERSON EDIT"), { by: "you" });
  await turn(2);
  const vs = canvas.versions(ctx, "t", f.id);
  assert.deepEqual(vs.map((v) => v.key), ["t0", "t1", "t2"], "no before copy that only repeats turn 2's");
  assert.equal(headline(canvas.versionRead(ctx, "t", f.id, "t2").html.phone), "PERSON EDIT");
  ctx.close();
});

test("An agent's own write that the Design face then reads with its ids kept, followed by a turn that does nothing, leaves no before copy", async () => {
  const { root, store, ctx } = setup();
  const f = canvas.createFile(ctx, root, "Tide", "phone", "tide");
  store.patchThread("t", { design: { file: f.id } });
  canvas.attach(ctx);
  const turn = turns(store, ctx);
  const fr = canvas.readFile(ctx, root, f.id).frames[0];
  const own = (h: string) => () => writeFileSync(join(root, ".liner/designs/tide", fr.path!), `<!doctype html><html><body><h1>${h}</h1><p>x</p></body></html>`);
  await turn(1, own("Agent"));
  assert.ok(canvas.readFrameRev(ctx, root, f.id, fr.id, { keep: true }).html.includes("data-l"), "the read wrote its ids into the file");
  await turn(2);
  await turn(3, own("Agent three"));
  canvas.readFrameRev(ctx, root, f.id, fr.id, { keep: true });
  await turn(4);
  const vs = canvas.versions(ctx, "t", f.id);
  assert.deepEqual(vs.filter((v) => v.kind === "before").map((v) => v.key), [], `kept: ${vs.map((v) => v.key).join(", ")}`);
  ctx.close();
});

test("A Code session's edit between turns that a later turn writes over is kept as a copy too", async () => {
  const { root, store, ctx } = setup();
  const f = canvas.createFile(ctx, root, "Tide", "phone", "tide");
  canvas.attach(ctx);
  const turn = turns(store, ctx);
  // Not a drawing session: a turn that changes the design keeps it as it was before and after.
  await turn(1, () => void canvas.writeFrame(ctx, root, f.id, "phone", page("Agent one"), { by: "agent", threadId: "t" }));
  canvas.writeFrame(ctx, root, f.id, "phone", page("PERSON EDIT"), { by: "you" });
  await turn(2, () => void canvas.writeFrame(ctx, root, f.id, "phone", page("Agent two"), { by: "agent", threadId: "t" }));
  const vs = canvas.versions(ctx, "t", f.id);
  assert.ok(vs.some((v) => headline(canvas.versionRead(ctx, "t", f.id, v.key).html.phone) === "PERSON EDIT"), `kept: ${vs.map((v) => v.key).join(", ")}`);
  ctx.close();
});

test("A design file whose lean points at .git/config, package.json or a link into .git never writes there: the lean falls back to DESIGN.md", async () => {
  const { root, ctx, api } = setup();
  mkdirSync(join(root, ".git"), { recursive: true });
  const config = "[core]\n\tbare = false\n";
  writeFileSync(join(root, ".git/config"), config);
  writeFileSync(join(root, "package.json"), '{"name":"x"}\n');
  mkdirSync(join(root, "docs"));
  symlinkSync("../.git/config", join(root, "docs/brand.md"));
  canvas.createFile(ctx, root, "X", "phone", "x");
  const index = join(root, ".liner/designs/x/design.json");
  const raw = JSON.parse(readFileSync(index, "utf8"));
  for (const path of [".git/config", "sub/.GIT/config", "package.json", "docs/brand.md"]) {
    writeFileSync(index, JSON.stringify({ ...raw, lean: { skills: [], path } }));
    assert.equal(leanTarget(root, { lean: { skills: [], path } }), "DESIGN.md", path);
    const w = await api["lean.write"]({ cwd: root, file: "x", text: "## Colour\n- Accent #ff3300\n" });
    assert.equal(w.writes, "DESIGN.md", path);
    assert.equal(readFileSync(join(root, ".git/config"), "utf8"), config, `${path}: git's config is as it was`);
    assert.equal(readFileSync(join(root, "package.json"), "utf8"), '{"name":"x"}\n');
    assert.match(readFileSync(join(root, "DESIGN.md"), "utf8"), /Accent #ff3300/);
    // By its spelling alone, design_files doesn't hand it out either (the link is told by where it leads, above).
    if (path !== "docs/brand.md") assert.equal((await api["canvas.open"]({ cwd: root, file: "x" })).file.lean.path, undefined, `${path}: not handed out as the lean's file`);
  }
  await assert.rejects(async () => api["canvas.save"]({ cwd: root, file: "x", patch: { lean: { skills: [], path: ".git/config" } } }), /Markdown file/);
  await assert.rejects(async () => api["canvas.save"]({ cwd: root, file: "x", patch: { lean: { skills: [], path: "package.json" } } }), /Markdown file/);
  // A Markdown file of the folder is still the lean's, under .liner too.
  writeFileSync(join(root, "docs/real.md"), "## Colour\n- Ink #111111\n");
  await api["canvas.save"]({ cwd: root, file: "x", patch: { lean: { skills: [], path: "docs/real.md" } } });
  assert.equal((await api["lean.read"]({ cwd: root, file: "x" })).writes, "docs/real.md");
  mkdirSync(join(root, ".liner/designs/x"), { recursive: true });
  writeFileSync(join(root, ".liner/designs/x/DESIGN.md"), "## Colour\n- Ink #222222\n");
  assert.equal(leanTarget(root, { lean: { skills: [], path: ".liner/designs/x/DESIGN.md" } }), ".liner/designs/x/DESIGN.md");
});

/** An element's style as CSS reads it: property → value, from the attribute's decoded text, split where CSS splits it. */
function cssOf(html: string, id: string) {
  const raw = decode(attr(byId(parse(html), id)!, "style")?.value ?? "");
  const out: Record<string, string> = {};
  let [depth, q, from] = [0, "", 0];
  const push = (end: number) => {
    const d = raw.slice(from, end);
    const c = d.indexOf(":");
    if (d.trim()) out[c > 0 ? d.slice(0, c).trim() : d.trim()] = c > 0 ? d.slice(c + 1).trim() : "";
    from = end + 1;
  };
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (q) q = ch === q ? "" : q;
    else if (ch === '"' || ch === "'") q = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === ";" && !depth) push(i);
  }
  push(raw.length);
  return out;
}

test("An AI picture put into an element whose background is a data: URL replaces that background and keeps the declarations after it", () => {
  for (const style of [`style="color:red;background-image:url('data:image/svg+xml;utf8,<svg/>');padding:4px"`, `style="color:red;background:url(&quot;data:image/png;base64,AAA&quot;) center;padding:4px"`]) {
    const out = placeInto(`<div data-l="a1" ${style}>x</div>`, "a1", "../assets/p.png", "M");
    assert.deepEqual(cssOf(out, "a1"), { color: "red", padding: "4px", "background-image": "url(../assets/p.png)", "background-size": "cover", "background-position": "center" }, style);
    assert.ok(!out.includes("utf8,") && !out.includes("base64"), "nothing of the old background is left");
  }
});

test("A picture put into an element whose single-quoted style holds a double quote keeps that style, and an unquoted data-l is found", () => {
  const out = placeInto(`<div data-l="hero" style='font-family: "Fraunces", serif; padding: 24px'>x</div>`, "hero", "../assets/a.png", "M", { prompt: `Sea "at" dusk` });
  const css = cssOf(out, "hero");
  assert.equal(css["font-family"], `"Fraunces", serif`);
  assert.equal(css.padding, "24px");
  assert.equal(css["background-image"], "url(../assets/a.png)");
  assert.equal(decode(attr(byId(parse(out), "hero")!, "data-prompt")?.value ?? ""), `Sea "at" dusk`);
  const bare = placeInto(`<div data-l=hero>x</div>`, "hero", "../assets/a.png", "M");
  assert.equal(cssOf(bare, "hero")["background-image"], "url(../assets/a.png)");
  assert.equal(attr(byId(parse(bare), "hero")!, "data-by")?.value, "M");
  const img = placeInto(`<img data-l=pic src=old.png>`, "pic", "../assets/b.png", "M", { lean: false });
  assert.equal(attr(byId(parse(img), "pic")!, "src")?.value, "../assets/b.png");
  assert.equal(attr(byId(parse(img), "pic")!, "data-lean")?.value, "0");
  assert.throws(() => placeInto(`<div data-l="hero">x</div>`, "missing", "../assets/a.png", "M"), /no element missing/);
});

test("design_show with a path that is a link to a file outside the session's folder is refused and nothing is kept", () => {
  const root = mkdtempSync(join(tmpdir(), "lc-a1129-de-show-"));
  const away = mkdtempSync(join(tmpdir(), "lc-a1129-de-away-"));
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-a1129-de-show-home-")));
  store.putProject({ id: "p", name: "p", path: root, git: false, createdAt: 1 });
  store.putThread(thread("t"));
  const designs = new Designs(store);
  designs.cwdOf = () => root;
  designs.turnOf = () => 1;
  writeFileSync(join(away, "private.html"), "<!doctype html><html><body>PRIVATE</body></html>");
  mkdirSync(join(root, ".liner/designs"), { recursive: true });
  symlinkSync(join(away, "private.html"), join(root, ".liner/designs/notes.html"));
  assert.throws(() => designs.show("t", { path: ".liner/designs/notes.html" }), /leads out of this session's folder|is a link/);
  assert.ok(!existsSync(join(store.home, "designs", "t")), "no version kept");
  // A design shown from its own file, whose file is later swapped for such a link: read() gives the kept version, not the outside file.
  const one = designs.show("t", { title: "Mine", html: "<!doctype html><html><body>MINE</body></html>" });
  rmSync(join(root, one.item.path));
  symlinkSync(join(away, "private.html"), join(root, one.item.path));
  assert.match(designs.read("t", one.item.design).html, /MINE/);
  assert.doesNotMatch(designs.read("t", one.item.design).html, /PRIVATE/);
});

test("A design file whose design.json is a link is not read for a turn's note", () => {
  const root = mkdtempSync(join(tmpdir(), "lc-a1129-de-peek-"));
  const away = mkdtempSync(join(tmpdir(), "lc-a1129-de-peek-away-"));
  writeFileSync(join(away, "other.json"), JSON.stringify({ v: 1, title: "Secret", frames: [] }));
  mkdirSync(join(root, ".liner/designs/x/frames"), { recursive: true });
  symlinkSync(join(away, "other.json"), join(root, ".liner/designs/x/design.json"));
  assert.equal(canvas.peekFile(root, "x"), null);
  // Its own design.json is read as before.
  mkdirSync(join(root, ".liner/designs/y/frames"), { recursive: true });
  writeFileSync(join(root, ".liner/designs/y/design.json"), JSON.stringify({ v: 1, title: "Mine", frames: [] }));
  assert.equal(canvas.peekFile(root, "y")?.title, "Mine");
  assert.equal(canvas.peekFile(root, "none"), null);
});

test("What changed names the list a new item went into, even when the item before it has no closing tag", () => {
  const before = `<body><ul data-l="u" data-name="List"><li data-l="a" data-name="First">one</ul></body>`;
  const after = `<body><ul data-l="u" data-name="List"><li data-l="a" data-name="First">one<li data-l="b" data-name="Second">two</ul></body>`;
  assert.deepEqual(diffFrames(before, after), ["Added Second in List"]);
  // Markup-like text in a title isn't an element, and an entity in text reads as its character.
  const head = (t: string) => `<html><head><title>a <b data-l="t">x</b></title></head><body><p data-l="p">${t}</p></body></html>`;
  assert.deepEqual([...elementsOf(head("Tides &amp; times")).keys()], ["p"]);
  assert.deepEqual(diffFrames(head("Tides"), head("Tides &amp; times")), ["“Tides”: text “Tides” to “Tides & times”"]);
});

test("A copy of your own edits between turns is named as yours in the versions list, not as a bring-back", () => {
  const versions = readFileSync(new URL("../../ui/src/app/design/Versions.tsx", import.meta.url), "utf8");
  // Turns count from 1 (the polish build, 2026-12-04, FACES-09): edits made before the first turn say so, never "turn 0".
  assert.match(versions, /v\.backKind === "yours" \? \(v\.back \? `Your changes before turn \$\{v\.back\}` : "Your changes before the first turn"\)/);
  const design = readFileSync(new URL("../../contracts/src/design.ts", import.meta.url), "utf8");
  assert.match(design, /backKind\?: "turn" \| "before" \| "yours"/);
});
