/*
  Run checks on Instabox (engine/src/instabox-checks.ts, ui/src/app/instabox-checks.ts): which jobs of a workflow file can move and that only
  their machine's name changes, the pull request made through gh's API on a stand-in for GitHub, and when the app offers it. No real gh,
  GitHub or Instabox. Run with `node --test engine/test/instabox-checks.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import type { InstaboxState, RunnerPlan } from "../../contracts/src/index.ts";
import { jobsIn, moveChecks, moveIn, NEEDS_WORKFLOW, runnerPlan, waitsForInstabox, type Gh } from "../src/instabox-checks.ts";
import { Store } from "../src/store.ts";
import { Worklists } from "../src/worklists.ts";
import { canMove, freeFull, stuckSaid } from "../../ui/src/app/instabox-checks.ts";
import { tmpdir } from "./temp.ts";

const CI = `# The checks.
name: CI
on:
  pull_request:

jobs:
  # Linux first.
  core:
    name: Core tests
    runs-on: ubuntu-latest # GitHub's
    steps:
      - name: Say it
        run: |
          runs-on: ubuntu-latest
          echo "jobs:"
  types:
    runs-on: "ubuntu-24.04"
    steps: []
  listed:
    runs-on: [ubuntu-latest]
  mac:
    name: 'macOS'
    runs-on: macos-latest
  old:
    runs-on: ubuntu-22.04
  own:
    runs-on: [self-hosted, linux]
  matrix:
    runs-on: \${{ matrix.os }}
    strategy:
      matrix:
        os: [ubuntu-latest, macos-latest]
  grouped:
    runs-on:
      group: ubuntu-latest
  called:
    uses: ./.github/workflows/other.yml
  moved:
    runs-on: instabox-medium
env:
  runs-on: ubuntu-latest
`;

test("A workflow's jobs are read with their check's name, and only a machine named plainly counts", () => {
  const { name, jobs } = jobsIn(CI);
  assert.equal(name, "CI");
  assert.deepEqual(
    jobs.map((j) => [j.job, j.name, j.on]),
    [
      ["core", "Core tests", "ubuntu-latest"],
      ["types", "types", "ubuntu-24.04"],
      ["listed", "listed", "ubuntu-latest"],
      ["mac", "macOS", "macos-latest"],
      ["old", "old", "ubuntu-22.04"],
      ["moved", "moved", "instabox-medium"],
    ],
  );
});

test("A job named by an expression goes by its id, and one written on one line isn't read", () => {
  const { jobs } = jobsIn("jobs:\n  a:\n    name: Test ${{ matrix.v }}\n    runs-on: ubuntu-latest\n  b: { runs-on: ubuntu-latest }\n");
  assert.deepEqual(jobs.map((j) => [j.job, j.name]), [["a", "a"]]);
});

test("Moving a job changes its machine's name and not one other character", () => {
  const out = moveIn(CI, ["core", "types", "listed", "mac"])!;
  const was = CI.split("\n");
  const now = out.split("\n");
  assert.equal(now.length, was.length);
  assert.deepEqual(
    now.filter((l, i) => l !== was[i]),
    ["    runs-on: instabox-medium # GitHub's", '    runs-on: "instabox-medium"', "    runs-on: [instabox-medium]", "    runs-on: instabox-macos"],
  );
  const windows = "\uFEFFjobs:\r\n  a:\r\n    runs-on: ubuntu-latest\r\n    steps: []\r\n";
  assert.equal(moveIn(windows, ["a"]), windows.replace("ubuntu-latest", "instabox-medium"));
});

test("A job that isn't there any more, or that Instabox has no machine for, moves nothing", () => {
  assert.equal(moveIn(CI, ["core", "gone"]), undefined);
  assert.equal(moveIn(CI, ["old"]), undefined);
  assert.equal(moveIn(CI, ["matrix"]), undefined);
});

type Pull = { number: number; html_url: string; title: string; body: string; head: { ref: string; repo: { full_name: string } | null } };
/** A stand-in for GitHub behind `gh api`: one repository o/tides, whose commits, trees and branches are kept as they are made. */
function fakeGithub(o: { files?: Record<string, string>; private?: boolean; push?: boolean; scopes?: string; refuse?: string; branches?: string[]; pulls?: Pull[] } = {}) {
  const files = o.files ?? { "ci.yml": CI };
  const branches = new Map<string, string>([["main", "c0"], ...(o.branches ?? []).map((b): [string, string] => [b, "c0"])]);
  const pulls: Pull[] = o.pulls ?? [];
  const trees: { base_tree: string; tree: { path: string; mode: string; content: string }[] }[] = [];
  const calls: string[] = [];
  const ok = (v: unknown) => ({ code: 0, stdout: JSON.stringify(v), stderr: "" });
  const no = (status: number, said: string) => ({ code: 1, stdout: "", stderr: `gh: ${said} (HTTP ${status})` });
  const gh: Gh = async (args, input) => {
    assert.equal(args[0], "api");
    if (args.join(" ") === "api -i user") return { code: 0, stdout: `HTTP/2.0 200 OK\r\n${o.scopes === undefined ? "" : `X-Oauth-Scopes: ${o.scopes}\r\n`}\r\n{}`, stderr: "" };
    const method = args[1] === "-X" ? args[2] : "GET";
    const path = args[1] === "-X" ? args[3] : args[1];
    calls.push(`${method} ${path}`);
    if (o.refuse === `${method} ${path}`) return no(422, "Validation Failed");
    const at = path.replace("repos/o/tides/", "");
    const body = input ? JSON.parse(input) : undefined;
    if (path === "repos/{owner}/{repo}") return ok({ full_name: "o/tides", default_branch: "main", private: o.private ?? true, owner: { login: "o" }, permissions: { push: o.push ?? true } });
    if (at === "git/ref/heads/main") return ok({ object: { sha: "c0" } });
    if (at === "git/trees/c0:.github/workflows") return Object.keys(files).length ? ok({ tree: Object.keys(files).map((f) => ({ path: f, mode: "100644", type: "blob", sha: `b-${f}` })) }) : no(404, "Not Found");
    if (at.startsWith("git/blobs/b-")) return ok({ encoding: "base64", content: Buffer.from(files[at.slice(12)]).toString("base64").replace(/(.{60})/g, "$1\n") });
    if (at.startsWith("pulls?")) return ok(pulls);
    if (at.startsWith("git/matching-refs/heads/")) return ok([...branches.keys()].filter((b) => b.startsWith(at.slice(24))).map((b) => ({ ref: `refs/heads/${b}` })));
    if (method === "POST" && at === "git/trees") return trees.push(body), ok({ sha: `t${trees.length}` });
    if (method === "POST" && at === "git/commits") return assert.deepEqual(body.parents, ["c0"]), ok({ sha: "c1" });
    if (method === "POST" && at === "git/refs") return branches.set(body.ref.replace("refs/heads/", ""), body.sha), ok({ ref: body.ref });
    if (method === "POST" && at === "pulls") {
      const p = { number: 40 + pulls.length, html_url: `https://github.com/o/tides/pull/${40 + pulls.length}`, title: body.title, body: body.body, head: { ref: body.head, repo: { full_name: "o/tides" } } };
      return pulls.push(p), ok(p);
    }
    if (method === "DELETE") return branches.delete(at.replace("git/refs/heads/", "")), { code: 0, stdout: "", stderr: "" };
    if (at === "actions/jobs/7") return ok({ status: "queued", labels: ["instabox-medium"], created_at: "2026-12-31T04:00:00Z" });
    if (at === "actions/jobs/8") return ok({ status: "queued", labels: ["ubuntu-latest"], created_at: "2026-12-31T04:00:00Z" });
    return no(404, "Not Found");
  };
  return { gh, calls, branches, pulls, trees, files, wrote: () => calls.filter((c) => !c.startsWith("GET")) };
}
const CORE = { file: ".github/workflows/ci.yml", job: "core" };

