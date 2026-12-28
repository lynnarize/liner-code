/*
  A bot on its way to another computer, in its own chat: one quiet line over the message box, which stays (always-words.ts has the words), and
  what you write meanwhile, standing in the chat as waiting until it is there. The Mac's engine keeps those messages (alwaysOn.hold) and sends
  each once, there, or here if the move fails; one can be taken out until then. One whose answer was lost says so, and only your press sends
  it again. The same is drawn in the window's copy of the chat and in the server's page, which asks the Mac's engine for it.
*/
import { useContext, useEffect, useState } from "react";
import type { Bot, Item } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { EngineAway, getState, herePlace, readAlwaysOn, rpcAt, rpcMac, useEngine } from "../engine";
import type { Outgoing } from "../Composer";
import { StepMark } from "../icons";
import * as os from "../os";
import { comesUp, heldOf, heldWords, movesNow, movingLine, wentOn } from "./always-words";
import { Opening } from "./Opening";
import { moveWaits } from "./server-words";
import "./always.css";

const fail = (e: unknown) => void toast.error(e instanceof Error ? e.message : String(e));
/** How often a server's page asks again while something you wrote waits there: the Mac's events don't reach it. */
const READ_MS = 1200;

/** Where the bot is on its way to, by name, and whether what is written now is kept for it. Undefined for one that isn't moving. */
export function useMoving(bot: Bot): { to: string; line: string; holds: boolean; /** Its move stopped and waits for the person (MoveCard.tsx): the bot is held, and so is what you write. */ settles?: true } | undefined {
  const moves = useEngine((s) => s.moves);
  const bots = useEngine((s) => s.bots);
  const servers = useEngine((s) => s.servers);
  // Nothing says that a page there is up but the page itself, which then stands in this one's place: the time is looked at as things change.
  // The chat that stands in for that page doesn't say it is moving any more: it is there, and the line would go as the page takes over, with the chat shifting under it.
  const opening = useContext(Opening);
  const m = movesNow(moves, bot.id) ?? (herePlace || opening || bot.lives?.state !== "gone" ? undefined : comesUp(moves, bot.id, Date.now()));
  const l = bot.lives;
  const on = l && (l.state !== "gone" || Boolean(m));
  const stuck = moves.some((x) => x.step === "stuck" && x.botIds.includes(bot.id));
  if (stuck) return l && !opening ? { to: "", line: "What you write waits until this is settled.", holds: true, settles: true } : undefined;
  if (!m && !on) return undefined;
  const server = servers.find((s) => s.id === (m?.serverId ?? herePlace))?.name ?? (l && l.on !== "mac" ? l.name : "your server");
  const back = m ? m.dir === "from" : herePlace ? l?.state === "leaving" : l?.state === "arriving";
  const to = back ? os.here : server;
  const waits = m && moveWaits(m, bots, servers.find((s) => s.id === m.serverId)?.facts?.models);
  return { to, line: movingLine(to, waits), holds: Boolean(l) };
}

/** The line itself, over the message box. */
export const MovingLine = ({ line, still }: { line: string; /** Nothing goes on: it waits for the person. */ still?: boolean }) => (
  <p className="lc-mvl" role="status">
    {!still && <StepMark state="working" size={14} live />}
    <span>{line}</span>
  </p>
);

/**
  Keeps a message for a bot on its way. `send`: the ordinary way, for one that arrived here between the key and the call: it is
  taken only once the engine said no in words, so a message whose answer was lost is never sent twice.
*/
export async function holdFor(bot: Pick<Bot, "id">, m: Outgoing, send: (m: Outgoing) => Promise<void>): Promise<void> {
  try {
    const { id } = await rpcAt("", "alwaysOn.hold", { botId: bot.id, text: m.text, ...(m.files.length ? { files: m.files } : {}) });
    sent.set(id, { id, botId: bot.id, words: m.text, at: Date.now() });
    readAlwaysOn();
  } catch (e) {
    const here = getState().bots.find((b) => b.id === bot.id);
    if (!(e instanceof EngineAway) && here && !here.lives && !here.retired) return send(m);
    fail(e);
    throw e;
  }
}

/** What was written here for a bot elsewhere, till its page there is seen (sentSeen): it can have gone before that page is up, and its words must not be gone from the screen meanwhile. */
const sent = new Map<string, { id: string; botId: string; words: string; at: number }>();
export const sentSeen = (botId: string) => sent.forEach((m, id) => m.botId === botId && sent.delete(id));

/** What you wrote while it moved and that isn't in its chat yet, at the end of the chat. */
export function HeldMessages({ bot, items, moving }: { bot: Pick<Bot, "id">; items: readonly Item[]; /** How its move goes; unset once it is there. */ moving?: { to: string; settles?: true } }) {
  const always = useEngine((s) => s.alwaysOn);
  const held = heldOf(always, bot.id, items);
  const opening = useContext(Opening);
  const went = opening ? wentOn([...sent.values()], always, bot.id) : [];
  const how = { to: moving?.to, settles: moving?.settles, answers: opening?.away && opening.name };
  const waits = held.some((h) => !h.failed);
  useEffect(() => {
    if (!herePlace || !waits) return;
    const t = window.setInterval(readAlwaysOn, READ_MS);
    return () => clearInterval(t);
  }, [waits]);
  const [busy, setBusy] = useState<string | null>(null);
  const act = (id: string, what: "drop" | "send") => {
    setBusy(id);
    if (what === "drop") sent.delete(id);
    void rpcMac("alwaysOn.held", { id, do: what }).then(readAlwaysOn, fail).finally(() => setBusy(null));
  };
  return [...went.map((m) => (
    <div key={m.id} className="lc-hld">
      <p className="lc-bc-yb">{m.words.trim() || "A file"}</p>
      <span>Sent</span>
    </div>
  )), ...held.map((h) => (
    <div key={h.id} className="lc-hld" data-failed={h.failed ? "" : undefined}>
      <p className="lc-bc-yb">{h.text.trim() || "A file"}</p>
      <span role={h.failed ? "alert" : undefined}>
        {heldWords(h, how)}
        {h.failed && (
          <button type="button" className="lc-hld-b l-focus" disabled={busy === h.id} onClick={() => act(h.id, "send")}>
            Send again
          </button>
        )}
        <button type="button" className="lc-hld-b l-focus" disabled={busy === h.id} onClick={() => act(h.id, "drop")}>
          Take it out
        </button>
      </span>
    </div>
  ))];
}
