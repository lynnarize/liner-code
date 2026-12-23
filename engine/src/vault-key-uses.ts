/*
  When each key kept elsewhere in Settings was last used, for its row in Vault (board SVault): the API keys and service keys, whose
  values Vault only hides. Noted where a key really goes: into the tool that runs a session's turn (keysGiven), or out with a request
  Liner Code makes itself (given): an app's ask of an endpoint's model, a check of a tool, Linear's issues, a ping. Never where one is
  only looked at. A tool whose taking of a connection's key can't be seen from here (Antigravity and other tools over ACP, Hermes for a
  connection at an address, Codex without its app server) notes nothing for it.

  Kept as <home>/key-uses.json, which this account alone can read: a key's place in Settings, a time and a bot's id, never a value.
  Not in the sealed file, so that using a key makes no Vault for someone who keeps nothing in it. A key replaced or taken away starts over.
*/
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Settings, Thread, VaultKeyRow } from "../../contracts/src/index.ts";
import { writeWhole } from "./vault-box.ts";

type Used = NonNullable<VaultKeyRow["used"]>;
/** What a session was handed of one connection (OpenOptions.connections): its name is its add-on's id. */
type Handed = { name: string; http?: { headers: Record<string, string> }; stdio?: { env: Record<string, string> } };

/** Uses are saved together, a moment after. */
const SAVE_LATER = 1500;

export class KeyUses {
  private uses = new Map<string, Used>();
  private saver: NodeJS.Timeout | undefined;
  private file: string;
  private o: { home: string; keys: () => ReadonlyMap<string, string>; settings: () => Settings; noted: () => void };

  constructor(o: KeyUses["o"]) {
    this.o = o;
    this.file = join(o.home, "key-uses.json");
    try {
      const had = existsSync(this.file) ? (JSON.parse(readFileSync(this.file, "utf8")) as Record<string, Used>) : {};
      for (const [k, u] of Object.entries(had)) if (typeof u?.at === "number") this.uses.set(k, { at: u.at, ...(typeof u.botId === "string" ? { botId: u.botId } : typeof u.app === "string" ? { app: u.app } : u.you === true ? { you: true as const } : {}) });
    } catch {
      // A damaged file only loses when keys were last used.
    }
  }

  of(k: string): Used | undefined {
    return this.uses.get(k);
  }

  /** The key named `k` went out now: to a session's tool (`t`), or with a request of Liner Code's own. */
  given(k: string, t?: Pick<Thread, "work" | "bot" | "startedBy">) {
    if (!this.o.keys().get(k)) return;
    const botId = t?.work?.botId ?? t?.bot;
    this.uses.set(k, { at: Date.now(), ...(botId ? { botId } : t?.startedBy ? { app: t.startedBy.name } : t ? { you: true as const } : {}) });
    this.saver ??= setTimeout(() => this.save(), SAVE_LATER);
    this.saver.unref?.();
  }

  /** A tool was started, or takes another turn, with what `provider` runs on and these connections (runtime.ts envFor, connectionsOf). `asks`: a Codex with its app server, which alone hands connections on. */
  keysGiven(provider: string, t: Pick<Thread, "work" | "bot" | "security" | "startedBy"> | undefined, connections: readonly Handed[] = [], asks = true) {
    const [family, id] = provider.split(".");
    if (provider === "claude" && this.o.settings().claudeBilling === "key") this.given("anthropic", t);
    if (provider === "codex") this.given("openai", t);
    if (id && this.o.settings().endpoints?.some((e) => e.id === id)) this.given(`endpoint.${id}`, t);
    for (const c of connections) {
      const takes = family === "claude" || (family === "codex" && asks) || (family === "opencode" && !t?.security) || (family === "hermes" && Boolean(c.stdio));
      if (!takes) continue;
      const handed = Object.values({ ...c.http?.headers, ...c.stdio?.env });
      for (const [k, v] of this.o.keys()) if (v && k.startsWith(`addon.${c.name}.`) && handed.some((h) => h.includes(v))) this.given(k, t);
    }
  }

  /** Replaced or taken away: what was noted was of the one before. */
  forget(k: string) {
    if (!this.uses.delete(k)) return;
    this.saver ??= setTimeout(() => this.save(), SAVE_LATER);
    this.saver.unref?.();
  }

  private save() {
    clearTimeout(this.saver);
    this.saver = undefined;
    try {
      writeWhole(this.file, JSON.stringify(Object.fromEntries(this.uses)));
      this.o.noted();
    } catch (e) {
      console.error("[vault] key uses:", e instanceof Error ? e.message : e);
    }
  }

  /** On the way out: what isn't saved yet. */
  stop() {
    if (this.saver) this.save();
  }
}
