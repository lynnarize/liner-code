/*
  Settings › Maintenance: what sessions leave behind and what it takes, with the one button that clears it; how Liner Code and the agent tools update; what holds while
  agents work, with the processes Liner started for them; and the sessions you put away. Four of its rows open a page inside it: More rules, Last
  clean-up, Tool versions (AppUpdates.tsx) and What's running, and Archive (Archive.tsx) is a fifth. Every clean-up rule is off until it is turned on. The
  engine does the work (engine/src/maintenance.ts); the words and the rules' switching are in upkeep.ts, where a test reads them.
*/
import { useContext, useEffect, useState } from "react";
import type { BackgroundPolicy, CleanupReport, CleanupRules, MachineLoad, MaintenanceFailure, RunningProcess, StorageRoom } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { ModelMark } from "../icons";
import { markOf, plural, since } from "../model";
import * as os from "../os";
import { ConfirmDialog } from "../system";
import { UnfoldRows } from "../ui";
import { ToolVersions, UpdatesSection } from "./AppUpdates";
import { ArchivePlace } from "./Archive";
import { useDefaults } from "./defaults";
import { ActionRow, ChoiceRow, FactRow, OpenRow, Picture, Row, SearchIn, Section, SettingChoice, SettingSwitch, SmallButton, SwitchRow, useInsideName } from "./parts";
import { ARCHIVE_PAGE, FREED_PAGE, RULES_PAGE, RUNNING_PAGE, VERSIONS_PAGE } from "./places";
import { fail, save } from "./shared";
import { bytesOf, cleanStatus, cpuWords, dayChoices, FIRST_RULES, flipRule, freeAsk, freedLine, freeLabel, isDayRule, lastRunWords, loadWords, MORE_RULES, ruleOn, rulesOn, RULE_WORDS, runningWords, setDays, WORKTREE_RULES, type RuleKey } from "./upkeep";
import "./maintenance.css";

type Upkeep = { last: CleanupReport | null; running: RunningProcess[]; load: MachineLoad; failures: MaintenanceFailure[] };

/** How often what runs is read again while it is shown. */
const EVERY = 5000;

/** maintenance.get, read now and every few seconds while it is shown (not while the window is hidden). A search, which draws every page, asks for nothing: it lists what runs and reads the Mac's load. */
function useUpkeep() {
  const [m, setM] = useState<Upkeep | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const searching = Boolean(useContext(SearchIn));
  useEffect(() => {
    if (searching) return;
    let live = true;
    const read = () => {
      if (document.hidden) return;
      void rpc("maintenance.get", {})
        .then((r) => live && (setM(r), setFailed(null)))
        .catch((e) => live && setFailed(e instanceof Error ? e.message : String(e)));
    };
    read();
    const t = setInterval(read, EVERY);
    return () => ((live = false), clearInterval(t));
  }, [again, searching]);
  return { m, failed, again: () => (setFailed(null), setAgain((n) => n + 1)) };
}

/**
  The rows for some rules: a switch, or for one that counts days a choice of how many. A project's page uses these too, with rules of its own.
  `first`: the rules as they start, so one that differs can be put back by itself.
*/
export function RuleRows({ rules, keys, onChange, first }: { rules: CleanupRules | undefined; keys: RuleKey[]; onChange: (next: CleanupRules) => void; first?: CleanupRules | null }) {
  return (
    <>
      {keys.map((k) => {
        const words = { ...RULE_WORDS[k], words: "clean up cleanup tidy worktree worktrees space" };
        const on = ruleOn(rules, k);
        const back = first && on !== ruleOn(first, k) ? () => onChange(flipRule(rules, k, !on)) : undefined;
        if (!isDayRule(k)) return <SwitchRow key={k} {...words} checked={on} onChange={(v) => onChange(flipRule(rules, k, v))} back={back} />;
        const days = on ? rules?.[k] : null;
        return <ChoiceRow key={k} {...words} value={String(days ?? 0)} options={[{ value: "0", label: "Never" }, ...dayChoices(days).map((n) => ({ value: String(n), label: `After ${plural(n, "day")}` }))]} onPick={(v) => onChange(setDays(rules, k, Number(v) || null))} back={back} />;
      })}
    </>
  );
}

/** One reading of the disk at a time, shared by whoever asks while it goes on: a large worktree takes a while. */
let measuring: Promise<StorageRoom> | null = null;
const measure = () => (measuring ??= rpc("maintenance.room", {}).finally(() => void (measuring = null)));

