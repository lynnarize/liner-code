/*
  In a bot's chat on this Mac, while a server says it runs that bot too (contracts BotTwice): what is so, and the press that settles it.
  A copy with a higher ownership number than this Mac's is the person's to pick from, as either may be the old one; an old one is held
  by itself once its server can (engine/src/servers.ts oneOwner), so there is only where to look. A card like a move's (MoveCard.tsx).
*/
import { useRef, useState } from "react";
import type { Bot } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { readServers, rpcMac, useEngine } from "../engine";
import { BotFace } from "./Face";
import { FoldsAway } from "./leaving";
import { openBotPlaces } from "./places-nav";
import { twiceCard } from "./server-words";
import "./server-page.css";

export function TwiceCard({ bot }: { bot: Bot }) {
  const servers = useEngine((s) => s.servers);
  const place = useEngine((s) => s.place);
  const [busy, setBusy] = useState(false);
  const card = useRef<HTMLElement>(null);
  // In a server's page the bot is that server's own: the window's says it.
  const t = place ? undefined : twiceCard(bot.id, bot.name, servers);
  if (!t) return null;
  const use = (which: "there" | "here") => () => {
    setBusy(true);
    void rpcMac("servers.settle", { id: t.server.id, botId: bot.id, use: which })
      .then(() => readServers(), (e: unknown) => void toast.error(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  };
  return (
    <section ref={card} className="lc-mvc" aria-label={t.title}>
      <header>
        <BotFace face={bot.face} who={bot.id} size={20} />
        <b>{t.title}</b>
      </header>
      <p className="lc-mv-l">{t.line}</p>
      <footer>
        <span />
        {t.kind === "newer" ? (
          <>
            <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={use("here")}>
              Keep this Mac's
            </button>
            <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" disabled={busy} onClick={use("there")}>
              Use {t.server.name}'s
            </button>
          </>
        ) : (
          <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" onClick={() => openBotPlaces()}>
            Where bots live
          </button>
        )}
      </footer>
      <FoldsAway of={card} />
    </section>
  );
}
