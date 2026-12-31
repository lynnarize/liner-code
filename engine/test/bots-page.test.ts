/*
  What a bot's page and the first-bot page say (ui/src/app/bots/page-words.ts, first-run.ts, words.ts): which sessions share a
  card, what each button of an ask does in its own words, how a question reads once answered, what the Bots list shows before
  there is a bot, and that the page only offers what a bot can run on. Run with `node --test engine/test/bots-page.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Bot, BotTask, Item, ProviderInfo, Settings, Thread } from "../../contracts/src/index.ts";
import { helloSpent, neverSpoke } from "../../contracts/src/index.ts";
import { asleepWords, firstModel, firstRunRow, firstTool, limitWords, wakeTools, wakeWords } from "../../ui/src/app/bots/first-run.ts";
import { answerFailed, answersFrom, answersOf, askButtons, firstAnswers, firstPage, foldersAfter, foldersWith, goneNote, leavePage, letterOf, madeNames, modelsLine, pageAfter, partialOf, pickedOf, pressOn, profileTasks, questionRows, SKIP_PAGE, SKIPPED, whoLine, workGroups, workHead, workLine, writeOn } from "../../ui/src/app/bots/page-words.ts";
import { madeNow, modelRows, putAgain } from "../../ui/src/app/bots/make-bots.ts";
import { botLine, botState } from "../../ui/src/app/bots/words.ts";
import { dropSecond } from "../../ui/src/app/ask-text.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const models = [
  { id: "claude-opus-5-5", label: "Opus 5.5", description: "", isDefault: true, efforts: [{ id: "medium", label: "Medium" }, { id: "high", label: "High" }] },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5", description: "", efforts: [{ id: "medium", label: "Medium" }, { id: "high", label: "High" }] },
];
const tool = (more: Partial<ProviderInfo> = {}): ProviderInfo => ({ id: "claude", label: "Claude Code", available: true, adapter: true, login: "claude auth login", install: "npm i", models, supports: { approvals: true, resume: true, effort: true, plan: true }, ...more });
const all = [tool()];
const OPUS = { agent: "@claude:claude-opus-5-5" };
const SONNET = { agent: "@claude:claude-sonnet-5-5" };
const bot = (more: Partial<Bot> = {}): Bot => ({ id: "b1", name: "Pilot", face: { shape: "squircle", tint: "navy" }, job: "Leads big jobs", version: 1, agent: SONNET.agent, limit: "shows", projectId: "pb", threadId: "tb", createdAt: 1, updatedAt: 1, ...more });
const task = (more: Partial<BotTask> = {}): BotTask => ({ id: "k1", botId: "b1", key: "k", title: "Add a week view", brief: "", projectId: "p1", state: "working", createdAt: 1, ...more });
const work = (id: string, turn: number, projectId = "p1") => ({ kind: "work", id, turn, at: 1, taskId: id, title: id, projectId }) as Item;
const text = (id: string, turn: number) => ({ kind: "text", id, turn, at: 1, text: "Hi" }) as Item;
const question = (more: object = {}) => ({ kind: "question", id: "q", turn: 1, at: 1, state: "asking", questions: [{ question: "Add it?", options: [{ label: "Sure" }, { label: "Not now" }] }], ...more }) as Extract<Item, { kind: "question" }>;
const settings = (more: Partial<Settings> = {}) => ({ botDefaults: {}, ...more }) as Settings;

test("Sessions a bot started together share one card, and words between them, another project or another turn start a new one", () => {
  const hidden = (it: Item) => it.kind === "tool";
  const groups = workGroups([work("a", 1), { kind: "tool", id: "t", turn: 1 } as Item, work("b", 1), text("x", 1), work("c", 1), work("d", 1, "p2"), work("e", 2, "p2")], hidden);
  assert.deepEqual([...groups].map(([id, l]) => [id, l.map((w) => w.id)]), [["a", ["a", "b"]], ["c", ["c"]], ["d", ["d"]], ["e", ["e"]]]);
});

test("A work card's head counts only what has started, and says Starting while a row waits for your yes", () => {
  const line = task({ state: "line" });
  const asks = task({ state: "line", ask: { why: "stronger", want: OPUS, usual: SONNET } });
  assert.equal(workHead([task()]), "Started a session");
  assert.equal(workHead([task(), task({ state: "done" })]), "Started 2 sessions");
  assert.equal(workHead([task(), line]), "Started 1 of 2 sessions");
  assert.equal(workHead([line]), "Waits its turn");
  assert.equal(workHead([task(), asks]), "Starting");
  assert.deepEqual(workLine(asks, undefined), { text: "Waits for your OK: wants a stronger model", tone: "warn" });
  assert.equal(workLine(task(), { status: "running" } as Thread), undefined, "a session that is going needs no line");
  assert.deepEqual(workLine(task(), { status: "waiting" } as Thread), { text: "Asks you", tone: "warn" });
});

test("The buttons of a stronger-model ask name the very model they allow, and Always goes when Settings asks every time", () => {
  const ask = { why: "stronger" as const, want: { ...OPUS, effort: "high" }, usual: SONNET };
  const o = { name: "Pilot", settings: settings(), providers: all };
  const b = askButtons(ask, ask.want, o);
  assert.equal(b.yes, "Use Opus 5.5 High");
  assert.equal(b.no, "Use my usual");
  assert.equal(b.always?.label, "Always for Pilot");
  assert.match(b.always!.note, /uses Opus 5\.5 High for tricky jobs without asking/);
  assert.equal(askButtons(ask, ask.want, { ...o, settings: settings({ botDefaults: { asks: "every" } }) }).always, undefined);
  assert.deepEqual(askButtons(ask, SONNET, o), { yes: "Use Sonnet 5.5" }, "its usual model picked by hand is one button, with nothing to allow for always");
  assert.deepEqual(askButtons({ ...ask, why: "every", want: SONNET }, SONNET, o), { yes: "Start with Sonnet 5.5" });
  // The press sends the model the button named, not what the bot asked for.
  assert.match(ui("bots/BotCards.tsx"), /onClick=\{\(\) => answer\(\{ pick: want \}\)\}>\s*\{b\.yes\}/);
});

test("The one question before a new bot's first session offers its usual model first, yours and a stronger one said as such, and a pick of your own", () => {
  const ask = { why: "first" as const, want: SONNET, usual: SONNET };
  const same = firstAnswers(bot(), ask, settings({ start: "@claude:claude-sonnet-5-5" }), all);
  assert.deepEqual(same.map((a) => a.label), ["Same as yours: Sonnet 5.5", "Opus 5.5: stronger", "Let me pick"]);
  assert.deepEqual(same.map((a) => Boolean(a.best)), [true, false, false]);
  const other = firstAnswers(bot(), ask, settings({ start: "@claude:claude-opus-5-5" }), all);
  assert.deepEqual(other.map((a) => a.label), ["The one I think with: Sonnet 5.5", "Same as yours: Opus 5.5, stronger", "Let me pick"], "the same model isn't offered twice");
});

test("An answered question keeps only what you picked with its letter, and words of your own stay your message", () => {
  assert.equal(letterOf(3), "D");
  assert.deepEqual(questionRows(question())[0].options, [{ label: "Sure", letter: "A" }, { label: "Not now", letter: "B" }]);
  const picked = question({ state: "answered", answers: { "Add it?": "Not now" } });
  assert.deepEqual(questionRows(picked)[0], { question: "Add it?", options: [{ label: "Not now", letter: "B" }] });
  assert.equal(answersOf(picked), "Add it?\nNot now");
  const own = question({ state: "answered", answers: { "Add it?": "Only on phones" } });
  assert.deepEqual(questionRows(own)[0], { question: "Add it?", options: [], said: "Only on phones" });
  assert.equal(answersOf(question({ state: "skipped" })), undefined);
});

const none = { on: [], own: "" };
const parts = { question: "Which parts?", multiSelect: true, options: [{ label: "Prices, shipping" }, { label: "Hours" }, { label: "Something else" }] };
const tone = { question: "How should I sound?", options: [{ label: "Short" }, { label: "Formal" }] };

test("On a page that takes one answer the last thing you did is the answer; one that takes several has rows that turn on and off, and your words beside them", () => {
  assert.deepEqual(pressOn(tone, { on: [], own: "Like me" }, "Short"), { on: ["Short"], own: "" });
  assert.deepEqual(pressOn(tone, { on: ["Short"], own: "" }, "Short"), { on: ["Short"], own: "" }, "a second press takes the one answer away");
  assert.deepEqual(writeOn(tone, { on: ["Short"], own: "" }, "Like me"), { on: [], own: "Like me" });
  assert.deepEqual(writeOn(tone, { on: ["Short"], own: "" }, " "), { on: ["Short"], own: " " }, "a space undoes what you picked");
  const both = pressOn(parts, pressOn(parts, none, "Hours"), "Prices, shipping");
  assert.deepEqual(both.on, ["Hours", "Prices, shipping"]);
  assert.deepEqual(pressOn(parts, both, "Hours").on, ["Prices, shipping"]);
  assert.deepEqual(writeOn(parts, both, "Refunds"), { on: both.on, own: "Refunds" });
  // A press after a page was gone past answers it after all.
  assert.deepEqual(pressOn(tone, SKIP_PAGE, "Formal"), { on: ["Formal"], own: "" });
});

test("What was picked on a card comes back as it was, several answers with a comma or your own words in them too, on the first page with nothing said", () => {
  const picks = [{ on: ["Something else", "Prices, shipping"], own: "Refunds, too" }, none];
  const partial = partialOf([parts, tone], picks);
  assert.deepEqual(partial, { "Which parts?": "Prices, shipping, Something else, Refunds, too" }, "a page you haven't been to is kept as one you went past");
  const back = pickedOf(parts, partial["Which parts?"]);
  assert.deepEqual([[...back.on].sort(), back.own], [["Prices, shipping", "Something else"], "Refunds, too"]);
  assert.equal(firstPage({ questions: [parts, tone], partial }), 1);
  assert.equal(firstPage({ questions: [parts, tone] }), 0);
  // One you went past isn't asked again, and one more is only the last page.
  const past = partialOf([parts, tone], [leavePage(none), none]);
  assert.deepEqual(past, { "Which parts?": SKIPPED });
  assert.equal(firstPage({ questions: [parts, tone], partial: past }), 1);
  assert.deepEqual(pickedOf(parts, SKIPPED), SKIP_PAGE);
  assert.equal(firstPage({ questions: [parts, tone], partial: { ...past, "How should I sound?": "Short" } }), 1);
  assert.deepEqual(leavePage({ on: ["Hours"], own: "" }), { on: ["Hours"], own: "" });
});

test("A card of several questions goes back whole, a page you went past said as skipped, and with nothing on any page the card is skipped", () => {
  assert.deepEqual(answersFrom([parts, tone], [{ on: ["Hours"], own: " Refunds " }, SKIP_PAGE]), { "Which parts?": "Hours, Refunds", "How should I sound?": SKIPPED });
  assert.equal(answersFrom([parts, tone], [SKIP_PAGE, none]), undefined);
  assert.deepEqual(answersFrom([tone], [{ on: [], own: "Like me" }]), { "How should I sound?": "Like me" });
  // The bot reads question and answer, and its card shows them, so nothing stands under it as your message.
  const it = question({ state: "answered", questions: [parts, tone], answers: { "Which parts?": "Hours, Refunds", "How should I sound?": SKIPPED } });
  assert.equal(answersOf(it), "Which parts?\nHours, Refunds\n\nHow should I sound?\n(Skipped)");
  const [a, b] = questionRows(it);
  assert.deepEqual(a, { question: "Which parts?", options: [{ label: "Hours", letter: "B" }], own: { label: "Refunds", letter: "D" } }, "your own words lose their letter");
  assert.deepEqual(b, { question: "How should I sound?", options: [{ label: "Short", letter: "A" }, { label: "Formal", letter: "B" }], none: true }, "a page gone past doesn't show what it asked");
});

test("A skipped question keeps every answer to read, and one of several answers keeps those you picked", () => {
  const all = [{ label: "Sure", letter: "A" }, { label: "Not now", letter: "B" }];
  assert.deepEqual(questionRows(question({ state: "skipped" }))[0], { question: "Add it?", options: all, none: true });
  assert.deepEqual(questionRows(question({ state: "expired" }))[0], { question: "Add it?", options: all, none: true });
  assert.deepEqual(questionRows(question({ state: "answered", questions: [parts], answers: { "Which parts?": "Prices, shipping, Hours" } }))[0].options, [{ label: "Prices, shipping", letter: "A" }, { label: "Hours", letter: "B" }]);
  // Words alone, from the box or its row, stay your message, for one of several answers too.
  assert.equal(questionRows(question({ state: "answered", questions: [parts], answers: { "Which parts?": "Whatever you like" } }))[0].said, "Whatever you like");
});

test("A bot whose work waits for your yes says so in its row, as a question does", () => {
  const asks = task({ state: "line", ask: { why: "stronger", want: OPUS, usual: SONNET } });
  assert.equal(botState(bot(), undefined, [asks]), "awake");
  assert.deepEqual(botLine(bot(), undefined, [asks]), { text: "A stronger model?", asks: true });
  assert.deepEqual(botLine(bot(), undefined, [task({ state: "line", ask: { why: "first", want: SONNET, usual: SONNET } })]), { text: "Which model should I use?", asks: true });
  assert.equal(botLine(bot(), undefined, [task({ state: "stopped", ask: asks.ask })]).asks, undefined, "work that ended asks nothing");
});

test("The profile lists what waits for you first, then what is going, then what came back newest first", () => {
  const list = [task({ id: "old", state: "done", endedAt: 5 }), task({ id: "new", state: "failed", endedAt: 9 }), task({ id: "go", state: "working" }), task({ id: "ask", state: "line", createdAt: 3, ask: { why: "every", want: SONNET, usual: SONNET } }), task({ id: "helper", helper: true })];
  assert.deepEqual(profileTasks(bot(), list).map((t) => t.id), ["ask", "go", "new", "old"]);
  assert.equal(whoLine(bot()), "Claude Code", "what it does stands whole under About");
  assert.equal(whoLine(bot({ main: true })), "Your main bot");
  assert.equal(whoLine(bot({ onBackup: { model: "@codex:gpt-5.5", since: 1, why: "plan" } })), "Codex for now", "on its backup it says the tool it runs on now");
});

test("About is the first part of a bot's profile, its whole job with its lines kept, five of them until Show more, and Edit opens where it is written", () => {
  const page = ui("bots/BotPage.tsx");
  const work = page.slice(page.indexOf("function WorkTab("), page.indexOf("function SessionRow("));
  assert.ok(work.indexOf("<AboutPart ") > 0 && work.indexOf("<AboutPart ") < work.indexOf("<Part "), "something stands over it");
  const about = page.slice(page.indexOf("function AboutPart("), page.indexOf("function WorkTab("));
  assert.match(about, /const job = bot\.job\.trim\(\);/, "it is cut or put in other words");
  assert.match(about, /\{job \|\| "Getting to know its job"\}/);
  assert.match(about, /!bot\.lives && \(\s*<button [^\n]*onClick=\{\(\) => openBotPart\(bot\.id, "about"\)\}>\s*Edit/);
  // The button is there only when there is more than shows, so also not on a job made shorter while all of it was open.
  assert.match(about, /setLong\(el\.scrollHeight > ABOUT_PX \+ 1\)/);
  assert.match(about, /\{long && \(\s*<button [^\n]*aria-expanded=\{all\}[^\n]*\s*\{all \? "Show less" : "Show more"\}/);
  const css = /\.lc-pf-about > p \{([^}]*)\}/.exec(ui("bots/bot-page.css"))![1];
  assert.match(css, /white-space: pre-wrap;/);
  assert.equal(Number(/line-height: (\d+)px;/.exec(css)![1]), Number(/const ABOUT_PX = 5 \* (\d+);/.exec(page)![1]), "the cut goes through a line");
});

test("Where a bot lives stands right under its About, over everything that grows, and what is empty or set in its settings takes no room", () => {
  const page = ui("bots/BotPage.tsx");
  const work = page.slice(page.indexOf("function WorkTab("), page.indexOf("function ModelsPart("));
  const at = (s: string) => (assert.ok(work.includes(s), s), work.indexOf(s));
  assert.ok(at("<AboutPart ") < at("<ComputerCard bot={bot} />"));
  for (const below of ['<Part name="Customers">', '<Part name="Sessions">', 'name="Suggested"', "<RoutinesCard ", "<ModelsPart bot={bot} />"]) assert.ok(at("<ComputerCard bot={bot} />") < at(below), `${below} pushes the computer down`);
  assert.doesNotMatch(work, /name="Teammates"/, "your other bots are in the list beside it");
  assert.match(work, /\{tasks\.length > 0 && \(\s*<Part name="Sessions">/);
  // What you could ask it for next comes after what it has, and is every bot's, until you hide it.
  assert.ok(at("<RoutinesCard ") < at('name="Suggested"'));
  assert.match(work, /const suggests = !hidden && !bot\.lives;/);
  assert.match(work, /askBot\(bot\.id, meetingsAsk\(\)\)[\s\S]{0,160}Help with meetings/);
  // The two ways its routines pause themselves are in its settings, which show the same card whole.
  assert.match(ui("bots/BotRoutines.tsx"), /\{routines\.length > 0 && !short && \(/);
  assert.match(ui("bots/settings/Overview.tsx"), /<RoutinesCard bot=\{bot\} \/>/);
});

test("The profile's models are one row that says what the bot thinks with and what its sessions start on, and unfolds to change them", () => {
  assert.deepEqual(modelsLine(bot({ effort: "high" }), settings(), all), { model: "Sonnet 5.5 High", line: "Sessions start on Sonnet 5.5 High" });
  assert.deepEqual(modelsLine(bot({ work: OPUS }), settings(), all), { model: "Sonnet 5.5", line: "Sessions start on Opus 5.5" });
  assert.equal(modelsLine(bot({ askOnce: true }), settings(), all).line, "Sessions: model not set yet");
  assert.equal(modelsLine(bot({ askOnce: true, work: OPUS }), settings(), all).line, "Sessions start on Opus 5.5");
  assert.equal(modelsLine(bot({ effort: "high", onBackup: { model: "@claude:claude-opus-5-5", since: 1, why: "plan" } }), settings(), all).model, "Opus 5.5", "on its backup it says the model it runs on now");
  const page = ui("bots/BotPage.tsx");
  const part = page.slice(page.indexOf("function ModelsPart("), page.indexOf("function SessionRow("));
  assert.match(part, /aria-expanded=\{open\}/);
  assert.match(part, /wordRead\(localStorage, "lc:bot-models", \["0", "1"\], "0"\) === "1"/);
});

/* ---------- The bots it makes ---------- */

