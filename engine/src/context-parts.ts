/*
  What fills a session's context, for a tool that says only how much is in it: Codex, OpenCode and so every API endpoint, the ACP agents, and
  Claude Code while no session of it is open. The total and the window stay the tool's. The parts are worked out here, from what the session
  holds and from two sizes the tool said:

  - The first one of its conversation, less the first message, is what it always carries: its prompt, its tools and the instructions it reads
    (ContextOpened.base). It is looked at once, as it comes, and kept on the turn that began the conversation.
  - The first one after a compaction, less that and what was said since, is what the tool kept of the turns it summed up (CompactNote.kept). A
    conversation that was cleared goes on with the first alone (Usage.contextCut).

  A session with no first size of its own (one from before it was kept, or brought in from another app) is taken to carry what is usual, some
  20,000 tokens as contracts/src/model-limits.ts goes by, once more than that is unexplained and it is too much for a prompt and tools, or results
  its rows don't hold can account for it (USUAL, LARGE, resultGone).

  The rest of the total is shared over what came since, by what each is reckoned to weigh, so the parts add up to the total and take their scale
  from the tool's own count. Nothing here reads the conversation as the tool keeps it, so every figure is about right and none is exact.
*/
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import type { ContextOpened, ContextSource, Item, ProviderId, Usage } from "../../contracts/src/index.ts";
import { familyOf } from "../../contracts/src/index.ts";
import { imageType } from "./providers/attachments.ts";

/** Work for the meter alone: what fails in it is written down and nothing more, never the turn it is about or the answer that carries it. */
export function forMeter<T>(work: () => T): T | undefined {
  try {
    return work();
  } catch (e) {
    console.error("[context]", e);
    return undefined;
  }
}

/* ---------- What a text weighs ---------- */

/** Runs of one kind of sign, as tokenizers cut a text: words, capitals, digits, spaces, lines, other scripts, signs. */
const RUNS = /[a-z]+|[A-Z]+(?![a-z])|[A-Z][a-z]+|\d+|[ \t]+|[\r\n]+|[^\x00-\x7f]+|[^\sA-Za-z\d]+/g;
/** Chinese, Japanese and Korean, where a letter is most of a token. */
const WIDE = /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff]/g;
const digit = (c: number) => c >= 48 && c <= 57;
function weigh(s: string): number {
  let n = 0;
  for (const m of s.matchAll(RUNS)) {
    const r = m[0];
    const c = r.charCodeAt(0);
    // One space goes with the word after it, and stands alone before a number.
    if (c === 32 || c === 9) n += r.length > 1 || digit(s.charCodeAt(m.index + r.length)) ? 1 : 0;
    else if (c === 10 || c === 13) n += 1;
    else if (c > 127) {
      const wide = r.match(WIDE)?.length ?? 0;
      n += wide * 0.72 + (r.length - wide) * 0.4;
    } else if (digit(c)) n += Math.ceil(r.length / 3);
    else if (c >= 97 && c <= 122) n += Math.max(1, r.length / 8);
    else if (c >= 65 && c <= 90) n += Math.max(1, r.length / (r.length > 1 && r.charCodeAt(1) < 97 ? 2.5 : 8));
    // One sign often goes with the word after it.
    else n += r.length === 1 ? 0.75 : Math.max(1, r.length / 3);
  }
  return n;
}
/** A long text is weighed by its start, its middle and its end, this many letters each: a session holds thousands of them. */
const LOOK = 1500;
/** Letters to a token where the text itself isn't kept: a patch, a tool's arguments. */
const UNSEEN = 3.7;
/**
  About how many tokens a text is. By its kinds of signs and not its length alone: a listing or a JSON file has two letters to a token where
  prose has four, and by length alone a command's output would count for half of what it is. Within a seventh of a real tokenizer on prose,
  code, JSON, logs, numbers and other scripts. `whole`: how long it really is, where `text` is a part of it.
*/
export function tokensIn(text: string | undefined, whole = text?.length ?? 0): number {
  if (!text) return whole / UNSEEN;
  const mid = Math.floor((text.length - LOOK) / 2);
  const look = text.length <= 3 * LOOK ? text : text.slice(0, LOOK) + text.slice(mid, mid + LOOK) + text.slice(-LOOK);
  return (weigh(look) / look.length) * Math.max(whole, text.length);
}
/** A picture's own, whatever its file weighs: between what the makers count for one the size of a screen. */
export const PICTURE = 1300;

