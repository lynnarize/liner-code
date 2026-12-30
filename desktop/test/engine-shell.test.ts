/*
  The engine starts without waiting for the person's shell: on what the shell said at the last launch, with what it says now on a line
  of its own once it is known (engine.ts start). Run with `npm test -w desktop`.
*/
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "../../engine/test/temp.ts";
import { join } from "node:path";
import { test } from "node:test";

process.env.LINER_HOME = mkdtempSync(join(tmpdir(), "lc-shell-home-"));
const { Engine, keptEnvironment, keptOf, loginEnvironment } = await import("../src/engine.ts");

/** An engine that writes down what it was started with and each line it is told, and says it is ready. */
const standIn = () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-shell-"));
  const said = join(dir, "said.jsonl");
  const engine = join(dir, "main.mjs");
  writeFileSync(
    engine,
    `import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
const say = (x) => appendFileSync(${JSON.stringify(said)}, JSON.stringify(x) + "\\n");
say({ start: process.env.LINER_PATH });
createInterface({ input: process.stdin }).on("line", (l) => (say(JSON.parse(l)), l.includes('"token"') && process.stdout.write('LINER_READY {"port":1}\\n'))).on("close", () => process.exit(0));
`,
  );
  const lines = () => (existsSync(said) ? readFileSync(said, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>) : []);
  return { paths: { engine, ui: dir }, lines };
};
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 20));
};

test("The engine is up before the shell has said anything, and is told what the shell says once it does", async () => {
  const { paths, lines } = standIn();
  const engine = new Engine();
  let ready = false;
  engine.onReady = () => (ready = true);
  let shell: (env: NodeJS.ProcessEnv) => void = () => {};
  const { __MISE_DIFF: _, ...opened } = process.env;
  engine.start(paths, { ...opened, PATH: "/last/launch" }, {}, new Promise((r) => (shell = r)));
  try {
    await until(() => ready);
    assert.ok(ready, "it waits for the shell");
    assert.equal(lines()[0].start, "/last/launch");
    assert.equal(lines()[1].shellSoon, true, "the engine isn't told that its PATH is the last launch's");
    assert.equal(lines().length, 2);
    shell({ PATH: "/now", SSH_AUTH_SOCK: "/agent.sock", __MISE_DIFF: "a", LINER_USER_NAME: "Ana", TOKEN_OF_MINE: "x" });
    await until(() => lines().length > 2);
    const now = lines()[2].shell as Record<string, unknown>;
    assert.deepEqual([now.PATH, now.SSH_AUTH_SOCK, now.__MISE_DIFF, now.LINER_USER_NAME], ["/now", "/agent.sock", "a", "Ana"]);
    assert.equal(now.JAVA_HOME, null, "a name the shell no longer has stays as it was at the last launch");
    assert.ok(!("TOKEN_OF_MINE" in now));
  } finally {
    await engine.stop();
  }
});

test("An engine started on this launch's own environment isn't told to wait for another", async () => {
  const { paths, lines } = standIn();
  const engine = new Engine();
  engine.start(paths, { ...process.env, PATH: "/now" }, {});
  try {
    await until(() => lines().length > 1);
    assert.equal(lines()[1].shellSoon, undefined);
  } finally {
    await engine.stop();
  }
});

test("What is kept of the shell for the next launch is its own values, and never the secrets mise carries", () => {
  const opened = { PATH: "/usr/bin", SSH_AUTH_SOCK: "/launchd.1/Listeners", LANG: "en_US.UTF-8", HOME: "/h" };
  const kept = keptOf({ ...opened, PATH: "/opt/x:/usr/bin", LANG: "id_ID.UTF-8", __MISE_DIFF: "secret", API_KEY: "secret" }, opened);
  assert.deepEqual(kept, { PATH: "/opt/x:/usr/bin", LANG: "id_ID.UTF-8" });
  // Opened again after a restart of the Mac, whose agent has another socket.
  assert.deepEqual(keptEnvironment(kept, { ...opened, SSH_AUTH_SOCK: "/launchd.2/Listeners" }), { ...opened, ...kept, SSH_AUTH_SOCK: "/launchd.2/Listeners" });
  for (const none of [undefined, null, "x", {}, { LANG: "C" }, { PATH: 3 }]) assert.equal(keptEnvironment(none, opened), undefined);
  assert.equal(keptEnvironment({ PATH: "/a", API_KEY: "x" }, opened)!.API_KEY, undefined, "only the names it asks a shell for come back");
});

test("A shell that says nothing at a launch leaves the PATH it gave at the one before", { skip: process.platform === "win32" }, async () => {
  const before = process.env.SHELL;
  process.env.SHELL = "/usr/bin/false";
  try {
    assert.equal((await loginEnvironment(() => ({ PATH: "/kept/bin" }))).PATH, "/kept/bin");
    assert.match((await loginEnvironment()).PATH!, /\.local\/bin/);
  } finally {
    if (before === undefined) delete process.env.SHELL;
    else process.env.SHELL = before;
  }
});
