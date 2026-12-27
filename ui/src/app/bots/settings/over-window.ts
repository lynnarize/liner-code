/*
  A bot's settings (BotSettings.tsx) stand over its chat and make way for what is opened from elsewhere: a row of the lists beside them, the
  rail, a key, a notice. Escape on those lists goes back a step in them, in a server's page too. No React, and the window is read through globalThis, so plain Node can test it (engine/test/bots-settings-page.test.ts).
*/
import { anyModal, butPages, inText, MODAL } from "../../menu-keys.ts";
import { SERVER_FRAME } from "../../place.ts";

/** Asked of a bot's settings as something else is opened; taken back (preventDefault) by ones that stay. */
export const LEAVE = "lc:leave-bot-settings";
/**
  Before the window goes to another page, or to that bot's own chat, which they cover: a bot's settings that are up close as their ×
  closes them. False when they stay, for words that aren't saved: their question is on screen then, and the window stays with it.
  `at`: the window they are up in, for a server's page.
*/
export const leaveBotSettings = (at: EventTarget = globalThis as unknown as EventTarget): boolean => at.dispatchEvent(new Event(LEAVE, { cancelable: true }));

/** Asks a bot's settings that are up in a server's page for one step back, as Escape inside them does; taken (preventDefault) by ones that are there. */
export const BACK = "lc:bot-settings-back";
/** Whether there were settings up in that window, and they took the step. */
export const stepBotSettings = (at: EventTarget): boolean => !at.dispatchEvent(new Event(BACK, { cancelable: true }));

type Focus = { document: { activeElement: { closest: (selector: string) => unknown } | null; body: unknown } };
/**
  Whether the keyboard is in a bot's settings, or nowhere, as they close: only then it goes back to what opened them. On a row of the
  lists, or anywhere else you went, it stays there. In a server's page the window round it says so too: its lists aren't in the frame.
*/
export function keysInside(win: Focus & { frameElement?: unknown; parent?: unknown }): boolean {
  const on = ({ document: d }: Focus, what: string) => !d.activeElement || d.activeElement === d.body || Boolean(d.activeElement.closest(what));
  return on(win, ".lc-bsp") && (!win.frameElement || on(win.parent as Focus, `.${SERVER_FRAME}`));
}

type Found = { closest: (selector: string) => unknown; matches: (selector: string) => boolean; checkVisibility?: () => boolean };
type Page = { querySelector: (selector: string) => unknown; querySelectorAll: (selector: string) => Iterable<Found> };
/** Whether something stands over a bot's settings in this page that has its own Escape: the app's Settings, a menu, a dialog. */
export const heldOver = (page: Page): boolean => Boolean(page.querySelector(".lc-st-pop")) || anyModal(butPages(page.querySelectorAll(MODAL)));
/** Whether an Escape pressed beside a bot's settings, on the lists or on nothing, is for them: not one pressed in a field there, whose own it is, nor under what stands over them. */
export const escapeBeside = (e: { key: string; defaultPrevented: boolean; isComposing: boolean; target: unknown }, page: Page): boolean => e.key === "Escape" && !e.defaultPrevented && !e.isComposing && !inText(e.target as Parameters<typeof inText>[0]) && !heldOver(page);
