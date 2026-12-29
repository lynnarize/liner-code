// Instabox's screens in the app (ui/src/app/settings/instabox-words.ts, Instabox.tsx, InstaboxParts.tsx): the rules by plain Node, and
// where the warning about bots stands read from the source as written, as the other ui tests do.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { InstaboxAccount, InstaboxBox, InstaboxOther, InstaboxState } from "../../contracts/src/instabox.ts";
import { INSTABOX_IDLE_SEC } from "../../contracts/src/instabox.ts";
import { apartWords, BOTS_WARN, botsWhy, boxFoot, boxLine, boxName, boxOf, boxState, deleteLine, endsBots, endsLine, firstForm, fixFor, forgetKeys, freshName, fullLine, halfWay, idleHint, keysGiven, lateLine, makeWords, otherLine, priceLine, SHARED_OPEN, sizeWords, specWords, takesBots, warnBots, withBoxes, withStays, yoursLine } from "../../ui/src/app/settings/instabox-words.ts";
import { lineState } from "../../ui/src/app/settings/environments.ts";
import { forgetGoneWords, serverLine } from "../../ui/src/app/bots/server-words.ts";
import { LINERS } from "../../ui/lang/collect.ts";

const ui = (p: string) => readFileSync(fileURLToPath(new URL(`../../ui/src/app/${p}`, import.meta.url)), "utf8");
const pro: InstaboxAccount = { by: "key", tier: "pro", staysOn: true, sizes: ["small", "medium", "large"], at: 0 };
const free: InstaboxAccount = { by: "key", tier: "free", staysOn: false, sizes: ["medium"], max: 1, have: 0, at: 0 };
const box = (o: Partial<InstaboxBox> = {}): InstaboxBox => ({ id: "m_1", name: "cloud", size: "medium", spec: { vcpus: 4, memMiB: 8192 }, staysOn: false, stands: "awake", computerId: "c1", serverId: "s1", setUp: true, createdAt: 0, ...o });
const state = (account: InstaboxAccount | undefined, boxes = [box()]): InstaboxState => ({ ...(account ? { account } : {}), boxes, others: [], signIn: false });
const other = (o: Partial<InstaboxOther> = {}): InstaboxOther => ({ id: "m_2", name: "mine", spec: { vcpus: 4, memMiB: 8192 }, stands: "asleep", staysOn: false, ...o });

test("The price under New computer is worked out from Instabox's list prices: by the hour while it sleeps, by the month when it stays on, and free on the free plan.", () => {
  assert.equal(priceLine("pro", "medium", false), "About 3.4¢ an hour while awake.");
  assert.equal(priceLine("pro", "small", false), "About 1.7¢ an hour while awake.");
  assert.equal(priceLine("pro", "medium", true), "About $25 a month, on Instabox’s bill.");
  assert.equal(priceLine("pro", "small", true), "About $12 a month, on Instabox’s bill.");
  assert.equal(priceLine("free", "medium", false), "Free on your plan. It rests after a few hours at work.");
});

test("It stays on, picked before any size, takes the 2 cores; a size the person picked is kept, and the free plan can't pick it at all.", () => {
  const first = firstForm(pro);
  assert.equal(first.size, "medium");
  assert.deepEqual(withStays(first, true, pro), { size: "small", sized: false, staysOn: true });
  assert.equal(withStays(withStays(first, true, pro), false, pro).size, "medium", "and back with It sleeps");
  assert.deepEqual(withStays({ size: "large", sized: true, staysOn: false }, true, pro), { size: "large", sized: true, staysOn: true });
  assert.deepEqual(withStays(firstForm(free), true, free), firstForm(free));
});

test("A plan that has all the computers it allows says so in place of Make it, and one that didn't say how many it allows never does.", () => {
  assert.equal(fullLine(free), undefined);
  assert.match(fullLine({ ...free, have: 1 })!, /allows 1 computer/);
  assert.match(fullLine({ max: 5, have: 5 })!, /allows 5 computers/);
  assert.equal(fullLine({ have: 9 }), undefined);
  assert.match(ui("settings/Instabox.tsx"), /\) : full \? \(\s*<SmallButton onClick=\{openHome\}>Open Instabox<\/SmallButton>/);
});

