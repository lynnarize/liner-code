/*
  A bot's profile, beside its chat: its face and name, what it is to you, then Work and Library, and before them Customers while it
  answers on Telegram (telegram/CustomersTab.tsx). Work: your main bot's
  teammates, the sessions it runs or ran and every bot's part of a plan it leads (each opening its session), what you could set up next, its routines and waits
  (BotRoutines.tsx), what its sessions run on (SessionModels.tsx), what it thinks with (ThinksWith.tsx) and where it lives.
  Library: what its sessions made that you can open. The gear shows the bot's settings in the profile's place
  (BotSettings.tsx); one × closes it all.
*/
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Bot, Thread } from "@contracts";
import { NewRoutine } from "./NewRoutine";
import { rpc, useEngine } from "../engine";
import { I, StateMark } from "../icons";
import { toolMarkOn } from "../model";
import { ColourMark } from "../colour-logos";
import { wordRead, wordWrite } from "../kept.ts";
import { KIND_WORD } from "../library-ui";
import { Unfold } from "../ui";
import { BotFace } from "./Face";
import { FoldsAway } from "./leaving";
import { botState, jobLine, liveBots } from "./words";
import { profileParts, SESSIONS_SHOWN, whoLine, type ProfilePart } from "./page-words";
import { RoutinesCard } from "./BotRoutines";
import { BotSettings } from "./BotSettings";
import { ComputerCard } from "./Places";
import { lockedLine } from "./server-words";
import { SessionModels } from "./SessionModels";
import { ThinksWith } from "./ThinksWith";
import { useStops } from "./stops";
import { CustomersTab } from "./telegram/CustomersTab";
import { viaWords } from "./telegram/customer-words.ts";
import { openBotPart } from "./telegram/open-part";
import { TelegramMark } from "./telegram/TelegramMark";

const open = (id: string) => window.dispatchEvent(new CustomEvent("lc:open-session", { detail: { id } }));

type Tab = "customers" | "work" | "library";
const TAB_NAME: Record<Tab, string> = { customers: "Customers", work: "Work", library: "Library" };

