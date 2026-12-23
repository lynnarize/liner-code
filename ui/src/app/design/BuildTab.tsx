/*
  Build: frames turned into the project's code, and kept in step with it after. The engine knows
  each frame's state against its file (build.state: in step, design ahead with what changed, code
  ahead, not built); this file reads it while a design file is open, again after every change on
  the canvas and every few seconds (a project file changing says nothing to the canvas), and shows
  it in three places: the top row's quiet Build pill (said once in the face), whose note says what
  waits (live changes to send first, then frames ahead or to build) and which opens the panel's
  Build tab; that tab, with every frame against its file, what changes in the picked one and the
  foot with the one ink action, Send to code or Build N frames (where Commit is in Liner Code); and
  a few words at the end of each frame's name row on the canvas, with its mark in Layers.

  Every action is an ask to the session's agent, sent as a design turn so the engine's "## Design"
  note goes with it: Build names the frames and their paths and asks for design_built for each;
  for a frame ahead of its file it carries only the difference, as Bring it into the frame does in
  the other direction.
*/
import { useEffect, useSyncExternalStore } from "react";
import type { DesignFrame, FrameBuild, ShownChip, UserShown } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { onStream, rpc, useEngine } from "../engine";
import { I, StepMark } from "../icons";
import { modelLabel, threadModel } from "../model";
import { PANE_ROW, PaneButton, PaneCheck, PaneFoot, PaneNote, PaneRowIn, PaneSection } from "../Pane";
import { Lines, Pop, Row } from "../ui";
import { footButtons } from "./build-foot";
import { compareOn, openCompare } from "./Compare";
import { pendingCount, sendToCode } from "./Live";
import { blankHtml, design, getDesign, isGone, subscribeDesign, useDesign } from "./store";
import { useInkClaim } from "./tray-ink";
import { pickAndShow } from "./travel";
import "./build.css";
import { showInspectorTab } from "./inspect/slots";
// Asking for a panel tab is slots.ts's and panel/tabs.ts's; said here too for what imported it from here. Not panel/tabs.ts
// itself: it imports every tab, and through ChecksTab the checks, which import this file, so it can't be loaded from here.
export { showInspectorTab };

// The builds of the open design file, by frame id.
let builds: Record<string, FrameBuild> = {};
let key = "";
const fns = new Set<() => void>();
const tell = () => fns.forEach((f) => f());
let timer = 0;
let asking = false;

/** Reads build.state again for the open design file (the mock has none). */
export async function refreshBuilds() {
  const s = getDesign();
  if (!s.cwd || !s.file || s.mock) {
    if (key) (builds = {}), (key = ""), tell();
    return;
  }
  if (asking) return;
  asking = true;
  const at = `${s.cwd}\n${s.file.id}`;
  try {
    const list = await rpc("build.state", { cwd: s.cwd, file: s.file.id });
    const now = getDesign();
    if (`${now.cwd}\n${now.file?.id}` !== at) return;
    const next: Record<string, FrameBuild> = {};
    // A frame whose file is gone has nothing to build or send: it's left out of every count and ask
    // (the engine says `missing`; the canvas's own flag counts until it does).
    for (const b of list) if (!(b as FrameBuild & { missing?: boolean }).missing && !isGone(now.file?.frames.find((f) => f.id === b.frame))) next[b.frame] = b;
    if (at !== key || JSON.stringify(next) !== JSON.stringify(builds)) {
      builds = next;
      key = at;
      tell();
    }
  } catch {
    // the next change or the next beat asks again
  } finally {
    asking = false;
  }
}

