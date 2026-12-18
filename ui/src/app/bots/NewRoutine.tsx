/*
  New routine, in the app's dialog, opened by Add on a bot's Routines card: what the bot should do, a title, and When (every
  day, every weekday or one weekday at a time, every few hours, once, or when a check says so: a build that fails, a pull
  request that opens, or a command of your own, shown back as it will run). Under More: what happens at a plan limit, after
  the Mac was off, and the weekly cap. Opened on a routine it changes it, with Run now and Remove. The engine has the last
  word: what it refuses is said here, not in a toast that hides the form.
*/
import { useMemo, useState } from "react";
import type { Bot, BotRoutine } from "@contracts";
import { WAKE_ROUTINE_WEEK } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { codeProjects } from "../model";
import { Dialog, TwoPress } from "../system";
import { serverName } from "./server-words";
import { appZone, zoned } from "./zone";
import { CHECK_MINUTES, commandLine, EVERY_HOURS, formOf, isCheck, needsProject, newForm, ROUTINE_CAPS, routineWeek, splitCommand, titleFrom, tokenWords, whenOf, whenWords, type RoutineForm, type WhenPick } from "./wake-words";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** The When choices, in the pop-up's order: times first, then the checks. */
const PICKS: { value: Exclude<WhenPick, "keep">; label: string }[] = [
  { value: "daily", label: "Every day at…" },
  { value: "weekdays", label: "Every weekday at…" },
  { value: "weekly", label: "Every week on…" },
  { value: "hours", label: "Every few hours" },
  { value: "once", label: "Once at…" },
  { value: "build", label: "When a build fails" },
  { value: "pr", label: "When a pull request opens" },
  { value: "own", label: "When my own check says so" },
];

