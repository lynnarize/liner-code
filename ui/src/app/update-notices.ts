/*
  What there is to say about updates, in one list for Liner Code and the agent tools (Updates.tsx draws it, UpdateButton.tsx counts it): a row
  each, how it stands in a few words, and the one thing to press. Apart from React and the page, so a node test can pin it.

  Which of them speak: a dismissal is kept until a newer version comes out while the tool is offered, waiting or updating, so putting
  one away keeps it away. "Failed" is news you haven't seen, so it speaks even at a version you put away; the engine clears it when you put
  that away too (updates.ts, dismiss), so it doesn't come back. A tool with no version known isn't one you put away. One that went in is
  said only where it was seen going: in the list that is open, or while others of the same run still go (Settings keeps the rest).
*/
import type { AppUpdate, Thread, ToolUpdate, Updates } from "../../../contracts/src/index.ts";
import { LINER_CLI_PROVIDER, newerVersion, stillGoes } from "../../../contracts/src/index.ts";
import { point } from "./lang.ts";
import { andList } from "./list-words.ts";
import { reviewHeld } from "./session-state.ts";

export const toolShown = (t: { id: string; state: string; latest?: string }, dismissed: Record<string, string | undefined>) =>
  t.state === "updated" || t.state === "failed" || t.latest === undefined || dismissed[t.id] !== t.latest;

/** "296 MB", "6 KB". */
export const sizeOf = (bytes = 0) => (bytes >= 1e9 ? `${point((bytes / 1e9).toFixed(1))} GB` : bytes >= 1e6 ? `${Math.round(bytes / 1e6)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);

/** The new Liner Code is newer than this one, so there's something to say about it. */
export const appHasNews = (a: AppUpdate) => newerVersion(a.latest, a.current) && (a.state === "available" || a.state === "downloading" || a.state === "ready" || (a.state === "failed" && Boolean(a.error)));

export type UpdateId = "app" | ToolUpdate["id"];
/**
  How a row stands: out (yours to start), hand (out, but this copy can't put it in itself), next (behind the one that goes now), waits (for the
  sessions working on it), going, ready (Liner Code, downloaded), failed, done.
*/
export type RowState = "out" | "hand" | "next" | "waits" | "going" | "ready" | "failed" | "done";
/** What its button does: start it, start it again, restart into it, open the release's page, or open its place in Settings. */
export type RowAct = "update" | "again" | "restart" | "page" | "details";
export type UpdateRow = {
  id: UpdateId;
  name: string;
  state: RowState;
  /** Its line: from what to what, or how it goes. */
  say: string;
  /** Why it failed, or what to do by hand, as many words as that takes. */
  note?: string;
  /** More of the line, for its tooltip. */
  tip?: string;
  act?: RowAct;
};

const percent = (share = 0) => Math.round(share * 100);

function appRow(a: AppUpdate, native: boolean): UpdateRow | null {
  if (!appHasNews(a) || !a.latest) return null;
  const v = a.latest;
  const row = { id: "app" as const, name: "Liner Code" };
  const page: RowAct = a.url ? "page" : "details";
  if (a.state === "ready") return native ? { ...row, state: "ready", say: `${v} is ready`, tip: "Restart now, or it goes in when you next quit.", act: "restart" } : { ...row, state: "ready", say: `${v} is ready`, note: "Restart Liner Code to start using it." };
  if (a.state === "downloading") return { ...row, state: "going", say: `Downloading, ${percent(a.progress)}%`, tip: `${v}${a.size ? `, ${sizeOf(a.size)}` : ""}. It goes in when you restart or quit.` };
  if (a.state === "failed") return { ...row, state: "failed", say: a.stuck ? `${v} couldn't go in` : a.refused ? `${v} didn't check out` : `${v} didn't download`, note: a.error, act: !a.stuck && a.can === "install" ? "again" : page };
  const from = `${a.current} to ${v}`;
  const hand = (note: string): UpdateRow => ({ ...row, state: "hand", say: from, note, act: page });
  if (a.can === "source") return hand("This copy runs from source: pull and build it to update.");
  if (a.can === "manual") return hand("This copy doesn't update itself yet: download the new one from its release page.");
  if (a.can === "translocated") return hand("Move Liner Code to Applications first, so it can update itself.");
  if (a.can === "readonly") return hand("Liner Code can't write to the folder it's in, so get this one from its release page.");
  // Out, with nothing in it for this computer: pressing Update would do nothing at all.
  if (a.error) return hand(a.error);
  return { ...row, state: "out", say: `${from}${a.size ? `, ${sizeOf(a.size)}` : ""}`, tip: "It goes in when you restart or quit.", act: "update" };
}

