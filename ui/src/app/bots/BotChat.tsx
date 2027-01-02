/*
  A bot's chat: its one conversation, which never ends. Over it, in the middle, a pill with its face and name, which shows or
  hides its profile at the right (kept), and at the right its menu and, while the profile is closed, the button that opens it.
  Your messages are bubbles in its tint at the right, its words grey bubbles at the left, a day line between days; the sessions it
  starts, its questions with their lettered answers and the bots it makes for you are cards (BotCards.tsx, MakeCard.tsx); what came back
  and the changes to its own job or memory are rows of their own (ChatItems.tsx). It is the app's timeline underneath (errors,
  limits, notices, a turn's steps as one quiet line, streaming), and the app's message box without what belongs to a session.
  A bot that answers customers on Telegram has a card here for each who waits (telegram/CustomerCard.tsx). Their words are for your eyes:
  they are no messages of this chat, take no reply and no reaction, and the bot's model is never given them.
  Its settings open over it and what stands beside it, on the same sheet (BotSettings.tsx), and both are as they were once they close.
  A question stays in the chat after its turn, and what you write in the box answers it in your own words.
  It opens with its newest turns, and Show earlier over them brings more (use-drawn.ts); what it works out, it works out from the whole chat.
  Under 760 wide the page covers the chat as a sheet rather than squeeze it (bots.css).
  A bot that moved to another computer (Bot.lives) keeps its chat here to read, with a line in the box's place saying where it
  lives now and Open there. While it moves the box stays, under one quiet line, and what you write is kept for it (Moving.tsx), on
  whichever side shows it; a move that stopped has a card at the end of the chat (MoveCard.tsx).
*/
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Bot, Item, Thread } from "@contracts";
import { helloSpent, neverSpoke } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { useStickToBottom } from "@liner/pro/agents/agents";
import { EngineAway, herePlace, loadItems, rpc, useEngine, useItems } from "../engine";
import { askSpot } from "../message-spot.ts";
import { useSpot } from "../use-spot";
import { Composer, rereadDraft, writeFor, type Outgoing } from "../Composer";
import { AskDock, useDockAsk } from "../Ask";
import { StopCard, useStopCard } from "../StopCard";
import { I, MARK_WORD, StateMark } from "../icons";
import { clock } from "../model";
import { Timeline } from "../Timeline";
import { ContextMenu, Held, Row, Sep, ShowSidebar, usePresence, useSteady } from "../ui";
import { MOTION } from "../motion";
import { watchFoot, wordsOnce } from "../session-moves.ts";
import { useReadWhileShown } from "../unread";
import { wordRead, wordWrite } from "../kept.ts";
import { BotFace } from "./Face";
import { botById, botState, dayWords, jobLine, saidWords } from "./words";
import { pageAfter, workGroups } from "./page-words";
import { dayLines, echoesOf } from "./chat-lines.ts";
import { useDrawn } from "./use-drawn";
import { waitsFrom } from "./drawn-turns.ts";
import { cardKept, FoldersCard, ProposalCard, QuestionCard, WorkAsks, WorkCard } from "./BotCards";
import { DeleteBot } from "./DeleteBot";
import { MakeCard } from "./MakeCard";
import { putAgain } from "./make-bots";
import { botInWindow } from "./bot-window.ts";
import { planNeeds } from "./plan-words";
import { asleepWords, limitWords, needsSignIn } from "./first-run";
import { tintColour } from "./faces";
import { BotChange, DayLine, RoutineOffer, WaitRow, WakeLabel, YouBubble } from "./ChatItems";
import { onAskBot, withAsk } from "./ask-bot.ts";
import { BotPage } from "./BotPage";
import { BotSettings, canTake } from "./BotSettings";
import { AwayCard } from "./AwayCard";
import { BackupLine, CapCard, FactsLine, HoldCards, PauseLine, StuckCard } from "./Safety";
import { pausedBox } from "./safety-words";
import { openTalk, TalkPanel, useTalk } from "./Chain";
import { BotLine, CameBack, TalkBar } from "./DirectLines";
import { LandCard, PlanCard } from "./PlanCard";
import { Message, MessageActions, ReplyLine, useReplying } from "./MessageActions";
import { LivesBar } from "./Places";
import { MoveCard } from "./MoveCard";
import { HeldMessages, holdFor, MovingLine, useMoving } from "./Moving";
import { aloneWords, asThere, withArrival } from "./always-words";
import { atItsEnd, takesItsPlace } from "./at-its-end";
import { Opening } from "./Opening";
import { pageSeen } from "./tell";
import { Thinking } from "./Thinking";
import { TwiceCard } from "./TwiceCard";
import { ServerChip } from "./ServerChip";
import { serverName } from "./server-words";
import { useOnline } from "../online";
import { LOOK_FOR_MS, LOOK_MS } from "../sign-in-wait";
import { useBox } from "../settings/InstaboxParts";
import { rests, sleeps } from "../settings/instabox-words.ts";
import { keysInside } from "./settings/over-window";
import { QuickAsks } from "./settings/QuickAsks";
import { SkillOffer } from "./settings/SkillOffer";
import { hideQuiet, wakeLabels } from "./wake-words";
import { AppAskCard, AppOfferCard, AppUses } from "./apps/AppCards";
import { DeskAskCard, DeskUsed } from "./desk/DeskItems";
import { DeskView } from "./desk/DeskView";
import { onOpenDesk, type DeskAsk } from "./desk/open-desk";
import { AppsPopUp } from "./apps/AppsPopUp";
import { readGroups } from "./apps/app-words";
import { ConnectCard, TroubleCard } from "./telegram/ConnectCard";
import { CustomerCard, forgetTyped } from "./telegram/CustomerCard";
import { CustomersDone } from "./telegram/CustomersDone";
import { anyWaits, waitWords } from "./telegram/customer-words.ts";
import { onBotPart, onTools } from "./telegram/open-part";
import { ToolOffer } from "./tools/ToolOffer";
import { useStill } from "./telegram/still";
import { bridge } from "../bridge";
import * as os from "../os";
import { useStops } from "./stops";
import { hhmm } from "../when.ts";
import "./bots.css";
import "./bot-page.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const NONE = new Set<string>();
/** The items a chat draws its own way; a day line goes over the first of each day. */
const OWN = new Set<Item["kind"]>(["user", "work", "result", "botchange", "routineoffer", "skilloffer", "tooloffer", "botwait", "question", "botmake", "botproposal", "botfolders", "botstuck", "botbackup", "botfacts", "botplan", "botline", "customerask", "customersdone", "appask", "appoffer", "appuse", "deskask", "deskuse"]);
/** Its own tools (bot_work, bot_remember, app_use…), whose rows the chat already shows: never steps of a turn as well. */
const ownTool = (it: Item) => it.kind === "tool" && /(^|[_.:])(bot_[a-z]+|app_(find|use|connect)|computer_[a-z]+)$/.test(it.tool);
/** What the chat doesn't draw between two rows that stand together: its own tools' calls, a turn's mark, a thought, a step that went well. */
const unseen = (it: Item) => ownTool(it) || it.kind === "turn" || it.kind === "reasoning" || (it.kind === "tool" && it.status !== "failed");

