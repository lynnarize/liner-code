/*
  One bot's chat on the phone. It opens at the newest thing said. The feed is a box turned over (its start is its foot), so older ones that
  come in over what is read move nothing, also while the thumb still throws it; what comes at the foot while the person reads higher up is
  put right by hand, since not every phone's browser does.
*/
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { PhoneBot, PhoneItem } from "../../../contracts/src/phone.ts";
import { tintColour } from "../app/bots/faces.ts";
import { AppCard, AskCard, CustomerCard, OtherCard } from "./Cards.tsx";
import { aboutCard, oneQuestion, rowsOf, type Row } from "./chat.ts";
import { Grows } from "./Grows.tsx";
import { P } from "./icons.tsx";
import { Marks } from "./Marks.tsx";
import type { Out } from "./outbox.ts";
import { PhoneFace } from "./PhoneFace.tsx";
import { stopKey, type Phone, type View } from "./store.ts";
import { boxNote, chatLine, lineWhen, outLine } from "./words.ts";

/** Nearer the foot than this is at the foot. */
const FOOT = 60;
/** How long a question has to be there, and how much of it, before what is typed can be about it. */
const SEEN_MS = 700;
const SEEN_PX = 48;
const NO_ITEMS: readonly PhoneItem[] = [];

export function ChatPage({ phone, v, bot, onBack }: { phone: Phone; v: View; bot: PhoneBot; onBack: () => void }) {
  const chat = v.chats[bot.id];
  const items = chat?.items ?? NO_ITEMS;
  const outs = useMemo(() => v.out.filter((o) => o.bot === bot.id), [v.out, bot.id]);
  const rows = useMemo(() => rowsOf(items, outs, bot.now), [items, outs, bot.now]);
  const feed = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const name = useRef<HTMLHeadingElement>(null);
  /** What the eye is on, higher up: the first thing in sight, and how far down it stands. None at the foot, which stays the foot. */
  const eye = useRef<{ el: Element; y: number } | null>(null);
  const [high, setHigh] = useState(false);
  const look = () => {
    const box = feed.current!;
    // Turned over, it counts down from 0 at the foot.
    const up = -box.scrollTop;
    setHigh(up > 400);
    phone.atFoot(up <= FOOT);
    if (up <= FOOT) return void (eye.current = null);
    const from = box.getBoundingClientRect().top;
    const el = [...box.querySelectorAll("[data-row]")].find((x) => x.getBoundingClientRect().bottom > from);
    eye.current = el ? { el, y: el.getBoundingClientRect().top - from } : null;
  };
  useLayoutEffect(() => {
    const box = feed.current!;
    const was = eye.current;
    if (!was?.el.isConnected) return;
    const moved = was.el.getBoundingClientRect().top - box.getBoundingClientRect().top - was.y;
    if (Math.abs(moved) > 0.5) box.scrollTop += moved;
  }, [rows, v.elsewhere, v.presses]);
  useEffect(() => name.current?.focus({ preventScroll: true }), []);

  // Older ones are asked for before the person is at the top.
  const more = chat?.more;
  const first = items[0]?.id;
  const older = v.older[bot.id];
  useEffect(() => {
    if (!more || older || !top.current) return;
    const o = new IntersectionObserver((x) => x.some((e) => e.isIntersecting) && void phone.readOlder(bot.id), { root: feed.current, rootMargin: "900px 0px 0px 0px" });
    o.observe(top.current);
    return () => o.disconnect();
  }, [more, first, older]);

  // The question words in the box would answer, and since when it is there. It counts as seen only while some of it stands in the feed, and not in its first moment: whoever types then didn't mean it.
  const asked = useMemo(() => oneQuestion(items), [items]);
  const since = useRef(0);
  useLayoutEffect(() => void (since.current = Date.now()), [asked]);
  const sight = () => {
    const card = asked === undefined ? undefined : feed.current?.querySelector(`[data-item="${CSS.escape(asked)}"]`)?.getBoundingClientRect();
    const box = feed.current?.getBoundingClientRect();
    return card && box && Date.now() - since.current >= SEEN_MS && Math.min(card.bottom, box.bottom) - Math.max(card.top, box.top) >= SEEN_PX ? asked : undefined;
  };

  const said = useLastSaid(items, bot.name);
  const note = boxNote(bot, v.way, v.computer);
  const foot = () => ((eye.current = null), feed.current?.scrollTo({ top: 0 }));
  return (
    <main className="ph-page" style={{ "--ph-tint": tintColour(bot.face.tint) } as CSSProperties}>
      <header className="ph-head">
        <button type="button" className="ph-ib" aria-label="Back to your bots" onClick={onBack}>
          <P.back size={22} />
        </button>
        <PhoneFace face={bot.face} who={bot.id} size={30} state={bot.now === "working" ? "working" : bot.now === "needs" ? "needs" : bot.now === "paused" ? "asleep" : "awake"} />
        <div className="ph-who">
          <h1 ref={name} tabIndex={-1}>
            {bot.name}
          </h1>
          <p role="status">{chatLine(bot, v.way, v.computer)}</p>
        </div>
      </header>
      <div className="ph-feed" ref={feed} onScroll={look} tabIndex={-1}>
        <div className="ph-rows">
          <div ref={top} className="ph-top">
            {older === "going" && <p className="ph-line">Earlier messages…</p>}
            {older === "failed" && (
              <button type="button" className="ph-link" onClick={() => void phone.readOlder(bot.id)}>
                Show earlier messages
              </button>
            )}
          </div>
          {chat && !rows.length && <p className="ph-line">Nothing said yet. Write to {bot.name} below.</p>}
          {rows.map((r) => (
            <div key={r.key} data-row={r.is === "item" ? r.item.kind : r.is} data-item={r.is === "item" ? r.item.id : undefined} className="ph-row">
              <Drawn r={r} v={v} bot={bot} phone={phone} />
            </div>
          ))}
        </div>
      </div>
      <p className="ph-sr" role="status">
        {said}
      </p>
      <div className="ph-low">
        {high && (
          <button type="button" className="ph-ib ph-down" aria-label="To the newest message" onClick={foot}>
            <P.down size={18} />
          </button>
        )}
        {note && (
          <div className="ph-note" role="status">
            <b>{note.title}</b>
            <p>{note.text}</p>
          </div>
        )}
        <Box phone={phone} v={v} bot={bot} asked={asked} sight={sight} onSend={foot} />
      </div>
    </main>
  );
}

