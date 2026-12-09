/*
  Settings › Maintenance: keeps the agent tools up to date and clears what sessions leave behind. Three cards: Your tools
  (the updates the engine already looks for, with Update all, and the switches that keep work going: carrying on after a
  restart, keeping the Mac awake, and when background checks run), Clean up (the rules for deleting worktrees and Liner's
  own files, every one off until you turn it on, with what the last run freed), and What's running (the processes Liner
  started for agent tools, read every 5 seconds while the page is open, each with a Stop). The engine does the work
  (engine/src/maintenance.ts); the words and the rules' switching are in upkeep.ts, where a test reads them.
*/
import { useEffect, useState } from "react";
import type { BackgroundPolicy, CleanupReport, CleanupRules, MachineLoad, MaintenanceFailure, RunningProcess, Settings as EngineSettings } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { Select } from "@liner/components/select/select";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { I, ModelMark } from "../icons";
import { markOf, plural, since } from "../model";
import * as os from "../os";
import { LookAgain, NamedSwitch, Pop } from "../ui";
import { updates } from "../Updates";
import { Row, Section } from "./parts";
import { bytesOf, cleanStatus, cpuWords, flipRule, freedLine, isDayRule, lastRunWords, loadWords, looksForTools, MORE_RULES, ruleOn, rulesOn, stepDays, RULE_NOTES, RULE_WORDS, toolsModeFor, toolsRow, WORKTREE_RULES, type RuleKey } from "./upkeep";
import "./maintenance.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const save = (patch: Partial<EngineSettings>) => void rpc("settings.save", patch).catch(fail);

type Upkeep = { last: CleanupReport | null; running: RunningProcess[]; load: MachineLoad; failures: MaintenanceFailure[] };

/** How often What's running is read again while the page is open. */
const EVERY = 5000;

const BACKGROUND: { value: BackgroundPolicy; label: string; note: string }[] = [
  { value: "balanced", label: "Balanced", note: "Pull requests, tool checks and Security’s watch, paused while the Mac is locked." },
  { value: "always", label: "Always", note: "Pull requests, tool checks and Security’s watch, always on schedule." },
  { value: "saver", label: "Battery saver", note: "Pull requests, tool checks and Security’s watch, held on battery or when locked." },
];

const KEEP: { value: NonNullable<CleanupRules["keep"]>; label: string }[] = [
  { value: "uncommitted", label: "Uncommitted changes" },
  { value: "any-local", label: "Any local files" },
  { value: "tracked-edits", label: "Edited tracked files" },
];

/** maintenance.get, read now and every few seconds while the page is open (not while the window is hidden). */
function useUpkeep() {
  const [m, setM] = useState<Upkeep | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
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
  }, [again]);
  return { m, setM, failed, again: () => (setFailed(null), setAgain((n) => n + 1)) };
}

/**
  The rows for some rules, each its words, then a day count with − and + while a day rule is on ("Off" while it isn't),
  then its switch. Turning a day rule on starts it at its default (upkeep.ts DAY_RULES). A project's page uses these too.
*/
export function RuleRows({ rules, keys, onChange }: { rules: CleanupRules | undefined; keys: RuleKey[]; onChange: (next: CleanupRules) => void }) {
  return (
    <>
      {keys.map((k) => {
        const on = ruleOn(rules, k);
        const days = isDayRule(k) ? rules?.[k] : undefined;
        return (
          <Row key={k} title={<span className="lc-mt-rule">{RULE_WORDS[k]}</span>} note={RULE_NOTES[k]}>
            {isDayRule(k) &&
              (on && typeof days === "number" ? (
                <span className="lc-mt-days" role="group" aria-label={`${RULE_WORDS[k]} ${days} days`}>
                  <button type="button" className="l-focus" aria-label="A day fewer" disabled={days <= 1} onClick={() => onChange(stepDays(rules, k, -1))}>
                    <I.minus size={16} />
                  </button>
                  <b>{plural(days, "day")}</b>
                  <button type="button" className="l-focus" aria-label="A day more" disabled={days >= 365} onClick={() => onChange(stepDays(rules, k, 1))}>
                    <I.plus size={16} />
                  </button>
                </span>
              ) : (
                <span className="lc-mt-off">Off</span>
              ))}
            <NamedSwitch name={WORKTREE_RULES.includes(k) ? `Delete a worktree when ${RULE_WORDS[k]}` : `Delete ${RULE_WORDS[k]}`} checked={on} onCheckedChange={(v) => onChange(flipRule(rules, k, v))} />
          </Row>
        );
      })}
    </>
  );
}

/** A few tools' marks, each on a small round tile, laid over one another. */
function Marks({ ids }: { ids: string[] }) {
  if (!ids.length) return null;
  return (
    <span className="lc-mt-marks" aria-hidden>
      {ids.map((id) => (
        <span key={id} className="lc-mt-mark">
          <ModelMark kind={markOf(`${id}:`)} size={12} />
        </span>
      ))}
    </span>
  );
}

