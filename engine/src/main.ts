/*
  Starts the engine. The desktop shell runs it as a child process and reads one line from it:
    LINER_READY {"port":53121}
  Flags: --port <n> (0 picks a free one), --ui <dir> (serve the built app), --dev (a fixed
  token for the Vite dev server). The shell writes the token and keys as the first line on stdin
  (LINER_SECRETS=stdin; LINER_TOKEN by hand), and nothing the engine starts inherits them.

  A server's engine (contracts/src/servers.ts, server-mode.ts): LINER_SERVER=1, its home LINER_HOME (~/.liner-server unless
  set), run by a systemd user service on the person's Linux machine, or by hand:
    LINER_SERVER=1 LINER_HOME=/tmp/x node engine/src/main.ts
  Its token is <home>/token (0600, made the first time), never stdin, argv or the environment; it listens on 127.0.0.1 and on
  <home>/run/engine.sock; its stdin closing doesn't stop it; SIGTERM waits for the turns going (SERVER_DRAIN_MS, or
  LINER_DRAIN_MS for a test) before it quits. The usage ping, the update check, Liner MCP's listener and the Funnel are off.
*/
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { inspect } from "node:util";
import { createApi } from "./api.ts";
import { Routines } from "./routines.ts";
import { providers, Runtime } from "./runtime.ts";
import { startServer } from "./server.ts";
import { holdHome, Store } from "./store.ts";
import { Proxies } from "./proxy.ts";
import { DeviceLogs, listeningPorts, Terminals } from "./surfaces.ts";
import { Launcher } from "./launch.ts";
import { Watch } from "./watch.ts";
import { AgentTools, reachedLabels } from "./agent-tools.ts";
import { Designs } from "./designs.ts";
import { designCtx, resetWatches, turnReady } from "./canvas.ts";
import { Security } from "./security.ts";
import { Watcher } from "./security-watch.ts";
import { Addons } from "./addons.ts";
import { Offers } from "./offers.ts";
import { Bots } from "./bots.ts";
import { guardLog, Vault } from "./vault.ts";
import { Sources } from "./sources.ts";
import { DshHosts } from "./dsh-hosts.ts";
import type { PrItem, Thread } from "../../contracts/src/index.ts";
import { HOME_HELD, onlyOpened, ROUTINES_ON, SERVER_HOME, tripsSwitch } from "../../contracts/src/index.ts";
import { NO_BROWSER, ServerMode, serverSocket, serverToken } from "./server-mode.ts";
import { ServerApis } from "./server-models.ts";
import { serverPackage, Servers } from "./servers.ts";
import { BotBackups } from "./bot-backups.ts";
import { AlwaysOnKeeper } from "./always-on.ts";
import { Phones } from "./phones.ts";
import { PhoneListener } from "./phone/door.ts";
import { Instabox } from "./instabox/boxes.ts";
import { OwnSsh } from "./vps/own.ts";
import { DeskHelp } from "./desk/setup.ts";
import { Vps } from "./vps/vps.ts";
import { Trips } from "./trips.ts";
import { TripGuests } from "./trip-guest.ts";
import { Outside } from "./outside-tools.ts";
import { LinerMcp } from "./mcp-http.ts";
import { Computers, type Door } from "./computers.ts";
import { SshEnv } from "./ssh-env.ts";
import { Awake, worksHere } from "./awake.ts";
import { CompactAhead } from "./compact-ahead.ts";
import { clearOwn } from "./providers/agy-chat.ts";
import { dropMarks, firstLine, killLeft, linkHelpers, marksKept, secretsFrom, startedHere, sweepMarks, type Proc, takeSecrets, takeShell, withPath } from "./exec.ts";
import { devWaits } from "./providers/acp.ts";
import { goTaken } from "./headless/go.ts";
import { OwnCli } from "./own-cli.ts";
import { UsagePing, usageTarget } from "./usage-ping.ts";
import { BUNDLED } from "./paths.ts";
import { VERSION } from "./version.ts";

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? undefined : process.argv[i + 1];
};
const dev = process.argv.includes("--dev");
// A server's engine (server-mode.ts): its own home unless one is given, set before anything reads LINER_HOME.
const serving = process.env.LINER_SERVER === "1";
if (serving) process.env.LINER_HOME ||= join(homedir(), SERVER_HOME);
// A dev run only: shorter waits for Antigravity's quiet watchdog and silence hint (LINER_DEV_QUIET_MS, LINER_DEV_HINT_MS), for checks.
if (dev) devWaits(process.env);

