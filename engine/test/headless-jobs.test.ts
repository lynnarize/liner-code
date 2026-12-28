/*
  Liner headless's jobs (engine/src/headless/jobs.ts): scripts run step by step, each step's end written down, so a job
  carries on from where it was after the daemon stops with the computer under it. Steps are real shell commands in a
  temporary folder. Run with `node --test engine/test/headless-jobs.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { eachOf, Jobs, LOG_CAP, stepsOf, type Job } from "../src/headless/jobs.ts";
import { until } from "./headless-fake-door.ts";

function place(name: string) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), `lc-jobs-${name}-`)));
  const home = join(root, "home");
  const work = join(root, "work");
  mkdirSync(home, { recursive: true, mode: 0o700 });
  mkdirSync(work);
  return { root, home, work, env: { PATH: "/usr/bin:/bin", HOME: root } };
}
const ended = (jobs: Jobs, id: string, ms = 10_000) => until(() => jobs.get(id).state !== "running", ms, `job ${id} to end`);
const read = (f: string) => readFileSync(f, "utf8");

test("A job runs its steps one by one in its folder, with the environment it was given, each step's output in a log of its own", async () => {
  const p = place("order");
  const jobs = new Jobs(p.home);
  try {
    const j = jobs.start({ folder: p.work, env: { ...p.env, TOKEN: "abc" }, commands: stepsOf("# a comment\necho one >> out\n\necho \"$TOKEN $LINER_STEP\" >> out\necho said; echo oops >&2") });
    assert.equal(j.total, 3, "comments and blank lines are left out");
    await ended(jobs, j.id);
    assert.equal(jobs.get(j.id).state, "done");
    assert.equal(read(join(p.work, "out")), "one\nabc 2\n");
    assert.equal(jobs.log(j.id, 3).text, "said\noops\n");
    assert.equal(statSync(join(jobs.dir, j.id, "3.log")).mode & 0o777, 0o600);
    assert.equal(statSync(join(jobs.dir, j.id, "env.json")).mode & 0o777, 0o600);
  } finally {
    await jobs.close();
  }
});

test("--each runs the command once for each line of the list, {} standing for the line wherever it is, as one word that is never shell", async () => {
  const p = place("each");
  assert.deepEqual(eachOf("a\n# skip\nb c\n", ["./scan.sh", "--deep", "{}"]).map((s) => s.item), ["a", "b c"]);
  const lines = "10.0.0.1\nhost two; touch hacked\nit's \"x\" $(touch hacked2)\n";
  const jobs = new Jobs(p.home);
  try {
    // Bare, in double quotes, in single quotes, inside a word given as one argument, and at the end when there's no {}.
    const commands = [
      ...eachOf(lines, ["printf '%s|' {} >> bare"]),
      ...eachOf(lines, ['echo "<{}>" >> dq']),
      ...eachOf(lines, ["echo '<{}>' >> sq"]),
      ...eachOf(lines, ["sh", "-c", 'echo "$1" >> words', "x", "--target={}"]),
      ...eachOf(lines, ["printf '%s|' >> end"]),
    ];
    const j = jobs.start({ folder: p.work, env: p.env, commands });
    await ended(jobs, j.id);
    assert.equal(jobs.get(j.id).state, "done");
    const want = ["10.0.0.1", "host two; touch hacked", `it's "x" $(touch hacked2)`];
    assert.equal(read(join(p.work, "bare")), want.map((w) => `${w}|`).join(""));
    assert.equal(read(join(p.work, "dq")), want.map((w) => `<${w}>\n`).join(""));
    assert.equal(read(join(p.work, "sq")), want.map((w) => `<${w}>\n`).join(""));
    assert.equal(read(join(p.work, "words")), want.map((w) => `--target=${w}\n`).join(""));
    assert.equal(read(join(p.work, "end")), want.map((w) => `${w}|`).join(""));
    assert.ok(!existsSync(join(p.work, "hacked")) && !existsSync(join(p.work, "hacked2")), "a line is a word, never a command");
  } finally {
    await jobs.close();
  }
});

test("A failed step stops the job; resume runs that step again and goes on from it", async () => {
  const p = place("fail");
  const jobs = new Jobs(p.home);
  try {
    const j = jobs.start({ folder: p.work, env: p.env, commands: stepsOf("echo 1 >> out\ntest -e ready || exit 7\necho 3 >> out") });
    await ended(jobs, j.id);
    const s = jobs.get(j.id);
    assert.equal(s.state, "failed");
    assert.deepEqual(s.failedSteps.map((f) => [f.n, f.exit]), [[2, 7]]);
    assert.equal(s.pending, 1, "the step after it waits");
    writeFileSync(join(p.work, "ready"), "");
    jobs.resume(j.id);
    await ended(jobs, j.id);
    assert.equal(jobs.get(j.id).state, "done");
    assert.equal(read(join(p.work, "out")), "1\n3\n", "step 1 isn't run twice");
  } finally {
    await jobs.close();
  }
});

test("--keep-going runs every step past the failed ones and ends failed, naming them; --retries runs a failing step again first", async () => {
  const p = place("keep");
  const jobs = new Jobs(p.home);
  try {
    const j = jobs.start({ folder: p.work, env: p.env, keepGoing: true, retries: 2, commands: stepsOf("echo x >> tries; exit 1\necho done >> out") });
    await ended(jobs, j.id);
    const s = jobs.get(j.id);
    assert.equal(s.state, "failed");
    assert.equal(read(join(p.work, "tries")), "x\nx\nx\n", "one run and two retries");
    assert.equal(read(join(p.work, "out")), "done\n");
    assert.deepEqual(s.failedSteps.map((f) => f.n), [1]);
  } finally {
    await jobs.close();
  }
});

test("A job the daemon was cut off in (the computer stopped under it) carries on at the next start, from the step it was in", async () => {
  const p = place("cut");
  const first = new Jobs(p.home);
  const j = first.start({ folder: p.work, env: p.env, commands: stepsOf("echo 1 >> out\necho 2 >> out\necho 3 >> out") });
  await ended(first, j.id);
  await first.close();
  // job.json as a daemon stopped mid-step 2 leaves it: step 1 done, step 2 running, step 3 pending.
  const file = join(p.home, "jobs", j.id, "job.json");
  const saved = JSON.parse(read(file)) as Job;
  saved.state = "running";
  saved.steps[1].state = "running";
  saved.steps[2].state = "pending";
  delete saved.endedAt;
  writeFileSync(file, JSON.stringify(saved));
  writeFileSync(join(p.work, "out"), "1\n");
  const again = new Jobs(p.home);
  try {
    again.resumeAll();
    await ended(again, j.id);
    assert.equal(again.get(j.id).state, "done");
    assert.equal(read(join(p.work, "out")), "1\n2\n3\n");
    assert.equal((JSON.parse(read(file)) as Job).steps[1].cut, 1, "it says the step ran again after a cut");
  } finally {
    await again.close();
  }
});

test("When the daemon stops, the step at work is ended with its whole process group and the job carries on from that step at the next start", async () => {
  const p = place("quit");
  const jobs = new Jobs(p.home);
  const j = jobs.start({ folder: p.work, env: p.env, commands: stepsOf("echo start >> out; (sleep 30; echo child >> out) & sleep 30; echo late >> out\necho next >> out") });
  await until(() => existsSync(join(p.work, "out")), 5000, "the step to start");
  await jobs.close();
  assert.equal(jobs.get(j.id).state, "running", "left to carry on");
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(read(join(p.work, "out")), "start\n", "nothing it started lives on");
  // Next start: the cut step runs again from its start (here made quick), then the rest.
  const file = join(p.home, "jobs", j.id, "job.json");
  const saved = JSON.parse(read(file)) as Job;
  assert.equal(saved.steps[0].state, "pending");
  saved.steps[0].command = "echo again >> out";
  writeFileSync(file, JSON.stringify(saved));
  const again = new Jobs(p.home);
  try {
    again.resumeAll();
    await ended(again, j.id);
    assert.equal(read(join(p.work, "out")), "start\nagain\nnext\n");
  } finally {
    await again.close();
  }
});

test("A stopped job stays stopped at the next start until it's resumed", async () => {
  const p = place("stop");
  const jobs = new Jobs(p.home);
  const j = jobs.start({ folder: p.work, env: p.env, commands: stepsOf("sleep 30\necho after >> out") });
  await until(() => jobs.get(j.id).current !== undefined, 5000, "the step to start");
  assert.equal((await jobs.stop(j.id)).state, "stopped");
  await jobs.close();
  const again = new Jobs(p.home);
  try {
    again.resumeAll();
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(again.get(j.id).state, "stopped");
    assert.ok(!existsSync(join(p.work, "out")));
  } finally {
    await again.close();
  }
});

test("A step's log keeps its first 5 MB and says the rest was left out", async () => {
  const p = place("cap");
  const jobs = new Jobs(p.home);
  try {
    const j = jobs.start({ folder: p.work, env: p.env, commands: [{ command: `head -c ${LOG_CAP + 4096} /dev/zero | tr '\\0' x` }] });
    await ended(jobs, j.id, 20_000);
    const size = statSync(join(jobs.dir, j.id, "1.log")).size;
    assert.ok(size > LOG_CAP && size < LOG_CAP + 200, String(size));
    assert.match(jobs.log(j.id, 1, 200).text, /the rest of this step's output was left out/);
  } finally {
    await jobs.close();
  }
});

test("A step that leaves a process running in the background ends when its shell does, and the job goes on to the next step", async () => {
  const p = place("behind");
  const jobs = new Jobs(p.home);
  try {
    // The sleep keeps the step's output pipe open after its shell has exited: the step is still over when the shell is.
    const j = jobs.start({ folder: p.work, env: p.env, commands: stepsOf("sleep 8 &\necho next >> out") });
    await ended(jobs, j.id, 4000);
    assert.equal(jobs.get(j.id).state, "done");
    assert.equal(read(join(p.work, "out")), "next\n");
  } finally {
    await jobs.close();
  }
});

test("A job whose saved file is malformed is left out rather than stopping the daemon from starting or listing its jobs", async () => {
  const p = place("malformed");
  const first = new Jobs(p.home);
  const good = first.start({ folder: p.work, env: p.env, commands: stepsOf("echo good >> out") });
  await ended(first, good.id);
  await first.close();
  const bad = (id: string, job: unknown) => {
    mkdirSync(join(p.home, "jobs", id), { recursive: true });
    writeFileSync(join(p.home, "jobs", id, "job.json"), JSON.stringify(job));
  };
  const base = { name: "x", folder: p.work, createdAt: 1, state: "running", keepGoing: false, retries: 0 };
  bad("job_nullstep", { ...base, id: "job_nullstep", steps: [null] });
  bad("job_numcommand", { ...base, id: "job_numcommand", steps: [{ command: 42, state: "running", failures: 0, cut: 0 }] });
  bad("job_nofolder", { ...base, id: "job_nofolder", folder: 7, steps: [{ command: "true", state: "pending", failures: 0, cut: 0 }] });
  const again = new Jobs(p.home);
  try {
    again.resumeAll();
    assert.deepEqual(again.list().map((j) => j.id), [good.id]);
  } finally {
    await again.close();
  }
});

test("A job's folder must be there, and a job needs a step", () => {
  const p = place("bad");
  const jobs = new Jobs(p.home);
  assert.throws(() => jobs.start({ folder: join(p.root, "nowhere"), env: p.env, commands: stepsOf("true") }), /There's no folder/);
  assert.throws(() => jobs.start({ folder: p.work, env: p.env, commands: stepsOf("# nothing\n") }), /no steps/);
});
