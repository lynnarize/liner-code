/*
  What a server gives back of a session (contracts/src/trips.ts TripBack), read as a stranger's word: that computer may not be what it
  was. Nothing in it may reach past the turns done there: only the kinds of item a turn is made of, each field of its own kind, ids that
  are new here, no path outside the folder. Whatever isn't so is left out; what makes the whole of it another thing than the trip that was
  asked about is refused. What it changed is measured here, from the copy that left to the one that came (trips.ts): a server's own list
  or snapshots would be what Undo goes by.

  And nothing in it speaks as the person or as this app: no message of theirs, no answer or yes they gave, no notice, no message that
  waits to be sent, no limit they set, no verdict of the Reviewer's. What a turn makes by itself is all there is (MADE).
*/
import type { Item, Trip, TripBack, Usage } from "../../contracts/src/index.ts";

type Raw = Record<string, unknown>;
/** What an agent's turn makes by itself: the only kinds of row taken from a server. */
const MADE = new Set<string>(["turn", "text", "reasoning", "tool", "plan", "error", "limit"] satisfies Item["kind"][]);
const ID = /^[\w-]{1,80}$/;
const COMMIT = /^[0-9a-f]{40,64}$/;
/** The most of one text, and the most items a trip brings. */
const TEXT = 400_000;
const ITEMS = 20_000;
/** How many turns a trip may have taken. */
const TURNS = 10_000;

const raw = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const str = (v: unknown, n = TEXT) => (typeof v === "string" ? v.slice(0, n) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
const one = <T extends string>(v: unknown, of: readonly T[], or: T): T => of.find((x) => x === v) ?? or;
const list = (v: unknown, n = 2000) => (Array.isArray(v) ? (v.slice(0, n) as unknown[]) : []);
/** Only the fields that say something. */
const some = <T extends Raw>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "")) as Partial<T>;

/** A path in the project's folder, and no other. */
export const inside = (p: unknown): p is string => typeof p === "string" && p.length > 0 && p.length < 4096 && !p.includes("\0") && !p.startsWith("/") && !/^[A-Za-z]:[\\/]/.test(p) && !p.split(/[\\/]/).some((x) => x === ".." || x.toLowerCase() === ".git");
/** What of one item its kind may say; undefined for one that says nothing it may. */
function field(x: Raw): Raw | undefined {
  switch (x.kind as Item["kind"]) {
    case "turn":
      return { agent: str(x.agent, 300), model: str(x.model, 300), status: x.status === "running" ? "stopped" : one(x.status, ["done", "stopped", "error"], "stopped"), ...some({ seconds: num(x.seconds), costUsd: num(x.costUsd), waited: num(x.waited), part: x.part === "fix" ? "fix" : undefined, why: str(x.why, 2000) }) };
    case "text":
    case "reasoning":
      return { text: str(x.text), streaming: false, ...(x.kind === "reasoning" ? some({ seconds: num(x.seconds) }) : {}) };
    case "tool": {
      const a = raw(x.agent);
      const state = a.state === undefined ? undefined : one(a.state, ["done", "failed", "stopped"], "stopped");
      const agent = x.agent ? { name: str(a.name, 200) || "Agent", ...some({ task: str(a.task, 2000), brief: str(a.brief), model: str(a.model, 300), report: str(a.report), tools: num(a.tools), tokens: num(a.tokens), state }) } : undefined;
      return { tool: str(x.tool, 200), toolKind: one(x.toolKind, ["read", "edit", "write", "exec", "search", "fetch", "think", "task", "web", "other"], "other"), title: str(x.title, 2000), status: x.status === "running" ? "stopped" : one(x.status, ["done", "failed", "stopped"], "stopped"), ...some({ input: str(x.input), output: str(x.output), path: str(x.path, 4096), seconds: num(x.seconds), refused: x.refused === true ? true : undefined }), ...(agent ? { agent } : {}) };
    }
    case "plan":
      return { entries: list(x.entries, 500).map((e) => ((p) => ({ title: str(p.title, 2000), status: one(p.status, ["pending", "in_progress", "completed"], "pending"), ...some({ owner: str(p.owner, 200) }) }))(raw(e))) };
    case "error":
      return { message: str(x.message, 20_000), ...(x.why === "refusal" || x.why === "overloaded" ? { why: x.why } : {}), ...(x.provider === "claude" || x.provider === "codex" ? { provider: x.provider } : {}) };
    case "limit":
      return { message: str(x.message, 4000), provider: x.provider === "codex" ? "codex" : "claude", ...some({ until: num(x.until) }) };
    default:
      return undefined;
  }
}

/** Every text in it said of the folder `to` where it speaks of `from`. */
function moved<T>(v: T, from: string, to: string): T {
  if (typeof v === "string") return (v.includes(from) ? v.split(from).join(to) : v) as T;
  if (Array.isArray(v)) return v.map((x) => moved(x, from, to)) as T;
  return v && typeof v === "object" ? (Object.fromEntries(Object.entries(v).map(([k, x]) => [k, moved(x, from, to)])) as T) : v;
}

