/*
  The languages speech is written down in (engine/src/voice.ts): downloaded once, kept only when they are what this version knows, and
  read by the window with the app's token. A stand-in server gives the files. Run with `node --test engine/test/voice.test.ts`.
*/
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, request, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { tmpdir } from "./temp.ts";
import { packOf, VOICE_EAR, VOICE_FROM, VOICE_PACKS, voiceFile, voiceLeft, type VoicePack } from "../../contracts/src/index.ts";
import { startServer } from "../src/server.ts";
import { Store } from "../src/store.ts";
import { Voice } from "../src/voice.ts";

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const EAR = Buffer.alloc(3_000, 7);
const ONE = Buffer.alloc(200_000, 1);
const TWO = Buffer.alloc(150_000, 2);
const ear = { id: VOICE_EAR.id, bytes: EAR.length, sha256: sha(EAR) };
const packs: VoicePack[] = [
  { id: "one", bytes: ONE.length, sha256: sha(ONE), speaks: [["aa", "Aa"]] },
  { id: "two", bytes: TWO.length, sha256: sha(TWO), speaks: [["bb", "Bb"]] },
];

/** The place packs come from. `say` answers a file its own way instead. */
async function place(t: TestContext, say: Record<string, (res: ServerResponse) => void> = {}) {
  const asked: string[] = [];
  const files: Record<string, Buffer> = { [voiceFile(ear.id)]: EAR, [voiceFile("one")]: ONE, [voiceFile("two")]: TWO };
  const server = createServer((req, res) => {
    const name = req.url!.slice(1);
    asked.push(name);
    if (say[name]) return say[name](res);
    res.end(files[name]);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => (server.closeAllConnections(), server.close()));
  return { from: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, asked };
}
const home = () => mkdtempSync(join(tmpdir(), "lc-voice-"));
const over = async (v: Voice) => {
  for (let i = 0; i < 400 && v.state().getting; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(v.state().getting, undefined, "the download ended");
  return v.state();
};
const kept = (dir: string) => (existsSync(join(dir, "voice")) ? readdirSync(join(dir, "voice")).sort() : []);

test("A language is downloaded once and kept whole, with what every language needs coming only with the first", async (t) => {
  const { from, asked } = await place(t);
  const dir = home();
  const v = new Voice(dir, { from, packs, ear });
  assert.deepEqual(v.state(), { have: [] });
  const begun = await v.get("one");
  assert.equal(begun.getting?.total, EAR.length + ONE.length);
  assert.deepEqual(await over(v), { have: ["one"] });
  assert.deepEqual(readFileSync(v.path(voiceFile("one"))!), ONE);
  await v.get("two");
  assert.deepEqual((await over(v)).have, ["one", "two"]);
  await v.get("one");
  assert.deepEqual(asked, [voiceFile(ear.id), voiceFile("one"), voiceFile("two")], "each file was asked for once");
  assert.deepEqual(new Voice(dir, { from, packs, ear }).state().have, ["one", "two"], "and is still here the next time the app starts");
});

test("A file that isn't the one this version knows is never kept, whether it differs, is longer or is cut short", async (t) => {
  const wrong: Record<string, Buffer> = { "other bytes": Buffer.alloc(ONE.length, 9), longer: Buffer.concat([ONE, Buffer.alloc(10)]), shorter: ONE.subarray(0, 50) };
  for (const [name, body] of Object.entries(wrong)) {
    const { from } = await place(t, { [voiceFile("one")]: (res) => res.end(body) });
    const dir = home();
    const v = new Voice(dir, { from, packs, ear });
    await v.get("one");
    const s = await over(v);
    assert.deepEqual(s.have, [], name);
    assert.match(s.failed!.why, /isn't the file Liner Code expects/, name);
    assert.deepEqual(kept(dir), [voiceFile(ear.id)], `${name}: nothing of it is left`);
    assert.equal(v.path(voiceFile("one")), undefined, name);
  }
});

test("A download that fails or goes quiet says so, and can be asked for again", async (t) => {
  let bad = true;
  const { from } = await place(t, { [voiceFile("one")]: (res) => (bad ? res.writeHead(500).end() : res.end(ONE)), [voiceFile("two")]: (res) => void res.write(TWO.subarray(0, 100)) });
  const v = new Voice(home(), { from, packs, ear, stall: 150 });
  await v.get("one");
  assert.match((await over(v)).failed!.why, /Check your connection/);
  bad = false;
  await v.get("one");
  assert.deepEqual(await over(v), { have: ["one"] });
  await v.get("two");
  assert.equal((await over(v)).failed!.pack, "two", "one that sends nothing more is given up on");
});

test("Cancel stops a download and leaves nothing of it, and asking for another language stops the first", async (t) => {
  const { from } = await place(t, { [voiceFile("one")]: (res) => void res.write(ONE.subarray(0, 1000)) });
  const dir = home();
  const v = new Voice(dir, { from, packs, ear });
  await v.get("one");
  assert.deepEqual(await v.cancel(), { have: [] });
  assert.ok(!kept(dir).some((f) => f.includes("one")));
  await v.get("one");
  assert.equal((await v.get("two")).getting?.pack, "two");
  assert.deepEqual(await over(v), { have: ["two"] });
});

test("A removed language is gone from the disk, and one Liner Code doesn't know is refused", async (t) => {
  const { from } = await place(t);
  const dir = home();
  const v = new Voice(dir, { from, packs, ear });
  await v.get("one");
  await over(v);
  assert.deepEqual((await v.remove("one")).have, []);
  assert.deepEqual(kept(dir), [voiceFile(ear.id)]);
  await assert.rejects(v.get("../../state"), /doesn't know that language/);
});

test("The window reads a language with the app's token, and nothing else can be read that way", async (t) => {
  const { from } = await place(t);
  const dir = home();
  const v = new Voice(dir, { from, packs, ear });
  await v.get("one");
  await over(v);
  writeFileSync(join(dir, "voice", "secret.gz"), "no");
  const server = await startServer({ store: new Store(home()), api: { call: async () => null, ready: Promise.resolve() }, snapshot: async () => ({}) as never, token: "t", port: 0, voice: (file) => v.path(file) });
  t.after(() => server.close());
  const ask = (path: string, token?: string, method = "GET") =>
    new Promise<{ status: number; body: Buffer }>((done, fail) => {
      const req = request({ host: "127.0.0.1", port: server.port, path, method, headers: token ? { "x-liner-token": token } : {} }, (res) => {
        const parts: Buffer[] = [];
        res.on("data", (c: Buffer) => parts.push(c)).on("end", () => done({ status: res.statusCode!, body: Buffer.concat(parts) }));
      });
      req.on("error", fail).end();
    });
  assert.equal((await ask(`/voice/${voiceFile("one")}`)).status, 401);
  assert.equal((await ask(`/voice/${voiceFile("one")}`, "wrong")).status, 401);
  assert.equal((await ask(`/voice/${voiceFile("one")}`, "t", "POST")).status, 405);
  const ok = await ask(`/voice/${voiceFile("one")}`, "t");
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body, ONE);
  for (const path of [voiceFile("two"), "secret.gz", "..%2Fstate.json", "nothing"]) assert.equal((await ask(`/voice/${path}`, "t")).status, 404, path);
});

test("Every language is in one pack, each from one fixed commit with its size and SHA-256, and a first download counts what they all need", () => {
  assert.match(VOICE_FROM, /^https:\/\/raw\.githubusercontent\.com\/dkaraush\/tinyasr\/[0-9a-f]{40}\/models$/);
  const codes = VOICE_PACKS.flatMap((p) => p.speaks.map(([c]) => c));
  assert.equal(new Set(codes).size, codes.length);
  for (const p of [...VOICE_PACKS, VOICE_EAR]) assert.ok(/^[0-9a-f]{64}$/.test(p.sha256) && p.bytes > 1e6, p.id);
  const id = packOf("id")!;
  assert.equal(voiceLeft("id", []), id.bytes + VOICE_EAR.bytes);
  assert.equal(voiceLeft("id", ["fr-de"]), id.bytes);
  assert.equal(voiceLeft("ms", [id.id]), 0, "Malay comes with Indonesian");
});
