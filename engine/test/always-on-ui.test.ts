/*
  Always on in the app (ui/src/app/bots/always-words.ts and the screens that use it): the one switch and its line, what the pop-up over it
  asks, the line and the messages while a bot moves, the one quiet card, what Where bots live says of a computer, and where a new bot is made.
  The rules run in plain Node; how the screens use them is read from the source as written.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AlwaysOn, AlwaysOnPlan, Bot, BotLives, InstaboxBox, InstaboxState, Item, MoveState, ServerFacts } from "../../contracts/src/index.ts";
import { allBut, aloneWords, asThere, byHand, cardOf, cardWords, COMES_UP_MS, comesUp, couldBeHome, goThere, heldOf, heldWords, hereLine, homeOf, isHome, joinPlans, keepAsk, keepsThere, keepTick, keysWords, leavesWords, movesNow, movingLine, napsRow, needOf, needsLine, onKeys, pageToKeep, saysGo, standsLine, stillThere, switchNow, toldMove, toolsNeeded, wakesOn, wentOn, withArrival } from "../../ui/src/app/bots/always-words.ts";
import { askMain } from "../../ui/src/app/bots/bot-window.ts";
import { readToPage, readToWindow } from "../../ui/src/app/bots/server-page.ts";
import { frozenLine, givesWords, moveLines, phonesLeftWords } from "../../ui/src/app/bots/server-words.ts";
import { WAYS } from "../../ui/src/app/key-gate.ts";

/** Of the window's own page: loaded by its address, as the engine's types know no document. */
const { atItsEnd, pageGoes, takesItsPlace } = (await import(new URL("../../ui/src/app/bots/at-its-end.ts", import.meta.url).href)) as { atItsEnd: (root: unknown, done?: () => void) => () => void; pageGoes: (bot: string) => void; takesItsPlace: (bot: string) => boolean };
const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const MAC = "this Mac";
const HOME = { serverId: "s1", name: "main", staysOn: true };
const face = { shape: "ghost", tint: "ink" } as Bot["face"];
const on = (o: Partial<AlwaysOn> = {}): AlwaysOn => ({ home: HOME, bots: [], held: [], ...o });
const at = (id: string, o: Partial<AlwaysOn["bots"][number]>): AlwaysOn => on({ bots: [{ id, is: "here", ...o }] });
const lives = (state: BotLives["state"], o: Partial<BotLives> = {}): BotLives => ({ on: "s1", name: "main", state, moveId: "m", at: 0, ...o });
const move = (o: Partial<MoveState> = {}): MoveState => ({ id: "m", serverId: "s1", dir: "to", botId: "social", botIds: ["social"], groupIds: [], step: "adopt", createdAt: 0, updatedAt: 0, ...o });
const box = (o: Partial<InstaboxBox> = {}): InstaboxBox => ({ id: "m_1", name: "main", size: "medium", spec: { vcpus: 4, memMiB: 8192 }, staysOn: false, stands: "awake", serverId: "s1", setUp: true, createdAt: 0, ...o });
const cloud = (tier: "free" | "pro", b = box()): InstaboxState => ({ account: { by: "key", tier, staysOn: tier === "pro", sizes: ["medium"], at: 0 }, boxes: [b], others: [], signIn: false });

test("The switch is off for a bot that lives on this Mac, on with where it works for one that lives on the computer that stays on, and says so while it moves either way", () => {
  const social = { id: "social" };
  assert.deepEqual(switchNow(social, at("social", { is: "here" }), { here: MAC }), { on: false, line: "It stops when this Mac is off." });
  assert.deepEqual(switchNow(social, undefined, { here: "this PC" }), { on: false, line: "It stops when this PC is off." }, "before the engine said anything");
  assert.deepEqual(switchNow(social, at("social", { is: "moving" }), { here: MAC }), { on: true, line: "Moving to main…", moving: true });
  assert.deepEqual(switchNow({ ...social, lives: lives("leaving") }, on(), { here: MAC }), { on: true, line: "Moving to main…", moving: true });
  assert.deepEqual(switchNow({ ...social, lives: lives("gone") }, at("social", { is: "on" }), { here: MAC }), { on: true, line: "Works on main", short: true });
  assert.equal(switchNow({ ...social, lives: lives("gone") }, on(), { here: MAC, naps: true }).line, "Works on main, which sleeps when nothing runs.", "never day and night of one that pauses");
  assert.deepEqual(switchNow({ ...social, lives: lives("arriving") }, on(), { here: MAC }), { on: false, line: "Moving to this Mac…", moving: true });
  // Switched off while it works there: it waits for a quiet moment, and the engine says for what.
  assert.deepEqual(switchNow({ ...social, lives: lives("gone") }, at("social", { is: "moving", why: "Social comes back to this Mac as soon as it can." }), { here: MAC }), { on: false, line: "Social comes back to this Mac as soon as it can.", moving: true });
});

test("In a server's own page the switch is on, and off with the way back once it was switched off or is leaving", () => {
  const social = { id: "social" };
  assert.deepEqual(switchNow(social, undefined, { at: "main", here: MAC }), { on: true, line: "Works on main", short: true });
  assert.equal(switchNow(social, at("social", { is: "moving", why: "It comes back soon." }), { at: "main", here: MAC }).on, false);
  assert.deepEqual(switchNow({ ...social, lives: lives("leaving", { on: "mac", name: "this Mac" }) }, undefined, { at: "main", here: MAC }), { on: false, line: "Moving to this Mac…", moving: true });
  assert.equal(switchNow({ ...social, lives: lives("arriving", { on: "mac", name: "this Mac" }) }, undefined, { at: "main", here: MAC }).line, "Moving to main…");
});

test("A bot that waits to go says after what in the engine's one sentence, and offers a sign-in only where that is what it waits for", () => {
  const tool = { id: "claude" as const, label: "Claude Code" };
  const signin = switchNow({ id: "nova" }, at("nova", { is: "waits", wait: "signin", why: "Claude Code isn't signed in on main yet.", tool }), { here: MAC });
  assert.deepEqual(signin, { on: true, line: "Claude Code isn't signed in on main yet.", sign: tool });
  const lose = switchNow({ id: "nova" }, at("nova", { is: "waits", wait: "lose", why: "Nova uses Gmail, which would stay on this Mac.", tool }), { here: MAC });
  assert.deepEqual(lose, { on: true, line: "Nova uses Gmail, which would stay on this Mac." });
  for (const wait of ["signin", "away", "quiet", "cant"] as const) assert.match(switchNow({ id: "nova" }, at("nova", { is: "waits", wait }), { here: MAC }).line, /main/, `${wait} says something without the engine's words`);
  // One that was asked for goes also while the others don't by themselves.
  assert.equal(switchNow({ id: "nova" }, { ...at("nova", { is: "waits", wait: "quiet" }), lacks: "off" }, { here: MAC }).on, true);
  assert.equal(switchNow({ id: "nova" }, { ...at("nova", { is: "here" }), lacks: "off" }, { here: MAC }).on, false);
});

test("Behind the switch's row are the computers a press alone can take the bot to: the one it goes to by itself is left out, but for one that waits for something or whose plan can't stay on", () => {
  const servers = [{ id: "s1" }, { id: "s2" }];
  const ids = (a: AlwaysOn | undefined) => byHand(servers, a, "nova").map((s) => s.id);
  assert.deepEqual(ids(at("nova", { is: "here" })), ["s2"]);
  assert.deepEqual(ids(at("nova", { is: "waits", wait: "quiet" })), ["s2"]);
  assert.deepEqual(ids(at("nova", { is: "waits", wait: "lose" })), ["s1", "s2"], "it can go without what would stay");
  assert.deepEqual(ids({ ...at("nova", { is: "here" }), lacks: "plan" }), ["s1", "s2"]);
  assert.deepEqual(ids(undefined), ["s1", "s2"]);
});

