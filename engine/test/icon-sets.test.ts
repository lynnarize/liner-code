import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import { checkIconSet, iconDefault, iconPath, iconPrompt, iconReply, iconSvg, type IconSet } from "../../contracts/src/icon-sets.ts";
import { iconZip } from "../../ui/src/app/design/icon-zip.ts";
import { designCtx, designDir, rpc as canvasRpc } from "../src/canvas.ts";
import { Store } from "../src/store.ts";
import { rpc } from "../src/icon-sets.ts";

const style = iconDefault;
const drawing = { id: "flag", ink: "M4 21L4 3L20 3L20 12L4 12", accent: "M4 3L20 3L20 12L4 12Z" };
const alt = { ...drawing, ink: "M4 21L4 3L20 3L4 12" };
const set: IconSet = { v: 1, title: "Coastal", style, icons: [{ id: "flag", at: 1, versions: [drawing, alt] }], anchors: [{ id: "flag", at: 0 }] };
const brief = { subjects: ["flag"], style, description: "Simple silhouette", references: [] };
const response = JSON.stringify({ icons: [drawing] });
async function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "liner-set-"));
  const cwd = join(root, "project");
  mkdirSync(cwd);
  const store = new Store(join(root, "home"));
  store.putProject({ id: "p", name: "p", path: cwd, git: false, createdAt: 1 });
  const ctx = designCtx(store);
  t.after(() => { ctx.close(); store.flush(); rmSync(root, { recursive: true, force: true }); });
  const canvas = canvasRpc(() => ctx);
  const file = (await canvas["canvas.create"]({ cwd, title: "Coastal" })).id;
  const loc = { cwd, file };
  const models: Parameters<typeof rpc>[1] = {
    providerInfo: (["claude", "codex"] as const).map((id) => ({ id, label: id, available: true, adapter: true, supports: { approvals: false, resume: false, effort: false, plan: false }, login: "", models: [{ id: "test", label: "Test", description: "" }] })),
    plain: async () => response,
    quiet: async () => response,
  };
  const api = rpc(() => ctx, models);
  return { api, models, loc, canvas, assets: join(designDir(cwd, file), "assets"), ask: { ...loc, model: "claude:test", call: "trial", brief } };
}

test("icon paths canonicalize safe geometry and reject markup, oversize, missing and invisible strokes", () => {
  assert.equal(iconPath("M4,21 V3 H20 V12 H4"), drawing.ink);
  assert.equal(iconPath("M2 2 4 4 Q7 7 10 8C9 9 9 10 11 11"), "M2 2L4 4Q7 7 10 8C9 9 9 10 11 11");
  for (const ink of ["", "M1 1", "M1 1L1 1", "M1 1L2", "M1 1L24 2", "M1 1L-2 2", "M1 1Q4 4 5 23.1", "M1 1l2 2", "M1 1L2 2ZV4", "M3 2L2 2\" onload=\"run", "M1 1" + "L3 4".repeat(96)]) {
    assert.throws(() => iconSvg({ ...drawing, ink }, style));
  }
  assert.throws(() => iconSvg({ ...drawing, accent: "M1 1L12 2" }, style));
  assert.throws(() => iconSvg(drawing, { ...style, ink: "url(a)" }));
  assert.throws(() => iconSvg(drawing, style, NaN));
  assert.throws(() => iconZip([{ ...drawing, id: "../flag" }], style));
});

test("model replies must match every requested name exactly once, in order, with distinct geometry", () => {
  assert.deepEqual(iconReply(response, ["flag"]), [drawing]);
  const other = { ...alt, id: "mast" };
  for (const icons of [[], [drawing], [other, drawing], [drawing, alt], [drawing, { ...drawing, id: "mast" }], [drawing, { ...other, onclick: "x" }]]) {
    assert.throws(() => iconReply(JSON.stringify({ icons }), ["flag", "mast"]));
  }
  assert.throws(() => iconReply(response + " ".repeat(32768), ["flag"]));
  assert.throws(() => iconPrompt({ ...brief, subjects: ["flag", "flag"] }));
  assert.throws(() => iconPrompt({ ...brief, references: Array(4).fill(other) }));
  assert.match(iconPrompt({ ...brief, references: [other], redraw: drawing }), /Previous geometry/);
  assert.throws(() => checkIconSet({ ...set, anchors: [{ id: "flag", at: 2 }] }));
});

test("existing model routes return drafts without saving and isolate quiet runs from the project", async (t) => {
  const { api, loc, models, ask } = await setup(t);
  models.plain = async (ref, o) => {
    assert.equal(ref, ask.model);
    assert.equal(o.prompt, iconPrompt(brief));
    return response;
  };
  assert.deepEqual(await api["icons.draw"](ask), [drawing]);
  let temp = "";
  models.quiet = async (thread, ref, path, prompt, _signal, as, _limit, apart) => {
    assert.equal(thread, "");
    assert.equal(as, "design-icons");
    assert.equal(apart, true);
    assert.equal(ref, "codex:test");
    assert.equal(prompt, iconPrompt(brief));
    assert.notEqual(path, loc.cwd);
    assert.deepEqual(readdirSync(path), []);
    temp = path;
    return response;
  };
  assert.deepEqual(await api["icons.draw"]({ ...ask, model: "codex:test" }), [drawing]);
  assert.ok(temp && !existsSync(temp));
  await assert.rejects(async () => api["icons.draw"]({ ...ask, model: "codex:unknown" }), /signed-in/);
  assert.deepEqual(await api["icons.list"](loc), []);
});