test("Bots on a free account's Instabox computer are warned about, and only there: not on a paid one, not on a server of one's own, and not where the account isn't known.", () => {
  assert.equal(warnBots(state(free), "s1"), true);
  assert.equal(warnBots(state(pro), "s1"), false);
  assert.equal(warnBots(state(free), "harbor"), false);
  assert.equal(warnBots(state(undefined), "s1"), false);
  assert.equal(warnBots(undefined, "s1"), false);
  assert.match(BOTS_WARN, /only good for cloud projects\. Bots aren’t supported, but you can try\.$/);
  // Why, true by the contract: how long it waits before it pauses.
  assert.match(botsWhy("this Mac")[0], new RegExp(`after ${INSTABOX_IDLE_SEC / 60} minutes`));
  assert.ok(botsWhy("this PC").some((l) => l.includes("until this PC is awake")));
});

test("The warning is one component with Why? that unrolls in place, stands wherever a bot would come to live there, and blocks nothing.", () => {
  const parts = ui("settings/InstaboxParts.tsx");
  assert.match(parts, /aria-expanded=\{open\} onClick=\{\(\) => setOpen\(!open\)\}>\s*Why\?/);
  assert.match(parts, /<Unfold open=\{open\}>/);
  assert.match(ui("settings/Instabox.tsx"), /\{a\.tier === "free" && <BotsFree onOwn=\{onOwn\} \/>\}/, "New computer");
  assert.match(ui("settings/Computers.tsx"), /\{hasBots && warn && <BotsFree onOwn=\{onOwn\} \/>\}/, "New bots, on the page");
  assert.match(ui("bots/NewBot.tsx"), /\{warn && \(\s*<div className="lc-nb-free">\s*<BotsFree /);
  assert.match(ui("bots/MoveBot.tsx"), /\{warn && <BotsFree /);
  assert.match(ui("settings/Instabox.tsx"), /\{warn && lives\.length > 0 && <BotsFree quiet /, "its own page, only while a bot lives there");
  // The button is named for what it is, and is off for its old reasons alone.
  assert.match(ui("bots/MoveBot.tsx"), /label: warn \? "Try it anyway" : "Move", onClick: start, disabled: busy \|\| !plan\?\.can/);
  assert.match(ui("bots/NewBot.tsx"), /warn \? "Try it anyway" : [^\n]*onClick: go, disabled: !can \}/);
});

test("A computer made at Instabox is one row with its two parts, and one whose set-up stopped half way is still in the list.", () => {
  const rows = withBoxes([{ computer: { id: "c1" } }, { server: { id: "harbor" } }, { server: { id: "s1" } }], [box(), box({ id: "m_2", computerId: undefined, serverId: undefined, setUp: undefined })]);
  assert.equal(rows.length, 3);
  assert.deepEqual([rows[0].computer?.id, rows[0].server?.id, rows[0].box?.id], ["c1", "s1", "m_1"]);
  assert.equal(rows[1].box, undefined, "a server of one's own stays as it was");
  assert.equal(rows[2].box?.id, "m_2");
  assert.equal(boxOf(state(pro), "c1")?.id, "m_1");
  assert.equal(boxOf(state(pro), undefined), undefined, "a computer with an unset part is not the place with no id");
});

test("One asleep says that using it wakes it; one the free plan rests says why instead, and takes no new bot until then.", () => {
  assert.equal(boxFoot(box({ stands: "asleep" }), 0), "Wakes when you use it");
  assert.equal(boxLine(box({ stands: "asleep" }), 0), "Files are kept. Using it wakes it.");
  assert.equal(boxFoot(box(), 1), "1 running");
  assert.equal(boxLine(box({ stands: "gone", why: "It isn't in your Instabox account any more." }), 0), "It was deleted there. Forget it here.", "its state says the rest");
  // The way to it on the map: still while it sleeps or is off, moving while something works there.
  assert.equal(lineState({ ...boxState(box({ stands: "off" })), working: 0 }), "off");
  assert.equal(lineState({ ...boxState(box()), working: 1 }), "use");
  assert.equal(lineState({ ...boxState(box()), working: 0 }), "standby");
  const rests = box({ stands: "asleep", why: "It rests until 9:40.", until: Date.now() + 60_000 });
  assert.equal(boxLine(rests, 0), "It rests until 9:40.");
  assert.equal(boxFoot(rests, 0), "Can’t wake yet");
  assert.equal(takesBots(rests), false);
  assert.equal(takesBots(box({ stands: "asleep" })), true);
  assert.equal(takesBots(box({ setUp: undefined })), false);
});

test("One of another account says so with the way out, takes no bot and no press but Forget, which waits for that account while bots live there.", () => {
  const b = box({ stands: "elsewhere", why: "It belongs to another Instabox account. Connect that one again to use it." });
  assert.equal(boxState(b).word, "In another account");
  assert.equal(boxLine(b, 1), b.why);
  assert.equal(boxFoot(b, 0), "");
  assert.equal(takesBots(b), false);
  const page = ui("settings/Instabox.tsx");
  assert.match(page, /const still = [^;]*\|\| elsewhere\(b\);/);
  assert.match(page, /elsewhere\(b\) && lives\.length \? ELSEWHERE_FORGET/);
  assert.match(page, /month !== undefined && !elsewhere\(b\) && <FactRow title="Used this month"/, "the cost is another account's");
  assert.match(page, /b\.stands !== "gone" && !elsewhere\(b\) && <ActionRow title="Delete the computer"/);
  assert.match(ui("Home.tsx"), /disabled: elsewhere\(box\) \|\| Boolean\(box\.apart\),\s*note: elsewhere\(box\) \? box\.why : box\.apart \? apartWords\(box\.apart, os\.here\)\.line/, "nor one whose sessions run for another computer");
});

test("When making one stops there is one thing to do, and a computer that was made all the same is always said to be in the list.", () => {
  assert.equal(fixFor({ kind: "busy", message: "Busy." }, "cloud").do, "again");
  assert.equal(fixFor({ kind: "card", message: "A card first." }, "cloud").label, "Add a card");
  assert.equal(fixFor({ kind: "limit", message: "Full." }, "cloud").do, "open");
  assert.equal(fixFor({ kind: "other", message: "It stopped.", boxId: "m_1" }, "cloud").do, "finish");
  for (const kind of ["account", "card", "limit", "busy", "package", "other"] as const) {
    assert.match(fixFor({ kind, message: "x", boxId: "m_1" }, "cloud").made ?? "", /cloud was made, and is in your list/);
    assert.equal(fixFor({ kind, message: "x" }, "cloud").made, undefined);
  }
});

test("Making one is asked for by the person's press alone, and pressing Try again asks again only where no computer was made.", () => {
  const dialog = ui("settings/Instabox.tsx");
  assert.equal(dialog.match(/rpcMac\("instabox\.make"/g)?.length, 1);
  assert.match(dialog, /const make = \(\) => form\.name && !full && !account\?\.needsCard && start\(\(\) => rpcMac\("instabox\.make"/, "nor by Enter where Make it isn't there");
  assert.match(dialog, /const start = \([^\n]*\n\s*if \(calling\.current\) return;\s*calling\.current = true;/, "a second press before the first is drawn asks for nothing");
  assert.equal(fixFor({ kind: "busy", message: "x", boxId: "m_1" }, "cloud").do, "finish", "with one made it is gone on with, never made twice");
});

test("Delete is off while bots live there and says who, and it and Forget each ask before they act.", () => {
  assert.equal(deleteLine([]), "Its files go too. This can’t be undone.");
  assert.equal(deleteLine(["Keel"]), "Keel lives there. Move it home first.");
  assert.equal(deleteLine(["Keel", "Quill"]), "Keel and Quill live there. Move them home first.");
  const page = ui("settings/Instabox.tsx");
  assert.match(page, /onAct=\{\(\) => del\.press\(\(\) => run\("instabox\.delete"/);
  assert.match(page, /disabled=\{lives\.length > 0 \|\| Boolean\(doing\)\}/);
  assert.match(page, /forget\.press\(\(\) => drop\(\)\)/);
  assert.match(page, /It stays in your Instabox account, and is still billed\./);
});

test("A name is turned into one Instabox takes as it is typed, and the form starts on one no computer here has.", () => {
  assert.equal(boxName("My Box 2!"), "my-box-2-");
  assert.equal(boxName("--a"), "a");
  assert.equal(boxName("x".repeat(80)).length, 63);
  assert.equal(freshName([]), "cloud");
  assert.equal(freshName(["Cloud", "cloud-2", "harbor"]), "cloud-3");
});

test("The key is tried by the engine before the keychain keeps it, and Disconnect takes it out of both.", () => {
  const dialog = ui("settings/Instabox.tsx");
  assert.ok(dialog.indexOf('rpcMac("instabox.key", { key: k })') < dialog.indexOf("bridge.keychainSet(`key:${INSTABOX_KEY}`, k)"));
  assert.match(dialog, /rpcMac\("instabox\.key", \{ key: null \}\)[\s\S]{0,120}bridge\.keychainSet\(`key:\$\{INSTABOX_KEY\}`, null\)/);
});

test("Signing in to a tool on an Instabox computer goes by the engine's own ssh line, and on a server of one's own by the person's, as before.", () => {
  assert.match(serverLine("harbor", "claude", "sign-in", false), /^ssh -t harbor '.*claude auth login'$/);
  assert.match(serverLine("instabox:m_1", "codex", "sign-in", false, "ssh -F '/x/config' -t m_1"), /^ssh -F '\/x\/config' -t m_1 '.*codex login --device-auth'$/);
});

test("An Instabox computer whose line is down because nothing uses it shows no Reconnecting, and what is written in a bot's chat there is said to wake it.", () => {
  assert.match(ui("bots/ServerPage.tsx"), /link\.state !== "connected" && !link\.resting && \(/);
  assert.match(ui("bots/ServerFrame.tsx"), /\{!connected && ready && !resting && \(/);
  assert.match(ui("bots/BotChat.tsx"), /is asleep\. It wakes when you write\./);
  // The page that waits never wakes it by itself.
  assert.match(ui("bots/ServerPage.tsx"), /disabled=\{busy \|\| Boolean\(why\)\} aria-busy=\{busy \|\| undefined\} onClick=\{wake\}/);
});

test("A computer deleted at Instabox while bots of yours lived there is forgotten with a pick for each of them, in the pop-up any server that is gone has.", () => {
  assert.equal(forgetGoneWords("cloud", 2, []), "cloud was deleted at Instabox, so nothing runs there any more. The copies here are from before they moved. Pick what becomes of each.");
  assert.equal(forgetGoneWords("cloud", 0, ["Quill"]), "cloud was deleted at Instabox, so nothing runs there any more. Quill had no copy here and went with it.");
  assert.match(ui("bots/ForgetServer.tsx"), /box \? rpcMac\("instabox\.forget", \{ id: box\.id, bots: kept \}\) : rpcMac\("servers\.forget", \{ id: server\.id, anyway: true, bots: kept \}\)/);
  // From its page, whether bots lived there or not, and from its card in Where bots live.
  assert.match(ui("settings/Instabox.tsx"), /if \(b\.stands === "gone" && server\)\s*return \([\s\S]{0,420}<ForgetServer server=\{server\} box=\{b\}/);
  assert.match(ui("bots/BotPlaces.tsx"), /box\?\.stands === "gone" \? <Row title=\{`Forget \$\{server\.name\}`\}/);
  assert.match(ui("bots/BotPlaces.tsx"), /<ForgetServer server=\{server\} box=\{box\} answers=\{forgetting === "emptied" \|\| undefined\}/);
});

test("Stop, pressed while the computer was still being asked for, says that it may be made all the same before the pop-up goes.", () => {
  const dialog = ui("settings/Instabox.tsx");
  assert.match(dialog, /if \(ended\?\.problem\?\.maybe\) return \(setLeft\(name\), setBegun\(undefined\), setMode\("stopped"\)\);/);
  assert.match(dialog, /Instabox was already asked for \{left\}, so it may still be made\. If it is, it shows in your list/);
});

test("The free plan is said to rest after some hours of work with no fixed number, as how long it runs grows with use.", () => {
  assert.doesNotMatch(priceLine("free", "medium", false), /\d/);
  assert.ok(botsWhy("this Mac").some((l) => /2 hours at a time at first, up to 8 with use/.test(l)));
});

test("A computer Instabox made after Stop is told of once in a toast and on its card, with what it costs, until its page is opened.", () => {
  assert.equal(lateLine({ spec: { vcpus: 4, memMiB: 8192 }, staysOn: true }, pro), "Instabox made it after you pressed Stop. About $25 a month, on Instabox’s bill.");
  assert.equal(lateLine({ spec: { vcpus: 4, memMiB: 8192 }, staysOn: false }, pro), "Instabox made it after you pressed Stop. About 3.4¢ an hour while awake.");
  assert.equal(lateLine({ spec: { vcpus: 4, memMiB: 8192 }, staysOn: false }, undefined), "Instabox made it after you pressed Stop.");
  const parts = ui("settings/InstaboxParts.tsx");
  assert.match(parts, /filter\(\(id\) => !told\.includes\(id\)\)/);
  assert.match(ui("App.tsx"), /<InstaboxLate \/>/);
  assert.match(ui("settings/Computers.tsx"), /x\.box\?\.late \? "Made after you stopped"/);
  assert.match(ui("settings/Instabox.tsx"), /if \(late\) void rpcMac\("instabox\.seen", \{ id: b\.id \}\)/);
});

test("With a computer there that isn't in the list yet, the card and the pop-up are about that one: it opens on them, also right after connecting, and making another is under them only while the plan has room.", () => {
  const page = ui("settings/Computers.tsx");
  assert.match(page, /!account \? "Connect" : theirs \? "Use yours" : m\.machines\.some\(\(x\) => x\.box\) \? "Make another" : "Make one"/);
  const dialog = ui("settings/Instabox.tsx");
  assert.match(dialog, /!s\?\.account \? "connect" : s\.others\.length \? "yours" : "new"/);
  assert.match(dialog, /const toStart = \(\) => \(getState\(\)\.instabox\?\.others\.length \? \([^\n]*setMode\("yours"\)\) : toForm\(\)\);/);
  assert.match(dialog, /if \(box\) finish\(box\);\s*else toStart\(\);/, "after connecting");
  assert.match(dialog, /yours: \{ actions: full \? null : <SmallButton onClick=\{toForm\}>Make a new one<\/SmallButton> \}/);
  // One press on it, by the person alone, and the warning about bots on the free plan as New computer has it, which stops nobody.
  assert.equal(dialog.match(/rpcMac\("instabox\.use"/g)?.length, 1);
  assert.match(dialog, /const use = \(id: string\) => \(setUsing\(id\), start\(\(\) => rpcMac\("instabox\.use", \{ id, \.\.\.yes \}\)\)\);/);
  assert.match(dialog, /disabled=\{Boolean\(busy\) \|\| Boolean\(o\.why\)\} onClick=\{\(\) => onUse\(o\.id\)\}>\s*Use it/);
  assert.equal(dialog.match(/\{a\.tier === "free" && <BotsFree onOwn=\{onOwn\} \/>\}/g)?.length, 2, "as in New computer");
});

test("New computer on a full plan is no dead end: it goes to the one that can be added, or on with the one whose set-up stopped.", () => {
  const dialog = ui("settings/Instabox.tsx");
  assert.match(dialog, /actions: full && others\.length \? \(\s*<SmallButton main onClick=\{toStart\}>\s*Use yours\s*<\/SmallButton>\s*\) : full && half \? \(\s*<SmallButton main [^>]*onClick=\{\(\) => finish\(half\.id\)\}>\s*Finish setting up/);
  assert.equal(halfWay([box(), box({ id: "m_3", setUp: undefined })])?.id, "m_3");
  for (const stands of ["making", "gone", "elsewhere", "error"] as const) assert.equal(halfWay([box({ setUp: undefined, stands })]), undefined, stands);
});

test("A size of the person's own is said as it is, on its row, its page and in what it costs, and stays the pick until they change it.", () => {
  assert.equal(specWords({ vcpus: 6, memMiB: 12_288 }).short, "6 cores, 12 GB");
  assert.equal(specWords({ vcpus: 1, memMiB: 1536 }).short, "1 core, 1.5 GB");
  assert.deepEqual(sizeWords("medium"), { cores: "4 cores", memory: "8 GB memory", short: "4 cores, 8 GB" });
  assert.equal(otherLine(other({ spec: { vcpus: 16, memMiB: 32_768 } })), "16 cores, 32 GB · Asleep");
  assert.equal(priceLine("pro", { vcpus: 16, memMiB: 32_768 }, false), "About 13.6¢ an hour while awake.");
  const page = ui("settings/Instabox.tsx");
  assert.match(page, /value=\{b\.size \?\? "own"\}/);
  assert.match(page, /b\.size \? \[\] : \[\{ value: "own" as const, label: specWords\(b\.spec\)\.short \}\]/);
  assert.match(page, /size !== "own" && size !== b\.size && box\("instabox\.size"/);
  // And how long it waits is what it was set to, not what one made here gets.
  assert.equal(idleHint(undefined), `After ${INSTABOX_IDLE_SEC / 60} minutes`);
  assert.equal(idleHint(600), "After 10 minutes");
  assert.equal(idleHint(60), "After 1 minute");
});

test("The steps, the title and what is said when it stops are those of a computer that was there already: woken, added and in the list, never made.", () => {
  assert.equal(makeWords("make", "this Mac"), "Making the computer");
  assert.equal(makeWords("make", "this Mac", true), "Waking the computer");
  assert.equal(makeWords("install", "this Mac", true), makeWords("install", "this Mac"));
  assert.match(ui("settings/Instabox.tsx"), /run\.there \? `Adding \$\{run\.name\}` : `Making \$\{run\.name\}`/);
  for (const kind of ["account", "card", "limit", "busy", "package", "other"] as const) assert.equal(fixFor({ kind, message: "x", boxId: "m_1" }, "mine", true).made, "mine is in your list. Finish it later, or forget it there.");
  assert.match(ui("settings/Instabox.tsx"), /\{problem\?\.command && <CommandBox text=\{problem\.command\} \/>\}/, "the line to run there, with Copy");
  assert.match(yoursLine(1, undefined), /what is on it stays as it is\.$/);
  assert.match(yoursLine(3, undefined), /the one you pick/);
  assert.match(yoursLine(1, true), /other people’s too\. Pick one that is yours\./);
});

test("Deleting a computer the person made themselves says that the whole of it goes.", () => {
  assert.equal(deleteLine([], true), "The whole computer goes, with all you have on it. This can’t be undone.");
  assert.equal(deleteLine(["Keel"], true), "Keel lives there. Move it home first.");
  assert.match(ui("settings/Instabox.tsx"), /\{deleteLine\(lives, b\.yours\)\}/);
});

test("The ways to add a computer share their lines, so buttons, links and Soon stand level whatever a card's note or menu is.", () => {
  const css = ui("settings/computers.css");
  assert.match(css, /\.lc-ways > \.lc-node \{[^}]*grid-row: span 5;\s*grid-template-rows: subgrid;/);
  assert.match(css, /\.lc-ways-b \{[^}]*place-items: center;/);
  const page = ui("settings/Computers.tsx");
  // Five parts in each, there or not: an icon, a name, a note, the button's place and the link's.
  assert.match(page, /<small>\{note\}<\/small>\s*<span className="lc-ways-b">\{children\}<\/span>\s*<span className="lc-ways-f">\{link\}<\/span>\s*<\/div>/);
  assert.equal(page.match(/<WayCard\b/g)?.length, 3);
  assert.equal(page.match(/\blink=\{/g)?.length, 3);
  // The card of a picture elsewhere is as it was.
  assert.match(ui("settings/pictures.css"), /\.lc-node \{\s*display: flex;/);
});

test("The classes of the Instabox screens are no other screen's: one that was the Inbox's too would have changed both.", () => {
  const classes = (css: string) => new Set([...css.matchAll(/\.(lc-ibx-[\w-]+)/g)].map((m) => m[1]));
  const inbox = classes(ui("inbox.css"));
  assert.deepEqual([...classes(ui("settings/instabox.css"))].filter((c) => inbox.has(c)), []);
});

test("Why one can't be used, and why its set-up stopped, are the engine's words, so the window says them in its own language.", () => {
  for (const field of ["InstaboxBox.why", "InstaboxOther.why", "InstaboxProblem.message", "InstaboxAccount.error", "InstaboxStep.fact"]) assert.match(field, LINERS);
  assert.doesNotMatch("InstaboxBox.name", LINERS, "a name stays as it is");
  // What its page answered comes by way of a field of the pop-up, where the build can't follow it.
  assert.match(ui("settings/Instabox.tsx"), /const refused = tr\(useEngine\(\(s\) => s\.instabox\?\.signInError\)\);/);
});

test("A GPU and the day a computer deletes itself are said on its row and its page, a price only where there is no GPU to add, and a bot is never sent to one without a word", () => {
  const spec = { vcpus: 8, memMiB: 16_384, gpus: 1, gpuType: "l4" };
  assert.equal(specWords(spec).short, "8 cores, 16 GB, L4 GPU");
  assert.equal(specWords({ ...spec, gpus: 2 }).short, "8 cores, 16 GB, 2 L4 GPUs");
  assert.equal(specWords({ ...spec, gpuType: undefined }).short, "8 cores, 16 GB, 1 GPU");
  for (const stays of [true, false]) assert.match(priceLine("pro", spec, stays), /^Billed by Instabox [^\d]*A GPU costs more\.$/);
  assert.equal(priceLine("pro", { vcpus: 8, memMiB: 16_384 }, false), priceLine("pro", "large", false));
  const now = new Date(2026, 11, 27, 10).getTime();
  assert.match(endsLine(new Date(2026, 11, 27, 14, 20).getTime(), now), /^Deletes itself at .*20/);
  assert.match(endsLine(new Date(2027, 0, 3, 14, 20).getTime(), now), /^Deletes itself on .*3.* at .*20/);
  assert.match(endsBots("mine", new Date(2027, 0, 3, 14, 20).getTime(), now), /^mine deletes itself on .*, with every bot there\.$/);
  const page = ui("settings/Instabox.tsx");
  assert.match(page, /a\.tier !== "free" && <small>\{priceLine\(a\.tier, o\.spec, o\.staysOn\)\}<\/small>/);
  assert.match(page, /o\.endsAt !== undefined && <small data-tone="warn">\{endsLine\(o\.endsAt\)\}/);
  assert.match(page, /b\.endsAt !== undefined && !still && <FactRow title=\{endsLine\(b\.endsAt\)\}/);
  assert.match(page, /disabled=\{!can \|\| Boolean\(b\.spec\.gpus\)\}/);
  assert.match(ui("bots/MoveBot.tsx"), /\{dir === "to" && <BotsEnd serverId=\{serverId\} \/>\}/);
  assert.match(ui("bots/NewBot.tsx"), /\{!edit && home !== herePlace && <BotsEnd serverId=\{home\} \/>\}/);
  assert.match(ui("settings/Computers.tsx"), /\{hasBots && <BotsEnd serverId=\{lives \|\| undefined\} \/>\}/);
});

test("One that runs another computer's sessions is taken over by one press that says what it ends, in the pop-up and on its page, and one that lost touch is linked again.", () => {
  const fix = fixFor({ kind: "taken", message: "Another computer uses it for sessions.", boxId: "m_1" }, "mine", true);
  assert.deepEqual(fix, { line: "Another computer uses it for sessions.", made: "Use it here, and that one can’t any more. What is on it stays.", label: "Use it here", do: "take" });
  const dialog = ui("settings/Instabox.tsx");
  assert.match(dialog, /finish\(problem\.boxId!, fix\.do === "take"\)/);
  assert.match(dialog, /rpcMac\("instabox\.finish", \{ id, \.\.\.\(take \? \{ take: true as const \} : \{\}\), \.\.\.\(saidFor\.current \? yes : \{\}\) \}\)/);
  assert.match(dialog, /b\.apart && !still && <ActionRow title=\{apartWords\(b\.apart, os\.here\)\.line\}/);
  assert.match(ui("settings/Computers.tsx"), /rpcMac\("instabox\.finish", \{ id: b\.id, \.\.\.\(b\.apart === "taken" \? \{ take: true as const \} : \{\}\) \}\)/);
  assert.match(ui("settings/Computers.tsx"), /x\.box\?\.apart \? apartWords\(x\.box\.apart, os\.here\)\.short/);
  assert.equal(apartWords("taken", "this Mac").action, "Use it here");
  assert.deepEqual([apartWords("lost", "this Mac").line, apartWords("lost", "this Mac").action], ["It isn’t linked to this Mac any more.", "Link it again"]);
  assert.deepEqual(fixFor({ kind: "gone", message: "x", boxId: "m_1" }, "mine", true), { line: "x", made: "Forget it in your list.", label: "Close", do: "none" });
});

test("Forget says which keys the computer was given and what becomes of them, and wakes one that sleeps only by a press that says so.", () => {
  const keys = keysGiven({ endpoints: ["ep1", "gone"], opencodeGo: true }, [{ id: "ep1", label: "My endpoint" }]);
  assert.deepEqual(keys, ["My endpoint", "gone", "your OpenCode Go key"]);
  assert.equal(forgetKeys(["A"], false, false), "Forget also removes what it was given: A.");
  assert.equal(forgetKeys(["A", "B"], true, true), "It sleeps, so what it was given stays on it: A and B.");
  assert.match(forgetKeys(["A"], true, false), /^What it was given stays on it: A\. .*revoke these at each provider too\.$/);
  const leaving = ui("settings/Instabox.tsx").slice(ui("settings/Instabox.tsx").indexOf("export function BoxLeaving"));
  assert.match(leaving, /const wakes = kept && sleeps\(b\) && !rests\(b\);/);
  assert.match(leaving, /onClick=\{sured\(\(\) => drop\(true\)\)\}>\s*Wake it and remove them/);
  assert.equal(leaving.match(/drop\(true\)/g)?.length, 1);
  assert.match(leaving, /onAct=\{\(\) => \(gone\.length && !live\.length \? setAsking\(true\) : keys\.length \? setSure\(performance\.now\(\)\) : forget\.press\(\(\) => drop\(\)\)\)\}/);
  assert.match(ui("settings/Instabox.tsx"), /o\.keys && <small data-tone="warn">Your keys are still on it: /);
});

test("In a workspace with others, using a computer there or making one says that they may be able to open it, but for one Instabox says is private.", () => {
  assert.match(SHARED_OPEN, /People in your workspace may be able to open it/);
  assert.equal(otherLine(other({ private: true }), true), "4 cores, 8 GB · Asleep · Only you can open it");
  assert.equal(otherLine(other({ private: true })), "4 cores, 8 GB · Asleep");
  const page = ui("settings/Instabox.tsx");
  assert.match(page, /a\.shared && others\.some\(\(o\) => !o\.private\) && <p className="lc-ibx-p">\{SHARED_OPEN\}/);
  assert.equal(page.match(/\{SHARED_OPEN\}/g)?.length, 2, "before Use it, and in New computer");
});