/* ---------- What each thing of a session weighs ---------- */

type Group = ContextSource["group"];
type Weight = { name: string; group: Group; tokens: number; /** Pictures with it, which weigh something only to a model that sees them. */ pictures?: number };
/** What an item put into the context as it was said, and for a step what came back, which the model reads only with its next answer. */
type Held = { said: Weight[]; back?: Weight };

/** Programs that only show what a file or a folder holds: a tool with no reading of its own reads through these. */
const READS = /^(?:cat|bat|head|tail|nl|less|sed\s+-n|wc|od|xxd|strings|jq)\b/;
const LOOKS = /^(?:rg|grep|egrep|fgrep|ag|ls|find|fd|tree|git\s+grep|git\s+ls-files)\b/;
/** What a command brought in: a file read through the shell counts as one read, whatever tool it went through. */
function ofCommand(command: string): [string, Group] {
  const first = command.trim().replace(/^(?:cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)\s*)+/, "");
  if (/>|\btee\b|&&|;|\n/.test(first)) {
    const all = first.split(/&&|;|\n/).map((x) => x.trim()).filter(Boolean);
    if (/>(?!\s*\/dev\/null|&)|\btee\b/.test(first) || !all.every((x) => READS.test(x) || LOOKS.test(x))) return ["Commands", "runs"];
  }
  return READS.test(first) ? ["Files read", "files"] : LOOKS.test(first) ? ["Searches", "files"] : ["Commands", "runs"];
}
/** The command in what a step was given: the words themselves, or in the JSON a tool sent them in. */
function commandIn(input: string | undefined): string {
  if (!input?.startsWith("{")) return input ?? "";
  try {
    const o = JSON.parse(input) as { command?: unknown; cmd?: unknown };
    const c = o.command ?? o.cmd;
    return typeof c === "string" ? c : Array.isArray(c) ? String(c.at(-1) ?? "") : "";
  } catch {
    return "";
  }
}
function ofTool(it: Extract<Item, { kind: "tool" }>): [string, Group] {
  switch (it.toolKind) {
    case "read":
      return ["Files read", "files"];
    case "edit":
    case "write":
      return ["Edits", "files"];
    case "search":
      return ["Searches", "files"];
    case "exec":
      return ofCommand(commandIn(it.input));
    case "fetch":
      return ["Web pages", "web"];
    case "web":
      return ["Web searches", "web"];
    case "task":
      return ["Agents", "tools"];
  }
  const own = /^(?:mcp__liner__|liner[._])(\w+)/.exec(it.tool)?.[1];
  if (own) return /^(?:browser|server)_/.test(own) ? ["Browser", "web"] : ["Liner Code's tools", "tools"];
  const server = /^mcp__(.+?)__/.exec(it.tool)?.[1] ?? /^([\w-]+)\./.exec(it.tool)?.[1];
  return [server ? `${server} tools` : "Other tools", "tools"];
}

