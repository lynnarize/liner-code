/*
  Your server, in the app (contracts/src/servers.ts; bots step 5). The parts here:
  - PlaceStrip: the thin row across the top of the window while it looks at a server's engine, in the top row's look: the
    server's name, "your server", how its link stands, and Back to this Mac. PlaceAway: the same row over a plain sentence while
    that server hasn't answered, never an endless spinner.
  - LivesBar: in place of the message box of a bot (or group) that lives on the other computer: where it lives now, and Open
    there. Its chat here is read only.
  - HomeLine: a bot's page's home line, "On this Mac" or "On harbor, always awake", which opens Where bots live, and Move to
    harbor (one per server), Move to this Mac in a server's window, or Add a server when there is none.
  Where bots live and Add a server are BotPlaces.tsx; the Move pop-up is MoveBot.tsx. Every servers.* call goes to the Mac's own
  engine (rpcMac), also from a server's window.
*/
import { useEffect, useState, type ReactNode } from "react";
import type { Bot, BotLives } from "@contracts";
import { goPlace, useEngine } from "../engine";
import { I } from "../icons";
import { awayWords, linkWords } from "../place";
import { homeWords, livesLine, serverName } from "./server-words";
import { openBotPlaces } from "./places-nav";
import { MoveBot } from "./MoveBot";
import "./bots.css";

/** The server this window looks at, by the Mac's name for it ("harbor"), else the server engine's own, else "your server". */
const usePlaceName = () => useEngine((s) => s.servers.find((x) => x.id === s.place)?.name ?? s.server?.name ?? "your server");

/** The row across the top of a server's window: whose engine this is, how its link stands, and the way back to this Mac. */
export function PlaceStrip() {
  const name = usePlaceName();
  const place = useEngine((s) => s.place);
  const link = useEngine((s) => s.serverLinks[place]);
  const said = linkWords(link);
  return (
    <div className="lc-pstrip" data-drag role="region" aria-label={`${name}, your server`}>
      <I.server size={16} className="lc-pstrip-i" />
      <b className="lc-pstrip-n">{name}</b>
      <span className="lc-pstrip-d">your server</span>
      {said.word !== "Connected" && (
        <span className="lc-pstrip-l" data-state={link?.state ?? "connecting"} title={said.line}>
          · {said.word}
          {said.line ? `: ${said.line}` : ""}
        </span>
      )}
      <span className="lc-grow" data-drag />
      <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={() => goPlace("")}>
        <I.laptop size={14} />
        Back to this Mac
      </button>
    </div>
  );
}

/** The window while the server it looks at hasn't answered: the strip, and what is going on in a plain sentence. */
export function PlaceAway() {
  const name = usePlaceName();
  const place = useEngine((s) => s.place);
  const link = useEngine((s) => s.serverLinks[place]);
  const macAnswers = useEngine((s) => s.macAnswers);
  const [since] = useState(() => Date.now());
  const [now, setNow] = useState(since);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const w = awayWords(name, link, macAnswers, now - since);
  return (
    <div className="lc-placed">
      <PlaceStrip />
      <div className="lc-paway" role="status">
        <b>{w.title}</b>
        {w.line && <p>{w.line}</p>}
        {!w.working && (
          <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={() => openBotPlaces()}>
            Where bots live
          </button>
        )}
      </div>
    </div>
  );
}

/** Over a bot's chat (or a group's) that lives on the other computer, in place of the message box: where it lives now, and Open there. */
export function LivesBar({ name, lives, open }: { name: string; lives: BotLives; open: { kind: "bot" | "group"; id: string } }) {
  return (
    <div className="lc-compose">
      <p className="lc-bc-lives" role="status">
        <span>{livesLine(name, lives)}</span>
        {lives.state === "gone" && (
          <>
            <span aria-hidden>·</span>
            <button type="button" className="lc-bc-lives-b l-focus" onClick={() => goPlace(lives.on === "mac" ? "" : lives.on, open)}>
              Open there
            </button>
          </>
        )}
      </p>
    </div>
  );
}

/**
  A bot's home line on its page: where it lives (pressed, Where bots live opens), and the ways to move it: Move to each server
  from this Mac, Move to this Mac from a server's window, Add a server when there is none. A bot that lives elsewhere, or is
  moving, offers no move here.
*/
export function HomeLine({ bot, children }: { bot: Bot; /** What the line says before where it lives: its model. */ children?: ReactNode }) {
  const server = useEngine((s) => serverName(s));
  const place = useEngine((s) => s.place);
  const servers = useEngine((s) => s.servers);
  const [moving, setMoving] = useState<{ serverId: string; dir: "to" | "from"; name: string } | null>(null);
  const home = homeWords(bot.lives, server);
  const moves = bot.lives ? [] : place ? [{ serverId: place, dir: "from" as const, name: server ?? "your server", label: "Move to this Mac" }] : servers.map((x) => ({ serverId: x.id, dir: "to" as const, name: x.name, label: `Move to ${x.name}` }));
  return (
    <>
      <p className="lc-bp-where">
        {children}
        {bot.lives?.on === "mac" || (!bot.lives && !server) ? <I.laptop size={12} /> : <I.server size={12} />}
        <button type="button" className="lc-bp-homeb l-focus" title="Where bots live" onClick={() => openBotPlaces()}>
          {home}
        </button>
      </p>
      {!bot.lives && !bot.retired && (
        <p className="lc-bp-moves">
          {moves.map((m) => (
            <button key={m.serverId} type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={() => setMoving(m)}>
              {m.label}
            </button>
          ))}
          {!moves.length && (
            <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" title="Any Linux machine you can reach over SSH, where bots carry on with this Mac closed" onClick={() => openBotPlaces({ add: true })}>
              Add a server
            </button>
          )}
        </p>
      )}
      {moving && <MoveBot bot={bot} serverId={moving.serverId} server={moving.name} dir={moving.dir} onClose={() => setMoving(null)} />}
    </>
  );
}
