/*
  Settings › Projects and git, Code hosts and Commits and pull requests: where your code lives, each host a row that says how it stands and opens a page of
  its own (each tool found on this Mac, asked again with Look again), Linear beside them, and how commits, branches, merges and pull requests are
  written. The engine asks the tools (engine/src/sourcecontrol.ts); only GitHub and Linear fill the Pull requests and Issues lists in this
  build, so the other hosts say so once they're found. A Bitbucket or Linear key goes to the keychain like a model's key,
  and the engine keeps it in memory: what comes back is a name or its last four characters, never the key.
*/
import { useContext, useEffect, useState, type ReactNode } from "react";
import type { ScmTool, ScmTokenId } from "@contracts";
import { hostOn, scmKey, scmSettings, trackerOn } from "@contracts";
import { tr } from "../lang.ts";
import { toast } from "@liner/components/toast/toast";
import { bridge, keyRefused } from "../bridge";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import * as os from "../os";
import { ScmIcon, SCM_NAME, type ScmMark } from "../scm-icons";
import { takeFocus, Unfold } from "../ui";
import { TwoPress } from "../system";
import { useSetting } from "./defaults";
import { ActionRow, CHOICE_W, ChoiceRow, FactRow, HostTile, Mono, OpenRow, Row, SearchIn, Section, SettingChoice, SettingSwitch, SmallButton, SwitchRow } from "./parts";
import { BITBUCKET_PAGE, GITHUB_PAGE, GITLAB_PAGE, HOSTS_PAGE, LINEAR_PAGE } from "./places";
import { fail, save } from "./shared";
import "./source-control.css";

/** A hint's `code` spans, as the engine writes them, drawn in mono. */
function Hint({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <>
      {text.split("`").map((part, i) => (i % 2 ? <Mono key={i}>{part}</Mono> : <span key={i}>{part}</span>))}
    </>
  );
}

const REFRESH: { value: string; label: string }[] = [
  { value: "60", label: "Every minute" },
  { value: "120", label: "Every 2 minutes" },
  { value: "300", label: "Every 5 minutes" },
  { value: "900", label: "Every 15 minutes" },
  { value: "0", label: "Only when opened" },
];

/** The hosts Liner Code only finds and lists in this build, each with the commands it looks for. */
const OTHERS = { gitlab: "glab", azure: "az", forgejo: "fj or tea", origin: "origin" } as const;
type Other = keyof typeof OTHERS;

/** A key field in a row's end, for Bitbucket's app password or Linear's API key: Save checks it with the engine first. */
function KeyField({ id, onDone }: { id: ScmTokenId; onDone: () => void }) {
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    const key = v.trim();
    if (!key || busy) return;
    // On a server's window the key would reach the server's engine before the keychain refused it: refused first, here.
    const no = keyRefused();
    if (no) return fail(new Error(no));
    setBusy(true);
    try {
      // The engine takes it first (Linear's is checked with Linear), then the keychain keeps it for the next launch.
      await rpc("sourcecontrol.setToken", { id, token: key });
      try {
        await bridge.keychainSet(`key:${scmKey(id)}`, key);
      } catch (e) {
        await rpc("sourcecontrol.clearToken", { id }).catch(() => {});
        throw e;
      }
      toast.success(`Key saved in ${os.keyStore()}`);
      onDone();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="lc-at-typed">
      <input className="lc-input" type="password" ref={takeFocus} value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => (e.key === "Enter" ? void go() : e.key === "Escape" ? (e.preventDefault(), onDone()) : undefined)} placeholder={id === "linear" ? "lin_api_…" : "App password"} spellCheck={false} autoComplete="off" aria-label={id === "linear" ? "Linear API key" : "Bitbucket app password"} />
      <SmallButton onClick={onDone}>Cancel</SmallButton>
      <SmallButton main disabled={!v.trim() || busy} onClick={() => void go()}>
        {busy ? "Checking" : "Save"}
      </SmallButton>
    </span>
  );
}

const forget = async (id: ScmTokenId) => {
  try {
    await bridge.keychainSet(`key:${scmKey(id)}`, null);
    await rpc("sourcecontrol.clearToken", { id });
    toast.success("Key removed");
  } catch (e) {
    fail(e);
  }
};

/** Who gh is signed in as, blurred until it's clicked: a screen share or a capture shouldn't show it by accident. */
function Account({ name }: { name: string }) {
  const [shown, setShown] = useState(false);
  return shown ? (
    <span>Signed in as {name}</span>
  ) : (
    <span>
      Signed in as{" "}
      <button type="button" className="lc-sc-blur l-focus" onClick={() => setShown(true)} aria-label="Show the account">
        {name}
      </button>{" "}
      · click to show
    </span>
  );
}