const model = (id: string, more: object = {}) => ({ id, label: id, description: "", ...more });
const rowsOf = (suggested: { agent: string; effort?: string }, providers: ProviderInfo[], maker?: { agent: string; effort?: string }, keys: string[] = []) => modelRows({ suggested, maker, providers, keys }).map((r) => `${r.pick.agent.slice(1)}${r.pick.effort ? ` ${r.pick.effort}` : ""}${r.same ? " =" : ""}`);
const codex = tool({ id: "codex", label: "Codex", models: [model("gpt-a"), model("gpt-b", { isDefault: true })] as ProviderInfo["models"] });
const code = tool({ id: "opencode", label: "OpenCode", models: [model("go/kimi")] as ProviderInfo["models"] });
const deep = tool({ id: "opencode.api-deepseek" as ProviderInfo["id"], label: "DeepSeek", models: [model("v4")] as ProviderInfo["models"] });

test("The card of bots being made offers the suggested model first, then one of each other tool or endpoint that is ready here, three at most", () => {
  assert.deepEqual(rowsOf(OPUS, [tool(), codex, code, deep], OPUS), ["claude:claude-opus-5-5 =", "codex:gpt-b", "opencode:go/kimi", "opencode.api-deepseek:v4"]);
  assert.equal(rowsOf(OPUS, [tool(), codex, code, deep, tool({ id: "opencode.api-kimi" as ProviderInfo["id"] })]).length, 4);
  // Same as the bot that makes them is the same model at the same effort.
  assert.deepEqual(rowsOf({ ...OPUS, effort: "high" }, [tool()], OPUS)[0], "claude:claude-opus-5-5 high");
  assert.deepEqual(rowsOf({ ...OPUS, effort: "high" }, [tool()], { ...OPUS, effort: "high" })[0], "claude:claude-opus-5-5 high =");
  // Another account of a tool that is there already is the same tool, whose models stand there.
  assert.deepEqual(rowsOf(OPUS, [tool(), tool({ id: "claude.work" as ProviderInfo["id"], account: "Work" }), codex]), ["claude:claude-opus-5-5", "codex:gpt-b", "claude:claude-sonnet-5-5", "codex:gpt-a"]);
});

