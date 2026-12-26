/*
  Where a bot lives, in its chat and its profile (contracts/src/servers.ts). The parts here:
  - LivesBar: in place of the message box of a bot (or group) that lives on the other computer, or is on its way: where it lives
    now, and Open there. Its chat here is read only.
  - ComputerCard: the Computer card of a bot's profile, "This Mac" or "harbor, always awake", which opens Where bots live, and
    Move to harbor (one per server), or Move to this Mac in a server's page.
  Where bots live is BotPlaces.tsx; the Move pop-up is MoveBot.tsx, and a move as it goes MoveCard.tsx.
*/
import type { Bot, BotLives } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { goPlace, rpcMac, useEngine } from "../engine";
import { I } from "../icons";
import * as os from "../os";
import { useBox } from "../settings/InstaboxParts";
import { homeWords, livesLine, serverName } from "./server-words";
import { openBotPlaces } from "./places-nav";
import { askMove } from "./MoveBot";
import { tell } from "./tell";
import "./bots.css";

/** Over a bot's chat (or a group's) that lives on the other computer, in place of the message box: where it lives now, and Open there. */
export function LivesBar({ name, lives, open }: { name: string; lives: BotLives; open: { kind: "bot" | "group"; id: string } }) {
  // Its server is in the list no more: nobody runs it, and the copy here can.
  const listed = useEngine((s) => lives.on === "mac" || Boolean(s.place) || s.servers.some((x) => x.id === lives.on));
  return (
    <div className="lc-compose">
      <p className="lc-bc-lives" data-moving={lives.state !== "gone" || undefined} role="status">
        <span>{livesLine(name, lives, listed)}</span>
        {lives.state === "gone" && open.kind === "bot" && (
          <>
            <span aria-hidden>·</span>
            {!listed && (
              <button type="button" className="lc-bc-lives-b l-focus" onClick={() => void rpcMac("servers.wakeHere", { botId: open.id }).catch((e: unknown) => toast.error(e instanceof Error ? e.message : String(e)))}>
                Wake it here
              </button>
            )}
            {listed && <button type="button" className="lc-bc-lives-b l-focus" onClick={() => goPlace(lives.on === "mac" ? "" : lives.on, open)}>
              Open there
            </button>}
          </>
        )}
      </p>
    </div>
  );
}

/**
  Where a bot lives, in its profile: this computer or a server, pressed to open Where bots live, and under it the ways to move
  it: Move to each server from this Mac, Move to this Mac from a server's page. A bot that lives elsewhere, or is moving,
  offers no move here. A server is added from Where bots live. In a server's page the window draws the pop-up (server-page.ts).
*/
export function ComputerCard({ bot }: { bot: Bot }) {
  const server = useEngine((s) => serverName(s));
  const place = useEngine((s) => s.place);
  const servers = useEngine((s) => s.servers);
  // One made at Instabox that sleeps when nothing runs isn't always awake.
  const box = useBox(bot.lives?.on ?? (place || undefined));
  const here = bot.lives?.on === "mac" || (!bot.lives && !server);
  const said = bot.lives && bot.lives.state !== "gone" ? homeWords(bot.lives, server) : undefined;
  const name = said ?? (here ? (server ? "This Mac" : os.Here) : (bot.lives?.name ?? server ?? "Your server"));
  const moves = bot.lives ? [] : place ? [{ serverId: place, label: "Move to this Mac", go: () => tell({ liner: "move", bot: bot.id }) }] : servers.map((x) => ({ serverId: x.id, label: `Move to ${x.name}`, go: () => askMove({ bot, serverId: x.id, dir: "to" }) }));
  return (
    <div className="lc-pf-card">
      <button type="button" className="lc-pf-row l-focus" data-two="" aria-label={`${name}. Where bots live`} onClick={() => openBotPlaces()}>
        {here ? <I.laptop size={16} className="lc-pf-ic" /> : <I.server size={16} className="lc-pf-ic" />}
        <span className="lc-pf-tw">
          <span className="lc-pf-t">{name}</span>
          {!said && <span className="lc-pf-s">{here ? `Awake while the ${os.machine} is open` : box && !box.staysOn ? "Sleeps when nothing runs" : "Always awake"}</span>}
        </span>
        <I.chevR size={12} className="lc-pf-ic" />
      </button>
      {!bot.retired &&
        moves.map((m) => (
          <button key={m.serverId} type="button" className="lc-pf-row lc-pf-more l-focus" onClick={m.go}>
            {m.label}
          </button>
        ))}
    </div>
  );
}