/** The items as they may come in: those of the turns after `turn`, up to `turns`, with ids that `had` doesn't hold, moved by `shift` onto this Mac's clock, and what they say of that server's folder (`root`) said of the project's (`cwd`). */
export function vetItems(v: unknown, o: { turn: number; turns: number; had: ReadonlySet<string>; shift: number; root?: string; cwd?: string; /** Of a session this Mac has nothing of: what the person wrote is in it as a quote, which orders nothing. */ quote?: boolean }): Item[] {
  const quoted = (x: Raw): Raw => (o.quote && x.kind === "user" && str(x.text) ? { ...x, kind: "text", text: str(x.text).replace(/^/gm, "> ") } : x);
  const all = list(v, ITEMS).map(raw).map(quoted).filter((x) => MADE.has(String(x.kind)) && ID.test(String(x.id)) && !o.had.has(String(x.id)) && Number.isInteger(x.turn) && (x.turn as number) > o.turn && (x.turn as number) <= o.turns);
  const seen = new Set<string>();
  return all.flatMap((x) => {
    const id = String(x.id);
    if (seen.has(id)) return [];
    seen.add(id);
    const made = field(x);
    const said = made && o.root && o.cwd ? moved(made, o.root, o.cwd) : made;
    return said ? [{ ...said, kind: x.kind, id, turn: x.turn, at: Math.max(0, (num(x.at) ?? 0) + o.shift) } as unknown as Item] : [];
  });
}

/** What a server gave back for `trip`, field by field, or a refusal in words when it isn't that trip's. */
export function vetBack(v: unknown, trip: Pick<Trip, "id" | "threadId" | "epoch" | "turn">): Omit<TripBack, "items"> & { items: unknown } {
  const b = raw(v);
  const no = (why: string): never => {
    throw new Error(`What came back ${why}, so nothing of it was taken.`);
  };
  if (b.v !== 1 || b.id !== trip.id || b.threadId !== trip.threadId || b.epoch !== trip.epoch) no("isn't this session's");
  if (![b.commit, b.tree, b.head].every((x) => typeof x === "string" && COMMIT.test(x)) || typeof b.pack !== "string") no("names no files");
  const apart = raw(b.apart);
  if (!b.pack && typeof apart.at !== "string") no("holds no files");
  const t = raw(b.thread);
  const turns = Number(t.turns);
  if (!Number.isInteger(turns) || turns < trip.turn || turns > trip.turn + TURNS) no("counts its turns wrong");
  const u = raw(t.usage);
  const usage: Usage = { inputTokens: num(u.inputTokens) ?? 0, outputTokens: num(u.outputTokens) ?? 0, cacheReadTokens: num(u.cacheReadTokens) ?? 0, costUsd: num(u.costUsd) ?? 0 };
  const l = raw(t.limit);
  const p = raw(t.problem);
  const provider = l.provider === "codex" ? "codex" : "claude";
  return {
    v: 1,
    id: trip.id,
    threadId: trip.threadId,
    epoch: trip.epoch,
    commit: String(b.commit),
    tree: String(b.tree),
    head: String(b.head),
    pack: String(b.pack),
    ...(typeof b.base === "string" ? { base: b.base } : {}),
    thread: {
      turns,
      usage,
      status: one(t.status, ["idle", "running", "waiting", "limited", "error", "done"], "done"),
      ...(t.limit ? { limit: { message: str(l.message, 4000), provider, ...(num(l.until) ? { until: num(l.until)! } : {}), ...(num(l.at) ? { at: num(l.at)! } : {}) } } : {}),
      ...(t.problem ? { problem: { kind: one(p.kind, ["auth", "rate-limit", "network", "timeout", "model", "runner", "unknown"], "unknown"), message: str(p.message, 4000), at: num(p.at) ?? 0 } } : {}),
    },
    items: b.items,
    // Names a person can read, and nothing an agent could take for a sentence: they are told to it too.
    left: list(b.left, 50).flatMap((x) => (inside(x) && /^[\w@.+~()[\]/-]{1,160}$/.test(x) ? [x] : [])),
    // Told apart from any word of a chat by its length and its depth.
    ...(typeof b.root === "string" && /^\/[^\0\n]{8,1000}$/.test(b.root) && b.root.split("/").length > 3 ? { root: b.root } : {}),
    ...(!b.pack ? { apart: { why: str(apart.why, 300), at: str(apart.at, 1000).replace(/[\0\n]/g, " ") } } : {}),
    ...(b.cut === "between" || b.cut === "midstep" ? { cut: b.cut } : {}),
    now: num(b.now) ?? 0,
  };
}
