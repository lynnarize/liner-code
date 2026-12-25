/*
  The app's quiet word when the Mac runs short of memory, disk or processor (MachineLoad.warn): one toast for each kind a
  day at most, saying what is short and where to look (Settings › Maintenance). No React and no alias imports, so plain
  Node can test it (engine/test/load-notice.test.ts).
*/
import type { MachineLoad } from "../../../contracts/src/index.ts";
import { point } from "./lang.ts";

/** How often the app asks the engine for the Mac's load: every two minutes, never more. */
export const LOAD_EVERY_MS = 120_000;

/** "1.1 GB", "640 MB": a size in the words a person reads it in. */
export function sizeWords(bytes: number) {
  const gb = bytes / 1024 ** 3;
  if (gb >= 10) return `${Math.round(gb)} GB`;
  if (gb >= 1) return `${point(Math.round(gb * 10) / 10)} GB`;
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

/** A local calendar day, "2026-12-09": a kind is said once on each. */
export const dayOf = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** What the toast says for what is short. `machine` is "Mac" or "PC" (os.ts), as the app says it everywhere. */
export function loadNoticeWords(l: MachineLoad, machine = "Mac"): { title: string; body: string } | null {
  const where = "See what runs in Settings › Maintenance.";
  if (l.warn === "memory") return { title: `This ${machine} is short of memory`, body: `${sizeWords(l.memFreeBytes)} free of ${sizeWords(l.memTotalBytes)}. Agents and builds may slow down. ${where}` };
  if (l.warn === "disk") return { title: `This ${machine}'s disk is nearly full`, body: `${sizeWords(l.diskFreeBytes)} free of ${sizeWords(l.diskTotalBytes)}. Settings › Maintenance can clear old worktrees and pictures, and says what runs.` };
  if (l.warn === "cpu") return { title: `This ${machine} is very busy`, body: `A load of ${point(Math.round(l.load1 * 10) / 10)} on ${l.cpus} cores. Agents may work slowly. ${where}` };
  return null;
}

/**
  Whether to say this load now, and the days each kind was last said once it is: a kind not said today is, then not again
  until tomorrow, however often it comes and goes. Null when there is nothing to say.
*/
export function loadNotice(l: MachineLoad, said: Record<string, string>, now = Date.now(), machine = "Mac"): { title: string; body: string; said: Record<string, string> } | null {
  const words = loadNoticeWords(l, machine);
  const today = dayOf(now);
  if (!words || !l.warn || said[l.warn] === today) return null;
  return { ...words, said: { ...said, [l.warn]: today } };
}