// The Electron shell runs the engine on its own Node with ELECTRON_RUN_AS_NODE. Nothing the engine
// starts may inherit that: an agent's `npm run dev` on an Electron project would get a bare Node.
delete process.env.ELECTRON_RUN_AS_NODE;
// The token and the keys are the engine's alone. The shell writes them as the first line on stdin
// (LINER_SECRETS=stdin), never in the environment, which anything running as you can read with
// `ps eww`, agents included. An engine run by hand may still take LINER_TOKEN and LINER_KEYS;
// either way they're out of the environment before anything starts.
const handed = takeSecrets(process.env);
let secrets = handed;
/** By the app, that is, which opens its window as soon as this is up. */
let handedOver = false;
if (process.env.LINER_SECRETS === "stdin" && !serving) {
  const line = await firstLine(process.stdin);
  if (line === null) {
    console.error("[engine] The shell went away before it handed over the token.");
    process.exit(1);
  }
  secrets = secretsFrom(line);
  handedOver = true;
}
delete process.env.LINER_SECRETS;

// One engine to a home: a second (npm run dev beside the app) would write the first's sessions away (store.ts holdHome).
// It stops here, before it says it's ready, with a code the shell doesn't start it again for (desktop engine.ts).
let letGoHome = () => {};
try {
  // An engine still quitting (the app reopened at once, an update's restart) gets fifteen seconds to let go: the shell's
  // reaper ends a stuck one after ten.
  letGoHome = holdHome(undefined, 15_000);
} catch (e) {
  console.error(`[engine] ${e instanceof Error ? e.message : String(e)}`);
  process.exit(HOME_HELD);
}
process.once("exit", () => letGoHome());
const store = new Store();
// Anonymous usage counts (usage-ping.ts): only from the app's own engine, never a test's, a dev run's or one from source.
const pingTo = serving ? undefined : usageTarget({ env: process.env, home: store.home, dev, bundled: BUNDLED });
const ping = pingTo ? new UsagePing({ home: store.home, url: pingTo, version: VERSION, settings: () => store.settings }) : undefined;
if (ping) {
  store.counted = (r) => ping.add(r);
  store.on((e) => void (e.type === "settings" && e.settings.usagePing === false && ping.off()));
}
// The shell passes your login shell's PATH; without it, a Dock-launched app can't find agents.
// Helpers agents take for granted (ripgrep) go first on the PATH of everything the engine runs.
const env: NodeJS.ProcessEnv = linkHelpers(join(store.home, "bin"), withPath(process.env, process.env.LINER_PATH || process.env.PATH)).env;
// Where your shell hasn't said that PATH yet, this is the one it gave at the last launch. What it says now comes on the next line of
// stdin, and the first look at the tools waits for it (api.ts detect), and with that every session.
const shellKnown = secrets.shellSoon
  ? firstLine(process.stdin).then((line) => {
      takeShell(line, join(store.home, "bin"), env);
      // Read on, so its closing is heard (quit, below).
      process.stdin.resume();
    })
  : undefined;