const named = (id: string) => ({ id, name: id[0].toUpperCase() + id.slice(1), face });
const plan = (o: Partial<AlwaysOnPlan> = {}): AlwaysOnPlan => ({ home: { serverId: "s1", name: "main" }, go: [], stay: [], gives: [], ...o });
test("The pop-up asks for the one thing that is missing, in this order: a computer, a plan that can stay on, a sign-in of this bot's own tool, and else only whether it goes", () => {
  const all = plan({ go: [named("nova"), named("social")] });
  assert.deepEqual(keepAsk("social", plan({ home: undefined, lacks: "none" }), plan({ home: undefined, lacks: "none" })), { kind: "none" });
  assert.equal(keepAsk("social", plan({ lacks: "plan" }), all).kind, "plan");
  const tool = { id: "claude" as const, label: "Claude Code" };
  assert.deepEqual(keepAsk("social", plan({ stay: [{ ...named("social"), why: "x", wait: "signin", tool }] }), all), { kind: "signin", home: { serverId: "s1", name: "main" }, tool });
  // Another bot's sign-in is no business of this one's: it is said of that bot, and holds nobody up.
  const others = keepAsk("social", plan({ go: [named("social")] }), plan({ go: [named("social")], stay: [{ ...named("nova"), why: "Codex isn't signed in on main yet.", wait: "signin", tool: { id: "codex", label: "Codex" } }] }));
  assert.ok(others.kind === "go");
  assert.equal(others.others, "Nova stays here for now. Codex isn't signed in on main yet.");
  assert.deepEqual(others.all?.map((b) => b.id), ["social", "nova"]);
  assert.equal(keepAsk("social", plan({ lacks: "told", go: [named("social")] }), all).kind, "go", "the pop-up is what tells them");
});

test("With no other bot there is nothing to pick, one that would lose something can be moved by hand all the same, and one that only waits for a quiet moment isn't named as staying", () => {
  const alone = keepAsk("social", plan({ go: [named("social")] }), plan({ go: [named("social")] }));
  assert.ok(alone.kind === "go" && alone.all === undefined);
  const stay = { ...named("social"), why: "Social uses Gmail, which would stay on this Mac.", wait: "lose" as const };
  const lose = keepAsk("social", plan({ stay: [stay] }), plan({ go: [named("nova")], stay: [stay] }));
  assert.ok(lose.kind === "go");
  assert.deepEqual([lose.waits, lose.lose, lose.others], [stay.why, true, undefined], "what it waits for itself is said once");
  const quiet = keepAsk("social", plan({ go: [named("social")] }), plan({ go: [named("social")], stay: [{ ...named("nova"), why: "Nova is writing.", wait: "quiet" }] }));
  assert.ok(quiet.kind === "go" && quiet.others === undefined);
  const many = keepAsk("social", plan({ go: [named("social")] }), plan({ stay: ["nova", "keel"].map((id) => ({ ...named(id), why: "x.", wait: "lose" as const })) }));
  assert.ok(many.kind === "go");
  assert.equal(many.others, "Nova and Keel stay here for now. Their settings say why.");
  const pop = ui("bots/KeepOn.tsx");
  assert.match(pop, /const \[all, setAll\] = useState\(true\);/, "all of them is the pick");
  assert.match(pop, /every \? keepThere\(ask\.home\.serverId, every\.map\(\(b\) => b\.id\)\) : rpcMac\("alwaysOn\.on", \{ botId: bot\.id, serverId: ask\.home\.serverId \}\)/);
  assert.match(pop, /disabled: busy \|\| ask\.kind === "signin"/);
});

