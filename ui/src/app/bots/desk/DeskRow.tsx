/*
  A bot's own computer in its Computer card, beside Always on (../Places.tsx): one row that says how it is, with a small picture while it is
  awake, and opens the view of it (DeskView.tsx). Where there is none yet the press gets what is missing. Setting a server up is this
  Mac's to do, as its administrator, so in a server's page it is asked of the window (server-page.ts).
*/
import { useContext, useEffect, useRef, useState } from "react";
import type { Bot } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "../../bridge";
import { rpc, useEngine } from "../../engine";
import { I } from "../../icons";
import * as os from "../../os";
import { ConfirmRow, Pop, Row } from "../../ui";
import { Opening } from "../Opening";
import { tell } from "../tell";
import { deskRow } from "./desk-words";
import { openDesk } from "./open-desk";
import "./desk.css";

const fail = (e: unknown) => void toast.error(e instanceof Error ? e.message : String(e));
/** A page that moves by itself changes many times a second: the small picture is asked for no more often than this. */
const SHOT_MS = 4000;

export function DeskRow({ bot }: { bot: Bot }) {
  const opening = useContext(Opening);
  const desks = useEngine((s) => s.desks);
  const now = opening ? undefined : deskRow(bot, desks, os.here);
  // Chrome put in, or the server set up, while this was open: looked for again as the person comes back.
  const missing = Boolean(now && now.does && now.does !== "open");
  useEffect(() => {
    if (!missing) return;
    const look = () => void rpc("desk.status", {}).catch(() => {});
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [missing]);
  if (!now) return null;
  const desk = desks.list.find((d) => d.botId === bot.id);
  const set = () => (now.does === "chrome" ? bridge.openExternal("https://www.google.com/chrome/") : tell({ liner: "desk" }));
  const open = () => openDesk(bot.id, bot.deskAsk ? { take: true } : {});
  const words = (
    <>
      <I.monitor size={16} className="lc-pf-ic" />
      <span className="lc-pf-tw">
        <span className="lc-pf-t">{now.title}</span>
        <span className="lc-pf-s" role="status" title={now.tip ?? now.line}>
          {now.line}
        </span>
      </span>
    </>
  );
  return (
    <div className="lc-pf-row lc-dk-row" data-two="">
      {now.does === "open" ? (
        <button type="button" className="lc-dk-open l-focus" aria-label={`${now.title}. ${now.line}. Open it`} onClick={open}>
          {words}
          {now.picture && desk && <Small botId={bot.id} seen={desk.seen} />}
        </button>
      ) : (
        <span className="lc-dk-open">{words}</span>
      )}
      {now.does && now.does !== "open" && (
        <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" onClick={set}>
          {now.does === "set-up" ? "Set up" : now.does === "update" ? "Update" : "Get Chrome"}
        </button>
      )}
      {desks.kind && (
        <Pop label={`${bot.name}’s computer`} menu align="end" triggerClass="lc-ib" triggerAttrs={{ title: "More" }} trigger={<I.more size={16} />}>
          {(close) => (
            <>
              {desk && <Row title="Put it to sleep" icon={<I.snooze size={16} />} onPick={() => (close(), void rpc("desk.sleep", { botId: bot.id }).catch(fail))} />}
              {bot.desk === false ? (
                <Row title="Turn on" icon={<I.power size={16} />} onPick={() => (close(), void rpc("desk.allow", { botId: bot.id, on: true }).catch(fail))} />
              ) : (
                <>
                  <Row title="Turn off" icon={<I.power size={16} />} onPick={() => (close(), void rpc("desk.allow", { botId: bot.id, on: false }).catch(fail))} />
                  <ConfirmRow title="Clear it" sure="Clear its sign-ins and files" icon={<I.trash size={16} />} forGood onConfirm={() => (close(), void rpc("desk.wipe", { botId: bot.id }).then(() => toast("Its computer is as new"), fail))} />
                </>
              )}
            </>
          )}
        </Pop>
      )}
    </div>
  );
}

/** What it shows now, small. */
function Small({ botId, seen }: { botId: string; seen: number }) {
  const [url, setUrl] = useState("");
  const at = useRef(0);
  useEffect(() => {
    let on = true;
    const t = window.setTimeout(() => {
      at.current = Date.now();
      void rpc("desk.shot", { botId }).then((r) => on && setUrl(r?.url ?? ""), () => {});
    }, Math.max(0, at.current + SHOT_MS - Date.now()));
    return () => ((on = false), clearTimeout(t));
  }, [botId, seen]);
  return <span className="lc-dk-small">{url && <img src={url} alt="" draggable={false} />}</span>;
}
