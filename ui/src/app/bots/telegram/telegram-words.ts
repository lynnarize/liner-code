/*
  What connecting a bot to Telegram and its page in the bot's settings say and work out, from plain data alone: no React and no alias
  imports, so plain Node can test it (engine/test/telegram-settings-ui.test.ts). The steps' words are the ones the owner agreed to.
*/
import type { Bot, BotTelegram, TelegramAlways, TelegramHad, TelegramNeeds, TelegramWay } from "../../../../../contracts/src/index.ts";
import { andList } from "../../list-words.ts";

export type Step = 1 | 2 | 3 | 4;
export const STEPS = 4;
export const BOTFATHER = "https://t.me/BotFather";

/** Whether only another token helps: Telegram refuses the one it has, or it can't be read back from Vault. */
export const needsToken = (t: Pick<BotTelegram, "trouble"> | undefined) => t?.trouble?.why === "token" || t?.trouble?.why === "key";
/**
  Whether the bot's chat has the card that connects it now, with Connect or Go on (ConnectCard.tsx): it is still to be connected, and no
  token that stopped working comes first; or it is, and how it answers is still to be said (toFinish). The Customers tab asks this too, so that one Go on is on screen and never two.
*/
export const offersConnect = (b: Pick<Bot, "telegram" | "telegramAsk" | "telegramHad">): boolean => (Boolean(b.telegramAsk) && !(b.telegram && !b.telegram.needs.length) && !needsToken(b.telegram)) || toFinish(b);
/** What that card says. `customersAt`: it answered customers from another computer and came back without its token, which stayed there; their chats are here. */
export function connectWords(b: Pick<Bot, "telegram" | "customersAt" | "telegramHad">): string {
  if (toFinish(b)) return "It’s connected again. It shows you each reply first until you finish: before, it answered easy ones by itself.";
  if (b.telegram) return `Not finished yet. ${needWords(b.telegram.needs[0], b.telegram.username)}`;
  return b.customersAt || b.telegramHad ? "Paste its token again and it goes on with the same customers. It answers nobody until then." : "Customers can keep writing to your own account, or to a separate bot. You choose. It’s free.";
}
/** The step connecting is taken up at: the first one with something left to do, or the beginning once all of it is done (to change it). `had`: it was connected before it came back from its backup, so who its customers write to is said already, and only its token is missing. */
export function stepAt(t: Pick<BotTelegram, "needs" | "trouble"> | undefined, had?: TelegramHad): Step {
  if (!t && had) return 2;
  if (!t || (!t.needs.length && !needsToken(t))) return 1;
  return needsToken(t) || t.needs.includes("secretary") ? 2 : 3;
}
/** Whether Next has what its step asks for. `way`: the one picked in the pop-up, which the bot may not have yet. */
export function canGoOn(step: Step, way: TelegramWay, t: Pick<BotTelegram, "needs" | "way" | "trouble"> | undefined): boolean {
  if (step === 1 || step === 4) return true;
  if (!t || t.way !== way || needsToken(t)) return false;
  return step === 2 ? !t.needs.includes("secretary") : !t.needs.length;
}

/** How it was connected before, while that is still what it is about: the same way, and no other Telegram bot's token pasted since. */
export const asBefore = (b: Pick<Bot, "telegram" | "telegramHad">, way: TelegramWay): TelegramHad | undefined => (b.telegramHad?.way === way && (!b.telegram || b.telegram.username === b.telegramHad.username) ? b.telegramHad : undefined);

/** Connected again after it came back from its backup, by a bot that answered easy ones by itself: that is only so again once the person says it in the last step. */
export const toFinish = (b: Pick<Bot, "telegram" | "telegramHad">): boolean => Boolean(b.telegram && !b.telegram.needs.length && !needsToken(b.telegram) && b.telegram.mode === "show" && asBefore(b, b.telegram.way)?.mode === "self");
/** What Done says about how it answers: what was picked here, else as it was before, else as it is now. Never as another Telegram bot than this one did. */
export const endsAs = (b: Pick<Bot, "telegram" | "telegramHad">, picked?: TelegramHad["mode"]): TelegramHad["mode"] => picked ?? (b.telegram ? (asBefore(b, b.telegram.way)?.mode ?? b.telegram.mode) : "show");