/** Whether the focus came into the chat by Tab, from somewhere else in the window. A menu or a dialog that hands it back as it shuts took nobody there: Settings, picked in the chat's menu, would shut again at once. */
const byTab = (from: EventTarget | null) => from instanceof Element && !document.documentElement.hasAttribute("data-pointer") && !from.closest('[role="menu"], [role="dialog"], dialog');

/** The chat's width at or under which its page is a sheet over it, not a column beside it (bots.css's container query). */
const SHEET_AT = 760;
/**
  Whether the page shows beside the chat: one choice for every bot, kept. Where it would be a sheet over the chat it never
  opens by itself, and opening it there by the pill doesn't change the choice kept for a wide window.
*/
const usePageOpen = (root: React.RefObject<HTMLElement | null>) => {
  // A bot's own window (bot-window.ts) keeps its choice to itself: the app's window goes on with the one it has.
  const store = botInWindow() ? sessionStorage : localStorage;
  const kept = () => wordRead(store, "lc:bot-page", ["0", "1"], "1") !== "0";
  const narrow = () => (root.current?.clientWidth ?? Infinity) <= SHEET_AT;
  const [open, setOpen] = useState(kept);
  useLayoutEffect(() => {
    if (open && narrow()) setOpen(false);
  }, []);
  const set = (on: boolean) => {
    setOpen(on);
    if (!narrow()) wordWrite(store, "lc:bot-page", on ? "1" : "0");
  };
  return [open, set] as const;
};

