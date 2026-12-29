/*
  Your server in the app (bots step 5), its words: where a bot lives and the row of one that moved away, the server's card in
  Where bots live (its facts and the tools signed in there), the six steps of adding a server and what stops them, the Move
  pop-up's lines and steps, a pushed piece of work and Land here, and the screens that use them, read from the source.
*/
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { BotServer, MoveState, BotLives, MovePlan, ServerFacts } from "../../contracts/src/index.ts";
import { bringUp, lockedLine, moveStopped, forgetAnywayWords, forgetFirst, forgetWords, twiceCard, moveTitle, stuckWords, twiceWords, agoWords, arrivingWords, factsLine, landHereAsk, frozenLine, groupLives, homeWords, landHereWords, livesLine, memWords, moveLines, moveSteps, moveStepWords, nowFace, nowWords, onWords, pushedWords, serverName, serverProblemWords, serverStepWords, takeBackWords, toolWords, uptimeWords, MOVE_TOLD_MS, moveEnded, moveShown, moveStepAt, roomWords, serverLine } from "../../ui/src/app/bots/server-words.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const GB = 2 ** 30;
const gone: BotLives = { on: "srv1", name: "harbor", state: "gone", moveId: "m1", at: 1 };

test("A bot that lives on a server keeps its row here, saying where and what it does there, and asks with the tag when it asks there", () => {
  assert.deepEqual(frozenLine(gone, "working", true), { text: "On harbor · Working" });
  assert.deepEqual(frozenLine(gone, "idle", true), { text: "On harbor" });
  assert.deepEqual(frozenLine(gone, "needs", true), { text: "On harbor · Asks you", asks: true });
  assert.deepEqual(frozenLine(gone, "waking", undefined), { text: "On harbor · Waking up" });
  assert.deepEqual(frozenLine(gone, "paused", true), { text: "On harbor · Paused" });
  assert.deepEqual(frozenLine(gone, "working", false), { text: "harbor can't be reached" }, "a server whose link is down says so, not what was read last");
  assert.deepEqual(frozenLine({ ...gone, state: "leaving" }, undefined, true), { text: "Moving to harbor…" });
  assert.deepEqual(frozenLine({ ...gone, state: "leaving" }, undefined, false, true), { text: "Move stopped", asks: true }, "one whose move stopped runs nowhere until you settle it");
  assert.equal(moveStopped([{ step: "stuck", botIds: ["a", "b"] }, { step: "done", botIds: ["c"] }], "b"), true);
  assert.equal(moveStopped([{ step: "adopt", botIds: ["b"] }, { step: "failed", botIds: ["b"] }, { step: "stuck", botIds: ["a"] }], "b"), false);
  assert.match(ui("bots/BotList.tsx"), /frozenLine\(b\.lives, at, [^\n]*, moveStopped\(moving, ofRow\(b\.id\)\.id\), isHome\(always, b\.lives\.on\) \? jobLine\(b\.job\) \|\| "Always on" : undefined\)/);
  assert.deepEqual(frozenLine({ on: "mac", name: "this Mac", state: "gone", moveId: "m2", at: 1 }, undefined, undefined), { text: "On this Mac" }, "on a server's window, one that went back");
  assert.equal(nowWords(undefined), "");
  assert.equal(nowFace("needs"), "awake");
  assert.equal(nowFace("paused"), "asleep");
  assert.equal(nowFace("waking"), "working");
  assert.equal(nowFace(undefined), "awake");
});

