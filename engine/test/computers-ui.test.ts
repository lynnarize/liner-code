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

test("A mirrored session names its computer once, on the line under its box, and says over the box only that the computer sleeps and since when, in amber.", () => {
  assert.match(mirror, /if \(!of\?\.computer \|\| isAwake\(of\.computer, now\)\) return null;/, "a line over the box while there is nothing to say");
  assert.doesNotMatch(mirror, /what you send goes there|· on \{where\}/);
  assert.match(ui("Session.tsx"), /\{project && !thread\.remote && <Where project=\{project\} \/>\}/, "its computer is named beside the title too");
  assert.match(mirror, /`Asleep since \$\{clockAt\(of\.computer\.seenAt, now\)\}`/);
  assert.match(ui("Session.tsx"), /\{thread\.remote && <MirrorNote thread=\{thread\} \/>\}/);
  assert.match(ui("mirror.css"), /\.lc-mirror-sleep \{[^}]*color: var\(--l-warn-text\);/);
  // The line under its box names that computer with a server, not this Mac.
  assert.match(ui("Composer.tsx"), /\{thread\.remote \? \([\s\S]*?<I\.server size=\{16\} \/>\s*<span className="lc-under-t">\{computerOf\(thread\)\?\.name\}<\/span>/);
});

// A picture since 2026-12-25 (the approved boards): a card for This Mac, the computers sessions run on, and the servers where bots live.
test("Settings › Computers and devices has a card for This Mac, then one for each other computer, then Add one; under it where new ones go; and then the ways to add one.", () => {
  const map = page.slice(page.indexOf("function Map("), page.indexOf("function ByHand("));
  assert.ok(map.indexOf("name={os.Here}") > 0 && map.indexOf("name={os.Here}") < map.indexOf("m.machines.map("), "This Mac, then the others");
  assert.match(page, /const machines: Machine\[\] = withBoxes\(oneEach\(list, servers\), boxes\)\.map\(/, "a machine that has both is one card (oneEach)");
  assert.match(map, /onClick=\{\(\) => onOpen\(x\.id\)\}/, "a card opens its computer's page");
  assert.match(map, /\{m\.machines\.length < 2 && \(/, "with three on it the picture is full");
  assert.match(page, /const dialog = adding && <AddEnvironment start=\{adding\.way\} target=\{adding\.target\} use=\{adding\.use\} onInstabox=\{\(\) => setInstabox\(true\)\} onClose=\{\(\) => setAdding\(null\)\} onOpenEnv=\{\(id\) => onOpen\(id\)\} \/>;/);
  // The ways to add one, each opening the pop-up on its own way.
  const ways = page.slice(page.indexOf('<Section title="Add a computer" anchor="add">'), page.indexOf("/** One way to add a computer, as a card"));
  assert.match(ways, /onClick=\{\(\) => setAdding\(\{ way: "ssh" \}\)\}>\s*Add yours/, "your own opens on the question of which kind, so it doesn't say over SSH");
  assert.match(ways, /onClick=\{\(\) => setAdding\(\{ way: "code" \}\)\}>\s*Or pair with a code/);
  // What isn't built is said to be to come, with nothing to press and no request behind it; no phone and no account yet. Liner Cloud never shows as a card in the picture.
  assert.doesNotMatch(ways, /Make me a server/, "Instabox stands there now (instabox-ui.test.ts)");
  assert.match(ways, /name="Instabox" note=/);
  assert.match(ways, /name="Liner Cloud"\s+note="Nothing to set up"[\s\S]{0,260}?>\s*<Tag tone="muted">Soon<\/Tag>/);
  assert.doesNotMatch(ways, /rpc\(|fetch\(/);
  assert.doesNotMatch(map, /name="Liner Cloud"/);
  assert.doesNotMatch(page, /Add a device/);
});

test("Where new sessions start, bots live and other apps' sessions go is picked under the picture, each only while there is another place for it, and nothing Automatic shows before it works.", () => {
  const hand = page.slice(page.indexOf("function ByHand("), page.indexOf("/** How a computer paired with a code reaches"));
  assert.match(hand, /\{list\.length > 0 && <ChoiceRow title="New sessions"/);
  assert.match(hand, /\{hasBots && servers\.length > 0 && <ChoiceRow title="Bots live on"/, "with no bot, or nowhere but here, there is nothing to pick");
  assert.match(hand, /\{list\.length > 0 && <ChoiceRow title="From other apps"/);
  assert.match(hand, /useSetting\("appSessionsOn", /);
  assert.match(hand, /asked === undefined \? "Not picked yet, so they run here\."/, "said until something is picked");
  // One that was picked and is gone reads as this Mac, as the engine reads it.
  assert.match(hand, /list\.some\(\(c\) => c\.id === s\.newSessionsOn\) \? s\.newSessionsOn! : ""/);
  // Bots live on one computer: the one that keeps them on, or the one picked before there was such a thing. Picking another says yes to it, and picking this Mac stops them going by themselves.
  assert.match(hand, /homeOf\(always\)\?\.serverId \?\? \(servers\.some\(\(c\) => c\.id === usual\) \? usual! : ""\)/);
  assert.match(hand, /rpcMac\("alwaysOn\.set", id \? \{ auto: true, serverId: id \} : \{ auto: false \}\)/);
  assert.match(hand, /if \(id && r\.lacks === "told"\) await keepThere\(id\);/);
});

test("A computer's page says how it is reached; one added over SSH has no bot to answer asks, and one behind this Mac's Liner Code offers the way to update it.", () => {
  assert.match(page, /\{!c\.ssh && <SwitchRow title="Let the bot answer asks"/);
  assert.match(page, /<LinerRow id=\{m\.id\}/);
  assert.match(ui("settings/LinerRow.tsx"), /if \(c && older\) return <ActionRow [^\n]*copyText\("liner update"/, "an older Liner Code than this Mac's, which this Mac can't reach, gives the command");
  assert.match(page, /const gone = Boolean\(open\) && !machine;\s*useEffect\(\(\) => \{\s*if \(gone\) onOpen\(null\);/, "one forgotten while its page is open goes back to the picture");
  // Forget says what that computer was given, on its second press alone, with the way out first.
  assert.match(page, /\{sure !== null \? \(\s*<Row title=\{`Forget \$\{c\.name\}\?`\} note=\{<span className="lc-st-whole" role="alert">[^\n]*\{heldLine\}<\/span>\}>\s*<SmallButton onClick=\{\(\) => setSure\(null\)\}>Keep it<\/SmallButton>/);
  // A key seen from two places is on its card and on its page.
  assert.match(page, /wrong=\{twice \? "Look at its key" : /);
  assert.match(page, /\{twice > 0 && <ActionRow title="Its key was used twice"/);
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

test("The way to a computer is still and grey while it sleeps or can't be reached, and moves only while something works there and motion is wanted.", () => {
  assert.match(page, /computer\) \? envState|m\.computer \? envState\(m\.computer, links\[m\.id\], working, now\) : serverState\(/);
  const css = ui("settings/computers.css");
  assert.match(css, /\.lc-map-w\[data-state="off"\] > i \{\s*background: var\(--l-ink-4\);/);
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{\s*:root:not\(\[data-motion="quick"\]\) \.lc-map-w\[data-state="use"\] > i \{\s*animation:/);
  assert.equal((css.match(/animation:/g) ?? []).length, 1);
});

test("With OpenCode Go on and no endpoints, a computer's page offers more models and never says that it can't work.", () => {
  assert.match(page, /\{!endpoints\.length && <OpenRow title="No API endpoints yet" note=\{c\.opencodeGo \? "Add one to give it more models\." : /);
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

test("A mirror's message box has a chip for the model as its computer runs it, with a + and files only where its computer takes them; its speed, access and context stand under it as a session of this Mac's.", () => {
  const composer = ui("Composer.tsx");
  assert.match(composer, /\{mirrored && thread \? \(\s*\/\/[^\n]*\n\s*<>\s*\{takes && plus\}\s*<MirrorChip thread=\{thread\} align=\{hang\} \/>\s*<\/>\s*\) : remoteWho \? \([\s\S]*?\) : \(\s*<>\s*\{plus\}/);
  assert.match(composer, /if \(!takes\) return void toast\("Files can't go there yet"/);
  // Compact now goes as the message "/compact", which its computer takes as any other, so the context opens as here.
  assert.match(composer, /\n\s*<Speed thread=\{thread\} model=\{modelNow\} \/>/);
  assert.match(composer, /\{!takes && \(\s*<span className="lc-under-u lc-access"[^\n]*\n\s*<span className="lc-ctl-label">\{accessOf\(thread\.access\)\.short\}/);
  assert.match(composer, /<ContextPill thread=\{thread\} \/>/);
  assert.match(composer, /if \(mirrored\) return stepThere\(thread!, stepUp\);/, "the keys for the effort change this Mac's");
  // The model: this Mac's label when it knows it, else the last part of its id; the maker's mark, else the service in the id, else the cube.
  assert.match(mirror, /const label = \(known \? modelLabel\(ref, providers\) : \(hostedName\(model\) \?\? model\.split\("\/"\)\.pop\(\)\)\) \|\| model \|\| "Its own model";/);
  assert.match(mirror, /const mark = maker !== "other" && maker !== toolMarkOf\(provider\) \? maker : sourceMarkOf\(model\.includes\("\/"\) \? model\.split\("\/"\)\[0\] : provider\);/);
});

test("A mirror's box asks for a message as any session's does, and its list, its panel and its menu have only what its own computer answers for.", () => {
  const session = ui("Session.tsx");
  assert.match(session, /const placeholder = stop && !elsewhere \? /);
  // Which surfaces those are is remote-panel.ts's to say (vps-sessions-ui.test.ts); with none there is no list and no panel at all.
  assert.match(session, /const lists = [^\n]*!bare/, "one with no surfaces lists none");
  assert.match(session, /const dock = useMemo\(\(\) => dockThere\(keptAs, there\)/, "the panel shows a tab it doesn't have");
  assert.match(session, /onRename=\{named \? /, "its title can be changed only where its computer takes it");
  assert.match(session, /reviewer=\{there \? undefined : reviewer\}/, "the Reviewer is this Mac's");
  const top = ui("SessionTop.tsx");
  for (const row of ['title="Fork"', "<MoveTo t={t}", "<ContinueOn t={t}", "awake`}"]) assert.match(top.split("\n").find((l) => l.includes(row)) ?? "", /!away/, `${row} would act on this Mac`);
});

test("While a computer is paired, apps' sessions can also be asked about each time, last in the choices.", () => {
  assert.match(page, /\.\.\.list\.map\(\(c\) => \(\{ value: c\.id, label: c\.name \}\)\), \{ value: "ask", label: "Ask me each time" \}\]/);
  assert.match(page, /apps\.value === "ask" \? "The bot asks you in its chat\."/);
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

test("A server's bots are handled in Where bots live, which its page opens, so nothing about them is set in two places.", () => {
  assert.match(page, /<OpenRow title="Where bots live"[^\n]*onOpen=\{\(\) => openBotPlaces\(\)\} \/>/);
  assert.doesNotMatch(page, /servers\.(forget|update)/);
});