function heldBy(it: Item): Held | undefined {
  switch (it.kind) {
    case "user": {
      // A /compact is an order to the tool, not a word of the conversation.
      if (/^\s*\/compact\b/.test(it.text)) return undefined;
      return { said: [{ name: "Your messages", group: "you", tokens: tokensIn(it.text) }, { name: "Pictures", group: "you", tokens: 0, pictures: (it.files ?? []).filter((f) => imageType(f)).length }] };
    }
    case "turn":
      return { said: [{ name: "Added by Liner Code", group: "project", tokens: it.sent?.ours ?? 0 }, { name: "Attached files", group: "you", tokens: it.sent?.files ?? 0 }] };
    case "text":
      return { said: [{ name: "Answers", group: "answers", tokens: tokensIn(it.text) }] };
    case "reasoning":
      return { said: [{ name: "Thinking", group: "answers", tokens: tokensIn(it.text) }] };
    case "plan":
      return { said: [{ name: "Tool calls", group: "answers", tokens: tokensIn(it.entries.map((e) => e.title).join("\n")) }] };
    case "question":
      return { said: [{ name: "Answers", group: "answers", tokens: tokensIn(it.questions.map((q) => [q.question, ...q.options.map((o) => `${o.label} ${o.description ?? ""}`)].join("\n")).join("\n")) }], back: { name: "Your messages", group: "you", tokens: tokensIn(Object.values(it.answers ?? {}).join("\n")) } };
    case "proposal":
      return { said: [{ name: "Answers", group: "answers", tokens: tokensIn(it.plan) }], back: { name: "Your messages", group: "you", tokens: tokensIn(it.note) } };
    case "tool": {
      // An agent that another one sent: its row is in the chat, and nothing of it in this context.
      if (it.agent?.parent) return undefined;
      const [name, group] = ofTool(it);
      // Of an agent only its brief and what it sent back: the steps it took are in a context of its own.
      const asks = it.input ?? it.agent?.brief;
      const gets = it.output ?? it.agent?.report;
      return { said: [{ name: "Tool calls", group: "answers", tokens: tokensIn(asks, it.size?.in) }], back: { name, group, tokens: tokensIn(gets, it.size?.out), pictures: it.size?.pictures } };
    }
  }
  return undefined;
}
/** An item is a new object each time it changes, so what one weighs is reckoned once; but for words still being written, which grow in place. */
const weighed = new WeakMap<Item, Held | null>();
function weightOf(it: Item): Held | null {
  if ((it.kind === "text" || it.kind === "reasoning") && it.streaming) return heldBy(it) ?? null;
  let w = weighed.get(it);
  if (w === undefined) weighed.set(it, (w = heldBy(it) ?? null));
  return w;
}

/* ---------- What of it the context holds ---------- */

type Turn = Extract<Item, { kind: "turn" }>;
type Notice = Extract<Item, { kind: "notice" }>;
/** A compaction the tool said nothing of, or its conversation cleared (Usage.contextCut). */
type Silent = NonNullable<Usage["contextCut"]>;
/** Where what the tool holds word for word begins: with the turn its conversation began in, or past its last compaction (`cut`, on its `notice` where the tool said so). */
type Start = { from: number; opened?: Turn; cut?: { kept?: number; before?: number; notice?: Notice; cleared?: true } };
function startOf(items: readonly Item[], silent?: Silent): Start {
  let cut: Start["cut"];
  let from = 0;
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (!cut && it.kind === "notice" && it.compact?.state === "done") (cut = { kept: it.compact.kept, before: it.compact.before, notice: it }), (from = i + 1);
    else if (!cut && silent && it.at <= silent.at) (cut = { kept: silent.kept, cleared: silent.cleared }), (from = i + 1);
    if (it.kind !== "turn" || !it.opened) continue;
    if (cut) return { from, cut, opened: it };
    // Its message stands before the turn's own mark.
    let first = i;
    while (first > 0 && items[first - 1].turn >= it.turn) first--;
    return { from: first, opened: it };
  }
  return { from, ...(cut ? { cut } : {}) };
}

/** Past this a first size isn't of a prompt and tools, whatever is on: the largest set of MCP tools seen weighed some 106,000. Its tool first said one late, say, after steps the chat shows nothing of. */
const NO_PROMPT = 200_000;
/** What the tool always carries, as its first size told it; nothing where that can't be it. */
const baseOf = (opened?: Turn) => ((opened?.opened?.base ?? Infinity) <= NO_PROMPT ? opened!.opened!.base : undefined);

