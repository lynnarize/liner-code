/*
  Restore defaults (engine/src/api.ts settings.defaults and settings.restore, contracts/src/restore.ts, ui/src/app/settings/look-back.ts): a place's switches
  and choices go back to the engine's own defaults and come back with Undo, and nothing a person made is ever in reach of it. What the storage bar says and
  what its one button would take (maintenance.room) is here too. Run with `node --test engine/test/settings-restore.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Settings, StorageRoom, Thread } from "../../contracts/src/index.ts";
import { BY_ITSELF, emptyUsage, RESTORED, RESTORES, type Restored } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { capture } from "../src/checkpoints.ts";
import { Runtime } from "../src/runtime.ts";
import { defaultSettings, Store } from "../src/store.ts";
import { backTo } from "../../ui/src/app/settings/look-back.ts";
import { part, windowBack } from "../../ui/src/app/settings/window-back.ts";
import { LOOSER, loosened, stayed } from "../../ui/src/app/settings/loosened.ts";
import { freeAsk } from "../../ui/src/app/settings/upkeep.ts";

const src = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const who = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "t@example.com" };
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: { ...process.env, ...who }, encoding: "utf8" }).trim();

function boot(extras: object = {}) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-restore-")));
  const store = new Store(home);
  // Where the engine's log is goes by this one's own environment: never the person's real one.
  process.env.LINER_HOME = home;
  const env = { PATH: "/usr/bin:/bin", LINER_HOME: home, ...who };
  const api = createApi(store, new Runtime(store, env), env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, ...extras } as never);
  return { home, store, call: <T>(method: string, params: unknown = {}) => api.call(method, params) as Promise<T> };
}

test("The engine says its own defaults, the very ones a new home starts with, so nothing in the app has to keep a copy of them", async () => {
  const e = boot();
  assert.deepEqual(await e.call("settings.defaults"), defaultSettings);
  // The page reads them from here: no default is written down beside a setting there.
  assert.match(src("ui/src/app/settings/defaults.ts"), /rpc\("settings\.defaults", \{\}\)/);
});

test("Restore puts a place's settings back to the engine's defaults, one with no default word goes unset, and Undo gives back each as it was", async () => {
  const e = boot();
  await e.call("settings.save", { notify: false, budgetUsd: 75, capUsd: 5, defaultAccess: "ask", onLimit: "carry", settleDays: 7, worktrees: true, usagePing: false, commitInstructions: "Say why." });
  const was = await e.call<Partial<Settings>>("settings.restore", { keys: RESTORES.general });
  assert.equal(e.store.settings.notify, true);
  assert.equal(e.store.settings.settleDays, 0);
  assert.equal(e.store.settings.worktrees, false);
  assert.equal(e.store.settings.onLimit, undefined, "unset is its default");
  assert.deepEqual({ notify: was.notify, onLimit: was.onLimit, settleDays: was.settleDays, worktrees: was.worktrees }, { notify: false, onLimit: "carry", settleDays: 7, worktrees: true });
  // What you may spend and what a new session may do are on that page too, and stay as you set them.
  assert.deepEqual([e.store.settings.budgetUsd, e.store.settings.capUsd, e.store.settings.defaultAccess], [75, 5, "ask"]);
  // What isn't the place's stays, and what was said about sharing stays said.
  assert.equal(e.store.settings.usagePing, false);
  assert.equal(e.store.settings.commitInstructions, "Say why.");
  // Undo goes over the wire, where a value that was unset is no word at all.
  await e.call("settings.restore", { keys: RESTORES.general, was: JSON.parse(JSON.stringify(was)) });
  assert.equal(e.store.settings.onLimit, "carry");
  assert.equal(e.store.settings.budgetUsd, 75);
  assert.equal(e.store.settings.notify, false);
  assert.equal(e.store.settings.resumeAtReset, undefined, "one never set is unset again");
});

test("Nothing a person made can be emptied through Restore: accounts, keys, rules, shortcuts, models, servers and the counts they turned off aren't in any place's list, and the engine refuses their names", async () => {
  const made = ["accounts", "endpoints", "addedAgents", "customModels", "pictures", "permissionRules", "keybindings", "favoriteModels", "worktreeHooksTrusted", "worktreeRoot", "securityEndpoints", "addonModels", "commitInstructions", "mcpOwnUrl", "mcpWebhook", "voucher", "onboarded", "usagePing", "language"];
  for (const k of made) assert.ok(!RESTORED.has(k), `${k} would be emptied`);
  const e = boot();
  const rules = [{ kind: "command" as const, pattern: "git push*", action: "deny" as const }];
  await e.call("settings.save", { permissionRules: rules });
  await assert.rejects(e.call("settings.restore", { keys: ["permissionRules"] }), /isn't a setting with a default/);
  await assert.rejects(e.call("settings.restore", { keys: ["notify", "accounts"] }), /isn't a setting with a default/);
  assert.deepEqual(e.store.settings.permissionRules, rules);
  assert.deepEqual([...RESTORES.vault, ...RESTORES.plan], [], "Vault and Liner plan have nothing to put back");
});

test("Letting other apps in, put back to its default, is shut at once and not at the next start", async () => {
  let applied = 0;
  const e = boot({ outside: { apply: () => void applied++ } });
  await e.call("settings.save", { outside: true });
  const before = applied;
  await e.call("settings.restore", { keys: ["outside"] });
  assert.notEqual(e.store.settings.outside, true);
  assert.ok(applied > before, "the door stayed open until the engine started again");
});

test("Every place of Settings has its list, and every setting in it is on a page of that place or read by one", () => {
  assert.deepEqual(Object.keys(RESTORES).sort(), ["about", "agents", "appearance", "bots", "computers", "connections", "general", "maintenance", "permissions", "plan", "projects", "tools", "vault"]);
  const st = src("ui/src/app/Settings.tsx");
  assert.match(st, /await putBack\(RESTORES\[page\]\)/);
  assert.match(st, /const NO_RESTORE: SettingsPage\[\] = \["vault", "plan"\];/);
  assert.match(st, /title: `\$\{place\.label\} is back to its defaults`, lines, undo: \(\) => \(engine\.undo\(\), here\(\)\)/);
  assert.match(st, /const lines = \[\.\.\.loosened\(RESTORES\[page\], engine\.was, engine\.now, os\.here\), \.\.\.stayed\(page, getState\(\)\.settings, engine\.now\)\];/);
  const pages: Partial<Record<keyof typeof RESTORES, string>> = { general: src("ui/src/app/settings/General.tsx"), permissions: src("ui/src/app/settings/Permissions.tsx"), maintenance: src("ui/src/app/settings/Maintenance.tsx") + src("ui/src/app/settings/AppUpdates.tsx"), about: src("ui/src/app/settings/About.tsx"), appearance: src("ui/src/app/settings/Appearance.tsx") };
  for (const [place, page] of Object.entries(pages)) for (const k of RESTORES[place as keyof typeof RESTORES]) assert.ok(page.includes(`"${k}"`) || page.includes(`settings.${k}`), `${place} puts back ${k}, which its page doesn't show`);
});

test("Appearance goes back to the look the app starts with, and a colour of your own and your dots stay to be picked again", () => {
  type L = { theme: string; accent: string; custom?: string; accentColor?: string; actionColor?: string; background?: string; dots?: object };
  const first: L = { theme: "system", accent: "blue" };
  assert.deepEqual(backTo<L>({ theme: "dark", accent: "own", custom: "t1", accentColor: "#123456", background: "own", dots: { source: "words" } }, first), { theme: "system", accent: "blue", accentColor: "#123456", dots: { source: "words" } });
  assert.deepEqual(backTo<L>({ theme: "dark", accent: "teal" }, first), first);
});

test("The storage bar says what each kind really takes, and the one button counts a worktree both ways of clearing would take once", async () => {
  const e = boot();
  const repo = realpathSync(mkdtempSync(join(tmpdir(), "lc-room-")));
  git(repo, "init", "-q", "-b", "main");
  writeFileSync(join(repo, "a.txt"), "one\n");
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "start");
  e.store.putProject({ id: "p", name: "p", path: repo, git: true, createdAt: 1 });
  const empty = await e.call<StorageRoom>("maintenance.room");
  assert.deepEqual(empty, { worktrees: 0, snapshots: 0, pictures: 0, logs: 0, free: { bytes: 0, worktrees: 0, others: 0 } });

  // A session's worktree with a large file git ignores, its session put away; a picture sent; the engine's log; and an undo point.
  const root = join(e.home, "worktrees", "th_aaaaaa");
  git(repo, "worktree", "add", "-q", "-b", "liner/one", root);
  writeFileSync(join(repo, ".git", "info", "exclude"), "big.bin\n");
  writeFileSync(join(root, "big.bin"), Buffer.alloc(400_000));
  const t = { id: "th_aaaaaa", projectId: "p", title: "Old", agent: "forge", status: "done", access: "auto", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, archived: true, worktree: { path: root, branch: "liner/one", made: true } } as unknown as Thread;
  e.store.putThread(t);
  mkdirSync(join(e.home, "attachments", "th_aaaaaa"), { recursive: true });
  writeFileSync(join(e.home, "attachments", "th_aaaaaa", "shot.png"), Buffer.alloc(5000));
  mkdirSync(join(e.home, "logs"), { recursive: true });
  writeFileSync(join(e.home, "logs", "engine.log"), Buffer.alloc(700));
  writeFileSync(join(repo, "a.txt"), "two ".repeat(4000));
  await capture(repo, "th_aaaaaa/1-before");

  const room = await e.call<StorageRoom>("maintenance.room");
  assert.ok(room.worktrees >= 400_000 && room.worktrees < 2_000_000, `worktrees ${room.worktrees}`);
  assert.equal(room.pictures, 5000);
  assert.ok(room.snapshots > 0 && room.snapshots < 100_000, `undo points ${room.snapshots}`);
  assert.equal(room.free.worktrees, 1, "the put-away session's worktree");
  assert.ok(room.free.bytes >= 400_000, `it frees ${room.free.bytes}`);
  assert.ok(existsSync(root), "saying it took something");

  // A rule that would take it too doesn't make it two, nor free it twice.
  await e.call("settings.save", { cleanup: { merged: true } });
  const both = await e.call<StorageRoom>("maintenance.room");
  assert.equal(both.free.worktrees, 1);
  assert.equal(both.free.bytes, room.free.bytes);
});

/** A checkout with a .gitignore, and a worktree of Liner's in it whose session is put away. */
function treesAt(e: ReturnType<typeof boot>, project: object = {}) {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), "lc-free-")));
  git(repo, "init", "-q", "-b", "main");
  writeFileSync(join(repo, "a.txt"), "one\n");
  writeFileSync(join(repo, ".gitignore"), ".env\ndev.db\nnode_modules/\n");
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "start");
  const id = `p${e.store.projects.length}`;
  e.store.putProject({ id, name: "Shop", path: repo, git: true, createdAt: 1, ...project });
  const make = (name: string, thread: object = {}) => {
    const root = join(e.home, "worktrees", name);
    git(repo, "worktree", "add", "-q", "-b", `liner/${name}`, root);
    e.store.putThread({ id: name, projectId: id, title: name, agent: "forge", status: "done", access: "auto", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, archived: true, worktree: { path: root, branch: `liner/${name}`, made: true }, ...thread } as unknown as Thread);
    return root;
  };
  return { repo, id, make };
}
type Cleaned = { removed: number; kept: number; reasons: { path: string; reason: string }[]; paths?: { path: string }[] };

