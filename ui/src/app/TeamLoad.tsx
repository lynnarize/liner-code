/*
  What a team of 20 agents or more takes of the computer it runs on: one row right over it in the session's list (TeamList.tsx), the
  processors and the memory each over its half of a thin bar. Grey, and red only while memory is short. Why agents wait is in its
  tooltip. What it says and when it asks are in team-load.ts.
*/
import { useEffect, useRef, useState } from "react";
import { isSwarm, type Thread } from "@contracts";
import { EngineAway, rpc, useEngine, useSwarm } from "./engine";
import { I } from "./icons";
import * as os from "./os";
import { loadTip, loadWatch, waitSaid, type LoadSaid } from "./team-load.ts";
import "./team-list.css";

/** The load, or null where the engine turns the question down. One that is away for a moment is asked again. */
const ask = () =>
  rpc("machine.load", {}).catch((e: unknown) => {
    if (e instanceof EngineAway) throw e;
    return null;
  });
/** What the row last said, so one drawn again starts there; null once the engine turned out not to know. */
let last: LoadSaid | null | undefined;

const Half = ({ name, value, bad }: { name: string; value?: number; bad?: boolean }) => (
  <div className="lc-squad-half" role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value ?? 0} data-bad={bad || undefined}>
    <span>{name}</span>
    <em>{value === undefined ? "" : `${value}%`}</em>
    <i>
      <b style={{ width: `${value ?? 0}%` }} />
    </i>
  </div>
);

export function TeamLoad({ thread }: { thread: Thread }) {
  const swarm = useSwarm(thread.id, isSwarm(thread));
  const where = useEngine((s) => s.server?.name) ?? os.Here;
  const [load, setLoad] = useState(last);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = loadWatch({ ask, tell: (l) => setLoad((last = l)), hidden: () => document.hidden, set: (run, ms) => window.setTimeout(run, ms), clear: (t) => window.clearTimeout(t as number) });
    const sight = new IntersectionObserver((all) => watch.seen(all.at(-1)!.isIntersecting));
    sight.observe(el);
    document.addEventListener("visibilitychange", watch.wake);
    return () => {
      watch.stop();
      sight.disconnect();
      document.removeEventListener("visibilitychange", watch.wake);
    };
  }, []);
  if (load === null) return null;
  const tip = load && loadTip(load, where, swarm ? waitSaid(swarm) : "");
  return (
    <div ref={box} className="lc-squad-load" role="group" aria-label={tip ?? where} title={tip}>
      <I.chip size={16} />
      <Half name="CPU" value={load?.cpu} />
      <Half name="RAM" value={load?.ram} bad={load?.short} />
    </div>
  );
}
