/*
  What the tests of the Telegram line share: a stand-in Telegram (telegram-fake.ts), the engine's API over a real store, runtime and
  Vault as main.ts wires them, and a stand-in for the writing (telegram/draft.ts), whose replies each test says. Everything waits a
  moment where the app waits seconds. `again` is the engine starting anew on the same home, as after a crash.
*/
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Bot, CustomerAsk, EngineEvent, Item, TelegramSetup, TelegramWay } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { Bots } from "../src/bots.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { PACE } from "../src/telegram/link.ts";
import type { DraftAsk, Drafted } from "../src/telegram/types.ts";
import { Vault } from "../src/vault.ts";
import { face, fake, info, tick, until } from "./bots-stand-in.ts";
import { fakeToken, telegramFake, type TelegramFake } from "./telegram-fake.ts";

export { fakeToken, tick, until };
export type Draft = (ask: DraftAsk) => Promise<Drafted> | Drafted;
export const plain = (draft: string, more: Partial<Drafted> = {}): Drafted => ({ draft, topic: "plain", from: [{ kind: "file", name: "Prices.txt" }], tokens: 100, ...more });
export type AskItem = Extract<Item, { kind: "customerask" }>;

export type Opts = { tg?: TelegramFake; home?: string; key?: string; vault?: false; vaultOff?: string; server?: true; /** The real writing (telegram/draft.ts), on a stand-in for its model: what it is asked, and what it answers. */ model?: (o: { system: string; prompt: string }) => string; draft?: Draft; env?: Record<string, string>; bots?: number; start?: false };

