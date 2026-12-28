/*
  One check in front of every word a person sends (engine.ts rpc): a message, an answer to a question, the reason for a no, changes to
  a plan, a word to one agent, a post on a team's board, and beyond a session's chat a bot's job and routines, what a project's rules
  and memory say, a picture's words, and what goes to other people: a reply to a customer, a commit, a pull request, a comment.
  Whichever box it was typed in, words that hold a key's shape, or a value Vault keeps, wait until the person says what to do
  (VaultGate.tsx shows it), and go on with the key, with its name instead, or not at all. A call that carries words and isn't here is
  on the test's own list, with why (engine/test/vault-gate.test.ts). The message box catches them sooner, as they are typed
  (VaultCatch.tsx); what was let go there passes here.
  No React and no calls of its own, so node can test it (engine/test/vault-gate.test.ts).
*/
import { keysIn, type KeyFound, type RpcMethod, type RpcParams, withoutKeys } from "../../../contracts/src/index.ts";

/** A key found in words. `known`: a value Vault keeps (or a key kept elsewhere in Settings), by its name; no name when the engine couldn't check the words. */
export type Held = KeyFound & { known?: boolean };
export type Spot = { name: string; from: number; to: number };

/* ---------------------------------------------------------------- what was let go */

/** How long Send anyway holds for the keys it was pressed for: long enough for the check, the files and the call that follow. */
const LET_MS = 2 * 60_000;
const let_ = new Map<string, number>();
/** The person said these may go as they are: these and no others, so another key in the same words is still asked about. */
export function letGo(keys: Iterable<string>, now = Date.now()) {
  for (const k of keys) let_.set(k, now + LET_MS);
}
const isLet = (key: string, now: number) => (let_.get(key) ?? 0) > now;

/** The keys in a text that haven't been let go: by their shape, and where the engine says it holds a value Vault keeps. */
export function heldIn(text: string, spots: readonly Spot[], now = Date.now()): Held[] {
  const known: Held[] = spots.map((s) => ({ ...s, what: "", known: true }));
  // A value Vault knows is named as that, whatever it is shaped like.
  const shaped = keysIn(text).filter((k) => !known.some((s) => k.from < s.to && k.to > s.from));
  return [...known, ...shaped].filter((k) => !isLet(text.slice(k.from, k.to), now)).sort((a, b) => a.from - b.from);
}

/** The text with one key's letters changed to its name ($STRIPE_LIVE_KEY), or taken out when it has none. */
export function swapped(text: string, k: { from: number; to: number }, name?: string): string {
  return text.slice(0, k.from) + (name ? `$${name}` : "") + text.slice(k.to);
}

/* ---------------------------------------------------------------- the calls */

/**
  Where words go when it isn't a session's chat, for what is said of a key in them. "people": to someone else as they are, where a
  secret's name would only be read. "kept": saved, and told to the model each time. "model": to one that draws or answers once, and
  can't use a name either. "remote": to a session on another computer.
*/
export type Goes = "people" | "kept" | "model" | "remote";
type Typed = { at: string; text: string; goes?: Goes };
/** `thread`, `project`, `bot`, `routine`: the params that say whose words these are, by their ids. */
type Way = { read(p: Record<string, unknown>): Typed[]; thread?: string; project?: string; bot?: string; routine?: string; goes?: Goes };
/** Whose words are asked about, and where they go. */
export type At = { threadId?: string; projectId?: string; botId?: string; routineId?: string; goes?: Goes };
const field = (...names: string[]) => (p: Record<string, unknown>): Typed[] => names.flatMap((at) => (typeof p[at] === "string" && p[at] ? [{ at, text: p[at] as string }] : []));
/** The same of the maps or the list a param holds: `within("brief", "description")`, or every one of `agents`. */
const within = (name: string, ...names: string[]) => (p: Record<string, unknown>): Typed[] =>
  (Array.isArray(p[name]) ? (p[name] as unknown[]).map((v, i) => [`${name}\0${i}`, v] as const) : [[name, p[name]] as const]).flatMap(([at, v]) => (typeof v === "string" ? (v ? [{ at, text: v }] : []) : field(...names)((v ?? {}) as Record<string, unknown>).map((t) => ({ ...t, at: `${at}\0${t.at}` }))));
