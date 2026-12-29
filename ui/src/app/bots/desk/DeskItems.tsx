/*
  A bot's computer in its chat (contracts/src/desk.ts): the card that asks the person for what only they can do there, and one quiet line for
  a turn that used it. Open takes control at once, since that is what it asked for, and handing it back is the answer.
*/
import { useState } from "react";
import type { Bot, DeskAskItem, DeskUseItem, Item } from "@contracts";
import { rpc, useEngine } from "../../engine";
import { useFreshPress } from "../../fresh-press";
import { I } from "../../icons";
import { deskUsed } from "./desk-words";
import { openDesk } from "./open-desk";
import "../apps/apps.css";
import "./desk.css";

export function DeskAskCard({ it, bot, away }: { it: Item & DeskAskItem; bot: Bot; /** It lives on another computer, and is answered there. */ away?: boolean }) {
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const browser = useEngine((s) => s.desks.kind === "browser");
  const mine = useEngine((s) => Boolean(s.desks.list.find((d) => d.botId === bot.id)?.control));
  const fresh = useFreshPress(it.id);
  if (it.state !== "asking") return <DeskLine words={it.state === "done" ? `${it.what}: done` : `${it.what}: not now`} />;
  const no = () => {
    setBusy(true);
    void rpc("desk.decline", { botId: bot.id, itemId: it.id }).catch((e: unknown) => (setBusy(false), setFailed(e instanceof Error ? e.message : String(e))));
  };
  return (
    <section {...fresh} className="lc-ccard lc-app-card lc-app-offer" data-asking tabIndex={-1} aria-label={it.what}>
      <div className="lc-app-o">
        <I.monitor size={20} className="lc-pf-ic" />
        <div className="lc-apps-x">
          <h3 dir="auto">{it.what}</h3>
          <small>{it.site ? `On ${it.site}, ${browser ? "in its browser" : "on its computer"}` : browser ? "In its browser" : "On its computer"}</small>
        </div>
        {!away && !mine && (
          <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="lg" disabled={busy} onClick={no}>
            Not now
          </button>
        )}
        {!away && (
          <button type="button" className="lc-btn l-focus" data-kind="accent" data-size="lg" disabled={busy} aria-haspopup="dialog" onClick={() => openDesk(bot.id, { take: true })}>
            Open
          </button>
        )}
      </div>
      {away && <p className="lc-sko-w">{bot.name} lives on another computer now, and is answered there.</p>}
      {failed && (
        <p className="lc-bs-err lc-app-err" role="alert">
          {failed}
        </p>
      )}
    </section>
  );
}

const DeskLine = ({ words, title }: { words: string; title?: string }) => (
  <div className="lc-app-row">
    <p className="lc-app-say" title={title}>
      <I.monitor size={14} />
      <span className="lc-app-did" dir="auto">
        {words}
      </span>
    </p>
  </div>
);
export const DeskUsed = ({ it }: { it: Item & DeskUseItem }) => <DeskLine words={deskUsed(it.sites)} title={it.sites.length > 2 ? it.sites.join(", ") : undefined} />;
