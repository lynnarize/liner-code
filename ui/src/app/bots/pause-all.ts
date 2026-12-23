/*
  Pause all bots, from anywhere: the shortcut, Search, the Bots icon's right-click menu and the strip all press the same thing.
  `pauseMenu` is the menu's one entry, ready to draw: its words, whether it is on, and what a press does.
*/
import { toast } from "@liner/components/toast/toast";
import { getState, rpc, useEngine } from "../engine";
import { pauseRow } from "./safety-words";

/** All bots paused now, or not. */
export const useBotsPause = () => useEngine((s) => s.botsPause);
/** The toast that says they are paused, where no bot's chat shows the strip: it goes as they resume, however that was pressed. */
let told: number | undefined;
export const pauseAllBots = (on: boolean) => {
  if (!on && told !== undefined) (toast.dismiss(told), (told = undefined));
  return rpc("bots.pauseAll", { on }).catch((e: unknown) => void toast.error(e instanceof Error ? e.message : String(e)));
};
/** Pauses all bots, or resumes them. With no bot there is nothing to pause, and it says so rather than do nothing. */
export function togglePauseAll() {
  const s = getState();
  if (!s.bots.some((b) => !b.retired) && !s.botsPause) return void toast("You have no bots to pause", { duration: 3000 });
  const on = !s.botsPause;
  void pauseAllBots(on).then((r) => {
    // A bot's chat has the strip, which says it already.
    if (on && r && !document.querySelector(".lc-botchat")) told = toast("All bots are paused", { description: "Your own sessions go on.", duration: 5000, action: { label: "Resume", onClick: () => void pauseAllBots(false) } });
  });
}
/** The entry for a menu of all bots; nothing with no bots. */
export function usePauseMenu() {
  const on = Boolean(useBotsPause());
  const any = useEngine((s) => s.bots.some((b) => !b.retired));
  return any || on ? { ...pauseRow(on), on, press: togglePauseAll } : undefined;
}
