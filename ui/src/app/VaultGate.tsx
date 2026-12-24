/*
  The question the check in front of the calls asks (key-gate.ts): words from any box but the message box, holding a key. It opens over
  whatever the box is in, once for each call, and the call waits for the answer. Going back keeps the words where they were typed.
  It draws itself in a root of its own, since a call can come from anywhere, and is set up as the message box's catch loads.
*/
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { keyRefused } from "./bridge";
import { splitModel } from "@contracts";
import { getState, guardCalls, rpc, threadOf, useEngine } from "./engine";
import { agentOf } from "./model";
import { type At, type Held, pass, WAYS } from "./key-gate";
import { Dialog } from "./system";
import { catchWords, whereOf } from "./vault-catch";
import { spotIn } from "./vault-spot";

type Said = "send" | "save" | "back";

function KeyDialog({ found, at, vault, onSaid }: { found: readonly Held[]; at: At; vault: boolean; onSaid: (s: Said) => void }) {
  const [open, setOpen] = useState(true);
  const threadId = at.threadId;
  // What is true of a secret where these words go (vault-catch.ts Where): a session, one that never gets any, or no session at all.
  const where = useEngine((s) => at.goes ?? whereOf(threadId ? threadOf(s, threadId) : undefined, (t) => splitModel(t.model ?? agentOf(t.agent, s.agents, s.providers).model).provider));
  const bot = useEngine((s) => s.bots.find((b) => b.id === (botIn(s, at) ?? (threadId ? threadOf(s, threadId)?.bot : undefined)))?.name);
  const words = catchWords(found, { who: bot ?? (at.goes === "kept" ? "your agents" : "your session"), vault, where });
  const say = (s: Said) => (setOpen(false), onSaid(s));
  return (
    <Dialog
      open={open}
      onClose={() => say("back")}
      title={words.title}
      description={words.line}
      width={460}
      className="lc-vgate"
      actions={
        <>
          <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" data-autofocus onClick={() => say("back")}>
            Go back
          </button>
          <button type="button" className="lc-btn" data-kind="plain" data-size="lg" onClick={() => say("send")}>
            {words.anyway}
          </button>
          {words.save && (
            <button type="button" className="lc-btn" data-kind="ink" data-size="lg" onClick={() => say("save")}>
              {words.save}
            </button>
          )}
        </>
      }
    />
  );
}

/** The bot these words are for: by its own id, or by its routine's. */
const botIn = (s: ReturnType<typeof getState>, at: At) => at.botId ?? (at.routineId ? s.botRoutines.find((r) => r.id === at.routineId)?.botId : undefined);

function choose(found: readonly Held[], at: At, vault: boolean): Promise<Said> {
  return new Promise((done) => {
    const place = document.createElement("div");
    document.body.append(place);
    const root = createRoot(place);
    root.render(
      <KeyDialog
        found={found}
        at={at}
        vault={vault}
        onSaid={(s) => {
          done(s);
          // After the sheet has faded out (sheet.ts).
          setTimeout(() => (root.unmount(), place.remove()), 600);
        }}
      />,
    );
  });
}

/** One question at a time: a second call waits for the first's answer, and is asked about only if it still holds something. */
let line: Promise<unknown> = Promise.resolve();
guardCalls((method, params, away) => {
  // With no words in it there is nothing to ask and nobody to wait for. The key kept below goes this way itself, while its own question still holds the line.
  if (method !== "question.partial" && !WAYS[method]?.read(params as Record<string, unknown>).length) return Promise.resolve(params);
  // Kept for the bot whose words they are, by its own chat. Words for a bot on another computer: what this one's Vault keeps never goes there.
  const chat = (at: At) => at.threadId ?? getState().bots.find((b) => b.id === botIn(getState(), at))?.threadId;
  const save = async (key: string, k: Held, at: At) => (await rpc("vault.add", { name: k.name, value: key, free: true, ...(chat(at) ? { threadId: chat(at) } : { projects: at.projectId ? [at.projectId] : [], ok: true }) })).name;
  const next = line.then(() => pass(method, params, { spot: spotIn, choose: (found, at) => choose(found, at, !away && !keyRefused()), save }));
  line = next.catch(() => {});
  return next;
});
