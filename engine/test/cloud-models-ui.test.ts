// The models of another computer in the app (ui/src/app/cloud-models.ts, EnvModel.tsx, stop-card.ts, settings/Computers.tsx, LinerRow.tsx,
// bots/ServerTools.tsx): what the picker lists of it and why a tool there can't run, the model picked for each computer and for a session that
// is going, what a refused key or sign-in there says, and what its page says of its keys, its sign-ins and its Liner Code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { BotServer, Computer, ComputerTool, EnvTools, ProviderInfo, ServerFacts, Thread } from "../../contracts/src/index.ts";
import * as cloud from "../../ui/src/app/cloud-models.ts";
import * as env from "../../ui/src/app/settings/environments.ts";
import { endWords } from "../../ui/src/app/session-state.ts";
import { stopCardOf, stopWords } from "../../ui/src/app/stop-card.ts";
import { computerAsked, insideOf, placeOf } from "../../ui/src/app/settings/places.ts";
import { givesWords, moveLines, moveWaits, moveWaitsWords, serverBehind, signInCommand, signInHow, toolWords } from "../../ui/src/app/bots/server-words.ts";
import { modelThere } from "../../ui/src/app/bots/settings/kit-words.ts";
import { readToWindow } from "../../ui/src/app/bots/server-page.ts";

const ui = (p: string) => readFileSync(fileURLToPath(new URL(`../../ui/src/app/${p}`, import.meta.url)), "utf8");
const m = (ref: string, label = ref) => ({ ref, label });
const GO: ComputerTool = { id: "opencode-go", kind: "go", label: "OpenCode Go", models: [m("opencode:opencode-go/glm-5.4", "GLM-5.4"), m("opencode:opencode-go/kimi-k3", "Kimi K3")] };
const FW: ComputerTool = { id: "api-fireworks", kind: "endpoint", label: "Fireworks", models: [m("opencode.api-fireworks:accounts/fireworks/models/glm-5p4", "GLM-5.4")] };
const CC: ComputerTool = { id: "claude", kind: "signin", label: "Claude Code", models: [m("claude:claude-opus-5-6", "Opus 5.6")] };
const CX: ComputerTool = { id: "codex", kind: "signin", label: "Codex", models: [], why: "signed-out" };
const refused = (t: ComputerTool): ComputerTool => ({ ...t, why: "refused" });
const FIRST = FW.models[0].ref;
const main = (o: Partial<EnvTools> = {}): EnvTools => ({ tools: [FW, refused(GO), CC, CX], first: FIRST, switches: true, ...o });
const store = () => {
  const kept = new Map<string, string>();
  return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
};

test("The picker lists a computer's own tools, one it can't run now among them, with Go first so that its models are never listed as an endpoint's", () => {
  const list = cloud.asProviders(main().tools);
  assert.deepEqual(list.map((p) => [p.id, p.label, p.models.length]), [["opencode", "OpenCode Go", 2], ["opencode.api-fireworks", "Fireworks", 1], ["claude", "Claude Code", 1], ["codex", "Codex", 0]]);
  assert.equal(list[1].models[0].id, "accounts/fireworks/models/glm-5p4");
  // One with no models yet is known by its id all the same.
  assert.equal(cloud.providerOf({ ...FW, models: [] }), "opencode.api-fireworks");
  const models = ui("Models.tsx");
  assert.match(models, /return useContext\(PickFrom\)\?\.providers \?\? own;/, "with nothing given, a picker lists this Mac's tools");
  assert.equal(models.match(/useEngine\(\(s\) => s\.providers\)/g)?.length, 4, "a list that reads this Mac's tools by itself would show them for another computer: only useTools, and the chips and rows of this Mac's own picks, do");
  assert.match(models, /const favs = useContext\(PickFrom\) \? NO_STARS : kept;/, "your stars are this Mac's");
});

test("Each reason a tool can't run says what helps and where: a key in, a sign-in, or nothing to do but wait", () => {
  assert.deepEqual(cloud.whyWords(refused(GO), "main"), { short: "Key refused", line: "Its key was refused", way: "Put a new one in" });
  assert.deepEqual(cloud.whyWords(CX, "main"), { short: "Not signed in", line: "Not signed in on main", way: "Sign in there" });
  const waits = cloud.whyWords({ ...FW, why: "fetching" }, "main")!;
  assert.equal(waits.line, "Still being fetched");
  assert.equal(waits.way, undefined);
  const failed = cloud.whyWords({ ...FW, why: "failed", detail: "It needs a newer Liner Code on main." }, "main")!;
  assert.deepEqual([failed.line, failed.note], ["It can’t run on main now", "It needs a newer Liner Code on main."]);
  assert.equal(cloud.whyWords({ ...CX, detail: "On a Mac this can't be told." }, "main")!.way, undefined, "one that can't tell is helped by no sign-in");
  assert.equal(cloud.whyWords(FW, "main"), undefined);
  assert.deepEqual(cloud.wayTo(GO, "c1"), { place: "computer:c1", part: "keys" });
  assert.deepEqual(cloud.wayTo(CX, "c1"), { place: "computer:c1", part: "sign-ins" });
  // An endpoint's key is one for every computer: its field is on the endpoint's own page.
  assert.deepEqual(cloud.wayTo(FW, "c1"), { place: "tool:opencode.api-fireworks" });
});

