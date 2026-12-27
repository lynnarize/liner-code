/*
  Saved ids of API endpoints, moved once to the tool that runs them now. An endpoint's models ran through Claude Code or Codex, by
  its protocol, and its id said so ("claude.api-deepseek", "codex.api-openrouter"); every one runs through OpenCode now
  (contracts ENDPOINT_TOOL), so what was saved under the old id would name a tool that isn't there: a session, a bot, a favourite
  or a model you set as a default. Only the ids of endpoints that are there are moved, and only where a whole value or a key is
  one, never in anything a person or a model wrote.

  A conversation Claude Code or Codex kept can't be opened by OpenCode, so the ids of those go: the session's next turn starts
  from the conversation so far, as one whose tool lost its own session does (runtime.ts handoff).

  An account whose id begins "api-" ("API work", an account of Claude Code's named so) reads as an endpoint's by its id
  (contracts isEndpoint, endpointRef), so it is given another id here, with everything saved under it, before anything reads one.
  It is the same tool with the same folder, so its conversations stay.
*/
import { accountId, type Endpoint, type ToolAccount } from "../../contracts/src/index.ts";

type Saved = { settings?: { endpoints?: Endpoint[]; accounts?: ToolAccount[] } } & Record<string, unknown>;

/** Where words are kept: whatever stands there was written by somebody, even where it reads as an id. */
const WORDS = new Set(["text", "title", "name", "label", "words", "message", "brief", "note", "notes", "prompt", "soul", "description", "instructions", "job", "path", "url", "suggestion", "topic", "question", "answer", "value", "before", "after"]);
/** Where a tool's own id of a conversation is kept, as "<provider>:<id>" (Thread.providerSession, forkSession). */
const SESSION = new Set(["providerSession", "forkSession"]);

/** Moves what `saved` (state.json as it was read) holds, in place; whether anything was. */
export function moveEndpointIds(saved: Saved): boolean {
  const endpoints = Array.isArray(saved.settings?.endpoints) ? saved.settings.endpoints : [];
  const accounts = Array.isArray(saved.settings?.accounts) ? saved.settings.accounts : [];
  // Each provider's id as it was to what it is, and whether the tool behind it is another one now.
  const to = new Map<string, { id: string; other: boolean }>();
  for (const e of endpoints) if (typeof e?.id === "string") for (const tool of ["claude", "codex"]) to.set(`${tool}.${e.id}`, { id: `opencode.${e.id}`, other: true });
  let moved = false;
  for (const a of accounts) {
    if (typeof a?.id !== "string" || accountId(a.id) === a.id) continue;
    const taken = new Set(accounts.filter((x) => x !== a && x?.provider === a.provider).map((x) => x.id));
    let id = accountId(a.id);
    for (let n = 2; taken.has(id); n++) id = `${accountId(a.id)}-${n}`;
    const was = `${a.provider}.${a.id}`;
    // An endpoint of the same id had its place in the list of tools, so what was saved under it is the endpoint's.
    if (!to.has(was)) to.set(was, { id: `${a.provider}.${id}`, other: false });
    a.id = id;
    moved = true;
  }
  if (!to.size) return moved;

  const of = (s: string) => {
    const m = /^@?([a-z]+\.[\w-]+)(?::|$)/.exec(s);
    return m ? to.get(m[1]) : undefined;
  };
  const renamed = (s: string) => {
    const now = of(s);
    if (!now) return s;
    moved = true;
    return s.replace(/^(@?)[a-z]+\.[\w-]+/, (_, at: string) => `${at}${now.id}`);
  };
  /** A thread whose conversation goes with the tool that had it: what its context held was that one's too. */
  const lost = (o: Record<string, unknown>) => {
    const usage = o.usage as Record<string, unknown> | undefined;
    if (usage && typeof usage === "object") for (const k of ["contextTokens", "contextWindow"]) delete usage[k];
  };
  const walk = (x: unknown): unknown => {
    if (typeof x === "string") return renamed(x);
    if (Array.isArray(x)) {
      for (let i = 0; i < x.length; i++) x[i] = walk(x[i]);
      return x;
    }
    if (!x || typeof x !== "object") return x;
    const o = x as Record<string, unknown>;
    for (const [key, v] of Object.entries(o)) {
      if (WORDS.has(key) && typeof v === "string") continue;
      if (SESSION.has(key) && typeof v === "string" && of(v)?.other) {
        moved = true;
        // A fork that never ran its first turn starts from the conversation as text (Runtime.realFork).
        if (key === "forkSession") o[key] = "";
        else (delete o[key], lost(o));
        continue;
      }
      if (key === "sessions" && v && typeof v === "object" && !Array.isArray(v)) for (const [who, ref] of Object.entries(v)) if (typeof ref === "string" && of(ref)?.other) (delete (v as Record<string, unknown>)[who], (moved = true));
      const now = renamed(key);
      const next = walk(v);
      if (now === key) o[key] = next;
      else {
        delete o[key];
        // One saved under the new id already is the later word.
        if (!Object.hasOwn(o, now)) o[now] = next;
      }
    }
    return x;
  };
  walk(saved);
  return moved;
}
