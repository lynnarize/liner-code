/*
  A bot's own settings, in the panel beside its chat (the gear on its page): one list of its parts, each with a line that says how
  it stands, and each opening here with a back arrow. About, Skills, Memory and Files; Telegram, Tools and keys, Routines, Where it
  lives and Limits; and Share a copy, which opens its own pop-up. For a bot that answers customers on Telegram, Files is Knowledge
  (Knowledge.tsx), and Telegram is a page of its own; for any other that row opens the pop-up that connects it. A bot that moved to
  another computer shows them here to read only.
  Where a part is another file's already (BotRoutines.tsx, Places.tsx), it is that same part.
*/
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Bot, BotFile, BotKnowledge, BotMemory, BotMemoryChange, BotSkill } from "@contracts";
import { BOT_LIMITS, splitModel } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { BotFace } from "./Face";
import { RoutinesCard, WakeLimits } from "./BotRoutines";
import { ComputerCard } from "./Places";
import { homeWords, lockedLine, serverName } from "./server-words";
import { botWeek, tokenWords } from "./wake-words";
import { jobLine } from "./words";
import { About } from "./settings/About";
import { Files } from "./settings/Files";
import { Knowledge } from "./settings/Knowledge";
import { Memory } from "./settings/Memory";
import { ShareCopy } from "./settings/ShareCopy";
import { Skills } from "./settings/Skills";
import { Telegram } from "./settings/Telegram";
import { Tools, useConnections, useKeys } from "./settings/Tools";
import { appsLine } from "./apps/app-words";
import { knowledgeLine, plural, skillsLine } from "./settings/kit-words";
import { Connect } from "./telegram/Connect";
import { onBotPart, takePart, type BotPart } from "./telegram/open-part";
import { TelegramMark } from "./telegram/TelegramMark";
import { telegramLine } from "./telegram/telegram-words";
import "./bots.css";
import "./settings/settings.css";

export type Kit = { skills?: BotSkill[]; memory?: { lines: BotMemory[]; changes: BotMemoryChange[] }; files?: BotFile[]; /** Those files with how they stand for customers, and the answers you gave: of a bot that answers customers alone. */ know?: BotKnowledge };
type Part = BotPart;
const NAME: Record<Part, string> = { about: "About", skills: "Skills", memory: "Memory", files: "Files", telegram: "Telegram", tools: "Tools and keys", routines: "Routines", home: "Where it lives", limits: "Limits" };
/**
  Whether its files are what customers are answered from: it is connected to Telegram, or was made to be. One that lives on another
  computer answers from there: what this one still has of its Telegram is from before it went.
*/
const forCustomers = (bot: Bot) => !bot.lives && Boolean(bot.telegram || bot.telegramAsk);

/** What it has, read as the panel opens and again whenever the engine says it changed (Bot.kitAt, Bot.memoryAt). */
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

