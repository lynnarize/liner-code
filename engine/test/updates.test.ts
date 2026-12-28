/*
  Updates: comparing versions, where releases come from, which zip is this Mac's, a release from
  download to waiting (against a GitHub of its own), a swap that didn't go in, one that no longer checks
  out (at launch, or refused by the shell), and the tool queue that waits for sessions to finish. Run
  with `npm test -w engine`.
*/
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { newerVersion } from "../../contracts/src/index.ts";
import { pickAsset, repoName, teamIn, Updater, versionOf, progressIn } from "../src/updates.ts";
import { Store } from "../src/store.ts";

test("versions: the first x.y.z of what a tool prints, compared part by part", () => {
  assert.equal(versionOf("2.1.311 (Claude Code)"), "2.1.311");
  assert.equal(versionOf("codex-cli 0.164.0"), "0.164.0");
  assert.equal(versionOf("Hermes Agent v0.22.2 (2026.9.24) · stable"), "0.22.2");
  assert.equal(versionOf("no version here"), undefined);
  assert.ok(newerVersion("v0.10.0", "0.9.9"));
  assert.ok(newerVersion("2.1.312", "2.1.311"));
  assert.ok(!newerVersion("1.0.0", "1.0.0"));
  assert.ok(!newerVersion("0.9.0", "0.10.0"));
  assert.ok(!newerVersion(undefined, "1.0.0"));
});

test("releases come from a GitHub repository, however package.json names it", () => {
  assert.equal(repoName("github:lynnarize/liner-code"), "lynnarize/liner-code");
  assert.equal(repoName("lynnarize/liner-code"), "lynnarize/liner-code");
  assert.equal(repoName("https://github.com/lynnarize/Liner-Code.git"), "lynnarize/Liner-Code");
  assert.equal(repoName("git@github.com:lynnarize/liner-code.git"), "lynnarize/liner-code");
  assert.equal(repoName({ type: "git", url: "git+https://github.com/o/n.git" }), "o/n");
  assert.equal(repoName(""), undefined);
  assert.equal(repoName("https://gitlab.com/o/n"), undefined);
});

test("the zip for this Mac: its architecture first, then a universal one", () => {
  const assets = [{ name: "Liner-Code-0.2.0-mac-x64.zip" }, { name: "Liner-Code-0.2.0-mac-arm64.zip" }, { name: "Liner-Code-0.2.0-mac-arm64.zip.sha256" }, { name: "Liner-Code-0.2.0-win-x64.zip" }];
  assert.equal(pickAsset(assets, "arm64")?.name, "Liner-Code-0.2.0-mac-arm64.zip");
  assert.equal(pickAsset(assets, "x64")?.name, "Liner-Code-0.2.0-mac-x64.zip");
  assert.equal(pickAsset([{ name: "Liner-Code-0.2.0-mac-universal.zip" }], "arm64")?.name, "Liner-Code-0.2.0-mac-universal.zip");
  assert.equal(pickAsset([{ name: "Liner-Code-0.2.0-mac-x64.zip" }, { name: "Liner-Code-0.2.0-mac-x64.dmg" }], "arm64"), undefined);
  assert.equal(pickAsset([{ name: "notes.txt" }], "arm64"), undefined);
  assert.equal(pickAsset([{ name: "helper-1.0.0-darwin-arm64.zip" }, { name: "Liner-Code-0.2.0-mac-arm64.zip" }], "arm64")?.name, "Liner-Code-0.2.0-mac-arm64.zip");
});

/** Waits until the check holds, or fails after a few seconds. */
async function until(ok: () => boolean) {
  for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(ok(), "it didn't happen in time");
}

/** A fake tool on PATH: prints its version, and its updater moves it to `to` (or fails). */
function fakeTool(dir: string, name: string, version: string, update: string) {
  writeFileSync(join(dir, `${name}.v`), version);
  writeFileSync(join(dir, name), `#!/bin/bash\nvf="$(dirname "$0")/${name}.v"\ncase "$1" in --version) cat "$vf";; ${update}\nesac\n`, { mode: 0o755 });
}