const tools = new AgentTools(store, env);
const runtime = new Runtime(store, env, tools);
// Your add-ons: kept beside the engine's state, handed to each session's tool by the runtime, asked for through the agent tools.
const addons = new Addons(store.home);
runtime.addons = addons;
tools.addons = addons;
tools.host = runtime;
// Keys the shell read from the keychain, handed over once at launch and kept in memory only.
for (const [k, v] of Object.entries(secrets.keys)) if (v) runtime.keys.set(k, v);
for (const k of secrets.stuck ?? []) if (!runtime.keys.has(k)) runtime.stuckKeys.add(k);
// Vault's key, while nothing here was ever sealed: the shell keeps one when asked, and answers on the next line of stdin (desktop engine.ts).
const keepVaultKey = async () => {
  // The line before the answer is your shell's.
  await shellKnown;
  const said = firstLine(process.stdin);
  process.stdout.write("LINER_VAULT_KEEP\n");
  const line = await said;
  process.stdin.resume();
  return secretsFrom(line).vault ?? { why: "Liner Code couldn't keep Vault's key, so nothing was saved." };
};
// Vault (vault.ts): the person's secrets for their sessions' commands, and every known value out of what is shown, saved and logged.
// A server keeps none: they stay on the person's own computer.
const vault = new Vault(store, { handed: secrets.vault, keep: keepVaultKey, ...(serving ? { off: "Secrets stay on your own computer: this server keeps none." } : {}) });
vault.host = runtime;
vault.watch(runtime.keys);
vault.addonOf = (id) => {
  const name = addons.get(id)?.name;
  const m = addons.manifest(id);
  const url = m?.kind === "connection" && "server" in m && "http" in m.server ? URL.parse(m.server.http.url) : null;
  return name ? { name, ...(url ? { host: url.host } : {}) } : undefined;
};
runtime.vault = vault;
tools.vault = vault;
guardLog(vault.hide, (x) => inspect(x));
const terms = new Terminals(store, env);
const logs = new DeviceLogs(store, env);
const routines = new Routines(store, runtime, env);
// Keeping the default branch pulled waits while a session works in that checkout (one in its own worktree doesn't count).
const watch = new Watch(store, env, (path) => routines.busy || store.threads.some((t) => !t.worktree && (runtime.inFolder(t.id) || t.status === "running" || t.status === "waiting") && store.projects.some((p) => p.id === t.projectId && p.path === path)), (id, from, text, line) => runtime.tellPr(id, from, text, line));
const proxies = new Proxies(() => store.settings.language);
// A login the person said yes to waits there for its page, for one fetch.
vault.logins.holds = proxies;
// Designs live in each session's folder and the engine's; the runtime knows both the folder and the turn.
const designs = new Designs(store);
designs.cwdOf = (id) => tools.cwdOf(id);
designs.turnOf = (id) => tools.turnOf(id);
tools.designs = designs;
tools.filesUrl = (root) => proxies.files(root);
// Liner Design: what its modules (canvas.ts, lean.ts, buildlinks.ts, pictures.ts) are handed, for the api and the agent tools alike.
const design = designCtx(store, {
  env,
  cwdOf: (id) => tools.cwdOf(id) ?? folderOf(id),
  turnOf: (id) => tools.turnOf(id),
  filesUrl: (root) => proxies.files(root),
  proxyUrl: (port) => proxies.url(port),
  shot: (id, page, wait) => tools.shot(id, page, wait),
  designs,
  keys: runtime.keys,
  whoIs: (id, sidekick) => {
    const t = store.thread(id);
    return sidekick && t.sidekick ? runtime.labelOf(t.sidekick) : runtime.whoIs(id);
  },
  readOnly: (id) => runtime.readOnly(id),
  ask: (id, ask) => runtime.askLiner(id, ask),
});
tools.design = design;
// A turn's prompt waits for its designs' "as it was" copies when the disk can't clone them at once (canvas.ts turnReady).
runtime.beforeTurn = (id, turn) => turnReady(design, id, turn);
// Liner Security: its findings store and RPC; api.ts lends it the rest (bind), and the agent tools answer a scan's calls through it.
const security = new Security(store, env);
tools.security = security;
// The servers of each folder's .claude/launch.json: they stop when no one has looked for a while, and come back when you do.
const folderOf = (id: string) => {
  const t = store.thread(id);
  return t.worktree?.path ?? store.project(t.projectId).path;
};
const launch = new Launcher({
  env,
  emit: (e) => store.emit(e),
  cwdOf: folderOf,
  sessionsIn: (root) =>
    store.threads.flatMap((t) => {
      if (t.archived) return [];
      try {
        return folderOf(t.id) === root ? [{ id: t.id, busy: t.status === "running" || t.status === "waiting" || runtime.isRunning(t.id) }] : [];
      } catch {
        return [];
      }
    }),
  file: join(store.home, "servers-asleep.json"),
  short: (line, most) => vault.hider.short(line, most),
  holder: (port) => listeningPorts(env).then((l) => l.find((s) => s.port === port)?.process),
});
launch.watch();
// What the last engine left running when it crashed or was killed: stopped, if it's still what it started.
void launch.reap().catch((e) => console.error("[engine]", e));
tools.launch = launch;
const outside: { now?: Outside } = {};
// Ported DeepSeek Harness plugins' own programs: each in a process of its own, never in the engine.
const dsh = new DshHosts(addons, env, store.home);
// A folder that is here only for a session looked at in Imported is no project yet: an import opens nothing to them.
dsh.projects = () => [...store.projects.filter((p) => !p.imported).map((p) => p.path), ...store.threads.flatMap((t) => (t.worktree?.path && !onlyOpened(t, store.threads) ? [t.worktree.path] : []))];
// Bots: their work is made through the api's handlers (bound as it is made), and their chats call their tools through the agent tools.
const bots = new Bots(store, runtime, env);
tools.bots = bots;
// The API endpoints and OpenCode Go the person's Mac lets a server's bots use (server-models.ts), back from the last start before the tools are first looked at.
const apis = serving ? new ServerApis({ home: store.home, env, keys: runtime.keys }) : undefined;
if (apis) {
  apis.hide = (keys) => vault.alsoHide(keys);
  runtime.missing = (id) => apis.missing(id);
  runtime.lent = (agent) => apis.lent(agent);
  providers.opencode = apis.tool(providers.opencode);
  const endpoints = await apis.start();
  if (endpoints.length || store.settings.endpoints?.length) store.setSettings({ endpoints });
}
// A server's engine says what it is, and goes down only once the turns going have ended (server-mode.ts).
const serverMode = serving ? new ServerMode({ store, runtime, bots, env, version: VERSION, quit: () => quit(), apis }) : undefined;
if (serverMode) {
  bots.server = { name: serverMode.name, zone: serverMode.zone };
  tools.noBrowser = NO_BROWSER;
  if (Number(process.env.LINER_DRAIN_MS) > 0) serverMode.drainMs = Number(process.env.LINER_DRAIN_MS);
}
const extras: Parameters<typeof createApi>[3] = { ...(serving ? {} : { ownCli: new OwnCli(store.home, env) }), routines, terms, logs, proxies, tools, designs, design, launch, dsh, security, bots, vault, ...(shellKnown ? { shellKnown } : {}), windowFirst: handedOver, outside: { apply: () => outside.now?.apply() }, ...(serverMode ? { server: serverMode } : {}) };
const api = createApi(store, runtime, env, extras);
// "Make it an app": the card's Create starts a session of its own, through the same door the app uses.
const offers = new Offers({
  store,
  addons,
  createThread: (p) => api.call("thread.create", p) as Promise<Thread>,
  send: (id, text) => runtime.send(id, text),
  stop: (id) => runtime.stop(id),
  cwdOf: (id) => tools.cwdOf(id) ?? store.thread(id).worktree?.path ?? store.project(store.thread(id).projectId).path,
  whoIs: (id) => runtime.whoIs(id),
  readOnly: (id) => runtime.readOnly(id),
  turnOf: (id) => tools.turnOf(id),
});
extras.offers = offers;
// Add-ons someone else made, from GitHub or a folder: staged, checked, and added only on the card's yes.
const sources = new Sources(addons, env);
// The card for a connection names the agent tools installed here, as an agent's own add does (agent-tools.ts).
sources.reaches = () => reachedLabels(runtime.providerInfo);
sources.network = () => store.settings.addonNetwork ?? "ask";
extras.sources = sources;
tools.offers = offers;
outside.now = new Outside(store, api);
// A session an app starts runs at its tool's usual effort for its model, never a level the lead's profile names that the model lacks.
outside.now.usualEffort = (t) => {
  const r = runtime.resolve(t);
  return runtime.defaultEffortOf(r.provider, r.model) || undefined;
};
// Other computers that run Liner Code headless and report here (computers.ts), through Liner MCP's listener and its address.
const computers = new Computers({
  store,
  key: (name) => runtime.keys.get(name),
  env,
  // Asked while a computer that uses Go is shown, or starts a session (computers.ts goWord): a key opencode.ai turned away is said, and not started on.
  goTaken: (key) => goTaken(key),
  goModels: () => runtime.providerInfo.find((p) => p.id === "opencode")?.models ?? [],
  // One at Instabox that sleeps is woken by what the person sent it.
  waits: (id) => boxes?.waitsFor(id),
  shell: (target): boolean => environments.opens.can(target),
  door: (): Door => ({ on: mcp.on && mcp.port > 0, port: mcp.port, ...(mcp.tunnel.host ? { publicOrigin: `https://${mcp.tunnel.host}` } : {}) }),
  log: (line) => console.error(line),
});
extras.computers = computers;
// Environments added over SSH (ssh-env.ts): their own door on 127.0.0.1 and the tunnels this Mac keeps to them, never Liner MCP's listener.
// One at Instabox is reached another way (instabox/boxes.ts), here and below for the servers.
// A server added with its address and password is reached with a key and a config of Liner Code's own (vps/own.ts), here and below too.
const ownSsh = serving ? undefined : new OwnSsh(store.home);
const environments: SshEnv = new SshEnv({ computers, store, env, log: (line) => console.error(line), ...(ownSsh ? { own: ownSsh } : {}), get route() { return boxes?.route; } });
extras.environments = environments;
// An app's liner_start goes where the person's rule says (Settings.appSessionsOn): this Mac, or a computer of theirs.
outside.now.computers = computers;
// Liner MCP: apps outside Liner Code, through the stdio server and through a listener of their own (mcp-http.ts), each held to its level.
const mcp = new LinerMcp({ door: (req, res, rest, url) => computers.serve(req, res, rest, url), store, outside: outside.now, env, command: async () => ((await api.call("outside.info", {})) as { claude: string }).claude, runsOn: (id) => runtime.whoIs(id), runsOnRef: (id) => ((r) => `${r.provider}:${r.model}`)(runtime.resolve(store.thread(id))), secret: () => runtime.keys.get("mcp.webhook"), secretSent: () => vault.keyUses.given("mcp.webhook") });
extras.mcp = mcp;
// Your servers (servers.ts): the Mac's list, the tunnels it keeps, the moves it drives and the window's way to them
// (/remote/<id>/…). Not on a server's own engine.
const servers = serving ? undefined : new Servers({ home: store.home, env, own: ownSsh, move: bots.move, may: { of: (target) => computers.list().find((c) => c.ssh?.target === target), set: (id, p) => computers.update(id, p), gives: (may) => computers.gives(may), endpoints: () => store.settings.endpoints ?? [], go: () => computers.goKey().source !== "none" }, emit: (e) => store.emit(e), livesOn: (id) => store.bots.filter((b) => !b.retired && b.lives?.on === id).length, ownEpoch: (id) => ((b) => (b && !b.retired && !b.lives ? (b.epoch ?? 0) : undefined))(store.bots.find((x) => x.id === id)), heldFor: (id) => store.bots.filter((b) => !b.retired && b.lives?.on === id).map((b) => ({ id: b.id, name: b.name })), epochOf: (id) => store.bots.find((b) => b.id === id)?.epoch, livesAt: (id) => ((l) => (l?.state === "gone" ? l.on : undefined))(store.bots.find((x) => x.id === id && !x.retired)?.lives), ownNamed: (name, id) => store.bots.find((b) => b.id !== id && !b.retired && b.name.toLowerCase() === name.toLowerCase())?.name, log: (line) => console.error(line), get route() { return boxes?.route; } });
if (servers) {
  extras.servers = servers;
  // A key, an endpoint or a computer's switch changed: what the bots on the servers may use changed with it.
  store.on((e) => void ((e.type === "keys" || e.type === "settings" || e.type === "computers") && servers.given()));
}
// The person's computers at Instabox (instabox/): their account there, and each one woken only as it is used. Not on a server's own engine.
const boxes: Instabox | undefined = servers
  ? new Instabox({
      home: store.home,
      env,
      keys: runtime.keys,
      keysChanged: () => store.emit({ type: "keys", keys: [...runtime.keys.keys()] }),
      keeps: () => vault,
      language: () => store.settings.language,
      emit: (e) => store.emit(e),
      servers: () => servers,
      environments: () => environments,
      computers: () => computers,
      working: (id) => store.threads.some((t) => t.remote?.computerId === id && t.status === "running"),
      unfinished: (id) => store.threads.some((t) => t.remote?.computerId === id && (t.status === "running" || t.status === "waiting")),
      livesOn: (id) => store.bots.filter((b) => !b.retired && b.lives?.on === id).length,
      given: (id) => ((c) => [...(c?.opencodeGo ? ["OpenCode Go"] : []), ...(c?.endpoints ?? []).map((e) => store.settings.endpoints?.find((x) => x.id === e)?.label ?? e)])(computers.list().find((x) => x.id === id)),
      paused: () => bots.pause.on,
      packs: async () => Boolean(computers.packInfo() && (await serverPackage(env))),
      log: (line) => console.error(line),
    })
  : undefined;
