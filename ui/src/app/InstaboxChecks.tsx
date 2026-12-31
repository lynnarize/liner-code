/*
  Run checks on Instabox, from the Checks of a pull request in Inbox: which of the project's checks move to Instabox's machines, and the one
  press that opens the pull request for it (engine/src/instabox-checks.ts). On a free plan whose one place a computer has, it says that
  Instabox would refuse them before anything else. Its rules are in instabox-checks.ts.
*/
import { useEffect, useState } from "react";
import { toast } from "@liner/components/toast/toast";
import { INSTABOX_HOME, INSTABOX_PLANS, type RunnerJob, type RunnerPlan } from "@contracts";
import { bridge } from "./bridge";
import { InstaboxMark } from "./colour-logos";
import { readInstabox, rpc, useEngine } from "./engine";
import { I } from "./icons";
import { canMove, freeFull, macsToo } from "./instabox-checks.ts";
import { Dialog } from "./system";
import { NamedSwitch } from "./ui";
import "./settings/instabox.css";
import "./instabox-checks.css";

/** The button in the head of Checks, or nothing where no check could move. `onMoved`: a pull request was opened. */
export function RunOnInstabox({ projectId, onMoved }: { projectId: string; onMoved: () => void }) {
  const instabox = useEngine((s) => s.instabox);
  const connected = Boolean(instabox?.account);
  const [plan, setPlan] = useState<RunnerPlan>();
  const [open, setOpen] = useState(false);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!connected) return;
    let live = true;
    // Couldn't be read: the button stays away, as the checks beside it say why gh can't answer.
    rpc("worklists.runners", { projectId }).then((p) => live && setPlan(p), () => live && setPlan(undefined));
    return () => {
      live = false;
    };
  }, [projectId, connected, again]);
  if (!open && !canMove(instabox, plan)) return null;
  return (
    <>
      <button type="button" className="lc-btn lc-ibxc-go" data-kind="plain" data-size="sm" onClick={() => setOpen(true)}>
        <InstaboxMark size={14} />
        Run on Instabox
      </button>
      {open && plan && <MoveChecks projectId={projectId} jobs={plan.jobs} onClose={() => setOpen(false)} onMoved={() => (setAgain((n) => n + 1), onMoved())} />}
    </>
  );
}

const keyOf = (j: RunnerJob) => `${j.file} ${j.job}`;

function MoveChecks({ projectId, jobs, onClose, onMoved }: { projectId: string; jobs: RunnerJob[]; onClose: () => void; onMoved: () => void }) {
  const instabox = useEngine((s) => s.instabox);
  const account = instabox?.account;
  const macs = account ? macsToo(account) : false;
  // A macOS check costs money there, so it moves only when picked.
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(jobs.map((j) => [keyOf(j), j.os === "linux"])));
  const [busy, setBusy] = useState(false);
  // Asked again as it opens: a computer deleted since leaves room, and one just made takes it.
  useEffect(() => readInstabox(true), []);
  const full = freeFull(instabox);
  const files = new Set(jobs.map((j) => j.file)).size;
  const picks = jobs.filter((j) => on[keyOf(j)] && (j.os === "linux" || macs)).map((j) => ({ file: j.file, job: j.job }));
  const move = (done: (then?: () => void) => void) => {
    if (busy) return;
    setBusy(true);
    rpc("worklists.moveChecks", { projectId, picks }).then(
      (r) => {
        toast(r.already ? `#${r.number} already moves them` : `Opened #${r.number}`, { action: { label: "Open on GitHub", onClick: () => bridge.openExternal(r.url) }, duration: 6000 });
        done(onMoved);
      },
      (e) => {
        setBusy(false);
        toast.error(e instanceof Error ? e.message : String(e));
      },
    );
  };
  return (
    <Dialog
      onClose={onClose}
      width={440}
      locked={busy}
      className="lc-ibx-dlg lc-ibxc"
      title={
        <span className="lc-ibx-t">
          <InstaboxMark size={26} />
          Run checks on Instabox
        </span>
      }
      actions={(done) => (
        <>
          {full ? (
            <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" disabled={busy || !picks.length} onClick={() => move(done)}>
              {busy ? "Opening" : "Open pull request anyway"}
            </button>
          ) : (
            <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" disabled={busy} onClick={() => done()}>
              Cancel
            </button>
          )}
          {full ? (
            <button type="button" className="lc-btn" data-kind="accent" data-size="lg" onClick={() => bridge.openExternal(INSTABOX_PLANS)}>
              See plans
              <I.external size={14} />
            </button>
          ) : (
            <button type="button" className="lc-btn" data-kind="accent" data-size="lg" disabled={busy || !picks.length} onClick={() => move(done)}>
              {busy ? "Opening" : "Open pull request"}
            </button>
          )}
        </>
      )}
    >
      {full ? (
        <div className="lc-ibxc-warn" role="status">
          <I.alert size={16} />
          <span>
            <b>Your free plan is full</b>
            <small>{full.by ? `It allows one computer, and ${full.by} is using it. Instabox would refuse these checks.` : "It allows one computer, and you have one. Instabox would refuse these checks."}</small>
          </span>
        </div>
      ) : (
        <div className="lc-ibx-in">
          <p className="lc-ibx-p">These checks stop using your GitHub minutes.</p>
          <ul className="lc-ibx-have">
            {jobs.map((j) => (
              <li key={keyOf(j)} data-off={(j.os === "mac" && !macs) || undefined}>
                <span>
                  <b title={j.name}>{j.name}</b>
                  {files > 1 && <small>{j.workflow}</small>}
                </span>
                {j.os === "mac" && <small>{macs ? "$0.04 a minute" : "Paid plans only"}</small>}
                {(j.os === "linux" || macs) && <NamedSwitch name={j.name} checked={on[keyOf(j)]} disabled={busy} onCheckedChange={(v: boolean) => setOn((o) => ({ ...o, [keyOf(j)]: v }))} />}
              </li>
            ))}
          </ul>
          <ul className="lc-ibx-have">
            <li>
              <span>
                <b>Instabox’s GitHub app</b>
                <small>Once, on its CI page. Needs admin access.</small>
              </span>
              <button type="button" className="lc-btn lc-st-btn l-focus" data-kind="box" onClick={() => bridge.openExternal(INSTABOX_HOME)}>
                Install
                <I.external size={13} />
              </button>
            </li>
          </ul>
          {account?.needsCard ? <p className="lc-ibx-n">Instabox asks for a card first. That costs nothing.</p> : account?.tier === "free" && <p className="lc-ibx-n">Free plan: one check at a time, 100 a day.</p>}
        </div>
      )}
    </Dialog>
  );
}
