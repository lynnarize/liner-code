/*
  Build: frames turned into the project's code, and kept in step with it after. The engine knows
  each frame's state against its file (build.state: in step, design ahead with what changed, code
  ahead, not built); this file reads it while a design file is open, again after every change on
  the canvas and every few seconds (a project file changing says nothing to the canvas), and shows
  it in three places: the top row's Build (said once in the face), whose popover holds every frame
  and its state, the changes waiting, and the one ink action (where Commit is in Liner Code); a mark
  beside each frame's name on the canvas and in Layers; and the dock's head row when something
  waits to go to code.

  Every action is an ask to the session's agent, sent as a design turn so the engine's "## Design"
  note goes with it: Build names the frames and their paths and asks for design_built for each;
  Update code and Bring it into the frame carry only the difference, in one direction or the other.
*/
import { useEffect, useSyncExternalStore } from "react";
import type { DesignFrame, FrameBuild, ShownChip, Thread, UserShown } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { onStream, rpc, useEngine } from "../engine";
import { I, StepMark } from "../icons";
import { agentOf } from "../model";
import { PaneButton, PaneFoot, PaneNote, PaneSection } from "../Pane";
import { Pop, Row, SubMenu } from "../ui";
import { footButtons } from "./build-foot";
import { compareOn, openCompare } from "./Compare";
import { pendingCount, sendToCode } from "./Live";
import { blankHtml, design, getDesign, isGone, subscribeDesign, useDesign } from "./store";
import { useInkClaim, useTrayInk } from "./tray-ink";
import "./build.css";
// Asking for an inspector tab is slots.ts's now (Build is no tab any more); said here too for what imported it from here.
export { showInspectorTab } from "./inspect/slots";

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

const STATE: Record<FrameBuild["state"], string> = { step: "In step", "design-ahead": "Design ahead", "code-ahead": "Code ahead", none: "Not built" };

/** The state's mark: the steps' tick and ring (StepMark), and an arrow towards the code or one back from it. */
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

