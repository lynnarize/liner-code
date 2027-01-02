// Environments in the app (ui/src/app/settings/environments.ts, AddEnvironment.tsx, Home.tsx): the words of a row, the hosts the
// Add environment dialog offers, what each problem says, and what Home sends to an environment or refuses to.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Computer, SshHost } from "../../contracts/src/index.ts";
import { SSH_STEPS } from "../../contracts/src/index.ts";
import * as env from "../../ui/src/app/settings/environments.ts";

const ui = (p: string) => readFileSync(fileURLToPath(new URL(`../../ui/src/app/${p}`, import.meta.url)), "utf8");
const NOW = 10_000_000;
const facts = { platform: "linux", arch: "x64", os: "Debian GNU/Linux 13 (trixie)", cores: 4, memoryTotal: 8e9, memoryFree: 6e9, node: "24.11.0", version: "0.3.9", runners: [], maxAgents: 3 };
const base: Computer = { id: "c1", name: "devbox", pairedAt: 1, endpoints: [], botAnswers: false, keepKeys: true, access: "ask", opencodeGo: false };
const ssh: Computer = { ...base, ssh: { target: "deploy@devbox" } as Computer["ssh"], facts };
const coded: Computer = { ...base, id: "c2", name: "Grok Bot box", facts: { ...facts, version: "0.3.8" } };

test("A computer's page says how it is reached and the Liner Code it runs: over SSH by its target, or paired with a code and by which way in.", () => {
  const page = ui("settings/Computers.tsx");
  assert.match(page, /target \? <FactRow title="Reached over SSH" [^\n]*<Mono>ssh \{target\}<\/Mono>\} \/> : <FactRow title="Paired with a code" note=\{reachSaid\(outside, reach\)\} \/>\}/);
  assert.match(page, /const version = c \? c\.facts\?\.version : server\?\.version;/);
  assert.match(ui("settings/LinerRow.tsx"), /return version \? <FactRow title="Liner Code" note="What it runs\." fact=\{version\} \/> : null;/, "no version before it is heard from");
});

test("An SSH environment stands as its tunnel does, with the link's sentence as its tip; one paired with a code is awake or asleep; either is in use while a session works.", () => {
  assert.deepEqual(env.envState(ssh, { state: "connected" }, 0, NOW), { word: "Connected", mark: "done" });
  assert.deepEqual(env.envState(ssh, { state: "connected" }, 2, NOW), { word: "In use", mark: "working" });
  assert.deepEqual(env.envState(ssh, { state: "connecting" }, 0, NOW), { word: "Connecting", mark: "working" });
  assert.deepEqual(env.envState(ssh, undefined, 0, NOW), { word: "Connecting", mark: "working" }, "before its first link word");
  assert.deepEqual(env.envState(ssh, { state: "offline", error: "devbox doesn't answer." }, 0, NOW), { word: "Offline", mark: "stopped", tip: "devbox doesn't answer." });
  assert.deepEqual(env.envState({ ...coded, seenAt: NOW - 1000 }, undefined, 0, NOW), { word: "Awake", mark: "done" });
  assert.deepEqual(env.envState({ ...coded, seenAt: NOW - 1000 }, undefined, 1, NOW), { word: "In use", mark: "working" });
  assert.deepEqual(env.envState({ ...coded, seenAt: NOW - 3_600_000 }, undefined, 0, NOW), { word: "Asleep", mark: "stopped" });
  const threads = [{ remote: { computerId: "c1", threadId: "a" }, status: "running" }, { remote: { computerId: "c1", threadId: "b" }, status: "waiting" }, { remote: { computerId: "c1", threadId: "c" }, status: "done" }, { remote: { computerId: "c1", threadId: "d" }, status: "running", archived: true }, { status: "running" }] as never[];
  assert.equal(env.workingOn("c1", threads), 2);
});

test("Home's place chip gives an environment a grey fact, greying one that sleeps or can't be reached.", () => {
  assert.deepEqual(env.envFact(ssh, { state: "connected" }, 2, NOW), { fact: "2 working", dim: false });
  assert.deepEqual(env.envFact(ssh, { state: "connected" }, 0, NOW), { fact: "", dim: false });
  assert.deepEqual(env.envFact(ssh, { state: "offline" }, 0, NOW), { fact: "Offline", dim: true });
  assert.deepEqual(env.envFact(coded, undefined, 0, NOW), { fact: "Asleep", dim: true });
});

