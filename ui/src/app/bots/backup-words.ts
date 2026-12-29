/*
  What the app says about the backups this Mac keeps of bots that live on a server (contracts/src/servers.ts BotBackup): the row in Where
  bots live, a bot's line on the page it opens, and what Forget and Wake it here would bring back, and from when. No React and no alias
  imports, so plain Node can test it (engine/test/servers-ui-backups.test.ts).
*/
import type { Bot, BotBackup, ServerBot } from "../../../../contracts/src/index.ts";
import { locale, tr } from "../lang.ts";
import { agoWords, few, goneFrom } from "./server-words.ts";
import { clockOf } from "./wake-words.ts";

export type Said = { text: string; tone?: "warn" };
const MOMENT_MS = 60_000;
/** A backup this many days old or more has likely missed what the bot did since. */
const OLD_DAYS = 2;

const startOfDay = (ms: number) => new Date(new Date(ms).setHours(0, 0, 0, 0)).getTime();
/** How many calendar days ago that was: yesterday evening is one, however few hours. Rounded, as a day may have 23 hours or 25. */
const daysAgo = (at: number, now: number) => Math.round((startOfDay(now) - startOfDay(at)) / 86_400_000);
/** "26 December", with the year where it is another one. */
const dateOf = (at: number, now: number) => new Date(at).toLocaleDateString(locale("en-GB"), { day: "numeric", month: "long", ...(new Date(at).getFullYear() !== new Date(now).getFullYear() ? { year: "numeric" } : {}) });

/** "today at 14:05", "yesterday at 14:05", "26 December". */
export function backupWhen(at: number, now: number): string {
  const n = daysAgo(at, now);
  return n === 0 ? `today at ${clockOf(at)}` : n === 1 ? `yesterday at ${clockOf(at)}` : dateOf(at, now);
}
/** "24 December, 5 days ago" of one that is old, or as above. */
const agoWhen = (at: number, now: number) => (daysAgo(at, now) >= OLD_DAYS ? `${dateOf(at, now)}, ${daysAgo(at, now)} days ago` : backupWhen(at, now));
/** The same where it is said how things stand now: one just made is "a moment ago". */
const standsWhen = (at: number, now: number) => (at <= now && now - at < MOMENT_MS ? agoWords(at, now) : backupWhen(at, now));

type Who = { id: string; name: string; face: Bot["face"] };
/** A list read this soon after a move got there may be from before it. */
const JUST_MS = 60_000;
type Asked = { serverId: string; /** What it listed since this window opened: none is an answer too, and unset is none yet. */ there?: readonly ServerBot[]; /** What it listed last, as this Mac kept it (BotServer.bots), and when it was last heard. */ last?: readonly ServerBot[]; lastAt?: number; bots: readonly Pick<Bot, "id" | "name" | "face" | "lives" | "retired">[]; backups?: readonly BotBackup[]; now: number };
/**
  Who lives on a server, by its own word, and who doesn't any more though this Mac still has them: moved or made there, and deleted there since,
  or the server was set up afresh. While it hasn't said anything yet, all that this Mac knows of live there: a server out of reach loses nobody.
*/
export function whoIsThere(o: Asked): { live: (Who & { now?: ServerBot["now"] })[]; gone: Who[] } {
  const heard = o.there ?? o.last;
  const listed = (id: string) => Boolean(heard?.some((b) => b.id === id));
  const known = o.bots.filter((b) => !b.retired);
  const moved = known.filter((b) => b.lives?.on === o.serverId && b.lives.state === "gone" && !listed(b.id));
  // One that moved after that list was read isn't in it, and is there all the same.
  const since = o.there ? o.now : (o.lastAt ?? 0);
  const left = heard ? moved.filter((b) => since - b.lives!.at > JUST_MS) : [];
  const made = (o.backups ?? []).filter((b) => b.serverId === o.serverId && b.at !== undefined && !listed(b.botId) && !known.some((x) => x.id === b.botId)).map((b) => ({ id: b.botId, name: b.name, face: b.face }));
  const who = (b: Who): Who => ({ id: b.id, name: b.name, face: b.face });
  return { live: [...(heard ?? []).map((b) => ({ ...who(b), now: b.now })), ...moved.filter((b) => !left.includes(b)).map(who), ...(heard ? [] : made)], gone: [...left.map(who), ...(heard ? made : [])] };
}

/** A bot on a server, with what this Mac has of it. `moved`: when it moved there from here. `soon`: its first backup may only not have had its time yet. `gone`: that server doesn't have it any more. */
export type Copy = Who & Pick<BotBackup, "at" | "error" | "copying"> & { moved?: number; soon?: true; gone?: true };
/** How long after a move its first backup is only on its way. */
const FIRST_MS = 10 * 60_000;
/** The bots of a server that have a backup here or should, and then those it doesn't have any more. Not one still on its way there, nor one that runs here too. */
export function copiesOf(o: Asked & { backups: readonly BotBackup[]; linked: boolean }): Copy[] {
  const { live, gone } = whoIsThere(o);
  const row = (b: Who, is?: "gone"): Copy => {
    const c = o.backups.find((x) => x.serverId === o.serverId && x.botId === b.id);
    const moved = o.bots.find((x) => x.id === b.id)?.lives?.at;
    const soon = !is && !c?.error && c?.at === undefined && (moved === undefined ? o.linked : o.now - moved < FIRST_MS);
    return { id: b.id, name: b.name, face: b.face, ...(c?.at !== undefined ? { at: c.at } : {}), ...(c?.error && !is ? { error: c.error } : {}), ...(c?.copying && !is ? { copying: true as const } : {}), ...(moved !== undefined ? { moved } : {}), ...(soon ? { soon } : {}), ...(is ? { gone: true as const } : {}) };
  };
  return [...live.filter((b) => !o.bots.some((x) => x.id === b.id && !x.retired && !x.lives)).map((b) => row(b)), ...gone.map((b) => row(b, "gone"))];
}

