/*
  Home: start a session (the owner's pick of four boards, 2027-01-02). In one column in the middle of the paper: a greeting by your name and the time of
  day, the tall box with Plan beside its +, under it one plain row of where it works (the project first, the branch it is on or a new worktree, the computer), and
  then a few quick starts: Plan a new idea turns Plan on, the others begin your words for you. At the foot of Home, the offer to bring in the sessions of your other
  agent tools (ImportCard.tsx HomeImport), unless Settings turned it off. With no folder yet the box is there all the same, on No project.
  Sent, the greeting and the rows go and the box travels down to where a session has it (arrive.ts).
  What kind of session starts is the page's title, where a session's own title stands: its mode (Modes.tsx) and, with a bot of yours, With a bot (bots/StartBots.tsx), whose words go into one
  bot's chat; while group chats are on (contracts GROUPS_ON) it is With bots, and more bots or the Helper start one. Home opens on a code
  session every time, and without a bot there is no trace of them.
  With environments of your own (Settings › Environments), the place picker runs the session on one of them instead: only the
  words go there (environments.start), on a model picked from what that computer can run (EnvModel.tsx), and what can't go is said under the
  box before anything is sent.
  Styles: home.css, over app.css.
*/
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Computer, Project, RpcResult, SessionMode } from "@contracts";
import { botsShown, carryOnOn, GROUPS_ON, modeName, startOf } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { Composer, writeFor, type RunSettings } from "./Composer";
import { getState, NO_PROJECT_SAID, rpc, useEngine } from "./engine";
import { AlwaysCard } from "./bots/AlwaysCard";
import { serverName } from "./bots/server-words";
import { I } from "./icons";
import { andList } from "./list-words";
import { isSampleProject, listedProjects, pairEffortFor, startEffort } from "./model";
import { ProjectMark, useProjectLook } from "./ProjectMark";
import { MenuFind, MenuNone, PanelHead, Pop, Row, Sep, ShowSidebar, Unfold } from "./ui";
import { ChipFace, PageHead } from "./system";
import { type ComputerPick, FolderMenu, PickFoot, PickList, PickRow, useFolders } from "./FolderMenu";
import { firstFolder, isNoProject, matching } from "./folder-list.ts";
import { ModeIcon, ModeRows } from "./Modes";
import { Sea } from "./Sea";
import { HomeImport } from "./ImportCard";
import * as os from "./os";
import { afterStart, leaveHome } from "./arrive";
import { useEvery } from "./mirror";
import { greetingAt, planned } from "./greeting.ts";
import { firstName } from "./person-name.ts";
import { useHomeEnv } from "./EnvModel";
import { InstaboxMark } from "./colour-logos";
import { useLinks } from "./settings/env-links";
import { useBox } from "./settings/InstaboxParts";
import { rowAgo } from "./side-folders.ts";
import { apartWords, boxOf, elsewhere, rests, sleeps } from "./settings/instabox-words.ts";
import { ADD_ENV_KEY, envState, envStart, homeRefusal, workingOn, oneEach } from "./settings/environments.ts";
import "./settings/environments.css";
import { canName } from "./at-bots.ts";
import { StartBots } from "./bots/StartBots";
import "./home.css";

/** What goes after your words while Plan is on: plain words any tool follows. The chat shows yours alone. */
const PLAN_THIS = "Plan this with me before you change anything: ask me what you need to know, write the plan, and stop there.";
/** The same where the plan comes as a card that waits for your yes (planHeld below): told to stop after writing it, the agent might never show the card. */
const PLAN_HELD = "Plan this with me before you change anything: ask me what you need to know, then show me the plan to approve.";
/** What the other quick starts put in the box. */
const BEGIN = { fix: "Fix this bug: ", add: "Add this feature: ", explain: "Explain how this project works." };

type Props = { projectId?: string; onProject: (id: string) => void; onStarted: (threadId: string) => void; onCompare: (compareId: string) => void; sidebar: boolean; onSidebar: () => void; onNewAgent: () => void; startMode?: SessionMode; startPrompt?: { text: string; at: number }; /** Opens a bot's chat, after New's With bots sent it your words. */ onBot?: (id: string) => void; /** Opens a group chat, after With bots and the Helper started one. */ onGroup?: (id: string) => void; /** Set (to when it was asked) by the Bots +'s New group chat: With bots, on a group. */ startGroup?: number };