test("a tool waits for the sessions working on it, then updates, and its idle sessions restart", async () => {
  const home = mkdtempSync(join(tmpdir(), "liner-up-"));
  const bin = join(home, "bin");
  mkdirSync(bin);
  fakeTool(bin, "opencode", "1.0.0", `upgrade) echo 1.2.0 > "$vf";;`);
  const store = new Store(home);
  let busy = 1;
  const restarted: string[] = [];
  let found = 0;
  const up = new Updater(store, { PATH: `${bin}:/usr/bin:/bin` }, { working: () => busy, restartIdle: (f) => void restarted.push(f) }, () => void found++);
  // As if the registry said 1.2.0: the look itself goes to npm, so set what it found directly.
  (up as unknown as { tools: unknown[] }).tools = [{ id: "opencode", label: "OpenCode", current: "1.0.0", latest: "1.2.0", command: "opencode upgrade", state: "available" }];
  up.updateTool("opencode");
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(up.state.tools[0].state, "waiting");
  assert.equal(up.state.tools[0].busy, 1);
  busy = 0;
  void (up as unknown as { next(): Promise<void> }).next();
  await until(() => up.state.tools[0].state === "updated");
  const t = up.state.tools[0];
  assert.equal(t.state, "updated");
  assert.equal(t.current, "1.2.0");
  assert.equal(t.from, "1.0.0");
  assert.deepEqual(restarted, ["opencode"]);
  assert.equal(found, 1);
  // Putting the notice away leaves it up to date.
  assert.equal(up.dismiss("opencode").tools[0].state, "current");
});

test("a tool whose updater fails says why, and stays offered", async () => {
  const home = mkdtempSync(join(tmpdir(), "liner-up-"));
  const bin = join(home, "bin");
  mkdirSync(bin);
  fakeTool(bin, "codex", "codex-cli 0.160.0", `update) echo "error: the lock is held" >&2; exit 1;;`);
  const store = new Store(home);
  const up = new Updater(store, { PATH: `${bin}:/usr/bin:/bin` }, { working: () => 0, restartIdle: () => {} }, () => {});
  (up as unknown as { tools: unknown[] }).tools = [{ id: "codex", label: "Codex CLI", current: "0.160.0", latest: "0.165.0", command: "codex update", state: "available" }];
  up.updateTool("codex");
  await until(() => up.state.tools[0].state === "failed");
  const t = up.state.tools[0];
  assert.equal(t.state, "failed");
  assert.equal(t.error, "error: the lock is held");
  assert.throws(() => up.updateTool("opencode" as never), /nothing newer/);
});

test("a copy run from the repo can't put a release in its own place", async () => {
  const home = mkdtempSync(join(tmpdir(), "liner-up-"));
  const up = new Updater(new Store(home), { PATH: "/usr/bin:/bin", LINER_UPDATE_REPO: "o/n" }, { working: () => 0, restartIdle: () => {} }, () => {});
  assert.equal(up.state.app.can, "source");
  assert.equal(up.state.app.repo, "o/n");
  await assert.rejects(() => up.download(), /runs from source/);
  const dir = mkdtempSync(join(tmpdir(), "liner-app-"));
  mkdirSync(join(dir, "Liner Code.app"));
  const installed = new Updater(new Store(home), { PATH: "/usr/bin:/bin", LINER_APP_BUNDLE: join(dir, "Liner Code.app"), LINER_APP_VERSION: "0.3.0" }, { working: () => 0, restartIdle: () => {} }, () => {});
  assert.equal(installed.state.app.can, process.platform === "darwin" ? "install" : "source");
  assert.equal(installed.state.app.current, "0.3.0");
  const moved = new Updater(new Store(home), { PATH: "/usr/bin:/bin", LINER_APP_BUNDLE: "/private/var/folders/x/AppTranslocation/ABC/d/Liner Code.app" }, { working: () => 0, restartIdle: () => {} }, () => {});
  assert.equal(moved.state.app.can, process.platform === "darwin" ? "translocated" : "source");
});

const idle = { working: () => 0, restartIdle: () => {} };
const ARCH = process.arch === "arm64" ? "arm64" : "x64";

/** A Liner Code.app small enough for a test: /usr/bin/true under the app's name, signed ad hoc. */
function miniApp(dir: string, version: string) {
  const app = join(dir, "Liner Code.app");
  mkdirSync(join(app, "Contents/MacOS"), { recursive: true });
  copyFileSync("/usr/bin/true", join(app, "Contents/MacOS/Liner Code"));
  writeFileSync(join(app, "Contents/Info.plist"), `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>app.liner.code</string><key>CFBundleShortVersionString</key><string>${version}</string><key>CFBundleExecutable</key><string>Liner Code</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>\n`);
  execFileSync("codesign", ["--force", "--sign", "-", app], { stdio: "ignore" });
  return app;
}

