/*
  The phone's page: the list of the person's bots, and the chat of one of them (contracts/src/phone.ts). Which chat is open is in the
  address behind `#`, so the phone's own Back goes from it to the list. Where there is no list to show, one page says why (Gate).
*/
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { PhoneBot } from "../../../contracts/src/phone.ts";
import { botIn, chatAddress } from "./address.ts";
import { ChatPage } from "./ChatPage.tsx";
import { listed } from "./chat.ts";
import { P } from "./icons.tsx";
import { PhoneFace } from "./PhoneFace.tsx";
import { phoneName } from "./phone-name.ts";
import type { Phone, View } from "./store.ts";
import { gateWords, rowLine, rowWhen, wayLine } from "./words.ts";

const hearAddress = (f: () => void) => {
  window.addEventListener("popstate", f);
  window.addEventListener("lc-phone:went", f);
  return () => (window.removeEventListener("popstate", f), window.removeEventListener("lc-phone:went", f));
};
const went = () => window.dispatchEvent(new Event("lc-phone:went"));
/** To a chat: Back comes from it to the list. */
const goTo = (bot: string) => (history.pushState({ list: true }, "", chatAddress(bot)), went());
/** Back to the list. A chat the page was opened on has no list behind it, so the list takes its place. */
const goBack = () => ((history.state as { list?: boolean } | null)?.list ? history.back() : (history.replaceState(null, "", location.pathname), went()));

export function App({ phone }: { phone: Phone }) {
  const v = useSyncExternalStore(phone.subscribe, phone.view);
  const id = useSyncExternalStore(hearAddress, () => botIn(location.hash));
  const bot = v.at === "in" && id !== undefined ? v.bots.find((b) => b.id === id && b.now !== "away") : undefined;
  // The chat that was open, so the list puts the eye and the reader's voice back on its row.
  const last = useRef<string>(undefined);
  if (bot) last.current = bot.id;
  useEffect(() => {
    // It moved, or was deleted, or this phone was removed: its chat isn't here any more.
    if (v.at !== "opening" && id !== undefined && !bot) (history.replaceState(null, "", location.pathname), went());
  }, [v.at, id, bot]);
  useEffect(() => {
    phone.look(bot?.id);
  }, [bot?.id, v.at]);
  useEffect(() => {
    document.title = bot?.name ?? "Bots";
  }, [bot?.name]);
  if (v.at !== "in") return <Gate phone={phone} v={v} />;
  if (bot) return <ChatPage key={bot.id} phone={phone} v={v} bot={bot} onBack={goBack} />;
  return <ListPage v={v} back={last.current} />;
}

/* ---------- The list ---------- */

let listAt = 0;

function ListPage({ v, back }: { v: View; back?: string }) {
  const [away, setAway] = useState<PhoneBot | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const bots = listed(v.bots);
  const here = bots.some((b) => b.now !== "away");
  useLayoutEffect(() => {
    const el = box.current!;
    el.scrollTop = listAt;
    if (back) el.querySelector<HTMLElement>(`[data-bot="${CSS.escape(back)}"]`)?.focus({ preventScroll: true });
    return () => void (listAt = el.scrollTop);
  }, []);
  return (
    <main className="ph-page">
      <div className="ph-scroll" ref={box}>
        <h1>Bots</h1>
        {!bots.length && <p className="ph-none">No bots live on {v.computer || "your computer"} yet. They come here by themselves once Always on is switched on for them.</p>}
        <ul className="ph-bots">
          {bots.map((b) => (
            <li key={b.id}>
              <BotRow b={b} onPress={() => (b.now === "away" ? setAway(b) : goTo(b.id))} />
            </li>
          ))}
        </ul>
      </div>
      <p className="ph-foot" role="status">
        {v.way !== "up" ? (
          <>
            <P.alert size={16} />
            {wayLine(v.way, v.computer)}
          </>
        ) : here ? (
          <>
            <P.cloud size={16} />
            Always on. Your Mac can be off.
          </>
        ) : null}
      </p>
      {away && <AwayNote bot={away} onClose={() => setAway(null)} />}
    </main>
  );
}

function BotRow({ b, onPress }: { b: PhoneBot; onPress: () => void }) {
  const line = rowLine(b);
  return (
    <button type="button" className="ph-bot" data-bot={b.id} data-away={b.now === "away" || undefined} data-new={b.unread} aria-haspopup={b.now === "away" ? "dialog" : undefined} onClick={onPress}>
      <PhoneFace face={b.face} who={b.id} size={46} state={b.now === "working" ? "working" : b.now === "needs" ? "needs" : b.now === "paused" || b.now === "away" ? "asleep" : "awake"} />
      <span className="ph-bot-t">
        <span className="ph-bot-h">
          <b>{b.name}</b>
          {b.at !== undefined && b.now !== "away" && <time dateTime={new Date(b.at).toISOString()}>{rowWhen(b.at)}</time>}
        </span>
        <small data-lit={line.lit}>
          {b.unread && <span className="ph-sr">New: </span>}
          {line.text}
        </small>
      </span>
    </button>
  );
}

/** A bot that lives on the Mac can't be written to from here: what makes it so. */
function AwayNote({ bot, onClose }: { bot: PhoneBot; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog ref={ref} className="ph-sheet" aria-labelledby="ph-away-t" onClose={onClose} onClick={(e) => e.target === ref.current && ref.current?.close()}>
      <div>
        <PhoneFace face={bot.face} who={bot.id} size={46} state="asleep" />
        <h2 id="ph-away-t">{bot.name} lives on your Mac</h2>
        <p>Turn on Always on in its settings there. Then it is here too, with the whole chat.</p>
        <button type="button" className="ph-btn" data-main onClick={() => ref.current?.close()}>
          OK
        </button>
      </div>
    </dialog>
  );
}

/* ---------- No list to show ---------- */

function Gate({ phone, v }: { phone: Phone; v: View }) {
  const press = useCallback(() => void phone.pair(phoneName(navigator.userAgent, navigator.maxTouchPoints)), [phone]);
  if (v.at === "pair") {
    const going = v.pairing?.is === "going";
    const over = v.pairing?.is === "no" && v.pairing.over;
    return (
      <main className="ph-page ph-gate">
        <div>
          <h1>{v.computer ? `Your bots on ${v.computer}` : "Your bots"}</h1>
          <p>They open here with every chat as it is on your Mac. This phone can read, write and answer, and nothing more.</p>
          {!over && (
            <button type="button" className="ph-btn" data-main data-big disabled={going} onClick={press}>
              {!going ? "Open my bots on this phone" : v.way === "up" ? "Opening…" : wayLine(v.way, v.computer)}
            </button>
          )}
          {v.pairing?.is === "no" && (
            <p className="ph-wrong" role="alert">
              {/* Whoever saw the picture first can have come in with it, and this is where the person hears of it. */}
              {v.pairing.used ? "This picture was used already. If that wasn’t you, remove that phone on your Mac: open Your phone under Where bots live." : v.pairing.why ?? (v.way === "up" ? "That didn’t work. Press it again." : `${wayLine(v.way, v.computer)}. Press it again in a moment.`)}
            </p>
          )}
          {!over && <p className="ph-small">You can take this phone off again on your Mac.</p>}
        </div>
      </main>
    );
  }
  const words = gateWords(v);
  return (
    <main className="ph-page ph-gate" aria-busy={!words}>
      <div role="status">
        {words && (
          <>
            <h1>{words.title}</h1>
            <p>{words.text}</p>
          </>
        )}
      </div>
    </main>
  );
}
