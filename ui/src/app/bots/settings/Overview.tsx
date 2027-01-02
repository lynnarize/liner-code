/*
  The two tabs of a bot's settings (BotSettings.tsx). Settings: what it is connected to, Telegram for one that answers customers, its computer, its model, its job, its
  routines and its limits, each a grey name over a card. What is one choice is made right here; what is longer opens as a step in, and its
  row says how it stands. Knowledge: its skills, its memory and its files.
  A line is only ever what is so now; one still being read is empty rather than a guess.
*/
import type { ReactNode } from "react";
import type { Bot } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { rpc } from "../../engine";
import { I } from "../../icons";
import { AppRows, ConnectAct } from "../apps/AppsGroup";
import { RoutinesCard, WakeLimits } from "../BotRoutines";
import type { Kit } from "../BotSettings";
import { ComputerCard } from "../Places";
import { TelegramMark } from "../telegram/TelegramMark";
import type { BotPart } from "../telegram/open-part";
import { offersTelegram, telegramRow } from "../telegram/telegram-words";
import { ThinksWith } from "../ThinksWith";
import { jobLine } from "../words";
import { knowledgeLine, plural, skillsLine } from "./kit-words";
import { useConnections, useKeys } from "./Tools";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

type Open = (p: BotPart) => void;

/** A part of the page: its grey name, with what adds to it at the end, over its card. */
function Group({ name, end, children }: { name: string; end?: ReactNode; children: ReactNode }) {
  return (
    <section className="lc-bsp-g" aria-label={name}>
      <div className="lc-bs-sl">
        <h3>{name}</h3>
        {end}
      </div>
      {children}
    </section>
  );
}

/** A row that opens a part, or a pop-up. */
function SettingRow({ part, icon, name, line, tone, onOpen, dialog }: { part: BotPart; icon: ReactNode; name: string; line: string; tone?: "warn"; onOpen: () => void; /** It opens a pop-up, not a step in. */ dialog?: boolean }) {
  return (
    <button type="button" className="lc-bs-row l-focus" data-part={part} aria-haspopup={dialog ? "dialog" : undefined} onClick={onOpen}>
      <span className="lc-bs-ic">{icon}</span>
      <span className="lc-bs-tx">
        <span className="lc-bs-nm">{name}</span>
        <span className="lc-bs-ln" data-tone={tone}>
          {line || "\u00a0"}
        </span>
      </span>
      <I.chevR size={12} className="lc-bs-go" />
    </button>
  );
}

export function SettingsTab({ bot, onOpen }: { bot: Bot; onOpen: Open }) {
  // One that lives on another computer is changed there: here its rows open to read, and nothing on them can be pressed.
  const away = Boolean(bot.lives);
  const off = bot.connectionsOff ?? [];
  const addons = useConnections(bot).filter((a) => !off.includes(a.id)).map((a) => a.name);
  const keys = useKeys(bot).rows.filter((r) => r.on).length;
  const tg = telegramRow(bot.telegram);
  return (
    <>
      <Group name="Apps and tools" end={!away && <ConnectAct bot={bot} />}>
        <ul className="lc-bs-card lc-apps-mine">
          {!away && <AppRows bot={bot} />}
          <li>
            <SettingRow part="tools" icon={<I.tool size={16} />} name="Tools and keys" line={[addons.length > 2 ? plural(addons.length, "add-on") : addons.join(", "), keys ? plural(keys, "key") : ""].filter(Boolean).join(" · ") || "No add-ons or keys yet"} onOpen={() => onOpen("tools")} />
          </li>
        </ul>
      </Group>
      {/* One that lives elsewhere is connected, and answers, there. */}
      {!bot.lives && offersTelegram(bot) && (
        <Group name="Telegram">
          <div className="lc-bs-card">
            <SettingRow part="telegram" icon={<TelegramMark size={18} />} name={tg.name} line={tg.line} tone={tg.tone} onOpen={() => onOpen("telegram")} dialog={!bot.telegram} />
          </div>
        </Group>
      )}
      <Group name="Computer">
        <ComputerCard bot={bot} />
      </Group>
      <fieldset role="none" className="lc-bs-part" disabled={away}>
        <Group name="Thinks with">
          <ThinksWith bot={bot} page />
        </Group>
      </fieldset>
      <Group name="About">
        <div className="lc-bs-card">
          <SettingRow part="about" icon={<I.idcard size={16} />} name={jobLine(bot.job) || "No job yet"} line="What it looks after, and your quick asks" onOpen={() => onOpen("about")} />
          <fieldset role="none" className="lc-bs-row lc-bsp-pick" disabled={away}>
            <span className="lc-bs-ic">
              <I.comment size={16} />
            </span>
            <span className="lc-bs-tx">
              <span className="lc-bs-nm">How it talks</span>
              <span className="lc-bs-ln">{bot.talk === "detailed" ? "The result first, then what it rests on and what is left." : "A few short sentences, the result first."}</span>
            </span>
            <Segmented<"short" | "detailed"> size="sm" aria-label="How it talks" value={bot.talk ?? "short"} onValueChange={(talk) => talk !== (bot.talk ?? "short") && void rpc("bots.update", { id: bot.id, talk }).catch(fail)} options={[{ value: "short", label: "Short" }, { value: "detailed", label: "Detailed" }]} />
          </fieldset>
        </div>
      </Group>
      <fieldset role="none" className="lc-bs-part" disabled={away}>
        <RoutinesCard bot={bot} />
        <Group name="Limits">
          <WakeLimits bot={bot} />
        </Group>
      </fieldset>
    </>
  );
}

export function KnowledgeTab({ kit, theirs, onOpen }: { kit: Kit; /** Its files are what customers are answered from. */ theirs: boolean; onOpen: Open }) {
  return (
    <div className="lc-bs-card">
      <SettingRow part="skills" icon={<I.book size={16} />} name="Skills" line={skillsLine(kit.skills)} onOpen={() => onOpen("skills")} />
      <SettingRow part="memory" icon={<I.brain size={16} />} name="Memory" line={kit.memory ? (kit.memory.lines.length ? plural(kit.memory.lines.length, "line") : "Nothing yet") : ""} onOpen={() => onOpen("memory")} />
      {theirs ? (
        <SettingRow part="files" icon={<I.files size={16} />} name="Knowledge" line={knowledgeLine(kit.know)} onOpen={() => onOpen("files")} />
      ) : (
        <SettingRow part="files" icon={<I.files size={16} />} name="Files" line={kit.files ? (kit.files.length ? plural(kit.files.length, "file") : "None yet") : ""} onOpen={() => onOpen("files")} />
      )}
    </div>
  );
}