/** GitHub's releases API for o/n, as much of it as the updater asks for: the latest release and its files. */
async function fakeGitHub(release: () => { tag: string; assets: { name: string; body: Buffer; digest?: string }[] }) {
  const server = createServer((req, res) => {
    const r = release();
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    if (req.url === "/repos/o/n/releases/latest") {
      const assets = r.assets.map((a, i) => ({ id: i, name: a.name, size: a.body.length, url: `${base}/asset/${i}`, digest: a.digest }));
      return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ tag_name: r.tag, html_url: `${base}/release`, body: "Notes", assets }));
    }
    const asset = /^\/asset\/(\d+)$/.exec(req.url ?? "");
    if (asset) return void res.writeHead(200, { "content-type": "application/octet-stream" }).end(r.assets[Number(asset[1])].body);
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  return { server, api: `http://127.0.0.1:${(server.address() as { port: number }).port}` };
}

test("a release is downloaded, checked against its SHA-256, unpacked, checked again and left waiting", { skip: process.platform !== "darwin" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "liner-rel-"));
  const running = miniApp(join(dir, "Applications"), "0.1.0");
  const zip = join(dir, "release.zip");
  execFileSync("ditto", ["-c", "-k", "--keepParent", miniApp(join(dir, "build"), "0.2.0"), zip]);
  const body = readFileSync(zip);
  let digest = `sha256:${"0".repeat(64)}`;
  const gh = await fakeGitHub(() => ({ tag: "v0.2.0", assets: [{ name: `Liner-Code-0.2.0-mac-${ARCH}.zip`, body, digest }] }));
  try {
    const home = mkdtempSync(join(tmpdir(), "liner-up-"));
    const env = { PATH: "/usr/bin:/bin", LINER_UPDATE_REPO: "o/n", LINER_UPDATE_API: gh.api, LINER_APP_BUNDLE: running, LINER_APP_VERSION: "0.1.0" };
    const up = new Updater(new Store(home), env, idle, () => {});
    // A download that isn't what its release says changes nothing.
    await assert.rejects(() => up.download(), /didn't match/);
    assert.ok(!existsSync(join(home, "updates/ready.json")));
    digest = `sha256:${createHash("sha256").update(body).digest("hex")}`;
    assert.equal((await up.download()).app.state, "ready");
    assert.equal(JSON.parse(readFileSync(join(home, "updates/ready.json"), "utf8")).version, "0.2.0");
    assert.ok(existsSync(join(home, "updates/Liner Code.app/Contents/MacOS/Liner Code")));
    // A relaunch finds it still waiting, and the look it takes at it again leaves a good one be.
    const again = new Updater(new Store(home), env, idle, () => {});
    assert.equal(again.state.app.state, "ready");
    await again.vetting;
    assert.equal(again.state.app.state, "ready");
    assert.ok(existsSync(join(home, "updates/Liner Code.app/Contents/MacOS/Liner Code")));
  } finally {
    gh.server.close();
  }
});

/** A home with 0.2.0 downloaded and waiting, as the engine leaves it: the bundle in updates, and ready.json. */
function stagedHome(version = "0.2.0") {
  const home = mkdtempSync(join(tmpdir(), "liner-up-"));
  const updates = join(home, "updates");
  const app = miniApp(updates, version);
  writeFileSync(join(updates, "ready.json"), JSON.stringify({ version, app }));
  return { home, updates, app };
}

test("an update that no longer checks out at launch is removed, said once, and not announced again", { skip: process.platform !== "darwin" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "liner-rel-"));
  const running = miniApp(join(dir, "Applications"), "0.1.0");
  const { home, updates, app } = stagedHome();
  // Changed after it was signed, as the shell's own look would find right before the swap.
  writeFileSync(join(app, "Contents/MacOS/Liner Code"), "#!/bin/sh\n");
  const env = { PATH: "/usr/bin:/bin", LINER_APP_BUNDLE: running, LINER_APP_VERSION: "0.1.0" };
  const up = new Updater(new Store(home), env, idle, () => {});
  await up.vetting;
  const a = up.state.app;
  assert.equal(a.state, "failed");
  assert.equal(a.refused, true);
  assert.equal(a.latest, "0.2.0");
  assert.match(a.error ?? "", /signature is broken.* It was removed/);
  for (const f of ["ready.json", "Liner Code.app"]) assert.ok(!existsSync(join(updates, f)), `${f} is gone`);
  // The next launch has nothing ready, and says nothing more about it.
  const next = new Updater(new Store(home), env, idle, () => {});
  assert.notEqual(next.state.app.state, "ready");
  assert.equal(next.state.app.refused, undefined);
});