test("With nothing picked, a session runs on this Mac's own Home pick where that computer has it on a key, else on its first, and never on a sign-in there that nobody picked", () => {
  assert.deepEqual(cloud.envPick(main(), {}), { ref: FIRST });
  assert.deepEqual(cloud.envPick(main({ tools: [FW, GO, CC] }), { here: GO.models[1].ref }), { ref: GO.models[1].ref });
  assert.deepEqual(cloud.envPick(main(), { here: GO.models[1].ref }), { ref: FIRST }, "a refused one isn't run");
  assert.deepEqual(cloud.envPick(main(), { here: CC.models[0].ref }), { ref: FIRST }, "nobody's Claude plan is spent unasked");
  assert.deepEqual(cloud.envPick(main(), { kept: CC.models[0].ref }), { ref: CC.models[0].ref }, "picked, it is");
  // Its key was turned away lately, or its service runs on this Mac itself: that computer's own first stands before it, and picking it is still the person's.
  const doubted = main({ tools: [{ ...GO, doubt: true as const }, FW, CC], first: FIRST });
  assert.deepEqual(cloud.envPick(doubted, { here: GO.models[1].ref }), { ref: FIRST });
  assert.deepEqual(cloud.envPick(doubted, { kept: GO.models[1].ref }), { ref: GO.models[1].ref });
  assert.deepEqual(cloud.envPick(main({ tools: [CX], first: undefined }), {}), {}, "nothing to run on is no model");
  assert.deepEqual(cloud.envPick(undefined, { kept: FIRST }), {}, "and nothing is said before that computer's tools are known");
});

test("A computer still getting its first tool ready says that and not that it has no model, and its picker opens on that tool", () => {
  const soon = main({ tools: [{ ...FW, models: [], why: "fetching" }, CC], first: undefined });
  assert.equal(cloud.readying(soon)?.id, "api-fireworks", "also with Claude Code signed in there, which nobody picked");
  assert.deepEqual(cloud.envPick(soon, {}), {}, "nothing is named with the message, so that computer picks once it can");
  assert.deepEqual(cloud.envPick(soon, { kept: CC.models[0].ref }), { ref: CC.models[0].ref });
  assert.equal(cloud.readyingTip("main"), "main picks a model once OpenCode is ready. You can send now.");
  assert.equal(cloud.readying(main({ tools: [FW, { ...GO, why: "fetching" }] })), undefined, "one that works already is what it starts on");
  assert.equal(cloud.readying(main({ tools: [refused(GO), { ...CC, models: [] }], first: undefined }))?.id, "claude", "nor while Claude Code there is only being looked at");
  assert.equal(cloud.readying(main({ tools: [refused(GO), CX], first: undefined })), undefined, "with nothing that runs or is on its way it has no model");
  assert.match(ui("EnvModel.tsx"), /const ready = !value && !named && readying\(t\);\s*if \(!value && !named && !ready\)/, "only with nothing on its way does the chip lead to the keys");
});

test("A picked model whose tool is still being got ready there stays the pick and is sent, also one of Go's not listed yet; an older Liner Code there gets another", () => {
  const kept = GO.models[1].ref;
  const soon = main({ tools: [FW, { ...GO, models: [], why: "fetching" }] });
  const pick = cloud.envPick(soon, { kept });
  assert.deepEqual(pick, { ref: kept, waits: true });
  assert.equal(cloud.pickTip(soon, pick, "main"), "On main, which still gets it ready. A message sent now waits for it.");
  assert.equal(cloud.toolFor(soon.tools, kept)?.id, "opencode-go", "its chip has Go's mark");
  assert.deepEqual(cloud.envPick(main({ tools: [CC, { ...FW, why: "fetching" }], first: undefined }), { kept: FIRST }), { ref: FIRST, waits: true });
  assert.equal(cloud.envPick({ ...soon, switches: undefined }, { kept }).ref, FIRST);
  assert.equal(cloud.waitsFor(main(), GO.models[0].ref), false, "a refused one is never sent");
  assert.equal(cloud.waitsFor(main({ tools: [FW, GO] }), "opencode:opencode-go/gone"), false, "nor one Go hasn't got, once its list is there");
  // In the picker too: its rows can be pressed, with the reason over them.
  assert.match(ui("EnvModel.tsx"), /picks: at\.get\(id\)!\.why === "fetching" && t\.switches === true/);
});

