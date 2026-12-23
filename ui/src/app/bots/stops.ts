/* What can stop a bot until you press (words.ts Stops), read from the engine's state for a face, a row or a count. */
import { useMemo } from "react";
import { useEngine } from "../engine";
import type { Stops } from "./words";

export function useStops(): Stops {
  const talks = useEngine((s) => s.botTalks);
  const routines = useEngine((s) => s.botRoutines);
  return useMemo(() => ({ talks, routines }), [talks, routines]);
}