export function Home({ projectId, onProject, onStarted, onCompare, sidebar, onSidebar, onNewAgent, startMode, startPrompt, onBot, onGroup, startGroup }: Props) {
  // A design on its own (Project.kind "design") is never a project Home starts a session in.
  const all = useEngine((s) => s.projects);
  const projects = useMemo(() => listedProjects(all), [all]);
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const engineSettings = useEngine((s) => s.settings);
  const access = useEngine((s) => s.settings.defaultAccess);
  const worktrees = useEngine((s) => s.settings.worktrees);
  /*
    The folder it starts in: the one picked, else the one you last worked in (folder-list.ts firstFolder), else No project, whose folder is
    made the first time (below). Never another computer's, nor one that is there only for sessions brought in and not carried on.
  */
  const folders = useFolders();
  const project = projects.find((p) => p.id === projectId && !p.id.startsWith("pc_")) ?? firstFolder(folders) ?? projects.find(isNoProject);
  // Carry on's import banner at Home's foot, unless Settings turned it off ("Show Carry on on Home").
  const carryOn = useEngine((s) => carryOnOn(s.settings));
  // Plan, the switch beside the box's +: the agent asks and writes a plan before it changes anything. Off each time Home opens.
  const [plan, setPlan] = useState(false);
  // Code session or With bots: offered only with a bot of yours, and Code session each time Home opens.
  const allBots = useEngine((s) => s.bots);
  // Not one that lives on a server: its chat is there, and nothing written here reaches it.
  const bots = useMemo(() => canName(allBots), [allBots]);
  const [withBots, setWithBots] = useState(false);
  // Whether @ in the box can name a bot: none with bots hidden in Settings.
  const botsHere = useEngine((s) => botsShown(s.settings)) && bots.length > 0;
  // New group chat (the bots' menu) opens here on With bots, on a group; Home still opens on Code session any other way.
  useEffect(() => {
    if (startGroup) setWithBots(true);
  }, [startGroup]);
  const botsOn = withBots && bots.length > 0 && Boolean(onBot);

  // What's ready, as a key that changes only when a tool or its models come or go, so your picks here aren't reset by a refresh.
  const readyKey = providers.map((p) => `${p.id}:${p.available && p.adapter ? p.models.length : 0}`).join();
  // Who a new session starts with: the project's own agent, else a pair, the best model or the fast one, as Settings say.
  const initial = useMemo((): RunSettings => {
    // The sample project's Demo starts as a pair, so its scripted lead and sidekick can be seen.
    if (project?.agent === "demo") return { agent: "demo", sidekick: "demo:demo", effort: startEffort("demo:demo", providers), access };
    // A project set to start with one of your agents (Settings › Projects): that agent, on its own.
    const own = agents.find((a) => a.id === project?.agent);
    if (own) return { agent: own.id, effort: own.effort, access };
    const firstModel = providers.find((p) => p.available && p.adapter && p.id !== "demo");
    const start = startOf(engineSettings, providers);
    // Starting as a pair, at a pair's effort (Settings' word when set, as near as the lead's model lists).
    // Alone, a model starts at its own default level as its tool reports it, else at the tool's own: never a word of the app's.
    if (start) return { ...start, effort: start.sidekick ? pairEffortFor(start.agent, providers, engineSettings.pairEffort) : startEffort(start.agent, providers), access };
    const first = firstModel ? `${firstModel.id}:${firstModel.models[0]?.id ?? "default"}` : undefined;
    return { agent: first ? `@${first}` : "demo", effort: startEffort(first ?? "demo:demo", providers), access };
  }, [project?.id, project?.agent, engineSettings.start, JSON.stringify(engineSettings.picks ?? {}), engineSettings.pairEffort, access, agents.length, readyKey]);
  const [settings, setSettings] = useState<RunSettings>(initial);
  // The session's mode, fixed once it starts: your default, unless you pick another here.
  const defaultMode = useEngine((s) => s.settings.defaultMode ?? "standard");
  const [sessionMode, setSessionMode] = useState<SessionMode>(startMode ?? defaultMode);
  // A custom mode whose agent you since removed starts as Standard.
  const mode_ = !sessionMode.startsWith("agent:") || agents.some((a) => `agent:${a.id}` === sessionMode) ? sessionMode : "standard";
  /*
    Workshop only when you ask for it: Create your add-on (Add-ons) opens Home in it, or you pick it
    here. What you type never switches the mode.
  */
  useEffect(() => setSessionMode(startMode ?? defaultMode), [startMode, defaultMode]);
  const [worktree, setWorktree] = useState(worktrees);
  const [compare, setCompare] = useState<string[]>([]);
  // A comparison gives each model the ask alone: a sidekick set (Pair picked) drops the models picked to compare.
  useEffect(() => {
    if (settings.sidekick) setCompare([]);
  }, [settings.sidekick]);
  const [base, setBase] = useState<string | undefined>();
  const [inWorktree, setInWorktree] = useState<{ path: string; branch?: string } | undefined>();
  // A new default (a tool done detecting, a pick in Settings) replaces who's picked here, but not a comparison you're building in this project.
  const building = useRef({ project: project?.id, compare });
  useEffect(() => void (building.current.compare = compare));
  useEffect(() => {
    const same = building.current.project === project?.id;
    building.current.project = project?.id;
    if (!same || !building.current.compare.length) setSettings(initial);
  }, [initial]);
  useEffect(() => {
    setCompare([]);
    setBase(undefined);
    setInWorktree(undefined);
  }, [project?.id]);
  useEffect(() => setWorktree(worktrees), [worktrees, project?.id]);
  /*
    Where it runs, for this Home visit only: this Mac (null), or one of your computers. One that goes (forgotten) falls
    back to this Mac by itself. Comparing models, carrying on in a worktree and a project without git run here only.
  */
  const computers = useEngine((s) => s.computers);
  // It starts on the one Settings names for new sessions, while it is there.
  const usual = useEngine((s) => s.settings.newSessionsOn);
  const [envId, setEnvId] = useState<string | null>(usual ?? null);
  useEffect(() => setEnvId(usual ?? null), [usual]);
  const comparing = compare.length > 0 && mode_ === "standard";
  const env = project?.git && !inWorktree && !comparing ? computers.find((c) => c.id === envId) : undefined;
  // Workshop has a way of working of its own, so Plan isn't offered there.
  const planning = plan && mode_ !== "creator";
  /*
    Claude Code has a plan mode of its own, which is how it runs at Read only: it can change nothing, its plan comes as a card, and your yes takes
    the session on to Auto (runtime.ts answerProposal). So a planned session that would start on Auto starts there instead. At any other level it
    stays as you picked it, since that yes would raise it, and every other tool is asked in words alone (PLAN_THIS).
  */
  const planHeld = planning && settings.access === "auto" && settings.agent.startsWith("@claude:") && !env && !comparing;
  const access_ = planHeld ? ("read" as const) : settings.access;
  // The one line under the box when what was written can't go to that environment; a new place or a send clears it.
  const [say, setSay] = useState<string | null>(null);
  useEffect(() => setSay(null), [env?.id]);
  // The model a session started there has: the one picked for that computer in the box, kept by computer (EnvModel.tsx).
  const envRuns = useHomeEnv(env, settings.agent.startsWith("@") ? (settings.model ?? settings.agent.slice(1)) : undefined);

  const add = async (path: string | null) => {
    if (!path) return;
    try {
      const p = await rpc("project.add", { path });
      onProject(p.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  const scratch = async () => {
    try {
      const p = await rpc("project.scratch", {});
      onProject(p.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };
  // With no folder to start in (the first time, or the last one removed) the page is No project's at once, with nothing to choose first.
  const ready = useEngine((s) => s.ready);
  const none = ready && !project;
  useEffect(() => void (none && void scratch()), [none]);

  /*
    The session you're writing here opens its tool ahead, as one you write in does (thread.warm): as you begin the draft, it's
    given the id it will have, and the engine opens what thread.create would make with what's picked (thread.warmNew); start()
    then makes it with that id, and its first turn takes the tool already up. A choice changed afterwards sends it again, same id,
    once per change, never per keystroke. Nothing is picked or sent where something has to be made first (a worktree, new or
    picked, or a comparison): then it's as before. Sent once a choice moves to one of those, so the engine closes what's open;
    and so it does when the draft is emptied by hand, or Home goes away (a session opened, another page) with it not started
    (thread.unwarmNew), once each.
  */
  const nextId = useRef<string | null>(null);
  const begun = useRef(false);
  const sentFor = useRef("");
  const plainHere = Boolean(project) && !env && !(worktree && project?.git) && !inWorktree && !(compare.length && mode_ === "standard");
  const choices = { projectId: project?.id ?? "", mode: mode_, agent: settings.agent, sidekick: settings.sidekick, tuning: settings.tuning, sidekickEffort: settings.sidekickEffort, review: settings.review, model: settings.model, effort: settings.effort, effortAlone: settings.effortAlone, fast: settings.fast, access: access_, worktree: Boolean(worktree && project?.git && !inWorktree), base: worktree ? base : undefined, inWorktree: inWorktree?.path, compare: Boolean(compare.length && mode_ === "standard") };
  const choicesKey = JSON.stringify(choices);
  const warmNew = () => {
    if (!project || !begun.current || sentFor.current === choicesKey) return;
    if (!nextId.current) {
      if (!plainHere) return;
      nextId.current = `th_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    }
    sentFor.current = choicesKey;
    void rpc("thread.warmNew", { id: nextId.current, ...choices }).catch(() => {});
  };
  useEffect(warmNew, [choicesKey, plainHere]);
  /** The draft went (emptied by hand, or Home left) with a session opened for it: that session closes, and the next draft gets an id of its own. */
  const unwarm = () => {
    const id = nextId.current;
    nextId.current = null;
    if (id && sentFor.current) void rpc("thread.unwarmNew", { id }).catch(() => {});
    sentFor.current = "";
  };
  useEffect(() => unwarm, []);
  // Nothing of this Mac's opens ahead for a session started on an environment: one already opened for the draft closes.
  useEffect(() => void (env && unwarm()), [env?.id]);

  // ⌘Enter starts the session without opening it: a toast offers it, and Home clears for the next
  // ask. The composer sends either way; the key
  // is read here, as it goes by, before the composer takes it.
  const background = useRef(false);
  /*
    A session made for an ask whose send was turned down (a file too big, a tool not ready): the composer
    puts the ask back, and sending it again goes to that session, while nothing is picked differently,
    rather than leaving one "Not started" session in the sidebar for each try.
  */
  const made = useRef<{ id: string; key: string } | null>(null);
  /*
    The ask is on its way to a session that will open here: the greeting, the row under the box and the quick starts go
    while the session is made, and the box's place is noted as Home hands over, so the session's box starts from it (arrive.ts).
  */
  const [sending, setSending] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // Whether Home is still on screen: what was started here opens only then (arrive.ts afterStart).
  const here = useRef(true);
  useEffect(() => ((here.current = true), () => void (here.current = false)), []);
  /** What stands round the box and has no place in the session: it goes as the box leaves (home.css), and goes on going behind it there. Not the row under the box, whose place the session's own line has from its first frame. */
  const round = () => box.current?.querySelectorAll<HTMLElement>(".lc-hello, .lc-home-chips") ?? [];
  /** Started without opening it: a toast says so and offers it. */
  const offer = (text: string, open: () => void) => {
    const ask = text.split("\n")[0].trim();
    toast("Started in the background", { description: ask.length > 72 ? `${ask.slice(0, 71)}…` : ask || "It's in the sidebar.", action: { label: "Open", onClick: open }, duration: 6000 });
  };
  const start = async (m: { text: string; files: { name: string; data: string }[] }) => {
    if (!project) return;
    const quietly = background.current;
    background.current = false;
    const asMode = mode_;
    // The id the draft's tool was opened under, if it was: this session's. The next ask gets an id of its own.
    const id = nextId.current ?? undefined;
    nextId.current = null;
    begun.current = false;
    sentFor.current = "";
    if (env) {
      // An older Liner Code there takes the words only: files would be dropped, so it is said and nothing goes.
      const refused = homeRefusal({ files: env.facts?.asks ? 0 : m.files.length }, env.name, os.Here);
      setSay(refused);
      // Thrown on, so the composer puts the ask back; the line under the box has said why.
      if (refused) throw new Error(refused);
    }
    // What can't show your words alone (another computer, a comparison) shows all that was sent.
    const ask = planning ? planned(m.text, PLAN_THIS) : { text: m.text };
    const opens = !quietly && !(compare.length && asMode === "standard");
    if (opens) setSending(true);
    try {
      if (env) {
        const t = await rpc("environments.start", envStart(env.id, project.id, ask.text, await envRuns.runs(), m.files));
        if (afterStart({ here: here.current, quietly }) === "toast") toast("Started in the background", { description: `On ${env.name}. It's in the sidebar.`, action: { label: "Open", onClick: () => onStarted(t.id) }, duration: 6000 });
        else {
          const tray = box.current?.querySelector(".lc-tray");
          if (tray) leaveHome(t.id, tray.getBoundingClientRect(), Date.now(), round());
          onStarted(t.id);
        }
        return;
      }
      if (compare.length && asMode === "standard") {
        const made = await rpc("compare.start", { projectId: project.id, text: ask.text, files: m.files, models: [settings.agent, ...compare], effort: settings.effort, access: settings.access, fast: settings.fast });
        setCompare([]);
        const id = made[0]?.compare?.id;
        // ⌘Enter opens a comparison as Enter does: only leaving Home keeps it from opening.
        if (id && afterStart({ here: here.current, quietly: false }) === "open") onCompare(id);
        else if (id) offer(m.text, () => onCompare(id));
        return;
      }
      const left = made.current;
      made.current = null;
      const again = left && left.key === choicesKey ? getState().threads.find((x) => x.id === left.id && x.turns === 0 && !x.archived) : undefined;
      // The tool opened ahead for this draft isn't the one it goes to after all.
      if (again && id && id !== again.id) void rpc("thread.unwarmNew", { id }).catch(() => {});
      const tw = asMode === "standard" ? /^\/(teamwork|swarm)(?:\s+([\s\S]*))?$/i.exec(m.text.trim()) : null;
      const twMode = tw ? (tw[1].toLowerCase() === "swarm" ? "swarm" : "teamwork") : undefined;
      const goal = tw ? (tw[2] ?? "").trim() : m.text;
      const out = planning && (goal.trim() || m.files.length) ? planned(goal, planHeld && !tw ? PLAN_HELD : PLAN_THIS) : { text: goal };
      const t = again ?? await rpc("thread.create", { ...(id ? { id } : {}), projectId: project.id, mode: asMode, agent: settings.agent, sidekick: settings.sidekick, ...(tw ? { swarm: { enabled: true, mode: twMode } } : {}), ...(settings.sidekick && settings.tuning ? { tuning: settings.tuning } : {}), sidekickEffort: settings.sidekickEffort, review: settings.review, model: settings.model, effort: settings.effort, effortAlone: settings.effortAlone, fast: settings.fast, access: tw ? settings.access : access_, worktree: worktree && project.git && !inWorktree, base: worktree ? base : undefined, inWorktree: inWorktree?.path });
      if (tw && again && (!again.swarm?.enabled || (again.swarm.mode ?? "teamwork") !== twMode)) await rpc("swarm.enable", { threadId: t.id, enabled: true, mode: twMode });
      if (out.text || m.files.length) {
        try {
          await rpc("thread.send", { id: t.id, ...out, files: m.files });
        } catch (e) {
          made.current = { id: t.id, key: choicesKey };
          throw e;
        }
      }
      if (afterStart({ here: here.current, quietly }) === "toast") {
        setInWorktree(undefined);
        setPlan(false);
        offer(m.text, () => onStarted(t.id));
      } else {
        const tray = box.current?.querySelector(".lc-tray");
        if (tray) leaveHome(t.id, tray.getBoundingClientRect(), Date.now(), round());
        onStarted(t.id);
      }
    } catch (e) {
      setSending(false);
      toast.error(e instanceof Error ? e.message : String(e));
      // Thrown on, so the composer puts the ask back.
      throw e;
    }
  };

  // To the bots or back: the words in the box are kept (flushed first, as each box reads the same draft as it comes up).
  const toBots = (on: boolean) => (window.dispatchEvent(new Event("lc:flush-draft")), setWithBots(on));
  /** A quick start: words that begin yours, in the box with the caret after them, or after what you wrote. Another quick start's that you added nothing to makes way. */
  const beginWith = (text: string) => writeFor("home", (had) => (!had.trim() || Object.values(BEGIN).some((b) => b.trim() === had.trim()) ? text : `${had.trimEnd()}\n\n${text}`));
  const kindPick = <KindPick mode={mode_} onMode={(m) => (setSessionMode(m), botsOn && toBots(false))} botsOn={botsOn} onBots={bots.length > 0 && onBot ? () => toBots(true) : undefined} away={Boolean(env)} />;

  const ask = (
    <div className="lc-home-in" data-mid={project ? "" : undefined} data-sending={sending || undefined}>
      {project ? (
        <>
          {botsOn && <h1 className="l-sr-only">New, with your bots</h1>}
          {botsOn && onBot ? (
            <StartBots
              key={startGroup ?? 0}
              bots={bots}
              onBot={onBot}
              group={Boolean(startGroup)}
              project={project}
              onGroup={onGroup}
              picker={<ProjectName project={project} onPick={onProject} only />}
            />
          ) : (
          <>
          <div
            ref={box}
            className="lc-home-compose"
            onKeyDownCapture={(e) => {
              if (e.key === "Enter" && !e.shiftKey) background.current = e.metaKey || e.ctrlKey;
            }}
            onPointerDownCapture={() => (background.current = false)}
          >
            <Hello />
            <Composer
              variant="home"
              project={project}
              settings={settings}
              onSettings={(p) => setSettings((s) => ({ ...s, ...p }))}
              onSend={start}
              onDraft={(on) => {
                begun.current = on;
                if (on) warmNew();
                else unwarm();
              }}
              onNewAgent={onNewAgent}
              placeholder={planning ? "Describe what to plan…" : mode_ === "creator" ? "Say what to add to Liner Code: a connection, a panel or an app" : botsHere ? "Ask anything, / for commands, @ for bots or folders…" : "Ask anything, / for commands, @ for folders or files…"}
              // On an environment only the words go, to an agent there: your bots are here, so @ names none of them.
              mates={mode_ === "creator" || env ? undefined : { onHanded: (to) => {
                const open = () => window.dispatchEvent(new CustomEvent("lc:open-session", { detail: { id: to[0].threadId } }));
                if (afterStart({ here: here.current, quietly: false }) === "open") open();
                else toast(`Sent to ${andList(to.map((b) => b.name))}`, { description: "It answers in its own chat.", action: { label: "Open", onClick: open } });
              } }}
              // Comparing models starts Standard sessions, so it's offered only in Standard.
              compare={project.git && mode_ === "standard" ? compare : undefined}
              onCompare={project.git && mode_ === "standard" ? setCompare : undefined}
              autoFocus
              // The ask the sidebar's Carry on panel writes into the box (the work not committed here) comes through App.
              seed={startPrompt}
              // The prompt check splits a draft of several tasks into sessions in this mode; Workshop isn't checked.
              mode={mode_}
              // Nor is a draft checked on an environment: its split would start sessions on this Mac.
              // One that plans first isn't split either: the plan says what goes apart.
              checkOff={mode_ === "creator" || Boolean(env) || planning}
              plan={mode_ === "creator" ? undefined : { on: plan, onChange: setPlan }}
              remoteWho={env ? (envRuns.chip ?? envRuns.still) : undefined}
              remoteFiles={Boolean(env?.facts?.asks)}
            />
            {/* Where it will work, in one plain row under the box: the project first, the branch or a new worktree, the computer. What kind of session starts is the page's title. */}
            <div className="lc-home-pick" role="group" aria-label="Where it works">
              <ProjectName project={project} onPick={onProject} onSample={projects.some(isSampleProject) ? undefined : () => void add("@sample")} onScratch={() => void scratch()} computers={computers} env={env} onEnv={setEnvId} />
              <TreeChip project={project} worktree={worktree} onWorktree={setWorktree} base={base} onBase={setBase} inWorktree={inWorktree} comparing={comparing} away={Boolean(env)} />
              {/* A computer picked in the folder's place says where it runs already. */}
              {!(env && isNoProject(project)) && <WhereChip project={project} computers={computers} env={env} onEnv={setEnvId} fixed={Boolean(inWorktree) || comparing} />}
            </div>
            <Unfold open={Boolean(say)}>
              <p className="lc-home-env-say" role="alert">
                {say}
              </p>
            </Unfold>
            {/* Workshop builds an add-on, and none of these begins one. */}
            {mode_ !== "creator" && (
              <div className="lc-home-chips">
                <button type="button" className="lc-home-start l-focus" title="The agent asks what it needs to know and writes a plan, before it changes anything" onClick={() => (setPlan(true), box.current?.querySelector<HTMLElement>(".lc-field")?.focus())}>
                  <I.plan size={16} />
                  Plan a new idea
                </button>
                <button type="button" className="lc-home-start l-focus" onClick={() => beginWith(BEGIN.fix)}>
                  <I.bug size={16} />
                  Fix a bug
                </button>
                <button type="button" className="lc-home-start l-focus" onClick={() => beginWith(BEGIN.add)}>
                  <I.plus size={16} />
                  Add a feature
                </button>
                {/* No project has nothing in it to explain. */}
                {!isNoProject(project) && (
                  <button type="button" className="lc-home-start l-focus" onClick={() => beginWith(BEGIN.explain)}>
                    <I.book size={16} />
                    Explain this project
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="lc-home-foot">{carryOn && <HomeImport />}</div>
          </>
          )}
        </>
      ) : null}
    </div>
  );

  return (
    <div className="lc-home">
      {/* The sea behind it all (Sea.tsx), unless it's off in Settings, Appearance. */}
      <Sea />
      {/* What will start, where a session's own title and its menu stand: New session, a mode of yours, or with a bot (the owner's
          ask, 2026-12-23: the row over the box was too long, and this title said only New). */}
      <PageHead plain title={kindPick} lead={!sidebar && <ShowSidebar onShow={onSidebar} />} />
      {ask}
      <AlwaysCard at="home" />
    </div>
  );
}


/** The greeting over the box, the page's heading: by the name you gave (Settings › General), else the one your Mac has for you, and by the time of day, looked at again each minute. */
function Hello() {
  const given = useEngine((s) => s.settings.name);
  const hour = new Date(useEvery(60_000)).getHours();
  return (
    <h1 className="lc-hello">
      {greetingAt(hour, firstName(given || (os.windows ? "" : (window.__LINER__?.user ?? ""))))}
      <span>Want to build something?</span>
    </h1>
  );
}

/** One bot at a time while group chats are switched off. */
const WITH_BOTS = GROUPS_ON ? "With bots" : "With a bot";

/**
  What kind of session starts, the first picker: a plain one, Workshop or a mode of yours (Modes.tsx ModeRows), and With a bot
  once you have one (`onBots`). On one of your environments no mode travels, so there it is a plain session, with or without
  the way to your bots.
*/
function KindPick({ mode, onMode, botsOn, onBots, away }: { mode: SessionMode; onMode: (m: SessionMode) => void; botsOn: boolean; onBots?: () => void; away: boolean }) {
  const agents = useEngine((s) => s.agents);
  const shown = away && !botsOn ? "standard" : mode;
  const name = botsOn ? WITH_BOTS : shown === "standard" ? "New session" : modeName(shown, agents);
  const face = (
    <ChipFace icon={botsOn ? <I.robot size={14} /> : <ModeIcon mode={shown} agents={agents} size={14} />} caret={!away || Boolean(onBots)}>
      <span className="lc-home-cap">{name}</span>
    </ChipFace>
  );
  if (away && !onBots) return <span className="lc-chip lc-home-chip" data-still>{face}</span>;
  return (
    <Pop label={`What to start: ${name}. Change it`} menu triggerClass="lc-chip lc-home-chip" trigger={face}>
      {(close) => (
        <>
          {away ? (
            <Row title="New session" keepIcon icon={<ModeIcon mode="standard" agents={agents} size={16} />} on={!botsOn} onPick={() => (close(), onMode("standard"))} />
          ) : (
            // With a bot picked, no mode is: a bot's chat has none.
            <ModeRows value={botsOn ? ("" as SessionMode) : mode} onPick={onMode} done={close} />
          )}
          {onBots && (
            <>
              <Sep />
              <Row title={WITH_BOTS} note="Your words go into a bot's chat" keepIcon icon={<I.robot size={16} />} on={botsOn} onPick={() => (close(), !botsOn && onBots())} />
            </>
          )}
        </>
      )}
    </Pop>
  );
}

/**
  The folder's picker, its mark before its name when the sidebar's Look draws one: press it for the folder menu (FolderMenu.tsx). A computer
  of yours picked there sets the place too, and its session has no folder of this Mac's: the chip then says that computer.
*/
function ProjectName({ project, onPick, onSample, onScratch, computers, env, onEnv, only }: { project: Project; onPick: (id: string) => void; onSample?: () => void; onScratch?: () => void; computers?: Computer[]; env?: Computer; onEnv?: (id: string | null) => void; /** Your folders alone (a group chat's): no No project, no other computer and no sample to add. */ only?: boolean }) {
  const showDemo = useEngine((s) => s.settings.showDemo === true);
  const mark = useProjectLook();
  const inOne = project.name !== NO_PROJECT_SAID;
  const there = env && !inOne ? env : undefined;
  const box = useBox(there?.id);
  const name = there?.name ?? project.name;
  return (
    <Pop
      label={`Folder: ${name}. Change it`}
      menu
      triggerClass="lc-chip lc-home-chip lc-home-proj"
      trigger={
        <ChipFace
          // The sidebar's Look with no mark draws none, so the chip keeps no room for one.
          icon={there ? box ? <InstaboxMark size={16} /> : <I.server size={16} /> : mark !== "none" && <ProjectMark id={project.id} name={project.name} className="lc-home-tile" />}
          caret
        >
          {there ? <span className="lc-home-cap">{there.name}</span> : <span className="lc-home-cap">{project.name}</span>}
        </ChipFace>
      }
    >
      {(close) => {
        // A folder of this Mac's goes with this Mac, unless the place was picked for it already: only leaving a computer that stood for the folder takes it back.
        const here = () => there && onEnv?.(null);
        const menu = {
          value: there ? undefined : project.id,
          close,
          onPick: (p: Project) => (here(), onPick(p.id), close()),
          none: only || !onScratch ? undefined : { on: !inOne && !there, onPick: () => (close(), here(), inOne && onScratch()) },
          sample: !only && showDemo && onSample ? () => (close(), onSample()) : undefined,
        };
        return only || !computers?.length || !onEnv ? <FolderMenu {...menu} /> : <WithComputers menu={menu} computers={computers} on={there?.id} onPick={(id) => (close(), inOne && onScratch?.(), onEnv(id))} />;
      }}
    </Pop>
  );
}
/** The folder menu with your other computers in it, how each stands read only while the menu is open. */
function WithComputers({ menu, computers, on, onPick }: { menu: Parameters<typeof FolderMenu>[0]; computers: Computer[]; /** The one that stands for the folder now. */ on?: string; onPick: (id: string) => void }) {
  const list = useComputerPicks(computers).map((c) => (c.id === on ? { ...c, on: true } : c));
  return <FolderMenu {...menu} computers={{ list, onPick }} />;
}
/** Each computer as a row says it, in the folder menu and in the place's own: its mark, how it stands, and why one can't be picked. */
function useComputerPicks(computers: Computer[]): (ComputerPick & { dim?: boolean; keepNote?: boolean })[] {
  const threads = useEngine((s) => s.threads);
  const links = useLinks(computers);
  const now = useEvery(15_000);
  const instabox = useEngine((s) => s.instabox);
  return computers.map((c) => {
    const working = workingOn(c.id, threads);
    const box = boxOf(instabox, c.id);
    // One made at Instabox sleeps by itself, and sending to it is what wakes it: said on the row, since that is why it can be picked.
    if (box)
      return {
        id: c.id,
        name: c.name,
        icon: <InstaboxMark size={16} />,
        end: working ? `${working} working` : sleeps(box) ? "Asleep" : box.why ? undefined : "Online",
        disabled: elsewhere(box) || Boolean(box.apart),
        note: elsewhere(box) ? box.why : box.apart ? apartWords(box.apart, os.here).line : sleeps(box) ? ((rests(box) && box.why) || "Asleep. Sending wakes it.") : `Instabox · keeps going with the ${os.machine} closed`,
        keepNote: elsewhere(box) || Boolean(box.apart),
      };
    // By its mark, as its card in Settings goes: stopped, it can't be reached now; at work with nothing working there, it is still connecting.
    const stands = envState(c, links[c.id], working, now);
    const dim = stands.mark === "stopped";
    return { id: c.id, name: c.name, icon: <I.server size={16} />, end: working && !dim ? `${working} working` : dim || stands.mark === "working" ? stands.word : "Online", dim, note: dim ? `${c.name} is ${stands.word.toLowerCase()}: the session starts there once it wakes` : c.ssh ? `Your server · keeps going with the ${os.machine} closed` : "Paired with a code" };
  });
}

const gitCache = new Map<string, Promise<RpcResult<"git.branches">>>();
/** The same, once read and for as long as it is kept: a list opened with them already here has its rows from its first frame. */
const gitRead = new Map<string, RpcResult<"git.branches">>();
const branchesFor = (projectId: string) => {
  if (!gitCache.has(projectId)) gitCache.set(projectId, rpc("git.branches", { projectId }).then((git) => (gitRead.set(projectId, git), git)).finally(() => setTimeout(() => (gitCache.delete(projectId), gitRead.delete(projectId)), 30000)));
  return gitCache.get(projectId)!;
};

/** The branches a new worktree can start from, those that `query` finds; the one picked is ticked, and this folder's is the default (undefined). */
function BaseRows({ projectId, current, query, onPick }: { projectId: string; current?: string; query: string; onPick: (b: string | undefined) => void }) {
  // Kept with the project it was read for: another project's branches never show (or get picked) for this one.
  const [gitOf, setGitOf] = useState<{ projectId: string; git?: RpcResult<"git.branches">; error?: string } | null>(() => (gitRead.has(projectId) ? { projectId, git: gitRead.get(projectId) } : null));
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    branchesFor(projectId).then(
      (git) => live && setGitOf({ projectId, git }),
      (e: unknown) => live && setGitOf({ projectId, error: e instanceof Error ? e.message : "The branches couldn't be read" }),
    );
    return () => {
      live = false;
    };
  }, [projectId, tries]);
  const read = gitOf?.projectId === projectId ? gitOf : null;
  // A read that failed says so, where it used to shimmer for good; Try again forgets the failed read kept for 30 seconds.
  if (read?.error)
    return (
      <>
        <MenuNone>{read.error}</MenuNone>
        <Row title="Try again" icon={<I.refresh size={16} />} onPick={() => (gitCache.delete(projectId), setGitOf(null), setTries((n) => n + 1))} />
      </>
    );
  const git = read?.git ?? null;
  if (!git) return <MenuNone busy>Reading the branches</MenuNone>;
  // Every branch can be found; with nothing typed only the newest show, as no one reads a list of hundreds.
  const shown = matching(git.branches, query, (b) => b.name).slice(0, query.trim() ? 60 : 14);
  if (!shown.length) return <MenuNone>{query.trim() ? "No branch by that name." : "No branches yet."}</MenuNone>;
  return shown.map((b, i) => (
    <PickRow key={b.name} lit={Boolean(query.trim()) && i === 0}>
      <Row key={b.name} title={b.name} path note={[b.name === git.current ? "this folder" : "", b.name === git.base ? "the default branch" : ""].filter(Boolean).join(" · ") || undefined} icon={<I.branch size={16} />} end={b.lastCommitAt ? rowAgo(b.lastCommitAt) : undefined} on={b.name === current || undefined} onPick={() => onPick(b.name === git.current ? undefined : b.name)} />
    </PickRow>
  ));
}

/**
  Where the session runs: this Mac, or in a server's window that server; with environments of your own, one of those. Its menu
  has this Mac, each environment with how it stands at its end (one asleep or offline greyed, still picked: the
  session starts once it wakes), then Add a computer, which opens Settings › Computers and devices at the ways to add one. A project without git,
  carrying on in a worktree and comparing models run here alone (`fixed`), so the place is then said with nothing to change.
*/
function WhereChip({ project, computers, env, onEnv, fixed }: { project: Project; computers: Computer[]; env?: Computer; onEnv: (id: string | null) => void; fixed: boolean }) {
  // In a server's window the session works on the server, so the chip names it rather than this Mac.
  const onServer = useEngine((s) => serverName(s));
  const here = onServer ?? os.Here;
  const hereIcon = onServer ? <I.server size={14} /> : <I.laptop size={14} />;
  const box = useBox(env?.id);
  if (!project.git || fixed || (onServer && !computers.length))
    return (
      <span className="lc-chip lc-home-chip" data-still>
        <ChipFace icon={hereIcon}>
          <span className="lc-home-cap">{here}</span>
        </ChipFace>
      </span>
    );
  return (
    <Pop
      label={`Where it runs: ${env?.name ?? here}. Change it`}
      menu
      triggerClass="lc-chip lc-home-chip"
      trigger={
        <ChipFace icon={env ? box ? <InstaboxMark size={14} /> : <I.server size={14} /> : hereIcon} caret>
          <span className="lc-home-cap">{env?.name ?? here}</span>
        </ChipFace>
      }
    >
      {(close) => <RunOn here={here} hereIcon={hereIcon} computers={computers} env={env} onEnv={onEnv} close={close} />}
    </Pop>
  );
}

/**
  Where in the project it works, one picker for both halves of it (they were two): this checkout, said by the branch it is on, or a
  new worktree, whose menu also has the branch it starts from. Carrying on in a worktree, or comparing models (each gets a worktree
  of its own), it says so with nothing to change; a project without git, or a session on one of your environments, says nothing.
*/
function TreeChip({ project, worktree, onWorktree, base, onBase, inWorktree, comparing, away }: { project: Project; worktree: boolean; onWorktree: (on: boolean) => void; base?: string; onBase: (b: string | undefined) => void; inWorktree?: { path: string; branch?: string }; comparing: boolean; away: boolean }) {
  if (!project.git || away) return null;
  const branch = inWorktree?.branch ?? project.branch ?? "HEAD";
  if (inWorktree || comparing)
    return (
      <span className="lc-chip lc-home-chip" data-still title={inWorktree ? `Carrying on in this worktree, on ${branch}` : `Each model works in a worktree of its own, from ${branch}`}>
        <ChipFace icon={<I.fork size={14} />}>
          <span className="lc-home-cap">{inWorktree ? branch : "A worktree each"}</span>
        </ChipFace>
      </span>
    );
  const from = base ?? branch;
  return (
    <Pop
      label={worktree ? `Where it works: a new worktree from ${from}. Change it` : `Where it works: this checkout, on ${branch}. Change it`}
      menu
      triggerClass="lc-chip lc-home-chip"
      trigger={
        <ChipFace icon={worktree ? <I.fork size={14} /> : <I.branch size={14} />} caret>
          <span className="lc-home-cap">{worktree ? "New worktree" : branch}</span>
          {worktree && from !== branch && <span className="lc-home-from">from {from}</span>}
        </ChipFace>
      }
    >
      {(close) => <TreeRows projectId={project.id} branch={branch} worktree={worktree} onWorktree={onWorktree} base={base} onBase={onBase} close={close} />}
    </Pop>
  );
}
/** Its menu: the two places, and the branches a new worktree can start from, under one field that finds a branch. */
function TreeRows({ projectId, branch, worktree, onWorktree, base, onBase, close }: { projectId: string; branch: string; worktree: boolean; onWorktree: (on: boolean) => void; base?: string; onBase: (b: string | undefined) => void; close: () => void }) {
  const [query, setQuery] = useState("");
  const q = query.trim();
  const onDefault = branch === "main" || branch === "master";
  // A press on a branch is a new worktree from it: your folder stays on the branch it is on.
  const from = (b: string | undefined) => (onBase(b), onWorktree(true), close());
  const first = () => {
    const git = gitRead.get(projectId);
    const [b] = q && git ? matching(git.branches, q, (x) => x.name) : [];
    if (b) from(b.name === git!.current ? undefined : b.name);
  };
  return (
    <div className="lc-fm">
      <MenuFind label="Search branches" value={query} onChange={setQuery} onEnter={first} />
      <PickList label="Where in the folder it works">
        {!q && (
          <>
            <PanelHead>Work in</PanelHead>
            <Row title="This folder" note={onDefault ? `Edits your folder, right on ${branch}` : `Edits your folder, on ${branch}`} icon={<I.folder size={16} />} end={branch} on={!worktree || undefined} onPick={() => (onWorktree(false), close())} />
            <Row title="A new worktree" note={`A copy of its own, from ${base ?? branch}`} icon={<I.fork size={16} />} end={worktree && base && base !== branch ? base : undefined} on={worktree || undefined} onPick={() => (onWorktree(true), close())} />
            <Sep />
          </>
        )}
        <PanelHead>A new worktree from</PanelHead>
        <BaseRows projectId={projectId} current={worktree ? (base ?? branch) : undefined} query={query} onPick={from} />
      </PickList>
    </div>
  );
}

/** Settings opens on Computers and devices at the ways to add one, with nothing picked yet. */
const addComputer = () => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "add-computer" }));
/** Settings opens there setting up `target`, a computer bots live on already, for sessions too (the page takes the word as it opens). */
const addEnvironment = (target: string) => {
  sessionStorage.setItem(ADD_ENV_KEY, target);
  window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "environments" }));
};

