// Settings › Maintenance and Settings › Projects and git (ui/src/app/settings/upkeep.ts): how the clean-up rules turn on and
// off, what the page says about the last run, the tools and the Mac's load, how the project list is ordered and found,
// and that a project's own clean-up choice is kept by project.update.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { CleanupReport, Project, ToolUpdate } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { bytesOf, cleanStatus, DAY_RULES, dayChoices, FIRST_RULES, findProjects, flipRule, freedLine, lastRunWords, loadWords, MORE_RULES, newestFirst, PROJECTS_SHOWN, projectCleanNote, projectFacts, RULE_WORDS, RULES, ruleOn, rulesOn, runningWords, setDays, toolsRow } from "../../ui/src/app/settings/upkeep.ts";

test("Every rule is off until it is turned on, and a day rule turned on starts at its default", () => {
  assert.equal(rulesOn(undefined), 0);
  assert.equal(rulesOn({}), 0);
  for (const k of RULES) assert.equal(ruleOn({}, k), false, `${k} is on with nothing set`);
  assert.deepEqual(DAY_RULES, { idleDays: 14, settledDays: 7, picturesDays: 30, logsDays: 14 });
  assert.deepEqual(flipRule({}, "idleDays", true), { idleDays: 14 });
  assert.deepEqual(flipRule({}, "settledDays", true), { settledDays: 7 });
  assert.deepEqual(flipRule({}, "picturesDays", true), { picturesDays: 30 });
  assert.deepEqual(flipRule({}, "logsDays", true), { logsDays: 14 });
  assert.deepEqual(flipRule({}, "merged", true), { merged: true });
});

test("The pictures rule says what it deletes, the pictures sent in sessions, and that older messages then show them gone", () => {
  assert.deepEqual(RULE_WORDS.picturesDays, { title: "Delete sent pictures", note: "Older messages show that one is gone." });
  assert.doesNotMatch(Object.values(RULE_WORDS).map((w) => `${w.title} ${w.note}`).join(" "), /Browser pictures/, "a rule still names a Browser pictures store that doesn't exist");
});

test("A day rule turned off is null, which the engine reads as off, and the other rules are left as they were", () => {
  const r = flipRule({ idleDays: 21, merged: true }, "idleDays", false);
  assert.deepEqual(r, { idleDays: null, merged: true });
  assert.equal(ruleOn(r, "idleDays"), false);
  assert.equal(ruleOn({ idleDays: 0 }, "idleDays"), false, "zero days is off, not a rule that deletes at once");
  assert.equal(rulesOn({ merged: true, deleted: false, idleDays: 3, logsDays: null }), 2);
});

test("A rule that counts days offers a few to pick from, keeps one set to another number in the list with them, and Never turns it off", () => {
  assert.deepEqual(dayChoices(null), [1, 3, 7, 14, 30, 90]);
  assert.deepEqual(dayChoices(21), [1, 3, 7, 14, 21, 30, 90], "a number of your own is still there to see");
  assert.deepEqual(dayChoices(14), [1, 3, 7, 14, 30, 90]);
  assert.deepEqual(setDays({ idleDays: 21, merged: true }, "idleDays", 7), { idleDays: 7, merged: true });
  assert.equal(ruleOn(setDays({ idleDays: 21 }, "idleDays", null), "idleDays"), false);
  assert.deepEqual([...FIRST_RULES, ...MORE_RULES].sort(), [...RULES].sort(), "a rule is on neither page");
});

test("Clean up's status says Off with no rule on, and how many are on otherwise", () => {
  assert.deepEqual(cleanStatus({}), { title: "Off", note: "Turn on a rule below.", on: 0, own: 0, active: false });
  assert.deepEqual(cleanStatus({ merged: true }), { title: "Cleans up every hour", note: "1 rule on, and right after a session is deleted.", on: 1, own: 0, active: true });
  assert.equal(cleanStatus({ merged: true, idleDays: 14, snapshots: true }).note, "3 rules on, and right after a session is deleted.");
});

test("Clean up isn't Off, and Clean up now works, while only a project's own rules are on", () => {
  const own = { cleanup: "own" as const, cleanupRules: { merged: true } };
  const off = cleanStatus({}, [own]);
  assert.equal(off.title, "Off everywhere · 1 project has its own rules");
  assert.equal(off.note, "That project is cleaned up every hour, and right after one of its sessions is deleted.");
  assert.equal(off.active, true, "Clean up now is offered");
  assert.equal(cleanStatus({}, [own, own]).title, "Off everywhere · 2 projects have their own rules");
  // A project set to Its own with every rule off, or one that has rules but follows everywhere, cleans nothing of its own.
  const none = cleanStatus({}, [{ cleanup: "own", cleanupRules: {} }, { cleanup: "inherit", cleanupRules: { merged: true } }, { cleanup: "never", cleanupRules: { merged: true } }]);
  assert.deepEqual([none.title, none.active], ["Off", false]);
  const both = cleanStatus({ merged: true }, [own]);
  assert.equal(both.title, "Cleans up every hour");
  assert.equal(both.note, "1 rule on, and right after a session is deleted. 1 project has its own rules.");
  assert.equal(both.active, true);
});

