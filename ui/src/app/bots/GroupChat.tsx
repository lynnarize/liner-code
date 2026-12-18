/*
  A group chat (BotGroup): one lead bot and one helper, in one project. It is the bot's chat in group form (BotChat.tsx): over it
  a pill with the lead's face and the helper's logo, the group's name and a caret, which opens the group's menu (rename, who is
  in it, how many messages went between the bots, Stop all work or Go on, End the group). Your messages are bubbles at the right
  in ink, the lead's words grey bubbles at the left under "<Lead> leads"; its plan is the card "Who does what", its work rows
  that open their sessions, and what came back result cards, the helper's with its tool's logo (ChatItems.tsx). While a plan
  waits, the box asks "Start like this?" and nothing starts before Start; while the group is held, the box says so with Go on
  and End the group. Ending goes to New with Undo on a toast; the work stays under Sessions.
*/
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { Bot, BotGroup, BotTask, GroupRow, Item, Project, Thread } from "@contracts";
import { GROUP_NAME_MAX } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { useStickToBottom } from "@liner/pro/agents/agents";
import { EngineAway, getState, loadItems, rpc, subscribe, threadOf, useEngine, useItems } from "../engine";
import { Composer } from "../Composer";
import { AskDock, useDockAsk } from "../Ask";
import { I } from "../icons";
import { LiveLine, Timeline } from "../Timeline";
import { Pop, ShowSidebar } from "../ui";
import { useReadWhileShown } from "../unread";
import { ColourMark } from "../colour-logos";
import { BotFace, GroupFaces, helperMark } from "./Face";
import { botState, dayWords, jobLine } from "./words";
import { betweenWords, canStart, groupGoing, heldWords, NOTHING_TO_START, planWaits, rowState, rowTask, startNote } from "./groups";
import { AskBubble, ChatAsk, DayLine, plainAsk, ResultCard, WorkRow, YouBubble } from "./ChatItems";
import "./bots.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const NONE = new Set<string>();
/** The items the group chat draws its own way; a day line goes over the first of each day. */
const OWN = new Set<Item["kind"]>(["user", "work", "result", "groupplan", "groupnote"]);
/** The lead's own tools here (group_plan, group_status, bot_ask), whose cards and rows the chat already shows: never steps as well. */
const ownTool = (it: Item) => it.kind === "tool" && /(^|[_.:])(bot|group)_[a-z]+$/.test(it.tool);
const hhmm = (at: number) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** Waits until the group is in this window's state and not ended (Undo's answer can come before its event), then opens it. */
const whenBack = (id: string, open: (id: string) => void) => {
  const back = () => getState().botGroups.some((g) => g.id === id && !g.ended);
  if (back()) return open(id);
  const off = subscribe(() => back() && (off(), clearTimeout(late), open(id)));
  const late = setTimeout(off, 5000);
};

/** Ends the group, then says so on a toast with Undo, which brings the chat back (not the work that stopped). */
const endGroup = (g: BotGroup, onEnded: () => void, onOpen: (id: string) => void) =>
  void rpc("botGroups.end", { id: g.id }).then(() => {
    onEnded();
    toast(`${g.name} ended. Its work stays under Sessions.`, { duration: 8000, action: { label: "Undo", onClick: () => void rpc("botGroups.undoEnd", { id: g.id }).then(() => whenBack(g.id, onOpen), fail) } });
  }, fail);

