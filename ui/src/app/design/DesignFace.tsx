/*
  Liner Design's face of a design, in its tab: its design file on a canvas, and its session (the
  one begun from it, which it may not have yet: the first ask makes it). Layout C of the redraw
  (2026-12-13): two columns, the canvas's and the panel's, each the sheet's full height.

  The canvas's column has a 44px top row of its own: the crumb (the project's tile and name, a slash)
  and the design's name with its menu (Tabs.tsx: the open designs, then the rest under a separator:
  the live frames' server, Show in Finder, Compare, Copy and Export HTML, Build in a project for a
  design on its own, Turn checks on while they are off) at its left, and at its right end the quiet
  Build pill (BuildTab.tsx TopBuild, restyled here) and Play, with the panel button after them only
  while the panel is hidden (shown, the button is at the end of the panel's own tab row). Nothing sits
  in its middle. The kept copies, the checks and the zoom are not in the row: they are the panel's +
  tabs (Versions, Checks) and the canvas's corner chips.

  Under it the canvas, flat: the tools as a short upright rail on its left edge (Rail.tsx), two chips
  in its lower corners (the pages, Layers.tsx PageChip; the zoom: out, the number with its menu, in,
  fit) and the dock centred at its foot. The panel (panel/Panel.tsx: Design, Chat, Pictures, and what
  + opens) runs from the top of the sheet, its tab row level with the canvas's top row. It comes in
  on a pick, or when a tab is asked for (openPanelTab), and stays while nothing is picked when it
  shows a tab other than Design; its button and ⌥⌘I hide it, which keeps it away until it is shown
  again. In a narrow face it lies over the canvas's column, and the corner chips go to the canvas's
  top corners, clear of the dock.

  The keys here are the canvas's: V and H, F for a frame, R and T to add, Esc to go up, Delete,
  ⌘D, ⌘[ and ⌘], ⌘Z and ⇧⌘Z, ⌘0 and ⌘1, ⌘+ and ⌘−, ⌥⌘I for the panel. They're heard first (before the
  app's ⌘1 to ⌘9) and only while nothing that takes typing has the keyboard.
*/
import { Component, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ErrorInfo, type ReactNode } from "react";
import type { Project, Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc } from "../engine";
import { I, N } from "../icons";
import { matches } from "../keymap";
import { tr } from "../lang.ts";
import { Over, PaneButton, PaneNote } from "../Pane";
import { Pop, Row, Sep, SubMenu } from "../ui";
import { bridge } from "../bridge";
import { ProjectChooser } from "../Projects";
import * as os from "../os";
import { patchTab, setFace, tabKey, type DesignTab } from "../face";
import { buildIn, close as closeTabHere, ownPlace, TabTitle } from "./Tabs";
import { editText, frames, hearFrameKeys } from "./bridge";
import { Canvas, fit, parentIn } from "./Canvas";
import { Dock } from "./Dock";
import { DockFloat, DockHosts, useHosts, useShownSize } from "./Chat";
import { DesignPanel } from "./panel/Panel";
import { iconStart } from "./icon-start";
import { useColumn } from "./panel/column";
import { getPanel, setPanelShown, showPanelTab, usePanel, usePanelTab } from "./panel/tabs";
import { TopBuild } from "./BuildTab";
import { compareOn, openCompare } from "./Compare";
import { useBuilds } from "./BuildTab";
import { setChecksOn, useChecksOn } from "./checks";
import { PageChip, reorder } from "./Layers";
import { insert, Rail } from "./Rail";
import { zoomBy } from "./travel";
import { adoptedOriginOf, design, exportFrameHtml, getDesign, isBlank, takeVanished, useDesign } from "./store";
import { useLiveServer } from "./Live";
import { VersionsKeeper } from "./Versions";
import "./design-face.css";
// E: the Lean page over the canvas, and whether it is up.
import { LeanLayer } from "./LeanPage";
import { isLeanOpen } from "./Skills";
import { useReadWhileShown } from "../unread";
import { settingsOver } from "../menu-keys";
import { projectTint } from "../project-tint";

// The face's big parts each read the store for themselves: the face drawn again (a tab shown, its loading) doesn't draw them again with it.
const RailPart = memo(Rail);
const DockPart = memo(Dock);
const PanelPart = memo(DesignPanel);
const LeanPart = memo(LeanLayer);