/** The pop-up's title and the line under it. `had`: how it was connected before its backup; `back`: its token is in again. */
export function stepHead(step: Step, way: TelegramWay, had?: TelegramHad, back?: boolean): { title: string; line: string } {
  if (step === 2 && had && back) return { title: "Its token is back", line: `@${had.username} goes on with the same customers.` };
  if (step === 2 && had) return { title: "Paste its token again", line: `@${had.username} is still there in Telegram, with the same customers. Only its token didn’t come along.` };
  if (step === 1) return { title: "Who do customers write to?", line: "You can change this later." };
  if (step === 2) return way === "account" ? { title: "Make a bot to connect your account", line: "Your account stays yours. The bot answers private chats only, never groups or channels, and replies go out from you." } : { title: "Make your shop’s bot", line: "Free, in a minute or two." };
  if (step === 3) return way === "account" ? { title: "Connect it to your account", line: "Customers keep writing to you, in your normal chat." } : { title: "Say hello to it", line: "Then it’s ready for customers." };
  return { title: "How it starts", line: "You can change all of it later, in its settings." };
}

/** A thing to do in Telegram, numbered. `act`: the control at its end, by what it does. */
export type TodoAct = "botfather" | "username" | "start" | "link";
export type Todo = { name: string; line: string; act?: TodoAct; /** Its turn hasn't come: it is only read. */ off?: true };
/**
  `kept`: where the token goes on this computer, as a line ("Kept in Vault on this Mac"). `started`: the owner pressed Start. Before
  that nobody who writes to the bot can be told from its owner, so the link for customers waits.
*/
export function todos(step: 2 | 3, way: TelegramWay, username: string, kept: string, started: boolean, had?: TelegramHad, back?: boolean): Todo[] {
  if (step === 2 && had && back) return [{ name: `The token of @${had.username}`, line: `${kept}, never in a chat` }];
  if (step === 2 && had) return [{ name: `Ask @BotFather for the token of @${had.username}`, line: "Send it /mybots, pick the bot, then API Token", act: "botfather" }, { name: "Paste the token it gives you", line: `${kept}, never in a chat` }];
  const token = { name: "Paste the token it gives you", line: `${kept}, never in a chat` };
  if (step === 2)
    return way === "account"
      ? [{ name: "Make a bot with @BotFather", line: "Send it /newbot and pick a name", act: "botfather" }, { name: "Turn on Secretary Mode", line: "Send /mybots, your bot, Bot Settings" }, token]
      : [{ name: "Make a bot with @BotFather", line: "Its username has to end in bot", act: "botfather" }, { name: "Give it a name and a photo", line: "Your shop’s: it’s what customers see" }, token];
  return way === "account"
    ? [
        { name: "In Telegram, open Chat Automation", line: "In Settings, on your phone or Mac" },
        { name: `Add @${username}`, line: "It stays behind your account", act: "username" },
        { name: "Choose the chats it may see", line: "Only new chats is a safe start" },
        { name: `Open @${username}, press Start`, line: "So it can show you replies on your phone", act: "start" },
      ]
    : [
        { name: `Open @${username}, press Start`, line: "So it knows you’re the owner", act: "start" },
        started ? { name: "Share its link with customers", line: `t.me/${username}`, act: "link" } : { name: "Share its link with customers", line: "Once you pressed Start", off: true },
      ];
}

