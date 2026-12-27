/*
  API keys, encrypted with Electron's safeStorage (on a Mac, a key it keeps in the login keychain
  as "Liner Code Safe Storage") in keys.json beside the app's other data. The engine gets them
  in memory only. Keys the Swift shell kept as keychain items under "Liner Code" come over once.
*/
import { safeStorage } from "electron";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ACCOUNTS = ["key:anthropic", "key:openai"];
/** The key Vault's file is sealed under (engine/src/vault-box.ts): made here once, never one of the engine's API keys, and never set by the page. */
const VAULT = "vault";

export class Keys {
  private file: string;
  /** The keys that are kept here and didn't open as they were last read (all), by name and never by value: another build's, or a keychain that said no. */
  stuck: string[] = [];

  constructor(dir: string) {
    this.file = join(dir, "keys.json");
  }

  private read(): Record<string, string> {
    try {
      return JSON.parse(readFileSync(this.file, "utf8")) as Record<string, string>;
    } catch {
      return {};
    }
  }

  set(account: string, value: string | null) {
    if (!account) throw new Error("Which key?");
    if (account === VAULT) throw new Error("That key is Liner Code's own.");
    const all = this.read();
    if (value) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error("This computer can't encrypt the key.");
      all[account] = safeStorage.encryptString(value).toString("base64");
    } else delete all[account];
    this.write(all);
  }

  /** Whole or not at all: cut short by a crash, the file reads as no keys, and the next save would keep it so. */
  private write(all: Record<string, string>) {
    writeFileSync(`${this.file}.tmp`, JSON.stringify(all, null, 2), { mode: 0o600 });
    renameSync(`${this.file}.tmp`, this.file);
  }

  /** Every key that's set, by provider ("anthropic"), for the engine at launch. The ones that are here and don't open are named in `stuck`. */
  async all(): Promise<Record<string, string>> {
    if (!existsSync(this.file)) await this.migrate();
    const out: Record<string, string> = {};
    this.stuck = [];
    for (const [account, sealed] of Object.entries(this.read())) {
      if (account === VAULT) continue;
      try {
        out[account.replace(/^key:/, "")] = safeStorage.decryptString(Buffer.from(sealed, "base64"));
      } catch {
        // Sealed by another build's key: it stays until you save it again, and is said, or a service refusing a call with no key would be all you heard of it.
        this.stuck.push(account.replace(/^key:/, ""));
      }
    }
    return out;
  }

  /**
    What the engine is told of Vault's key as it starts. The keychain is asked for it only where Vault holds something (`there`): any
    question to it, even whether it can be used at all, may have macOS ask for the login password, after each update again, since the
    app is another one to it then. With nothing kept that would be for nothing, before any window shows. So an empty Vault is `fresh`, and
    the engine asks (keepVault) before it saves the first thing.
  */
  vault(there: boolean): { key?: string; why?: string; fresh?: true } {
    return there || noKeychain() ? this.keepVault() : { fresh: true };
  }

  /**
    Vault's key: the one kept, or a new one the first time. One that is there and doesn't open (another
    build's, a keychain that said no) is left as it is and said, never replaced: what it seals would be lost for good.
  */
  keepVault(): { key?: string; why?: string } {
    try {
      if (noKeychain() || !safeStorage.isEncryptionAvailable()) return { why: "This computer has no keychain Liner Code can use, so it keeps no secrets." };
      const all = this.read();
      if (all[VAULT]) {
        try {
          return { key: safeStorage.decryptString(Buffer.from(all[VAULT], "base64")) };
        } catch {
          return { why: "The keychain didn't give Liner Code its key, so Vault can't be opened now. Quit and open Liner Code again, and allow it if the keychain asks." };
        }
      }
      // A file that is there and can't be read may hold it: only a whole one, or none, gets a new key.
      if (existsSync(this.file)) JSON.parse(readFileSync(this.file, "utf8"));
      const key = randomBytes(32).toString("base64");
      this.write({ ...all, [VAULT]: safeStorage.encryptString(key).toString("base64") });
      return { key };
    } catch (e) {
      return { why: `Vault's key can't be kept on this computer: ${e instanceof Error ? e.message : String(e)}` };
    }
  }

  /**
    The Swift shell's keychain items, read once. Asking whether one exists reads no secret and
    shows no prompt, so only a key that's really there asks you to let Liner Code have it.
  */
  private async migrate() {
    const all: Record<string, string> = {};
    if (process.platform === "darwin") {
      for (const account of ACCOUNTS) {
        const base = ["-s", "Liner Code", "-a", account];
        if ((await security(["find-generic-password", ...base])) === null) continue;
        const value = await security(["find-generic-password", ...base, "-w"]);
        if (value && safeStorage.isEncryptionAvailable()) all[account] = safeStorage.encryptString(value).toString("base64");
      }
    }
    this.write(all);
  }
}

/** A Linux desktop with nowhere to keep a key: known without asking anything of it. */
const noKeychain = () => process.platform === "linux" && safeStorage.getSelectedStorageBackend() === "basic_text";

const security = (args: string[]) =>
  new Promise<string | null>((resolve) => execFile("/usr/bin/security", args, { timeout: 60_000, encoding: "utf8" }, (err, out) => resolve(err ? null : out.trim())));
