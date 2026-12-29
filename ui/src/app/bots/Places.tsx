/*
  Where a bot lives, in its chat and its profile (contracts/src/servers.ts). The parts here:
  - LivesBar: in place of the message box of a bot (or group) that lives on the other computer, or is on its way: where it lives
    now, and Open there. Its chat here is read only.
  - ComputerCard: the Computer card of a bot's profile and settings, which is the one switch Always on (always-words.ts), and the bot's
    own computer (desk/DeskRow.tsx).
  Where bots live is BotPlaces.tsx; the pop-up over the switch is KeepOn.tsx, the Move pop-up MoveBot.tsx, a move as it goes Moving.tsx,
  and one that stopped MoveCard.tsx.
*/
import { useContext, useEffect, useState } from "react";
import type { Bot, BotLives } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { goPlace, readServers, rpcMac, takeAlwaysOn, useEngine } from "../engine";
import { I } from "../icons";
import * as os from "../os";
import { useBox } from "../settings/InstaboxParts";
import { NamedSwitch, Pop, Row, Sep } from "../ui";
import { asThere, byHand, switchNow, type SwitchNow } from "./always-words";
import { copyHere } from "./backup-words";
import { DeskRow } from "./desk/DeskRow";
import { KeepOn } from "./KeepOn";
import { Opening } from "./Opening";
import { livesLine, serverName, signInHow } from "./server-words";
import { openBotPlaces } from "./places-nav";
import { askMove } from "./MoveBot";
import { openSignIn, signInWaits, useServerSaid } from "./ServerTools";
import { tell } from "./tell";
import "./bots.css";
import "./always.css";

const fail = (e: unknown) => void toast.error(e instanceof Error ? e.message : String(e));

