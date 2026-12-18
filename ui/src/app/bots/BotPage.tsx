/*
  A bot's page, beside its chat: its face, name, the first line of its job, its model and where it runs; then three parts.
  About: its job (edit it here or in the chat, with Undo while there is something to go back to), the groups it helps in (each
  opening its group chat), the work it is at or has in line, its routines and waits (BotRoutines.tsx), its model, Pause, and Delete (which names the groups it leaves). Memory: what it remembers, where each line came from, Forget with Undo, and its latest
  changes. Limits: what it may do, which Liner holds and a bot can't change for itself, and what its wakes may use.
*/
import { useEffect, useRef, useState } from "react";
import type { Bot, BotLimit, BotMemory, BotMemoryChange, Thread } from "@contracts";
import { BOT_JOB_MAX, BOT_LIMITS, botRuns } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { rpc, threadOf, useEngine } from "../engine";
import { I, StateMark } from "../icons";
import { modelLabel, toolMarkOn as toolMark } from "../model";
import { ColourMarks, ModelPop } from "../Models";
import { ColourMark } from "../colour-logos";
import { ConfirmDialog } from "../system";
import { NamedSwitch } from "../ui";
import { BotFace, GroupFaces, helperMark } from "./Face";
import { botById, botState, goingTasks, jobEdit, jobLine, memoryFrom, taskMark, taskWords } from "./words";
import { groupFaceList, helpingIn, leavesWords } from "./groups";
import { RoutinesCard, WakeLimits } from "./BotRoutines";
import { HomeLine } from "./Places";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const open = (id: string) => window.dispatchEvent(new CustomEvent("lc:open-session", { detail: { id } }));
/** Opens New bot on this bot's name and face (App.tsx). */
export const editBot = (id: string) => window.dispatchEvent(new CustomEvent("lc:new-bot", { detail: { edit: id } }));

type Part = "about" | "memory" | "limits";

export function BotPage({ bot, chat, onClose, sheet }: { bot: Bot; chat: Thread; onClose: () => void; /** Drawn over the chat (a narrow window): it takes the focus as it opens, and Esc closes it. */ sheet?: boolean }) {
  const shut = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (sheet) shut.current?.focus();
  }, []);
  const providers = useEngine((s) => s.providers);
  const tasks = useEngine((s) => s.botTasks);
  const threads = useEngine((s) => s.threads);
  const [part, setPart] = useState<Part>("about");
  const model = bot.agent.replace(/^@/, "");
  return (
    <ColourMarks.Provider value>
    <aside
      id="lc-botpage"
      className="lc-botpage"
      aria-label={`${bot.name}'s page`}
      // Esc closes the sheet unless something inside (a picker, the job editor, a dialog) took it first.
      onKeyDown={(e) => sheet && e.key === "Escape" && !e.defaultPrevented && (e.stopPropagation(), onClose())}
    >
      <button ref={shut} type="button" className="lc-ib l-focus lc-bp-x" aria-label="Close the page" title="Close the page" onClick={onClose}>
        <I.close size={16} />
      </button>
      <div className="lc-bp-scroll">
        <div className="lc-bp-head">
          <BotFace face={bot.face} state={botState(bot, chat, tasks, threads)} size={84} />
          <div className="lc-bp-name">
            <h2>{bot.name}</h2>
            <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" aria-label={`Change ${bot.name}'s name and face`} onClick={() => editBot(bot.id)}>
              Edit
            </button>
          </div>
          {/* Its job is said once, in Its job below; here only while it has none. */}
          {!jobLine(bot.job) && <p className="lc-bp-job">Getting to know its job</p>}
          {/* Its model, then where it lives (Where bots live opens from it) and the ways to move it to another computer. */}
          <HomeLine bot={bot}>
            <ColourMark kind={toolMark(model)} size={12} />
            <span>{modelLabel(model, providers)}</span>
            <span aria-hidden>·</span>
          </HomeLine>
        </div>
        <Segmented<Part> size="sm" full aria-label={`${bot.name}'s page`} value={part} onValueChange={setPart} options={[{ value: "about", label: "About" }, { value: "memory", label: "Memory" }, { value: "limits", label: "Limits" }]} className="lc-bp-seg" />
        {part === "about" ? <About bot={bot} model={model} /> : part === "memory" ? <Memory bot={bot} /> : <Limits bot={bot} />}
      </div>
    </aside>
    </ColourMarks.Provider>
  );
}

