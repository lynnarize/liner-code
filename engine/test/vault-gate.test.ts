/*
  The check in front of every call that carries a person's words (ui/src/app/key-gate.ts, engine.ts rpc): whichever box they were
  typed in, a key in them waits for the person. Run with `node --test engine/test/vault-gate.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import type { RpcMethod } from "../../contracts/src/index.ts";
import { type At, cleanedStore, type Gate, heldIn, letGo, NotSent, pass, typedKnown, WAYS } from "../../ui/src/app/key-gate.ts";
import { catchWords } from "../../ui/src/app/vault-catch.ts";

const key = (n: number) => `sk_live_${createHash("sha256").update(`k${n}`).digest("hex").slice(0, 24)}`;
const PASS = "hunter-known-to-vault";
const src = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");

/** A gate that answers `says` each time, and what it was asked and saved. */
function gate(...says: ("send" | "save" | "back")[]) {
  const asked: string[][] = [];
  const saved: string[] = [];
  const at: At[] = [];
  const g: Gate = {
    spot: async (t) => (t.includes(PASS) ? [{ name: "DB_PASS", from: t.indexOf(PASS), to: t.indexOf(PASS) + PASS.length }] : []),
    choose: async (found, a) => (asked.push(found.map((k) => k.name)), at.push(a), says.shift() ?? "back"),
    save: async (v, k) => (saved.push(v), k.name),
  };
  return { g, asked, saved, at };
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

test("a key in a bot's job or routine, a project's rules or memory, a worker's brief or a picture's words is asked about as well, and goes by its name for whose words they are", async () => {
  const k = key(11);
  const calls: [RpcMethod, Record<string, unknown>, At][] = [
    ["bots.create", { name: "Mira", job: `Look up orders with ${k}` }, { goes: "kept" }],
    ["bots.update", { id: "b", job: k }, { botId: "b", goes: "kept" }],
    ["bots.addRoutine", { botId: "b", title: "Orders", what: k }, { botId: "b", goes: "kept" }],
    ["bots.updateRoutine", { id: "r", title: k }, { routineId: "r", goes: "kept" }],
    ["agents.save", { agents: [{ id: "a", soul: "calm" }, { id: "b", prompt: k }] }, { goes: "kept" }],
    ["memory.add", { projectId: "p", fact: k }, { projectId: "p", goes: "kept" }],
    ["memory.file.write", { projectId: "p", text: k }, { projectId: "p", goes: "kept" }],
    ["project.rules.save", { id: "p", text: k }, { projectId: "p", goes: "kept" }],
    ["security.model.write", { projectId: "p", text: k }, { projectId: "p", goes: "kept" }],
    ["security.finding.dismiss", { id: "f", reason: "accepted-risk", note: k }, { goes: "kept" }],
    ["security.finding.note", { id: "f", text: k }, { goes: "kept" }],
    ["lean.write", { cwd: "/x", text: k }, { goes: "kept" }],
    ["vault.add", { name: "X", value: "v", note: k }, { goes: "kept" }],
    ["vault.update", { id: "s", note: k }, { goes: "kept" }],
    ["telegram.update", { botId: "b", more: ["prices", k] }, { botId: "b", goes: "kept" }],
    ["offer.answer", { threadId: "t", itemId: "i", act: "create", custom: k }, { threadId: "t" }],
    ["swarm.addWorker", { threadId: "t", name: "w", brief: k }, { threadId: "t" }],
    ["environments.start", { computerId: "c", projectId: "p", text: k }, { projectId: "p", goes: "remote" }],
  ];
  for (const [method, params, at] of calls) {
    const back = gate("back");
    await assert.rejects(pass(method, params as never, back.g), NotSent, method);
    const save = gate("save");
    const sent = await pass(method, params as never, save.g);
    assert.ok(!JSON.stringify(sent).includes(k) && JSON.stringify(sent).includes("$STRIPE_LIVE_KEY"), method);
    assert.deepEqual([save.saved, save.at], [[k], [at]], method);
    // The rest as it came, and a list still a list.
    for (const f of Object.keys(params)) assert.equal(Array.isArray((sent as Record<string, unknown>)[f]), Array.isArray(params[f]), `${method} ${f}`);
  }
  await assert.rejects(pass("bots.update", { id: "b", job: k }, gate("back").g), /^Error: Not saved\. The key is still in your words\.$/);
});

test("a key in words that go to a customer, to a commit or a pull request, or to a model that draws is asked about, with no name offered in its place", async () => {
  const k = key(12);
  const calls: [RpcMethod, Record<string, unknown>, At["goes"]][] = [
    ["telegram.answer", { botId: "b", ask: "a", v: 1, do: "send", text: k }, "people"],
    ["telegram.learn", { botId: "b", ask: "a", do: "add", q: "Where?", a: k }, "people"],
    ["telegram.update", { botId: "b", welcome: k }, "people"],
    ["git.commit", { threadId: "t", message: k }, "people"],
    ["pr.create", { threadId: "t", title: "Fix", body: k, draft: false }, "people"],
    ["worklists.comment", { projectId: "p", kind: "pr", key: "#1", body: k }, "people"],
    ["worklists.review", { projectId: "p", number: 1, event: "comment", body: k }, "people"],
    ["telegram.try", { botId: "b", text: k }, "model"],
    ["pictures.make", { threadId: "t", prompt: k }, "model"],
    ["pictures.change", { threadId: "t", words: k }, "model"],
    ["wallpaper.draw", { prompt: k }, "model"],
    ["icons.draw", { brief: { subjects: ["home", k], description: "" } }, "model"],
    ["icons.draw", { brief: { subjects: [], description: k } }, "model"],
  ];
  for (const [method, params, goes] of calls) {
    const back = gate("back");
    await assert.rejects(pass(method, params as never, back.g), NotSent, method);
    assert.deepEqual(back.at.map((a) => a.goes), [goes], method);
  }
  const [shaped, known] = [heldIn(k, []), heldIn(PASS, [{ name: "DB_PASS", from: 0, to: PASS.length }])];
  for (const found of [shaped, known]) for (const where of ["people", "model"] as const) {
    const w = catchWords(found, { who: "Mira", vault: true, where });
    assert.equal(w.save, undefined);
    assert.doesNotMatch(w.line, /Vault|by name|chat history/);
  }
  // A bot made on another computer: neither a new key nor one this computer's Vault keeps is there by its name.
  for (const found of [shaped, known]) {
    const away = catchWords(found, { who: "your agents", vault: false, where: "kept" });
    assert.deepEqual([away.save, away.line], [undefined, "This is saved as you write it and goes to the model each time. Nothing is saved until you choose."]);
  }
  const w = catchWords(shaped, { who: "Mira", vault: true, where: "kept" });
  assert.deepEqual([w.line, w.save, w.anyway], ["This is saved as you write it and goes to the model each time. Put it in your Vault instead: Mira can ask for it by name. Nothing is saved until you choose.", "Save as STRIPE_LIVE_KEY", "Save it anyway"]);
});

test("a key that stands in two fields of one call is asked about once and goes by its name in both, what a design's chat shows of a message included", async () => {
  const k = key(13);
  const one = gate("save");
  assert.deepEqual(await pass("thread.send", { id: "t", text: `Selected: Hero\n${k}`, shown: { text: k, chips: [] } }, one.g), { id: "t", text: "Selected: Hero\n$STRIPE_LIVE_KEY", shown: { text: "$STRIPE_LIVE_KEY", chips: [] } });
  assert.deepEqual([one.asked.length, one.saved], [1, [k]]);
  const two = gate("save");
  assert.deepEqual(await pass("bots.addRoutine", { botId: "b", title: k, what: `use ${k}` } as never, two.g), { botId: "b", title: "$STRIPE_LIVE_KEY", what: "use $STRIPE_LIVE_KEY" });
  assert.equal(two.asked.length, 1);
});

/** Calls with a field of free words that needn't be checked, or one such field of a call, each with why. */
const UNCHECKED: Record<string, string> = {
  "worklists.moveChecks": "Which of the project's own checks move, by their ids in its workflow files.",
  "thread.send shown.reports.0.text": "What an agent reported, not the person's words.",
  "canvas.selection": "Where the mouse is on a design, with what was drawn there.",
  "memory.forget": "Names the line to take out.",
  "move.adopt": "A bot moved here from another computer, as it was there.",
  "move.take": "What goes beside such a bot, from one engine to the other and never from the window (server.ts): its Telegram settings, checked as they were written there.",
  "trip.put": "The engine's own call to a server of the person's, never the window's: a session's chat, whose words were checked as they were written.",
  "trip.go": "The same call as trip.put, with what was said since.",
  "thread.queue": "Messages that were checked as they were sent; one edited there passes the message box's own catch first.",
  "precheck.draft": "Read by rules on this computer alone, and nothing of it is kept.",
  "precheck.send": "The message box asks its catch before it.",
  "swarm.wake": "The window sends no words with it.",
  "swarm.swapModel": "The window sends no words with it.",
  "bots.endWait": "The window sends no words with it.",
  "bots.update quick.0": "Short words for a button: a press sends them as a message, which is checked.",
  "bots.saveSkill": "The engine refuses a key in a skill.",
  "bots.answerSkill": "The engine refuses a key in a skill.",
  "bots.lookUp": "A search on this computer.",
  "bots.importMemory": "Read here and kept nowhere: the engine leaves out every line with a key in it, and says how many.",
  "apps.look": "A search for an app by its name.",
  "vault.spot": "Vault's own look.",
  "git.stash": "Stays in this repository, and no agent is told.",
  "security.bringin.sarif": "A report another tool wrote, read from a file.",
  "canvas.frame.apply": "Words drawn on a design, in a file of the project's.",
  "botGroups.create": "Group chats are switched off.",
  "botGroups.say": "Group chats are switched off.",
  "routine.save": "The old Routines are switched off.",
  "settings.save": "Settings; the one text in them, how commits are worded, is short and sits beside the key fields that go to the keychain.",
};
const WORDS = /^(?:text|body|brief|prompt|job|what|words|custom|message|fact|note|reason|welcome|more|quick|soul|description|subjects|commitInstructions)$/;

test("every call with a box of free words is checked for keys, or is on the list of those that needn't be, with why", { timeout: 120_000 }, () => {
  const dir = join(import.meta.dirname, "../../contracts/src/");
  const program = ts.createProgram(readdirSync(dir).filter((f) => f.endsWith(".ts")).map((f) => dir + f), { noEmit: true, strict: true, skipLibCheck: true, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, allowImportingTsExtensions: true });
  const types = program.getTypeChecker();
  const file = program.getSourceFile(`${dir}index.ts`)!;
  const all = types.getDeclaredTypeOfSymbol(types.getExportsOfModule(types.getSymbolAtLocation(file)!).find((s) => s.name === "Rpc")!);
  /** A param of this type with `mark` in each field of free words, and where those are. */
  const fill = (type: ts.Type, name: string, at: string, deep: number, marks: string[]): unknown => {
    const plain = types.getNonNullableType(type);
    const each = plain.isUnion() ? plain.types : [plain];
    if (each.some((x) => x.flags & ts.TypeFlags.String)) return WORDS.test(name) ? (marks.push(at), `mark ${at}`) : "";
    if (deep > 5) return undefined;
    const many = each.find((x) => types.isArrayType(x));
    if (many) return [fill(types.getTypeArguments(many as ts.TypeReference)[0], name, `${at}.0`, deep + 1, marks)];
    const map = each.filter((x) => x.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection));
    return map.length ? Object.fromEntries(map.flatMap((x) => types.getPropertiesOfType(x)).map((s) => [s.name, fill(types.getTypeOfSymbolAtLocation(s, file), s.name, at ? `${at}.${s.name}` : s.name, deep + 1, marks)])) : undefined;
  };
  const missing: string[] = [];
  const listed = new Set(Object.keys(UNCHECKED));
  let calls = 0;
  for (const m of types.getPropertiesOfType(all)) {
    calls++;
    const marks: string[] = [];
    const params = fill(types.getTypeArguments(types.getTypeOfSymbolAtLocation(m, file) as ts.TypeReference)[0], "", "", 0, marks);
    const read = (WAYS[m.name as RpcMethod]?.read(params as Record<string, unknown>) ?? []).map((t) => t.text);
    const left = marks.filter((at) => !read.includes(`mark ${at}`) && !listed.delete(`${m.name} ${at}`));
    if (left.length && !listed.delete(m.name)) missing.push(`${m.name}: ${left.join(", ")}`);
  }
  assert.ok(calls > 400, "the calls were read");
  assert.deepEqual(missing, []);
  assert.deepEqual([...listed], [], "no call on the list that needn't be there any more");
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
  // A call with no words goes at once: the key it keeps for you is one, and the check waits for that very answer.
  assert.deepEqual(WAYS["vault.add"]!.read({ name: "X", value: key(14), free: true }), []);
  const gateCode = src("VaultGate.tsx");
  assert.ok(gateCode.indexOf("!WAYS[method]?.read(") > 0 && gateCode.indexOf("!WAYS[method]?.read(") < gateCode.indexOf("line.then("));
  // No file calls the engine for these any other way.
  const files = readdirSync(new URL("../../ui/src/app", import.meta.url), { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));
  for (const f of files) assert.doesNotMatch(src(f), /rpcMac\("(?:thread\.send|question\.answer|approval\.answer)"/, f);
});

test("the button that puts a key in Vault is ink, over the message box and in the question before any other box: red is Send's", () => {
  const css = src("vault.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(css, /\.lc-vcatch,\s*\.lc-vgate \{\s*--lc-act: var\(--l-ink\);\s*--lc-act-ink: var\(--lc-paper\);\s*\}/);
  assert.match(src("VaultCatch.tsx"), /className="lc-vcatch"/);
  assert.match(src("VaultGate.tsx"), /className="lc-vgate"/);
  for (const f of ["VaultCatch.tsx", "VaultGate.tsx"]) {
    assert.doesNotMatch(src(f), /data-kind="accent"/, f);
    assert.match(src(f), /data-kind="ink"[^\n]*>\s*\{words\.save\}/, f);
  }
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
