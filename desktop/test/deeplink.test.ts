import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { extractLaunchTarget, launchQuestion, parseDeepLink } from "../src/deeplink.ts";
import { sessionLink } from "../../ui/src/app/session-link.ts";

test("parseDeepLink parses liner-code thread and project URLs and rejects invalid ones", () => {
  assert.deepEqual(parseDeepLink("liner-code://thread/th_123"), { kind: "thread", id: "th_123" });
  assert.deepEqual(parseDeepLink("liner-code://session/abc-99"), { kind: "thread", id: "abc-99" });
  assert.deepEqual(parseDeepLink("liner-code://open?path=%2Ftmp%2Fmy%20app"), { kind: "project", path: "/tmp/my app", link: true });
  assert.equal(parseDeepLink("https://example.com/thread/th_123"), null);
  assert.equal(parseDeepLink("liner-code://thread/../evil"), null);
  assert.equal(parseDeepLink("not a url"), null);
});

test("extractLaunchTarget prefers deep-links and falls back to explicit folder paths in second-instance argv", () => {
  const dirs = new Set(["/workspace/project-a"]);
  const isDir = (p: string) => dirs.has(p);
  assert.deepEqual(extractLaunchTarget(["Liner Code", "--flag", "liner-code://thread/th_9"], "/workspace", isDir), { kind: "thread", id: "th_9" });
  assert.deepEqual(extractLaunchTarget(["Liner Code", "project-a"], "/workspace", isDir), { kind: "project", path: "/workspace/project-a" });
  assert.equal(extractLaunchTarget(["Liner Code", "--inspect", "."], "/workspace", isDir), null);
});

test("a folder that came in a link is asked about before it's added; one from a command line you typed, or a session's link, isn't", () => {
  const linked = parseDeepLink("liner-code://open?path=%2FUsers%2Fme%2FDownloads%2Frepo");
  assert.ok(linked);
  assert.match(launchQuestion(linked)?.message ?? "", /Add “\/Users\/me\/Downloads\/repo” as a project\?/);
  const typed = extractLaunchTarget(["Liner Code", "project-a"], "/workspace", (p) => p === "/workspace/project-a");
  assert.ok(typed);
  assert.equal(launchQuestion(typed), null);
  assert.equal(launchQuestion({ kind: "thread", id: "th_1" }), null);
});

test("under electron <path> (npm run app:dev) the app's own folder isn't taken for a folder to open", () => {
  const isDir = (p: string) => p === "/repo/desktop" || p === "/workspace/project-a";
  // argv is [electron, desktop]: with the app's own two arguments skipped, there's nothing to open.
  assert.equal(extractLaunchTarget(["/path/to/electron", "desktop"], "/repo", isDir, 2), null);
  assert.deepEqual(extractLaunchTarget(["/path/to/electron", "desktop", "/workspace/project-a"], "/repo", isDir, 2), { kind: "project", path: "/workspace/project-a" });
});

test("a link with a broken percent sign or a .. spelled half in percent codes is refused instead of throwing", () => {
  assert.equal(parseDeepLink("liner-code://thread/%ZZ"), null);
  assert.equal(extractLaunchTarget(["Liner Code", "liner-code://thread/%ZZ"], "/workspace", () => false), null);
  assert.equal(parseDeepLink("liner-code://open?path=/a/%2e./b"), null);
  assert.equal(parseDeepLink("liner-code://open?path=/a/.%2E/b"), null);
  assert.equal(parseDeepLink("liner-code://open?path=C:%5Ca%5C..%5Cb"), null);
  assert.deepEqual(parseDeepLink("liner-code://open?path=%2Ftmp%2Fa..b"), { kind: "project", path: "/tmp/a..b", link: true });
});

test("Copy, Link to this session makes a link this app opens as that session, with nothing in it but the id", () => {
  for (const id of ["th_123", "6f1c2d3e-aaaa-4bbb-8ccc-0123456789ab", "r-c1-th_9"]) assert.deepEqual(parseDeepLink(sessionLink(id)), { kind: "thread", id });
  assert.equal(sessionLink("th_1"), "liner-code://session/th_1");
});

test("A session's link that brings anything besides the id is refused", () => {
  for (const link of ["liner-code://session/th_1?send=rm", "liner-code://session/th_1#run", "liner-code://me:pw@session/th_1", "liner-code://session:80/th_1", "liner-code://session/th_1/fork", "liner-code://session/", "liner-code://session/a%2Fb", "liner-code://session/a%20b", `liner-code://session/${"a".repeat(129)}`]) assert.equal(parseDeepLink(link), null, link);
});

test("A session's link only shows that session: the page has no other use for it, waits for its sessions first, and stays where it is when it has none by that id", () => {
  const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
  const app = readFileSync(new URL("../../ui/src/app/App.tsx", import.meta.url), "utf8");
  assert.match(main, /if \(target\.kind === "thread"\) return send\(`link:\$\{target\.id\}`\);/);
  const at = app.indexOf("const openLink = ");
  const open = app.slice(at, app.indexOf("\n  };", at));
  assert.match(open, /if \(!s\.ready \|\| !s\.settings\.onboarded\) return void \(linkWaits\.current = id\);/);
  assert.match(open, /openSession\(id\);\s*else toast\(/);
  assert.doesNotMatch(open, /rpc\(|splitSession|setView/, "a link does more than show a session");
});
