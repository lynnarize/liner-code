/*
  Words of the tools a bot has (ToolsTab.tsx): who each is for, as its row says it, and what choosing another changes. No React, so node
  can test it.
*/
import type { AddonInfo, Bot } from "../../../../../contracts/src/index.ts";
import { ALL_BOTS } from "../../../../../contracts/src/index.ts";

/** Asks the bot for one more, with the caret after it for which. */
export const addToolAsk = () => "Add a tool for me: ";

/**
  Who a tool is for, of the ones this bot's work may get. `every`: an add-on of yours that any session gets, which is changed in Add-ons;
  here it can only be off for this bot, as any can.
*/
export type For = "every" | "all" | "some" | "one";
export const forWhom = (a: Pick<AddonInfo, "bots">): For => (!a.bots ? "every" : a.bots.includes(ALL_BOTS) ? "all" : a.bots.length > 1 ? "some" : "one");

/** On its row. */
export function whoWords(a: Pick<AddonInfo, "bots" | "id">, bot: Pick<Bot, "name" | "connectionsOff">): string {
  if (bot.connectionsOff?.includes(a.id)) return "Off";
  const who = forWhom(a);
  return who === "every" ? "Everywhere" : who === "all" ? "All bots" : who === "some" ? `${a.bots!.length} bots` : `Just ${bot.name}`;
}

/** The logo's name where the tool's own address or package says the same: a card's words alone could claim anyone's. */
export const logoOf = (name: string, runs: string) => {
  const slug = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  return slug && runs.toLowerCase().includes(slug) ? slug : "";
};