if (boxes) extras.instabox = boxes;
// Bots that stay on with this Mac off (always-on.ts), and the phones they are reached from: the Mac's half (phones.ts), and on a server the door itself (phone/door.ts).
const alwaysOn = servers ? new AlwaysOnKeeper({ store, servers, bots, boxes: () => boxes, log: (line) => console.error(line) }) : undefined;
const phones = servers ? new Phones({ store, servers, boxes: () => boxes, log: (line) => console.error(line) }) : undefined;
const phoneDoor = serverMode ? new PhoneListener({ store, bots, call: (method, params) => api.call(method, params), computer: serverMode.name, env, standing: () => serverMode.botsNow(), draining: () => runtime.draining, hide: vault.hide, log: (line) => console.error(line) }) : undefined;
if (servers && phones) servers.shuts = (id) => phones.close({ serverId: id });
// A server of the person's own added with its address and password (vps/): the runs above put Liner Code there. Not on a server's own engine.
const vps = servers && ownSsh ? new Vps({ own: ownSsh, env, store, computers: () => computers, environments: () => environments, servers: () => servers, alwaysOn: () => alwaysOn, log: (line) => console.error(line) }) : undefined;
if (vps) extras.vps = vps;
// The bots' computers on the servers: set up from here, and signed in to from this computer's Vault (desk/setup.ts).
const deskHelp = serving ? undefined : new DeskHelp({ desks: () => bots.desks, vault: () => vault, env, ...(servers ? { servers: () => servers } : {}), environments: () => environments, ...(ownSsh ? { own: ownSsh } : {}) });
if (deskHelp) extras.deskHelp = deskHelp;
Object.assign(extras, { ...(alwaysOn ? { alwaysOn } : {}), ...(phones ? { phones } : {}), ...(phoneDoor ? { phoneDoor } : {}) });
// Sessions that go on on a server and come back: this Mac's half (trips.ts), and on a server the guests it runs (trip-guest.ts).
const trips = servers ? new Trips({ store, runtime, servers, env, vault, on: tripsSwitch(process.env), settingUp: (id) => Boolean(runtime.settingUp?.(id)) }) : undefined;
if (servers && trips) {
  extras.trips = trips;
  servers.trips = trips;
}
const guests = serverMode ? new TripGuests({ store, runtime, prepare: (p) => bots.move.prepare(p), facts: () => serverMode.facts(), env, on: tripsSwitch(process.env) }) : undefined;
if (guests) extras.guests = guests;
if (servers) bots.move.listed = (id) => servers.has(id);
// The backups on this Mac of the bots that live on servers (bot-backups.ts). None on a server's own engine.
const backups = servers ? new BotBackups({ store, servers, move: bots.move, emit: (e) => store.emit(e), log: (line) => console.error(line) }) : undefined;
if (servers && backups) {
  servers.copies = backups;
  bots.move.deleted = (id) => backups.drop([id]);
}

