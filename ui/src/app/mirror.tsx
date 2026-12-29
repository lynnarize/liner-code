/*
  A session mirrored from another computer that reports here (Thread.remote, contracts/src/computers.ts): which computer it
  is, whether that computer is awake, and the quiet line over a mirrored session's message box while it sleeps. Where the session
  runs is said once, on the line under the box (Composer.tsx), as this Mac is for a session of its own (the owner, 2026-12-30). Settings › Environments, the sidebar's rows and the chat all read a computer the same way from here.
*/
import { useEffect, useMemo, useState } from "react";
import type { Computer, Project, ProviderInfo, Thread } from "@contracts";
import { hostedName, splitModel } from "@contracts";
import { modelOn, modelThere, pickEffort, pickNext, pickTip, readying, readyingTip, toolOf, waitsFor } from "./cloud-models.ts";
import { getState, useEngine } from "./engine";
import { EnvWho, useEffortNext, useEnvTools, useModelNext } from "./EnvModel";
import { I, ModelMark, type MarkKind } from "./icons";
import { markOf, modelLabel, sourceMarkOf, toolMarkOf } from "./model";
import { projectThere, thereOf, type There } from "./remote-panel.ts";
import { AWAKE_MS, isAwake } from "./session-state";
import { LOCALE } from "./lang.ts";
import "./mirror.css";

/** Awake: heard from within AWAKE_MS (session-state.ts, where the app's live counts read it too). */
export { AWAKE_MS, isAwake };

/** A time as a line says it: its hour and minute today, with the weekday before that. */
export const clockAt = (at: number, now = Date.now()) => {
  const d = new Date(at);
  const hm = d.toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date(now).toDateString() ? hm : `${d.toLocaleDateString(LOCALE, { weekday: "short" })} ${hm}`;
};

/** Now, every `ms`: enough for a computer to fall asleep on screen without an event to say so. */
export function useEvery(ms: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** The computer a mirrored session runs on, and its name: the computer's own, else its project's (named for it), else a plain word. */
export function computerOf(t: Pick<Thread, "remote" | "projectId">, s = getState()): { computer?: Computer; name: string } | null {
  if (!t.remote) return null;
  const computer = s.computers.find((c) => c.id === t.remote!.computerId);
  return { computer, name: computer?.name ?? s.projects.find((p) => p.id === t.projectId)?.name ?? "Another computer" };
}

/** What such a session has here beside its chat (remote-panel.ts); undefined for one of this Mac's own. */
export const useThere = (t: Pick<Thread, "remote">): There | undefined => useEngine((s) => thereOf(t, s.computers));
/** The project a session is in, with the folder and the branch it works on where it runs: another computer's for a mirrored one. */
export function useProjectOf(t: Thread): Project | undefined {
  const project = useEngine((s) => s.projects.find((p) => p.id === t.projectId));
  return useMemo(() => projectThere(project, t), [project, Boolean(t.remote), t.there?.git, t.there?.branch, t.there?.folder]);
}

/**
  Over a mirrored session's message box, only while that computer sleeps: since when, in amber, and that what you send waits in its
  inbox until it wakes. Awake, there is nothing to say.
*/
export function MirrorNote({ thread }: { thread: Thread }) {
  const computers = useEngine((s) => s.computers);
  const projects = useEngine((s) => s.projects);
  const now = useEvery(15_000);
  const of = computerOf(thread, { ...getState(), computers, projects });
  if (!of?.computer || isAwake(of.computer, now)) return null;
  return (
    <div className="lc-mirror" role="note">
      <I.server size={14} />
      <span className="lc-mirror-sleep">{of.computer.seenAt ? `Asleep since ${clockAt(of.computer.seenAt, now)}` : "Asleep"}</span>
      <span className="lc-mirror-t">What you send waits until it wakes.</span>
    </div>
  );
}

/**
  The model a mirrored session runs on that computer, from its agent ("@opencode:opencode-go/hy4-flash-free"): the label this
  Mac knows it by, else the last part of its id ("hy4-flash-free"); and a mark: its maker's when the name says one, else the
  service its id names (opencode-go → OpenCode Go), else none ("other", the cube). Never one of this Mac's agents.
*/
export function mirrorModel(t: Pick<Thread, "agent" | "model">, providers: ProviderInfo[]): { label: string; mark: MarkKind } {
  const ref = modelOn(t) ?? "";
  const { provider, model } = splitModel(ref);
  const known = providers.find((p) => p.id === provider)?.models.some((m) => m.id === model);
  const label = (known ? modelLabel(ref, providers) : (hostedName(model) ?? model.split("/").pop())) || model || "Its own model";
  const maker = ref ? markOf(ref) : "other";
  // markOf falls back on the tool's own mark (OpenCode), which says nothing of the model: the service in the id says more.
  const mark = maker !== "other" && maker !== toolMarkOf(provider) ? maker : sourceMarkOf(model.includes("/") ? model.split("/")[0] : provider);
  return { label, mark };
}

/**
  In a mirrored session's message box, in place of this Mac's picker and the +: the model that computer runs it on and how hard it thinks. It
  opens the picker of what that computer has (EnvModel.tsx), where its Liner Code takes another one
  for a session that is going: the pick goes with your next message. Else it is still, and its tooltip says what would change that.
*/
export function MirrorChip({ thread, align }: { thread: Thread; align: "start" | "end" }) {
  const providers = useEngine((s) => s.providers);
  const computers = useEngine((s) => s.computers);
  const projects = useEngine((s) => s.projects);
  const tools = useEnvTools(thread.remote?.computerId);
  const next = useModelNext(thread);
  const effort = useEffortNext(thread);
  const { label, mark } = mirrorModel(thread, providers);
  const of = computerOf(thread, { ...getState(), computers, projects });
  const where = of?.name;
  // One that computer hasn't started yet has no model: it is getting ready there, that computer picks as it starts, or it has nothing to run it on
  // (EnvWho says so). One can be picked all the same.
  if (of?.computer && tools?.switches) {
    const why = !next ? (readying(tools) ? readyingTip(of.name) : `${where} picks a model as it starts. One picked here takes over from your next message`) : waitsFor(tools, next) ? pickTip(tools, { ref: next, waits: true }, of.name) : !toolOf(tools.tools, next) ? `${where} hasn’t got ${label} any more. Pick another model` : next === modelOn(thread) ? `On ${where}. Another model picked here takes over from your next message` : `From your next message on, on ${where}`;
    const levelsOf = (ref: string) => modelThere(tools.tools, ref)?.efforts;
    return (
      <span className="lc-mirror-chip">
        <EnvWho computer={of.computer} tools={tools} value={next} effort={effort} named={next || tools.first ? { label, mark } : undefined} side="top" align={align} tip={why} onPick={(ref) => pickNext(thread, ref, levelsOf(ref))} onEffort={(ref, id) => (ref !== next && pickNext(thread, ref, levelsOf(ref)), pickEffort(thread, id))} />
      </span>
    );
  }
  return (
    <span className="lc-mirror-chip" title={tools ? `It runs ${label} on ${where}. Update Liner Code there to change its model from here` : `It runs ${label} on ${where}; that is set there`}>
      <ModelMark kind={mark} size={14} />
      <span className="lc-mirror-chip-m">{label}</span>
    </span>
  );
}