/**
  A part of the Design face that broke (the canvas, the inspector, the dock) says so in its own
  place, in one plain sentence, with Draw it again; the rest of the face, the sidebar and the Code
  face go on working. As Boundary.tsx does for the panel's surfaces and the timeline's turns.
*/
/** A part of the face as its fault names it; any other says its name itself (the panel's tabs). */
const PARTS: Record<string, string> = { canvas: "canvas", tools: "tools", pages: "pages", panel: "panel", dock: "dock" };
export class FaceBoundary extends Component<{ children: ReactNode; what: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[Liner Design] ${this.props.what} broke`, error, info.componentStack);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="lc-broke ld-broke" role="alert" data-quiet data-what={this.props.what}>
        <b>The {PARTS[this.props.what] ?? this.props.what} hit a fault and stopped; your design file is as it was.</b>
        <span className="lc-quiet">{this.state.error.message || String(this.state.error)}</span>
        <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => {
          // What it showed is read again from the file, without the layer it tripped on.
          const s = getDesign();
          design.select(s.sel.filter((x) => !x.node));
          this.setState({ error: null });
        }}>
          Draw it again
        </button>
      </div>
    );
  }
}

/**
  A design file that can't be read: the engine's sentence, the file named, and no offer to make a
  new one over it. When this session kept a copy of it (a turn's, or one from before a bring-back),
  the newest can be brought back.
*/
function Unreadable({ thread, cwd, broken }: { thread?: Thread; cwd?: string; broken: { file: string; title?: string; why: string } }) {
  const [copies, setCopies] = useState<{ key: string; turn: number; at: number }[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    // A design with no session yet has no kept copies.
    if (!thread) return void setCopies([]);
    // Only a copy that opens: one whose design.json is broken too (the "before" copy a bring-back keeps of this very state) would bring the break back.
    void rpc("canvas.versions", { threadId: thread.id, file: broken.file }).then((v) => live && setCopies(v.filter((x) => !x.unreadable).sort((a, b) => b.at - a.at)), () => live && setCopies([]));
    return () => void (live = false);
  }, [thread?.id, broken.file]);
  const last = copies?.[0];
  // The one empty state every surface has (Pane.tsx), its one action the ink button.
  return (
    <PaneNote
      icon={<I.alert size={20} />}
      title={`The design file “${broken.title ?? broken.file}” can't be read`}
      action={
        last ? (
          <PaneButton ink disabled={busy} onClick={() => {
            if (!cwd || !thread) return;
            setBusy(true);
            void rpc("canvas.restore", { threadId: thread.id, file: broken.file, key: last.key })
              .then(() => design.open(cwd, broken.file))
              .catch((e: Error) => toast.error(e.message))
              .finally(() => setBusy(false));
          }}>
            {last.turn > 0 ? `Bring back the copy from turn ${last.turn}` : "Bring back the copy from before the first turn"}
          </PaneButton>
        ) : undefined
      }
    >
      {tr(broken.why)}
      <span className="ld-mono">.liner/designs/{broken.file}/design.json</span>
      {copies && !last && <span>This session kept no copy of it to bring back. Its files are still in the folder as they are.</span>}
    </PaneNote>
  );
}

const typing = (t: EventTarget | null) => t instanceof Element && Boolean(t.closest("input, textarea, select, [contenteditable], .xterm"));
/** Focus in the chat or the dock (a fold, a trail row, an ask, a question's option): the canvas's plain keys aren't for it. */
const inChat = (t: EventTarget | null) => t instanceof Element && Boolean(t.closest(".ld-dock, .ldc-host"));

async function duplicate() {
  const s = getDesign();
  const nodes = s.sel.filter((x) => x.node);
  if (!nodes.length) return design.copyFrames(s.sel.map((x) => x.frame));
  const made: { frame: string; node: string }[] = [];
  for (const x of nodes) {
    if (!getDesign().tree[x.frame]) await design.refreshTree(x.frame);
    const here = parentIn(getDesign().tree[x.frame], x.node!);
    if (!here?.parent) continue;
    // A drawn frame's layer is copied from its file's own source, never from the page on screen,
    // which may hold what its scripts built into it; a live page (or the mock) has only the page.
    const f = getDesign().file?.frames.find((y) => y.id === x.frame);
    const now = getDesign();
    let read: { html: string } | undefined;
    if (f?.kind === "drawn" && !now.mock && now.cwd && now.file) {
      read = await rpc("canvas.frame.node", { cwd: now.cwd, file: now.file.id, frame: x.frame, id: x.node! }).catch((e: Error) => void toast(`That layer wasn't duplicated: ${e.message}`, { duration: 3500 }));
    } else read = await frames.read(x.frame, x.node!).catch(() => undefined);
    if (!read) continue;
    const id = `x${Math.random().toString(36).slice(2, 8)}`;
    const html = read.html.replace(/\sdata-l="[^"]*"/g, "").replace(/^<(\w+)/, `<$1 data-l="${id}"`);
    await design.apply(x.frame, [{ into: here.parent.id, insert: html, before: here.parent.children[here.i + 1]?.id }]);
    made.push({ frame: x.frame, node: id });
  }
  if (made.length) design.select(made);
}