test("The button that frees space keeps to the rules: a project set to Never loses no worktree, and one with a file git ignores stays where any local file keeps it, in the count and in the clean-up", async () => {
  for (const [project, cleanup] of [[{ cleanup: "never" }, undefined], [{}, { keep: "any-local" }], [{ cleanup: "own", cleanupRules: { keep: "any-local" } }, undefined]] as const) {
    const e = boot();
    if (cleanup) await e.call("settings.save", { cleanup });
    const root = treesAt(e, project).make("th_aaaaaa");
    writeFileSync(join(root, ".env"), "KEY=only copy\n");
    const said = JSON.stringify([project, cleanup]);
    assert.equal((await e.call<StorageRoom>("maintenance.room")).free.worktrees, 0, `${said}: the button offers it`);
    assert.equal((await e.call<Cleaned>("worktrees.clean", { dry: true })).removed, 0, said);
    const done = await e.call<Cleaned>("worktrees.clean", {});
    assert.equal(done.removed, 0, said);
    assert.equal(done.reasons.length, 1, "it says why it stayed");
    assert.ok(existsSync(join(root, ".env")), `${said}: the only copy went with it`);
  }
});

test("A worktree is its own project's to keep, though another project of the same repository would let it go", async () => {
  const e = boot();
  const t = treesAt(e, { cleanup: "never" });
  const root = t.make("th_aaaaaa");
  e.store.putProject({ id: "also", name: "Also", path: t.repo, git: true, createdAt: 2 });
  // Its session gone, too: whose it was can't be told, so the project that keeps its worktrees has the word.
  const left = t.make("th_bbbbbb");
  e.store.removeThread("th_bbbbbb");
  assert.equal((await e.call<Cleaned>("worktrees.clean", {})).removed, 0);
  assert.ok(existsSync(root) && existsSync(left));
});

