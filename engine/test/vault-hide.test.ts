/*
  Known values out of what Liner Code shows and saves (engine/src/vault-hide.ts, store.ts): as they are, encoded, and in pieces.
  Run with `node --test engine/test/vault-hide.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { emptyUsage, type Item, type Thread } from "../../contracts/src/index.ts";
import { Store } from "../src/store.ts";
import { formsOf, Hider, UNCHECKED } from "../src/vault-hide.ts";
import { createHash, randomBytes } from "node:crypto";
import { addBotLine, botDir } from "../src/bot-memory.ts";
import { putAnswer } from "../src/telegram/knowledge.ts";
import { Vault } from "../src/vault.ts";
import { boot, fake, makeBot, until } from "./bots-stand-in.ts";

const VALUE = "p4ss/w+rd:9Zq=kLm%2";
const hider = (...known: [string, string][]) => {
  const h = new Hider();
  h.set(known.map(([name, value]) => ({ name, value })));
  return h;
};

test("a value is replaced by its name as it is, in an address, in JSON and in base64 wherever it starts", () => {
  const h = hider(["DB_PASS", VALUE], ["QUOTED", 'has "quotes" and \\ in it']);
  assert.equal(h.text(`got ${VALUE}!`), "got •••• DB_PASS!");
  assert.ok(!h.text(encodeURIComponent(VALUE)).includes("p4ss"));
  assert.ok(!h.text(encodeURIComponent(VALUE).toLowerCase().replace("9zq", "9Zq").replace("klm", "kLm")).includes("p4ss"));
  assert.equal(h.text(JSON.stringify({ a: 'has "quotes" and \\ in it' })), '{"a":"•••• QUOTED"}');
  for (const before of ["", "a", "ab", "user:", "Basic x:"])
    for (const after of ["", "z", "zz"]) {
      const s = Buffer.from(before + VALUE + after).toString("base64");
      const seen = h.text(s);
      assert.ok(seen.includes("•••• DB_PASS"), `${before}|${after}`);
      // What is left around the name says nothing of the value but the few letters it shares with its neighbours.
      assert.ok(seen.replace("•••• DB_PASS", "").length <= Buffer.from(before + after).toString("base64").length + 8);
    }
});

/** Letters as mixed as a real key's, the same each run. */
const made = (n: number, seed = "x") => {
  let out = "";
  for (let i = 0; out.length < n; i++) out += createHash("sha512").update(`${seed}${i}`).digest("base64");
  return out.slice(0, n);
};

test("values as long as one may be, in any script, and two hundred of them, are hidden like short ones and never quoted by an error", () => {
  const long = made(32 * 1024);
  const kana = Array.from({ length: 10_900 }, (_, i) => String.fromCharCode(0x3041 + ((i * 37) % 80))).join("");
  const many = Array.from({ length: 200 }, (_, i): [string, string] => [`S${i}`, made(32 * 1024, `s${i}:`)]);
  for (const set of [[["LONG", long]], [["KANA", kana]], many] as [string, string][][]) {
    const h = hider(...set);
    const [name, value] = set.at(-1)!;
    assert.equal(h.text(`got ${value} there`), `got •••• ${name} there`);
    assert.equal(h.text("an ordinary text with nothing in it"), "an ordinary text with nothing in it");
    const half = value.length >> 1;
    const p = h.piece("", `a ${value.slice(0, half)}`);
    assert.equal(p.out, "a ");
    assert.equal(h.piece(p.held, `${value.slice(half)} ·`).out, `•••• ${name} ·`);
    assert.ok(Hider.ready(set.map(([n, v]) => ({ name: n, value: v }))));
  }
});

