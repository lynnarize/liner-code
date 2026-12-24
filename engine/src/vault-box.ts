/*
  Vault's file, <home>/vault/vault.json (0600, in a 0700 folder): one sealed piece holding everything, the names and who may use what
  too, so a program that can write in Liner Code's folder can't give a project a secret by editing the file. Sealed with AES-256-GCM
  under a key of its own that is never in the file:
  - in the app, the key is made once by the desktop shell, kept in the app's keys.json sealed by the system's keychain
    (desktop/src/keys.ts), and handed to the engine on its stdin with the API keys. So the file is as strong as those. While there
    is no file the shell hands none (`fresh`), so an empty Vault never has the keychain ask for a password: the first save asks the
    shell for it (ready), and nothing is written before the shell has said it is kept, or the next launch couldn't open it.
  - in an engine run from source, with no shell and no keychain, the key is a file beside it (vault.key, 0600). That keeps values
    out of a stray copy of vault.json, and nothing more: what can read one can read the other. Settings says so.

  A file that can't be opened is never written over: "unreadable" is not "empty". Starting over is the person's press, and sets the
  old file aside.
*/
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { chmodSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { VaultKeeper } from "../../contracts/src/vault.ts";

/** What the shell says of the key as the engine starts (stdin): the key itself, why there is none, or that nothing here was ever sealed, so it wasn't asked for. */
export type HandedKey = { key?: string; why?: string; fresh?: true };
/** Nothing can be written yet: the key has to be kept first (Box.ready), and then the same is done again. */
export class NotKept extends Error {
  constructor() {
    super("Vault's key isn't kept yet, so nothing was saved. Try again.");
  }
}
/** Bound to the sealed piece, so one made for something else under the same key doesn't open here. */
const FOR = Buffer.from("liner-vault-1");

export function writeWhole(file: string, text: string) {
  const tmp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
  const fd = openSync(tmp, "wx", 0o600);
  try {
    writeFileSync(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, file);
}

export class Box {
  readonly file: string;
  keeper: VaultKeeper = "off";
  /** Why nothing can be saved, with keeper "off", or why the file can't be opened, with `locked`. */
  why: string | undefined;
  locked = false;
  private key: Buffer | undefined;
  /** Asks the shell for the key, while it was never needed; and that asking, once however many wait. */
  private keep: (() => Promise<HandedKey>) | undefined;
  private keeping: Promise<void> | undefined;

  /** `handed`: the shell's word on the key; none for an engine with no shell, which keeps a key file. `off`: no Vault here, and why. `keep`: asks the shell for the key it hasn't handed. */
  constructor(home: string, handed?: HandedKey, off?: string, keep?: () => Promise<HandedKey>) {
    const dir = join(home, "vault");
    this.file = join(dir, "vault.json");
    if (off) {
      this.why = off;
      return;
    }
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      if (process.platform !== "win32") chmodSync(dir, 0o700);
      if (handed?.fresh) {
        this.keep = keep;
        this.keeper = "keychain";
        // The shell saw no file, and here is one: it is another's to open, and never written over.
        if (existsSync(this.file)) {
          this.locked = true;
          this.why = "Vault's file is there, but its key wasn't asked for as Liner Code opened. Quit and open Liner Code again.";
        }
      } else if (handed) {
        const key = Buffer.from(handed.key ?? "", "base64");
        if (key.length !== 32) {
          this.why = handed.why ?? "This computer can't encrypt the values, so nothing is kept.";
          return;
        }
        this.key = key;
        this.keeper = "keychain";
      } else {
        const file = join(dir, "vault.key");
        const key = this.ownKey(file);
        if (!key) {
          // Another key would lock what this one sealed for good, once something is saved under it.
          this.why = `The key Vault is sealed with (${file}) is damaged, so Vault can't be opened. Put it back from a copy, or move it and vault.json away to start empty.`;
          return;
        }
        this.key = key;
        this.keeper = "file";
      }
    } catch (e) {
      this.keeper = "off";
      this.why = `Vault's folder can't be used: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  /** The key file's key, made the first time; undefined for one that is there and isn't a key, which is never replaced. */
  private ownKey(file: string): Buffer | undefined {
    if (existsSync(file)) {
      const text = readFileSync(file, "utf8").trim();
      const had = Buffer.from(text, "base64");
      return had.length === 32 && had.toString("base64") === text ? had : undefined;
    }
    // A vault with no key beside it was sealed by one that is gone: a new key wouldn't open it, and read() says so.
    const key = randomBytes(32);
    writeWhole(file, key.toString("base64"));
    return key;
  }

  /** What was saved, or undefined when nothing was yet. Marks itself locked when there is a file and it doesn't open. */
  read(): unknown {
    if (!this.key || !existsSync(this.file)) return undefined;
    try {
      const { v, sealed } = JSON.parse(readFileSync(this.file, "utf8")) as { v?: number; sealed?: string };
      if (v !== 1 || typeof sealed !== "string") throw new Error("not a Vault file");
      const b = Buffer.from(sealed, "base64");
      const d = createDecipheriv("aes-256-gcm", this.key, b.subarray(0, 12), { authTagLength: 16 });
      d.setAAD(FOR);
      d.setAuthTag(b.subarray(12, 28));
      return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8"));
    } catch {
      this.locked = true;
      this.why = "The saved secrets can't be opened with the key this computer has now: the keychain's key changed, or the file was changed or cut short. Nothing was written over it.";
      return undefined;
    }
  }

  /** The key kept, asked of the shell where none was needed before. Fails with why where it can't be, and a later try asks again. */
  ready(): Promise<void> {
    if (this.key || !this.keep || this.locked) return Promise.resolve();
    return (this.keeping ??= this.keep()
      .then((said) => {
        const key = Buffer.from(said.key ?? "", "base64");
        if (key.length !== 32) throw new Error(said.why ?? "This computer can't encrypt the values, so nothing is kept.");
        this.key = key;
      })
      .finally(() => (this.keeping = undefined)));
  }

  write(what: unknown) {
    if (this.locked) throw new Error(this.why);
    if (!this.key) throw this.keep ? new NotKept() : new Error(this.why ?? "Vault can't save here.");
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", this.key, iv, { authTagLength: 16 });
    c.setAAD(FOR);
    const body = Buffer.concat([c.update(JSON.stringify(what), "utf8"), c.final()]);
    writeWhole(this.file, JSON.stringify({ v: 1, sealed: Buffer.concat([iv, c.getAuthTag(), body]).toString("base64") }));
  }

  /** The person's press: the file that won't open is set aside (never deleted), and Vault starts empty. */
  startOver() {
    if (!this.locked) return;
    if (existsSync(this.file)) renameSync(this.file, `${this.file}.set-aside-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}`);
    this.locked = false;
    this.why = undefined;
  }
}
