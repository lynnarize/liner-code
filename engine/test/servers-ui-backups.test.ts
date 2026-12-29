/*
  Backups on this Mac of bots that live on a server, their words (ui/src/app/bots/backup-words.ts): the row in Where bots live, a bot's line on
  the page behind it, what Forget and Wake it here would bring back and from when, and the rules of the screens a test can hold by reading them.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Bot, BotBackup, Item, ServerBot } from "../../contracts/src/index.ts";
import { backupHeld, backupLine, backupsLine, backupWhen, copiesOf, copyHere, goesForGood, keysAfter, tokenWords, wakesFrom, whoIsThere, type Copy } from "../../ui/src/app/bots/backup-words.ts";
import { afterEnd } from "../../ui/src/app/bots/chat-lines.ts";
import { forgetAnywayWords, forgetEmptyWords, forgetGoneWords } from "../../ui/src/app/bots/server-words.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const at = (d: number, h = 14, m = 5, month = 11) => new Date(2026, month, d, h, m).getTime();
const now = at(29, 18, 0);
const face = { shape: "ghost", tint: "ink" } as Bot["face"];
const copy = (name: string, o: Partial<Copy> = {}): Copy => ({ id: name.toLowerCase(), name, face, ...o });

test("When a backup is from is today or yesterday with the time, and else the date, by the calendar and not by hours", () => {
  assert.equal(backupWhen(at(29), now), "today at 14:05");
  assert.equal(backupWhen(at(28, 23, 50), at(29, 0, 10)), "yesterday at 23:50", "twenty minutes ago, and yesterday");
  assert.equal(backupWhen(at(26), now), "26 December");
  assert.equal(backupWhen(new Date(2025, 11, 30, 9).getTime(), now), "30 December 2025");
  assert.equal(backupWhen(at(31), now), "31 December", "the clock was set back since: the date, and never so many days ago");
});

test("The row says when all of a server's bots were backed up, by the oldest, and names the one that has no new backup", () => {
  assert.deepEqual(backupsLine([copy("Nova", { at: at(29) }), copy("Keel", { at: at(29, 14, 9) })], "harbor", now), { text: "Both backed up today at 14:05" });
  assert.deepEqual(backupsLine([copy("Nova", { at: at(29) })], "harbor", now), { text: "Backed up today at 14:05" });
  assert.deepEqual(backupsLine([copy("Nova", { at: now - 5000 })], "harbor", now), { text: "Backed up a moment ago" });
  assert.deepEqual(backupsLine([copy("Nova", { at: at(29) }), copy("Keel", { at: at(28) })], "harbor", now), { text: "Both backed up, the older one yesterday at 14:05" });
  assert.deepEqual(backupsLine([copy("A", { at: at(29) }), copy("B", { at: at(29) }), copy("C", { at: at(26) })], "harbor", now), { text: "All 3 backed up, the oldest 26 December" });
  assert.deepEqual(backupsLine([copy("Nova", { at: at(29) }), copy("Keel", { at: at(26), error: "This Mac's disk is full." })], "harbor", now), { text: "Keel has none since 26 December", tone: "warn" });
  assert.deepEqual(backupsLine([copy("Keel", { at: at(29), error: "x" })], "harbor", now), { text: "Keel has none since 14:05", tone: "warn" });
  assert.deepEqual(backupsLine([copy("Nova", { at: at(29) }), copy("Keel")], "harbor", now), { text: "Keel has no backup yet", tone: "warn" });
  assert.deepEqual(backupsLine([copy("Nova", { at: at(26), error: "x" }), copy("Keel")], "harbor", now), { text: "Nova and Keel have no new backup", tone: "warn" });
  assert.deepEqual(backupsLine([copy("Nova", { error: "x" }), copy("Keel")], "harbor", now), { text: "Nova and Keel have no backup yet", tone: "warn" }, "none ever, so no new one either");
  assert.deepEqual(backupsLine([copy("Nova", { soon: true }), copy("Keel", { soon: true })], "harbor", now), { text: "Nova and Keel have no backup yet" }, "just moved, and nothing is wrong");
  assert.deepEqual(backupLine({ soon: true }, "harbor", now), { text: "Not backed up yet" });
  assert.deepEqual(backupsLine([copy("Nova", { at: at(29) }), copy("Keel", { copying: true })], "harbor", now), { text: "Copying now…" });
});

test("A bot's line on the page says when it was last backed up, and after a failure why the last try came to nothing", () => {
  assert.deepEqual(backupLine({ at: at(29) }, "harbor", now), { text: "Backed up today at 14:05" });
  assert.deepEqual(backupLine({ at: at(26), error: "This Mac's disk is full." }, "harbor", now), { text: "Last backed up 26 December. This Mac's disk is full.", tone: "warn" });
  assert.deepEqual(backupLine({ error: "Update Liner Code on harbor first, then it can be backed up." }, "harbor", now), { text: "Not backed up yet. Update Liner Code on harbor first, then it can be backed up.", tone: "warn" });
  assert.deepEqual(backupLine({ at: at(26), error: "x", copying: true }, "harbor", now), { text: "Copying now…" });
  assert.match(backupHeld("harbor", "away"), /^harbor can't be reached now\./);
  assert.match(backupHeld("cloud", "asleep"), /^cloud is asleep\. Its bots are copied once it is awake\.$/);
});

const lives = (state: "gone" | "leaving", since = 1) => ({ on: "s1", name: "harbor", state, moveId: "m", at: since }) as const;
const bots = [{ id: "nova", name: "Nova", face, lives: lives("gone") }, { id: "gull", name: "Gull", face, lives: lives("leaving") }, { id: "pilot", name: "Pilot", face }] as Bot[];
const backups: BotBackup[] = [{ serverId: "s1", botId: "nova", name: "Nova", face, at: 5 }, { serverId: "s1", botId: "keel", name: "Keel", face, at: 6 }, { serverId: "s1", botId: "pilot", name: "Pilot", face, at: 7 }, { serverId: "s2", botId: "rex", name: "Rex", face, at: 8 }];
const listed = (...names: string[]) => names.map((n) => ({ id: n.toLowerCase(), name: n, face, now: "idle", groupIds: [] })) as ServerBot[];
const rows = (o: { there?: ServerBot[]; last?: ServerBot[]; lastAt?: number; linked: boolean }) => copiesOf({ serverId: "s1", bots, backups, now, ...o }).map((b) => [b.id, b.at, b.gone ?? false]);

test("The page has the bots that live on the server, those made there while it can't be asked too, and none that is on its way or runs here", () => {
  assert.deepEqual(rows({ linked: false }), [["nova", 5, false], ["keel", 6, false]], "it has said nothing yet, so nobody is missing");
  assert.deepEqual(rows({ last: listed("Nova", "Keel", "Mole"), linked: false }), [["nova", 5, false], ["keel", 6, false], ["mole", undefined, false]], "out of reach, it lists what it had last: one made there with no backup as well");
  assert.deepEqual(copiesOf({ serverId: "s3", bots, backups, linked: true, now }), []);
  const soon = copiesOf({ serverId: "s1", bots, backups: [], there: listed("Nova", "Mole"), linked: true, now });
  assert.deepEqual(soon.map((b) => [b.id, b.soon ?? false]), [["nova", false], ["mole", true]], "one that moved long ago and has none is not only late");
});

test("A server that answers without a bot this Mac still has doesn't have it any more, one with none at all included, and none is shown as living there", () => {
  assert.deepEqual(rows({ there: listed("Nova", "Mole", "Pilot"), linked: true }), [["nova", 5, false], ["mole", undefined, false], ["keel", 6, true]], "Keel was deleted there");
  assert.deepEqual(rows({ there: [], linked: true }), [["nova", 5, true], ["keel", 6, true]], "set up afresh: none is an answer, and not no answer yet");
  const who = whoIsThere({ serverId: "s1", bots, backups, there: [], now });
  assert.deepEqual([who.live, who.gone.map((b) => b.id)], [[], ["nova", "keel"]]);
  const moved = [{ ...bots[0], lives: lives("gone", now - 5000) }] as Bot[];
  assert.deepEqual(whoIsThere({ serverId: "s1", bots: moved, there: [], now }).live.map((b) => b.id), ["nova"], "a list from right before it got there loses nobody");
  assert.deepEqual(whoIsThere({ serverId: "s1", bots, last: listed("Mole"), lastAt: now, now }).gone.map((b) => b.id), ["nova"], "also as this Mac kept its last word, from after the move");
  assert.deepEqual(backupsLine([copy("Nova", { at: at(29) }), copy("Reef", { at: at(29), gone: true })], "harbor", now), { text: "Reef isn't on harbor any more", tone: "warn" });
  assert.deepEqual(backupLine({ at: at(29), gone: true }, "harbor", now), { text: "Not on harbor any more. Backed up today at 14:05.", tone: "warn" });
  assert.deepEqual(backupLine({ moved: at(22), gone: true }, "harbor", now), { text: "Not on harbor any more. The copy here is from before it moved, 22 December.", tone: "warn" });
  const words = forgetEmptyWords("Nothing on it is removed.", "harbor", ["Reef"], ["Reef"]);
  assert.equal(words, "Nothing on it is removed. Reef isn't on harbor any more. Here Reef goes on from its newest backup. What came after that is lost.");
  assert.doesNotMatch(words, /can't be reached/);
  assert.match(goesForGood({ chat: true, backups: true }, "this Mac"), /and its backups with them\.$/);
  assert.match(goesForGood({ chat: false, backups: true }, "this Mac"), /There is no other copy of it\.$/);
  const card = ui("bots/BotPlaces.tsx");
  assert.match(card, /const bots = live\.map\(/);
  assert.match(card, /setForgetting\(link !== "connected" \? "picks" : emptied \? "emptied" : "plain"\)/, "decided at the press, as the bots wake one by one while it goes");
  const page = ui("bots/ServerPage.tsx");
  assert.match(page, /onClick=\{\(\) => setSure\(true\)\}>\s*Take it off the list/, "it asks first, as its backups go too");
  assert.match(page, /"Read the chat from before it moved"/);
});

test("While a server is copied the button keeps the keyboard, and while one is forgotten its pop-up can't be closed", () => {
  const page = ui("bots/Backups.tsx");
  assert.match(page, /disabled=\{Boolean\(held\) \|\| !list\?\.length\} aria-disabled=\{copying \|\| undefined\}/);
  assert.match(page, /if \(copying\) return;/);
  assert.match(ui("bots/ForgetServer.tsx"), /<Dialog onClose=\{onClose\} locked=\{busy\}/);
  const places = ui("bots/BotPlaces.tsx");
  assert.match(places, /onClose=\{\(e\) => e\.target === e\.currentTarget && closedByBrowser\(\)\}/, "a pop-up over Where bots live closes alone");
  assert.match(places, /onCancel=\{\(e\) => e\.target === e\.currentTarget && /);
});

test("After a row was woken or deleted the keyboard goes on at the next one's button, else at Back up now, else at the way back", () => {
  assert.equal(keysAfter(["nova", undefined, "reef"], 1, ["now", "back"]), "reef", "the row in its place has none, the one after it does");
  assert.equal(keysAfter(["nova"], 1, ["now", "back"]), "now", "the last one went");
  assert.equal(keysAfter([], 0, [undefined, "back"]), "back", "none lives there, so there is nothing to back up");
  const page = ui("bots/Backups.tsx");
  assert.match(page, /onAct=\{\(\) => \(acted\.current = \{ id: b\.id, at \}\)\}/);
  assert.match(page, /keysAfter\(rows, was\.at, \[[^\n]*lc-bkp-foot[^\n]*lc-pl-back[^\n]*\]\)\?\.focus\(\)/);
  assert.match(page, /done\(\(\) => act\(\(\) => rpc\("bots\.remove"/, "once the question has closed and given the keyboard back");
});

test("A line written into a turn after it ended stands under how the turn ended", () => {
  const base = { turn: 1 };
  const turn = (seconds?: number) => ({ ...base, id: "t", kind: "turn", at: 1000, agent: "a", model: "m", status: "stopped", ...(seconds !== undefined ? { seconds } : {}) }) as Item;
  const line = (id: string, when: number, what = "note") => ({ ...base, id, kind: "botline", what, at: when, text: "x" }) as Item;
  const said = { ...base, id: "s", kind: "text", at: 2000, text: "Counting" } as Item;
  assert.deepEqual([...afterEnd([turn(5), said, line("in", 3000), line("a", 9000), line("b", 9500)])].sort(), ["a", "b"], "and one from while it went stays where it was");
  assert.deepEqual([...afterEnd([turn(), said, line("a", 9000)])], ["a"], "a turn cut by a backup says no length");
  assert.deepEqual([...afterEnd([turn(), said, line("m", 2500, "sent")])], [], "what the bot wrote to another is the turn's own");
  assert.match(ui("Timeline.tsx"), /const since = afterEnd\(items\);\s*const at = blocks\.findIndex\(\(b\) => since\.has\(b\.key\)\);/);
});

test("Forget says for each bot from when the copy is that would wake, in the warning colour once it is old or from before it moved", () => {
  assert.deepEqual(wakesFrom({ at: at(29), moved: at(22) }, now), { text: "Backup from today at 14:05" });
  assert.deepEqual(wakesFrom({ at: at(28) }, now), { text: "Backup from yesterday at 14:05" });
  assert.deepEqual(wakesFrom({ at: at(24, 23) }, now), { text: "Backup from 24 December, 5 days ago", tone: "warn" });
  assert.deepEqual(wakesFrom({ moved: at(22) }, now), { text: "No backup. The copy from before it moved, 22 December", tone: "warn" });
  assert.equal(wakesFrom({}, now), undefined);
  assert.equal(copyHere({ at: at(24), moved: at(22) }, "This Mac", now), "This Mac has its backup from 24 December, 5 days ago");
  assert.equal(copyHere({ moved: at(22) }, "This PC", now), "This PC still has it as it was before it moved, 22 December");
  assert.equal(tokenWords([]), "");
  assert.equal(tokenWords(["Shop"]), "Shop needs its Telegram token again.");
  assert.equal(tokenWords(["Shop", "Desk"]), "Shop and Desk need their Telegram tokens again.");
});

test("Forget's words say that each bot goes on from its newest backup and what is lost, and without any backup what they always said", () => {
  assert.equal(forgetAnywayWords("harbor", 2, [], ["Nova", "Keel"]), "harbor can't be reached, so nothing there is stopped: if it still runs, its bots go on there. Here each one goes on from its newest backup. What came after that is lost.");
  assert.match(forgetAnywayWords("harbor", 1, ["Mole"], ["Nova"]), /Mole and any other bot on it go on there\. Here Nova goes on from its newest backup\. What came after that is lost\.$/);
  assert.match(forgetAnywayWords("harbor", 1, []), /The copy here is from before it moved\./);
  assert.equal(forgetGoneWords("cloud", 1, ["Mole"], ["Nova"]), "cloud was deleted at Instabox, so nothing runs there any more. Mole had no copy here and went with it. Here Nova goes on from its newest backup. What came after that is lost.");
});

test("The screens keep the row while a server can't be reached, say nothing before the engine did, and stay open with the reason when Forget is refused", () => {
  const card = ui("bots/BotPlaces.tsx");
  assert.match(card, /<BackupsRow server=\{server\} onOpen=\{onBackups\} \/>\s*\{!lost && \(\s*<button type="button" className="lc-pl-hr l-focus" data-row="" data-to="tools"/, "over Sign-ins and keys, and whether or not it is lost");
  const page = ui("bots/Backups.tsx");
  assert.match(page, /asked\.backups && copiesOf\(/);
  assert.match(page, /if \(!list\?\.length\) return null;/);
  assert.match(page, /rpcMac\("servers\.backUp", \{ id \}\)/, "the Mac's own engine, also from a server's window");
  const forget = ui("bots/ForgetServer.tsx");
  assert.match(forget, /\(e: unknown\) => \(setBusy\(false\), setError\(/);
  assert.match(forget, /role="alert"/);
  assert.match(forget, /const all = \[\.\.\.mine, \.\.\.coming, \.\.\.backed\]/, "one made there with a backup is picked for as well");
  const engine = ui("engine.ts");
  assert.match(engine, /case "server\.backups":\s*backupsAt\+\+;\s*return set\(\{ backups: e\.backups \}\);/);
  assert.match(engine, /rpcMac\("servers\.backups", \{\}\)/);
  for (const f of ["bots/Places.tsx", "bots/ServerPage.tsx"]) assert.match(ui(f), /copyHere\(\{ at, moved/, f);
});
