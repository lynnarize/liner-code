/*
  What Restore defaults let happen again, said in its notice: a restore never makes the app looser without naming it. One line for each setting that was held
  tighter than the default it went back to: a level that asked more, a copy to work in, something turned off that reads, sends, writes or starts by itself.
  engine/test/settings-restore.test.ts walks every place's list (contracts/src/restore.ts) and fails on a setting that is neither here nor known to
  let nothing by. No React here, so plain Node can test it.
*/
import { betweenMax, tripsAuto, updateModes, type Restored, type RestoredSettings, type Settings } from "../../../../contracts/src/index.ts";

type Of = RestoredSettings;
const off = (list: object | undefined) => Boolean(list && Object.values(list).includes(false));
/** How often a bot asks before it starts a session, the most first. */
const ASKS = ["every", "stronger", "never"];

/** For each such setting, what to say when `was` held it and `now`, its default, doesn't. */
export const LOOSER: Partial<Record<Restored, (was: Of, now: Of, here: string) => string | undefined | false>> = {
  // Always said when it changed: it is the one people look for.
  defaultAccess: (was, now) => was.defaultAccess !== now.defaultAccess && "New sessions are back to Auto.",
  worktrees: (was, now) => was.worktrees && !now.worktrees && "New sessions work in your own folder again.",
  shareEdits: (was, now) => was.shareEdits === false && now.shareEdits !== false && "Agents hear again which files you changed.",
  carryOn: (was, now) => was.carryOn === false && now.carryOn !== false && "Home looks for sessions of your other tools again.",
  botDefaults: (was, now) => {
    const said = [
      ASKS.indexOf(was.botDefaults?.asks ?? "stronger") < ASKS.indexOf(now.botDefaults?.asks ?? "stronger") && "Bots start sessions on their usual model without asking again.",
      was.botDefaults?.message !== undefined && was.botDefaults.message !== now.botDefaults?.message && "Bots can all write to each other again.",
      betweenMax(was.botDefaults) < betweenMax(now.botDefaults) && `Bots write each other up to ${betweenMax(now.botDefaults)} messages before they ask you.`,
    ].filter(Boolean);
    return said.join(" ");
  },
  hosts: (was, now) => off(was.hosts) && !off(now.hosts) && "Code hosts you turned off are read again.",
  trackers: (was, now) => off(was.trackers) && !off(now.trackers) && "Issues you turned off are read again.",
  trips: (was, now) => !tripsAuto(was) && tripsAuto(now) && "Work goes on on your server by itself again.",
  newSessionsOn: (was, now, here) => Boolean(was.newSessionsOn) && !now.newSessionsOn && `New sessions start on ${here} again.`,
  newBotsOn: (was, now, here) => Boolean(was.newBotsOn) && !now.newBotsOn && `New bots live on ${here} again.`,
  appSessionsOn: (was, now, here) => was.appSessionsOn !== undefined && was.appSessionsOn !== "mac" && now.appSessionsOn === undefined && `Sessions other apps start run on ${here} again, without asking.`,
  addonOffers: (was, now) => was.addonOffers === "never" && now.addonOffers !== "never" && "Agents may offer panels again.",
  updateApp: (was, now) => updateModes(was).app !== "auto" && updateModes(now).app === "auto" && "Liner Code updates by itself again.",
  continueAfterRestart: (was, now) => was.continueAfterRestart === false && now.continueAfterRestart !== false && "Stopped sessions pick up by themselves again.",
};

/** What a place's page shows and its restore leaves alone (contracts/src/restore.ts), and what to say of it when it isn't at its default: the place isn't wholly back. */
const STAYS: Record<string, { keys: Restored[]; said: string }> = {
  general: { keys: ["defaultAccess", "budgetUsd", "capUsd"], said: "Permissions and your limits stay as you set them." },
  connections: { keys: ["addonNetwork", "outside", "mcpReach", "mcpStdioLevel"], said: "Who may come in, and whether panels go online, stay as you set them." },
};
export function stayed(place: string, settings: Partial<Settings>, first: Partial<Settings>): string[] {
  const s = STAYS[place];
  // Off or none, set by hand, is the same as never set.
  return s && s.keys.some((k) => settings[k] && settings[k] !== first[k]) ? [s.said] : [];
}

/** What a restore of `keys` let happen again, a sentence each. `was` is what they were, `now` the settings they went back to, `here` this Mac or PC in words. */
export function loosened(keys: readonly Restored[], was: Of, now: Partial<Settings>, here: string): string[] {
  return keys.map((k) => LOOSER[k]?.(was, now, here)).filter((x): x is string => Boolean(x));
}