/** What a screen reader hears as the bot has said something, once it is whole: not each word as it comes, nor what was there before. */
function useLastSaid(items: readonly PhoneItem[], name: string): string {
  const last = items.findLast((i) => i.kind === "bot" && !i.writing);
  const first = useRef<string | null>(null);
  if (first.current === null && items.length) first.current = last?.id ?? "";
  return last?.kind === "bot" && last.id !== first.current && first.current !== null ? `${name}: ${last.text.slice(0, 300)}` : "";
}

/* ---------- One thing of the chat ---------- */

function Drawn({ r, v, bot, phone }: { r: Row; v: View; bot: PhoneBot; phone: Phone }) {
  if (r.is === "when") return <p className="ph-line">{lineWhen(r.at)}</p>;
  if (r.is === "works") return <Works bot={bot} />;
  if (r.is === "out") return <Sent o={r.out} v={v} phone={phone} />;
  const it = r.item;
  const card = { bot, press: v.presses[it.id], elsewhere: Boolean(v.elsewhere[it.id]), computer: v.computer, onPress: (d: Parameters<Phone["press"]>[1]) => void phone.press(it.id, d) };
  switch (it.kind) {
    case "me":
      return (
        <div className="ph-me">
          <p dir="auto">
            <Who name="You" />
            {it.text}
          </p>
          {it.files?.map((f, i) => (
            <span key={i} className="ph-file">
              <P.file size={14} />
              {f}
            </span>
          ))}
        </div>
      );
    case "bot":
      return (
        <div className="ph-say" dir="auto">
          <Who name={bot.name} />
          <Marks text={it.text} />
        </div>
      );
    case "line":
      return (
        <p className="ph-line" data-warn={it.warn}>
          {it.text}
        </p>
      );
    case "ask":
      return <AskCard it={it} {...card} />;
    case "customer":
      return <CustomerCard it={it} {...card} />;
    case "app":
      return <AppCard it={it} {...card} />;
    case "other":
      return <OtherCard it={it} bot={bot} />;
    default:
      // A kind a newer computer has: it is answered where it is known.
      return null;
  }
}