test("What is in no branch and would go with a worktree is named before the press: files git ignores, new files where the rules let them go, and commits in no branch keep it", async () => {
  const e = boot();
  const t = treesAt(e);
  const root = t.make("th_aaaaaa");
  writeFileSync(join(root, ".env"), "KEY=only copy\n");
  writeFileSync(join(root, "dev.db"), "rows");
  mkdirSync(join(root, "node_modules", "x"), { recursive: true });
  writeFileSync(join(root, "node_modules", "x", "i.js"), "1");
  const room = await e.call<StorageRoom>("maintenance.room");
  assert.equal(room.free.worktrees, 1);
  assert.deepEqual(room.free.loose, { names: [".env", "dev.db", "node_modules"], more: 0 }, "what can be made again comes last");
  assert.match(freeAsk(room).description, /Files in no branch go too: \.env, dev\.db and node_modules\./);
  // The rules may take new files as well (Edited tracked files keeps only edits), which git removes with --force: named all the same.
  await e.call("settings.save", { cleanup: { merged: true, keep: "tracked-edits" } });
  const merged = t.make("th_cccccc", { archived: false, pr: { number: 12, state: "MERGED" } });
  writeFileSync(join(merged, "notes.md"), "mine\n");
  const forced = await e.call<StorageRoom>("maintenance.room");
  assert.equal(forced.free.worktrees, 2);
  assert.ok(forced.free.loose!.names.includes("notes.md"), "a new file would go with nothing said");
  // A commit on no branch (a detached checkout) is in nothing once its folder goes.
  const loose = t.make("th_dddddd");
  git(loose, "checkout", "-q", "--detach");
  writeFileSync(join(loose, "a.txt"), "two\n");
  git(loose, "commit", "-qam", "on no branch");
  const r = await e.call<Cleaned>("worktrees.clean", { dry: true });
  assert.match(r.reasons.find((x) => x.path.endsWith("th_dddddd"))?.reason ?? "", /commits that are on no branch/);
});

