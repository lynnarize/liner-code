/*
  A bot's own settings, in the panel beside its chat (the gear on its page): one list of its parts, each with a line that says how
  it stands, and each opening here with a back arrow. About, Skills, Memory and Files; Tools and keys, Routines, Where it lives and
  Limits; and Share a copy, which opens its own pop-up. A bot that moved to another computer shows them here to read only.
  Where a part is another file's already (BotRoutines.tsx, Places.tsx), it is that same part.
*/
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Bot, BotFile, BotMemory, BotMemoryChange, BotSkill } from "@contracts";
import { BOT_LIMITS, splitModel } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { BotFace } from "./Face";
import { RoutinesCard, WakeLimits } from "./BotRoutines";
import { ComputerCard } from "./Places";
import { homeWords, livesLine, serverName } from "./server-words";
import { botWeek, tokenWords } from "./wake-words";
import { jobLine } from "./words";
import { About } from "./settings/About";
import { Files } from "./settings/Files";
import { Memory } from "./settings/Memory";
import { ShareCopy } from "./settings/ShareCopy";
import { Skills } from "./settings/Skills";
import { Tools, useConnections, useKeys } from "./settings/Tools";
import { plural, skillsLine } from "./settings/kit-words";
import "./bots.css";
import "./settings/settings.css";

export type Kit = { skills?: BotSkill[]; memory?: { lines: BotMemory[]; changes: BotMemoryChange[] }; files?: BotFile[] };
type Part = "about" | "skills" | "memory" | "files" | "tools" | "routines" | "home" | "limits";
const NAME: Record<Part, string> = { about: "About", skills: "Skills", memory: "Memory", files: "Files", tools: "Tools and keys", routines: "Routines", home: "Where it lives", limits: "Limits" };

/** What it has, read as the panel opens and again whenever the engine says it changed (Bot.kitAt, Bot.memoryAt). */
function useKit(bot: Bot): [Kit, (k: Kit) => void] {
  const [kit, setKit] = useState<Kit>({});
  const put = (k: Kit) => setKit((was) => ({ ...was, ...k }));
  useEffect(() => {
    let on = true;
    const say = (e: Error) => on && toast.error(e.message);
    void rpc("bots.skills", { id: bot.id }).then((skills) => on && put({ skills }), say);
    void rpc("bots.files", { id: bot.id }).then((files) => on && put({ files }), say);
    return () => void (on = false);
  }, [bot.id, bot.kitAt]);
  useEffect(() => {
    let on = true;
    void rpc("bots.memory", { id: bot.id }).then((memory) => on && put({ memory }), (e: Error) => on && toast.error(e.message));
    return () => void (on = false);
  }, [bot.id, bot.memoryAt]);
  return [kit, put];
}

export function BotSettings({ bot, onBack, onClose }: { bot: Bot; onBack: () => void; /** Closes the whole panel, where the panel has no × of its own over this. */ onClose?: () => void }) {
  const [part, setPart] = useState<Part | null>(null);
  const [sharing, setSharing] = useState(false);
  const [kit, put] = useKit(bot);
  const root = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const from = useRef<Part | null>(null);
  // Into a part the focus goes to its back arrow; back out, to the row it was opened from.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void ((first.current = false), back.current?.focus({ preventScroll: true }));
    if (part) back.current?.focus({ preventScroll: true });
    else root.current?.querySelector<HTMLElement>(`[data-part="${from.current}"]`)?.focus();
    root.current?.querySelector(".lc-bs-scroll")?.scrollTo(0, 0);
  }, [part]);
  const open = (p: Part) => ((from.current = p), setPart(p));
  // Something open inside a part (a skill, the memory file) is one more step in: the arrow and Escape leave that first.
  const inner = useRef<(() => void) | null>(null);
  const leave = () => (inner.current ? inner.current() : part ? setPart(null) : onBack());
  const id = splitModel(bot.agent.replace(/^@/, "")).provider;
  const tool = useEngine((s) => s.providers.find((p) => p.id === id)?.label ?? "");
  return (
    <div
      ref={root}
      className="lc-bs"
      // A pop-up opened from in here (New routine, Share a copy, Move) has its own Escape.
      onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && !(e.target as Element).closest("dialog") && (e.preventDefault(), e.stopPropagation(), leave())}
    >
      <header className="lc-bs-top">
        <button ref={back} type="button" className="lc-ib l-focus" aria-label={part ? "Back to its settings" : `Back to ${bot.name}'s page`} title="Back" onClick={leave}>
          <I.chevL size={16} />
        </button>
        <h2>{part ? NAME[part] : "Settings"}</h2>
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
            <span>{livesLine(bot.name, bot.lives)}. Change its settings there.</span>
          </p>
        )}
        {part ? (
          <fieldset className="lc-bs-part" disabled={Boolean(bot.lives) && part !== "skills" && part !== "memory"} aria-label={NAME[part]}>
            {part === "about" && <About bot={bot} />}
            {part === "skills" && <Skills bot={bot} locked={Boolean(bot.lives)} inner={inner} list={kit.skills} onList={(skills) => put({ skills })} />}
            {part === "memory" && <Memory bot={bot} locked={Boolean(bot.lives)} inner={inner} mem={kit.memory} onMem={(memory) => put({ memory })} />}
            {part === "files" && <Files bot={bot} list={kit.files} onList={(files) => put({ files })} />}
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
      {sharing && <ShareCopy bot={bot} skills={kit.skills ?? []} files={kit.files ?? []} onClose={() => setSharing(false)} />}
    </div>
  );
}

/** The list of its parts. A line is only ever what is so now; one still being read is empty rather than a guess. */
function Index({ bot, kit, onOpen, onShare }: { bot: Bot; kit: Kit; onOpen: (p: Part) => void; onShare: () => void }) {
  const routines = useEngine((s) => s.botRoutines);
  const server = useEngine((s) => serverName(s));
  const all = useConnections();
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
        {row("files", <I.files size={16} />, kit.files ? (kit.files.length ? plural(kit.files.length, "file") : "None yet") : "")}
      </nav>
      <nav className="lc-bs-card" aria-label="What it may use">
        {row("tools", <I.tool size={16} />, [has.length > 2 ? plural(has.length, "connection") : has.join(", "), keys ? plural(keys, "key") : "", BOT_LIMITS[bot.limit].name].filter(Boolean).join(" · "))}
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
