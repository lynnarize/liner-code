/*
  The steps of setting another computer up, as they go (Add a computer, and a server's Update in Where bots live): one under
  another on a line, each a circle that is empty until its turn, moves while it works, and is ticked or crossed once it's over,
  with its name and one quiet line. Its foot says how far it is, beside Cancel.
*/
import { StepMark } from "../icons";

export type RunStep = { key: string; state: "waiting" | "working" | "done" | "failed"; title: string; note?: string };

export function RunSteps({ steps, label }: { steps: RunStep[]; label: string }) {
  return (
    <div className="lc-env-steps" role="list" aria-label={label}>
      {steps.map((s) => (
        <div key={s.key} role="listitem" className="lc-env-step" data-state={s.state}>
          <span className="lc-env-step-m">{s.state === "waiting" ? <span className="lc-env-step-o" role="img" aria-label="Not started" /> : <StepMark state={s.state} size={s.state === "working" ? 16 : 12} live={s.state === "working"} tone={s.state === "done" ? "ok" : undefined} />}</span>
          <span className="lc-env-step-t">
            <span>{s.title}</span>
            {s.note && <small>{s.note}</small>}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Under the steps while they go: Cancel, and which one it is on. Gone once it's ready or stopped, when the panel there has its own buttons. */
export function RunFoot({ steps, onCancel }: { steps: RunStep[]; onCancel: () => void }) {
  const at = Math.min(steps.length, steps.filter((s) => s.state === "done").length + 1);
  return (
    <div className="lc-env-foot">
      <button type="button" className="lc-btn" data-kind="plain" data-size="lg" onClick={onCancel}>
        Cancel
      </button>
      <span className="lc-grow" />
      <span className="lc-env-going" role="status">
        Adding… {at} of {steps.length}
      </span>
    </div>
  );
}
