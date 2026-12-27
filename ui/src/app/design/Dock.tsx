/*
  The dock: the session's message box, docked at the foot of the canvas (720 wide at most, 560 beside the panel), or at the
  foot of the panel's Chat tab while that shows (Chat.tsx). It is Composer.tsx itself (not a copy), with the canvas's own
  parts: one quiet row at the top of its tray on the canvas (the live line while a turn works, else the last turn in a few
  words, and "Open the chat ›"), an agent's ask docked as Liner Code docks it (Ask.tsx), the selection as chips in the
  input row, and in the tray after the model and the mode the lean as a chip ("Foreshore lean", opening the panel's Lean
  tab), then the design skills and who makes AI pictures (each a chip while it isn't the default, and a row of the + menu),
  and a design turn's mark on what it sends, so the engine tells the agent where the design file is and what is picked.
  What you send with a selection keeps the selection's names as chips (thread.send's `shown`). With one picture layer
  picked, the box is that picture's own (Pictures.tsx PictureAsk).

  The other side of it, "Watch on the canvas" in Liner Code's own composer, is Composer.tsx's,
  with face.ts, so the Code face loads nothing of Liner Design's.
*/
import { Component, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { DesignSelection, Project, ShownChip, Thread } from "@contracts";
import { prefersReducedMotion } from "@liner/lib/spring";
import { toast } from "@liner/components/toast/toast";
import { Composer, type PlusChoice, type RunSettings } from "../Composer";
import { pairOf } from "../Crew";
import { loadItems, rpc, useEngine } from "../engine";
import { fadeOut, pictureOf } from "../glide";
import { I } from "../icons";
import { agentOf } from "../model";
import { MOTION } from "../motion.ts";
import { type DesignTab } from "../face";
import { AskDock, useDockAsk } from "../Ask";
import { makeSession, runFor } from "./session";
import { design, frameOf, getDesign, selectionOf, useDesign, type DesignState } from "./store";
import { ChatBody, ChatMin, DockHosts } from "./Chat";
import "./design-face.css";
import { DockRows, LeanChip, onDockText, SkillRows, SkillsChip, SkillsValue, useSlashRows } from "./Skills";
import { useLean } from "./lean";
import { leanName } from "./chat-words";
import { openPanelTab } from "./panel/tabs";
import { Row, Unfold } from "../ui";
import { PictureAsk, PicturesChip, PicturesPanel, PicturesRow, usePictureLayer, usePicturesNow } from "./Pictures";
import { WaysRow } from "./Ways";
import { D } from "./Rail";

const KIND_ICON: Record<string, (p: { size?: number }) => ReactNode> = { stack: I.list, text: ({ size }) => <span style={{ fontSize: size, lineHeight: 1, fontWeight: 600 }}>T</span>, image: I.camera, box: I.box };

/** A selected frame's or layer's name, as the outline has it (the node read in the inspector first). */
function selName(s: Pick<DesignState, "file" | "node" | "tree">, frame: string, id?: string) {
  if (!id) return frameOf({ file: s.file } as never, frame)?.name ?? frame;
  if (s.node?.id === id) return s.node.name;
  const find = (n: { id: string; name: string; children: unknown[] } | undefined): string | undefined => {
    if (!n) return undefined;
    if (n.id === id) return n.name;
    for (const c of n.children as (typeof n)[]) {
      const f = find(c);
      if (f) return f;
    }
    return undefined;
  };
  return find(s.tree[frame]) ?? id;
}

/** The selection, as chips: each one goes with a press of its ×. */
function Chips() {
  const sel = useDesign((s) => s.sel);
  const file = useDesign((s) => s.file);
  const node = useDesign((s) => s.node);
  const tree = useDesign((s) => s.tree);
  const nameOf = (frame: string, id?: string) => selName({ file, node, tree }, frame, id);
  return (
    // The row opens over the words with the first pick and folds away with the last, so the box never changes its height in one frame.
    <Unfold open={sel.length > 0 && Boolean(file)}>
      <div className="ld-chips">
      {sel.slice(0, 3).map((x) => {
        const Icon = x.node ? (KIND_ICON[node?.id === x.node ? node.kind : "box"] ?? I.box) : I.page;
        return (
          <span key={`${x.frame}:${x.node ?? ""}`} className="ld-chip">
            <Icon size={14} />
            <span className="ld-ell">{nameOf(x.frame, x.node)}</span>
            <button type="button" className="l-focus" aria-label={`Leave ${nameOf(x.frame, x.node)} out`} onClick={() => design.select(sel.filter((y) => y !== x))}>
              <I.close size={12} />
            </button>
          </span>
        );
      })}
      {sel.length > 3 && <span className="ld-chip">+{sel.length - 3}</span>}
      </div>
    </Unfold>
  );
}

/** What you sent with a selection, as you read it: the selection's names as chips, your words as typed. */
function shownFor(text: string): { text: string; chips: ShownChip[] } | undefined {
  const s = getDesign();
  if (!s.sel.length || !s.file) return undefined;
  const chips = s.sel.slice(0, 6).map((x): ShownChip => ({ kind: x.node ? "layer" : "frame", label: selName(s, x.frame, x.node) }));
  return { text, chips };
}

/**
  The dock, for a design on the canvas. A design with no session yet has the same dock: who works
  is picked here, and the first ask makes the session (session.ts), begun from this design.
  DesignFace renders it once per tab: the composer and the conversation go into the hosts it hands down (Chat.tsx
  DockHosts), which the dock on the canvas and the panel's Chat tab hold, so this one keeps the ask, the slash rows and
  the draft wherever it is.
*/
const NO_THREAD = { id: "" } as Thread;
export function Dock({ thread, project, tab }: { thread?: Thread; project: Project; tab: DesignTab }) {
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const hosts = useContext(DockHosts)!;
  const size = hosts.size;
  // The session whose conversation this tab has shown: before that, a closed chat draws none.
  const [shownOnce, setShownOnce] = useState<string>();
  useEffect(() => {
    if (thread && size !== "min") setShownOnce(thread.id);
  }, [thread?.id, size]);
  const cwd = thread?.worktree?.path ?? project.path;
  const slashRows = useSlashRows(cwd);
  // Before there's a session: who it will start with, as Home would start one, until you pick.
  const [first, setFirst] = useState<RunSettings>(() => runFor(project));
  useEffect(() => setFirst(runFor(project)), [project.id]);
  // The chat reads the session's timeline, which the app fetches only for what shows it.
  useEffect(() => {
    if (thread) void loadItems(thread.id).catch(() => {});
  }, [thread?.id]);
  const coder = agentOf(thread?.agent ?? first.agent, agents, providers);
  const lead = thread ? (pairOf(thread, agents, providers)?.lead ?? coder.name) : coder.name;
  // An agent's ask waits at the composer, as in Liner Code: on the canvas and in the Chat tab alike, since the composer is always here.
  const asking = useDockAsk(thread ?? NO_THREAD, lead);
  const settings: RunSettings = thread ? { agent: thread.agent, model: thread.model, effort: thread.effort ?? coder.effort, access: thread.access, ...(thread.sidekick ? { sidekick: thread.sidekick } : {}), ...(thread.tuning ? { tuning: thread.tuning } : {}), ...(thread.sidekickEffort ? { sidekickEffort: thread.sidekickEffort } : {}), ...(thread.effortAlone !== undefined ? { effortAlone: thread.effortAlone } : {}), ...(thread.fast ? { fast: thread.fast } : {}) } : first;
  const busy = thread?.status === "running";
  /*
    The dock's start choices, in the + menu: the design skills loaded for this file (a chip while any is),
    and who makes AI pictures (a chip while this file's choice isn't Settings' first model, asking first).
    The box's own "Skills $" is the tool's skills; these are the design file's, so each keeps its row.
  */
  const pictures = usePicturesNow();
  const lean = useLean();
  const choices: PlusChoice[] = [
    // The lean first, straight after the model and the mode (board Main): always a chip, quiet when there is none.
    { key: "lean", label: "Lean", icon: <I.file size={14} />, value: leanName(lean), body: (done) => <Row title="Open the lean" note="DESIGN.md and the skills it loads, in the panel" icon={<I.forward size={16} />} onPick={() => (done(), openPanelTab("lean"))} />, chip: <LeanChip /> },
    { key: "skills", label: "Design skills", icon: <I.sparkle size={14} />, value: <SkillsValue cwd={cwd} />, body: (done) => <SkillRows cwd={cwd} done={done} />, chip: <SkillsChip cwd={cwd} /> },
    { key: "pictures", label: "AI pictures", icon: <D.picture size={14} />, value: pictures.name, say: pictures.name, body: () => <PicturesPanel threadId={thread?.id} lead={coder.name} />, chip: pictures.own ? <PicturesChip threadId={thread?.id} lead={coder.name} /> : undefined },
  ];
  const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
  const update = (patch: Partial<RunSettings>) => {
    if (!thread) return setFirst((s) => ({ ...s, ...patch }));
    const p: Parameters<typeof rpc<"thread.update">>[1] = { id: thread.id };
    if ("agent" in patch) p.agent = patch.agent;
    if ("sidekick" in patch) p.sidekick = (patch as { sidekick?: string | null }).sidekick ?? null;
    if ("model" in patch) p.model = patch.model ?? null;
    if ("effort" in patch) p.effort = patch.effort;
    if ("access" in patch) p.access = patch.access;
    if ("tuning" in patch) p.tuning = patch.tuning ?? null;
    if ("sidekickEffort" in patch) p.sidekickEffort = patch.sidekickEffort ?? null;
    if ("effortAlone" in patch) p.effortAlone = patch.effortAlone ?? null;
    if ("fast" in patch) p.fast = patch.fast ?? null;
    void rpc("thread.update", p).catch(fail);
  };
  const send = async (m: { text: string; files: { name: string; data: string }[]; mode: "queue" | "steer" }) => {
    const s = getDesign();
    const sel: DesignSelection | null = selectionOf(s);
    const shown = shownFor(m.text);
    // A design turn's mark: which design file, and what is selected (the engine's "## Design" note).
    try {
      const t = thread ?? (await makeSession(tab, first));
      await rpc("thread.send", { id: t.id, text: m.text, files: m.files, mode: m.mode, design: { file: s.file?.id ?? tab.file, ...(sel ? { sel } : {}) }, ...(shown ? { shown } : {}) });
    } catch (e) {
      fail(e);
      throw e;
    }
  };
  // The quiet row at the top of the tray, on the canvas only: in the Chat tab the conversation above the box says it all.
  const chat = thread && size === "min" ? <ChatMin thread={thread} /> : null;
  // The rows on top: the one quiet row, then only what needs an answer or shows live work (an ask, a skill that fits what you
  // typed, pictures being made, ways being drawn). What is ahead of the code is the top row's Build pill and the Build
  // tab's, never a row on the box (board Main allows it one quiet row).
  const top = <>{chat}{asking && <AskDock dock={asking} />}<DockRows cwd={cwd} /><PicturesRow /><WaysRow /></>;
  const composer = (
    <Composer
      variant="session"
      project={project}
      thread={thread}
      draftKey={`design:${tab.projectId}:${tab.file}`}
      settings={settings}
      onSettings={update}
      onSend={send}
      onStop={() => thread && void rpc("thread.stop", { id: thread.id }).catch(fail)}
      busy={busy}
      placeholder={busy ? "Write while it draws: it goes when the turn ends" : "Say what to draw or change"}
      canvas
      chips={<Chips />}
      ask={asking ?? undefined}
      top={top}
      choices={choices}
      onText={onDockText}
      slashRows={slashRows}
    />
  );
  // The conversation is drawn once the chat has shown it in this tab, and stays one while the chat is closed (out of the
  // page then, so nothing draws or reads it), so a note typed into a plan or an open fold survives.
  // One picture layer picked (or a box whose picture is its background): the box is that picture's own (Pictures.tsx), with
  // the same rows on top, so an agent's ask still docks there; else the plain box.
  const picture = Boolean(usePictureLayer());
  return (
    <>
      {createPortal(picture ? <Swaps key="picture" host={hosts.composer}><PictureBox thread={thread} project={project} tab={tab} top={top} fallback={composer} /></Swaps> : <Swaps key="words" host={hosts.composer}>{composer}</Swaps>, hosts.composer)}
      {thread && (size !== "min" || shownOnce === thread.id) && createPortal(<ChatBody key={thread.id} thread={thread} visible={size !== "min"} />, hosts.body)}
    </>
  );
}

/**
  The plain box and a picked picture's box stand in each other's place and aren't one height, so the one that goes fades where
  it stood, its foot on the other's, while the other fades in. The first one is simply there.
*/
function Swaps({ host, children }: { host: HTMLElement; children: ReactNode }) {
  useLayoutEffect(() => {
    const box = () => [...host.children].find((c): c is HTMLElement => c instanceof HTMLElement && !c.hasAttribute("data-picture"));
    if (host.querySelector(":scope > [data-picture]")) box()?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: "ease-out" });
    return () => {
      const el = box();
      if (!el || !host.isConnected || prefersReducedMotion()) return;
      const { el: picture, at } = pictureOf(el);
      Object.assign(picture.style, { position: "absolute", left: "0", bottom: "0", width: `${el.offsetWidth}px`, height: `${el.offsetHeight}px`, margin: "0", zIndex: "1", pointerEvents: "none" });
      host.append(picture);
      at();
      fadeOut(picture, MOTION.menuOut);
    };
  }, []);
  return <>{children}</>;
}

/*
  A picked picture's own box (Pictures.tsx), in a boundary: if it throws, the plain box stands in (`fallback`), so a picked
  picture never leaves the canvas without a message box.
*/
function PictureBox({ fallback, ...p }: { thread?: Thread; project: Project; tab: DesignTab; top?: ReactNode; fallback: ReactNode }) {
  return (
    <PictureFail fallback={fallback}>
      <PictureAsk {...p} />
    </PictureFail>
  );
}
class PictureFail extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