test("an update the shell refused is taken back from ready, said once, and the release downloads again", { skip: process.platform !== "darwin" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "liner-rel-"));
  const running = miniApp(join(dir, "Applications"), "0.1.0");
  const zip = join(dir, "release.zip");
  execFileSync("ditto", ["-c", "-k", "--keepParent", miniApp(join(dir, "build"), "0.2.0"), zip]);
  const body = readFileSync(zip);
  const digest = `sha256:${createHash("sha256").update(body).digest("hex")}`;
  const gh = await fakeGitHub(() => ({ tag: "v0.2.0", assets: [{ name: `Liner-Code-0.2.0-mac-${ARCH}.zip`, body, digest }] }));
  try {
    const { home, updates } = stagedHome();
    const env = { PATH: "/usr/bin:/bin", LINER_UPDATE_REPO: "o/n", LINER_UPDATE_API: gh.api, LINER_APP_BUNDLE: running, LINER_APP_VERSION: "0.1.0" };
    const up = new Updater(new Store(home), env, idle, () => {});
    await up.vetting;
    assert.equal(up.state.app.state, "ready");
    // What the shell leaves when it refuses the update right before the swap (desktop/src/signed.ts waiting).
    rmSync(join(updates, "ready.json"));
    rmSync(join(updates, "Liner Code.app"), { recursive: true });
    writeFileSync(join(updates, "refused.json"), JSON.stringify({ version: "0.2.0", why: "Its signature no longer holds, or it isn't signed by whoever signed this copy." }));
    let a = up.refused().app;
    assert.equal(a.state, "failed");
    assert.equal(a.refused, true);
    assert.match(a.error ?? "", /^Its signature no longer holds.* It was removed/);
    assert.ok(!existsSync(join(updates, "refused.json")));
    // Said once: a relaunch neither announces it nor says it again.
    a = new Updater(new Store(home), env, idle, () => {}).state.app;
    assert.notEqual(a.state, "ready");
    assert.equal(a.refused, undefined);
    // A relaunch reads it too, when the engine didn't hear it from the shell before the app quit.
    writeFileSync(join(updates, "refused.json"), JSON.stringify({ version: "0.2.0", why: "It isn't a whole app." }));
    a = new Updater(new Store(home), env, idle, () => {}).state.app;
    assert.equal(a.state, "failed");
    assert.equal(a.refused, true);
    // The good release comes down again.
    a = (await up.download()).app;
    assert.equal(a.state, "ready");
    assert.equal(a.refused, undefined);
    assert.ok(existsSync(join(updates, "Liner Code.app/Contents/MacOS/Liner Code")));
  } finally {
    gh.server.close();
  }
});

test("an update whose app says another version is refused, and nothing is left waiting", { skip: process.platform !== "darwin" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "liner-rel-"));
  const running = miniApp(join(dir, "Applications"), "0.1.0");
  const zip = join(dir, "release.zip");
  execFileSync("ditto", ["-c", "-k", "--keepParent", miniApp(join(dir, "build"), "0.3.0"), zip]);
  const body = readFileSync(zip);
  const digest = `sha256:${createHash("sha256").update(body).digest("hex")}`;
  const gh = await fakeGitHub(() => ({ tag: "v0.2.0", assets: [{ name: `Liner-Code-0.2.0-mac-${ARCH}.zip`, body, digest }] }));
  try {
    const home = mkdtempSync(join(tmpdir(), "liner-up-"));
    const env = { PATH: "/usr/bin:/bin", LINER_UPDATE_REPO: "o/n", LINER_UPDATE_API: gh.api, LINER_APP_BUNDLE: running, LINER_APP_VERSION: "0.1.0" };
    const up = new Updater(new Store(home), env, idle, () => {});
    await assert.rejects(() => up.download(), /says it's 0\.3\.0, not 0\.2\.0/);
    assert.ok(!existsSync(join(home, "updates/ready.json")));
  } finally {
    gh.server.close();
  }
});

