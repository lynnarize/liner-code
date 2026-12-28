/*
  Regenerate title, in the page's ··· menu and in a session's row menu, right under Rename: the quick model reads what was said and
  names the session anew (engine/src/session-title.ts). Its old name shimmers in both places while it is written, and Undo in the
  toast puts that name back, since it may have been one you gave.
*/
import { useSyncExternalStore, type ReactNode } from "react";
import type { Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc } from "./engine";
import { I } from "./icons";
import { retitleShows } from "./row-menu";
import { Row } from "./ui";

/** The sessions this window has asked a new name for, until it is there. */
const naming = new Set<string>();
const heard = new Set<() => void>();
const tell = () => heard.forEach((f) => f());
const listen = (f: () => void) => (heard.add(f), () => void heard.delete(f));
export const useNaming = (id: string) => useSyncExternalStore(listen, () => naming.has(id));

const fail = (e: Error) => void toast.error(e.message);

async function retitle(t: Thread) {
  if (naming.has(t.id)) return;
  naming.add(t.id);
  tell();
  try {
    const r = await rpc("thread.retitle", { id: t.id });
    if (r.state === "kept") toast("Title kept", { description: "It already fits this session." });
    if (r.state === "renamed") toast(`Renamed to ${r.title}`, { action: { label: "Undo", onClick: () => void rpc("thread.update", { id: t.id, title: t.title }).catch(fail) }, duration: 5000 });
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
