/*
  Liner Code's tools as an MCP server, wherever its messages come from: a process of its own on stdio (mcp.ts), or the engine itself, for an
  agent that takes them over the pipe it already has (providers/acp.ts, piped). It lists the tools and passes each call to the engine with the
  session's key; the engine does the work (agent-tools.ts). It imports nothing from the engine but the list of tools, which is only data.
*/
import { readFileSync } from "node:fs";
import { BOT_ENV, SECURITY_ENV, toolsFor } from "./liner-tools.ts";
import { LESS_ENV } from "./bot-kit-tools.ts";
import { VERSION } from "./version.ts";

type Msg = { jsonrpc: "2.0"; id?: number | string; method?: string; params?: Record<string, unknown> };
/** What a call its tool cancelled comes to: no answer at all, as MCP has it (the tool has stopped waiting for one). */
const CANCELLED = Symbol("cancelled");

/** One session's server. `env`: what agent-tools.ts serverFor gave it. `write`: where its messages go. */
export function linerServer(env: Record<string, string | undefined>, write: (m: Record<string, unknown>) => void) {
  const url = env.LINER_SURFACE_URL ?? "";
  /** The session's key, from the file the engine wrote for it (agent-tools.ts serverFor); an environment is where anything running as you could read it. */
  const key = (() => {
    if (env.LINER_SURFACE_KEY) return env.LINER_SURFACE_KEY;
    try {
      return readFileSync(env.LINER_SURFACE_KEY_FILE ?? "", "utf8").trim();
    } catch {
      return "";
    }
  })();
  /** The tools of its kind this bot isn't offered (bot-kit-tools.ts lessFor); empty for every other session. */
  const less = (env[LESS_ENV] ?? "").split(",").filter(Boolean);
  /** The calls at work, by their request's id: one its tool cancels (it gave up on it) is let go, which ends a brief at work for it too. */
  const calls = new Map<string | number, AbortController>();
  const send = (m: Record<string, unknown>) => write({ jsonrpc: "2.0", ...m });

  /**
    A call that waits for the person (an install card) or on a sidekick's brief says so every 20 seconds, when its tool asked
    for progress: one that resets its wait on progress (the MCP SDK's resetTimeoutOnProgress) then
    doesn't give up after a minute.
  */
  async function call(id: string | number, name: string, args: unknown, progress?: string | number) {
    let n = 0;
    const ac = new AbortController();
    calls.set(id, ac);
    const message = name === "sidekick" ? "The sidekick is working on the brief" : name === "subagent" ? "The subagent is working on the task" : "Waiting for the person to answer";
    const beat = progress === undefined ? undefined : setInterval(() => send({ method: "notifications/progress", params: { progressToken: progress, progress: ++n, message } }), 20_000);
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-liner-surface": key }, body: JSON.stringify({ tool: name, args: args ?? {} }), signal: ac.signal });
      const b = (await r.json()) as { ok: boolean; result?: unknown; error?: string };
      // Only the tool's cancel aborts it, so an answer that came in just after one goes unsent too.
      if (ac.signal.aborted) return CANCELLED;
      return b.ok ? b.result : { content: [{ type: "text", text: b.error ?? "Liner Code didn't answer." }], isError: true };
    } catch {
      return ac.signal.aborted ? CANCELLED : { content: [{ type: "text", text: "Liner Code isn't running, so its tools aren't there." }], isError: true };
    } finally {
      clearInterval(beat);
      // A later call may have taken its id by now: that one stays.
      if (calls.get(id) === ac) calls.delete(id);
    }
  }

  return {
    /** Takes one message of the agent's. */
    hear(m: Msg) {
      if (m?.method === "notifications/cancelled") {
        const of = m.params?.requestId;
        if (typeof of === "string" || typeof of === "number") calls.get(of)?.abort();
        return;
      }
      // Valid JSON needn't be a message: null, say.
      if (m?.id === undefined) return;
      if (m.method === "initialize") {
        send({
          id: m.id,
          result: {
            protocolVersion: String(m.params?.protocolVersion ?? "2025-06-18"),
            capabilities: { tools: {} },
            serverInfo: { name: "liner", title: "Liner Code", version: VERSION },
            // A bot's chat is offered only its own tools (liner-tools.ts toolsFor), so it is told only of those.
            instructions: env[BOT_ENV] === "room" ? "Your tools as the lead of a group chat in Liner Code: group_plan shows the person your plan as a card, and nothing starts until they press Start; group_status says where the work stands; group_ask asks another bot of the group in words; bot_ask asks the person a choice." : env[BOT_ENV] === "seat" ? "Your tools as a bot in a group chat in Liner Code: group_ask asks another bot of the group in words, and group_status says who is in it and where the work stands." : env[BOT_ENV] === "main" && !less.includes("bot_name") ? "Your own tools as the person's main bot in Liner Code: bot_work starts work in one of their projects, bot_status says where it stands, bot_job and bot_remember keep your job and what you learned, bot_forget takes a line back, bot_ask asks the person a choice, bot_name takes the name they gave you, bot_make makes a new bot they asked for, once they say on a card which model it thinks with, bot_projects shows the projects you may work in, bot_routine offers a routine or a change to one, and bot_wait sets a wait a command ends, bot_message writes to another of the person's bots and bot_plan shows the person a plan for several of them, which only their Start begins; in a turn you woke for by yourself, wake_quiet says there is nothing new and wake_failed says why you couldn't." : env[BOT_ENV] === "1" || env[BOT_ENV] === "main" ? "Your own tools as a bot in Liner Code: bot_work starts work in one of the person's projects, bot_status says where it stands, bot_job and bot_remember keep your job and what you learned, bot_forget takes a line back, bot_ask asks the person a choice, bot_skill and bot_file read a skill or a file the person gave you, bot_recall looks up older words of this chat, bot_suggest offers a skill, bot_routine offers a routine or a change to one, and bot_wait sets a wait a command ends; in a turn you woke for by yourself, wake_quiet says there is nothing new and wake_failed says why you couldn't." : `Liner Code's own surfaces. Use the browser tools to check a web app you changed on its dev server, the device tools for an iOS app in the simulator, show_page to show a chart or table instead of describing it, and design_show for a screen, page or prototype you design. On Liner Design's canvas (a message that starts with "## Design"), each frame is one HTML file in .liner/designs/<file>/frames/: read design_files first, draw with design_frame or your own file tools, change one part with design_node, look with design_shot, and record a build with design_built. ${env[SECURITY_ENV] === "scan" ? "In this Liner Security scan (Read only), report each problem you find with security_report_finding, never by editing a file. " : ""}To connect a service through MCP for every agent tool, or to make a panel or small app inside Liner Code, read liner_inspect, then ask with addon_install.`,
          },
        });
      } else if (m.method === "tools/list") send({ id: m.id, result: { tools: toolsFor(env).filter((t) => !less.includes(t.name)) } });
      else if (m.method === "tools/call") {
        const token = (m.params?._meta as { progressToken?: string | number } | undefined)?.progressToken;
        const id = m.id;
        void call(id, String(m.params?.name ?? ""), m.params?.arguments, token).then((result) => result === CANCELLED || send({ id, result }));
      } else if (m.method === "ping") send({ id: m.id, result: {} });
      else send({ id: m.id, error: { code: -32601, message: `No method ${m.method}` } });
    },
    /** Lets go of every call at work: the session is over. */
    close() {
      for (const c of calls.values()) c.abort();
    },
  };
}