test("an update that isn't Liner Code is refused by its bundle id", { skip: process.platform !== "darwin" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "liner-rel-"));
  const running = miniApp(join(dir, "Applications"), "0.1.0");
  const built = miniApp(join(dir, "build"), "0.2.0");
  writeFileSync(join(built, "Contents/Info.plist"), `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.example.other</string><key>CFBundleShortVersionString</key><string>0.2.0</string><key>CFBundleExecutable</key><string>Liner Code</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>\n`);
  execFileSync("codesign", ["--force", "--sign", "-", built], { stdio: "ignore" });
  const zip = join(dir, "release.zip");
  execFileSync("ditto", ["-c", "-k", "--keepParent", built, zip]);
  const body = readFileSync(zip);
  const digest = `sha256:${createHash("sha256").update(body).digest("hex")}`;
  const gh = await fakeGitHub(() => ({ tag: "v0.2.0", assets: [{ name: `Liner-Code-0.2.0-mac-${ARCH}.zip`, body, digest }] }));
  try {
    const home = mkdtempSync(join(tmpdir(), "liner-up-"));
    const env = { PATH: "/usr/bin:/bin", LINER_UPDATE_REPO: "o/n", LINER_UPDATE_API: gh.api, LINER_APP_BUNDLE: running, LINER_APP_VERSION: "0.1.0" };
    const up = new Updater(new Store(home), env, idle, () => {});
    await assert.rejects(() => up.download(), /bundle id is different/);
    assert.ok(!existsSync(join(home, "updates/ready.json")));
  } finally {
    gh.server.close();
  }
});

test("an update with no checksum to check it against is refused", { skip: process.platform !== "darwin" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "liner-rel-"));
  const running = miniApp(join(dir, "Applications"), "0.1.0");
  const zip = join(dir, "release.zip");
  execFileSync("ditto", ["-c", "-k", "--keepParent", miniApp(join(dir, "build"), "0.2.0"), zip]);
  const body = readFileSync(zip);
  const gh = await fakeGitHub(() => ({ tag: "v0.2.0", assets: [{ name: `Liner-Code-0.2.0-mac-${ARCH}.zip`, body }] }));
  try {
    const home = mkdtempSync(join(tmpdir(), "liner-up-"));
    const env = { PATH: "/usr/bin:/bin", LINER_UPDATE_REPO: "o/n", LINER_UPDATE_API: gh.api, LINER_APP_BUNDLE: running, LINER_APP_VERSION: "0.1.0" };
    const up = new Updater(new Store(home), env, idle, () => {});
    await assert.rejects(() => up.download(), /no SHA-256/);
    assert.ok(!existsSync(join(home, "updates/ready.json")));
  } finally {
    gh.server.close();
  }
});

test("a swap that didn't go through says why, and that version isn't tried again by itself", async () => {
  const dir = mkdtempSync(join(tmpdir(), "liner-rel-"));
  mkdirSync(join(dir, "Liner Code.app"));
  const home = mkdtempSync(join(tmpdir(), "liner-up-"));
  const updates = join(home, "updates");
  mkdirSync(join(updates, "Liner Code.app"), { recursive: true });
  writeFileSync(join(updates, "ready.json"), JSON.stringify({ version: "0.2.0", app: join(updates, "Liner Code.app") }));
  // What the shell's swap script leaves when mv is refused.
  writeFileSync(join(updates, "swap-failed.txt"), "mv: rename /Applications/Liner Code.app to /Applications/.Liner Code (replaced 1).app: Operation not permitted\n");
  let tag = "v0.2.0";
  const gh = await fakeGitHub(() => ({ tag, assets: [{ name: `Liner-Code-${tag.slice(1)}-mac-${ARCH}.zip`, body: Buffer.from("zip") }] }));
  try {
    const env = { PATH: "/usr/bin:/bin", LINER_UPDATE_REPO: "o/n", LINER_UPDATE_API: gh.api, LINER_APP_BUNDLE: join(dir, "Liner Code.app"), LINER_APP_VERSION: "0.1.0" };
    const up = new Updater(new Store(home), env, idle, () => {});
    let a = up.state.app;
    assert.equal(a.state, "failed");
    assert.ok(a.stuck);
    assert.match(a.error ?? "", /\(Operation not permitted\)/);
    for (const f of ["swap-failed.txt", "ready.json", "Liner Code.app"]) assert.ok(!existsSync(join(updates, f)), `${f} is cleared`);
    // The next look and a relaunch leave it where it is, rather than failing at every quit.
    a = (await up.check({ app: true, tools: false })).app;
    assert.equal(a.state, "failed");
    assert.ok(a.stuck);
    assert.equal(new Updater(new Store(home), env, idle, () => {}).state.app.stuck, true);
    // A newer release is offered as usual.
    tag = "v0.2.1";
    a = (await up.check({ app: true, tools: false })).app;
    assert.equal(a.state, "available");
    assert.equal(a.stuck, undefined);
    assert.equal(a.latest, "0.2.1");
    // Once that one is waiting, a relaunch offers it, not the one that didn't go in.
    mkdirSync(join(updates, "Liner Code.app"));
    writeFileSync(join(updates, "ready.json"), JSON.stringify({ version: "0.2.1", app: join(updates, "Liner Code.app") }));
    a = new Updater(new Store(home), env, idle, () => {}).state.app;
    assert.equal(a.state, "ready");
    assert.equal(a.latest, "0.2.1");
  } finally {
    gh.server.close();
  }
});