export function NewRoutine({ bot, routine, onClose }: { bot: Bot; /** The routine to change; left out, a new one. */ routine?: BotRoutine; onClose: () => void }) {
  // The store's list itself, filtered once it changes: a selector that filtered would hand back a new list on every read.
  const all = useEngine((s) => s.projects);
  const projects = useMemo(() => codeProjects(all), [all]);
  // The server whose engine this window sees, where a check's command runs; none on this Mac.
  const runsOn = useEngine((s) => serverName(s));
  const [what, setWhat] = useState(routine?.what ?? "");
  const [title, setTitle] = useState(routine?.title ?? "");
  // The title follows what it does until you write one yourself.
  const [titled, setTitled] = useState(Boolean(routine));
  const [form, setForm] = useState<RoutineForm>(() => (routine ? formOf(routine.when) : newForm()));
  const [projectId, setProjectId] = useState(routine?.projectId ?? "");
  const [atLimit, setAtLimit] = useState<"wait" | "skip">(routine?.atLimit ?? "wait");
  const [missed, setMissed] = useState<"skip" | "once">(routine?.missed ?? "once");
  const [weekCap, setWeekCap] = useState(routine?.weekCap ?? WAKE_ROUTINE_WEEK);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const put = (p: Partial<RoutineForm>) => (setForm((f) => ({ ...f, ...p })), setError(null));
  const check = isCheck(form.pick, form.kept);
  const project = needsProject(form.pick, form.kept);
  const when = whenOf(form);
  const shownTitle = titled ? title : titleFrom(what);
  const missing = !what.trim() ? "Say what it should do." : "missing" in when ? when.missing : project && !projectId ? "Pick the project it looks at." : !shownTitle.trim() ? "Give it a title." : undefined;
  const argv = form.pick === "own" ? splitCommand(form.command) : [];
  const caps = useMemo(() => [...new Set([...ROUTINE_CAPS, weekCap])].sort((a, b) => a - b), [weekCap]);
  const go = () => {
    if (missing || "missing" in when) return setError(missing ?? null);
    setBusy(true);
    setError(null);
    // A daily time goes with a zone: the app's own, or, for a routine kept in another, that one, so its time keeps its meaning.
    const keptZone = routine?.when.kind === "daily" ? routine.when.zone : undefined;
    const fields = { title: shownTitle.trim(), what: what.trim(), when: zoned(when, keptZone ?? appZone()), atLimit, missed, weekCap };
    // The picker shows for checks only; a routine the bot offered about a project keeps it when you change its time.
    const call = routine ? rpc("bots.updateRoutine", { id: routine.id, ...fields, projectId: projectId || null }) : rpc("bots.addRoutine", { botId: bot.id, ...fields, ...(check && projectId ? { projectId } : {}) });
    void call.then(
      () => onClose(),
      (e: Error) => (setBusy(false), setError(e.message)),
    );
  };
  const runNow = () => {
    if (!routine) return;
    setBusy(true);
    void rpc("bots.runRoutine", { id: routine.id }).then(
      () => (onClose(), toast(`${routine.title} runs once ${bot.name} is free`, { duration: 3000 })),
      (e: Error) => (setBusy(false), setError(e.message)),
    );
  };
  const remove = () => {
    if (!routine) return;
    setBusy(true);
    void rpc("bots.removeRoutine", { id: routine.id }).then(
      () => onClose(),
      (e: Error) => (setBusy(false), setError(e.message)),
    );
  };
  return (
    <Dialog
      onClose={onClose}
      title={routine ? routine.title : "New routine"}
      width={440}
      className="lc-newroutine"
      // Add stays on once there is something to do, so a press says what else is missing rather than a button that just won't.
      primary={{ label: routine ? "Save" : "Add", onClick: go, disabled: busy || !what.trim() }}
      aside={
        routine ? (
          <span className="lc-wr-aside">
            <TwoPress size="lg" sure="Remove it?" disabled={busy} onConfirm={remove}>
              Remove
            </TwoPress>
            <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" disabled={busy} onClick={runNow}>
              Run now
            </button>
          </span>
        ) : (
          <span className="lc-dlg-sum">You can also just ask for it in the chat.</span>
        )
      }
    >
      <div className="lc-nb lc-rt">
        <label className="lc-nb-l lc-wr-first" htmlFor="lc-wr-what">
          What should {bot.name} do?
        </label>
        <textarea id="lc-wr-what" className="lc-nb-in lc-nb-job l-focus" rows={3} value={what} data-autofocus placeholder="Check for old pull requests and tell me which to close" onChange={(e) => (setWhat(e.target.value), setError(null))} />
        <label className="lc-nb-l" htmlFor="lc-wr-title">
          Title
        </label>
        <input id="lc-wr-title" className="lc-nb-in l-focus" value={shownTitle} maxLength={60} autoComplete="off" placeholder="Morning note" onChange={(e) => (setTitle(e.target.value), setTitled(true), setError(null))} />
        <div className="lc-nb-box">
          <label className="lc-nb-row">
            <span className="lc-nb-rk">When</span>
            <span className="lc-grow" />
            <select className="lc-wr-sel l-focus" value={form.pick} onChange={(e) => put({ pick: e.target.value as WhenPick })}>
              {form.kept && <option value="keep">{whenWords(form.kept)}</option>}
              {PICKS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          {form.pick === "weekly" && (
            <label className="lc-nb-row">
              <span className="lc-nb-rk">On</span>
              <span className="lc-grow" />
              <select className="lc-wr-sel l-focus" value={form.day} onChange={(e) => put({ day: Number(e.target.value) })}>
                {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                  <option key={d} value={d}>
                    {DAYS[d]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(form.pick === "daily" || form.pick === "weekdays" || form.pick === "weekly") && (
            <label className="lc-nb-row">
              <span className="lc-nb-rk">At</span>
              <span className="lc-grow" />
              <input type="time" className="lc-wr-sel l-focus" value={form.time} onChange={(e) => put({ time: e.target.value })} />
            </label>
          )}
          {form.pick === "hours" && (
            <label className="lc-nb-row">
              <span className="lc-nb-rk">Every</span>
              <span className="lc-grow" />
              <select className="lc-wr-sel l-focus" value={form.hours} onChange={(e) => put({ hours: Number(e.target.value) })}>
                {EVERY_HOURS.map((h) => (
                  <option key={h} value={h}>
                    {h} hours
                  </option>
                ))}
              </select>
            </label>
          )}
          {form.pick === "once" && (
            <label className="lc-nb-row">
              <span className="lc-nb-rk">At</span>
              <span className="lc-grow" />
              <input type="datetime-local" className="lc-wr-sel l-focus" value={form.onceAt} onChange={(e) => put({ onceAt: e.target.value })} />
            </label>
          )}
          {form.pick === "own" && (
            <div className="lc-wr-cmd">
              <label className="lc-nb-rk" htmlFor="lc-wr-cmd">
                Command
              </label>
              <input id="lc-wr-cmd" className="lc-nb-in lc-mono l-focus" value={form.command} autoComplete="off" spellCheck={false} placeholder="npm run check-deps" onChange={(e) => put({ command: e.target.value })} />
              {argv.length > 0 && (
                <p className="lc-nb-hint">
                  Runs as <code className="lc-mono">{commandLine(argv)}</code>, with no shell, for a minute at most. Printing nothing, [], {"{}"} or {'{"wakeAgent": false}'} means nothing happened.
                </p>
              )}
            </div>
          )}
          {form.pick === "own" && (
            <label className="lc-nb-row">
              <span className="lc-nb-rk">Every</span>
              <span className="lc-grow" />
              <select className="lc-wr-sel l-focus" value={form.minutes} onChange={(e) => put({ minutes: Number(e.target.value) })}>
                {[...new Set([...CHECK_MINUTES, form.minutes])]
                  .sort((a, b) => a - b)
                  .map((m) => (
                    <option key={m} value={m}>
                      {m < 60 ? `${m} minutes` : m === 60 ? "hour" : `${m / 60} hours`}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {check && (
            <label className="lc-nb-row">
              <span className="lc-nb-rk">Project</span>
              <span className="lc-grow" />
              <select className="lc-wr-sel l-focus" value={projectId} aria-invalid={(project && !projectId) || undefined} onChange={(e) => (setProjectId(e.target.value), setError(null))}>
                <option value="">{project ? "Pick one" : "None"}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="button" className="lc-nb-row lc-nb-adv l-focus" aria-expanded={more} onClick={() => setMore(!more)}>
            <span className="lc-nb-rk">More</span>
            <span className="lc-grow" />
            <I.chevD size={12} className="lc-nb-chev" />
          </button>
          {more && (
            <div className="lc-wr-more">
              <label className="lc-nb-row">
                <span className="lc-nb-rk">At a limit</span>
                <span className="lc-grow" />
                <select className="lc-wr-sel l-focus" value={atLimit} onChange={(e) => setAtLimit(e.target.value as "wait" | "skip")}>
                  <option value="wait">Wait for the reset</option>
                  <option value="skip">Skip this run</option>
                </select>
              </label>
              <label className="lc-nb-row">
                <span className="lc-nb-rk">If the Mac was off</span>
                <span className="lc-grow" />
                <select className="lc-wr-sel l-focus" value={missed} onChange={(e) => setMissed(e.target.value as "skip" | "once")}>
                  <option value="once">Run once</option>
                  <option value="skip">Skip</option>
                </select>
              </label>
              <label className="lc-nb-row">
                <span className="lc-nb-rk">Weekly cap</span>
                <span className="lc-grow" />
                <select className="lc-wr-sel l-focus" value={weekCap} onChange={(e) => setWeekCap(Number(e.target.value))}>
                  {caps.map((c) => (
                    <option key={c} value={c}>
                      {tokenWords(c)} tokens
                    </option>
                  ))}
                </select>
              </label>
              {routine && <p className="lc-nb-hint lc-wr-used">{routineWeek(routine)}</p>}
            </div>
          )}
        </div>
        {check && (runsOn ? <p className="lc-nb-hint">Runs on {runsOn}: checks run there without a model, so watching costs nothing.</p> : <p className="lc-nb-hint">Checks run on this Mac without a model, so watching costs nothing.</p>)}
        {error && (
          <p className="lc-nb-hint" data-k="warn" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
