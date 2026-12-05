/*
  The words that answer an agent's ask, the same wherever it is answered: the chat's ask at the composer (Ask.tsx), the
  sidebar's live cards (card-live-logic.ts) and, by the same rule, The Wall's tiles. "Run it" for a command, "Allow" for any
  other step, and "Not this" to say no: one question never reads as "Allow / Deny" in one place and "Run it / Not this" in
  another. No React and no alias imports, so plain Node can test it (engine/test/polish-sidebar.test.ts).
*/
import { PR_TEST_TOOL, type Item } from "../../../contracts/src/index.ts";

type Ask = Extract<Item, { kind: "approval" }>;

/** The tools whose ask is a command to run. */
const SHELLS = new Set(["Bash", "shell", "execute", PR_TEST_TOOL]);

/** Whether an ask is a command it wants to run: it carries the command, or it comes from a shell tool. */
export const isCommandAsk = (it: Pick<Ask, "fields" | "tool">) => it.fields.some((f) => f.label === "Command") || SHELLS.has(it.tool);

/** The yes: "Run it" for a command, "Allow" for anything else. */
export const yesWord = (command: boolean) => (command ? "Run it" : "Allow");

/** The no, everywhere an ask is answered. */
export const NO_WORD = "Not this";