async function remove() {
  const s = getDesign();
  const nodes = s.sel.filter((x) => x.node);
  const whole = s.sel.filter((x) => !x.node).map((x) => x.frame);
  // Its name is read before it goes, for the toast that says it went.
  const named = s.file?.frames.find((f) => f.id === whole[0])?.name ?? "the frame";
  const byFrame = new Map<string, string[]>();
  for (const x of nodes) byFrame.set(x.frame, [...(byFrame.get(x.frame) ?? []), x.node!]);
  design.select([]);
  for (const [frame, ids] of byFrame) await design.apply(frame, ids.map((id) => ({ id, remove: true as const })));
  if (whole.length) {
    const step = await design.removeFrames(whole);
    // Nothing went (an old turn shown, the engine refused): no toast says it did.
    if (step) toast(whole.length === 1 ? `Deleted ${named}` : `Deleted ${whole.length} frames`, { duration: 5000, action: { label: "Undo", onClick: () => step.undo() } });
  }
}

function up() {
  const s = getDesign();
  if (s.editing?.node) return editText(s.editing.frame, s.editing.node, false);
  const at = s.sel[0];
  if (!at) return;
  if (!at.node) return design.select([]);
  const here = parentIn(s.tree[at.frame], at.node);
  const parent = here?.parent;
  design.select([parent && parent.id !== s.tree[at.frame]?.id ? { frame: at.frame, node: parent.id } : { frame: at.frame }]);
}