test("The keys that go are named in one line, and nothing is said where none goes", () => {
  assert.equal(keysWords("main", ["Fireworks"], { many: false }), "main gets your Fireworks key with it, until you switch it off there.");
  assert.equal(keysWords("main", ["Fireworks", "DeepSeek"], { many: true }), "main gets your Fireworks and DeepSeek keys with them, until you switch them off there.");
  assert.equal(keysWords("main", ["Composio"], { many: true }), "main gets your Composio key too, for as long as a bot there uses your apps.", "that one goes by itself, and no bot thinks with it");
  assert.equal(keysWords("main", ["Fireworks", "Composio"], { many: false }), "main gets your Fireworks key with it, until you switch it off there. main gets your Composio key too, for as long as a bot there uses your apps.");
  assert.equal(givesWords("main", ["Composio"], false), "main gets your Composio key with it, for its apps, for as long as a bot there uses them.");
  assert.match(ui("bots/KeepOn.tsx"), /picked\.gives\.length > 0 && <p>\{keysWords\(/);
});

test("Where a bot that goes thinks with a key, one tick keeps the keys there so it goes on after a restart: on it says where they lie, off what a restart does", () => {
  const o = { codex: false, here: MAC };
  assert.deepEqual(keepTick("main", true, { ...o, named: 2 }), { label: "Keep them on main, so your bots go on after it restarts", note: "In a file there that only your account reads." });
  assert.deepEqual(keepTick("main", false, { ...o, named: 1, one: "Nova" }), { label: "Keep it on main, so Nova goes on after main restarts", note: `After a restart there it waits for ${MAC}.` });
  assert.equal(keepTick("main", true, { ...o, named: 0 }).label, "Keep their keys on main, so your bots go on after it restarts", "a key that is there already has no line over the tick, so the tick names it");
  assert.equal(keepTick("main", false, { ...o, named: 2 }).note, `After a restart there they wait for ${MAC}.`);
  assert.match(keepTick("main", true, { ...o, named: 1, codex: true }).note, /Codex there can read it too\.$/, "who else can read it is never left out");
  assert.doesNotMatch(keepTick("main", false, { ...o, named: 1, codex: true }).note, /Codex/);
  assert.equal(onKeys([{ agent: "claude:sonnet" }]), false, "a tool's own sign-in is no key");
  assert.equal(onKeys([{ agent: "claude:sonnet" }, { agent: "@opencode.api-fw:kimi" }]), true);
  const pop = ui("bots/KeepOn.tsx");
  assert.match(pop, /const asks = ask\?\.kind === "go" && !keeps && onKeys\(/);
  assert.match(pop, /const kept = pick \?\? !\(server\?\.keepChosen === true && !keeps\);/, "on, but for someone who said no to it on that computer's page");
  // The engine keeps them where nothing was said, so what the tick says goes first, and also when it is off.
  assert.match(pop, /asks \? rpcMac\("servers\.mayUse", \{ id: ask\.home\.serverId, keepKeys: kept \}\) : Promise\.resolve\(null\)\)\.then\(\(\) => \(every \? keepThere\(/);
});

test("That the keys are kept there is said only where they will be: not of a computer whose switch the person turned off themselves", () => {
  const may = { endpoints: [], opencodeGo: false, keepKeys: false };
  assert.equal(keepsThere(undefined, undefined), true, "one that is about to be added");
  assert.equal(keepsThere({}, undefined), true);
  assert.equal(keepsThere({ mayUse: { ...may, keepKeys: true } }, undefined), true);
  assert.equal(keepsThere({ mayUse: may, keepChosen: false }, undefined), true, "off as nobody was asked");
  assert.equal(keepsThere({ mayUse: may, keepChosen: true }, undefined), false);
  assert.equal(keepsThere({ mayUse: may }, undefined), false, "off from before it was written down who did it counts as theirs");
  assert.equal(keepsThere({}, { keepKeys: false }), false, "one for sessions too keeps them by default, so off is theirs");
  assert.equal(keepsThere({ keepChosen: false }, { keepKeys: false }), true);
  // The same rule as the engine's, so the words and what happens can't part.
  assert.match(readFileSync(new URL("../src/servers.ts", import.meta.url), "utf8"), /return c \? !c\.keepKeys && s\.keepChosen === false : !s\.mayUse \|\| \(!s\.mayUse\.keepKeys && s\.keepChosen === false\);/);
  assert.match(ui("bots/BotPlaces.tsx"), /<I\.cloud size=\{18\} className="lc-pl-ri" \/>\s*[\s\S]{0,400}goesAlong\([^\n]*, keeps\)/, "the row that offers it says it too, under a mark like the others'");
});

test("Add-ons none of them used lately get a small line of their own and never read as something a bot goes without", () => {
  assert.equal(leavesWords(["Linear"], MAC), "Linear stays on this Mac.");
  assert.equal(leavesWords(["Linear", "Sentry"], MAC), "Linear and Sentry stay on this Mac.");
  const plan = { botIds: ["b"], groupIds: [], bots: [named("tide")], groups: [], projects: [], waits: [], routines: 0, sessions: 0, can: true };
  assert.deepEqual(moveLines({ ...plan, stays: { connections: ["Linear", "Sentry"], used: ["Linear"] } }, "tide", "main", "to").stays, ["The add-on Linear stays on this Mac: its work on main goes without.", "Sentry stays on this Mac."]);
});

test("Moved by hand to a computer that sleeps, a bot that answers customers is said to leave them waiting, before the press and only on the way there", () => {
  const plan = { botIds: ["b"], groupIds: [], bots: [named("tide")], groups: [], projects: [], waits: [], routines: 0, sessions: 0, can: true };
  assert.equal(moveLines(plan, "tide", "main", "to", false, true, "paid").customers, "main sleeps when nothing runs, and customers wait while it does. Keep it on day and night to answer them at once.");
  assert.equal(moveLines(plan, "tide", "main", "to", false, true, "free").customers, "main sleeps when nothing runs, and customers wait while it does.", "nothing is offered that the plan can't do");
  assert.equal(moveLines(plan, "tide", "main", "to").customers, undefined);
  assert.equal(moveLines(plan, "tide", "main", "from", false, true, "paid").customers, undefined);
  assert.match(ui("bots/MoveBot.tsx"), /const customersWait = dir === "to" && box && !box\.staysOn && answers \?/);
});

test("Forgetting a computer that doesn't answer says that a phone added there still gets in, and asks nothing of one at Instabox", () => {
  assert.equal(phonesLeftWords([]), "");
  assert.equal(phonesLeftWords([{ name: "iPhone" }]), "iPhone can still get in there until you add that computer here again. Turn it off if it is lost.");
  assert.match(phonesLeftWords([{ name: "iPhone" }, { name: "Pixel" }]), /^Phones you added can still get in there/);
  assert.match(ui("bots/ForgetServer.tsx"), /if \(box \|\| answers\) return;[\s\S]{0,80}rpcMac\("phones\.state"/);
});

test("The Move pop-up says why something stays and what would mend it, under what it says of it", () => {
  const plan = { botIds: ["b"], groupIds: [], bots: [named("tide")], groups: [], projects: [], waits: [], routines: 0, sessions: 0, can: true, stays: { apps: ["Gmail"] }, staysWhy: "Gmail opens through your Composio sign-in, which works on one computer at a time." };
  const { stays } = moveLines(plan, "tide", "main", "to");
  assert.equal(stays.length, 2);
  assert.equal(stays[1], plan.staysWhy);
  assert.deepEqual(moveLines({ ...plan, stays: undefined, staysWhy: undefined }, "tide", "main", "to").stays, []);
});

test("While a bot moves the chat keeps its box under one quiet line, and only a move that waits for the person or ended other than well is a card", () => {
  assert.equal(movesNow([move()], "social")?.id, "m");
  assert.equal(movesNow([move({ step: "stuck" })], "social"), undefined);
  assert.equal(movesNow([move({ step: "done" })], "social"), undefined);
  assert.equal(movesNow([move()], "nova"), undefined);
  assert.equal(movingLine("main"), "Moving to main. You can keep writing.");
  assert.match(movingLine("main", "Fireworks"), /Fireworks.*can keep writing\.$/);
  // One that is tried again by itself says so at its switch, and no card tells of each try.
  const again = at("social", { is: "waits", wait: "away" });
  assert.equal(toldMove(move({ step: "failed" }), again, "social"), false);
  assert.equal(toldMove(move({ step: "failed" }), { ...again, lacks: "off" }, "social"), false, "also one that was asked for by itself");
  assert.equal(toldMove(move({ step: "failed" }), at("social", { is: "here" }), "social"), true);
  assert.equal(toldMove(move({ step: "failed", byItself: true }), at("social", { is: "here" }), "social"), false, "one the person never pressed for is no news of theirs");
  assert.equal(toldMove(move({ step: "failed", dir: "from" }), again, "social"), true);
  assert.equal(toldMove(move({ step: "forced" }), again, "social"), true);
  const chat = ui("bots/BotChat.tsx");
  assert.match(chat, /\{moving && <MovingLine line=\{moving\.line\} still=\{moving\.settles\} \/>\}\s*<Composer/);
  assert.match(chat, /onSend=\{write\}/);
  assert.match(chat, /const write = moving\?\.holds \|\| opening \? \(m: Outgoing\) => holdFor\(bot, m, send\)/);
  assert.match(ui("bots/MoveCard.tsx"), /return m && \(m\.step === "stuck" \|\| \(!moveGoes\(m\) && shut !== m\.id && toldMove\(m, always, bot\.id\)\)\)/);
  assert.match(ui("bots/MoveCard.tsx"), /\{m\.step === "stuck" && v\.steps\}/);
});

test("Till a bot's page there is up its chat as this Mac last had it stands in the page's place, and what is being written goes on in the page", () => {
  assert.equal(comesUp([move({ step: "live" })], "social", 0)?.id, "m");
  assert.equal(comesUp([move({ step: "done", updatedAt: 1000 })], "social", 1000 + COMES_UP_MS - 1)?.id, "m");
  assert.equal(comesUp([move({ step: "done", updatedAt: 1000 })], "social", 1000 + COMES_UP_MS), undefined);
  assert.equal(comesUp([move({ step: "stuck" })], "social", 0), undefined);
  assert.equal(comesUp([move({ dir: "from" })], "social", 0), undefined);
  assert.equal(readToPage({ liner: "draft", text: "never passed on" }), undefined, "no words of a chat go between the two pages, and no message of theirs has any");
  const page = ui("bots/ServerPage.tsx");
  assert.match(page, /const stands = waits && Boolean\(before\) && \(came \|\| slow\);/, "for as long as its page doesn't come, however long that is");
  assert.match(ui("bots/Moving.tsx"), /movesNow\(moves, bot\.id\) \?\? \(herePlace \|\| opening \|\| /, "it doesn't say it is moving once it is there, a line that would go at the swap and shift the chat");
  // The words, then the keyboard, in the moment the page is seen: a letter typed between the two would be lost.
  assert.match(page, /if \(what === "frame" && stood\.current\) \{\s*keepShown\([^\n]*\s*page\(\)\?\.dispatchEvent\(new Event\(TAKE_DRAFT\)\);\s*if \([^\n]*TAKE_KEYS/);
  assert.match(page, /m\.liner === "state"\) flushSync\(/);
  assert.match(ui("bots/ServerFrame.tsx"), /window\.addEventListener\(TAKE_DRAFT, draft\);/);
  assert.match(ui("bots/BotChat.tsx"), /const \[keys\] = useState\(\(\) => !herePlace \|\| pageSeen\(\)\);[\s\S]*autoFocus=\{keys\}/, "a page still out of sight never takes the keyboard by itself, and one on screen has it from the box's first moment");
  assert.match(ui("Composer.tsx"), /if \(words !== box\.words\(\)\) flushSync\([^\n]*\n[^\n]*setSelectionRange\(words\.length, words\.length\)/);
});

test("The chat that stands in has the line the engine there puts in as the bot wakes, in the same words, and shows the bot as its page will", () => {
  const said = [{ kind: "user", id: "i", turn: 3, at: 1, text: "Hi" }] as Item[];
  const bot = { ...named("social"), lives: lives("gone", { at: 7 }) };
  const [, line] = withArrival(said, bot);
  assert.deepEqual({ ...line, id: "" }, { kind: "botline", what: "note", id: "", turn: 3, at: 7 }, "with no words in the chat's data, which would be translated ones");
  assert.match(ui("bots/DirectLines.tsx"), /it\.text === undefined \? \(\s*<Newest \/>/);
  assert.equal(withArrival(said, named("social")), said);
  assert.equal(withArrival(said, { ...bot, lives: lives("leaving") }), said, "not there yet, nothing is said of it");
  assert.match(readFileSync(new URL("../src/bot-move.ts", import.meta.url), "utf8"), /`\$\{b\.name\} lives on \$\{here\} now\.` : `\$\{b\.name\} is back on this Mac\.`/);
  const there = asThere({ ...bot, telegramAsk: true } as unknown as Bot);
  assert.deepEqual([there.lives, there.telegramAsk], [undefined, undefined]);
  assert.match(ui("bots/BotChat.tsx"), /opening \? withArrival\(kept, bot\) : kept/);
});

test("A chat that takes another's place is at its newest message until its end stops moving, and is let go of after a few frames", () => {
  const w = globalThis as unknown as { requestAnimationFrame?: unknown; cancelAnimationFrame?: unknown };
  const had = [w.requestAnimationFrame, w.cancelAnimationFrame];
  let next: (() => void) | undefined;
  Object.assign(w, { requestAnimationFrame: (f: () => void) => ((next = f), 1), cancelAnimationFrame: () => (next = undefined) });
  const run = () => ((f) => ((next = undefined), f?.()))(next);
  try {
    const el = { scrollHeight: 900, clientHeight: 700, scrollTop: 0 };
    const root = { querySelector: () => el };
    let done = 0;
    atItsEnd(root, () => done++);
    assert.equal(el.scrollTop, 200, "at once, before anything is painted");
    el.scrollHeight = 3700;
    run();
    assert.deepEqual([el.scrollTop, done], [3000, 0], "it found its height as it was laid out");
    run();
    assert.deepEqual([done, next], [1, undefined]);
    atItsEnd(root, () => done++);
    for (let i = 0; i < 30; i++) (el.scrollHeight++, run());
    assert.deepEqual([done, next], [2, undefined], "one that goes on growing isn't held for good");
    atItsEnd(root, () => done++)();
    assert.deepEqual([done, next], [2, undefined], "stopped, it says nothing");
  } finally {
    Object.assign(w, { requestAnimationFrame: had[0], cancelAnimationFrame: had[1] });
  }
  assert.match(ui("bots/ServerFrame.tsx"), /const up = bot \? drawn && \(page \|\| laid === bot\.id\) : ready && gone;/, "a page is shown only once its chat stands there");
  assert.match(ui("bots/ServerPage.tsx"), /stands && read && stand\.current \? atItsEnd\(stand\.current\)/, "and what stands in is held from when its messages are read");
});

test("One server's page is kept loaded while the Bots list is up: the one bots live on, while it answers, and never one that sleeps", () => {
  const s = (o: { home?: AlwaysOn["home"]; link?: object; bots?: object[]; there?: Record<string, unknown[]>; moving?: boolean } = {}) => ({ alwaysOn: on({ home: "home" in o ? o.home : HOME, bots: o.moving ? [{ id: "nova", is: "moving" as const }] : [] }), serverLinks: { s1: { state: "connected" as const, ...o.link } }, bots: (o.bots ?? [{ ...named("social"), lives: lives("gone") }]) as Bot[], serverBots: o.there ?? {} });
  assert.equal(pageToKeep(s(), true), "s1");
  assert.equal(pageToKeep(s(), false), undefined, "not with the list away");
  assert.equal(pageToKeep(s({ home: { ...HOME, staysOn: false } }), true), undefined, "a page that is open would hold it awake, or wake it");
  assert.equal(pageToKeep(s({ link: { state: "offline" } }), true), undefined);
  assert.equal(pageToKeep(s({ link: { resting: true } }), true), undefined);
  assert.equal(pageToKeep(s({ home: undefined }), true), undefined);
  assert.equal(pageToKeep(s({ bots: [named("nova")] }), true), undefined, "nothing there to open");
  assert.equal(pageToKeep(s({ bots: [named("nova")], moving: true }), true), "s1", "one is on its way, and its chat goes on there");
  assert.equal(pageToKeep(s({ bots: [], there: { s1: [{}] } }), true), "s1", "one made there");
  assert.equal(pageToKeep(s({ bots: [{ ...named("social"), lives: lives("gone"), retired: 1 }] }), true), undefined);
  assert.match(ui("App.tsx"), /pageToKeep\(s, botsUp && botsShown\(s\.settings\)\)/);
  // While it waits it asks this Mac's engine nothing.
  assert.match(ui("bots/ServerFrame.tsx"), /const rests = !show;\s*useEffect\(\(\) => watchMac\(!rests\), \[rests\]\);/);
  assert.match(ui("engine.ts"), /window\.setInterval\(\(\) => macWatched && readMac\(\), WATCH_MAC_MS\);/);
});

test("What was written while it moved stands in the chat until it is there: never twice, also where its answer was lost, and an older message of the same words doesn't hide it", () => {
  const held = [{ id: "h1", botId: "social", text: "Post it on Friday too.", at: 500_000 }, { id: "h2", botId: "nova", text: "x", at: 500_000 }];
  const said = (text: string, when: number, o: object = {}) => ({ kind: "user", id: "i", turn: 1, at: when, text, ...o }) as Item;
  assert.deepEqual(heldOf(on({ held }), "social", []).map((h) => h.id), ["h1"]);
  assert.deepEqual(heldOf(on({ held }), "social", [said("Post it on Friday too.", 520_000)]), []);
  assert.deepEqual(heldOf(on({ held: [{ ...held[0], failed: "main didn't answer." }] }), "social", [said("Post it on Friday too.", 520_000)]), [], "it did arrive, so it isn't offered to be sent again");
  assert.equal(heldOf(on({ held }), "social", [said("Post it on Friday too.", 400_000)]).length, 1);
  assert.equal(heldOf(on({ held: [{ ...held[0], text: "" }] }), "social", [said("Anything", 520_000)]).length, 1, "a file with no words is known by none");
  assert.equal(heldOf(on({ held }), "social", [said("Post it on Friday too.", 520_000, { from: { kind: "bot" } })]).length, 1, "another bot's words aren't yours");
  assert.equal(heldWords({}, { to: "main" }), "Sent once it is on main");
  assert.equal(heldWords({ failed: "main didn't answer." }, {}), "Not sent. main didn't answer.");
  // One that went on before the page there is up: the copy that stands in can't have it, and it isn't gone from the screen meanwhile.
  assert.deepEqual(wentOn(held, on(), "social").map((h) => h.id), ["h1"]);
  assert.deepEqual(wentOn(held, on({ held }), "social"), [], "still kept, it has its row already");
  assert.match(ui("bots/ServerPage.tsx"), /if \(what === "frame"\) sentSeen\(show\.bot\);/);
  const moving = ui("bots/Moving.tsx");
  assert.match(moving, /\{h\.failed && \(\s*<button [^\n]*act\(h\.id, "send"\)/, "only one that failed has Send again");
  // An answer that never came says nothing of whether the message was kept, so it isn't sent a second way.
  assert.match(moving, /if \(!\(e instanceof EngineAway\) && here && !here\.lives && !here\.retired\) return send\(m\);/);
  assert.deepEqual(WAYS["alwaysOn.hold"]?.read({ botId: "b", text: "a key" }), [{ at: "text", text: "a key" }], "its words are looked through for keys as any message's are");
});

test("One quiet card at most: what went by itself first, then a computer the person hasn't been told of, never again once put away, and none for bots switched off", () => {
  const AT = [{ id: "s1" }];
  const bots = [{ ...named("nova") }, { ...named("social"), lives: lives("gone") }];
  const went = { serverId: "s1", name: "main", bots: [named("nova"), named("social")], at: 5 };
  const first = cardOf(on({ went, lacks: "told" }), bots, [], AT);
  assert.equal(first?.kind, "went");
  const next = cardOf(on({ went, lacks: "told" }), bots, [first!.key], AT);
  assert.ok(next?.kind === "told");
  assert.deepEqual(next.bots.map((b) => b.id), ["nova"], "only those that live here");
  assert.equal(cardOf(on({ went, lacks: "told" }), bots, [first!.key, next.key], AT), undefined);
  assert.equal(cardOf(on({ went: { ...went, at: 9 } }), bots, [first!.key], AT)?.kind, "went", "those that went another day are news again");
  assert.equal(cardOf(on({ lacks: "told" }), [{ ...named("nova"), staysHere: true as const }], [], AT), undefined);
  assert.equal(cardOf(on({ lacks: "plan" }), bots, [], AT), undefined);
  assert.equal(cardOf(undefined, bots, [], AT), undefined);
  assert.equal(cardWords({ ...first!, bots: [named("nova"), named("social")] }, { here: MAC, kept: true }).title, "Your bots are always on now, on main.");
  // Only those that live there now are counted, and it goes with its computer.
  assert.deepEqual(first!.bots.map((b) => b.id), ["social"], "nova was brought back by its own switch");
  assert.equal(cardOf(on({ went }), [{ ...named("nova") }, { ...named("social") }], [], AT), undefined);
  assert.equal(cardOf(on({ went }), bots, [], []), undefined, "forgotten");
  assert.equal(cardOf(on({ went }), [{ ...named("social"), lives: lives("gone", { on: "s2" }) }], [], [...AT, { id: "s2" }]), undefined, "it lives on another one by now");
  assert.equal(cardWords({ ...first!, bots: [named("social")] }, { here: MAC, kept: true }).title, "Social is always on now, on main.");
  const slept = cardWords({ ...first!, bots: [named("social")] }, { here: MAC, naps: true, kept: true });
  assert.deepEqual([slept.title, /always on/i.test(slept.line)], ["Social lives on main now.", false], "never called always on where it isn't");
  assert.equal(cardWords(next, { here: MAC, kept: true }).line, "It can live on main, with its chats and the keys it uses, which are kept there.");
  assert.equal(cardWords(next, { here: MAC, kept: false }).line, "It can live on main, with its chats and the keys it uses.");
  assert.equal(cardWords({ ...next, bots: [named("nova"), { ...named("tele"), telegram: {} as Bot["telegram"] }] }, { here: MAC, kept: true }).line, "They can live on main, with their chats, their customers on Telegram and the keys they use, which are kept there.");
  const card = ui("bots/AlwaysCard.tsx");
  assert.match(card, /if \(!card \|\| \(at === "home" && listUp\)\) return null;/, "in one place at a time");
  assert.match(ui("Home.tsx"), /<AlwaysCard at="home" \/>/);
  assert.doesNotMatch(ui("bots/BotChat.tsx"), /AlwaysCard/, "never over a chat");
  // Bring them back is of the ones it names, and changes nothing for the others.
  assert.match(card, /for \(const b of card\.bots\) takeAlwaysOn\(await rpcMac\("alwaysOn\.off", \{ botId: b\.id \}\)\);\s*await rpcMac\("alwaysOn\.seen"/);
  assert.doesNotMatch(card, /alwaysOn\.set/);
  // One the person switched off isn't taken along by a yes for the others.
  assert.match(ui("bots/keep-there.ts"), /filter\(\(x\) => !x\.retired && !x\.lives && !x\.staysHere\)[\s\S]*for \(const botId of ids\) await rpcMac\("alwaysOn\.on", \{ botId, serverId \}\);\s*takeAlwaysOn\(await rpcMac\("alwaysOn\.set", \{ auto: true, serverId \}\)\);/, "and a yes for each doesn't leave the later ones behind");
});

test("A computer's card says how it stands in a few words: day and night only of one that never pauses, and a warning only where it can't be used", () => {
  assert.deepEqual(standsLine({ link: "connected", free: false }), { text: "On day and night" });
  assert.deepEqual(standsLine({ link: "offline", error: "main can't be reached now.", free: false }), { text: "main can't be reached now.", tone: "warn" });
  assert.deepEqual(standsLine({ link: "connected", free: false, facts: { restarting: true } }), { text: "Switching to the new Liner Code once no bot works" });
  assert.deepEqual(standsLine({ box: box({ staysOn: true }), free: false }), { text: "On day and night" });
  assert.deepEqual(standsLine({ box: box(), free: false }), { text: "On while something runs" });
  assert.equal(standsLine({ box: box({ stands: "asleep" }), link: "offline", error: "x", free: false }).text, "Asleep. It wakes as you write", "its line is down on purpose");
  assert.equal(standsLine({ box: box(), free: true }).text, "On Instabox’s free plan, which can’t stay on");
  assert.equal(standsLine({ box: box({ stands: "gone" }), free: false }).tone, undefined);
});

test("A paid computer that still pauses has a row with the price a month beside the press that keeps it on, and the free plan, which can't, has none", () => {
  assert.deepEqual(napsRow(box(), cloud("pro")), { title: "main sleeps when nothing runs", note: "Kept on: about $25 a month, on Instabox’s bill." });
  assert.equal(napsRow(box({ staysOn: true }), cloud("pro")), undefined);
  assert.equal(napsRow(box(), cloud("free")), undefined);
  assert.equal(napsRow(box({ stands: "gone" }), cloud("pro")), undefined);
  assert.equal(napsRow(undefined, cloud("pro")), undefined);
  assert.match(ui("bots/BotPlaces.tsx"), /<small>\{naps\.note\}<\/small>\s*<\/span>\s*<button [^\n]*"instabox\.staysOn", \{ id: box\.id, on: true \}/);
});

test("Sign-ins and keys says only whether something a bot there needs is missing: a tool that is out and that none thinks with has no word and no colour", () => {
  const facts = { tools: [{ id: "claude", label: "Claude Code", installed: true, signedIn: true }, { id: "codex", label: "Codex", installed: true, signedIn: false }], models: [{ id: "api-fw", kind: "endpoint", label: "Fireworks", models: [], why: "refused" }] } as unknown as Pick<ServerFacts, "tools" | "models">;
  const nova = { name: "Nova", agent: "@claude:sonnet" };
  assert.deepEqual(needsLine("main", [nova], facts), { text: "All your bots need is there" });
  assert.deepEqual(needsLine("main", [nova, { name: "Keel", agent: "@codex:gpt" }], facts), { text: "Keel needs a sign-in to Codex", tone: "warn" });
  assert.deepEqual(needsLine("main", [{ name: "Keel", agent: "@codex:gpt" }], { ...facts, tools: facts.tools.map((t) => ({ ...t, key: true as const })) }), { text: "All your bots need is there" }, "a key of its own does as well");
  assert.deepEqual(needsLine("main", [{ name: "Tide", agent: "@opencode.api-fw:llama" }], facts), { text: "Tide needs the Fireworks key", tone: "warn" });
  assert.deepEqual(needsLine("main", [{ name: "Tide" }], facts), { text: "All your bots need is there" }, "one made there, of which this Mac doesn't know what it thinks with");
  assert.deepEqual(needsLine("main", [], facts), { text: "For the bots that come to live there" });
  assert.equal(needsLine("main", [nova], facts, [{ name: "Social", tool: "Codex" }]).text, "Social waits for a sign-in to Codex");
  assert.equal(needsLine("main", [nova], undefined).tone, undefined);
  assert.deepEqual(needOf("@claude:opus"), { tool: "claude" });
  assert.deepEqual(needOf("@opencode.api-fw:llama"), { model: "api-fw" });
  assert.equal(needOf("@antigravity:x"), undefined);
  assert.deepEqual([...toolsNeeded([nova, { agent: "@opencode.api-fw:llama" }, {}])], ["claude"]);
  assert.match(ui("bots/ServerTools.tsx"), /tone && needed\.has\(t\.id\) \? \{ tone \} : \{\}/);
});

test("A bot made while there is a home is made there without a question, and while something is missing there it is made here as ever", () => {
  assert.equal(homeOf(on())?.serverId, "s1");
  for (const lacks of ["told", "plan", "off"] as const) assert.equal(homeOf(on({ lacks })), undefined, lacks);
  assert.equal(isHome(on({ lacks: "told" }), "s1"), true);
  assert.equal(isHome(on(), "s2"), false);
  assert.equal(isHome(undefined, undefined), false);
  assert.match(ui("bots/NewBot.tsx"), /x\.id === \(homeOf\(s\.alwaysOn\)\?\.serverId \?\? s\.settings\.newBotsOn\)/);
  assert.equal(hereLine(0, on(), MAC), "No bots live here. New ones go to main.");
  assert.equal(hereLine(0, on({ lacks: "off" }), MAC), "No bots live here.");
  assert.equal(hereLine(2, on(), MAC), "They stop when this Mac is off.");
});

test("Another computer can be made their home where there are two, but not one on Instabox's free plan", () => {
  assert.equal(couldBeHome(on(), { id: "s2" }, [1, 2], undefined), true);
  assert.equal(couldBeHome(on(), { id: "s1" }, [1, 2], undefined), false);
  assert.equal(couldBeHome(on(), { id: "s2" }, [1], undefined), false);
  assert.equal(couldBeHome(on(), { id: "s2" }, [1, 2], cloud("free", box({ serverId: "s2" }))), false);
  assert.equal(couldBeHome(on(), { id: "s2" }, [1, 2], cloud("pro", box({ serverId: "s2" }))), true);
});

test("Where a computer is added it is said that bots go to live there with their chats and keys, only to someone with bots and no such home yet, and the calls carry a yes only as it was said and left on", () => {
  assert.equal(saysGo(on({ lacks: "none", home: undefined }), 2), true);
  assert.equal(saysGo(undefined, 0), false);
  assert.equal(saysGo(on(), 2), false);
  for (const how of ["always", "sleeps", "free"] as const) {
    assert.match(goThere(how, false).note, /with their chats and the keys they use, which are kept there\./);
    assert.match(goThere(how, true).note, /with their chats, their customers on Telegram and the keys they use, which are kept there\./, "what a yes covers is said whole");
  }
  assert.doesNotMatch(goThere("sleeps", false).note + goThere("free", true).note, /day and night/, "never promised of one that pauses");
  const add = ui("bots/BotPlaces.tsx");
  assert.match(add, /const goes = says && told === true;/);
  assert.match(add, /\.\.\.\(goes \? \{ told: true as const \} : \{\}\)/);
  assert.match(add, /sent\.current = goes;/);
  assert.match(add, /: sent\.current \? `Your bots go to live there now/, "once it is their home nothing is said of it any more, so the last word goes by what went with the call");
  assert.match(ui("settings/AddEnvironment.tsx"), /told=\{!target && told\}/, "set up at once from a computer's page, nothing was said, so nothing is claimed");
  const dialog = ui("settings/Instabox.tsx");
  assert.match(dialog, /const yes = says && told \? \{ told: true as const \} : \{\};/);
  assert.match(dialog, /if \(mode === "yours" \|\| mode === "new"\) saidFor\.current = true;/);
});

test("A bot on the computer that keeps them on says in its row what it does and not where it is, and one on any other server says where", () => {
  assert.deepEqual(frozenLine(lives("gone"), "idle", true, false, "Looks after my posts"), { text: "Looks after my posts" });
  assert.deepEqual(frozenLine(lives("gone"), "working", true, false, "Always on"), { text: "Working" });
  assert.deepEqual(frozenLine(lives("gone"), "needs", true, false, "Always on"), { text: "Asks you", asks: true });
  assert.deepEqual(frozenLine(lives("gone"), "idle", false, false, "Always on"), { text: "main can't be reached" }, "that it can't be reached is always said");
  assert.deepEqual(frozenLine(lives("gone"), "idle", true), { text: "On main" });
  assert.match(ui("bots/ServerChip.tsx"), /isHome\(s\.alwaysOn, id\)/);
  assert.match(ui("bots/ServerChip.tsx"), /const says = naps \? `Lives on \$\{name\}` : `Always on, on \$\{name\}`;/);
});

test("Switched off in a server's page it is asked of the window, by the bot's id alone, and a bot's own window asks the app's for the pop-up that makes a computer", () => {
  assert.deepEqual(readToWindow({ liner: "off", bot: "bot_1", method: "servers.forget" }), { liner: "off", bot: "bot_1" });
  assert.equal(readToWindow({ liner: "off", bot: "../x" }), undefined);
  assert.match(ui("bots/ServerPage.tsx"), /\(m\.liner === "off" \|\| m\.liner === "on"\) && on\.current\.bot\?\.id === m\.bot\) void \(m\.liner === "on" \? rpcMac\("alwaysOn\.on", \{ botId: m\.bot \}\) : rpcMac\("alwaysOn\.off", \{ botId: m\.bot \}\)\)/, "only the bot this page is of");
  assert.deepEqual(readToWindow({ liner: "on", bot: "bot_1", serverId: "s9" }), { liner: "on", bot: "bot_1" }, "and on again before it left is asked the same way");
  assert.equal(readToWindow({ liner: "on", bot: "../x" }), undefined);
  assert.equal(askMain("lc:bot-places", { add: "instabox" }, undefined), "places-instabox");
  assert.equal(askMain("lc:bot-places", { add: true }, undefined), "places-add");
  assert.match(ui("App.tsx"), /name === "places-instabox" \? "instabox" : name === "places-add"/);
});

test("What scrolls in a bot's profile goes under its two buttons on a ground of their own", () => {
  assert.match(ui("bots/BotPage.tsx"), /className="lc-pf-bar" data-under=\{under \|\| undefined\}/);
  const css = ui("bots/bot-page.css");
  assert.match(css, /\.lc-pf-bar \{[^}]*z-index: 1;[^}]*pointer-events: none;/);
  assert.match(css, /\.lc-pf-bar\[data-under\] \{\s*background: var\(--lc-paper\);/);
});

test("A chat handed to a server's page is its bot's own: another bot opened there gets a box of its own, and no draft goes along", () => {
  assert.match(ui("App.tsx"), /before=\{shownBot && shownChat && <BotChat key=\{shownBot\.id\} bot=\{shownBot\}/);
  // Wherever a bot's chat is made to be drawn, and not only there: one without a key keeps its box, and the words in it, for the next bot.
  for (const f of ["App.tsx", "bots/BotWindow.tsx", "bots/ServerFrame.tsx"]) for (const [made] of ui(f).matchAll(/<BotChat [^>]*/g)) assert.match(made, /^<BotChat key=\{(shownBot|bot)\.id\} bot=\{\1\}/, `${f}: ${made}`);
});

test("What is being typed in a server's page is kept with every letter, so a bot that comes back has it all, with its caret after it and its chat at the end", () => {
  assert.match(ui("Composer.tsx"), /if \(herePlace\) \{\s*if \(opened\.current\) pendingDraft\.current = null;\s*opened\.current = false;\s*return flushDraft\(\);\s*\}\s*const t = setTimeout\(flushDraft, 300\);/, "and never the older words it opened with");
  assert.match(ui("Composer.tsx"), /if \(el\.value && el\.selectionStart === 0 && el\.selectionEnd === 0\) el\.setSelectionRange\(el\.value\.length, el\.value\.length\);/);
  assert.match(ui("bots/ServerPage.tsx"), /return \(\) => \(\(kept\.current = null\), pageGoes\(on\.current\.shows\), leaveFrame\(f\)\);/);
  const chat = ui("bots/BotChat.tsx");
  assert.match(chat, /useLayoutEffect\(\(\) => void \(back\.current = takesItsPlace\(bot\.id\)\), \[\]\);\s*useLayoutEffect\(\(\) => \(back\.current && loaded && root\.current \? atItsEnd\(root\.current\) : undefined\), \[loaded\]\);\s*useEffect\(\(\) => \(back\.current \? queueMicrotask\(\(\) => rereadDraft\(chat\.id\)\)/);
});

test("A chat takes the place of a page only in the moment that page goes, and only for its own bot", async () => {
  pageGoes("social");
  assert.deepEqual([takesItsPlace("social"), takesItsPlace("nova")], [true, false]);
  await Promise.resolve();
  assert.equal(takesItsPlace("social"), false, "opened later it is opened like any other");
});

test("A bot made for this Mac by hand stays here while the others go to live elsewhere, and one that only couldn't be made there goes along later", () => {
  const made = ui("bots/NewBot.tsx");
  assert.match(made, /const stay = \(b: \{ id: string \}\) => \(stays && goes && !home \? rpcMac\("alwaysOn\.off", \{ botId: b\.id \}\)/);
  assert.match(made, /onChange=\{\(\) => \(setHome\(p\.id\), setStays\(!p\.id\)\)\}/, "only a press says so, never what the form began on");
  assert.match(made, /"bots\.create", \{[^\n]*\}\)\)\.then\(async \(b\) => \(await stay\(b\), b\)\)/);
});

test("The page that wakes your main bot lets you pick where it lives, and starts on the computer your bots live on already", () => {
  const servers = [{ id: "harbor" }, { id: "dock" }];
  const a = (o: Partial<AlwaysOn>): AlwaysOn => ({ bots: [], held: [], home: { serverId: "harbor", name: "harbor", staysOn: true }, ...o });
  assert.equal(wakesOn(a({}), servers, "dock"), "harbor", "it goes there by itself, so the page doesn't say this computer");
  assert.equal(wakesOn(a({ lacks: "told" }), servers, undefined), "", "nobody was told of it: this computer, until the person picks it");
  assert.equal(wakesOn(a({ lacks: "off" }), servers, "dock"), "dock", "the one picked for new bots");
  assert.equal(wakesOn(a({}), [], "dock"), "", "none that is in the list no more");
  assert.equal(wakesOn(undefined, [], undefined), "");
  const page = ui("bots/MainSetup.tsx");
  assert.match(page, /<HomePick home=\{home\} onPick=\{\(id\) => set\(\{ \.\.\.mine, home: id \}\)\} \/>/);
  // Made here it goes by the same way as any bot, asked about where that wasn't said yet or something is missing there; here by hand, it stays.
  assert.match(page, /byHand === "" && always\?\.home && takeAlwaysOn\(await rpcMac\("alwaysOn\.off", \{ botId: b\.id \}\)\)/);
  assert.match(page, /if \(!homeOf\(getState\(\)\.alwaysOn\) \|\| \(await rpcMac\("alwaysOn\.plan", \{ botId: b\.id \}\)\)\.stay\.length\) askKeepOn\(b\);/);
  assert.match(ui("App.tsx"), /<Boundary label="Always on" quiet place="float">\s*<Suspense fallback=\{null\}>\s*<KeepHost \/>/, "the pop-up outlives the page, which goes as the bot is made");
});

test("All my bots are all but those the person switched off, in who is shown, what is said of them and who goes", () => {
  const bots = [{ id: "social" }, { id: "nova", staysHere: true as const }, { id: "tide" }, { id: "gone", lives: lives("gone") }, { id: "old", retired: 1 }];
  assert.deepEqual(allBut(bots, "social"), ["social", "tide"]);
  assert.deepEqual(allBut(bots, "nova"), ["social", "nova", "tide"], "but for the one whose switch was pressed");
  const plan = (id: string, o: Partial<AlwaysOnPlan> = {}): AlwaysOnPlan => ({ home: { serverId: "s1", name: "main" }, go: [named(id)], stay: [], gives: [], ...o });
  const all = joinPlans([plan("social", { gives: ["Fireworks"], leaves: ["Linear"] }), plan("tide", { go: [], stay: [{ ...named("tide"), wait: "lose", why: "It uses Gmail." }], gives: ["Fireworks", "DeepSeek"], leaves: ["Linear", "Sentry"] })]);
  assert.deepEqual([all.home?.name, all.go.map((b) => b.id), all.stay.map((b) => b.id), all.gives, all.leaves], ["main", ["social"], ["tide"], ["Fireworks", "DeepSeek"], ["Linear", "Sentry"]]);
  assert.deepEqual(joinPlans([]), { go: [], stay: [], gives: [] });
  const ask = keepAsk("social", plan("social"), all);
  assert.deepEqual(ask.kind === "go" && ask.all?.map((b) => b.id), ["social", "tide"]);
  assert.match(ui("bots/KeepOn.tsx"), /ids\.length < mine \? Promise\.all\(ids\.map\(\(botId\) => rpcMac\("alwaysOn\.plan", \{ botId \}\)\)\)\.then\(joinPlans\) : rpcMac\("alwaysOn\.plan", \{\}\)/);
  assert.doesNotMatch(ui("bots/KeepOn.tsx") + ui("bots/keep-there.ts"), /"alwaysOn\.on", \{ serverId/, "never a yes for all in one, which would switch those on again");
});

test("That bots go to live on a server stands over its hosts, so the press that says yes to it never comes before it was in sight", () => {
  const add = ui("bots/BotPlaces.tsx");
  const [tick, hosts, hint] = ["{says && onTold && <GoThere", '<div className="lc-env-hosts"', '<p className="lc-env-hint">'].map((x) => add.indexOf(x));
  assert.ok(tick > 0 && tick < hosts && hosts < hint);
  assert.equal(add.split("<GoThere").length, 2);
});

test("The older copy of a chat says from its first frame that what is new is being fetched, in the live chat's last line's place, and stays with its box and what was sent for as long as that computer doesn't answer", () => {
  const opening = ui("bots/Opening.tsx");
  assert.match(opening, /if \(!o\.away\)\s*return \(\s*<p className="lc-tm-line" role="status">\s*<span className="l-shimmer">\{`Getting what’s new from \$\{o\.name\}…`\}<\/span>/, "in a line as high as the one it gives way to");
  assert.match(opening, /What you write is sent once \$\{o\.name\} answers\./);
  const page = ui("bots/ServerPage.tsx");
  assert.match(page, /: how\.working && !how\.line \? \{\} : \{ away: \{ title: how\.title, line: how\.line, sends: connected \} \}/, "with this Mac's engine down nothing is promised of what is written");
  assert.match(page, /\{\(what === "gone" \|\| \(waits && !stands\)\) && \(/);
  assert.equal(heldWords({}, { answers: "main" }), "Sent once main answers");
  assert.equal(heldWords({}, {}), "On its way");
  assert.doesNotMatch(ui("bots/BotChat.tsx"), /OPENS_LATE_MS/, "one line says it, and none that comes and goes over the box");
});

test("A server's page draws the bot it is told of before the window goes on, and has the keyboard from then, so the first letter is in the right box", () => {
  assert.match(ui("bots/server-frames.ts"), /export const sayTo = [^\n]*dispatchEvent\(new CustomEvent\(TO_PAGE, \{ detail: m \}\)\);/, "no message, which comes a moment later");
  const frame = ui("bots/ServerFrame.tsx");
  assert.match(frame, /window\.addEventListener\(TO_PAGE, hear\);/);
  assert.match(frame, /flushSync\(\(\) => \{\s*setSidebar\(m\.sidebar\);\s*setShow\(/);
  assert.match(frame, /if \(!ready \|\| !loaded\) return;[\s\S]{0,700}\}, \[ready, loaded, show\?\.bot\]\);/, "and the next chats are read after the one that shows as well");
  assert.match(ui("bots/ServerPage.tsx"), /if \(up && \(!a \|\| a === document\.body \|\| a === kept\.current\?\.el \|\| a\.closest\("\.lc-side"\)\)\)/, "never out of the box of the copy that stands there");
  assert.match(ui("bots/tell.ts"), /closest\("\.lc-srvp\[data-on\]"\)/);
});

test("With This Mac picked in Settings, who still lives elsewhere is said by name with the press that brings them back", () => {
  assert.equal(stillThere([]), undefined);
  assert.deepEqual(stillThere([{ name: "Nova", on: "harbor" }]), { title: "Nova still lives on harbor", note: "It goes on there until you bring it back.", act: "Bring it back" });
  assert.equal(stillThere([{ name: "Nova", on: "harbor" }, { name: "Social", on: "harbor" }])?.title, "Nova and Social still live on harbor");
  assert.equal(stillThere(["a", "b", "c", "d"].map((name) => ({ name, on: "harbor" })))?.title, "4 bots still live on harbor");
  assert.match(ui("settings/Computers.tsx"), /const still = lives \? undefined : stillThere\(there\);/);
  assert.match(ui("settings/Computers.tsx"), /: still \? `New ones are made here, and stop when \$\{os\.here\} is off\.` : `They stop/, "it isn't said that those elsewhere stop");
});

test("Switched off by mistake while it is there still, the same switch takes it back, and not once it is on its way", () => {
  const social = { id: "social", lives: lives("gone") };
  assert.equal(switchNow(social, at("social", { is: "moving", wait: "quiet", why: "It comes back soon." }), { here: MAC }).undo, true);
  assert.equal(switchNow({ id: "social" }, at("social", { is: "moving", wait: "quiet", why: "It comes back soon." }), { at: "main", here: MAC }).undo, true, "in its page there too");
  assert.equal(switchNow(social, at("social", { is: "moving", why: "It is coming back." }), { here: MAC }).undo, undefined);
  const card = ui("bots/Places.tsx");
  assert.match(card, /disabled=\{Boolean\(bot\.retired\) \|\| \(!now\.on && !now\.undo && there\)\}/);
  assert.match(card, /if \(!now\.on && !now\.undo\) return setAsking\(true\);/);
  assert.match(card, /tell\(\{ liner: on \? "on" : "off", bot: bot\.id \}\)/);
});

test("The switch in Settings › Bots is there only with a computer and bots, off until the person said yes, and its press is that yes", () => {
  const place = ui("settings/Bots.tsx");
  assert.match(place, /\{!there && servers\.length > 0 && bots > 0 && \(/);
  assert.match(place, /const goes = useEngine\(\(s\) => s\.settings\.alwaysOn\?\.auto !== false\) && !asks;/);
  assert.match(place, /on && asks && always\?\.home \? keepThere\(always\.home\.serverId\) : rpcMac\("alwaysOn\.set", \{ auto: on \}\)/);
});

test("Nothing is called day and night that isn't: not one that can't be reached, and a computer that sleeps is said to need this Mac for routines", () => {
  const social = { id: "social", lives: lives("gone") };
  assert.equal(switchNow(social, on(), { here: MAC, away: true }).line, "Lives on main, which can’t be reached now.");
  assert.equal(switchNow(social, on(), { here: MAC, away: true, naps: true }).line, "Lives on main, which can’t be reached now.");
  assert.match(ui("bots/KeepOn.tsx"), /its routines need \{os\.here\} awake to wake it/);
  for (const bots of [[named("social")], [named("social"), named("nova")]]) assert.match(cardWords({ kind: "went", name: "main", bots }, { here: MAC, naps: true, kept: true }).line, /routines this Mac has to be awake/);
  // Asked for as one that never sleeps, a new one starts on staying on, with the price that has in the foot.
  assert.match(ui("App.tsx"), /<InstaboxDialog stays /);
  assert.match(ui("settings/Instabox.tsx"), /\(stays \? withStays\(firstForm\(a\), true, a\) : firstForm\(a\)\)/);
});

test("While a stopped move waits for the person the box stays and says what becomes of what is written, and Keep it here isn't offered where the engine refuses it", () => {
  assert.equal(heldWords({}, { settles: true, to: "main" }), "Sent once this is settled");
  assert.match(ui("bots/Moving.tsx"), /if \(stuck\) return l && !opening \? \{ to: "", line: "What you write waits until this is settled\.", holds: true, settles: true \} : undefined;/);
  const card = ui("bots/MoveCard.tsx");
  assert.match(card, /const keepable = !\(m\.at === "live" && m\.dir === "to"\);/);
  assert.match(card, /\{keepable && \(\s*<button [^\n]*act\("servers\.keepHere"\)/);
});

test("A reply that can't go along with a message for a bot on its way says so over the box, and is let go of only as that message goes", () => {
  assert.equal(aloneWords("Social", true), "A reply can’t go along while Social moves. This goes as a message of its own.");
  assert.doesNotMatch(aloneWords("Social", false), /moves/);
  const chat = ui("bots/BotChat.tsx");
  assert.match(chat, /alone=\{moving\?\.holds \|\| opening \? aloneWords\(bot\.name, Boolean\(moving\)\) : undefined\}/);
  assert.match(chat, /holdFor\(bot, m, send\)\.then\(\(\) => \(replying\.set\(undefined\), stick\(\)\)\)/);
});

test("In the copy's own settings the switch reads as it does there, what can't be changed is shut, and a bot's own window never shows one whose server it hasn't heard of yet", () => {
  assert.match(ui("bots/Places.tsx"), /const as = opening \? asThere\(bot\) : bot;/);
  assert.match(ui("bots/BotChat.tsx"), /<BotSettings bot=\{bot\}/, "its record as it is, which shuts them");
  assert.match(ui("bots/BotChat.tsx"), /<BotPage bot=\{opening && !opening\.away \? asThere\(bot\) : bot\}/);
  for (const f of ["App.tsx", "bots/BotWindow.tsx"]) assert.match(ui(f), /<Opening\.Provider value=\{!listed && (shownBot|bot)\.lives\?\.state === "gone" \?/, f);
});

test("Where bots live keeps the keyboard inside as its pages turn, and the way to your bots' apps stays while they all live on another computer", () => {
  assert.match(ui("bots/BotPlaces.tsx"), /\(at \?\? d\.querySelector<HTMLElement>\("\.lc-pl-add button"\)\)\?\.focus\(\{ preventScroll: true \}\);\s*\}, \[mode\.kind\]\);/);
  assert.match(ui("bots/apps/AppsPill.tsx"), /if \(!botsFor\(bots\)\.length\) return away\.length \? <AppsAway bots=\{away\} \/> : null;/);
});

test("The two rows of a bot's Computer card line up: one height, one line under the name, and the ··· last in both", () => {
  const card = ui("bots/Places.tsx").split("export function ComputerCard")[1]!;
  assert.ok(card.indexOf("<NamedSwitch") < card.indexOf("<Pop "), "the ··· stands before the switch, out of line with the row under it");
  assert.match(card, /data-short=\{now\.short\}/);
  const row = ui("bots/desk/DeskRow.tsx");
  assert.ok(row.indexOf("<Small ") < row.indexOf("<Pop "));
  const height = (css: string, rule: string) => css.split(`${rule} {`)[1]?.match(/min-height: (\d+)px/)?.[1];
  const always = ui("bots/always.css");
  const on = height(always, ".lc-pf-row.lc-pf-on[data-two]");
  assert.ok(on, "a rule of fewer classes loses to the plain two-line row's");
  assert.equal(height(ui("bots/desk/desk.css"), ".lc-pf-row.lc-dk-row"), on);
  assert.match(always, /\.lc-pf-on \.lc-pf-s:not\(\[data-short\]\) \{[^}]*white-space: normal/, "only a line that says what is wrong may run on");
  // A long server's name is cut, with the whole of it in the tip.
  assert.equal(switchNow({ id: "social", lives: lives("gone") }, undefined, { here: MAC, away: true }).short, undefined);
  assert.equal(switchNow({ id: "social", lives: lives("gone") }, undefined, { here: MAC }).short, true);
});
