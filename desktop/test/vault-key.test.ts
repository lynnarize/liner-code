/*
  Vault's key in the shell (desktop/src/keys.ts): made once, sealed as the API keys are, handed only to the engine, never replaced
  while it can't be opened, and out of the page's reach. Electron is stood in for: its safeStorage here seals by turning the text
  round, and can be made to refuse, as a keychain does. Run with `node --test desktop/test/vault-key.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const chain = { there: true, opens: true };
(globalThis as Record<string, unknown>).__chain = chain;
const electron = `const c = globalThis.__chain;
export const safeStorage = {
  isEncryptionAvailable: () => c.there,
  getSelectedStorageBackend: () => "gnome_libsecret",
  encryptString: (s) => Buffer.from([...s].reverse().join("")),
  decryptString: (b) => { if (!c.opens) throw new Error("no"); return [...b.toString()].reverse().join(""); },
};`;
registerHooks({ resolve: (name, ctx, next) => (name === "electron" ? { url: `data:text/javascript,${encodeURIComponent(electron)}`, shortCircuit: true } : next(name, ctx)) });
const { Keys } = await import("../src/keys.ts");

test("Vault's key is made once, kept sealed beside the API keys, and is never one of them or the page's to set", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-vault-key-"));
  writeFileSync(join(dir, "keys.json"), "{}");
  const keys = new Keys(dir);
  keys.set("key:openai", "k-1");
  const { key } = keys.vault();
  assert.equal(Buffer.from(key!, "base64").length, 32);
  assert.equal(new Keys(dir).vault().key, key);
  assert.ok(!readFileSync(join(dir, "keys.json"), "utf8").includes(key!));
  assert.deepEqual(await keys.all(), { openai: "k-1" });
  assert.throws(() => keys.set("vault", "mine"), /own/);
});

test("a key the keychain won't open now is said and left as it is, and with no keychain none is made", () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-vault-key-"));
  const { key } = new Keys(dir).vault();
  const was = readFileSync(join(dir, "keys.json"), "utf8");
  chain.opens = false;
  assert.match(new Keys(dir).vault().why!, /can't be opened now/);
  assert.equal(readFileSync(join(dir, "keys.json"), "utf8"), was);
  chain.opens = true;
  assert.equal(new Keys(dir).vault().key, key);
  // A keys.json cut short may hold the key: it isn't written over with a new one.
  writeFileSync(join(dir, "keys.json"), was.slice(0, 20));
  assert.equal(new Keys(dir).vault().key, undefined);
  assert.equal(readFileSync(join(dir, "keys.json"), "utf8"), was.slice(0, 20));
  chain.there = false;
  assert.match(new Keys(mkdtempSync(join(tmpdir(), "lc-vault-key-"))).vault().why!, /no keychain/);
  chain.there = true;
});
