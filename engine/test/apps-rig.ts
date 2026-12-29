/*
  What the tests of bots' apps share: a stand-in Composio (composio-fake.ts), and the engine's API over a real store, runtime and Vault
  as main.ts wires them, with its own door on a port, so a browser comes back from a sign-in as it really does. Everything waits a
  moment where the app waits seconds. `again` is the engine starting anew on the same home, as after a crash.
*/
import { randomBytes } from "node:crypto";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { AppAskItem, AppOfferItem, AppsStatus, AppUseItem, Bot, EngineEvent, Item } from "../../contracts/src/index.ts";
import { AgentTools, type McpResult } from "../src/agent-tools.ts";
import { createApi } from "../src/api.ts";
import { Bots } from "../src/bots.ts";
import { Runtime } from "../src/runtime.ts";
import { startServer } from "../src/server.ts";
import { Store } from "../src/store.ts";
import { Vault } from "../src/vault.ts";
import { face, fake, info, tick, until, type Work } from "./bots-stand-in.ts";
import { composioFake, fakeKey, type ComposioFake } from "./composio-fake.ts";

export { fakeKey, tick, until };
export type AskCard = Extract<Item, AppAskItem>;
export type OfferCard = Extract<Item, AppOfferItem>;
export type UseLine = Extract<Item, AppUseItem>;
export type Opts = { composio?: ComposioFake; fake?: Parameters<typeof composioFake>[0]; home?: string; key?: string; server?: true; vault?: false; start?: false; work?: Work };

export async function rig(o: Opts = {}) {
  const co = o.composio ?? (await composioFake(o.fake));
  const home = o.home ?? realpathSync(mkdtempSync(join(tmpdir(), "lc-apps-")));
  const key = o.key ?? randomBytes(32).toString("base64");
  const events: EngineEvent[] = [];
  const f = fake(o.work);
  const engine = async () => {
    const store = new Store(home);
    if (!store.settings.botDefaults) store.setSettings({ botDefaults: { askOnce: false } });
    const env = { PATH: "/usr/bin:/bin", LINER_CHROME: "none", LINER_COMPOSIO_URL: co.url };
    const tools = new AgentTools(store, env);
    const runtime = new Runtime(store, env, tools);
    tools.host = runtime;
    runtime.providerInfo = [info("claude", ["claude-opus-5-5"])];
    if (o.vault !== false) {
      const vault = new Vault(store, o.server ? { off: "This server keeps none." } : { handed: { key } });
      vault.host = runtime;
      vault.watch(runtime.keys);
      runtime.vault = vault;
      tools.vault = vault;
    }
    const bots = new Bots(store, runtime, env, false);
    tools.bots = bots;
    if (o.server) bots.server = { name: "harbor", zone: "UTC" };
    const { apps } = bots;
    apps.wait = { first: 15, most: 40, for: 1500 };
    apps.client.callMs = 400;
    apps.client.openMs = 800;
    apps.client.againMs = 10;
    const api = createApi(store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, bots, tools, vault: runtime.vault } as never);
    const call = <T>(method: string, params: unknown = {}) => api.call(method, params) as Promise<T>;
    store.on((x) => void events.push(structuredClone(x)));
    const door = await startServer({ store, api, snapshot: api.hello, token: "test-token", port: 0, signedIn: (q: URLSearchParams) => apps.back(q) } as never);
    tools.url = `http://127.0.0.1:${door.port}`;
    apps.account.door = tools.url;
    if (o.start !== false) bots.start();
    return { store, runtime, bots, api, call, apps, tools, door, vault: runtime.vault as Vault };
  };
  const e = await engine();
  let dead = false;
  const r = {
    co,
    home,
    key,
    events,
    texts: f.texts,
    opened: f.opened,
    f,
    ...e,
    make: (name = "Keel") => r.call<Bot>("bots.create", { name, face, agent: "@claude:claude-opus-5-5", job: "Look after my mail." }),
    bot: (id: string) => r.store.bot(id),
    status: () => r.call<AppsStatus>("apps.status"),
    /** Signed in as the person would: the page opens, they say yes there, and their browser comes back. */
    async signedIn() {
      const { url } = await r.call<{ url: string }>("apps.signIn");
      const back = await fetch(co.authorize(url));
      return { url, page: await back.text(), status: back.status };
    },
    /** An account by key, and these apps connected, each for these bots. */
    async withApps(apps: Record<string, Bot[]>) {
      if ((await r.status()).account !== "on") await r.call("apps.key", { key: fakeKey() });
      for (const [slug, bots] of Object.entries(apps)) {
        co.connected.add(slug);
        await r.call("apps.connect", { slug });
        await r.call("apps.set", { slug, bots: bots.map((b) => b.id) });
      }
      co.calls.splice(0);
    },
    /** A tool of the bot's from its own chat, as its MCP server passes it on. */
    async tool(b: Bot, name: string, args: Record<string, unknown>, gone?: AbortSignal) {
      const x: McpResult = await r.tools.call(b.threadId, name, args, gone);
      return { said: x.content.map((c) => (c.type === "text" ? c.text : "")).join("\n"), bad: x.isError === true };
    },
    use: (b: Bot, tool: string, input: Record<string, unknown>, why = "You asked for it") => r.tool(b, "app_use", { tool, input, why }),
    items: (b: Bot) => r.store.timeline(b.threadId),
    asks: (b: Bot) => r.items(b).filter((x): x is AskCard => x.kind === "appask"),
    offers: (b: Bot) => r.items(b).filter((x): x is OfferCard => x.kind === "appoffer"),
    uses: (b: Bot) => r.items(b).filter((x): x is UseLine => x.kind === "appuse"),
    press: (b: Bot, itemId: string, yes = true, again?: true) => r.call<{ ok: true; url?: string }>("apps.answer", { threadId: b.threadId, itemId, yes, ...(again ? { again } : {}) }),
    /** What a bot's model was told, over all its turns. */
    told: () => f.texts.map((t) => t.text).join("\n---\n"),
    /** The engine stopped as by a crash: nothing of it is told, waited for or saved from here. */
    crash() {
      if (dead) return;
      dead = true;
      r.door.close();
      r.apps["pending"] = undefined;
      r.apps["keep"] = () => {};
      r.apps["item"] = () => {};
      r.store.flush();
    },
    /** It starts anew on what is on the disk. */
    async again() {
      r.crash();
      dead = false;
      Object.assign(r, await engine());
    },
    async end() {
      r.door.close();
      await r.apps.stop();
      await r.runtime.shutdown();
      if (!o.composio) await co.close();
      f.restore();
    },
  };
  return r;
}
export type Rig = Awaited<ReturnType<typeof rig>>;
