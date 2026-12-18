/*
  How a group chat stands and what its parts say (BotGroup: 1 to 6 bots, the first leading, and maybe the helper), worked out
  from the engine's state alone: which groups the Bots list shows, the line under a group's name, how each row of the plan card
  and each piece of the group's work stands, who the @ menu offers, and the words of the box while a plan waits or the group is
  held. No React and no alias imports here, so plain Node can test it (engine/test/bots-groups-ui.test.ts).
*/
import type { Bot, BotGroup, BotTask, GroupPlan, GroupRow, Thread } from "../../../../contracts/src/index.ts";
import { GROUP_BETWEEN_MAX, GROUP_BOTS_MAX, membersOf, rowKey } from "../../../../contracts/src/bots.ts";
import { botAsks, botById, jobLine, liveBots, taskWords } from "./words.ts";

/** The groups the Bots list shows: not the ended ones, whose work stays under Sessions (Undo brings one back). */
export const liveGroups = (groups: readonly BotGroup[]) => groups.filter((g) => !g.ended);
/** A group by id, an ended one included, for the words on its old work. */
export const groupById = (groups: readonly BotGroup[], id: string | undefined) => (id ? groups.find((g) => g.id === id) : undefined);
/** The group whose chat this is (Thread.room). */
export const groupOfChat = (groups: readonly BotGroup[], chat: Pick<Thread, "id" | "room"> | undefined) => (chat?.room ? groups.find((g) => g.id === chat.room) : undefined);

/** The group's work, every plan's. */
export const groupTasks = (g: Pick<BotGroup, "id">, tasks: readonly BotTask[]) => tasks.filter((t) => t.groupId === g.id);
/** What names a piece of the group's work the way rowKey names a row: its bot's id, or "helper". */
export const taskKey = (t: Pick<BotTask, "botId" | "helper">) => (t.helper ? "helper" : t.botId);
/** The newest of these: Try again makes a new piece for the same row, and the newest is the one that stands. */
const newest = (tasks: readonly BotTask[]) => tasks.reduce<BotTask | undefined>((a, t) => (!a || t.createdAt >= a.createdAt ? t : a), undefined);
/**
  The piece a task carries on, by its key (engine/src/bot-groups.ts): a row's piece is `g-<plan>-<rowKey>`, each Try again adds
  `-again`, and Use a helper adds `-helper` to the piece it takes over. With the `-again`s taken off, a row's own pieces share
  one name, and a piece handed to the helper has its bot's row's name with `-helper`: the helper's flag alone would mix the
  helper's own row with every piece it took over. A task with no key (older ones) goes by whose it is.
*/
export const pieceOf = (t: Pick<BotTask, "key" | "botId" | "helper">) => (t.key ? t.key.replace(/(?:-again)+$/, "") : taskKey(t));
/** The names a row's own pieces and the piece a helper took over from it carry; a plan started before members named the lead's row "lead". */
const rowPieces = (plan: Pick<GroupPlan, "id">, row: Pick<GroupRow, "who" | "botId">, t: Pick<BotTask, "key" | "botId" | "helper">, suffix = "") => {
  if (!t.key) return !suffix && taskKey(t) === rowKey(row);
  const p = pieceOf(t);
  return p === `g-${plan.id}-${rowKey(row)}${suffix}` || (row.who === "bot" && p === `g-${plan.id}-lead${suffix}` && t.botId === row.botId);
};
/** The piece of work a row of this plan became at Start, if it did: the newest of its own, as Try again makes another for the same row. */
export const rowTask = (g: Pick<BotGroup, "id">, plan: Pick<GroupPlan, "id">, row: Pick<GroupRow, "who" | "botId">, tasks: readonly BotTask[]) => newest(tasks.filter((t) => t.groupId === g.id && t.planId === plan.id && rowPieces(plan, row, t)));
/** The helper's piece that took over a bot's row by Use a helper, if it did: the newest, as Try again makes another. */
export const rowHelperTask = (g: Pick<BotGroup, "id">, plan: Pick<GroupPlan, "id">, row: Pick<GroupRow, "who" | "botId">, tasks: readonly BotTask[]) => (row.who === "bot" ? newest(tasks.filter((t) => t.groupId === g.id && t.planId === plan.id && t.helper && rowPieces(plan, row, t, "-helper"))) : undefined);
/** The work of the newest plan once started, the newest piece of each (a row's own, or one a helper took over): what the group's line names when it fails or is held up. */
export function currentTasks(g: Pick<BotGroup, "id" | "plan">, tasks: readonly BotTask[]): BotTask[] {
  const plan = g.plan;
  if (!plan?.started) return [];
  const by = new Map<string, BotTask[]>();
  for (const t of tasks) if (t.groupId === g.id && t.planId === plan.id) by.set(pieceOf(t), [...(by.get(pieceOf(t)) ?? []), t]);
  return [...by.values()].map((l) => newest(l)!).filter(Boolean);
}
/** Whether any of the group's work is working or in line and not held: Stop all work has something to stop. */
export const groupGoing = (g: Pick<BotGroup, "id">, tasks: readonly BotTask[]) => tasks.some((t) => t.groupId === g.id && !t.held && (t.state === "working" || t.state === "line"));
/** A plan the person hasn't pressed Start on: it can still change, and the box asks "Start like this?". */
export const planWaits = (g: Pick<BotGroup, "plan" | "state" | "ended">) => Boolean(g.plan && !g.plan.started && !g.ended && g.state === "plan");
/** Whether anything is left to start: Start is off with every row that has work left out. */
export const canStart = (plan: Pick<GroupPlan, "rows" | "started"> | undefined) => Boolean(plan && !plan.started && plan.rows.some((r) => r.title && !r.out));