/** The place picker's menu: a field that finds a computer, this Mac, each of your computers (one only bots live on yet is set up for sessions first), Liner Cloud to come, and at the foot Add a computer. */
function RunOn({ here, hereIcon, computers, env, onEnv, close }: { here: string; hereIcon: ReactNode; computers: Computer[]; env?: Computer; onEnv: (id: string | null) => void; close: () => void }) {
  const [query, setQuery] = useState("");
  const picks = useComputerPicks(computers);
  const servers = useEngine((s) => s.servers);
  const onServer = useEngine((s) => Boolean(s.server));
  // One made at Instabox gets its part for sessions from its own set-up, not over the person's ssh.
  const boxes = useEngine((s) => s.instabox?.boxes);
  const botsOnly = onServer ? [] : oneEach(computers, servers).flatMap((r) => (r.server && !r.computer && !boxes?.some((b) => b.serverId === r.server!.id) ? [r.server] : []));
  const rows: { id: string; name: string; off?: boolean; go: () => void; row: ReactNode }[] = [
    { id: "here", name: here, go: () => (onEnv(null), close()), row: <Row title={here} note={onServer ? undefined : `Stops when the ${os.machine} sleeps`} icon={hereIcon} on={!env || undefined} onPick={() => (onEnv(null), close())} /> },
    ...picks.map((c) => ({ id: c.id, name: c.name, off: c.disabled, go: () => (onEnv(c.id), close()), row: <EnvRow c={c} on={env?.id === c.id} onPick={() => (onEnv(c.id), close())} /> })),
    ...botsOnly.map((s) => ({ id: s.id, name: s.name, go: () => (close(), addEnvironment(s.target)), row: <Row title={s.name} note="Only bots live there yet. Set it up for sessions" end="Bots only" icon={<I.server size={16} />} onPick={() => (close(), addEnvironment(s.target))} /> })),
    { id: "cloud", name: "Liner Cloud", off: true, go: () => {}, row: <Row title="Liner Cloud" note="A computer from us" icon={<I.cloud size={16} />} end="Soon" disabled onPick={() => {}} /> },
  ];
  const shown = matching(rows, query, (r) => r.name);
  const lit = query.trim() ? shown.find((r) => !r.off) : undefined;
  return (
    <div className="lc-fm">
      <MenuFind label="Search computers" value={query} onChange={setQuery} onEnter={() => lit?.go()} />
      <PickList label="Where it runs">
        {shown.map((r) => (
          <PickRow key={r.id} lit={r === lit}>
            {r.row}
          </PickRow>
        ))}
        {!shown.length && <MenuNone>No computer by that name.</MenuNone>}
      </PickList>
      <PickFoot>
        <Row title="Add a computer" icon={<I.plus size={16} />} onPick={() => (close(), addComputer())} />
      </PickFoot>
    </div>
  );
}

/** A computer's row: one asleep or offline is greyed and still picked, as the session starts there once it wakes. */
function EnvRow({ c, on, onPick }: { c: ReturnType<typeof useComputerPicks>[number]; on: boolean; onPick: () => void }) {
  return (
    <span className="lc-home-env" data-dim={c.dim || undefined}>
      <Row title={c.name} disabled={c.disabled} note={c.note} keepNote={c.keepNote} icon={c.icon} end={c.end} on={on || undefined} onPick={onPick} />
    </span>
  );
}
