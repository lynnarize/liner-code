/*
  Set round a bot's chat as this Mac last had it while the page of the server it lives on is on its way (ServerPage.tsx): it stands in that
  page's place and looks like it, so the one can take the other's without a jump. The box is there and takes your words (they are kept
  and sent there, as while a bot moves). It is an older copy, and never lets that go unsaid: its last line, where the live chat has "lives on
  harbor now", says that what is new is being fetched (Newest), and once that takes long, or can't be, how that computer stands. The copy
  stays for as long as that lasts. What it changes of the bot and of its chat is always-words.ts asThere and withArrival.
*/
import { createContext, useContext, useState } from "react";
import type { Bot } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { I } from "../icons";
import { wakeServer } from "../settings/InstaboxParts";
import { openBotPlaces } from "./places-nav";
import { lockedLine } from "./server-words";
import "./always.css";

/** `id`: the server. `away`: how it stands, once it hasn't answered for a while or can't; `sends`: what is written is kept and goes once it does; `wakes`: it only sleeps, and a press wakes it. */
export type Opens = { id: string; name: string; away?: { title: string; line?: string; sends?: boolean; wakes?: boolean } };
export const Opening = createContext<Opens | undefined>(undefined);

/** The last line of the chat that stands in: of the same height as the live chat's own there, until it has more to say. */
export function Newest() {
  const o = useContext(Opening);
  const [busy, setBusy] = useState(false);
  if (!o) return null;
  if (!o.away)
    return (
      <p className="lc-tm-line" role="status">
        <span className="l-shimmer">{`Getting what’s new from ${o.name}…`}</span>
      </p>
    );
  const { title, line, sends, wakes } = o.away;
  const wake = () => {
    setBusy(true);
    void wakeServer(o.id)
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  };
  return (
    <div className="lc-opn" role="status">
      <b>{busy ? `Waking ${o.name}` : title}</b>
      {line && <p>{line}</p>}
      <p>{wakes ? "What’s new since comes once it is awake. What you write wakes it." : sends ? `What’s new since isn’t here yet. What you write is sent once ${o.name} answers.` : "What’s new since isn’t here yet."}</p>
      <span>
        <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" onClick={() => openBotPlaces()}>
          Where bots live
        </button>
        {wakes && (
          <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} aria-busy={busy || undefined} onClick={wake}>
            Wake it
          </button>
        )}
      </span>
    </div>
  );
}

/** Over what can only be read of a bot that lives on another computer: that it is changed there, or, in the chat that stands in for its page there, once that computer answers. */
export function LockedNote({ bot }: { bot: Pick<Bot, "name" | "lives"> }) {
  const o = useContext(Opening);
  if (!bot.lives) return null;
  return (
    <p className="lc-bs-note" role="note">
      <I.server size={14} />
      <span>{o ? `It can be changed once ${o.name} answers.` : lockedLine(bot.name, bot.lives)}</span>
    </p>
  );
}
