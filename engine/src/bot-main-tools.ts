/*
  The main bot's own tools, beside the ones every bot's chat has (bot-tools.ts, bot-wake-tools.ts): data only, as those files
  are, since mcp.ts runs on its own and reads this list through liner-tools.ts. bot-main.ts answers them. They are offered in
  the main bot's own chat only (LINER_BOT "main"), and none of them makes or allows anything: a suggested bot is made by the
  person's press on its card, and which projects it may work in is theirs to tick. Each stays well under a kilobyte
  (bots-tools.test.ts).
*/
import type { ToolDef } from "./liner-tools.ts";

export const MAIN_TOOL_NAMES = ["bot_name", "bot_propose", "bot_projects"];

/** One bot it suggests. */
const draft = {
  type: "object",
  properties: { name: { type: "string" }, role: { type: "string" }, job: { type: "string" }, shape: { type: "string" }, colour: { type: "string" }, model: { type: "string" }, reads_only: { type: "boolean" } },
  required: ["name"],
};

export const MAIN_TOOLS: ToolDef[] = [
  { name: "bot_name", description: "Takes the name the person gave you in this chat, as they wrote it. Only when they said what to call you. They see it, and can change it on your page.", inputSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } },
  {
    name: "bot_propose",
    description:
      "Suggests one to four new bots to the person as a card. Nothing is made unless they press Make. name: one or two words none of their bots has. role: a ready-made role that fits, such as telegram-support for customers on Telegram: it brings its job, skills and a routine, so job is then only what the person said on top, or left out. job: with no role, what it looks after and how, in a few plain sentences: all it is told. reads_only: true for one that only reads. shape, colour (squircle, octopus; navy, teal) and model are optional. After it, say in a sentence what they would do and end your turn.",
    inputSchema: { type: "object", properties: { bots: { type: "array", items: draft } }, required: ["bots"] },
  },
  { name: "bot_projects", description: "Shows the person their projects as a card, where they tick the ones you may start work in. Use it when you first ask what to look at, or when they want to change it. After it, end your turn.", inputSchema: { type: "object", properties: {} } },
];
