/*
  Regenerate title, in the page's ··· menu and in a session's row menu, right under Rename: the quick model reads what was said and
  names the session anew (engine/src/titles.ts). Its old name shimmers in both places while it is written, and Undo in the
  toast puts that name back, since it may have been one you gave. Here too is how a run over many sessions goes (Regenerate titles, whose
  card is RegenerateTitles.tsx), since the session it is at shimmers the same.
*/
import { useSyncExternalStore, type ReactNode } from "react";
import type { Thread, TitlesRun } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { getState, onStream, rpc, subscribe } from "./engine";
import { I } from "./icons";
import { retitleShows } from "./row-menu";
import { Row } from "./ui";

/** The sessions this window has asked a new name for, until it is there. */
const naming = new Set<string>();
const heard = new Set<() => void>();
const tell = () => heard.forEach((f) => f());
const listen = (f: () => void) => (heard.add(f), () => void heard.delete(f));
export const useNaming = (id: string) => useSyncExternalStore(listen, () => naming.has(id) || run?.id === id);

const fail = (e: Error) => void toast.error(e.message);

/** The run over many sessions while one is under way, here or from another window. */
let run: TitlesRun | undefined;
/** This window started it, or found it under way and showed it: it says how it ended. */
let mine = false;
export const useTitlesRun = () => useSyncExternalStore(listen, () => run);

/** Counts what was heard of a run, so an answer asked for before the last of it isn't taken for newer. */
let heardOf = 0;
export const titlesHeard = () => heardOf;
/** This window says how the run ends. */
export const titlesMine = (is: boolean) => void (mine = is);

/** How a run stands, by an event or by asking (titles.look, whose answer has none once it is over). */
export function titlesRun(now: TitlesRun | undefined) {
  heardOf++;
  const going = now?.state === "running";
  if (now && !going && mine) said(now);
  if (!going) mine = false;
  run = going ? now : undefined;
  tell();
}

function said({ state, renamed, why }: TitlesRun) {
  const undo = { label: "Undo", onClick: () => void rpc("titles.undo", {}).catch(fail) };
  if (renamed) toast(`${renamed} ${renamed === 1 ? "title" : "titles"} regenerated`, { description: why, action: undo, duration: 8000 });
  else if (why) toast.error(why);
  else if (state === "done") toast("Titles kept", { description: "They already fit their sessions." });
}

onStream((e) => e.type === "titles" && titlesRun(e.run));
// A run ends with its engine, and its last word may be lost with the line: asked again once it is back, or a name would shimmer for good.
let up = getState().connected;
subscribe(() => {
  const was = up;
  up = getState().connected;
  if (up && !was && run) void rpc("titles.look", {}).then((l) => titlesRun(l.run), () => {});
});

async function retitle(t: Thread) {
  if (naming.has(t.id)) return;
  naming.add(t.id);
  tell();
  try {
    const r = await rpc("thread.retitle", { id: t.id });
    if (r.state === "kept") toast("Title kept", { description: "It already fits this session." });
    if (r.state === "renamed") toast(`Renamed to ${r.title}`, { action: { label: "Undo", onClick: () => void rpc("titles.undo", { id: t.id }).catch(fail) }, duration: 5000 });
  } catch (e) {
    fail(e as Error);
  } finally {
    naming.delete(t.id);
    tell();
  }
}

/** The menus' row, off while a name is being written. */
export function RetitleRow({ t, close, size }: { t: Thread; close: () => void; size: number }): ReactNode {
  const busy = useNaming(t.id);
  if (!retitleShows(t)) return null;
  return <Row title={busy ? "Regenerating title" : "Regenerate title"} note="A new name from what was said in it" icon={<I.refresh size={size} />} disabled={busy} onPick={() => (close(), void retitle(t))} />;
}

/** A session's name where it is shown, with the light of the app's other waits over it while a new one is written. */
export function SessionName({ id, children }: { id: string; children: string }): ReactNode {
  return useNaming(id) ? <span className="l-shimmer">{children}</span> : children;
}
