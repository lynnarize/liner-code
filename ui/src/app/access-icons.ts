/*
  Each access level's icon, wherever a level is shown: the permissions picker, the message box's chip, the agent dialog and
  the ask's line. A leaf of its own, so the ask (Ask.tsx) reads it without importing the message box (Composer.tsx), which
  imports the ask's parts in turn.
*/
import type { ReactNode } from "react";
import type { Access } from "@contracts";
import { I } from "./icons";

/** Each access level's icon, in the permissions picker and on its chip. */
export const ACCESS_ICONS: Record<Access, (p: { size?: number }) => ReactNode> = { read: I.eye, ask: I.lock, edits: I.edit, auto: I.auto, review: I.shield, full: I.shieldOff };