/** Who led a turn of the group chat, for the face and name over its words: the bot the turn says led it then, as the lead may have been handed on since; an old turn that says none, the lead. */
export const turnBot = (bot: string | undefined, leadId: string) => bot || leadId;

/** A short local time, as "1:05 pm" or "13:05" by the computer's own way of writing it. */
export const shortTime = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/**
  How one piece of a group's work stands, in the words its row in the group chat and its line on the plan card say: "Stopped"
  (held by Stop), "Paused by you" (its bot is paused, so it waits), what it waits for ("After “Read pull request 43”, its own
  job", as the engine wrote it) or "In line", "Working", "Waiting on you", "Out of plan until 1:05 pm", "Done", "Ready for you",
  "Landed", "Failed", "Stopped", and for a piece stopped for good by a press, why: "A helper does it instead", "Left the group".
*/
export function groupTaskWords(task: BotTask, thread: Thread | undefined, at: (ms: number) => string = shortTime, bot?: Pick<Bot, "paused">): string {
  if (task.held && (task.state === "working" || task.state === "line")) return "Stopped";
  if (task.state === "line") return bot?.paused && !task.helper ? "Paused by you" : task.after?.trim() || "In line";
  if (task.state === "stopped" && task.stoppedBy === "helper") return "A helper does it instead";
  if (task.state === "stopped" && task.stoppedBy === "out") return "Left the group";
  const w = taskWords(task, thread, at);
  return w === "Asks you" ? "Waiting on you" : w;
}

/** What a row of the plan card offers besides its x: Bring in anyway (the lead found it not needed), Bring back (you left it out), Try again, Use a helper. */
export type RowAct = "anyway" | "back" | "again" | "helper";
/** A row the lead found not needed for this ("Not needed for this"), not one you left out. */
export const notNeeded = (row: Pick<GroupRow, "part">) => /not needed/i.test(row.part);

