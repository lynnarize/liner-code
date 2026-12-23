/* Settings › About and upkeep › Clean up: the worktrees of sessions you archived or deleted, cleared in two presses. */
import { useEffect, useState } from "react";
import { toast } from "@liner/components/toast/toast";
import { CONFIRM_LAPSE, confirmPress } from "../confirm";
import { rpc } from "../engine";
import { plural } from "../model";
import { cleanLabel } from "./asks";
import { Row as Field } from "./parts";
import { fail } from "./shared";

export function CleanWorktrees() {
  // Clean up asks first, as a project's Remove does (confirm.ts): the first press counts what it would take (a dry run that
  // touches nothing) and turns into "Remove 3 worktrees"; only a later press removes them. With nothing to take it says so.
  const [clean, setClean] = useState<{ n: number; at: number } | null>(null);
  const [counting, setCounting] = useState(false);
  useEffect(() => {
    if (!clean) return;
    const t = setTimeout(() => setClean(null), CONFIRM_LAPSE);
    return () => clearTimeout(t);
  }, [clean]);
  const cleanUp = async () => {
    if (counting) return;
    const step = confirmPress(clean ? clean.at : null, performance.now());
    if (step === "wait") return;
    if (step === "ask") {
      setCounting(true);
      try {
        const r = await rpc("worktrees.clean", { dry: true });
        if (r.removed) setClean({ n: r.removed, at: performance.now() });
        else toast("Nothing to clean up", { description: `${plural(r.kept, "worktree")} still in use` });
      } catch (e) {
        fail(e);
      } finally {
        setCounting(false);
      }
      return;
    }
    setClean(null);
    void rpc("worktrees.clean", {})
      .then((r) => toast(r.removed ? `Removed ${plural(r.removed, "worktree")}` : "Nothing to clean up", { description: `${plural(r.kept, "worktree")} still in use` }))
      .catch(fail);
  };
  return (
    <Field title="Clean up worktrees" note="Removes the worktrees of sessions you archived or deleted. Their branches stay.">
      <button type="button" className="lc-btn" data-kind={clean ? "danger" : "plain"} data-size="sm" aria-busy={counting || undefined} onBlur={() => setClean(null)} onClick={() => void cleanUp()}>
        {cleanLabel(clean?.n ?? null)}
      </button>
    </Field>
  );
}