test("The press takes only what its question was about: a session put away since then keeps its worktree until it is asked again", async () => {
  const e = boot();
  const t = treesAt(e);
  const first = t.make("th_aaaaaa");
  const room = await e.call<StorageRoom>("maintenance.room");
  const later = t.make("th_bbbbbb");
  const r = await e.call<Cleaned>("worktrees.clean", { only: room.free.away });
  assert.equal(r.removed, 1);
  assert.ok(!existsSync(first) && existsSync(later));
});

test("Each worktree is measured once for the bar and the button together", { skip: process.platform === "win32" }, async () => {
  const e = boot();
  await e.call("settings.save", { cleanup: { settledDays: 1 } });
  const t = treesAt(e);
  for (const n of ["th_aaaaaa", "th_bbbbbb"]) writeFileSync(join(t.make(n), "dev.db"), Buffer.alloc(200_000));
  // A du of the test's own that notes what it was asked, then asks the real one.
  const bin = realpathSync(mkdtempSync(join(tmpdir(), "lc-du-")));
  const log = join(bin, "asked");
  writeFileSync(log, "");
  writeFileSync(join(bin, "du"), `#!/bin/sh\necho "$@" >> "${log}"\nexec /usr/bin/du "$@"\n`, { mode: 0o755 });
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  try {
    const room = await e.call<StorageRoom>("maintenance.room");
    assert.equal(room.free.worktrees, 2);
    assert.ok(room.free.bytes >= 400_000 && room.free.bytes <= room.worktrees, `${room.free.bytes} of ${room.worktrees}`);
  } finally {
    process.env.PATH = path;
  }
  const asked = readFileSync(log, "utf8").trim().split("\n");
  assert.equal(asked.length, 1, asked.join(" | "));
});