function About({ bot, model }: { bot: Bot; model: string }) {
  const tasks = useEngine((s) => s.botTasks);
  const groups = useEngine((s) => s.botGroups);
  const bots = useEngine((s) => s.bots);
  const helps = helpingIn(bot, groups, tasks);
  const going = goingTasks(bot, tasks);
  // The job as the editor opened (base) and what is in it (text): a job changed meanwhile is never saved over unseen (jobEdit).
  const [edit, setEdit] = useState<{ base: string; text: string } | null>(null);
  const editing = edit?.text ?? null;
  const setEditing = (text: string | null) => setEdit(text === null ? null : { base: edit?.base ?? bot.job, text });
  const st = edit ? jobEdit(edit.base, edit.text, bot.job) : undefined;
  useEffect(() => {
    if (st?.take !== undefined) setEdit({ base: st.take, text: st.take });
  }, [bot.job]);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const working = going.find((t) => t.state === "working");
  const save = () => {
    if (editing === null) return;
    setBusy(true);
    void rpc("bots.update", { id: bot.id, job: editing.trim() })
      .then(() => setEditing(null), fail)
      .finally(() => setBusy(false));
  };
  return (
    <>
      <section className="lc-bp-card" aria-labelledby="lc-bp-job">
        <div className="lc-bp-ch">
          <h3 id="lc-bp-job">Its job</h3>
          {editing === null && (
            <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" aria-label="Edit its job" onClick={() => setEdit({ base: bot.job, text: bot.job })}>
              Edit
            </button>
          )}
        </div>
        {editing !== null ? (
          <div className="lc-bp-edit">
            <textarea
              className="lc-bp-field l-focus"
              aria-label="Its job"
              value={editing}
              maxLength={BOT_JOB_MAX}
              rows={5}
              autoFocus
              placeholder="What should it look after?"
              onChange={(e) => setEditing(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Escape") (e.stopPropagation(), setEditing(null));
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && st?.canSave) save();
              }}
            />
            {st?.changed && (
              <div className="lc-bp-meanwhile" role="status">
                <b>The job changed meanwhile</b>
                <p>{bot.job.trim() || "It has no job now."}</p>
              </div>
            )}
            <div className="lc-bp-acts">
              <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="button" className="lc-btn l-focus" data-kind="accent" data-size="sm" disabled={busy || !st?.canSave} onClick={save}>
                {st?.label ?? "Save"}
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="lc-bp-text">{bot.job.trim() || "No job yet. It asks you for one in its chat."}</p>
            <div className="lc-bp-foot">
              <span>Change it here or in this chat.</span>
              {bot.jobBefore !== undefined && (
                <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" title="Put back what its job said before" onClick={() => void rpc("bots.undoJob", { id: bot.id }).catch(fail)}>
                  Undo
                </button>
              )}
            </div>
          </>
        )}
      </section>
      {helps.length > 0 && (
        <section className="lc-bp-card" aria-labelledby="lc-bp-help">
          <div className="lc-bp-ch">
            <h3 id="lc-bp-help">Helping in</h3>
          </div>
          <ul className="lc-bp-rows">
            {helps.map(({ group, does }) => (
              <li key={group.id}>
                <button type="button" className="lc-bp-task l-focus" aria-label={`${group.name}, ${does}. Open the group chat`} onClick={() => open(group.threadId)}>
                  <GroupFaces faces={groupFaceList(group, bots)} helper={helperMark(botById(bots, group.leadId))} size={15} />
                  <span className="lc-bp-tw">
                    <span className="lc-bp-tn">{group.name}</span>
                    <span className="lc-bp-ts">{does}</span>
                  </span>
                  <I.chevR size={12} className="lc-bp-tc" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {going.length > 0 && (
        <section className="lc-bp-card" aria-labelledby="lc-bp-work">
          <div className="lc-bp-ch">
            <h3 id="lc-bp-work">Working on</h3>
          </div>
          <ul className="lc-bp-rows">
            {going.map((t) => (
              <TaskRow key={t.id} taskId={t.id} />
            ))}
          </ul>
        </section>
      )}
      <RoutinesCard bot={bot} />
      <section className="lc-bp-card">
        <div className="lc-bp-row">
          <span className="lc-bp-rk">Model</span>
          <span className="lc-grow" />
          <ModelPop label="Its model" value={model} only={(p) => botRuns(p.id)} onPick={(ref) => ref !== model && void rpc("bots.update", { id: bot.id, agent: `@${ref}` }).then(() => toast("Model changed", { description: "It keeps its job and memory.", duration: 3000 }), fail)} />
        </div>
        <div className="lc-bp-row">
          <span className="lc-bp-rw">
            <span className="lc-bp-rk">Pause</span>
            <span className="lc-bp-rn">It starts nothing new until you turn it on.</span>
          </span>
          <span className="lc-grow" />
          <NamedSwitch name={`Pause ${bot.name}`} checked={Boolean(bot.paused)} onCheckedChange={(on) => void rpc("bots.update", { id: bot.id, paused: on }).catch(fail)} />
        </div>
        {/* The card's last row, in the danger ink: one more row of what you can do to it, not a loose button under the cards. */}
        <button type="button" className="lc-bp-row lc-bp-del l-focus" onClick={() => setDeleting(true)}>
          Delete {bot.name}
        </button>
      </section>
      {deleting && (
        <ConfirmDialog
          title={`Delete ${bot.name}?`}
          description={[`Its chat, job and memory go. The work it did stays under Sessions, with its name.${working ? ` ${working.title} stops where it is.` : ""}`, leavesWords(bot, groups, bots)].filter(Boolean).join(" ")}
          confirm="Delete"
          onConfirm={() => void rpc("bots.remove", { id: bot.id }).then(() => setDeleting(false), fail)}
          onClose={() => setDeleting(false)}
        />
      )}
    </>
  );
}

/** One piece of its work, going or in line, opening its session once it has one. */
function TaskRow({ taskId }: { taskId: string }) {
  const task = useEngine((s) => s.botTasks.find((t) => t.id === taskId));
  const thread = useEngine((s) => (task?.threadId ? threadOf(s, task.threadId) : undefined));
  const project = useEngine((s) => s.projects.find((p) => p.id === task?.projectId)?.name);
  if (!task) return null;
  const words = [project, taskWords(task, thread).toLowerCase()].filter(Boolean).join(", ");
  const body = (
    <>
      <StateMark state={taskMark(task, thread)} size={14} />
      <span className="lc-bp-tw">
        <span className="lc-bp-tn">{task.title}</span>
        <span className="lc-bp-ts">{words}</span>
      </span>
      {thread && <I.chevR size={12} className="lc-bp-tc" />}
    </>
  );
  return (
    <li>
      {thread ? (
        <button type="button" className="lc-bp-task l-focus" onClick={() => open(thread.id)}>
          {body}
        </button>
      ) : (
        <div className="lc-bp-task">{body}</div>
      )}
    </li>
  );
}

type Mem = { lines: BotMemory[]; changes: BotMemoryChange[] };

function Memory({ bot }: { bot: Bot }) {
  const [mem, setMem] = useState<Mem | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // Read again whenever its memory changed (Bot.memoryAt), by the bot or here.
  useEffect(() => {
    let live = true;
    void rpc("bots.memory", { id: bot.id }).then(
      (m) => live && (setMem(m), setFailed(null)),
      (e: Error) => live && setFailed(e.message),
    );
    return () => {
      live = false;
    };
  }, [bot.id, bot.memoryAt]);
  const undo = (change: string) => void rpc("bots.undoMemory", { id: bot.id, change }).then(setMem, fail);
  const forget = (line: BotMemory) =>
    void rpc("bots.forget", { id: bot.id, line: line.id }).then((m) => {
      setMem(m);
      const change = [...m.changes].reverse().find((c) => c.op === "forget" && c.line.id === line.id);
      toast("Forgot it", { description: line.text, action: change ? { label: "Undo", onClick: () => undo(change.id) } : undefined, duration: 6000 });
    }, fail);
  if (failed) return <p className="lc-bp-empty" role="alert">{failed}</p>;
  if (!mem) return <p className="lc-bp-empty" role="status" />;
  const lately = [...mem.changes].reverse().slice(0, 5);
  return (
    <>
      <section className="lc-bp-card" aria-labelledby="lc-bp-mem">
        <div className="lc-bp-ch">
          <h3 id="lc-bp-mem">What it remembers</h3>
        </div>
        {mem.lines.length === 0 ? (
          <p className="lc-bp-text lc-bp-none">Nothing yet. Tell it something to remember.</p>
        ) : (
          <ul className="lc-bp-rows">
            {mem.lines.map((l) => (
              <li key={l.id} className="lc-bp-mem">
                <span className="lc-bp-tw">
                  <span className="lc-bp-mt">{l.text}</span>
                  <span className="lc-bp-ts">{memoryFrom(l)}</span>
                </span>
                <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" aria-label={`Forget: ${l.text}`} onClick={() => forget(l)}>
                  Forget
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {lately.length > 0 && (
        <section className="lc-bp-card" aria-labelledby="lc-bp-late">
          <div className="lc-bp-ch">
            <h3 id="lc-bp-late">Lately</h3>
          </div>
          <ul className="lc-bp-rows">
            {lately.map((c) => (
              <li key={c.id} className="lc-bp-mem" data-undone={c.undone || undefined}>
                <span className="lc-bp-tw">
                  <span className="lc-bp-mt">
                    {c.op === "add" ? "Will remember: " : "Forgot: "}
                    {c.line.text}
                  </span>
                  <span className="lc-bp-ts">
                    {c.who === "you" ? "You" : bot.name}, {new Date(c.at).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}
                  </span>
                </span>
                {c.undone ? (
                  <span className="lc-bp-ts">Undone</span>
                ) : (
                  <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" aria-label={`Undo: ${c.op === "add" ? "remember" : "forget"} ${c.line.text}`} onClick={() => undo(c.id)}>
                    Undo
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Limits({ bot }: { bot: Bot }) {
  const tasks = useEngine((s) => s.botTasks);
  const going = tasks.some((t) => t.botId === bot.id && t.state === "working");
  const pick = (limit: BotLimit) => {
    if (limit === bot.limit) return;
    void rpc("bots.update", { id: bot.id, limit }).then(() => limit === "reads" && going && toast("Its work going now only reads from here on", { duration: 4000 }), fail);
  };
  return (
    <>
    <section className="lc-bp-card" aria-labelledby="lc-bp-lim">
      <div className="lc-bp-ch">
        <h3 id="lc-bp-lim">What it may do</h3>
      </div>
      <div className="lc-bp-radios" role="radiogroup" aria-labelledby="lc-bp-lim">
        {(Object.keys(BOT_LIMITS) as BotLimit[]).map((k) => (
          <label key={k} className="lc-bp-radio">
            <input type="radio" name={`lc-bp-lim-${bot.id}`} className="l-focus" checked={bot.limit === k} onChange={() => pick(k)} />
            <span className="lc-bp-tw">
              <span className="lc-bp-rk">{BOT_LIMITS[k].name}</span>
              <span className="lc-bp-rn">{BOT_LIMITS[k].note}</span>
            </span>
          </label>
        ))}
      </div>
      <p className="lc-bp-foot lc-bp-hold">
        Liner holds these, and a bot can't change its own.
        {going ? " Picking Only reads holds its work going now at once." : ""}
      </p>
    </section>
    <WakeLimits bot={bot} />
    </>
  );
}
