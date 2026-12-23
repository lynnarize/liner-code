/*
  The 2026-11-29 pre-release audit's UI findings that are words, keys and wiring: a mode guide that names the composer's
  old choice, a Settings note that sends you to a menu the sidebar no longer has, Changes on the full canvas acting on
  keys meant for Settings over it, Settings › Projects starting git only to read package.json, and Enter in the
  registry's own-command field adding the same agent twice. The wiring in the components is read from the source as
  written (precedent: ui-faults-2026-11-27.test.ts). Run with `node --test engine/test/audit-1129-ui-clean.test.ts`.
*/
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BUILTIN_MODES } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";

const app = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
/** One region of a file, from its marker to the next marker. */
const span = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker not found: ${from}`);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `end marker not found after "${from}": ${to}`);
  return src.slice(a, b);
};

test("The Standard mode's guide names the composer's current choice and Settings names a menu the sidebar has", () => {
  for (const mode of BUILTIN_MODES) for (const d of mode.details) assert.doesNotMatch(d.p, /Solo, Plan or Auto/, `${mode.name}'s "${d.h}" names the composer's old choice`);
  // The switch is Appearance's, a file of its own since Settings was split into one file a place (2026-12-22).
  const settings = app("settings/Appearance.tsx");
  assert.doesNotMatch(settings, /More menu/, "Settings sends you to a More menu the sidebar no longer has");
  assert.match(span(settings, "function CarryOnField()", "\n}\n"), /the sidebar's Sessions menu/);
  // The menu is called Sessions, and Carry on is a row in it.
  assert.match(app("Sidebar.tsx"), /<span>Sessions<\/span>/);
});

test("Changes on the full canvas leaves j, k, Esc and ⌘F to Settings while it is open over it", () => {
  const onKey = span(app("Review.tsx"), "const onKey = (e: KeyboardEvent) => {", 'window.addEventListener("keydown", onKey)');
  assert.match(onKey, /if \(!keys \|\| e\.defaultPrevented \|\| settingsOver\(e\.target, document\)\) return;/, "Changes acts on keys meant for Settings over it");
  assert.match(app("Review.tsx"), /import \{ settingsOver \} from "\.\/menu-keys";/);
});

test("Adding an agent from the registry is one add at a time: Enter pressed again or held while it is checked adds nothing more", () => {
  const registry = span(app("settings/AgentTools.tsx"), "function Registry(", "\n}\n");
  // The guard is in add() itself, so the command field's Enter, its Add button and the registry's rows all go through it.
  assert.match(registry, /const adding = useRef\(false\);/);
  assert.match(span(registry, "const add = async", "\n  };"), /if \(adding\.current\) return;\s*adding\.current = true;/, "a second Enter starts a second add while the first is still checking the tools");
  assert.match(span(registry, "const add = async", "\n  };"), /adding\.current = false;/, "a failed add never lets you try again");
  assert.match(registry, /onKeyDown=\{\(e\) => e\.key === "Enter" && !e\.repeat && command\.trim\(\) && void add\(\{ label, command \}\)\}/, "a held Enter repeats the add");
});

test("A project's npm scripts are read without starting git, and Settings › Projects asks for them that way", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-npm-scripts-"));
  const project = join(dir, "project");
  // A git of our own first on PATH that only notes it was started, so a git the handler runs is counted.
  const bin = join(dir, "bin");
  const log = join(dir, "git.log");
  writeFileSync(log, "");
  mkdirSync(bin);
  mkdirSync(project);
  writeFileSync(join(bin, "git"), `#!/bin/sh\necho "$@" >> '${log}'\nexit 1\n`);
  chmodSync(join(bin, "git"), 0o755);
  writeFileSync(join(project, "package.json"), JSON.stringify({ name: "x", scripts: { dev: "vite", test: "node --test" } }));
  const env = { PATH: "/usr/bin:/bin", HOME: dir } as NodeJS.ProcessEnv;
  const store = new Store(join(dir, "home"));
  store.putProject({ id: "p", name: "p", path: project, git: false, createdAt: 1 });
  const runtime = new Runtime(store, env);
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [], put: () => undefined, remove: () => undefined }, terms: {}, logs: {}, proxies: {} } as never);
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  try {
    assert.deepEqual(await api.call("project.npmScripts" as never, { projectId: "p" } as never), ["dev", "test"]);
    assert.equal(readFileSync(log, "utf8"), "", "reading package.json started git");
    // The branches still carry them, from the same reading; and this git is the one the handlers start.
    assert.deepEqual(((await api.call("git.branches", { projectId: "p" })) as { npmScripts: string[] }).npmScripts, ["dev", "test"]);
    assert.notEqual(readFileSync(log, "utf8"), "", "the counting git is not the one the engine starts");
    // A folder with no package.json, or one that isn't JSON, has no scripts rather than an error.
    writeFileSync(join(project, "package.json"), "{ not json");
    assert.deepEqual(await api.call("project.npmScripts" as never, { projectId: "p" } as never), []);
  } finally {
    process.env.PATH = path;
    api.updates.stop();
    runtime.shutdown();
  }
  const scripts = span(app("settings/Projects.tsx"), "function ScriptsEditor(", "const commit = ");
  assert.doesNotMatch(scripts, /git\.branches/, "Settings › Projects still starts git for every project to read its scripts");
  assert.match(scripts, /rpc\("project\.npmScripts", \{ projectId: project\.id \}\)/);
});