export function GroupChat({ group, chat, sidebar, onSidebar, onEnded, onOpen }: { group: BotGroup; chat: Thread; sidebar: boolean; onSidebar: () => void; /** After End: New, in its place. */ onEnded: () => void; /** Opens a group chat (Undo on End's toast). */ onOpen: (id: string) => void }) {
  const lead = useEngine((s) => s.bots.find((b) => b.id === group.leadId));
  const project = useEngine((s) => s.projects.find((p) => p.id === group.projectId));
  const home = useEngine((s) => s.projects.find((p) => p.id === chat.projectId));
  const tasks = useEngine((s) => s.botTasks);
  const items = useItems(chat.id);
  const loaded = useEngine((s) => s.items[chat.id] !== undefined);
  const [failed, setFailed] = useState<string | null>(null);
  const load = (again = false) => {
    setFailed(null);
    void loadItems(chat.id, again).catch((e: unknown) => !(e instanceof EngineAway) && setFailed(e instanceof Error ? e.message : String(e)));
  };
  useEffect(() => load(), [chat.id]);
  // What was there as the chat opened comes in without its fade; what comes after does.
  const seen = useRef<Set<string> | null>(null);
  if (seen.current === null && loaded) seen.current = new Set(items.map((x) => x.id));
  const { ref: scroller, contentRef, away, jump, stick, follow } = useStickToBottom();
  useEffect(() => stick(), [chat.id, loaded]);
  useReadWhileShown(chat.id, chat.unread);
  const threadRef = useRef<HTMLElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const d = foot.current;
    if (!d) return;
    const ro = new ResizeObserver(() => d.offsetHeight > 0 && threadRef.current?.style.setProperty("--lc-dock-h", `${d.offsetHeight}px`));
    ro.observe(d);
    return () => ro.disconnect();
  }, []);

  const mark = helperMark(lead);
  const leadName = lead?.name ?? "The lead";
  // A day line over the first message, row or card of each day, with the time it came.
  const days = useMemo(() => {
    const out = new Map<string, string>();
    let last = "";
    for (const it of items) {
      if (!OWN.has(it.kind) || (it.kind === "user" && it.from)) continue;
      const day = new Date(it.at).toDateString();
      if (day !== last) out.set(it.id, `${dayWords(it.at)} ${hhmm(it.at)}`);
      last = day;
    }
    return out;
  }, [items]);
  const dayKey = [...days.keys()].join();
  const draw = useCallback(
    (it: Item) => {
      if (ownTool(it)) return null;
      if (plainAsk(it)) return <AskBubble it={it} />;
      if (!OWN.has(it.kind)) return undefined;
      // Liner Code's own words to wake the lead (what came back) are never a message of yours.
      if (it.kind === "user" && it.from) return null;
      const node =
        it.kind === "user" ? (
          <YouBubble it={it} />
        ) : it.kind === "work" ? (
          <WorkRow it={it} bot={lead} group helper={<ColourMark kind={mark} size={18} />} />
        ) : it.kind === "result" ? (
          <ResultCard it={it} who={it.helper ? { mark: <ColourMark kind={mark} size={14} />, name: "Helper" } : { mark: <BotFace face={lead?.face} size={16} />, name: leadName }} />
        ) : it.kind === "groupplan" ? (
          <PlanCard groupId={it.groupId} planId={it.planId} />
        ) : it.kind === "groupnote" ? (
          <p className="lc-gc-note" role="note">
            {it.text}
          </p>
        ) : null;
      const day = days.get(it.id);
      return day ? (
        <>
          <DayLine words={day} />
          {node}
        </>
      ) : (
        node
      );
    },
    [lead?.id, lead?.face.shape, lead?.face.tint, leadName, mark, dayKey],
  );
  // Over the first of the lead's words in each turn: its face, its name and that it leads.
  const sayHead = useMemo(
    () => (
      <span className="lc-gc-who">
        <BotFace face={lead?.face} size={18} />
        <b>{leadName}</b>
        <span>leads</span>
      </span>
    ),
    [lead?.face.shape, lead?.face.tint, leadName],
  );

  const asking = useDockAsk(chat, leadName);
  const question = useMemo(() => items.findLast((x): x is Extract<Item, { kind: "question" }> => plainAsk(x) && x.state === "asking"), [items]);
  const busy = chat.status === "running";
  const send = async (m: { text: string; files: { name: string; data: string }[]; mode: "queue" | "steer" }) => {
    try {
      // Said your way while it asks: your words are the answer, not a skip and a new message.
      if (question && !asking && m.text.trim() && !m.files.length) await rpc("question.answer", { threadId: chat.id, itemId: question.id, answers: { [question.questions[0].question]: m.text.trim() } });
      else await rpc("thread.send", { id: chat.id, text: m.text, files: m.files, mode: m.mode });
      stick();
    } catch (e) {
      fail(e);
      throw e;
    }
  };
  const empty = loaded && items.length === 0;
  const turnOn = () => lead && void rpc("bots.update", { id: lead.id, paused: false }).catch(fail);
  const end = () => endGroup(group, onEnded, onOpen);
  // What docks at the box: the lead's question first, then Start while a plan waits, then the held group's Go on.
  const top = asking ? <AskDock dock={asking} /> : question ? <ChatAsk threadId={chat.id} it={question} /> : planWaits(group) && !lead?.paused ? <StartAsk group={group} project={project} /> : group.state === "held" ? <HeldAsk group={group} onEnd={end} /> : undefined;

  return (
    <div className="lc-session lc-botchat lc-groupchat">
      <div className="lc-body lc-bc-body">
        <section ref={threadRef} className="lc-thread" aria-label={`Group chat ${group.name}`}>
          <header className="lc-top lc-bc-top" data-drag>
            {!sidebar && <ShowSidebar onShow={onSidebar} />}
            <h1 className="l-sr-only">{group.name}</h1>
            <span className="lc-grow" data-drag />
            <GroupMenu group={group} lead={lead} mark={mark} tasks={tasks} onEnd={end} />
            <span className="lc-grow" data-drag />
          </header>
          <div className="lc-stage">
            <div ref={scroller} className="lc-scroll">
              <div ref={contentRef} className="lc-scroll-in">
                {empty ? (
                  <div className="lc-bc-fresh">
                    <GroupFaces lead={lead?.face} helper={mark} size={40} shape="row" />
                    <b>{group.name}</b>
                    <span>{leadName} leads, with a helper{project ? `, in ${project.name}` : ""}</span>
                  </div>
                ) : !loaded && failed ? (
                  <div className="lc-tl-wait" role="alert">
                    <b>Couldn't open this chat</b>
                    <span>{failed}</span>
                    <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={() => load(true)}>
                      Try again
                    </button>
                  </div>
                ) : !loaded ? (
                  <div className="lc-tl-wait" role="status" />
                ) : (
                  <Timeline threadId={chat.id} docked chat teamCard={false} seen={seen.current ?? NONE} onGrow={follow} draw={draw} sayHead={sayHead} />
                )}
              </div>
            </div>
          </div>
          <div ref={foot} className="lc-thread-foot">
            {away && (
              <button type="button" className="lc-jump l-glass l-focus" onClick={jump}>
                <I.chevD size={14} />
                Latest
              </button>
            )}
            {loaded && <LiveLine threadId={chat.id} />}
            {home && (
              <div className="lc-compose">
                <Composer
                  variant="session"
                  project={home}
                  thread={chat}
                  settings={{ agent: chat.agent, model: chat.model, effort: chat.effort ?? "", access: chat.access }}
                  onSettings={() => {}}
                  onSend={send}
                  onStop={() => void rpc("thread.stop", { id: chat.id }).catch(fail)}
                  busy={busy}
                  placeholder={question && !asking ? "Or say it your way" : "Message the group"}
                  autoFocus
                  ask={asking ?? undefined}
                  top={top}
                  bot={{ name: leadName, paused: lead?.paused ? { onTurnOn: turnOn } : undefined }}
                />
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

/**
  The pill over the chat: the lead's face and the helper's logo, the group's name and a caret. It opens the group's menu, a
  small dialog (the app's pop-up): the name to change, who is in it, how many messages went between the bots, Stop all work
  or Go on, and End the group. Members aren't brought in or taken out here: this step has one lead and one helper.
*/
function GroupMenu({ group, lead, mark, tasks, onEnd }: { group: BotGroup; lead: Bot | undefined; mark: ReturnType<typeof helperMark>; tasks: BotTask[]; onEnd: () => void }) {
  const leadName = lead?.name ?? "The lead";
  const chat = useEngine((s) => (lead ? s.chats.find((c) => c.id === lead.threadId) : undefined));
  const [busy, setBusy] = useState(false);
  const press = (call: () => Promise<unknown>, close: () => void) => {
    setBusy(true);
    void call()
      .then(close, fail)
      .finally(() => setBusy(false));
  };
  // Tab and Shift+Tab go round inside the menu; Esc is the pop-up's own.
  const round = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab") return;
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>("input, button:not(:disabled)")];
    const first = all[0];
    const last = all[all.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus());
    else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
  };
  const job = lead ? jobLine(lead.job) : "";
  // Stop holds whatever goes: a new plan can wait for Start (state "plan") while the last plan's work still runs or waits in line.
  const stoppable = group.state === "on" || (group.state === "plan" && groupGoing(group, tasks));
  return (
    <Pop
      label={`${group.name}: the group's name, who is in it, Stop and End`}
      align="center"
      width={360}
      triggerClass="lc-bc-pill lc-gc-pill"
      triggerAttrs={{ title: "The group's name, who is in it, Stop and End" }}
      trigger={
        <>
          <GroupFaces lead={lead?.face} helper={mark} size={20} shape="row" />
          <span className="lc-bc-pn">{group.name}</span>
          <I.chevD size={12} className="lc-bc-pc" />
        </>
      }
    >
      {(close) => (
        <div className="lc-gc-menu" onKeyDown={round}>
          <label className="lc-gc-ml" htmlFor="lc-gc-name">
            Name
          </label>
          <NameField group={group} />
          <p className="lc-gc-ml">In this group</p>
          <div className="lc-gc-mem">
            <BotFace face={lead?.face} state={lead ? botState(lead, chat, tasks) : "awake"} size={24} />
            <span className="lc-gc-mt">
              <span className="lc-gc-mn">{leadName}</span>
              <span className="lc-gc-ms">{job ? `Leads. ${job.length > 60 ? `${job.slice(0, 59).trimEnd()}…` : job}` : "Leads."}</span>
            </span>
          </div>
          <div className="lc-gc-mem">
            <span className="lc-gc-hl">
              <ColourMark kind={mark} size={20} />
            </span>
            <span className="lc-gc-mt">
              <span className="lc-gc-mn">Helper</span>
              <span className="lc-gc-ms">A plain session, no job of its own</span>
            </span>
          </div>
          <p className="lc-gc-count">{betweenWords(group.between)}</p>
          <div className="lc-gc-acts">
            {stoppable && (
              <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={() => press(() => rpc("botGroups.stop", { id: group.id }), close)}>
                <I.pause size={14} />
                Stop all work
              </button>
            )}
            {group.state === "held" && (
              <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={() => press(() => rpc("botGroups.goOn", { id: group.id }), close)}>
                <I.play size={14} />
                Go on
              </button>
            )}
            <button type="button" className="lc-btn l-focus" data-kind="danger" data-size="sm" disabled={busy} onClick={() => (close(), onEnd())}>
              End the group
            </button>
          </div>
        </div>
      )}
    </Pop>
  );
}

/** The group's name, changed as it loses focus or on Enter; Esc puts it back. Empty, it keeps the old name. */
function NameField({ group }: { group: BotGroup }) {
  const [name, setName] = useState(group.name);
  useEffect(() => setName(group.name), [group.name]);
  const save = () => {
    const v = name.trim();
    if (!v || v === group.name) return setName(group.name);
    void rpc("botGroups.update", { id: group.id, name: v }).catch((e) => (fail(e), setName(group.name)));
  };
  return (
    <input
      id="lc-gc-name"
      className="lc-nb-in lc-gc-name l-focus"
      value={name}
      maxLength={GROUP_NAME_MAX}
      spellCheck={false}
      autoComplete="off"
      onChange={(e) => setName(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === "Enter") (e.preventDefault(), save());
        // Esc puts the name back and leaves the menu open; a second Esc closes it.
        if (e.key === "Escape" && name !== group.name) (e.preventDefault(), setName(group.name));
      }}
    />
  );
}

