/*
  The main bot's own tools, beside the ones every bot's chat has (bot-tools.ts, bot-wake-tools.ts): data only, as those files
  are, since mcp.ts runs on its own and reads this list through liner-tools.ts. bot-main.ts answers them. They are offered in
  the main bot's own chat only (LINER_BOT "main"; bot_make also to one the person let make bots), and none of them allows
  anything: a bot is made only as the person says which model it thinks with, on its card or in their own words, and which
  projects it may work in is theirs to tick. Each stays well under a kilobyte (liner-tools.test.ts), so how to write what a new
  bot is told stands in the maker's own words (bot-words.ts aboutLine).
*/
import type { ToolDef } from "./liner-tools.ts";

export const MAIN_TOOL_NAMES = ["bot_name", "bot_make", "bot_projects"];

/** One bot it makes. */
const draft = {
  type: "object",
  properties: { name: { type: "string" }, role: { type: "string" }, about: { type: "string" }, shape: { type: "string" }, colour: { type: "string" }, model: { type: "string" }, reads_only: { type: "boolean" } },
  required: ["name"],
};

export const MAIN_TOOLS: ToolDef[] = [
  { name: "bot_name", description: "Takes the name the person gave you in this chat, as they wrote it. Only when they said what to call you. They see it, and can change it on your page.", inputSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } },
  {
    name: "bot_make",
    description:
      "Makes one to four new bots, only when the person asks for one. A card asks them which model it thinks with, and their pick makes it. name: one to three words none of their bots has. role: a ready-made role that fits, such as telegram-support: it brings the job, skills and a routine. about: with a role, only what the person said on top of it, or left out; with none, all it is told of its job, as your instructions say. model: only one they named. reads_only: for one that only reads. shape and colour (octopus, navy): only what they asked for. After it, end your turn.",
    inputSchema: { type: "object", properties: { bots: { type: "array", items: draft } }, required: ["bots"] },
  },
  { name: "bot_projects", description: "Shows the person their projects as a card, where they tick the ones you may start work in. Use it when you first ask what to look at, or when they want to change it. After it, end your turn.", inputSchema: { type: "object", properties: {} } },
];
