/*
  The one quiet card about Always on, once: that your bots went to the computer that keeps them on, with the way back, or, for a computer that
  was there before they could, whether they may (always-words.ts cardOf: never both). It stands at the foot of the Bots list, or in Home's
  corner in place of the other notices there while that list isn't up, and never over a chat. Put away it is gone for good: the switch in a
  bot's settings and Where bots live still say how it stands.
*/
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { toast } from "@liner/components/toast/toast";
import { readServers, rpcMac, takeAlwaysOn, useEngine } from "../engine";
import { keptRead, keptWrite } from "../kept.ts";
import * as os from "../os";
import { computerOfServer } from "../settings/environments.ts";
import { cardOf, cardWords, keepsThere, type AlwaysCard as Card } from "./always-words";
import { BotFace } from "./Face";
import { keepThere } from "./keep-there";
import "./always.css";

const fail = (e: unknown) => void toast.error(e instanceof Error ? e.message : String(e));
const AWAY_KEY = "lc:always-away";
const words = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
const FACES = 6;

/** What both places read: the cards put away in this window, and whether the Bots list shows the card, so Home doesn't as well. */
const heard = new Set<() => void>();
const tell = () => heard.forEach((f) => f());
const listen = (f: () => void) => (heard.add(f), () => void heard.delete(f));
let away: string[] | undefined;
const awayNow = () => (away ??= keptRead(localStorage, AWAY_KEY, [], words));
const putAway = (key: string) => {
  away = [...awayNow().filter((k) => k !== key), key].slice(-20);
  keptWrite(localStorage, AWAY_KEY, away);
  tell();
};
let lists = 0;

export function AlwaysCard({ at, shown = true, instead }: { at: "list" | "home"; /** The list it stands in is on screen. */ shown?: boolean; /** What stands there while there is no such card. */ instead?: ReactNode }) {
  const always = useEngine((s) => s.alwaysOn);
  const bots = useEngine((s) => s.bots);
  const servers = useEngine((s) => s.servers);
  const put = useSyncExternalStore(listen, awayNow);
  const listUp = useSyncExternalStore(listen, () => lists > 0);
  useEffect(() => {
    if (at !== "list" || !shown) return;
    lists++;
    tell();
    return () => (lists--, tell());
  }, [at, shown]);
  const card = cardOf(always, bots, put, servers);
  if (!card || (at === "home" && listUp)) return instead ?? null;
  return <Shown key={card.key} card={card} />;
}

function Shown({ card }: { card: Card }) {
  const [busy, setBusy] = useState(false);
  const kept = useEngine((s) => {
    const at = s.servers.find((x) => x.id === card.serverId);
    return keepsThere(at, at && computerOfServer(at, s.computers, s.instabox?.boxes));
  });
  const naps = useEngine((s) => s.alwaysOn?.home?.serverId === card.serverId && s.alwaysOn.home.staysOn === false);
  const w = cardWords(card, { here: os.here, naps, kept });
  const act = (work: () => Promise<unknown>) => () => {
    setBusy(true);
    void work().then(() => putAway(card.key), fail).finally(() => setBusy(false));
  };
  // Those the card names stay here from then on, till they are switched on again. What the others do by themselves is as it was.
  const back = async () => {
    for (const b of card.bots) takeAlwaysOn(await rpcMac("alwaysOn.off", { botId: b.id }));
    await rpcMac("alwaysOn.seen", {});
    readServers();
  };
  return (
    <section className="lc-alw" aria-label={w.title}>
      <span className="lc-alw-f" aria-hidden>
        {card.bots.slice(0, FACES).map((b) => (
          <BotFace key={b.id} face={b.face} who={b.id} size={22} />
        ))}
      </span>
      <b>{w.title}</b>
      <p>{w.line}</p>
      <div className="lc-alw-a">
        {card.kind === "went" ? (
          <>
            <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" disabled={busy} onClick={act(() => rpcMac("alwaysOn.seen", {}))}>
              Good
            </button>
            <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" disabled={busy} onClick={act(back)}>
              {card.bots.length === 1 ? "Bring it back" : "Bring them back"}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" disabled={busy} onClick={act(() => keepThere(card.serverId))}>
              Keep on
            </button>
            <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" disabled={busy} onClick={() => putAway(card.key)}>
              Not now
            </button>
          </>
        )}
      </div>
    </section>
  );
}
