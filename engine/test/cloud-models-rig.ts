/*
  A cloud computer for the tests of what its sessions run on (cloud-models-*.test.ts): Liner headless's daemon against a fake Mac door and a
  fake model API, with stand-ins for OpenCode, Claude Code and Codex. Not a test file itself.
*/
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { COMPUTERS_PATH, type ComputerConfig, type ComputerFacts, type ComputerTool, type InboxCommand } from "../../contracts/src/computers.ts";
import type { ModelInfo, ProviderInfo } from "../../contracts/src/index.ts";
import { Computers } from "../src/computers.ts";
import { startDaemon, type Daemon, type DaemonOptions } from "../src/headless/daemon.ts";
import { filesOf, writeJson } from "../src/headless/home.ts";
import { GO_PATH } from "../src/headless/relay.ts";
import { claude } from "../src/providers/claude.ts";
import { codex } from "../src/providers/codex.ts";
import type { OpenOptions } from "../src/providers/types.ts";
import { Store } from "../src/store.ts";
import { fakeDoor, until, type FakeDoor } from "./headless-fake-door.ts";
import { tmpdir } from "./temp.ts";

export const temp = (n: string) => realpathSync(mkdtempSync(join(tmpdir(), `lc-cloud-${n}-`)));
export const GO_EXPIRED = JSON.stringify({ type: "error", error: { type: "AuthError", message: "This API key has expired. Create a new one." } });

/*
  An endpoint's address as the person has it: a service of its own, not one on this computer, which is another thing to a cloud computer
  (go.ts unasked). What the relay asks of "https://p1234.model.test" goes to port 1234 here.
*/
const asked = globalThis.fetch;
globalThis.fetch = ((to: Parameters<typeof fetch>[0], o?: RequestInit) => asked(typeof to === "string" ? to.replace(/^https:\/\/p(\d+)\.model\.test/, "http://127.0.0.1:$1") : to, o)) as typeof fetch;
export const asService = (url: string) => url.replace(/^http:\/\/127\.0\.0\.1:(\d+)/, "https://p$1.model.test");

/** A model API on 127.0.0.1: each key in `bad` is answered with its status and body, any other with a good answer. */
export async function api() {
  const bad = new Map<string, { status: number; body: string }>();
  const server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const no = bad.get(String(req.headers.authorization ?? "").replace(/^Bearer /, ""));
      res.writeHead(no?.status ?? 200, { "content-type": "application/json" }).end(no?.body ?? '{"ok":true}');
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, bad, close: () => (server.closeAllConnections(), server.close()) };
}

/**
  An OpenCode 2 that lists Go's models once it is signed in to Go, by the alphabet as the real one's `models` does; it runs no session. Its
  `models` waits while there is a file `hold` in its home, and fails while there is one called `broken`.
*/
export const OPENCODE = '#!/bin/sh\ncase "$1" in --version) echo "2.4.3";; models) while [ -f "$HOME/hold" ]; do sleep 0.05; done; if [ -f "$HOME/broken" ]; then echo "no way out" >&2; exit 1; fi; if grep -q opencode-go "$XDG_DATA_HOME/opencode/auth.json" 2>/dev/null; then echo "opencode-go/beam-contributor"; echo "opencode-go/kimi-k3"; fi;; *) exit 1;; esac\n';

