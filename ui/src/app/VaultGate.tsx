/*
  The question the check in front of the calls asks (key-gate.ts): words from any box but the message box, holding a key. It opens over
  whatever the box is in, once for each call, and the call waits for the answer. Going back keeps the words where they were typed.
  It draws itself in a root of its own, since a call can come from anywhere, and is set up as the message box's catch loads.
*/
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { keyRefused } from "./bridge";
import { splitModel } from "@contracts";
import { guardCalls, rpc, threadOf, useEngine } from "./engine";
import { agentOf } from "./model";
import { type Held, pass } from "./key-gate";
import { Dialog } from "./system";
import { catchWords, whereOf } from "./vault-catch";
import { spotIn } from "./vault-spot";

type Said = "send" | "save" | "back";

function KeyDialog({ found, threadId, onSaid }: { found: readonly Held[]; threadId?: string; onSaid: (s: Said) => void }) {
  const [open, setOpen] = useState(true);
  // What is true of a secret where these words go (vault-catch.ts Where): a session, or one that never gets any.
  const where = useEngine((s) => whereOf(threadId ? threadOf(s, threadId) : undefined, (t) => splitModel(t.model ?? agentOf(t.agent, s.agents, s.providers).model).provider));
  const bot = useEngine((s) => s.bots.find((b) => b.id === (threadId ? threadOf(s, threadId)?.bot : undefined))?.name);
  const words = catchWords(found, { who: bot ?? "your session", vault: !keyRefused(), where });
  const say = (s: Said) => (setOpen(false), onSaid(s));
  return (
    <Dialog
      open={open}
      onClose={() => say("back")}
      title={words.title}
      description={words.line}
      width={460}
      actions={
        <>
          <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" data-autofocus onClick={() => say("back")}>
            Go back
          </button>
          <button type="button" className="lc-btn" data-kind="plain" data-size="lg" onClick={() => say("send")}>
            Send anyway
          </button>
          {words.save && (
            <button type="button" className="lc-btn" data-kind="accent" data-size="lg" onClick={() => say("save")}>
              {words.save}
            </button>
          )}
        </>
      }
    />
  );
}

function choose(found: readonly Held[], { threadId }: { threadId?: string }): Promise<Said> {
  return new Promise((done) => {
    const at = document.createElement("div");
    document.body.append(at);
    const root = createRoot(at);
    root.render(
      <KeyDialog
        found={found}
        threadId={threadId}
        onSaid={(s) => {
          done(s);
          // After the sheet has faded out (sheet.ts).
          setTimeout(() => (root.unmount(), at.remove()), 600);
        }}
      />,
    );
  });
}

/** One question at a time: a second call waits for the first's answer, and is asked about only if it still holds something. */
let line: Promise<unknown> = Promise.resolve();
guardCalls((method, params) => {
  const next = line.then(() => pass(method, params, { spot: spotIn, choose, save: async (key, k, at) => (await rpc("vault.add", { name: k.name, value: key, free: true, ...(at.threadId ? { threadId: at.threadId } : { projects: at.projectId ? [at.projectId] : [], ok: true }) })).name }));
  line = next.catch(() => {});
  return next;
});