test("A bot's page says where it lives: on this Mac, on a server always awake, or moving", () => {
  assert.equal(lockedLine("Pilot", gone), "Pilot lives on harbor now. Change its settings there.");
  assert.equal(lockedLine("Pilot", { ...gone, state: "leaving" }), "Pilot is moving. Its settings can be changed again in a moment.");
  assert.equal(homeWords(undefined, undefined), "On this Mac");
  assert.equal(homeWords(undefined, "harbor"), "On harbor, always awake", "a bot a server's engine holds, seen in its window");
  assert.equal(homeWords(gone, undefined), "On harbor, always awake");
  assert.equal(homeWords({ ...gone, state: "leaving" }, undefined), "Moving to harbor…");
  assert.equal(homeWords({ on: "mac", name: "this Mac", state: "gone", moveId: "m", at: 1 }, "harbor"), "On this Mac");
  assert.equal(livesLine("Pilot", gone), "Pilot lives on harbor now");
  assert.equal(livesLine("Pilot", { ...gone, state: "leaving" }), "Pilot is moving. You can write again in a moment.");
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
  assert.deepEqual(toolWords({ id: "claude", label: "Claude Code", installed: true, signedIn: true }), { text: "Signed in" });
  assert.deepEqual(toolWords({ id: "claude", label: "Claude Code", installed: true, signedIn: false }), { text: "Not signed in", act: "sign-in", tone: "warn" });
  assert.deepEqual(toolWords({ id: "codex", label: "Codex", installed: false }), { text: "Not installed", act: "install" });
  assert.deepEqual(toolWords({ id: "codex", label: "Codex", installed: true }), { text: "Can't tell whether it's signed in", act: "sign-in" }, "a server that can't tell isn't said to be signed out");
  assert.deepEqual(toolWords({ id: "codex", label: "Codex", installed: true, signedIn: false, key: true }), { text: "Uses its API key" });
  const card = ui("bots/BotPlaces.tsx");
  assert.match(card, /<b>Sign-ins and keys<\/b>\s*<small data-tone=\{needs\.tone\}>\{needs\.text\}<\/small>/, "one row, which says only whether something a bot there needs is missing");
  assert.match(card, /factsLine\([^\n]*<\/p>\s*<ServerTools server=\{server\} onKeys=\{onKeys\} \{\.\.\.has\} \/>/, "and opens its uptime and memory, its tools, its key and its room for bots, as it says them");
  assert.match(card, /\{up === "update" && <Row title="Update Liner there" end=\{version\}[^\n]*update\(\)\)\} \/>\}/, "Update only when it runs an older Liner Code than this Mac's");
  assert.match(card, /<Row title=\{`Forget \$\{server\.name\}`\}/);
  assert.match(card, /<b>\{os\.Here\}<\/b>\s*<small>\{hereLine\(macBots\.length, always, os\.here\)\}<\/small>/);
});