export type World = { root: string; home: string; door: FakeDoor; d: Daemon; env: NodeJS.ProcessEnv; up: Awaited<ReturnType<typeof api>>; /** `keep`: its API stays, for the daemon started again. */ down: (keep?: boolean) => Promise<void> };
/** A daemon paired with a fake Mac, with the endpoint "fw" and Go both going to the fake API. `install`: programs on its PATH, each leaving a mark when it is started. */
export async function world(name: string, config: Partial<ComputerConfig> = {}, more: { install?: string[]; env?: NodeJS.ProcessEnv; root?: string; up?: World["up"]; daemon?: Partial<DaemonOptions>; /** Not waited until its OpenCode is ready. */ early?: true } = {}): Promise<World> {
  const up = more.up ?? (await api());
  const root = more.root ?? temp(name);
  const home = join(root, ".liner-headless");
  for (const d of ["bin", "tools", "marks"]) mkdirSync(join(root, d), { recursive: true });
  const program = (file: string, text: string) => (writeFileSync(file, text), chmodSync(file, 0o755));
  program(join(root, "bin", "opencode"), OPENCODE);
  for (const t of more.install ?? []) program(join(root, "tools", t), `#!/bin/sh\ntouch "${join(root, "marks", t)}"\necho 9.9.9\n`);
  const door = await fakeDoor({ config: { endpoints: [{ id: "fw", label: "Fireworks", url: asService(up.url), protocol: "chat", models: ["accounts/fireworks/models/glm-5p4", "tide-2"] }], keys: { "endpoint.fw": "fw-real-key-1234", "opencode-go": "go-real-key-1234" }, opencodeGo: true, access: "edits", ...config } });
  writeJson(join(home, "pairing.json"), { to: door.url, computerId: "cmp_test", key: door.key, name: "main", pairedAt: 1 });
  const env: NodeJS.ProcessEnv = { PATH: `${join(root, "tools")}:/usr/bin:/bin`, HOME: root, LINER_HOME: home, LINER_BIN_OPENCODE: join(root, "bin", "opencode"), ...more.env };
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  const d = await startDaemon({ home, env, goApi: up.url, freemem: 8 * 1024 ** 3, npm: async () => ({ code: 1, stderr: "" }), waits: { min: 30, max: 200, gather: 10 }, lookMs: 40, ...more.daemon });
  // OpenCode is fetched only once an endpoint or Go is on.
  if (!more.early && (door.config.endpoints.length || door.config.opencodeGo)) await until(() => d.runners.states.get("opencode")?.state === "ready", 8000, "OpenCode");
  return { root, home, door, d, env, up, down: async (keep) => (await d.quit(), await door.close(), keep || up.close()) as unknown as void };
}
export const factsOf = (w: World): ComputerFacts | undefined => w.door.pushes.findLast((p) => p.facts)?.facts;
export const tool = (w: World, id: string): ComputerTool | undefined => factsOf(w)?.tools?.find((t) => t.id === id);
/** A command of the Mac's, run there. */
export const sent = async (w: World, c: InboxCommand | Omit<Extract<InboxCommand, { kind: "start" | "send" }>, "id">) => {
  const id = `c_${Math.random().toString(36).slice(2)}`;
  w.door.inbox.push({ ...c, id } as InboxCommand);
  await until(() => w.door.acks.some((a) => a.includes(id)), 15_000, "the command to be run");
};
export const errorOf = (w: World, id: string) => (w.d.store.timeline(id).find((x) => x.kind === "error") as { message: string } | undefined)?.message ?? "";
/** A model's call through the relay, as OpenCode's own would be. */
export const calls = async (w: World, name: string) => {
  const token = name === GO_PATH ? (JSON.parse(readFileSync(filesOf(w.home).goAuth, "utf8")) as Record<string, { key: string }>)["opencode-go"].key : w.d.keys.get(`endpoint.${name}`)!;
  await (await fetch(`${w.d.relay.addressOf(name)}/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: "{}" })).text();
};

/** Claude Code and Codex as the engine would find them, without their programs: what each session is opened with is kept, and a turn answers, works until it is stopped when its words begin with Hold, or has its sign-in refused when they begin with Refuse. */
export function signInStandIns(t: { after: (f: () => void) => void }) {
  const opened: { id: string; o: OpenOptions }[] = [];
  const turns: { id: string; text: string; stopped?: boolean }[] = [];
  const models = (ids: string[]): ModelInfo[] => ids.map((id, i) => ({ id, label: id.toUpperCase(), description: "", ...(i === 1 ? { isDefault: true } : {}) }));
  for (const [p, id, ids] of [[claude, "claude", ["claude-sonnet-5-5", "claude-opus-5-6"]], [codex, "codex", ["gpt-6"]]] as const) {
    const was = { ...p };
    t.after(() => {
      for (const k of Object.keys(p) as (keyof typeof p)[]) if (!(k in was)) delete p[k];
      Object.assign(p, was);
    });
    p.detect = async (): Promise<ProviderInfo> => ({ id, label: id, available: true, adapter: true, login: "", signedIn: true, models: models([...ids]), modelsFrom: "builtin", supports: { approvals: true, resume: true, effort: false, plan: false } });
    p.models = async () => models([...ids]);
    p.limits = async () => null;
    p.warms = () => false;
    p.open = (o: OpenOptions) => {
      opened.push({ id, o });
      return {
        close: async () => {},
        turn: async (text: string, sink: { text: (s: string) => void; session: (s: string) => void; error: (s: string) => void }, signal: AbortSignal) => {
          const turn: { id: string; text: string; stopped?: boolean } = { id, text };
          turns.push(turn);
          sink.session(`${id}-1`);
          if (/^Hold/.test(text)) await new Promise<void>((r) => (signal.aborted ? r() : signal.addEventListener("abort", () => ((turn.stopped = true), r()), { once: true })));
          else if (/^Refuse/.test(text)) sink.error("API Error: 401 authentication_error: the sign-in was refused");
          else sink.text("Done.");
        },
      };
    };
  }
  return { opened, turns };
}
export const signIn = (root: string, id: "claude" | "codex") => {
  const file = id === "claude" ? join(root, ".claude", ".credentials.json") : join(root, ".codex", "auth.json");
  mkdirSync(join(file, ".."), { recursive: true });
  // Nothing reads it: its being there is all that is looked at.
  writeFileSync(file, "not json, never read");
  return file;
};


/**
  This Mac's real half (engine/src/computers.ts) and the real daemon it paired, over its real door: what one hands out the other runs. The
  computer may use the endpoint "fw" alone. `boot` starts its Liner, `hold` makes its OpenCode wait to be ready until `go`, and `later` moves this Mac's clock on.
*/
export async function macAndBox(t: { after: (f: () => unknown) => void }, name: string, daemon: Partial<DaemonOptions> = {}, /** Programs on its PATH, as `world` has them. */ install: string[] = []) {
  const up = await api();
  const store = new Store(temp(`${name}-mac`));
  store.setSettings({ endpoints: [{ id: "fw", label: "Fireworks", url: asService(up.url), protocol: "chat", models: ["tide-2"] }] });
  let skew = 0;
  const computers = new Computers({ store, key: (n) => (n === "endpoint.fw" ? "fw-real-key-1234" : undefined), door: () => ({ on: false, port: 0 }), env: { HOME: store.home }, inboxWaitMs: 300, now: () => Date.now() + skew });
  const server = createServer((q, r) => ((u) => void computers.serve(q, r, u.pathname.slice(COMPUTERS_PATH.length), u))(new URL(q.url!, "http://127.0.0.1")));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const to = `http://127.0.0.1:${(server.address() as { port: number }).port}${COMPUTERS_PATH}`;
  const { computerId, key } = (await (await fetch(`${to}/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: computers.pairCode("main"), name: "main", facts: {} }) })).json()) as { computerId: string; key: string };
  computers.update(computerId, { endpoints: ["fw"], access: "edits" });
  const root = temp(name);
  const home = join(root, ".liner-headless");
  const opencode = join(root, "bin", "opencode");
  mkdirSync(join(root, "bin"));
  writeFileSync(opencode, OPENCODE);
  chmodSync(opencode, 0o755);
  mkdirSync(join(root, "tools"));
  for (const x of install) (writeFileSync(join(root, "tools", x), "#!/bin/sh\necho 9.9.9\n"), chmodSync(join(root, "tools", x), 0o755));
  writeJson(join(home, "pairing.json"), { to, computerId, key, name: "main", pairedAt: 1 });
  const box: { d?: Daemon } = {};
  t.after(async () => {
    rmSync(join(root, "hold"), { force: true });
    await box.d?.quit();
    computers.stop();
    server.closeAllConnections();
    server.close();
    up.close();
  });
  return {
    store, computers, computerId, up, root,
    get d() { return box.d!; },
    boot: async () => {
      await box.d?.quit();
      box.d = await startDaemon({ home, env: { PATH: `${join(root, "tools")}:/usr/bin:/bin`, HOME: root, LINER_HOME: home, LINER_BIN_OPENCODE: opencode }, goApi: up.url, freemem: 8 * 1024 ** 3, npm: async () => ({ code: 1, stderr: "" }), waits: { min: 30, max: 200, gather: 10 }, lookMs: 40, ...daemon });
    },
    quit: async () => (await box.d?.quit(), (box.d = undefined)),
    hold: () => writeFileSync(join(root, "hold"), ""),
    go: () => rmSync(join(root, "hold"), { force: true }),
    later: (ms: number) => void (skew += ms),
    /** A session started there on "fw", as its mirror here. */
    start: async (message: string) => (await computers.startFor({ computerId, message, title: message, folder: "x", agent: "opencode.fw:tide-2" }))!,
    waits: () => computers.pending(computerId),
    /** What was said in a session there, in order: each message that went, and each that didn't. */
    said: (threadId: string) => (box.d!.store.threads.some((x) => x.id === threadId) ? box.d!.store.timeline(threadId).flatMap((x) => (x.kind === "user" ? [x.text] : x.kind === "notice" && /wasn't sent|didn't start/.test(x.text) ? [`not sent: ${/What you wrote: (.*)$/s.exec(x.text)?.[1]}`] : [])) : undefined),
  };
}
