/*
  Design Home: the Design face's first tab, laid out as Code's Home (Home.tsx). On top of the box,
  where the design lives (on its own, by default; a project; another folder), pressed to change it;
  the composer in the middle, whose + menu holds the start choices (the lean it follows, none being
  fine; the design skills it loads; what it's drawn for; who makes AI pictures), each a chip after
  the + once it differs from its default, and the other ways to start (an empty canvas, the running
  app, the code's components, a brand). Nothing under the box, as on Code's Home. Sending makes
  the design (design.new), opens its tab, makes its session (begun from it) and sends the ask as a
  design turn. Nothing here ever makes or picks the Scratch project.

  The sidebar beside it lists every design, here as beside a design's canvas (Drawer.tsx).
*/
import { useEffect, useMemo, useState, type ComponentType, type CSSProperties } from "react";
import type { DesignFile, DesignSize, Project } from "@contracts";
import { DESIGNS_FOLDER } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { ChoiceChip, Composer, type PlusChoice, type RunSettings } from "../Composer";
import { rpc, useEngine } from "../engine";
import { openTab } from "../face";
import { I } from "../icons";
import { tileLetters } from "../letters";
import { codeProjects } from "../model";
import { projectTint } from "../project-tint";
import { ChipFace } from "../system";
import { ProjectChooser } from "../Projects";
import { MenuFoot, PanelHead, Pop, Row, Sep, ShowSidebar, SubMenu } from "../ui";
import { HomeLive } from "./Live";
import { PicturesPanel, usePicturesNow } from "./Pictures";
import { D } from "./Rail";
import { TabTitle } from "./Tabs";
import { knowProject, newDesign, runFor, sigOf } from "./session";
import "./design-face.css";
// E's skills chips, the row over the box, start with a brand (they fill homeSlots when it loads).
import { OWN_SKILLS, pickedFor } from "./Skills";

/** What other builders add here: E's suggestion row over the box, the design skills' row in the + menu (its rows, its value, its chip after the +), and Start with a brand among the other ways to start. */
export const homeSlots: { above?: ComponentType<{ cwd: string }>; skills?: { Rows: ComponentType<{ cwd: string; done: () => void }>; Value: ComponentType<{ cwd: string }>; Chip: ComponentType<{ cwd: string }> }; or?: ComponentType<{ cwd: string; done: () => void }>; onText?: (text: string) => void; made?: (cwd: string, at: { cwd: string; file: DesignFile }) => Promise<void> } = {};

type Size = "desktop+phone" | DesignSize;
const SIZES: { id: Size; label: string }[] = [
  { id: "desktop+phone", label: "Desktop and phone" },
  { id: "desktop", label: "Desktop" },
  { id: "tablet", label: "Tablet" },
  { id: "phone", label: "Phone" },
];
const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

/**
  A design's name from the ask: the phrase before the first joining word ("for", "with", "that",
  "in", "on", "to", "and") when that leaves at least two words; otherwise its first words, cut at a
  word, at most about 28 characters, with no trailing punctuation or little word. The folder's
  name follows it (design.new makes the slug from the title).
    "A sign-in screen for a small notes app"  → "A sign-in screen"
    "Pricing page with three plans"           → "Pricing page"
    "Brand board"                             → "Brand board"
    "Landing for the launch of Foreshore"     → "Landing for the launch" (one word before "for": its first words)
    "Make the tide times larger on the phone" → "Make the tide times larger"
*/
const JOINS = new Set(["for", "with", "that", "in", "on", "to", "and"]);
export function shortTitle(text: string, max = 28) {
  const line = (text.split("\n").map((l) => l.trim()).find(Boolean) ?? "").replace(/\s+/g, " ");
  const words = line.split(" ").filter(Boolean);
  const join = words.findIndex((w, i) => i > 0 && JOINS.has(w.toLowerCase()));
  const tidy = (t: string) => {
    let prev;
    do (prev = t), (t = t.replace(/[\s.,;:!?…—–-]+$/, "").replace(/\s+(a|an|the|and|or|for|of|to|in|on|with|at|by|from|that)$/i, ""));
    while (t !== prev);
    return t;
  };
  if (join >= 2) {
    const phrase = tidy(words.slice(0, join).join(" "));
    if (phrase.split(" ").length >= 2 && phrase.length <= max) return phrase;
  }
  let out = "";
  for (const w of words) {
    const next = out ? `${out} ${w}` : w;
    if (next.length > max) {
      if (!out) out = next.slice(0, max);
      break;
    }
    out = next;
  }
  return tidy(out) || "Untitled design";
}