/**
  A row of the plan card: the words at its right, whether they are a failure (the warning colour), what it offers, and whether it
  has an x (Leave it out). Before Start: an x on every row but the lead's, an out row offers Bring in anyway or Bring back, and a
  bot whose own job comes first says what its piece will wait for (`own`, the title of its own work). After Start: its work's
  words, "Leads" for the lead's row with no work of its own, "Ready" for a member with none, "Left out"; Try again on a failure,
  Use a helper on a bot's piece that waits in line or whose session is out of plan. A row whose bot was taken out since
  (`inGroup` false) says so, or how its work ended, and offers nothing. A row whose piece a helper took over (`instead`, the
  helper's piece, rowHelperTask) says so with how the helper's piece stands, and offers Try again when that one failed.
*/
export function rowView(row: GroupRow, o: { started: boolean; leadId: string; task?: BotTask; thread?: Thread; bot?: Pick<Bot, "paused">; own?: string; waits?: string; at?: (ms: number) => string; inGroup?: boolean; instead?: BotTask; insteadThread?: Thread }): { state: string; tone?: "warn"; act?: RowAct; x: boolean } {
  const isLead = row.who === "bot" && row.botId === o.leadId;
  if (o.inGroup === false) return { state: o.task && !row.out ? groupTaskWords(o.task, o.thread, o.at) : "Left the group", x: false };
  if (!o.started) {
    if (row.out) return { state: "", act: notNeeded(row) ? "anyway" : "back", x: false };
    // A row that waits for another row's work says so first (`waits`, rowWaits): that is what holds it at Start.
    return { state: row.title ? (o.waits ?? (o.own ? ownFirstWords(o.own) : "")) : "", x: !isLead };
  }
  if (row.out) return { state: "Left out", x: false };
  if (!row.title) return { state: isLead ? "Leads" : "Ready", x: false };
  if (!o.task) return { state: "Starting", x: false };
  if (o.instead && o.task.state === "stopped" && o.task.stoppedBy === "helper") {
    const state = `A helper does it instead · ${groupTaskWords(o.instead, o.insteadThread, o.at)}`;
    return o.instead.state === "failed" ? { state, tone: "warn", act: "again", x: false } : { state, x: false };
  }
  const state = groupTaskWords(o.task, o.thread, o.at, o.bot);
  if (o.task.state === "failed") return { state, tone: "warn", act: "again", x: false };
  const stuck = !o.task.helper && !o.task.held && (o.task.state === "line" || (o.task.state === "working" && o.thread?.status === "limited"));
  return stuck ? { state, act: "helper", x: false } : { state, x: false };
}

/** The piece a row's Try again is for: the helper's, once a helper took the row's piece over, else the row's own. */
export const rowPiece = (task: BotTask | undefined, instead: BotTask | undefined) => (task?.state === "stopped" && task.stoppedBy === "helper" && instead ? instead : task);

/** Why Try again shows off: the engine refuses it while the group is stopped, and Go on comes first. */
export const AGAIN_HELD = "The group is stopped. Press Go on first.";
/**
  Whether a piece of a group's work offers Try again, on its row in the group chat and on the plan card alike: only a failure,
  never a piece stopped for good by a press (stoppedBy), while its group goes on and its bot, or the helper, is still in it. A
  plan card is only the newest plan's, so the row in the chat is where an older plan's failure keeps its Try again. While the
  group is stopped it shows off with why (`off`), as the engine would refuse it.
*/
export function againOn(task: BotTask | undefined, g: (Pick<BotGroup, "leadId" | "helper" | "state" | "ended"> & { members?: string[] }) | undefined): { off?: string } | undefined {
  if (!task?.groupId || !g || g.ended || task.state !== "failed" || task.stoppedBy) return undefined;
  if (task.helper ? !g.helper : !membersOf(g).includes(task.botId)) return undefined;
  return g.state === "held" ? { off: AGAIN_HELD } : {};
}