/** Over a bot's chat (or a group's) that lives on the other computer, in place of the message box: where it lives now, and Open there. */
export function LivesBar({ name, lives, open }: { name: string; lives: BotLives; open: { kind: "bot" | "group"; id: string } }) {
  // Its server is in the list no more: nobody runs it, and the copy here can.
  const listed = useEngine((s) => lives.on === "mac" || Boolean(s.place) || s.servers.some((x) => x.id === lives.on));
  // Which copy Wake it here would wake: the newest backup, or the one from before it moved.
  const at = useEngine((s) => (listed ? undefined : s.backups?.find((b) => b.botId === open.id)?.at));
  const line = livesLine(name, lives, listed);
  return (
    <div className="lc-compose">
      <p className="lc-bc-lives" data-moving={lives.state !== "gone" || undefined} data-two={!listed || undefined} role="status">
        <span>{listed || open.kind === "group" || lives.state !== "gone" ? line : `${line}. ${copyHere({ at, moved: lives.at }, os.Here, Date.now())}.`}</span>
        {lives.state === "gone" && open.kind === "bot" && (
          <>
            {listed && <span aria-hidden>·</span>}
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
  Always on, in a bot's profile and its settings: one row with the switch, and under its name the one line that says how it stands, with
  its one way out where it waits for a sign-in. Turned on, it asks first (KeepOn.tsx); turned off, the bot comes back to this Mac and stays.
  The other ways to move it, by hand, and Where bots live are behind the row's ···. In a server's page switching it off is asked of the
  window, as a move is (server-page.ts).
*/
export function ComputerCard({ bot }: { bot: Bot }) {
  // In the chat that stands in for a server's page it says what that page will (Opening.tsx).
  const opening = useContext(Opening);
  const place = useEngine((s) => s.place);
  const server = useEngine((s) => serverName(s)) ?? opening?.name;
  const servers = useEngine((s) => s.servers);
  const always = useEngine((s) => s.alwaysOn);
  const box = useBox(place || opening?.id || (bot.lives && bot.lives.on !== "mac" ? bot.lives.on : undefined));
  const [asking, setAsking] = useState(false);
  const link = useEngine((s) => s.serverLinks[place || opening?.id || (bot.lives?.on ?? "")]);
  const there = Boolean(bot.lives || place);
  // Pressed just now: it shows so at once, though the engine first finds a quiet moment, and a server's page hears of that a moment later.
  const [want, setWant] = useState<boolean>();
  const how = { at: server, naps: Boolean(box && !box.staysOn), away: link?.state === "offline" && !link.resting, here: os.here };
  const as = opening ? asThere(bot) : bot;
  const was = switchNow(as, always, how);
  useEffect(() => {
    if (want === undefined) return;
    if (was.on === want) return setWant(undefined);
    const t = window.setTimeout(() => setWant(undefined), WANT_MS);
    return () => clearTimeout(t);
  }, [want, was.on]);
  const now: SwitchNow = want === undefined || want === was.on ? was : want ? switchNow(as, always && { ...always, bots: always.bots.map((b) => (b.id === bot.id ? { id: b.id, is: "on" as const } : b)) }, how) : there ? { on: false, line: `Moving to ${os.here}…`, undo: true } : { on: false, line: was.moving ? `Moving to ${os.here}…` : `It stops when ${os.here} is off.` };
  const flip = () => {
    // Off by mistake while it is there still: the same switch takes it back, with nothing to ask.
    if (!now.on && !now.undo) return setAsking(true);
    const on = !now.on;
    setWant(on);
    if (place) return tell({ liner: on ? "on" : "off", bot: bot.id });
    void (on ? rpcMac("alwaysOn.on", { botId: bot.id }) : rpcMac("alwaysOn.off", { botId: bot.id })).then((r) => (takeAlwaysOn(r), readServers()), (e: unknown) => (setWant(undefined), fail(e)));
  };
  const moves = bot.lives || opening ? [] : place ? [{ id: place, label: `Move to ${os.here}`, go: () => tell({ liner: "move", bot: bot.id }) }] : byHand(servers, always, bot.id).map((x) => ({ id: x.id, label: `Move to ${x.name}`, go: () => askMove({ bot, serverId: x.id, dir: "to" }) }));
  const sign = now.on ? was.sign : undefined;
  const home = always?.home;
  return (
    <div className="lc-pf-card">
      <div className="lc-pf-row lc-pf-on" data-two="">
        <I.cloud size={16} className="lc-pf-ic" />
        <span className="lc-pf-tw">
          <span className="lc-pf-t">Always on</span>
          <span className="lc-pf-s" data-short={now.short} role="status" title={now.short && now.line}>
            {now.line}
            {sign && home && (
              <>
                {" "}
                <SignOver serverId={home.serverId} tool={sign} />
              </>
            )}
          </span>
        </span>
        <NamedSwitch size="sm" name={`Always on, for ${bot.name}`} checked={now.on} disabled={Boolean(bot.retired) || (!now.on && !now.undo && there)} onCheckedChange={flip} />
        {!bot.retired && (
          <Pop label={`Where ${bot.name} lives`} menu align="end" triggerClass="lc-ib" triggerAttrs={{ title: "More" }} trigger={<I.more size={16} />}>
            {(close) => (
              <>
                {moves.map((m) => (
                  <Row key={m.id} title={m.label} icon={place ? <I.laptop size={16} /> : <I.server size={16} />} onPick={() => (close(), m.go())} />
                ))}
                {moves.length > 0 && <Sep />}
                <Row title="Where bots live" icon={<I.server size={16} />} onPick={() => (close(), openBotPlaces())} />
              </>
            )}
          </Pop>
        )}
      </div>
      <DeskRow bot={bot} />
      {asking && <KeepOn bot={bot} onClose={() => setAsking(false)} />}
    </div>
  );
}
/** How long a switch that was pressed is shown so before the engine's own word is taken for it: it may still wait there for a quiet moment. */
const WANT_MS = 10_000;

/** Sign in, after the line that says a bot waits for one. */
function SignOver({ serverId, tool }: { serverId: string; tool: { id: "claude" | "codex"; label: string } }) {
  const server = useEngine((s) => s.servers.find((x) => x.id === serverId));
  const box = useBox(serverId);
  const { said, watch } = useServerSaid(serverId);
  const t = said?.facts?.tools.find((x) => x.id === tool.id);
  if (!server) return null;
  const out = t && !t.installed ? "install" : "sign-in";
  return (
    <button type="button" className="lc-on-sign l-focus" title={signInHow(tool.id)} onClick={() => void openSignIn(server.target, tool.id, out, box?.id).then((ok) => ok && watch(tool.id))}>
      {signInWaits(serverId, tool.id) ? "Open it again" : out === "install" ? "Install" : "Sign in"}
    </button>
  );
}