test("The last run is said with what it freed, nothing before the first run, and each thing it looked at with its outcome", () => {
  const report: CleanupReport = { at: 1, trigger: "hourly", bytes: 1.4e9, items: [{ kind: "worktree", name: "liner/fix", why: "Merged in #16", bytes: 812e6, outcome: "removed" }, { kind: "worktree", name: "liner/labels", why: "Kept: uncommitted changes", bytes: 0, outcome: "kept" }, { kind: "logs", name: "engine logs", why: "Couldn't delete", bytes: 0, outcome: "failed" }] };
  assert.equal(lastRunWords(null, () => "now"), "");
  assert.equal(lastRunWords(report, () => "2 hours ago"), "1.4 GB freed, 2 hours ago.");
  assert.equal(lastRunWords({ ...report, bytes: 0 }, () => "just now"), "Nothing to free, just now.");
  assert.deepEqual(report.items.map(freedLine), [
    { tone: "ok", name: "liner/fix", why: "Merged in #16", size: "812 MB" },
    { tone: "off", name: "liner/labels", why: "Kept: uncommitted changes", size: "Kept" },
    { tone: "bad", name: "engine logs", why: "Couldn't delete", size: "Failed" },
  ]);
  assert.equal(bytesOf(96e3), "96 KB");
});

test("The tools' row says how many updates are ready and names them, or that they are up to date", () => {
  const t = (id: string, label: string, state: ToolUpdate["state"], current: string, latest?: string) => ({ id, label, state, current, latest, command: "" }) as ToolUpdate;
  const two = toolsRow([t("codex", "Codex", "available", "0.98", "0.99.2"), t("opencode", "OpenCode", "available", "2.3", "2.4.0"), t("claude", "Claude Code", "current", "2.4.1")]);
  assert.equal(two.title, "2 updates ready");
  assert.equal(two.note, "Codex 0.99.2 and OpenCode 2.4.0. A working session updates when it ends.");
  assert.deepEqual(two.due.map((x) => x.id), ["codex", "opencode"]);
  const fresh = toolsRow([t("claude", "Claude Code", "current", "2.4.1"), t("hermes", "Hermes", "updated", "1.6.0")]);
  assert.equal(fresh.title, "Your tools are up to date");
  assert.equal(fresh.note, "Claude Code 2.4.1 · Hermes 1.6.0");
  assert.equal(fresh.due.length, 0, "Update all has nothing to do");
  assert.equal(toolsRow([t("codex", "Codex", "updating", "0.98", "0.99")]).title, "Updating Codex");
});

