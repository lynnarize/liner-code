/*
  What the plan usage pop-up says your bots do as a plan nears its limit (UsageRing.tsx), as the engine does it (bot-backup.ts,
  bot-wakes.ts): from WAKE_PLAN_KEEP percent of its plan a bot goes on with its backup, when that is on another plan with room and
  its tool is ready, and else starts no routine until the plan resets; it answers you either way. Apart from React and with no alias
  imports, so plain Node can test it (engine/test/usage-words.test.ts).
*/
import type { Bot, ProviderInfo, ToolLimits } from "../../../contracts/src/index.ts";
import { runsBots, samePlan, WAKE_PLAN_KEEP, windowsOf } from "../../../contracts/src/index.ts";
import { andList } from "./list-words.ts";
import { usedNow } from "./worklists-logic.ts";

const toolOf = (ref: string) => /^@?([\w.-]+):/.exec(ref)?.[1] ?? "";
/** "Pilot", "Pilot and Keel", "3 bots". */
const some = (list: readonly string[]) => (list.length > 2 ? `${list.length} bots` : andList(list));
/** Whose routines stop: a name takes ’s, and "3 bots" the mark alone. */
const stopping = (who: string) => (who.endsWith("bots") ? `${who}’ routines stop until the plan resets` : `${who}’s routines stop until the plan resets`);

/**
  The line, or nothing where no bot has a plan that says how full it is (an API key says none). Left out: a bot you paused, which
  starts nothing anyway, and one that lives on another computer, whose plan is not the one shown here.
*/
export function botsAtLine(s: { bots: readonly Bot[]; limits: readonly ToolLimits[]; providers: readonly (Pick<ProviderInfo, "id" | "available" | "signedIn"> & Partial<Pick<ProviderInfo, "supports">>)[]; backup?: string }, now = Date.now()): string | undefined {
  /** The windows a model draws on: OpenCode Go's count for Go's own models alone, not for what OpenCode runs on another key. */
  const windows = (ref: string) => s.limits.filter((t) => t.provider === toolOf(ref)).flatMap((t) => windowsOf(t, ref));
  const bots = s.bots.filter((b) => !b.retired && !b.lives && !b.paused && windows(b.agent).length > 0);
  if (!bots.length) return undefined;
  /** Its backup would take it now: on another tool's plan, that tool ready and with room itself, and not switched back by you until the reset. */
  const takes = (b: Bot) => {
    const pick = b.backup ?? s.backup;
    if (!pick || pick === "none" || (b.backupOff ?? 0) > now) return false;
    const tool = toolOf(pick);
    const p = s.providers.find((x) => x.id === tool);
    return !samePlan(pick, b.agent) && Boolean(p?.available && runsBots(p)) && p?.signedIn !== false && !windows(pick).some((w) => usedNow(w, now) >= WAKE_PLAN_KEEP);
  };
  const on = bots.filter((b) => b.onBackup).map((b) => b.name);
  const own = bots.filter((b) => !b.onBackup);
  const go = own.filter(takes).map((b) => b.name);
  const wait = own.filter((b) => !takes(b)).map((b) => b.name);
  const all = !on.length && bots.length > 1;
  const says = [
    go.length ? `${all && !wait.length ? "bots" : some(go)} ${go.length > 1 ? "switch to their" : "switches to its"} backup` : "",
    wait.length ? stopping(all && !go.length ? "bots" : some(wait)) : "",
  ].filter(Boolean);
  return [says.length ? `At ${WAKE_PLAN_KEEP}% ${says.join("; ")}.` : "", on.length ? `${some(on)} ${on.length > 1 ? "are on their" : "is on its"} backup now.` : ""].filter(Boolean).join(" ");
}