test("An environment is behind when its Liner Code is older than this Mac's, compared number by number.", () => {
  assert.equal(env.isBehind("0.3.8", "0.3.9"), true);
  assert.equal(env.isBehind("0.3.9", "0.3.10"), true);
  assert.equal(env.isBehind("0.3.10", "0.3.9"), false);
  assert.equal(env.isBehind("0.3.9", "0.3.9"), false);
  assert.equal(env.isBehind(undefined, "0.3.9"), false);
});

test("The dialog lists the SSH hosts not added yet, filtered by what is typed, each with user@hostname and a port that isn't 22.", () => {
  const hosts: SshHost[] = [{ alias: "devbox", user: "deploy", hostname: "devbox.example.com" }, { alias: "hetzner-1", user: "root", hostname: "hetzner-1.example.com", port: 2222 }, { alias: "nas", user: "admin", hostname: "nas.local", port: 22 }];
  assert.equal(env.hostLine(hosts[0]), "deploy@devbox.example.com");
  assert.equal(env.hostLine(hosts[1]), "root@hetzner-1.example.com · port 2222");
  assert.equal(env.hostLine(hosts[2]), "admin@nas.local");
  assert.deepEqual(env.pickerHosts(hosts, [], "").map((h) => h.alias), ["devbox", "hetzner-1", "nas"]);
  assert.deepEqual(env.pickerHosts(hosts, [{ ssh: { target: "devbox" } as Computer["ssh"] }], "").map((h) => h.alias), ["hetzner-1", "nas"], "one added by its alias is left out");
  assert.deepEqual(env.pickerHosts(hosts, [{ ssh: { target: "admin@nas.local" } as Computer["ssh"] }], "").map((h) => h.alias), ["devbox", "hetzner-1"], "and one added by user@hostname");
  assert.deepEqual(env.pickerHosts(hosts, [{}], "HETZ").map((h) => h.alias), ["hetzner-1"], "the filter ignores case and an environment paired with a code");
  assert.deepEqual(env.pickerHosts(hosts, [], "example").map((h) => h.alias), ["devbox", "hetzner-1"], "and reads the hostname too");
  assert.equal(env.typedTarget("Devbox", hosts), "devbox", "Enter on a host's whole alias takes that host");
  assert.equal(env.typedTarget(" me@10.0.0.4 ", hosts), "me@10.0.0.4", "and on anything else, the typed target");
  assert.equal(env.typedTarget("two words", hosts), null);
  assert.equal(env.typedTarget("me@", hosts), null);
  assert.equal(env.typedTarget("", hosts), null);
});

test("Each step of adding one over SSH has its words.", () => {
  assert.deepEqual(["reach", "node", "copy", "start", "pair", "keys"].map((k) => env.stepWords(k as never, "devbox")), ["Reach devbox over SSH", "Look for Node 24", "Copy Liner Code headless from this Mac", "Start it, and keep it running", "Pair through the SSH tunnel", "Hand over the keys it may use"]);
});

test("Each problem says what went wrong in plain words, with the command to run when there is one and its two ways on.", () => {
  const key = env.problemWords({ kind: "key", message: "Liner Code signs in with your SSH keys only.", command: "ssh-copy-id devbox" }, "devbox");
  assert.deepEqual(key, { title: "devbox refused your key", line: "Liner Code signs in with your SSH keys only.", command: "ssh-copy-id devbox", quiet: { label: "Pick another server", act: "pick" }, main: { label: "Try again", act: "again" } });
  const host = env.problemWords({ kind: "host-key", message: "Check its fingerprint once.", command: "ssh devbox" }, "devbox");
  assert.equal(host.title, "This Mac hasn't connected to devbox before");
  assert.equal(host.command, "ssh devbox");
  assert.equal(env.problemWords({ kind: "unreachable", message: "No answer." }, "devbox").title, "Couldn't reach devbox");
  const node = env.problemWords({ kind: "node", message: "Node 18 found." }, "devbox");
  assert.equal(node.title, "Node isn't on devbox");
  assert.equal(node.line, "Liner Code headless needs Node 24. It can fetch Node into its own folder on the server: no sudo, nothing else on the server changes.");
  assert.deepEqual([node.quiet, node.main], [{ label: "I'll install it myself", act: "self" }, { label: "Fetch Node", act: "fetch" }]);
  for (const kind of ["platform", "package", "other"] as const) {
    const p = env.problemWords({ kind, message: "It said no." }, "devbox");
    assert.equal(p.title, "It said no.", kind);
    assert.deepEqual([p.quiet.act, p.main.act], ["pick", "again"], kind);
  }
});

