/*
  What a piece of work in line waits for. The engine writes it in English, in a few shapes (BotTask.after: bots.ts, bot-rules.ts waitWhy,
  bot-pause.ts), and each is said whole here. Apart from React and with no alias imports, so plain Node can test it.
*/
import { projectSaid } from "../no-project.ts";
import { inShapes } from "../shapes.ts";

/** What a piece whose row waits for another row's work waits for, as the engine says it (bot-rules.ts afterPart): no name, the helper's. */
export const afterPartWords = (title: string, name?: string) => `After “${title}”, ${name ? `${name}'s` : "the helper's"} part`;
/** What a bot's piece waits for behind work of its own job, as the engine says it (bot-groups.ts ownJobFirst). */
export const ownFirstWords = (title: string) => `After “${title}”, its own job`;

const said = inShapes([
  [/^After “(.*)”, its own job$/s, ownFirstWords],
  [/^After “(.*)”, the helper's part$/s, (title) => afterPartWords(title)],
  [/^After “(.*)”, (.*)'s part$/s, afterPartWords],
  [/^After “(.*)” in (.*)$/s, (title, project) => `After “${title}” in ${projectSaid(project)}`],
  [/^After “(.*)”$/s, (title) => `After “${title}”`],
  [/^Waits for “(.*)”, which failed$/s, (title) => `Waits for “${title}”, which failed`],
  [/^Waits for “(.*)”, which was stopped$/s, (title) => `Waits for “${title}”, which was stopped`],
  [/^Waits for “(.*)”, whose session was deleted$/s, (title) => `Waits for “${title}”, whose session was deleted`],
  [/^Waits for “(.*)”, whose bot was deleted$/s, (title) => `Waits for “${title}”, whose bot was deleted`],
  [/^Waits for “(.*)”, whose bot was taken out$/s, (title) => `Waits for “${title}”, whose bot was taken out`],
  [/^Waits for “(.*)”, as the helper left the group$/s, (title) => `Waits for “${title}”, as the helper left the group`],
  [/^Resume, as all bots are paused$/, () => "Resume, as all bots are paused"],
]);
/** The engine's words for it in the window's language, and nothing where it says none. */
export const afterWords = (after: string | undefined) => said(after?.trim() ?? "");