// Kept fresh while a design file is open and Liner Design shows: when it opens (or the face comes back), on each canvas
// change, and every few seconds while the window is seen. In another face nothing is asked.
let watched = "";
let beat = 0;
let goneKey = "";
const shows = () => getDesign().face === "design";
const AWAY = "\u0000away";
subscribeDesign(() => {
  const s = getDesign();
  if (!shows()) {
    // Not "" either, so coming back reads again whatever is open then (or clears what was kept, with none).
    if (watched !== AWAY) (watched = AWAY), (goneKey = ""), clearInterval(beat), clearTimeout(timer);
    return;
  }
  const at = s.file && s.cwd ? `${s.cwd}\n${s.file.id}` : "";
  // A frame whose file went (or came back): its build is left out (or counted) at once.
  const gone = (s.file?.frames ?? []).filter((f) => isGone(f)).map((f) => f.id).join(",");
  if (gone !== goneKey) {
    goneKey = gone;
    const next = Object.fromEntries(Object.entries(builds).filter(([id]) => !gone.split(",").includes(id)));
    if (Object.keys(next).length !== Object.keys(builds).length) (builds = next), tell();
    if (at === watched) void refreshBuilds();
  }
  if (at === watched) return;
  watched = at;
  clearInterval(beat);
  if (!at) return void refreshBuilds();
  void refreshBuilds();
  beat = window.setInterval(() => document.visibilityState === "visible" && void refreshBuilds(), 4000);
});
onStream((e) => {
  // Only a change to the open design file, while the face shows it.
  if (e.type !== "canvas.changed" || !shows()) return;
  const s = getDesign();
  if (e.cwd !== s.cwd || e.file !== s.file?.id) return;
  clearTimeout(timer);
  timer = window.setTimeout(() => void refreshBuilds(), 300);
});

const snapshot = () => builds;
/** Every frame's build, by frame id. */
export const useBuilds = () => useSyncExternalStore((f) => (fns.add(f), () => void fns.delete(f)), snapshot);

