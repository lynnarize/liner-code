/*
  An agent using a session's Browser. The engine asks (an agent.browser event); the session's
  Browser surface answers when it's on screen. When it isn't, the session opens it, if the
  session itself is open; otherwise the app keeps a Browser for it out of sight, where the page's
  scripts run and its console is read just the same.
  Only with no window at all does the agent hear that the Browser isn't open, and the engine
  reads the page from the server instead.
*/
import { useSyncExternalStore } from "react";
import type { AgentBrowserOp } from "@contracts";
import { bridge, isNative } from "./bridge";
import { getState, onStream, rpc, saidBy } from "./engine";
import { letGo } from "./hidden-browsers";
import { NO_BROWSER, noPagesWords, PLACE } from "./place.ts";

/** What a Browser says no with to an agent and to you alike (an address either of you opens): `told` is what the agent hears, in English whatever the window speaks. */
export class Refused extends Error {
  readonly told: string;
  constructor(told: string, shown: string) {
    super(shown);
    this.told = told;
  }
}
type Handler = (op: AgentBrowserOp, args: Record<string, unknown>) => Promise<unknown>;
/** Each session's Browsers that can answer, the newest last: the one on screen over the hidden one. */
const handlers = new Map<string, Handler[]>();
const openers = new Map<string, () => void>();
const arrived = new Map<string, Set<() => void>>();

/** A Browser of a session answers for it while it's mounted. */
export function onAgentBrowser(threadId: string, fn: Handler) {
  handlers.set(threadId, [...(handlers.get(threadId) ?? []), fn]);
  for (const f of arrived.get(threadId) ?? []) f();
  return () => {
    const rest = (handlers.get(threadId) ?? []).filter((h) => h !== fn);
    if (rest.length) handlers.set(threadId, rest);
    else handlers.delete(threadId);
  };
}

/** An open session can bring its Browser up when an agent wants it. */
export function onBrowserWanted(threadId: string, open: () => void) {
  openers.set(threadId, open);
  return () => {
    if (openers.get(threadId) === open) openers.delete(threadId);
  };
}

/* ---------- Hidden Browsers, for sessions that aren't on screen ---------- */

/** Sessions an agent drives out of sight, and when each was last used; one idle for two minutes is let go (hidden-browsers.ts). */
const hidden = new Map<string, number>();
let shown: string[] = [];
const watchers = new Set<() => void>();
const changed = () => {
  shown = [...hidden.keys()];
  for (const w of watchers) w();
};
setInterval(() => {
  const before = hidden.size;
  for (const id of letGo(hidden, Date.now(), (t) => getState().threads.some((x) => x.id === t && x.status === "waiting"))) hidden.delete(id);
  if (hidden.size !== before) changed();
}, 30_000);

/** The sessions whose Browser the app keeps out of sight right now. */
export function useHiddenBrowsers() {
  return useSyncExternalStore(
    (f) => (watchers.add(f), () => void watchers.delete(f)),
    () => shown,
  );
}

const top = (threadId: string) => handlers.get(threadId)?.at(-1);

function handlerFor(threadId: string, wait: number) {
  const have = top(threadId);
  if (have) {
    // The session's own Browser came up over the hidden one: the hidden copy goes, rather than run on out of sight.
    if (hidden.has(threadId)) {
      if ((handlers.get(threadId)?.length ?? 0) > 1) (hidden.delete(threadId), changed());
      else hidden.set(threadId, Date.now());
    }
    return Promise.resolve(have);
  }
  const open = openers.get(threadId);
  if (open) open();
  else {
    hidden.set(threadId, Date.now());
    changed();
  }
  return new Promise<Handler | undefined>((resolve) => {
    const set = arrived.get(threadId) ?? new Set();
    const done = () => {
      set.delete(done);
      // The last one waiting for this session: its entry goes too, rather than stay as an empty set.
      if (!set.size && arrived.get(threadId) === set) arrived.delete(threadId);
      clearTimeout(timer);
      resolve(top(threadId));
    };
    const timer = setTimeout(done, wait);
    set.add(done);
    arrived.set(threadId, set);
  });
}

/**
  A page you opened from the session's Terminal (⌘-click on localhost:5173): the session's Browser
  comes up and goes there the way an agent's `open` does.
*/
export async function browseTo(threadId: string, url: string) {
  if (PLACE) throw new Error(noPagesWords(getState().servers.find((x) => x.id === PLACE)?.name ?? "that server"));
  const h = await handlerFor(threadId, 5000);
  if (!h) throw new Error("The session's Browser didn't open.");
  // Yours, not the agent's: the Browser doesn't say the agent is using it.
  await h("open", { url, yours: true });
}

/** This window, among several that may have a session open: the engine asks the one that answered before (agent-tools.ts browser). */
const WINDOW = crypto.randomUUID();
/** What was asked of this window in the last minute, by its id. */
const heard = new Set<string>();

export function startAgentBrowser() {
  return onStream((e) => {
    if (e.type !== "agent.browser") return;
    // Said a second time while no window had let on that it heard it: one is never done twice.
    if (heard.has(e.id)) return;
    heard.add(e.id);
    window.setTimeout(() => heard.delete(e.id), 60_000);
    // In a server's page there is no Browser: a page it names would be this Mac's, and its picture would go to that server.
    if (PLACE) return void rpc("agent.browser.reply", { id: e.id, ok: false, error: NO_BROWSER }).catch(() => {});
    // Said at once, so the engine doesn't take a page that is long in answering for a window that is closed (agent-tools.ts reply).
    void rpc("agent.browser.reply", { id: e.id, ok: true, value: { heard: true, ...(e.args.by === WINDOW ? { coming: true } : {}) } }).catch(() => {});
    // A design's picture, for its agent: drawn out of sight by the shell, no Browser needed. A
    // window that can't (the app's preview in a web browser) says so the way an absent one does,
    // so the app's own answer wins when both are open.
    if (e.op === "shot") {
      const { url, width, height } = e.args as { url: string; width: number; height: number };
      if (!isNative()) return void rpc("agent.browser.reply", { id: e.id, ok: false, error: "Pictures of designs need the Liner Code app; this window isn't open in Liner Code." }).catch(() => {});
      void bridge.shotPage(url, width, height).then(
        (value) => rpc("agent.browser.reply", { id: e.id, ok: true, value }),
        (err) => rpc("agent.browser.reply", { id: e.id, ok: false, error: err instanceof Error ? err.message : String(err) }),
      ).catch(() => {});
      return;
    }
    const { by, ...args } = e.args;
    if (by !== undefined && by !== WINDOW) return void rpc("agent.browser.reply", { id: e.id, ok: false, error: "That page isn't open in Liner Code here." }).catch(() => {});
    void (async () => {
      const h = await handlerFor(e.threadId, 5000);
      if (!h) return void rpc("agent.browser.reply", { id: e.id, ok: false, error: "This session isn't open in Liner Code, so its Browser isn't open either." }).catch(() => {});
      try {
        const value = await h(e.op, args);
        await rpc("agent.browser.reply", { id: e.id, ok: true, value: value && typeof value === "object" ? { ...value, by: WINDOW } : value });
      } catch (err) {
        await rpc("agent.browser.reply", { id: e.id, ok: false, error: err instanceof Refused ? err.told : saidBy(err) }).catch(() => {});
      }
    })();
  });
}