test("A server that doesn't answer has a way to start Liner Code there, and one that is behind has Update in its place", () => {
  assert.equal(bringUp("offline", false), "start");
  assert.equal(bringUp("connecting", false), "start", "reached over SSH, with nothing running there");
  assert.equal(bringUp("connected", false), undefined);
  assert.equal(bringUp(undefined, false), undefined, "not known yet");
  for (const link of ["offline", "connecting", "connected"] as const) assert.equal(bringUp(link, true), "update");
  const card = ui("bots/BotPlaces.tsx");
  assert.match(card, /const up = bringUp\(link, Boolean\(version\) && serverBehind\(/);
  assert.match(card, /\{up === "start" && <Row title="Start Liner there" note=\{`Starts Liner Code on \$\{server\.name\}`\} [^\n]*update\(\)\)\} \/>\}/);
  assert.match(card, /const stands = standsLine\(\{ link, error, box, facts, free: warn \}\);/, "and the card says it isn't answering (always-on-ui.test.ts)");
  assert.doesNotMatch(card, /has the new Liner Code<\/b>\n\s*<p>It switches over/, "an update that ended has switched over");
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
  assert.equal(l.who, "Pilot goes, with Keel: a group lives on one computer. Each brings its chats, memory, plans and routines.");
  assert.equal(l.groups, "The group chat Release 0.5 goes with it.");
  assert.equal(l.projectsHead, "harbor works from what's pushed to origin; changes not pushed stay here.");
  assert.deepEqual(l.projects, [{ name: "Foreshore", line: "git@github.com:me/foreshore.git" }, { name: "Notes", line: "No remote", problem: "It has no remote. Push it somewhere first." }]);
  assert.equal(l.waits, 'Its wait "the build" ends: its command runs on this Mac.');
  assert.equal(l.routines, "2 routines go along, at your own clock.");
  assert.equal(l.sessions, "3 work sessions stay on this Mac.");
  assert.equal(l.why, "Notes has no remote.");
  const back = moveLines({ ...plan, bots: [plan.bots[1]], groups: [], waits: [], routines: 0, sessions: 1, can: true, why: undefined }, "pilot", "harbor", "from");
  assert.equal(back.title, "Move Pilot to this Mac");
  assert.equal(back.who, "Pilot goes, with its chats, memory, plans and routines.");
  assert.equal(moveLines({ ...plan, bots: [plan.bots[1]], kit: true }, "pilot", "harbor", "to").who, "Pilot goes, with its chats, memory, plans, routines, skills and files.");
  assert.doesNotMatch(moveLines({ ...plan, kit: true, kitStays: true }, "pilot", "harbor", "to").who, /skills/);
  assert.deepEqual([l.stays, l.signIn], [[], undefined], "nothing is said of Telegram, apps or sign-ins where there is nothing to say");
  const tide = { ...plan, bots: [{ ...plan.bots[1], name: "Tide" }], groups: [], projects: [] };
  assert.deepEqual(moveLines({ ...tide, stays: { telegram: ["Tide"], apps: ["Gmail", "Notion"], connections: ["Linear"], used: ["Linear"] } }, "pilot", "harbor", "to").stays, [
    "The Telegram connection of Tide stays on this Mac: customers get no answer until it is connected on harbor.",
    "Gmail and Notion stay connected on this Mac. On harbor Tide uses the apps connected there.",
    "The add-on Linear stays on this Mac: its work on harbor goes without.",
  ]);
  assert.deepEqual(moveLines({ ...tide, stays: { telegram: ["Tide"], apps: ["Gmail"] } }, "pilot", "harbor", "from").stays, [
    "The Telegram connection of Tide stays on harbor: customers get no answer until it is connected on this Mac.",
    "Gmail stays connected on harbor. On this Mac Tide uses the apps connected here.",
  ]);
  assert.deepEqual(moveLines(tide, "pilot", "harbor", "from", true).stays, ["Customers on Telegram are answered from this Mac again, through the connection it had here."]);
  assert.deepEqual(moveLines({ ...tide, stays: { connections: ["A", "B", "C", "D", "E"], used: ["A", "B", "C", "D", "E"] } }, "pilot", "harbor", "to").stays, ["The add-ons A, B, C and 2 more stay on this Mac: its work on harbor goes without."]);
  assert.equal(moveLines({ ...tide, signIn: [{ bot: "Tide", tool: "Codex" }] }, "pilot", "harbor", "to").signIn, "Codex isn't signed in on harbor. Tide moves, and starts once you sign in there.");
  assert.match(ui("bots/MoveBot.tsx"), /\{lines\.stays\.map\(\(l\) => \([\s\S]*?\{lines\.signIn && <p className="lc-mv-l">\{lines\.signIn\}<\/p>\}/, "and the pop-up shows both");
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
  assert.equal(moveStepWords("prepare", "to", "Pilot", "harbor").title, "Get its projects ready on harbor");
  assert.equal(moveStepWords("prepare", "to", "Pilot", "harbor", "working").title, "Getting its projects ready on harbor");
  assert.equal(moveStepWords("freeze", "to", "Pilot", "harbor", "done").title, "Held Pilot on this Mac");
  assert.equal(moveStepWords("confirm", "from", "Pilot", "harbor", "working").title, "Waking up on this Mac");
  assert.equal(moveStepWords("confirm", "to", "Pilot", "harbor").note, "Then it carries on with this Mac closed");
  assert.equal(moveStepAt(moveSteps({ step: "adopt" })), "Step 3 of 4");
  assert.equal(moveStepAt(moveSteps({ step: "stuck", at: "live" })), "Step 4 of 4");
  // The pop-up: Move from the plan, then the steps on a card in the chat (MoveCard): Try again and Keep it here when stuck, Take it back anyway behind a confirm, all on the Mac's engine.
  const card = ui("bots/MoveCard.tsx");
  const pop = ui("bots/MoveBot.tsx");
  assert.match(pop, /rpcMac\("servers\.planMove", \{ botId: bot\.id, serverId, dir \}\)/);
  assert.match(pop, /rpcMac\("servers\.move", \{ botId: bot\.id, serverId, dir \}\)/);
  assert.match(card, /act\("servers\.retryMove"\)/);
  assert.match(card, /act\("servers\.keepHere"\)/);
  // One that ended without going, other than by the person's own Keep it here, is asked for anew: the engine undid it, so there is no step to repeat.
  assert.match(card, /m\.step === "failed" && m\.dir === "to" && !m\.kept && \(\s*<button [^>]*onClick=\{\(\) => askMove\(\{ bot, serverId: m\.serverId, dir: "to" \}\)\}>\s*Try again/);
  assert.match(card, /const take = takeBackWords\(m, link === "connected", bot\.name, server\);/);
  assert.match(card, /title=\{take\.title\} description=\{take\.description\}/);
  assert.match(card, /onConfirm=\{\(\) => \(setAsking\(false\), act\("servers\.takeBack"\)\)\}/);
  assert.match(ui("bots/BotChat.tsx"), /\{loaded && <MoveCard bot=\{bot\} \/>\}/);
  assert.match(pop, /primary=\{\{ label: warn \? "Try it anyway" : "Move", onClick: start, disabled: busy \|\| !plan\?\.can \}\}/);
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
  // One row for every bot since the list of pins and folders (2026-12-22): what it says and where it opens go by Bot.lives.
  assert.match(list, /if \(b\.lives\) \{\s*const far = serverBots\[b\.lives\.on\]/);
  // Pressed, it opens as every other bot does: the window shows its server's page (App.tsx, whereLives).
  assert.match(list, /open: onBot,/);
  assert.match(list, /botRows\(\{ bots: own, servers, serverBots \}\)/);
  assert.match(ui("App.tsx"), /shownOn \? \(\s*<ServerPage/);
  const reads = ui("bots/server-bots.ts");
  assert.match(reads, /const SEEN_MS = 20_000;/);
  assert.match(reads, /const HIDDEN_MS = 60_000;/);
  assert.match(ui("bots/BotChat.tsx"), /\{bot\.lives && !moving && !opening \? \(\s*<LivesBar name=\{bot\.name\} lives=\{bot\.lives\} open=\{\{ kind: "bot", id: bot\.id \}\} \/>/);
  assert.match(ui("bots/GroupChat.tsx"), /\{lead\?\.lives \? \(\s*<LivesBar name=\{group\.name\}/);
  const places = ui("bots/Places.tsx");
  // Behind the ··· of its switch are the moves by hand, none for a bot that lives elsewhere, and Where bots live, where a server is added.
  assert.match(places, /const moves = bot\.lives \|\| opening \? \[\] : place \?/);
  assert.match(places, /\{!bot\.retired && \(\s*<Pop [^\n]*\s*\{\(close\) => \(\s*<>\s*\{moves\.map/);
  assert.match(places, /label: `Move to \$\{os\.here\}`/);
  assert.match(places, /label: `Move to \$\{x\.name\}`/);
  assert.match(places, /<Row title="Where bots live" [^\n]*openBotPlaces\(\)\)\} \/>/);
  assert.match(ui("bots/BotPlaces.tsx"), /Add a server/);
  // Where bots live is in the menu of all your bots, a right-click on their icon in the rail, and in ⌘K (2026-12-22; it was in the Bots heading's ···).
  assert.match(ui("bots-menu.tsx"), /label: "Where bots live"[^\n]*onPick: \(\) => openBotPlaces\(\)/);
});

test("A bot a move brings in reads as arriving until the move's last step, here and in a server's window", () => {
  const arriving: BotLives = { on: "srv1", name: "harbor", state: "arriving", moveId: "m3", at: 1 };
  const fromMac: BotLives = { on: "mac", name: "this Mac", state: "arriving", moveId: "m4", at: 1 };
  assert.deepEqual(frozenLine(arriving, "working", true), { text: "Arriving from harbor…" }, "nothing it does there is said before it wakes");
  assert.deepEqual(frozenLine(fromMac, undefined, undefined), { text: "On its way here from this Mac" });
  assert.equal(homeWords(arriving, undefined), "Arriving from harbor…");
  assert.equal(homeWords(fromMac, "harbor"), "On its way here from this Mac");
  assert.equal(arrivingWords(arriving), "Arriving from harbor…");
  assert.equal(livesLine("Pilot", fromMac), "Pilot is moving. You can write again in a moment.");
});

test("A chat shows the move that goes, one that ended badly for a while, and never an old one once a newer went through", () => {
  const m = (o: Partial<MoveState>): MoveState => ({ id: "m", serverId: "srv1", dir: "to", botId: "p", botIds: ["p"], groupIds: [], step: "done", createdAt: 1, updatedAt: 1000, ...o });
  assert.equal(moveShown([m({ step: "adopt" })], "p", 2000)?.step, "adopt");
  assert.equal(moveShown([m({ step: "stuck" })], "p", 1000 + 9 * MOVE_TOLD_MS)?.step, "stuck", "one to settle stays until it is");
  assert.equal(moveShown([m({ step: "adopt" })], "q", 2000), undefined);
  assert.equal(moveShown([m({})], "p", 2000), undefined, "the bot is there: nothing to say");
  assert.equal(moveShown([m({ step: "failed" })], "p", 2000)?.step, "failed");
  assert.equal(moveShown([m({ step: "failed" })], "p", 1001 + MOVE_TOLD_MS), undefined);
  assert.equal(moveShown([m({ step: "failed" }), m({ id: "n", createdAt: 5 })], "p", 2000), undefined);
  assert.equal(moveEnded(m({ step: "forced", error: "Taken back." }), "Pilot", "harbor", "this Mac"), "Taken back.", "a take-back's own words stand when the engine gave them");
  assert.match(moveEnded(m({ step: "forced" }), "Pilot", "harbor", "this Mac")!, /may run on both until harbor answers/);
});

test("Sign in opens a tool's own sign-in on the server over the person's ssh, every far word one of Liner's and quoted whole", () => {
  assert.equal(serverLine("harbor", "claude", "sign-in", false), "ssh -t harbor 'export PATH=$HOME/.local/bin:$HOME/.liner-server/node/bin:$HOME/.npm-global/bin:/usr/local/bin:$PATH; claude auth login'");
  assert.match(serverLine("me@10.0.0.2", "codex", "sign-in", false), /^ssh -t me@10\.0\.0\.2 '[^']*; codex login --device-auth'$/, "a server has no browser");
  assert.match(serverLine("me@[::1]", "codex", "install", false), /^ssh -t 'me@\[::1\]' '[^']*if npm install -g --prefix \$HOME\/\.local @openai\/codex; then codex login --device-auth; fi'$/);
  assert.match(serverLine("harbor", "claude", "sign-in", true), /^ssh -t harbor "[^"]*"$/, "Windows' shell has no single quotes");
  // main.ts puts it inside a line of its own quotes there, so the far part's no longer hold: an & would start a second command on this computer.
  for (const tool of ["claude", "codex"] as const) for (const what of ["sign-in", "install"] as const) assert.doesNotMatch(serverLine("me@[::1]", tool, what, true), /[&|<>^%\r\n]/, `${tool} ${what}`);
});

test("Install puts a tool in the person's own folder on the server, where they may write though npm's own place there is root's, and then signs in", () => {
  const home = mkdtempSync(join(tmpdir(), "lc-far-"));
  const bin = join(home, "bin");
  mkdirSync(bin);
  // An npm whose own place this user can't write, as the system's Node has it.
  writeFileSync(join(bin, "npm"), `#!/bin/sh\n[ "$1 $2 $3" = "install -g --prefix" ] || { echo "npm error code EACCES" >&2; exit 243; }\nmkdir -p "$4/bin"\nn=claude; [ "$5" = "@openai/codex" ] && n=codex\nprintf '#!/bin/sh\\necho "$0 $*" >> "$HOME/ran"\\n' > "$4/bin/$n"\nchmod 755 "$4/bin/$n"\n`, { mode: 0o755 });
  for (const tool of ["claude", "codex"] as const) {
    const far = /^ssh -t harbor '(.*)'$/.exec(serverLine("harbor", tool, "install", false))![1];
    const r = spawnSync("/bin/sh", ["-c", far], { env: { HOME: home, PATH: `${bin}:/usr/bin:/bin` }, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  }
  const at = join(home, ".local", "bin");
  assert.deepEqual(readFileSync(join(home, "ran"), "utf8").trim().split("\n"), [`${at}/claude auth login`, `${at}/codex login --device-auth`]);
});

test("A server's room for bots is its own count, and one that doesn't say it is said not to", () => {
  const f = { memFree: 0.6 * GB } as ServerFacts;
  assert.equal(roomWords(f, "harbor"), "harbor doesn't say how many bots it has room for.");
  assert.equal(roomWords({ ...f, room: 3 }, "harbor"), "Room for about 3 bots at work at once on harbor, from the memory free there now.");
  assert.equal(roomWords({ ...f, room: 1 }, "harbor"), "Room for about 1 bot at work at once on harbor, from the memory free there now.");
  assert.equal(roomWords({ ...f, room: 0 }, "harbor"), "No room for a bot at work on harbor right now: 0.6 GB of its memory is free.");
  const tools = ui("bots/ServerTools.tsx");
  assert.match(tools, /rpcMac\("servers\.facts", \{ id \}\)/, "what a server has is what it answers");
  assert.match(tools, /rpcAt\(server\.id, "server\.setKey", \{ tool, key: key\.trim\(\) \}\)/, "a key typed for a server goes to that one alone");
  assert.doesNotMatch(tools, /keychainSet|keys\.set/, "and this computer keeps none of it");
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

test("A move's card is called by what happened, and a stuck one says whether nobody answered or who said no", () => {
  const m = (step: MoveState["step"], o: Partial<MoveState> = {}) => ({ step, dir: "to" as const, ...o });
  assert.equal(moveTitle(m("adopt"), "Pilot", "harbor"), "Moving Pilot to harbor");
  assert.equal(moveTitle(m("stuck"), "Pilot", "harbor"), "Pilot's move to harbor stopped");
  assert.equal(moveTitle(m("failed", { dir: "from" }), "Pilot", "harbor"), "Pilot didn't move to this Mac");
  assert.equal(moveTitle(m("forced"), "Pilot", "harbor"), "Pilot stays on this Mac", "it never left");
  assert.equal(moveTitle(m("forced", { dir: "from" }), "Pilot", "harbor"), "Pilot was taken back to this Mac");
  assert.equal(stuckWords({ dir: "from", at: "freeze", unanswered: true }, "harbor"), "No answer from harbor");
  assert.equal(stuckWords({ dir: "to", at: "adopt" }, "harbor"), "harbor said no");
  assert.equal(stuckWords({ dir: "from", at: "adopt" }, "harbor"), "This Mac said no");
});

test("A bot that a server runs as well says so in its row, and Forget says what goes on there and which keys stay", () => {
  const s = (twice?: BotServer["twice"]) => [{ id: "srv1", name: "harbor", target: "harbor", addedAt: 0, ...(twice ? { twice } : {}) } as BotServer];
  assert.equal(twiceWords("p", s()), undefined);
  assert.deepEqual(twiceWords("p", s([{ id: "p", kind: "old" }])), { text: "Old copy runs on harbor" });
  assert.deepEqual(twiceWords("p", s([{ id: "p", kind: "newer" }])), { text: "Newer copy runs on harbor", tone: "warn" });
  const facts = { tools: [{ id: "codex", label: "Codex", installed: true, key: true }] } as ServerFacts;
  const said = forgetWords("harbor", facts, ["Keel"]);
  assert.match(said, /Keel goes on there, with no way to it from here\./);
  assert.match(said, /the API key you gave it for Codex stay on harbor: to end them, sign out there and take the key back at its provider/);
  assert.match(forgetWords("harbor", { tools: [] } as unknown as ServerFacts, []), /Liner Code goes on running there\. The sign-ins you made there stay on harbor: to end them, sign out there\./);
  assert.equal(forgetFirst("harbor", ["Keel", "Pilot"]), "Keel and Pilot live on harbor. Move them to this Mac or delete them there first.");
  assert.match(forgetWords("harbor", undefined, []), /any API key you gave it/, "nothing heard from it yet");
});

test("Forget it anyway says the server's bots may go on there and that the copies here are from before they moved, and a bot that runs twice has a card with its picks", () => {
  assert.equal(forgetAnywayWords("harbor", 0, []), "harbor can't be reached, so nothing there is stopped: if it still runs, its bots go on there. Add harbor again later, and it is told to hold its copies of the bots that live here by then.");
  assert.match(forgetAnywayWords("harbor", 2, ["Keel"]), /Keel and any other bot on it go on there\. The copies here are from before they moved\. Pick what becomes of each\./);
  const s = (kind: "old" | "newer") => [{ id: "srv1", name: "harbor", target: "harbor", addedAt: 0, twice: [{ id: "p", kind }] } as unknown as BotServer];
  assert.equal(twiceCard("p", "Pilot", s("newer"))?.title, "A newer copy of Pilot runs on harbor");
  assert.match(twiceCard("p", "Pilot", s("old"))!.line, /told to hold it each time it answers/);
  assert.equal(twiceCard("q", "Keel", s("newer")), undefined);
  assert.equal(livesLine("Pilot", { on: "srv9", name: "harbor", state: "gone", moveId: "", at: 0 }, false), "Pilot went to harbor, which isn't in Liner Code any more");
  const app = (f: string) => readFileSync(fileURLToPath(new URL(`../../ui/src/app/bots/${f}`, import.meta.url)), "utf8");
  // Offered only while it can't be reached, and each press settles what its words say.
  assert.match(app("BotPlaces.tsx"), /\{\(forgetting === "picks" \|\| forgetting === "emptied"\) && <ForgetServer/);
  assert.match(app("ForgetServer.tsx"), /rpcMac\("servers\.forget", \{ id: server\.id, anyway: true, bots:/);
  assert.match(app("BotChat.tsx"), /<TwiceCard bot=\{bot\} \/>/);
  for (const f of ["Places.tsx", "ServerPage.tsx"]) assert.match(app(f), /rpcMac\("servers\.wakeHere"/, f);
});
