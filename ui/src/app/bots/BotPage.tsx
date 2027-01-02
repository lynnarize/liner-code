/*
  A bot's profile, beside its chat: its face and name, what it is to you, then Work, Library and Tools, and before them Customers while it
  answers on Telegram (telegram/CustomersTab.tsx). Work: About, its whole job as it is told it, and where it lives right under it, as
  what follows grows with what the bot does (the owner, 2026-12-29: the computer lay buried at the bottom). Then the sessions it runs or ran and every bot's part of a plan it leads (each opening its session), its routines and waits
  (BotRoutines.tsx), what you could ask it for next (ask-bot.ts), and Models, one row that unfolds what it thinks with (ThinksWith.tsx) and what its sessions run on (SessionModels.tsx).
  Library: what its sessions made that you can open. Tools: what its work can use, and who else has it (tools/ToolsTab.tsx); one that lives elsewhere has its tools there. The gear opens the bot's settings over the chat (BotSettings.tsx).
*/
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Bot, Thread } from "@contracts";
import { rpc, useEngine } from "../engine";
import { I, StateMark } from "../icons";
import { toolMarkOn } from "../model";
import { ColourMark } from "../colour-logos";
import { wordRead, wordWrite } from "../kept.ts";
import { KIND_WORD } from "../library-ui";
import { Unfold } from "../ui";
import { BotFace } from "./Face";
import { FoldsAway, useGrow } from "./leaving";
import { botState, liveBots } from "./words";
import { modelsLine, profileParts, SESSIONS_SHOWN, whoLine, type ProfilePart } from "./page-words";
import { askBot, meetingsAsk, routineAsk } from "./ask-bot.ts";
import { RoutinesCard } from "./BotRoutines";
import { ComputerCard } from "./Places";
import { LockedNote } from "./Opening";
import { SessionModels } from "./SessionModels";
import { ThinksWith } from "./ThinksWith";
import { useStops } from "./stops";
import { ToolsTab } from "./tools/ToolsTab";
import { CustomersTab } from "./telegram/CustomersTab";
import { viaWords } from "./telegram/customer-words.ts";
import { openBotPart } from "./telegram/open-part";
import { TelegramMark } from "./telegram/TelegramMark";

const open = (id: string) => window.dispatchEvent(new CustomEvent("lc:open-session", { detail: { id } }));

type Tab = "customers" | "work" | "library" | "tools";
/** How far the profile is scrolled before its face comes up to the two buttons on top (bot-page.css .lc-pf-bar). */
const BAR_AT = 6;
const TAB_NAME: Record<Tab, string> = { customers: "Customers", work: "Work", library: "Library", tools: "Tools" };