export function BotSettings({ bot, onBack, onClose }: { bot: Bot; onBack: () => void; /** Closes the whole panel, where the panel has no × of its own over this. */ onClose?: () => void }) {
  const theirs = forCustomers(bot);
  // Opened from its chat for one page alone, it starts there (telegram/open-part.ts).
  const [asked] = useState(() => takePart(bot.id));
  const [part, setPart] = useState<Part | null>(asked === "telegram" && !bot.telegram ? null : (asked ?? null));
  const [connecting, setConnecting] = useState(asked === "telegram" && !bot.telegram && !bot.lives);
  const [sharing, setSharing] = useState(false);
  // The skill opened from Telegram's page, which leaves for that page again.
  const [skill, setSkill] = useState<string | null>(null);
  const ofSkill = useRef(false);
  const [kit, put] = useKit(bot);
  const root = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const from = useRef<Part | null>(asked ?? null);
  // Into a part the focus goes to its back arrow; back out, to the row it was opened from.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void ((first.current = false), back.current?.focus({ preventScroll: true }));
    // Back from the skill it opened, Telegram's page has the focus where it was.
    const opened = part === "telegram" && ofSkill.current ? root.current?.querySelector<HTMLElement>('[data-opens="skill"]') : null;
    ofSkill.current = false;
    if (part) (opened ?? back.current)?.focus({ preventScroll: !opened });
    else root.current?.querySelector<HTMLElement>(`[data-part="${from.current}"]`)?.focus();
    if (!opened) root.current?.querySelector(".lc-bs-scroll")?.scrollTo(0, 0);
  }, [part]);
  const open = (p: Part) => ((from.current = p), p !== "telegram" || bot.telegram ? setPart(p) : setConnecting(true));
  useEffect(
    () =>
      onBotPart(bot.id, () => {
        const p = takePart(bot.id);
        // Words being written in a part stay where they are.
        if (p && !inner.current) (setSkill(null), open(p));
      }),
    [bot.id, Boolean(bot.telegram)],
  );
  // Disconnected, its page is gone with it: back to the list, on its row.
  useEffect(() => {
    if (part === "telegram" && (!bot.telegram || bot.lives)) ((from.current = "telegram"), setPart(null));
  }, [part, Boolean(bot.telegram), Boolean(bot.lives)]);
  const name = (p: Part) => (p === "files" && theirs ? "Knowledge" : NAME[p]);
  // Something open inside a part (a skill, the memory file) is one more step in: the arrow and Escape leave that first.
  const inner = useRef<(() => void) | null>(null);
  const leave = () => (inner.current ? inner.current() : part ? setPart(null) : onBack());
  const id = splitModel(bot.agent.replace(/^@/, "")).provider;
  const tool = useEngine((s) => s.providers.find((p) => p.id === id)?.label ?? "");
  return (
    <div
      ref={root}
      className="lc-bs"
      // A pop-up opened from in here (New routine, Share a copy, Move, Telegram) has its own Escape, which stops here: over a narrow
      // chat the page is a sheet that Escape closes too, and the pop-up would go with it.
      onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && ((e.target as Element).closest("dialog") ? e.stopPropagation() : (e.preventDefault(), e.stopPropagation(), leave()))}
    >
      <header className="lc-bs-top">
        <button ref={back} type="button" className="lc-ib l-focus" aria-label={part ? "Back to its settings" : `Back to ${bot.name}'s page`} title="Back" onClick={leave}>
          <I.chevL size={16} />
        </button>
        <h2>{part ? name(part) : "Settings"}</h2>
        <span className="lc-grow" />
        {onClose && (
          <button type="button" className="lc-ib l-focus" aria-label="Close the page" title="Close the page" onClick={onClose}>
            <I.close size={16} />
          </button>
        )}
      </header>
      <div className="lc-bs-scroll">
        {bot.lives && (
          <p className="lc-bs-note" role="note">
            <I.server size={14} />
            <span>{lockedLine(bot.name, bot.lives)}</span>
          </p>
        )}
        {part ? (
          <fieldset className="lc-bs-part" disabled={Boolean(bot.lives) && part !== "skills" && part !== "memory"} aria-label={name(part)}>
            {part === "about" && <About bot={bot} />}
            {part === "skills" && <Skills bot={bot} locked={Boolean(bot.lives)} inner={inner} list={kit.skills} onList={(skills) => put({ skills })} only={skill ? { id: skill, onDone: () => ((ofSkill.current = true), setSkill(null), setPart("telegram")) } : undefined} />}
            {part === "memory" && <Memory bot={bot} locked={Boolean(bot.lives)} inner={inner} mem={kit.memory} onMem={(memory) => put({ memory })} />}
            {part === "files" && (theirs ? <Knowledge bot={bot} inner={inner} know={kit.know} onKnow={(know) => put({ know, files: know.files })} /> : <Files bot={bot} list={kit.files} onList={(files) => put({ files })} />)}
            {part === "telegram" && bot.telegram && <Telegram bot={bot} inner={inner} onBack={() => setPart(null)} skills={kit.skills} onConnect={() => setConnecting(true)} onSkill={(id) => (setSkill(id), setPart("skills"))} />}
            {part === "tools" && <Tools bot={bot} />}
            {part === "routines" && (
              // The page's own title says Routines: the card's stays for a screen reader only.
              <div className="lc-bs-own">
                <RoutinesCard bot={bot} />
              </div>
            )}
            {part === "home" && (
              <ComputerCard bot={bot} />
            )}
            {part === "limits" && <WakeLimits bot={bot} />}
          </fieldset>
        ) : (
          <>
            <div className="lc-bs-who">
              <BotFace face={bot.face} who={bot.id} size={34} />
              <span className="lc-bs-tx">
                <b>{bot.name}</b>
                <span className="lc-bs-ln">{tool}</span>
              </span>
              {!bot.lives && (
                <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" aria-label={`Change ${bot.name}'s name and face`} onClick={() => window.dispatchEvent(new CustomEvent("lc:new-bot", { detail: { edit: bot.id } }))}>
                  Edit
                </button>
              )}
            </div>
            <Index bot={bot} kit={kit} onOpen={open} onShare={() => setSharing(true)} />
          </>
        )}
      </div>
      {connecting && <Connect bot={bot} onClose={() => setConnecting(false)} />}
      {sharing && <ShareCopy bot={bot} skills={kit.skills ?? []} files={kit.files ?? []} onClose={() => setSharing(false)} />}
    </div>
  );
}

