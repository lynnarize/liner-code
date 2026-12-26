/*
  What a session is set up with, one part a setting, for the menus that hold them now. They were the session details card's Setup until
  2026-12-26, when that card went: the tool preset, the connections and the sidekick's context are in the message box's + (Composer.tsx),
  the spend limit is in the context pop-up (ContextPop.tsx), and saving notes is in ⌘K. Each is a row that opens its few choices to the
  side, saves at once, and draws nothing where the session has no such thing.
*/
import { useEffect, useState } from "react";
import type { Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "./engine";
import { I } from "./icons";
import { levelWord } from "./model";
import { addFive } from "./session-pop";
import { MenuFoot, PanelHead, Row, SubMenu } from "./ui";

const fail = (e: Error) => toast.error(e.message);
const update = (thread: Thread, patch: Omit<Parameters<typeof rpc<"thread.update">>[1], "id">) => void rpc("thread.update", { id: thread.id, ...patch }).catch(fail);

/**
  Compact, as the Session surface pressed it. A second press before the turn's status lands would queue another /compact,
  summarising what was just summarised: the press disables the button at once, and keeps it so until the turn is seen running
  (thread.send answers before that), when the turn's own state takes over; a send that fails lets it go, and so do five
  seconds without a turn. The message box's Compact and its "Compact now" press it too, from a box that may have no thread yet.
*/
export function useCompact(thread: Thread | undefined) {
  const running = thread?.status === "running";
  const [compacting, setCompacting] = useState(false);
  const compactNow = () => {
    if (compacting) return;
    if (!thread) return;
    setCompacting(true);
    rpc("thread.send", { id: thread.id, text: "/compact" }).then(
      () => toast("Compacting the conversation", { description: "The tool sums up what came before, so the context has room again." }),
      (e: Error) => (setCompacting(false), toast.error(e.message)),
    );
  };
  useEffect(() => {
    if (!compacting) return;
    if (running) return void setCompacting(false);
    const t = setTimeout(() => setCompacting(false), 5000);
    return () => clearTimeout(t);
  }, [compacting, running]);
  return { compacting, compactNow };
}

/** Standard or Lean: whether the tool brings its heavy add-ons along. */
export function ToolPreset({ thread }: { thread: Thread }) {
  return (
    <SubMenu title="Tool preset" icon={<I.sliders size={14} />} value={thread.toolPreset === "lean" ? "Lean" : "Standard"} label="Tool preset">
      {(done) => (
        <>
          <Row title="Standard" on={thread.toolPreset !== "lean"} onPick={() => (done(), update(thread, { toolPreset: "standard" }))} />
          <Row title="Lean" note="Leaves heavy add-ons out, for faster turns that use fewer tokens" on={thread.toolPreset === "lean"} onPick={() => (done(), update(thread, { toolPreset: "lean" }))} />
        </>
      )}
    </SubMenu>
  );
}

/** What a pair's sidekick knows as it starts on a brief; nothing for a session of one model. */
export function SidekickContext({ thread }: { thread: Thread }) {
  if (!thread.sidekick) return null;
  return (
    <SubMenu title="Sidekick context" icon={<I.agents size={14} />} value={thread.sidekickContext === "fork" ? "Fork" : "Isolated"} label="Sidekick context">
      {(done) => (
        <>
          <Row title="Isolated" note="The sidekick starts fresh on each brief" on={thread.sidekickContext !== "fork"} onPick={() => (done(), update(thread, { sidekickContext: "isolated" }))} />
          <Row title="Fork" note="The sidekick inherits a summary of this conversation" on={thread.sidekickContext === "fork"} onPick={() => (done(), update(thread, { sidekickContext: "fork" }))} />
        </>
      )}
    </SubMenu>
  );
}

/** Where the session stops spending. The row says only whether there is a limit; what it has spent is Usage and cost's to say. */
export function SpendLimit({ thread }: { thread: Thread }) {
  return (
    <SubMenu title="Spend limit" icon={<I.shield size={14} />} value={thread.spendLimit ? "Set" : "None"} label="Spend limit">
      {(done) => (
        <>
          <Row title="Add $5" icon={<I.plus size={14} />} onPick={() => (done(), update(thread, { spendLimit: addFive(thread.spendLimit, thread.usage?.costUsd ?? 0) }))} />
          <Row title="Clear the limit" icon={<I.close size={14} />} disabled={!thread.spendLimit} onPick={() => (done(), update(thread, { spendLimit: null }))} />
          <MenuFoot>{thread.spendLimit ? "Its turns stop once it is reached. Usage and cost says what it has spent." : "No limit set"}</MenuFoot>
        </>
      )}
    </SubMenu>
  );
}

/** Why the session's notes can't be saved to MEMORY.md now, or null when they can. */
export const notesWait = (t: Pick<Thread, "status" | "turns">) => (t.status === "running" ? "Once the turn ends" : t.turns === 0 ? "After the first turn" : null);
/** Saves this session's goal, changed files and outcome to MEMORY.md, which agents read in later sessions. */
export const saveNotes = (threadId: string) =>
  void rpc("memory.distill", { threadId })
    .then((r) => toast(r.added ? `Saved ${r.added} notes to MEMORY.md` : "MEMORY.md already has these notes"))
    .catch(fail);

/** The effort the tool really runs at, when that isn't what was asked (a usage limit moved it); nothing when they agree. */
export function EffortMoved({ thread }: { thread: Thread }) {
  if (!thread.effortNow || !thread.effort || thread.effortNow === thread.effort) return null;
  return <MenuFoot>Running at effort {levelWord(thread.effortNow)}, asked {levelWord(thread.effort)}</MenuFoot>;
}

/**
  The connections this session's tool may get, each ticked on or off for this session alone, in a menu to the side. The
  same choice the engine makes (Addons.connections): on in Add-ons, not removed, for this project or every one; a
  connection, or a ported plugin's program that gives tools. A change reaches a turn under way where its tool takes
  connections in place, else from its next turn, as a change in Add-ons does.
*/
export function Connections({ thread }: { thread: Thread }) {
  const addons = useEngine((s) => s.addons);
  const off = useEngine((s) => s.addonsOff);
  const all = off ? [] : addons.filter((a) => a.enabled && !a.removed && (!a.project || a.project === thread.projectId) && (a.kind === "connection" ? !a.dsh || Boolean(a.dsh.tools?.length) : Boolean(a.panel?.dsh?.host && a.panel.dsh.tools?.length)));
  if (!all.length) return null;
  const offHere = thread.connectionsOff ?? [];
  const on = all.filter((a) => !offHere.includes(a.id)).length;
  const flip = (id: string) => {
    const next = offHere.includes(id) ? offHere.filter((x) => x !== id) : [...offHere, id];
    rpc("thread.update", { id: thread.id, connectionsOff: next.length ? next : null }).catch(fail);
  };
  return (
    <SubMenu title="Connections" icon={<I.globe size={14} />} value={`${on} of ${all.length} on`} label="Connections">
      {() => (
        <>
          {/* The switches are this session's alone: the list says so where it starts, as the board's labels do. */}
          <PanelHead>In this session</PanelHead>
          {all.map((a) => (
            <Row key={a.id} title={a.name} sw={!offHere.includes(a.id)} onPick={() => flip(a.id)} />
          ))}
        </>
      )}
    </SubMenu>
  );
}