test("Liner Code's updates and the agent tools' have one control each, in Maintenance, with three choices", () => {
  const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/settings/${f}`, import.meta.url), "utf8");
  const page = ui("AppUpdates.tsx");
  assert.match(page, /title="Agent tools" [^\n]*keys="updateTools" read=\{\(s\) => updateModes\(s\)\.tools\} options=\{modesOf\("tools"\)\}/);
  assert.match(page, /title="Liner Code" [^\n]*keys="updateApp" read=\{\(s\) => updateModes\(s\)\.app\} options=\{modesOf\("app"\)\}/);
  for (const v of ["auto", "notify", "off"]) assert.match(page, new RegExp(`\\{ value: "${v}" as const, label: `));
  assert.equal([page, ui("Maintenance.tsx"), ui("About.tsx")].join("\n").match(/"updateTools"/g)?.length, 1, "a second control over the same setting is back");
});

test("What's running says whose processes they are and the memory they hold together", () => {
  const nameOf = (t: string) => ({ claude: "Claude Code", engine: "Liner engine" })[t] ?? t;
  assert.equal(runningWords([{ tool: "claude", memBytes: 300e6 }, { tool: "engine", memBytes: 99e6 }, { tool: "claude", memBytes: 100e6 }], nameOf), "Claude Code and Liner engine, 499 MB.");
  assert.equal(runningWords([], nameOf), "Nothing Liner started is running.");
});

test("The Mac's load is said only when something is short, naming what", () => {
  const load = { memFreeBytes: 0.9e9, memTotalBytes: 16e9, diskFreeBytes: 200e9, diskTotalBytes: 500e9, load1: 2, cpus: 8 };
  assert.equal(loadWords(load), "");
  assert.equal(loadWords(null), "");
  assert.match(loadWords({ ...load, memFreeBytes: 900 * 1024 ** 2, memTotalBytes: 16 * 1024 ** 3, warn: "memory" }), /^Memory is short: 900 MB free of 16 GB\./);
  assert.match(loadWords({ ...load, diskFreeBytes: 3e9, warn: "disk" }), /^The disk is nearly full: 3\.0 GB free\./);
  assert.equal(loadWords({ ...load, load1: 14.2, warn: "cpu" }, "PC"), "This PC is busy: a load of 14.2 on 8 cores.");
});

test("Projects are listed newest work first: by their last session, else their last commit, else when they were added", () => {
  const p = (id: string, createdAt: number, lastCommitAt?: number) => ({ id, name: id, path: `/x/${id}`, git: true, createdAt, lastCommitAt });
  const ordered = newestFirst([p("old", 1), p("committed", 1, 50), p("worked", 1, 10), p("added", 40)], [{ projectId: "worked", updatedAt: 100 }, { projectId: "worked", updatedAt: 20 }, { projectId: null, updatedAt: 999 }]);
  assert.deepEqual(ordered.map((x) => x.id), ["worked", "committed", "added", "old"]);
  assert.equal(PROJECTS_SHOWN, 8);
});

test("A project search finds by name or folder, and no search finds them all", () => {
  const ps = [{ name: "Liner UI", path: "/Users/a/Project/Liner UI" }, { name: "Notes", path: "/Users/a/Documents/Notes" }];
  assert.deepEqual(findProjects(ps, "documents").map((x) => x.name), ["Notes"]);
  assert.deepEqual(findProjects(ps, " liner ").map((x) => x.name), ["Liner UI"]);
  assert.equal(findProjects(ps, "").length, 2);
  assert.equal(findProjects(ps, "nothing").length, 0);
});

test("A project's row says its branch and sessions, Not Git for a plain folder, and Folder not found when its folder is gone", () => {
  assert.equal(projectFacts({ git: true, branch: "main" }, 24), "main, 24 sessions.");
  assert.equal(projectFacts({ git: false }, 1), "Not Git, 1 session.");
  assert.equal(projectFacts({ git: true }, 0), "Git, no sessions.");
  assert.equal(projectFacts({ git: true, branch: "main", missing: true }, 3), "Folder not found.");
});

test("A project's clean-up line says what it follows: the rules everywhere in words, never, or its own", () => {
  assert.equal(projectCleanNote(undefined, { merged: true, idleDays: 14 }), "Maintenance’s rules: merged or not used for 14 days.");
  assert.equal(projectCleanNote("inherit", {}), "Maintenance’s rules, all off now.");
  assert.equal(projectCleanNote("never", { merged: true }), "They stay until you delete them.");
  assert.equal(projectCleanNote("own", { merged: true }), "For this project alone.");
});

test("project.update keeps a project's clean-up choice and its own rules, and As everywhere clears the choice", async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-mt-home-"));
  const dir = mkdtempSync(join(tmpdir(), "lc-mt-proj-"));
  const store = new Store(home);
  store.putProject({ id: "p", name: "p", path: dir, git: false, createdAt: Date.now() });
  const env = { PATH: "/usr/bin:/bin" };
  const runtime = new Runtime(store, env);
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  const call = <T>(method: string, params: unknown) => api.call(method, params) as Promise<T>;
  try {
    let p = await call<Project>("project.update", { id: "p", cleanup: "own", cleanupRules: { merged: true, idleDays: 30 } });
    assert.equal(p.cleanup, "own");
    assert.deepEqual(p.cleanupRules, { merged: true, idleDays: 30 });
    p = await call<Project>("project.update", { id: "p", cleanup: "never" });
    assert.equal(p.cleanup, "never");
    assert.deepEqual(p.cleanupRules, { merged: true, idleDays: 30 }, "its own rules wait for it to be picked again");
    p = await call<Project>("project.update", { id: "p", cleanup: "inherit" });
    assert.equal(p.cleanup, undefined, "As everywhere is kept as no choice");
    p = await call<Project>("project.update", { id: "p", agent: "demo" });
    assert.deepEqual(p.cleanupRules, { merged: true, idleDays: 30 }, "another change leaves the rules alone");
  } finally {
    (api as { updates?: { stop(): void } }).updates?.stop();
    runtime.shutdown();
  }
});