test("With a code, the box shows the message's one command line and the check line names how this Mac can be reached.", () => {
  const message = ["Install Liner Code headless and pair it with my Liner Code (the code works once, for 10 minutes):", "", `npm install -g --omit=optional "https://mac.example.ts.net/computers/v1/package/K7QM-2XYZ/liner-code-headless.tgz" && liner start --pair K7QM-2XYZ --to https://mac.example.ts.net/computers/v1`, "", "Then run `liner help --bot` to learn the rest."].join("\n");
  assert.match(env.commandLine(message), /^npm install -g .* && liner start --pair K7QM-2XYZ/);
  assert.equal(env.reachHow("tailscale"), "Tailscale Funnel is on");
  assert.equal(env.reachHow("off"), null);
  assert.equal(env.reachHow(undefined), null);
});

test("Home sends the project, the words, their files and the model picked to an environment, and refuses only files for one whose Liner Code is too old to take them.", () => {
  assert.deepEqual(env.envStart("c1", "p1", "Fix the tide table"), { computerId: "c1", projectId: "p1", text: "Fix the tide table" });
  assert.equal(env.homeRefusal({ files: 0 }, "devbox", "This Mac"), null);
  assert.equal(env.homeRefusal({ files: 2 }, "devbox", "This Mac"), "Update Liner Code on devbox to send it files, or run it on This Mac.");
  const note = { name: "tides.csv", data: "aGk=" };
  assert.deepEqual(env.envStart("c1", "p1", "Read it", {}, [note]), { computerId: "c1", projectId: "p1", text: "Read it", files: [note] });
  const home = ui("Home.tsx");
  assert.match(home, /if \(refused\) throw new Error\(refused\);/, "a refused ask goes back into the box");
  assert.match(home, /await rpc\("environments\.start", envStart\(env\.id, project\.id, ask\.text, await envRuns\.runs\(\), m\.files\)\)/);
  assert.match(home, /homeRefusal\(\{ files: env\.facts\?\.asks \? 0 : m\.files\.length \}/);
  assert.match(home, /if \(!project\.git \|\| away\) return null;/, "the branch chip steps aside on an environment");
  assert.match(home, /const env = project\?\.git && !inWorktree && !comparing \? computers\.find\(\(c\) => c\.id === envId\) : undefined;/, "a forgotten environment falls back to this Mac, and the fixed chips stay");
  // Where it runs and this checkout or a new worktree are two pickers since the New session page (2026-12-22), so an environment
  // hides the second, as it does the branch: neither is this Mac's to say there.
  assert.match(home, /\{\(close\) => <RunOn [^\n]*onEnv=\{onEnv\} close=\{close\} \/>\}/);
  assert.match(home, /<TreeChip [^\n]*away=\{Boolean\(env\)\} \/>/);
  assert.match(home, /if \(!project\.git \|\| fixed \|\| \(onServer && !computers\.length\)\)/, "a project without git, a comparison and a worktree carried on run here alone");
  // `here` is this Mac, or in a server's window the server (bots step 5).
  assert.match(home, /const here = onServer \?\? os\.Here;/);
  assert.match(home, /const refused = homeRefusal\([^\n]*\);\s*setSay\(refused\);/);
  assert.match(home, /<Row title="Add a computer" icon=\{<I\.plus size=\{16\} \/>\} onPick=\{\(\) => \(close\(\), addComputer\(\)\)\} \/>/);
  assert.match(home, /const addComputer = \(\) => window\.dispatchEvent\(new CustomEvent\("lc:open-settings", \{ detail: "add-computer" \}\)\);/, "no pop-up is asked for: the ways to add one are all in view");
  assert.match(ui("settings/Computers.tsx"), /if \(!asked\) return;\s*sessionStorage\.removeItem\(ADD_ENV_KEY\);\s*setAdding\(\{ way: "ssh", target: asked, use: "sessions" \}\);/, "Settings opens with the dialog up only for a computer Home named, one that has only bots yet");
  // New sessions start on the computer Settings names, and one that is gone reads as this Mac.
  assert.match(home, /useState<string \| null>\(usual \?\? null\);/);
});

test("The place was Environments and keeps its id: it is Computers and devices now, and a link or a search by either name lands on it.", async () => {
  const { PLACES, placeOf, findPlaces } = await import("../../ui/src/app/settings/places.ts");
  assert.equal(PLACES.find((p) => p.id === "computers")?.label, "Computers and devices");
  assert.deepEqual(placeOf("environments"), { page: "computers" });
  assert.deepEqual(placeOf("computers"), { page: "computers" });
  for (const q of ["environments", "ssh", "computers"]) assert.ok(findPlaces(q).some((p) => p.id === "computers"), q);
});

test("Fetch Node carries the same run on: its steps done stay done, the failed one is in work again, and it is read again though its id is the same.", () => {
  const stopped = { id: "r1", target: "devbox", steps: [{ key: "reach", state: "done", fact: "Debian 13" }, { key: "node", state: "failed" }, { key: "copy", state: "waiting" }], problem: { kind: "node", message: "No Node." } } as const;
  assert.deepEqual(env.resumed(stopped as never), { id: "r1", target: "devbox", steps: [{ key: "reach", state: "done", fact: "Debian 13" }, { key: "node", state: "working" }, { key: "copy", state: "waiting" }] });
  assert.equal(env.resumed(null), null);
  const dlg = ui("settings/AddEnvironment.tsx");
  assert.match(dlg, /setRun\(\(r\) => \(fetchNode \? resumed\(r\) : null\)\);/, "carried on, the steps aren't blanked");
  assert.match(dlg, /setPoll\(\(p\) => \(\{ runId: r\.runId, n: \(p\?\.n \?\? 0\) \+ 1 \}\)\);/, "each start moves the count, even for the same id");
  assert.match(dlg, /\}, \[poll\?\.n\]\);/, "the reading starts again on each start");
  assert.doesNotMatch(dlg, /\}, \[runId\]\);/);
});