test("With few tools here the card's rows go on with the next models of the same tool, never an older one nor one that is there already", () => {
  const four = tool({ models: [model("a"), model("b", { isDefault: true }), model("c", { legacy: true }), model("d"), model("e")] as ProviderInfo["models"] });
  assert.deepEqual(rowsOf({ agent: "@claude:b" }, [four]), ["claude:b", "claude:d", "claude:e", "claude:a"], "from the one after it, round to the first");
  assert.deepEqual(rowsOf({ agent: "@claude:b" }, [four, code]), ["claude:b", "opencode:go/kimi", "claude:d", "claude:e"]);
  assert.deepEqual(rowsOf({ agent: "@claude:only" }, [tool({ models: [model("only")] as ProviderInfo["models"] })]), ["claude:only"]);
});

test("A tool that isn't here, isn't signed in or can't run a bot has no row on the card, the suggested model's own too", () => {
  const out = tool({ signedIn: false });
  assert.deepEqual(rowsOf(OPUS, [out, codex]), ["codex:gpt-b", "codex:gpt-a"]);
  assert.deepEqual(rowsOf(OPUS, [out, codex], undefined, ["anthropic"]), ["claude:claude-opus-5-5", "codex:gpt-b", "claude:claude-sonnet-5-5", "codex:gpt-a"], "a key of its maker's signs it in");
  assert.deepEqual(rowsOf(OPUS, [tool(), { ...codex, signedIn: false }, { ...code, available: false }, { ...deep, supports: { ...deep.supports, bots: false } }]), ["claude:claude-opus-5-5", "claude:claude-sonnet-5-5"]);
  assert.deepEqual(rowsOf(OPUS, []), [], "Another model is under it still, whose picker says how to add a tool");
});