export function MaintenancePlace({ onProject }: { onProject: (id: string | null) => void }) {
  const s = useEngine((x) => x.settings);
  const u = useEngine((x) => x.updates);
  const projects = useEngine((x) => x.projects);
  const providers = useEngine((x) => x.providers);
  const threads = useEngine((x) => x.threads);
  const { m, setM, failed, again } = useUpkeep();
  const [freed, setFreed] = useState(false);
  const [more, setMore] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [stopping, setStopping] = useState<number | null>(null);

  const tools = toolsRow(u.tools);
  const rules = s.cleanup;
  // Projects with rules of their own count too: the engine cleans them even with every rule here off.
  const status = cleanStatus(rules, projects);
  const setRules = (next: CleanupRules) => save({ cleanup: next });
  const hidden = rulesOn(rules, MORE_RULES);
  const bg = BACKGROUND.find((b) => b.value === (s.background ?? "balanced")) ?? BACKGROUND[0];
  const items = m?.last?.items ?? [];
  // Projects that don't follow these rules: never cleaned, or rules of their own (Settings › Projects).
  const own = projects.filter((p) => p.cleanup === "never" || p.cleanup === "own");

  const cleanNow = () => {
    setCleaning(true);
    void rpc("maintenance.clean", {})
      .then((r) => {
        setM((x) => (x ? { ...x, last: r } : x));
        const removed = r.items.filter((i) => i.outcome === "removed").length;
        toast(r.bytes > 0 ? `Freed ${bytesOf(r.bytes)}` : removed ? `Removed ${plural(removed, "thing")}` : "Nothing to free", { description: removed ? "What it freed lists each one." : "Everything the rules look at is in use or kept." });
      })
      .catch(fail)
      .finally(() => setCleaning(false));
  };
  const stop = (p: RunningProcess) => {
    setStopping(p.pid);
    void rpc("maintenance.stop", { pid: p.pid })
      .then((r) => (r.ok ? toast(`Stopped ${nameOf(p)}`) : toast(`${nameOf(p)} had already stopped`), again()))
      .catch(fail)
      .finally(() => setStopping(null));
  };
  const nameOf = (p: RunningProcess) => providers.find((x) => x.id === p.tool)?.label ?? p.tool;
  // A process's second part: the session it works for, by its title now, else what the engine called it.
  const whatOf = (p: RunningProcess) => (p.threadId ? threads.find((t) => t.id === p.threadId)?.title : undefined) || p.label;
  const load = loadWords(m?.load, os.machine);

  return (
    <>
      <Section title="Your tools" aside={u.checkedAt ? `Checked ${since(u.checkedAt)}` : undefined} anchor="tools">
        <Row lead={tools.marks.length ? <Marks ids={tools.marks.map((t) => t.id)} /> : undefined} title={tools.title} note={tools.note}>
          {tools.due.length > 0 && (
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => updates.tool()}>
              Update all
            </button>
          )}
        </Row>
        {/* The tools' update setting (About and updates has its three choices): on is anything but Off. */}
        <Row title="Look for new versions every day" note="New models show up with them.">
          <NamedSwitch name="Look for new versions every day" checked={looksForTools(s.updateTools)} onCheckedChange={(on) => save({ updateTools: toolsModeFor(on, s.updateTools) })} />
        </Row>
        <Row title="Carry on after a restart" note="A session an update or a crash stopped picks up again.">
          <NamedSwitch name="Carry on after a restart" checked={s.continueAfterRestart ?? true} onCheckedChange={(continueAfterRestart) => save({ continueAfterRestart })} />
        </Row>
        <Row title={`Keep the ${os.machine} awake while agents work`} note="Closing the lid still puts it to sleep.">
          <NamedSwitch name={`Keep the ${os.machine} awake while agents work`} checked={s.keepAwake !== false} onCheckedChange={(keepAwake) => save({ keepAwake })} />
        </Row>
        <Row title="Background checks" note={bg.note}>
          <Segmented size="sm" value={bg.value} onValueChange={(v) => save({ background: v as BackgroundPolicy })} options={BACKGROUND.map(({ value, label }) => ({ value, label }))} aria-label="When background checks run" />
        </Row>
      </Section>

      <Section title="Clean up" aside={lastRunWords(m?.last, since) || undefined} anchor="cleanup">
        <Row title={status.title} note={status.note}>
          {items.length > 0 && (
            <button type="button" className="lc-st-link l-focus" aria-expanded={freed} onClick={() => setFreed(!freed)}>
              {freed ? "Hide" : "What it freed"}
            </button>
          )}
          {/* Nothing to clean while every rule is off; while it runs, it says so. */}
          <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={!status.active || cleaning} onClick={cleanNow}>
            {cleaning ? "Cleaning…" : "Clean up now"}
          </button>
        </Row>
        {freed && items.length > 0 && (
          <ul className="lc-mt-freed" aria-label="What the last clean-up freed">
            {items.map((it, i) => {
              const f = freedLine(it);
              return (
                <li key={`${i}:${it.name}`}>
                  <i data-tone={f.tone} aria-hidden />
                  <span className="lc-mt-freed-n">{f.name}</span>
                  <span className="lc-mt-freed-w">{f.why}</span>
                  <span className="lc-mt-freed-s">{f.size}</span>
                </li>
              );
            })}
          </ul>
        )}
        <p className="lc-mt-label">Delete a worktree when</p>
        <RuleRows rules={rules} keys={["merged", "deleted", "idleDays"]} onChange={setRules} />
        {more && (
          <>
            <RuleRows rules={rules} keys={["settledDays", "unchanged"]} onChange={setRules} />
            <Row title={<span className="lc-mt-rule">…but keep it if it has</span>}>
              <span className="lc-mt-sel">
                <Select options={KEEP} value={rules?.keep ?? "uncommitted"} onValueChange={(keep) => setRules({ ...rules, keep: keep as NonNullable<CleanupRules["keep"]> })} placeholder="Uncommitted changes" />
              </span>
            </Row>
            <p className="lc-mt-label">Delete Liner's own</p>
            <RuleRows rules={rules} keys={["snapshots", "picturesDays", "logsDays"]} onChange={setRules} />
            <Row title={<span className="lc-mt-rule">Projects with rules of their own</span>} note={own.length ? own.map((p) => `${p.name}: ${p.cleanup === "never" ? "never cleaned" : "rules of its own"}`).join(" · ") : "None. A project's page can set its own."}>
              <button type="button" className="lc-st-link l-focus" onClick={() => onProject(own.length === 1 ? own[0].id : null)}>
                Change in Projects
                <I.chevR size={14} />
              </button>
            </Row>
          </>
        )}
        <div className="lc-mt-foot">
          <button type="button" className="lc-mt-more l-focus" aria-expanded={more} onClick={() => setMore(!more)}>
            <I.chevR size={12} />
            {more ? "Fewer rules" : `More rules${hidden ? ` (${hidden} on)` : ""}`}
          </button>
          <span>One in use or with unpushed commits is always kept.</span>
        </div>
      </Section>

      <Section
        title="What's running"
        anchor="running"
        end={
          m && m.failures.length > 0 ? (
            <Pop label="Failures this week" align="end" width={340} triggerClass="lc-st-link l-focus" trigger={<>{plural(m.failures.length, "failure")} this week<I.chevR size={14} /></>}>
              {() => (
                <ul className="lc-mt-fails">
                  {[...m.failures].sort((a, b) => b.at - a.at).map((f, i) => (
                    <li key={`${f.at}:${i}`}>
                      <span>
                        {f.tool && <b>{providers.find((x) => x.id === f.tool)?.label ?? f.tool} </b>}
                        {f.words}
                      </span>
                      <small>{since(f.at)}</small>
                    </li>
                  ))}
                </ul>
              )}
            </Pop>
          ) : undefined
        }
      >
        {failed && !m ? (
          <Row title="Couldn't read what's running" note={<span role="alert">{failed}</span>}>
            <LookAgain onLook={again} />
          </Row>
        ) : !m ? (
          <Row title={<span className="l-shimmer">Looking at what runs</span>} />
        ) : m.running.length === 0 ? (
          <Row title="Nothing running" note="No agent tool Liner started is running now." />
        ) : (
          m.running.map((p) => {
            const name = nameOf(p);
            const what = whatOf(p);
            return (
              <Row
                key={p.pid}
                title={
                  <span className="lc-mt-proc">
                    {name}
                    {what && what !== name && <span> · {what}</span>}
                  </span>
                }
              >
                <span className="lc-mt-num" title="Share of the processor">
                  {cpuWords(p.cpu)}
                </span>
                <span className="lc-mt-num lc-mt-mem" title="Memory">
                  {bytesOf(p.memBytes)}
                </span>
                <span className="lc-mt-stop">
                  {p.stoppable && (
                    <button type="button" className="lc-st-link l-focus" disabled={stopping === p.pid} title="Stops this tool's process only: its session keeps its history, and your next message starts it again." aria-label={`Stop ${name}${what ? `, ${what}` : ""}`} onClick={() => stop(p)}>
                      {stopping === p.pid ? "Stopping" : "Stop"}
                    </button>
                  )}
                </span>
              </Row>
            );
          })
        )}
      </Section>
      {load && (
        <p className="lc-mt-load" role="status">
          {load}
        </p>
      )}
    </>
  );
}