test("a signed copy is pinned to its Team ID; ad-hoc and unsigned copies have none", () => {
  assert.equal(teamIn("Executable=/A.app/Contents/MacOS/A\nAuthority=Developer ID Application: Lin (AB12CD34EF)\nTeamIdentifier=AB12CD34EF\nSealed Resources version=2"), "AB12CD34EF");
  assert.equal(teamIn("Signature=adhoc\nTeamIdentifier=not set\n"), undefined);
  assert.equal(teamIn("code object is not signed at all"), undefined);
});

test("progress: a percentage or a size of a size, the last one printed, and the last line as the step", () => {
  assert.deepEqual(progressIn("Checking for updates\nDownloading claude 2.1.312\r 12%\r 47%\r\x1b[2K 63.5%"), { progress: 0.635, step: "63.5%" });
  assert.deepEqual(progressIn("Fetching 12.5 MB / 50 MB"), { progress: 0.25, step: "Fetching 12.5 MB / 50 MB" });
  assert.deepEqual(progressIn("downloaded 512 KiB of 2 MiB"), { progress: 0.25, step: "downloaded 512 KiB of 2 MiB" });
  assert.deepEqual(progressIn("npm notice\nchanged 1 package in 3s\n"), { progress: undefined, step: "changed 1 package in 3s" });
  assert.equal(progressIn("").step, undefined);
});

test("progress: an updater's output shows while it runs, and is cleared when it's done", async () => {
  const home = mkdtempSync(join(tmpdir(), "liner-up-"));
  const bin = join(home, "bin");
  mkdirSync(bin);
  fakeTool(bin, "opencode", "1.0.0", `upgrade) echo "Downloading 1.2.0"; sleep 0.4; echo " 40%"; sleep 0.8; echo 1.2.0 > "$vf";;`);
  const store = new Store(home);
  const seen: { progress?: number; step?: string }[] = [];
  store.on((e) => {
    if (e.type === "updates" && e.updates.tools[0]?.state === "updating") seen.push({ progress: e.updates.tools[0].progress, step: e.updates.tools[0].step });
  });
  const up = new Updater(store, { PATH: `${bin}:/usr/bin:/bin` }, { working: () => 0, restartIdle: () => {} }, () => {});
  (up as unknown as { tools: unknown[] }).tools = [{ id: "opencode", label: "OpenCode", current: "1.0.0", latest: "1.2.0", command: "opencode upgrade", state: "available" }];
  up.updateTool("opencode");
  await until(() => up.state.tools[0].state === "updated");
  assert.ok(seen.some((s) => s.progress === 0.4 && s.step === "40%"), JSON.stringify(seen));
  assert.deepEqual([up.state.tools[0].progress, up.state.tools[0].step], [undefined, undefined]);
});

test("an update kept from the last look isn't offered once the engine's look at the tools finds it installed (updated in a terminal)", () => {
  const home = mkdtempSync(join(tmpdir(), "lc-upd-installed-"));
  mkdirSync(join(home, "updates"), { recursive: true });
  const tools = [
    { id: "codex", label: "Codex CLI", current: "1.0.0", latest: "1.1.0", command: "codex update" },
    { id: "claude", label: "Claude Code", current: "2.0.0", latest: "2.1.0", command: "claude update" },
    { id: "opencode", label: "OpenCode", current: "0.9.0", latest: "1.0.0", command: "opencode upgrade" },
  ];
  writeFileSync(join(home, "updates", "state.json"), JSON.stringify({ checkedAt: Date.now() - 3600_000, found: { tools } }));
  const store = new Store(home);
  const up = new Updater(store, { PATH: "/usr/bin:/bin", LINER_UPDATE_REPO: "o/n", LINER_APP_VERSION: "0.2.8" }, { working: () => 0, restartIdle: () => {} }, () => {});
  try {
    assert.deepEqual(up.state.tools.map((t) => t.state), ["available", "available", "available"], "restored as the last look left them");
    const sent: string[] = [];
    store.on((e) => e.type === "updates" && sent.push(e.updates.tools.map((t) => t.state).join()));
    // The launch's look: Codex was updated in a terminal, Claude Code wasn't, OpenCode said no version.
    store.emit({ type: "providers", providers: [{ id: "codex", version: "codex-cli 1.1.0" }, { id: "claude", version: "2.0.0 (Claude Code)" }, { id: "opencode" }] as never });
    assert.deepEqual(up.state.tools.map((t) => [t.id, t.state, t.current]), [["codex", "current", "1.1.0"], ["claude", "available", "2.0.0"], ["opencode", "available", "0.9.0"]]);
    assert.deepEqual(sent, ["current,available,available"], "the app is told once");
    const saved = JSON.parse(readFileSync(join(home, "updates", "state.json"), "utf8")) as { found: { tools: { id: string; current: string }[] } };
    assert.equal(saved.found.tools.find((t) => t.id === "codex")?.current, "1.1.0", "and it's kept so for the next launch");
    // A look that says nothing new changes nothing, and is not sent again.
    store.emit({ type: "providers", providers: [{ id: "codex", version: "codex-cli 1.1.0" }] as never });
    assert.equal(sent.length, 1);
  } finally {
    up.stop();
  }
});