/**
  The plan card, "Who does what": a row for the lead and one for the helper, each its face or logo, its name and its part.
  Before Start each row with work has an x that leaves it out, and a row left out is dimmed with Bring in; after Start each
  row says how its work stands, and nothing on the card can change it. An older plan is one quiet line.
*/
function PlanCard({ groupId, planId }: { groupId: string; planId: string }) {
  const group = useEngine((s) => s.botGroups.find((g) => g.id === groupId));
  const lead = useEngine((s) => s.bots.find((b) => b.id === group?.leadId));
  const tasks = useEngine((s) => s.botTasks);
  const [busy, setBusy] = useState(false);
  const plan = group?.plan;
  if (!group || !plan || plan.id !== planId)
    return (
      <p className="lc-gc-note lc-gc-old" role="note">
        An earlier plan
      </p>
    );
  const started = Boolean(plan.started);
  const can = planWaits(group);
  const mark = helperMark(lead);
  const leadName = lead?.name ?? "The lead";
  const row = (who: "lead" | "helper", out: boolean) => {
    setBusy(true);
    void rpc("botGroups.row", { id: group.id, who, out })
      .catch(fail)
      .finally(() => setBusy(false));
  };
  return (
    <section className="lc-ccard lc-gc-plan" aria-label="Who does what">
      <h3 className="lc-gc-ph">Who does what</h3>
      <ul className="lc-gc-rows">
        {plan.rows.map((r) => {
          const name = r.who === "lead" ? leadName : "Helper";
          return <PlanRow key={r.who} groupId={group.id} planId={plan.id} row={r} name={name} lead={lead} mark={mark} started={started} can={can && !busy} tasks={tasks} onRow={row} />;
        })}
      </ul>
    </section>
  );
}

