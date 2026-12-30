/*
  How the bots' screens move (2026-12-23): a profile that opens beside the chat as the code panel does, a question whose answer is
  marked as it is pressed, a reply that takes the place of "Thinking", a face that shuts its eyes before it sleeps, a list whose bots
  go to their new places, and cards that fold away rather than vanish. What needs no page runs here; the rest is read from the
  sources and sheets. Run with `node --test engine/test/motion-bots.test.ts`.
*/
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { playFace } from "../../ui/src/app/bots/face-play.ts";
import { startRoom } from "../../ui/src/app/bots/fold-room.ts";

const src = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const css = (path: string) => src(path).replace(/\/\*[\s\S]*?\*\//g, "");
/** Every block of a sheet whose selector list holds exactly `selector`, in file order. */
const blocks = (sheet: string, selector: string) => [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(/,(?![^(]*\))/).map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string | undefined, property: string) => block?.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim().replace(/\s+/g, " ");
const fn = (code: string, name: string) => code.slice(code.indexOf(`function ${name}(`), code.indexOf("\n}\n", code.indexOf(`function ${name}(`)));
const bots = css("bots/bots.css");
const page = css("bots/bot-page.css");

/* ---------- The profile ---------- */

test("A bot's profile opens over the panel's own time at its full width, so nothing in it wraps again as its column opens", () => {
  assert.equal(value(blocks(bots, ".lc-onebot[data-page] .lc-bc-body")[0], "transition-duration"), "var(--lc-side-open)");
  const col = blocks(bots, ".lc-bc-col")[0];
  assert.equal(value(col, "width"), "340px");
  assert.equal(value(col, "justify-self"), "start");
  // The column it stands in is as wide.
  assert.equal(value(blocks(page, ".lc-onebot[data-page] .lc-bc-body")[0], "grid-template-columns"), "minmax(0px, 1fr) 340px");
});

test("A profile that closes stays as it was, out of reach, until its room is shut, and the column shuts at the press", () => {
  const chat = src("bots/BotChat.tsx");
  assert.match(chat, /const column = usePresence\(Boolean\(talk\) \|\| pageOpen, MOTION\.sideShut\);/);
  assert.match(chat, /<div className="lc-bc-col" data-closing=\{column\.closing \|\| undefined\} inert=\{column\.closing \|\| undefined\}/, "its Esc and its buttons still work while it goes");
  assert.match(chat, /<Held hold=\{column\.closing\}>\{column\.closing \? null : talk \?/, "its words go in the frame of the press");
  assert.match(chat, /data-page=\{pageOpen \|\| talk \? true : undefined\}/, "the column waits for the fade");
  assert.equal(value(blocks(bots, ".lc-bc-col[data-closing]")[0], "opacity"), "0");
});

test("In a narrow chat the profile comes in from its side and goes back there, and only fades under Reduce motion", () => {
  const [, narrow] = blocks(bots, ".lc-bc-col");
  assert.match(narrow, /translate var\(--lc-menu-in\) var\(--lc-ease-out\)/);
  assert.match(bots, /@starting-style \{\s*\.lc-bc-col \{\s*opacity: 0;\s*translate: 12px 0;/);
  const still = blocks(bots, ".l-root.l-scope .lc-bc-col")[0];
  assert.equal(value(still, "translate"), "none !important");
  assert.equal(value(still, "transition"), "opacity var(--lc-reduced) linear !important");
});

/* ---------- Answers ---------- */

test("The answer you press is marked before the call goes, the others step back, and a call that fails lets them come forward again and says so on the card", () => {
  const card = fn(src("bots/BotCards.tsx"), "QuestionCard");
  const send = card.slice(card.indexOf("const send = () =>"), card.indexOf("// What it was on is off while it sends"));
  assert.ok(send.indexOf("setPicks(now.current)") > 0 && send.indexOf("setSending(true)") < send.indexOf('rpc("question.answer"'), "the mark waits for the engine");
  assert.match(send, /\.catch\(\(e: unknown\) => \(setSending\(false\), setFailed\(answerFailed\(e, [^\n]*\)\), keep\(\)\)\)/);
  assert.match(card, /const answered = sending \? picks\.some\(hasPick\) : life\.mounted && it\.state === "answered";/, "the others step back for a skip, or wait for the engine");
  assert.equal(value(blocks(page, '.lc-bk-opt[data-picked]:not([data-picked="kept"])')[0], "background"), "var(--l-wash-2)");
  assert.equal(value(blocks(page, ".lc-bk[data-answered] .lc-bk-opt:not([data-picked])")[0], "opacity"), "0.45");
  // The same on what its work asks and on the first question of a new bot.
  const work = fn(src("bots/BotCards.tsx"), "WorkAsk");
  assert.match(work, /setSent\(\{ item: ask\.itemId, label \}\);\s*void sendCall\(call\)\.catch\(\(e: unknown\) => \(setSent\(null\), fail\(e\)\)\);/);
  assert.match(work, /data-picked=\{\(busy && sent\?\.label === a\.label\) \|\| undefined\}/);
  assert.match(fn(src("bots/BotCards.tsx"), "FirstPick"), /data-picked=\{pressed === a\.label \|\| undefined\}/);
});

test("Answered, the rows you didn't pick fold away off, and a question answered before the chat opened shows only yours", () => {
  const cards = src("bots/BotCards.tsx");
  const card = fn(cards, "QuestionCard");
  const one = fn(cards, "QuestionPage");
  assert.match(card, /const life = usePresence\(asking, MOTION\.fold\);/);
  assert.match(card, /going=\{life\.mounted\}/);
  assert.match(one, /\{going\s*\? q\.options\.map/, "the others leave the page in the frame of the answer");
  assert.match(one, /const stays = \(label: string\) => asking \|\| row\.options\.some\(\(o\) => o\.label === label\);/);
  assert.match(one, /<Answer key=\{o\.label\} stays=\{stays\(o\.label\)\}>/);
  // A row on its way out takes no press and no letter.
  assert.match(card, /busy=\{sending \|\| !asking\}/);
  assert.match(one, /disabled=\{busy\} title=\{o\.description\}/);
  assert.match(card, /onKeyDown=\{asking \? byLetter : undefined\}/);
});

test("The pages of a card lie on one another, so going through them moves nothing under it, and only the one that shows can be seen, reached or heard", () => {
  assert.equal(value(blocks(page, ".lc-bk-pages")[0], "display"), "grid");
  assert.equal(value(blocks(page, ".lc-bk-page")[0], "grid-area"), "1 / 1", "the pages stand one under another");
  assert.equal(value(blocks(page, '.lc-bk-page:not([data-at="now"])')[0], "visibility"), "hidden");
  const one = fn(src("bots/BotCards.tsx"), "QuestionPage");
  assert.match(one, /aria-hidden=\{at !== "now" \|\| undefined\} inert=\{at !== "now" \|\| undefined\}/);
  // It goes on the app's own times, and only fades under Reduce motion.
  assert.match(value(blocks(page, ".lc-bk-page")[0], "transition") ?? "", /opacity var\(--lc-menu-in\) var\(--lc-ease-out\), translate var\(--lc-menu-in\)/);
  const still = blocks(page, ".l-root.l-scope .lc-bk-page")[0];
  assert.equal(value(still, "translate"), "none !important");
  assert.equal(value(still, "transition"), "opacity var(--lc-reduced) linear !important");
});

/* ---------- Its words ---------- */

test("A reply takes the place of Thinking in the same frame, one line high from its first word, and only its words fade", () => {
  const thinking = src("bots/Thinking.tsx");
  assert.match(thinking, /if \(!blk\.isConnected && turn\.hasAttribute\("data-running"\) && next\?\.matches\("\.lc-blk\[data-fresh\]:has\(> \.lc-bc-say\)"\)\) next\.setAttribute\("data-took", ""\);/);
  assert.equal(value(blocks(bots, ".lc-botchat .lc-blk[data-took]")[0], "animation"), "none");
  // Both are one line of the chat and a bubble's padding, or the talk would step as one takes the other's place.
  assert.equal(value(blocks(page, ".lc-onebot .lc-bc-think")[0], "min-height"), "calc(var(--lc-line-chat) + 16px)");
  assert.ok(blocks(page, ".lc-onebot .lc-bc-b1").some((b) => value(b, "min-height") === "calc(var(--lc-line-chat) + 16px)"));
  assert.ok(blocks(page, ".lc-onebot .lc-bc-b1").some((b) => value(b, "padding") === "8px 14px"));
  // A turn that ends with nothing more said folds the row.
  assert.match(thinking, /foldAway\(blk, \(\) => !turn\.hasAttribute\("data-running"\)\);/);
});

test("Writing to a bot from New sends the box to its chat as to a session's, and only your newest bubble comes in", () => {
  const start = src("bots/StartBots.tsx");
  const sent = start.indexOf('rpc("thread.send"');
  assert.ok(sent > 0 && start.indexOf("leaveHome(lead.threadId") > sent && start.indexOf("onBot(lead.id)") > start.indexOf("leaveHome(lead.threadId"), "the box's place isn't noted before the chat opens");
  assert.match(start, /if \(tray\) leaveHome/);
  const rule = ".lc-session[data-arrive] .lc-turn:last-of-type > .lc-blk:nth-last-child(1 of :has(> .lc-bc-you)) > .lc-bc-you > p";
  const app = css("app.css");
  assert.match(app, new RegExp(`\\n${rule.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{\\s*animation: lc-arrive-you `));
  assert.ok(app.includes(`html[data-motion="quick"] ${rule} {`));
  // Every hook stands before the page can return nothing, or a project that comes late breaks the page.
  const at = start.indexOf("if (!base || !project) return null;");
  assert.ok(at > 0 && !/use(State|Ref|Effect|Memo)[<(]/.test(start.slice(at)), "a hook is called only sometimes");
});

/* ---------- Faces ---------- */

test("A face shuts its eyes as it falls asleep and opens them as it wakes, and a wake that comes while it falls asleep wins", () => {
  const tall = (f: { eyes: readonly { points: readonly { y: number }[] }[] }) => Math.max(...f.eyes[0].points.map((p) => p.y)) - Math.min(...f.eyes[0].points.map((p) => p.y));
  const play = playFace({ shape: "squircle", state: "awake" }, 0);
  const open = tall(play.frame(1, 90));
  play.be({ shape: "squircle", state: "asleep" }, 1);
  const falling = [1.05, 1.15, 1.25, 1.35, 1.5].map((t) => tall(play.frame(t, 90)));
  assert.ok(falling.every((h, i) => !i || h < falling[i - 1]) && falling[0] > open * 0.8 && falling[4] < open * 0.6, `its eyes shut by ${falling.map((h) => (h / open).toFixed(2))}`);
  play.be({ shape: "squircle", state: "awake" }, 2);
  const waking = [2.05, 2.15, 2.25, 2.4].map((t) => tall(play.frame(t, 90)));
  assert.ok(waking.every((h, i) => !i || h > waking[i - 1]) && Math.abs(waking[3] - open) < 0.001, "they are simply there");
  play.be({ shape: "squircle", state: "asleep" }, 3);
  play.frame(3.1, 90);
  play.be({ shape: "squircle", state: "awake" }, 3.1);
  assert.ok(Math.abs(tall(play.frame(4, 90)) - open) < 0.001 && !play.moving(4), "the newest state doesn't win");
  // The first bot's eyes open under the press that wakes it.
  assert.equal(src("bots/MainSetup.tsx").match(/state=\{busy \? "awake" : "asleep"\}/g)?.length, 2);
});

test("Faces that stand alone notice the pointer, and the one you are making hops when its look changed, never as New bot opens", () => {
  const greet = src("bots/face-greet.ts");
  const host = greet.match(/const HOST = "([^"]+)"/)?.[1].split(", ") ?? [];
  for (const h of [".lc-nb-shape", ".lc-nb-big", ".lc-ms-in > .lc-face", ".lc-bc-fresh > .lc-face", ".lc-bsp-who > .lc-face"]) assert.ok(host.includes(h), `${h} never reacts`);
  assert.ok(!host.includes(".lc-face"), "no pointer lands on a face inside something else");
  for (const h of [".lc-ms-in > .lc-face", ".lc-bc-fresh > .lc-face", ".lc-bsp-who > .lc-face"]) assert.equal(value(blocks(bots, h)[0], "pointer-events"), "auto", h);
  assert.match(fn(greet, "hop"), /if \(face && facesMove\(\)\) faceIn\(face\)\?\.hop\(\);/);
  // Quick picks take over from each other, and never add up: five in a row go no higher than one.
  const high = (hops: number) => {
    const play = playFace({ shape: "ghost", state: "awake" }, 0);
    let top = 0;
    for (let t = 0; t < 2.5; t += 1 / 60) {
      if (hops && t >= (5 - hops) * 0.15) (play.hop(t), hops--);
      top = Math.min(top, play.frame(t, 110).transform.y);
    }
    assert.ok(!play.moving(2.5));
    return top;
  };
  assert.ok(high(1) < -0.1 && high(5) >= high(1) - 0.01, `${high(1)} and ${high(5)}`);
  assert.match(src("bots/NewBot.tsx"), /if \(was\.current === now\) return;\s*was\.current = now;\s*hop\(/);
});

/* ---------- The list ---------- */

test("A bot you pin, hide, move or fold away goes to its place on the lists' own glide, and one the engine moves is simply there", () => {
  const list = src("bots/BotList.tsx");
  assert.match(list, /still: !flipped && Date\.now\(\) > m\.until,/, "a bot that wrote makes the list move under the pointer");
  assert.match(list, /`\$\{x\.classList\.contains\("lc-bl-pin"\) \? "pin" : "row"\}:\$\{x\.dataset\.bot\}`/, "a row flies across the list to become a pinned face");
  assert.match(list, /fold: \(id\) => \(moved\(\{ fold: true, went: true \}\),/);
  assert.match(list, /hidden: !bot\.hidden \}\), \{ went: !bot\.hidden \}\)/);
  assert.equal(value(blocks(css("bots/bot-list.css"), ".lc-bl")[1] ?? blocks(css("bots/bot-list.css"), ".lc-bl").at(-1), "position"), "relative", "its places are read from another box");
  // The keyboard never goes to the picture of a row that went.
  assert.match(list, /\.filter\(\(x\) => !x\.closest\("\[data-picture\]"\)\)/);
});

/* ---------- What folds ---------- */

test("A card that goes gives its room back over the fold and nothing under it moves in the first frame, also when a line takes its place", () => {
  assert.equal(startRoom(260, 900, 900), 260, "with nothing in its place it starts at its own height");
  assert.equal(startRoom(260, 900, 920), 240, "the line that came has its room twice");
  assert.equal(startRoom(40, 900, 1000), 0, "a taller thing in its place makes it start under nothing");
  assert.equal(startRoom(260, 900, 640), 260, "a list that got shorter elsewhere is no room of its");
  const leaving = src("bots/leaving.tsx");
  assert.match(fn(leaving, "foldAway"), /if \(!el\.isConnected \|\| prefersReducedMotion\(\)\) return;/);
  assert.match(fn(leaving, "foldAway"), /if \(el\.isConnected \|\| !parent\.isConnected \|\| when\?\.\(\) === false\) return;/, "a chat you leave folds its cards on the next page");
  assert.match(fn(leaving, "useGrow"), /if \(!s\?\.el\.isConnected \|\| prefersReducedMotion\(\)\) return;/);
  for (const [f, n] of [["bots/AwayCard.tsx", 1], ["bots/MoveCard.tsx", 1], ["bots/TwiceCard.tsx", 1], ["bots/BotCards.tsx", 4], ["bots/DirectLines.tsx", 1], ["bots/BotRoutines.tsx", 2]] as const) assert.equal(src(f).match(/<FoldsAway/g)?.length, n, f);
});

test("What opens in place on the bots' screens unrolls and folds back: no part is put in the page by its arrow alone", () => {
  const all = readdirSync(new URL("../../ui/src/app/bots/", import.meta.url), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx") && f !== "GroupChat.tsx");
  let looked = 0;
  for (const f of all) {
    const code = src(`bots/${f}`);
    // What a button says it opens (aria-expanded) is drawn by a fold and not by its own state.
    for (const [, name] of code.matchAll(/aria-expanded=\{(\w+)\}/g)) {
      looked++;
      assert.doesNotMatch(code, new RegExp(`\\{${name}(?: && [\\w.]+)* && \\(?\\s*<`), `${f}: ${name} still cuts`);
    }
  }
  assert.ok(looked >= 7, `only ${looked} looked at`);
  assert.match(src("bots/NewBot.tsx"), /<Unfold open=\{advanced\}>/);
  assert.equal(value(blocks(bots, ".lc-nb-chev")[0], "transition"), "rotate var(--lc-fold) var(--lc-ease-settle)", "the arrow and its fields end apart");
});

test("A dialog of the bots' that is drawn by hand still fades when what opened it goes, and its steps go from one height to the other", () => {
  assert.match(src("bots/BotPlaces.tsx"), /useSheetParting\(ref\);/);
  assert.match(src("bots/BotPlaces.tsx"), /useGrow\(\(\) => ref\.current\?\.querySelector<HTMLElement>\("\.lc-sheet-frame"\) \?\? null, mode\.kind\);/);
  for (const f of ["NewBot", "RoutineCard", "ImportBots"]) assert.match(src(`bots/${f}.tsx`), /useSheetGrow\(/, f);
});

test("A bot made in this window and then deleted from its own chat hands back to Home, not a blank page", () => {
  const app = src("App.tsx");
  const at = app.indexOf('if (view.id === madeBot.current && !bots.some(');
  const effect = app.slice(app.lastIndexOf("useEffect(", at), at);
  assert.match(effect, /if \(shownBot && madeBot\.current === shownBot\.id\) madeBot\.current = null;/, "a deleted bot is still waited for as if it had not come yet");
});

test("The first bot chat opened has its code already, and its end moves with the message box as a session's does", () => {
  assert.match(src("App.tsx"), /Promise\.all\(\[BotChatScreen\.fetch\(\), NewBotScreen\.fetch\(\)\]\)/);
  assert.match(src("bots/BotChat.tsx"), /return watchFoot\(\{ foot: d, thread: \(\) => threadRef\.current, chat: \(\) => scroller\.current, follow \}\);/);
  assert.match(src("bots/BotChat.tsx"), /data-closing=\{jumpLife\.closing \|\| undefined\}/);
});

test("Deleting a bot closes its dialog at the press, not a second later when a bot at work has stopped", () => {
  assert.match(src("bots/DeleteBot.tsx"), /onConfirm=\{\(done\) => \(done\(\), void rpc\("bots\.remove"/);
});
