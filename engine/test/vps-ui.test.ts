// "I have a VPS" in Add a computer (ui/src/app/settings/vps-words.ts, AddVps.tsx, AddEnvironment.tsx): which box a problem goes under, which
// screen a run leads to, the steps' words, and what the ready screen says. What only the pop-up does with the password is read from its source.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readDictionary, wordFor } from "../../ui/lang/dictionary.ts";
import { VPS_STEPS, type VpsProblemKind, type VpsRun } from "../../contracts/src/vps.ts";
import { saferWatch } from "../../ui/src/app/settings/vps-watch.ts";
import * as w from "../../ui/src/app/settings/vps-words.ts";

const ui = (p: string) => readFileSync(fileURLToPath(new URL(`../../ui/src/app/${p}`, import.meta.url)), "utf8");
const view = ui("settings/AddVps.tsx");
const dlg = ui("settings/AddEnvironment.tsx");
const steps = (done: number, at: "working" | "failed" = "working"): VpsRun["steps"] => VPS_STEPS.map((key, i) => ({ key, state: i < done ? "done" : i === done ? at : "waiting" }));
const run = (over: Partial<VpsRun> = {}): VpsRun => ({ id: "r1", address: "203.0.113.25", user: "ubuntu", way: "password", steps: steps(0), ...over });
const p = (kind: VpsProblemKind, message = "") => ({ kind, message });
const HERE = "this Mac";

test("A problem is said under the box it is about, and one about none of them under them all in the engine's own words.", () => {
  assert.deepEqual((["address", "reach", "listed", "user", "password"] as const).map((k) => w.wrongOf(p(k)).field), ["address", "address", "address", "user", "password"]);
  assert.equal(w.wrongOf(p("reach")).text, "Nothing answered there. Check the address, and that the server is on.");
  assert.equal(w.wrongOf(p("listed", "Harbor")).text, "This server is in your list already, as Harbor.");
  assert.deepEqual(w.wrongOf(p("other", "There's no ssh on this computer's PATH.")), { field: "all", text: "There's no ssh on this computer's PATH." });
  assert.ok(w.wrongOf(p("other")).text, "never an empty line");
});

test("A look that finds something wrong stays on the form it was typed in, whatever it is, since there is no run to show the steps of.", () => {
  for (const kind of ["address", "user", "reach", "listed", "password", "key", "dropped", "other"] as const) {
    assert.equal(w.screenOf(p(kind), "password"), "form", kind);
    assert.equal(w.screenOf(p(kind), "key"), "line", kind);
  }
  assert.equal(w.screenOf(p("changed"), "password"), "changed");
});

test("A run that stops leads to the screen that can put it right, and once something is done the steps stay on screen.", () => {
  const after = (kind: VpsProblemKind, done = 0, way: VpsRun["way"] = "password") => w.screenAfter(run({ way, steps: steps(done, "failed"), problem: p(kind) }));
  assert.equal(after("password"), "form");
  assert.equal(after("password", 2), "form", "sudo wants it again");
  assert.equal(after("keys-only"), "keys");
  assert.equal(after("expired"), "expired");
  assert.equal(after("changed", 3), "changed");
  assert.equal(after("reach"), "form", "nothing was reached yet, so it is about the address");
  assert.equal(after("reach", 2), "run");
  assert.equal(after("dropped"), "run");
  assert.equal(after("other", 2), "run");
  assert.equal(after("key", 0, "key"), "line", "the pasted line didn't let it in: the line is shown again");
  assert.equal(w.screenAfter(run()), "run");
  assert.equal(w.screenAfter(run({ ready: { computerId: "c", serverId: "s", system: "Ubuntu 24.04", hello: { none: "failed" } } })), "ready");
});

test("The six steps say what each does and what it did, and the way with the pasted line never speaks of a password that was typed.", () => {
  const all = w.vpsSteps(run({ steps: steps(6) }), "password", "ubuntu", "203.0.113.25", HERE);
  assert.deepEqual(all.map((s) => s.title), ["Signed in with your password", "Switched to a key", "Got the server ready", "Installed Liner Code", "It stays on", "It said hello"]);
  assert.equal(all[0].note, "ubuntu at 203.0.113.25");
  assert.equal(all[3].note, "The same version as this Mac's");
  const key = w.vpsSteps(run({ way: "key", steps: steps(1) }), "key", "ubuntu", "203.0.113.25", HERE);
  assert.deepEqual(key.slice(0, 2).map((s) => [s.title, s.note]), [["Signed in with the key", "ubuntu at 203.0.113.25"], ["Check the key", "No password was needed"]]);
  assert.deepEqual(w.vpsSteps(null, "password", "a", "b", HERE).map((s) => s.state), ["working", "waiting", "waiting", "waiting", "waiting", "waiting"], "before the first read the first step is at work");
});

