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