test("Undo after Restore lets no app in that you turned away, whatever was put back", async () => {
  let forgotten = 0;
  const e = boot({ outside: { apply() {} }, mcp: { apps: { unblockStdio: () => void forgotten++ }, apply: async () => {}, status: () => ({}) } });
  await e.call("settings.save", { outside: true });
  assert.equal(forgotten, 1, "switching it on by hand is what lets them in");
  const was = await e.call<Partial<Settings>>("settings.restore", { keys: ["outside"] });
  await e.call("settings.restore", { keys: ["outside"], was: JSON.parse(JSON.stringify(was)) });
  assert.equal(e.store.settings.outside, true);
  assert.equal(forgotten, 1, "Undo forgot the apps that were turned away");
});

test("What you may spend, who may come in and how far panels reach go back only by the arrow beside each, never with their place", async () => {
  const lists = Object.values(RESTORES).flat() as string[];
  for (const k of ["budgetUsd", "capUsd", "outside", "mcpReach", "mcpStdioLevel", "addonNetwork"]) {
    assert.ok(!lists.includes(k), `Restore defaults puts back ${k}`);
    assert.ok((BY_ITSELF as readonly string[]).includes(k) && RESTORED.has(k), `${k}'s own arrow can't put it back`);
  }
  assert.ok(!lists.includes("classes") && !RESTORED.has("classes"), "the models a person moved to another class");
  assert.ok(!(RESTORES.general as readonly string[]).includes("defaultAccess") && RESTORES.permissions.includes("defaultAccess"));
  // So the notice doesn't say all of it is back when some of it was left.
  assert.deepEqual(stayed("general", { ...defaultSettings, budgetUsd: 50 }, defaultSettings), ["Permissions and your limits stay as you set them."]);
  assert.deepEqual(stayed("general", defaultSettings, defaultSettings), []);
  assert.deepEqual(stayed("general", { ...defaultSettings, capUsd: 0 }, defaultSettings), [], "no limit is no limit, set or never set");
  assert.deepEqual(stayed("connections", { ...defaultSettings, outside: false }, defaultSettings), []);
  assert.equal(stayed("connections", { ...defaultSettings, outside: true }, defaultSettings).length, 1);
  assert.deepEqual(stayed("about", { ...defaultSettings, budgetUsd: 50 }, defaultSettings), []);
});