test("A picked model that can't run now is kept: another stands in for it, the chip says why, and it is back by itself once it can run", () => {
  const kept = GO.models[0].ref;
  const pick = cloud.envPick(main(), { kept });
  assert.equal(pick.ref, FIRST);
  assert.equal(cloud.pickTip(main(), pick, "main"), "On main. GLM-5.4 can’t run there now: key refused. It is picked again once it can.");
  assert.deepEqual(cloud.envPick(main({ tools: [FW, GO] }), { kept }), { ref: kept });
  assert.equal(cloud.pickTip(main(), { ref: FIRST }, "main"), "On main");
  const gone = cloud.envPick(main({ tools: [FW] }), { kept });
  assert.match(cloud.pickTip(main({ tools: [FW] }), gone, "main"), /hasn’t got GLM 5\.4 any more/);
  assert.equal(cloud.noneTip(main({ tools: [refused(GO), CX], first: undefined }), "main"), "OpenCode Go: its key was refused");
});

test("The model picked is remembered for each computer apart, and what is kept wrong is let go", () => {
  const s = store();
  assert.equal(cloud.envPickRead(s, "c1"), undefined);
  cloud.envPickKeep(s, "c1", FIRST);
  cloud.envPickKeep(s, "c2", CC.models[0].ref);
  assert.deepEqual([cloud.envPickRead(s, "c1"), cloud.envPickRead(s, "c2")], [FIRST, CC.models[0].ref]);
  assert.equal(cloud.envPickRead(s, "constructor"), undefined);
  s.setItem("lc:env-models", "[1]");
  assert.equal(cloud.envPickRead(s, "c1"), undefined);
  // The model on show is what starts, so what runs is what was read.
  assert.deepEqual(env.envStart("c1", "p1", "Fix it", { agent: FIRST }), { computerId: "c1", projectId: "p1", text: "Fix it", agent: FIRST });
});

const there = (o: Partial<Thread> = {}): Thread => ({ id: "r-1", agent: `@${GO.models[0].ref}`, status: "done", remote: { computerId: "c1", threadId: "t1" }, ...o }) as Thread;