/** Where a new design lives: on its own (in Liner Designs), or a project's id. */
const OWN = "";
/** The composer needs a project to read; a design on its own has none yet, so it reads this stand-in (no git, no files). */
const NOWHERE: Project = { id: "", name: "On its own", path: "", git: false, createdAt: 0, kind: "design" };

/**
  Where this design lives: the 28 chip under the headline, as Code Home's project chip (board 6, FACES-44), so it reads as a
  choice and not a heading; the folder icon on its own, a project's tile in a project. A menu in the app's one shape; Another
  folder opens the chooser to its side.
*/
function PlaceChip({ place, onPlace }: { place: string; onPlace: (id: string) => void }) {
  const projects = codeProjects(useEngine((s) => s.projects));
  const here = projects.find((p) => p.id === place);
  const icon = here ? <span className="lc-home-tile" style={{ "--lc-tile": projectTint(here.id) } as CSSProperties} aria-hidden>{tileLetters(here.name)}</span> : <I.folder size={14} />;
  return (
    <Pop label={`Where this design lives: ${here?.name ?? "on its own"}. Change it`} menu width={300} triggerClass="lc-chip ld-place" keep trigger={<ChipFace icon={icon} caret><span className="lc-home-cap">{here?.name ?? "On its own"}</span></ChipFace>}>
      {(close) => (
        <>
          <PanelHead>Where this design lives</PanelHead>
          <Row title="On its own" note={`In ${DESIGNS_FOLDER}. No project needed`} icon={<I.folder size={16} />} on={!here} onPick={() => (close(), onPlace(OWN))} />
          {projects.slice(0, 6).map((p) => (
            <Row key={p.id} title={p.name} note="Beside its code, ready to build" icon={<I.folder size={16} />} on={p.id === place} onPick={() => (close(), onPlace(p.id))} />
          ))}
          <Sep />
          <SubMenu title="Another folder" icon={<I.plus size={16} />} label="Another folder" width={400}>
            {() => <ProjectChooser value={here?.id} onPick={(p) => (close(), onPlace(p.id))} />}
          </SubMenu>
          <MenuFoot>On its own is never a session in No project. You can move it into a project later, when you want code.</MenuFoot>
        </>
      )}
    </Pop>
  );
}

/**
  The other ways to start, in the + menu's place once its "Start another way" row is pressed: an empty
  canvas, and for a design in a project the running app on the canvas (its picker in the menu's place)
  and the code's components as parts (an ask put in the box); then Start with a brand (Skills.tsx).
*/
function StartRows({ project, cwd, empty, seed, done }: { project?: Project; cwd: string; empty: () => void; seed: (text: string) => void; done: () => void }) {
  const [live, setLive] = useState(false);
  const Brand = homeSlots.or;
  if (live && project) return <HomeLive project={project} onOpen={async (file) => (done(), openTab({ projectId: project.id, file }))} onClose={() => setLive(false)} />;
  return (
    <>
      <Row title="An empty canvas" icon={<D.frame size={16} />} onPick={() => (done(), empty())} />
      {project && (
        <>
          <Row title="The running app, live" note="A page of its dev server, on the canvas" icon={<I.globe size={16} />} onPick={() => setLive(true)} />
          <Row title="Components in the code as parts" note="The ask goes in the box, to send with Send" icon={<I.file size={16} />} onPick={() => (done(), seed("Turn the components in the code into parts on the canvas: one frame per component, on the Parts page."))} />
        </>
      )}
      {Brand && cwd && <Brand cwd={cwd} done={done} />}
    </>
  );
}