/** Its picture, which a search has no use for, so a letter in the search field measures nothing. */
const StorageBar = (p: { onFreed: () => void }) => (useContext(SearchIn) ? null : <Storage {...p} />);

/** What Liner keeps for sessions and what each kind of it takes, as one bar, and the button that frees what can go. */
function Storage({ onFreed }: { onFreed: () => void }) {
  const [room, setRoom] = useState<StorageRoom | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const rules = useEngine((x) => JSON.stringify(x.settings.cleanup));
  // Measured as the page opens, and again when a rule changes or something was cleared: a large worktree takes a moment.
  useEffect(() => {
    let live = true;
    void measure().then(
      (r) => live && (setRoom(r), setFailed(null)),
      (e) => live && setFailed(e instanceof Error ? e.message : String(e)),
    );
    return () => void (live = false);
  }, [n, rules]);
  const free = async (asked: StorageRoom) => {
    setBusy(true);
    try {
      const byRules = await rpc("maintenance.clean", {});
      // Of the sessions put away, the worktrees the question was about and no others.
      const away = await rpc("worktrees.clean", { sizes: true, only: asked.free.away ?? [] });
      const bytes = byRules.bytes + (away.bytes ?? 0);
      const gone = byRules.items.filter((i) => i.outcome === "removed").length + away.removed;
      toast(bytes > 0 ? `Freed ${bytesOf(bytes)}` : gone ? `Removed ${plural(gone, "thing")}` : "Nothing to free", { description: gone ? "Their branches stay, with every commit." : "Everything is in use or kept." });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
      setN((x) => x + 1);
      onFreed();
    }
  };
  const parts = room
    ? [
        { id: "trees", label: "Worktrees", bytes: room.worktrees },
        { id: "undo", label: "Undo", bytes: room.snapshots },
        { id: "pictures", label: "Pictures", bytes: room.pictures },
        { id: "logs", label: "Logs", bytes: room.logs },
      ]
    : [];
  const sum = parts.reduce((a, p) => a + p.bytes, 0);
  const some = Boolean(room && (room.free.bytes || room.free.worktrees || room.free.others));
  return (
    <Picture>
      <div className="lc-disk-h">
        {failed ? <span role="alert">{failed}</span> : room ? <b>{bytesOf(sum)}</b> : <b className="l-shimmer">Measuring</b>}
        <SmallButton main={some} disabled={!some || busy} busy={busy} onClick={() => setAsking(true)}>
          {busy ? "Cleaning up" : room ? freeLabel(room) : "Free space"}
        </SmallButton>
      </div>
      <div className="lc-disk-bar" role="img" aria-label={parts.map((p) => `${p.label} ${bytesOf(p.bytes)}`).join(", ") || "Measuring"}>
        {sum > 0 && parts.filter((p) => p.bytes > 0).map((p) => <i key={p.id} data-kind={p.id} style={{ flexGrow: p.bytes }} />)}
      </div>
      <div className="lc-disk-l">
        {parts.map((p) => (
          <span key={p.id}>
            <i data-kind={p.id} aria-hidden />
            {p.label}
            <small>{bytesOf(p.bytes)}</small>
          </span>
        ))}
      </div>
      {asking && room && <ConfirmDialog {...freeAsk(room)} confirm={freeLabel(room)} keep="Leave it" onConfirm={(done) => done(() => void free(room))} onClose={() => setAsking(false)} />}
    </Picture>
  );
}

const KEEP: { value: NonNullable<CleanupRules["keep"]>; label: string }[] = [
  { value: "uncommitted", label: "Uncommitted changes" },
  { value: "any-local", label: "Any local files" },
  { value: "tracked-edits", label: "Edited tracked files" },
];

