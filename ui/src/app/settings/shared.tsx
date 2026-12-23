/*
  What every place in Settings uses: saving a setting, saying why something failed, and the New tag beside something that just arrived.
*/
import type { Settings as EngineSettings } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc } from "../engine";
import { Tag } from "./parts";

/** Reduced motion, or Motion set to Quick: scrolls jump rather than glide. */
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "quick";
export const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
/** One empty list, so a store read of a missing one doesn't change every time. */
export const NONE: never[] = [];
export const save = (patch: Partial<EngineSettings>) => void rpc("settings.save", patch).catch(fail);

/** A small accent tag beside something that just arrived. */
export const New = () => <Tag tone="new">New</Tag>;