export function BotPage({ bot, chat, onClose, sheet, onSettings, customer, onCustomer, onShow, tools }: { bot: Bot; chat: Thread; onClose: () => void; /** Drawn over the chat (a narrow window): it takes the focus as it opens, and Esc closes it. */ sheet?: boolean; /** Opens the bot's settings over the chat. */ onSettings: () => void; /** The customer whose chat shows on the Customers tab, asked for there or by a card of the chat. */ customer: string | null; onCustomer: (id: string | null) => void; /** Leads to the card a customer waits on, in the chat. */ onShow: (customer: string) => void; /** Counts up as a tool was just put in from the chat: the Tools tab shows it. */ tools: number }) {
  const shut = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (sheet) shut.current?.focus();
  }, []);
  const allPaused = useEngine((s) => Boolean(s.botsPause));
  const tasks = useEngine((s) => s.botTasks);
  const threads = useEngine((s) => s.threads);
  const plans = useEngine((s) => s.botPlans);
  const providers = useEngine((s) => s.providers);
  const stops = useStops();
  // Its customers come first while it answers them; without Telegram there is no such tab, whatever was open.
  const tabs: readonly Tab[] = bot.telegram && !bot.lives ? ["customers", "work", "library", "tools"] : bot.lives ? ["work", "library"] : ["work", "library", "tools"];
  const [picked, setTab] = useState<Tab | null>(tools ? "tools" : null);
  const tab = picked && tabs.includes(picked) ? picked : tabs[0];
  const [under, setUnder] = useState(false);
  // A card's Open the chat shows it, whichever tab was open.
  useEffect(() => {
    if (customer) setTab("customers");
  }, [customer]);
  const shown = useRef(tools);
  useEffect(() => {
    if (shown.current !== tools) setTab("tools");
    shown.current = tools;
  }, [tools]);
  return (
    <aside
      id="lc-botpage"
      className="lc-botpage lc-pf"
      aria-label={`${bot.name}'s profile`}
      // Esc closes the sheet unless something inside (a picker, the job editor, a dialog) took it first.
      onKeyDown={(e) => sheet && e.key === "Escape" && !e.defaultPrevented && (e.stopPropagation(), onClose())}
    >
      {/* What scrolls goes under the two buttons on their own ground, never through them. */}
      <div className="lc-pf-bar" data-under={under || undefined} aria-hidden />
      {/* The × of its settings stands right over this one: the second click of a double one there isn't meant for it. */}
      <button ref={shut} type="button" className="lc-ib l-focus lc-pf-x" aria-label="Close" title="Close" onClick={(e) => e.detail < 2 && onClose()}>
        <I.close size={16} />
      </button>
      <button type="button" className="lc-ib l-focus lc-pf-gear" aria-label={`${bot.name}'s settings`} title="Settings" onClick={onSettings}>
        <I.settings size={16} />
      </button>
      <div className="lc-pf-scroll" onScroll={(e) => setUnder(e.currentTarget.scrollTop > BAR_AT)}>
        <div className="lc-pf-who">
          <BotFace face={bot.face} who={bot.id} state={botState(bot, chat, tasks, threads, allPaused, plans, stops)} size={64} />
          <h2>{bot.name}</h2>
          <p>{whoLine(bot, providers)}</p>
        </div>
        <div className="lc-pf-tabs" role="tablist" aria-label={`${bot.name}'s profile`}>
          {tabs.map((t, i) => (
            <button key={t} id={`lc-pf-tab-${t}`} type="button" role="tab" className="lc-pf-tab l-focus" aria-selected={tab === t} aria-controls="lc-pf-body" tabIndex={tab === t ? 0 : -1} onClick={() => (setTab(t), t === "customers" && tab === t && onCustomer(null))} onKeyDown={(e) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              const to = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
              setTab(to);
              (e.currentTarget.parentElement?.querySelector(`#lc-pf-tab-${to}`) as HTMLElement | null)?.focus();
            }}>
              {TAB_NAME[t]}
            </button>
          ))}
        </div>
        <div id="lc-pf-body" role="tabpanel" aria-labelledby={`lc-pf-tab-${tab}`}>
          {tab === "customers" ? <CustomersTab key={bot.id} bot={bot} customer={customer} onCustomer={onCustomer} onShow={onShow} /> : tab === "work" ? <WorkTab bot={bot} /> : tab === "tools" ? <ToolsTab bot={bot} /> : <LibraryTab bot={bot} />}
        </div>
      </div>
    </aside>
  );
}

/** A part of the profile: its grey name over its card. */
function Part({ name, end, folds, children }: { name: string; end?: ReactNode; /** Whether it folds as it goes: by its own Hide it does, with the page's other tab it doesn't. */ folds?: () => boolean; children: ReactNode }) {
  const part = useRef<HTMLElement>(null);
  return (
    <section ref={part} className="lc-pf-part" aria-label={name}>
      <div className="lc-pf-h">
        <h3>{name}</h3>
        {end}
      </div>
      {children}
      {folds && <FoldsAway of={part} when={folds} />}
    </section>
  );
}

/** Five lines of a job, as the card shows it at first (bot-page.css .lc-pf-about). */
const ABOUT_PX = 5 * 19;
/**
  Its whole job as it is written, which is what the bot itself is told: five lines of it, and the rest under Show more, which is there
  only when there is more. Edit opens its settings where the job is written.
*/
function AboutPart({ bot }: { bot: Bot }) {
  const job = bot.job.trim();
  const [all, setAll] = useState(false);
  const [long, setLong] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLParagraphElement>(null);
  // Measured, as how many lines it takes goes by the profile's width and the letters.
  useLayoutEffect(() => {
    const el = words.current;
    if (!el) return;
    const look = () => setLong(el.scrollHeight > ABOUT_PX + 1);
    look();
    const ro = new ResizeObserver(look);
    ro.observe(el);
    return () => ro.disconnect();
  }, [job]);
  useGrow(() => card.current, String(all));
  return (
    <Part
      name="About"
      end={
        !bot.lives && (
          <button type="button" className="lc-pf-hide l-focus" aria-label="Edit its About" onClick={() => openBotPart(bot.id, "about")}>
            Edit
          </button>
        )
      }
    >
      <div ref={card} className="lc-pf-card lc-pf-about">
        <p ref={words} data-none={!job || undefined} style={all ? undefined : { maxHeight: ABOUT_PX }}>
          {job || "Getting to know its job"}
        </p>
        {long && (
          <button type="button" className="lc-pf-row lc-pf-more l-focus" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? "Show less" : "Show more"}
          </button>
        )}
      </div>
    </Part>
  );
}