test("a text that can't be checked is given back as one fixed line, by every way in", () => {
  const h = hider(["DB_PASS", VALUE]);
  // Whatever goes wrong inside.
  (h as unknown as { index: { scan(): never } }).index.scan = () => { throw new Error(`Invalid pattern: ${VALUE}`); };
  assert.equal(h.text(`x ${VALUE}`), UNCHECKED);
  assert.deepEqual(h.deep({ kind: "text", text: `x ${VALUE}` }), { kind: "text", text: UNCHECKED });
  assert.deepEqual(h.piece("", `x ${VALUE}`), { out: UNCHECKED, held: "" });
  assert.deepEqual(h.spots(`x ${VALUE}`), [{ name: "", from: 0, to: VALUE.length + 2 }]);
  // A text made to be slow to look through, and one nested past any real record.
  const slow = hider(["DASHES", `${"-".repeat(15_000)}y${"-".repeat(1_000)}x${"-".repeat(14_000)}`]);
  const from = performance.now();
  slow.text(`${"-".repeat(400_000)}`);
  assert.ok(performance.now() - from < 2000);
  let deep: unknown = VALUE;
  for (let i = 0; i < 5000; i++) deep = [deep];
  assert.ok(!JSON.stringify(hider(["DB_PASS", VALUE]).deep(deep)).includes(VALUE));
});

test("base64 broken over lines, strict and loose percent-encoding, JSON's other escapes, HTML, a shell's quotes and hex are all known", () => {
  const v = "kX9!q(Lm)2*Zr7/w+B4=tN'8 é";
  const h = hider(["K", v]);
  const strict = [...Buffer.from(v)].map((b) => (/[A-Za-z0-9._~-]/.test(String.fromCharCode(b)) ? String.fromCharCode(b) : `%${b.toString(16).toUpperCase().padStart(2, "0")}`)).join("");
  for (const [how, s] of Object.entries({
    strict, small: strict.replace(/%[0-9A-F]{2}/g, (x) => x.toLowerCase()), slash: strict.replaceAll("%2F", "/"), form: new URLSearchParams({ a: v }).toString().slice(2), component: encodeURIComponent(v),
    json: JSON.stringify(v).slice(1, -1).replaceAll("/", "\\/"), ascii: JSON.stringify(v).slice(1, -1).replace("é", "\\u00e9"), html: v.replaceAll("'", "&#39;"), shell: v.replaceAll("'", `'\\''`), double: v.replaceAll("'", `'"'"'`), hex: Buffer.from(v).toString("hex"),
  }))
    assert.equal(h.text(`<${s}>`), "<•••• K>", how);
  const long = `sk-proj-${made(120).replace(/[+/=]/g, "x")}`;
  const l = hider(["LONG", long]);
  for (const before of ["", "u:", "user:"])
    for (const n of [64, 76])
      for (const end of ["\n", "\r\n", "\\n", "\n    "]) {
        const wrapped = Buffer.from(before + long).toString("base64").replace(new RegExp(`(.{${n}})`, "g"), `$1${end}`);
        const left = l.text(wrapped).replaceAll("•••• LONG", "").replace(/\\n|\s/g, "");
        assert.ok(left.length <= 12 + before.length * 2, `${n} ${JSON.stringify(end)} after ${before}: ${left}`);
        let held = "";
        let out = "";
        for (const c of wrapped) ({ out: out, held } = ((p) => ({ out: out + p.out, held: p.held }))(l.piece(held, c)));
        assert.equal(out + l.text(held), l.text(wrapped), "and the same in pieces");
      }
  assert.equal(hider(["PAD", " zq81-with-spaces "]).text("got zq81-with-spaces."), "got •••• PAD.");
});

test("in base64 a value of seven characters or more is known wherever it starts, and one of six only at the start", () => {
  for (const before of ["", "x", "xy"]) assert.ok(hider(["SEVEN", "ab12cde"]).text(Buffer.from(`${before}ab12cde!`).toString("base64")).includes("SEVEN"), before);
  assert.ok(hider(["SIX", "ab12cd"]).text(Buffer.from("ab12cd!").toString("base64")).includes("SIX"));
});

test("a value cut off at the end of a text or at a cut mark is hidden as far as it goes, and words that only begin like one stay", () => {
  const h = hider(["TOKEN", "zq81-value-9f3b7c2d"], ["DB_URL", "postgres://app:zq81@host/x"]);
  assert.equal(h.text("Run curl -H zq81-value-9f3…"), "Run curl -H •••• TOKEN…");
  assert.equal(h.text("out: zq81-value-9f"), "out: •••• TOKEN");
  assert.equal(h.text("uses postgres"), "uses postgres");
  assert.equal(h.text("uses postgres…"), "uses postgres…");
});