export async function rig(o: Opts = {}) {
  const tg = o.tg ?? (await telegramFake({ bots: o.bots ?? 2 }));
  const home = o.home ?? realpathSync(mkdtempSync(join(tmpdir(), "lc-telegram-")));
  const key = o.key ?? randomBytes(32).toString("base64");
  const taken: { id: string; q: string; a: string }[] = [];
  const box = { /** What the writing rests on, as its print: another says it changed. */ stamp: "1", draft: o.draft ?? ((a: DraftAsk) => plain(`Reply to: ${a.said.at(-1)!.text}`)) };
  const asked: DraftAsk[] = [];
  const kept: { q: string; a: string }[] = [];
  const events: EngineEvent[] = [];
  const f = fake();
  const e = engine();

  function engine() {
    const store = new Store(home);
    if (!store.settings.botDefaults) store.setSettings({ botDefaults: { askOnce: false } });
    const env = { PATH: "/usr/bin:/bin", LINER_CHROME: "none", LINER_TELEGRAM_API: tg.url, ...o.env };
    const runtime = new Runtime(store, env);
    runtime.providerInfo = [info("claude", ["claude-opus-5-5"])];
    if (o.vault !== false) {
      const vault = new Vault(store, o.server ? { off: "This server keeps none." } : o.vaultOff ? { off: o.vaultOff } : { handed: { key } });
      vault.host = runtime;
      vault.watch(runtime.keys);
      runtime.vault = vault;
    }
    const bots = new Bots(store, runtime, env, false);
    if (o.server) bots.server = { name: "harbor", zone: "UTC" };
    if (o.model) runtime.apart = async (_ref, p) => ({ text: o.model!(p), tokens: 500 });
    else {
      bots.writer.draft = async (a) => {
        asked.push(a);
        return box.draft(a);
      };
      bots.writer.stamp = () => box.stamp;
      bots.writer.takeBack = (_id, a) => void taken.push(a);
      bots.writer.saveAnswer = (_id, a) => {
        kept.push({ q: a.q, a: a.a });
        return { knowledge: { files: [], answers: [] }, id: `ans_${kept.length}` };
      };
    }
    const t = bots.telegram;
    t.pauseMs = 40;
    t.pauseMostMs = 200;
    // Many a test writes for one customer again and again; what that is held to has tests of its own (telegram-spam.test.ts).
    t.pacing = { n: 1000, ms: 300_000 };
    t.sendMs = 400;
    t.phoneMs = 400;
    t.pace = { ...PACE, hold: 5, pollMs: 6000, first: 20, most: 80, taken: 120, held: 30, grace: 150 };
    const api = createApi(store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, bots, vault: runtime.vault } as never);
    const call = <T>(method: string, params: unknown) => api.call(method, params) as Promise<T>;
    store.on((x) => void events.push(structuredClone(x)));
    if (o.start !== false) t.start();
    return { store, runtime, bots, call, api, t };
  }

  const r = {
    tg,
    home,
    key,
    ...e,
    box,
    asked,
    kept,
    taken,
    events,
    /** A bot of the person's, with its job said so that it says no hello. */
    make: (name = "Rook") => r.call<Bot>("bots.create", { name, face, agent: "@claude:claude-opus-5-5", job: "Answer my customers." }),
    bot: (id: string) => r.store.bot(id),
    /** Connected whole: token, Start with the code, and the account when customers write there. */
    async connected(o: { way?: TelegramWay; name?: string; n?: number } = {}) {
      const b = await r.make(o.name);
      const way = o.way ?? "account";
      const s = await r.call<TelegramSetup>("telegram.connect", { botId: b.id, way, token: fakeToken(o.n ?? 1) });
      tg.start({ code: codeOf(s), bot: o.n });
      if (way === "account") tg.connect({ bot: o.n });
      await until(() => r.bot(b.id).telegram?.needs.length === 0, "it is connected");
      return r.bot(b.id);
    },
    /** The cards in a bot's chat, oldest first. */
    cards: (id: string) => r.store.timeline(r.bot(id).threadId).filter((x): x is AskItem => x.kind === "customerask"),
    done: (id: string) => r.store.timeline(r.bot(id).threadId).filter((x) => x.kind === "customersdone"),
    /** Waits for the newest card to be as `ok` says. */
    async card(id: string, ok: (a: CustomerAsk) => boolean = (a) => a.state === "waiting", what = "a card that waits") {
      await until(() => ok(r.cards(id).at(-1) ?? ({} as CustomerAsk)), what);
      return r.cards(id).at(-1)!;
    },
    /** The person's press on a card. */
    press: (id: string, a: CustomerAsk, p: { do?: "send" | "mine" | "again"; text?: string; v?: number } = {}) => r.call<null>("telegram.answer", { botId: id, ask: a.ask, v: a.v, do: "send", ...(p.do && p.do !== "send" ? {} : { text: a.draft }), ...p }),
    /** The person's press on "Add new knowledge?". */
    learn: (id: string, a: CustomerAsk, p: { do?: "add" | "skip"; q?: string; a?: string } = {}) => r.call<null>("telegram.learn", { botId: id, ask: a.ask, do: "add", ...p }),
    /** What went to customers, in order. */
    sent: () => tg.of("sendMessage").filter((c) => c.params.chat_id !== tg.owner.id).map((c) => ({ to: c.params.chat_id as number, text: c.params.text as string })),
    /** What the owner has in their chat with the bot, from the bot. */
    phone: (n?: number) => tg.phone(n).filter((m) => m.from.is_bot),
    /** The engine stopped as by a crash: nothing of it is told or waited for. */
    crash() {
      r.t["started"] = false;
      for (const l of r.t["lines"].values()) r.t["close"](l);
      r.t["lines"].clear();
      r.store.flush();
    },
    /** It starts anew on what is on the disk. */
    again() {
      r.crash();
      Object.assign(r, engine());
    },
    async end() {
      await r.t.stop();
      await tg.close();
      await r.runtime.shutdown();
      f.restore();
    },
  };
  return r;
}
export type Rig = Awaited<ReturnType<typeof rig>>;
export const codeOf = (s: TelegramSetup) => new URL(s.start!).searchParams.get("start")!;

/** Every file under a folder, with its words. */
export function filesIn(dir: string): { path: string; text: string }[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((f) => {
    const path = join(dir, f.name);
    return f.isDirectory() ? filesIn(path) : f.isFile() && statSync(path).size < 5_000_000 ? [{ path, text: readFileSync(path, "utf8") }] : [];
  });
}
/** What is written to the console while `work` runs. */
export async function logged(work: () => Promise<void>): Promise<string> {
  const out: string[] = [];
  const was = { error: console.error, warn: console.warn, log: console.log };
  for (const k of ["error", "warn", "log"] as const) console[k] = (...x: unknown[]) => void out.push(x.map((y) => (y instanceof Error ? `${y.message}\n${y.stack}\n${JSON.stringify(y)}\n${String(y.cause)}` : typeof y === "string" ? y : JSON.stringify(y))).join(" "));
  try {
    await work();
  } finally {
    Object.assign(console, was);
  }
  return out.join("\n");
}