/**
  Beside a frame's name on the canvas: In step, 3 ahead, Code ahead, Not built, Not for code. Only once some frame of the
  file is built (board 6, FACES-49): before that every frame would say "Not built", and the top row's Build already counts
  them. "Not for code" is a build fact too, so it comes with the rest; the Build pop-over always lists it.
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
      {b.state !== "none" && <StateIcon state={b.state} size={12} />}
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

/** One built frame in the Build popover: its name and state, its file, what changed, and what to do. */
function Built({ f, b }: { f: DesignFrame; b: FrameBuild }) {
  const lines = linesOf(b);
  const comparing = useSyncExternalStore(compareOn.sub, () => compareOn.frame() === f.id);
  return (
    <section className="ld-bt" data-state={b.state}>
      <div className="ld-bt-h">
        <span className="ld-bt-i" data-state={b.state}>
          <StateIcon state={b.state} size={14} />
        </span>
        <button type="button" className="ld-bt-n l-focus" onClick={() => design.select([{ frame: f.id }])}>
          {f.name}
        </button>
        <span className="ld-bt-s">{STATE[b.state]}</span>
      </div>
      {b.file && <div className="ld-bt-f">{b.file}</div>}
      {b.state === "design-ahead" && lines.length > 0 && (
        <ul className="ld-bt-l">
          {lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
          {b.both && <li data-warn>{b.file} changed too: Update code keeps the file's own change.</li>}
        </ul>
      )}
      {b.state === "code-ahead" && b.changed && <ul className="ld-bt-l"><li>{b.changed}</li></ul>}
      <div className="ld-bt-a">
        {b.state === "design-ahead" && <PaneButton onClick={() => void askAgent(updateAsk([{ f, b }]), "Sent: update the code", updateShown([{ f, b }]))}>Update code</PaneButton>}
        {b.state === "code-ahead" && (
          <PaneButton onClick={() => void askAgent(bringAsk(f, b), "Sent: bring it into the frame", shownAsk(`Bring what changed in ${b.file} into ${f.name}`, { kind: "build", label: "Bring into the frame" }, [f]))}>
            Bring it into the frame
          </PaneButton>
        )}
        {b.state !== "none" && (
          <PaneButton aria-pressed={comparing} onClick={() => openCompare(comparing ? undefined : f.id)}>
            {comparing ? "Stop comparing" : "Compare with the app"}
          </PaneButton>
        )}
      </div>
    </section>
  );
}

/**
  Whether a frame is a screen of the app or not for code, as a setting is: a row with its value and a ›, its menu the two
  choices beside the Build popover. A side menu (SubMenu), not a Pop of its own: a press in a Pop opened from the popover
  would count as outside it and close both before the pick landed. `name` is the row's words (the frame's name where
  several are listed).
*/
function ScreenRow({ f, screen, name }: { f: DesignFrame; screen: boolean; name: string }) {
  return (
    <SubMenu title={name} value={screen ? "Screen" : "Not for code"} label={`${f.name}: a screen of the app, or not for code`} width={240}>
      {(done) => (
        <>
          <Row title="A screen of the app" note="Build makes it into code" on={screen} onPick={() => (done(), screen || void setScreen(f, true))} />
          <Row title="Not for code" note="A reference: Build leaves it out" on={!screen} onPick={() => (done(), screen && void setScreen(f, false))} />
        </>
      )}
    </SubMenu>
  );
}

/** The Build popover's body (once the inspector's Build tab): every drawn frame of the file against its file, built ones first. */
export function BuildTab() {
  const file = useDesign((s) => s.file);
  const mock = useDesign((s) => s.mock);
  const builds = useBuilds();
  // Read so a frame drawn into for the first time joins the counts.
  useDesign((s) => s.html);
  const cwd = useDesign((s) => s.cwd);
  const project = useEngine((s) => s.projects.find((p) => p.path === cwd)?.name);
  useEffect(() => void refreshBuilds(), []);
  if (!file) return <PaneNote icon={<I.folder size={20} />} title="No design file open">Open a design file to build it.</PaneNote>;
  // A frame whose file is gone, or with nothing in it yet, has nothing to build.
  const drawn = file.frames.filter((f) => f.kind === "drawn" && !isGone(f) && !blankHtml(getDesign().html[f.id]));
  const live = file.frames.filter((f) => f.kind === "live").length;
  if (!drawn.length && !live) return <PaneNote icon={<I.folder size={20} />} title="No frames yet">Draw one, or ask in the dock.</PaneNote>;
  const built = drawn.filter((f) => builds[f.id] && builds[f.id].state !== "none");
  const order: FrameBuild["state"][] = ["step", "design-ahead", "code-ahead"];
  built.sort((a, b) => order.indexOf(builds[a.id].state) - order.indexOf(builds[b.id].state));
  const sheets = drawn.filter((f) => !built.includes(f) && notScreen(f, builds[f.id]));
  const rest = drawn.filter((f) => !built.includes(f) && !sheets.includes(f));
  const last = Math.max(0, ...built.map((f) => file.frames.find((x) => x.id === f.id)?.built?.turn ?? 0));
  // The project is the first section's label and how far it is built its note; each frame a card under an inset rule. With
  // nothing built yet the state isn't said here at all: the foot says it once ("6 frames, none built yet").
  return (
    <div className="ld-body ld-build">
      <PaneSection label={project ?? file.title} note={built.length ? (last ? `Built in turn ${last}` : `${plural(built.length, "frame")} built`) : undefined}>
        {mock && <p className="ld-note ld-bt-p">The mock has no project files: build states come from the engine.</p>}
        {built.map((f) => (
          <Built key={f.id} f={f} b={builds[f.id]} />
        ))}
        {/* Build is the popover's foot's (its ink action, or a quiet button beside Send or Update, build-foot.ts), so the card only says which frames wait and lets one be marked not for code. */}
        {rest.length > 0 && (
          <section className="ld-bt" data-state="none">
            <div className="ld-bt-h">
              <span className="ld-bt-i" data-state="none">
                <StateIcon state="none" size={14} />
              </span>
              <span className="ld-bt-n">{rest.length === 1 ? rest[0].name : built.length ? `${plural(rest.length, "more frame")}` : plural(rest.length, "frame")}</span>
              {built.length > 0 && <span className="ld-bt-s">Not built</span>}
            </div>
            <div className="ld-bt-rows">
              {rest.map((f) => (
                <ScreenRow key={f.id} f={f} screen name={rest.length > 1 ? f.name : "What it is"} />
              ))}
            </div>
          </section>
        )}
        {sheets.length > 0 && (
          <section className="ld-bt" data-state="none">
            <div className="ld-bt-h">
              <span className="ld-bt-i" data-state="none" aria-hidden>
                <I.page size={14} />
              </span>
              <span className="ld-bt-n">{sheets.length === 1 ? sheets[0].name : plural(sheets.length, "frame")}</span>
              <span className="ld-bt-s">Not for code</span>
            </div>
            <p className="ld-bt-p">{sheets.length === 1 ? "A reference, not a screen of the app: Build leaves it out." : `${sheets.map((f) => f.name).join(", ").replace(/, ([^,]*)$/, " and $1")}: references, not screens of the app. Build leaves them out.`}</p>
            <div className="ld-bt-rows">
              {sheets.map((f) => (
                <ScreenRow key={f.id} f={f} screen={false} name={sheets.length > 1 ? f.name : "What it is"} />
              ))}
            </div>
          </section>
        )}
        {live > 0 && <p className="ld-bt-p ld-bt-live">{plural(live, "live frame")} {live === 1 ? "is" : "are"} the running app itself: {live === 1 ? "its" : "their"} changes go to code from the dock.</p>}
      </PaneSection>
    </div>
  );
}

/** The Build popover's foot: what waits to go to code, and the one ink action for it. */
function BuildFoot() {
  const file = useDesign((s) => s.file);
  const sel = useDesign((s) => s.sel);
  const waiting = useDesign(pendingCount);
  const builds = useBuilds();
  // Read so a frame drawn into for the first time joins the counts.
  useDesign((s) => s.html);
  // A frame whose file is gone, or with nothing in it yet, has nothing to build.
  const drawn = (file?.frames ?? []).filter((f) => f.kind === "drawn" && !isGone(f) && !blankHtml(getDesign().html[f.id]));
  const ahead = drawn.filter((f) => builds[f.id]?.state === "design-ahead").map((f) => ({ f, b: builds[f.id] }));
  const screens = drawn.filter((f) => !notScreen(f, builds[f.id]));
  const none = screens.filter((f) => !builds[f.id] || builds[f.id].state === "none");
  const picked = screens.filter((f) => sel.some((x) => x.frame === f.id));
  const offer = footButtons({ waiting, ahead: ahead.length, screens: screens.length, notBuilt: none.length });
  // While this foot shows Send to code or Update code in ink, the dock's row for the same thing stays quiet (tray-ink.ts).
  useInkClaim("foot", !file ? undefined : offer.ink === "send" || offer.ink === "update" ? offer.ink : undefined);
  if (!file) return null;
  // Send or Update has the ink; frames not built yet keep a quiet Build before it, or nothing would build them.
  const quietBuild = offer.quietBuild && (
    <PaneButton title={`Build ${none.map((f) => f.name).join(", ")}`} onClick={() => void askAgent(buildAsk(none), "Sent: build", buildShown(none))}>
      Build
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
  if (offer.ink === "update") {
    const n = ahead.reduce((k, x) => k + Math.max(1, linesOf(x.b).length), 0);
    return (
      <PaneFoot say={`${plural(n, "change")} to send`}>
        {quietBuild}
        <PaneButton ink onClick={() => void askAgent(updateAsk(ahead), "Sent: update the code", updateShown(ahead))}>
          Update code
        </PaneButton>
      </PaneFoot>
    );
  }
  // Nothing to send: every screen built and none ahead. The foot says so in words and has no button; the button comes back
  // as soon as a frame is ahead or not built. Code ahead is its frame's card's, above (bring it into the frame).
  const codeAhead = screens.filter((f) => builds[f.id]?.state === "code-ahead").length;
  if (!offer.ink) return <PaneFoot say={codeAhead ? `Code is ahead in ${plural(codeAhead, "frame")}` : "Every frame is in step"} />;
  const which = none.length ? none : picked.length ? picked : screens;
  const note = !screens.length ? "No screens to build yet" : none.length === screens.length ? `${plural(screens.length, "frame")}, none built yet` : `${plural(none.length, "frame")} not built`;
  return (
    <PaneFoot say={note}>
      <PaneButton ink disabled={!which.length} title={which.length ? `Build ${which.map((f) => f.name).join(", ")}` : undefined} onClick={() => void askAgent(buildAsk(which), "Sent: build", buildShown(which))}>
        Build
      </PaneButton>
    </PaneFoot>
  );
}

/**
  The design's top row's end, as board A draws it: Compare as a ghost and Build as the one ink button, the only place
  Build is said, both 28 high as the row's other controls. Compare lays the running app over the picked frame, or over the
  first built one, as a built frame's own Compare does; it is there only once a frame is built (or while it compares), as
  what can't act yet isn't shown. Build opens a popover holding everything the inspector's Build tab held: each frame and
  its state, what changed, the live changes waiting, and the foot with the one action that sends (so nothing goes to the
  agent from two places), with how many frames are ahead of their code or not built yet beside its word.
*/
export function TopBuild() {
  const file = useDesign((s) => s.file);
  const sel = useDesign((s) => s.sel);
  const builds = useBuilds();
  const comparing = useSyncExternalStore(compareOn.sub, compareOn.frame);
  useDesign((s) => s.html);
  if (!file) return null;
  const drawn = file.frames.filter((f) => f.kind === "drawn" && !isGone(f) && !blankHtml(getDesign().html[f.id]));
  const screens = drawn.filter((f) => !notScreen(f, builds[f.id]));
  const built = screens.filter((f) => builds[f.id] && builds[f.id].state !== "none");
  const ahead = screens.filter((f) => builds[f.id]?.state === "design-ahead").length;
  const notBuilt = screens.filter((f) => !builds[f.id] || builds[f.id].state === "none").length;
  const target = built.find((f) => sel.some((x) => x.frame === f.id)) ?? built[0];
  const note = ahead ? `${ahead} ahead` : notBuilt ? `${notBuilt} to build` : "";
  return (
    <>
      {(comparing || target) && (
        <button
          type="button"
          className="lc-btn ld-top-cmp l-focus"
          data-kind="ghost"
          aria-pressed={Boolean(comparing)}
          aria-label={comparing ? "Stop comparing" : "Compare"}
          title={comparing ? "Stop comparing" : `Compare ${target!.name} with the running app`}
          onClick={() => void openCompare(comparing ? undefined : target?.id)}
        >
          <I.eye size={14} />
          {/* Its word gives way in a narrow top row (design-face.css, ld-bar); the label keeps it. */}
          <span className="ld-top-w">{comparing ? "Stop comparing" : "Compare"}</span>
        </button>
      )}
      <Pop
        label="Build: the frames into the project's code"
        width={360}
        align="end"
        triggerClass="lc-btn ld-top-build"
        triggerAttrs={{ "data-kind": "ink", title: "Build: the frames into the project's code" }}
        trigger={
          <>
            Build
            {note && <span className="ld-top-n">{note}</span>}
          </>
        }
      >
        {() => (
          <div className="ld-bpop">
            <div className="ld-bpop-b">
              <BuildTab />
            </div>
            <BuildFoot />
          </div>
        )}
      </Pop>
    </>
  );
}

/**
  The dock's head row when nothing runs and something waits for the code, as the tray says what
  waits to be committed in Liner Code: a live frame's changes held, else a frame ahead of its file.
*/
export function WaitRow({ thread }: { thread: Thread }) {
  const file = useDesign((s) => s.file);
  const waiting = useDesign(pendingCount);
  const builds = useBuilds();
  // Read so a frame drawn into for the first time joins the counts.
  useDesign((s) => s.html);
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const ahead = (file?.frames ?? []).filter((f) => !isGone(f) && builds[f.id]?.state === "design-ahead");
  const shows = Boolean(file) && thread.status !== "running";
  // Quiet beside the inspector foot's ink button for the same action, or beside another row with a button (tray-ink.ts).
  const ink = useTrayInk(!shows ? undefined : waiting ? "send" : ahead.length ? "update" : undefined);
  if (!file || !shows) return null;
  if (waiting) {
    return (
      <div className="lc-trow ld-wait" role="status">
        <I.globe size={16} />
        <span className="lc-trow-t">
          <b>Live</b> from the Browser panel's server
        </span>
        <span className="lc-grow" />
        <span className="ld-q">{plural(waiting, "change")} waiting</span>
        <button type="button" className="lc-btn lc-trow-commit l-focus" data-kind={ink ? "ink" : "ghost"} onClick={() => void sendToCode()}>
          Send to code
        </button>
      </div>
    );
  }
  if (!ahead.length) return null;
  const one = ahead[0];
  const n = linesOf(builds[one.id]).length;
  const who = agentOf(thread.agent, agents, providers).name;
  return (
    <div className="lc-trow ld-wait" role="status">
      <I.forward size={16} />
      <span className="lc-trow-t">{ahead.length === 1 ? `${one.name} is ${n ? plural(n, "change") : "a change"} ahead of the code` : `${plural(ahead.length, "frame")} are ahead of the code`}</span>
      <span className="lc-grow" />
      <button type="button" className="lc-btn lc-trow-commit l-focus" data-kind={ink ? "ink" : "ghost"} title={`Ask ${who} to change only what differs`} onClick={() => void askAgent(updateAsk(ahead.map((f) => ({ f, b: builds[f.id] }))), "Sent: update the code", updateShown(ahead.map((f) => ({ f, b: builds[f.id] }))))}>
        Update code
      </button>
    </div>
  );
}