/** GitHub as the updater reaches it with no network (each call cut off), with a release out, or answering a status alone. */
async function gitHubOf(first: "off" | "out" | number) {
  const now = { is: first };
  const server = createServer((req, res) => {
    if (now.is === "off") return void req.socket.destroy();
    if (typeof now.is === "number") return void res.writeHead(now.is).end();
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ tag_name: "v0.9.0", html_url: "http://127.0.0.1/release", body: "Notes", assets: [] }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const env = { PATH: "/var/empty", LINER_UPDATE_REPO: "o/n", LINER_UPDATE_API: `http://127.0.0.1:${(server.address() as { port: number }).port}`, LINER_APP_VERSION: "0.3.0" };
  return { now, env, close: () => (server.closeAllConnections(), server.close()) };
}
const keptAt = (home: string) => JSON.parse(readFileSync(join(home, "updates/state.json"), "utf8")) as { checkedAt?: number; found?: { app?: { latest: string } } };

test("A look that nothing answered isn't a look: it isn't kept as one, and one that GitHub answered, if only with a no, is", async () => {
  const gh = await gitHubOf("off");
  try {
    const home = mkdtempSync(join(tmpdir(), "liner-up-"));
    const up = new Updater(new Store(home), gh.env, idle, () => {});
    assert.match((await up.check()).app.error ?? "", /^Couldn't reach GitHub/);
    assert.equal(up.state.checkedAt, undefined, "Settings says it looked a moment ago");
    assert.equal(keptAt(home).checkedAt, undefined, "a restart waits six hours");
    gh.now.is = 404;
    assert.ok((await up.check()).checkedAt, "an answer doesn't count as a look");
  } finally {
    gh.close();
  }
});

test("After a look by itself that nothing answered the next comes in five minutes, after one that was answered in six hours, and a restart in between looks at once", async () => {
  const gh = await gitHubOf("off");
  mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const looks: Promise<unknown>[] = [];
  const home = mkdtempSync(join(tmpdir(), "liner-up-"));
  const made = () => {
    const up = new Updater(new Store(home), gh.env, idle, () => {});
    const check = up.check.bind(up);
    up.check = (parts) => { const p = check(parts); looks.push(p); return p; };
    up.start();
    return up;
  };
  // The look, and what start does once it is over.
  const settled = async () => { await looks.at(-1); for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
  let up = made();
  try {
    mock.timers.tick(8000);
    assert.equal(looks.length, 1);
    await settled();
    mock.timers.tick(5 * 60_000 - 1);
    assert.equal(looks.length, 1);
    mock.timers.tick(1);
    assert.equal(looks.length, 2, "with the network back it is six hours to the next look");
    await settled();
    // Quit and opened again before any look was answered.
    up.stop();
    up = made();
    gh.now.is = "out";
    mock.timers.tick(8000);
    assert.equal(looks.length, 3, "a restart doesn't look");
    await settled();
    assert.equal(up.state.app.latest, "0.9.0");
    mock.timers.tick(6 * 3600_000 - 1);
    assert.equal(looks.length, 3);
    mock.timers.tick(1);
    assert.equal(looks.length, 4);
    await settled();
    up.stop();
    mock.timers.tick(24 * 3600_000);
    assert.equal(looks.length, 4, "it looks on after it was stopped");
  } finally {
    up.stop();
    mock.timers.reset();
    gh.close();
  }
});

test("An update already found stays offered when a later look finds no network, a restart included, and only a download that was asked for says it couldn't reach GitHub", async () => {
  const gh = await gitHubOf("out");
  const dir = mkdtempSync(join(tmpdir(), "liner-rel-"));
  mkdirSync(join(dir, "Liner Code.app"));
  try {
    const home = mkdtempSync(join(tmpdir(), "liner-up-"));
    const env = { ...gh.env, LINER_APP_BUNDLE: join(dir, "Liner Code.app") };
    const up = new Updater(new Store(home), env, idle, () => {});
    assert.equal((await up.check()).app.state, "available");
    for (const no of ["off", 403] as const) {
      gh.now.is = no;
      const a = (await up.check()).app;
      assert.deepEqual([a.state, a.latest], ["available", "0.9.0"], "the app says the update didn't download");
    }
    assert.equal(keptAt(home).found?.app?.latest, "0.9.0");
    gh.now.is = "off";
    const again = new Updater(new Store(home), env, idle, () => {});
    assert.deepEqual([again.state.app.state, again.state.app.latest], ["available", "0.9.0"]);
    // Pressed Download with no network: it says so, never nothing.
    if (process.platform === "darwin") await assert.rejects(() => again.download(), /Couldn't reach GitHub/);
  } finally {
    gh.close();
  }
});

test("Liner Code set to update itself, as it is at first, says nothing of a failed download when it is only the network that is away: the update stays offered, at launch and after a look, and over a restart", async () => {
  const gh = await gitHubOf("out");
  const dir = mkdtempSync(join(tmpdir(), "liner-rel-"));
  mkdirSync(join(dir, "Liner Code.app"));
  try {
    const home = mkdtempSync(join(tmpdir(), "liner-up-"));
    const env = { ...gh.env, LINER_APP_BUNDLE: join(dir, "Liner Code.app") };
    const made = () => new Updater(new Store(home), env, idle, () => {});
    await made().check();
    gh.now.is = "off";
    const up = made();
    // What goes on behind it is over once the network has said no.
    const settled = () => new Promise((r) => setTimeout(r, 300));
    const says = () => [up.state.app.state, up.state.app.latest, up.state.app.error];
    // A little after launch, for the update found before it; then a look of its own.
    for (const look of [false, true]) {
      await up.auto(look);
      await settled();
      assert.deepEqual(says(), ["available", "0.9.0", undefined], "it says the update didn't download, and nobody asked for it");
    }
    assert.equal(keptAt(home).found?.app?.latest, "0.9.0", "the next look forgets the update");
    assert.equal(made().state.app.state, "available");
    // With the network back it goes for it by itself: this release has nothing to download, so that is all it does.
    gh.now.is = "out";
    await up.auto(false);
    await settled();
    assert.equal(up.state.app.state, "available");
  } finally {
    gh.close();
  }
});

test("A tool set to update by itself isn't updated after a look that nothing answered, or its updater would run every few minutes with no network", { skip: process.platform === "win32" }, async () => {
  const bin = mkdtempSync(join(tmpdir(), "liner-tool-"));
  const ran = join(bin, "ran");
  writeFileSync(join(bin, "claude"), `#!/bin/sh\nif [ "$1" = update ]; then echo x >> "${ran}"; exit 1; fi\necho "1.0.0 (Claude Code)"\n`);
  chmodSync(join(bin, "claude"), 0o755);
  const store = new Store(mkdtempSync(join(tmpdir(), "liner-up-")));
  Object.assign(store.settings, { updateApp: "off", updateTools: "auto" });
  const up = new Updater(store, { PATH: `${bin}:/usr/bin:/bin`, LINER_APP_VERSION: "0.3.0" }, idle, () => {});
  const real = globalThis.fetch;
  let net = true;
  // Where the tools are published, with a newer one out, or nothing at all.
  globalThis.fetch = async () => {
    if (!net) throw new TypeError("fetch failed");
    return new Response('{"latest":"2.0.0"}', { headers: { "content-type": "application/json" } });
  };
  const over = async () => { for (let i = 0; i < 100 && up.state.tools.some((t) => t.state === "updating"); i++) await new Promise((r) => setTimeout(r, 20)); };
  const times = () => (existsSync(ran) ? readFileSync(ran, "utf8").trim().split("\n").length : 0);
  try {
    await up.check({ app: false, tools: true });
    net = false;
    for (let i = 0; i < 3; i++) (await up.auto(), await over());
    assert.equal(times(), 0, "its updater runs with no network, at every look");
    assert.deepEqual(up.state.tools.map((t) => [t.state, t.latest]), [["available", "2.0.0"]]);
    net = true;
    await up.auto();
    await over();
    assert.equal(times(), 1, "it isn't updated with the network back");
  } finally {
    globalThis.fetch = real;
  }
});
