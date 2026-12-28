/*
  Codex reads keys only when asked: below Full access, Codex runs under permission profiles of Liner Code's that close the places
  Liner Code treats as keys for every tool, as the thread opens and with each turn; a Codex that doesn't take them keeps its old
  sandbox, and one whose settings refuse them says so. Run with `node --test engine/test/codex-keys.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { CODEX_READS, CODEX_WRITES, codexProfile, codexProfiles, keepsKeys, keyNamesAround, otherNames } from "../src/providers/codex-keys.ts";
import { CodexServerSession } from "../src/providers/codex-server.ts";
import type { OpenOptions, TurnSink } from "../src/providers/types.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

/** A pattern as Codex's globs read it, for checking what a pattern closes: `**\/` any folders, `*` and `?` within a part, classes, braces. */
function globRe(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (glob.startsWith("**/", i)) (re += "(?:.*/)?"), (i += 2);
    else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else if (c === "[") {
      const end = glob.indexOf("]", i + 2);
      const body = glob.slice(i + 1, end);
      re += body.startsWith("!") ? `[^${body.slice(1)}]` : `[${body}]`;
      i = end;
    } else if (c === "{") {
      const end = glob.indexOf("}", i);
      re += `(?:${glob.slice(i + 1, end).split(",").map((p) => globRe(p).source.slice(1, -1)).join("|")})`;
      i = end;
    } else re += c.replace(/[.+^$()|\\/]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}
const closedBy = (patterns: string[], path: string) => patterns.some((p) => globRe(p).test(path));

const home = "/Users/pat";
const env = { HOME: home, CODEX_HOME: "/Users/pat/.codex", LINER_HOME: "/Users/pat/.liner-code" } as NodeJS.ProcessEnv;

test("Codex's profiles close every key and sign-in place under home to reading, and leave Codex's own home and the project open", () => {
  const cwd = "/Users/pat/Projects/shop";
  const profiles = codexProfiles({ cwd, env }) as Record<string, { filesystem: Record<string, unknown> }>;
  for (const id of [CODEX_READS, CODEX_WRITES]) {
    const fs = profiles[`permissions.${id}`].filesystem;
    for (const place of [".ssh", ".aws", ".gnupg", ".config/gh", ".netrc", ".npmrc", ".git-credentials", ".docker", ".kube", "Library/Keychains", ".codex/auth.json", ".claude/.credentials.json", ".zsh_history", ".liner-code/dev-token"]) assert.equal(fs[join(home, place)], "deny", `${id}: ${place}`);
    assert.equal(fs[":root"], "read", `${id}: everything else reads`);
    // Codex reads its own config and sessions there, and the project is the work.
    for (const open of [env.CODEX_HOME!, join(env.CODEX_HOME!, "config.toml"), cwd, home, env.LINER_HOME!]) assert.equal(fs[open], undefined, `${id}: ${open} stays open`);
  }
  const writes = profiles[`permissions.${CODEX_WRITES}`].filesystem;
  assert.deepEqual(writes[":project_roots"], { ".": "write", ".git": "read", ".codex": "read", ".agents": "read" }, "the project writes, but for git's folder and Codex's settings, as workspace-write did");
  assert.equal(writes[":tmpdir"], "write");
  assert.equal(profiles[`permissions.${CODEX_READS}`].filesystem[":project_roots"], undefined, "the reading profile writes nowhere");
});

test("Each level below Full runs under a profile that closes keys, the reading ones under the one that writes nowhere, and Full under none", () => {
  assert.equal(codexProfile("read"), CODEX_READS);
  assert.equal(codexProfile("ask"), CODEX_READS);
  // At Edits and Reviewer decides too a command only reads until it is allowed more.
  for (const a of ["edits", "review"] as const) assert.equal(codexProfile(a), CODEX_READS, a);
  assert.equal(codexProfile("auto"), CODEX_WRITES);
  assert.equal(codexProfile("full"), null);
  assert.equal(keepsKeys("darwin"), true);
  assert.equal(keepsKeys("win32"), false, "Codex on Windows refuses to run commands under read limits its sandbox can't hold");
  assert.equal(keepsKeys("linux"), false);
});

test("A .env or key file under home is closed everywhere but in the project, whose own .env and test keys read as before", () => {
  const cwd = "/Users/pat/Projects/shop";
  const fs = (codexProfiles({ cwd, env }) as Record<string, { filesystem: Record<string, unknown> }>)[`permissions.${CODEX_WRITES}`].filesystem;
  const patterns = Object.keys(fs).filter((k) => /[*?[{]/.test(k));
  for (const closed of ["/Users/pat/.env", "/Users/pat/Projects/.env", "/Users/pat/Projects/other/.env", "/Users/pat/Projects/other/api/.env.local", "/Users/pat/Projects/shop2/.env", "/Users/pat/Projects/sho/.env", "/Users/pat/Projects/shopx/a/prod.env", "/Users/pat/Documents/server.pem", "/Users/pat/Downloads/id_ed25519", "/Users/pat/Desktop/.ENV", "/Users/pat/Library/Application Support/Google/Chrome/Default/Cookies", "/Users/pat/Library/Application Support/Firefox/Profiles/x/cookies.sqlite"])
    assert.ok(closedBy(patterns, closed), `${closed} is closed`);
  for (const open of ["/Users/pat/Projects/shop/.env", "/Users/pat/Projects/shop/api/.env.local", "/Users/pat/Projects/shop/test/fixtures/server.pem", "/Users/pat/Projects/other/README.md", "/Users/pat/notes.txt", "/Users/pat/Projects/shop/src/env.ts"])
    assert.ok(!closedBy(patterns, open), `${open} stays open`);
});

test("The public list of certificates that pip and conda read before they reach anything stays open, and every other .pem under home closed", () => {
  const cwd = "/Users/pat/Projects/shop";
  const fs = (codexProfiles({ cwd, env }) as Record<string, { filesystem: Record<string, unknown> }>)[`permissions.${CODEX_WRITES}`].filesystem;
  const patterns = Object.keys(fs).filter((k) => /[*?[{]/.test(k));
  const lib = "/Users/pat/.pyenv/versions/3.13/lib/certifi";
  for (const open of ["cacert.pem", "CACERT.PEM"]) assert.ok(!closedBy(patterns, `${lib}/${open}`), `${open} stays open`);
  for (const closed of [".pem", "c.pem", "ca.pem", "cace.pem", "cakey.pem", "cacerts.pem", "mycacert.pem", "cacert.pem.pem", "cacert.key", "server.pem", "CAKEY.PEM"]) assert.ok(closedBy(patterns, `${lib}/${closed}`), `${closed} is closed`);
});

test("Every other name of a folder on the way to the project is spelled out, so no sibling escapes and the folder itself isn't matched", () => {
  const names = otherNames("shop");
  const re = names.map((n) => globRe(n));
  for (const other of ["s", "sh", "sho", "shopx", "shop2", "x", ".ssh", "Shop", "ahop", "sXop", "shXp", "shoX"]) assert.ok(re.some((r) => r.test(other)), other);
  assert.ok(!re.some((r) => r.test("shop")), "the project's own folder isn't one");
});

test("A project outside home, or under a folder whose name a pattern can't spell, leaves every .env under home closed", () => {
  assert.deepEqual(keyNamesAround(home, "/Volumes/work/shop").length, 1);
  assert.ok(closedBy(keyNamesAround(home, "/Users/pat/odd[1]/shop"), "/Users/pat/odd[1]/shop/.env"), "closed even in the project, rather than a folder left open");
  assert.deepEqual(keyNamesAround(home, home), [], "a session in home itself is all project");
});

const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean, what: string, ms = 5000) {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await tick(20);
  assert.ok(ok(), what);
}
function recorder() {
  const r = { notices: [] as string[] };
  const sink = {
    text: () => {}, reasoning: () => {}, tool: () => {}, plan: () => {}, approve: async () => ({ allow: true }), ask: async () => null, propose: async () => ({ approve: true }),
    usage: () => {}, session: () => {}, notice: (m: string) => void r.notices.push(m), error: () => {}, limited: () => {},
  } as unknown as TurnSink;
  return { r, sink };
}
/**
  A stand-in Codex app server that logs what it's sent; FAKE_TAKES: it says the profile it was given is the thread's, as Codex 0.173
  does; FAKE_REFUSES: it refuses a thread with a profile, as a managed setting that allows only Codex's own does.
*/
function fakeCodex() {
  const dir = mkdtempSync(join(tmpdir(), "lc-codex-keys-"));
  const file = join(dir, "codex");
  writeFileSync(file, `#!/usr/bin/env node
const fs = require("fs");
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(m) + "\\n");
    if (m.method === "thread/start" && process.env.FAKE_REFUSES && m.params.permissions) send({ id: m.id, error: { code: -32600, message: "invalid permission profile: liner-write is not allowed by requirements" } });
    else if (m.method === "thread/start") send({ id: m.id, result: { thread: { id: "t-1" }, ...(process.env.FAKE_TAKES && m.params.permissions ? { activePermissionProfile: { id: m.params.permissions, extends: null } } : {}) } });
    else if (m.method === "turn/start") send({ id: m.id, result: { turn: { id: "turn-1" } } });
    else if (m.method === "turn/interrupt") { send({ id: m.id, result: {} }); send({ method: "turn/completed", params: { threadId: "t-1", turn: { id: "turn-1", status: "interrupted" } } }); }
    else if (m.id !== undefined) send({ id: m.id, result: {} });
  }
});
`, { mode: 0o755 });
  const log = join(dir, "log.jsonl");
  writeFileSync(log, "");
  const read = () => readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { method?: string; params?: Record<string, unknown> });
  return { file, log, dir, read };
}
async function opened(access: OpenOptions["access"], takes: boolean, refuses = false) {
  const fake = fakeCodex();
  const scratchHome = realpathSync(mkdtempSync(join(tmpdir(), "lc-codex-home-")));
  mkdirSync(join(scratchHome, "project"));
  const o = { cwd: join(scratchHome, "project"), model: "default", effort: "medium", access, soul: "", guard: true, env: { PATH: process.env.PATH ?? "", HOME: scratchHome, LINER_BIN_CODEX: fake.file, FAKE_LOG: fake.log, ...(takes ? { FAKE_TAKES: "1" } : {}), ...(refuses ? { FAKE_REFUSES: "1" } : {}) } } as unknown as OpenOptions;
  const s = new CodexServerSession(o);
  const { r, sink } = recorder();
  const ac = new AbortController();
  const turn = s.turn("go", sink, ac.signal);
  await until(() => fake.read().some((m) => m.method === "turn/start"), `${access}: the turn started`);
  const start = fake.read().findLast((m) => m.method === "thread/start")!.params!;
  const began = fake.read().find((m) => m.method === "turn/start")!.params!;
  ac.abort();
  await turn;
  await s.close();
  return { start, began, notices: r.notices, home: scratchHome };
}

test("Codex runs each level below Full under Liner Code's profile with the key places closed, as the thread opens and with each turn", { skip: !keepsKeys() && "Codex's sandbox closes places to reading only on a Mac" }, async () => {
  for (const access of ["read", "ask", "edits", "auto", "review"] as const) {
    const { start, began, notices, home: h } = await opened(access, true);
    assert.equal(start.permissions, codexProfile(access), `${access}: the thread's profile`);
    assert.equal(start.sandbox, undefined, `${access}: no legacy sandbox beside it, which Codex refuses`);
    const config = start.config as Record<string, { filesystem: Record<string, unknown> }>;
    assert.equal(config[`permissions.${codexProfile(access)}`].filesystem[join(h, ".ssh")], "deny", `${access}: ~/.ssh is closed`);
    // Codex ends every turn of a thread given profiles and no default with "failed to load workspace requirements" (0.177).
    assert.equal((start.config as Record<string, unknown>).default_permissions, codexProfile(access), `${access}: the profiles go with a default, the level's own`);
    assert.equal(began.permissions, codexProfile(access), `${access}: the turn's profile`);
    assert.equal(began.sandboxPolicy, undefined, `${access}: no legacy sandbox on the turn`);
    assert.deepEqual(notices, [], `${access}: nothing to tell`);
  }
  const full = await opened("full", true);
  assert.equal((full.began.sandboxPolicy as { type: string }).type, "dangerFullAccess", "Full reads everything, as before");
  assert.equal(full.began.permissions, undefined);
  assert.ok((full.start.config as Record<string, unknown>)[`permissions.${CODEX_WRITES}`], "the profiles go with a Full thread too, for a level lowered later");
  assert.equal((full.start.config as Record<string, unknown>).default_permissions, ":danger-full-access", "a Full thread's default is Codex's own full access");
});

test("A Codex that doesn't know profiles runs under its old sandbox, so a lowered level still holds", { skip: !keepsKeys() && "Codex's sandbox closes places to reading only on a Mac" }, async () => {
  const { began, notices } = await opened("auto", false);
  assert.equal((began.sandboxPolicy as { type: string }).type, "workspaceWrite", "the turn falls back to the sandbox it knows");
  assert.equal(began.permissions, undefined);
  assert.deepEqual(notices, []);
});

test("A Codex whose settings refuse the profile opens the thread under its old sandbox, and you're told its commands can read your keys", { skip: !keepsKeys() && "Codex's sandbox closes places to reading only on a Mac" }, async () => {
  const { start, began, notices } = await opened("auto", false, true);
  assert.equal(start.sandbox, "workspace-write", "the thread opened again under the old sandbox");
  assert.equal(start.permissions, undefined);
  assert.equal((start.config as Record<string, unknown>).default_permissions, undefined, "no default names a profile that didn't go");
  assert.equal((began.sandboxPolicy as { type: string }).type, "workspaceWrite");
  assert.equal(notices.length, 1);
  assert.match(notices[0], /keys/);
});
