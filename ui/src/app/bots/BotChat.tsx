/*
  A bot's chat: its one conversation, which never ends. Over it a pill with its face and name, which shows or hides its page at
  the right (kept). Your messages are bubbles in its tint at the right, its words grey bubbles at the left, a day line between
  days; the work it starts, what came back and the changes to its own job or memory are rows of their own (ChatItems.tsx). It
  is the app's timeline underneath (errors, limits, notices, a turn's steps as one quiet line, streaming), and the app's message
  box without what belongs to a session. A question it asks docks at the box as any session's does, and stays after its turn.
  Under 760 wide the page covers the chat as a sheet rather than squeeze it (bots.css).
  A bot that moved to another computer (Bot.lives) keeps its chat here to read, with a line in the box's place saying where it
  lives now and Open there.
*/
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Bot, Item, Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { useStickToBottom } from "@liner/pro/agents/agents";
import { EngineAway, loadItems, rpc, useEngine, useItems } from "../engine";
import { Composer } from "../Composer";
import { AskDock, useDockAsk } from "../Ask";
import { I } from "../icons";
import { LiveLine, Timeline } from "../Timeline";
import { ShowSidebar } from "../ui";
import { useReadWhileShown } from "../unread";
import { wordRead, wordWrite } from "../kept.ts";
import { BotFace } from "./Face";
import { botState, dayWords, jobLine, saidWords } from "./words";
import { tintColour } from "./faces";
import { AskBubble, BotChange, ChatAsk, DayLine, plainAsk, ResultCard, RoutineOffer, WaitRow, WakeLabel, WorkRow, YouBubble } from "./ChatItems";
import { BotPage } from "./BotPage";
import { AwayCard } from "./AwayCard";
import { LivesBar } from "./Places";
import { hideQuiet, wakeLabels } from "./wake-words";
import "./bots.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const NONE = new Set<string>();
/** The items a chat draws its own way; a day line goes over the first of each day. */
const OWN = new Set<Item["kind"]>(["user", "work", "result", "botchange", "routineoffer", "botwait"]);
/** Its own tools (bot_work, bot_remember…), whose rows the chat already shows: never steps of a turn as well. */
const ownTool = (it: Item) => it.kind === "tool" && /(^|[_.:])bot_[a-z]+$/.test(it.tool);
const hhmm = (at: number) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** The chat's width at or under which its page is a sheet over it, not a column beside it (bots.css's container query). */
const SHEET_AT = 760;
/**
  Whether the page shows beside the chat: one choice for every bot, kept. Where it would be a sheet over the chat it never
  opens by itself, and opening it there by the pill doesn't change the choice kept for a wide window.
*/
const usePageOpen = (root: React.RefObject<HTMLElement | null>) => {
  const kept = () => wordRead(localStorage, "lc:bot-page", ["0", "1"], "1") !== "0";
  const narrow = () => (root.current?.clientWidth ?? Infinity) <= SHEET_AT;
  const [open, setOpen] = useState(kept);
  useLayoutEffect(() => {
    if (open && narrow()) setOpen(false);
  }, []);
  const set = (on: boolean) => {
    setOpen(on);
    if (!narrow()) wordWrite(localStorage, "lc:bot-page", on ? "1" : "0");
  };
  return [open, set] as const;
};

