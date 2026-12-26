// Instabox's screens in the app (ui/src/app/settings/instabox-words.ts, Instabox.tsx, InstaboxParts.tsx): the rules by plain Node, and
// where the warning about bots stands read from the source as written, as the other ui tests do.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { InstaboxAccount, InstaboxBox, InstaboxState } from "../../contracts/src/instabox.ts";
import { INSTABOX_IDLE_SEC } from "../../contracts/src/instabox.ts";
import { BOTS_WARN, botsWhy, boxFoot, boxLine, boxName, boxOf, boxState, deleteLine, firstForm, fixFor, freshName, fullLine, lateLine, priceLine, takesBots, warnBots, withBoxes, withStays } from "../../ui/src/app/settings/instabox-words.ts";
import { lineState } from "../../ui/src/app/settings/environments.ts";
import { forgetGoneWords, serverLine } from "../../ui/src/app/bots/server-words.ts";

const ui = (p: string) => readFileSync(fileURLToPath(new URL(`../../ui/src/app/${p}`, import.meta.url)), "utf8");
const pro: InstaboxAccount = { by: "key", tier: "pro", staysOn: true, sizes: ["small", "medium", "large"], at: 0 };
const free: InstaboxAccount = { by: "key", tier: "free", staysOn: false, sizes: ["medium"], max: 1, have: 0, at: 0 };
const box = (o: Partial<InstaboxBox> = {}): InstaboxBox => ({ id: "m_1", name: "cloud", size: "medium", staysOn: false, stands: "awake", computerId: "c1", serverId: "s1", setUp: true, createdAt: 0, ...o });
const state = (account: InstaboxAccount | undefined, boxes = [box()]): InstaboxState => ({ ...(account ? { account } : {}), boxes, signIn: false });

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
  assert.match(ui("settings/Instabox.tsx"), /actions: full \? \(\s*<SmallButton onClick=\{openHome\}>Open Instabox<\/SmallButton>/);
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
  assert.match(ui("Home.tsx"), /disabled=\{elsewhere\(box\)\} note=\{elsewhere\(box\) \? box\.why/);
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
  assert.match(page, /onAct=\{\(\) => forget\.press\(\(\) => run\("instabox\.forget"/);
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
  assert.match(ui("bots/BotPlaces.tsx"), /\{forgetting && link !== "connected" && <ForgetServer server=\{server\} box=\{box\}/);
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
  assert.equal(lateLine({ size: "medium", staysOn: true }, pro), "Instabox made it after you pressed Stop. About $25 a month, on Instabox’s bill.");
  assert.equal(lateLine({ size: "medium", staysOn: false }, pro), "Instabox made it after you pressed Stop. About 3.4¢ an hour while awake.");
  assert.equal(lateLine({ size: "medium", staysOn: false }, undefined), "Instabox made it after you pressed Stop.");
  const parts = ui("settings/InstaboxParts.tsx");
  assert.match(parts, /filter\(\(id\) => !told\.includes\(id\)\)/);
  assert.match(ui("App.tsx"), /<InstaboxLate \/>/);
  assert.match(ui("settings/Computers.tsx"), /x\.box\?\.late \? "Made after you stopped"/);
  assert.match(ui("settings/Instabox.tsx"), /if \(late\) void rpcMac\("instabox\.seen", \{ id: b\.id \}\)/);
});
