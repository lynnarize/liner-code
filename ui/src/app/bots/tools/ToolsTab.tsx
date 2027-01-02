/*
  The tools a bot's work has, on its profile beside Library: each with what it does and who it is for. Its row opens the choice, this bot
  or all of them, and Remove. One that every session has is yours from Add-ons: here it only goes off for this bot. Add a tool puts the
  ask in the chat's box, as the bot finds the package and shows what would run (ToolOffer.tsx).
*/
import type { AddonInfo, Bot } from "@contracts";
import { ALL_BOTS } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc } from "../../engine";
import { I } from "../../icons";
import { ConfirmRow, PanelHead, Pop, Row, Sep } from "../../ui";
import { askBot } from "../ask-bot.ts";
import { useConnections } from "../settings/Tools";
import { addToolAsk, forWhom, whoWords } from "./tool-words.ts";
import { ToolLogo } from "./ToolOffer";
import "./tools.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

export function ToolsTab({ bot }: { bot: Bot }) {
  const tools = useConnections(bot);
  return (
    <div className="lc-pf-card lc-tl-list">
      {tools.map((a) => (
        <ToolRow key={a.id} a={a} bot={bot} />
      ))}
      <button type="button" className="lc-pf-row l-focus" onClick={() => askBot(bot.id, addToolAsk())}>
        <I.plus size={16} className="lc-pf-ic" />
        <span className="lc-pf-t">Add a tool</span>
      </button>
    </div>
  );
}

function ToolRow({ a, bot }: { a: AddonInfo; bot: Bot }) {
  const who = forWhom(a);
  const off = bot.connectionsOff ?? [];
  const isOff = off.includes(a.id);
  const does = a.summary ?? a.description;
  const give = (bots: string[]) => void rpc("addons.update", { id: a.id, bots }).catch(fail);
  const turn = (on: boolean) => void rpc("bots.update", { id: bot.id, connectionsOff: on ? off.filter((x) => x !== a.id) : [...off, a.id] }).catch(fail);
  // For some bots, it goes from this one and the others keep it.
  const others = who === "some" ? a.bots!.filter((x) => x !== bot.id) : [];
  const remove = () => (others.length ? give(others) : void rpc("addons.update", { id: a.id, removed: true }).catch(fail));
  return (
    <Pop
      menu
      side="bottom"
      align="end"
      label={a.name}
      triggerClass="lc-pf-row l-focus lc-tl-row"
      trigger={
        <>
          <ToolLogo name={a.name} runs={a.reaches} size={16} />
          <span className="lc-pf-tw">
            <span className="lc-pf-t">{a.name}</span>
            {does && <span className="lc-pf-s">{does}</span>}
          </span>
          <span className="lc-tl-who">{whoWords(a, bot)}</span>
          <I.chevR size={12} className="lc-pf-ic" />
        </>
      }
    >
      {(close) =>
        who === "every" ? (
          <>
            <PanelHead>Every session has {a.name}</PanelHead>
            <Row title={`On for ${bot.name}`} on={!isOff} onPick={() => (turn(true), close())} />
            <Row title={`Off for ${bot.name}`} on={isOff} onPick={() => (turn(false), close())} />
            <Sep />
            <Row title="Open in Add-ons" icon={<I.cube size={16} />} onPick={() => (close(), window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "addons" })))} />
          </>
        ) : (
          <>
            <PanelHead>Who can use {a.name}</PanelHead>
            {isOff && <Row title={`Turn on for ${bot.name}`} onPick={() => (turn(true), close())} />}
            <Row title={`Just ${bot.name}`} on={who === "one"} onPick={() => (who !== "one" && give([bot.id]), close())} />
            <Row title="All bots" on={who === "all"} onPick={() => (who !== "all" && give([ALL_BOTS]), close())} />
            <Sep />
            <ConfirmRow icon={<I.trash size={16} />} red title="Remove" sure={who === "all" ? "Remove for all bots?" : `Remove ${a.name}?`} onConfirm={() => (remove(), close())} />
          </>
        )
      }
    </Pop>
  );
}