test("stopping a request discards a late model response and releases its call id", async (t) => {
  const { api, models, loc, ask } = await setup(t);
  models.plain = async (_, { signal }) => new Promise((resolve) => signal.addEventListener("abort", () => resolve(response)));
  const running = api["icons.draw"](ask);
  await assert.rejects(async () => api["icons.draw"](ask), /Wait/);
  await api["icons.stop"](ask);
  await assert.rejects(async () => running, /stopped/);
  models.plain = async () => response;
  assert.deepEqual(await api["icons.draw"](ask), [drawing]);
  assert.deepEqual(await api["icons.list"](loc), []);
});

test("a design stores versioned references, rejects stale saves and never follows icon links", async (t) => {
  const { api, loc, assets } = await setup(t);
  const first = await api["icons.save"]({ ...loc, set });
  assert.deepEqual(await api["icons.read"]({ ...loc, id: first.id }), first);
  const next = await api["icons.save"]({ ...loc, previous: first, set: { ...set, style: { ...style, weight: 2 } } });
  assert.deepEqual(next.set.icons, set.icons);
  assert.deepEqual(next.set.anchors, set.anchors);
  await assert.rejects(async () => api["icons.save"]({ ...loc, previous: first, set }), /changed/);
  await assert.rejects(async () => api["icons.read"]({ ...loc, id: "../bad" }));
  const id = "a".repeat(32);
  symlinkSync(join(assets, "icons-" + first.id + ".json"), join(assets, "icons-" + id + ".json"));
  await assert.rejects(async () => api["icons.read"]({ ...loc, id }), /link/);
  const list = await api["icons.list"](loc);
  assert.equal(list.find(x => x.id === first.id)?.count, 1);
  assert.ok(list.find(x => x.id === id)?.error);
});

test("preview never writes, insert and replace preserve siblings, guard the frame revision and undo exactly", async (t) => {
  const { api, canvas, loc } = await setup(t);
  const target = { ...loc, frame: "today" };
  const html = '<html><body><header data-l="slot"><svg data-l="old" width="18" height="20" class="mark" aria-label="North &amp; South"><circle r="2"/></svg><span data-l="other">Today</span></header></body></html>';
  await canvas["canvas.frame.add"]({ ...loc, frame: { name: "Today", w: 500, h: 320 }, html });
  const original = await canvas["canvas.frame.read"](target);
  const args = { ...target, drawing, style, size: 16, base: original.rev };
  for (const node of ["slot", "old"]) {
    const p = await api["icons.preview"]({ ...args, node });
    assert.equal((await canvas["canvas.frame.read"](target)).html, original.html);
    assert.match(p.html, /<span data-l="other">Today/);
    assert.match(p.html, /aria-label="North &amp; South"/);
    if (node === "old") {
      assert.equal(p.layer, "old");
      assert.doesNotMatch(p.html, /<circle|aria-hidden/);
      assert.match(p.html, /width="18" height="20" class="mark"/);
    } else assert.match(p.html, /width="16"/);
    const result = await canvas["canvas.frame.apply"]({ ...target, base: original.rev, ops: [p.op] });
    assert.equal((await canvas["canvas.frame.read"](target)).html, p.html);
    await assert.rejects(async () => api["icons.preview"](args), /changed/);
    await assert.rejects(async () => canvas["canvas.frame.apply"]({ ...target, base: original.rev, ops: [p.op] }), /changed/);
    await canvas["canvas.frame.apply"]({ ...target, base: result.rev, ops: result.undo });
    assert.equal((await canvas["canvas.frame.read"](target)).html, original.html);
  }
});

test("ZIP entries hold exactly the exported SVGs with matching CRC and central directory", () => {
  const icons = [drawing, { ...alt, id: "mast" }];
  const data = Buffer.from(iconZip(icons, style));
  let offset = 0;
  for (const d of icons) {
    assert.equal(data.readUInt32LE(offset), 0x04034b50);
    const len = data.readUInt32LE(offset + 18), start = offset + 30 + data.readUInt16LE(offset + 26);
    assert.equal(data.toString("utf8", offset + 30, start), d.id + ".svg");
    const body = data.subarray(start, start + len);
    assert.equal(body.toString(), iconSvg(d, style));
    assert.equal(crc32(body), data.readUInt32LE(offset + 14));
    offset = start + len;
  }
  assert.equal(data.readUInt32LE(offset), 0x02014b50);
  assert.equal(data.readUInt32LE(data.length - 6), offset);
  assert.equal(data.readUInt16LE(data.length - 12), 2);
});
