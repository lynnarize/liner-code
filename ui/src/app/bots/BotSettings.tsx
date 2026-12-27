/*
  A bot's own settings, over the whole window: the lists and the chat are under them, out of reach (settings/over-window.ts), and stay
  as they were. On top a band in the bot's own colour with Share, which opens Share a copy, and the ×; its face on the band's lower
  edge, its name with Edit, and whose it is and where it lives. Under that two tabs (settings/Overview.tsx): Settings, whose choices are
  made right there, and Knowledge. What is longer opens as a step in, in the same column, with a back arrow and its name in the top
  row, and the band makes way for it: Job, Skills, Memory, Files, Telegram, and Tools and keys. For a bot that answers customers on
  Telegram, Files is Knowledge (Knowledge.tsx), and Telegram is a part of its own; for any other that row opens the pop-up that connects
  it. A bot that moved to another computer shows them here to read only.
  Escape goes back one step, and from the page itself closes it, as the × does from anywhere; the focus goes back to what opened it (BotChat.tsx).
*/
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal, flushSync } from "react-dom";
import type { Bot, BotFile, BotKnowledge, BotMemory, BotMemoryChange, BotSkill } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { entering } from "../look";
import { anyModal, MODAL } from "../menu-keys";
import * as os from "../os";
import { TabPill } from "../TabPill";
import { BotFace } from "./Face";
import { markColour, tintColour, tintOf } from "./faces";
import { lockedLine, metByCustomers, serverName, whoseLine } from "./server-words";
import { About } from "./settings/About";
import { Files } from "./settings/Files";
import { Knowledge } from "./settings/Knowledge";
import { Memory } from "./settings/Memory";
import { KnowledgeTab, SettingsTab } from "./settings/Overview";
import { holdUnder, LEAVE } from "./settings/over-window";
import { ShareCopy } from "./settings/ShareCopy";
import { Skills } from "./settings/Skills";
import { Telegram } from "./settings/Telegram";
import { Tools } from "./settings/Tools";
import { Connect } from "./telegram/Connect";
import { onBotPart, takePart, type BotPart } from "./telegram/open-part";
import "./bots.css";
import "./bot-page.css";
import "./settings/settings.css";
import "./settings/page.css";

export type Kit = { skills?: BotSkill[]; memory?: { lines: BotMemory[]; changes: BotMemoryChange[] }; files?: BotFile[]; /** Those files with how they stand for customers, and the answers you gave: of a bot that answers customers alone. */ know?: BotKnowledge };
type Part = BotPart;
const NAME: Record<Part, string> = { about: "Job", skills: "Skills", memory: "Memory", files: "Files", telegram: "Telegram", tools: "Tools and keys" };
type Tab = "settings" | "knowledge";
const TABS: readonly Tab[] = ["settings", "knowledge"];
const TAB_NAME: Record<Tab, string> = { settings: "Settings", knowledge: "Knowledge" };
/** The tab a part's row stands on. */
const tabOf = (p: Part): Tab => (p === "skills" || p === "memory" || p === "files" ? "knowledge" : "settings");
/**
  Whether its files are what customers are answered from: it is connected to Telegram, or was made to be. One that lives on another
  computer answers from there: what this one still has of its Telegram is from before it went.
*/
const forCustomers = (bot: Bot) => !bot.lives && Boolean(bot.telegram || bot.telegramAsk);
/** How far the page is scrolled before what is on it goes under the top row: the band's height less the row's (page.css). */
const BAND_LEFT = 54;

/** Whether the focus can go back to what opened the settings: it is still there, shown and in reach. */
export const canTake = (el: Element | null | undefined): el is HTMLElement => Boolean(el?.isConnected && el !== document.body && !el.closest("[inert]") && el.checkVisibility());
/** Where the window's lights end, for a server's page, whose frame fills the window while its settings are up (ServerPage.tsx): the shell tells only the window's own page. Undefined there, whose stylesheet has it. */
const lightsOver = () => (document.documentElement.dataset.framed === undefined ? undefined : window.parent.document.documentElement.style.getPropertyValue("--lc-lights-x") || undefined);