test("The foot says which step it is on and about how long the rest takes, less as it goes.", () => {
  const at = (n: number) => w.leftLine(w.vpsSteps(run({ steps: steps(n) }), "password", "a", "b", HERE));
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(at), ["Step 1 of 6, about 3 minutes left", "Step 2 of 6, about 3 minutes left", "Step 3 of 6, about 2 minutes left", "Step 4 of 6, about 2 minutes left", "Step 5 of 6, about a minute left", "Step 6 of 6, about a minute left", "Step 6 of 6, about a minute left"]);
});

test("Try again keeps what is done and puts the step that stopped at work, and a run that can't be read any more shows no step at work.", () => {
  const stopped = run({ steps: steps(3, "failed"), problem: p("dropped"), needsPassword: true });
  const on = w.goesOn(stopped);
  assert.deepEqual(on.steps, steps(3));
  assert.equal(on.problem ?? on.needsPassword, undefined);
  const lost = w.lostVps(run({ steps: steps(3) }), "That run is over.");
  assert.deepEqual(lost.steps, steps(3, "failed"));
  assert.equal(lost.problem?.message, "That run is over.");
});

test("A command to paste always comes with what to do with it, whatever words the reason has, and without a command nothing is said of one.", () => {
  for (const why of ["Git couldn't be put on it.", "Run this and that is missing there."]) {
    const x = w.stopWords({ ...p("other", why), command: "x" });
    assert.deepEqual([x.line, x.how], [why, "Paste this in your provider's web console, then try again."]);
  }
  assert.equal(w.stopWords(p("other", "No room there.")).how, undefined);
  assert.equal(w.stopWords(p("dropped")).title, "Your VPS stopped answering");
});

test("The ready screen says what the server was sold as, and names bots only to someone with bots.", () => {
  assert.equal(w.serverLine({ system: "Ubuntu 24.04", cores: 2, memory: 3.83 * 1024 ** 3 }), "Ubuntu 24.04, 2 cores, 4 GB");
  assert.equal(w.serverLine({ system: "Debian 13", cores: 1, memory: 0.96 * 1024 ** 3 }), "Debian 13, 1 core, 1 GB");
  assert.equal(w.serverLine({ system: "Debian 13", memory: 492 * 1024 ** 2 }), "Debian 13, 492 MB");
  assert.equal(w.serverLine({ system: "Debian 13" }), "Debian 13");
  assert.equal(w.atOnce({ sessions: 1, bots: 1 }, true), "1 session and 1 bot");
  assert.equal(w.atOnce({ sessions: 3, bots: 2 }, false), "3 sessions");
  assert.equal(w.atOnce({}, true), "");
});

test("With no answer from there it still says that the server works, and what gives it a model.", () => {
  assert.match(w.noHello({ none: "no-model" }), /^It works, .*Add an API key, or sign in to a tool/);
  assert.match(w.noHello({ none: "failed", why: "No answer came in time." }), /^It works, .*No answer came in time\.$/);
  assert.match(w.noHello({ none: "failed" }), /^It works, /);
});

test("That bots go there says all that goes with them before the press: the keys they use, and their customers where there are any.", () => {
  for (const customers of [true, false]) {
    assert.match(w.botsGo(customers), /once you press Done\. The keys they use are kept there too\.$/);
    assert.equal(/customers on Telegram/.test(w.botsGo(customers)), customers);
  }
});