/** Each call that carries a person's words out of the window, and which of its fields they are in. */
export const WAYS: { [M in RpcMethod]?: Way } = {
  // What the chat shows in place of the words, too (Liner Design), which is saved beside them.
  "thread.send": { read: (p) => [...field("text")(p), ...within("shown", "text")(p)], thread: "id" },
  "thread.steerAgent": { read: field("text"), thread: "id" },
  "compare.start": { read: field("text"), project: "projectId" },
  "precheck.split": { read: field("text"), project: "projectId" },
  "library.change": { read: field("text") },
  "swarm.post": { read: field("text"), thread: "threadId" },
  "approval.answer": { read: field("reason"), thread: "threadId" },
  "proposal.answer": { read: field("note", "plan"), thread: "threadId" },
  "question.answer": { read: (p) => Object.entries((p.answers ?? {}) as Record<string, unknown>).flatMap(([q, a]) => (typeof a === "string" && a ? [{ at: `answers\0${q}`, text: a }] : [])), thread: "threadId" },
  "offer.answer": { read: field("custom"), thread: "threadId" },
  "swarm.addWorker": { read: field("brief"), thread: "threadId" },
  "security.finding.ask": { read: field("text") },
  "environments.start": { read: field("text"), project: "projectId", goes: "remote" },
  // A message to a bot on its way to another computer: it is sent there, or here if the move fails.
  "alwaysOn.hold": { read: field("text"), bot: "botId", goes: "remote" },
  "bots.create": { read: field("job"), goes: "kept" },
  "bots.update": { read: field("job"), bot: "id", goes: "kept" },
  "bots.addRoutine": { read: field("title", "what"), bot: "botId", goes: "kept" },
  "bots.updateRoutine": { read: field("title", "what"), routine: "id", goes: "kept" },
  "agents.save": { read: within("agents", "soul", "prompt"), goes: "kept" },
  "memory.add": { read: field("fact"), project: "projectId", goes: "kept" },
  "memory.file.write": { read: field("text"), project: "projectId", goes: "kept" },
  "project.rules.save": { read: field("text"), project: "id", goes: "kept" },
  // Told to a later scan that finds the same again.
  "security.finding.dismiss": { read: field("note"), goes: "kept" },
  "security.finding.note": { read: field("text"), goes: "kept" },
  "security.model.write": { read: field("text"), project: "projectId", goes: "kept" },
  "lean.write": { read: field("text"), goes: "kept" },
  // What a secret is for, which agents read beside its name.
  "vault.add": { read: field("note"), goes: "kept" },
  "vault.update": { read: field("note"), goes: "kept" },
  "telegram.update": { read: (p) => [...field("welcome")(p).map((t) => ({ ...t, goes: "people" as const })), ...within("more")(p)], bot: "botId", goes: "kept" },
  "telegram.answer": { read: field("text"), goes: "people" },
  "telegram.learn": { read: field("q", "a"), goes: "people" },
  "git.commit": { read: field("message"), goes: "people" },
  "pr.create": { read: field("title", "body"), goes: "people" },
  "worklists.comment": { read: field("body"), goes: "people" },
  "worklists.review": { read: field("body"), goes: "people" },
  "telegram.try": { read: field("text"), goes: "model" },
  "pictures.make": { read: field("prompt"), goes: "model" },
  "pictures.change": { read: field("words"), goes: "model" },
  "wallpaper.draw": { read: field("prompt"), goes: "model" },
  "icons.draw": { read: (p) => [...within("brief", "description")(p), ...within("subjects")((p.brief ?? {}) as Record<string, unknown>).map((t) => ({ ...t, at: `brief\0${t.at}` }))], goes: "model" },
};