function WorkTab({ bot }: { bot: Bot }) {
  const bots = useEngine((s) => s.bots);
  const all = useEngine((s) => s.botTasks);
  const routines = useEngine((s) => s.botRoutines.some((r) => r.botId === bot.id) || s.botWaits.some((w) => w.botId === bot.id && w.state === "waiting"));
  // Your other bots stand in the list beside the chat, so the profile names none (the owner, 2026-12-29): it only offers the first one.
  const alone = !liveBots(bots).some((b) => b.id !== bot.id);
  const plans = useEngine((s) => s.botPlans);
  const threads = useEngine((s) => s.threads);
  const talk = useEngine((s) => s.botTalks.find((t) => t.botId === bot.id));
  const tasks = useMemo(() => profileParts(bot, { bots, tasks: all, plans, threads, talk }), [bot, bots, all, plans, threads, talk]);
  const [more, setMore] = useState(false);
  // What you could ask of a bot next, until you hide it: kept, as one choice for all of them.
  const [hidden, setHidden] = useState(() => wordRead(localStorage, "lc:bot-suggested", ["0", "1"], "1") === "0");
  const hid = useRef(false);
  const suggests = !hidden && !bot.lives;
  return (
    <>
      <AboutPart key={bot.id} bot={bot} />
      <Part name="Computer">
        <ComputerCard bot={bot} />
      </Part>
      {!bot.lives && (bot.telegram || bot.telegramAsk) && (
        <Part name="Customers">
          <div className="lc-pf-card">
            {bot.telegram ? (
              <button type="button" className="lc-pf-row l-focus" data-two="" aria-label={`Telegram. ${viaWords(bot.telegram)}. Open its Telegram settings`} onClick={() => openBotPart(bot.id, "telegram")}>
                <span className="lc-pf-k">
                  <TelegramMark size={16} />
                </span>
                <span className="lc-pf-tw">
                  <span className="lc-pf-t">Telegram</span>
                  <span className="lc-pf-s">{viaWords(bot.telegram)}</span>
                </span>
                <I.chevR size={12} className="lc-pf-ic" />
              </button>
            ) : (
              <p className="lc-pf-row lc-pf-none">
                <span className="lc-pf-t">Not connected yet</span>
              </p>
            )}
          </div>
        </Part>
      )}
      {tasks.length > 0 && (
        <Part name="Sessions">
          <div className="lc-pf-card">
            {tasks.slice(0, SESSIONS_SHOWN).map((t) => (
              <SessionRow key={t.key} part={t} bot={bot} />
            ))}
            <Unfold open={more} className="lc-pf-rest">
              {tasks.slice(SESSIONS_SHOWN).map((t) => (
                <SessionRow key={t.key} part={t} bot={bot} />
              ))}
            </Unfold>
            {!more && tasks.length > SESSIONS_SHOWN && (
              <button type="button" className="lc-pf-row lc-pf-more l-focus" onClick={() => setMore(true)}>
                Show {tasks.length - SESSIONS_SHOWN} more
              </button>
            )}
          </div>
        </Part>
      )}
      {/* One that lives on another computer is changed there: here its routines and models are only read, as its settings are (BotSettings.tsx). */}
      <fieldset className="lc-pf-locked" disabled={Boolean(bot.lives)} aria-label="Routines">
        <LockedNote bot={bot} />
        {/* Its own card and its own words (BotRoutines.tsx), in the profile's look (bot-page.css). Left out while Suggested offers the first one. */}
        {(routines || !suggests) && <RoutinesCard bot={bot} short />}
      </fieldset>
      {suggests && (
        <Part
          name="Suggested"
          folds={() => hid.current}
          end={
            <button type="button" className="lc-pf-hide l-focus" onClick={() => (wordWrite(localStorage, "lc:bot-suggested", "0"), (hid.current = true), setHidden(true))}>
              Hide
            </button>
          }
        >
          <div className="lc-pf-card">
            {bot.main && alone && (
              <button type="button" className="lc-pf-row l-focus" onClick={() => window.dispatchEvent(new CustomEvent("lc:new-bot"))}>
                <I.agents size={16} className="lc-pf-ic" />
                <span className="lc-pf-t">Make a teammate</span>
              </button>
            )}
            {!routines && (
              <button type="button" className="lc-pf-row l-focus" onClick={() => askBot(bot.id, routineAsk())}>
                <I.clock size={16} className="lc-pf-ic" />
                <span className="lc-pf-t">Create a routine</span>
              </button>
            )}
            <button type="button" className="lc-pf-row l-focus" onClick={() => askBot(bot.id, meetingsAsk())}>
              <I.calendar size={16} className="lc-pf-ic" />
              <span className="lc-pf-t">Help with meetings</span>
            </button>
          </div>
        </Part>
      )}
      <ModelsPart bot={bot} />
    </>
  );
}

