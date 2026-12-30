/*
  What the bots' tests share: the engine's API over a real store and runtime, with the bots wired as main.ts wires them,
  Claude Code faked (each turn runs what the test gives it for the folder it works in, and records what it was told), and a
  throwaway git repository with one commit. `boot` again on the same home stands for a restart.
*/
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Bot, BotGroup, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { Bots } from "../src/bots.ts";
import { run } from "../src/exec.ts";
import type { OpenOptions, Provider, TurnSink } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";

export const info = (id: ProviderInfo["id"], models: string[]): ProviderInfo => ({ id, label: id, available: true, adapter: true, login: "", models: models.map((m) => ({ id: m, label: m, description: "" })), supports: { approvals: true, resume: true, effort: true, plan: true } });
export const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
export async function until(ok: () => boolean, what: string, tries = 600) {
  for (let i = 0; i < tries && !ok(); i++) await tick();
  assert.ok(ok(), what);
}

/** Waits for `p`, failing in words after `ms`: a wait that never ends fails the test rather than hanging it. */
export async function within<T>(p: Promise<T>, what: string, ms = 8000): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([p, new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error(`Waited too long for ${what}`)), ms)))]);
  } finally {
    clearTimeout(timer);
  }
}

export const who = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };
export const git = async (cwd: string, ...args: string[]) => {
  const r = await run("git", ["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd, env: { ...process.env, ...who } });
  assert.equal(r.code, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
};

/** A turn of the fake tool: `cwd` is the folder it runs in, `o` what it was opened with. */
export type Work = (text: string, sink: TurnSink, signal: AbortSignal, cwd: string, o: OpenOptions) => Promise<void> | void;

/** Claude Code, faked for every test in the file until restore: `work` answers each turn. */
export function fake(work: Work = (_t, sink) => sink.text("Done.")) {
  const texts: { cwd: string; text: string }[] = [];
  const opened: OpenOptions[] = [];
  const p: Provider = {
    id: "claude",
    detect: async () => info("claude", ["claude-opus-5-5"]),
    open: (o) => {
      opened.push(o);
      return {
        close() {},
        turn: async (text, sink, signal) => {
          texts.push({ cwd: o.cwd, text });
          await f.work(text, sink, signal, o.cwd, o);
        },
      };
    },
  };
  const f = {
    work,
    texts,
    opened,
    // Not the real Claude Code back: a turn an engine still had on its way (a brief after a check failed early) would start
    // it, on this Mac's own account, and keep the test running. The engines booted meanwhile stop, and any later open fails.
    restore: () => {
      providers.claude = putAway;
      for (const e of booted.splice(0)) {
        // Nor the next test's fake: work still being set up here would run there, and take the gate that test opens for its own.
        e["openForTurn"] = () => Promise.reject(new Error("This engine's test has ended."));
        void e.shutdown().catch(() => {});
      }
    },
  };
  providers.claude = p;
  return f;
}
/** What stands in for Claude Code between fakes: it never opens. */
const putAway: Provider = {
  id: "claude",
  detect: async () => info("claude", ["claude-opus-5-5"]),
  open: () => {
    throw new Error("Claude Code is faked in these tests, and this test has ended.");
  },
};
/** The runtimes booted since the last fake was put away. */
const booted: Runtime[] = [];

/** A git repository with one commit of a.txt and b.txt. */
export async function repo() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "lc-bots-repo-")));
  await git(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "a.txt"), "one\n");
  writeFileSync(join(dir, "b.txt"), "bee\n");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "start");
  return dir;
}

