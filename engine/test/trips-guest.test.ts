/*
  What a server does with a session of the person's Mac (trip-guest.ts): it begins once, after its wait and with the very files named,
  is held to the Mac's rules, and lets go of it once the Mac has it back (killed on the way: trips-killed.test.ts).
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TripAnswer } from "../../contracts/src/index.ts";
import { TRIP_KEPT_MS } from "../../contracts/src/index.ts";
import { git, until } from "./bots-stand-in.ts";
import { rig, step, think, type Rig, type Work } from "./trips-rig.ts";

/** At work on the Mac between two steps, and one step on the server. */
const work: Work = async ({ sink, signal, side, cwd, n }) => {
  if (side === "mac" && n === 1) {
    writeFileSync(join(cwd, "a.txt"), "changed here\n");
    await step(sink, signal, "npm test");
    return think(signal);
  }
  if (side === "server") await step(sink, signal, "echo there", () => writeFileSync(join(cwd, "there.txt"), "made there\n"));
  sink.text(side === "server" ? "Finished there." : "Back here.");
};
const between = (r: Rig, id: string) => until(() => r.items(id).some((x) => x.kind === "tool" && x.status === "done"), "the step");
/** The session's last "go" said to the server once more, as a doubled message. */
const again = (r: Rig) => r.server.call<Record<string, unknown>>("trip.go", r.link.params.findLast((x) => x.method === "trip.go")!.params);