/** One line under the steps: done, waited for (with a small turning ring), or something to put right. */
export type Told = { k: "ok" | "wait" | "warn"; text: string };
/** What Telegram has said so far, for the step that shows. */
export function told(step: 2 | 3, way: TelegramWay, t: BotTelegram | undefined): Told[] {
  if (!t || t.way !== way) return [];
  const wait = (text: string): Told => (t.trouble ? { k: "warn", text: t.trouble.text } : { k: "wait", text });
  if (needsToken(t)) return [{ k: "warn", text: t.trouble!.text }];
  if (step === 2) {
    const found: Told = { k: "ok", text: `Found @${t.username}` };
    if (way === "bot") return [found];
    return [found, t.needs.includes("secretary") ? wait(`Secretary Mode is off. Turn it on for @${t.username} in @BotFather, and this goes on by itself.`) : { k: "ok", text: "Secretary Mode is on" }];
  }
  if (!t.needs.length) return [{ k: "ok", text: way === "account" ? "Connected to your account and your phone" : "It knows you" }];
  const start = t.needs.includes("start");
  if (way === "bot") return [wait("Waiting for Telegram…")];
  if (t.needs.includes("reply")) return [{ k: "warn", text: `@${t.username} is on your account, but it may not answer there. In Chat Automation, let it reply to messages.` }, ...(start ? [wait("Waiting for you to press Start…")] : [])];
  if (t.needs.includes("account")) return start ? [wait("Waiting for Telegram…")] : [{ k: "ok", text: "It knows you" }, wait("Waiting for it to be added to your account…")];
  return [{ k: "ok", text: "Added to your account" }, wait("Waiting for you to press Start…")];
}