test("Once made, the card is a line that names each bot as it is called now, and one deleted since keeps the name it was made with", () => {
  const made = [{ id: "b1", name: "Scout" }, { id: "b2", name: "Gull" }, { id: "b3", name: "Mast" }];
  assert.deepEqual(madeNow(made, [bot({ name: "Scout the second" }), bot({ id: "b3", name: "Mast", retired: 5 })]).map((x) => [x.name, x.bot?.id]), [["Scout the second", "b1"], ["Gull", undefined], ["Mast", undefined]]);
  const card = ui("bots/MakeCard.tsx");
  assert.match(card, /style=\{\{ "--lc-who": markColour\(b\.face\.tint\) \} as CSSProperties\} aria-label=\{`Open \$\{name\}'s chat`\}/);
  assert.match(card, /<span key=\{id\}>\{name\}<\/span>/);
});

test("A card another one took the place of says nothing, so Not now never stands over the same bot being made, and one you said Not now to says so", () => {
  const card = (id: string, state: string, ...names: string[]) => ({ kind: "botmake", id, turn: 1, at: 1, state, drafts: names.map((name) => ({ name })) }) as unknown as Item;
  // "with Haiku", typed while the card asked: it is dropped, and the bot is made at once.
  assert.deepEqual([...putAgain([card("a", "dropped", "Scout"), text("t", 1), card("b", "made", "scout")])], ["a"]);
  // Two cards took its two bots.
  assert.deepEqual([...putAgain([card("a", "dropped", "Scout", "Quill"), card("b", "made", "Quill"), card("c", "asking", "Scout")])], ["a"]);
  assert.deepEqual([...putAgain([card("a", "dropped", "Scout", "Quill"), card("b", "made", "Quill")])], [], "Scout wasn't made");
  assert.deepEqual([...putAgain([card("a", "made", "Scout"), card("b", "dropped", "Scout")])], [], "an older card says nothing of a newer one");
});

