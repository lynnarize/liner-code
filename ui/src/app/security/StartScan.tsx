/*
  Liner Security: Start a scan (board C, plain words). The project is the page's title and its menu ("Scan Sample project ⌄"),
  with one line under it: a scan only reads. Then two questions. What should it look at: three boxes side by side (what this
  branch changed, the whole project, quick checks only), each with its cost at the foot. Who scans it: your own tool as one
  row with its mark, its model and whose plan it is on, changed through the app's own model panel; a Specialist scan is a
  second row only when a tool you are signed in to lists a security model (or you added an endpoint for one), and otherwise
  one quiet line says none does, with Look again and Add an API endpoint. Everything else (the double-check by another
  maker's model, Stop after, effort, Look at first, What to protect) is folded under More options, shut until you open it.
  Quick checks only hides who scans it and More options: no AI reads anything. A bar at the foot says in one sentence what
  will happen with the choices made, and Start the scan opens the scan's session; quick checks alone run here and land on
  Problems.

  Everything it offers comes from the engine (security.scan.options): the cost lines, the models found, the defaults.
  With ?ls-mock (or ?ls-mock=c2) in the dev URL it shows the mockup's data over them (scan-mock.ts).
*/
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import type { ProviderInfo, ScanDepth, ScanOptions, ScanReader, SpecialistSource } from "@contracts";
import { familyOf, makerOf, reviewerOf, sealable, splitModel } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge, isNative } from "../bridge";
import { rpc, useEngine } from "../engine";
import { I, ModelMark } from "../icons";
import { EffortPick, ModelPicker, ModelPop } from "../Models";
import { pickCloses, pickSends } from "../picker";
import { agentOf, effortIn, effortsFor, levelName, markOf, modelLabel, plural, toolMarkOf } from "../model";
import { PaneNote } from "../Pane";
import { useGlide, type GlideOptions } from "../glide";
import { LookAgain, Pop, Row, Sep, Unfold } from "../ui";
import { sharedNames } from "../path-hint";
import { ProjectRowMark } from "../ProjectMark";
import { OnOff, PageTop, toolName } from "./parts";
import { mockChoices, mockMode } from "./scan-mock";
import { addSecurityFolder, goSecurity, getSecurityScope, useSecurity, useSecurityProjects } from "./store";
import { locale, tr } from "../lang.ts";
import { andList } from "../list-words";
import "./scan.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
/** Stops after: the choices, in minutes; 0 is no limit. */
const STOPS = [5, 10, 15, 30, 60];
/** Effort levels a scan can't run: Ultracode brings workflows, which a scan denies (claude.ts SCAN_DENIED). */
const SCAN_LEAVES = ["ultracode"];
/** "12 Nov". */
const dayOf = (at: number) => new Date(at).toLocaleDateString(locale("en-GB"), { day: "numeric", month: "short" });
/** The boxes in the board's order: the everyday one first, the free one last. */
const ORDER: ScanDepth[] = ["branch", "project", "checks"];

/**
  Whose plan a scan costs, in the words the who row and the sentence use: "on your Claude plan", "billed to your API key",
  "nothing to pay: it's the Demo". `lead` is how it joins the cost before it (" on…" after "About 3 min", ", billed…").
*/
function planOf(tool: ProviderInfo | undefined, billing: string | undefined): { words: string; lead: string } {
  if (!tool) return { words: "on your plan", lead: " " };
  if (tool.id === "demo") return { words: "nothing to pay: it's the Demo", lead: ", " };
  if (tool.endpoint) return { words: "billed by its API", lead: ", " };
  const f = familyOf(tool.id);
  if (f === "claude") return billing === "key" ? { words: "billed to your API key", lead: ", " } : { words: "on your Claude plan", lead: " " };
  if (f === "codex") return { words: "on your ChatGPT plan", lead: " " };
  return { words: `on your ${toolName(tool.label)} account`, lead: " " };
}

