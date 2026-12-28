/*
  The server package (servers.ts, scripts/server-pack.ts) and the values that go into what runs on a server: the time zone,
  the version, the socket's path, the Node fetch.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { farSocketOf, fileSha256, okZone, serverInstallScript, serverManifest, serverNodeScript, serverPackage, serverStartScript, stageServer, tarFolder } from "../src/servers.ts";
import { NODE_SHA256 } from "../src/ssh-env.ts";

const ROOT = join(import.meta.dirname, "..", "..");

test("The server package carries the engine and the contracts as they are, the root's version and the engine's pinned dependencies, and no tests", () => {
  const m = serverManifest(ROOT);
  const root = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string };
  const engine = JSON.parse(readFileSync(join(ROOT, "engine", "package.json"), "utf8")) as { dependencies: Record<string, string> };
  assert.equal(m.name, "@liner-code/server");
  assert.equal(m.version, root.version);
  assert.equal(m.type, "module");
  assert.equal(m.engines.node, ">=24");
  assert.deepEqual(m.dependencies, engine.dependencies);
  const dir = stageServer(join(mkdtempSync(join(tmpdir(), "lc-srv-pack-")), "server"), ROOT);
  for (const f of ["package.json", "LICENSE", "THIRD_PARTY_NOTICES.md", "engine/src/main.ts", "engine/src/version.ts", "engine/src/skills/liner-2/SKILL.md", "contracts/src/index.ts", "contracts/src/servers.ts"]) assert.ok(existsSync(join(dir, f)), f);
  assert.ok(!existsSync(join(dir, "engine", "test")));
  // Of ui/ only the page a phone gets there, as a build (stagePhonePage), and none of what it is made from.
  assert.deepEqual(readdirSync(join(dir, "ui")), ["dist-phone"]);
  assert.ok(existsSync(join(dir, "ui", "dist-phone", "phone.html")) && readdirSync(join(dir, "ui", "dist-phone", "assets")).some((f) => f.endsWith(".js")));
  assert.ok(!existsSync(join(dir, "desktop")));
  assert.equal(execFileSync("find", [dir, "-name", "*.test.ts"], { encoding: "utf8" }).trim(), "");
  // The engine there finds its version from ../../package.json, as from the repo.
  const v = execFileSync(process.execPath, ["--input-type=module", "-e", `import { VERSION } from ${JSON.stringify(join(dir, "engine", "src", "version.ts"))}; console.log(VERSION)`], { encoding: "utf8" }).trim();
  assert.equal(v, root.version);
});

test("Running from source with no packed file, the server package is packed on the fly from the repo", async () => {
  const p = await serverPackage({ LINER_SERVER_PACK: "" });
  assert.ok(p);
  assert.equal(p.sha256, fileSha256(p.file));
  const list = execFileSync("tar", ["-tzf", p.file], { encoding: "utf8" });
  assert.match(list, /^[^/\n]+\/engine\/src\/main\.ts$/m);
  assert.match(list, /^[^/\n]+\/package\.json$/m);
  assert.match(list, /^[^/\n]+\/ui\/dist-phone\/phone\.html$/m, "and the phone's page, made on the way");
  assert.doesNotMatch(list, /\.test\.ts$/m);
  assert.doesNotMatch(list, /(^|\/)\._/m, "no macOS ._ files");
  assert.equal(await serverPackage({ LINER_SERVER_PACK: "/nonexistent/server.tgz" }), undefined);
});

test("The server package names nobody: not the account it was packed under, which goes out with every release", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-srv-who-"));
  mkdirSync(join(dir, "server"));
  writeFileSync(join(dir, "server", "package.json"), "{}\n");
  await tarFolder(join(dir, "server"), join(dir, "server.tgz"));
  // As written in it, and not as tar shows it: a number of an account reads as that account's name on the computer it is of.
  const raw = gunzipSync(readFileSync(join(dir, "server.tgz")));
  for (let at = 0; raw[at]; at += 512 + 512 * Math.ceil(parseInt(raw.toString("latin1", at + 124, at + 135), 8) / 512)) {
    const field = (from: number, long: number) => raw.toString("latin1", at + from, at + from + long).replace(/[\0 ]+$/, "");
    assert.deepEqual([field(265, 32), field(297, 32)].filter((n) => n && n !== "root" && n !== "wheel"), [], `${field(0, 100)} says whose it was`);
    assert.equal(parseInt(field(108, 8), 8), 0, `${field(0, 100)} has the number of an account`);
  }
});

test("Only an IANA time zone goes into the server's service", () => {
  for (const z of ["Europe/Berlin", "America/Argentina/Buenos_Aires", "UTC", "Asia/Kolkata"]) assert.equal(okZone(z), true, z);
  for (const z of ["Not/AZone", "x;rm -rf ~", "../etc", "", "Europe/Berlin\nExecStart=/bin/sh", 7]) assert.equal(okZone(z), false, String(z));
  assert.throws(() => serverStartScript({ zone: "Europe/Berlin'; rm -rf ~; '", ownNode: false }), /time zone/);
  assert.match(serverStartScript({ zone: "Europe/Berlin", ownNode: false }), /^Z='Europe\/Berlin'$/m);
});

test("A package's version and checksum are checked before they go into the install script", () => {
  const sha = "a".repeat(64);
  assert.throws(() => serverInstallScript({ version: "1.0; rm -rf ~", sha256: sha, ownNode: false }), /safely/);
  assert.throws(() => serverInstallScript({ version: "1.0.0", sha256: "nope", ownNode: false }), /safely/);
  const s = serverInstallScript({ version: "1.0.0", sha256: sha, ownNode: false });
  assert.match(s, /npm install --omit=dev --ignore-scripts/);
  assert.doesNotMatch(s, /--omit=optional/);
  assert.match(s, /ln -sfn "\$N" "\$L\/app\/current"/);
});

test("The socket's path on the server is a plain absolute path short enough for a socket", () => {
  assert.equal(farSocketOf("/home/me"), "/home/me/.liner-server/run/engine.sock");
  for (const h of ["home/me", "/home/../root", "/home/me;x", "/home//me", `/${"a".repeat(90)}`, undefined]) assert.equal(farSocketOf(h), undefined, String(h));
});

test("Node is fetched into the server's own folder, checked against the same pinned checksum as for environments", () => {
  const s = serverNodeScript("linux-x64");
  assert.match(s, /^L="\$HOME\/\.liner-server"$/m);
  assert.doesNotMatch(s, /\.liner-headless/);
  assert.ok(s.includes(NODE_SHA256["linux-x64"]));
});

test("A server gets going on there switched on only from an app that has it on", () => {
  for (const [trips, n] of [[false, 0], [true, 3]] as const) assert.equal(serverStartScript({ zone: "UTC", ownNode: false, trips }).split("LINER_TRIPS=1").length - 1, n, "the service, and both ways without one");
  assert.ok(!serverStartScript({ zone: "UTC", ownNode: false }).includes("LINER_TRIPS"));
});