test("A private project's Linux and macOS jobs are offered, and a public one's files aren't even read", async () => {
  const plan = await runnerPlan(fakeGithub().gh);
  assert.deepEqual(plan.jobs.map((j) => [j.job, j.os, j.workflow]), [["core", "linux", "CI"], ["types", "linux", "CI"], ["listed", "linux", "CI"], ["mac", "mac", "CI"]]);
  for (const o of [{ private: false }, { push: false }]) {
    const g = fakeGithub(o);
    assert.deepEqual((await runnerPlan(g.gh)).jobs, []);
    assert.equal(g.calls.some((c) => c.includes("trees")), false);
  }
  assert.deepEqual((await runnerPlan(fakeGithub({ files: {} }).gh)).jobs, [], "a repository with no workflows");
});

test("The picked checks move in one commit on a branch of its own, and its pull request says to connect Instabox first", async () => {
  const g = fakeGithub({ scopes: "gist, repo, workflow" });
  assert.deepEqual(await moveChecks(g.gh, [CORE]), { number: 40, url: "https://github.com/o/tides/pull/40" });
  assert.equal(g.trees.length, 1);
  assert.equal(g.trees[0].base_tree, "c0");
  assert.deepEqual(g.trees[0].tree, [{ path: CORE.file, mode: "100644", type: "blob", content: moveIn(CI, ["core"]) }]);
  assert.equal(g.branches.get("main"), "c0", "main is left as it is");
  assert.equal(g.branches.get("liner/checks-on-instabox"), "c1");
  assert.match(g.pulls[0].body, /- Core tests\n/);
  assert.match(g.pulls[0].body, /has to be connected to this repository first/);
});