/** The lean the new design follows: none is fine (the agent uses its own taste); a project's DESIGN.md when it has one. Its name and first colours. */
function useLean(cwd?: string) {
  const [name, setName] = useState<string | null>(null);
  const [sw, setSw] = useState<string[]>([]);
  useEffect(() => {
    setName(null);
    setSw([]);
    if (!cwd) return;
    let live = true;
    void rpc("lean.read", { cwd }).then(
      (l) => live && (setName(l.off === "none" ? null : l.off === "builtin" ? "Liner 2.0" : (l.path?.split("/").pop() ?? "DESIGN.md")), setSw(l.off === "none" ? [] : l.tokens.colours.slice(0, 4).map((c) => c.value))),
      () => live && setName(null),
    );
    return () => void (live = false);
  }, [cwd]);
  return { name, sw };
}
/** What the lean means here, in the + menu's place or under its chip. It's changed in the design's own column beside its canvas, not here. */
const LeanNote = ({ name }: { name: string | null }) => (
  <div className="ld-own-pop">
    <PanelHead>{name ? `The lean: ${name}` : "No lean"}</PanelHead>
    <p className="ld-note ld-own-note">
      {name
        ? "The design follows it: its colours, type and steps, and the rules it never breaks. Change it in the design's column, beside its canvas."
        : "Optional. The agent uses its own taste and any skills you load. Add a DESIGN.md from the design's column when you want rules it keeps to; nothing asks for one."}
    </p>
  </div>
);
/** The lean's swatches, as small as a mark. */
const LeanMark = ({ name, sw }: { name: string | null; sw: string[] }) => (
  <span className="ld-q4" data-small data-none={!name || undefined} aria-hidden>
    {sw.map((c) => <i key={c} style={{ background: c }} />)}
  </span>
);

