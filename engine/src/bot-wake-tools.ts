/*
  A bot's tools for waking by itself, as its model is told of them: data only, like bot-tools.ts, since mcp.ts runs on its own
  and reads this list through liner-tools.ts. bot-wakes.ts answers them. They are offered in a bot's own chat only, beside its
  other tools (OWN_CHAT_TOOL_NAMES): never in a group chat or a seat, where a wake never runs. Each description stays well under
  a kilobyte (liner-tools.test.ts).
*/
import type { ToolDef } from "./liner-tools.ts";
import { BOT_TOOL_NAMES } from "./bot-tools.ts";
import { MAIN_TOOL_NAMES } from "./bot-main-tools.ts";
import { TEAM_TOOL_NAMES } from "./bot-team-tools.ts";
import { KIT_TOOL_NAMES } from "./bot-kit-tools.ts";
import { APP_TOOL_NAMES } from "./bot-app-tools.ts";
import { DESK_TOOL_NAMES } from "./desk/tools.ts";

export const WAKE_TOOL_NAMES = ["bot_routine", "bot_wait", "wake_quiet", "wake_failed"];
/** Everything a bot's own chat is offered of Liner's: its own tools, these, those for its skills and files (bot-kit-tools.ts) and for the person's apps (bot-app-tools.ts), and in the main bot's chat also the main bot's (liner-tools.ts toolsFor). */
export const OWN_CHAT_TOOL_NAMES = [...BOT_TOOL_NAMES, ...WAKE_TOOL_NAMES, ...KIT_TOOL_NAMES, ...APP_TOOL_NAMES, ...DESK_TOOL_NAMES, ...TEAM_TOOL_NAMES, ...MAIN_TOOL_NAMES];

export const WAKE_TOOLS: ToolDef[] = [
  {
    name: "bot_routine",
    description:
      "Offers the person a routine as a card; it runs only if they press Add. change: the title of one of yours: alone it reads you that one, with what is to differ it offers the change. when.kind: once (once_at, ISO time), daily (at HH:MM, days 0-6 from Sunday), every (minutes, 60-1440), event (event: build, pr or merged, with pr its number; needs project), check (command: a program and its arguments, no shell, every 5-240 minutes; wakes you when it prints something new) or reset (their plan's new week). when.until: its last day, YYYY-MM-DD, if it should end. After a card, end your turn.",
    inputSchema: {
      type: "object",
      properties: {
        change: { type: "string" },
        title: { type: "string" },
        what: { type: "string", description: "What you do each time" },
        when: { type: "object" },
        project: { type: "string" },
        at_limit: { type: "string", enum: ["wait", "skip"] },
        if_missed: { type: "string", enum: ["once", "skip"] },
        week_tokens: { type: "number" },
      },
    },
  },
  {
    name: "bot_wait",
    description: "Waits for something outside to end, such as a build the person runs: you get a command for them to put after it, and running it wakes you once with your request and what it passed along. for: what you wait for. request: what you will do then. days: how long it waits, 1-30 (7 if left out). Never promise to check later without it.",
    inputSchema: { type: "object", properties: { for: { type: "string" }, request: { type: "string" }, days: { type: "number" } }, required: ["for", "request"] },
  },
  { name: "wake_quiet", description: "Only in a turn you woke for by yourself: there is nothing worth telling the person, so nothing of this turn shows. Then end your turn.", inputSchema: { type: "object", properties: {} } },
  { name: "wake_failed", description: "Only in a turn you woke for by yourself: you couldn't do it. reason: why, in a few words the person reads on the routine.", inputSchema: { type: "object", properties: { reason: { type: "string" } }, required: ["reason"] } },
];