test("While an environment is picked, Home's box offers none of this Mac's picks: a chip of its own says what runs there, still until that is known, and the draft isn't split.", () => {
  assert.equal(env.envWho("devbox"), "devbox's own model");
  const composer = ui("Composer.tsx");
  assert.match(composer, /\) : remoteWho \? \(\s*\/\/[^\n]*\n\s*<>\s*\{remoteFiles && plus\}\s*\{plan && <PlanSwitch \{\.\.\.plan\} \/>\}\s*<span className="lc-grow" \/>\s*\{typeof remoteWho === "string" \? \(\s*<span className="lc-mirror-chip lc-remote-who"[^>]*>\s*<I\.server size=\{14\} \/>\s*<span className="lc-mirror-chip-m">\{remoteWho\}<\/span>\s*<\/span>\s*\) : \(\s*remoteWho\s*\)\}\s*<\/>\s*\) : bot \? \(\s*plus\s*\) : \(\s*<>\s*\{plus\}/, "the +, the picker, the access menu and the mode chips stand only in the last branch");
  const home = ui("Home.tsx");
  assert.match(home, /remoteWho=\{env \? \(envRuns\.chip \?\? envRuns\.still\) : undefined\}/);
  assert.match(ui("EnvModel.tsx"), /void rpc\("environments\.agents", \{\}\)/);
  assert.match(home, /checkOff=\{mode_ === "creator" \|\| Boolean\(env\) \|\| planning\}/);
});

test("The picture draws a computer from one state: the way to it moves while it is in use, and its card's foot says how many work there, or its state while none can.", () => {
  assert.equal(env.lineState(env.envState(ssh, { state: "offline" }, 0, NOW)), "off");
  assert.equal(env.lineState(env.envState(ssh, { state: "connected" }, 1, NOW)), "use");
  assert.equal(env.lineState(env.envState(ssh, { state: "connected" }, 0, NOW)), "standby");
  assert.equal(env.lineState(env.envState(ssh, { state: "connecting" }, 0, NOW)), "standby");
  assert.equal(env.lineState(env.envState(coded, undefined, 0, NOW)), "off");
  // The card's foot is the same state's: its word while nothing can go there, else how many work there.
  assert.equal(env.cardFoot(env.envState(ssh, { state: "offline" }, 2, NOW), 2), "Offline", "a mirror keeps the state it had when the line dropped");
  assert.equal(env.cardFoot(env.envState(coded, undefined, 0, NOW), 0), "Asleep");
  assert.equal(env.cardFoot(env.envState(ssh, { state: "connecting" }, 0, NOW), 0), "Connecting");
  assert.equal(env.cardFoot(env.envState(ssh, { state: "connected" }, 2, NOW), 2), "2 running");
  assert.equal(env.cardFoot(env.envState(ssh, { state: "connected" }, 0, NOW), 0), "Nothing running");
  const page = ui("settings/Computers.tsx");
  assert.match(page, /const line = lineState\(s\);/);
  assert.match(page, /const foot = cardFoot\(s, s\.working\);/);
  assert.doesNotMatch(page, /isAwake\(c, now\) \? "Awake"/, "the card says nothing from a reading of its own");
});