function toolRow(t: ToolUpdate): UpdateRow | null {
  const row = { id: t.id, name: t.label };
  switch (t.state) {
    case "available":
      return { ...row, state: "out", say: t.current ? `${t.current} to ${t.latest}` : `${t.latest} is out`, tip: t.command ? `Liner Code runs ${t.command} once no session is working on it.` : "It goes in once no session is working on it.", act: "update" };
    case "waiting":
      return t.busy
        ? { ...row, state: "waits", say: t.busy === 1 ? "Waits for the session working on it" : `Waits for the ${t.busy} sessions working on it`, tip: `${t.latest} goes in as soon as no session is working on it.` }
        : { ...row, state: "next", say: "Waits its turn", tip: `${t.latest} goes in after the update that's running now.` };
    case "updating":
      return { ...row, state: "going", say: t.progress !== undefined ? `Updating, ${percent(t.progress)}%` : `Updating to ${t.latest}`, tip: t.step ?? (t.command ? `Running ${t.command}, which takes a moment.` : "Downloading it, then checking it.") };
    case "failed":
      return { ...row, state: "failed", say: `${t.latest ? `${t.latest} didn't` : "It didn't"} go in`, note: t.error, act: "again" };
    case "updated":
      return { ...row, state: "done", say: `On ${t.current}`, tip: `From ${t.from}. Sessions on it pick it up on their next turn.` };
    default:
      // Its updater ran and stayed where it was.
      return { ...row, state: "done", say: `On ${t.current}`, tip: "Its updater found nothing newer." };
  }
}

/**
  The rows, Liner Code first and then the tools as the engine lists them, so none changes places as it goes. Minus what you put away, and
  what is switched off in Settings. Liner Code Cli goes by Liner Code's own setting, and where that is Automatic nothing is said of it
  here: it goes in by itself, in the background. `kept`: those that were seen going, which stay with a tick once they are in.
*/
export function updateRows(u: Pick<Updates, "app" | "tools" | "dismissed">, modes: { app: string; tools: string }, o: { native: boolean; kept?: ReadonlySet<UpdateId> }): UpdateRow[] {
  const app = modes.app !== "off" && u.dismissed.app !== u.app.latest ? appRow(u.app, o.native) : null;
  const speaks = (t: ToolUpdate) => (t.id === LINER_CLI_PROVIDER ? modes.app === "notify" : modes.tools !== "off");
  const tools = u.tools.filter((t) => toolShown(t, u.dismissed) && speaks(t) && ((t.state !== "updated" && t.state !== "current") || o.kept?.has(t.id))).map(toolRow);
  return [app, ...tools].filter((r) => r !== null);
}

export const isGoing = (r: UpdateRow) => r.state === "going" || r.state === "next" || r.state === "waits";
const starts = (r: UpdateRow) => r.act === "update" || r.act === "again";
/** Liner Code downloads itself, so it is often ready while tools are still to be updated: those come first, and Restart once none is left. */
const toolsFirst = (rows: readonly UpdateRow[]) => rows.some((r) => r.id !== "app" && r.state === "out");

/** The ones that go together, from the first that starts to the last that is in: what "1 of 3" is counted from. One that is done or failed stays in it, and it is over once nothing goes. */
export function runAfter(run: readonly UpdateId[], rows: readonly UpdateRow[]): UpdateId[] {
  const going = rows.filter(isGoing).map((r) => r.id);
  return going.length ? [...new Set([...run, ...going])] : [];
}

/** Which one of the run is going, "1 of 3"; nothing for one alone, which says no more than the word before it. */
function whichOf(run: readonly UpdateId[], rows: readonly UpdateRow[]) {
  if (run.length < 2) return undefined;
  const left = run.filter((id) => rows.some((r) => r.id === id && isGoing(r))).length;
  return `${Math.min(run.length, run.length - left + 1)} of ${run.length}`;
}

/** The button beside your circle: its word, what is counted after it, and which face it wears. `waits`: all that is left waits for a session, so nothing moves. `bad`: the names of those that didn't go in, whichever face it wears. */
export type UpdateFace = { kind: "out" | "failed" | "going" | "waits" | "ready" | "done"; word: string; count?: string; bad?: string };
export function updateFace(rows: readonly UpdateRow[], run: readonly UpdateId[]): UpdateFace | null {
  const left = rows.filter((r) => r.state !== "done");
  if (!left.length) return null;
  const failed = left.filter((r) => r.state === "failed").map((r) => r.name);
  const bad = failed.length ? { bad: andList(failed) } : {};
  if (left.some(isGoing)) return { kind: left.some((r) => r.state === "going") ? "going" : "waits", word: "Updating", count: whichOf(run, rows), ...bad };
  if (left.some((r) => r.state === "ready") && !toolsFirst(left)) return { kind: "ready", word: "Restart", ...bad };
  return { kind: failed.length ? "failed" : "out", word: "Update", count: String(left.length), ...bad };
}
/** Its face while the list is open and all of it is in: it stays for as long as the list hangs from it. */
export const ALL_IN: UpdateFace = { kind: "done", word: "Updated" };

/** What Update all starts, in the order it does: the tools, one after another as the engine takes them, then Liner Code's download, which goes beside them. */
export const startOrder = (rows: readonly UpdateRow[]): UpdateId[] => {
  const all = rows.filter(starts).map((r) => r.id);
  return [...all.filter((id) => id !== "app"), ...all.filter((id) => id === "app")];
};

/** The wide button under the rows. `still`: it only says how far they are. `for`: the one row it stands for, whose own button would be the same press. None where the rows' own buttons are all there is to press. */
export type WideButton = { act: "all" | "restart" | "still"; word: string; for?: UpdateId };
export function wideButton(rows: readonly UpdateRow[], run: readonly UpdateId[]): WideButton | null {
  const one = rows.length === 1 ? rows[0].id : undefined;
  if (rows.some(isGoing)) {
    const which = whichOf(run, rows);
    return { act: "still", word: which ? `Updating ${which}` : "Updating" };
  }
  if (rows.some((r) => r.act === "restart") && !toolsFirst(rows)) return { act: "restart", word: "Restart to update", for: one };
  const all = rows.filter(starts);
  if (all.length > 1) return { act: "all", word: `Update all ${all.length}` };
  return all.length && one ? { act: "all", word: all[0].act === "again" ? "Try again" : "Update", for: one } : null;
}

/** How many sessions a restart would cut: those that work, wait for your answer with their turn still open, or have agents at work after it. Side chats and bots' chats too, but none that runs on another computer. */
export const atWork = (all: readonly Thread[]) => all.filter((t) => !t.archived && !t.remote && (t.status === "running" || (t.status === "waiting" && !reviewHeld(t)) || stillGoes(t))).length;

/**
  The line under it. With a Restart anywhere on screen, a row's own too while tools still go, it says what that does to the sessions at work;
  with none at work, or no Restart, when what is listed goes in.
*/
export function footLine(rows: readonly UpdateRow[], o: { working: number; carryOn: boolean }): string | null {
  const restart = rows.some((r) => r.act === "restart");
  if (restart && o.working) {
    if (o.carryOn) return o.working === 1 ? "The session at work carries on after a restart." : `The ${o.working} sessions at work carry on after a restart.`;
    return o.working === 1 ? "A restart stops the session at work." : `A restart stops the ${o.working} sessions at work.`;
  }
  if (rows.some((r) => r.id !== "app" && (isGoing(r) || r.act === "update"))) return "A tool updates once no session is working on it.";
  if (restart) return "Or it goes in when you next quit.";
  if (rows.some((r) => r.id !== "app" && starts(r))) return "A tool updates once no session is working on it.";
  if (rows.some((r) => r.id === "app" && (isGoing(r) || starts(r)))) return "It goes in when you restart or quit.";
  return rows.some((r) => r.state === "done") ? "Sessions pick it up on their next turn." : null;
}

/**
  What the quiet button puts away until a newer version: all that is offered or failed ("Not now"), with none of those a Liner Code that is
  ready, so Restart stays when tools are put away, and with nothing but what goes by itself that, which still goes in ("Hide").
*/
export function putAway(rows: readonly UpdateRow[]): { word: "Not now" | "Hide"; ids: UpdateId[] } | null {
  const still = rows.filter((r) => r.state !== "done" && !isGoing(r));
  const offered = still.some((r) => r.state !== "ready") ? still.filter((r) => r.state !== "ready") : still;
  if (offered.length) return { word: "Not now", ids: offered.map((r) => r.id) };
  const going = rows.filter(isGoing);
  return going.length ? { word: "Hide", ids: going.map((r) => r.id) } : null;
}