export function BotChat({ bot, chat, sidebar, onSidebar }: { bot: Bot; chat: Thread; sidebar: boolean; onSidebar: () => void }) {
  const project = useEngine((s) => s.projects.find((p) => p.id === chat.projectId));
  const tasks = useEngine((s) => s.botTasks);
  const threads = useEngine((s) => s.threads);
  const all = useItems(chat.id);
  // A wake that found nothing worth telling leaves nothing in the chat, not even a day line: its routine's row says when it checked.
  const items = useMemo(() => hideQuiet(all), [all]);
  // A small label over each turn it woke for by itself, in place of the words Liner Code woke it with. One map while the
  // labels stay the same, so a streamed word doesn't hand the turns a new `draw` and redraw them all.
  const wakesNow = useMemo(() => wakeLabels(items), [items]);
  const wakeKey = [...wakesNow].map(([id, w]) => `${id}:${w.runId}`).join();
  const wakes = useMemo(() => wakesNow, [wakeKey]);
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
  useEffect(() => {
    seen.current = null;
  }, [chat.id]);
  const { ref: scroller, contentRef, away, jump, stick, follow } = useStickToBottom();
  useEffect(() => stick(), [chat.id, loaded]);
  // Read once you look, as a session is.
  useReadWhileShown(chat.id, chat.unread);
  const root = useRef<HTMLDivElement>(null);
  const [pageOpen, setPageOpen] = usePageOpen(root);
  const pill = useRef<HTMLButtonElement>(null);
  // Whether the page is a sheet over the chat now (bots.css's container query), for its focus and its Esc.
  const [sheet, setSheet] = useState(false);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSheet(el.clientWidth <= SHEET_AT));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Closed by its × or Esc, the focus goes back to the pill that opened it.
  const closePage = () => (setPageOpen(false), requestAnimationFrame(() => pill.current?.focus()));
  const threadRef = useRef<HTMLElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const d = foot.current;
    if (!d) return;
    const ro = new ResizeObserver(() => d.offsetHeight > 0 && threadRef.current?.style.setProperty("--lc-dock-h", `${d.offsetHeight}px`));
    ro.observe(d);
    return () => ro.disconnect();
  }, []);

  // A day line over the first message, row or card of each day, with the time it came.
  const days = useMemo(() => {
    const out = new Map<string, string>();
    let last = "";
    for (const it of items) {
      if (!wakes.has(it.id) && (!OWN.has(it.kind) || (it.kind === "user" && it.from))) continue;
      const day = new Date(it.at).toDateString();
      if (day !== last) out.set(it.id, `${dayWords(it.at)} ${hhmm(it.at)}`);
      last = day;
    }
    return out;
  }, [items, wakeKey]);
  const dayKey = [...days.keys()].join();
  // A question answered while no turn waited comes back as your message "question\nanswer": that message says the answer alone,
  // and the question's bubble adds none. Answered while its turn waited, no message of yours carries it, so the question adds it.
  const echoes = useMemo(() => {
    const answerOf = new Map<string, string>();
    const told = new Map<string, string>();
    for (const it of items) {
      if (!plainAsk(it) || it.state !== "answered") continue;
      const q = it.questions[0].question;
      const a = it.answers?.[q];
      if (!a) continue;
      const echo = items.find((x) => x.kind === "user" && x.at >= it.at && x.text === `${q}\n${a}`);
      if (echo) answerOf.set(echo.id, a);
      else told.set(it.id, a);
    }
    return { answerOf, told };
  }, [items]);
  const newestJob = useMemo(() => items.findLast((x) => x.kind === "botchange" && x.what === "job")?.id, [items]);
  const echoKey = [...echoes.answerOf.keys(), ...echoes.told.keys()].join();
  const draw = useCallback(
    (it: Item) => {
      if (ownTool(it)) return null;
      if (plainAsk(it)) return <AskBubble it={it} echo={echoes.told.get(it.id)} />;
      const wake = wakes.get(it.id);
      if (!wake && !OWN.has(it.kind)) return undefined;
      // Liner Code's own words to wake the bot are never a message of yours; a routine's or a wait's leave its label.
      if (!wake && it.kind === "user" && it.from) return null;
      const node = wake ? <WakeLabel label={wake} /> : it.kind === "user" ? <YouBubble it={it} answer={echoes.answerOf.get(it.id)} /> : it.kind === "work" ? <WorkRow it={it} bot={bot} /> : it.kind === "result" ? <ResultCard it={it} /> : it.kind === "botchange" ? <BotChange it={it} botId={bot.id} newestJob={newestJob} /> : it.kind === "routineoffer" ? <RoutineOffer it={it} threadId={chat.id} bot={bot} /> : it.kind === "botwait" ? <WaitRow it={it} /> : null;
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
    [bot.id, bot.name, bot.face.shape, bot.face.tint, chat.id, dayKey, echoKey, newestJob, wakeKey],
  );

  const asking = useDockAsk(chat, bot.name);
  // Its open question, docked at the box when it is one with one answer to pick (ChatAsk); the box then answers it.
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
  const state = botState(bot, chat, tasks, threads);
  const empty = loaded && items.length === 0;
  const tint = tintColour(bot.face.tint);
  const turnOn = () => void rpc("bots.update", { id: bot.id, paused: false }).catch(fail);

  return (
    <div ref={root} className="lc-session lc-botchat" data-page={pageOpen || undefined} style={{ "--lc-bot-tint": tint } as CSSProperties}>
      <div className="lc-body lc-bc-body">
        <section ref={threadRef} className="lc-thread" aria-label={`Chat with ${bot.name}`}>
          <header className="lc-top lc-bc-top" data-drag>
            {!sidebar && <ShowSidebar onShow={onSidebar} />}
            <h1 className="l-sr-only">{bot.name}</h1>
            <span className="lc-grow" data-drag />
            <button ref={pill} type="button" className="lc-bc-pill l-focus" aria-expanded={pageOpen} aria-controls="lc-botpage" title={pageOpen ? `Hide ${bot.name}'s page` : `Show ${bot.name}'s page`} onClick={() => setPageOpen(!pageOpen)}>
              <BotFace face={bot.face} state={state} size={20} />
              <span className="lc-bc-pn">{bot.name}</span>
              <I.chevR size={12} className="lc-bc-pc" />
            </button>
            <span className="lc-grow" data-drag />
          </header>
          <div className="lc-stage">
            <div ref={scroller} className="lc-scroll">
              <div ref={contentRef} className="lc-scroll-in">
                {empty ? (
                  <div className="lc-bc-fresh">
                    <BotFace face={bot.face} state={state} size={56} />
                    <b>{bot.name}</b>
                    <span>{jobLine(bot.job) || "Getting to know its job"}</span>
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
                  <Timeline threadId={chat.id} items={items} docked chat teamCard={false} seen={seen.current ?? NONE} onGrow={follow} draw={draw} />
                )}
                {loaded && <AwayCard chatId={chat.id} />}
              </div>
            </div>
          </div>
          <Said chat={chat} name={bot.name} items={items} />
          <div ref={foot} className="lc-thread-foot">
            {away && (
              <button type="button" className="lc-jump l-glass l-focus" onClick={jump}>
                <I.chevD size={14} />
                Latest
              </button>
            )}
            {loaded && <LiveLine threadId={chat.id} />}
            {bot.lives ? (
              <LivesBar name={bot.name} lives={bot.lives} open={{ kind: "bot", id: bot.id }} />
            ) : project && (
              <div className="lc-compose">
                <Composer
                  variant="session"
                  project={project}
                  thread={chat}
                  settings={{ agent: chat.agent, model: chat.model, effort: chat.effort ?? "", access: chat.access }}
                  onSettings={() => {}}
                  onSend={send}
                  onStop={() => void rpc("thread.stop", { id: chat.id }).catch(fail)}
                  busy={busy}
                  placeholder={question && !asking ? "Or say it your way" : busy ? "Write while it works: it goes when the turn ends" : `Write to ${bot.name}`}
                  autoFocus
                  ask={asking ?? undefined}
                  top={asking ? <AskDock dock={asking} /> : question ? <ChatAsk threadId={chat.id} it={question} /> : undefined}
                  bot={{ name: bot.name, paused: bot.paused ? { onTurnOn: turnOn } : undefined }}
                />
              </div>
            )}
          </div>
        </section>
        {pageOpen && <BotPage bot={bot} chat={chat} sheet={sheet} onClose={closePage} />}
      </div>
    </div>
  );
}

