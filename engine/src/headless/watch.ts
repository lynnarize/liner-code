/*
  What `liner status --watch` draws every two seconds: plain lines, no full-screen library. The first says at a glance
  whether Liner runs (green) or not (red, with the keys that start it); then the Mac, the agents, each session at work,
  the last push and the tools. A pure function of what the daemon said, so it's tested as text.
*/

export type WatchSession = { id: string; title: string; status: string; state?: string; agent: string; since?: number; updatedAt: number; asking?: string; quietMs?: number; step?: string };
export type WatchStatus = {
  paired: { to: string; name: string } | null;
  unpaired?: string;
  mac: string;
  macSince?: number;
  update?: string;
  note?: string;
  running: string[];
  maxAgents: number;
  lastPush: { at: number; ok: boolean; error?: string } | null;
  outbox: number;
  runners: Record<string, { state: string; error?: string }>;
  opencodeGo?: { models: string[] | null; note?: string };
};

/** What the agent is told when its turn has run --wrap-after long, or on `liner wrap ID` (daemon.ts wrap; said in liner help run). */
export const WRAP_TEXT = "Time to wrap up: stop exploring and write the deliverable you were asked for now, then end your turn.";

const BOLD = "\x1b[1m";
const GREEN = "\x1b[1;32m";
const RED = "\x1b[1;31m";
const DIM = "\x1b[2m";
const RESET = "\x1b[0m";

/** "12s", "3m 10s", "1h 4m". */
export function took(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** "opencode.e1 · tide-1" from "@opencode.e1:tide-1". */
export function whoOf(agent: string) {
  const ref = agent.replace(/^@/, "");
  const i = ref.indexOf(":");
  return i < 0 ? ref : `${ref.slice(0, i)} · ${ref.slice(i + 1)}`;
}

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/**
  The view's lines. `color`: ANSI colours and the keys' line, for a terminal (printed once without one, keys mean nothing).
  `pairedTo`: the Mac from pairing.json, when the daemon is down.
*/
export function watchLines(v: { up: boolean; s?: WatchStatus; sessions?: WatchSession[]; pairedTo?: string; now: number; color: boolean }): string[] {
  const c = (code: string, text: string) => (v.color ? `${code}${text}${RESET}` : text);
  if (!v.up) {
    return [c(RED, "● Liner is not running"), "", v.pairedTo ? `Paired with ${v.pairedTo}.` : "Not paired yet: liner start --pair CODE --to URL", ...(v.color ? ["", c(DIM, "press s to start, q to quit")] : [])];
  }
  const s = v.s!;
  const out = [c(GREEN, "● Liner is running"), ""];
  if (s.update) out.push(c(BOLD, s.update));
  if (s.unpaired) out.push(c(RED, `Unpaired: ${s.unpaired}`));
  else if (s.paired) {
    const since = s.macSince ? ` since ${clock(s.macSince)} (${took(v.now - s.macSince)})` : "";
    const mac = s.mac === "reachable" ? `Mac reachable${since}` : s.mac === "unreachable" ? c(RED, `Mac unreachable${since}`) : "Mac not asked yet";
    out.push(`Paired with ${s.paired.to} as "${s.paired.name}" · ${mac}`);
  }
  if (s.note) out.push(s.note + ".");
  out.push(`${c(BOLD, `Agents: ${s.running.length} running`)} of ${s.maxAgents}`);
  const busy = (v.sessions ?? []).filter((x) => x.status === "running" || x.status === "waiting");
  for (const x of busy) {
    const state = x.status === "waiting" ? `waiting${x.asking ? `: ${x.asking}` : ""}` : x.state === "quiet" && x.quietMs !== undefined ? `running, quiet ${took(x.quietMs)}${x.step ? ` at ${x.step}` : ""}` : "running";
    out.push(`  ${x.title} · ${whoOf(x.agent)} · ${state} · ${took(v.now - (x.since ?? x.updatedAt))}`);
  }
  if (!busy.length) out.push(c(DIM, "  no session at work"));
  out.push(s.lastPush ? `Last push ${s.lastPush.ok ? "went" : `failed (${s.lastPush.error})`} ${took(v.now - s.lastPush.at)} ago · ${s.outbox} waiting to send` : `${s.outbox} waiting to send`);
  const oc = s.runners.opencode;
  if (oc || s.opencodeGo) {
    const tool = !oc ? "not needed" : oc.state === "ready" ? "ready" : oc.state === "failed" ? `couldn't be fetched: ${oc.error}` : "being fetched";
    const go = s.opencodeGo ? ` · Go: ${s.opencodeGo.note ?? (s.opencodeGo.models ? `${s.opencodeGo.models.length} models` : "asking")}` : "";
    out.push(`OpenCode: ${tool}${go}`);
  }
  if (v.color) out.push("", c(DIM, "q quit the view · f follow the newest session"));
  return out;
}