/** Who says a bubble, for a screen reader: the side it stands on and its colour say it to the eye. */
const Who = ({ name }: { name: string }) => <span className="ph-sr">{name}: </span>;

/** A message on its way, or one that didn't go, with its two ways on. */
function Sent({ o, v, phone }: { o: Out; v: View; phone: Phone }) {
  const line = outLine(o, v.way, v.computer);
  return (
    <div className="ph-me" data-out={o.is}>
      <p dir="auto">
        <Who name="You" />
        {o.text}
      </p>
      {line && (
        <span className="ph-state" data-wrong={line.wrong} data-late={line.late} role={line.wrong ? "alert" : undefined}>
          {line.text}
          {o.is === "no" && (
            <button type="button" className="ph-link" onClick={() => phone.sendAgain(o.id)}>
              Send again
            </button>
          )}
          {(o.is === "no" || (o.is === "waits" && !line.late)) && (
            <button type="button" className="ph-link" onClick={() => phone.takeOut(o.id)}>
              Take it out
            </button>
          )}
        </span>
      )}
    </div>
  );
}

/** How long after its last words the row waits: most turns end within that, and a face that came and went would only blink. */
const AFTER_MS = 900;
function Works({ bot }: { bot: PhoneBot }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShown(true), AFTER_MS);
    return () => clearTimeout(t);
  }, []);
  return shown ? (
    <div className="ph-works">
      <PhoneFace face={bot.face} who={bot.id} size={26} state="thinking" />
      Thinking
    </div>
  ) : null;
}

/* ---------- The message box ---------- */

function Box({ phone, v, bot, asked, sight, onSend }: { phone: Phone; v: View; bot: PhoneBot; /** The question that is open now, and the one that stands on the screen now. */ asked: string | undefined; sight: () => string | undefined; onSend: () => void }) {
  const [text, setText] = useState(() => phone.draft(bot.id));
  /** What is typed is about the question that was on the screen with its first letter, or about none: one that comes while the person writes is not answered by what they had begun. */
  const about = useRef(phone.draftCard(bot.id));
  const type = (s: string) => {
    about.current = aboutCard(text, s, about.current, sight());
    setText(s);
    phone.keepDraft(bot.id, s, about.current);
  };
  const paused = bot.now === "paused";
  const can = Boolean(text.trim()) && !paused;
  const stops = !text.trim() && bot.now === "working" && v.way === "up";
  const send = () => {
    if (!can) return;
    // Over by now, it is answered no more: then these are words to the bot.
    phone.send(bot.id, text.trim(), about.current === asked ? asked : undefined);
    type("");
    onSend();
  };
  const label = `Message ${bot.name}`;
  return (
    <form
      className="ph-box"
      onSubmit={(e) => {
        e.preventDefault();
        if (stops) phone.stop(bot.id, bot.turn);
        else send();
      }}
    >
      <Grows
        label={label}
        placeholder={label}
        value={text}
        max={6}
        most={20_000}
        onChange={type}
        onKeyDown={(e) => {
          // With a keyboard Enter sends; on glass it is a new line, as in the phone's other apps.
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia("(pointer: fine)").matches) (e.preventDefault(), send());
        }}
      />
      {/* The keys stay up: the press doesn't take the caret out of the box. */}
      <button type="submit" className="ph-send" aria-label={stops ? `Stop ${bot.name}` : "Send"} data-can={can || undefined} disabled={stops ? Boolean(v.presses[stopKey(bot.id)]) : !can} onMouseDown={(e) => e.preventDefault()}>
        {stops ? <P.stop size={16} /> : <P.send size={20} />}
      </button>
    </form>
  );
}