/** Every setting a restore could make looser, held tight: what is saved for it, before its place is put back. */
const TIGHT: Partial<Record<Restored, Partial<Settings>[]>> = {
  defaultAccess: [{ defaultAccess: "ask" }, { defaultAccess: "review" }, { defaultAccess: "full" }],
  worktrees: [{ worktrees: true }],
  shareEdits: [{ shareEdits: false }],
  carryOn: [{ carryOn: false }],
  botDefaults: [{ botDefaults: { asks: "every" } }, { botDefaults: { message: "none" } }, { botDefaults: { message: "main" } }, { botDefaults: { pauseAfter: 10 } }],
  hosts: [{ hosts: { github: false } }],
  trackers: [{ trackers: { linear: false } }],
  trips: [{ trips: { auto: false } }, { trips: { sleep: "wait" } }],
  newSessionsOn: [{ newSessionsOn: "box" }],
  newBotsOn: [{ newBotsOn: "box" }],
  appSessionsOn: [{ appSessionsOn: "ask" }],
  addonOffers: [{ addonOffers: "never" }],
  updateApp: [{ updateApp: "off" }, { updateApp: "notify" }],
  continueAfterRestart: [{ continueAfterRestart: false }],
};
/** The others, and why their default lets nothing by that was held back. */
const LETS_NOTHING_BY: Partial<Record<Restored, string>> = {
  openIn: "a page", start: "who works", notify: "a notice", badge: "a count", menuBar: "a ring", onLimit: "waits", resumeAtReset: "waits", compactAhead: "compacts nothing by itself", readGoKey: "reads no key", precheck: "looks here, on this Mac", precheckModel: "asks no model", settleOnMerge: "folds nothing", settleOnRoutine: "folds nothing", settleDays: "folds nothing",
  claudeBilling: "the person's own plan", cliSecondLook: "checks its own work", picks: "who works", review: "is read by the Reviewer", reviewRounds: "is read by the Reviewer", reviewSmall: "who reads", handOver: "who works", pairEffort: "how hard", classWays: "how it is briefed", defaultMode: "a mode builds nothing by itself", maxActiveSubagents: "how many", swarmMaxActive: "how many", swarmWorkerModel: "who works", swarmReaderModel: "who works", swarmReaderEffort: "how hard", swarmHibernateSec: "how long one sleeps", swarmWorkspace: "a copy of its own", swarmStallMonitor: "a nudge", swarmAutoPost: "its own team reads it",
  guardDestructive: "on, it asks", showBots: "stops and starts no bot", botBackup: "none", mergeMethod: "the button is pressed", commitStyle: "how it is written", branchPrefix: "a name", followPrTemplates: "how it is written", autoPull: "pulls nothing", scanNewPrs: "scans nothing", worklistRefresh: "how often, of what is read already", worktreePlace: "where", cleanup: "deletes nothing", updateTools: "asks first", keepAwake: "awake", background: "when, not what", showDemo: "hidden",
};

test("Restore defaults never makes a place looser without saying so: every setting in every place's list is named when it was held tighter, or is one that lets nothing by", async () => {
  for (const [place, keys] of Object.entries(RESTORES) as [string, readonly Restored[]][]) {
    for (const k of keys) {
      if (!TIGHT[k]) {
        assert.ok(LETS_NOTHING_BY[k], `${place} puts back ${k}: say in loosened.ts what that lets by, or here why it lets nothing by`);
        assert.ok(!LOOSER[k], `${k} is in both`);
        continue;
      }
      for (const held of TIGHT[k]!) {
        const e = boot();
        e.store.setSettings(held);
        const was = await e.call<Partial<Settings>>("settings.restore", { keys });
        assert.deepEqual(was[k], held[k]);
        const said = loosened(keys, JSON.parse(JSON.stringify(was)), e.store.settings, "this Mac");
        assert.equal(said.length, 1, `${place} puts back ${JSON.stringify(held)} and says ${JSON.stringify(said)}`);
        assert.match(said[0], /^[A-Z].*\.$/);
      }
    }
    // Nothing held, nothing to say.
    assert.deepEqual(loosened(keys, defaultSettings, defaultSettings, "this Mac"), []);
  }
  assert.deepEqual(loosened(RESTORES.permissions, { defaultAccess: "ask", guardDestructive: true }, defaultSettings, "this Mac"), ["New sessions are back to Auto."]);
  assert.equal(loosened(["botDefaults"], { botDefaults: { asks: "every", message: "none" } }, defaultSettings, "this Mac")[0], "Bots start sessions on their usual model without asking again. Bots can all write to each other again.");
});