/** The tools for code and issues as the engine finds them, read as the page opens and again when a key comes or goes. `look` asks each again. */
function useScm() {
  const keys = useEngine((x) => x.keys);
  const [tools, setTools] = useState<ScmTool[] | null>(null);
  const [looking, setLooking] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const look = (force: boolean) => {
    setLooking(true);
    void rpc("sourcecontrol.scan", { force })
      .then((t) => (setTools(t), setFailed(null)))
      .catch((e) => setFailed(e instanceof Error ? e.message : String(e)))
      .finally(() => setLooking(false));
  };
  // A key added or removed (here or in another window) is a tool to look at again.
  const keyed = keys.filter((k) => k.startsWith("scm.")).sort().join(",");
  // A search draws this page too and asks nothing: the look runs each tool.
  const searching = Boolean(useContext(SearchIn));
  useEffect(() => void (!searching && look(false)), [keyed, searching]);
  /** What a host's line says before anything is known of it: that it is asked, or that asking failed. */
  const wait = failed && !looking ? "Couldn’t look." : "Looking…";
  return { tools, looking, look, failed, wait, tool: (id: ScmTool["id"]) => tools?.find((t) => t.id === id) };
}
/** The way to look again. After a look that failed it says so, whole, and why; a host's page has it only then (`only`), as nothing else there says what to do. */
function LookRow({ looking, look, failed, only }: Pick<ReturnType<typeof useScm>, "looking" | "look" | "failed"> & { only?: boolean }) {
  if (only && !failed) return null;
  return <ActionRow title={failed ? "Couldn’t look" : "Look again"} note={failed ? <span className="lc-st-whole" data-tone="warn" role="alert">{tr(failed)}</span> : "Asks each of them again."} words="refresh code hosts look again" action={looking ? "Looking" : failed ? "Look again" : "Look"} disabled={looking} onAct={() => look(true)} />;
}
/** Your own projects, and how many of them are on GitHub. */
function useProjectCounts() {
  const projects = useEngine((x) => x.projects).filter((p) => !p.kind && !p.demoFor);
  return { all: projects.length, github: projects.filter((p) => p.remote).length };
}

const Mark = ({ id }: { id: ScmMark }) => (
  <HostTile mono label={SCM_NAME[id]}>
    <ScmIcon id={id} />
  </HostTile>
);

/** Code hosts: each a row that opens its page. One that isn't set up has its button say so; Git itself is a row only while it is missing, or as a fact at the end. */
export function HostsGroup({ onOpen }: { onOpen: (id: string) => void }) {
  const s = useEngine((x) => x.settings);
  const scm = useScm();
  const { tools, wait, tool } = scm;
  const git = tool("git");
  /** How a host stands, in a few words; its page says who is signed in and how to get it. */
  const line = (t: ScmTool | undefined, on: boolean) => (!tools ? wait : !t?.found ? "Not set up." : t.signedIn === false ? "Signed out." : !on ? "Off." : t.signedIn ? "Signed in." : "Found.");
  const host = (id: ScmMark, page: string, t: ScmTool | undefined, on: boolean, words: string) => {
    const row = { lead: <Mark id={id} />, title: SCM_NAME[id], note: line(t, on), words };
    return tools && !(t?.found && t.signedIn !== false) ? <ActionRow key={id} {...row} action="Set up" onAct={() => onOpen(page)} /> : <OpenRow key={id} {...row} to={page} onOpen={() => onOpen(page)} />;
  };
  const lin = tool("linear");
  return (
    <Section title="Code hosts" anchor="hosts">
      {git && !git.found && <FactRow lead={<Mark id="git" />} title="Git is missing" note={<span className="lc-st-whole" data-tone="warn">Undo, worktrees and branches need it. <Hint text={tr(git.how)} /></span>} />}
      {host("github", GITHUB_PAGE, tool("github"), hostOn(s, "github"), "gh source control pull requests issues refresh")}
      {host("gitlab", GITLAB_PAGE, tool("gitlab"), hostOn(s, "gitlab"), "glab source control")}
      {host("bitbucket", BITBUCKET_PAGE, tool("bitbucket"), true, "token app password source control")}
      {lin?.signedIn ? <OpenRow lead={<Mark id="linear" />} title="Linear" note={trackerOn(s, "linear") ? "Its issues in your Inbox." : "Off."} to={LINEAR_PAGE} onOpen={() => onOpen(LINEAR_PAGE)} /> : <ActionRow lead={<Mark id="linear" />} title="Linear" note="Its issues in your Inbox." words="issue tracker key" action="Connect" onAct={() => onOpen(LINEAR_PAGE)} />}
      <OpenRow lead={<HostTile><I.more size={18} /></HostTile>} title="More hosts" note="Azure DevOps, Forgejo and Origin." to={HOSTS_PAGE} onOpen={() => onOpen(HOSTS_PAGE)} />
      {git?.found && <FactRow lead={<Mark id="git" />} title="Git" note="Undo, worktrees and branches need it." fact={git.version ? <Mono>{git.version}</Mono> : "In use"} />}
      <LookRow {...scm} />
    </Section>
  );
}