/** The token in what was pasted: @BotFather's whole message will do. */
export const tokenIn = (text: string): string | undefined => /(?<!\d)\d{5,}:[\w-]{20,}/.exec(text)?.[0];
/** One typed by hand is whole at 35 letters after its colon, as every token Telegram gives is. */
export const isWhole = (text: string) => /(?<!\d)\d{5,}:[\w-]{35}/.test(text);
export const NOT_A_TOKEN = "That isn’t a token. It’s the long line with a colon in it that @BotFather sends once the bot is made.";
/** An address as the browser takes it: the engine may leave https:// out of a t.me link. */
export const asLink = (l: string) => (/^https?:\/\//i.test(l) ? l : `https://${l}`);

/** What is left to do in Telegram, first things first, as a sentence. */
export const needWords = (need: TelegramNeeds, username: string): string =>
  ({ secretary: `Turn on Secretary Mode for @${username} in @BotFather.`, start: `Open @${username} in Telegram and press Start.`, account: `Add @${username} to your account, in Telegram’s Chat Automation.`, reply: `Let @${username} reply to messages, in Telegram’s Chat Automation.` })[need];

/**
  What stands on top of Telegram's page while customers can't be answered, and what puts it right here: a new token (`paste`), the
  steps that are left (`steps`), or nothing, when only time or another program can (its own words say so).
*/
export function wrongWith(t: Pick<BotTelegram, "trouble" | "needs" | "username">): { text: string; fix?: "paste" | "steps" } | undefined {
  if (t.trouble) return { text: t.trouble.text, ...(needsToken(t) ? { fix: "paste" } : {}) };
  return t.needs.length ? { text: needWords(t.needs[0], t.username), fix: "steps" } : undefined;
}

/**
  What the bot's chat says of a Telegram that stopped: a card with a field for a new token (`token`), or one line, with the way to the
  field in its settings where another token helps too (`key`). Nothing while Telegram is only out of reach.
*/
export function troubleIn(t: Pick<BotTelegram, "trouble" | "username" | "way"> | undefined): { as: "card" | "line"; text: string; settings?: true } | undefined {
  const why = t?.trouble?.why;
  if (!t?.trouble || why === "net") return undefined;
  if (why !== "token") return { as: "line", text: why === "key" ? "Its Telegram token can’t be read from Vault, so nothing comes in or goes out." : t.trouble.text, ...(why === "key" ? { settings: true } : {}) };
  return { as: "card", text: `Nothing customers write comes in, and nothing is sent. In Telegram, send @BotFather /mybots, pick @${t.username}, then API Token.` };
}

/** Who customers write to, under that name in the settings, and that it is private chats alone: the engine takes nothing from a group or a channel (telegram.ts from). */
export const wayWords = (t: Pick<BotTelegram, "way" | "username">) => (t.way === "account" ? "Your account · private chats only" : `@${t.username} · private chats only`);
const TROUBLE_SHORT = { token: "Needs a new token", key: "Needs its token again", taken: "Another program reads its messages", net: "Can’t reach Telegram now", disk: "Can’t save messages" } as const;
/** Whether a bot's settings have Telegram at all: it was made to answer customers, it is connected, or its chat offers to connect it as you asked it to. Any other bot is asked for it in its chat (bot_telegram). */
export const offersTelegram = (b: Pick<Bot, "forCustomers" | "telegram" | "telegramAsk">): boolean => Boolean(b.forCustomers || b.telegram || b.telegramAsk);
/** Telegram's row on the page of a bot's settings, under Telegram's own name: who customers write to, and only what is so now. */
export function telegramRow(t: BotTelegram | undefined): { name: string; line: string; tone?: "warn" } {
  if (!t) return { name: "Not connected", line: "Connect it, and your customers can write to it there" };
  const name = t.way === "account" ? "Your account" : `@${t.username}`;
  if (t.trouble) return { name, line: TROUBLE_SHORT[t.trouble.why], tone: "warn" };
  if (t.needs.length) return { name, line: "Not finished yet", tone: "warn" };
  return { name, line: !t.answers ? "Off. Every chat is yours" : t.mode === "self" ? "Answers easy ones by itself" : "Shows you each reply first" };
}
/** Under Answer customers: whether replies are written now, and why not when something else stops them. */
export function answersLine(t: Pick<BotTelegram, "answers">, o: { paused?: boolean; allPaused?: boolean; name: string }): string {
  if (!t.answers) return "Off. Every chat is yours";
  if (o.allPaused) return "All your bots are paused. Every chat is yours";
  if (o.paused) return `${o.name} is paused. Every chat is yours`;
  return "On";
}

const STILL = { refunds: "refunds", complaints: "complaints", discounts: "discounts" };
/** What still comes to you when it answers easy ones by itself, of what is on: with all of it on, in the words the owner agreed to. */
export function stillWords(always: TelegramAlways): string {
  const on = (["refunds", "complaints", "discounts"] as const).filter((k) => always[k]);
  const words = `${andList([...(on.length === 3 ? on.slice(0, 2) : on).map((k) => STILL[k]), "doubts"])} still come to you`;
  return words.charAt(0).toUpperCase() + words.slice(1);
}
/** The two ways a reply can go out, as the pop-up and the settings offer them. The second's line is the page's own (stillWords, SELF_LINE). */
export const MODES = [
  { id: "show", name: "Show me first", line: "Nothing is sent until you press Send" },
  { id: "self", name: "Answer easy ones by itself", line: "" },
] as const;
/** What a customer meets the way that is picked, drawn small in step 1: the bot that is connected by its own name, once there is one. */
export function seenBy(way: TelegramWay, t: Pick<BotTelegram, "name" | "username"> | undefined): { name: string; line: string } {
  return way === "bot" ? { name: t?.name || "Your Shop", line: `@${t?.username ?? "yourshop_bot"}` } : { name: "Your name", line: "Yes, it’s ready. Shall I send it today?" };
}
/** In the settings the line under the second says what it answers from: what still comes to you is the list below it. */
export const SELF_LINE = "Only from its knowledge";
/** What always comes to the person unless switched off, and what always does. */
export const ALWAYS = [["refunds", "Refunds"], ["complaints", "Complaints"], ["discounts", "Discounts"]] as const;
export const ALWAYS_FIXED = ["Anything it doesn’t know", "“Are you a bot?”"] as const;
/** The skill that comes with the Telegram support role (contracts/src/bot-roles.ts), which the settings open: by the name it is saved under, whatever language the app speaks. */
export const SAFE_SKILL = "Answer a customer safely";