export function BotChat({ bot, chat, sidebar, onSidebar }: { bot: Bot; chat: Thread; sidebar: boolean; onSidebar: () => void }) {
  const project = useEngine((s) => s.projects.find((p) => p.id === chat.projectId));
  // In a server's page its name stands beside the bot's (ServerPage.tsx).
  const onServer = useEngine((s) => serverName(s));
  // The Instabox computer this page's server is: it sleeps when nothing runs, and what is written here wakes it.
  const box = useBox(herePlace || undefined);
  const tasks = useEngine((s) => s.botTasks);
  const threads = useEngine((s) => s.threads);
  // Standing in for its page on the server it lives on, till that is up (Opening.tsx): it looks as that will.
  const opening = useContext(Opening);
  const kept = useItems(chat.id);
  const all = useMemo(() => (opening ? withArrival(kept, bot) : kept), [kept, Boolean(opening), bot.lives?.moveId, bot.name]);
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
  const jumpLife = usePresence(away, MOTION.menuOut);
  useEffect(() => stick(), [chat.id, loaded]);
  // A customer's card stays where it is while you are at it, so a press never lands on another's.
  useStill(scroller, contentRef, useMemo(() => anyWaits(items), [items]));
  // A message found by the search, in place of the chat's end, with the chat drawn as far back as it is.
  useSpot(chat.id, scroller, loaded, (id) => reach(all.find((x) => x.id === id)?.turn ?? Infinity));
  // Read once you look, as a session is.
  useReadWhileShown(chat.id, chat.unread);
  const root = useRef<HTMLDivElement>(null);
  // Back from the computer it lived on, in the place of its page there: at its newest message, and with the caret after your words, as they stood.
  const back = useRef(false);
  useLayoutEffect(() => void (back.current = takesItsPlace(bot.id)), []);
  useLayoutEffect(() => (back.current && loaded && root.current ? atItsEnd(root.current) : undefined), [loaded]);
  useEffect(() => (back.current ? queueMicrotask(() => rereadDraft(chat.id)) : undefined), []);
  // In a server's page the window says when: while that page is out of sight, the keyboard is the window's (server-page.ts TAKE_KEYS).
  const [keys] = useState(() => !herePlace || pageSeen());
  const [pageOpen, setPageOpen] = usePageOpen(root);
  const pill = useRef<HTMLButtonElement>(null);
  // What bots said to each other, opened from a line of the chat, stands where the page does; leaving the chat lets go of it.
  const talk = useTalk(bot.id);
  useEffect(() => () => openTalk(null), [bot.id]);
  // The column beside the chat: closed, it stays as it was, inert, while its room shuts (bots.css .lc-bc-col).
  const column = usePresence(Boolean(talk) || pageOpen, MOTION.sideShut);
  // A plan of its waits for Start: writing asks for another.
  const plans = useEngine((s) => s.botPlans);
  const stops = useStops();
  const planWaits = planNeeds(bot, plans, [], []) === "start";
  // Whether the page is a sheet over the chat now (bots.css's container query), for its focus and its Esc.
  const [sheet, setSheet] = useState(false);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSheet(el.clientWidth <= SHEET_AT));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // The chat takes another width as the column opens or shuts: its bubbles break their lines once, for where they end.
  const columnOn = pageOpen || Boolean(talk);
  const besideWas = useRef(columnOn);
  useLayoutEffect(() => {
    if (besideWas.current === columnOn) return;
    besideWas.current = columnOn;
    wordsOnce(root.current?.querySelector<HTMLElement>(":scope > .lc-body") ?? null);
  }, [columnOn]);
  // Closed by its × or Esc, the focus goes back to the pill that opened it.
  const closePage = () => (setPageOpen(false), requestAnimationFrame(() => pill.current?.focus()));
  const threadRef = useRef<HTMLElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const d = foot.current;
    if (!d) return;
    return watchFoot({ foot: d, thread: () => threadRef.current, chat: () => scroller.current, follow });
  }, []);

  // It spoke first: its hello, a turn with no message of yours over it, whose mark carries the chat's first day line. A chat that
  // starts with a turn the bot woke for by itself has that turn's label there instead.
  const hello = items[0]?.kind === "turn" && !wakes.has(items[0].id) ? items[0].id : undefined;
  // When it was said, over the first message, row or card of each day and again after a quiet hour, as in any talk.
  const days = useMemo(() => dayLines(items, (it) => it.id === hello || wakes.has(it.id) || (OWN.has(it.kind) && !(it.kind === "user" && it.from))), [items, wakeKey, hello]);
  // With today's date, so a chat left open past midnight says Yesterday from its next change on.
  const dayKey = [new Date().toDateString(), ...days.keys()].join();
  // A question answered while no turn waited comes back as your message "question\nanswer". Its card shows what you picked, so that
  // message isn't drawn again; an answer in your own words is, as your bubble.
  const echoes = useMemo(() => echoesOf(items), [items]);
  // The sessions it started together stand on one card, drawn at the first of them.
  const works = useMemo(() => workGroups(items, unseen), [items]);
  const workKey = [...works].map(([id, l]) => `${id}:${l.length}`).join();
  // And what it read in its apps, one after the other, on one row.
  const reads = useMemo(() => readGroups(items, unseen), [items]);
  const readKey = [...reads].map(([id, l]) => `${id}:${l.length}`).join();
  // What of it is on the page: its newest turns, from the first card that waits for you, and more as you ask for it. All that is worked out here is worked out from the whole chat.
  const { drawn, more, earlier, reach } = useDrawn({ chatId: chat.id, items, loaded, scroller, groups: () => [...works.values(), ...reads.values()], waits: () => (bot.lives ? undefined : waitsFrom(items, plans, tasks)) });
  // A customer's chat, asked for on a card: on the profile's Customers tab, in place of what else stands beside the chat.
  const [customer, setCustomer] = useState<string | null>(null);
  // In place of a talk between bots, if one stands there: the focus is the page's then, not the talk's line's.
  const beside = (press: "name" | "profile") => {
    const to = pageAfter(press, { talk: Boolean(talk), page: pageOpen });
    openTalk(null, false);
    setPageOpen(to);
  };
  // Its settings, over the chat. What opened them has the focus again as they close; for the menu's row, gone by then, the menu's button.
  const [settings, setSettings] = useState(false);
  const settingsLife = usePresence(settings, MOTION.sheetOut);
  const opener = useRef<Element | null>(null);
  const openSettings = useSteady((from: Element | null = document.activeElement) => {
    if (!settings) opener.current = from;
    setSettings(true);
  });
  // Only from inside them, or from nowhere: on a row of the list you pressed, the keyboard stays on that row.
  const shutSettings = useSteady(() => {
    const back = keysInside(window);
    setSettings(false);
    if (back) requestAnimationFrame(() => (canTake(opener.current) ? opener.current : pill.current)?.focus({ preventScroll: true }));
  });
  const seeCustomer = useSteady((id: string) => (openTalk(null, false), setCustomer(id), setPageOpen(true)));
  // A tool just put in shows on the profile's Tools tab, beside the chat and never over it.
  const [toTools, setToTools] = useState(0);
  const seeTools = useSteady(() => {
    setToTools((n) => n + 1);
    if (!sheet && !talk) setPageOpen(true);
  });
  useEffect(() => onTools(bot.id, seeTools), [bot.id]);
  // And from there back to the card they wait on: it comes into view as a message the search found does, with the keyboard on it.
  const showAsk = useSteady((id: string) => {
    if (sheet) setPageOpen(false);
    // Looked for in the chat and not on the page, which may not go back that far yet.
    const it = items.findLast((x) => x.kind === "customerask" && x.customer === id);
    if (!it || !anyWaits([it])) return;
    askSpot(chat.id, it.id);
    let left = 30;
    const focus = () => {
      const card = root.current?.querySelector<HTMLElement>(`.lc-cu[data-asking][data-customer="${CSS.escape(id)}"]:not(.lc-gone *)`);
      if (card) (card.querySelector<HTMLElement>("textarea") ?? card).focus({ preventScroll: true });
      else if (--left) requestAnimationFrame(focus);
    };
    requestAnimationFrame(() => requestAnimationFrame(focus));
  });
  useEffect(() => onBotPart(bot.id, () => openSettings()), [bot.id]);
  // Nothing said yet: a limit its hello met has nothing to carry on, so its row says what comes in place of a session's presses for that.
  const mute = useMemo(() => neverSpoke(items), [items]);
  const newestFolders = useMemo(() => items.findLast((x) => x.kind === "botfolders")?.id, [items]);
  const newestJob = useMemo(() => items.findLast((x) => x.kind === "botchange" && x.what === "job")?.id, [items]);
  // The dropped cards whose bots stand on a later one, which say nothing any more.
  const remade = useMemo(() => putAgain(items), [items]);
  const remadeKey = [...remade].join();
  const echoKey = [...echoes].map(([id, a]) => `${id}:${a ?? ""}`).join();
  const draw = useCallback(
    (it: Item) => {
      if (ownTool(it)) return null;
      const day = days.get(it.id);
      const when = day === undefined ? "" : `${dayWords(day)} ${hhmm(day)}`;
      // Over a chat it opened itself, the first line says how it came to be.
      if (it.id === hello) return <DayLine words={`${when}${bot.main ? "" : ` · You made ${bot.name}`}`} />;
      if (mute && it.kind === "limit") return <HelloLimit it={it} bot={bot} spent={!bot.owesHello || helloSpent(items)} />;
      const wake = wakes.get(it.id);
      if (!wake && !OWN.has(it.kind)) return undefined;
      // Liner Code's own words to wake the bot are never a message of yours; a routine's or a wait's leave its label.
      if (!wake && it.kind === "user" && it.from) return null;
      // Work that ended as its turn got stuck is told by that card, not by a second one for the same thing.
      if (it.kind === "result" && it.stuck) return null;
      // Asked for again, a tool has its newer card.
      if (it.kind === "tooloffer" && it.state === "replaced") return null;
      // An answer its card shows, and work or a read that stands with the one before it.
      if (!wake && ((it.kind === "user" && echoes.get(it.id) === null) || (it.kind === "work" && !works.has(it.id)) || (it.kind === "appuse" && !reads.has(it.id)))) return null;
      const node = wake ? <WakeLabel label={wake} /> : it.kind === "user" ? <YouBubble it={it} answer={echoes.get(it.id) ?? undefined} /> : it.kind === "work" ? <WorkCard rows={works.get(it.id)!} bot={bot} /> : it.kind === "question" ? <Message it={it} className="lc-bc-asked"><QuestionCard it={it} threadId={chat.id} away={Boolean(bot.lives)} /></Message> : it.kind === "botmake" ? <MakeCard it={it} threadId={chat.id} bot={bot} again={remade.has(it.id)} away={Boolean(bot.lives)} /> : it.kind === "botproposal" ? <ProposalCard it={it} threadId={chat.id} bot={bot} /> : it.kind === "botfolders" ? <FoldersCard bot={bot} old={it.id !== newestFolders} /> : it.kind === "result" ? <CameBack it={it} bot={bot} /> : it.kind === "botchange" ? <BotChange it={it} botId={bot.id} newestJob={newestJob} /> : it.kind === "routineoffer" ? <RoutineOffer it={it} threadId={chat.id} bot={bot} /> : it.kind === "skilloffer" ? <SkillOffer it={it} threadId={chat.id} bot={bot} /> : it.kind === "tooloffer" ? <ToolOffer it={it} threadId={chat.id} bot={bot} /> : it.kind === "botwait" ? <WaitRow it={it} /> : it.kind === "botplan" ? <PlanCard planId={it.planId} /> : it.kind === "botline" ? <BotLine it={it} botId={bot.id} /> : it.kind === "botstuck" ? <StuckCard it={it} bot={bot} /> : it.kind === "botbackup" ? <BackupLine it={it} /> : it.kind === "botfacts" ? <FactsLine facts={it.facts} threadId={it.threadId} bot={bot} item={it.id} asked={it.asked} /> : it.kind === "customerask" ? <CustomerCard it={it} botId={bot.id} threadId={chat.id} onOpen={bot.telegram && seeCustomer} /> : it.kind === "customersdone" ? <CustomersDone it={it} onOpen={bot.telegram && seeCustomer} /> : it.kind === "appask" ? <AppAskCard it={it} threadId={chat.id} who={bot.name} away={Boolean(bot.lives)} /> : it.kind === "appoffer" ? <AppOfferCard it={it} threadId={chat.id} bot={bot} away={Boolean(bot.lives)} /> : it.kind === "appuse" ? <AppUses rows={reads.get(it.id)!} /> : it.kind === "deskask" ? <DeskAskCard it={it} bot={bot} away={Boolean(bot.lives)} /> : it.kind === "deskuse" ? <DeskUsed it={it} /> : null;
      return when ? (
        <>
          <DayLine words={when} />
          {node}
        </>
      ) : (
        node
      );
    },
    // The cards read the bot itself: its projects and the model it thinks with, beside its name and face.
    [bot, chat.id, hello, mute, mute && items.length, dayKey, echoKey, workKey, readKey, newestJob, newestFolders, remadeKey, wakeKey],
  );

  // While it works its own face says so where its next words will stand; no clock and no steps are in a chat.
  const thinking = useCallback(({ after, quiet }: { after: boolean; quiet?: string }) => <Thinking bot={bot} after={after} quiet={quiet} />, [bot]);
  const asking = useDockAsk(chat, bot.name);
  const stop = useStopCard(chat);
  // The card that asks now.
  const question = useMemo(() => items.findLast((x): x is Extract<Item, { kind: "question" }> => x.kind === "question" && x.state === "asking"), [items]);
  const busy = chat.status === "running";
  // The message the next one answers, picked beside it (MessageActions.tsx). The engine reads its words itself: only its id goes.
  const replying = useReplying(chat.id, items);
  const toBox = () => requestAnimationFrame(() => root.current?.querySelector<HTMLTextAreaElement>(".lc-composer textarea.lc-field")?.focus());
  // Asked for on its profile or in its settings: the words stand in the box, with nothing over it, and go once you send them.
  const asked = useRef<string>(undefined);
  const askFor = useSteady((words: string) => {
    if (settings) setSettings(false);
    if (sheet) setPageOpen(false);
    replying.set(undefined);
    // Once what stood over the box is gone from it: under a dialog or the settings it takes no keyboard.
    requestAnimationFrame(() => (writeFor(chat.id, (had) => withAsk(had, words, asked.current)), (asked.current = words)));
  });
  useEffect(() => onAskBot(bot.id, askFor), [bot.id]);
  const send = async (m: { text: string; files: { name: string; data: string }[]; mode: "queue" | "steer"; reply?: string }) => {
    // Said your way while a card asks one question: your words are its answer, said by naming the card. A reply says itself what it answers.
    const answers = question && question.questions.length === 1 && !asking && m.text.trim() && !m.files.length ? question.id : undefined;
    const reply = m.reply ?? replying.it?.id ?? answers;
    const putBack = replying.take();
    try {
      // Whatever goes settles the card with what is picked on it, as the engine has it: the last word typed there is waited for.
      if (question) await cardKept(question.id);
      await rpc("thread.send", { id: chat.id, text: m.text, files: m.files, mode: m.mode, ...(reply ? { reply } : {}) });
      stick();
    } catch (e) {
      putBack();
      fail(e);
      throw e;
    }
  };
  // On its way to another computer: the box stays, and what is written once it is held here goes to the engine that keeps it (Moving.tsx).
  const moving = useMoving(bot);
  const write = moving?.holds || opening ? (m: Outgoing) => holdFor(bot, m, send).then(() => (replying.set(undefined), stick())) : send;
  const pause = useEngine((s) => s.botsPause);
  const state = botState(bot, chat, tasks, threads, Boolean(pause), plans, stops);
  const [menu, setMenu] = useState<{ x: number; y: number; under: DOMRect } | null>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const empty = loaded && items.length === 0;
  // Its hello failed or was stopped, and nothing was said since: it can be woken again from under that. Not while the card over the box says what stopped it, which has the press for that.
  const unsaid = loaded && !empty && !busy && !stop && !bot.paused && !bot.lives && !pause && mute;
  // Customers who wait need no hello of it.
  const customers = items.some((x) => x.kind === "customerask" || x.kind === "customersdone");
  // Disconnected with its customers' chats deleted: what you had typed to them isn't kept either.
  const noCustomers = loaded && !bot.telegram && !customers;
  useEffect(() => {
    if (noCustomers) forgetTyped(bot.id);
  }, [noCustomers, bot.id]);
  // Its computer, over the chat: opened from its row in the profile, or from the card that asks for the person there.
  const [desk, setDesk] = useState<DeskAsk | null>(null);
  useEffect(() => (setDesk(null), onOpenDesk(bot.id, setDesk)), [bot.id]);
  const tint = tintColour(bot.face.tint);
  const turnOn = () => void rpc("bots.update", { id: bot.id, paused: false }).catch(fail);

  return (
    <div ref={root} className="lc-session lc-botchat lc-onebot" data-page={pageOpen || talk ? true : undefined} style={{ "--lc-bot-tint": tint } as CSSProperties}>
      {desk && !bot.lives && <DeskView key={bot.id} bot={bot} ask={desk} onClose={() => setDesk(null)} />}
      {/* Under its settings nothing of the chat is pressed, reached by Tab or read out; the lists beside it are. */}
      <div className="lc-body lc-bc-body" inert={settings || undefined}>
        {/* The sheet covers a part of the chat and not all of it, so the chat is never inert: it can still be scrolled and pressed. Tab goes on to what is under the sheet, so then the sheet makes way. */}
        <section ref={threadRef} className="lc-thread" aria-label={`Chat with ${bot.name}`} onFocus={(e) => sheet && (talk || pageOpen) && e.target !== pill.current && byTab(e.relatedTarget) && (openTalk(null, false), setPageOpen(false))}>
          <header className="lc-top lc-bc-top" data-drag>
            <span className="lc-bc-side" data-drag>
              {!sidebar && <ShowSidebar onShow={onSidebar} />}
            </span>
            <h1 className="l-sr-only">{bot.name}</h1>
            <button ref={pill} type="button" className="lc-bc-pill l-focus" aria-expanded={pageOpen && !talk} aria-controls="lc-botpage" title={pageOpen && !talk ? `Hide ${bot.name}'s profile` : `Show ${bot.name}'s profile`} onClick={() => beside("name")}>
              <BotFace face={bot.face} who={bot.id} state={state} size={20} />
              <span className="lc-bc-pn">{bot.name}</span>
              {opening ? <ServerChip id={opening.id} name={opening.name} /> : onServer && !bot.lives && <ServerChip id={herePlace} name={onServer} instabox={Boolean(box)} />}
            </button>
            <span className="lc-bc-side" data-end="" data-drag>
              <button ref={moreButton} type="button" className="lc-ib l-focus" aria-label={`More about ${bot.name}`} title="More" aria-haspopup="menu" aria-expanded={menu !== null} data-open={menu ? "" : undefined} onClick={(e) => { const under = e.currentTarget.getBoundingClientRect(); setMenu(menu ? null : { x: under.left, y: under.bottom, under }); }}>
                <I.more size={16} />
              </button>
              {/* Only while the profile isn't to be seen: open, its own × is the one way to shut it. The × of its settings stands over this one too (BotPage.tsx): the second click of a double one there isn't meant for it. */}
              {(!pageOpen || talk) && (
                <button type="button" className="lc-ib l-focus" aria-label={`Show ${bot.name}'s profile`} title="Show its profile" onClick={(e) => e.detail < 2 && beside("profile")}>
                  <I.panel size={16} />
                </button>
              )}
            </span>
          </header>
          <BotMenu bot={bot} at={menu} onClose={() => setMenu(null)} onSettings={() => openSettings(moreButton.current)} />
          <div className="lc-stage">
            <div ref={scroller} className="lc-scroll">
              <div ref={contentRef} className="lc-scroll-in">
                {empty ? (
                  <Fresh key={`fresh:${bot.id}`} bot={bot} chat={chat} state={state} />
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
                  <MessageActions threadId={chat.id} name={bot.name} writes={!bot.lives && !bot.paused && !bot.retired && !chat.remote} items={items} onReply={(it) => (replying.set(it.id), toBox())}>
                    {more && (
                      <button type="button" className="lc-btn l-focus lc-bc-earlier" data-kind="ghost" data-size="sm" onClick={earlier}>
                        Show earlier
                      </button>
                    )}
                    <Timeline threadId={chat.id} items={drawn} docked chat teamCard={false} seen={seen.current ?? NONE} onGrow={follow} draw={draw} thinking={thinking} />
                  </MessageActions>
                )}
                {unsaid && (customers ? null : (
                  <p className="lc-bk-line">
                    <WakeUp bot={bot} />
                  </p>
                ))}
                {loaded && !bot.lives && <ConnectCard key={bot.id} bot={bot} />}
                {loaded && !bot.lives && <WorkAsks bot={bot} />}
                {loaded && <LandCard botId={bot.id} items={items} />}
                {loaded && <TalkBar botId={bot.id} />}
                {loaded && !opening && <AwayCard chatId={chat.id} />}
                {loaded && !bot.lives && <HoldCards bot={bot} />}
                {loaded && !bot.lives && <CapCard bot={bot} />}
                {loaded && !bot.lives && <PauseLine />}
                {loaded && !bot.lives && <TwiceCard bot={bot} />}
                {loaded && <MoveCard bot={bot} />}
                {loaded && <HeldMessages bot={bot} items={items} moving={moving} />}
                {loaded && !bot.lives && box && sleeps(box) && (
                  <p className="lc-bk-line" role="status">
                    <I.snooze size={14} />
                    {(rests(box) && box.why) || `${box.name} is asleep. It wakes when you write.`}
                  </p>
                )}
                {loaded && !bot.lives && <TroubleCard key={`trouble:${bot.id}`} bot={bot} />}
              </div>
            </div>
          </div>
          <Said chat={chat} name={bot.name} items={items} />
          {!bot.lives && <AppsPopUp key={bot.id} bot={bot} />}
          {/* A customer who writes comes without a turn of the bot's, so it is said here: that they wait, never their words. */}
          {bot.telegram && (
            <p className="l-sr-only" role="status">
              {waitWords(bot.customersWait) ?? ""}
            </p>
          )}
          <div ref={foot} className="lc-thread-foot">
            {jumpLife.mounted && (
              <button type="button" className="lc-jump l-glass l-focus" data-closing={jumpLife.closing || undefined} inert={jumpLife.closing || undefined} aria-label="To the newest message" title="Newest" onClick={jump}>
                <I.down size={16} />
              </button>
            )}
            {bot.lives && !moving && !opening ? (
              <LivesBar name={bot.name} lives={bot.lives} open={{ kind: "bot", id: bot.id }} />
            ) : project && (
              <div className="lc-compose">
                {moving && <MovingLine line={moving.line} still={moving.settles} />}
                <Composer
                  variant="session"
                  project={project}
                  thread={chat}
                  settings={{ agent: chat.agent, model: chat.model, effort: chat.effort ?? "", access: chat.access }}
                  onSettings={() => {}}
                  onSend={write}
                  onStop={() => void rpc("thread.stop", { id: chat.id }).catch(fail)}
                  busy={busy}
                  placeholder={pause ? pausedBox(bot.name) : planWaits ? `Message ${bot.name}, or say what to change` : `Message ${bot.name}`}
                  autoFocus={keys}
                  ask={asking ?? undefined}
                  // The one card over the box, as a session has it: what it asks, else why it can't answer now.
                  dock={asking ? <AskDock dock={asking} /> : stop ? <StopCard thread={chat} card={stop} /> : undefined}
                  top={replying.it && !bot.paused ? <ReplyLine it={replying.it} name={bot.name} alone={moving?.holds || opening ? aloneWords(bot.name, Boolean(moving)) : undefined} onDrop={() => (replying.set(undefined), toBox())} /> : undefined}
                  bot={{ name: bot.name, paused: bot.paused ? { onTurnOn: turnOn } : undefined, onLetGo: replying.it && !bot.paused ? () => replying.set(undefined) : undefined }}
                />
                <QuickAsks bot={bot} asks={Boolean(question || asking)} onAsk={(text) => write({ text, files: [], mode: "queue" })} />
              </div>
            )}
          </div>
        </section>
        {column.mounted && (
          <div className="lc-bc-col" data-closing={column.closing || undefined} inert={column.closing || undefined} aria-hidden={column.closing || undefined}>
            <Held hold={column.closing}>{column.closing ? null : talk ? <TalkPanel talk={talk} onPage={() => setPageOpen(true)} /> : <BotPage bot={opening && !opening.away ? asThere(bot) : bot} chat={chat} sheet={sheet} onClose={closePage} onSettings={() => openSettings()} customer={customer} onCustomer={setCustomer} onShow={showAsk} tools={toTools} />}</Held>
          </div>
        )}
      </div>
      {settingsLife.mounted && <BotSettings bot={bot} closing={settingsLife.closing} onClose={shutSettings} />}
    </div>
  );
}