export function DesignHome({ sidebar, onSidebar, onNewAgent }: { sidebar: boolean; onSidebar: () => void; onNewAgent: () => void }) {
  const all = useEngine((s) => s.projects);
  const providers = useEngine((s) => s.providers);
  const engineSettings = useEngine((s) => s.settings);
  const projects = useMemo(() => codeProjects(all), [all]);
  // On its own by default; a project picked here is kept for the next design.
  // A window without storage (it throws) starts on its own each time, rather than breaking the page.
  const [place, setPlace] = useState<string>(() => {
    try {
      return localStorage.getItem("ld:place") ?? OWN;
    } catch {
      return OWN;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("ld:place", place);
    } catch {
      // kept for this view only
    }
  }, [place]);
  const project = projects.find((p) => p.id === place);
  const initial = useMemo((): RunSettings => runFor(project), [project?.id, project?.agent, engineSettings.start, engineSettings.defaultAccess, engineSettings.pairEffort, providers.length]);
  const [settings, setSettings] = useState<RunSettings>(initial);
  useEffect(() => setSettings(initial), [initial]);
  const [size, setSize] = useState<Size>(SIZES[0].id);
  // The skills listed (and picked) here: a project's, or for a design on its own your own skills only (lean.skills with no folder).
  const skillsCwd = project?.path ?? OWN_SKILLS;

  const make = async (title: string) => {
    const made = await rpc("design.new", { title, size, ...(project ? { projectId: project.id } : {}) });
    knowProject(made.project);
    const fresh = sigOf(made.file);
    if (skillsCwd) await homeSlots.made?.(skillsCwd, { cwd: made.project.path, file: made.file }).catch(() => {});
    return { ...made, fresh };
  };
  const start = async (m: { text: string; files: { name: string; data: string }[] }) => {
    const title = shortTitle(m.text);
    try {
      const { project: p, file } = await make(title);
      // Its session, begun from it, in its own folder (never a worktree: the design file is there).
      const t = await rpc("thread.create", { projectId: p.id, design: { file: file.id }, title: file.title, agent: settings.agent, sidekick: settings.sidekick, ...(settings.sidekick && settings.tuning ? { tuning: settings.tuning } : {}), model: settings.model, effort: settings.effort, access: settings.access, mode: "standard", worktree: false });
      openTab({ projectId: p.id, file: file.id, title: file.title, threadId: t.id });
      await rpc("thread.send", { id: t.id, text: m.text, files: m.files, design: { file: file.id } });
    } catch (e) {
      fail(e);
      throw e;
    }
  };
  const empty = async () => {
    try {
      // On its own with nothing picked here: the same New design as ⌘N, "+" and the sidebar (an untouched one open is reused).
      if (!project && !pickedFor(skillsCwd).length) return void (await newDesign({ size }));
      const { project: p, file, fresh } = await make("Untitled design");
      // Untouched, it goes again when its tab closes (session.ts); a skill picked here already touched it.
      openTab({ projectId: p.id, file: file.id, title: file.title, ...(p.kind === "design" ? { fresh } : {}) });
    } catch (e) {
      fail(e);
    }
  };
  // The running app on the canvas and the code's components as parts are asks to the agent, said in the box.
  const [seed, setSeed] = useState<{ text: string; at: number } | undefined>();
  const Above = homeSlots.above;
  const Skills = homeSlots.skills;
  const lean = useLean(project?.path);
  const pictures = usePicturesNow(true);
  const sizeLabel = SIZES.find((x) => x.id === size)?.label ?? "";
  /*
    The start choices, in the box's + menu with their value at the row's end. What it's drawn for has a
    default (desktop and phone) and shows as a chip only when it's another; the lean (none by default)
    and loaded design skills show as chips while there are some, since they shape what gets drawn. Who
    makes AI pictures can't be picked before there's a design file, so it's a row to read and no chip.
  */
  const choices: PlusChoice[] = [
    { key: "lean", label: "Lean", icon: <LeanMark {...lean} />, value: lean.name ?? "None", say: lean.name ?? "none", body: () => <LeanNote name={lean.name} />, chip: lean.name ? <Pop label={`Lean: ${lean.name}`} width={320} triggerClass="lc-seg-b ld-lean-chip" trigger={<><LeanMark {...lean} /><span className="lc-chip-name">{lean.name}</span><I.chevD size={12} /></>}>{() => <LeanNote name={lean.name} />}</Pop> : undefined },
    ...(Skills && skillsCwd ? [{ key: "skills", label: "Design skills", icon: <I.sparkle size={14} />, value: <Skills.Value cwd={skillsCwd} />, body: (done: () => void) => <Skills.Rows cwd={skillsCwd} done={done} />, chip: <Skills.Chip cwd={skillsCwd} /> }] : []),
    { key: "size", label: "Drawn for", icon: <I.monitor size={14} />, value: sizeLabel, say: sizeLabel, body: (done) => SIZES.map((x) => <Row key={x.id} title={x.label} on={x.id === size} onPick={() => (setSize(x.id), done())} />), chip: size !== SIZES[0].id ? <ChoiceChip icon={<I.monitor size={14} />} label={sizeLabel} clear={{ label: `Back to ${SIZES[0].label.toLowerCase()}`, onClear: () => setSize(SIZES[0].id) }} /> : undefined },
    { key: "pictures", label: "AI pictures", icon: <D.picture size={14} />, value: pictures.name, say: pictures.name, body: () => <PicturesPanel home /> },
    { key: "start", label: "Start another way", icon: <D.frame size={14} />, body: (done) => <StartRows project={project} cwd={skillsCwd} empty={() => void empty()} seed={(text) => setSeed({ text, at: Date.now() })} done={done} /> },
  ];

  return (
    <div className="lc-home ld-home">
      <header className="ld-bar" data-drag>
        {!sidebar && <ShowSidebar onShow={onSidebar} />}
        <TabTitle />
        <span className="lc-grow" data-drag />
      </header>
      {/* Laid out as Code's Home: its headline, where it lives as a chip under it, the box in the middle (board 6, FACES-44). */}
      <div className="lc-home-in ld-home-in" data-mid="">
        <div className="lc-home-head ld-home-head">
          <h1 className="lc-home-h">What should we draw?</h1>
          <div className="lc-home-top">
            <PlaceChip place={project ? place : OWN} onPlace={setPlace} />
            <span className="lc-grow" />
          </div>
          {Above && skillsCwd && <Above cwd={skillsCwd} />}
        </div>
        <div className="lc-home-compose">
          <Composer
            variant="home"
            draftKey="design-home"
            project={project ?? NOWHERE}
            settings={settings}
            onSettings={(p) => setSettings((s) => ({ ...s, ...p }))}
            onSend={start}
            onText={homeSlots.onText}
            onNewAgent={onNewAgent}
            placeholder="A screen, a page, a brand: say what to design"
            autoFocus
            seed={seed}
            choices={choices}
          />
        </div>
        {/* An empty design starts here, quietly, under the box (board 6, FACES-20): New design in the sidebar opens this page and makes nothing. */}
        <div className="ld-home-foot">
          <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={() => void empty()}>
            Start an empty design
          </button>
        </div>
      </div>
    </div>
  );
}