/** More rules, a page inside: the other worktree rules, what keeps one, Liner's own files, and the projects that go by rules of their own. */
function MoreRules({ onProject }: { onProject: (id: string | null) => void }) {
  const rules = useEngine((x) => x.settings.cleanup);
  const projects = useEngine((x) => x.projects);
  const first = useDefaults();
  const put = (cleanup: CleanupRules) => save({ cleanup });
  // Projects that don't follow these rules: never cleaned, or rules of their own (Settings › Projects and git).
  const own = projects.filter((p) => p.cleanup === "never" || p.cleanup === "own");
  return (
    <>
      <Section title="Copies">
        <RuleRows rules={rules} keys={MORE_RULES.filter((k) => WORKTREE_RULES.includes(k))} onChange={put} first={first?.cleanup ?? (first ? {} : null)} />
        <ChoiceRow title="But keep one with" note="What is in it says whether it stays." value={rules?.keep ?? "uncommitted"} options={KEEP} onPick={(keep) => put({ ...rules, keep })} back={(rules?.keep ?? "uncommitted") === "uncommitted" ? undefined : () => put({ ...rules, keep: undefined })} />
        <OpenRow title="Projects with their own rules" note={own.length ? own.map((p) => `${p.name}: ${p.cleanup === "never" ? "never cleaned" : "its own"}`).join(", ") : "A project's page can set its own."} value={own.length || "None"} onOpen={() => onProject(own.length === 1 ? own[0].id : null)} />
      </Section>
      <Section title="Liner’s own files">
        <RuleRows rules={rules} keys={MORE_RULES.filter((k) => !WORKTREE_RULES.includes(k))} onChange={put} first={first?.cleanup ?? (first ? {} : null)} />
      </Section>
    </>
  );
}

/** Last clean-up, a page inside: each thing it looked at, what became of it and why. */
function Freed() {
  useInsideName("Last clean-up");
  const { m } = useUpkeep();
  const items = m?.last?.items ?? [];
  return (
    <Section title={m?.last ? lastRunWords(m.last, since).replace(/\.$/, "") : "Last clean-up"}>
      {m && !items.length && <FactRow title="Nothing to list" note="Everything the rules look at is in use or kept." />}
      {items.map((it, i) => {
        const f = freedLine(it);
        return <FactRow key={`${i}:${it.name}`} title={f.name} note={f.why} fact={f.size} />;
      })}
    </Section>
  );
}

/** What's running, a page inside: the processes Liner started for agent tools, each with a Stop, and what failed this week. */
function Running() {
  const providers = useEngine((x) => x.providers);
  const threads = useEngine((x) => x.threads);
  const { m, failed, again } = useUpkeep();
  const [stopping, setStopping] = useState<number | null>(null);
  // The id is compared as it came: only one with no tool of that id is shown, and what is shown goes through the dictionary.
  const nameOf = (p: Pick<RunningProcess, "tool">) => providers.find((x) => x.id === p.tool)?.label ?? p.tool;
  // A process's second part: the session it works for, by its title now, else what the engine called it.
  const whatOf = (p: RunningProcess) => (p.threadId ? threads.find((t) => t.id === p.threadId)?.title : undefined) || p.label;
  const stop = (p: RunningProcess) => {
    setStopping(p.pid);
    void rpc("maintenance.stop", { pid: p.pid })
      .then((r) => (r.ok ? toast(`Stopped ${nameOf(p)}`) : toast(`${nameOf(p)} had already stopped`), again()))
      .catch(fail)
      .finally(() => setStopping(null));
  };
  const load = loadWords(m?.load, os.machine);
  return (
    <>
      <Section title="Now">
        {failed && !m ? (
          <ActionRow title="Couldn't read what's running" note={<span role="alert">{failed}</span>} action="Look again" onAct={again} />
        ) : !m ? (
          <Row title={<span className="l-shimmer">Looking at what runs</span>} />
        ) : m.running.length === 0 ? (
          <FactRow title="Nothing running" note="No agent tool Liner started is running now." />
        ) : (
          <UnfoldRows className="lc-st-unrows">
            {m.running.map((p) => {
              const name = nameOf(p);
              const what = whatOf(p);
              return (
                <Row key={p.pid} lead={<ModelMark kind={markOf(`${p.tool}:`)} size={18} />} title={name} note={what && what !== name ? what : undefined}>
                  <span className="lc-st-fact lc-mt-num" title="Share of the processor">
                    {cpuWords(p.cpu)}
                  </span>
                  <span className="lc-st-fact lc-mt-num" title="Memory">
                    {bytesOf(p.memBytes)}
                  </span>
                  <span className="lc-mt-stop">
                    {p.stoppable && (
                      <SmallButton label={`Stop ${name}${what ? `, ${what}` : ""}`} disabled={stopping === p.pid} onClick={() => stop(p)}>
                        {stopping === p.pid ? "Stopping" : "Stop"}
                      </SmallButton>
                    )}
                  </span>
                </Row>
              );
            })}
          </UnfoldRows>
        )}
        <FactRow title="What Stop does" note={<span className="lc-st-whole">It stops that tool’s process only. Its session keeps its history, and your next message starts it again.</span>} />
      </Section>
      {load && (
        <Section title={`This ${os.machine}`}>
          <FactRow title="Right now" note={<span className="lc-st-whole">{load}</span>} />
        </Section>
      )}
      {m && m.failures.length > 0 && (
        <Section title="Failed this week">
          {[...m.failures]
            .sort((a, b) => b.at - a.at)
            .map((f, i) => (
              <FactRow key={`${f.at}:${i}`} title={f.tool ? nameOf({ tool: f.tool }) : "Liner Code"} note={<span className="lc-st-whole">{f.words}</span>} fact={since(f.at)} />
            ))}
        </Section>
      )}
    </>
  );
}

