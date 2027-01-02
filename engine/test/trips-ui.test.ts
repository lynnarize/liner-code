/*
  What the app says of a session that goes on on a server (ui/src/app/trip-card.ts): the card over its box, its menu's row, its row's
  last line and its chat's line, each from the trip's record.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Thread, Trip } from "../../contracts/src/index.ts";
import { rowLine } from "../../ui/src/app/side-folders.ts";
import { askWords, awayWords, noteLine, stayWords, tripCardOf, tripOf, tripRow, waitsBeside } from "../../ui/src/app/trip-card.ts";

const trip = (o: Partial<Trip> = {}): Trip => ({ id: "tr_1", threadId: "t", projectId: "p", serverId: "s_1", server: "harbor", epoch: 1, by: "sleep", step: "away", turn: 1, head: "", commit: "", tree: "", left: [], at: 1, updatedAt: 1, ...o });
const thread = (o: Partial<Thread> = {}): Thread => ({ id: "t", projectId: "p", title: "A week view", agent: "@claude:x", status: "running", access: "auto", turns: 2, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0 }, createdAt: 1, updatedAt: 1, ...o }) as Thread;
const at = { here: "this Mac", connected: true, running: false, seen: () => false };
const card = (o: Partial<Trip>, more: Partial<typeof at> = {}) => tripCardOf(trip(o), { ...at, ...more });

test("The line over the box follows the trip: on its way, there, done there, coming back, finishing a step", () => {
  assert.equal(card({ step: "packing" }, { running: true })?.title, "Goes to harbor as this step ends");
  assert.deepEqual(card({ step: "packing" })?.acts.map((a) => a.act), ["back"]);
  assert.equal(card({ step: "leaving" })?.kind, "leaving");
  const there = card({ step: "away", there: { state: "live", at: 1, doing: "Running npm test" } });
  assert.deepEqual([there?.title, there?.doing, there?.acts.map((a) => a.label)], ["On harbor", "Running npm test", ["Bring it back"]]);
  assert.equal(card({ step: "away", there: { state: "live", at: 1, ended: true } })?.kind, "ended");
  assert.equal(card({ step: "calling" })?.title, "On harbor. Coming back");
  assert.deepEqual(card({ step: "calling", there: { state: "winding", at: 1, doing: "Running npm test" } })?.acts.map((a) => a.act), ["now"]);
  assert.deepEqual(card({ step: "calling", called: "now", there: { state: "winding", at: 1 } })?.acts, [], "pressed already");
  assert.equal(card({ step: "home" }), null);
  assert.equal(tripCardOf(undefined, at), null);
});

test("A server that can't be reached is said wherever the session stands, with the way to go on without it", () => {
  for (const o of [{ step: "away" }, { step: "calling" }, { step: "leaving" }] as Partial<Trip>[]) {
    for (const c of [card(o, { connected: false }), card({ ...o, unreached: true })]) assert.deepEqual([c?.kind, c?.acts.map((a) => a.act)], ["lost", ["here"]]);
  }
  assert.equal(card({ step: "taking", error: "No space left on the disk." })?.kind, "stuck");
});

test("Only changes that wait beside the person's ask for them, each reason in its own words, until they pick", () => {
  const beside = (why: "changed" | "inway" | "moved" | "commits" | "path", files: string[] = []) => card({ step: "aside", beside: { why, files } });
  assert.deepEqual(beside("changed", ["a.txt", "b.txt"])?.line, "a.txt and b.txt changed here too.");
  assert.equal(beside("changed", ["a", "b", "c", "d"])?.line, "a, b and 2 more changed here too.");
  assert.equal(beside("inway", ["notes.log"])?.line, "notes.log is in the way here.");
  assert.match(beside("moved")!.line!, /another commit or branch/);
  assert.match(beside("commits")!.line!, /commits on harbor/);
  assert.deepEqual(beside("changed", ["a"])?.acts.map((a) => a.act), ["there", "mine", "look"]);
  assert.equal(beside("changed", ["a"])?.asks, true);
  assert.equal(card({ step: "aside", settled: "here" }), null);
  for (const step of ["packing", "leaving", "away", "calling", "taking"] as const) assert.equal(card({ step })?.asks, undefined, step);
  assert.equal(waitsBeside(trip({ step: "aside" })), true);
  assert.equal(waitsBeside(trip({ step: "aside", settled: "there" })), false);
});

test("One the person sent that stays says why once, and one that stayed as the Mac slept has it in its chat instead", () => {
  assert.equal(card({ step: "kept", by: "hand", why: "size", detail: "film.bin (400 MB)" })?.line, "film.bin (400 MB) is too big to go.");
  assert.equal(card({ step: "kept", by: "hand", why: "size" }, { seen: () => true }), null);
  assert.equal(card({ step: "kept", by: "sleep", why: "size" }), null);
  assert.equal(card({ step: "kept", by: "hand", why: "here" }), null, "the person kept it");
  // Each reason and each of the server's has words of its own.
  const o = { server: "harbor", here: "this Mac" };
  const said = [...(["off", "kind", "tool", "mac", "git", "no", "size", "shared", "asks", "limit", "midstep", "copy", "idle", "busy"] as const).map((s) => stayWords(s, undefined, o)), ...["none", "away", "old", "tool", "signin", "model", "room", "project", "refused"].map((d) => stayWords("server", d, o))];
  assert.equal(new Set(said).size, said.length);
  for (const s of said) assert.match(s, /^[A-Zh].*\.$/, s);
});

test("The menu offers to go only for a session at work or cut short, where a server takes it, and to come back for one that is away", () => {
  const server = { name: "harbor", connected: true, takes: true };
  assert.deepEqual(tripRow(thread(), { server }), { act: "send", title: "Go on on harbor" });
  assert.deepEqual(tripRow(thread({ status: "idle", stopped: true }), { server })?.act, "send");
  assert.equal(tripRow(thread({ status: "done" }), { server }), null);
  assert.equal(tripRow(thread(), {}), null, "no server, no row");
  assert.equal(tripRow(thread(), { server: { ...server, takes: false } }), null);
  assert.equal(tripRow(thread(), { server: { ...server, connected: false } })?.off, "It can’t be reached");
  for (const o of [{ bot: "b" }, { work: { botId: "b", taskId: "x" } }, { sideOf: "x" }, { sidekick: "x" }, { archived: true }] as Partial<Thread>[]) assert.equal(tripRow(thread(o), { server }), null, JSON.stringify(o));
  const lives = { on: "s_1", name: "harbor", state: "gone" as const, moveId: "tr_1", at: 1 };
  assert.deepEqual(tripRow(thread({ lives }), { server }), { act: "back", title: "Bring it back" });
  assert.ok(tripRow(thread({ lives }), { server, trip: trip({ step: "calling" }) })?.off);
});

test("A row says which server a session is on and how it stands there, and in amber only that its changes wait", () => {
  const lives = { on: "s_1", name: "harbor", state: "gone" as const, moveId: "tr_1", at: 1 };
  const t = thread({ status: "idle", lives });
  assert.equal(awayWords(thread(), undefined, true, "this Mac"), undefined);
  assert.equal(awayWords(t, trip({ there: { state: "live", at: 1 } }), true, "this Mac"), "Working");
  assert.equal(awayWords(t, trip({ there: { state: "live", at: 1, ended: true } }), true, "this Mac"), "Waits for this Mac");
  assert.equal(awayWords(t, trip({ step: "calling" }), true, "this Mac"), "Coming back");
  assert.equal(awayWords(t, trip(), false, "this Mac"), "Can’t be reached");
  const said = { text: "Stopped" };
  const row = (o: Partial<Parameters<typeof rowLine>[2]>, x = t) => rowLine(x, said, { busy: false, mark: "stopped", here: "MacBook", ...o });
  assert.deepEqual(row({ away: "harbor · Working" }), { sign: "there", text: "harbor · Working" });
  assert.deepEqual(row({ beside: "harbor", mark: "needs" }, thread({ status: "waiting" })), { sign: "needs", text: "harbor’s changes wait", tone: "warn" });
  assert.deepEqual(row({}, thread({ status: "done" })), { sign: "here", text: "MacBook" }, "a session at rest here is as before");
});

test("The chat's lines are drawn from the trip's note, for a Mac that slept and for the person's own press", () => {
  const o = { here: "this Mac", Here: "This Mac" };
  assert.equal(noteLine({ id: "x", what: "went", server: "harbor", slept: true }, o), "This Mac went to sleep. Moved to harbor.");
  assert.equal(noteLine({ id: "x", what: "went", server: "harbor", asAuto: true }, o), "Moved to harbor. It works as Auto there, not with Full access.");
  assert.equal(noteLine({ id: "x", what: "waits", slept: true, why: "midstep", doing: "npm test" }, o), "This Mac went to sleep. This waits for it. It was in the middle of npm test.");
  assert.equal(noteLine({ id: "x", what: "back", server: "harbor", slept: true, files: 3 }, o), "This Mac is awake. Moved back, with changes to 3 files.");
  assert.equal(noteLine({ id: "x", what: "beside", server: "harbor", files: 1 }, o), "harbor’s changes are beside yours: 1 file changed here too.");
  assert.equal(noteLine({ id: "x", what: "kept", server: "harbor", slept: true }, o), "This Mac is awake. Going on.");
  assert.equal(tripOf([trip({ id: "a" }), trip({ id: "b" }), trip({ id: "c", threadId: "other" })], "t")?.id, "b");
  const w = askWords({ server: { id: "s_1", name: "harbor" }, project: { id: "p", name: "Foreshore" }, ask: true }, true, "this Mac");
  assert.equal(w.title, "Go on on harbor when this Mac sleeps?");
  assert.equal(w.yes, "Yes, for Foreshore");
  assert.match(w.line, /and this chat are copied there, changes you haven’t pushed too\. Files named \.env, keys and sign-ins stay here\./);
});

const ui = (p: string) => readFileSync(fileURLToPath(new URL(`../../ui/src/app/${p}`, import.meta.url)), "utf8");
test("Settings has the Automatic rows only where sessions go by themselves and there is a server, and never while the switch is off", () => {
  const page = ui("settings/Computers.tsx");
  assert.match(page, /<Map m=\{m\} onOpen=\{onOpen\} \/>\s*<Automatic servers=\{m\.servers\} \/>\s*<Strays \/>\s*<ByHand /, "first under the picture");
  assert.match(page, /const on = useEngine\(\(x\) => x\.tripsOn\);[\s\S]*?if \(!on \|\| !servers\.length\) return null;/);
  assert.match(ui("TripCard.tsx"), /const may = Boolean\(on && server\?\.connected/, "nor does a session ask by itself");
});

test("While a session is on a server, the line under its box names the server, and a message that waits offers no Send now", () => {
  const box = ui("Composer.tsx");
  assert.match(box, /\{thread\.lives\?\.name \?\? server \?\? os\.Here\}/);
  assert.match(box, /!q\.offline && !thread\?\.lives && !thread\?\.compacting && \(\s*busy && !bot \? \(\s*<button[^>]*aria-label="Steer"[\s\S]{0,300}?\) : \(\s*<button[^>]*title=\{busy \? "Steer it into this turn now" : "Send it now"\}/);
  assert.match(ui("Timeline.tsx"), /\{cp\.beside \? "beside yours" : "undone"\}/, "changes kept beside aren't said to be undone");
});

test("Whatever step a trip is in and whatever went wrong with it, the card has something to press that leads out, or it goes on by itself", () => {
  const wrong: Partial<Trip>[] = [{}, { error: "No space left on the disk." }, { unreached: true, error: "x" }, { error: "data.bin is too much to bring back.", stuck: true }, { stuck: true, called: "chat", error: "x" }, { waits: "Another one" }, { there: { state: "live", at: 1, status: "waiting", asks: "npm install?" } }, { there: { state: "live", at: 1, status: "error", failed: "401" } }, { there: { state: "winding", at: 1 } }, { there: { state: "live", at: 1, ended: true } }, { mac: "mac_other" }];
  for (const step of ["packing", "leaving", "away", "calling", "taking", "aside"] as const)
    for (const w of wrong)
      for (const connected of [true, false]) {
        const c = card({ step, ...w, ...(step === "aside" ? { beside: { why: "changed", files: ["a"] } } : {}) }, { connected });
        const what = `${step} ${JSON.stringify(w)} ${connected}`;
        assert.ok(c, what);
        // On its way, there or back with nothing wrong: only then may it have nothing to press.
        // What is on this disk already needs no server.
        const goes = step === "taking" ? !w.error && !w.waits : connected && !w.unreached && !w.mac && (step === "leaving" || (step === "calling" && !w.stuck));
        if (!goes) assert.ok(c.acts.some((a) => a.act !== "look"), `${what}: ${c.title}`);
        assert.ok(c.title && !/undefined|null/.test(`${c.title} ${c.line ?? ""}`), what);
      }
});

test("A session that asks or failed on its server says so on its card and in its row, and what it asks is counted as the person's", () => {
  const lives = { on: "s_1", name: "harbor", state: "gone" as const, moveId: "tr_1", at: 1 };
  const asks = trip({ there: { state: "live", at: 1, status: "waiting", asks: "Run npm install left-pad" } });
  const c = tripCardOf(asks, at)!;
  assert.deepEqual([c.kind, c.asks, c.line, c.acts.map((a) => a.act)], ["asks", true, "Run npm install left-pad. Bring it back to answer.", ["back"]]);
  // What it asks reads as a sentence of its own, and a question keeps its mark.
  for (const [asks, line] of [["Which port?", "Which port? Bring it back to answer."], ["Allow it to write.", "Allow it to write. Bring it back to answer."]] as const) assert.equal(tripCardOf(trip({ there: { state: "live", at: 1, status: "waiting", asks } }), at)?.line, line);
  const t = thread({ status: "waiting", lives });
  assert.equal(awayWords(t, asks, true, "this Mac"), "Asks you");
  assert.deepEqual(rowLine(t, { text: "x" }, { busy: false, mark: "needs", here: "MacBook", away: "harbor · Asks you" }), { sign: "needs", text: "harbor · Asks you", tone: "warn" });
  const failed = trip({ there: { state: "live", at: 1, status: "error", failed: "API Error: 401" } });
  assert.deepEqual([tripCardOf(failed, at)!.kind, tripCardOf(failed, at)!.line, awayWords(t, failed, true, "this Mac")], ["failed", "API Error: 401", "Failed"]);
});

test("Files that steer an agent are named on the card whatever holds the changes back, and what stayed or lies elsewhere is said with its place", () => {
  const beside = (o: Trip["beside"]) => tripCardOf(trip({ step: "aside", beside: o }), at)!.line!;
  assert.equal(beside({ why: "steers", files: [".claude/settings.json"] }), ".claude/settings.json can tell agents what to do or run by itself. Look first.");
  assert.equal(beside({ why: "changed", files: ["a.txt"], steers: ["CLAUDE.md", ".mcp.json"] }), "a.txt changed here too. CLAUDE.md and .mcp.json can tell agents what to do or run by themselves. Look first.");
  // The loudest button does what the line says: Look where a file can steer an agent, the server's files where none can.
  const main = (b: Trip["beside"]) => tripCardOf(trip({ step: "aside", to: "x", beside: b }), at)!.acts.filter((a) => a.main).map((a) => a.act);
  assert.deepEqual([main({ why: "steers", files: ["CLAUDE.md"] }), main({ why: "changed", files: ["a.txt"], steers: ["CLAUDE.md"] }), main({ why: "changed", files: ["a.txt"] })], [["look"], ["look"], ["there"]]);
  assert.match(beside({ why: "names", files: ["README.md"] }), /takes for the same file/);
  assert.equal(beside({ why: "late", files: ["x"] }), "It did this while the session went on here.");
  const o = { here: "this Mac", Here: "This Mac" };
  assert.equal(noteLine({ id: "x", what: "back", server: "harbor", files: 1, left: [".env"], where: "/srv/w" }, o), "Moved back from harbor, with changes to 1 file. .env stayed on harbor for its name, in /srv/w.");
  assert.equal(noteLine({ id: "x", what: "apart", server: "harbor", where: "/srv/w", on: "server" }, o), "Moved back from harbor without its files. They are on harbor, in /srv/w.");
  assert.equal(noteLine({ id: "x", what: "apart", server: "harbor", where: "/Users/me/.liner-code/trips/kept/x" }, o), "Moved back from harbor. Its files are in /Users/me/.liner-code/trips/kept/x.");
});

test("While the feature is switched off the app shows none of it: no row to go, no project's answer, no question", () => {
  const rows = ui("TripCard.tsx");
  assert.match(rows, /const there = useEngine\(\(s\) => s\.tripsOn\);[\s\S]*?tripRow\(t, \{ server: there \? server : undefined, trip \}\)/);
  assert.match(ui("settings/Projects.tsx"), /const on = useEngine\(\(x\) => x\.tripsOn\);[\s\S]*?if \(!on \|\| !takes\.length\) return null;/);
  // One that is away all the same is still offered the way back.
  const lives = { on: "s_1", name: "harbor", state: "gone" as const, moveId: "tr_1", at: 1 };
  assert.deepEqual(tripRow(thread({ lives }), {}), { act: "back", title: "Bring it back" });
});
