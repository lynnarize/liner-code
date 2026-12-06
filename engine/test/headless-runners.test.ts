/*
  Liner headless's runners and limits (engine/src/headless/runners.ts, facts.ts, repo.ts): which tool an endpoint needs, when
  one is used as it is and when it's fetched (OpenCode from a stand-in release on 127.0.0.1, npm stood in, neither from the
  network), that the engine finds a runner through
  LINER_BIN_<TOOL> when it isn't on PATH, how many agents free memory allows, and how `liner run --repo` clones a repository
  once and fetches it after (a local bare repository, no network).
  Run with `node --test engine/test/headless-runners.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { binIn, claudePackage, decide, OPENCODE_SHA256, OPENCODE_VERSION, opencodeAsset, opencodeAuth, runnerFor, Runners, SDK_VERSION, type Npm } from "../src/headless/runners.ts";
import { filesOf } from "../src/headless/home.ts";
import { maxAgentsFor } from "../src/headless/facts.ts";
import { prepareRepo, repoName } from "../src/headless/repo.ts";
import { providers } from "../src/runtime.ts";

const temp = (n = "r") => realpathSync(mkdtempSync(join(tmpdir(), `lc-headless-${n}-`)));
const script = (path: string, body = 'echo "2.4.3"') => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
};
const GiB = 1024 ** 3;

test("Free memory sets how many agents work at once: a GiB kept back, a GiB each, never fewer than one nor more than three", () => {
  assert.equal(maxAgentsFor(0.5 * GiB), 1);
  assert.equal(maxAgentsFor(2.9 * GiB), 1);
  assert.equal(maxAgentsFor(3 * GiB), 2);
  assert.equal(maxAgentsFor(4.3 * GiB), 3);
  assert.equal(maxAgentsFor(64 * GiB), 3);
});

test("Chat Completions endpoints run through OpenCode, Anthropic ones through Claude Code, Responses ones aren't offered", () => {
  assert.equal(runnerFor("chat"), "opencode");
  assert.equal(runnerFor("anthropic"), "claude");
  assert.equal(runnerFor("responses"), null);
  assert.equal(claudePackage("linux", "x64", false), `@anthropic-ai/claude-agent-sdk-linux-x64@${SDK_VERSION}`);
  assert.equal(claudePackage("linux", "arm64", true), `@anthropic-ai/claude-agent-sdk-linux-arm64-musl@${SDK_VERSION}`);
  const engine = JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8")) as { dependencies: Record<string, string> };
  assert.equal(SDK_VERSION, engine.dependencies["@anthropic-ai/claude-agent-sdk"], "the binary is the SDK's own version");
});

test("OpenCode's release archive is named as its installer names it, and every Linux and Mac one has its SHA-256 pinned", () => {
  assert.equal(OPENCODE_VERSION, "2.4.3");
  assert.equal(opencodeAsset("linux", "x64", { musl: false, baseline: false }), "opencode-linux-x64.tar.gz");
  assert.equal(opencodeAsset("linux", "x64", { musl: true, baseline: true }), "opencode-linux-x64-baseline-musl.tar.gz");
  assert.equal(opencodeAsset("linux", "arm64", { musl: true }), "opencode-linux-arm64-musl.tar.gz");
  assert.equal(opencodeAsset("darwin", "arm64"), "opencode-darwin-arm64.zip");
  assert.equal(opencodeAsset("darwin", "x64", { baseline: true }), "opencode-darwin-x64-baseline.zip");
  assert.equal(opencodeAsset("win32", "x64"), null);
  assert.equal(opencodeAsset("linux", "ia32"), null);
  for (const platform of ["linux", "darwin"]) for (const arch of ["x64", "arm64"]) for (const musl of [false, true]) for (const baseline of [false, true]) {
    const a = opencodeAsset(platform, arch, { musl, baseline })!;
    assert.match(OPENCODE_SHA256[a] ?? "", /^[0-9a-f]{64}$/, a);
  }
  assert.equal(filesOf("/h").goAuth, opencodeAuth("/h/runners"), "home.ts and runners.ts name the same auth.json");
});

test("An OpenCode 2 set by LINER_BIN_OPENCODE, fetched before, or on PATH is used; below 2 it's refused or passed over, and with none OpenCode 2 is fetched", async () => {
  const home = temp();
  const dir = join(home, "runners");
  const empty = { PATH: join(home, "nothing") };
  const d = await decide("opencode", dir, empty);
  assert.ok("fetch" in d);
  assert.equal(d.fetch.url, `https://github.com/anomalyco/opencode/releases/download/v2.4.3/${opencodeAsset()}`);
  assert.equal(d.fetch.sha256, OPENCODE_SHA256[opencodeAsset()!]);
  const own = script(join(home, "elsewhere", "opencode"), 'echo "2.5.0"');
  assert.deepEqual(await decide("opencode", dir, { ...empty, LINER_BIN_OPENCODE: own }), { use: own, from: "env" });
  const old = script(join(home, "old", "opencode"), 'echo "1.19.5"');
  const refused = await decide("opencode", dir, { ...empty, LINER_BIN_OPENCODE: old });
  assert.ok("refuse" in refused && /isn't OpenCode 2/.test(refused.refuse), "one set by hand below 2 is refused");
  script(join(home, "bin1", "opencode"), 'echo "1.19.5"');
  assert.ok("fetch" in (await decide("opencode", dir, { PATH: join(home, "bin1") })), "one below 2 on PATH is passed over");
  const onPath = script(join(home, "bin", "opencode"), 'echo "2.4.3"');
  assert.deepEqual(await decide("opencode", dir, { PATH: join(home, "bin") }), { use: onPath, from: "path" });
  const claude = script(join(home, "bin", "claude"));
  assert.deepEqual(await decide("claude", dir, { PATH: join(home, "bin") }), { use: claude, from: "path" });
  const c = await decide("claude", dir, empty);
  assert.ok("install" in c && c.install.at(-1) === claudePackage());
  const fetched = script(binIn(dir, "opencode"), 'echo "2.4.3"');
  assert.deepEqual(await decide("opencode", dir, { PATH: join(home, "bin") }), { use: fetched, from: "runners" }, "the one fetched before goes first");
});

/** A release of OpenCode on 127.0.0.1, as GitHub serves one: its archive for this platform, holding a stand-in `opencode`. */
async function release(body = 'echo "2.4.3"') {
  const root = temp("rel");
  const asset = opencodeAsset()!;
  script(join(root, "pkg", "opencode"), body);
  const archive = join(root, asset);
  if (asset.endsWith(".zip")) execFileSync("zip", ["-q", archive, "opencode"], { cwd: join(root, "pkg") });
  else execFileSync("tar", ["-czf", archive, "-C", join(root, "pkg"), "opencode"]);
  const bytes = readFileSync(archive);
  const asked: string[] = [];
  const server = createServer((req, res) => {
    asked.push(req.url ?? "");
    if (req.url === `/v2.4.3/${asset}`) return void res.writeHead(302, { location: `/storage/${asset}` }).end();
    if (req.url === `/storage/${asset}`) return void res.writeHead(200, { "content-type": "application/octet-stream" }).end(bytes);
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const a = server.address();
  return { url: `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`, sha256: createHash("sha256").update(bytes).digest("hex"), asked, close: () => new Promise<void>((r) => server.close(() => r())) };
}

test("OpenCode is fetched from its release, checked against its SHA-256, unpacked into the runners folder, and started once on its own before it's ready", async () => {
  const rel = await release();
  const home = temp();
  const env: NodeJS.ProcessEnv = { PATH: join(home, "nothing"), LINER_OPENCODE_RELEASES: rel.url, LINER_OPENCODE_SHA256: rel.sha256 };
  const warmed: { path: string; ready: boolean }[] = [];
  const runners: Runners = new Runners(home, env, async () => assert.fail("npm isn't used for OpenCode"), {
    warm: async (path): Promise<{ code: number; stderr: string }> => (warmed.push({ path, ready: runners.states.get("opencode")?.state === "ready" }), { code: 0, stderr: "" }),
  });
  try {
    await runners.ensure(["opencode", "opencode"]);
    const bin = binIn(join(home, "runners"), "opencode");
    assert.equal(bin, join(home, "runners", "opencode-2.4.3", "opencode"));
    assert.equal(runners.states.get("opencode")?.state, "ready");
    assert.equal(env.LINER_BIN_OPENCODE, bin);
    assert.deepEqual(warmed, [{ path: bin, ready: false }], "once, before it's ready");
    assert.equal(statSync(join(home, "runners", "opencode-2.4.3")).mode & 0o777, 0o700);
    assert.equal(execFileSync(bin, ["--version"], { encoding: "utf8" }).trim(), "2.4.3");
    assert.equal(rel.asked.filter((u) => u.startsWith("/v2.4.3/")).length, 1, "fetched once");
    assert.deepEqual(readdirSync(join(home, "runners")).filter((n) => n.startsWith(".fetch")), [], "nothing left half done");
  } finally {
    await rel.close();
  }
});

test("An OpenCode archive that isn't the published one is refused, and a release that isn't there says why", async () => {
  const rel = await release();
  const home = temp();
  const env: NodeJS.ProcessEnv = { PATH: join(home, "nothing"), LINER_OPENCODE_RELEASES: rel.url, LINER_OPENCODE_SHA256: "0".repeat(64) };
  try {
    const runners = new Runners(home, env, undefined, { warm: async () => ({ code: 0, stderr: "" }) });
    await runners.ensure(["opencode"]);
    const s = runners.states.get("opencode");
    assert.ok(s?.state === "failed" && /isn't the file OpenCode published/.test(s.error), JSON.stringify(s));
    assert.equal(env.LINER_BIN_OPENCODE, undefined);
    assert.ok(!existsSync(binIn(join(home, "runners"), "opencode")), "nothing unpacked");
    const gone = new Runners(temp(), { PATH: join(home, "nothing"), LINER_OPENCODE_RELEASES: `${rel.url}/nothing-here` }, undefined, { warm: async () => ({ code: 0, stderr: "" }) });
    await gone.ensure(["opencode"]);
    const g = gone.states.get("opencode");
    assert.ok(g?.state === "failed" && /answered 404/.test(g.error), JSON.stringify(g));
  } finally {
    await rel.close();
  }
});

test("Claude Code's binary is fetched once with npm, then the engine's environment names it; a failed npm says why", async () => {
  const home = temp();
  const env: NodeJS.ProcessEnv = { PATH: join(home, "nothing") };
  const asked: string[][] = [];
  let ok = false;
  const npm: Npm = async (args) => {
    asked.push(args);
    if (!ok) return { code: 1, stderr: "npm error 404 Not Found\nnpm error the package isn't there" };
    script(binIn(join(home, "runners"), "claude"));
    return { code: 0, stderr: "" };
  };
  const runners = new Runners(home, env, npm);
  await runners.ensure(["claude"]);
  const c = runners.states.get("claude");
  assert.ok(c?.state === "failed" && /isn't there/.test(c.error));
  assert.equal(env.LINER_BIN_CLAUDE, undefined);
  ok = true;
  let ready = 0;
  runners.onReady = () => void ready++;
  await runners.ensure(["claude", "claude"]);
  assert.equal(asked.length, 2, "one npm each time");
  assert.equal(env.LINER_BIN_CLAUDE, binIn(join(home, "runners"), "claude"));
  assert.deepEqual(runners.ready(), ["claude"]);
  assert.equal(ready, 1);
  await runners.ensure(["claude"]);
  assert.equal(asked.length, 2, "not fetched again");
});

test("The engine finds OpenCode and Claude Code through LINER_BIN_<TOOL> when neither is on PATH", async () => {
  const home = temp();
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin", HOME: home, XDG_CONFIG_HOME: join(home, "config"), XDG_DATA_HOME: join(home, "data"), CLAUDE_CONFIG_DIR: join(home, "claude") };
  assert.equal((await providers.opencode.detect(env)).available, false, "nothing on PATH");
  env.LINER_BIN_OPENCODE = script(join(home, "runners", "opencode"));
  env.LINER_BIN_CLAUDE = script(join(home, "runners", "claude"), 'case "$1" in --version) echo "2.1.310 (Claude Code)";; *) echo "{\\"loggedIn\\":false}";; esac');
  const o = await providers.opencode.detect(env);
  assert.equal(o.available, true, o.detail);
  const c = await providers.claude.detect(env);
  assert.equal(c.available, true, c.detail);
});

test("liner run --repo clones a repository into the work folder once, then fetches it, and switches to the branch asked for", async () => {
  const root = temp("repo");
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: join(root, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@t" };
  const g = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
  const src = join(root, "src");
  mkdirSync(src);
  g(src, "init", "-q", "-b", "main");
  writeFileSync(join(src, "tides.js"), "export const offset = 1;\n");
  g(src, "add", "-A");
  g(src, "commit", "-q", "-m", "one");
  const bare = join(root, "tides.git");
  g(root, "clone", "-q", "--bare", src, bare);
  const home = join(root, "home");
  assert.equal(repoName(bare), "tides");
  assert.equal(repoName("https://github.com/someone/tides.git/"), "tides");

  const first = await prepareRepo({ url: bare, home, env });
  assert.deepEqual(first, { path: join(home, "work", "tides"), cloned: true, branch: "main" });

  // Someone pushes meanwhile: the copy here is fetched and, clean, brought up to it.
  writeFileSync(join(src, "tides.js"), "export const offset = 2;\n");
  g(src, "commit", "-qam", "two");
  g(src, "push", "-q", bare, "main");
  const again = await prepareRepo({ url: bare, home, env });
  assert.equal(again.cloned, false);
  assert.match(readFileSync(join(again.path, "tides.js"), "utf8"), /offset = 2/);

  const branched = await prepareRepo({ url: bare, branch: "liner/fix-offset", home, env });
  assert.equal(branched.branch, "liner/fix-offset");
  await assert.rejects(prepareRepo({ url: bare, branch: "--upload-pack=x", home, env }), /isn't a branch name/);
  await assert.rejects(prepareRepo({ url: "--upload-pack=touch /tmp/x", home, env }), /isn't a git repository address/);
  await assert.rejects(prepareRepo({ url: "ext::sh -c touch% /tmp/x", home, env }), /isn't a git repository address/);
  // Only https, ssh, git and file: no remote helper gets an address (ext:: is refused above already, by name).
  await assert.rejects(prepareRepo({ url: "foo::https://example.invalid/x.git", home, env }), /transport 'foo' not allowed/);
  // Another repository by the same name isn't fetched into this one.
  const other = join(root, "elsewhere", "tides.git");
  g(root, "clone", "-q", "--bare", src, other);
  await assert.rejects(prepareRepo({ url: other, home, env }), /copy of another repository/);
});