/** The moment a size was said (`at`), whether the model sees pictures (true unless said), and a compaction its tool said nothing of. */
type Moment = { at?: number; sees?: boolean; cut?: Silent };
/** What the model writes: an answer to all that came before it. */
const wrote = (it: Item) => it.kind === "text" || it.kind === "reasoning" || it.kind === "tool" || it.kind === "question" || it.kind === "proposal";
const endOf = (it: Item) => (it.kind === "tool" ? (it.seconds === undefined ? Infinity : it.at + it.seconds * 1000) : it.kind === "question" || it.kind === "proposal" ? (it.answeredAt ?? Infinity) : it.at);
/**
  What was in the context as the tool counted it at `at`. A step's result is in it once the model wrote something after it, since a tool counts
  as an answer ends, and a long result that came later would be shared out of a total that hasn't got it.
  `before`: only what was sent for the last answer, which began after that moment, and not that answer itself.
*/
function heldAt(items: readonly Item[], from: number, { at = Infinity, sees = true }: Moment, before?: number): Weight[] {
  const all = new Map<string, Weight>();
  const add = (w: Weight) => {
    const tokens = w.tokens + (sees ? (w.pictures ?? 0) * PICTURE : 0);
    if (!(tokens > 0)) return;
    const had = all.get(w.name);
    if (had) had.tokens += tokens;
    else all.set(w.name, { name: w.name, group: w.group, tokens });
  };
  let answered = before === undefined ? -Infinity : at;
  for (let i = items.length - 1; i >= from; i--) {
    const it = items[i];
    if (it.at > at) continue;
    const written = wrote(it);
    if (before !== undefined && written && it.at > before) continue;
    const w = weightOf(it);
    for (const s of w?.said ?? []) add(s);
    if (w?.back && endOf(it) <= answered + 1) add(w.back);
    if (written) answered = Math.max(answered, it.at);
  }
  return [...all.values()];
}
const sum = (list: readonly { tokens: number }[]) => list.reduce((n, x) => n + x.tokens, 0);

/**
  What a size the tool just said tells of its conversation, where that isn't known yet: the item to keep it on, or nothing. `sent`: the part of
  `total` the model was sent, where the tool tells it from the answer. `last`: when the size before this one came, and so when this answer
  began at the earliest.
*/
export function learned(items: readonly Item[], total: number, o: Moment & { sent?: number; last?: number }): Turn | Notice | undefined {
  const { from, opened, cut } = startOf(items, o.cut);
  if (!opened || !(total > 0)) return undefined;
  const base = baseOf(opened);
  // Once learned it isn't again, even one that can't be it: a later size would say no more.
  if (cut ? cut.kept !== undefined || !cut.notice || base === undefined : opened.opened!.base !== undefined) return undefined;
  // The size said with the compaction itself is no request's: Claude Code's is of the summary alone, without its prompt and tools.
  if (cut && total === cut.notice!.compact!.after) return undefined;
  const known = sum(heldAt(items, from, o, o.sent === undefined ? undefined : (o.last ?? -Infinity)));
  const left = Math.max(0, Math.round((o.sent ?? total) - known));
  if (!cut) return { ...opened, opened: { ...opened.opened, base: Math.max(0, Math.round(left - (opened.opened!.retold ?? 0))) } };
  // An answer that was under way as the summary was put in says the size from before it.
  if (cut.before && left > cut.before * 0.9) return undefined;
  return { ...cut.notice!, compact: { ...cut.notice!.compact!, kept: Math.max(0, left - base!) } };
}
/**
  Whether the size a tool just said tells of a compaction it said nothing of (Antigravity's, over ACP): it fell by half and more within one
  conversation. `had`: the size before, said at `last`. What was said since then is held word for word, and the rest is what it kept, where
  what it always carries is known.
*/
export function fell(items: readonly Item[], total: number, had: number | undefined, o: Moment & { last?: number }): Silent | undefined {
  if (!had || o.last === undefined || !(total > 0) || total > had / 2) return undefined;
  const { from, opened, cut } = startOf(items, o.cut);
  // Another conversation, or a compaction it did say: the smaller size is that one's.
  if ((items[from]?.at ?? 0) > o.last || (opened?.at ?? 0) > o.last || (cut?.notice && cut.kept === undefined)) return undefined;
  if (items.some((x) => x.kind === "notice" && x.compact !== undefined && x.compact.state !== "failed" && x.at >= o.last! - 1000)) return undefined;
  const since = items.findIndex((x) => x.at > o.last!);
  const known = since < 0 ? 0 : sum(heldAt(items, since, o));
  const base = baseOf(opened);
  return { at: o.last, ...(base === undefined ? {} : { kept: Math.max(0, Math.round(total - base - known)) }) };
}
/**
  Whether a size of nothing, said at `at`, is a conversation cleared (Claude Code's /clear, or a plan that clears the context): it goes on
  with what the tool always carries and none of what was said. OpenCode says one too as a compaction ends, which its own line tells.
*/
export function cleared(items: readonly Item[], at: number, was?: Silent): Silent | undefined {
  const { cut } = startOf(items, was);
  return cut?.notice && cut.kept === undefined ? undefined : { at, kept: 0, cleared: true };
}

