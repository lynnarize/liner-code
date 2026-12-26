/*
  The pop-up that connects an app, drawn by the bot's chat itself: a card in the chat and the bot's settings beside it both open this
  one (open-apps.ts), and it goes on after the card that opened it has folded away.
*/
import { useEffect, useState } from "react";
import type { Bot } from "@contracts";
import { ConnectApps } from "./Connect";
import { onOpenApps, type AppsAsk } from "./open-apps";

/** The focus went with what it was on: back to the settings it came from, or to the next card that waits, or to the message box. */
export const onward = (settings?: boolean) => void requestAnimationFrame(() => document.activeElement === document.body && ((settings ? document.querySelector<HTMLElement>(".lc-bs [data-apps-open]") : null) ?? [...document.querySelectorAll<HTMLElement>(".lc-app-card[data-asking]")].find((x) => !x.closest("[inert]")) ?? document.querySelector<HTMLElement>(".lc-botchat .lc-composer textarea.lc-field"))?.focus({ preventScroll: document.documentElement.hasAttribute("data-pointer") }));

export function AppsPopUp({ bot }: { bot: Bot }) {
  const [ask, setAsk] = useState<AppsAsk | null>(null);
  useEffect(() => onOpenApps(bot.id, (a) => setAsk(a)), [bot.id]);
  return ask && <ConnectApps bot={bot} ask={ask} onClose={() => (setAsk(null), onward(ask.settings))} />;
}
