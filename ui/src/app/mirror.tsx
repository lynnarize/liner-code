/*
  A session mirrored from another computer that reports here (Thread.remote, contracts/src/computers.ts): which computer it
  is, whether that computer is awake, and the quiet line over a mirrored session's message box that says where it really
  runs. Settings › Environments, the sidebar's rows and the chat all read a computer the same way from here.
*/
import { useEffect, useState } from "react";
import type { Computer, ProviderInfo, Thread } from "@contracts";
import { hostedName, splitModel } from "@contracts";
import { getState, useEngine } from "./engine";
import { I, ModelMark, type MarkKind } from "./icons";
import { accessOf, markOf, modelLabel, sourceMarkOf, toolMarkOf } from "./model";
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

/**
  Over a mirrored session's message box: it runs on that computer, and what you send goes there. While that computer
  sleeps, since when, in amber: what you send waits in its inbox until it wakes.
*/
export function MirrorNote({ thread }: { thread: Thread }) {
  const computers = useEngine((s) => s.computers);
  const projects = useEngine((s) => s.projects);
  const now = useEvery(15_000);
  const of = computerOf(thread, { ...getState(), computers, projects });
  if (!of) return null;
  const awake = isAwake(of.computer, now);
  return (
    <div className="lc-mirror" role="note">
      <I.server size={14} />
      <span className="lc-mirror-t">
        Mirrored from {of.name}, the bot's own computer. It runs there; what you send goes there.
      </span>
      {of.computer && !awake && <span className="lc-mirror-sleep">{of.computer.seenAt ? `Asleep since ${clockAt(of.computer.seenAt, now)}` : "Asleep"}</span>}
    </div>
  );
}

/**
  The model a mirrored session runs on that computer, from its agent ("@opencode:opencode-go/hy4-flash-free"): the label this
  Mac knows it by, else the last part of its id ("hy4-flash-free"); and a mark: its maker's when the name says one, else the
  service its id names (opencode-go → OpenCode Go), else none ("other", the cube). Never one of this Mac's agents.
*/
export function mirrorModel(t: Pick<Thread, "agent" | "model">, providers: ProviderInfo[]): { label: string; mark: MarkKind } {
  const ref = t.agent.startsWith("@") ? t.agent.slice(1) : (t.model ?? "");
  const { provider, model } = splitModel(ref);
  const known = providers.find((p) => p.id === provider)?.models.some((m) => m.id === model);
  const label = (known ? modelLabel(ref, providers) : (hostedName(model) ?? model.split("/").pop())) || model || "Its own model";
  const maker = ref ? markOf(ref) : "other";
  // markOf falls back on the tool's own mark (OpenCode), which says nothing of the model: the service in the id says more.
  const mark = maker !== "other" && maker !== toolMarkOf(provider) ? maker : sourceMarkOf(model.includes("/") ? model.split("/")[0] : provider);
  return { label, mark };
}

/**
  In a mirrored session's message box, in place of the picker, the + and the access menu: a plain chip with the model as that
  computer runs it and where, and its access as plain words. Nothing here opens: what it runs with is set on that computer.
*/
export function MirrorChip({ thread }: { thread: Thread }) {
  const providers = useEngine((s) => s.providers);
  const computers = useEngine((s) => s.computers);
  const projects = useEngine((s) => s.projects);
  const { label, mark } = mirrorModel(thread, providers);
  const where = computerOf(thread, { ...getState(), computers, projects })?.name;
  return (
    <span className="lc-mirror-chip" title={`It runs ${label} on ${where}; that is set there`}>
      <ModelMark kind={mark} size={14} />
      <span className="lc-mirror-chip-m">{label}</span>
      <span className="lc-mirror-chip-w">· on {where}</span>
      {thread.access && <span className="lc-mirror-chip-w">· {accessOf(thread.access).label}</span>}
    </span>
  );
}