/** How far a tool's count of a text may be from the one here: past that, something else is in the context, or some of this isn't. */
const MOST = 1.5;
const LEAST = 0.6;
/** Whole numbers that add up to `total`, as near to each part's own as can be. */
function whole(parts: ContextSource[], total: number): ContextSource[] {
  const k = total / (sum(parts) || 1);
  const out = parts.map((p) => ({ ...p, tokens: Math.floor(p.tokens * k), over: (p.tokens * k) % 1 }));
  let left = total - sum(out);
  for (const p of [...out].sort((a, b) => b.over - a.over)) if (left > 0) p.tokens++, left--;
  return out.filter((p) => p.tokens > 0).map(({ over: _over, ...p }) => p);
}

/**
  What a tool carries before the first message, instruction files apart, where its own first size isn't known. It is the 20,000 that
  contracts/src/model-limits.ts goes by for OpenCode and Claude Code with all their tools; with none of Liner Code's or the person's own, OpenCode 2.6.7
  sent some 4,000 and Codex 0.180 some 11,000.
*/
const USUAL = 20_000;
/** The most it can be, instruction files apart: with the tools of many MCP servers some 60,000. What a chat leaves unexplained past that is no prompt, whatever its steps look like. */
const LARGE = 60_000;
/** The most letters of a result a row holds (each driver's own limit). */
const ROW_MOST = 20_000;
/**
  A step whose result is in the context and not in its row, and nothing says how long it was. One brought in from another app has none of it, and
  is known by having no time of its own (a step that ran here has one, and with no output it printed nothing). A long one from before CallSize
  was kept has only its end.
*/
const resultGone = (it: Item) => it.kind === "tool" && (it.status === "done" || it.status === "failed") && !it.refused && !it.agent && it.size?.out === undefined && (it.output === undefined ? it.seconds === undefined : it.output.length >= ROW_MOST);
/** The most of the person's own messages Codex carries word for word past a compaction, in tokens, the newest first (0.180). */
const CODEX_KEEPS = 20_000;