/**
  What the top row's ··· held, now under the design's name in its menu (Tabs.tsx TabTitle `more`), after a separator: the
  live frames' server (useLiveServer), Open the conversation in Liner Code once the design has a session (as the old
  chat head's button did: the Code face, on this design's session), Show in Finder, Compare with the running app once a frame is built, Copy and Export
  the frame's HTML, Turn checks on while they are off, and for a design on its own Build in a project, which opens the
  project chooser to the menu's side (as a sidebar row's Snooze until does). `floats` are the live server's own windows,
  drawn outside the menu.
*/
function useMore(tab: DesignTab, project: Project, session: boolean) {
  const live = useLiveServer();
  const checksOn = useChecksOn();
  const builds = useBuilds();
  const comparing = useSyncExternalStore(compareOn.sub, compareOn.frame);
  const [busy, setBusy] = useState(false);
  const own = project.kind === "design";
  // On its own, the design's folder is its project's; in a project, its folder under .liner/designs.
  const folder = own ? project.path : `${project.path.replace(/\/+$/, "")}/.liner/designs/${tab.file}`;
  const go = async (to: { projectId: string } | { path: string }, close: () => void) => {
    setBusy(true);
    try {
      await buildIn(tab, to);
      close();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const rows = (close: () => void) => {
    const s = getDesign();
    const targetFrame = s.sel[0]?.frame ?? s.file?.frames.find((f) => f.page === (s.page ?? s.file?.pages[0]?.id) && f.kind === "drawn")?.id;
    // Compare lays the running app over the picked built frame, or the first built one, as the top row's Compare did.
    const built = (s.file?.frames ?? []).filter((f) => builds[f.id] && builds[f.id].state !== "none");
    const cmp = built.find((f) => s.sel.some((x) => x.frame === f.id)) ?? built[0];
    return (
      <>
        {live.rows && (
          <>
            {live.rows(close)}
            <Sep />
          </>
        )}
        {session && <Row title="Open the conversation in Liner Code" icon={<I.external size={16} />} onPick={() => (close(), design.setFace("code"))} />}
        <Row title={`Show in ${os.fileManager}`} note={own ? ownPlace(project) : undefined} icon={<I.folder size={16} />} onPick={() => (close(), bridge.reveal(folder))} />
        {(comparing || cmp) && <Row title={comparing ? "Stop comparing" : "Compare with the running app"} note={comparing ? undefined : cmp!.name} icon={<I.eye size={16} />} onPick={() => (close(), void openCompare(comparing ? undefined : cmp?.id))} />}
        {targetFrame && (
          <>
            <Row title="Copy frame HTML" icon={<I.code size={16} />} onPick={() => (close(), void exportFrameHtml(targetFrame, "copy"))} />
            <Row title="Export frame HTML…" icon={<I.download size={16} />} onPick={() => (close(), void exportFrameHtml(targetFrame, "download"))} />
          </>
        )}
        {/* Off, the checks say nothing anywhere: this row (and the panel's +) is the way back to them. */}
        {!checksOn && <Row title="Turn checks on" note="Checked on this Mac, with no agent" icon={<I.alert size={16} />} onPick={() => (close(), setChecksOn(true))} />}
        {own && (
          <SubMenu title="Build in a project" icon={<I.link size={16} />} label="Build in a project: it moves into the project, conversation and all" width={420}>
            {() =>
              busy ? (
                <p className="ld-note ld-own-note">Moving the design in</p>
              ) : (
                <ProjectChooser
                  onPick={(p) => void go({ projectId: p.id }, close)}
                  extra={<Row title="Another folder" note="One that isn't a project yet" icon={<I.plus size={16} />} onPick={() => void bridge.pickFolder().then((path) => (path ? go({ path }, close) : undefined))} />}
                />
              )
            }
          </SubMenu>
        )}
      </>
    );
  };
  return { rows, floats: live.floats };
}

/** How many steps the top row can give way by (design-face.css, .ld-bar[data-fold]): the crumb, then the words beside icons. */
const FOLDS = 2;
/** The title keeps at least this much of itself (or all of it, if shorter) before the row gives way another step. */
const TITLE_KEEPS = 160;

/**
  The top row gives way by what it holds, not by a guessed width: it folds one step at a time (design-face.css,
  .ld-bar[data-fold]) until both its ends fit and the title still shows enough of itself, and
  unfolds when there is room again. Measured whenever the row's width or its content changes (a frame built changes the
  Build pill, a rename the title), and only then: from the fold it has, a step further or a step back, never from the top.
*/
function useFold(bar: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    let frame = 0;
    let was = "";
    const title = () => el.querySelector<HTMLElement>(".lc-tt .lc-title");
    const sides = () => [...el.querySelectorAll<HTMLElement>(":scope > .ld-bar-l, :scope > .ld-bar-r")];
    const fits = () => {
      const t = title();
      const cut = t ? t.scrollWidth > t.clientWidth + 0.5 && t.clientWidth < TITLE_KEEPS : false;
      return sides().every((c) => c.scrollWidth <= c.clientWidth + 0.5) && el.scrollWidth <= el.clientWidth + 0.5 && !cut;
    };
    // What the fold depends on: the row's width, and how wide each thing in it would be, the title's whole name too.
    const widths = () => [el.clientWidth, title()?.scrollWidth ?? 0, ...sides().flatMap((c) => [...c.children].map((x) => x.scrollWidth))].join(",");
    const fit = () => {
      cancelAnimationFrame(frame);
      if (widths() === was) return;
      let level = Math.min(FOLDS, Number(el.dataset.fold) || 0);
      if (fits()) {
        // Room again, perhaps: a step back while the row would still fit.
        while (level > 0) {
          el.dataset.fold = String(level - 1);
          if (!fits()) break;
          level--;
        }
      } else while (level < FOLDS && ((el.dataset.fold = String(++level)), !fits()));
      el.dataset.fold = String(level);
      was = widths();
    };
    fit();
    const later = () => (cancelAnimationFrame(frame), (frame = requestAnimationFrame(fit)));
    const ro = new ResizeObserver(later);
    ro.observe(el);
    // Its content changing (the Build pill's count, the title) is heard as a change of what is in it, never of the fold it sets.
    const mo = new MutationObserver(later);
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => (cancelAnimationFrame(frame), ro.disconnect(), mo.disconnect());
  }, []);
}

/**
  While Play is on, a banner where the versions banner speaks (Versions.tsx ScrubBar, the same .ld-scrub): a press now runs
  the screen instead of picking it, so the canvas says so, with Esc as a key cap and Stop beside it (board 6, FACES-12). The
  Say-what-should-change bar and a frame's handles stay away meanwhile (design-face.css [data-ld-play]).
*/
function PlayBar() {
  const play = useDesign((s) => s.tool === "play");
  useEffect(() => {
    const face = document.querySelector(".ld-face");
    face?.toggleAttribute("data-ld-play", play);
    return () => face?.removeAttribute("data-ld-play");
  }, [play]);
  return (
    <Over plain open={play} className="ld-scrub ld-play" role="status" data-ld-ui onPointerDown={(e) => e.stopPropagation()}>
      <I.play size={14} />
      <span className="ld-ell">
        <b>Playing:</b> try the screens as they would run.
      </span>
      <kbd className="ld-kc">esc</kbd>
      <PaneButton onClick={() => design.setTool("select")}>Stop</PaneButton>
    </Over>
  );
}