export function MaintenancePlace({ open, onOpen, onProject, onSession }: { open: string | null; onOpen: (id: string | null) => void; onProject: (id: string | null) => void; onSession?: (threadId: string) => void }) {
  if (open === ARCHIVE_PAGE) return <ArchivePlace onOpen={onSession} />;
  if (open === RULES_PAGE) return <MoreRules onProject={onProject} />;
  if (open === FREED_PAGE) return <Freed />;
  if (open === RUNNING_PAGE) return <Running />;
  if (open === VERSIONS_PAGE) return <ToolVersions />;
  return <Main onOpen={onOpen} />;
}

function Main({ onOpen }: { onOpen: (id: string) => void }) {
  const rules = useEngine((x) => x.settings.cleanup);
  const projects = useEngine((x) => x.projects);
  const providers = useEngine((x) => x.providers);
  const archived = useEngine((x) => x.threads.filter((t) => t.archived).length);
  const first = useDefaults();
  const { m, again } = useUpkeep();
  // Projects with rules of their own count too: the engine cleans them even with every rule here off.
  const status = cleanStatus(rules, projects);
  const more = rulesOn(rules, MORE_RULES);
  const load = loadWords(m?.load, os.machine);
  return (
    <>
      <Section title="Storage" anchor="storage">
        <StorageBar onFreed={again} />
        {load && m?.load.warn === "disk" && <FactRow title="Little room left" note={<span className="lc-st-whole">{load}</span>} />}
        <RuleRows rules={rules} keys={FIRST_RULES} onChange={(cleanup) => save({ cleanup })} first={first?.cleanup ?? (first ? {} : null)} />
        <OpenRow title="More rules" note="Undo points, pictures and logs too." to={RULES_PAGE} value={more ? `${more} on` : "Off"} onOpen={() => onOpen(RULES_PAGE)} />
        <UnfoldRows className="lc-st-unrows">
          {status.active && <FactRow key="on" title="Cleans up by itself" note="Every hour, and once a session is deleted." words="clean up tidy" />}
          {m?.last && <OpenRow key="last" title="Last clean-up" note={lastRunWords(m.last, since)} words="what it freed clean up" value={m.last.items.length || undefined} onOpen={() => onOpen(FREED_PAGE)} />}
        </UnfoldRows>
      </Section>
      <UpdatesSection onVersions={() => onOpen(VERSIONS_PAGE)} />
      <Section title="While agents work" anchor="running">
        <SettingSwitch title={`Keep the ${os.machine} awake`} note="Closing the lid still sleeps it." words="sleep lid" keys="keepAwake" read={(s) => s.keepAwake !== false} />
        <SettingSwitch title="Carry on after a restart" note="Stopped sessions pick up again." words="crash update lost connection" keys="continueAfterRestart" read={(s) => s.continueAfterRestart ?? true} />
        <SettingChoice<BackgroundPolicy>
          title="Background checks"
          note="Pull requests, tools and Security’s watch."
          words="battery saver locked balanced always"
          keys="background"
          read={(s) => s.background ?? "balanced"}
          options={[
            { value: "balanced", label: "Balanced", hint: `Paused while the ${os.machine} is locked` },
            { value: "always", label: "Always", hint: "Always on schedule" },
            { value: "saver", label: "Battery saver", hint: "Held on battery or when locked" },
          ]}
        />
        {load && m?.load.warn !== "disk" && <FactRow title={`This ${os.machine} now`} note={<span className="lc-st-whole">{load}</span>} />}
        <OpenRow title="What’s running" note={m ? runningWords(m.running, (t) => providers.find((x) => x.id === t)?.label ?? t) : "What Liner started for agents."} to={RUNNING_PAGE} value={m?.running.length ?? ""} onOpen={() => onOpen(RUNNING_PAGE)} />
      </Section>
      <Section title="Archive" anchor="archive">
        <OpenRow title="Archived sessions" note="Bring one back any time." to={ARCHIVE_PAGE} value={archived} onOpen={() => onOpen(ARCHIVE_PAGE)} />
      </Section>
    </>
  );
}