function PlanRow({ groupId, planId, row, name, lead, mark, started, can, tasks, onRow }: { groupId: string; planId: string; row: GroupRow; name: string; lead: Bot | undefined; mark: ReturnType<typeof helperMark>; started: boolean; can: boolean; tasks: BotTask[]; onRow: (who: "lead" | "helper", out: boolean) => void }) {
  const task = rowTask({ id: groupId }, { id: planId }, row.who, tasks);
  const thread = useEngine((s) => (task?.threadId ? threadOf(s, task.threadId) : undefined));
  const state = rowState(row, task, thread, started);
  // Before Start: an x for a row that has work (a lead row with none only plans), Bring in for one left out.
  const leave = !started && !row.out && Boolean(row.title);
  const bring = !started && row.out;
  const who = row.who === "helper" ? "the helper" : name;
  return (
    <li className="lc-gc-row" data-out={row.out || undefined}>
      <span className="lc-gc-rf">{row.who === "helper" ? <ColourMark kind={mark} size={20} /> : <BotFace face={lead?.face} size={22} />}</span>
      <span className="lc-gc-rt">
        <span className="lc-gc-rn">{name}</span>
        <span className="lc-gc-rp">{row.part}</span>
      </span>
      {state && (
        <span className="lc-gc-rs" data-tone={task?.state === "failed" ? "warn" : undefined}>
          {state}
        </span>
      )}
      {bring && (
        <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={!can} onClick={() => onRow(row.who, false)}>
          Bring in
        </button>
      )}
      {leave && (
        <button type="button" className="lc-ib l-focus lc-gc-x" aria-label={`Leave ${who} out`} title={`Leave ${who} out`} disabled={!can} onClick={() => onRow(row.who, true)}>
          <I.close size={16} />
        </button>
      )}
    </li>
  );
}