const ORDER: Group[] = ["prompt", "setup", "system", "project", "you", "answers", "talk", "files", "runs", "web", "tools", "summary"];
type Asked = Moment & { wrote?: number; /** Its tool carries the person's own messages past a compaction (Codex). */ keepsYours?: boolean };
/**
  A total in parts. `at`: when the tool said it. `files`: the instruction files its tool reads, for a session whose own weren't kept as it began.
  `wrote`: what the model wrote in all, as the tool counted it (Usage.contextWrote).
  What the tool always carries is what its first size told; with none known (a session from before that was kept) it is what the rest doesn't
  explain, while that is small enough to be it (LARGE) and no step lacks its result. Else it is what is usual, and the rest is something the
  chat doesn't show.
  The parts add up to `used`, and none is under nothing.
*/
export function contextParts(items: readonly Item[], used: number, o: Asked & { files?: { name: string; tokens: number }[] } = {}): ContextSource[] {
  const total = Math.max(0, Math.round(used));
  if (!total) return [];
  const { from, opened, cut } = startOf(items, o.cut);
  const o1: ContextOpened = opened?.opened ?? {};
  const held = heldAt(items, from, o);
  const said = sum(held);
  const files = o1.files ?? o.files ?? [];
  const told: Weight[] = [...files.map((f): Weight => ({ ...f, group: "project" })), { name: "Added by Liner Code", group: "project", tokens: o1.ours ?? 0 }];
  // Under what it always carries, right after a compaction, is the size of the summary alone (learned), until the next request says one with all in it.
  const first = baseOf(opened);
  const alone = cut?.notice !== undefined && cut.kept === undefined && first !== undefined && total < first;
  const known = alone ? 0 : first;
  // What came before what is held word for word: a compaction's summary, or the note that told a fresh one the conversation.
  const kept = cut ? (cut.kept ?? (known === undefined ? 0 : Math.max(0, total - known - said))) : (o1.retold ?? 0);
  const rest = Math.max(0, total - kept - said);
  const gone = known === undefined && (rest > LARGE + sum(told) || items.some((x, i) => i >= from && resultGone(x))) ? Math.max(0, rest - USUAL - sum(told)) : 0;
  const base = known ?? rest - gone;
  // Codex sends the person's own messages on as they were: they are among what it kept, and no summary.
  const yours = cut?.notice && o.keepsYours ? Math.min(kept, CODEX_KEEPS, sum(items.slice(0, from).flatMap((x) => (x.kind === "user" && x.turn >= (opened?.turn ?? 0) ? (weightOf(x)?.said ?? []) : [])))) : 0;
  const free = total - base - kept - gone;
  // Thinking the tool doesn't show: what the model wrote past what is seen of it. Some tools send it back each time and some never do, so it
  // takes only what the rest leaves.
  const unseen = Math.max(0, (o.wrote ?? 0) - sum(held.filter((h) => h.group === "answers")));
  const hidden = Math.min(unseen, Math.max(0, free - said));
  const share = Math.min(Math.max(free - hidden, said * LEAST), said * MOST);
  const scale = said > 0 ? share / said : 0;
  // More than all of it can weigh: something the chat doesn't show, and thinking too for a tool that doesn't say what it wrote.
  const over = Math.max(0, free - hidden - share);
  // A size that fell and came back was of something else (an agent's own request, say), and nothing was summed up.
  if (cut && !cut.notice && !cut.cleared && over > total / 4) return contextParts(items, used, { ...o, cut: undefined });
  // They are part of what it always carries, which holds a prompt too.
  const fit = Math.min(1, (base * 0.9) / (sum(told) || 1));
  const own = base - sum(told) * fit;
  const parts = new Map<string, ContextSource>();
  const add = (name: string, group: Group, tokens: number) => {
    if (!(tokens > 0)) return;
    const had = parts.get(name);
    if (had) had.tokens += tokens;
    else parts.set(name, { name, group, tokens });
  };
  add("System and tools", "system", own + (said > 0 || cut ? 0 : over));
  for (const f of told) add(f.name, f.group, f.tokens * fit);
  for (const h of held) add(h.name, h.group, h.tokens * scale);
  add("Thinking", "answers", hidden + (said > 0 && o.wrote === undefined ? over : 0));
  add("Not shown in the chat", "tools", gone + (said > 0 && o.wrote !== undefined ? over : 0));
  add("Your messages", "you", yours);
  add("Earlier turns, summed up", "summary", kept - yours + (said > 0 || !cut ? 0 : over));
  return whole([...parts.values()], total).sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group) || b.tokens - a.tokens);
}

/** The parts of a session's timeline as they were last asked for: they change only with the total, which each answer moves, or as more is said. */
const asked = new WeakMap<readonly Item[], Moment & { used: number; length: number; last?: Item; parts: ContextSource[] }>();
export function contextPartsOf(items: readonly Item[], used: number, o: Asked & { files: () => { name: string; tokens: number }[] }): ContextSource[] {
  const had = asked.get(items);
  if (had && had.used === used && had.at === o.at && had.sees === o.sees && had.cut === o.cut && had.length === items.length && had.last === items.at(-1)) return had.parts;
  const parts = contextParts(items, used, { at: o.at, sees: o.sees, cut: o.cut, wrote: o.wrote, keepsYours: o.keepsYours, files: startOf(items).opened?.opened?.files ? undefined : o.files() });
  asked.set(items, { used, at: o.at, sees: o.sees, cut: o.cut, length: items.length, last: items.at(-1), parts });
  return parts;
}

/* ---------- The instructions a tool reads by itself ---------- */

/** The most read of one file: an instruction file is words, and far under it. */
const FILE_MOST = 1024 * 1024;
/** What Codex reads of a project's instructions in all (its project_doc_max_bytes, 0.180). */
const CODEX_MOST = 32 * 1024;
function textOf(file: string): string | undefined {
  try {
    const s = statSync(file);
    return s.isFile() && s.size > 0 && s.size <= FILE_MOST ? readFileSync(file, "utf8") : undefined;
  } catch {
    return undefined;
  }
}
/** `cwd` and the folders above it to the top of its repository, the top first; `cwd` alone with no repository. */
function foldersTo(cwd: string): string[] {
  const all: string[] = [];
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    all.unshift(dir);
    if (existsSync(join(dir, ".git"))) return all;
    if (dirname(dir) === dir) return [resolve(cwd)];
  }
}
const mdIn = (dir: string): string[] => {
  try {
    return readdirSync(dir).filter((f) => f.endsWith(".md")).sort().map((f) => join(dir, f));
  } catch {
    return [];
  }
};