/** GitHub's page: who gh is signed in as, whether Liner Code uses it, its issues, and how often its lists are read again. */
export function GithubPage() {
  const s = useEngine((x) => x.settings);
  const scm = useScm();
  const { tools, wait, tool } = scm;
  const counts = useProjectCounts();
  const gh = tool("github");
  const ready = Boolean(gh?.found && gh.signedIn);
  return (
    <>
      <Section>
        <FactRow lead={<Mark id="github" />} title="GitHub" note={!tools ? wait : ready && gh?.account ? <Account name={gh.account} /> : <span className="lc-st-whole"><Hint text={tr(gh?.how)} /></span>} fact={gh?.found ? <Mono>{`gh ${gh.version ?? ""}`.trim()}</Mono> : undefined} />
        <LookRow {...scm} only />
        <ActionRow title={ready ? "Sign in again" : "Sign in"} note="With gh auth login, in the Terminal." action="Sign in" main={Boolean(gh?.found) && !ready} disabled={!gh?.found} onAct={() => bridge.runInTerminal("gh auth login")} />
        <SwitchRow title="Use GitHub" note="For pull requests and issues." checked={Boolean(gh?.found) && hostOn(s, "github")} disabled={!gh?.found} off={!gh?.found} onChange={(on) => save({ hosts: { ...s.hosts, github: on } })} />
        <SwitchRow title="Issues in your Inbox" note={ready ? "Through the same sign-in." : "Once gh is signed in."} checked={ready && trackerOn(s, "github")} disabled={!ready} off={!ready} onChange={(on) => save({ trackers: { ...s.trackers, github: on } })} />
        <SettingChoice title="Refresh" note="Pull requests and issues, while open." keys="worklistRefresh" read={(x) => ((n) => (REFRESH.some((r) => r.value === n) ? n : "120"))(String(scmSettings(x).worklistRefresh))} write={(v) => ({ worklistRefresh: Number(v) })} options={REFRESH} />
        <FactRow title="Projects on GitHub" note="Of the ones here." fact={`${counts.github} of ${counts.all}`} />
      </Section>
    </>
  );
}

/** One host Liner Code only finds: how it stands or how to get it, and whether to use it. */
function OtherHost({ id, t, waiting }: { id: Other; t?: ScmTool; /** Nothing is known of it yet, and why. */ waiting?: string }) {
  const s = useEngine((x) => x.settings);
  const cmd = t?.found && id === "forgejo" ? (t.path?.split(/[\\/]/).pop() ?? OTHERS[id]) : OTHERS[id];
  const how = <span className="lc-st-whole">{t?.found && t.signedIn && t.account ? <>Signed in as {t.account}. </> : null}<Hint text={tr(t?.how)} /></span>;
  // One that isn't found has no switch to move: its line says how to get it.
  if (waiting || !t?.found) return <FactRow lead={<Mark id={id} />} title={SCM_NAME[id]} note={waiting ?? how} fact={waiting ? undefined : <Mono>{cmd}</Mono>} />;
  return <SwitchRow lead={<Mark id={id} />} title={<>{SCM_NAME[id]} <Mono>{[cmd, t.version].filter(Boolean).join(" ")}</Mono></>} note={how} checked={hostOn(s, id)} onChange={(on) => save({ hosts: { ...s.hosts, [id]: on } })} />;
}
/** GitLab's page, and the page of the hosts fewer people use. */
export function OtherHostsPage({ ids }: { ids: Other[] }) {
  const scm = useScm();
  const { tools, wait, tool } = scm;
  return (
    <Section>
      {ids.map((id) => (
        <OtherHost key={id} id={id} t={tool(id)} waiting={tools ? undefined : wait} />
      ))}
      <LookRow {...scm} only />
    </Section>
  );
}