test("of a value with several parts, only the runs that look like key matter are hidden by themselves", () => {
  const inside = made(64).replace(/[+/=]/g, "x");
  const file = JSON.stringify({ type: "service_account", project_id: "tide-table", private_key: `-----BEGIN PRIVATE KEY-----\n${inside}\n-----END PRIVATE KEY-----\n`, token_uri: "https://oauth2.googleapis.com/token", note: "the quick brown fox runs again" }, null, 2);
  const h = hider(["GCP", file]);
  const docs = 'use "type": "service_account", "token_uri": "https://oauth2.googleapis.com/token", "note": "the quick brown fox runs again"';
  assert.equal(h.text(docs), docs);
  assert.equal(h.text(`3: ${inside}`), "3: •••• GCP");
  assert.ok(formsOf(file).length < 60);
});

test("a value shorter than six characters is left as it is, and one of six is hidden", () => {
  const h = hider(["PORT", "3000"], ["PIN", "123987"]);
  assert.equal(h.text("on 3000 with 123987"), "on 3000 with •••• PIN");
});

test("a private key is hidden whole and line by line, but not its first and last lines, which are the same in every key", () => {
  const key = ["-----BEGIN PRIVATE KEY-----", "MIIEvQIBADANBgkqhkiG9w0BAQEFAASC", "Zx81kd02mfQw7pLr5tYvB3nH6jUoEaXs", "-----END PRIVATE KEY-----"].join("\n");
  const h = hider(["DEPLOY_KEY", key]);
  assert.equal(h.text(`x\n${key}\ny`), "x\n•••• DEPLOY_KEY\ny");
  const numbered = h.text(key.split("\n").map((l, i) => `${i + 1}  ${l}`).join("\n"));
  assert.ok(!numbered.includes("Zx81kd02") && numbered.includes("BEGIN PRIVATE KEY"));
});

test("a value is caught in pieces cut at every place, with nothing of it let out and nothing else lost", () => {
  const h = hider(["DB_PASS", VALUE], ["LONGER", `${VALUE}-and-more`]);
  const text = `before p4ss ${VALUE} between ${VALUE}-and-more, p4ss/w at the end p4s`;
  const want = h.text(text);
  for (let size = 1; size < text.length; size++) {
    let held = "";
    let out = "";
    for (let i = 0; i < text.length; i += size) {
      const p = h.piece(held, text.slice(i, i + size));
      out += p.out;
      held = p.held;
      assert.ok(!out.includes("p4ss/w+rd:9"), `let out in pieces of ${size}`);
    }
    assert.equal(out + h.text(held), want, `in pieces of ${size}`);
  }
});

test("the parts of a chat's record that only label it are never changed, so a value that equals one breaks nothing", () => {
  const h = hider(["MODE", "running"], ["KIND", "approval"]);
  const it = { kind: "approval", state: "asking", status: "running", title: "Is it running?", answers: { "Is it running?": "running" } };
  assert.deepEqual(h.deep(it), { kind: "approval", state: "asking", status: "running", title: "Is it •••• MODE?", answers: { "Is it •••• MODE?": "•••• MODE" } });
  const plain = { kind: "text", text: "nothing here" };
  assert.equal(h.deep(plain), plain, "the same object when nothing changed");
});

test("a long stream with a hundred secrets known costs far less than the model takes to write it", () => {
  const h = hider(...Array.from({ length: 100 }, (_, i): [string, string] => [`S${i}`, Buffer.from(`secret number ${i} of many`).toString("hex")]));
  const text = "the tide table runs its tests again and says so ".repeat(20_000);
  const from = performance.now();
  let held = "";
  for (let i = 0; i < text.length; i += 5) held = h.piece(held, text.slice(i, i + 5)).held;
  // About 200,000 pieces, a thousand answers' worth. Measured near 100 ms; the bound leaves room for a busy computer.
  assert.ok(performance.now() - from < 3000);
});

