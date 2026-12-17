/*
  The Library: the Design face's first page since the redraw of 2026-12-13 (boards Library and LibraryAll, the owner's
  "make it smaller your design so the chat box can be put in in middle but slightly top. and scrollable to bottom which
  reveal a full page all design"). It took Design Home's place and keeps all it could do. One scroller: the heading "What
  should we draw?" and the box a little above the middle of the first screen (680 wide), the ways to start under it as
  tiles, then every design, "Your designs" (Library.tsx), whose heading row holds at the top once scrolled to. The top row
  says only "Library" (and Show the sidebar while it is hidden).

  The box is Code's (Composer.tsx). In its tray, after who works and how, where the design lives as a chip (on its own, by
  default; a project; another folder), then the lean and the loaded design skills while there are some, and what it is
  drawn for when it isn't desktop and phone; the + menu holds those choices and who makes AI pictures. The tiles under the
  box start it other ways: From a screenshot (a picture put in the box with an ask to redraw it), From the running app (its
  dev server's page on a canvas; it needs a project, picked there), From a brand or a site (an ask put in the box, Skills.tsx
  BrandStart for a brand), Pictures only (an ask put in the box) and Empty canvas. Sending makes the design (design.new),
  opens its tab, makes its session (begun from it) and sends the ask as a design turn. Nothing here ever makes or picks the
  Scratch project.

  New design (the sidebar's, ⌘N) opens it at its top with the box focused; Library and All N designs open it scrolled to
  Your designs (library-nav.ts). Styles: library.css (class prefix ld-lib-).
*/
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties } from "react";
import type { DesignFile, DesignSize, Project } from "@contracts";
import { DESIGNS_FOLDER, ideaCount } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { ChoiceChip, Composer, type PlusChoice, type RunSettings } from "../Composer";
import { rpc, useEngine } from "../engine";
import { openTab } from "../face";
import { I } from "../icons";
import { tileLetters } from "../letters";
import { agentOf, allModels, codeProjects } from "../model";
import { IdeaArt, IdeaPrompt } from "./Ideas";
import { startIcons } from "./icon-start";
import { projectTint } from "../project-tint";
import { ProjectChooser } from "../Projects";
import { MenuFoot, PanelHead, Pop, Row, Sep, ShowSidebar, SubMenu } from "../ui";
import { HomeLive } from "./Live";
import { PicturesPanel, usePicturesNow } from "./Pictures";
import { D } from "./Rail";
import { YourDesigns } from "./Library";
import { useDesignCount, useLibraryAsk, type LibraryAt } from "./library-nav";
import { knowProject, newDesign, runFor, sigOf } from "./session";
import "./design-face.css";
import "./library.css";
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

/** Where it can live: on its own, a recent project, another folder; the same rows under the tray's chip and in the + menu. */
function PlaceRows({ place, onPlace }: { place: string; onPlace: (id: string) => void }) {
  const projects = codeProjects(useEngine((s) => s.projects));
  const here = projects.find((p) => p.id === place);
  return (
    <>
      <PanelHead>Where this design lives</PanelHead>
      <Row title="On its own" note={`In ${DESIGNS_FOLDER}. No project needed`} icon={<I.folder size={16} />} on={!here} onPick={() => onPlace(OWN)} />
      {projects.slice(0, 6).map((p) => (
        <Row key={p.id} title={p.name} note="Beside its code, ready to build" icon={<I.folder size={16} />} on={p.id === place} onPick={() => onPlace(p.id)} />
      ))}
      <Sep />
      <SubMenu title="Another folder" icon={<I.plus size={16} />} label="Another folder" width={400}>
        {() => <ProjectChooser value={here?.id} onPick={(p) => onPlace(p.id)} />}
      </SubMenu>
      <MenuFoot>On its own is never a session in No project. You can move it into a project later, when you want code.</MenuFoot>
    </>
  );
}