/** What a piece whose row waits for another row's work waits for, as the engine says it (bot-groups.ts afterPart): no name, the helper's. */
export const afterPartWords = (title: string, name?: string) => `After “${title}”, ${name ? `${name}'s` : "the helper's"} part`;
/**
  What a row of a plan that waits for Start will wait for: the work of the row it waits for (GroupRow.after), by its title and
  whose part it is. Nothing for a row with no work, or a wait on a row left out or with no work, as the engine starts those at once.
*/
export function rowWaits(plan: Pick<GroupPlan, "rows">, row: GroupRow, bots: readonly Bot[]): string | undefined {
  const on = row.title && row.after ? plan.rows.find((r) => rowKey(r) === row.after) : undefined;
  if (!on || on.out || !on.title) return undefined;
  return afterPartWords(on.title, on.who === "helper" ? undefined : (botById(bots, on.botId)?.name ?? "A bot"));
}
/**
  The group's newest work that waits for another row's (GroupRow.after), each with whose part it waits for: until that row's
  newest piece (its own, or the helper's that took it over) has ended done, also when it failed or its bot was taken out.
*/
export function waitsIn(g: Pick<BotGroup, "id" | "plan">, tasks: readonly BotTask[], bots: readonly Bot[]): { task: BotTask; on: string }[] {
  const plan = g.plan;
  if (!plan?.started) return [];
  return currentTasks(g, tasks).flatMap((t) => {
    if (t.state !== "line" || t.held) return [];
    const row = plan.rows.find((r) => rowPieces(plan, r, t) || rowPieces(plan, r, t, "-helper"));
    const after = row?.after ? plan.rows.find((r) => rowKey(r) === row.after) : undefined;
    if (!after || after.out || !after.title) return [];
    const on = newest([rowTask(g, plan, after, tasks), rowHelperTask(g, plan, after, tasks)].filter((x): x is BotTask => Boolean(x)));
    if (!on || on.state === "done") return [];
    return [{ task: t, on: after.who === "helper" ? "the helper" : (botById(bots, after.botId)?.name ?? "A bot") }];
  });
}

/** What a bot's piece will wait for before Start, as the engine says it after: its own job comes first. */
export const ownFirstWords = (title: string) => `After “${title}”, its own job`;
/** The work of its own job (asked in its own chat, not by a group) that a bot's group work would wait behind: the last of it going or in line. */
export function ownFirst(botId: string | undefined, tasks: readonly BotTask[]): string | undefined {
  if (!botId) return undefined;
  const own = tasks.filter((t) => t.botId === botId && !t.groupId && !t.helper && (t.state === "working" || t.state === "line")).sort((a, b) => a.createdAt - b.createdAt);
  return own[own.length - 1]?.title;
}

/** Why the group is held, as the box's head and the list's line say it. */
export const heldWords = (g: Pick<BotGroup, "heldBy">) => (g.heldBy === "count" ? `Stopped after ${GROUP_BETWEEN_MAX} messages between bots` : "Stopped by you");