export function StartScan({ sidebar, onSidebar, projectId }: { sidebar: boolean; onSidebar: () => void; /** The project it starts in (Projects' Scan); the scope's, else the first, when unset. */ projectId?: string }) {
  // Never the Demo's Sample project unless the Demo is shown (store.ts useSecurityProjects).
  const { list: projects, hidden } = useSecurityProjects();
  const providers = useEngine((s) => s.providers);
  const agents = useEngine((s) => s.agents);
  const settings = useEngine((s) => s.settings);
  const [picked, setPicked] = useState<string | undefined>(projectId);
  useEffect(() => setPicked(projectId), [projectId]);
  const project = projects.find((p) => p.id === (picked ?? getSecurityScope().projectId)) ?? projects[0];
  // Dev only, and written so a build drops scan-mock.ts: each use of it sits behind import.meta.env.DEV itself, which a build makes false.
  const mock = import.meta.env.DEV ? mockMode() : null;
  const asked = useSecurity("security.scan.options", { projectId: project?.id ?? "" }, ["model", "checks", "scans"]);
  const choices = asked.data && project && asked.data.projectId === project.id ? (import.meta.env.DEV && (mock === "c" || mock === "c2") ? mockChoices(asked.data, mock) : asked.data) : null;

  const [depth, setDepth] = useState<ScanDepth>("branch");
  // Quick checks need no reader, so Who scans it and More options leave the page: the button under them glides up into their place, or down for them.
  const col = useRef<HTMLDivElement>(null);
  const parts = (still = false): GlideOptions => ({ pick: ":scope > *", key: (el) => el.getAttribute("aria-labelledby") ?? (el.className || (el.previousElementSibling ? "go" : "head")), scroller: col.current?.parentElement, still, came: { wait: 120 } });
  const glide = useGlide(() => col.current, () => parts(), [depth === "checks"]);
  /** Read afresh first: More options may have opened, or the window changed, since. */
  const pickDepth = (d: ScanDepth) => (glide.pass(col.current, parts(true)), setDepth(d));
  const [who, setWho] = useState<"own" | "specialist">("own");
  const [agent, setAgent] = useState<string>("");
  const [source, setSource] = useState<string | undefined>();
  const [lookOn, setLookOn] = useState(true);
  const [lookBy, setLookBy] = useState<string | undefined>();
  const [stops, setStops] = useState(10);
  // The reader's effort: "" is its tool's own default.
  const [effort, setEffort] = useState("");
  const [first, setFirst] = useState("");
  // More options: shut until you open it, so the page asks two questions and nothing else.
  const [more, setMore] = useState(false);
  // Whether the scan may write What to protect (SECURITY.md) when the project has none: it asks before it does.
  const [mayWrite, setMayWrite] = useState(true);
  const [looking, setLooking] = useState(false);
  const [lookedAt, setLookedAt] = useState<number | null>(null);
  // Sign in was pressed: the tool's own login runs in Terminal, and Start a scan looks again when you come back to the window.
  const [signingIn, setSigningIn] = useState(false);
  const again = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    if (!signingIn) return;
    // Coming back from Terminal: look again, as often as you come back, till the tool says it's signed in.
    const back = () => void again.current();
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, [signingIn]);
  // Signed in now (nothing signed out is left): Sign in has done its part.
  const outCount = choices?.signedOut?.length ?? 0;
  useEffect(() => {
    if (!outCount) setSigningIn(false);
  }, [outCount]);
  const [starting, setStarting] = useState(false);
  // Set as start() begins and cleared when it ends, so a second press (Enter held, or pressed again in Look at first) can't
  // slip past before React draws the button as Starting.
  const going = useRef(false);
  // What the engine offers as the start, once per project.
  const [readFor, setReadFor] = useState<string | null>(null);
  useEffect(() => {
    if (!choices || readFor === choices.projectId) return;
    setReadFor(choices.projectId);
    const d = choices.defaults;
    setDepth(choices.branch?.files || d.depth !== "branch" ? d.depth : "project");
    if (d.reader.kind === "own") setAgent(d.reader.agent);
    setWho("own");
    setSource(undefined);
    setStops(d.stopsAfter ?? 0);
    setFirst(d.lookFirst ?? "");
    setMayWrite(d.threatModel?.write ?? true);
    if (d.secondLook) setLookBy(d.secondLook);
  }, [choices, readFor]);

  const specialist = choices?.specialist ?? [];
  const src = specialist.find((s) => s.id === source) ?? specialist[0];
  const special = who === "specialist" && Boolean(src);
  // A double-check by another maker than whoever reads it: the Reviewer's choice, unless you pick one.
  const readerRef = special ? src.ref.replace(/^@/, "") : agent.startsWith("@") ? agent.slice(1) : agent ? agentOf(agent, agents, providers).model : "";
  const autoLook = useMemo(() => reviewerOf(readerRef ? [readerRef] : [], providers.filter((p) => p.id !== "demo" || settings.showDemo)), [readerRef, providers, settings.showDemo]);
  const look = lookBy ?? autoLook ?? undefined;
  // The reader's levels as its tool lists them; a level picked for another model isn't sent to this one.
  const efforts = readerRef ? effortsFor(readerRef, providers) : { list: [], fallback: undefined };
  const levels = efforts.list.filter((e) => !SCAN_LEAVES.includes(e.id));
  const level = effort && levels.some((e) => e.id === effort) ? effort : "";
  const levelRow = levels.find((e) => e.id === effortIn(levels, level, efforts.fallback));

  const addFolder = async () => {
    const id = await addSecurityFolder(hidden);
    if (id) setPicked(id);
  };

  if (!project)
    return (
      <div className="ls-page">
        <PageTop title="Start a scan" sidebar={sidebar} onSidebar={onSidebar} />
        <div className="ls-scroll">
          <PaneNote
            icon={<I.folder size={16} />}
            title="No project yet"
            action={
              <button type="button" className="lc-btn" data-kind="accent" data-size="sm" onClick={() => void addFolder()}>
                Add a project
              </button>
            }
          >
            Add a folder you work on, then scan it.
          </PaneNote>
        </div>
      </div>
    );

  // A model ("@claude:claude-opus-5-5") or one of your agents ("demo", a profile): its tool and model either way.
  const ownRef = agent.startsWith("@") ? agent.slice(1) : agent ? agentOf(agent, agents, providers).model : "";
  const ownProvider = ownRef ? splitModel(ownRef).provider : "";
  const ownTool = providers.find((p) => p.id === ownProvider);
  // "Claude Code · Opus 5.5"; the tool alone where the model would only say its name again (the Demo).
  const ownModel = ownRef && !ownRef.endsWith(":default") ? modelLabel(ownRef, providers) : "";
  // Every tool by the name Security gives it (parts.tsx toolName): "Codex", never "Codex CLI".
  const ownLabel = ownTool ? toolName(ownTool.label) : "";
  const ownName = ownTool ? `${ownLabel}${ownModel && ownModel !== ownTool.label && ownModel !== ownLabel ? ` · ${ownModel}` : ""}` : ownRef ? modelLabel(ownRef, providers) : "Pick a tool";
  const ownPlan = planOf(ownTool, settings.claudeBilling);
  // A security model listed by a CLI is on that tool's plan; one through an endpoint is billed by its API.
  const srcTool = src ? providers.find((p) => p.id === src.provider) : undefined;
  const srcPlan = src?.kind === "endpoint" ? { words: "billed by its API", lead: ", " } : planOf(srcTool, settings.claudeBilling);
  const plan = special ? srcPlan : ownPlan;
  // Who reads it, by name, for the sentence: "Claude Code", "Claude Mythos".
  const reader = special ? src.label : ownLabel || "Your tool";
  // A CLI signed out lists no security model (Claude Code shows Mythos only to an account signed in): the quiet line says so,
  // and offers that tool's own sign-in (ProviderInfo.login, as Setup's Sign in does).
  const signedOut = choices?.signedOut ?? [];
  const loginOf = signedOut.map((name) => providers.find((p) => p.label === name && p.signedIn === false && p.login)).find(Boolean);
  const tm = choices?.threatModel;
  const lookTool = look ? providers.find((p) => p.id === splitModel(look).provider) : undefined;
  const lookName = look ? (lookTool ? toolName(lookTool.label) : modelLabel(look, providers)) : undefined;
  // "another maker, so they don't share blind spots" is only true when it is: the same tool, or one maker's models, aren't.
  const sameMaker = Boolean(look && readerRef && (splitModel(look).provider === splitModel(readerRef).provider || (makerOf(readerRef) !== "other" && makerOf(readerRef) === makerOf(look))));
  const checking = depth !== "checks" && lookOn && Boolean(look);

  const lookAgain = async () => {
    setLooking(true);
    try {
      await rpc("security.specialist.look", {});
      asked.reload();
      setLookedAt(Date.now());
    } catch (e) {
      fail(e);
    } finally {
      setLooking(false);
    }
  };
  again.current = lookAgain;
  const signIn = () => {
    if (!loginOf) return;
    bridge.runInTerminal(loginOf.login);
    setSigningIn(true);
    if (!isNative()) toast(`Copied ${loginOf.login}`, { description: "Run it in your terminal, then press Look again." });
  };
  const use = (s: SpecialistSource) => (setWho("specialist"), setSource(s.id));
  const addEndpoint = () => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "models" }));
  const openModel = () => {
    if (!tm) return;
    const path = `${project.path.replace(/\/$/, "")}/${tm.file}`;
    if (tm.exists) bridge.openIn(path, "editor");
    else toast(`No ${tm.file} yet`, { description: `The scan writes one and asks you before it does.` });
  };

  // Whether Start the scan can be pressed: Enter in Look at first asks the same, so it never starts what the button wouldn't.
  const ready = Boolean(choices) && !starting && !(depth !== "checks" && who === "own" && !agent) && !(depth === "branch" && !choices?.branch?.files && !mock);
  const start = async () => {
    if (!choices || !ready || going.current) return;
    going.current = true;
    const reader: ScanReader =
      special
        ? // Your own tool reads for the security model only when it too can run on its own (Claude Code); else the model reads alone.
          { kind: "specialist", source: src.id, model: src.ref, ...(level ? { effort: level } : {}), ...(agent.startsWith("@") && agent !== src.ref && sealable(splitModel(agent.slice(1)).provider) ? { sidekick: agent.slice(1) } : {}) }
        : { kind: "own", agent, ...(level ? { effort: level } : {}) };
    const o: ScanOptions = {
      projectId: project.id,
      depth,
      reader,
      ...(checking ? { secondLook: look } : {}),
      threatModel: { file: tm?.file ?? "SECURITY.md", write: tm?.exists ? true : mayWrite },
      ...(stops ? { stopsAfter: stops } : {}),
      ...(first.trim() ? { lookFirst: first.trim() } : {}),
      ...(choices.branch?.base ? { base: choices.branch.base } : {}),
    };
    setStarting(true);
    try {
      const r = await rpc("security.scan.start", o);
      if (r.thread) goSecurity({ kind: "scan", threadId: r.thread.id });
      else goSecurity({ kind: "findings", state: "open" });
    } catch (e) {
      // The dev mock: with no scan runner in the engine yet, a plain tagged session to draw boards D to F in.
      if (import.meta.env.DEV && mock && depth !== "checks") {
        try {
          const t = await rpc("thread.create", { projectId: project.id, agent: agent || "demo", access: "read", worktree: false, title: depth === "branch" ? "Branch scan" : "Full scan", security: { kind: "scan", scan: "mock" } });
          return goSecurity({ kind: "scan", threadId: t.id });
        } catch (e2) {
          return fail(e2);
        }
      }
      fail(e);
    } finally {
      going.current = false;
      setStarting(false);
    }
  };

  // The boxes' words, from what the engine knows of the project: its branch and how many files it changed, its areas, the costs.
  const branch = choices?.branch;
  const n = branch?.files ?? 0;
  const areas = (tm?.areas ?? []).map((a) => a.name.charAt(0).toLowerCase() + a.name.slice(1));
  const cost = (d: ScanDepth) => choices?.depths.find((x) => x.depth === d);
  const whole = cost("project");
  const boxes: Record<ScanDepth, { title: string; note: ReactNode; foot: ReactNode; off?: boolean } | null> = {
    branch: {
      title: "What this branch changed",
      note: !branch ? (
        "This folder isn't a git repository, so there is no branch to compare."
      ) : n ? (
        <>
          {n === 1 ? "The one file" : `The ${n} files`} on <span className="lsc-mono">{branch.name}</span> and what {n === 1 ? "it calls" : "they call"}.
        </>
      ) : (
        <>
          <span className="lsc-mono">{branch.name}</span> has no changes against {branch.base ?? "main"} yet.
        </>
      ),
      foot: n ? (
        <>
          {cost("branch")?.cost}
          <span className="lsc-chip">Everyday</span>
        </>
      ) : (
        <i>Nothing to read</i>
      ),
      off: !n && !mock,
    },
    project: {
      title: "The whole project",
      note: areas.length ? `Every part, one after another: ${areas.join(", ")}.` : "Every part, one after another, as SECURITY.md names them. It writes that file first if there is none.",
      foot: (
        <>
          {whole?.cost}
          {whole?.costNote && <i>· {whole.costNote === "from your last scan" ? "like your last one" : whole.costNote.startsWith("a guess from its size") ? "a guess from its size" : whole.costNote}</i>}
        </>
      ),
    },
    checks: {
      title: "Quick checks only",
      note: "Passwords and keys in files, packages with known problems, files that shouldn't be in git.",
      foot: (
        <>
          Seconds<i>· free, no AI</i>
        </>
      ),
    },
    pr: null,
    issue: null,
  };

  // The bar's one sentence: who reads what, then who double-checks, then how long and on whose plan.
  const then = checking ? `, then ${lookName} double-checks what it finds` : "";
  const took = depth === "branch" ? cost("branch")?.cost : whole?.cost;
  const sentence =
    depth === "checks"
      ? "Liner looks for passwords and keys in your files, packages with known problems and files that should not be in git. Seconds, free, no AI. Nothing in your project changes."
      : `${reader} reads ${depth === "branch" ? `the ${n === 1 ? "one file" : `${n} files`} this branch changed and what ${n === 1 ? "it calls" : "they call"}` : `${project.name} area by area`}${then}. ${took ?? "It takes a while"}${plan.lead}${plan.words}. Nothing in your project changes.`;
  const askNote = depth === "checks" ? "Quick checks also run at the start of every scan." : tm?.exists ? `It may ask up to 3 questions first, about things ${tm.file} does not say. Answering is optional.` : "It may ask up to 3 questions first. Answering is optional.";
  // More options, folded: what they are set to, in one grey line.
  const moreSays = [checking ? `Double-check with ${lookName}` : "No double-check", stops ? `stops after ${stops} min` : "no time limit", levelRow && `effort ${levelName(levelRow.label)}`].filter(Boolean).join(" · ");

  const shared = sharedNames(projects);
  const projectMenu = (
    <Pop
      label={`Scan ${project.name}: the project to scan. Change it`}
      menu
      triggerClass="lsc-h1 l-focus"
      trigger={
        <>
          Scan {project.name}
          <I.chevD size={16} />
        </>
      }
    >
      {(close) => projects.map((p) => <Row key={p.id} title={p.name} which={shared.has(p.id) ? p.path : undefined} whichPath note={p.path} icon={<ProjectRowMark id={p.id} name={p.name} />} on={p.id === project.id} onPick={() => (close(), setPicked(p.id))} />)}
    </Pop>
  );
  const ownPick = (
    <Pop
      label={`Who scans it: ${ownName}. Change it`}
      bare
      triggerClass="lsc-change l-focus"
      trigger={
        <>
          Change
          <I.chevD size={12} />
        </>
      }
    >
      {(close) => <ModelPicker value={ownRef} autoFocus side="foot" onClose={close} onPick={(ref, how) => (pickSends(how) && (setAgent(`@${ref}`), setWho("own")), pickCloses(how) && close())} />}
    </Pop>
  );

  return (
    <div className="ls-page">
      <PageTop title="Start a scan" sidebar={sidebar} onSidebar={onSidebar} />
      <div className="ls-scroll">
        <div ref={col} className="lsc-start">
          <div>
            <h1 className="lsc-h1-wrap">{projectMenu}</h1>
            <p className="lsc-sub">A scan only reads your code. It never changes a file; fixing is a separate step, one problem at a time.</p>
          </div>

          <section aria-labelledby="lsc-q1">
            <h2 id="lsc-q1" className="lsc-q">
              What should it look at?
            </h2>
            <div className="lsc-opts" role="radiogroup" aria-labelledby="lsc-q1" onKeyDown={arrows}>
              {choices ? (
                ORDER.map((d) => {
                  const b = boxes[d];
                  if (!b) return null;
                  return <Option key={d} on={depth === d} off={b.off} onPick={() => pickDepth(d)} title={b.title} note={b.note} foot={b.foot} />;
                })
              ) : (
                <div className="lsc-wait">{asked.error ?? <span className="l-shimmer">Reading the project</span>}</div>
              )}
            </div>
          </section>

          {/* Quick checks run on this Mac with no AI: who scans it, and the options only a reader has, don't apply. */}
          {depth !== "checks" && (
            <section aria-labelledby="lsc-q2">
              <h2 id="lsc-q2" className="lsc-q">
                Who scans it?
              </h2>
              <div className="lsc-whos" role={specialist.length ? "radiogroup" : undefined} aria-labelledby={specialist.length ? "lsc-q2" : undefined} onKeyDown={specialist.length ? arrows : undefined}>
                <Who
                  radio={specialist.length > 0}
                  on={!special}
                  onPick={() => setWho("own")}
                  mark={ownTool ? <ModelMark kind={toolMarkOf(ownTool.id)} size={14} /> : <I.cube size={14} />}
                  name={ownName}
                  note={`${ownPlan.words}, read only`}
                  end={ownPick}
                />
                {specialist.length > 0 && src && (
                  <Who
                    radio
                    on={special}
                    onPick={() => use(src)}
                    mark={<ModelMark kind={markOf(src.ref)} size={14} />}
                    name={src.label}
                    tag="Specialist scan"
                    note={`${tr(src.via, "SpecialistSource.via").replace(/\s+CLI\b/g, "")}, ${srcPlan.words}. Runs alone, read only`}
                    end={
                      // One panel of rows, as every model is picked, however many security models your tools list.
                      <Pop label={`The security model: ${src.label}. Change it`} menu align="end" triggerClass="lsc-change l-focus" trigger={<>Change<I.chevD size={12} /></>}>
                        {(close) => (
                          <>
                            {specialist.map((s) => (
                              <Row key={s.id} title={s.label} icon={<ModelMark kind={markOf(s.ref)} size={14} />} which={tr(s.via, "SpecialistSource.via").replace(/\s+CLI\b/g, "")} on={special && src.id === s.id} onPick={() => (use(s), close())} />
                            ))}
                            <Sep />
                            <Row title="Add an API endpoint" note="Settings › Agent tools: add an endpoint, then mark it as a security model" icon={<I.plus size={14} />} onPick={() => (close(), addEndpoint())} />
                          </>
                        )}
                      </Pop>
                    }
                  />
                )}
              </div>
              {choices && !specialist.length && (
                <p className="lsc-quiet-line">
                  <I.shield size={14} />
                  <span>{signedOut.length ? `Specialist scan: ${andList(signedOut.map(toolName))} ${signedOut.length === 1 ? "lists" : "list"} a security model only once you sign in.` : "Specialist scan: none of your tools lists a security model yet."}</span>
                  {signingIn && <span>Finish in Terminal; it looks again when you're back.</span>}
                  {!signingIn && lookedAt && !looking && <span>Looked just now.</span>}
                  {/* The app's own small buttons: its one Look again (ui.tsx), and Sign in and Add as its ghost buttons. */}
                  {loginOf && !signingIn ? (
                    <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" title={`${loginOf.login}, in Terminal`} onClick={signIn}>
                      Sign in
                    </button>
                  ) : (
                    <LookAgain looking={looking} onLook={() => void lookAgain()} />
                  )}
                  <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" title="Settings › Agent tools: add an endpoint, then mark it as a security model" onClick={addEndpoint}>
                    Add an API endpoint
                  </button>
                </p>
              )}
            </section>
          )}

          {depth !== "checks" && (
            <section className="lsc-more" data-open={more || undefined}>
              <button type="button" className="lsc-more-h l-focus" aria-expanded={more} onClick={() => setMore(!more)}>
                <I.sliders size={14} />
                <span className="lsc-more-t">More options</span>
                <span className="lsc-more-says">{moreSays}</span>
                <span className="lc-grow" />
                <I.chevD size={14} className="lsc-more-cv" />
              </button>
              <Unfold open={more}>
                <div className="lsc-more-b">
                  <div className="lsc-kvr">
                    <span className="lsc-k">Double-check</span>
                    {lookOn ? <ModelPop label="Who double-checks" value={look} onPick={setLookBy} align="start" /> : <span className="lsc-v">Off</span>}
                    <span className="lsc-quiet">{!lookOn ? "problems stay \"Not checked yet\" until you ask for one" : sameMaker ? "the same maker as the scan, so it may share its blind spots" : "another maker, so they don't share blind spots"}</span>
                    <span className="lc-grow" />
                    <OnOff on={lookOn} onChange={setLookOn} label="Double-check what it finds" />
                  </div>
                  <div className="lsc-kvr">
                    <span className="lsc-k">Stop after</span>
                    <Pop
                      label={stops ? `Stop after ${stops} minutes. Change it` : "No time limit. Change it"}
                      menu
                      triggerClass="lsc-cb l-focus"
                      trigger={
                        <>
                          {stops ? `${stops} min` : "No limit"}
                          <I.chevD size={12} />
                        </>
                      }
                    >
                      {(close) => [...STOPS, 0].map((m) => <Row key={m} title={m ? `${m} min` : "No limit"} on={m === stops} onPick={() => (close(), setStops(m))} />)}
                    </Pop>
                    <span className="lsc-quiet">{stops ? "it tells you what it didn't get to" : "it reads till it's done, or you stop it"}</span>
                  </div>
                  {/* Only when the model has levels of its own: there is nothing to pick otherwise. */}
                  {levels.length > 0 && (
                    <div className="lsc-kvr">
                      <span className="lsc-k">Effort</span>
                      <EffortPick modelRef={readerRef || undefined} value={level} label="How hard it reads" onChange={setEffort} triggerClass="lsc-cb l-focus" align="start" leave={SCAN_LEAVES} />
                      <span className="lsc-quiet">{special ? (srcTool ? toolName(srcTool.label) : src.label) : ownLabel || "its tool"}'s own levels</span>
                    </div>
                  )}
                  <label className="lsc-kvr">
                    <span className="lsc-k">Look at first</span>
                    <input className="lsc-field" value={first} maxLength={400} placeholder="Optional. For example: the new alerts API" onChange={(e) => setFirst(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && !e.repeat && (e.preventDefault(), void start())} />
                  </label>
                  <div className="lsc-kvr">
                    <span className="lsc-k">What to protect</span>
                    <span className="lsc-mono">{tm?.file ?? "SECURITY.md"}</span>
                    {tm?.exists ? (
                      <>
                        <span className="lsc-quiet">{[plural(tm.areas.length, "area"), tm.written && `written ${dayOf(tm.written)}`].filter(Boolean).join(", ")}</span>
                        <span className="lc-grow" />
                        <button type="button" className="lc-btn lsc-end l-focus" data-kind="ghost" data-size="sm" onClick={openModel}>
                          Open
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="lsc-quiet">{mayWrite ? "none yet: the scan writes one, and asks you first" : "none yet, and the scan won't write one"}</span>
                        <span className="lc-grow" />
                        <OnOff on={mayWrite} onChange={setMayWrite} label={`Let the scan write ${tm?.file ?? "SECURITY.md"}`} />
                      </>
                    )}
                  </div>
                </div>
              </Unfold>
            </section>
          )}

          <div>
            {/* What will happen, in one sentence that follows the choices, and the one action beside it. */}
            <div className="lsc-go">
              <p aria-live="polite">{choices ? sentence : ""}</p>
              <button type="button" className="lc-btn l-focus" data-kind="accent" disabled={!ready} onClick={() => void start()}>
                {starting ? "Starting" : "Start the scan"}
              </button>
            </div>
            <p className="lsc-note">{askNote}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Arrow keys move the pick among a group's radios, as a radio group's do (skipping one that can't be picked). */
function arrows(e: KeyboardEvent<HTMLDivElement>) {
  const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
  if (!step) return;
  const radios = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("[role='radio']:not([aria-disabled]):not(:disabled)")];
  const at = radios.indexOf(document.activeElement as HTMLButtonElement);
  if (at < 0) return;
  e.preventDefault();
  const next = radios[(at + step + radios.length) % radios.length];
  next.focus();
  next.click();
}

/** One answer to "What should it look at?": a box that is a radio, its title, what it reads, and its cost at the foot. `off`: shown, but it can't be picked. */
function Option({ on, off, onPick, title, note, foot }: { on: boolean; off?: boolean; onPick: () => void; title: string; note: ReactNode; foot: ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={on} aria-disabled={off || undefined} tabIndex={on ? 0 : -1} className="lsc-opt l-focus" data-on={on || undefined} data-off={off || undefined} onClick={() => !off && onPick()}>
      <span className="lsc-opt-top">
        <span className="lsc-rad" aria-hidden />
        {title}
      </span>
      <span className="lsc-opt-note">{note}</span>
      <span className="lsc-opt-cost">{foot}</span>
    </button>
  );
}

/**
  One answer to "Who scans it?": the tool's mark on a plate, its name and model, whose plan in grey, and Change at the end.
  With a Specialist scan to pick too, each row is a radio: its head is the radio button, so Change stays a button of its own,
  and a click anywhere else on the row picks it. Alone, the row is just the tool, with nothing to pick.
*/
function Who({ radio, on, onPick, mark, name, tag, note, end }: { radio: boolean; on: boolean; onPick: () => void; mark: ReactNode; name: string; tag?: string; note: string; end: ReactNode }) {
  const click = (e: MouseEvent) => {
    if (!radio || (e.target instanceof Element && e.target.closest("button:not(.lsc-who-r), a, input, [role='dialog'], [role='menu'], [role='listbox']"))) return;
    onPick();
  };
  const head = (
    <>
      {radio && <span className="lsc-rad" aria-hidden />}
      <span className="lsc-bmw">{mark}</span>
      <b>{name}</b>
      {tag && <span className="lsc-chip">{tag}</span>}
    </>
  );
  return (
    <div className="lsc-who" data-radio={radio || undefined} data-on={(radio && on) || undefined} onClick={click}>
      {radio ? (
        <button type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} className="lsc-who-r l-focus">
          {head}
        </button>
      ) : (
        <span className="lsc-who-r">{head}</span>
      )}
      <span className="lsc-who-note">{note}</span>
      <span className="lc-grow" />
      {end}
    </div>
  );
}