test("Without the right to change workflow files, nothing is written and the way to give it is said", async () => {
  const g = fakeGithub({ scopes: "gist, read:org, repo" });
  await assert.rejects(moveChecks(g.gh, [CORE]), { message: NEEDS_WORKFLOW });
  assert.deepEqual(g.wrote(), []);
  // A sign-in of another kind names no rights at all, and GitHub is left to say no itself.
  await moveChecks(fakeGithub({ scopes: "" }).gh, [CORE]);
});

test("A workflow file that changed since is never written over", async () => {
  const g = fakeGithub({ files: { "ci.yml": CI.replace("  core:", "  renamed:") } });
  await assert.rejects(moveChecks(g.gh, [CORE]), /changed since/);
  assert.deepEqual(g.wrote(), []);
  await assert.rejects(moveChecks(g.gh, []), /Pick a check first/);
});

test("An open pull request that moves the checks is answered with, and a branch left over keeps its name", async () => {
  const g = fakeGithub({ branches: ["liner/checks-on-instabox"] });
  await moveChecks(g.gh, [CORE]);
  assert.equal(g.pulls[0].head.ref, "liner/checks-on-instabox-2");
  assert.equal(g.branches.get("liner/checks-on-instabox"), "c0");
  assert.deepEqual((await runnerPlan(g.gh)).open, { number: 40, url: "https://github.com/o/tides/pull/40" });
  assert.deepEqual(await moveChecks(g.gh, [CORE]), { number: 40, url: "https://github.com/o/tides/pull/40", already: true });
  assert.equal(g.pulls.length, 1);
});

test("A fork's branch of the same name isn't taken for the project's own pull request", async () => {
  const theirs = { number: 9, html_url: "https://github.com/o/tides/pull/9", title: "", body: "", head: { ref: "liner/checks-on-instabox", repo: { full_name: "x/tides" } } };
  assert.equal((await runnerPlan(fakeGithub({ pulls: [theirs] }).gh)).open, undefined);
});

test("When GitHub doesn't open the pull request, its branch is taken away again", async () => {
  const g = fakeGithub({ refuse: "POST repos/o/tides/pulls" });
  await assert.rejects(moveChecks(g.gh, [CORE]), /Validation Failed/);
  assert.deepEqual([...g.branches.keys()], ["main"]);
});

test("A queued job says it waits for Instabox only when its machine is one of Instabox's", async () => {
  const { gh } = fakeGithub();
  const page = (job: number) => `https://github.com/o/tides/actions/runs/1/job/${job}`;
  assert.equal(await waitsForInstabox(gh, page(7)), Date.parse("2026-12-31T04:00:00Z"));
  assert.equal(await waitsForInstabox(gh, page(8)), undefined);
  assert.equal(await waitsForInstabox(gh, page(9)), undefined, "one GitHub doesn't know");
  assert.equal(await waitsForInstabox(gh, "https://ci.example.com/7"), undefined);
});