test("Restore puts back what the window keeps too, Sounds, Enter while an agent works, the look and the app icon, and Undo gives back each as it was and touches nothing that hadn't moved", async () => {
  const kept = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  // By its address, as enter-mode.test.ts does: it is the window's own file, and the engine's types know no window.
  const { enterMode, setEnterMode } = await import(new URL("../../ui/src/app/enter-mode.ts", import.meta.url).href);
  setEnterMode("steer");
  const world = { sounds: true, icon: "cobalt", look: { theme: "dark", accentColor: "#123456" } as { theme: string; accentColor?: string } };
  const set: string[] = [];
  const parts = [
    part({ now: () => world.sounds, set: (v) => (set.push("sounds"), (world.sounds = v)), first: () => false }),
    part({ now: enterMode, set: setEnterMode, first: () => "queue" as const }),
    part({ now: () => world.look, set: (v) => void (world.look = v), first: (was) => backTo(was, { theme: "system" }) }),
    // The shell answers when it has looked.
    part({ now: async () => world.icon, set: (v) => void (world.icon = v), first: () => "white" }),
  ];
  const undo = await windowBack(parts);
  assert.deepEqual([world.sounds, enterMode(), world.icon, world.look], [false, "queue", "white", { theme: "system", accentColor: "#123456" }]);
  undo();
  assert.deepEqual([world.sounds, enterMode(), world.icon, world.look], [true, "steer", "cobalt", { theme: "dark", accentColor: "#123456" }]);
  // Already as they start: nothing is set, and Undo sets nothing either, so what was changed since stays.
  world.sounds = false;
  set.length = 0;
  const none = await windowBack(parts.slice(0, 1));
  world.sounds = true;
  none();
  assert.deepEqual([set, world.sounds], [[], true]);
  // The page gives it these very ones, each with what the app starts with.
  const st = src("ui/src/app/Settings.tsx");
  assert.match(st, /general: \[part\(\{ now: \(\) => feedback\.enabled, set: \(on\) => feedback\.setEnabled\(on\), first: \(\) => false \}\), part\(\{ now: enterMode, set: setEnterMode, first: \(\) => "queue" as const \}\)\]/);
  assert.match(st, /await bridge\.appIcon\(\)\), set: \(x\) => void bridge\.appIcon\(x\)[^\n]*first: \(\) => "white" as const/);
  assert.match(st, /await windowBack\(kept\[page\] \?\? \[\]\)/);
});

test("Undo stands in Settings' own bar after Restore defaults, where Tab goes next, is drawn at the page's foot, and goes on over the app when Settings closes first", () => {
  const st = src("ui/src/app/Settings.tsx");
  assert.match(st, /Restore defaults<\/span>\s*<\/button>\s*\)\}\s*<UndoneNote note=\{undone\}/);
  assert.ok(st.indexOf("<UndoneNote") < st.indexOf('aria-label="Close Settings"'));
  assert.match(st, /if \(leaving && undone\) toast\(undone\.title, \{[^\n]*action: \{ label: "Undo", onClick: undone\.undo \}/);
  const note = src("ui/src/app/settings/Undone.tsx");
  assert.match(note, /export const UNDO_MS = 6000;/);
  assert.match(note, /if \(!note \|\| held\) return;/, "it goes while the keyboard is on Undo");
  const css = src("ui/src/app/settings.css");
  assert.match(css, /\.lc-st-undone-n \{\s*position: absolute;\s*bottom: 18px;/);
});