/**
  Docked at the box while a plan waits: "Start like this?", that nobody starts until you say so, and what the copies leave out
  (files you have not committed), or that a project with no commits has the helper work in the folder itself. Start is the
  person's own press (botGroups.start); it is off while every row with work is left out.
*/
function StartAsk({ group, project }: { group: BotGroup; project: Project | undefined }) {
  const [facts, setFacts] = useState<{ left: number; noCommits: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void rpc("botGroups.facts", { id: group.id }).then(
      (f) => live && setFacts(f),
      () => live && setFacts(null),
    );
    return () => void (live = false);
  }, [group.id, group.plan?.id]);
  const can = canStart(group.plan);
  // With every row that has work left out, Start is off and the ask says why.
  const note = can ? startNote(facts, project?.name ?? "This project") : NOTHING_TO_START;
  const start = () => {
    setBusy(true);
    void rpc("botGroups.start", { id: group.id })
      .catch(fail)
      .finally(() => setBusy(false));
  };
  return (
    <section className="lc-dask lc-gc-ask" aria-label="Start like this?">
      <div className="lc-dask-top">
        <h3 className="lc-dask-h">Start like this?</h3>
      </div>
      <div className="lc-dask-body">
        <p className="lc-dask-who">
          Nobody starts until you say so. Change it in the list above, or just write.{note ? ` ${note}` : ""}
        </p>
      </div>
      <div className="lc-dask-acts">
        <button type="button" className="lc-btn l-focus" data-kind="ink" disabled={busy || !can} onClick={start}>
          Start
        </button>
      </div>
    </section>
  );
}

