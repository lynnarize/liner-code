// Settings › Computers and devices and the mirrored sessions in the app (ui/src/app/settings/Computers.tsx, ui/src/app/mirror.tsx): read from
// the source as written, as the other ui tests do.
import { test } from "node:test";
import { oneEach } from "../../ui/src/app/settings/environments.ts";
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
  assert.match(ui("Composer.tsx"), /\{thread\.remote \? \([\s\S]*?<I\.server size=\{14\} \/>\s*<span className="lc-under-t">\{computerOf\(thread\)\?\.name\}<\/span>/);
});

// One list since 2026-12-22 (the approved boards): This Mac, the computers sessions run on, and the servers where bots live.
test("Settings › Computers and devices lists This Mac, then each other computer once with Add a computer, then the ways to add one, where new ones go and the map of where sessions run, and says where apps' sessions run.", () => {
  assert.doesNotMatch(page, /useState<"map" \| "list">/, "one list, not a Map | List switch");
  const list = page.slice(page.indexOf('title="Your computers"'), page.indexOf('title="Ways to add one"'));
  // By New sessions run on, whatever it says (environments.ts sessionsLine).
  assert.match(list, /note=\{sessionsLine\(list\.find\(\(c\) => c\.id === usual\)\?\.name, os\.here\)\}/);
  assert.match(list, /<I\.plus size=\{14\} \/>\s*Add a computer/);
  assert.ok(list.indexOf("title={os.Here}") > 0 && list.indexOf("title={os.Here}") < list.indexOf("<ComputerRow ") && list.indexOf("<ComputerRow ") < list.indexOf("<ServerRow "), "This Mac, then the computers with sessions, and those with only bots");
  assert.match(list, /const rows|rows\.map\(\(\{ computer: c, server: s \}\)/, "a machine that has both is one row (oneEach)");
  assert.doesNotMatch(page, /NamedSwitch[^\n]*os\.Here/, "This Mac has no switch");
  assert.match(page, /\{adding && <AddEnvironment start=\{adding\.way\} target=\{adding\.target\} use=\{adding\.use\} onClose=\{\(\) => setAdding\(null\)\} onOpenEnv=\{openEnv\} \/>\}/);
  // The ways to add one are said in full, each opening the pop-up on its own way.
  const ways = page.slice(page.indexOf('title="Ways to add one"'), page.indexOf("<NewOnes "));
  assert.match(ways, /onClick=\{\(\) => setAdding\(\{ way: "ssh" \}\)\}>\s*Add over SSH/);
  assert.match(ways, /onClick=\{\(\) => setAdding\(\{ way: "code" \}\)\}>\s*or pair with a code/);
  // What isn't built is said to be to come, with nothing to press and no request behind it; no phone and no account yet.
  assert.match(ways, /title="Make me a server"[^\n]*foot=\{<Tag tone="muted">Soon<\/Tag>\}/);
  assert.match(ways, /title="Liner Cloud"[\s\S]*?<Tag tone="muted">Soon<\/Tag>/);
  assert.doesNotMatch(ways, /rpc\(|fetch\(/);
  assert.doesNotMatch(page, /Add a device/);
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
  // Its settings unroll under it and fold away (motion-pages.test.ts).
  assert.match(page, /<Unfold open=\{open\}>\s*<RowMore>/);
  assert.match(page, /\{c\.ssh && \(\s*<SubRow title=\{<Said t="Reached over SSH"/);
  assert.match(page, /\{!c\.ssh && \(\s*<SubRow title=\{<Said t="Let the bot answer asks"/);
  assert.match(page, /<span>\{reachLine\(c\)\}<\/span>/);
  assert.match(page, /\{behind && \(/, "an older Liner Code than this Mac's offers Update");
});

test("Add a computer is a pop-up of its own, and closing it or turning to another way while a run goes stops that run.", () => {
  const dlg = ui("settings/AddEnvironment.tsx");
  const css = ui("settings/environments.css");
  assert.match(dlg, /<h2 id=\{`\$\{id\}-t`\}>Add a computer<\/h2>/);
  assert.match(css, /\.lc-sheet\.lc-add-dlg \{\s*width: min\(520px/);
  assert.match(css, /\.lc-add-dlg \.lc-env-head \{[^}]*height: 52px;/);
  assert.match(dlg, /<Segmented<Way> size="sm" value=\{way\} onValueChange=\{\(v\) => \(stop\(\), setWay\(v\)\)\}/);
  assert.match(dlg, /start = "ssh"/, "Over SSH is first and picked");
  assert.match(dlg, /const leave = \(then\?: \(\) => void\) => \{\s*stop\(\);/);
  const stop = dlg.slice(dlg.indexOf("const stop = () => {"), dlg.indexOf("useEffect(() => {\n    openSheet"));
  assert.match(stop, /if \(live\.current\) void rpc\("environments\.cancel", \{ runId: live\.current \}\)/);
  assert.match(stop, /if \(server\.current\) void rpcMac\("servers\.cancel", \{ runId: server\.current \}\)/, "a server's run for bots goes on unseen");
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

test("A mirror whose computer sleeps is not live anywhere: it doesn't work, By status doesn't count it as working, and its row says Asleep.", async () => {
  const s = await import("../../ui/src/app/session-state.ts");
  const base = { id: "r", projectId: "p", title: "r", agent: "@opencode:opencode-go/hy4-flash-free", status: "running", access: "ask", turns: 1, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0 }, createdAt: 1, updatedAt: 1 } as never as import("../../contracts/src/index.ts").Thread;
  const mirror = { ...base, remote: { computerId: "c1", threadId: "t1" } };
  let sleeping = true;
  s.whenAsleep(() => sleeping);
  assert.equal(s.worksNow(mirror), false);
  assert.equal(s.statusKind(mirror), "done");
  assert.equal(s.worksNow(base), true, "a session of this Mac's is never asleep");
  sleeping = false;
  assert.equal(s.worksNow(mirror), true, "awake, its running turn is live again");
  assert.equal(s.statusKind(mirror), "working");
  s.whenAsleep(() => false);
  assert.match(ui("SideList.tsx"), /if \(t\.status === "running" && asleepNow\(t\)\) return \{ text: "Asleep" \};/);
  // The store answers it from the computers it holds; one not known yet is left as it says.
  assert.match(store, /whenAsleep\(\(t\) => \{\s*const c = state\.computers\.find\(\(x\) => x\.id === t\.remote\?\.computerId\);\s*return Boolean\(c\) && !isAwake\(c\);\s*\}\);/);
});

test("A mirror's message box has a plain chip for the model as its computer runs it, with no +, picker, effort or access menu, and takes no files.", () => {
  const composer = ui("Composer.tsx");
  assert.match(composer, /\{mirrored && thread \? \(\s*\/\/[^\n]*\n\s*<MirrorChip thread=\{thread\} \/>\s*\) : remoteWho \? \([\s\S]*?\) : \(\s*<>\s*\{plus\}/);
  assert.match(composer, /if \(mirrored\) return void toast\("Files can't go to another computer"/);
  // Its context is shown and opens nothing: Compact is that computer's to press (ContextPop.tsx `still`).
  assert.match(composer, /<ContextPill thread=\{thread\} model=\{modelNow\} still=\{mirrored\} \/>/);
  assert.match(ui("ContextPop.tsx"), /if \(still\)\s*return \(\s*<span /, "a mirror's context opens a pop-up with Compact, which that computer's context can't take");
  // The model: this Mac's label when it knows it, else the last part of its id; the maker's mark, else the service in the id, else the cube.
  assert.match(mirror, /const label = \(known \? modelLabel\(ref, providers\) : model\.split\("\/"\)\.pop\(\)\) \|\| model \|\| "Its own model";/);
  assert.match(mirror, /const mark = maker !== "other" && maker !== toolMarkOf\(provider\) \? maker : sourceMarkOf\(model\.includes\("\/"\) \? model\.split\("\/"\)\[0\] : provider\);/);
  assert.match(mirror, /<span className="lc-mirror-chip-w">· on \{where\}<\/span>/);
  assert.match(mirror, /\{thread\.access && <span className="lc-mirror-chip-w">· \{accessOf\(thread\.access\)\.label\}<\/span>\}/);
});

test("A mirror's chat says to message it on its computer, and its header keeps no Reviewer, details, terminal, panel or title menu.", () => {
  const session = ui("Session.tsx");
  assert.match(session, /const placeholder = elsewhere \? `Message this session on \$\{elsewhere\}`/);
  // The Reviewer, the details and the terminal are in the ··· menu, inside the toggles a mirror doesn't have (the redesign).
  assert.match(session, /\{!thread\.remote && \(\s*<TopToggles\s*more=\{<SessionMore [^\n]*<ReviewerRow /);
  assert.equal((session.match(/<ReviewerRow /g) ?? []).length, 1);
  assert.match(session, /const listed = [^\n]*!thread\.remote/, "a mirror lists surfaces that would act on this Mac");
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

test("What a computer is for is asked only of someone with bots or a server, so nobody else hears of bots there.", () => {
  const dlg = ui("settings/AddEnvironment.tsx");
  assert.match(dlg, /const canBots = useEngine\(\(x\) => liveBots\(x\.bots\)\.length > 0 \|\| x\.servers\.length > 0\) \|\| bots === true;/);
  assert.match(dlg, /const forBots = asked === "bots" \|\| \(canBots && \(use === "bots" \|\| \(use === "both" && then !== null\)\)\);/);
  assert.match(dlg, /\{way === "ssh" && canBots && !target && !then && \(/);
  assert.match(dlg, /useState<ComputerFor>\(asked \?\? \(bots \? "bots" : "both"\)\)/, "one computer for both, for someone with bots");
  assert.match(dlg, /onReady=\{canBots && use === "both" && !target \? setThen : undefined\}/, "with no bots it is for sessions, and says no more");
  // Import bots › Another computer of yours opens it for the computer your bots are on: that press asked for bots. Settings and Home don't.
  assert.doesNotMatch(page, /<AddEnvironment[^>]* bots/);
  assert.match(ui("bots/ImportComputer.tsx"), /<AddEnvironment bots /);
});

test("A computer your sessions run on and a server your bots live on are one row when ssh reaches both the same way.", () => {
  const c = (id: string, target?: string) => ({ id, ...(target ? { ssh: { target } } : {}) });
  const s = (id: string, target: string) => ({ id, target });
  assert.deepEqual(oneEach([c("a", "harbor"), c("b"), c("d", "dock")], [s("1", "lab"), s("2", "Harbor")]).map((r) => [r.computer?.id, r.server?.id]), [["a", "2"], ["b", undefined], ["d", undefined], [undefined, "1"]]);
  assert.deepEqual(oneEach([c("a", "harbor"), c("b", "harbor")], [s("1", "harbor")]).map((r) => [r.computer?.id, r.server?.id]), [["a", "1"], ["b", undefined]], "a server is on one row, never two");
});

test("A server where bots live is a row that opens Where bots live, so nothing about it is set in two places.", () => {
  const row = page.slice(page.indexOf("function ServerRow("), page.indexOf("function reachWord("));
  assert.match(row, /onClick=\{\(\) => openBotPlaces\(\)\}/);
  assert.doesNotMatch(row, /servers\.(forget|update)/);
});