test("The server begins only after its wait, and once, however often it is told to go", { timeout: 60_000 }, async (t) => {
  const r = await rig(t, { on: true, begin: 700 });
  r.f.work = work;
  const id = await r.session();
  await between(r, id);
  await r.mac.trips.refresh(id);
  assert.deepEqual(await r.mac.call("trips.sleep", {}), { went: 1 });
  const g = r.guest(id)!;
  assert.equal(g.guest?.state, "hold");
  assert.deepEqual(await again(r), { took: true });
  await new Promise((ok) => setTimeout(ok, 300));
  assert.equal(r.f.told.filter((x) => x.side === "server").length, 0, "nothing runs while it waits");
  assert.equal(r.guest(id)?.worktree, undefined);
  await until(() => r.guest(id)?.status === "done", "the work there", 1500);
  assert.deepEqual(await again(r), { took: true });
  await new Promise((ok) => setTimeout(ok, 200));
  assert.equal(r.f.told.filter((x) => x.side === "server").length, 1);
  assert.match(r.f.told.at(-1)!.text, /as their Mac went to sleep/);
  assert.equal(r.server.store.threads.filter((x) => x.guest).length, 1);
  // Nobody at the server's own window sees it, and nothing there can write to it.
  assert.deepEqual(((await r.server.api.hello()) as { threads: unknown[] }).threads, []);
  await assert.rejects(r.server.call("thread.send", { id, text: "hey" }), /another computer's/);
});

test("The server never begins when its files don't come out as the ones named, and the session goes on on the Mac", { timeout: 60_000 }, async (t) => {
  const r = await rig(t, { on: true, begin: 300 });
  r.f.work = work;
  const id = await r.session();
  await between(r, id);
  await r.mac.trips.refresh(id);
  assert.deepEqual(await r.mac.call("trips.sleep", {}), { went: 1 });
  const g = r.guest(id)!.guest!;
  r.server.store.patchThread(id, { guest: { ...g, tree: "0".repeat(40) } });
  await until(() => Boolean(r.guest(id)?.guest?.problem), "it to say why it can't begin", 1500);
  assert.equal(r.guest(id)?.guest?.state, "hold");
  assert.equal(r.f.told.filter((x) => x.side === "server").length, 0);
  await r.mac.call("trips.wake", {});
  await r.at(id, "kept");
  await r.quiet(id);
  assert.equal(r.f.told.at(-1)?.side, "mac");
  assert.deepEqual(r.f.twice, []);
});

test("A recall during the wait gives the session back unstarted, with its own tool session kept here", { timeout: 60_000 }, async (t) => {
  const r = await rig(t, { on: true, begin: 60_000 });
  r.f.work = work;
  const id = await r.session();
  await between(r, id);
  const own = r.thread(id).providerSession;
  assert.ok(own);
  await r.mac.trips.refresh(id);
  assert.deepEqual(await r.mac.call("trips.sleep", {}), { went: 1 });
  await r.mac.call("trips.wake", {});
  await r.at(id, "kept");
  assert.equal(r.link.hurried, 1);
  await r.quiet(id);
  assert.equal(r.f.told.filter((x) => x.side === "server").length, 0);
  assert.equal(r.thread(id).providerSession, own);
  assert.equal(r.f.told.at(-1)?.resumed, true);
  assert.match(r.f.told.at(-1)!.text, /nothing ran there/);
  assert.deepEqual(r.notes(id), ["went", "kept"]);
  await until(() => !r.guest(id), "the server to let go of it");
  assert.ok(!existsSync(join(r.homes.server, "worktrees")) || !readdirSync(join(r.homes.server, "worktrees")).length);
});

test("A rule that refuses a command on the Mac refuses it on the server, and no level is higher there", { timeout: 60_000 }, async (t) => {
  const r = await rig(t);
  await r.mac.call("settings.save", { permissionRules: [{ kind: "command", pattern: "make deploy*", action: "deny" }], capUsd: 5 });
  // The server's own rule lets it by; the Mac's is the stricter.
  await r.server.call("settings.save", { permissionRules: [{ kind: "command", pattern: "make *", action: "allow" }] });
  const said: Record<string, { allow: boolean; reason?: string }> = {};
  r.f.work = async (x) => {
    if (x.side !== "server") return work(x);
    const ask = (command: string) => x.sink.approve({ tool: "Bash", title: `Run ${command}`, risk: "medium", fields: [{ label: "Command", value: command }], rule: "make" }, x.signal);
    said.deploy = await ask("make deploy");
    said.build = await ask("make build");
  };
  const id = await r.session("Deploy it", { access: "full" });
  await between(r, id);
  await r.mac.call("trips.send", { threadId: id });
  await r.at(id, "away");
  // What no rule on the Mac lets by is asked about there too, and the ask waits there.
  await until(() => r.guest(id)?.status === "waiting", "the card there", 1500);
  assert.equal(said.deploy.allow, false);
  assert.match(said.deploy.reason!, /permission rule/);
  assert.equal(said.build, undefined);
  assert.equal(r.f.told.find((x) => x.side === "server")?.access, "auto");
  assert.equal(r.guest(id)?.guest?.rules.capUsd, 5);
  assert.ok(r.items(id).some((x) => x.kind === "notice" && x.trip?.what === "went" && x.trip.asAuto), "the chat says it works as Auto there");
  // Called back, the agent goes on here, and asks again.
  r.f.work = work;
  await r.mac.call("trips.back", { threadId: id });
  await r.at(id, "home");
  await until(() => r.f.told.at(-1)?.side === "mac", "it to go on here", 1500);
  assert.deepEqual([r.f.told.at(-1)!.access, r.thread(id).access, r.thread(id).fullAgain], ["auto", "auto", true], "by itself it goes on as Auto, until the person writes (trips-attack.test.ts)");
  assert.ok(!r.items(id).some((x) => x.kind === "approval" && x.turn > 1), "an ask there is no word of the person's here, whatever became of it");
});

test("Another Mac's sessions are never said to one that asks, and its own files on the server are for that person alone to read", { timeout: 60_000 }, async (t) => {
  const r = await rig(t);
  r.f.work = work;
  const id = await r.session();
  await between(r, id);
  await r.mac.call("trips.send", { threadId: id });
  await r.at(id, "away");
  const trip = r.trip(id)!;
  const other = { mac: "mac_other", threadId: id };
  assert.deepEqual((await r.server.call<{ held: unknown[] }>("trip.held", other)).held, []);
  assert.equal((await r.server.call<TripAnswer>("trip.recall", { ...other, id: trip.id, epoch: trip.epoch })).is, "never");
  await assert.rejects(r.server.call("trip.out", { ...other, id: trip.id }), /isn't packed/);
  assert.equal(((await r.server.call("trip.put", { ...other, projectId: r.guest(id)!.projectId, from: "p" })) as { ok: boolean }).ok, false);
  await until(() => r.guest(id)?.status === "done", "the work there", 1500);
  await r.mac.call("trips.back", { threadId: id });
  await r.at(id, "home");
  for (const f of [join(r.homes.server, "trips", id)]) {
    assert.equal(statSync(f).mode & 0o777, 0o700);
    for (const x of readdirSync(f)) if (!x.startsWith("over-")) assert.equal(statSync(join(f, x)).mode & 0o077, 0, x);
  }
});

test("What was given back stays on the server for seven days and then goes, and a no takes a project's copies away at once", { timeout: 60_000 }, async (t) => {
  const r = await rig(t);
  r.f.work = work;
  const id = await r.session();
  await between(r, id);
  await r.mac.call("trips.send", { threadId: id });
  await r.at(id, "away");
  await until(() => r.guest(id)?.status === "done", "the work there", 1500);
  const { path } = r.guest(id)!.worktree!;
  const repo = r.server.store.projects.find((p) => p.id === r.guest(id)!.projectId)!.path;
  await r.mac.call("trips.back", { threadId: id });
  await r.at(id, "home");
  await until(() => !r.trip(id)!.owes, "done");
  assert.equal(readFileSync(join(path, "there.txt"), "utf8"), "made there\n");
  await r.server.guests.sweep(Date.now() + TRIP_KEPT_MS - 60_000);
  assert.ok(existsSync(path));
  await r.server.guests.sweep(Date.now() + TRIP_KEPT_MS + 60_000);
  assert.ok(!existsSync(path));
  assert.ok(!existsSync(join(r.homes.server, "trips", id)));
  assert.equal(await git(repo, "for-each-ref", "--format=%(refname)", "refs/liner", "refs/heads/liner"), "");
  // A ready copy, and then the no.
  r.f.work = async (x) => (x.side === "mac" ? think(x.signal) : undefined);
  const id2 = await r.session("More");
  await until(() => r.mac.runtime.runningTurn(id2) !== undefined, "a turn");
  r.link.lose.set("trip.go", "before");
  await r.mac.call("trips.send", { threadId: id2 });
  await r.at(id2, "kept", "calling");
  await r.at(id2, "kept");
  assert.ok(existsSync(join(r.homes.server, "trips", id2, "copy.json")));
  await r.mac.call("trips.answer", { projectId: r.project.id, serverId: "s_1", yes: false });
  await until(() => !existsSync(join(r.homes.server, "trips", id2)), "the copy to go");
  await until(() => !r.mac.store.projects.find((p) => p.id === r.project.id)?.trips?.s_1.tell, "it to be told once");
  assert.equal(await git(repo, "for-each-ref", "--format=%(refname)", "refs/liner"), "");
  assert.equal((await r.mac.call<{ stays?: string }>("trips.plan", { threadId: id2 })).stays, "no");
});

test("A server that couldn't save that it let go of a session doesn't say it has, and lets go of it when asked again after a restart", { timeout: 60_000 }, async (t) => {
  const r = await rig(t, { begin: 30 });
  r.f.work = work;
  const id = await r.session();
  await between(r, id);
  r.link.never.add("trip.done");
  await r.mac.call("trips.send", { threadId: id });
  await until(() => r.guest(id)?.status === "done", "the work there", 1500);
  await r.mac.call("trips.back", { threadId: id });
  await until(() => r.trip(id)?.step === "home", "it to be home", 1500);
  // Its disk is full: what it lets go of now is gone from its memory alone.
  const { mac, id: trip } = r.guest(id)!.guest!;
  const flush = r.server.store.flush;
  r.server.store.flush = () => {
    throw new Error("No space left on the disk.");
  };
  const said = await Promise.allSettled([r.server.guests.done({ mac, id: trip }), r.server.guests.done({ mac, id: trip })]);
  assert.deepEqual(said.map((x) => x.status), ["rejected", "rejected"], "also when it is asked twice at once");
  await assert.rejects(r.server.guests.done({ mac, id: trip }), /No space left/, "nor is it said from memory as it is asked again");
  r.server.store.flush = flush;
  r.restartServer();
  assert.equal(r.guest(id)?.guest?.state, "back", "it has it still, as its disk says");
  await r.server.guests.done({ mac, id: trip });
  assert.equal(r.server.store.threads.length, 0);
  r.link.never.clear();
  await until(() => !r.trip(id)?.owes, "the Mac to have told it", 1500);
  assert.deepEqual(r.items(id).flatMap((x) => (x.kind === "notice" && x.trip ? [x.trip.what] : [])), ["went", "back"], "nothing is said to be kept beside");
});

test("A session called back right after its server crashed under it goes on on the Mac, as one whose step was cut", { timeout: 60_000 }, async (t) => {
  const r = await rig(t, { begin: 30 });
  let there = 0;
  r.f.work = async (w) => {
    if (w.side !== "server") return work(w);
    there++;
    await step(w.sink, w.signal, "echo there", () => writeFileSync(join(w.cwd, "there.txt"), "made there\n"));
    return think(w.signal);
  };
  const id = await r.session();
  await between(r, id);
  await r.mac.call("trips.send", { threadId: id });
  await until(() => r.server.store.timeline(id).some((x) => x.kind === "tool" && x.title === "Run echo there" && x.status === "done"), "the step there", 1500);
  const g = r.guest(id)!.guest!;
  // On its disk is that the turn runs, as a moment later it would be by itself.
  r.server.store.flush();
  r.restartServer();
  // Before the server has begun the turn it would carry it on with.
  await r.server.guests.recall({ mac: g.mac, id: g.id, threadId: id, epoch: g.epoch });
  await r.mac.call("trips.back", { threadId: id });
  await until(() => r.trip(id)?.step === "home", "it to be home", 1500);
  assert.equal(there, 1, "it began nothing more there");
  await until(() => r.f.told.filter((x) => x.side === "mac").length === 2, "it to go on here", 1500);
  assert.match(r.f.told.at(-1)!.text, /Your last step was stopped before it finished/);
  assert.equal(r.read("there.txt"), "made there\n");
});
