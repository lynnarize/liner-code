import type { AgentChat, AgentChatPart, AgentStep, ToolKind } from "../../../contracts/src/index.ts";
import type { OpenOptions } from "./types.ts";

/*
  A bot's chat on Liner Code Cli (OpenOptions.chat), which the person adds as an ACP agent in Settings: `liner-code acp`.

  Its chat is a process of its own, `liner-code acp --chat`, that is made with no tool but those of the server it is handed: no files,
  commands or agents, and none of the project's or the person's instructions, skills and prompts. What Liner Code looks at itself:

  - Which program it is, by its --version, each time before a chat starts. An agent of another name, or one from before --chat, starts none.
  - That the process says it is such a chat as it starts (`_meta["liner-code"].chat`).
  - The names of the tools its model is given, asked before each message (TOOLS). One that isn't a bot's, and nothing is sent.

  The program answers all three for itself: a changed one that lies isn't found out, as with any program the person adds. A step that
  isn't one of the bot's tools still stops the turn as it shows (acp.ts stray).

  A session of a bot's work is an ordinary one: in `acp` it asks Liner Code about every command and change, whatever the person set
  for their terminal. Only --allow-commands takes that away, so a command that has it runs no bot (chatsWith).
*/

/** The first version with --chat. */
export const LINER_CLI_BOTS_FROM = "0.4.0";
/** The first version that takes Liner Code's own tools over the pipe it is driven by, with no helper process for them (acp.ts, piped). */
export const LINER_CLI_ALONE_FROM = "0.7.0";
/** The first version whose lead splits a large job among agents by itself, and that looks again at what a fast model changed, each with a word that says otherwise. */
export const LINER_CLI_TEAMS_FROM = "0.10.0";
/**
  What a session starts it with beside `acp`. A session of Liner Code's own team (its lead and its workers), a pair's sidekick, a side chat
  and a scan are told to split nothing by themselves: the team would be split twice, and the others bring no agents. And none looks again
  where the person turned that off. An older one does neither, and ends at a word it doesn't know, so it is given none (acp.ts).
*/
export function sessionWords(o: Pick<OpenOptions, "chat" | "swarm" | "sidekick" | "side" | "scan" | "secondLook">): string[] {
  return o.chat ? [] : [...(o.swarm || o.sidekick || o.side || o.scan ? ["--team", "off"] : []), ...(o.secondLook === false ? ["--review", "off"] : [])];
}
/** What it says it is under `_meta`, and takes there. */
export const LINER_CLI = "liner-code";
/** Asks which tools its model is given, once its servers have listed theirs. */
export const TOOLS = "_liner-code/tools";

/** The version of Liner Code Cli a `--version` answer names ("Liner Code Cli 0.4.0"); undefined for another program's. */
export const linerCliVersion = (said: string | undefined) => /^Liner Code Cli (\d+\.\d+\.\d+)\b/.exec(said ?? "")?.[1];
/** Whether a command an agent was added with can start a chat too, as far as its words say. */
export const chatsWith = (cmd: readonly string[]) => cmd.slice(1).includes("acp") && !cmd.some((a) => a.startsWith("--allow-commands"));

/** Why nothing may be sent to a chat with these tools (TOOLS' answer), or undefined where all of them are the bot's. */
export function notOnlyBots(answer: unknown, server: string, tools: readonly string[]): string | undefined {
  const named = (answer as { tools?: unknown } | null | undefined)?.tools;
  if (!Array.isArray(named)) return "Liner Code Cli didn't say which tools it gives this bot, so nothing was sent.";
  if (!named.length) return "The bot's own tools didn't start in Liner Code Cli, so nothing was sent. Send your message again.";
  const other = named.find((n) => typeof n !== "string" || !n.startsWith(`${server}_`) || !tools.includes(n.slice(server.length + 1)));
  return other === undefined ? undefined : `Liner Code Cli would give this bot a tool that isn't the bot's (${String(other).slice(0, 60)}), so nothing was sent. Update it, or give the bot another model.`;
}

/*
  Its subagents. Each is a call of its own (`agent-3`), in the words Hermes's delegations come in, so an older Liner Code shows it too.
  Beside them, under `_meta["liner-code"].agent`, it says how that agent stands, with only the steps that are new or changed since it
  last did: a hundred agents at work would otherwise send their whole lists again each second. Here they are put together again.
*/