test("A computer's facts line leaves out a fact it didn't send, never printing undefined.", () => {
  assert.equal(env.factsLine(facts as never), "Debian 13 · 4 cores · 5.6 GB free · up to 3 agents at once · no agent tools fetched yet");
  const thin = env.factsLine({ platform: "linux", version: "0.3.1" } as never);
  assert.equal(thin, "linux");
  assert.doesNotMatch(env.factsLine({ os: "Debian GNU/Linux 13 (trixie)", cores: 8 } as never), /undefined|NaN/);
  assert.equal(env.factsLine(undefined), "Nothing heard about it yet");
});

test("The dialog's main buttons are the ink pill, not the action colour, and With a code has the key.", () => {
  const dlg = ui("settings/AddEnvironment.tsx");
  assert.doesNotMatch(dlg, /data-kind="(accent|primary)"/);
  assert.match(ui("settings/environments.css"), /\.lc-env-dlg \.lc-btn\[data-kind="ink"\] \{\s*background: var\(--lc-ctl\);\s*color: var\(--lc-ctl-ink\);/);
  // The two ways are the pop-up's tabs; the page's own card for a server offers the code as its quieter way.
  assert.match(dlg, /\{ value: "code", label: "With a code" \}/);
  assert.match(ui("icons.tsx"), /  key: icon\(set\.Key\),/);
});

test("Each step says what it will do, what it does now and what it did, with one quiet line that is its fact once done.", () => {
  assert.equal(env.stepWords("reach", "devbox"), "Reach devbox over SSH");
  assert.equal(env.stepWords("reach", "devbox", "working"), "Reaching devbox over SSH");
  assert.equal(env.stepWords("reach", "devbox", "done"), "Reached devbox over SSH");
  assert.equal(env.stepWords("reach", "devbox", "failed"), "Reach devbox over SSH", "a step that failed didn't happen");
  assert.equal(env.stepNote("reach", "done", "Debian 13 · 4 cores"), "Debian 13 · 4 cores");
  assert.equal(env.stepNote("reach", "waiting", "Debian 13"), "With the keys your SSH already uses", "no fact before it's done");
  for (const k of SSH_STEPS) for (const at of ["waiting", "working", "done", "failed"] as const) assert.ok(env.stepWords(k, "devbox", at) && env.stepNote(k, at), `${k} ${at}`);
});

test("This Mac's card counts what works here alone: not another computer's mirrored sessions, not what is put away or done.", () => {
  const t = (over: object = {}) => ({ status: "running", ...over }) as never;
  assert.equal(env.workingHere([]), 0);
  assert.equal(env.workingHere([t(), t(), t({ archived: true }), t({ remote: { computerId: "c", threadId: "t" } }), t({ status: "done" })]), 2);
  assert.equal(env.cardFoot(undefined, 2), "2 running");
  // And its bots are drawn by their faces, those that moved away on the computer they live on.
  assert.match(ui("settings/Computers.tsx"), /lives=\{m\.bots\.filter\(\(b\) => !b\.lives\)\}/);
});

test("A server's row stands as its tunnel does.", () => {
  assert.deepEqual(env.serverState("connected"), { word: "Connected", mark: "done" });
  assert.deepEqual(env.serverState("offline"), { word: "Offline", mark: "stopped" });
  assert.equal(env.serverState(undefined).word, "Connecting", "until the first word on its link comes");
});

test("The computer new work starts on is the one ringed in the picture, this one when none is picked or the picked one is gone.", () => {
  const page = ui("settings/Computers.tsx");
  assert.match(page, /const start = m\.machines\.some\(\(x\) => x\.computer && x\.id === usual\) \? usual : undefined;/);
  assert.match(page, /data-now=\{!start \|\| undefined\}>\s*<Inside small=\{many\} picture=\{<Laptop \/>\} name=\{os\.Here\} first=\{!start\}/);
  assert.match(page, /data-now=\{start === x\.id \|\| undefined\}/);
  assert.match(page, /first && <small>New work starts here<\/small>/);
  assert.match(ui("settings/computers.css"), /\.lc-map-c\[data-now\] \{\s*box-shadow: 0 0 0 1\.5px var\(--l-ink\);/);
});