/** A host or tracker Liner Code reaches with a key of yours: the key, given or taken away, and what it is for. */
export function KeyedPage({ id }: { id: ScmTokenId }) {
  const s = useEngine((x) => x.settings);
  const scm = useScm();
  const { tools, wait, tool } = scm;
  const [typing, setTyping] = useState(false);
  const t = tool(id);
  const linear = id === "linear";
  const what: ReactNode = linear ? "Make one in Linear. It goes only to linear.app." : "An app password, kept in your keychain.";
  return (
    <Section>
      <Row lead={<Mark id={id} />} title={linear ? "API key" : "App password"} note={!tools ? wait : t?.signedIn ? <>Saved. <Mono>{t.account ?? ""}</Mono></> : what}>
        {typing ? (
          <KeyField id={id} onDone={() => setTyping(false)} />
        ) : t?.signedIn ? (
          <TwoPress size="sm" sure="Remove the key?" onConfirm={() => void forget(id)}>
            Remove
          </TwoPress>
        ) : (
          <SmallButton main disabled={!tools} onClick={() => setTyping(true)}>
            Add
          </SmallButton>
        )}
      </Row>
      <LookRow {...scm} only />
      {linear ? (
        <SwitchRow title="Use Linear" note="Your teams’ issues, in your Inbox." checked={Boolean(t?.signedIn) && trackerOn(s, "linear")} disabled={!t?.signedIn} off={!t?.signedIn} onChange={(on) => save({ trackers: { ...s.trackers, linear: on } })} />
      ) : (
        <FactRow title="Pull requests from Bitbucket" note={t?.signedIn ? <span className="lc-st-whole"><Hint text={tr(t.how)} /></span> : "They come later."} />
      )}
    </Section>
  );
}

/** Commits and pull requests: how they are written, what Merge does, and what happens by itself. */
export function CommitsGroup() {
  const s = useEngine((x) => x.settings);
  const c = scmSettings(s);
  const [words, setWords] = useState(s.commitInstructions ?? "");
  useEffect(() => setWords(s.commitInstructions ?? ""), [s.commitInstructions]);
  return (
    <Section title="Commits and pull requests" anchor="commits">
      <SettingChoice title="Commit messages" note="How they are written." words="style conventional commits template" keys="commitStyle" read={(x) => scmSettings(x).commitStyle} options={[{ value: "repo", label: "Like the repository", hint: "As its recent commits read" }, { value: "conventional", label: "Conventional", hint: "feat: …, fix: …" }, { value: "custom", label: "Your own words…" }]} />
      <Unfold open={c.commitStyle === "custom"} className="lc-st-unrows">
        <Row title="Your words" note="Told to the agent for each commit." below>
          <textarea className="lc-input lc-sc-words" rows={3} value={words} onChange={(e) => setWords(e.target.value)} onBlur={() => words !== (s.commitInstructions ?? "") && save({ commitInstructions: words })} placeholder="Start with the ticket number, then what changed." maxLength={2000} aria-label="How commit messages are written, in your words" />
        </Row>
      </Unfold>
      <SettingChoice title="Merge" note="What the button does." words="default merge method pull request" keys="mergeMethod" read={(x) => scmSettings(x).mergeMethod} options={[{ value: "merge", label: "Merge commit" }, { value: "squash", label: "Squash" }, { value: "rebase", label: "Rebase" }]} />
      <PrefixRow />
      <SettingSwitch title="Pull request template" note="Use the repository’s." words="follow pull request templates" keys="followPrTemplates" read={(x) => scmSettings(x).followPrTemplates} />
      <SettingSwitch title="Keep main up to date" note="Pulls while you have no changes." words="keep the default branch pulled fast-forward" keys="autoPull" read={(x) => x.autoPull === true} />
      <SettingSwitch title="Scan new pull requests" note={c.scanNewPrs ? "Read-only, at most 10 a day. Uses your plan." : "Finds problems. Uses your plan."} words="security scan tokens" keys="scanNewPrs" read={(x) => scmSettings(x).scanNewPrs} />
    </Section>
  );
}

const OWN = "own…";
/** What a new branch's name starts with: Liner's, the one you wrote, or another, typed in the box's place. It always ends in / or -. */
function PrefixRow() {
  const prefix = useSetting("branchPrefix", (s) => s.branchPrefix || "liner/");
  const [typing, setTyping] = useState(false);
  const row = { title: "Branch prefix", note: "For new branches.", words: "branch names start with worktree pull request" };
  if (typing) {
    const keep = (text: string) => {
      const v = text.trim().replace(/\s+/g, "-");
      setTyping(false);
      const next = !v ? prefix.value : /[/-]$/.test(v) ? v : `${v}/`;
      if (next !== prefix.value) prefix.set(next);
    };
    return (
      <Row {...row}>
        <input className="lc-input lc-mono lc-sc-prefix" style={{ width: CHOICE_W }} autoFocus onFocus={(e) => e.currentTarget.select()} defaultValue={prefix.value} spellCheck={false} aria-label="Branch names start with" onBlur={(e) => keep(e.target.value)} onKeyDown={(e) => (e.key === "Enter" ? e.currentTarget.blur() : e.key === "Escape" ? (e.preventDefault(), setTyping(false)) : undefined)} />
      </Row>
    );
  }
  return <ChoiceRow {...row} back={prefix.back} value={prefix.value} options={[...new Set(["liner/", prefix.value])].map((v) => ({ value: v, label: v })).concat({ value: OWN, label: "Your own…" })} onPick={(v) => (v === OWN ? setTyping(true) : prefix.set(v))} />;
}