/**
  What the bot says, for a screen reader: once a turn of its ends, its words (cut to about 200 characters), or that it asks you
  something, stopped, ran out of plan or ran into a problem. Polite, so it never cuts into what is being read.
*/
function Said({ chat, name, items }: { chat: Thread; name: string; items: Item[] }) {
  const [said, setSaid] = useState("");
  const was = useRef(chat.status);
  useEffect(() => {
    const before = was.current;
    was.current = chat.status;
    if (before !== "running" || chat.status === "running") return;
    setSaid(saidWords(name, chat, items));
  }, [chat.status]);
  return (
    <p className="l-sr-only" role="status" aria-live="polite">
      {said}
    </p>
  );
}

/** A bot whose chat hasn't come in from the engine yet: its pill and a quiet line, not a blank page. */
export function BotWaits({ bot }: { bot: Bot }) {
  return (
    <div className="lc-session lc-botchat" style={{ "--lc-bot-tint": tintColour(bot.face.tint) } as CSSProperties}>
      <div className="lc-body lc-bc-body">
        <section className="lc-thread" aria-label={`Chat with ${bot.name}`} aria-busy>
          <header className="lc-top lc-bc-top" data-drag>
            <span className="lc-grow" data-drag />
            <span className="lc-bc-pill">
              <BotFace face={bot.face} size={20} />
              <span className="lc-bc-pn">{bot.name}</span>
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