/** Docked at the box while the group is held (Stop, or 20 messages between bots): what is done is kept, Go on and End the group. */
function HeldAsk({ group, onEnd }: { group: BotGroup; onEnd: () => void }) {
  const [busy, setBusy] = useState(false);
  const goOn = () => {
    setBusy(true);
    void rpc("botGroups.goOn", { id: group.id })
      .catch(fail)
      .finally(() => setBusy(false));
  };
  return (
    <section className="lc-dask lc-gc-ask" aria-label={heldWords(group)}>
      <div className="lc-dask-top">
        <h3 className="lc-dask-h">{heldWords(group)}</h3>
      </div>
      <div className="lc-dask-body">
        <p className="lc-dask-who">What is done so far is kept.</p>
      </div>
      <div className="lc-dask-acts">
        <button type="button" className="lc-btn l-focus" data-kind="ink" disabled={busy} onClick={goOn}>
          Go on
        </button>
        <button type="button" className="lc-btn l-focus" data-kind="plain" disabled={busy} onClick={onEnd}>
          End the group
        </button>
      </div>
    </section>
  );
}

/** A group whose chat hasn't come in from the engine yet (just made, the engine still sending it): its pill and a quiet line, never a blank page. */
export function GroupWaits({ group }: { group: BotGroup }) {
  const lead = useEngine((s) => s.bots.find((b) => b.id === group.leadId));
  return (
    <div className="lc-session lc-botchat lc-groupchat">
      <div className="lc-body lc-bc-body">
        <section className="lc-thread" aria-label={`Group chat ${group.name}`} aria-busy>
          <header className="lc-top lc-bc-top" data-drag>
            <span className="lc-grow" data-drag />
            <span className="lc-bc-pill lc-gc-pill">
              <GroupFaces lead={lead?.face} helper={helperMark(lead)} size={20} shape="row" />
              <span className="lc-bc-pn">{group.name}</span>
            </span>
            <span className="lc-grow" data-drag />
          </header>
          <p className="lc-bc-wait" role="status">
            Opening the chat…
          </p>
        </section>
      </div>
    </div>
  );
}
