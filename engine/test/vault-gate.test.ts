/*
  The check in front of every call that carries a person's words (ui/src/app/key-gate.ts, engine.ts rpc): whichever box they were
  typed in, a key in them waits for the person. Run with `node --test engine/test/vault-gate.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { cleanedStore, type Gate, heldIn, letGo, NotSent, pass, typedKnown, WAYS } from "../../ui/src/app/key-gate.ts";

const key = (n: number) => `sk_live_${createHash("sha256").update(`k${n}`).digest("hex").slice(0, 24)}`;
const PASS = "hunter-known-to-vault";
const src = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");

/** A gate that answers `says` each time, and what it was asked and saved. */
function gate(...says: ("send" | "save" | "back")[]) {
  const asked: string[][] = [];
  const saved: string[] = [];
  const g: Gate = {
    spot: async (t) => (t.includes(PASS) ? [{ name: "DB_PASS", from: t.indexOf(PASS), to: t.indexOf(PASS) + PASS.length }] : []),
    choose: async (found) => (asked.push(found.map((k) => k.name)), says.shift() ?? "back"),
    save: async (v, k) => (saved.push(v), k.name),
  };
  return { g, asked, saved };
}

test("words with no key go as they are, with nobody asked", async () => {
  const { g, asked } = gate();
  const p = { id: "t", text: "run the tests" };
  assert.equal(await pass("thread.send", p, g), p);
  assert.deepEqual(asked, []);
});

test("a key in a message, an answer, a reason, a plan's changes or a post on the board is asked about before it goes", async () => {
  const k = key(1);
  const calls: [Parameters<typeof pass>[0], Record<string, unknown>][] = [
    ["thread.send", { id: "t", text: `use ${k}` }],
    ["thread.steerAgent", { id: "t", item: "i", text: k }],
    ["swarm.post", { threadId: "t", text: k }],
    ["approval.answer", { threadId: "t", itemId: "i", allow: false, reason: `no, use ${k}` }],
    ["proposal.answer", { threadId: "t", itemId: "i", approve: false, note: k }],
    ["question.answer", { threadId: "t", itemId: "i", answers: { "Which key?": k, "And then?": "stop" } }],
    ["compare.start", { projectId: "p", text: k, models: [] }],
    ["library.change", { id: "l", text: k }],
  ];
  for (const [method, params] of calls) {
    const back = gate("back");
    await assert.rejects(pass(method, params as never, back.g), NotSent, method);
    const save = gate("save");
    const sent = JSON.stringify(await pass(method, params as never, save.g));
    assert.ok(!sent.includes(k) && sent.includes("$STRIPE_LIVE_KEY"), method);
    assert.deepEqual(save.saved, [k]);
  }
});

test("Send anyway lets go of the keys it showed and no others: a password Vault keeps in the same words is still asked about", async () => {
  const k = key(2);
  letGo([k]);
  const { g, asked } = gate("send");
  const p = { id: "t", text: `${k} and ${PASS}` };
  assert.deepEqual(await pass("thread.send", p, g), p);
  assert.deepEqual(asked, [["DB_PASS"]]);
  assert.deepEqual(await pass("thread.send", p, gate().g), p, "both were let go now, for the calls that carry the same words");
  assert.equal(heldIn(p.text, [], Date.now() + 10 * 60_000).length, 1, "not for good");
});

test("answers saved as they are picked are saved without a key in them", async () => {
  const k = key(3);
  const p = await pass("question.partial", { threadId: "t", itemId: "i", answers: { q: `it is ${k}` } }, gate().g);
  assert.deepEqual(p.answers, { q: "it is [key taken out]" });
});

test("every call that can carry a person's words to an agent goes through the check, whichever file makes it", () => {
  const engine = src("engine.ts");
  assert.match(engine, /export const rpc = [^\n]*guard && carriesWords\(method\) \? guard\(method, params\)/);
  assert.match(engine, /Object\.hasOwn\(WAYS, method\)/);
  assert.match(src("VaultGate.tsx"), /guardCalls\(/);
  assert.match(src("VaultCatch.tsx"), /import "\.\/VaultGate";/, "set up as the message box loads");
  for (const m of ["thread.send", "thread.steerAgent", "question.answer", "approval.answer", "proposal.answer", "compare.start", "swarm.post", "library.change"] as const) assert.ok(WAYS[m], m);
  // No file calls the engine for these any other way.
  const files = readdirSync(new URL("../../ui/src/app", import.meta.url), { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));
  for (const f of files) assert.doesNotMatch(src(f), /rpcMac\("(?:thread\.send|question\.answer|approval\.answer)"/, f);
});

test("a message edited and sent again is asked about before the turns after it are taken back", () => {
  const t = src("Timeline.tsx");
  const go = t.slice(t.indexOf("const go = async (revertFiles"), t.indexOf("const rewindOnly"));
  assert.ok(go.indexOf("wordsMayGo(threadId, text)") >= 0 && go.indexOf("wordsMayGo(threadId, text)") < go.indexOf('rpc("thread.rewind"'));
});

test("a value of Vault's found in words after their draft was saved is taken out of what was saved", () => {
  const saved = JSON.stringify({ home: { text: `my "pw" is a"b\\c-known` } });
  assert.equal(JSON.parse(cleanedStore(saved, `a"b\\c-known`)).home.text, 'my "pw" is [key taken out]');
  assert.equal(cleanedStore(saved, "nothing here"), saved);
  assert.ok(typedKnown instanceof Set);
  assert.match(src("vault-spot.ts"), /typedKnown\.add\(value\);\n\s*forget\(value\);/);
});
