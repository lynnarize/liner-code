/*
  A group chat (BotGroup): 1 to 6 bots, the first leading, and maybe the helper, in one project. It is the bot's chat in group
  form (BotChat.tsx): over it a pill with up to three of its faces, the group's name and a caret, which opens the group's menu
  (rename, who is in it with an x to take each out and Bring in for your other bots, how many messages went between the bots,
  Stop all work or Go on, End the group). Your messages are bubbles at the right in ink (one you wrote to one bot with @ says
  "To Keel" over it), the lead's words grey bubbles at the left under "<Lead> leads", and the other bots' words the same under
  their own face and name (item groupsay); its plan is the card "Who does what", a row for each bot, its work rows that open
  their sessions, and what came back result cards with the face and name of the bot that did it, the helper's with its tool's
  logo (ChatItems.tsx). Typing @ in the box offers the group's bots ("Ask only Keel") and your others ("Bring it in"). While a
  plan waits, the box asks "Start like this?" and nothing starts before Start; while the group is held, the box says so with Go
  on and End the group. Ending goes to New with Undo on a toast; the work stays under Sessions.
*/
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { Bot, BotGroup, BotTask, GroupRow, Item, Project, Thread } from "@contracts";
import { GROUP_NAME_MAX, membersOf, rowKey } from "@contracts";
import { StreamedMarkdown } from "@liner/pro/ai-kit/streamed";
import { toast } from "@liner/components/toast/toast";
import { useStickToBottom } from "@liner/pro/agents/agents";
import { EngineAway, getState, loadItems, rpc, subscribe, threadOf, useEngine, useItems } from "../engine";
import { Composer, type AtRow } from "../Composer";
import { AskDock, useDockAsk } from "../Ask";
import { I } from "../icons";
import { Timeline } from "../Timeline";
import { Pop, ShowSidebar } from "../ui";
import { useReadWhileShown } from "../unread";
import { ColourMark } from "../colour-logos";
import { BotFace, GroupFaces, helperMark } from "./Face";
import { Thinking } from "./Thinking";
import { botById, botState, dayWords, liveBots } from "./words";
import { againOn, atBot, atChoices, betweenWords, canStart, freeBots, groupFaceList, groupGoing, heldWords, memberSub, notInGroupNote, NOTHING_TO_START, ownFirst, planWaits, roomFor, rowHelperTask, rowPiece, rowTask, rowView, rowWaits, startNote, turnBot, whoWords, type RowAct } from "./groups";
import { AskBubble, ChatAsk, DayLine, plainAsk, ResultCard, WorkRow, YouBubble } from "./ChatItems";
import { AwayCard } from "./AwayCard";
import { LivesBar } from "./Places";
import { locale } from "../lang.ts";
import "./bots.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const NONE = new Set<string>();
/** The items the group chat draws its own way; a day line goes over the first of each day. */
const OWN = new Set<Item["kind"]>(["user", "work", "result", "groupplan", "groupnote", "groupsay"]);
/** The lead's own tools here (group_plan, group_status, bot_ask), whose cards and rows the chat already shows: never steps as well. */
const ownTool = (it: Item) => it.kind === "tool" && /(^|[_.:])(bot|group)_[a-z]+$/.test(it.tool);
const hhmm = (at: number) => new Date(at).toLocaleTimeString(locale("en-GB"), { hour: "2-digit", minute: "2-digit" });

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
  const bots = useEngine((s) => s.bots);
  const lead = botById(bots, group.leadId);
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
          <GroupResult it={it} lead={lead} mark={mark} />
        ) : it.kind === "groupplan" ? (
          <PlanCard groupId={it.groupId} planId={it.planId} />
        ) : it.kind === "groupnote" ? (
          <GroupNote it={it} groupId={group.id} />
        ) : it.kind === "groupsay" ? (
          <GroupSay it={it} leadId={group.leadId} />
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
    [lead?.id, lead?.face.shape, lead?.face.tint, leadName, mark, dayKey, group.id, group.leadId],
  );
  // Over the first of the lead's words in each turn: the face and name of the bot that led that turn (not today's lead, after
  // the lead was handed on), and "leads" while it still does. Built anew only when a face or name changes, as Timeline's turns
  // draw again for a new one.
  const botsNow = useRef(bots);
  botsNow.current = bots;
  const facesKey = bots.map((b) => `${b.id}:${b.name}:${b.face.shape}:${b.face.tint}`).join();
  const sayHead = useCallback(
    (bot: string | undefined) => {
      const id = turnBot(bot, group.leadId);
      const who = botById(botsNow.current, id);
      return (
        <span className="lc-gc-who">
          <BotFace face={who?.face} size={18} />
          <b>{who?.name ?? (id === group.leadId ? "The lead" : "A bot")}</b>
          {id === group.leadId && <span>leads</span>}
        </span>
      );
    },
    [facesKey, group.leadId],
  );
  // The bot that leads this turn, thinking, where its next words will stand (as in a bot's own chat).
  const thinking = useCallback(({ bot, after, quiet }: { bot?: string; after: boolean; quiet?: string }) => <Thinking bot={botById(botsNow.current, turnBot(bot, group.leadId))} after={after} quiet={quiet} />, [facesKey, group.leadId]);

  const asking = useDockAsk(chat, leadName);
  const question = useMemo(() => items.findLast((x): x is Extract<Item, { kind: "question" }> => plainAsk(x) && x.state === "asking"), [items]);
  const busy = chat.status === "running";
  // What @ offers in the box: the group's bots, then your others while it has room (picking one brings it in).
  const membersKey = membersOf(group).join();
  const at = useMemo(
    () =>
      atChoices(group, bots).map((c): AtRow => ({ key: c.id, name: c.name, note: c.note, icon: <BotFace face={botById(bots, c.id)?.face} size={16} />, pick: c.member ? undefined : () => void rpc("botGroups.bringIn", { id: group.id, botId: c.id }).catch(fail) })),
    [group.id, membersKey, bots],
  );
  const send = async (m: { text: string; files: { name: string; data: string }[]; mode: "queue" | "steer" }) => {
    try {
      // "@Keel …" goes to Keel alone (a name not in the group gets its note there, with Bring in); files go to the whole group.
      const to = m.files.length ? undefined : atBot(m.text, liveBots(bots));
      if (to) {
        if (!to.text) throw new Error(`Write what ${to.to} should hear after its name.`);
        await rpc("botGroups.say", { id: group.id, to: to.to, text: to.text });
        stick();
        return;
      }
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
            <GroupMenu group={group} bots={bots} mark={mark} tasks={tasks} onEnd={end} />
            <span className="lc-grow" data-drag />
          </header>
          <div className="lc-stage">
            <div ref={scroller} className="lc-scroll">
              <div ref={contentRef} className="lc-scroll-in">
                {empty ? (
                  <div className="lc-bc-fresh">
                    <GroupFaces faces={groupFaceList(group, bots)} helper={mark} size={40} shape="row" />
                    <b>{group.name}</b>
                    <span>{whoWords(group, bots, project?.name)}</span>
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
                  <Timeline threadId={chat.id} docked chat teamCard={false} seen={seen.current ?? NONE} onGrow={follow} draw={draw} thinking={thinking} sayHead={sayHead} />
                )}
                {loaded && <AwayCard chatId={chat.id} />}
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
            {/* A group lives where its lead does: moved away, its chat is read here, and the box gives way to where it lives. */}
            {lead?.lives ? (
              <LivesBar name={group.name} lives={lead.lives} open={{ kind: "group", id: group.id }} />
            ) : home && (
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
                  bot={{ name: leadName, paused: lead?.paused ? { onTurnOn: turnOn } : undefined, at }}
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
  Words said in the group by someone other than the lead's own turn (item groupsay): a bot speaking from its seat, or the lead
  asking one bot, as a grey bubble under the speaker's face and name ("leads" for the lead) and who it was said to ("to Keel");
  or what you wrote to one bot with @, as your own bubble with "To Keel" over it.
*/
function GroupSay({ it, leadId }: { it: Extract<Item, { kind: "groupsay" }>; leadId: string }) {
  const by = useEngine((s) => (it.by === "you" ? undefined : botById(s.bots, it.by)));
  // `to` is a bot's id, or a name as it was written.
  const to = useEngine((s) => (it.to ? (botById(s.bots, it.to)?.name ?? it.to) : undefined));
  if (it.by === "you")
    return (
      <div className="lc-bc-you">
        {to && <span className="lc-gc-to">To {to}</span>}
        <p className="lc-bc-yb">{it.text}</p>
      </div>
    );
  const lead = it.by === leadId;
  return (
    <div className="lc-bc-say" data-head="">
      <span className="lc-gc-who">
        <BotFace face={by?.face} size={18} />
        <b>{by?.name ?? "A bot"}</b>
        {lead && <span>leads</span>}
        {to && <span>{lead ? `· to ${to}` : `to ${to}`}</span>}
      </span>
      <StreamedMarkdown className="lc-md lc-bc-b1" text={it.text} streaming={false} animate={false} />
    </div>
  );
}

/**
  A quiet centred line ("You pressed Start.", "Keel joined."), with the small face of the bot it is about, in the warning colour
  for a failure or a limit. One that says a bot isn't in the group offers to bring it in, while it isn't and there is room.
*/
function GroupNote({ it, groupId }: { it: Extract<Item, { kind: "groupnote" }>; groupId: string }) {
  const bot = useEngine((s) => botById(s.bots, it.botId));
  const group = useEngine((s) => s.botGroups.find((g) => g.id === groupId));
  const [busy, setBusy] = useState(false);
  const bring = Boolean(bot && !bot.retired && group && !group.ended && notInGroupNote(it.text) && !membersOf(group).includes(bot.id) && roomFor(group));
  const bringIn = () => {
    if (!bot) return;
    setBusy(true);
    void rpc("botGroups.bringIn", { id: groupId, botId: bot.id })
      .catch(fail)
      .finally(() => setBusy(false));
  };
  return (
    <div className="lc-gc-note" role="note" data-tone={it.tone}>
      {bot && <BotFace face={bot.face} size={16} />}
      <span>{it.text}</span>
      {bring && bot && (
        <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={bringIn}>
          Bring {bot.name} in
        </button>
      )}
    </div>
  );
}

/** What came back, with the face and name of the bot that did the work, or the helper's logo; an old card with no work behind it keeps the lead's. */
function GroupResult({ it, lead, mark }: { it: Extract<Item, { kind: "result" }>; lead: Bot | undefined; mark: ReturnType<typeof helperMark> }) {
  const task = useEngine((s) => s.botTasks.find((t) => t.id === it.taskId));
  const doer = useEngine((s) => (task && !task.helper ? botById(s.bots, task.botId) : undefined)) ?? lead;
  const helper = it.helper || task?.helper;
  return <ResultCard it={it} who={helper ? { mark: <ColourMark kind={mark} size={14} />, name: "Helper" } : { mark: <BotFace face={doer?.face} size={16} />, name: doer?.name ?? "The lead" }} />;
}

/**
  The pill over the chat: up to three of the group's faces, its name and a caret. It opens the group's menu, a small dialog (the
  app's pop-up): the name to change; who is in it, each bot and the helper with an x that takes it out (with Undo on a toast),
  never the last bot, which the group needs to lead; Bring in for each of your other bots while there is room, and for the
  helper while it is out; how many messages went between the bots; Stop all work or Go on, and End the group.
*/
function GroupMenu({ group, bots, mark, tasks, onEnd }: { group: BotGroup; bots: Bot[]; mark: ReturnType<typeof helperMark>; tasks: BotTask[]; onEnd: () => void }) {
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
  const members = membersOf(group);
  // A group needs a bot to lead it: the last one has no x (End the group is there for that).
  const canTake = members.length > 1;
  // Taken out, then said so on a toast whose Undo brings it back in (botGroups.bringIn): as lead, if it led.
  const takeOut = (botId: string, name: string, close: () => void) =>
    press(
      () => rpc("botGroups.takeOut", { id: group.id, botId }).then(() => void toast(`${name} left the group.`, { duration: 8000, action: { label: "Undo", onClick: () => void rpc("botGroups.bringIn", { id: group.id, botId }).catch(fail) } })),
      close,
    );
  const bringIn = (botId: string, close: () => void) => press(() => rpc("botGroups.bringIn", { id: group.id, botId }), close);
  const free = freeBots(group, bots);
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
          <GroupFaces faces={groupFaceList(group, bots)} helper={mark} size={20} shape="row" />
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
          {members.map((id, i) => {
            const bot = botById(bots, id);
            const name = bot?.name ?? "A bot";
            const sub = memberSub(bot, i === 0);
            return (
              <div key={id} className="lc-gc-mem">
                <MemberFace bot={bot} tasks={tasks} />
                <span className="lc-gc-mt">
                  <span className="lc-gc-mn">{name}</span>
                  {sub && <span className="lc-gc-ms">{sub}</span>}
                </span>
                {canTake && (
                  <button type="button" className="lc-ib l-focus lc-gc-x" aria-label={`Take ${name} out`} title={`Take ${name} out`} disabled={busy} onClick={() => takeOut(id, name, close)}>
                    <I.close size={16} />
                  </button>
                )}
              </div>
            );
          })}
          {group.helper && (
            <div className="lc-gc-mem">
              <span className="lc-gc-hl">
                <ColourMark kind={mark} size={20} />
              </span>
              <span className="lc-gc-mt">
                <span className="lc-gc-mn">Helper</span>
                <span className="lc-gc-ms">A plain session, no job of its own</span>
              </span>
              <button type="button" className="lc-ib l-focus lc-gc-x" aria-label="Take the helper out" title="Take the helper out" disabled={busy} onClick={() => takeOut("helper", "The helper", close)}>
                <I.close size={16} />
              </button>
            </div>
          )}
          {free.map((b) => (
            <button key={b.id} type="button" className="lc-gc-mem lc-gc-add l-focus" disabled={busy} onClick={() => bringIn(b.id, close)}>
              <span className="lc-gc-hl" aria-hidden>
                <I.plus size={16} />
              </span>
              <span className="lc-gc-mn">Bring in {b.name}</span>
              <BotFace face={b.face} state={b.paused ? "asleep" : "awake"} size={20} />
            </button>
          ))}
          {!group.helper && (
            <button type="button" className="lc-gc-mem lc-gc-add l-focus" disabled={busy} onClick={() => bringIn("helper", close)}>
              <span className="lc-gc-hl" aria-hidden>
                <I.plus size={16} />
              </span>
              <span className="lc-gc-mn">Bring in a helper</span>
              <ColourMark kind={mark} size={18} />
            </button>
          )}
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

/** A member's face in the menu, as it stands now (its own chat read here, so the pill doesn't redraw with every chat). */
function MemberFace({ bot, tasks }: { bot: Bot | undefined; tasks: BotTask[] }) {
  const chat = useEngine((s) => (bot ? s.chats.find((c) => c.id === bot.threadId) : undefined));
  return <BotFace face={bot?.face} who={bot?.id} state={bot ? botState(bot, chat, tasks) : "awake"} size={24} />;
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
  The plan card, "Who does what": a row for each bot (and the helper, if the lead gave it a part), each its face or logo, its
  name, its part and how it stands (groups.ts rowView). Before Start every row but the lead's has an x that leaves it out; a row
  left out is dimmed, with Bring in anyway when the lead found it not needed and Bring back when you left it out; a bot whose
  own job comes first says what its piece will wait for. After Start each row says how its work stands, a failure in the
  warning colour with Try again, and a bot's piece that waits behind its own job or is out of plan offers Use a helper. A row
  that waits for another row's work says so ("After “Make the change”, Pilot's part"), before Start and while it waits. An
  older plan is one quiet line.
*/
function PlanCard({ groupId, planId }: { groupId: string; planId: string }) {
  const group = useEngine((s) => s.botGroups.find((g) => g.id === groupId));
  const bots = useEngine((s) => s.bots);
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
  const mark = helperMark(botById(bots, group.leadId));
  const call = (go: () => Promise<unknown>) => {
    setBusy(true);
    void go()
      .catch(fail)
      .finally(() => setBusy(false));
  };
  const onRow = (row: GroupRow, what: "out" | RowAct, task: BotTask | undefined) =>
    call(() =>
      what === "again" && task
        ? rpc("botGroups.again", { id: group.id, taskId: task.id })
        : what === "helper" && task
          ? rpc("botGroups.toHelper", { id: group.id, taskId: task.id })
          : rpc("botGroups.row", { id: group.id, row: rowKey(row), out: what === "out" }),
    );
  return (
    <section className="lc-ccard lc-gc-plan" aria-label="Who does what">
      <h3 className="lc-gc-ph">Who does what</h3>
      <ul className="lc-gc-rows">
        {plan.rows.map((r) => (
          <PlanRow key={rowKey(r)} group={group} planId={plan.id} row={r} bot={r.who === "bot" ? botById(bots, r.botId) : undefined} waits={started ? undefined : rowWaits(plan, r, bots)} mark={mark} started={started} can={can} busy={busy} tasks={tasks} onRow={onRow} />
        ))}
      </ul>
    </section>
  );
}

const ACT_WORDS: Record<RowAct, string> = { anyway: "Bring in anyway", back: "Bring back", again: "Try again", helper: "Use a helper" };

function PlanRow({ group, planId, row, bot, waits, mark, started, can, busy, tasks, onRow }: { group: BotGroup; planId: string; row: GroupRow; bot: Bot | undefined; waits?: string; mark: ReturnType<typeof helperMark>; started: boolean; can: boolean; busy: boolean; tasks: BotTask[]; onRow: (row: GroupRow, what: "out" | RowAct, task: BotTask | undefined) => void }) {
  const task = rowTask(group, { id: planId }, row, tasks);
  // The helper's piece, once Use a helper took this row's piece over: the row says how it stands, and Try again is for it.
  const instead = rowHelperTask(group, { id: planId }, row, tasks);
  const piece = rowPiece(task, instead);
  const thread = useEngine((s) => (task?.threadId ? threadOf(s, task.threadId) : undefined));
  const insteadThread = useEngine((s) => (instead?.threadId ? threadOf(s, instead.threadId) : undefined));
  const helper = row.who === "helper";
  const name = helper ? "Helper" : (bot?.name ?? "A bot");
  const inGroup = helper ? group.helper : membersOf(group).includes(row.botId ?? "");
  const view = rowView(row, { started, leadId: group.leadId, task, thread, bot, own: started || helper ? undefined : ownFirst(row.botId, tasks), waits, inGroup, instead, insteadThread });
  // Before Start, what a row offers waits for the plan to be open; after it, Use a helper stands while the group does, and Try
  // again by the same rule as on the work's row in the chat (groups.ts againOn): off, saying why, while the group is stopped.
  const again = view.act === "again" ? againOn(piece, group) : undefined;
  const act = view.act && (view.act === "again" ? again : started ? !group.ended : can) ? view.act : undefined;
  const off = act === "again" ? again?.off : undefined;
  const who = helper ? "the helper" : name;
  return (
    <li className="lc-gc-row" data-out={row.out || undefined}>
      <span className="lc-gc-rf">{helper ? <ColourMark kind={mark} size={20} /> : <BotFace face={bot?.face} who={bot?.id} state={bot?.paused ? "asleep" : "awake"} size={22} />}</span>
      <span className="lc-gc-rt">
        <span className="lc-gc-rn">{name}</span>
        <span className="lc-gc-rp">{row.part}</span>
      </span>
      {view.state && (
        <span className="lc-gc-rs" data-tone={view.tone} title={view.state}>
          {view.state}
        </span>
      )}
      {act && (
        <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} aria-disabled={off ? true : undefined} title={off} onClick={() => !off && onRow(row, act, piece)}>
          {ACT_WORDS[act]}
        </button>
      )}
      {view.x && (
        <button type="button" className="lc-ib l-focus lc-gc-x" aria-label={`Leave ${who} out`} title={`Leave ${who} out`} disabled={!can || busy} onClick={() => onRow(row, "out", task)}>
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
  const bots = useEngine((s) => s.bots);
  return (
    <div className="lc-session lc-botchat lc-groupchat">
      <div className="lc-body lc-bc-body">
        <section className="lc-thread" aria-label={`Group chat ${group.name}`} aria-busy>
          <header className="lc-top lc-bc-top" data-drag>
            <span className="lc-grow" data-drag />
            <span className="lc-bc-pill lc-gc-pill">
              <GroupFaces faces={groupFaceList(group, bots)} helper={helperMark(botById(bots, group.leadId))} size={20} shape="row" />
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