function TopRow({ sidebar, onSidebar, tab, project, session, inspShown, inspOff, onToggleInsp }: { sidebar: boolean; onSidebar: () => void; tab: DesignTab; project: Project; session: boolean; inspShown: boolean; inspOff: boolean; onToggleInsp: () => void }) {
  const play = useDesign((s) => s.tool === "play");
  const cwd = useDesign((s) => s.cwd);
  const fileId = useDesign((s) => s.file?.id);
  const adopted = adoptedOriginOf(cwd, fileId);
  const more = useMore(tab, project, session);
  const bar = useRef<HTMLElement>(null);
  useFold(bar);
  return (
    // The canvas column's row: the crumb and title at its left, Build and Play at its right end, nothing between.
    <header ref={bar} className="ld-bar" data-drag>
      <div className="ld-bar-l" data-drag>
        {!sidebar && (
          <button type="button" className="lc-sw-b l-focus" aria-label="Show the sidebar" title={`Show the sidebar (${os.mod}\\)`} onClick={onSidebar}>
            <N.sidebar size={16} />
          </button>
        )}
        {/* Where you are, as the Code face's top row says it: the project's tile and its name in grey, then a slash. A design
            on its own has no project round it (its folder is its own), so it has no crumb: the name alone says where you are. */}
        {project.kind !== "design" && (
          <span className="lc-crumb ld-crumb" aria-hidden>
            <span className="lc-crumb-tile" style={{ "--lc-tile": projectTint(project.id) } as CSSProperties}>{tileOf(project.name)}</span>
            <span className="lc-crumb-pj">{project.name}</span>
            <span className="lc-crumb-sl">/</span>
          </span>
        )}
        <TabTitle more={more.rows} />
        {/* Where it came from, as a head's quiet words: a press goes back to that session. */}
        {adopted && (
          <button
            type="button"
            className="ld-from l-focus"
            title={`Adopted from Code session “${adopted.title}”: go back to it`}
            onClick={() => {
              setFace("code");
              window.dispatchEvent(new CustomEvent("lc:open-session", { detail: { id: adopted.threadId } }));
            }}
          >
            <span>From Code</span>
            <I.chevR size={12} />
          </button>
        )}
      </div>
      <div className="ld-bar-r" data-drag>
        <BuildPill />
        {/* The session header's buttons (the Code face's switcher): 28 square, 16px icons. */}
        <button type="button" className="lc-sw-b l-focus" aria-label="Play: try the screens as they would run" title={play ? "Stop playing (Esc)" : "Play: try the screens as they would run"} aria-pressed={play} onClick={() => design.setTool(play ? "select" : "play")}>
          <I.play size={16} />
        </button>
        {/* While the panel is hidden its button is here, at the canvas column's end, to bring it back; shown, it is at the end of the panel's tab row. */}
        {!inspShown && <PanelButton inspShown={inspShown} inspOff={inspOff} onToggle={onToggleInsp} />}
      </div>
      {more.floats}
    </header>
  );
}

/**
  The zoom, as the canvas's lower-right chip (board Main): zoom out, the number (its menu: in, out, fit, actual size), zoom
  in, and fit everything. ⌘− ⌘+ ⌘1 ⌘0 do the same.
*/
function ZoomChip({ cv }: { cv: React.RefObject<HTMLDivElement | null> }) {
  const zoom = useDesign((s) => s.zoom);
  const n = Math.round(zoom * 100);
  return (
    <div className="ld-corner ld-corner-r" data-ld-ui role="group" aria-label="Zoom">
      <button type="button" className="ld-corner-i l-focus" aria-label="Zoom out" title={`Zoom out (${os.keys("mod+-")})`} onClick={() => zoomBy(cv.current, 0.8)}>
        <I.minus size={16} />
      </button>
      <Pop label={`Zoom, ${n}%`} width={220} side="top" align="end" triggerClass="ld-corner-b ld-zoom l-focus" trigger={<span className="ld-num">{n}%</span>} menu>
        {(close) => (
          <>
            <Row title="Zoom in" icon={<I.plus size={16} />} end={os.keys("mod+=")} onPick={() => (close(), zoomBy(cv.current, 1.25))} />
            <Row title="Zoom out" icon={<I.minus size={16} />} end={os.keys("mod+-")} onPick={() => (close(), zoomBy(cv.current, 0.8))} />
            <Sep />
            <Row title="Zoom to fit" icon={<I.fit size={16} />} end={os.keys("mod+1")} onPick={() => (close(), fit(cv.current, "all", true))} />
            <Row title="Actual size" icon={<I.actual size={16} />} end={os.keys("mod+0")} onPick={() => (close(), fit(cv.current, "actual", true))} />
          </>
        )}
      </Pop>
      <button type="button" className="ld-corner-i l-focus" aria-label="Zoom in" title={`Zoom in (${os.keys("mod+=")})`} onClick={() => zoomBy(cv.current, 1.25)}>
        <I.plus size={16} />
      </button>
      <button type="button" className="ld-corner-i l-focus" aria-label="Fit everything" title={`Fit everything (${os.keys("mod+1")})`} onClick={() => fit(cv.current, "all", true)}>
        <I.fit size={16} />
      </button>
    </div>
  );
}