const thread = (id: string, over: Partial<Thread> = {}): Thread => ({ id, projectId: "p", title: "New session", agent: "forge", status: "idle", access: "auto", turns: 0, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...over });
function store() {
  const home = mkdtempSync(join(tmpdir(), "lc-vault-store-"));
  const s = new Store(home);
  s.putProject({ id: "p", name: "p", path: home, git: false, createdAt: 1 });
  s.putThread(thread("t"));
  const sent: string[] = [];
  s.on((e) => void sent.push(JSON.stringify(e)));
  return { home, s, sent, log: (id = "t") => readFileSync(join(home, "threads", `${id}.jsonl`), "utf8"), state: () => (s.flush(), readFileSync(join(home, "state.json"), "utf8")) };
}

test("nothing the app is sent and nothing saved holds a known value: streamed text, a step's output, a title, a message in line", () => {
  const { s, sent, log, state } = store();
  s.hider = hider(["DB_PASS", VALUE]);
  s.putItem("t", { kind: "text", id: "a", turn: 1, at: 1, text: "", streaming: true }, false);
  for (const c of `It is ${VALUE}, and p4ss`) s.appendText("t", "a", c);
  const streamed = s.item("t", "a") as Extract<Item, { kind: "text" }>;
  assert.equal(streamed.text, "It is •••• DB_PASS, and ", "what may be the start of one waits");
  s.putItem("t", { ...streamed, streaming: false });
  assert.equal((s.item("t", "a") as { text: string }).text, "It is •••• DB_PASS, and p4ss", "and comes out as the text ends");
  s.putItem("t", { kind: "tool", id: "b", turn: 1, at: 1, tool: "Bash", toolKind: "exec", title: `Run echo ${VALUE}`, input: `echo ${VALUE}`, output: `x ${VALUE.slice(0, 9)}`, status: "running" });
  assert.equal((s.item("t", "b") as { output?: string }).output, "x ", "a step's output so far may stop in the middle of one");
  s.patchThread("t", { title: `Use ${VALUE}`, queue: [{ id: "q", text: `then ${VALUE}`, at: 1 }] });
  s.emit({ type: "notify", threadId: "t", kind: "done", title: "x", body: VALUE });
  assert.equal(s.thread("t").queue![0].text, `then ${VALUE}`, "a message in line is sent as it was written");
  assert.ok(!log().includes("p4ss/w") && !state().includes("p4ss/w"));
  assert.ok(!sent.filter((l) => !l.includes('"queue"')).some((l) => l.includes("p4ss/w")));
});

test("a value saved in Vault later is taken out of the chats from before it, open or not", async () => {
  const { home, s, log } = store();
  s.putThread(thread("old", { title: `About ${VALUE}` }));
  for (const id of ["t", "old"]) s.putItem(id, { kind: "user", id: `${id}-1`, turn: 1, at: 1, text: `my key is ${VALUE}` });
  s.flush();
  const again = new Store(home);
  again.timeline("t");
  again.hider = hider(["DB_PASS", VALUE]);
  await again.hideSaved();
  assert.ok(!log("t").includes(VALUE) && !log("old").includes(VALUE) && !readFileSync(join(home, "state.json"), "utf8").includes(VALUE));
  assert.ok(!readFileSync(join(home, "state.json.bak"), "utf8").includes(VALUE), "nor in the copy kept of the last save");
  assert.equal((again.timeline("old")[0] as { text: string }).text, "my key is •••• DB_PASS");
});

