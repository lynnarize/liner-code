/*
  When the import in the whole window (BringBots.tsx) opens by itself: once, the first time you open Bots with no bot here and some
  in your other apps. No React and no alias imports, so plain Node can test it (engine/test/bots-bring.test.ts).
*/
import type { ImportFound } from "../../../../contracts/src/index.ts";
import { wordRead, wordWrite } from "../kept.ts";

export const NONE_FOUND: ImportFound = { hermes: 0, claude: 0, openbot: false, openclaw: false };
/** Whether another app here has bots. Claude Code's agents are helpers of its sessions, which many people have and few think of as bots, so they alone bring nothing up. */
export const hasBots = (f: ImportFound) => f.openbot || f.openclaw || f.hermes > 0;

const SEEN = "lc:bring-bots";
type Kept = Pick<Storage, "getItem" | "setItem">;
/** Whether it still may open by itself. Once it has, never again: whether you said Not now or brought them, Settings has it. */
export const bringsItself = (kept: Kept) => wordRead(kept, SEEN, ["0", "1"], "0") === "0";
export const broughtItself = (kept: Kept) => wordWrite(kept, SEEN, "1");
