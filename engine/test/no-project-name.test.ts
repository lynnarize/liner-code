/*
  The folder for sessions with no project is named "No project" (the owner's ask, 2026-11-29). It was "Scratch". The folder on disk keeps its place, so sessions already in it stay.
*/
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { after, test } from "node:test";
import { NO_PROJECT } from "../../contracts/src/index.ts";
import type { RpcMethod, RpcParams, RpcResult } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { designCtx } from "../src/canvas.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";

const tmp = (p: string) => mkdtempSync(join(tmpdir(), p));
const opened: { stop(): void }[] = [];
after(() => {
  for (const o of opened) o.stop();
});

function setup() {
  const home = tmp("lc-noproj-liner-");
  const store = new Store(home);
  const e = { PATH: "/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin", HOME: tmp("lc-noproj-home-") } as NodeJS.ProcessEnv;
  const runtime = new Runtime(store, e);
  const raw = createApi(store, runtime, e, { routines: { routines: [], recent: [], put: () => undefined, remove: () => undefined }, terms: {}, logs: {}, proxies: {}, design: designCtx(store, { env: e }) } as never);
  opened.push({ stop: () => (raw.updates.stop(), runtime.shutdown()) });
  const api = { call: <M extends RpcMethod>(m: M, p: RpcParams<M>) => raw.call(m, p) as Promise<RpcResult<M>> };
  return { home, store, api };
}

test("Starting without a project makes a project named No project, in the folder it always had", async () => {
  const { home, store, api } = setup();
  const p = await api.call("project.scratch", {});
  assert.equal(NO_PROJECT, "No project");
  assert.equal(p.name, "No project");
  assert.equal(p.path, join(home, "Scratch"), "the folder moved, so the sessions already in it would be lost");
  assert.equal(p.git, true, "it is not a Git repository, so its turns can't be undone");
  // Asked again, it is the same one.
  assert.equal((await api.call("project.scratch", {})).id, p.id);
  assert.equal(store.projects.length, 1);
});

test("A no-project folder listed as Scratch before takes the new name the next time it is asked for, and keeps its id", async () => {
  const { store, api } = setup();
  const first = await api.call("project.scratch", {});
  store.putProject({ ...first, name: "Scratch" });
  const again = await api.call("project.scratch", {});
  assert.equal(again.id, first.id);
  assert.equal(again.name, "No project");
  assert.equal(store.projects.find((x) => x.id === first.id)?.name, "No project");
});

test("Home's project menu offers No project, ticked while you are in it, even from a project of yours named Scratch", () => {
  // The store renames only the old no-project folder (store.ts): a project of yours called Scratch is another project.
  const home = readFileSync(new URL("../../ui/src/app/Home.tsx", import.meta.url), "utf8");
  assert.match(home, /const inOne = project\.name !== NO_PROJECT_SAID;/);
  // A row of the menu like a project's, so where you are is always ticked in it (2026-12-25); picked again it does nothing.
  // One of your computers picked there stands for the folder, so No project isn't ticked then (2026-12-28).
  assert.match(home, /none: only \|\| !onScratch \? undefined : \{ on: !inOne && !there, onPick: \(\) => \(close\(\), here\(\), inOne && onScratch\(\)\) \}/);
  assert.match(readFileSync(new URL("../../ui/src/app/FolderMenu.tsx", import.meta.url), "utf8"), /<Row title=\{NO_PROJECT_SAID\} icon=\{<ProjectRowMark \/>\} on=\{none\.on \|\| undefined\} onPick=\{none\.onPick\} \/>/);
  assert.doesNotMatch(home, /A scratch folder/);
});