test("A model picked in a session on a computer goes with the next message, shows at once, and stops being sent once that computer says the session is on it", () => {
  const t = there({ id: "r-pick" });
  assert.deepEqual(cloud.sendsAs(t), {});
  cloud.pickNext(t, FIRST);
  assert.equal(cloud.modelNext(t), FIRST);
  assert.deepEqual(cloud.sendsAs(t), { agent: FIRST });
  const moved = { ...t, agent: `@${FIRST}` };
  assert.deepEqual(cloud.sendsAs(moved), {}, "it is the session's own now");
  cloud.pickNext(t, GO.models[0].ref);
  assert.deepEqual(cloud.sendsAs(t), {}, "its own model picked again is no change");
  assert.deepEqual(cloud.sendsAs({ ...t, remote: undefined, id: "mine" }), {}, "a session of this Mac's has none");
  // Before its computer has said a model there is none, and one picked goes along.
  const unsaid = there({ id: "r-unsaid", agent: "@remote:remote" });
  assert.equal(cloud.modelOn(unsaid), undefined);
  cloud.pickNext(unsaid, FIRST);
  assert.deepEqual(cloud.sendsAs(unsaid), { agent: FIRST });
  const session = ui("Session.tsx");
  assert.match(session, /const as = sendsAs\(thread\);\s*await rpc\("thread\.send", \{ id: thread\.id, text: m\.text, \.\.\.as,/);
  assert.match(ui("mirror.tsx"), /if \(of\?\.computer && tools\?\.switches\) \{/, "only where that computer takes one");
});

const providers = [{ id: "opencode.api-fireworks", label: "Fireworks", models: [], available: true, adapter: true }] as unknown as ProviderInfo[];
const stopped = (agent: string, o: Partial<Thread> = {}) => there({ agent: `@${agent}`, status: "error", problem: { kind: "auth", message: "This API key has expired.", at: 5 }, ...o });
const card = (t: Thread, o: { switches?: boolean; ref?: string } = {}) => stopCardOf({ thread: t, ref: o.ref ?? t.agent.slice(1), providers, online: true, on: { id: "c1", name: "main", switches: o.switches ?? true } });

test("A pick that was sent is over: one another window sends after it stands, here too", () => {
  const t = there({ id: "r-two", agent: `@${FIRST}` });
  cloud.pickNext(t, GO.models[0].ref);
  const went = { ...t, agent: `@${GO.models[0].ref}` };
  assert.equal(cloud.modelNext(went), GO.models[0].ref);
  // The other window's, as this one hears of it.
  const moved = { ...t, agent: `@${CC.models[0].ref}` };
  assert.equal(cloud.modelNext(moved), CC.models[0].ref);
  assert.deepEqual(cloud.sendsAs(moved), {}, "the next message here doesn't take it back");
  // Heard of both at once, without the moment in between.
  const quick = there({ id: "r-quick", agent: `@${FIRST}` });
  cloud.pickNext(quick, GO.models[0].ref);
  assert.deepEqual(cloud.sendsAs({ ...quick, agent: `@${CC.models[0].ref}` }), {});
  // Picked before that computer said a model at all: the one it says first doesn't end it.
  const unsaid = there({ id: "r-first", agent: "@remote:remote" });
  cloud.pickNext(unsaid, CC.models[0].ref);
  assert.deepEqual(cloud.sendsAs({ ...unsaid, agent: `@${FIRST}` }), { agent: CC.models[0].ref });
  assert.deepEqual(cloud.sendsAs({ ...unsaid, agent: `@${CC.models[0].ref}` }), {});
});

test("A message sent from Home at once waits for what its computer can run, a moment at most, so the model picked for it goes along", async () => {
  let said: number | undefined;
  const heard = new Set<() => void>();
  const hear = (f: () => void) => (heard.add(f), () => void heard.delete(f));
  const waited = cloud.soon(() => said, hear, 5000);
  heard.forEach((f) => f());
  said = 7;
  heard.forEach((f) => f());
  assert.equal(await waited, 7);
  assert.equal(await cloud.soon(() => said, hear, 5000), 7, "said already");
  said = undefined;
  assert.equal(await cloud.soon(() => said, hear, 20), undefined, "one that never comes holds nothing up");
  assert.equal(heard.size, 0);
  // Until then the box has the picked model by the name this Mac has for it, which is the one it has after.
  assert.equal(cloud.labelHere([{ id: "opencode.api-fireworks", models: [{ id: FIRST.slice(FIRST.indexOf(":") + 1), label: FW.models[0].label, description: "" }] }], FIRST), cloud.labelThere(main().tools, FIRST));
  const home = ui("Home.tsx");
  assert.match(home, /envStart\(env\.id, project\.id, ask\.text, await envRuns\.runs\(\), m\.files\)/);
  assert.match(home, /envRuns\.chip \?\? envRuns\.still/);
});

test("A computer's page that is open already goes to the part it is asked for, and the word it was asked by is taken", () => {
  const page = ui("settings/Computers.tsx");
  const at = page.indexOf("function bringPart()");
  assert.match(page.slice(at, at + 400), /sessionStorage\.removeItem\(ENV_PART_KEY\)/);
  // Each way to a part writes the word before it says the event (openWay), so the page that hears it finds it.
  assert.match(page, /bringPart\(\);\s*window\.addEventListener\("lc:open-settings", bringPart\);/);
  const way = ui("EnvModel.tsx").split("sessionStorage.setItem(ENV_PART_KEY");
  assert.equal(way.length, 2);
  assert.match(way[1], /^[^\n]*\n[^\n]*lc:open-settings|^[^\n]*lc:open-settings/);
});

test("A session on a computer that stopped on a refused key says whose key it was and leads to that computer's keys, never to a sign-in on this Mac", () => {
  const go = card(stopped(GO.models[0].ref))!;
  assert.ok(go.kind === "signin" && go.there);
  assert.deepEqual(go.there.tool, { id: "opencode-go", kind: "go" });
  assert.equal(go.login, undefined);
  assert.deepEqual([stopWords(go, "this Mac").title, stopWords(go, "this Mac").line], ["OpenCode Go refused main’s key", "Your work is saved. Put a new key in, or pick another model."]);
  const fw = card(stopped(FIRST))!;
  assert.equal(stopWords(fw, "this Mac").title, "Fireworks refused main’s key");
  // The place its button opens is the endpoint's own page, by the id the settings know it by.
  assert.ok(fw.kind === "signin" && fw.there);
  assert.deepEqual(cloud.wayTo({ ...fw.there.tool, models: [] }, "c1"), { place: "tool:opencode.api-fireworks" });
  const cc = card(stopped(CC.models[0].ref))!;
  assert.equal(stopWords(cc, "this Mac").title, "Claude Code couldn’t sign in on main");
  // Where no other model can be picked for it, none is offered.
  assert.doesNotMatch(stopWords(card(stopped(GO.models[0].ref), { switches: false })!, "this Mac").line, /another model/);
  // Its row in the sidebar says the same of it.
  assert.equal(endWords(stopped(GO.models[0].ref), String)!.text, "Stopped: its key was refused");
  assert.equal(endWords(stopped(CC.models[0].ref), String)!.text, "Stopped: the sign-in was refused");
  assert.equal(card(there()), null);
  assert.equal(card(stopped(FIRST, { problem: { kind: "network", message: "x", at: 5 } })), null, "only a refusal");
});

test("The card goes with another tool picked for the session, and a message just sent on another model isn't blamed for the refusal before it", () => {
  assert.equal(card(stopped(GO.models[0].ref, { problem: { kind: "auth", message: "x", at: 5, tool: "opencode" } }), { ref: FIRST }), null);
  const sent = stopped(FIRST, { id: "r-left", problem: { kind: "auth", message: "x", at: 9 } });
  assert.ok(card(sent));
  cloud.leaveProblem(sent);
  assert.equal(card(sent), null);
  assert.ok(card({ ...sent, problem: { kind: "auth", message: "x", at: 10 } }), "refused again, it says so again");
});

test("In a server's own page a bot's refused key leads to this Mac's Settings, which gave it, and nothing else of the page's can ask for a place there", () => {
  const chat = { ...stopped(FIRST), remote: undefined } as Thread;
  const at = (away: boolean) => stopCardOf({ thread: chat, ref: FIRST, providers, online: true, away, on: away ? { id: "srv_1", name: "harbor", switches: false } : undefined });
  const c = at(true)!;
  assert.ok(c.kind === "signin" && c.there?.id === "srv_1");
  assert.equal(stopWords(c, "this Mac").title, "Fireworks refused harbor’s key");
  const mine = at(false)!;
  assert.ok(mine.kind === "signin" && !mine.there, "on this Mac it is as before");
  assert.deepEqual(readToWindow({ liner: "settings", place: "computer:srv_1" }), { liner: "settings", place: "computer:srv_1" });
  assert.deepEqual(readToWindow({ liner: "settings", place: "tool:opencode.api-fireworks" }), { liner: "settings", place: "tool:opencode.api-fireworks" });
  for (const no of ["general", "tool:claude", "computer:../x", 7, undefined]) assert.equal(readToWindow({ liner: "settings", place: no }), undefined, String(no));
});

test("One computer's page is asked for by its id from outside, and nothing looser than that is let through", () => {
  assert.deepEqual(placeOf("computer:c12ab"), { page: "computers", at: "c12ab" });
  assert.equal(insideOf(placeOf("computer:c12ab")), "c12ab");
  for (const no of ["computer:", "computer:a b", "computer:../x", "computers:c1", undefined, 7]) assert.equal(computerAsked(no), undefined, String(no));
  assert.deepEqual(placeOf("computer:../x"), { page: "general" });
});

const facts = (o: Partial<ServerFacts> = {}) => ({ version: "0.4.0", tools: [], models: [], ...o }) as unknown as ServerFacts;
const server = (o: Partial<BotServer> = {}): BotServer => ({ id: "s1", name: "harbor", target: "deploy@harbor", home: "/h", addedAt: 1, version: "0.4.0", ...o }) as BotServer;
const computer = (o: Partial<Computer> = {}): Computer => ({ id: "c1", name: "harbor", pairedAt: 1, endpoints: ["api-fireworks"], botAnswers: false, keepKeys: true, access: "ask", opencodeGo: true, ...o });

test("A machine has one set of switches for its keys: its Computer's where sessions run on it too, else its server's own, all off until switched on", () => {
  assert.deepEqual(env.mayUse(undefined, server()), { endpoints: [], opencodeGo: false, keepKeys: false });
  assert.deepEqual(env.mayUse(undefined, server({ mayUse: { endpoints: ["ds"], opencodeGo: false, keepKeys: true } })).endpoints, ["ds"]);
  assert.deepEqual(env.mayUse(computer(), server({ mayUse: { endpoints: ["ds"], opencodeGo: false, keepKeys: true } })).endpoints, ["api-fireworks"]);
  const c = computer({ ssh: { target: "Deploy@harbor" } as Computer["ssh"] });
  assert.equal(env.computerOfServer(server(), [c])?.id, "c1");
  assert.equal(env.computerOfServer(server({ id: "s2", target: "instabox:m_1" }), [computer()], [{ serverId: "s2", computerId: "c1" }])?.id, "c1", "both parts of one made at Instabox");
  assert.equal(env.computerOfServer(server({ target: "elsewhere" }), [c]), undefined);
  assert.equal(env.mayUseNames(env.mayUse(computer(), undefined), [{ id: "api-fireworks", label: "Fireworks" }]), "OpenCode Go and Fireworks");
  assert.equal(env.mayUseNames(env.mayUse(undefined, undefined), []), "None yet");
  assert.deepEqual([env.forWhom(true, true), env.forWhom(true, false), env.forWhom(false, true)], ["For your sessions and bots there.", "For your sessions there.", "For your bots there."]);
  // What runs on this Mac itself is no switch on a server that only bots live on: it couldn't reach it.
  const all = [{ id: "a", url: "https://api.example.com/v1" }, { id: "b", url: "http://localhost:1234/v1" }];
  assert.deepEqual([env.givable(all, true).length, env.givable(all, false).map((e) => e.id)], [2, ["a"]]);
  // Where bots live opens that page, with no switch of its own.
  assert.match(ui("bots/ServerTools.tsx"), /\{onKeys && <KeysRow server=\{server\} onKeys=\{onKeys\} \/>\}/);
  assert.doesNotMatch(ui("bots/ServerTools.tsx") + ui("bots/BotPlaces.tsx"), /servers\.mayUse|computers\.update/);
});

test("A key that is switched on says in its own row when it was turned away, what runs it can't be had there, or is still on its way", () => {
  assert.deepEqual(env.keyTrouble([GO, refused(GO)], "opencode.ai"), { line: "opencode.ai turned this key away. It expired or was taken back.", tone: "warn", refused: true });
  assert.equal(env.keyTrouble([{ ...FW, why: "fetching" }], "Fireworks")!.tone, undefined);
  assert.equal(env.keyTrouble([{ ...FW, why: "failed", detail: "No space left." }, { ...FW, why: "fetching" }], "Fireworks")!.line, "No space left.");
  assert.equal(env.keyTrouble([FW], "Fireworks"), undefined);
  assert.equal(env.keyTrouble([], "Fireworks"), undefined);
  const page = ui("settings/Computers.tsx");
  assert.match(page, /openPlace\(`tool:\$\{ENDPOINT_TOOL\[e\.protocol\]\}\.\$\{e\.id\}`\)/, "a refused endpoint leads to its own page, whose id it already has whole");
  assert.match(page, /\{\(go === "none" \|\| goTrouble\?\.refused\) && <GoKey instead=\{goTrouble\?\.refused\} onSaved=\{again\} \/>\}/, "an expired Go key can be replaced where it is said");
  assert.ok(page.indexOf('anchor="there-sign-ins"') < page.indexOf("<MayUse c={mayUse(c, bots)}") && page.indexOf("<MayUse c={mayUse(c, bots)}") < page.indexOf('<Section title="Its sessions">'), "the keys stand right after the sign-ins, over its sessions");
});

test("After Sign in is pressed a tool's row says that it waits and what the Terminal wants, till it is signed in", () => {
  const cc = { id: "claude", label: "Claude Code", installed: true, signedIn: false } as const;
  assert.deepEqual(toolWords(cc, true), { text: "Waiting for you in the Terminal", act: "sign-in", how: "Open the link in the Terminal, then paste the code back there." });
  assert.equal(toolWords(cc, false).text, "Not signed in");
  assert.deepEqual(toolWords({ ...cc, signedIn: true }, true), { text: "Signed in" });
  assert.equal(signInHow("codex"), "Open the link in the Terminal and type the code it shows.");
  assert.match(toolWords({ id: "codex", label: "Codex", installed: false }, true).how!, /^Its sign-in comes right after\. /);
  assert.equal(signInCommand("codex"), "codex login --device-auth");
});

test("A server is behind when its Liner Code is older, or doesn't say what its bots can run on besides Claude Code and Codex", () => {
  assert.equal(serverBehind(server({ facts: facts() }), "0.4.0"), false);
  assert.equal(serverBehind(server({ facts: facts({ version: "0.3.9" }) }), "0.4.0"), true);
  assert.equal(serverBehind(server({ facts: facts({ models: undefined }) }), "0.4.0"), true);
  assert.equal(serverBehind(server(), "0.4.0"), false, "not heard from, nothing is claimed");
});

test("A bot can be made on a computer with a model of an API endpoint or Go: a key it hasn't got goes with it and is said before the press, and an older Liner Code there is updated first", () => {
  const labels = [{ id: "api-fireworks", label: "Fireworks", url: "https://api.fireworks.ai/inference/v1" }, { id: "api-lm-studio", label: "LM Studio", url: "http://127.0.0.1:1234/v1" }];
  const may = { endpoints: [], opencodeGo: false, keepKeys: true };
  const tools = [{ id: "claude", label: "Claude Code", installed: true, signedIn: true }] as const;
  const gives = modelThere(FIRST, "main", tools, { models: [], may, labels })!;
  assert.deepEqual([gives.stops, gives.gives], [false, true]);
  assert.equal(gives.words, "main gets your Fireworks key with it. It stays there until you switch it off on main’s page.");
  assert.deepEqual(modelThere(GO.models[0].ref, "main", tools, { models: [], may, labels })!.gives, true);
  const on = { models: [FW], may: { endpoints: ["api-fireworks"], opencodeGo: false, keepKeys: true }, labels };
  assert.equal(modelThere(FIRST, "main", tools, on), undefined);
  assert.match(modelThere(FIRST, "main", tools, { ...on, models: [refused(FW)] })!.words, /^Fireworks refused main’s key\./);
  assert.equal(modelThere(FIRST, "main", tools, { ...on, models: [{ ...FW, why: "fetching" }] })!.stops, false);
  const old = modelThere(FIRST, "main", tools, { may, labels })!;
  assert.equal(old.stops, true);
  assert.match(old.words, /too old/);
  const here = modelThere("opencode.api-lm-studio:qwen", "main", tools, on)!;
  assert.deepEqual([here.stops, here.gives], [true, undefined], "one whose models run on this Mac is never given away");
  assert.match(here.words, /^LM Studio runs on this computer itself, where main can’t reach it\./);
  assert.equal(modelThere("opencode.api-promo:x", "main", tools, on)!.stops, true, "a promo's key isn't yours to give");
});

test("New bot on a server says before the press what the press does, for each way that server stands", () => {
  const labels = [{ id: "api-fireworks", label: "Fireworks", url: "https://api.fireworks.ai/inference/v1" }];
  const off = { endpoints: [], opencodeGo: false, keepKeys: true };
  const on = { ...off, endpoints: ["api-fireworks"], opencodeGo: true };
  const said = (ref: string, o: Parameters<typeof modelThere>[3]) => modelThere(ref, "main", [], { labels, ...o });
  // One it has: made, and says hello once what it waits for is there.
  for (const [why, words] of [["fetching", /still fetching what runs Fireworks\. The bot is made/], ["no-key", /has no key for Fireworks yet\. The bot is made/], ["refused", /refused main’s key\. The bot is made/]] as const) {
    const w = said(FIRST, { may: on, models: [{ ...FW, why }] })!;
    assert.match(w.words, words);
    assert.deepEqual([w.stops, w.gives], [false, undefined]);
  }
  // One that failed there: none is made, and only the press tries it again.
  const failed = said(FIRST, { may: on, models: [{ ...FW, why: "failed", detail: "OpenCode couldn't be fetched: no way out." }] })!;
  assert.match(failed.words, /can’t run Fireworks now, so no bot is made on it there yet\. Making one tries it there again\./);
  assert.doesNotMatch(failed.words, /The bot is made/);
  assert.deepEqual([failed.stops, failed.detail], [false, "OpenCode couldn't be fetched: no way out."]);
  // Not on there yet, where another failed: the key isn't promised.
  const maybe = said(GO.models[0].ref, { may: { ...off, endpoints: ["api-fireworks"] }, models: [{ ...FW, why: "failed" }] })!;
  assert.deepEqual([maybe.stops, maybe.gives], [false, undefined]);
  assert.match(maybe.words, /only if it can\.$/);
  // Go with no key on this Mac has nothing to give.
  assert.deepEqual([said(GO.models[0].ref, { may: off, models: [], noGo: true })!.stops, said(GO.models[0].ref, { may: on, models: [GO], noGo: true })], [true, undefined]);
  // And the press asks this Mac's engine for the model itself, before the bot is asked for there.
  const make = ui("bots/NewBot.tsx");
  assert.match(make, /rpcMac\("servers\.mayUse", \{ id: home, bot: model \}\)/);
  assert.match(make, /wakeServer\(home\)\.then\(give\)/);
  assert.doesNotMatch(make, /computers\.update/);
});

test("The move pop-up names the keys that go with the bot, and that they stay until they are switched off", () => {
  const plan = { can: true, botIds: ["b"], groupIds: [], bots: [{ id: "b", name: "Cove", face: { shape: "ghost", tint: "ink" } }], groups: [], projects: [], waits: 0, routines: 0, checks: 0, sessions: 0, gives: ["Fireworks"] } as never;
  assert.equal(moveLines(plan, "b", "main", "to").gives, "main gets your Fireworks key with it. It stays there until you switch it off on main’s page.");
  assert.match(givesWords("main", ["Fireworks", "OpenCode Go"], true), /^main gets your Fireworks and OpenCode Go keys with it\. They stay there until/);
  // In its memory alone, the bot depends on this Mac once that computer has restarted: said before the press as well.
  assert.match(moveLines(plan, "b", "main", "to", false, false).gives!, / After a restart there it waits for this Mac, unless you turn on Keep keys there\.$/);
  assert.match(ui("bots/MoveBot.tsx"), /\{lines\.gives && <p className="lc-mv-l">\{lines\.gives\}<\/p>\}/);
});

test("While a move waits for OpenCode to be fetched there its step says so, for a bot that thinks through it and no other", () => {
  const bots = [{ id: "b", agent: `@${FIRST}` }, { id: "g", agent: `@${GO.models[0].ref}` }, { id: "c", agent: "@claude:claude-opus-5-6" }];
  const at = (botIds: string[], o: Partial<{ dir: "to" | "from"; step: "prepare" | "freeze" }> = {}) => ({ dir: "to" as const, step: "prepare" as const, botIds, ...o });
  const fetching = [{ ...GO, why: "fetching" as const }, { ...FW, why: "fetching" as const }];
  assert.equal(moveWaits(at(["b"]), bots, fetching), "Fireworks");
  assert.equal(moveWaits(at(["g"]), bots, fetching), "OpenCode Go");
  assert.equal(moveWaits(at(["c"]), bots, fetching), undefined);
  assert.equal(moveWaits(at(["b"]), bots, [FW]), undefined, "it is there");
  assert.equal(moveWaits(at(["b"], { step: "freeze" }), bots, fetching), undefined);
  assert.match(moveWaitsWords("Fireworks"), /^Fetching OpenCode for Fireworks\./);
  // Nothing is held while it waits, so the bot goes on here, and Keep it here ends the move with nothing to try again.
  assert.match(ui("bots/MoveCard.tsx"), /\) : waits \? \(\s*\/\/[^\n]*\n\s*<button [^>]*onClick=\{\(\) => act\("servers\.keepHere"\)\}>\s*Keep it here\s*<\/button>\s*\) : null,\s*back:/);
  assert.match(ui("bots/MoveCard.tsx"), /waits && s\.state === "working" \? \{ note: moveWaitsWords\(waits\) \} : \{\}/);
});

test("Keep keys there says what each way means: Codex there can read the file, and without one bots on the keys wait for this Mac after a restart", () => {
  assert.match(env.keepKeysLine(true, "this Mac", { bots: true, codex: true }), / Codex there can read that file\.$/);
  assert.doesNotMatch(env.keepKeysLine(true, "this Mac", { bots: true, codex: false }), /Codex/);
  assert.doesNotMatch(env.keepKeysLine(false, "this Mac", { bots: true, codex: true }), /Codex/, "there is no file to read");
  assert.match(env.keepKeysLine(false, "this Mac", { bots: true, codex: false }), /bots on these keys wait for this Mac\.$/);
  assert.doesNotMatch(env.keepKeysLine(false, "this Mac", { bots: false, codex: false }), /bots/);
});

test("A level picked in a session on a computer goes with the next message, stands until that computer has it, and goes when another model that hasn't got it is picked", () => {
  const t = there({ id: "r-level", effort: "high" });
  assert.deepEqual([cloud.effortNext(t), cloud.sendsAs(t)], ["high", {}]);
  cloud.pickEffort(t, "low");
  assert.deepEqual([cloud.effortNext(t), cloud.sendsAs(t)], ["low", { effort: "low" }]);
  assert.deepEqual(cloud.sendsAs({ ...t, effort: "low" }), {}, "it is the session's own now");
  cloud.pickEffort(t, "low");
  cloud.pickNext(t, FIRST, [{ id: "low" }]);
  assert.deepEqual(cloud.sendsAs(t), { agent: FIRST, effort: "low" }, "the other model takes it too");
  cloud.pickNext(t, CC.models[0].ref);
  assert.deepEqual(cloud.sendsAs(t), { agent: CC.models[0].ref }, "a level it hasn't got would have the message refused");
  cloud.pickEffort(t, "");
  assert.equal(cloud.sendsAs(t).effort, "", "the model's own default is a pick as well");
  assert.deepEqual(cloud.sendsAs({ ...t, remote: undefined, id: "mine-level" }), {});
});

test("The level kept for a computer goes with a new session only where its model takes it, and the picker has the levels that computer says", () => {
  const s = store();
  cloud.envEffortKeep(s, "c1", "low");
  assert.deepEqual([cloud.envEffortRead(s, "c1"), cloud.envEffortRead(s, "c2")], ["low", undefined]);
  const tools = [{ ...FW, models: [{ ...FW.models[0], efforts: [{ id: "low", label: "Low" }] }] }, CC];
  assert.equal(cloud.levelThere(tools, FIRST, "low"), "low");
  assert.equal(cloud.levelThere(tools, CC.models[0].ref, "low"), undefined);
  assert.deepEqual(cloud.asProviders(tools).map((p) => [p.models[0].efforts?.length, p.supports.effort]), [[1, true], [undefined, false]]);
});