/** The params with one text changed, by its place in them: `at` goes down through maps and lists. */
function put<T>(p: T, at: string, text: string): T {
  const cut = at.indexOf("\0");
  const [name, rest] = cut < 0 ? [at, undefined] : [at.slice(0, cut), at.slice(cut + 1)];
  const next = rest === undefined ? text : put((p as Record<string, unknown>)[name], rest, text);
  return (Array.isArray(p) ? p.map((v, i) => (String(i) === name ? next : v)) : { ...p, [name]: next }) as T;
}

/** The words weren't sent, by the person's choice: the box they were typed in still has them. */
export class NotSent extends Error {
  constructor(goes?: Goes) {
    super(goes === "kept" ? "Not saved. The key is still in your words." : "Not sent. The key is still in your words.");
  }
}

export type Gate = {
  /** Where a text holds a value Vault keeps. None when the engine doesn't answer: the send that follows says so itself. */
  spot(text: string): Promise<Spot[]>;
  /** Asks the person. */
  choose(found: readonly Held[], at: At): Promise<"send" | "save" | "back">;
  /** Keeps a key in Vault and says the name it goes by. */
  save(key: string, k: Held, at: At): Promise<string>;
};

/** A call's params as they may go: as they came, or with keys changed to their names. Throws NotSent when the person keeps the words. */
export async function pass<M extends RpcMethod>(method: M, params: RpcParams<M>, gate: Gate): Promise<RpcParams<M>> {
  let p = params as Record<string, unknown>;
  // Answers given so far are saved as they are picked, with nothing sent: a key in one is left out of what is saved.
  if (method === "question.partial") return { ...p, answers: Object.fromEntries(Object.entries((p.answers ?? {}) as Record<string, string>).map(([q, a]) => [q, withoutKeys(a, undefined, typedKnown)])) } as RpcParams<M>;
  const way = WAYS[method];
  if (!way) return params;
  const id = (name: string | undefined, as: keyof At) => (name && typeof p[name] === "string" ? { [as]: p[name] as string } : {});
  const whose: At = { ...id(way.thread, "threadId"), ...id(way.project, "projectId"), ...id(way.bot, "botId"), ...id(way.routine, "routineId") };
  // A key named in one field goes by that name in the next, with nobody asked again.
  const named = new Map<string, string>();
  for (const w of way.read(p).map((t) => ({ ...t, was: t.text }))) {
    for (const [key, name] of named) w.text = w.text.split(key).join(`$${name}`);
    if (w.text !== w.was) p = put(p, w.at, w.text);
    const found = heldIn(w.text, w.text.trim().length < 6 ? [] : await gate.spot(w.text).catch(() => []));
    if (!found.length) continue;
    const goes = w.goes ?? way.goes;
    const at: At = { ...whose, ...(goes ? { goes } : {}) };
    const said = await gate.choose(found, at);
    if (said === "back") throw new NotSent(goes);
    if (said === "send") {
      letGo(found.map((k) => w.text.slice(k.from, k.to)));
      continue;
    }
    let text = w.text;
    // From the end, so the places of those before stay right.
    for (const k of [...found].reverse()) {
      const key = w.text.slice(k.from, k.to);
      const name = k.known ? k.name : await gate.save(key, k, at);
      named.set(key, name);
      text = swapped(text, k, name);
    }
    p = put(p, w.at, text);
  }
  return p as RpcParams<M>;
}

/* ---------------------------------------------------------------- drafts */

/** Values of Vault's own seen in words being typed in this window: kept out of a saved draft, as a key's shape is. In memory only. */
export const typedKnown = new Set<string>();

/** Saved words with a value found in them only after they were saved: the same text of the store, without it. */
export function cleanedStore(saved: string, value: string): string {
  const as = JSON.stringify(value).slice(1, -1);
  return saved.includes(as) ? saved.split(as).join("[key taken out]") : saved;
}