/** What it has, read as the settings open and again whenever the engine says it changed (Bot.kitAt, Bot.memoryAt). */
function useKit(bot: Bot): [Kit, (k: Kit) => void] {
  const [kit, setKit] = useState<Kit>({});
  const put = (k: Kit) => setKit((was) => ({ ...was, ...k }));
  const theirs = forCustomers(bot);
  useEffect(() => {
    let on = true;
    const say = (e: Error) => on && toast.error(e.message);
    void rpc("bots.skills", { id: bot.id }).then((skills) => on && put({ skills }), say);
    if (theirs) void rpc("bots.knowledge", { id: bot.id }).then((know) => on && put({ know, files: know.files }), say);
    else void rpc("bots.files", { id: bot.id }).then((files) => on && put({ files }), say);
    return () => void (on = false);
  }, [bot.id, bot.kitAt, theirs]);
  useEffect(() => {
    let on = true;
    void rpc("bots.memory", { id: bot.id }).then((memory) => on && put({ memory }), (e: Error) => on && toast.error(e.message));
    return () => void (on = false);
  }, [bot.id, bot.memoryAt]);
  return [kit, put];
}

export function BotSettings({ bot, closing, onClose }: { bot: Bot; /** On its way out: it takes no press any more, and what is under it is in reach again. */ closing?: boolean; onClose: () => void }) {
  const theirs = forCustomers(bot);
  // Opened from its chat for one part alone, it starts there (telegram/open-part.ts).
  const [asked] = useState(() => takePart(bot.id));
  const [part, setPart] = useState<Part | null>(asked === "telegram" && !bot.telegram ? null : (asked ?? null));
  const [tab, setTab] = useState<Tab>(asked ? tabOf(asked) : "settings");
  const [connecting, setConnecting] = useState(asked === "telegram" && !bot.telegram && !bot.lives);
  const [sharing, setSharing] = useState(false);
  // The skill opened from Telegram's page, which leaves for that page again.
  const [skill, setSkill] = useState<string | null>(null);
  const ofSkill = useRef(false);
  const [kit, put] = useKit(bot);
  const server = useEngine((s) => serverName(s));
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const band = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const from = useRef<Part | null>(asked ?? null);
  // How far down the page stood as a part was opened: it stands there again on the way back.
  const kept = useRef(0);
  // Whether what is on the page goes under the top row, which then has a ground of its own.
  const [under, setUnder] = useState(false);
  const look = () => setUnder((scroller.current?.scrollTop ?? 0) > (part ? 0 : BAND_LEFT));
  // Under it nothing is pressed, reached by Tab or read out, until it leaves.
  useLayoutEffect(() => (closing || !root.current ? undefined : holdUnder(root.current)), [closing]);
  // At Quick it is there whole in its first frame, as any page of the app is (look.ts).
  useLayoutEffect(() => entering(root.current), []);
  // Into a part the focus goes to its back arrow; back out, to the row it was opened from. Opened, to the page itself.
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) return void ((first.current = false), (back.current ?? root.current)?.focus({ preventScroll: true }));
    // The band makes way in sight alone: out of sight, scrolled away, what is on the page would move with it.
    const strip = band.current;
    if (strip && kept.current > 0) (strip.setAttribute("data-still", ""), requestAnimationFrame(() => strip.removeAttribute("data-still")));
    // Back from the skill it opened, Telegram's part has the focus where it was.
    const opened = part === "telegram" && ofSkill.current ? root.current?.querySelector<HTMLElement>('[data-opens="skill"]') : null;
    ofSkill.current = false;
    if (part) (opened ?? back.current)?.focus({ preventScroll: !opened });
    if (!opened) scroller.current?.scrollTo(0, part ? 0 : kept.current);
    if (!part) root.current?.querySelector<HTMLElement>(`[data-part="${from.current}"]`)?.focus();
    look();
  }, [part]);
  const open = (p: Part) => {
    if (!part) kept.current = scroller.current?.scrollTop ?? 0;
    from.current = p;
    setTab(tabOf(p));
    p !== "telegram" || bot.telegram ? setPart(p) : setConnecting(true);
  };
  useEffect(
    () =>
      onBotPart(bot.id, () => {
        const p = takePart(bot.id);
        // Words being written in a part stay where they are.
        if (p && !inner.current) (setSkill(null), open(p));
      }),
    [bot.id, Boolean(bot.telegram), part],
  );
  // Disconnected, its part is gone with it: back to the page, on its row.
  useEffect(() => {
    if (part === "telegram" && (!bot.telegram || bot.lives)) ((from.current = "telegram"), setPart(null));
  }, [part, Boolean(bot.telegram), Boolean(bot.lives)]);
  const name = (p: Part) => (p === "files" && theirs ? "Knowledge" : NAME[p]);
  // Something open inside a part (a skill, the memory file) is one more step in: the arrow and Escape leave that first.
  const inner = useRef<(() => void) | null>(null);
  const leave = () => (inner.current ? inner.current() : part ? setPart(null) : onClose());
  // The × closes from anywhere, but words that aren't saved are asked about first: then what holds them is still there, with its question.
  // While that stands it is answered there: the way out asked for once more would drop the words with no answer. Says whether they closed.
  const shut = (): boolean => {
    const asks = root.current?.querySelector<HTMLElement>('.lc-bs-acts[role="alertdialog"] > button:last-child');
    if (asks) return asks.focus(), false;
    flushSync(() => inner.current?.());
    if (inner.current) return false;
    onClose();
    return true;
  };
  // Something else is opened in the window (App.tsx): they make way as by the ×, or stay with their question.
  const way = useRef(shut);
  way.current = shut;
  useEffect(() => {
    if (closing) return;
    const leaves = (e: Event) => way.current() || e.preventDefault();
    window.addEventListener(LEAVE, leaves);
    return () => window.removeEventListener(LEAVE, leaves);
  }, [closing]);
  // Escape with the focus on nothing (what had it is gone): the page hears it all the same, unless something stands over it.
  const latest = useRef(leave);
  latest.current = leave;
  useEffect(() => {
    if (closing) return;
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.target !== document.body || document.querySelector(".lc-st-pop") || anyModal([...document.querySelectorAll(MODAL)].filter((el) => el !== root.current))) return;
      e.preventDefault();
      e.stopPropagation();
      latest.current();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [closing]);
  const walk = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const to = tab === "settings" ? "knowledge" : "settings";
    e.preventDefault();
    setTab(to);
    e.currentTarget.querySelector<HTMLElement>(`#lc-bsp-tab-${to}`)?.focus();
  };
  const locked = bot.lives && (
    <p className="lc-bs-note" role="note">
      <I.server size={14} />
      <span>{lockedLine(bot.name, bot.lives)}</span>
    </p>
  );
  return createPortal(
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={`${bot.name}'s settings`}
      tabIndex={-1}
      className="lc-bs lc-bsp"
      data-in={part ?? undefined}
      data-ink={tintOf(bot.face.tint) === "ink" || undefined}
      data-closing={closing || undefined}
      inert={closing || undefined}
      style={{ "--lc-bot-tint": tintColour(bot.face.tint), "--lc-bsp-tint": markColour(bot.face.tint), ...(lightsOver() ? { "--lc-lights-x": lightsOver() } : {}) } as CSSProperties}
      // A pop-up opened from in here (New routine, Share a copy, Move, Telegram) has its own Escape, which stops here: the page would close with it.
      onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && !e.nativeEvent.isComposing && ((e.target as Element).closest("dialog") ? e.stopPropagation() : (e.preventDefault(), e.stopPropagation(), leave()))}
    >
      <header className="lc-bsp-bar" data-drag data-under={under || undefined}>
        {part && (
          <span className="lc-bsp-at">
            <button ref={back} type="button" className="lc-ib l-focus" aria-label="Back to its settings" title="Back" onClick={leave}>
              <I.chevL size={16} />
            </button>
            <h2>{name(part)}</h2>
          </span>
        )}
        <span className="lc-grow" />
        {!part && (
          <button type="button" className="lc-btn l-focus lc-bsp-b" aria-label={`Share a copy of ${bot.name}`} aria-haspopup="dialog" onClick={() => setSharing(true)}>
            Share
          </button>
        )}
        <button type="button" className="lc-ib l-focus lc-bsp-b" aria-label="Close its settings" title="Close" onClick={shut}>
          <I.close size={16} />
        </button>
      </header>
      <div ref={scroller} className="lc-bs-scroll lc-bsp-scroll" onScroll={look}>
        <div ref={band} className="lc-bsp-band" aria-hidden />
        <div className="lc-bsp-col">
          {part ? (
            <>
              {locked}
              <fieldset className="lc-bs-part" disabled={Boolean(bot.lives) && part !== "skills" && part !== "memory"} aria-label={name(part)}>
                {part === "about" && <About bot={bot} inner={inner} onBack={() => setPart(null)} />}
                {part === "skills" && <Skills bot={bot} locked={Boolean(bot.lives)} inner={inner} list={kit.skills} onList={(skills) => put({ skills })} only={skill ? { id: skill, onDone: () => ((ofSkill.current = true), setSkill(null), setPart("telegram")) } : undefined} />}
                {part === "memory" && <Memory bot={bot} locked={Boolean(bot.lives)} inner={inner} mem={kit.memory} onMem={(memory) => put({ memory })} />}
                {part === "files" && (theirs ? <Knowledge bot={bot} inner={inner} know={kit.know} onKnow={(know) => put({ know, files: know.files })} /> : <Files bot={bot} list={kit.files} onList={(files) => put({ files })} />)}
                {part === "telegram" && bot.telegram && <Telegram bot={bot} inner={inner} onBack={() => setPart(null)} skills={kit.skills} onConnect={() => setConnecting(true)} onSkill={(id) => (setSkill(id), setPart("skills"))} />}
                {part === "tools" && <Tools bot={bot} />}
              </fieldset>
            </>
          ) : (
            <>
              <div className="lc-bsp-who">
                <BotFace face={bot.face} who={bot.id} state={bot.paused ? "asleep" : "awake"} size={56} />
                <div className="lc-bsp-name">
                  <h2>{bot.name}</h2>
                  {!bot.lives && (
                    <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" aria-label={`Change ${bot.name}'s name and face`} onClick={() => window.dispatchEvent(new CustomEvent("lc:new-bot", { detail: { edit: bot.id } }))}>
                      Edit
                    </button>
                  )}
                </div>
                <p>
                  {metByCustomers(bot) ? <I.comment size={14} /> : <I.lock size={14} />}
                  <span>{whoseLine(bot, server, os.here)}</span>
                </p>
              </div>
              <div className="lc-tabpills lc-bsp-tabs" role="tablist" aria-label={`${bot.name}'s settings`} onKeyDown={walk}>
                <TabPill name="bot-settings" value={tab} />
                {TABS.map((t) => (
                  <button key={t} id={`lc-bsp-tab-${t}`} type="button" role="tab" className="lc-bsp-tab l-focus" aria-selected={tab === t} aria-controls="lc-bsp-body" tabIndex={tab === t ? 0 : -1} onClick={() => setTab(t)}>
                    {TAB_NAME[t]}
                  </button>
                ))}
              </div>
              {locked}
              <div id="lc-bsp-body" className="lc-bsp-body" role="tabpanel" aria-labelledby={`lc-bsp-tab-${tab}`}>
                {tab === "settings" ? <SettingsTab bot={bot} onOpen={open} /> : <KnowledgeTab kit={kit} theirs={theirs} onOpen={open} />}
              </div>
            </>
          )}
        </div>
      </div>
      {connecting && <Connect bot={bot} onClose={() => setConnecting(false)} />}
      {sharing && <ShareCopy bot={bot} skills={kit.skills ?? []} files={kit.files ?? []} onClose={() => setSharing(false)} />}
    </div>,
    document.querySelector(".lc-app") ?? document.body,
  );
}
