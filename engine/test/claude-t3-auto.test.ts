/*
  Claude Code's Auto turned off by its settings (T3 #43162): a session asked for Auto that Claude Code starts in another mode
  says once that Claude's settings did it, and the permission picker reads disableAutoMode from the settings files to show
  Auto as off with the reason. Run with `node --test engine/test/claude-t3-auto.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProviderInfo } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { autoOffBy, claude } from "../src/providers/claude.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { opts, recorder, result, standIn, tick, until } from "./claude-t3-stand.ts";

/** A project folder and a Claude home of their own, with these settings files written. */
function place(files: { project?: unknown; local?: unknown; user?: unknown; remote?: unknown } = {}) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "lc-auto-proj-")));
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-auto-home-")));
  mkdirSync(join(cwd, ".claude"));
  if (files.project) writeFileSync(join(cwd, ".claude", "settings.json"), JSON.stringify(files.project));
  if (files.local) writeFileSync(join(cwd, ".claude", "settings.local.json"), JSON.stringify(files.local));
  if (files.user) writeFileSync(join(home, "settings.json"), JSON.stringify(files.user));
  if (files.remote) writeFileSync(join(home, "remote-settings.json"), JSON.stringify(files.remote));
  return { cwd, env: { PATH: "", CLAUDE_CONFIG_DIR: home } as NodeJS.ProcessEnv };
}
const OFF = { disableAutoMode: "disable" };

/** A turn at Auto whose process answers its init with `mode`; what it said, and the modes it was put in after. */
async function initAt(mode: string, where: ReturnType<typeof place>, inits = 1) {
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts({ access: "auto", cwd: where.cwd, env: where.env }));
    const { r, sink } = recorder();
    const turn = s.turn("Write the file", sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "the message went");
    assert.equal(made[0].options.permissionMode, "auto", "Auto was asked for");
    for (let i = 0; i < inits; i++) made[0].emit({ type: "system", subtype: "init", permissionMode: mode, uuid: `i${i}`, session_id: "s" });
    await tick(60);
    made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] }));
    await turn;
    s.close();
    return { notices: r.notices, modes: made[0].modes };
  } finally {
    restore();
  }
}

test("Claude Code starting at Manual when Auto was asked for says once that this project's Claude settings turned auto mode off, and goes on as Edits on its own", async () => {
  const { notices, modes } = await initAt("default", place({ project: OFF }), 2);
  assert.equal(notices.length, 1, "one notice, though the init came twice");
  assert.match(notices[0].text, /this project's Claude settings turn auto mode off/);
  assert.doesNotMatch(notices[0].text, /another service/);
  assert.equal(notices[0].once, true, "said once a session");
  assert.deepEqual(modes, ["acceptEdits"], "Liner Code stands in, as where Auto's check can't run");
});

test("Where the organization's managed settings turn auto mode off, the session stays in the mode Claude Code started in and the notice names the organization", async () => {
  const { notices, modes } = await initAt("default", place({ remote: OFF, project: OFF }), 2);
  assert.deepEqual(modes, [], "no Edits on its own standing in: Claude Code keeps asking");
  assert.equal(notices.length, 1);
  assert.match(notices[0].text, /your organization's Claude settings turn auto mode off, so Claude Code asks before it acts/);
  assert.doesNotMatch(notices[0].text, /routine commands by itself/);
  assert.equal(notices[0].once, true);
});

test("Claude Code starting in Auto as asked says nothing", async () => {
  const { notices, modes } = await initAt("auto", place({ project: OFF }));
  assert.deepEqual(notices, []);
  assert.deepEqual(modes, []);
});

test("With no setting to blame, the notice says Claude Code gave no reason, or names the other service the session goes to", async () => {
  const none = await initAt("default", place());
  assert.equal(none.notices.length, 1);
  assert.match(none.notices[0].text, /didn't say why/);
  const where = place();
  where.env.ANTHROPIC_BASE_URL = "https://llm.example.com/anthropic";
  const elsewhere = await initAt("default", where);
  assert.match(elsewhere.notices[0].text, /goes through another service/);
});

test("Whose settings turn auto mode off: the project's, its local file, yours, your organization's, the broadest of several", async () => {
  assert.equal(await autoOffBy(place().env, place().cwd), undefined);
  let w = place({ project: OFF });
  assert.equal(await autoOffBy(w.env, w.cwd), "project");
  w = place({ local: { permissions: OFF } });
  assert.equal(await autoOffBy(w.env, w.cwd), "project", "permissions.disableAutoMode in settings.local.json counts too");
  w = place({ user: OFF });
  assert.equal(await autoOffBy(w.env, w.cwd), "user", "the session's own Claude home");
  w = place({ remote: OFF, project: OFF });
  assert.equal(await autoOffBy(w.env, w.cwd), "managed");
  w = place({ user: OFF, project: OFF });
  assert.equal(await autoOffBy(w.env, w.cwd), "user");
  w = place({ project: { disableAutoMode: "enable" } });
  assert.equal(await autoOffBy(w.env, w.cwd), undefined, "only \"disable\" turns it off");
});

test("The permission picker's ask reports Auto off, with the reason, where a settings file turns auto mode off", async () => {
  const off = place({ project: OFF });
  const on = place();
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-auto-store-")));
  store.putProject({ id: "off", name: "off", path: off.cwd, git: false, createdAt: Date.now() });
  store.putProject({ id: "on", name: "on", path: on.cwd, git: false, createdAt: Date.now() });
  const runtime = new Runtime(store, off.env);
  const info: ProviderInfo = { id: "claude", label: "Claude Code", available: true, adapter: true, login: "", models: [], supports: { approvals: true, resume: true, effort: true, plan: true } };
  runtime.providerInfo = [info];
  const api = createApi(store, runtime, off.env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  const ask = (projectId: string, model: string) => api.call("agent.autoOff", { projectId, model }) as Promise<{ why: string | null }>;
  const said = await ask("off", "claude:claude-opus-5-5");
  assert.match(said.why ?? "", /^Off here: this project's Claude settings turn auto mode off/);
  assert.deepEqual(await ask("on", "claude:claude-opus-5-5"), { why: null });
  assert.deepEqual(await ask("off", "codex:gpt-6"), { why: null }, "other tools report no limit");
  const org = place({ remote: OFF });
  store.putProject({ id: "org", name: "org", path: org.cwd, git: false, createdAt: Date.now() });
  // The organization's copy lives in the Claude home the session runs with.
  const orgApi = createApi(store, new Runtime(store, org.env), org.env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  const orgSaid = (await orgApi.call("agent.autoOff", { projectId: "org", model: "claude:claude-opus-5-5" })) as { why: string | null };
  assert.match(orgSaid.why ?? "", /^Unavailable: your organization's Claude settings turn auto mode off, so a session at Auto asks before Claude Code acts/);
});
