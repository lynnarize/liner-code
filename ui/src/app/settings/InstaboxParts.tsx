/*
  What more than one screen shows of Instabox (contracts/src/instabox.ts): what this window knows of a computer made there, the word of one that turned up after Stop, and the warning
  about bots on its free plan, with why unrolling under it. The warning stands wherever a bot would come to live on such a computer (New
  computer, New bots' choice in Settings, New bot, Move, and the computer's own page while a bot lives there) and never stops anyone.
*/
import { useEffect, useState } from "react";
import { toast } from "@liner/components/toast/toast";
import { getState, rpcMac, useEngine } from "../engine";
import { keptRead, keptWrite } from "../kept.ts";
import * as os from "../os";
import { Unfold } from "../ui";
import { BOTS_WARN, boxOf, botsWhy, endsBots, lateLine, sleeps, warnBots } from "./instabox-words.ts";
import "./instabox.css";

/** The Instabox computer that a server or a computer in the list is, or undefined for any other. */
export const useBox = (id: string | undefined) => useEngine((s) => boxOf(s.instabox, id));
/** Whether a bot that lives on this server is on a free account's computer. */
export const useWarnBots = (serverId: string | undefined) => useEngine((s) => warnBots(s.instabox, serverId));

/** How long the way to a computer that was just woken may take to come up. */
const UP_MS = 60_000;
/**
  Wakes the Instabox computer that a server is, if it sleeps, and waits for the way to it: for a press that needs it now (a bot made there, a
  move). Any other server is left as it is. One that can't be woken says why.
*/
export async function wakeServer(serverId: string): Promise<void> {
  const box = boxOf(getState().instabox, serverId);
  if (!box || !(sleeps(box) || box.stands === "waking")) return;
  await rpcMac("instabox.wake", { id: box.id });
  const till = Date.now() + UP_MS;
  while (Date.now() < till && getState().serverLinks[serverId]?.state !== "connected" && !getState().serverLinks[serverId]?.resting) await new Promise((r) => setTimeout(r, 300));
}

/** The computers a toast was shown for already, so a window that opens again doesn't tell of one twice. */
const TOLD_KEY = "lc:instabox-late";
const ids = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
/**
  Tells once, wherever the person is in the window, of a computer that Instabox made after they had pressed Stop: it is in their account and
  costs money, and they never saw it made. Its card says so until they open it (Computers.tsx).
*/
export function InstaboxLate() {
  const late = useEngine((s) => s.instabox?.boxes.filter((b) => b.late).map((b) => b.id).join("\n") ?? "");
  useEffect(() => {
    if (!late) return;
    const told = keptRead(localStorage, TOLD_KEY, [], ids);
    const news = late.split("\n").filter((id) => !told.includes(id));
    if (!news.length) return;
    keptWrite(localStorage, TOLD_KEY, [...told, ...news].slice(-20));
    for (const id of news) {
      const s = getState().instabox;
      const b = boxOf(s, id);
      if (b) toast(`${b.name} was made after all`, { description: lateLine(b, s?.account), duration: 15_000, action: { label: "Show", onClick: () => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "computers" })) } });
    }
  }, [late]);
  return null;
}

/** Said wherever a bot would come to live on a computer that Instabox deletes by itself: when, and that its bots go with it. Nothing for any other. */
export function BotsEnd({ serverId }: { serverId: string | undefined }) {
  const box = useBox(serverId);
  if (box?.endsAt === undefined) return null;
  return (
    <div className="lc-ibx-warn">
      <p role="status">{endsBots(box.name, box.endsAt)}</p>
    </div>
  );
}

/** The warning in one line, Why? right after it, and the reasons in place under it. `onOwn` opens Add over SSH; `quiet`: said of a bot that lives there already. */
export function BotsFree({ onOwn, quiet }: { onOwn: () => void; quiet?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="lc-ibx-warn" data-quiet={quiet || undefined}>
      <p>
        <span role={quiet ? undefined : "status"}>{BOTS_WARN}</span>{" "}
        <button type="button" className="lc-ibx-why l-focus" aria-expanded={open} onClick={() => setOpen(!open)}>
          Why?
        </button>
      </p>
      <Unfold open={open}>
        <ul>
          {botsWhy(os.here).map((l) => (
            <li key={l}>{l}</li>
          ))}
          <li>
            For bots day and night: Instabox Pro, or{" "}
            <button type="button" className="lc-ibx-link l-focus" onClick={onOwn}>
              your own server
            </button>
            .
          </li>
        </ul>
      </Unfold>
    </div>
  );
}