/** "Keel", "Keel and Quill", "Keel, Quill and Gull". */
export const joinNames = (names: readonly string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
/** Who does a piece of the group's work, by name: "Helper" for the helper's. */
const doer = (t: BotTask, bots: readonly Bot[]) => (t.helper ? "Helper" : (botById(bots, t.botId)?.name ?? "A bot"));
const named = (list: readonly BotTask[], bots: readonly Bot[]) => joinNames([...new Set(list.map((t) => doer(t, bots)))]);

/**
  The line under a group's name in the Bots list, the first of these that holds: the lead's question to you (with the Asks tag),
  a plan that waits for Start (with the Asks tag), who failed ("Keel failed", in the warning colour, with who waits for it), who
  is out of plan, which member is paused with the group's work in line, that its lead is paused, that it is held, its work going
  and in line and who waits for whom ("1 working, Keel waits for Pilot"), work ready for you to land, Done once the newest plan's
  work has all ended, what its chat does now, else Quiet.
*/
export function groupLine(g: BotGroup, bots: readonly Bot[], chat: Thread | undefined, tasks: readonly BotTask[], threads: readonly Thread[]): { text: string; asks?: true; tone?: "warn" } {
  const lead = botById(bots, g.leadId);
  const name = lead?.name ?? "The lead";
  if (chat && botAsks(chat)) return { text: `${name} asks you something`, asks: true };
  if (planWaits(g)) return { text: "Start like this?", asks: true };
  const threadOf = (t: BotTask) => (t.threadId ? threads.find((x) => x.id === t.threadId) : undefined);
  // Only who is still in it: a bot taken out, or the helper let go, is no longer the group's trouble.
  const now = currentTasks(g, tasks).filter((t) => (t.helper ? g.helper : membersOf(g).includes(t.botId)));
  const failed = now.filter((t) => t.state === "failed");
  // Who waits for what: "Keel waits for Pilot", said after a failure it waits on, or beside the work going.
  const waits = waitsIn(g, tasks, bots);
  const waitWords = joinNames(waits.map((w) => `${doer(w.task, bots)} waits for ${w.on}`));
  if (failed.length) return { text: `${named(failed, bots)} failed${waits.length ? `, ${waitWords}` : ""}`, tone: "warn" };
  const limited = now.filter((t) => t.state === "working" && !t.held && threadOf(t)?.status === "limited");
  if (limited.length) return { text: `${named(limited, bots)} ${new Set(limited.map((t) => doer(t, bots))).size > 1 ? "are" : "is"} out of plan` };
  const mine = groupTasks(g, tasks);
  const paused = membersOf(g).filter((id) => botById(bots, id)?.paused && mine.some((t) => !t.helper && t.botId === id && t.state === "line"));
  if (paused.length) return { text: `${joinNames(paused.map((id) => botById(bots, id)?.name ?? "A bot"))} ${paused.length > 1 ? "are" : "is"} paused` };
  if (lead?.paused) return { text: `${name} is paused` };
  if (g.state === "held") return { text: heldWords(g) };
  const working = mine.filter((t) => t.state === "working" && !t.held).length;
  const line = mine.filter((t) => t.state === "line" && !t.held && !waits.some((w) => w.task.id === t.id)).length;
  if (working || line || waits.length) return { text: [working ? `${working} working` : "", line ? `${line} in line` : "", waitWords].filter(Boolean).join(", ") };
  if (mine.some((t) => taskWords(t, threadOf(t)) === "Ready for you")) return { text: "Done, ready for you" };
  // The newest plan's work has all ended and nothing waits for Land: Done, not Quiet.
  const newestPlan = g.plan?.started ? mine.filter((t) => t.planId === g.plan?.id) : [];
  if (newestPlan.length && chat?.status !== "running") return { text: "Done" };
  if (chat?.status === "running") return { text: chat.doing?.text || "Writing to you" };
  return { text: "Quiet" };
}

/** A group's faces, in its order: its bots, then the helper; the first three, as the pill and the rows draw at most three. */
export function groupFaceList(g: Pick<BotGroup, "leadId" | "helper"> & { members?: string[] }, bots: readonly Bot[]): ({ kind: "bot"; id: string; bot: Bot | undefined } | { kind: "helper" })[] {
  const all = [...membersOf(g).map((id) => ({ kind: "bot" as const, id, bot: botById(bots, id) })), ...(g.helper ? [{ kind: "helper" as const }] : [])];
  return all.slice(0, 3);
}

/** Who is in it, said once over an empty chat: "Pilot leads, with Keel and a helper, in Foreshore". */
export function whoWords(g: Pick<BotGroup, "leadId" | "helper"> & { members?: string[] }, bots: readonly Bot[], project?: string): string {
  const [lead, ...rest] = membersOf(g).map((id) => botById(bots, id)?.name ?? "A bot");
  const others = [...rest, ...(g.helper ? ["a helper"] : [])];
  return `${lead} leads${others.length ? `, with ${joinNames(others)}` : ""}${project ? `, in ${project}` : ""}`;
}

/** Whether another bot can come in: a group has GROUP_BOTS_MAX bots at most (the helper isn't counted). */
export const roomFor = (g: Pick<BotGroup, "leadId"> & { members?: string[] }) => membersOf(g).length < GROUP_BOTS_MAX;
/** Your bots that could come in: live, not in it already, while it has room. */
export const freeBots = (g: Pick<BotGroup, "leadId"> & { members?: string[] }, bots: readonly Bot[]) => (roomFor(g) ? liveBots(bots).filter((b) => !membersOf(g).includes(b.id)) : []);

/** A member's line in the group's menu: "Leads. " and its job for the lead, else its job. */
export function memberSub(bot: Pick<Bot, "job"> | undefined, lead: boolean): string {
  const job = bot ? jobLine(bot.job) : "";
  const cut = job.length > 60 ? `${job.slice(0, 59).trimEnd()}…` : job;
  return lead ? (cut ? `Leads. ${cut}` : "Leads.") : cut;
}

/**
  The rows of the @ menu in the group's box: each bot of the group ("Ask only Keel"), then your bots not in it ("Not in this
  group yet. Bring it in", which brings it in), while it has room. The helper is never offered: it can't be asked.
*/
export function atChoices(g: Pick<BotGroup, "leadId"> & { members?: string[] }, bots: readonly Bot[]): { id: string; name: string; note: string; member: boolean }[] {
  const members = membersOf(g)
    .map((id) => botById(bots, id))
    .filter((b): b is Bot => Boolean(b && !b.retired))
    .map((b) => ({ id: b.id, name: b.name, note: `Ask only ${b.name}`, member: true }));
  return [...members, ...freeBots(g, bots).map((b) => ({ id: b.id, name: b.name, note: "Not in this group yet. Bring it in", member: false }))];
}

/**
  A message that names one of your bots with @, anywhere in it, goes to that bot alone (botGroups.say): the name, as written,
  and the words without it, tidied. The @ menu opens after any space, so a message the menu wrote mid-sentence ("please @Keel
  check") must go where the menu said ("Ask only Keel"). Two or more different bots named, or none (@ of a name you have no bot
  by included), and it goes to the group as it is. An @ only counts at the start or after a space, as the menu's does, and the
  longest name that fits wins, so "@Keel Two" is never Keel's and "@Keeley" is no one's.
*/
export function atBot(text: string, bots: readonly Pick<Bot, "name" | "retired">[]): { to: string; text: string } | undefined {
  const names = bots
    .filter((b) => !b.retired && b.name)
    .map((b) => b.name)
    .sort((a, b) => b.length - a.length);
  const low = text.toLowerCase();
  const found: { name: string; at: number; end: number }[] = [];
  for (let i = low.indexOf("@"); i >= 0; i = low.indexOf("@", i + 1)) {
    if (i > 0 && !/\s/.test(low[i - 1])) continue;
    const name = names.find((n) => low.startsWith(n.toLowerCase(), i + 1) && !/[\p{L}\p{N}_'’-]/u.test(low[i + 1 + n.length] ?? " "));
    if (name) found.push({ name, at: i, end: i + 1 + name.length });
  }
  if (!found.length || new Set(found.map((f) => f.name)).size > 1) return undefined;
  let rest = text;
  for (const f of [...found].reverse()) rest = rest.slice(0, f.at) + rest.slice(f.end);
  // Tidied: one space where the name was, none before the punctuation that followed it, none of that punctuation at the start.
  rest = rest
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+([,.;:!?])/g, "$1")
    .replace(/^\s*[,;:]/, "")
    .trim();
  return { to: found[0].name, text: rest };
}

/**
  The groups a bot helps in, for its page's Helping in card, and what it does in each: the title of its piece going there, "Next:"
  and the title of its piece in line, "Leads it", else "Ready to help".
*/
export function helpingIn(bot: Pick<Bot, "id">, groups: readonly BotGroup[], tasks: readonly BotTask[]): { group: BotGroup; does: string }[] {
  return liveGroups(groups)
    .filter((g) => membersOf(g).includes(bot.id))
    .map((g) => {
      const mine = tasks.filter((t) => t.groupId === g.id && t.botId === bot.id && !t.helper);
      const going = mine.find((t) => t.state === "working");
      const next = mine.filter((t) => t.state === "line").sort((a, b) => a.createdAt - b.createdAt)[0];
      return { group: g, does: going ? going.title : next ? `Next: ${next.title}` : g.leadId === bot.id ? "Leads it" : "Ready to help" };
    });
}

/**
  What deleting a bot does to its groups, for the delete dialog: "It also leaves Release 0.5, and Keel leads there then." A group
  it is the only bot of ends instead ("Docs ends, with no other bot in it."). Empty when it is in no group.
*/
export function leavesWords(bot: Pick<Bot, "id">, groups: readonly BotGroup[], bots: readonly Bot[]): string {
  const mine = liveGroups(groups).filter((g) => membersOf(g).includes(bot.id));
  const others = (g: BotGroup) => membersOf(g).filter((id) => id !== bot.id);
  const leaves = mine.filter((g) => others(g).length > 0);
  const ends = mine.filter((g) => others(g).length === 0);
  const out: string[] = [];
  if (leaves.length) {
    const led = leaves.filter((g) => g.leadId === bot.id);
    const next = (g: BotGroup) => botById(bots, others(g)[0])?.name ?? "the next bot";
    const then = !led.length ? "" : led.length === 1 && leaves.length === 1 ? `, and ${next(led[0])} leads there then` : `, and ${joinNames(led.map((g) => `${next(g)} leads ${g.name}`))} then`;
    out.push(`It also leaves ${joinNames(leaves.map((g) => g.name))}${then}.`);
  }
  if (ends.length) out.push(`${joinNames(ends.map((g) => g.name))} ${ends.length > 1 ? "end, with no other bot in them" : "ends, with no other bot in it"}.`);
  return out.join(" ");
}

/**
  New, With bots: the bots picked, in the order picked (the first leads). Picking one again unpicks it, so the next one picked
  leads; a seventh is refused, as a group has GROUP_BOTS_MAX bots at most.
*/
export function togglePick(picked: readonly string[], id: string): string[] {
  if (picked.includes(id)) return picked.filter((x) => x !== id);
  return picked.length >= GROUP_BOTS_MAX ? [...picked] : [...picked, id];
}
/** Why a seventh bot can't be picked, on its face. */
export const PICK_FULL = `A group chat has ${GROUP_BOTS_MAX} bots at most. Unpick one first.`;
/** The line under New's faces: where the words go. */
export function startLine(names: readonly string[], helper: boolean): string {
  if (!names.length) return "Pick a bot.";
  if (names.length === 1 && !helper) return `This goes into your chat with ${names[0]}.`;
  return `${names[0]} leads this group chat, and shows you the plan first.`;
}

/** Whether a note in the group chat says a bot isn't in it, so the note offers to bring it in. */
export const notInGroupNote = (text: string) => /isn.t in this group/i.test(text);

/**
  What the box says under "Start like this?": files left out of the copies (only when there are any), or that a project with no
  commits has the helper work in the folder itself. Nothing while the facts aren't in yet.
*/
export function startNote(facts: { left: number; noCommits: boolean } | null | undefined, project: string): string {
  if (!facts) return "";
  if (facts.noCommits) return `${project} has no commits, so the helper works in the folder itself.`;
  const n = facts.left;
  if (n > 0) return `${n} ${n === 1 ? "file" : "files"} you have not committed won't be in the copies.`;
  return "";
}

/** Why Start is off: every row with work is left out. */
export const NOTHING_TO_START = "Nothing to start. Bring a row back, or ask for another plan.";

/** The menu's note on how many messages went between the bots: it stops and asks at the limit. */
export const betweenWords = (between: number) => `It stops and asks you after ${GROUP_BETWEEN_MAX} messages between bots. ${Math.min(between, GROUP_BETWEEN_MAX)} so far.`;

/** The line a group's work shows in Sessions, and on its page: where it was asked for. */
export const fromWords = (g: Pick<BotGroup, "name"> | undefined) => (g ? `From ${g.name}` : undefined);

/** A group's work row's words in Sessions: "From <group>" in place of words that only say it works or ended; a question, a problem, files to review or a pull request keep theirs. */
export function fromGroupSaid<T extends { text: string; tone?: string; asks?: boolean; pr?: boolean }>(said: T, from: string | undefined): T {
  return from && !said.asks && !said.tone && !said.pr ? { ...said, text: from } : said;
}