/** A project's tile in the top row: the first letters of its first two words ("liner-code" is LC), as Session.tsx's tileOf. */
function tileOf(name: string) {
  const words = name.replace(/([a-z])([A-Z])/g, "$1 $2").split(/[\s_\-./]+/).filter(Boolean);
  return (words.length > 1 ? [...words[0]][0] + [...words[1]][0] : [...(words[0] ?? "?")].slice(0, 2).join("")).toUpperCase();
}

/**
  The panel's button: pressed while the panel is on screen. On, it comes in whenever something is picked; turned off
  (hidden by this button), it never comes in by itself, and the button says so (data-off), so off reads apart from
  "nothing picked". The panel's tab row draws it too (panel/Panel.tsx), through `ld:panel-toggle`, which the face hears.
*/
export function PanelButton({ inspShown, inspOff, onToggle }: { inspShown: boolean; inspOff: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className="lc-sw-b ld-insp-b l-focus"
      data-off={inspOff || undefined}
      aria-label={inspShown ? "Hide the panel" : inspOff ? "Panel off: show it, and on a pick" : "Show the panel"}
      title={inspShown ? `Hide the panel: it stays away until you show it (${os.keys("mod+alt+i")})` : inspOff ? `Panel off: show it, and on a pick (${os.keys("mod+alt+i")})` : `Show the panel: it comes in on a pick (${os.keys("mod+alt+i")})`}
      aria-pressed={inspShown}
      onClick={onToggle}
    >
      <I.panel size={16} />
    </button>
  );
}

/**
  The Build pill (BuildTab.tsx TopBuild, which opens the panel's Build tab), pressed while the panel is on screen on that tab.
  TopBuild takes no such prop, so its button is told here: [data-open] for the look (design-face.css), aria-pressed for
  the ear. Read from panel/tabs.ts in this file, never from BuildTab's, so no import loop comes back through the panel.
*/
function BuildPill() {
  const { tab, open } = usePanelTab();
  const on = open && tab === "build";
  const wrap = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const b = wrap.current?.querySelector<HTMLElement>(".ld-top-build");
    if (!b) return;
    b.toggleAttribute("data-open", on);
    b.setAttribute("aria-pressed", String(on));
  });
  return (
    <span ref={wrap} className="ld-top-buildw">
      <TopBuild />
    </span>
  );
}

/** Under an empty canvas: what to do first. */
function EmptyHint() {
  const empty = useDesign((s) => Boolean(s.file) && s.scrub === undefined && (s.file!.frames.length === 0 || s.file!.frames.every((f) => isBlank(s, f))));
  return (
    <Over plain open={empty} className="ld-hint" aria-live="polite">
      <b>Nothing here yet.</b> Say what to make, or draw with the tools at the canvas's side.
    </Over>
  );
}

/** The panel's column, which opens as it comes and closes as it goes (panel/column.ts). */
function PanelCol({ children }: { children: ReactNode }) {
  return (
    <div ref={useColumn()} className="ld-insp-col">
      {children}
    </div>
  );
}