test("Where the bots can't be made the card says why at its foot and goes on asking, and a bot put on it a moment ago isn't made by a press meant for the others", () => {
  const card = ui("bots/MakeCard.tsx");
  assert.match(card, /\.catch\(\(e: unknown\) => \(setPressed\(null\), setFailed\(e instanceof Error \? e\.message : String\(e\)\)\)\);/);
  assert.match(card, /<span className="lc-bk-fail" role="alert">\s*\{failed\}/);
  assert.doesNotMatch(card, /toast/, "a notice goes by itself, and the card would stand there with no word of why");
  // The bot changes an open card in place (bot_make called again): its moments start anew, and no bot is kept by its place alone.
  assert.match(card, /const now = JSON\.stringify\(\[it\.id, it\.drafts\.map\(\(d\) => \[d\.name, d\.job\]\)\]\);/);
  // And so does a row that is another model now, as a tool came or went: the refusal's words stay through that.
  assert.match(card, /const fresh = useFreshPress\(JSON\.stringify\(\[now, rows\.map\(\(r\) => said\(r\.pick\)\)\]\)\);\s*useEffect\(\(\) => setFailed\(""\), \[now\]\);/);
  // The row that was pressed is known by its model and not by its letter, which another one may have by then.
  assert.match(card, /<button key=\{said\(pick\)\}[^\n]* data-picked=\{pressed === said\(pick\) \|\| undefined\}[^\n]* onClick=\{\(e\) => answer\(e, said\(pick\), pick\)\}>/);
  assert.match(card, /it\.drafts\.map\(\(d\) => \(\s*<Draft key=\{d\.name\} d=\{d\} \/>/);
});

test("The second click of a double one never answers the card that moved up under the pointer, whatever card that is", () => {
  const at = new EventTarget();
  /** Whether a click was dropped on its way in. `detail`: which one of a double it is. */
  const click = (detail: number) => !at.dispatchEvent(Object.defineProperty(new Event("click", { cancelable: true }), "detail", { value: detail }));
  assert.equal(click(2), false, "a double click of its own is left alone");
  dropSecond(at);
  assert.equal(click(2), true, "Not now twice made the next card's bot");
  assert.equal(click(3), true);
  assert.equal(click(1), false, "the next first click is meant");
  assert.equal(click(2), false, "and so is the second one after it");
  const card = ui("bots/MakeCard.tsx");
  const answer = card.slice(card.indexOf("const answer = "), card.indexOf("return (", card.indexOf("const answer = ")));
  // Before anything is sent, and by what counts clicks: a key's press has none.
  assert.match(answer, /if \(e\.detail > 1\) return;[\s\S]*dropSecond\(\);[\s\S]*rpc\("bots\.pickModel"/);
});

test("Turned down, the card gives the keyboard back to the row that was pressed, with its letters, unless you went elsewhere meanwhile", () => {
  const card = ui("bots/MakeCard.tsx");
  assert.match(card, /from\.current = card\.current\?\.contains\(document\.activeElement\) \? \{ el: e\.currentTarget, letters: lettersOn\(card\.current\) \} : null;/);
  const back = card.slice(card.indexOf("const from = useRef"), card.indexOf("}, [failed]);"));
  assert.match(back, /if \(at && at !== document\.body && !card\.current\?\.contains\(at\)\) return;/);
  assert.match(back, /was\.el\.isConnected && !was\.el\.disabled \? was\.el : [^\n]*\?\.focus\(\{ preventScroll: true \}\);\s*if \(was\.letters && card\.current\) giveLetters\(card\.current\);/);
});

test("No bot is made but by a row's press or the button that names the model, and a press meant for what stood there before isn't one", () => {
  const card = ui("bots/MakeCard.tsx");
  assert.equal(card.match(/rpc\("bots\./g)?.length, 1);
  assert.deepEqual([...card.matchAll(/answer\((e, [^\n]*?)\)\}/g)].map((m) => m[1]).sort(), ['e, ""', "e, OWN, mine", "e, said(pick), pick"], "something else on the card makes them");
  assert.match(card, /\{\.\.\.fresh\} className="lc-bk lc-bk-q lc-bk-make"/);
  // What was picked in the picker only stands on its row until the button is pressed.
  assert.doesNotMatch(card.slice(card.indexOf("<ModelPicker"), card.indexOf("</Pop>")), /answer\(/);
  // All of what each will be told can be read before.
  assert.match(card, /<p className="lc-bk-job">\{d\.job\}<\/p>/);
  // In the look of its question: no amber, and the letters press the rows.
  assert.doesNotMatch(card, /tone="warn"|amber/);
  assert.match(ui("bots/BotChat.tsx"), /it\.kind === "botmake" \? <MakeCard it=\{it\} threadId=\{chat\.id\} bot=\{bot\} again=\{remade\.has\(it\.id\)\} away=\{Boolean\(bot\.lives\)\} \/>/);
});

test("Ticking a project off makes the list yours, so a project added later isn't let in by itself", () => {
  assert.deepEqual(foldersAfter(["a", "b"], undefined, "b", false), ["a"]);
  assert.deepEqual(foldersAfter(["a", "b"], ["a"], "b", true), ["a", "b"]);
  assert.deepEqual(foldersAfter(["a", "b"], ["a", "gone"], "a", false), ["gone"], "one this computer doesn't show stays in the list");
});

test("Before there is a bot the list shows yours asleep and what it waits for, and nothing once there is one", () => {
  const row = (o: Partial<Parameters<typeof firstRunRow>[0]>) => firstRunRow({ bots: [], providers: all, keys: [], ...o });
  assert.deepEqual(row({}), { name: "Your bot", line: "Pick a model to wake it.", face: { shape: "round", tint: "ink" }, state: "asleep" });
  assert.equal(row({ providers: [tool({ signedIn: false })] })?.line, "Sign in to wake it.");
  assert.equal(row({ providers: [tool({ signedIn: false })], keys: ["anthropic"] })?.line, "Pick a model to wake it.", "a key stands in for the sign-in");
  assert.equal(row({ providers: [tool({ available: false })] })?.line, "Needs an agent tool first.");
  assert.equal(row({ ready: false }), undefined);
  assert.equal(row({ bots: [{}] }), undefined);
  assert.ok(row({ bots: [{ retired: 1 }] }), "a deleted bot is none");
});

test("The first-bot page offers only tools a bot runs on, each with its model, and says what is missing in plain words", () => {
  const list = [tool(), tool({ id: "codex", label: "Codex", models: [], signedIn: false }), tool({ id: "opencode", label: "OpenCode" }), tool({ id: "claude.api-x", label: "An endpoint" }), tool({ id: "hermes", label: "Hermes" })] as ProviderInfo[];
  const t = wakeTools(list, [], "@claude:claude-sonnet-5-5");
  assert.deepEqual(t.here.map((x) => [x.id, x.state, x.model]), [["claude", "ready", "claude:claude-sonnet-5-5"], ["codex", "signin", undefined], ["opencode", "ready", "opencode:claude-opus-5-5"], ["claude.api-x", "ready", "claude.api-x:claude-opus-5-5"]]);
  assert.equal(wakeTools(list, []).here[0].model, "claude:claude-opus-5-5", "with no lead of yours, the tool's own default");
  assert.equal(firstTool(t.here, "@codex:x")?.id, "claude", "one that isn't signed in is never picked for you");
  assert.match(wakeWords({ here: [t.here[1]], missing: [] }, "this Mac").line, /Codex is on this Mac but not signed in.*Nothing runs until/);
  assert.match(wakeWords({ here: [], missing: [] }, "this Mac").title, /Add an agent tool/);
});

test("Making a bot is the yes to its hello: New bot and the first-bot page ask for it with the bot, and the chat has one press for a bot that doesn't wake by itself", () => {
  const chat = ui("bots/BotChat.tsx");
  assert.equal(chat.match(/rpc\("bots\.hello"/g)?.length, 1);
  assert.match(chat, /onClick=\{\(\) => \(setWaking\(true\), void rpc\("bots\.hello"/);
  assert.match(ui("bots/MainSetup.tsx"), /onClick=\{wake\}/);
  assert.equal(ui("bots/MainSetup.tsx").match(/rpc\("bots\.create"/g)?.length, 1);
  assert.match(ui("bots/NewBot.tsx"), /rpcAt\(home, "bots\.create", \{[^\n]*hello: true/);
});

test("New bot starts on the model your sessions start with, and on another tool's while that one isn't signed in", () => {
  const ready = [{ ref: "claude:claude-opus-5-5" }, { ref: "opencode.api-x:m-1" }];
  assert.equal(firstModel("@opencode.api-x:m-1", ready), "opencode.api-x:m-1");
  assert.equal(firstModel("@claude:claude-opus-5-5", ready, ["claude"]), "opencode.api-x:m-1", "a bot made on it couldn't wake");
  assert.equal(firstModel(undefined, ready, ["claude"]), "opencode.api-x:m-1");
  assert.equal(firstModel("@claude:claude-opus-5-5", [ready[0]], ["claude"]), "claude:claude-opus-5-5", "with no other it is offered, and wakes once it is signed in");
  assert.equal(firstModel("@claude:claude-opus-5-5", []), undefined);
  assert.match(ui("bots/NewBot.tsx"), /const start = firstModel\(startOf\(settings, providers\)\?\.agent, ready, providers\.filter\(\(p\) => needsSignIn\(p, keys\)\)/);
});

test("The empty chat of a bot you made shows it at work and no Wake it up, and says what it waits for where something keeps it from waking", () => {
  const o = { name: "Quill", owes: true, tool: "Claude Code", stands: "ready" as const, where: "this Mac", held: false, paused: false, online: true };
  assert.equal(asleepWords(o), undefined, "nothing is in the way");
  assert.equal(asleepWords({ ...o, stands: "out" }), "Claude Code isn’t signed in. Quill wakes up once it is.");
  assert.equal(asleepWords({ ...o, stands: "out", owes: false }), "Claude Code isn’t signed in, so Quill can’t think yet.", "one brought in from elsewhere doesn't wake by itself");
  assert.equal(asleepWords({ ...o, stands: "gone" }), "Claude Code isn’t on this Mac. Quill wakes up once it is.");
  assert.match(asleepWords({ ...o, tool: undefined, stands: "lost" })!, /isn’t on this Mac any more\. Pick another/);
  assert.equal(asleepWords({ ...o, held: true, online: false }), "Quill wakes up once you resume your bots.");
  assert.equal(asleepWords({ ...o, paused: true }), "Quill wakes up once you turn it on.");
  assert.equal(asleepWords({ ...o, online: false }), "There’s no internet. Quill wakes up when it’s back.");
  assert.equal(asleepWords({ ...o, owes: false, held: true, online: false }), undefined, "its job is said then, as ever");
  const chat = ui("bots/BotChat.tsx");
  // The hello may begin a moment before the chat has its first mark: no Wake it up shows in between.
  assert.match(chat, /const owes = Boolean\(bot\.owesHello\) \|\| bot\.helloIn === chat\.turns \+ 1;/);
  const fresh = chat.slice(chat.indexOf("function Fresh("), chat.indexOf("function WakeUp("));
  assert.ok(fresh.indexOf("if (wakes && !late)") < fresh.indexOf("<WakeUp "), "the working line comes first");
  assert.match(fresh, /window\.addEventListener\("focus", look\)/, "back from the sign-in it looks by itself");
});

test("One × closes the profile, and the button that opens it is there only while the profile isn't to be seen", () => {
  const chat = ui("bots/BotChat.tsx");
  assert.match(chat, /\{\(!pageOpen \|\| talk\) && \(\s*<button type="button" className="lc-ib l-focus" aria-label=\{`Show \$\{bot\.name\}'s profile`\}/);
  assert.equal(ui("bots/BotPage.tsx").match(/<I\.close /g)?.length, 1);
  // The settings are a page of their own over the window, with their own ×: the profile only opens them.
  assert.doesNotMatch(ui("bots/BotPage.tsx"), /<BotSettings/);
  assert.equal(ui("bots/BotSettings.tsx").match(/<I\.close /g)?.length, 1);
});

test("Adding a folder from the projects card leaves every project every project, and joins a list you made", () => {
  assert.equal(foldersWith(undefined, "new"), undefined);
  assert.deepEqual(foldersWith(["a"], "new"), ["a", "new"]);
  assert.match(ui("bots/BotCards.tsx"), /const next = foldersWith\(bot\.folders, p\.id\);\s*if \(next\) await save\(next\);/);
  assert.match(ui("bots/BotCards.tsx"), /folders`\} on \{server \?\? os\.here\}/, "in a server's window they are the server's folders");
});

test("Work whose model can't run says which one it was and that the other may be stronger", () => {
  const ask = { why: "gone" as const, want: OPUS, usual: SONNET };
  assert.equal(goneNote(ask, all), "It was to run on Sonnet 5.5, which can’t run now. Opus 5.5 is a stronger one.");
  assert.match(goneNote({ ...ask, usual: { agent: "@codex:gpt-6" } }, all), /may be a stronger one/);
  const o = { name: "Pilot", settings: settings(), providers: all };
  assert.deepEqual(askButtons(ask, OPUS, o), { yes: "Start with Opus 5.5" });
  assert.deepEqual(workLine(task({ state: "line", ask }), undefined), { text: "Waits for your OK: its model can’t run now", tone: "warn" });
});

test("With what two bots said open beside a chat, its name and Show its profile each show the profile, and Settings leave it as it is under them", () => {
  const talk = { talk: true, page: true };
  assert.equal(pageAfter("profile", talk), true);
  assert.equal(pageAfter("name", talk), true, "the profile under the talk was shut without being seen");
  assert.equal(pageAfter("name", { talk: true, page: false }), true);
  // With no talk the name shows the profile and shuts it again.
  assert.deepEqual([pageAfter("name", { talk: false, page: true }), pageAfter("name", { talk: false, page: false }), pageAfter("profile", { talk: false, page: false })], [false, true, true]);
  const chat = ui("bots/BotChat.tsx");
  for (const press of ['onClick={() => beside("name")}', 'onClick={(e) => e.detail < 2 && beside("profile")}', 'onSettings={() => openSettings(moreButton.current)}']) assert.ok(chat.includes(press), press);
  assert.match(chat, /\{\(!pageOpen \|\| talk\) && \(\s*<button [^\n]*title="Show its profile"/);
  // The talk goes, and the focus with it to what takes its place, not back to the line in the chat.
  const beside = chat.slice(chat.indexOf("const beside = "), chat.indexOf("const seeCustomer"));
  assert.match(beside, /openTalk\(null, false\);\s*setPageOpen\(to\);/);
  assert.match(chat, /const seeCustomer = useSteady\(\(id: string\) => \(openTalk\(null, false\), /);
  // The settings fill the window: what stands beside the chat is there again as they close, a talk too.
  assert.match(chat, /onBotPart\(bot\.id, \(\) => openSettings\(\)\)/);
  assert.match(ui("bots/Chain.tsx"), /if \(!next && back && was\?\.from\?\.isConnected\)/);
});

test("An answer that didn't go says why when the engine turned it down or a key held it, and only that it didn't go when nobody answered", () => {
  assert.equal(answerFailed(new Error("Keel is paused. Turn it on on its page to write to it."), true), "Keel is paused. Turn it on on its page to write to it.");
  assert.equal(answerFailed(new Error("The engine isn't answering. Try again in a moment."), false), "Your answer didn’t go through");
  assert.equal(answerFailed("odd", true), "Your answer didn’t go through");
  const cards = ui("bots/BotCards.tsx");
  assert.match(cards, /answerFailed\(e, e instanceof NotSent \|\| \(e instanceof RpcError && !\(e instanceof EngineAway\)\)\)/);
  assert.match(cards, /useEffect\(\(\) => \{\s*if \(!paused\) setFailed\(""\);\s*\}, \[paused\]\);/, "turned on again, the card still says it is paused");
});

test("A bot your main bot suggested keeps its name in the chat after you delete it", () => {
  const drafts = ["Quill", "Pilot"].map((name) => ({ name })) as Extract<Item, { kind: "botproposal" }>["drafts"];
  const names = (it: { made: string[]; madeNames?: string[] }, bots: Bot[]) => madeNames({ drafts, ...it }, bots).map((x) => [x.name, x.bot?.id]);
  assert.deepEqual(names({ made: ["b2"], madeNames: ["Pilot"] }, [bot({ id: "b2", name: "Pilot the second" })]), [["Pilot the second", "b2"]], "there, it goes by the name it has now");
  assert.deepEqual(names({ made: ["b2"], madeNames: ["Pilot"] }, []), [["Pilot", undefined]]);
  // A card from before the names were kept.
  assert.deepEqual(names({ made: ["b1", "b2"] }, [bot({ id: "b2" })]), [["Quill", undefined], ["Pilot", "b2"]]);
  assert.deepEqual(names({ made: ["b2"] }, []), [["a bot you deleted", undefined]], "with one left out there is no telling which");
  assert.match(ui("bots/BotCards.tsx"), /\{madeNames\(it, bots\)\.map\(/);
});

test("A hello that failed has Wake it up under it, and none shows while all bots are paused", () => {
  const chat = ui("bots/BotChat.tsx");
  assert.match(chat, /const unsaid = loaded && !empty && !busy && !stop && !bot\.paused && !bot\.lives && !pause && mute;/);
  assert.match(chat, /\{unsaid && \(/);
  assert.match(chat, /!held &&\s*tool\?\.available && \(/);
});

test("A usage limit the hello met says when the hello comes, or what makes it come, and has no press to carry on what was never begun", () => {
  assert.equal(limitWords("Quill", "16:40"), "Quill says hello once it resets, at 16:40.");
  assert.equal(limitWords("Quill"), "Wake Quill up to try again, or give it another model.");
  const chat = ui("bots/BotChat.tsx");
  assert.match(chat, /if \(mute && it\.kind === "limit"\) return <HelloLimit /);
  const row = chat.slice(chat.indexOf("function HelloLimit("), chat.indexOf("function WakeUp("));
  assert.doesNotMatch(row, /<button|Continue where/);
  const turn = (n: number, status: string) => ({ kind: "turn", id: `t${n}`, turn: n, at: n, status }) as Item;
  const limit = (n: number) => ({ kind: "limit", id: `l${n}`, turn: n, at: n, message: "Out", provider: "claude" }) as Item;
  assert.equal(neverSpoke([turn(1, "done"), limit(1)]), true);
  assert.equal(neverSpoke([turn(1, "done"), { kind: "text", id: "x", turn: 1, at: 1, text: "Hello" } as Item, limit(1)]), false, "it said hello and ran out after it");
  assert.equal(neverSpoke([turn(1, "done"), limit(1), turn(2, "done")]), false, "another turn's limit is not this one's");
  assert.deepEqual([helloSpent([turn(1, "done"), limit(1), turn(2, "error")]), helloSpent([turn(1, "done"), limit(1), turn(2, "error"), turn(3, "stopped")]), helloSpent([turn(1, "error"), turn(2, "error"), turn(3, "error")])], [false, false, true]);
});

test("A long name in the profile gives way, and a card's main button is ink", () => {
  const css = ui("bots/bot-page.css");
  assert.match(css, /\.lc-pf-t \{\s*flex: 0 1 auto;/);
  assert.match(css, /\.lc-onebot \.lc-btn\[data-kind="ink"\],\s*\.lc-mainsetup \.lc-btn\[data-kind="ink"\] \{\s*background: var\(--l-ink\);/);
  // The bots' pop-ups and settings too, each in its own file.
  const ink = "\\{\\s*--lc-act: var\\(--l-ink\\);\\s*--lc-act-ink: var\\(--lc-paper\\);";
  for (const [file, who] of [["bots/bots.css", "\\.lc-movebot "], ["bots/newbot.css", "\\.lc-newbot "], ["bots/settings/settings.css", "\\.lc-bs "]]) assert.match(ui(file), new RegExp(who + ink), file);
});

test("The profile of a bot that lives on a server has its routines and models off, with a line on where to change them, and no Add; its sessions and where it lives still open", () => {
  const page = ui("bots/BotPage.tsx");
  const work = page.slice(page.indexOf("function WorkTab("), page.indexOf("function SessionRow("));
  const at = work.indexOf('<fieldset className="lc-pf-locked" disabled={Boolean(bot.lives)}');
  const end = work.indexOf("</fieldset>");
  assert.ok(at > 0 && end > at);
  const locked = work.slice(at, end);
  assert.match(locked, /<LockedNote bot=\{bot\} \/>/);
  assert.match(ui("bots/Opening.tsx"), /if \(!bot\.lives\) return null;\s*return \(\s*<p className="lc-bs-note" role="note">[\s\S]*?lockedLine\(bot\.name, bot\.lives\)\}/);
  assert.ok(locked.includes("<RoutinesCard bot={bot} short />"));
  // Its models unfold to be read there too: the press stands outside what is off, and what it opens is off.
  const models = work.slice(work.indexOf("function ModelsPart("));
  const off = models.indexOf('<fieldset className="lc-pf-locked" disabled={Boolean(bot.lives)}');
  assert.ok(models.indexOf("onClick={flip}") > 0 && models.indexOf("onClick={flip}") < off);
  for (const part of ["<SessionModels bot={bot} />", "<ThinksWith bot={bot} />"]) assert.ok(models.indexOf(part) > off && models.indexOf(part) < models.indexOf("</fieldset>"), part);
  for (const part of ['<Part name="Sessions">', "<ComputerCard bot={bot} />"]) assert.ok(work.includes(part) && !locked.includes(part), part);
  const card = ui("bots/BotRoutines.tsx");
  assert.match(card, /\{!bot\.lives && \(\s*<button [^\n]*aria-label="Add a routine"/);
  assert.match(ui("bots/bot-page.css"), /\.lc-pf-locked \{\s*min-width: 0;\s*margin: 0;\s*padding: 0;\s*border: 0;\s*\}/);
});