/** Asks it to stop one of its agents, the others and the turn going on: answered `{ stopped }`. */
export const STOP_AGENT = "_liner-code/stop_agent";
/** Asks for the whole conversation of one of its agents, which it keeps in the session's own file: also of a session that isn't open. */
export const AGENT_CHAT = "_liner-code/agent_chat";
/** How long it has to answer that. */
export const AGENT_CHAT_MS = 10_000;
/** Gives its main agent a message while it works, read at its next step: answered `{ steered }`, false for one that came as the turn ended. */
export const STEER = "_liner-code/steer";
/** What it says under `_meta["liner-code"]` of an answer or of what it can do. */
export const saidByCli = (x: unknown) => ((x as { _meta?: Record<string, unknown> } | null | undefined)?._meta?.[LINER_CLI] ?? {}) as Record<string, unknown>;
/** How many of an agent's steps its row keeps (AgentRun.steps). */
const STEPS_KEPT = 40;
export type CliAgent = { id: number; /** Its job in a few words, from the version that says it. */ title?: string; state: "running" | "done" | "failed" | "stopped"; now?: string; tools?: number; tokens?: number; report?: string; /** By its number, which counts from 1. */ steps: ReadonlyMap<number, AgentStep> };

const STATES: Record<string, CliAgent["state"]> = { working: "running", done: "done", failed: "failed", stopped: "stopped" };
const words = (v: unknown, most: number) => (typeof v === "string" && v.trim() ? (v.trim().length > most ? `${v.trim().slice(0, most - 1)}…` : v.trim()) : undefined);
const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : undefined);

/** The session and the number of an agent, as its row's taskId has them. */
export const agentAt = (taskId: string) => ({ sessionId: taskId.slice(0, Math.max(0, taskId.lastIndexOf("#"))), agent: Number(taskId.slice(taskId.lastIndexOf("#") + 1)) });

/** Its answer to AGENT_CHAT as the app shows it: a part it doesn't know is left out, and undefined is no such answer. */
export function saidChat(answer: unknown, kindOf: (kind: string) => ToolKind): AgentChat | undefined {
  const a = answer as { parts?: unknown; next?: unknown; more?: unknown; working?: unknown; writing?: unknown } | null | undefined;
  if (!Array.isArray(a?.parts) || typeof a.next !== "number") return undefined;
  const parts = (a.parts as (Record<string, unknown> | null)[]).flatMap((x): AgentChatPart[] => {
    const str = (k: string) => (typeof x?.[k] === "string" ? (x[k] as string) : undefined);
    const cut = x?.cut === true ? { cut: true as const } : {};
    const [asked, said, note, call, result] = ["user", "text", "note", "call", "result"].map(str);
    if (asked !== undefined) return [{ kind: "asked", text: asked }];
    if (note !== undefined) return [{ kind: "note", text: note }];
    if (call !== undefined) return [{ kind: "call", id: call, title: words(x!.title, 200) ?? "Use a tool", toolKind: kindOf(str("kind") ?? ""), ...(str("path") ? { path: str("path") } : {}), ...(str("command") ? { command: str("command") } : {}), ...(str("change") ? { change: str("change") } : {}), ...cut }];
    // A result has its words under `text` too, so it is looked at first.
    if (result !== undefined) return [{ kind: "result", id: result, text: said ?? "", ...(x!.failed === true ? { failed: true as const } : {}), ...cut }];
    return said === undefined ? [] : [{ kind: "said", text: said }];
  });
  return { parts, next: a.next, more: a.more === true, ...(a.working === true ? { working: true as const } : {}), ...(typeof a.writing === "string" && a.writing.trim() ? { writing: a.writing } : {}) };
}

/** An agent as its call's `_meta` now says it is, on what was said before; what was known stays as it is where that says nothing of one. */
export function heardAgent(before: CliAgent | undefined, meta: unknown, kindOf: (kind: string) => ToolKind): CliAgent | undefined {
  const said = ((meta as Record<string, unknown> | null | undefined)?.[LINER_CLI] as { agent?: Record<string, unknown> } | undefined)?.agent;
  const id = count(said?.id);
  if (!said || !id) return before;
  const steps = new Map(before?.steps);
  for (const x of Array.isArray(said.steps) ? (said.steps as Record<string, unknown>[]) : []) {
    const n = count(x?.n);
    const title = words(x?.title, 200)?.replace(/\s+/g, " ");
    if (!n || !title) continue;
    const at = count(x.at);
    const path = words(x.path, 1000);
    steps.set(n, { title, toolKind: kindOf(String(x.kind)), status: x.status === "running" || x.status === "failed" ? x.status : "done", ...(path ? { path } : {}), ...(at ? { at } : {}) });
  }
  return {
    id,
    title: words(said.title, 80)?.replace(/\s+/g, " ") ?? before?.title,
    state: STATES[String(said.state)] ?? "running",
    now: words(said.now, 200),
    tools: count(said.tools) ?? before?.tools,
    tokens: count(said.tokens) ?? before?.tokens,
    report: typeof said.report === "string" && said.report.trim() ? said.report.trim() : before?.report,
    steps: new Map([...steps].sort(([a], [b]) => a - b).slice(-STEPS_KEPT)),
  };
}