export function DesignFace({ tab, project, thread, sidebar, onSidebar }: { tab: DesignTab; project: Project; thread?: Thread; sidebar: boolean; onSidebar: () => void }) {
  const key = tabKey(tab);
  // The design on screen is read, as a session open in Code is: a question it asks stops being news (unread.ts).
  useReadWhileShown(thread?.id, thread?.unread);
  // The design's folder: its session's worktree when it runs in one, else the project's.
  const cwd = thread?.worktree?.path ?? project.path;
  // Only the open file's id and title: a frame dragged on the canvas draws nothing of the face round it.
  const fileId = useDesign((s) => s.file?.id);
  const fileTitle = useDesign((s) => s.file?.title);
  const files = useDesign((s) => s.files);
  // The store holds this tab's file (not still the tab before's): only then is the canvas drawn, so it never fits or draws another tab's.
  const mine = useDesign((s) => s.cwd === cwd && s.file?.id === tab.file);
  const loading = useDesign((s) => s.loading);
  const broken = useDesign((s) => s.broken);
  const error = useDesign((s) => s.error);
  const cv = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const [inspOpen, setInspOpen] = useState(() => {
    try {
      return localStorage.getItem("liner.ld.insp") !== "0";
    } catch {
      return true;
    }
  });
  const keepInsp = (on: boolean) => {
    setInspOpen(on);
    try {
      localStorage.setItem("liner.ld.insp", on ? "1" : "0");
    } catch {
      // storage off
    }
  };
  // The panel is on screen while something is picked, or while a tab was asked for (openPanelTab, the panel button pressed
  // with nothing picked), or while it shows a tab other than Design (the chat stays while nothing is picked); with none of
  // those the canvas has the room. Turned off by its button, it never comes in by itself.
  const picked = useDesign((s) => s.sel.length > 0);
  const tabAt = usePanel().at;
  const [asked, setAsked] = useState(false);
  // An ask lasts until the pick changes: picking something keeps the panel for that, and letting it go sends it away.
  useEffect(() => setAsked(false), [picked]);
  const inspShown = inspOpen && (picked || asked || tabAt !== "design");
  useEffect(() => setPanelShown(inspShown), [inspShown]);
  useEffect(() => () => setPanelShown(false), []);
  const toggleInsp = () => {
    if (inspShown) return keepInsp(false);
    keepInsp(true);
    setAsked(true);
  };
  // The canvas's keys are heard by a listener set once: ⌥⌘I reaches the toggle as it is now, not as it was then.
  const toggleNow = useRef(toggleInsp);
  toggleNow.current = toggleInsp;
  // A tab asked for while the panel is away (or turned off): panel/tabs.ts turns to it, and the panel comes in on it.
  // Asked for in so many words, it comes in even with the panel turned off.
  useEffect(() => {
    const hear = (e: Event) => {
      if (typeof (e as CustomEvent<unknown>).detail !== "string") return;
      keepInsp(true);
      setAsked(true);
    };
    window.addEventListener("ld:insp-tab", hear);
    // The panel's own button (the end of its tab row) hides it as the top row's did.
    const toggle = () => toggleNow.current();
    window.addEventListener("ld:panel-toggle", toggle);
    return () => (window.removeEventListener("ld:insp-tab", hear), window.removeEventListener("ld:panel-toggle", toggle));
  }, []);
  // The chat: open (the panel's Chat tab) or closed, and the hosts its one composer and conversation go in.
  useEffect(() => {
    if (mine && iconStart({ cwd, file: tab.file })) {
      keepInsp(true);
      showPanelTab("icons");
    }
  }, [mine, cwd, tab.file]);
  const row = useRef<HTMLDivElement>(null);
  const { size, minimise } = useShownSize(row, thread?.id);
  const made = useHosts();
  const hosts = useMemo(() => ({ ...made, size, minimise }), [made, size, minimise]);

  // This tab's design file on the canvas, with its own view and steps; the tab before is parked.
  useEffect(() => {
    let live = true;
    setShown(false);
    void design.show(key, cwd, tab.file, thread?.id).finally(() => live && setShown(true));
    return () => void (live = false);
  }, [key, cwd, tab.file, thread?.id]);
  // Its name on the tab, as the file has it.
  useEffect(() => {
    if (fileId && fileTitle !== undefined && fileId === tab.file && getDesign().cwd === cwd && fileTitle !== tab.title) patchTab(key, { title: fileTitle });
  }, [fileTitle, fileId]);
  // A design whose file went away (deleted, moved elsewhere) closes its tab, quietly.
  const gone = shown && !loading && !fileId && !broken && getDesign().cwd === cwd && !files.some((f) => f.id === tab.file);
  useEffect(() => {
    if (!gone) return;
    // Gone from under it (not closed by you): one quiet line says so.
    const was = takeVanished(cwd, tab.file);
    closeTabHere(key);
    if (was) toast(`${was} is gone`, { description: "Its files are no longer in its folder, so its tab closed.", duration: 4000 });
  }, [gone]);
  useEffect(() => {
    if (!error) return;
    toast.error(error);
    design.clearError();
  }, [error]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Settings open over the canvas has its keys: Esc closes it, and Delete or a tool letter never reaches a layer under it.
      if (e.isComposing || typing(e.target) || isLeanOpen() || document.querySelector("dialog[open], .lc-pop-panel") || settingsOver(e.target, document)) return;
      const s = getDesign();
      const done = () => (e.preventDefault(), e.stopPropagation());
      if (getPanel().open && getPanel().at === "icons") {
        if (e.key === "Escape") return done(), showPanelTab("design");
        if (!matches(e, "mod+z") && !matches(e, "mod+shift+z") && !matches(e, "mod+y")) return;
      }
      if (matches(e, "mod+z")) return done(), design.undo();
      if (matches(e, "mod+shift+z") || matches(e, "mod+y")) return done(), design.redo();
      if (matches(e, "mod+0")) return done(), fit(cv.current, "actual", true);
      if (matches(e, "mod+1")) return done(), fit(cv.current, "all", true);
      if (matches(e, "mod+=") || matches(e, "mod+shift+=")) return done(), zoomBy(cv.current, 1.25);
      if (matches(e, "mod+-")) return done(), zoomBy(cv.current, 0.8);
      if (matches(e, "mod+d")) return done(), void duplicate();
      if (matches(e, "mod+[")) return done(), void reorder(-1);
      if (matches(e, "mod+]")) return done(), void reorder(1);
      if (matches(e, "mod+alt+i")) return done(), toggleNow.current();
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Delete, Enter, Esc and the tool letters pressed on a chat control are that control's, never the canvas's.
      if (inChat(e.target)) return;
      if (e.key === "Escape") {
        if (s.tool === "play" || s.tool === "frame") return done(), design.setTool("select");
        if (s.sel.length || s.editing) return done(), up();
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") return s.sel.length ? (done(), void remove()) : undefined;
      // Enter on a row of Layers picks that row (Layers.tsx treeKeys), never edits the text picked before.
      if (e.key === "Enter" && s.node?.kind === "text" && s.sel[0]?.node === s.node.id && !(e.target instanceof Element && e.target.matches('[role="treeitem"]'))) {
        done();
        design.edit({ frame: s.sel[0].frame, node: s.node.id });
        return editText(s.sel[0].frame, s.node.id, true);
      }
      const k = e.key.toLowerCase();
      if (k === "v") return done(), design.setTool("select");
      if (k === "h") return done(), design.setTool("hand");
      if (k === "f") return done(), design.setTool("frame");
      if (k === "r") return done(), void insert("box");
      if (k === "t") return done(), void insert("text");
    };
    // A frame tells the canvas its keys only where it needs to: in Play, or a live frame (bridge.ts).
    hearFrameKeys((frame) => {
      const s = getDesign();
      return s.tool === "play" || s.file?.frames.find((f) => f.id === frame)?.kind === "live";
    });
    // Heard before the app's own keys, so ⌘1 zooms here rather than opening a session.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <div className="ld-face" data-insp={inspShown || undefined}>
      <section className="ld-main" aria-label="Canvas">
        <DockHosts.Provider value={hosts}>
          {/* Two columns the sheet's full height (layout C): the canvas's, with its own top row, and the panel's. */}
          <div className="ld-col">
          <TopRow sidebar={sidebar} onSidebar={onSidebar} tab={tab} project={project} session={Boolean(thread)} inspShown={inspShown} inspOff={!inspOpen} onToggleInsp={toggleInsp} />
          <div className="ld-sheet">
            {/* The chat is the panel's Chat tab (panel/Chat.tsx); the split stays, so the canvas is never drawn anew around it. */}
            <div ref={row} className="ldc-split">
              <div className="ld-cv" inert={inspShown && tabAt === "icons"}>
                {fileId && mine ? (
                  <FaceBoundary what="canvas">
                    <Canvas root={cv} />
                  </FaceBoundary>
                ) : (
                  <div className="ld-empty">
                    {loading || (fileId && !mine) ? (
                      <span className="l-shimmer">Opening the design file</span>
                    ) : broken ? (
                      <Unreadable thread={thread} cwd={cwd} broken={broken} />
                    ) : (
                      <span className="l-shimmer">Opening the design file</span>
                    )}
                  </div>
                )}
                {/* The tools, a short upright rail floating on the canvas's left edge (layout C). */}
                {fileId && mine && (
                  <FaceBoundary what="tools">
                    <RailPart />
                  </FaceBoundary>
                )}
                <EmptyHint />
                <PlayBar />
                {/* The canvas's corner chips: the pages at the lower left, the zoom at the lower right (board Main). */}
                {fileId && mine && (
                  <FaceBoundary what="pages">
                    <div className="ld-corner ld-corner-l" data-ld-ui>
                      <PageChip />
                    </div>
                  </FaceBoundary>
                )}
                {fileId && mine && <ZoomChip cv={cv} />}
                <DockFloat />
              </div>
              {/* The icon board's place, over the canvas (IconSets.tsx puts it there and takes it away, with its fade); empty, it takes no press. */}
              <div id="ld-icons-host" />
            </div>
          </div>
          </div>
          {/* Its own tab row ends in the panel's button (Hide); hidden, the canvas's top row has it. */}
          {inspShown && (
            <PanelCol>
              <FaceBoundary what="panel">
                <PanelPart />
              </FaceBoundary>
            </PanelCol>
          )}
          {/* One composer and one conversation, whatever the size: they go into the hosts the places above hold. */}
          <FaceBoundary what="dock">
            <DockPart thread={thread} project={project} tab={tab} />
          </FaceBoundary>
        </DockHosts.Provider>
      </section>
      <VersionsKeeper />
      <LeanPart thread={thread} project={project} sidebar={sidebar} onSidebar={onSidebar} />
    </div>
  );
}
