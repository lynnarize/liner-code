/*
  Vault's key in the shell (desktop/src/keys.ts): made once, sealed as the API keys are, handed only to the engine, never replaced
  while it can't be opened, out of the page's reach, and never asked of the keychain while Vault holds nothing. Electron is stood in for: its safeStorage here seals by turning the text
  round, and can be made to refuse, as a keychain does. Run with `node --test desktop/test/vault-key.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "../../engine/test/temp.ts";
import { join } from "node:path";

const chain = { there: true, opens: true, asked: [] as string[] };
(globalThis as Record<string, unknown>).__chain = chain;
const electron = `const c = globalThis.__chain;
export const safeStorage = {
  isEncryptionAvailable: () => (c.asked.push("isEncryptionAvailable"), c.there),
  getSelectedStorageBackend: () => "gnome_libsecret",
  encryptString: (s) => (c.asked.push("encryptString"), Buffer.from([...s].reverse().join(""))),
  decryptString: (b) => { c.asked.push("decryptString"); if (!c.opens) throw new Error("no"); return [...b.toString()].reverse().join(""); },
};`;
registerHooks({ resolve: (name, ctx, next) => (name === "electron" ? { url: `data:text/javascript,${encodeURIComponent(electron)}`, shortCircuit: true } : next(name, ctx)) });
// The engine's log goes by this as engine.ts loads: never into the person's own.
process.env.LINER_HOME = mkdtempSync(join(tmpdir(), "lc-vault-home-"));
const { Keys } = await import("../src/keys.ts");

test("Vault's key is made once, kept sealed beside the API keys, and is never one of them or the page's to set", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-vault-key-"));
  writeFileSync(join(dir, "keys.json"), "{}");
  const keys = new Keys(dir);
  keys.set("key:openai", "k-1");
  const { key } = keys.keepVault();
  assert.equal(Buffer.from(key!, "base64").length, 32);
  assert.equal(new Keys(dir).vault(true).key, key);
  assert.ok(!readFileSync(join(dir, "keys.json"), "utf8").includes(key!));
  assert.deepEqual(await keys.all(), { openai: "k-1" });
  assert.throws(() => keys.set("vault", "mine"), /own/);
});

test("a key the keychain won't open now is said and left as it is, and with no keychain none is made", () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-vault-key-"));
  const { key } = new Keys(dir).keepVault();
  const was = readFileSync(join(dir, "keys.json"), "utf8");
  chain.opens = false;
  assert.match(new Keys(dir).vault(true).why!, /can't be opened now/);
  // Asked again before a first save, it is no reason to make another.
  assert.match(new Keys(dir).keepVault().why!, /can't be opened now/);
  assert.equal(readFileSync(join(dir, "keys.json"), "utf8"), was);
  chain.opens = true;
  assert.equal(new Keys(dir).vault(true).key, key);
  // A keys.json cut short may hold the key: it isn't written over with a new one.
  writeFileSync(join(dir, "keys.json"), was.slice(0, 20));
  assert.equal(new Keys(dir).vault(true).key, undefined);
  assert.equal(readFileSync(join(dir, "keys.json"), "utf8"), was.slice(0, 20));
  chain.there = false;
  assert.match(new Keys(mkdtempSync(join(tmpdir(), "lc-vault-key-"))).keepVault().why!, /no keychain/);
  chain.there = true;
});

test("With nothing in Vault no launch asks the keychain anything, so an update never has macOS ask for a password before the window shows", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-vault-key-"));
  writeFileSync(join(dir, "keys.json"), "{}");
  chain.asked = [];
  for (let launch = 0; launch < 3; launch++) {
    const keys = new Keys(dir);
    assert.deepEqual(await keys.all(), {});
    assert.deepEqual(keys.vault(false), { fresh: true });
  }
  assert.deepEqual(chain.asked, []);
  // An earlier version kept a key for it all the same: nothing is sealed by it, so it isn't opened either.
  const { key } = new Keys(dir).keepVault();
  chain.asked = [];
  assert.deepEqual(new Keys(dir).vault(false), { fresh: true });
  assert.deepEqual(chain.asked, []);
  // Asked for as the first thing is saved, it is that key, and the next launch, which finds the file, has the same.
  assert.equal(new Keys(dir).keepVault().key, key);
  assert.equal(new Keys(dir).vault(true).key, key);
});

test("The shell looks for Vault's own file, and takes a place it can't look in for one that may hold it", () => {
  const main = readFileSync(join(import.meta.dirname, "../src/main.ts"), "utf8");
  const from = main.indexOf("function vaultThere() {");
  assert.ok(from > 0);
  const body = main.slice(from, main.indexOf("\n}\n", from) + 2);
  const home = mkdtempSync(join(tmpdir(), "lc-vault-there-"));
  const there = (look: unknown = statSync) => new Function("statSync", "join", "process", "homedir", `${body}\nreturn vaultThere();`)(look, join, { env: { LINER_HOME: home } }, () => "/nowhere") as boolean;
  assert.equal(there(), false);
  mkdirSync(join(home, "vault"));
  assert.equal(there(), false, "a folder alone counts as a Vault");
  writeFileSync(join(home, "vault/vault.json"), "{}");
  assert.equal(there(), true);
  assert.equal(there(() => { throw Object.assign(new Error("no"), { code: "EACCES" }); }), true, "a file that can't be seen is taken for none, and its key never asked for");
});

test("The engine's ask for the key is answered on its stdin, and an engine that comes back after a crash has it at once", async () => {
  const { Engine } = await import("../src/engine.ts");
  const engine = new Engine();
  const dir = mkdtempSync(join(tmpdir(), "lc-vault-ask-"));
  // Stands in for the engine: it says what it was handed, asks for the key, says the answer, and falls over once.
  writeFileSync(join(dir, "engine.mjs"), `import { appendFileSync, existsSync, writeFileSync } from "node:fs"; import { createInterface } from "node:readline";
const again = existsSync(${JSON.stringify(join(dir, "fell"))}); let n = 0;
createInterface({ input: process.stdin }).on("line", (l) => { appendFileSync(${JSON.stringify(join(dir, "heard"))}, JSON.stringify(JSON.parse(l).vault) + "\\n"); if (n++ || again) { writeFileSync(${JSON.stringify(join(dir, "fell"))}, ""); if (!again) process.exit(1); } else process.stdout.write("LINER_VAULT_KEEP\\n"); });
`);
  let asked = 0;
  engine.vaultKey = () => ({ fresh: true });
  engine.keepVaultKey = () => (asked++, { key: "k3y" });
  try {
    engine.start({ engine: join(dir, "engine.mjs"), ui: dir }, { PATH: "/usr/bin:/bin" }, {});
    const heard = () => { try { return readFileSync(join(dir, "heard"), "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { return []; } };
    for (let i = 0; i < 200 && heard().length < 3; i++) await new Promise((r) => setTimeout(r, 25));
    assert.deepEqual(heard(), [{ fresh: true }, { key: "k3y" }, { key: "k3y" }]);
    assert.equal(asked, 1);
  } finally {
    await engine.stop();
  }
});

test("A key that is kept and doesn't open is named to the engine and never shown as if there were none, until it is saved again", async () => {
  const { Engine } = await import("../src/engine.ts");
  const dir = mkdtempSync(join(tmpdir(), "lc-stuck-key-"));
  writeFileSync(join(dir, "keys.json"), "{}");
  const keys = new Keys(dir);
  keys.set("endpoint.api-fw", "fw_secret");
  keys.set("key:openai", "k-1");
  keys.keepVault();
  assert.deepEqual([await keys.all(), keys.stuck], [{ "endpoint.api-fw": "fw_secret", openai: "k-1" }, []]);
  // The app was built again: what the last build sealed doesn't open for this one.
  chain.opens = false;
  try {
    assert.deepEqual(await keys.all(), {});
    assert.deepEqual(keys.stuck, ["endpoint.api-fw", "openai"], "Vault's own key is said its own way");
  } finally {
    chain.opens = true;
  }
  // Stands in for the engine: it keeps the first line it is handed, and falls over once so a second start is handed one too.
  writeFileSync(join(dir, "engine.mjs"), `import { appendFileSync, existsSync, writeFileSync } from "node:fs"; import { createInterface } from "node:readline";
const again = existsSync(${JSON.stringify(join(dir, "fell"))});
createInterface({ input: process.stdin }).on("line", (l) => { const { keys, stuck } = JSON.parse(l); appendFileSync(${JSON.stringify(join(dir, "heard"))}, JSON.stringify({ keys, stuck }) + "\\n"); if (!again) setTimeout(() => { writeFileSync(${JSON.stringify(join(dir, "fell"))}, ""); process.exit(1); }, 200); });
`);
  const engine = new Engine();
  engine.stuckKeys = () => keys.stuck;
  const heard = () => { try { return readFileSync(join(dir, "heard"), "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { return []; } };
  try {
    engine.start({ engine: join(dir, "engine.mjs"), ui: dir }, { PATH: "/usr/bin:/bin" }, {});
    for (let i = 0; i < 200 && heard().length < 1; i++) await new Promise((r) => setTimeout(r, 25));
    // Pasted again: an engine that comes back after a crash has it, and is told of the other alone.
    engine.setKey("endpoint.api-fw", "fw_again");
    for (let i = 0; i < 200 && heard().length < 2; i++) await new Promise((r) => setTimeout(r, 25));
    assert.deepEqual(heard(), [{ keys: {}, stuck: ["endpoint.api-fw", "openai"] }, { keys: { "endpoint.api-fw": "fw_again" }, stuck: ["openai"] }]);
  } finally {
    await engine.stop();
  }
  assert.match(readFileSync(join(import.meta.dirname, "../src/main.ts"), "utf8"), /engine\.stuckKeys = \(\) => keys\.stuck;/);
});