/** How long a hello that nothing stands in the way of may take to begin before the chat offers Wake it up all the same. */
const WAKES_MS = 8_000;
/**
  A chat with nothing in it yet. A bot you made wakes by itself, your press having been its yes: its working line stands where its first
  words will. Where something keeps it from that (its tool isn't here or signed in, no internet, paused), who it is and what it waits
  for are said, and it wakes once that is over, with no press here. Wake it up is for one brought in from elsewhere, whose first turn
  costs a little of your plan and is yours to start. Writing to it does as well.
*/
function Fresh({ bot, chat, state }: { bot: Bot; chat: Thread; state: ReturnType<typeof botState> }) {
  const tool = useEngine((s) => s.providers.find((p) => bot.agent.startsWith(`@${p.id}:`)));
  const looked = useEngine((s) => s.providers.length > 0);
  const keys = useEngine((s) => s.keys);
  const onServer = useEngine((s) => s.server);
  const online = useOnline();
  // While all bots are paused nothing wakes: the strip says so, and what was to wake does after Resume.
  const held = useEngine((s) => Boolean(s.botsPause));
  const out = Boolean(tool?.available && needsSignIn(tool, keys));
  // Its tool isn't here any more (or was never): said, with a way to look again, rather than a Wake it up that can't work.
  const gone = Boolean(tool && !tool.available);
  // Its hello is owed, or begins in this moment, before the chat has its first mark.
  const owes = Boolean(bot.owesHello) || bot.helloIn === chat.turns + 1;
  const wakes = chat.status === "running" || (owes && !out && !gone && online && !held && !bot.paused && !bot.lives);
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    if (!wakes) return;
    const t = window.setTimeout(() => setLate(true), WAKES_MS);
    return () => window.clearTimeout(t);
  }, [wakes]);
  // Signed in or put in from the Terminal, or anywhere else: the tools are looked at again as the window is back, and every few seconds after Sign in.
  const [asked, setAsked] = useState(false);
  const waits = out || gone;
  useEffect(() => {
    if (!waits) return;
    const look = () => void rpc("providers.refresh", {}).catch(() => {});
    const until = Date.now() + LOOK_FOR_MS;
    const every = asked ? window.setInterval(() => Date.now() < until && look(), LOOK_MS) : undefined;
    window.addEventListener("focus", look);
    return () => (window.removeEventListener("focus", look), window.clearInterval(every));
  }, [waits, asked]);
  if (wakes && !late)
    return (
      <div className="lc-tl">
        <section className="lc-turn" data-running="true">
          <div className="lc-blk">
            <DayLine words={`${dayWords(bot.createdAt)} ${hhmm(bot.createdAt)}${bot.main ? "" : ` · You made ${bot.name}`}`} />
          </div>
          <div className="lc-blk">
            <Thinking bot={bot} after={false} />
          </div>
        </section>
      </div>
    );
  const why = bot.lives ? undefined : asleepWords({ name: bot.name, owes, tool: tool?.label, stands: out ? "out" : gone ? "gone" : !tool && looked ? "lost" : "ready", where: onServer ? onServer.name : os.here, held, paused: Boolean(bot.paused), online });
  return (
    <div className="lc-bc-fresh">
      <BotFace face={bot.face} who={bot.id} state={state} size={72} />
      <b>{bot.name}</b>
      <span>{why ?? (jobLine(bot.job) || "Getting to know its job")}</span>
      {out || gone ? (
        <span className="lc-bc-fresh-b">
          {/* Its line runs in this computer's Terminal: a server's tools are signed in from its card in Where bots live. */}
          {out && !onServer && (
            <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" title={`${tool!.login}, in the Terminal`} onClick={() => (setAsked(true), bridge.runInTerminal(tool!.login))}>
              Sign in
            </button>
          )}
          <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={() => void rpc("providers.refresh", {}).catch(fail)}>
            Look again
          </button>
        </span>
      ) : (
        !bot.paused &&
        !bot.lives &&
        online &&
        !held &&
        tool?.available && (
          <WakeUp bot={bot} />
        )
      )}
    </div>
  );
}