/**
  The instruction files a tool reads as its conversation begins, by name, each with what it weighs. Seen on Codex 0.180 and OpenCode 2.6.7
  against a fake service; Claude Code's, Antigravity's and Hermes's as their own guides say it; any other agent is taken to read the project's
  AGENTS.md, else its CLAUDE.md. A project that isn't trusted has the same words told to the tool by its driver, so they count the same.
*/
export function instructionFiles(provider: ProviderId, cwd: string, env: NodeJS.ProcessEnv): { name: string; tokens: number }[] {
  const home = env.HOME || homedir();
  const out: { file: string; text: string }[] = [];
  const seen = new Set<string>();
  const take = (file: string, most = Infinity) => {
    const text = textOf(file);
    if (text === undefined) return 0;
    let at = file;
    try {
      at = realpathSync(file);
    } catch {
      // Gone since: what was read of it stands.
    }
    if (seen.has(at)) return 0;
    seen.add(at);
    out.push({ file, text: text.slice(0, most) });
    return Math.min(text.length, most);
  };
  const first = (dir: string, names: string[], most?: number) => names.reduce((n, f) => n || take(join(dir, f), most), 0);
  const folders = foldersTo(cwd);
  const family = familyOf(provider);
  if (family === "codex") {
    first(env.CODEX_HOME || join(home, ".codex"), ["AGENTS.override.md", "AGENTS.md"]);
    let left = CODEX_MOST;
    for (const dir of folders) if (left > 0) left -= first(dir, ["AGENTS.override.md", "AGENTS.md"], left);
  } else if (family === "opencode") {
    // The person's own for OpenCode, else what they told Claude Code.
    if (!take(join(env.XDG_CONFIG_HOME || join(home, ".config"), "opencode", "AGENTS.md"))) take(join(home, ".claude", "CLAUDE.md"));
    for (const dir of folders) first(dir, ["AGENTS.md", "CLAUDE.md"]);
  } else if (family === "claude") {
    // Each with the files it brings in (@path), as Claude Code follows them.
    const deep = (file: string, d = 0) => {
      const n = out.length;
      take(file);
      const text = out[n]?.text;
      if (text && d < 5) for (const m of text.matchAll(/(?:^|\s)@((?:~|\.{0,2})?\/?[\w./-]+\.(?:md|mdx|txt))\b/gim)) deep(m[1].startsWith("~/") ? join(home, m[1].slice(2)) : resolve(dirname(file), m[1]), d + 1);
    };
    const own = env.CLAUDE_CONFIG_DIR || join(home, ".claude");
    for (const f of [join(own, "CLAUDE.md"), ...mdIn(join(own, "rules")), ...folders.flatMap((dir) => [join(dir, "CLAUDE.md"), join(dir, ".claude", "CLAUDE.md"), join(dir, "CLAUDE.local.md"), ...mdIn(join(dir, ".claude", "rules"))])]) deep(f);
  } else if (family === "antigravity") {
    for (const f of ["GEMINI.md", "AGENTS.md"]) take(join(home, ".gemini", f));
    for (const dir of folders) for (const f of ["GEMINI.md", "AGENTS.md"]) take(join(dir, f));
  } else if (family === "hermes") {
    take(join(env.HERMES_HOME || join(home, ".hermes"), "SOUL.md"));
    first(resolve(cwd), [".hermes.md", "HERMES.md", "AGENTS.md", "CLAUDE.md", ".cursorrules"]);
  } else for (const dir of folders) first(dir, ["AGENTS.md", "CLAUDE.md"]);
  // By its path in the project, or from the person's home: two files of one name are told apart by where they are.
  const top = folders[0];
  const name = (file: string) => (file.startsWith(top + sep) ? relative(top, file).split(sep).join("/") : file.startsWith(home + sep) ? `~/${relative(home, file).split(sep).join("/")}` : basename(file));
  return out.map(({ file, text }) => ({ name: name(file), tokens: Math.round(tokensIn(text)) }));
}