test("Inbox's checks ask about queued jobs only with an Instabox account, and the plan is kept until its pull request opens", async () => {
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-ibxc-")));
  store.putProject({ id: "p1", name: "tides", path: "/work/tides", git: true, remote: "o/tides", createdAt: 1 });
  const g = fakeGithub();
  const rows = [
    { name: "Core tests", state: "QUEUED", bucket: "pending", startedAt: "2026-12-31T04:00:00Z", link: "https://github.com/o/tides/actions/runs/1/job/7" },
    { name: "types", state: "IN_PROGRESS", bucket: "pending", startedAt: "2026-12-31T04:00:00Z", link: "https://github.com/o/tides/actions/runs/1/job/8" },
  ];
  let connected = false;
  const w = new Worklists({
    env: {},
    keys: new Map(),
    which: () => "/bin/gh",
    instabox: () => connected,
    run: async (_cmd, args, opt) => (args[0] === "auth" ? { code: 0, stdout: "", stderr: "" } : args[0] === "pr" ? { code: 8, stdout: JSON.stringify(rows), stderr: "" } : g.gh(args, opt.input)),
  });
  assert.equal((await w.checks(store, "p1", 3)).some((c) => c.instaboxSince), false);
  assert.equal(g.calls.length, 0);
  connected = true;
  const [core, types] = await w.checks(store, "p1", 3);
  assert.equal(core.instaboxSince, Date.parse("2026-12-31T04:00:00Z"));
  assert.equal(core.startedAt, undefined, "it hasn't started, though GitHub gives it a time");
  assert.equal(types.instaboxSince, undefined);
  assert.equal(g.calls.filter((c) => c.includes("/jobs/")).length, 1, "a running one isn't asked about");

  assert.equal((await w.runners(store, "p1")).open, undefined);
  const asked = g.calls.length;
  await w.runners(store, "p1");
  assert.equal(g.calls.length, asked);
  await w.moveChecks(store, "p1", [CORE]);
  assert.equal((await w.runners(store, "p1")).open?.number, 40);
});

const PLAN: RunnerPlan = { private: true, canPush: true, jobs: [{ ...CORE, name: "Core tests", workflow: "CI", os: "linux" }] };
type Known = Pick<InstaboxState, "account" | "boxes" | "others">;
const known = (a: Partial<NonNullable<InstaboxState["account"]>> = {}, boxes: { name: string; stands: string }[] = []) => ({ account: { by: "key", tier: "free", staysOn: false, sizes: ["medium"], max: 1, have: 0, at: 1, ...a }, boxes, others: [] }) as unknown as Known;

test("The button shows only for a private project with a check that the plan can run, once Instabox is connected", () => {
  assert.equal(canMove(known(), PLAN), true);
  assert.equal(canMove({ boxes: [], others: [] } as unknown as Known, PLAN), false);
  assert.equal(canMove(undefined, PLAN), false);
  assert.equal(canMove(known(), undefined), false);
  assert.equal(canMove(known(), { ...PLAN, private: false }), false);
  assert.equal(canMove(known(), { ...PLAN, open: { number: 1, url: "" } }), false);
  const mac = { ...PLAN, jobs: [{ ...PLAN.jobs[0], os: "mac" as const }] };
  assert.equal(canMove(known(), mac), false, "the free plan runs no macOS job");
  assert.equal(canMove(known({ tier: "pro" }), mac), true);
});

test("A free plan's one place is taken by any computer there, named when it is known", () => {
  assert.equal(freeFull(known()), undefined);
  assert.deepEqual(freeFull(known({ have: 1 }, [{ name: "old", stands: "gone" }, { name: "harbour-box", stands: "asleep" }])), { by: "harbour-box" });
  assert.deepEqual(freeFull(known({ have: 1 })), {});
  assert.equal(freeFull(known({ tier: "pro", max: 3, have: 3 })), undefined);
});

test("A check that waits for Instabox says how long only after two minutes", () => {
  const now = 1_000_000_000;
  assert.equal(stuckSaid({ instaboxSince: now - 60_000 }, now), undefined);
  assert.equal(stuckSaid({ instaboxSince: now - 14 * 60_000 }, now), "Queued 14 min");
  assert.equal(stuckSaid({ instaboxSince: now - 200 * 60_000 }, now), "Queued 3 h");
  assert.equal(stuckSaid({}, now), undefined);
});