// In dev the token is written where the Vite dev server can read it; the shell passes its own. A server's is its 0600 file.
const token = serving ? serverToken(store.home) : secrets.token || (dev ? "liner-dev" : randomBytes(24).toString("hex"));
if (dev) writeFileSync(join(store.home, "dev-token"), token);

const server = await startServer({
  store,
  api,
  token,
  port: Number(arg("port") ?? 0),
  ui: arg("ui"),
  snapshot: api.hello,
  // Routines switched off: a webhook finds nothing (404) and fires nothing.
  hooks: ROUTINES_ON ? (id, key, body, headers) => routines.webhook(id, key, body, headers) : undefined,
  surface: (key, tool, args, gone) => {
    const threadId = key ? tools.threadOf(key) : undefined;
    return threadId ? tools.call(threadId, tool, args, gone) : null;
  },
  outside: (key, tool, args, gone, client) => (outside.now?.allows(key) ? mcp.callStdio(client, tool, args, gone) : null),
  knows: { surface: (key) => Boolean(key && tools.threadOf(key)), outside: (key) => Boolean(outside.now?.allows(key)) },
  check: { open: (t) => tools.checkOpen(t), page: (t) => tools.checkPage(t), call: (t, b) => tools.checkCall(t, b), report: (t, b) => tools.checkReport(t, b as never), settle: (t) => tools.checkSettle(t) },
  dsh: (token, rest, search, req, res) => dsh.serve(token, rest, search, req, res),
  promo: (rest, req, res) => runtime.promo.serve(rest, req, res),
  // A bot's wait ended by its command on this Mac, with the wait's own key (bot-wakes.ts).
  wake: { knows: (id, key) => bots.wakes.knows(id, key), woke: (id, said) => bots.wakes.woke(id, said) },
  // The person's browser, back from signing in to Composio (apps-composio/account.ts).
  signedIn: (q) => bots.apps.back(q),
  desk: bots.desks,
  voice: (file) => api.voice(file),
  // No window left: every canvas and design watch goes, and the windows that come back watch again as they open their designs.
  alone: () => (resetWatches(design), designs.unwatchAll()),
  // A server's engine answers the Mac's tunnel on a socket in a 0700 folder of its home (server-mode.ts).
  ...(serving ? { socket: serverSocket(store.home) } : {}),
  // The window reaching one of the Mac's servers, its token checked first (servers.ts proxy).
  // One at Instabox may be asleep, and then shows what was last known of it (instabox/boxes.ts remote).
  ...(servers ? { remote: (req, res, id, rest) => void (boxes?.remote(req, res, id, rest) || servers.proxy(req, res, id, rest)) } : {}),
});
tools.url = `http://127.0.0.1:${server.port}`;
bots.apps.account.door = tools.url;
// Where a bot's wait scripts read the port as they run, so their command still works after it changes (bot-wakes.ts).
try {
  bots.wakes.writePort(server.port);
} catch (e) {
  console.error("[wakes] port", e);
}
// The promo's model reaches Liner Code's site through this engine, which alone holds the voucher (promo.ts).
runtime.promo.url = tools.url;
outside.now.url = tools.url;
// Where a ported plugin's tools bring your agents' calls (dsh-mcp.ts).
dsh.url = tools.url;
// The engine's own ports, which an app's picture is never taken of, whatever a dev server printed (library.ts).
if (api.library) api.library.enginePorts = () => [server.port, mcp.port].filter((p) => p > 0);
outside.now.apply();
// Its own listener (and the tunnel you picked) only while apps are let in; never on a server, which listens beyond loopback on nothing.
if (!serving) void mcp.apply().catch((e) => console.error("[mcp]", e));
// Scan new PRs (Settings › Source control): looks at the open pull requests now and then while a window is open, and scans a new one.
const watcher = new Watcher(security, { listPrs: async () => ((await api.call("worklists.prs", { state: "open" })) as { items: PrItem[] }).items, windows: () => server.windows() > 0 });
watcher.start();
// A long, quiet session is compacted a little before its cache runs out, where the person turned that on (compact-ahead.ts).
const ahead = new CompactAhead(store, runtime);
// No idle sleep while a session or a routine run works. Not for another computer's mirror: it works there, and one left
// running when that computer fell asleep would keep this Mac awake for good.
const awake = new Awake(store, () => routines.busy || worksHere(store.threads));
// What an engine that died hard (a crash, a SIGKILL) left running, found by the markers in its folder, ends before anything here
// starts again; the markers of an engine that still runs (another copy of the app) are left alone (exec.ts sweepMarks).
const swept = sweepMarks().then(
  (r) => void ((r.ended || r.left.length) && console.error(`[engine] ended ${r.ended} process${r.ended === 1 ? "" : "es"} an engine that stopped left running${r.left.length ? `; still running: ${r.left.map((p) => p.command).join(", ")}` : ""}`)),
  (e) => console.error("[engine] marker sweep:", e),
);
// What it ran agy on goes too, once nothing runs on it any more: the person's list of servers is there (agy-chat.ts clearOwn).
void swept.then(() => clearOwn(store.home)).catch((e) => console.error("[engine] agy's folders:", e));
void Promise.all([api.ready, swept]).then(() => {
  // Sessions stopped mid-turn when Liner Code last quit or crashed carry on, now that the tools are known.
  offers.resume(runtime.continueAfterRestart());
  // On a server, those of the person's Mac that waited or were cut too (trip-guest.ts).
  guests?.start();
  void phoneDoor?.start();
  // Then the bots: work cut off is briefed or ended, what came back is given, the lines move (bots.ts start).
  bots.start();
  // No window tells a server's engine that there is internet (net.online goes to the Mac's own), so what waited in a queue as the
  // last engine went down would wait out the silence first: said here, now that the tools are known and the bots have started.
  if (serving) runtime.net.tell(true);
  // Switched off, no schedule ticks and no GitHub watch polls; what's saved stays as it is.
  if (ROUTINES_ON) routines.start();
  watch.start();
  // A server is updated from the Mac (servers.update), never by itself.
  if (!serving) api.updates.start();
  api.maintenance.start();
  ping?.start();
  awake.start();
  ahead.start();
  computers.start();
  vps?.begin();
  void environments.start().catch((e) => console.error("[environments]", e));
  // Before any server is asked: a bot the last engine stopped in the middle of waking from its backup sleeps again.
  void backups?.start();
  servers?.start();
  boxes?.start();
  trips?.start();
  alwaysOn?.start();
  vps?.resume();
  phones?.start();
});