/** The engine on `home` (a new one when left out), with the bots as main.ts makes them; `groupsOn`: group chats on or off, whatever the app's switch says. */
export function boot(home = realpathSync(mkdtempSync(join(tmpdir(), "lc-bots-home-"))), groupsOn?: boolean) {
  const store = new Store(home);
  // A new bot asks which model its sessions use before its first one (bots-main.test.ts); these tests start work straight away.
  if (!store.settings.botDefaults) store.setSettings({ botDefaults: { askOnce: false } });
  // A bare PATH, so finding the agent tools doesn't start any; and git's own name for the commits Land makes.
  // Nor has a bot a browser here, whatever Chrome this computer has.
  const env = { PATH: "/usr/bin:/bin", LINER_CHROME: "none", ...who };
  const runtime = new Runtime(store, env);
  booted.push(runtime);
  runtime.providerInfo = [info("claude", ["claude-opus-5-5"])];
  const bots = new Bots(store, runtime, env, groupsOn);
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, bots } as never);
  const call = <T>(method: string, params: unknown) => api.call(method, params) as Promise<T>;
  return { home, store, runtime, bots, api, call, env };
}
export type Engine = ReturnType<typeof boot>;
/** The engine with group chats on: the tests of groups say what they do then, also while the app has them switched off (contracts GROUPS_ON). */
export const bootWithGroups = (home?: string) => boot(home, true);

/** A project of the person's own, added as the app adds one. */
export const addProject = (e: Engine, dir: string) => e.call<{ id: string; name: string }>("project.add", { path: dir });

export const face = { shape: "round", tint: "teal" } as const;
export const makeBot = (e: Engine, o: Partial<{ name: string; job: string; limit: "reads" | "shows" }> = {}) => e.call<Bot>("bots.create", { name: o.name ?? "Keel", face, agent: "@claude:claude-opus-5-5", job: o.job ?? "Look after the tests.", ...(o.limit ? { limit: o.limit } : {}) });

/** A group chat led by `bot` in project `projectId`, made as the app makes one: its first message is the person's. */
export const makeGroup = (e: Engine, bot: Bot, projectId: string, text = "Fix the login form and add a test", o: { others?: Bot[]; helper?: boolean } = {}) =>
  e.call<BotGroup>("botGroups.create", { leadId: bot.id, projectId, text, ...(o.others ? { others: o.others.map((b) => b.id) } : {}), ...(o.helper !== undefined ? { helper: o.helper } : {}) });
type Row = { part: string; title?: string; brief?: string };
/**
  The lead's group_plan from the group's chat, as its MCP server would pass it on: rows by bot name (or "helper"), or the lead's
  and the helper's row as groups first had them, given as the lead's name's row and the helper's.
*/
export const planIn = (e: Engine, g: BotGroup, rows: { lead?: Row; helper?: Row } | { bot: string; part: string; title?: string; brief?: string }[]) => {
  const lead = e.store.bot(e.store.botGroup(g.id).leadId).name;
  const list = Array.isArray(rows) ? rows : [...(rows.lead ? [{ bot: lead, ...rows.lead }] : []), ...(rows.helper ? [{ bot: "helper", ...rows.helper }] : [])];
  return within(e.bots.call(e.store.botGroup(g.id).threadId, "group_plan", { rows: list }), "group_plan to answer");
};
/** A plan with work for both rows. */
export const both = { lead: { part: "Reads the tests", title: "Read the tests", brief: "Read the tests and say which fail." }, helper: { part: "Makes the change, in its own copy", title: "Fix the login", brief: "Fix the login form so it works." } };
/** A plan with work for the helper only. */
export const helperOnly = { helper: { part: "Makes the change, in its own copy", title: "Fix the login", brief: "Fix the login form so it works." } };

/** The work sessions of a task. */
export const sessionsOf = (e: Engine, taskId: string) => e.store.threads.filter((t: Thread) => t.work?.taskId === taskId);
export const resultsIn = (e: Engine, chat: string) => e.store.timeline(chat).filter((x) => x.kind === "result");

/** Turns held until the test opens them, in order: one opened before its turn began lets that turn through at once. */
export class Gates {
  private slots: { p: Promise<void>; open: () => void }[] = [];
  private waited = 0;
  private opened = 0;
  private slot(i: number) {
    while (this.slots.length <= i) {
      let open!: () => void;
      const p = new Promise<void>((r) => (open = r));
      this.slots.push({ p, open });
    }
    return this.slots[i];
  }
  wait(signal?: AbortSignal) {
    const s = this.slot(this.waited++);
    if (signal) signal.addEventListener("abort", () => s.open(), { once: true });
    return s.p;
  }
  open() {
    this.slot(this.opened++).open();
  }
}
