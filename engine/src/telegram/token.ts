/*
  Where a Telegram bot's token is kept, by the bot of ours it is for: in Vault's sealed piece on the person's computer (vault.ts), and
  on a server, which has no Vault, in a file only the person's account reads (<home>/telegram-keys.json, 0600), as the server's other
  keys are (server-mode.ts). Where neither can hold it, nothing is kept and connecting says why.

  A token leaves here for one place, the address of a call to Telegram (tg-api.ts). Whichever way it is kept, Vault's hiding knows it,
  so it reads as its name in a chat, a log or an error should it ever come near one.
*/
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { writePrivate } from "./private-file.ts";
import { tokenOk } from "./tg-api.ts";

/** On every list that keeps agents out of key files (providers/acp.ts, providers/codex-keys.ts). */
export const TELEGRAM_KEYS_FILE = "telegram-keys.json";

/** What is needed of Vault: a place for the token, and hiding one that is kept elsewhere. */
export type TokenVault = {
  /** Why it can't keep one here now, in words. */
  noTokens(): string | undefined;
  /** Its key kept, before the first thing it ever holds. Fails with why. */
  ready?(): Promise<void>;
  tokenOf(botId: string): string | undefined;
  tokenBots(): string[];
  keepToken(botId: string, value: string): void;
  dropToken(botId: string): void;
  /** Hides values Vault doesn't keep itself. */
  hideTokens(list: { botId: string; value: string }[]): void;
};

export class Tokens {
  private home: string;
  private vault: () => TokenVault | undefined;
  private server: () => boolean;
  constructor(home: string, o: { vault: () => TokenVault | undefined; server: () => boolean }) {
    this.home = home;
    this.vault = o.vault;
    this.server = o.server;
  }
  private get file() {
    return join(this.home, TELEGRAM_KEYS_FILE);
  }
  private read(): Record<string, string> {
    if (!existsSync(this.file)) return {};
    try {
      const all = JSON.parse(readFileSync(this.file, "utf8")) as Record<string, unknown>;
      return Object.fromEntries(Object.entries(all && typeof all === "object" ? all : {}).filter((x): x is [string, string] => typeof x[1] === "string" && tokenOk(x[1])));
    } catch {
      return {};
    }
  }
  private write(all: Record<string, string>) {
    if (Object.keys(all).length) writePrivate(this.file, `${JSON.stringify(all)}\n`, { sync: true });
    else rmSync(this.file, { force: true });
    this.hide(all);
  }
  private hide(all: Record<string, string>) {
    this.vault()?.hideTokens(Object.entries(all).map(([botId, value]) => ({ botId, value })));
  }
  /** As the engine starts: a server's are hidden from its chats and its log before anything is said. */
  start() {
    if (this.server()) this.hide(this.read());
  }

  /** Why none can be kept here, in words; undefined when one can. */
  off(): string | undefined {
    if (this.server()) return undefined;
    const v = this.vault();
    return v ? v.noTokens() : "There is no Vault here to keep the token in, so Telegram can't be connected.";
  }
  /** Asked before a token is put, while there is still time to say why it can't be. */
  async ready() {
    if (!this.server()) await this.vault()?.ready?.();
  }
  get(botId: string): string | undefined {
    const t = this.server() ? this.read()[botId] : this.vault()?.tokenOf(botId);
    return t && tokenOk(t) ? t : undefined;
  }
  put(botId: string, token: string) {
    if (this.server()) return this.write({ ...this.read(), [botId]: token });
    const v = this.vault();
    if (!v) throw new Error(this.off());
    v.keepToken(botId, token);
  }
  /** Takes it out. One that isn't there changes nothing; a place that can't be written says so in the log and is tried again as the engine starts (only). */
  drop(botId: string) {
    try {
      if (this.server()) {
        const { [botId]: gone, ...rest } = this.read();
        if (gone !== undefined) this.write(rest);
      } else if (this.vault()?.tokenBots().includes(botId)) this.vault()!.dropToken(botId);
    } catch (e) {
      console.error("[telegram] a token couldn't be taken out:", e instanceof Error ? e.message : "it can't be written");
    }
  }
  /** Keeps only these bots': a token whose bot is gone goes too. */
  only(botIds: string[]) {
    for (const id of this.server() ? Object.keys(this.read()) : (this.vault()?.tokenBots() ?? [])) if (!botIds.includes(id)) this.drop(id);
  }
}
