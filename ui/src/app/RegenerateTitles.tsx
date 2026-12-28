/*
  Regenerate titles, beside its row in a list's View menu (ViewMenu.tsx): names sessions from before by what was said in them, with the
  quick model, one after another (engine/src/titles.ts). Two choices with how many each names, and one button; while it goes, how far it
  is and Stop stand in the button's place. A name you typed yourself is never among them. Undo in the toast at the end puts every old
  one back, and so does a row here, in any window and after a restart, until another run or an undo.
*/
import { useEffect, useState, useSyncExternalStore } from "react";
import type { TitlesLook, TitlesWhich } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc } from "./engine";
import { I } from "./icons";
import { clock } from "./model";
import { titlesHeard, titlesMine, titlesRun, useTitlesRun } from "./Retitle";
import { PanelHead, PopSay, Row, Sep } from "./ui";
import "./regenerate-titles.css";

const fail = (e: Error) => void toast.error(e.message);

/** The last answer, so the card opens with its counts, and the menu's row and the card say one number. */
let look: TitlesLook | undefined;
const heard = new Set<() => void>();
const listen = (f: () => void) => (heard.add(f), () => void heard.delete(f));
let asking: { at: number; done: Promise<void> } | undefined;
/** Asked once for all who want it now (the menu's row and the card), and again once more was heard of a run. */
function read() {
  const at = titlesHeard();
  if (asking?.at === at) return asking.done;
  const done = rpc("titles.look", {})
    .then((l) => {
      look = l;
      if (at === titlesHeard()) titlesRun(l.run);
      heard.forEach((f) => f());
    })
    .finally(() => asking?.done === done && (asking = undefined));
  asking = { at, done };
  return done;
}
/** Asked as what shows it opens, and again as a run ends. */
function useLook() {
  const going = Boolean(useTitlesRun());
  useEffect(() => void read().catch(() => {}), [going]);
  return useSyncExternalStore(listen, () => look);
}

/** How many sessions have an unclear name, for the end of the menu's row; nothing with none. */
export const useUnclearTitles = (): number | undefined => useLook()?.unclear || undefined;

export function RegenerateTitles({ close }: { close: () => void }) {
  const l = useLook();
  const run = useTitlesRun();
  const [picked, setPicked] = useState<TitlesWhich>();
  // Stays down from the press until the run is heard of, so a second press isn't a second ask.
  const [asked, setAsked] = useState(false);
  // Found under way, it is this window's to say how it ends. Ended while the card is open, the toast takes its place.
  const [saw, setSaw] = useState(false);
  useEffect(() => {
    if (run) (setSaw(true), titlesMine(true));
    else if (saw) close();
  }, [Boolean(run)]);
  const which = run?.which ?? picked ?? (l && !l.unclear ? "all" : "unclear");
  const n = l?.[which === "all" ? "all" : "unclear"] ?? 0;
  const none = l && !l.all && !run;
  const start = () => {
    setAsked(true);
    titlesMine(true);
    // How it goes is heard by its events alone: this answer may come after its end.
    rpc("titles.regenerate", { which }).catch((e) => (titlesMine(false), fail(e))).finally(() => setAsked(false));
  };
  const choice = (id: TitlesWhich, title: string, count?: number) => <Row title={title} end={count} on={which === id} disabled={Boolean(run) || !count} onPick={() => setPicked(id)} />;
  return (
    <>
      <PanelHead>Regenerate titles</PanelHead>
      {none ? (
        <PopSay>{l.demo ? "The Demo can't write a title. Sign in to a tool first." : "No session needs a new name."}</PopSay>
      ) : (
        <>
          <PopSay>Names earlier sessions from what was said in them. A name you typed yourself stays.</PopSay>
          {choice("unclear", "Unclear names", l?.unclear)}
          {choice("all", "Every earlier session", l?.all)}
          <div className="lc-rt-go">
            {run ? (
              <>
                <span role="status">{`${Math.min(run.done + 1, run.of)} of ${run.of}`}</span>
                <button type="button" role="menuitem" className="lc-btn" onClick={() => void rpc("titles.stop", {}).catch(fail)}>
                  Stop
                </button>
              </>
            ) : (
              <button type="button" role="menuitem" className="lc-btn" disabled={!n || asked} onClick={start}>
                {n ? `Regenerate ${n}` : "Regenerate"}
              </button>
            )}
          </div>
          {l && <p className="lc-rt-by">{l.by ? `Read by ${l.by}, and counts as usage` : "Read by its own model, and counts as usage"}</p>}
        </>
      )}
      {l?.back && !run && (
        <>
          <Sep />
          <Row title={`Put ${l.back.names} old ${l.back.names === 1 ? "name" : "names"} back`} note={l.back.cut ? "Liner Code closed in the middle of the last run" : `Last run: ${clock(l.back.at)}`} keepNote icon={<I.undo size={16} />} onPick={() => (close(), void rpc("titles.undo", {}).catch(fail))} />
        </>
      )}
    </>
  );
}