test("Make it safer says what it will do, that the web console stays a way in, and never that password sign-in is off when it isn't.", () => {
  assert.equal(w.saferWords({ at: "ask", updates: 298 }, HERE, "password")?.line, "Turns off password sign-in and installs 298 updates. About 4 minutes.");
  assert.equal(w.saferWords({ at: "ask", updates: 1 }, HERE, "password")?.line, "Turns off password sign-in and installs 1 update. About 4 minutes.");
  assert.equal(w.saferWords({ at: "ask" }, HERE, "password")?.line, "Turns off password sign-in. About a minute.", "a server with no apt");
  assert.equal(w.saferWords({ at: "ask", updates: 298 }, HERE, "password")?.more, "If this Mac is ever lost, your provider's web console still lets you in with the server's password.");
  assert.equal(w.saferWords({ at: "ask", keysOnly: true, updates: 0 }, HERE, "password"), undefined, "nothing left to do");
  assert.equal(w.saferWords({ at: "done", keysOnly: true, updates: 298, restarted: true }, HERE, "password")?.line, "Only your key signs in. 298 updates are in, and it restarted by itself.");
  assert.equal(w.saferWords({ at: "done", keysOnly: true }, HERE, "password")?.line, "Only your key signs in.");
  const no = w.saferWords({ at: "failed", problem: p("other", "It still takes passwords.") }, HERE, "password")!;
  assert.equal(no.line, "Password sign-in stays on. It still takes passwords.");
  assert.equal(no.more, undefined);
  const half = w.saferWords({ at: "failed", keysOnly: true, updates: 298, problem: p("other", "The updates didn't start.") }, HERE, "password")!;
  assert.match(half.line, /^Password sign-in is off, .* The updates didn't start\.$/);
  assert.equal(half.button, "Try again");
  for (const at of ["keys", "updates", "restart"] as const) assert.ok(w.saferWords({ at }, HERE, "password")?.works && !w.saferWords({ at }, HERE, "password")?.button && w.saferGoes({ at }), at);
  assert.equal(w.saferGoes({ at: "done" }), false);
});

test("The password is held in the pop-up's state alone: it goes with vps.start and vps.again, past nothing that keeps or shows words, and is emptied when they answer.", () => {
  assert.match(view, /const \[password, setPassword\] = useState\(""\);/);
  // Both calls empty it whichever way they end.
  assert.equal((view.match(/\} finally \{\s*setPassword\(""\);/g) ?? []).length, 2);
  assert.doesNotMatch(view, /localStorage|sessionStorage|console\.\w+\(|toast\([^)]*password/);
  assert.deepEqual([...view.matchAll(/rpcMac\("(vps\.\w+)", \{[^\n]*\bpassword\b/g)].map((m) => m[1]), ["vps.start", "vps.again"]);
  // Straight to this Mac's own engine: rpc would take it past the look for keys in a person's words, or to a server's engine.
  assert.doesNotMatch(view, /\brpc\(/);
  assert.match(view, /type="password"/);
  assert.match(view, /autoComplete="off"/);
});

test("Closing the pop-up stops a run that goes, also one the engine names only after that, and on a ready server it is as Done with the box not ticked.", () => {
  assert.match(view, /if \(live\.current\) void rpcMac\("vps\.cancel", \{ runId: live\.current \}\)/);
  assert.match(view, /if \(ready\.current\) void rpcMac\("vps\.done", \{ runId: ready\.current, bots: false \}\)/);
  assert.equal((view.match(/if \(gone\.current\) return void rpcMac\("vps\.cancel"/g) ?? []).length, 2);
  assert.match(view, /onClick=\{\(\) => onDone\(says && go\)\}/, "bots go only on Done, and only where it was said");
});

test("Add a computer first asks which kind, and what was asked for in another place goes straight on as before.", () => {
  assert.match(dlg, /const straight = Boolean\(target \|\| asked \|\| start === "code"\);/);
  assert.match(dlg, /useState<At>\(straight \? "others" : "kind"\)/);
  assert.match(dlg, /onInstabox=\{\(\) => leave\(onInstabox\)\}/, "one pop-up gives way to the other");
  assert.match(dlg, /\{!os\.windows && \(\s*<button[^\n]*data-vps=""/, "no VPS from Windows yet");
  // The app does ask for a server's password now, so the other ways say it of themselves alone.
  assert.match(dlg, /This way Liner Code signs in with the keys your SSH already uses\. It never asks for the server's password here/);
  assert.match(ui("bots/ImportComputer.tsx"), /<AddEnvironment bots onInstabox=\{\(\) => openBotPlaces\(\{ add: "instabox" \}\)\}/);
});

test("Who signs in where is said as a place in Indonesian, not as the time of day that the same English word is elsewhere.", () => {
  assert.equal(wordFor(readDictionary(), "ui/src/app/settings/vps-words.ts", { key: "{0} at {1}", here: true }), "{0} di {1}");
});

test("Your password is said to be forgotten only once the server is ready, as sudo there may need it until then.", () => {
  const note = (done: number, way: VpsRun["way"] = "password") => w.vpsSteps(run({ way, steps: steps(done) }), way, "a", "b", HERE)[1].note;
  assert.deepEqual([0, 1, 2, 3, 6].map((n) => note(n)), ["Checked with a new sign-in", "Checked with a new sign-in", "Checked with a new sign-in", "Your password is forgotten", "Your password is forgotten"]);
  assert.equal(note(6, "key"), "No password was needed");
});

test("Someone who came with the pasted line isn't told of a password for the web console, which they may not have.", () => {
  assert.equal(w.saferWords({ at: "ask" }, HERE, "key")?.more, "If this Mac is ever lost, you can still get in through your provider's web console.");
});

test("Updates that wait for a restart nobody made are said to be in, and to work after the next one.", () => {
  const line = (updates: number) => w.saferWords({ at: "done", keysOnly: true, updates, restartOwed: true }, HERE, "password")?.line;
  assert.equal(line(298), "Only your key signs in. 298 updates are in. Some start working after the next restart.");
  assert.equal(line(1), "Only your key signs in. 1 update is in, and starts working after the next restart.");
});

test("A server whose fingerprint changed can be added again without quitting the app, and the screen says so.", () => {
  assert.match(view, /If you reinstalled it yourself, take it off your list if it's there, then add it again\./);
  assert.doesNotMatch(view, /quit Liner Code/);
});

test("A password refused for root is said under the username, with the two ways on, and the password is emptied.", () => {
  const x = w.wrongOf(p("root-password"));
  assert.equal(x.field, "user");
  assert.match(x.text, /never let root sign in with one.*often ubuntu, or press I don't have a password/);
  assert.equal(w.screenAfter(run({ steps: steps(0, "failed"), problem: p("root-password") })), "form");
  assert.match(view, /if \(p\.kind === "password" \|\| p\.kind === "root-password"\) setPassword\(""\);/);
});

test("Where agents work in the person's own account the steps say so once the server is ready, and never promise one just for Liner.", () => {
  const note = (done: number) => w.vpsSteps(run({ steps: steps(done), ownAccount: true }), "password", "ubuntu", "b", HERE)[2].note;
  assert.equal(note(3), "Git and Node. It works as ubuntu there");
  assert.equal(note(2), "Git, Node and an account just for Liner");
  assert.equal(w.goesOn(run({ steps: steps(3, "failed"), ownAccount: true })).ownAccount, true, "it stays said while it is tried again");
});

test("Make it safer that failed says how password sign-in stands: on, off, coming back by itself, or not to be seen.", () => {
  const of = (o: object) => w.saferWords({ at: "failed", ...o, problem: p("other", "Why.") }, HERE, "password")!;
  assert.equal(of({}).line, "Password sign-in stays on. Why.");
  assert.equal(of({ returning: true }).line, "Password sign-in comes back on by itself within minutes. Why.");
  assert.equal(of({ unsure: true }).line, "Whether password sign-in is on can't be seen now. Why.");
  assert.match(of({ keysOnly: true }).line, /^Password sign-in is off, and only your key signs in\./);
  for (const o of [{ returning: true }, { unsure: true }, { keysOnly: true }]) assert.match(of(o).more ?? "", /web console still lets you in/, "a password may not work over ssh now");
  assert.equal(of({}).more, undefined);
  // How it stands comes from the fields alone: the words of the reason change nothing.
  const why = "The change to password sign-in wasn't taken.";
  for (const [o, how] of [[{}, "Password sign-in stays on."], [{ returning: true }, "Password sign-in comes back on by itself within minutes."], [{ unsure: true }, "Whether password sign-in is on can't be seen now."]] as const) assert.equal(w.saferWords({ at: "failed", ...o, problem: p("other", why) }, HERE, "password")?.line, `${how} ${why}`);
});

test("Where the server's own settings let some accounts use a password, it never says that only your key signs in.", () => {
  for (const at of ["done", "failed"] as const) {
    const line = w.saferWords({ at, keysOnly: true, exceptions: true, updates: 2 }, HERE, "password")!.line;
    assert.match(line, /the server's own settings may still let some accounts use one\./);
    assert.doesNotMatch(line, /only your key/i);
  }
});

const settle = () => new Promise((ok) => setTimeout(ok, 25));
/** A watcher over runs whose state the test sets, and what it said. */
function watcher(at: Record<string, VpsRun | Error>) {
  const said: { title: string; line: string; retry?: () => void }[] = [];
  const reads: string[] = [];
  const again: string[] = [];
  const x = saferWatch({
    read: async (id) => (reads.push(id), at[id] instanceof Error ? Promise.reject(at[id]) : (at[id] as VpsRun)),
    again: async (id) => (again.push(id), (at[id] = safe({ at: "keys" }))),
    say: (s, retry) => said.push({ ...s, ...(retry ? { retry } : {}) }),
    away: (e) => (e as Error).message === "away",
    every: 5,
  });
  return { x, said, reads, again };
}
const safe = (safer: object): VpsRun => run({ steps: steps(6), ready: { computerId: "c", serverId: "s", system: "Ubuntu 24.04", hello: { none: "failed" }, safer: safer as never } });

test("Make it safer that ends after the pop-up closed is said once, and nothing is read after that.", async () => {
  const at: Record<string, VpsRun | Error> = { a: safe({ at: "updates", updates: 3 }) };
  const { x, said, reads } = watcher(at);
  assert.equal(reads.length, 0, "nothing is read while nothing goes");
  x.watch({ runId: "a", address: "203.0.113.25" });
  x.watch({ runId: "a", address: "203.0.113.25" });
  await settle();
  assert.equal(said.length, 0);
  at.a = new Error("away");
  await settle();
  assert.deepEqual([said.length, x.count()], [0, 1], "the engine away for a moment is no end");
  at.a = safe({ at: "done", keysOnly: true, updates: 3, restartOwed: true });
  await settle();
  assert.deepEqual(said, [{ title: "203.0.113.25 is safer now", line: "Only your key signs in. 3 updates are in. Some start working after the next restart." }]);
  assert.equal(x.count(), 0);
  const n = reads.length;
  await settle();
  assert.equal(reads.length, n);
});

test("One that failed after the pop-up closed says why, and its Try again is watched to its own end.", async () => {
  const at: Record<string, VpsRun | Error> = { a: safe({ at: "failed", returning: true, problem: p("other", "The key wasn't taken.") }) };
  const { x, said, again } = watcher(at);
  x.watch({ runId: "a", address: "vps.example.com" });
  await settle();
  assert.equal(said[0].title, "vps.example.com isn't safer yet");
  assert.equal(said[0].line, "Password sign-in comes back on by itself within minutes. The key wasn't taken.");
  said[0].retry!();
  await settle();
  assert.deepEqual([again, x.count(), said.length], [["a"], 1, 1]);
  at.a = safe({ at: "done", keysOnly: true });
  await settle();
  assert.deepEqual([said[1].title, said[1].retry, x.count()], ["vps.example.com is safer now", undefined, 0]);
});

test("A run nobody can read any more ends its watch, and says that its end isn't known instead of guessing one.", async () => {
  const { x, said } = watcher({ a: new Error("That run is over.") });
  x.watch({ runId: "a", address: "b" });
  await settle();
  assert.equal(said[0].title, "Can't tell how making b safer ended");
  assert.equal(x.count(), 0);
  const s = w.lostSafer(safe({ at: "restart", keysOnly: true, updates: 2 })).ready!.safer!;
  assert.deepEqual([s.at, s.keysOnly, w.saferGoes(s)], ["failed", true, false], "and the ready screen shows nothing at work");
});

test("The pop-up hands Make it safer over as it goes, once its press was taken, and takes no reading from before that for its end.", () => {
  assert.match(view, /void s\.press\.then\(\(\) => watch\.watch\(\{ runId: s\.runId, address: s\.address \}\), fail\)/);
  assert.match(view, /if \(!on \|\| over \|\| \(safer\.current && !safer\.current\.taken\)\) return;/);
});