test("A value put in Vault later leaves a bot's memory, skills, answers and job, their older copies too, and is not told to its model again", async () => {
  const f = fake();
  try {
    const e = boot();
    const vault = new Vault(e.store, { handed: { key: randomBytes(32).toString("base64") } });
    vault.host = e.runtime;
    e.runtime.vault = vault;
    const own = "Sunflower7xQz";
    const b = await makeBot(e, { job: `Watch the shop. Its page opens with lin and ${own}.` });
    addBotLine(e.home, b.id, { text: `The shop's staging login is lin with ${own}`, by: "you" }, "you");
    addBotLine(e.home, b.id, { text: "Weeks start on Monday.", by: "you" }, "you");
    await e.call("bots.saveSkill", { id: b.id, name: "Look", when: "asked", text: `Open the page with ${own}.` });
    putAnswer(e.home, b.id, { q: "How do I see the preview?", a: `Use lin and ${own}.` });
    const dir = botDir(e.home, b.id);
    writeFileSync(join(dir, "memory.json.broken"), `{"lines":[{"text":"${own}`);
    await e.call("thread.send", { id: b.threadId, text: "Hello" });
    await until(() => f.texts.length === 1 && !e.runtime.isRunning(b.threadId), "it answered");
    assert.ok(f.opened.at(-1)!.soul?.includes(own));

    vault.add({ name: "SHOP_LOGIN", value: own, projects: [] });
    await until(() => !readFileSync(join(e.home, "state.json"), "utf8").includes(own), "what was saved is cleaned");
    for (const n of readdirSync(dir).filter((x) => x.includes(".json"))) assert.ok(!readFileSync(join(dir, n), "utf8").includes(own), n);
    for (const n of readdirSync(e.home).filter((x) => x.includes(".json"))) assert.ok(!readFileSync(join(e.home, n), "utf8").includes(own), n);
    const { lines } = await e.call<{ lines: { text: string }[] }>("bots.memory", { id: b.id });
    assert.deepEqual(lines.map((l) => l.text), ["The shop's staging login is lin with •••• SHOP_LOGIN", "Weeks start on Monday."]);
    assert.equal(e.store.bot(b.id).job, "Watch the shop. Its page opens with lin and •••• SHOP_LOGIN.");
    await e.call("thread.send", { id: b.threadId, text: "Go on" });
    await until(() => f.texts.length === 2 && !e.runtime.isRunning(b.threadId), "it answered again");
    assert.equal(f.opened.length, 2, "its chat opened fresh");
    assert.ok(!f.opened.at(-1)!.soul!.includes(own) && f.opened.at(-1)!.soul!.includes("lin with •••• SHOP_LOGIN"));
    // Whatever way one gets into a file of its own, it goes out by its name.
    writeFileSync(join(dir, "memory.json"), JSON.stringify({ lines: [{ id: "m", text: `Back by hand: ${own}`, at: 1, by: "you" }], changes: [] }));
    e.store.putBot({ ...e.store.bot(b.id), version: e.store.bot(b.id).version + 1 });
    await e.call("thread.send", { id: b.threadId, text: "And now" });
    await until(() => f.texts.length === 3 && !e.runtime.isRunning(b.threadId), "it answered a third time");
    assert.match(f.opened.at(-1)!.soul ?? "", /Back by hand: •••• SHOP_LOGIN/);
  } finally {
    f.restore();
  }
});

test("A file of one bot's that can't be read doesn't keep a value put in Vault later in the other bots' files, their jobs and the copy of the last save", async () => {
  const f = fake();
  try {
    const e = boot();
    const own = "Sunflower7xQz";
    const [a, b] = [await makeBot(e, { name: "Ayla" }), await makeBot(e, { name: "Bram", job: `Open the shop with ${own}.` })];
    for (const x of [a, b]) addBotLine(e.home, x.id, { text: `The shop's login is lin with ${own}`, by: "you" }, "you");
    // A folder by a file's name stands for one that can't be opened, for whoever runs this.
    mkdirSync(join(botDir(e.home, a.id), "answers.json"));
    e.store.flush();
    const h = new Hider();
    h.set([{ name: "SHOP_LOGIN", value: own }]);
    e.store.hider = h;
    const version = e.store.bot(a.id).version;
    await e.store.hideSaved();
    for (const x of [a, b]) assert.match(readFileSync(join(botDir(e.home, x.id), "memory.json"), "utf8"), /lin with •••• SHOP_LOGIN/, x.name);
    assert.equal(e.store.bot(b.id).job, "Open the shop with •••• SHOP_LOGIN.");
    assert.equal(e.store.bot(a.id).version, version + 1, "the one with that file opens fresh too");
    for (const n of ["state.json", "state.json.bak", "bots-state.json"]) assert.ok(!readFileSync(join(e.home, n), "utf8").includes(own), n);
  } finally {
    f.restore();
  }
});