process.stdout.write(`LINER_READY ${JSON.stringify({ port: server.port, home: store.home })}\n`);

/** How long launch.json servers and plugins' programs get to go by themselves when Liner Code quits, before SIGKILL. */
const QUIT_WAIT = 1500;
let quitting = false;
const quit = () => {
  if (quitting) return;
  quitting = true;
  // However the waits below go, the engine is gone in a few seconds: then what it marked may still run, so its markers stay for
  // the next engine to end (exec.ts sweepMarks).
  let seen: Proc[] = [];
  void startedHere().then((x) => (seen = x), () => {});
  setTimeout(() => (marksKept(), killLeft(seen), process.exit(0)), QUIT_WAIT + 2500);
  // Each on its own, so one that fails (the last save, on a full disk) doesn't leave the rest undone
  // and the engine running with nothing to stop it: its signal has been sent, and its stdin has closed.
  const waits: Promise<void>[] = [];
  const steps = [() => waits.push(dsh.stopAll(QUIT_WAIT)), () => waits.push(mcp.stop()), () => computers.stop(), () => vps?.stop(), () => boxes?.stop(), () => environments.stop(), () => alwaysOn?.stop(), () => phones?.stop(), () => trips?.stop(), () => guests?.stop(), () => phoneDoor && waits.push(phoneDoor.stop()), () => backups?.stop(), () => servers?.stop(), () => awake.stop(), () => ahead.stop(), () => routines.stop(), () => bots.wakes.stop(), () => waits.push(bots.telegram.stop()), () => waits.push(bots.apps.stop()), () => waits.push(bots.desks.stop()), () => deskHelp?.stop(), () => vault.stop(), () => watch.stop(), () => api.updates.stop(), () => api.maintenance.stop(), () => terms.closeAll(), () => waits.push(launch.quit(QUIT_WAIT)), () => design.close(), () => proxies.closeAll(), () => logs.stopAll(), () => waits.push(runtime.shutdown()), () => apis?.stop(), () => api.library?.close(), () => store.keepStreaming(), () => store.flush(), () => server.close()];
  for (const step of steps) {
    try {
      step();
    } catch (e) {
      console.error("[engine]", e);
    }
  }
  // Servers and programs asked to stop get a moment to, then what's left of their groups is killed (SIGKILL), then out.
  // All of it ended: this engine's markers go with it. What no close was waited on for (one started ahead of a message, a listing) and
  // still runs, frozen say, goes here.
  void Promise.allSettled(waits).then(() => (killLeft(seen), dropMarks(), process.exit(0)));
};
// A server's engine waits for the turns going first (systemd's stop and restart send SIGTERM); a second signal quits at once.
let signalled = false;
const stop = () => {
  if (serverMode && !signalled) {
    signalled = true;
    return void serverMode.drain();
  }
  quit();
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
// The shell holds our stdin; when it goes away, so do we. A server's engine has no shell: its stdin may close at any time.
if (!dev && !serving) process.stdin.on("end", quit).resume();
process.on("uncaughtException", (e) => console.error("[engine]", e));
process.on("unhandledRejection", (e) => console.error("[engine]", e));