export function BotPage({ bot, chat, onClose, sheet, settings, onSettings, customer, onCustomer, onShow }: { bot: Bot; chat: Thread; onClose: () => void; /** Drawn over the chat (a narrow window): it takes the focus as it opens, and Esc closes it. */ sheet?: boolean; /** The bot's settings show in the profile's place. */ settings: boolean; onSettings: (on: boolean) => void; /** The customer whose chat shows on the Customers tab, asked for there or by a card of the chat. */ customer: string | null; onCustomer: (id: string | null) => void; /** Leads to the card a customer waits on, in the chat. */ onShow: (customer: string) => void }) {
  const shut = useRef<HTMLButtonElement>(null);
  const gear = useRef<HTMLButtonElement>(null);
  const top = useRef<HTMLElement>(null);
  useEffect(() => {
    if (sheet) shut.current?.focus();
  }, []);
  // The keyboard follows the panel: into the settings on their way in, back to the gear on the way out.
  const was = useRef(settings);
  useEffect(() => {
    if (was.current === settings) return;
    was.current = settings;
    if (settings) top.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    else gear.current?.focus();
  }, [settings]);
  const allPaused = useEngine((s) => Boolean(s.botsPause));
  const tasks = useEngine((s) => s.botTasks);
  const threads = useEngine((s) => s.threads);
  const plans = useEngine((s) => s.botPlans);
  const providers = useEngine((s) => s.providers);
  const stops = useStops();
  // Its customers come first while it answers them; without Telegram there is no such tab, whatever was open.
  const tabs: readonly Tab[] = bot.telegram && !bot.lives ? ["customers", "work", "library"] : ["work", "library"];
  const [picked, setTab] = useState<Tab | null>(null);
  const tab = picked && tabs.includes(picked) ? picked : tabs[0];
  // A card's Open the chat shows it, whichever tab was open.
  useEffect(() => {
    if (customer) setTab("customers");
  }, [customer]);
  return (
    <aside
      ref={top}
      id="lc-botpage"
      className="lc-botpage lc-pf"
      aria-label={settings ? `${bot.name}'s settings` : `${bot.name}'s profile`}
      // Esc closes the sheet unless something inside (a picker, the job editor, a dialog) took it first.
      onKeyDown={(e) => sheet && e.key === "Escape" && !e.defaultPrevented && (e.stopPropagation(), onClose())}
    >
      <button ref={shut} type="button" className="lc-ib l-focus lc-pf-x" aria-label="Close" title="Close" onClick={onClose}>
        <I.close size={16} />
      </button>
      {settings ? (
        <BotSettings bot={bot} onBack={() => onSettings(false)} />
      ) : (
        <>
          <button ref={gear} type="button" className="lc-ib l-focus lc-pf-gear" aria-label={`${bot.name}'s settings`} title="Settings" onClick={() => onSettings(true)}>
            <I.settings size={16} />
          </button>
          <div className="lc-pf-scroll">
            <div className="lc-pf-who">
              <BotFace face={bot.face} who={bot.id} state={botState(bot, chat, tasks, threads, allPaused, plans, stops)} size={60} />
              <h2>{bot.name}</h2>
              <p>{whoLine(bot, jobLine(bot.job) || "Getting to know its job", providers)}</p>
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
              {tab === "customers" ? <CustomersTab key={bot.id} bot={bot} customer={customer} onCustomer={onCustomer} onShow={onShow} /> : tab === "work" ? <WorkTab bot={bot} /> : <LibraryTab bot={bot} />}
            </div>
          </div>
        </>
      )}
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

function WorkTab({ bot }: { bot: Bot }) {
  const bots = useEngine((s) => s.bots);
  const all = useEngine((s) => s.botTasks);
  const routines = useEngine((s) => s.botRoutines.some((r) => r.botId === bot.id) || s.botWaits.some((w) => w.botId === bot.id && w.state === "waiting"));
  const mates = bot.main ? liveBots(bots).filter((b) => b.id !== bot.id) : [];
  const plans = useEngine((s) => s.botPlans);
  const threads = useEngine((s) => s.threads);
  const talk = useEngine((s) => s.botTalks.find((t) => t.botId === bot.id));
  const tasks = useMemo(() => profileParts(bot, { bots, tasks: all, plans, threads, talk }), [bot, bots, all, plans, threads, talk]);
  const [more, setMore] = useState(false);
  // What your main bot could do next, until you hide it: kept, as one choice.
  const [hidden, setHidden] = useState(() => wordRead(localStorage, "lc:bot-suggested", ["0", "1"], "1") === "0");
  const hid = useRef(false);
  const [adding, setAdding] = useState(false);
  const suggests = Boolean(bot.main) && !hidden && !bot.lives && (!mates.length || !routines);
  return (
    <>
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
      {mates.length > 0 && (
        <Part name="Teammates">
          <div className="lc-pf-card">
            {mates.map((b) => (
              <button key={b.id} type="button" className="lc-pf-row l-focus" aria-label={`${b.name}. ${jobLine(b.job)}. Open its chat`} onClick={() => open(b.threadId)}>
                <BotFace face={b.face} who={b.id} state={b.paused ? "asleep" : "awake"} size={20} />
                <span className="lc-pf-t">{b.name}</span>
                <span className="lc-pf-e">{jobLine(b.job)}</span>
              </button>
            ))}
          </div>
        </Part>
      )}
      <Part name="Sessions">
        <div className="lc-pf-card">
          {!tasks.length && (
            <p className="lc-pf-row lc-pf-none">
              <span className="lc-pf-k">
                <i className="lc-pf-ring" />
              </span>
              <span className="lc-pf-t">None yet</span>
            </p>
          )}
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
            {!mates.length && (
              <button type="button" className="lc-pf-row l-focus" onClick={() => window.dispatchEvent(new CustomEvent("lc:new-bot"))}>
                <I.agents size={16} className="lc-pf-ic" />
                <span className="lc-pf-t">Make a teammate</span>
              </button>
            )}
            {!routines && (
              <button type="button" className="lc-pf-row l-focus" onClick={() => setAdding(true)}>
                <I.clock size={16} className="lc-pf-ic" />
                <span className="lc-pf-t">Create a routine</span>
              </button>
            )}
          </div>
        </Part>
      )}
      {/* One that lives on another computer is changed there: here its routines and models are only read, as its settings are (BotSettings.tsx). */}
      <fieldset className="lc-pf-locked" disabled={Boolean(bot.lives)} aria-label="Routines and models">
        {bot.lives && (
          <p className="lc-bs-note" role="note">
            <I.server size={14} />
            <span>{lockedLine(bot.name, bot.lives)}</span>
          </p>
        )}
        {/* Its own card and its own words (BotRoutines.tsx), in the profile's look (bot-page.css). Left out while Suggested offers the first one. */}
        {(routines || !suggests) && <RoutinesCard bot={bot} />}
        <Part name="Sessions it starts">
          <SessionModels bot={bot} />
        </Part>
        <Part name="Thinks with">
          <ThinksWith bot={bot} />
        </Part>
      </fieldset>
      <Part name="Computer">
        <ComputerCard bot={bot} />
      </Part>
      {adding && <NewRoutine bot={bot} onClose={() => setAdding(false)} />}
    </>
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
