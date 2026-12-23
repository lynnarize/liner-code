/*
  What you can do about all your bots at once, in one list: the menu of the rail's Bots icon (a right-click on it, or the menu
  key) and the same entries in ⌘K are both drawn from this, so an entry added here is in both and never depends on finding the
  right-click. `parts` puts a rule before an entry in the menu, and `note` says under it what it does.
*/
import type { ReactNode } from "react";
import { GROUPS_ON } from "@contracts";
import { I } from "./icons";
import { openImportBots } from "./bots/import-nav";
import { openBotPlaces } from "./bots/places-nav";
import type { usePauseMenu } from "./bots/pause-all";

export type BotsMenuItem = { id: string; label: string; icon: ReactNode; keywords?: string[]; parts?: boolean; note?: string; /** The command whose keys do the same (keymap.ts), shown while ⌘ is held. */ keys?: string; onPick: () => void };

/** `bots`: how many you have (a group chat needs one to lead it). `pause`: Pause all bots or Resume (pause-all.ts), nothing with no bot. `onNewGroup`: opens the New session page on a group chat. `shown` false: bots are switched off (Settings › Bots), and only the way to stop those you have is left, for Search. */
export function botsMenu({ bots, shown = true, pause, onNewGroup }: { bots: number; shown?: boolean; pause?: ReturnType<typeof usePauseMenu>; onNewGroup?: () => void }): BotsMenuItem[] {
  return [
    ...(pause ? [{ id: "pause-bots", label: pause.title, icon: pause.on ? <I.play size={16} /> : <I.pause size={16} />, keywords: ["bot", "bots", "pause", "stop", "resume", "routines"], keys: "pause-bots", note: pause.note, onPick: pause.press }] : []),
    ...(shown
      ? [
          { id: "bot-places", label: "Where bots live", icon: <I.server size={16} />, keywords: ["bots", "server", "computer", "this mac", "move"], parts: Boolean(pause), onPick: () => openBotPlaces() },
          { id: "import-bots", label: "Import bots", icon: <I.download size={16} />, keywords: ["bot", "hermes", "grok bot", "claude code agents", "bot file", "bring in"], onPick: openImportBots },
          ...(GROUPS_ON && bots > 0 && onNewGroup ? [{ id: "new-group", label: "New group chat", icon: <I.group size={16} />, keywords: ["bots", "group", "together"], onPick: onNewGroup }] : []),
        ]
      : []),
  ];
}