/** The list of its parts. A line is only ever what is so now; one still being read is empty rather than a guess. */
function Index({ bot, kit, onOpen, onShare }: { bot: Bot; kit: Kit; onOpen: (p: Part) => void; onShare: () => void }) {
  const routines = useEngine((s) => s.botRoutines);
  const server = useEngine((s) => serverName(s));
  const all = useConnections();
  const apps = useEngine((s) => s.apps);
  const mine = routines.filter((r) => r.botId === bot.id);
  const on = mine.filter((r) => r.on);
  const off = bot.connectionsOff ?? [];
  const has = all.filter((a) => !off.includes(a.id)).map((a) => a.name);
  const keys = useKeys(bot).rows.filter((r) => r.on).length;
  const week = botWeek(bot);
  const row = (p: Part, icon: ReactNode, line: string) => (
    <SettingRow key={p} part={p} icon={icon} name={NAME[p]} line={line} onOpen={() => onOpen(p)} />
  );
  return (
    <>
      <nav className="lc-bs-card" aria-label="What it is and knows">
        {row("about", <I.idcard size={16} />, jobLine(bot.job) || "No job yet")}
        {row("skills", <I.book size={16} />, skillsLine(kit.skills))}
        {row("memory", <I.brain size={16} />, kit.memory ? (kit.memory.lines.length ? plural(kit.memory.lines.length, "line") : "Nothing yet") : "")}
        {forCustomers(bot) ? <SettingRow part="files" icon={<I.files size={16} />} name="Knowledge" line={knowledgeLine(kit.know)} onOpen={() => onOpen("files")} /> : row("files", <I.files size={16} />, kit.files ? (kit.files.length ? plural(kit.files.length, "file") : "None yet") : "")}
      </nav>
      <nav className="lc-bs-card" aria-label="What it may use">
        {/* One that lives elsewhere is connected, and answers, there. */}
        {!bot.lives && <SettingRow part="telegram" icon={<TelegramMark size={16} />} name="Telegram" line={telegramLine(bot.telegram)} onOpen={() => onOpen("telegram")} dialog={!bot.telegram} />}
        {row("tools", <I.tool size={16} />, [bot.lives ? "" : appsLine(apps, bot.id), has.length > 2 ? plural(has.length, "add-on") : has.join(", "), keys ? plural(keys, "key") : "", BOT_LIMITS[bot.limit].name].filter(Boolean).join(" · "))}
        {row("routines", <I.clock size={16} />, on.length ? (on.length > 2 ? `${on.length} on` : on.map((r) => r.title).join(", ")) : mine.length ? `${mine.length} off` : "None yet")}
        {row("home", bot.lives || server ? <I.server size={16} /> : <I.laptop size={16} />, homeWords(bot.lives, server))}
        {row("limits", <I.speed size={16} />, `${tokenWords(week.used)} of ${tokenWords(week.cap)} this week`)}
      </nav>
      <div className="lc-bs-card">
        <SettingRow icon={<I.share size={16} />} name="Share a copy" line={kit.files?.length ? "Job, skills, routines and files you pick" : "Job, skills and routines"} onOpen={onShare} dialog />
      </div>
    </>
  );
}

function SettingRow({ part, icon, name, line, onOpen, dialog }: { part?: Part; icon: ReactNode; name: string; line: string; onOpen: () => void; /** It opens a pop-up, not a page here. */ dialog?: boolean }) {
  return (
    <button type="button" className="lc-bs-row l-focus" data-part={part} aria-haspopup={dialog ? "dialog" : undefined} onClick={onOpen}>
      <span className="lc-bs-ic">{icon}</span>
      <span className="lc-bs-tx">
        <span className="lc-bs-nm">{name}</span>
        <span className="lc-bs-ln">{line || "\u00a0"}</span>
      </span>
      <I.chevR size={12} className="lc-bs-go" />
    </button>
  );
}