/** What changed, as lines (the engine's `changed`, without the line saying the file moved too). */
export const linesOf = (b?: FrameBuild) => (b?.changed ?? "").split("\n").map((l) => l.replace(/^[-·•]\s*/, "").trim()).filter((l) => l && !(b?.both && / changed too\.$/.test(l)));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
  What you read in the chat of an ask Liner writes (thread.send's `shown`): one short line, what kind of ask it is as a
  chip, and the frames it is about (the first three, then how many more). The agent gets the whole ask.
*/
export function shownAsk(text: string, chip: ShownChip, list: { name: string }[] = []): UserShown {
  const frames = list.slice(0, 3).map((f): ShownChip => ({ kind: "frame", label: f.name }));
  return { text, chips: [chip, ...frames, ...(list.length > 3 ? [{ kind: "frame" as const, label: `${list.length - 3} more` }] : [])] };
}
const many = (list: { name: string }[]) => (list.length === 1 ? list[0].name : plural(list.length, "frame"));
/** Update code: the frames ahead of their files, said as you'd say it. */
const updateShown = (list: { f: DesignFrame; b: FrameBuild }[]) =>
  shownAsk(list.length === 1 ? `Change ${list[0].b.file} to match ${list[0].f.name}` : `Change the code to match ${many(list.map((x) => x.f))}`, { kind: "build", label: "Update the code" }, list.map((x) => x.f));
/** Build: the frames to build into the code. */
const buildShown = (list: DesignFrame[]) => shownAsk(`Build ${many(list)} into the code`, { kind: "build", label: list.length === 1 ? "Build 1 frame" : `Build ${list.length} frames` }, list);

/**
  Sends an ask to the session's agent as a design turn (the engine adds the design file's note).
  Queued behind a turn that runs, as the dock's own messages are. `shown`: what you read of it in the chat. Resolves true once it was sent (or shown, in the mock), false when it wasn't: the toast has said why.
*/
export async function askAgent(text: string, said = "Sent to the agent", shown?: UserShown): Promise<boolean> {
  const s = getDesign();
  if (!s.file) { toast.error("Open a design file first"); return false; }
  if (s.scrub !== undefined) { toast("Back to now first", { description: "A kept turn is only looked at.", duration: 2500 }); return false; }
  if (s.mock) { toast(said, { description: text.split("\n")[0], duration: 2500 }); return true; }
  try {
    // A design with no session yet gets it here, begun from this design.
    const id = await design.session();
    if (!id) { toast.error("Open the design's session first"); return false; }
    await rpc("thread.send", { id, text, mode: "queue", design: { file: s.file.id }, ...(shown ? { shown } : {}) });
    toast(said, { duration: 2000 });
    return true;
  } catch (e) {
    toast.error(e instanceof Error ? e.message : String(e));
    return false;
  }
}

const sizeOf = (f: DesignFrame) => `${f.w} × ${f.h}`;
const where = (f: DesignFrame) => `.liner/designs/${getDesign().file?.id}/${f.path ?? `frames/${f.id}.html`}`;

/** Build: the frames named, into the project's code, each recorded with design_built. */
export function buildAsk(list: DesignFrame[]) {
  const file = getDesign().file;
  const lines = list.map((f) => `- ${f.name} (${where(f)}, ${sizeOf(f)})`);
  return [
    `Build ${list.length === 1 ? "this frame" : "these frames"} of the design file “${file?.title}” into the project's code:`,
    ...lines,
    "",
    "Read the lean first and follow it, and write each one the way the project's code already works: its framework, its components, its styles. Put each screen where it belongs in the project.",
    `When a frame is built, call design_built with the frame and the file you wrote, so Liner keeps ${list.length === 1 ? "it" : "them"} in step with the code.`,
  ].join("\n");
}

/** Update code: only what the frame changed since it was built, into its file. */
export function updateAsk(list: { f: DesignFrame; b: FrameBuild }[]) {
  const parts = list.map(({ f, b }) => [`${f.name} (${where(f)}) changed since it was built as ${b.file}. Change only this in ${b.file}:`, ...linesOf(b).map((l) => `- ${l}`)].join("\n"));
  return [...parts, "", "Leave the rest of each file as it is. Then call design_built for each frame with its file, so they're in step again."].join("\n\n").replace(/\n\n\n/g, "\n\n");
}

/** Bring it into the frame: what the file changed since the build, into the frame. */
export function bringAsk(f: DesignFrame, b: FrameBuild) {
  return [
    `${b.file} changed after ${f.name} was built from it${b.changed ? `: ${b.changed.split("\n")[0].replace(/\.$/, "")}` : ""}.`,
    `Look at what changed in ${b.file} since then (git can show it) and bring only that into the frame, ${where(f)}. Keep the frame's data-l ids, and leave the rest of it as it is.`,
    `Then call design_built for ${f.name} with ${b.file}, so they're in step again.`,
  ].join("\n");
}

const STATE: Record<FrameBuild["state"], string> = { step: "In step", "design-ahead": "Design ahead", "code-ahead": "Code is ahead", none: "Not built" };

/** The state's mark: the steps' tick and ring (StepMark), and an arrow towards the code or one back from it. Quiet ink, never amber: the words say the state. */
export function StateIcon({ state, size = 14 }: { state: FrameBuild["state"]; size?: number }) {
  if (state === "step") return <StepMark state="done" size={size} label="In step" />;
  if (state === "design-ahead") return <I.forward size={size} />;
  if (state === "code-ahead") return <I.back size={size} />;
  return <StepMark state="waiting" size={size} label="Not built" />;
}

/** Not a screen (a brand board, a reference sheet): never built. build.state says so once read; the frame's own mark until then. */
export const notScreen = (f: DesignFrame, b?: FrameBuild) => (b ? b.screen === false : f.screen === false);

/** Marks a frame as not for code, or as a screen again (canvas.save's frame patch); refused while an old turn is shown. */
export async function setScreen(f: DesignFrame, screen: boolean) {
  const s = getDesign();
  if (!s.cwd || !s.file || s.mock) return;
  if (s.scrub !== undefined) return void toast("Back to now first", { description: "A kept turn is only looked at.", duration: 2500 });
  try {
    await rpc("canvas.save", { cwd: s.cwd, file: s.file.id, patch: { frames: [{ id: f.id, screen }] } });
    await refreshBuilds();
  } catch (e) {
    toast.error(e instanceof Error ? e.message : String(e));
  }
}

/** Lets go of a frame's file (build.unlink): it reads as not built again, and its next Build writes a file anew. */
async function unlinkFrame(f: DesignFrame) {
  const s = getDesign();
  if (!s.cwd || !s.file || s.mock) return;
  if (s.scrub !== undefined) return void toast("Back to now first", { description: "A kept turn is only looked at.", duration: 2500 });
  try {
    await rpc("build.unlink", { cwd: s.cwd, file: s.file.id, frame: f.id });
    await refreshBuilds();
    toast(`${f.name} is no longer tied to its file`, { duration: 2500 });
  } catch (e) {
    toast.error(e instanceof Error ? e.message : String(e));
  }
}

/**
  Beside a frame's name on the canvas, at the row's right end (board Build): In step, 3 ahead, Code is ahead, Not built, Not
  for code, in a few quiet words. Only once some frame of the file is built (board 6, FACES-49): before that every frame
  would say "Not built", and the top row's Build already counts them. "Not for code" is a build fact too, so it comes with
  the rest; the Build tab always lists it.
*/
export function FrameMark({ frame }: { frame: DesignFrame }) {
  const all = useBuilds();
  const b = all[frame.id];
  if (frame.kind === "live" || !b) return null;
  if (!Object.values(all).some((x) => x.state !== "none")) return null;
  if (notScreen(frame, b)) return <span className="ld-bmark" data-state="sheet" title="Not a screen: Build leaves it out">Not for code</span>;
  const n = linesOf(b).length;
  const text = b.state === "design-ahead" ? (n ? `${n} ahead` : "Design ahead") : STATE[b.state];
  return (
    <span className="ld-bmark" data-state={b.state} title={b.file ? `${STATE[b.state]}: ${b.file}` : STATE[b.state]}>
      {b.state === "step" && <I.check size={12} />}
      {text}
    </span>
  );
}

/** In Layers, on a frame's row: the same mark, as its icon alone. */
export function LayerMark({ frame }: { frame: DesignFrame }) {
  const b = useBuilds()[frame.id];
  if (frame.kind === "live") return <span className="ld-bmark ld-bmark-i" role="img" aria-label="The running app, live" title="The running app, live"><I.globe size={14} /></span>;
  if (!b || b.state === "none") return null;
  return (
    <span className="ld-bmark ld-bmark-i" data-state={b.state} aria-label={STATE[b.state]} title={b.file ? `${STATE[b.state]}: ${b.file}` : STATE[b.state]}>
      <StateIcon state={b.state} size={14} />
    </span>
  );
}

// ---------- The panel's Build tab (board Build)

/** A frame's place in the Build tab: ahead of the code, a new file, in step, code is ahead, not for code. */
type Group = "ahead" | "new" | "step" | "code" | "sheet";
const GROUPS: { id: Group; label: string }[] = [
  { id: "ahead", label: "Ahead of the code" },
  { id: "new", label: "New file" },
  { id: "step", label: "In step" },
  { id: "code", label: "Code is ahead" },
  { id: "sheet", label: "Not for code" },
];
function groupOf(f: DesignFrame, b?: FrameBuild): Group {
  if (notScreen(f, b)) return "sheet";
  if (!b || b.state === "none") return "new";
  return b.state === "design-ahead" ? "ahead" : b.state === "code-ahead" ? "code" : "step";
}
/** Only these go with Build: the rest have nothing to write, or are not screens. */
const tickable = (g: Group) => g === "ahead" || g === "new";

// The frames unticked in the Build tab, by design file: ahead and new frames are ticked until then, as the board draws them.
const unticked = new Map<string, Set<string>>();
let tickRev = 0;
const tickFns = new Set<() => void>();
const fileKey = () => `${getDesign().cwd}\n${getDesign().file?.id}`;
const isTicked = (id: string) => !unticked.get(fileKey())?.has(id);
function setTicked(id: string, on: boolean) {
  const k = fileKey();
  const set = new Set(unticked.get(k));
  if (on) set.delete(id);
  else set.add(id);
  unticked.set(k, set);
  tickRev++;
  tickFns.forEach((f) => f());
}
const useTicks = () => useSyncExternalStore((f) => (tickFns.add(f), () => void tickFns.delete(f)), () => tickRev);

/** The frames of the open file that Build is about: drawn, their file there, something in them. */
function useBuildFrames() {
  const file = useDesign((s) => s.file);
  const builds = useBuilds();
  // Read so a frame drawn into for the first time joins the counts.
  useDesign((s) => s.html);
  useTicks();
  const drawn = (file?.frames ?? []).filter((f) => f.kind === "drawn" && !isGone(f) && !blankHtml(getDesign().html[f.id]));
  const of = (g: Group) => drawn.filter((f) => groupOf(f, builds[f.id]) === g);
  const ahead = of("ahead");
  const none = of("new");
  return {
    file,
    builds,
    drawn,
    of,
    ahead,
    none,
    screens: drawn.filter((f) => !notScreen(f, builds[f.id])),
    tickedAhead: ahead.filter((f) => isTicked(f.id)),
    tickedNew: none.filter((f) => isTicked(f.id)),
  };
}

/** Build N frames: the ticked frames ahead of their files (only what changed) and the new ones (built whole), in one ask. */
export function buildAllAsk(ahead: { f: DesignFrame; b: FrameBuild }[], none: DesignFrame[]) {
  return [ahead.length ? updateAsk(ahead) : "", none.length ? buildAsk(none) : ""].filter(Boolean).join("\n\n");
}
const buildAllShown = (ahead: DesignFrame[], none: DesignFrame[]) => {
  const all = [...ahead, ...none];
  return !none.length ? updateShown(ahead.map((f) => ({ f, b: getBuilds()[f.id] }))) : !ahead.length ? buildShown(none) : shownAsk(`Build ${many(all)} into the code`, { kind: "build", label: `Build ${plural(all.length, "frame")}` }, all);
};
const getBuilds = () => builds;

/**
  Whether a frame is a screen of the app or not for code, as a setting is: a row with its value and a ›, its menu the two
  choices (the panel's Pop drawn as a body's row, Pane.tsx PANE_ROW). `name` is the row's words.
*/
function ScreenRow({ f, screen, name }: { f: DesignFrame; screen: boolean; name: string }) {
  return (
    <Pop label={`${f.name}: a screen of the app, or not for code`} menu align="start" width={240} triggerClass={`${PANE_ROW} l-focus`} trigger={<PaneRowIn value={screen ? "Screen" : "Not for code"} quiet opens>{name}</PaneRowIn>}>
      {(close) => (
        <>
          <Row title="A screen of the app" note="Build makes it into code" on={screen} onPick={() => (close(), screen || void setScreen(f, true))} />
          <Row title="Not for code" note="A reference: Build leaves it out" on={!screen} onPick={() => (close(), screen && void setScreen(f, false))} />
        </>
      )}
    </Pop>
  );
}

/** A frame's row in the Build tab: its tick (ahead and new) or its state's quiet mark, its name, its file in mono, its state. */
function BuildRow({ f, b, g, on }: { f: DesignFrame; b?: FrameBuild; g: Group; on: boolean }) {
  const n = linesOf(b).length;
  const state = g === "ahead" ? (n ? `${n} ahead` : "Ahead") : g === "new" ? "New file" : g === "step" ? "In step" : g === "code" ? "Code is ahead" : "Not for code";
  const where = b?.file ?? (g === "sheet" ? "not a screen" : g === "new" ? "not built yet" : "");
  return (
    <div className="ld-bl-row" data-on={on || undefined} data-g={g}>
      {tickable(g) ? (
        <PaneCheck checked={isTicked(f.id)} label={isTicked(f.id) ? `Leave ${f.name} out of Build` : `Build ${f.name}`} onChange={(v) => setTicked(f.id, v)} />
      ) : (
        <span className="ld-bl-mk" aria-hidden>
          {g === "step" ? <I.check size={14} /> : g === "code" ? <I.back size={14} /> : <I.minus size={14} />}
        </span>
      )}
      <button type="button" className="ld-bl-pick l-focus" aria-pressed={on} title={`Show ${f.name} on the canvas and what changes`} onClick={() => pickAndShow([{ frame: f.id }])}>
        <span className="ld-bl-t">
          <span className="ld-bl-n">{f.name}</span>
          {where && <span className="ld-bl-f">{where}</span>}
        </span>
        <span className="ld-bl-s">{state}</span>
      </button>
    </div>
  );
}

/** One line of What changes, from build.state's words: what was added, what was taken out, what changed. */
type DiffLine = { kind: "add" | "del" | "chg" | "same"; text: string };
export function diffLinesOf(b?: FrameBuild): DiffLine[] {
  return linesOf(b).map((l) => (/^Added /.test(l) ? { kind: "add", text: l } : /^Removed /.test(l) ? { kind: "del", text: l } : { kind: "chg", text: l }));
}
const SIGN: Record<DiffLine["kind"], string> = { add: "+", del: "−", chg: "~", same: "" };

/**
  What changes for the frame picked in the Build tab: its file, how many lines, and the lines as the Changes surface draws
  them (surfaces.css .lc-rv-l, its + and − and their tints). build.state says what moved in words, element by element, as
  the code isn't written yet: an element added is a +, one taken out a −, a changed one a ~. Then the quiet actions that
  apply to it (bring the code's version into the frame, compare with the running app, let go of the file).
*/
function WhatChanges({ f, b, g }: { f: DesignFrame; b?: FrameBuild; g: Group }) {
  const comparing = useSyncExternalStore(compareOn.sub, () => compareOn.frame() === f.id);
  const threadId = useDesign((s) => s.threadId);
  const lines = g === "ahead" ? diffLinesOf(b) : [];
  const add = lines.filter((l) => l.kind === "add").length;
  const del = lines.filter((l) => l.kind === "del").length;
  const chg = lines.filter((l) => l.kind === "chg").length;
  const base = b?.file ? b.file.slice(b.file.lastIndexOf("/") + 1) : f.name;
  const open = () => {
    if (!b?.file || !threadId) return;
    design.setFace("code");
    window.setTimeout(() => window.dispatchEvent(new CustomEvent("lc:open-file", { detail: { path: b.file, threadId } })), 60);
  };
  const note = (
    <span className="ld-bl-cn">
      <span className="ld-ell">{base}</span>
      {(add > 0 || del > 0) && <Lines added={add} removed={del} />}
      {chg > 0 && <span>{plural(chg, "change")}</span>}
      {b?.file && threadId && (
        <button type="button" className="lc-ib ld-bl-open l-focus" aria-label={`Open ${b.file} in Code`} title={`Open ${b.file} in Code`} onClick={open}>
          <I.external size={16} />
        </button>
      )}
    </span>
  );
  return (
    <PaneSection label="What changes" note={note} className="ld-bl-what">
      {g === "ahead" && (
        <div className="lc-rv-code ld-bl-diff" role="list" aria-label={`What changes in ${b?.file ?? f.name}`}>
          <div className="lc-rv-l ld-bl-c" data-kind="same" role="listitem">
            <span className="lc-rv-s" aria-hidden />
            <span className="lc-rv-t">// {b?.file}</span>
          </div>
          {lines.map((l, i) => (
            <div key={i} className="lc-rv-l" data-kind={l.kind} role="listitem">
              <span className="lc-rv-s" aria-hidden>
                {SIGN[l.kind]}
              </span>
              <span className="lc-rv-t">{l.text}</span>
            </div>
          ))}
        </div>
      )}
      {g === "ahead" && b?.both && <p className="ld-bl-p">{b.file} changed too: Build keeps the file's own change.</p>}
      {g === "new" && <p className="ld-bl-p">Not built yet. Build writes {f.name} into the project as a new file, the way its code already works.</p>}
      {g === "step" && <p className="ld-bl-p">{f.name} and {b?.file} agree: nothing to change.</p>}
      {g === "code" && <p className="ld-bl-p">{b?.changed ?? `${b?.file} changed since it was built.`} Bring it into the frame to take the code's version.</p>}
      {g === "sheet" && <p className="ld-bl-p">A reference, not a screen of the app: Build leaves it out.</p>}
      {(g === "new" || g === "sheet") && (
        <div className="ld-bl-rows">
          <ScreenRow f={f} screen={g !== "sheet"} name="What it is" />
        </div>
      )}
      {b?.file && g !== "new" && g !== "sheet" && (
        <div className="ld-bl-a">
          {(g === "code" || b.both) && (
            <PaneButton onClick={() => void askAgent(bringAsk(f, b), "Sent: bring it into the frame", shownAsk(`Bring what changed in ${b.file} into ${f.name}`, { kind: "build", label: "Bring into the frame" }, [f]))}>
              Bring it into the frame
            </PaneButton>
          )}
          <PaneButton aria-pressed={comparing} onClick={() => void openCompare(comparing ? undefined : f.id)}>
            {comparing ? "Stop comparing" : "Compare with the app"}
          </PaneButton>
          <PaneButton title={`Let go of ${b.file}: ${f.name} reads as not built again`} onClick={() => void unlinkFrame(f)}>
            Let go of the file
          </PaneButton>
        </div>
      )}
    </PaneSection>
  );
}

/**
  The panel's Build tab (board Build): the frames against their files in groups with counts, each row ticked when Build
  will write it; picking a row picks its frame on the canvas and shows what changes in its file under the list. The one
  action, Build N frames, is the panel's foot (BuildFoot, in panel/Build.tsx's slot).
*/
export function BuildTab() {
  const mock = useDesign((s) => s.mock);
  const sel = useDesign((s) => s.sel);
  const cwd = useDesign((s) => s.cwd);
  const project = useEngine((s) => s.projects.find((p) => p.path === cwd)?.name);
  const { file, builds, drawn, of } = useBuildFrames();
  useEffect(() => void refreshBuilds(), []);
  if (!file) return <PaneNote icon={<I.folder size={20} />} title="No design file open">Open a design file to build it.</PaneNote>;
  const live = file.frames.filter((f) => f.kind === "live").length;
  if (!drawn.length && !live) return <PaneNote icon={<I.folder size={20} />} title="No frames yet">Draw one, or ask in the message box.</PaneNote>;
  const groups = GROUPS.map((g) => ({ ...g, frames: of(g.id) })).filter((g) => g.frames.length);
  // What changes is about the frame picked on the canvas when it is listed, else the first that has something to write.
  const picked = drawn.find((f) => sel.some((x) => x.frame === f.id)) ?? of("ahead")[0] ?? of("code")[0] ?? of("new")[0];
  return (
    <div className="ld-body ld-build">
      <PaneSection label="Build" note={`into ${project ?? file.title}`}>
        {mock && <p className="ld-note ld-bl-p">The mock has no project files: build states come from the engine.</p>}
        {groups.map((g) => (
          <div key={g.id} className="ld-bl-g" role="group" aria-label={`${g.label}: ${g.frames.length}`}>
            <div className="ld-bl-gh">
              <span>{g.label}</span>
              <span className="l-num">{g.frames.length}</span>
            </div>
            {g.frames.map((f) => (
              <BuildRow key={f.id} f={f} b={builds[f.id]} g={g.id} on={f === picked} />
            ))}
          </div>
        ))}
        {live > 0 && <p className="ld-bl-p ld-bl-live">{plural(live, "live frame")} {live === 1 ? "is" : "are"} the running app itself: {live === 1 ? "its" : "their"} changes go to code with Send to code.</p>}
      </PaneSection>
      {picked && <WhatChanges key={picked.id} f={picked} b={builds[picked.id]} g={groupOf(picked, builds[picked.id])} />}
    </div>
  );
}

/** The Build tab's foot (the panel's foot slot, panel/Build.tsx): what waits to go to code, and the one ink action for it. */
export function BuildFoot() {
  const waiting = useDesign(pendingCount);
  const threadId = useDesign((s) => s.threadId);
  const who = useEngine((s) => {
    const t = s.threads.find((x) => x.id === threadId);
    return t ? modelLabel(threadModel(t, s.agents, s.providers), s.providers) : undefined;
  });
  const { file, builds, ahead, none, screens, tickedAhead, tickedNew } = useBuildFrames();
  const ticked = [...tickedAhead, ...tickedNew];
  const offer = footButtons({ waiting, ticked: ticked.length, open: ahead.length + none.length, screens: screens.length });
  // While this foot shows Send to code, or a Build that updates frames ahead, in ink, the dock's row for the same thing stays quiet (tray-ink.ts).
  useInkClaim("foot", !file ? undefined : offer.ink === "send" ? "send" : offer.ink === "build" && tickedAhead.length ? "update" : undefined);
  if (!file) return null;
  const build = () => void askAgent(buildAllAsk(tickedAhead.map((f) => ({ f, b: builds[f.id] })), tickedNew), "Sent: build", buildAllShown(tickedAhead, tickedNew));
  const word = `Build ${plural(ticked.length, "frame")}`;
  // Send has the ink; frames ahead or not built keep a quiet Build before it, or nothing would build them.
  const quietBuild = offer.quietBuild && (
    <PaneButton disabled={!ticked.length} title={ticked.length ? `${word}: ${ticked.map((f) => f.name).join(", ")}` : "Tick the frames to build"} onClick={build}>
      {word}
    </PaneButton>
  );
  if (offer.ink === "send") {
    return (
      <PaneFoot say={`${plural(waiting, "change")} waiting`}>
        {quietBuild}
        <PaneButton ink onClick={() => void sendToCode()}>
          Send to code
        </PaneButton>
      </PaneFoot>
    );
  }
  // Nothing to write: every screen built and in step. The foot says so in words and has no button; the button comes back
  // as soon as a frame is ahead or not built. Code ahead is its row's, above (bring it into the frame).
  const codeAhead = screens.filter((f) => builds[f.id]?.state === "code-ahead").length;
  if (!offer.ink) return <PaneFoot say={codeAhead ? `Code is ahead in ${plural(codeAhead, "frame")}` : "Every frame is in step"} />;
  const say = !screens.length ? "No screens to build yet" : !ticked.length ? "Tick the frames to build" : `${who ?? "The agent"} builds ${ticked.length === 1 ? "it" : "them"}`;
  return (
    <PaneFoot say={say}>
      <PaneButton ink icon={<I.tool size={14} />} disabled={!ticked.length} title={ticked.length ? `${word}: ${ticked.map((f) => f.name).join(", ")}` : undefined} onClick={build}>
        {word}
      </PaneButton>
    </PaneFoot>
  );
}

/**
  The design's top row's end (board Build): Build as a quiet pill, its wrench, its word and what waits ("2 ahead", "6 to
  build", or "2 to send" first while a live frame's changes wait; nothing when all is in step) and a chevron. A press opens the panel's Build tab, which holds every frame and its
  state, what changes, and the foot with the one action that sends (so nothing goes to the agent from two places). Compare
  is the title menu's and a live frame's own chip.
*/
export function TopBuild() {
  const { file, builds, screens } = useBuildFrames();
  const waiting = useDesign(pendingCount);
  if (!file) return null;
  const ahead = screens.filter((f) => builds[f.id]?.state === "design-ahead").length;
  const notBuilt = screens.filter((f) => !builds[f.id] || builds[f.id].state === "none").length;
  // A live frame's changes held for the code are said first: the pill is the one place outside the Build tab that says them.
  const note = waiting ? `${waiting} to send` : ahead ? `${ahead} ahead` : notBuilt ? `${notBuilt} to build` : "";
  return (
    <button
      type="button"
      className="lc-btn ld-top-build l-focus"
      aria-label={note ? `Build: ${note}` : "Build"}
      title="Build: the frames into the project's code"
      onClick={() => showInspectorTab("build")}
    >
      <I.tool size={14} />
      Build
      {note && <span className="ld-top-n">{note}</span>}
      <I.chevD size={12} />
    </button>
  );
}
