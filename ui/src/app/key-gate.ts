/*
  One check in front of every word a person sends (engine.ts rpc): a message, an answer to a question, the reason for a no, changes to
  a plan, a word to one agent, a post on a team's board. Whichever box it was typed in, words that hold a key's shape, or a value
  Vault keeps, wait until the person says what to do (VaultGate.tsx shows it), and go on with the key, with its name instead, or not
  at all. The message box catches them sooner, as they are typed (VaultCatch.tsx); what was let go there passes here.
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

type Typed = { at: string; text: string };
type Way = { read(p: Record<string, unknown>): Typed[]; thread?: string; project?: string };
const field = (...names: string[]) => (p: Record<string, unknown>): Typed[] => names.flatMap((at) => (typeof p[at] === "string" && p[at] ? [{ at, text: p[at] as string }] : []));
/** Each call that carries a person's words to an agent, and which of its fields they are in. */
export const WAYS: { [M in RpcMethod]?: Way } = {
  "thread.send": { read: field("text"), thread: "id" },
  "thread.steerAgent": { read: field("text"), thread: "id" },
  "compare.start": { read: field("text"), project: "projectId" },
  "precheck.split": { read: field("text"), project: "projectId" },
  "library.change": { read: field("text") },
  "swarm.post": { read: field("text"), thread: "threadId" },
  "approval.answer": { read: field("reason"), thread: "threadId" },
  "proposal.answer": { read: field("note", "plan"), thread: "threadId" },
  "question.answer": { read: (p) => Object.entries((p.answers ?? {}) as Record<string, unknown>).flatMap(([q, a]) => (typeof a === "string" && a ? [{ at: `answers\0${q}`, text: a }] : [])), thread: "threadId" },
};

function put(p: Record<string, unknown>, at: string, text: string): Record<string, unknown> {
  const [name, key] = at.split("\0");
  return key === undefined ? { ...p, [name]: text } : { ...p, [name]: { ...(p[name] as Record<string, unknown>), [key]: text } };
}

/** The words weren't sent, by the person's choice: the box they were typed in still has them. */
export class NotSent extends Error {
  constructor() {
    super("Not sent. The key is still in your words.");
  }
}

export type Gate = {
  /** Where a text holds a value Vault keeps. None when the engine doesn't answer: the send that follows says so itself. */
  spot(text: string): Promise<Spot[]>;
  /** Asks the person. */
  choose(found: readonly Held[], at: { threadId?: string; projectId?: string }): Promise<"send" | "save" | "back">;
  /** Keeps a key in Vault and says the name it goes by. */
  save(key: string, k: Held, at: { threadId?: string; projectId?: string }): Promise<string>;
};

/** A call's params as they may go: as they came, or with keys changed to their names. Throws NotSent when the person keeps the words. */
export async function pass<M extends RpcMethod>(method: M, params: RpcParams<M>, gate: Gate): Promise<RpcParams<M>> {
  let p = params as Record<string, unknown>;
  // Answers given so far are saved as they are picked, with nothing sent: a key in one is left out of what is saved.
  if (method === "question.partial") return { ...p, answers: Object.fromEntries(Object.entries((p.answers ?? {}) as Record<string, string>).map(([q, a]) => [q, withoutKeys(a, undefined, typedKnown)])) } as RpcParams<M>;
  const way = WAYS[method];
  if (!way) return params;
  const at = { ...(way.thread && typeof p[way.thread] === "string" ? { threadId: p[way.thread] as string } : {}), ...(way.project && typeof p[way.project] === "string" ? { projectId: p[way.project] as string } : {}) };
  for (const w of way.read(p)) {
    const found = heldIn(w.text, w.text.trim().length < 6 ? [] : await gate.spot(w.text).catch(() => []));
    if (!found.length) continue;
    const said = await gate.choose(found, at);
    if (said === "back") throw new NotSent();
    if (said === "send") {
      letGo(found.map((k) => w.text.slice(k.from, k.to)));
      continue;
    }
    let text = w.text;
    // From the end, so the places of those before stay right.
    for (const k of [...found].reverse()) text = swapped(text, k, k.known ? k.name : await gate.save(w.text.slice(k.from, k.to), k, at));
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