/**
  What it thinks with and what its sessions run on, as one row that says both; pressed, it unfolds the two cards they are changed on. Open or
  shut is kept, as one choice for every bot. Its press stands outside the fieldset, so a bot that lives on another computer can still be read.
*/
function ModelsPart({ bot }: { bot: Bot }) {
  const providers = useEngine((s) => s.providers);
  const settings = useEngine((s) => s.settings);
  const [open, setOpen] = useState(() => wordRead(localStorage, "lc:bot-models", ["0", "1"], "0") === "1");
  const words = modelsLine(bot, settings, providers);
  const flip = () => (wordWrite(localStorage, "lc:bot-models", open ? "0" : "1"), setOpen(!open));
  return (
    <Part name="Models">
      <div className="lc-pf-card">
        <button type="button" className="lc-pf-row l-focus" data-two="" aria-expanded={open} aria-label={`Models. ${words.model}. ${words.line}`} onClick={flip}>
          <I.chip size={16} className="lc-pf-ic" />
          <span className="lc-pf-tw">
            <span className="lc-pf-t">{words.model}</span>
            <span className="lc-pf-s">{words.line}</span>
          </span>
          <I.chevR size={12} className="lc-pf-ic lc-pf-turn" />
        </button>
      </div>
      <Unfold open={open}>
        <fieldset className="lc-pf-locked" disabled={Boolean(bot.lives)} aria-label="Models">
          <Part name="Thinks with">
            <ThinksWith bot={bot} />
          </Part>
          <Part name="Sessions it starts">
            <SessionModels bot={bot} />
          </Part>
        </fieldset>
      </Unfold>
    </Part>
  );
}

/** One of its sessions, or another bot's part of its plan: its mark, title, whose it is or its tool, and how it stands when there is more to say than that it is going. */
function SessionRow({ part, bot }: { part: ProfilePart; bot: Bot }) {
  const { line, task } = part;
  const ran = useEngine((s) => s.threads.find((t) => t.id === part.thread)?.agent);
  const agent = (task?.pick?.agent ?? ran ?? bot.agent).replace(/^@/, "");
  const body = (
    <>
      <span className="lc-pf-k">
        <StateMark state={part.mark} size={14} />
      </span>
      <span className="lc-pf-tw">
        <span className="lc-pf-t">{part.title}</span>
        {line && (
          <span className="lc-pf-s" data-tone={line.tone}>
            {line.text}
          </span>
        )}
      </span>
      {part.by ? <span className="lc-pf-by">{part.by}</span> : <ColourMark kind={toolMarkOn(agent)} size={14} />}
    </>
  );
  const whose = part.by ? `, ${part.by}'s part` : "";
  return part.thread ? (
    <button type="button" className="lc-pf-row l-focus" data-two={line ? "" : undefined} aria-label={`${part.title}${whose}: ${line?.text ?? "working"}. Open its session`} onClick={() => open(part.thread!)}>
      {body}
    </button>
  ) : (
    <div className="lc-pf-row" data-two={line ? "" : undefined}>
      {body}
    </div>
  );
}

/** What its sessions made that you can open, newest first: the Library's own list (engine/src/library.ts), its things only. */
function LibraryTab({ bot }: { bot: Bot }) {
  const library = useEngine((s) => s.library);
  const threads = useEngine((s) => s.threads);
  const projects = useEngine((s) => s.projects);
  const mine = useMemo(() => {
    const its = new Set(threads.filter((t) => t.work?.botId === bot.id && !t.work.helper).map((t) => t.id));
    return library.filter((x) => x.from && its.has(x.from.threadId));
  }, [library, threads, bot.id]);
  if (!mine.length) return <p className="lc-pf-empty">Nothing yet. The pages, designs and files {bot.name}’s sessions make show here.</p>;
  return (
    <div className="lc-pf-card">
      {mine.map((x) => (
        <button key={x.id} type="button" className="lc-pf-row l-focus" data-two="" aria-label={`${x.name}, ${KIND_WORD[x.kind]}. Open the session that made it`} onClick={() => (void rpc("library.seen", { id: x.id }).catch(() => {}), open(x.from!.threadId))}>
          <I.library size={16} className="lc-pf-ic" />
          <span className="lc-pf-tw">
            <span className="lc-pf-t">{x.name}</span>
            <span className="lc-pf-s">{[KIND_WORD[x.kind], projects.find((p) => p.id === x.projectId)?.name].filter(Boolean).join(" · ")}</span>
          </span>
          <I.chevR size={12} className="lc-pf-ic" />
        </button>
      ))}
    </div>
  );
}