/**
  Where this design lives: a chip in the box's tray after who works and how (board Library), the folder icon on its own, a
  project's tile in a project. A menu in the app's one shape; Another folder opens the chooser to its side.
*/
function PlaceChip({ place, onPlace }: { place: string; onPlace: (id: string) => void }) {
  const projects = codeProjects(useEngine((s) => s.projects));
  const here = projects.find((p) => p.id === place);
  const icon = here ? <span className="lc-home-tile" style={{ "--lc-tile": projectTint(here.id) } as CSSProperties} aria-hidden>{tileLetters(here.name)}</span> : <I.folder size={14} />;
  return (
    <Pop label={`Where this design lives: ${here?.name ?? "on its own"}. Change it`} menu width={300} triggerClass="lc-seg-b ld-place" keep trigger={<>{icon}<span className="lc-chip-name">{here?.name ?? "On its own"}</span></>}>
      {(close) => <PlaceRows place={place} onPlace={(id) => (close(), onPlace(id))} />}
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

/** A file picked or dropped, as the box takes it: put in through its own drop, so it is checked and shown as any file you drop there. */
function dropInto(root: HTMLElement | null, files: FileList | null) {
  const field = root?.querySelector("textarea");
  if (!field || !files?.length) return;
  const dt = new DataTransfer();
  for (const f of Array.from(files)) dt.items.add(f);
  field.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
  field.focus();
}

/**
  The ways to start under the box, centred (board Library). Each starts what Design Home's + menu started: a screenshot put
  in the box with an ask to redraw it; the running app on a canvas (a project picked first when the design has none); a
  brand (Skills.tsx BrandStart) or a site, as an ask in the box; pictures only, as an ask in the box; an empty canvas.
*/
function Starts({ project, cwd, onPlace, empty, seed, attach, icons, onIcons }: { project?: Project; cwd: string; onPlace: (id: string) => void; empty: () => void; seed: (text: string) => void; attach: (files: FileList | null) => void; icons: boolean; onIcons: (active: boolean) => void }) {
  const projects = codeProjects(useEngine((s) => s.projects));
  const file = useRef<HTMLInputElement>(null);
  const Brand = homeSlots.or;
  return (
    <div className="ld-lib-starts" role="group" aria-label="Start from an idea">
      <div className="ld-idea-title">Start from an idea</div>
      <button type="button" className="ld-lib-start l-focus" title="From a screenshot" onClick={() => file.current?.click()}>
        <IdeaArt kind="capture" />
        Screenshot
      </button>
      <button type="button" className="ld-lib-start l-focus" aria-label="Icon set" aria-pressed={icons} onClick={() => onIcons(!icons)}>
        <IdeaArt kind="set" />
        Icon set
        <span className="ld-idea-new">New</span>
      </button>
      <input ref={file} type="file" accept="image/*" hidden onChange={(ev) => (seed("Redraw this screenshot as frames on the canvas, as close to it as you can, then say what you could not match."), attach(ev.target.files), (ev.target.value = ""))} />
      <Pop label="From the running app: a page of its dev server on the canvas" width={320} triggerClass="ld-lib-start l-focus" trigger={<><IdeaArt kind="app" />Running app</>}>
        {(close) =>
          project ? (
            <HomeLive project={project} onOpen={async (f) => (close(), openTab({ projectId: project.id, file: f }))} onClose={close} />
          ) : (
            <div className="ld-own-pop">
              <PanelHead>Which project's app</PanelHead>
              {projects.slice(0, 6).map((p) => (
                <Row key={p.id} title={p.name} note="The design lives beside its code" icon={<I.folder size={16} />} onPick={() => onPlace(p.id)} />
              ))}
              {!projects.length && <MenuFoot>The running app is a project's. Add one in Liner Code first.</MenuFoot>}
            </div>
          )
        }
      </Pop>
      <Pop label="From a brand or a site" menu width={300} triggerClass="ld-lib-start l-focus" trigger={<><IdeaArt kind="brand" />Brand or site</>}>
        {(close) => (
          <>
            {Brand && cwd && <Brand cwd={cwd} done={() => { close(); onIcons(false); }} />}
            <Row title="From a site" note="The ask goes in the box: add its address, then Send" icon={<I.globe size={16} />} onPick={() => (close(), seed("Start this design from a site: read the page at the address below, take its colours, type and voice, make a frame named “Brand / Board” (1280 × 800) from them, then write the DESIGN.md.\n\nThe site: "))} />
          </>
        )}
      </Pop>
      <button type="button" className="ld-lib-start l-focus" onClick={() => seed("Pictures only, no screens: make four AI pictures of ")}>
        <IdeaArt kind="picture" />
        Pictures only
      </button>
      <button type="button" className="ld-lib-start l-focus" onClick={empty}>
        <I.plus size={14} />
        Empty canvas
      </button>
    </div>
  );
}

export function DesignHome({ sidebar, onSidebar, onNewAgent }: { sidebar: boolean; onSidebar: () => void; onNewAgent: () => void }) {
  const all = useEngine((s) => s.projects);
  const providers = useEngine((s) => s.providers);
  const agents = useEngine((s) => s.agents);
  const [icons, setIcons] = useState(false);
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
      if (icons) {
        if (m.files.length) throw new Error("Describe the icons in words. Remove attached files or turn off Icon set.");
        ideaCount(m.text);
        const model = settings.model || agentOf(settings.agent, agents, providers).model;
        if (!allModels(providers.filter((p) => p.id !== "demo" && p.signedIn !== false)).some((m) => m.ref === model)) throw new Error("Choose a signed-in model for your icon set.");
        const topic = m.text.split(",")[0];
        const { project: p, file } = await make((/\bicons?\b/i.test(topic) ? shortTitle(topic) : title) || "Icon set");
        startIcons({ cwd: p.path, file: file.id, text: m.text, model, title: file.title });
        openTab({ projectId: p.id, file: file.id, title: file.title });
        return;
      }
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
    // Where it lives, always shown in the tray: it decides whether the design can be built, so it is never hidden in the menu.
    { key: "place", label: "Where it lives", icon: <I.folder size={14} />, value: project?.name ?? "On its own", body: (done) => <PlaceRows place={project ? place : OWN} onPlace={(id) => (setPlace(id), done())} />, chip: <PlaceChip place={project ? place : OWN} onPlace={setPlace} /> },
    { key: "lean", label: "Lean", icon: <LeanMark {...lean} />, value: lean.name ?? "None", say: lean.name ?? "none", body: () => <LeanNote name={lean.name} />, chip: lean.name ? <Pop label={`Lean: ${lean.name}`} width={320} triggerClass="lc-seg-b ld-lean-chip" trigger={<><LeanMark {...lean} /><span className="lc-chip-name">{lean.name}</span></>}>{() => <LeanNote name={lean.name} />}</Pop> : undefined },
    ...(Skills && skillsCwd ? [{ key: "skills", label: "Design skills", icon: <I.sparkle size={14} />, value: <Skills.Value cwd={skillsCwd} />, body: (done: () => void) => <Skills.Rows cwd={skillsCwd} done={done} />, chip: <Skills.Chip cwd={skillsCwd} /> }] : []),
    { key: "size", label: "Drawn for", icon: <I.monitor size={14} />, value: sizeLabel, say: sizeLabel, body: (done) => SIZES.map((x) => <Row key={x.id} title={x.label} on={x.id === size} onPick={() => (setSize(x.id), done())} />), chip: size !== SIZES[0].id ? <ChoiceChip icon={<I.monitor size={14} />} label={sizeLabel} clear={{ label: `Back to ${SIZES[0].label.toLowerCase()}`, onClear: () => setSize(SIZES[0].id) }} /> : undefined },
    { key: "pictures", label: "AI pictures", icon: <D.picture size={14} />, value: pictures.name, say: pictures.name, body: () => <PicturesPanel home /> },
    { key: "start", label: "Start another way", icon: <D.frame size={14} />, body: (done) => <StartRows project={project} cwd={skillsCwd} empty={() => void empty()} seed={(text) => setSeed({ text, at: Date.now() })} done={done} /> },
  ];

  // Where the page opens: at its top with the box focused (New design), or at Your designs (Library, All N designs). An ask
  // made just before the page came (from another page) counts as made here.
  const ask = useLibraryAsk();
  const count = useDesignCount();
  const page = useRef<HTMLDivElement>(null);
  const toggleIcons = (active: boolean) => {
    setIcons(active);
    page.current?.querySelector<HTMLTextAreaElement>(".ld-lib-ask textarea")?.focus({ preventScroll: true });
  };
  const head = useRef<HTMLElement>(null);
  const [want, setWant] = useState<LibraryAt | null>(() => (ask && Date.now() - ask.at < 2000 ? ask.to : null));
  const seen = useRef(ask?.at);
  useEffect(() => {
    if (!ask || ask.at === seen.current) return;
    seen.current = ask.at;
    setWant(ask.to);
  }, [ask?.at]);
  useLayoutEffect(() => {
    const el = page.current;
    if (!el || !want) return;
    if (want === "top") {
      el.scrollTop = 0;
      el.querySelector<HTMLTextAreaElement>(".ld-lib-ask textarea")?.focus({ preventScroll: true });
      return setWant(null);
    }
    // Your designs comes once design.all is read: until then the ask waits.
    if (head.current) {
      el.scrollTop = head.current.offsetTop;
      setWant(null);
    }
  }, [want, count]);

  return (
    <div className="ld-lib">
      <header className="ld-bar" data-drag>
        {!sidebar && <ShowSidebar onShow={onSidebar} />}
        <span className="ld-lib-crumb">Library</span>
        <span className="lc-grow" data-drag />
      </header>
      <div ref={page} className="ld-lib-page">
        {/* The box a little above the middle of the first screen, its heading over it and the ways to start under it. */}
        <div className="ld-lib-ask">
          <h1 className="ld-lib-h1">What should we draw?</h1>
          <Composer
            // A skill that fits what you typed: a head row inside the box's card, over the field.
            top={!icons && Above && skillsCwd ? <Above cwd={skillsCwd} /> : undefined}
            variant="home"
            draftKey="design-home"
            project={project ?? NOWHERE}
            settings={settings}
            onSettings={(p) => setSettings((s) => ({ ...s, ...p }))}
            onSend={start}
            onText={homeSlots.onText}
            onNewAgent={onNewAgent}
            placeholder={icons ? "Describe up to 12 icons" : "What do you want to create?"}
            chips={<IdeaPrompt icons={icons} clear={() => toggleIcons(false)} />}
            checkOff={icons}
            autoFocus
            seed={seed}
            choices={icons ? choices.slice(0, 1) : choices}
          />
          <Starts project={project} cwd={skillsCwd} onPlace={setPlace} icons={icons} onIcons={toggleIcons} empty={() => void empty()} seed={(text) => { setIcons(false); setSeed({ text, at: Date.now() }); }} attach={(files) => dropInto(page.current?.querySelector(".ld-lib-ask") ?? null, files)} />
          {count === 0 && <p className="ld-lib-first">Your designs will be here, each with a picture of its first frames.</p>}
        </div>
        <YourDesigns root={page} head={head} />
      </div>
    </div>
  );
}
