// Settings › Environments and the mirrored sessions in the app (ui/src/app/settings/Computers.tsx, ui/src/app/mirror.tsx): read from
// the source as written, as the other ui tests do.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ui = (p: string) => readFileSync(fileURLToPath(new URL(`../../ui/src/app/${p}`, import.meta.url)), "utf8");
const page = ui("settings/Computers.tsx");
const mirror = ui("mirror.tsx");
const store = ui("engine.ts");

test("The app keeps the computers in its store: read on each connect, then kept by the computers event, which also still streams.", () => {
  assert.match(store, /computers: Computer\[\];/);
  assert.match(store, /void rpc\("computers\.list", \{\}\)\s*\.then\(\(computers\) => asked === computersAt && set\(\{ computers \}\)\)/, "a list read on connect that answers after an event is dropped");
  assert.match(store, /case "computers":\s*computersAt\+\+;\s*set\(\{ computers: e\.computers \}\);\s*for \(const fn of streamListeners\) fn\(e\);/);
});

test("A mirrored session's chat says over its box that it runs on that computer, and since when that computer sleeps, in amber.", () => {
  assert.match(mirror, /Mirrored from \{of\.name\}, the bot's own computer\. It runs there; what you send goes there\./);
  assert.match(mirror, /`Asleep since \$\{clockAt\(of\.computer\.seenAt, now\)\}`/);
  assert.match(ui("Session.tsx"), /\{thread\.remote && <MirrorNote thread=\{thread\} \/>\}/);
  assert.match(ui("mirror.css"), /\.lc-mirror-sleep \{[^}]*color: var\(--l-warn-text\);/);
  // The line under its box names that computer with a server, not this Mac.
  assert.match(ui("Composer.tsx"), /\{thread\.remote \? \([\s\S]*?<I\.server size=\{12\} \/>\s*<span className="lc-under-t">\{computerOf\(thread\)\?\.name\}<\/span>/);
});

test("Settings › Environments shows This Mac, then your environments with Add environment, then the map of where sessions run, and says where apps' sessions run.", () => {
  assert.doesNotMatch(page, /useState<"map" \| "list">/, "one list, not a Map | List switch");
  assert.match(page, /<Section title=\{os\.Here\}>\s*<Row lead=\{[^}]*<I\.laptop size=\{16\} \/>[^}]*\}[^>]*title=\{os\.Here\} note="Sessions run here unless you pick another place under the message box\." \/>/);
  assert.doesNotMatch(page, /NamedSwitch[^\n]*os\.Here/, "This Mac has no switch");
  assert.match(page, /title="Your environments"[\s\S]*?<I\.plus size=\{13\} \/>\s*Add environment/);
  assert.match(page, /\{adding && <AddEnvironment onClose=\{\(\) => setAdding\(false\)\} onOpenEnv=\{openEnv\} \/>\}/);
  assert.match(page, /<Row title="No environments yet" note="Add your own server over SSH, or pair a bot's computer with a code\." \/>/);
  assert.match(page, /Liner Code on \{os\.here\}/);
  for (const w of ["In use", "Standby", "Offline"]) assert.match(page, new RegExp(`"${w}"`));
  assert.match(page, /plural\(list\.length, "machine"\)/);
  assert.match(page, /reach === "tailscale" \? "Funnel" : reach === "cloudflare" \? "Cloudflare" : reach === "own" \? "own address"/);
  assert.match(page, /Sessions apps start through Liner MCP run on/);
  assert.match(page, /Pick the bot's computer to keep its work off \$\{os\.here\}\./);
  assert.match(page, /rpc\("settings\.save", \{ appSessionsOn \}\)/);
  assert.match(page, /first && on === undefined &&/, "the offer shows only until something is picked");
});

test("An environment's row opens its settings on a press, and one added over SSH says how it is reached there and has no bot to answer asks.", () => {
  assert.match(page, /className="lc-env-main l-focus" aria-expanded=\{open\}[^>]*onClick=\{onOpen\}/);
  assert.match(page, /\{open && \(\s*<RowMore>/);
  assert.match(page, /\{c\.ssh && \(\s*<SubRow title=\{<Said t="Reached over SSH"/);
  assert.match(page, /\{!c\.ssh && \(\s*<SubRow title=\{<Said t="Let the bot answer asks"/);
  assert.match(page, /<span>\{reachLine\(c\)\}<\/span>/);
  assert.match(page, /\{behind && \(/, "an older Liner Code than this Mac's offers Update");
});

test("Add environment is a dialog of its own in the one-card shape, and closing it while a run goes stops that run.", () => {
  const dlg = ui("settings/AddEnvironment.tsx");
  const css = ui("settings/environments.css");
  assert.match(dlg, /<h2 id=\{`\$\{id\}-t`\}>Add an environment<\/h2>\s*<span className="lc-env-head-d">Another computer your sessions can run on<\/span>/);
  assert.match(css, /\.lc-sheet\.lc-env-dlg \{\s*width: min\(600px/);
  assert.match(css, /\.lc-env-head \{[^}]*height: 44px;/);
  assert.match(dlg, /role="radiogroup"/);
  assert.match(dlg, /title="Over SSH" note="For your own server\. Liner Code sets it up and pairs by itself\."/);
  assert.match(dlg, /useState<Way>\("ssh"\)/, "Over SSH is first and picked");
  assert.match(dlg, /const leave = \(then\?: \(\) => void\) => \{\s*if \(live\.current\) void rpc\("environments\.cancel", \{ runId: live\.current \}\)/);
  assert.match(dlg, /const RUN_EVERY_MS = 400;/);
  assert.match(dlg, /if \(r\.computerId \|\| r\.problem\) \{\s*clearInterval\(t\);/, "the run is read until it paired or stopped");
  assert.match(dlg, /a === "fetch" \? void start\(target!, true\)/, "Fetch Node carries on with fetchNode");
  // With a code keeps the pairing as it was: the code, the whole message copied, its time left, and the wait for the call.
  assert.match(dlg, /rpc\("computers\.pair", \{\}\)/);
  assert.match(dlg, /<CommandBox text=\{commandLine\(p\.message\)\} copies=\{p\.message\} said="Message copied" \/>/);
  assert.match(dlg, /Waiting for it to call\. This turns into its row once it pairs\./);
  assert.match(dlg, /The other computer reaches \{os\.here\} through Liner MCP, so let apps outside Liner Code in first\./);
});

test("A line on the map is offline while that computer sleeps or can't be reached, whatever its sessions last said, else in use while one runs or waits, else standby.", () => {
  assert.match(page, /const lineOf = \(c: Computer, link: SshLink \| undefined, threads: Thread\[\], now: number\): LineState => lineState\(envState\(c, link, workingOn\(c\.id, threads\), now\)\);/);
  const css = ui("settings/computers.css");
  assert.match(css, /path\[data-state="use"\][^{]*\{\s*stroke: var\(--l-ok\);/);
  assert.match(css, /path\[data-state="off"\][^{]*\{\s*stroke-dasharray: 4 4;/);
});

test("With OpenCode Go on and no endpoints, the computer's row says none were given and never that it can't work.", () => {
  assert.match(page, /c\.opencodeGo \? <Said t="No API endpoints given to it"/);
});

test("A mirror whose computer sleeps is not live anywhere: it doesn't work, the Wall doesn't count it as working, and its row says Asleep.", async () => {
  const s = await import("../../ui/src/app/session-state.ts");
  const base = { id: "r", projectId: "p", title: "r", agent: "@opencode:opencode-go/hy4-flash-free", status: "running", access: "ask", turns: 1, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0 }, createdAt: 1, updatedAt: 1 } as never as import("../../contracts/src/index.ts").Thread;
  const mirror = { ...base, remote: { computerId: "c1", threadId: "t1" } };
  let sleeping = true;
  s.whenAsleep(() => sleeping);
  assert.equal(s.worksNow(mirror), false);
  assert.equal(s.statusKind(mirror), "done");
  assert.notEqual(s.wallKind(mirror), "working");
  assert.equal(s.worksNow(base), true, "a session of this Mac's is never asleep");
  sleeping = false;
  assert.equal(s.worksNow(mirror), true, "awake, its running turn is live again");
  assert.equal(s.wallKind(mirror), "working");
  s.whenAsleep(() => false);
  assert.match(ui("SideList.tsx"), /if \(t\.status === "running" && asleepNow\(t\)\) return \{ text: "Asleep" \};/);
  // The store answers it from the computers it holds; one not known yet is left as it says.
  assert.match(store, /whenAsleep\(\(t\) => \{\s*const c = state\.computers\.find\(\(x\) => x\.id === t\.remote\?\.computerId\);\s*return Boolean\(c\) && !isAwake\(c\);\s*\}\);/);
});

test("A mirror's message box has a plain chip for the model as its computer runs it, with no +, picker, effort or access menu, and takes no files.", () => {
  const composer = ui("Composer.tsx");
  assert.match(composer, /\{mirrored && thread \? \(\s*\/\/[^\n]*\n\s*<MirrorChip thread=\{thread\} \/>\s*\) : remoteWho \? \([\s\S]*?\) : \(\s*<>\s*\{plus\}/);
  assert.match(composer, /if \(mirrored\) return void toast\("Files can't go to another computer"/);
  assert.match(composer, /\{warn && !mirrored && \(/, "a mirror's full context opens a pop-up with Compact, which that computer's context can't take");
  // The model: this Mac's label when it knows it, else the last part of its id; the maker's mark, else the service in the id, else the cube.
  assert.match(mirror, /const label = \(known \? modelLabel\(ref, providers\) : model\.split\("\/"\)\.pop\(\)\) \|\| model \|\| "Its own model";/);
  assert.match(mirror, /const mark = maker !== "other" && maker !== toolMarkOf\(provider\) \? maker : sourceMarkOf\(model\.includes\("\/"\) \? model\.split\("\/"\)\[0\] : provider\);/);
  assert.match(mirror, /<span className="lc-mirror-chip-w">· on \{where\}<\/span>/);
  assert.match(mirror, /\{thread\.access && <span className="lc-mirror-chip-w">· \{accessOf\(thread\.access\)\.label\}<\/span>\}/);
});

test("A mirror's chat says to message it on its computer, and its header keeps no Reviewer, details, terminal, panel or title menu.", () => {
  const session = ui("Session.tsx");
  assert.match(session, /const placeholder = elsewhere \? `Message this session on \$\{elsewhere\}`/);
  assert.match(session, /\{!thread\.remote && <ReviewerSwitch thread=\{thread\} \/>\}/);
  assert.match(session, /\{!thread\.remote && <TopToggles /);
  assert.match(session, /\) : project && thread\.remote \? \(/, "its title is plain, not the menu");
  assert.match(session, /const cardShown = cardShows\(\{[^}]*\}\) && !thread\.remote;/);
  assert.match(session, /\{\(dock\.open \|\| leaving\) && !thread\.remote && \(/);
});

test("While a computer is paired, apps' sessions can also be asked about each time, last in the choices, and the one-time offer has all three.", () => {
  assert.match(page, /\.\.\.\(list\.length \? \[\{ value: "ask", label: "Ask me each time" \}\] : \[\]\)\]/, "Ask me each time comes after the computers, only while one is paired");
  assert.match(page, /"The bot asks you in its chat where each session should run\."/);
  assert.match(page, /Run them on \{first\.name\}[\s\S]*?Ask me each time[\s\S]*?Keep \{os\.here\}/);
  assert.match(page, /onClick=\{\(\) => pick\("ask"\)\}/);
});