/** The usage limit a bot's hello met. `spent`: it doesn't come by itself after the reset. */
function HelloLimit({ it, bot, spent }: { it: Extract<Item, { kind: "limit" }>; bot: Bot; spent: boolean }) {
  const tool = useEngine((s) => s.providers.find((p) => p.id === it.provider)?.label ?? it.provider);
  return (
    <div className="lc-limit" data-current>
      <StateMark state="limit" label={MARK_WORD.limit} />
      <span className="lc-limit-t">
        <b>{tool} hit its usage limit</b>
        <small>{it.message}</small>
        <small>{limitWords(bot.name, it.until && it.until > Date.now() && !spent ? clock(it.until) : undefined)}</small>
      </span>
    </div>
  );
}

/** The press that starts the hello of a bot that doesn't by itself: brought in from elsewhere, or its hello failed, was stopped or met a limit. One short turn of its model. */
function WakeUp({ bot }: { bot: Bot }) {
  const [waking, setWaking] = useState(false);
  return (
    <button type="button" className="lc-btn l-focus lc-bc-fresh-b" data-kind="ink" data-size="sm" disabled={waking} onClick={() => (setWaking(true), void rpc("bots.hello", { id: bot.id }).catch(fail).finally(() => setWaking(false)))}>
      Wake it up
    </button>
  );
}

