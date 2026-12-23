/*
  A bot's tools for working with the person's other bots, as its model is told of them: data only, like bot-tools.ts, since mcp.ts
  runs on its own and reads this list through liner-tools.ts. bots.ts hands their calls on (bot-asks.ts, bot-plan.ts). They are
  offered in a bot's own chat only, beside its other tools: never in a group chat or a seat, and to no other session. Each stays
  well under a kilobyte (liner-tools.test.ts).
*/
import type { ToolDef } from "./liner-tools.ts";

export const TEAM_TOOL_NAMES = ["bot_message", "bot_plan"];

/** A row of the plan: whose it is, the work it gets at Start, and the row whose work it waits for, if any. */
const row = { type: "object", properties: { bot: { type: "string" }, title: { type: "string" }, brief: { type: "string" }, after: { type: "string" } }, required: ["bot", "title", "brief"] };

export const TEAM_TOOLS: ToolDef[] = [
  {
    name: "bot_message",
    description:
      "Writes to another of the person's bots (bot_status names them), in words: a question, or something it should look into within its own job. It reads only this message, so say all it needs. Its answer comes back to you here as a message from Liner Code. After it, end your turn; don't wait. Never use it to answer a bot that wrote to you: your last words do that. A chain stops after 4 hand-ons: then answer with what you know, or ask the person. To ask the person, use bot_ask.",
    inputSchema: { type: "object", properties: { to: { type: "string", description: "The bot's name" }, message: { type: "string" } }, required: ["to", "message"] },
  },
  {
    name: "bot_plan",
    description:
      "Shows the person a plan for several bots as a card, a row per bot with work. bot: a bot's name (your own too), or helper, a plain session. title and brief: its work, in a copy of the project; the brief says all it needs, as it reads nothing of this chat. after: another row's bot whose work must end done first, as a review waits for the change. Nothing starts until the person presses Start. One that waits for Start is replaced by a new one. First say in a sentence that this is how you'd split it; write nothing after it.",
    inputSchema: { type: "object", properties: { project: { type: "string", description: "A project's name, as bot_status lists them" }, rows: { type: "array", items: row } }, required: ["project", "rows"] },
  },
];