/** The second line of Backups on this Mac: who the server doesn't have any more, who has no new backup, or else when all of them were backed up, by the oldest. */
export function backupsLine(list: readonly Copy[], server: string, now: number): Said {
  if (list.some((b) => b.copying)) return { text: "Copying now…" };
  const gone = list.filter((b) => b.gone);
  if (gone.length) return { text: goneFrom(gone.map((b) => b.name), server), tone: "warn" };
  const behind = list.filter((b) => b.error || b.at === undefined);
  const tone = behind.every((b) => b.soon) ? undefined : ("warn" as const);
  if (behind.length > 1) return { text: behind.every((b) => b.at === undefined) ? `${few(behind.map((b) => b.name))} have no backup yet` : `${few(behind.map((b) => b.name))} have no new backup`, ...(tone && { tone }) };
  if (behind.length) {
    const [{ name, at }] = behind;
    return { text: at === undefined ? `${name} has no backup yet` : `${name} has none since ${daysAgo(at, now) === 0 ? clockOf(at) : backupWhen(at, now)}`, ...(tone && { tone }) };
  }
  const times = list.map((b) => b.at!);
  const [oldest, newest] = [Math.min(...times), Math.max(...times)];
  const when = standsWhen(oldest, now);
  if (list.length === 1) return { text: `Backed up ${when}` };
  if (daysAgo(oldest, now) === daysAgo(newest, now)) return { text: list.length === 2 ? `Both backed up ${when}` : `All ${list.length} backed up ${when}` };
  return { text: list.length === 2 ? `Both backed up, the older one ${when}` : `All ${list.length} backed up, the oldest ${when}` };
}

/** A bot's line on the page of its server's backups. */
export function backupLine(b: Pick<Copy, "at" | "error" | "copying" | "moved" | "soon" | "gone">, server: string, now: number): Said {
  if (b.copying) return { text: "Copying now…" };
  if (b.gone) return { text: b.at !== undefined ? `Not on ${server} any more. Backed up ${backupWhen(b.at, now)}.` : b.moved !== undefined ? `Not on ${server} any more. The copy here is from before it moved, ${backupWhen(b.moved, now)}.` : `Not on ${server} any more.`, tone: "warn" };
  if (b.error) return { text: `${b.at === undefined ? "Not backed up yet." : `Last backed up ${standsWhen(b.at, now)}.`} ${tr(b.error)}`, tone: "warn" };
  return b.at === undefined ? { text: "Not backed up yet", ...(b.soon ? {} : { tone: "warn" as const }) } : { text: `Backed up ${standsWhen(b.at, now)}` };
}

/** Why Back up now can't be pressed: nothing is copied from a server that doesn't answer, and one at Instabox isn't woken for it. */
export function backupHeld(server: string, stands: "away" | "asleep" | "gone" | "none"): string {
  if (stands === "none") return `No bots live on ${server} now.`;
  if (stands === "gone") return `${server} was deleted, so nothing more can be copied from it.`;
  return stands === "asleep" ? `${server} is asleep. Its bots are copied once it is awake.` : `${server} can't be reached now. Its bots are copied once it answers.`;
}

/** Under a bot's name in Forget: what would wake here, and from when. `at`: its newest backup's; `moved`: when it moved away, which is how old the only other copy is. */
export function wakesFrom(o: { at?: number; moved?: number }, now: number): Said | undefined {
  if (o.at !== undefined) return { text: `Backup from ${agoWhen(o.at, now)}`, ...(daysAgo(o.at, now) >= OLD_DAYS ? { tone: "warn" as const } : {}) };
  return o.moved === undefined ? undefined : { text: `No backup. The copy from before it moved, ${backupWhen(o.moved, now)}`, tone: "warn" };
}

/** Beside Wake it here, for a bot whose server has it no more: which copy that is. `here`: this computer, as a sentence begins. */
export function copyHere(o: { at?: number; moved?: number }, here: string, now: number): string {
  if (o.at === undefined) return o.moved === undefined ? `${here} still has it as it was before it moved` : `${here} still has it as it was before it moved, ${backupWhen(o.moved, now)}`;
  return `${here} has its backup from ${agoWhen(o.at, now)}`;
}

/** What deleting a bot here takes with it, for one that lives nowhere any more. `chat`: this Mac has its chat from before it moved, and not only backups. */
export function goesForGood(o: { chat: boolean; backups: boolean }, here: string): string {
  if (!o.chat) return `Its backups on ${here} go for good. There is no other copy of it.`;
  return o.backups ? `Its chat, job and memory on ${here} go for good, and its backups with them.` : `Its chat, job and memory on ${here} go for good.`;
}

/** What has the keyboard once a row's button did its work and went with it: the button of the row now in its place or of the next below that has one, else the first of the rest that can be pressed. */
export function keysAfter<T>(rows: readonly (T | undefined)[], at: number, rest: readonly (T | undefined)[]): T | undefined {
  return [...rows.slice(at), ...rest].find((x) => x !== undefined);
}

/** Below the picks: who has to be connected to Telegram again once it wakes here. */
export function tokenWords(names: readonly string[]): string {
  if (!names.length) return "";
  return names.length === 1 ? `${names[0]} needs its Telegram token again.` : `${few(names)} need their Telegram tokens again.`;
}