/** The bot's menu, under its ···: its settings, whether it is your main bot, Pause, and Delete, which asks first and says what goes. */
function BotMenu({ bot, at, onClose, onSettings }: { bot: Bot; at: { x: number; y: number; under: DOMRect } | null; onClose: () => void; onSettings: () => void }) {
  const bots = useEngine((s) => s.bots);
  const [deleting, setDeleting] = useState(false);
  const main = bots.find((b) => b.main && !b.retired && b.id !== bot.id);
  const pick = (f: () => void) => (onClose(), f());
  return (
    <>
      <ContextMenu at={at} label={`More about ${bot.name}`} onClose={onClose}>
        {() => (
          <>
            <Row title="Settings" icon={<I.settings size={14} />} onPick={() => pick(onSettings)} />
            {!bot.lives && (
              <>
                {bot.main ? (
                  <Row title="Make it a plain bot again" note="It stops being your main bot, and its own colour comes back" icon={<I.star size={16} />} onPick={() => pick(() => void rpc("bots.makeMain", { id: bot.id, on: false }).catch(fail))} />
                ) : (
                  <Row title="Make it your main bot" note={`Its face turns black and white${main ? `, and ${botById(bots, main.id)?.name} is main no more` : ""}`} icon={<I.star size={16} />} onPick={() => pick(() => void rpc("bots.makeMain", { id: bot.id }).catch(fail))} />
                )}
                <Row title={bot.paused ? "Turn on" : "Pause"} icon={bot.paused ? <I.play size={14} /> : <I.snooze size={14} />} onPick={() => pick(() => void rpc("bots.update", { id: bot.id, paused: !bot.paused }).catch(fail))} />
                <Sep />
                <Row title={`Delete ${bot.name}…`} forGood icon={<I.trash size={14} />} onPick={() => pick(() => setDeleting(true))} />
              </>
            )}
          </>
        )}
      </ContextMenu>
      {deleting && <DeleteBot bot={bot} onClose={() => setDeleting(false)} />}
    </>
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
    <div className="lc-session lc-botchat lc-onebot" style={{ "--lc-bot-tint": tintColour(bot.face.tint) } as CSSProperties}>
      <div className="lc-body lc-bc-body">
        <section className="lc-thread" aria-label={`Chat with ${bot.name}`} aria-busy>
          <header className="lc-top lc-bc-top" data-drag>
            <span className="lc-bc-side" data-drag />
            <span className="lc-bc-pill">
              <BotFace face={bot.face} size={20} />
              <span className="lc-bc-pn">{bot.name}</span>
            </span>
            <span className="lc-bc-side" data-drag />
          </header>
          <p className="lc-bc-wait" role="status">
            Opening the chat…
          </p>
        </section>
      </div>
    </div>
  );
}
