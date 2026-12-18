/*
  Your server in the app (bots step 5), its words: where a bot lives and the row of one that moved away, the server's card in
  Where bots live (its facts and the tools signed in there), the six steps of adding a server and what stops them, the Move
  pop-up's lines and steps, a pushed piece of work and Land here, and the screens that use them, read from the source.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { BotLives, MovePlan, ServerFacts } from "../../contracts/src/index.ts";
import { agoWords, arrivingWords, factsLine, landHereAsk, frozenLine, groupLives, homeWords, landHereWords, livesLine, memWords, moveLines, moveSteps, moveStepWords, nowFace, nowWords, onWords, pushedWords, serverName, serverProblemWords, serverStepWords, takeBackWords, toolWords, uptimeWords } from "../../ui/src/app/bots/server-words.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const GB = 2 ** 30;
const gone: BotLives = { on: "srv1", name: "harbor", state: "gone", moveId: "m1", at: 1 };

test("A bot that lives on a server keeps its row here, saying where and what it does there, and asks with the tag when it asks there", () => {
  assert.deepEqual(frozenLine(gone, "working", true), { text: "harbor · Working" });
  assert.deepEqual(frozenLine(gone, "idle", true), { text: "harbor" });
  assert.deepEqual(frozenLine(gone, "needs", true), { text: "harbor · Asks you", asks: true });
  assert.deepEqual(frozenLine(gone, "waking", undefined), { text: "harbor · Waking up" });
  assert.deepEqual(frozenLine(gone, "paused", true), { text: "harbor · Paused" });
  assert.deepEqual(frozenLine(gone, "working", false), { text: "harbor · Can't be reached" }, "a server whose link is down says so, not what was read last");
  assert.deepEqual(frozenLine({ ...gone, state: "leaving" }, undefined, true), { text: "Moving to harbor…" });
  assert.deepEqual(frozenLine({ on: "mac", name: "this Mac", state: "gone", moveId: "m2", at: 1 }, undefined, undefined), { text: "On this Mac" }, "on a server's window, one that went back");
  assert.equal(nowWords(undefined), "");
  assert.equal(nowFace("needs"), "needs");
  assert.equal(nowFace("paused"), "asleep");
  assert.equal(nowFace("waking"), "working");
  assert.equal(nowFace(undefined), "awake");
});

test("A bot's page says where it lives: on this Mac, on a server always awake, or moving", () => {
  assert.equal(homeWords(undefined, undefined), "On this Mac");
  assert.equal(homeWords(undefined, "harbor"), "On harbor, always awake", "a bot a server's engine holds, seen in its window");
  assert.equal(homeWords(gone, undefined), "On harbor, always awake");
  assert.equal(homeWords({ ...gone, state: "leaving" }, undefined), "Moving to harbor…");
  assert.equal(homeWords({ on: "mac", name: "this Mac", state: "gone", moveId: "m", at: 1 }, "harbor"), "On this Mac");
  assert.equal(livesLine("Pilot", gone), "Pilot lives on harbor now");
  assert.equal(livesLine("Pilot", { ...gone, state: "leaving" }), "Pilot is moving to harbor…");
  assert.equal(groupLives("pilot", [{ id: "pilot", lives: gone }]), gone, "a group lives where its lead does");
  assert.equal(groupLives("keel", [{ id: "keel" }]), undefined);
});

test("The server's card says its uptime and memory, or when it was last seen, and each tool as signed in there by you", () => {
  const facts: ServerFacts = { host: "harbor", os: "Debian 13", arch: "x64", uptime: 12 * 86400 + 5000, memTotal: 8 * GB, memFree: 4.9 * GB, version: "0.4.0", zone: "Asia/Jakarta", tools: [], bots: 2, busy: 0 };
  assert.equal(factsLine(facts, false, undefined, 0), "Your server. Up 12 days, 3.1 of 8 GB in use.");
  assert.equal(factsLine(facts, true, 1000, 1000 + 3 * 3600_000), "Your server. Last seen 3 hours ago.");
  assert.equal(factsLine(undefined, true, undefined, 0), "Your server. Nothing heard from it yet.");
  assert.equal(uptimeWords(86400), "Up 1 day");
  assert.equal(uptimeWords(5 * 3600), "Up 5 hours");
  assert.equal(uptimeWords(120), "Up a few minutes");
  assert.equal(memWords(2 * GB, 1.5 * GB), "0.5 of 2.0 GB in use", "a small machine keeps its tenths");
  assert.equal(agoWords(0, 30_000), "a moment ago");
  assert.equal(agoWords(0, 60_000), "1 minute ago");
  assert.equal(agoWords(0, 2 * 86400_000), "2 days ago");
  assert.deepEqual(toolWords({ id: "claude", label: "Claude Code", installed: true, signedIn: true }, "harbor"), { text: "Signed in" });
  assert.deepEqual(toolWords({ id: "claude", label: "Claude Code", installed: true, signedIn: false }, "harbor"), { text: "Not signed in: run it on harbor once", command: "claude", tone: "warn" });
  assert.deepEqual(toolWords({ id: "codex", label: "Codex", installed: false }, "harbor"), { text: "Not installed" });
  assert.deepEqual(toolWords({ id: "codex", label: "Codex", installed: true }, "harbor"), { text: "Couldn't tell whether it's signed in" });
  const card = ui("bots/BotPlaces.tsx");
  assert.match(card, /Not signed in: run\{" "\}/);
  assert.match(card, /rpcMac\("servers\.facts", \{ id: server\.id \}\)/);
  assert.match(card, /\{behind && <Row title=\{`Update to Liner Code \$\{version\}`\}/, "Update only when it runs an older Liner Code than this Mac's");
  assert.match(card, /<Row title=\{`Forget \$\{server\.name\}`\}/);
  assert.match(card, /<b>This Mac<\/b>\s*<span className="lc-pl-d">Awake while it's open<\/span>/);
});

test("Adding a server says its six steps, and each problem with its one fix", () => {
  assert.equal(serverStepWords("reach", "harbor"), "Reach harbor over SSH");
  assert.equal(serverStepWords("link", "harbor"), "Link this Mac to it through SSH");
  const node = serverProblemWords({ kind: "node", message: "" }, "harbor");
  assert.equal(node.main.act, "fetch");
  assert.equal(node.quiet.act, "self");
  const linger = serverProblemWords({ kind: "linger", message: "x", command: "loginctl enable-linger me" }, "harbor");
  assert.equal(linger.command, "loginctl enable-linger me");
  assert.equal(linger.main.act, "again");
  assert.equal(serverProblemWords({ kind: "service", message: "Failed to start." }, "harbor").line, "Failed to start.");
  const key = serverProblemWords({ kind: "host-key", message: "Run this once.", command: "ssh harbor" }, "harbor");
  assert.equal(key.title, "This Mac hasn't connected to harbor before", "SSH's own problems read as an environment's");
  assert.equal(key.command, "ssh harbor");
  assert.equal(serverProblemWords({ kind: "unreachable", message: "No route." }, "harbor").main.label, "Try again");
});

const plan: MovePlan = {
  botIds: ["pilot", "keel"],
  groupIds: ["g1"],
  bots: [
    { id: "keel", name: "Keel", face: { shape: "round", tint: "red" } as never },
    { id: "pilot", name: "Pilot", face: { shape: "round", tint: "navy" } as never },
  ],
  groups: [{ id: "g1", name: "Release 0.5" }],
  projects: [{ projectId: "p1", name: "Foreshore", origin: "git@github.com:me/foreshore.git" }, { projectId: "p2", name: "Notes", problem: "It has no remote. Push it somewhere first." }],
  waits: [{ id: "w1", botId: "pilot", title: "the build" }],
  routines: 2,
  sessions: 3,
  can: false,
  why: "Notes has no remote.",
};

test("The Move pop-up names who goes with the bot, the projects the other side works from, what ends and what stays", () => {
  const l = moveLines(plan, "pilot", "harbor", "to");
  assert.equal(l.title, "Move Pilot to harbor");
  assert.equal(l.who, "Pilot goes, with Keel: a group lives on one computer.");
  assert.equal(l.groups, "The group chat Release 0.5 goes with it.");
  assert.equal(l.projectsHead, "harbor works from what's pushed to origin; changes not pushed stay here.");
  assert.deepEqual(l.projects, [{ name: "Foreshore", line: "git@github.com:me/foreshore.git" }, { name: "Notes", line: "No remote", problem: "It has no remote. Push it somewhere first." }]);
  assert.equal(l.waits, 'Its wait "the build" ends: its command runs on this Mac.');
  assert.equal(l.routines, "2 routines go along, at your own clock.");
  assert.equal(l.sessions, "3 work sessions stay on this Mac.");
  assert.equal(l.why, "Notes has no remote.");
  const back = moveLines({ ...plan, bots: [plan.bots[1]], groups: [], waits: [], routines: 0, sessions: 1, can: true, why: undefined }, "pilot", "harbor", "from");
  assert.equal(back.title, "Move Pilot to this Mac");
  assert.equal(back.who, "Pilot goes, with its chat, memory and routines.");
  assert.equal(back.sessions, "1 work session stays on harbor.");
  assert.equal(back.why, undefined);
  assert.equal(back.routines, undefined);
});

test("A move shows its four steps as the Mac saves them, with the step that stuck marked", () => {
  assert.deepEqual(moveSteps({ step: "prepare" }).map((s) => s.state), ["working", "waiting", "waiting", "waiting"]);
  assert.deepEqual(moveSteps({ step: "adopt" }).map((s) => s.state), ["done", "done", "working", "waiting"]);
  assert.deepEqual(moveSteps({ step: "done" }).map((s) => s.state), ["done", "done", "done", "done"]);
  assert.deepEqual(moveSteps({ step: "live" }).map((s) => s.state), ["done", "done", "done", "working"], "the bots waking there is the fourth step's end");
  assert.deepEqual(moveSteps({ step: "stuck", at: "live" }).map((s) => s.state), ["done", "done", "done", "failed"]);
  assert.deepEqual(moveSteps({ step: "stuck", at: "adopt" }).map((s) => s.state), ["done", "done", "failed", "waiting"]);
  assert.deepEqual(moveSteps({ step: "failed", at: "prepare" }).map((s) => s.state), ["failed", "waiting", "waiting", "waiting"]);
  assert.equal(moveStepWords("prepare", "to", "Pilot", "harbor"), "Get its projects ready on harbor");
  assert.equal(moveStepWords("freeze", "to", "Pilot", "harbor"), "Hold Pilot on this Mac while it moves");
  assert.equal(moveStepWords("adopt", "from", "Pilot", "harbor"), "This Mac takes it over");
  // The pop-up: Move from the plan, Try again and Keep it here when stuck, Take it back anyway behind a confirm, all on the Mac's engine.
  const pop = ui("bots/MoveBot.tsx");
  assert.match(pop, /rpcMac\("servers\.planMove", \{ botId: bot\.id, serverId, dir \}\)/);
  assert.match(pop, /rpcMac\("servers\.move", \{ botId: bot\.id, serverId, dir \}\)/);
  assert.match(pop, /act\("servers\.retryMove"\)/);
  assert.match(pop, /act\("servers\.keepHere"\)/);
  assert.match(pop, /const takeBack = takeBackWords\(move, link === "connected", bot\.name, server\);/);
  assert.match(pop, /title=\{takeBack\.title\}\s*description=\{takeBack\.description\}/);
  assert.match(pop, /onConfirm=\{\(\) => \(setTakingBack\(false\), act\("servers\.takeBack"\)\)\}/);
  assert.match(pop, /move\.step === "forced" \? \(move\.error \?\? /, "a take-back's own words stand when the engine gave them");
  assert.match(pop, /primary=\{\{ label: "Move", onClick: start, disabled: busy \|\| !plan\?\.can \}\}/);
});

test("Land on a server pushes, a pushed piece says where it went with Land here on the Mac's engine, and a session left behind says where it is", () => {
  assert.equal(pushedWords({ branch: "liner/fix-tide" }), "Pushed liner/fix-tide to origin");
  assert.equal(landHereWords({ files: 3, onto: "main", folder: "~/Code/foreshore" }), "Landed 3 files in ~/Code/foreshore, onto main.");
  assert.equal(landHereWords({ files: 1, folder: "~/Code/foreshore" }), "Landed 1 file in ~/Code/foreshore.");
  assert.equal(onWords("this Mac"), "Its session is on this Mac");
  const work = ui("bots/BotWork.tsx");
  assert.match(work, /\{onServer \? "Push" : "Land"\}/);
  assert.match(work, /rpcMac\("servers\.landHere", \{ origin: pushed\.origin, branch: pushed\.branch, sha: pushed\.sha \?\? "" \}/, "Land here names the commit it pushed, so a branch moved since is refused");
  // It asks once before it merges into your folder.
  assert.equal(landHereAsk({ branch: "liner/fix-tide", files: 3 }, "Foreshore"), "Land liner/fix-tide (3 files) in your folder of Foreshore on this Mac?");
  assert.equal(landHereAsk({ branch: "liner/x", files: 1 }, undefined), "Land liner/x (1 file) in your own folder of this project on this Mac?");
  assert.match(work, /onClick=\{\(\) => setAsking\(true\)\}>\s*Land here/);
  assert.match(work, /primary=\{\{ label: "Land here", onClick: landHere \}\}/);
  const items = ui("bots/ChatItems.tsx");
  assert.match(items, /task\?\.on && !thread \? onWords\(task\.on\)/);
  assert.match(items, /\{task\?\.pushed && <PushedLine task=\{task\} \/>\}/);
});

test("On a server's window checks and waits say they run there, and a wait can be ended from here", () => {
  assert.equal(serverName({ place: "", servers: [] }), undefined, "this Mac's own engine names no server");
  assert.equal(serverName({ server: { name: "harbor-01" }, place: "srv1", servers: [{ id: "srv1", name: "harbor" }] }), "harbor", "the Mac's name for it first");
  assert.equal(serverName({ server: { name: "harbor-01" }, place: "srv9", servers: [] }), "harbor-01");
  const routines = ui("bots/BotRoutines.tsx");
  assert.match(routines, /runsOn && r\.when\.kind === "check" \? ` Runs on \$\{runsOn\}\.` : ""/);
  assert.match(routines, /runsOn \? `Its command runs on \$\{runsOn\}` : ""/);
  assert.match(routines, /rpc\("bots\.endWait", \{ id: wait\.id \}\)/);
  const items = ui("bots/ChatItems.tsx");
  assert.match(items, /runsOn \? `Its command runs on \$\{runsOn\}\.` : "Running it on this Mac wakes it once\."/);
  assert.match(items, /\{runsOn \? `Runs on \$\{runsOn\}` : "It runs"\}/);
  assert.match(ui("bots/NewRoutine.tsx"), /Runs on \{runsOn\}: checks run there without a model/);
});

test("A moved bot's row opens its place, its chat here is read only, and its page offers a move only while it lives here", () => {
  const list = ui("bots/BotList.tsx");
  assert.match(list, /if \(bot\.lives\) return <AwayRow bot=\{bot\} lives=\{bot\.lives\} open=\{open\} onBot=\{onBot\} \/>;/);
  assert.match(list, /lives\.state === "gone" \? openWhere\(lives, \{ kind: "bot", id: bot\.id \}\) : onBot\(bot\.id\)/);
  assert.match(list, /lives\?\.state === "gone" \? openWhere\(lives, \{ kind: "group", id: group\.id \}\) : onGroup\(group\.id\)/);
  assert.match(list, /const SERVER_BOTS_MS = 20_000;/);
  assert.match(list, /if \(document\.visibilityState !== "visible"\) return;/);
  assert.match(ui("bots/BotChat.tsx"), /\{bot\.lives \? \(\s*<LivesBar name=\{bot\.name\} lives=\{bot\.lives\} open=\{\{ kind: "bot", id: bot\.id \}\} \/>/);
  assert.match(ui("bots/GroupChat.tsx"), /\{lead\?\.lives \? \(\s*<LivesBar name=\{group\.name\}/);
  const places = ui("bots/Places.tsx");
  assert.match(places, /\{!bot\.lives && !bot\.retired && \(/);
  assert.match(places, /label: "Move to this Mac"/);
  assert.match(places, /label: `Move to \$\{x\.name\}`/);
  assert.match(places, /openBotPlaces\(\{ add: true \}\)/, "no server yet: Add a server");
  assert.match(ui("Sidebar.tsx"), /<Row title="Where bots live" icon=\{<I\.server size=\{16\} \/>\} keepIcon onPick=\{\(\) => \(close\(\), openBotPlaces\(\)\)\} \/>/);
});

test("A bot a move brings in reads as arriving until the move's last step, here and in a server's window", () => {
  const arriving: BotLives = { on: "srv1", name: "harbor", state: "arriving", moveId: "m3", at: 1 };
  const fromMac: BotLives = { on: "mac", name: "this Mac", state: "arriving", moveId: "m4", at: 1 };
  assert.deepEqual(frozenLine(arriving, "working", true), { text: "Arriving from harbor…" }, "nothing it does there is said before it wakes");
  assert.deepEqual(frozenLine(fromMac, undefined, undefined), { text: "On its way here from this Mac" });
  assert.equal(homeWords(arriving, undefined), "Arriving from harbor…");
  assert.equal(homeWords(fromMac, "harbor"), "On its way here from this Mac");
  assert.equal(arrivingWords(arriving), "Arriving from harbor…");
  assert.equal(livesLine("Pilot", fromMac), "Pilot wakes here once its move ends");
});

test("Take it back anyway is offered for a move back from a server that can't be reached, and for a move to a server stuck once it may hold the bot", () => {
  assert.equal(takeBackWords({ dir: "from", step: "stuck", at: "adopt" }, true, "Pilot", "harbor"), undefined, "a server that answers is asked, not overruled");
  assert.match(takeBackWords({ dir: "from", step: "stuck", at: "adopt" }, false, "Pilot", "harbor")!.description, /may run on both/);
  assert.equal(takeBackWords({ dir: "to", step: "stuck", at: "prepare" }, true, "Pilot", "harbor"), undefined, "nothing went over yet: Keep it here does it");
  assert.equal(takeBackWords({ dir: "to", step: "stuck", at: "freeze" }, false, "Pilot", "harbor"), undefined);
  for (const at of ["adopt", "confirm"] as const) {
    const w = takeBackWords({ dir: "to", step: "stuck", at }, true, "Pilot", "harbor")!;
    assert.match(w.description, /never runs, and freezes for good the next time harbor answers/);
    assert.doesNotMatch(w.description, /both/);
  }
  assert.match(takeBackWords({ dir: "to", step: "stuck", at: "live" }, true, "Pilot", "harbor")!.description, /may run on both until harbor answers/);
  assert.equal(takeBackWords({ dir: "to", step: "adopt" }, false, "Pilot", "harbor"), undefined, "only a stuck move");
});
