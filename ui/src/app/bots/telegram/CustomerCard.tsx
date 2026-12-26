/*
  A customer who waits for an answer, on a card in the bot's chat (item "customerask", contracts/src/telegram.ts): who wrote and
  when, what they wrote, the reply the bot has for them, what it rests on or why it came to you, and what in it isn't in the bot's
  knowledge. Send sends the words that show, and no others: the press names the `v` they were drawn from, and the engine refuses it when
  something newer came. With no reply the card is a field to write one in. Settled, it is one quiet line that opens the chat.
  What the engine has is what the card says: it says Sent only once Telegram took the message.
  What you type is kept by customer (customer-words.ts typedStore), so it survives leaving the chat, and comes along to the new card
  when they write again. Newer words never take the place of yours: a line says there are some.
  A waiting card has the plain ring (the owner, 2026-12-23), and nothing here is a message of the chat's: it takes no reaction, no
  reply, and no words of it reach the bot.
*/
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ASK_SAID_MAX, type Item } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { loadItems, rpc, useEngine, useItemsWhere } from "../../engine";
import { useFreshPress } from "../../fresh-press";
import { I } from "../../icons";
import { useEvery } from "../../mirror";
import { NamedSwitch, copyText, saidCopied, Unfold } from "../../ui";
import { FoldsAway, useGrow } from "../leaving";
import { Circle, Name } from "./CustomerParts";
import { aboutLine, askWords, canAgain, canUndo, cardNow, fromWords, headWords, holdsWords, leaveWords, marks, mediaLine, oddWords, olderWords, pressOf, seen, settledWords, shortName, typedFor, typedStore, unsentWords, unsureWords, untilWords, whyWords, wordsNow, wordsOver, type Ask, type Typed } from "./customer-words.ts";

const isAsk = (it: Item) => it.kind === "customerask";
const typedWords = typedStore(() => localStorage);
/** For the chat of a bot that has no Telegram and no customer left (BotChat.tsx). */
export const forgetTyped = (botId: string) => typedWords.forget(botId);
/**
  The card a customer's words are being typed on, by customer: that item's id. When they write again their new ask is drawn right there, in
  the field you are in, and its own place at the chat's end stays empty until it is settled: what you type never moves. It lasts as
  long as the card is on screen.
*/
const typedOn = new Map<string, string>();
/** The asks whose reply is being written anew, by ask and `v`, until when: the card you come back to says so as well. */
const writing = new Map<string, number>();
const WRITES_MS = 180_000;
/** After a press the engine took, how long the card waits to be told what came of it before it asks. */
const TOLD_MS = 5000;

const words = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The next thing to do after a card settled: the next customer who waits, else the message box. Only when the keyboard was on this one. `line`: what the card became, none when its line is at the chat's end. */
function onFrom(line: HTMLElement | null) {
  const chat = line?.closest(".lc-onebot") ?? document.querySelector(".lc-onebot");
  const next = [...(chat?.querySelectorAll<HTMLElement>(".lc-cu[data-asking]") ?? [])].filter((x) => !x.closest("[inert]"));
  const after = (line && next.find((x) => line.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING)) ?? next[0];
  (after ?? chat?.querySelector<HTMLElement>(".lc-composer textarea.lc-field"))?.focus({ preventScroll: document.documentElement.hasAttribute("data-pointer") });
}

export function CustomerCard({ it: item, botId, threadId, onOpen }: { it: Ask; botId: string; threadId: string; /** Opens this customer's chat beside this one; none once Telegram was taken out, when there is no Customers tab to show it on. */ onOpen?: (customer: string) => void }) {
  const key = `${botId}:${item.customer}`;
  const all = useItemsWhere(threadId, isAsk) as Ask[];
  const asks = useMemo(() => all.filter((x) => x.customer === item.customer), [all, item.customer]);
  const newest = asks.at(-1) ?? item;
  // The newest ask, on the card it is typed on: this one's, or an older one's that it took the place of.
  const host = typedOn.get(key);
  const stands = newest.state === "replaced" || !settledWords(newest);
  const here = host === item.id && item.state === "replaced" && stands;
  const elsewhere = host !== undefined && host !== item.id && newest.id === item.id && stands && asks.some((x) => x.id === host);
  const it = here ? newest : item;
  const newer = asks.findIndex((x) => x.ask === it.ask) < asks.length - 1;
  const [, redraw] = useState(0);
  const was = typedWords.get(key);
  const typed = was && !wordsOver(asks, it, was) ? typedFor(it, was) : undefined;
  const put = (p: Partial<Typed>) => {
    typedWords.set(key, { ask: it.ask, v: it.v, ...marks(it), text: wordsNow(it, typed), open: Boolean(typed?.open), keep: typed?.keep, older: typed?.older, ...p });
    redraw((n) => n + 1);
  };
  const settled = settledWords(it);
  // They wrote again while you were writing: the card stays until the new one is there to take your words.
  const held = it.state === "replaced" && !newer && (host === item.id || holdsWords(it, typed));
  const line = held ? undefined : settled;
  // Words that came along to this ask are kept as this one's, so they go when it is answered.
  const came = !settled && typed && typed !== was ? `${it.ask}:${it.v}` : "";
  useEffect(() => {
    if (came && typed) typedWords.set(key, typed);
  }, [came]);
  const leave = () => void (typedOn.get(key) === item.id && typedOn.delete(key));
  useEffect(() => leave, []);
  // Settled: what they write next has a card of its own at the chat's end.
  useEffect(() => {
    if (!stands) leave();
  }, [stands]);
  // Answered with these words, they did their work. Settled another way they stay, for its line to offer.
  const unsent = unsentWords(it, was);
  const over = (it.state === "sent" || it.state === "answered" || it.state === "mine") && !unsent;
  useEffect(() => {
    if (over) typedWords.drop(key, it.ask);
  }, [over]);

  const [asked] = useState(!settled);
  const card = useRef<HTMLElement>(null);
  const row = useRef<HTMLParagraphElement>(null);
  const mine = useRef(false);
  const gone = Boolean(line);
  useLayoutEffect(() => {
    if (!gone || !mine.current) return;
    mine.current = false;
    if (!document.activeElement || document.activeElement === document.body) onFrom(row.current);
  }, [gone]);
  if (elsewhere) return null;
  return (
    <>
      {/* There from the start, so what comes of a press is heard. */}
      {asked && (
        <p className="l-sr-only" role="status">
          {line ? (it.state === "replaced" && newer ? "" : line.text) : it.state === "sending" ? "Sending" : ""}
        </p>
      )}
      {!line ? (
        <Asking it={it} card={card} typed={typed} held={held} put={put} onType={(on) => (on ? void typedOn.set(key, item.id) : leave())} threadId={threadId} botId={botId} onOpen={onOpen} onPress={(on) => (mine.current = on)} />
      ) : it.state === "replaced" && newer ? null : (
        <p ref={row} className="lc-sko-done lc-cu-line" data-came={asked || undefined}>
          {line.sign === "check" ? <I.check size={14} /> : line.sign === "clock" ? <I.clock size={14} /> : <I.reply size={14} />}
          <span>
            {line.text}
            {it.state === "sent" && it.trouble ? `. ${it.trouble}` : ""}
          </span>
          {canUndo(it, newer) && <Undo it={it} botId={botId} />}
          {it.state === "late" && wordsNow(it, typed).trim() ? (
            <button type="button" className="lc-bs-ul lc-cu-ul l-focus" onClick={() => void copyText(wordsNow(it, typed)).then((ok) => ok && saidCopied())}>
              Copy the reply
            </button>
          ) : unsent && it.state !== "replaced" ? (
            <button type="button" className="lc-bs-ul lc-cu-ul l-focus" onClick={() => void copyText(unsent).then((ok) => ok && saidCopied())}>
              Copy what you wrote
            </button>
          ) : null}
          {onOpen && (
            <button type="button" className="lc-bs-ul lc-cu-ul l-focus" aria-label={`Open the chat with ${shortName(it.name)}`} onClick={() => onOpen(it.customer)}>
              Open the chat
            </button>
          )}
        </p>
      )}
    </>
  );
}

/** Brings an ask back that was put away: at the bot itself they would get no answer at all. */
function Undo({ it, botId }: { it: Ask; botId: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className="lc-bs-ul lc-cu-ul l-focus" aria-label={`Undo: ${shortName(it.name)} waits for you again`} disabled={busy} onClick={() => (setBusy(true), void rpc("telegram.answer", { botId, ask: it.ask, v: it.v, do: "undo" }).catch((e: unknown) => void toast.error(words(e))).finally(() => setBusy(false)))}>
      Undo
    </button>
  );
}

function Asking({ it, card, typed, held, put, onType, threadId, botId, onOpen, onPress }: { it: Ask; card: RefObject<HTMLElement | null>; typed: Typed | undefined; held: boolean; put: (p: Partial<Typed>) => void; /** The caret is in the field, or words of yours are; or neither. */ onType: (on: boolean) => void; threadId: string; botId: string; onOpen?: (customer: string) => void; /** A press of theirs is on its way, or came back. */ onPress: (on: boolean) => void }) {
  const now = useEvery(20_000);
  const who = shortName(it.name);
  const field = useRef<HTMLTextAreaElement>(null);
  const send = useRef<HTMLButtonElement>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const [pressed, setPressed] = useState<"send" | "mine" | "again" | null>(null);
  const [failed, setFailed] = useState("");
  const mark = `${it.ask}:${it.v}`;
  // A press aimed at the words that stood here a moment before is let go by.
  const fresh = useFreshPress(`${mark}:${it.state}`);
  const [, redraw] = useState(0);
  const writes = (writing.get(mark) ?? 0) > now;
  // What the engine says now is what counts, not what was pressed before it.
  const stands = `${mark}:${it.state}:${it.trouble ?? ""}`;
  const seenAs = useRef(stands);
  const told = useRef(0);
  useLayoutEffect(() => {
    if (seenAs.current === stands) return;
    seenAs.current = stands;
    window.clearTimeout(told.current);
    setPressed(null);
    setFailed("");
  }, [stands]);
  useEffect(() => () => window.clearTimeout(told.current), []);

  const { text, going, unsure, long, busy, field: open, sends, keep } = cardNow(it, typed, { pressed, writes, held });
  // Whether the press on its way was the keyboard's, which then comes back to this card if it doesn't end it.
  const keys = useRef(false);
  const press = (what: "send" | "mine" | "again", e: { detail: number }) => {
    if (busy) return;
    keys.current = e.detail === 0;
    onPress(what !== "again");
    setPressed(what);
    const was = stands;
    setFailed("");
    void rpc("telegram.answer", pressOf(botId, it, typed, what)).then(
      () => {
        if (what === "again") return writing.set(mark, Date.now() + WRITES_MS), setPressed(null), redraw((n) => n + 1);
        // It was taken, and the card is told how it ended, often before this answer is in. Not told, it asks, and stays shut until it knows: a second press could send twice.
        if (seenAs.current !== was) return;
        told.current = window.setTimeout(() => void loadItems(threadId, true).then(() => setPressed(null), () => setPressed(null)), TOLD_MS);
      },
      (e: unknown) => (setPressed(null), setFailed(words(e))),
    );
  };
  useGrow(() => card.current, `${open}:${unsure}`);

  // Edit puts the caret at the end of the words, and putting them away gives the keyboard back to Edit: in the same moment, so no letter is lost.
  const to = useRef<"field" | "edit" | null>(null);
  const startEdit = () => {
    to.current = "field";
    put({ open: true, text: typed?.text || it.draft || "" });
  };
  const stopEdit = () => ((to.current = "edit"), put({ open: false, older: undefined }));
  useLayoutEffect(() => {
    const el = field.current;
    if (to.current === "field" && el) (el.focus(), el.setSelectionRange(el.value.length, el.value.length));
    else if (to.current === "edit") edit.current?.focus();
    to.current = null;
  }, [open]);

  // What the bot's reply rests on: not said of words of yours that were begun before it.
  const from = typed?.open && typed.older ? undefined : fromWords(it.from);
  const why = whyWords(it);
  const odd = unsure ? undefined : oddWords(it, text);
  const older = held ? `${who} wrote again. Your words move to the new card as soon as it is here.` : typed?.open ? olderWords(it, typed.older) : undefined;
  const trouble = failed || (pressed ? "" : it.trouble);
  // It didn't go, or nobody knows: the button that was pressed went while it was on its way, so the keyboard comes back, to your words or to the card.
  useEffect(() => {
    if (!trouble && !unsure) return;
    onPress(false);
    if (!keys.current || (document.activeElement && document.activeElement !== document.body)) return;
    keys.current = false;
    const el = field.current;
    if (el) (el.focus({ preventScroll: true }), el.setSelectionRange(el.value.length, el.value.length));
    else card.current?.focus({ preventScroll: true });
  }, [trouble, unsure]);
  const tg = useEngine((s) => s.bots.find((b) => b.id === botId)?.telegram);
  const leave = leaveWords(it);
  const until = untilWords(it, now);
  return (
    <section ref={card} {...fresh} className="lc-ccard lc-sko lc-cu" data-asking data-customer={it.customer} tabIndex={-1} aria-label={`${who} waits for you. ${unsure ? "Your reply may not have arrived" : it.tookBack ? "They took back what they wrote" : it.draft === undefined ? "Needs your answer" : "Reply ready"}`}>
      <div className="lc-sko-h lc-cu-h">
        <h3>
          <button type="button" className="lc-cu-who l-focus" title="Open the chat" aria-label={`${who}. Open the chat`} disabled={!onOpen} onClick={() => onOpen?.(it.customer)}>
            <Circle id={it.customer} name={it.name} />
            <Name name={it.name} short />
          </button>
        </h3>
        <span className="lc-sko-n lc-cu-when">{headWords(it, now)}</span>
      </div>
      <Said it={it} media={mediaLine(it, tg)} />
      {it.draft !== undefined && !it.tookBack && <span className="lc-cu-lab">Your reply</span>}
      {open ? (
        <textarea
          ref={field}
          className="lc-bs-in lc-bs-area l-focus lc-cu-area"
          dir="auto"
          rows={it.draft === undefined ? 2 : 3}
          aria-label={it.draft === undefined ? `What to tell ${who}` : `Your reply to ${who}`}
          placeholder={it.draft === undefined ? askWords(it) : undefined}
          value={text}
          readOnly={going}
          onChange={(e) => put({ text: e.target.value, open: true })}
          onFocus={() => onType(true)}
          onBlur={(e) => onType(Boolean(e.currentTarget.value.trim()))}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            // By the button, so it goes by the same rules as a press on it.
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) (e.preventDefault(), send.current?.click());
            else if (e.key === "Escape" && it.draft !== undefined && text === it.draft) (e.preventDefault(), e.stopPropagation(), stopEdit());
          }}
        />
      ) : it.tookBack ? null : (
        <div className="lc-cu-draft" role="group" aria-label={`Your reply to ${who}`} dir="auto">
          {text}
        </div>
      )}
      {older && (
        <p className="lc-cu-src" role="status">
          <I.reply size={14} />
          <span>{older}</span>
        </p>
      )}
      {long && (
        <p className="lc-cu-src" data-tone="warn" role="status">
          <I.alert size={14} />
          <span>{long}</span>
        </p>
      )}
      {odd && (
        <p className="lc-cu-src" data-tone="warn">
          <I.alert size={14} />
          <span>{odd}</span>
        </p>
      )}
      {why && !unsure && (
        <p className="lc-cu-src">
          <I.hand size={14} />
          <span>{why}</span>
        </p>
      )}
      {from && !unsure && (
        <p className="lc-cu-src">
          <I.file size={14} />
          <span>{from}</span>
        </p>
      )}
      {unsure && (
        <p className="lc-cu-src" data-tone="warn">
          <I.alert size={14} />
          <span>{unsureWords(it)}</span>
        </p>
      )}
      {until && !going && (
        <p className="lc-cu-src">
          <I.clock size={14} />
          <span>{until}</span>
        </p>
      )}
      {trouble && (
        <p className="lc-bs-err lc-cu-err" role="alert">
          {trouble}
        </p>
      )}
      <div className="lc-sko-a lc-cu-acts">
        {unsure ? (
          <>
            <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={(e) => press("send", e)}>
              {going ? "Sending…" : "Send again"}
            </button>
            {!going && (
              <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={(e) => press("mine", e)}>
                Don’t send again
              </button>
            )}
          </>
        ) : going ? (
          <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" disabled>
            Sending…
          </button>
        ) : (
          <>
            {!it.tookBack && (
              <button ref={send} type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" disabled={!sends} aria-label={`Send to ${who}`} onClick={(e) => press("send", e)}>
                Send
              </button>
            )}
            {canAgain(it) && !it.tookBack && (
              <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={(e) => press("again", e)}>
                {writes || pressed === "again" ? "Writing…" : "Write it again"}
              </button>
            )}
            {it.draft !== undefined && !open && !it.tookBack && (
              <button ref={edit} type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={startEdit}>
                Edit
              </button>
            )}
            {it.draft !== undefined && open && text !== it.draft && !held && (
              <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} title="Your words are kept: Edit brings them back" onClick={stopEdit}>
                Back to its words
              </button>
            )}
            <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} title={leave.tip} onClick={(e) => press("mine", e)}>
              {leave.name}
            </button>
            {keep !== undefined && (
              <>
                <span className="lc-grow" />
                <span className="lc-cu-keep">
                  <span aria-hidden>Remember this</span>
                  <NamedSwitch name={`Remember this answer, for: ${seen(it.question!)}`} size="md" checked={keep} disabled={busy} onCheckedChange={(on) => put({ keep: on, open: true })} />
                </span>
              </>
            )}
          </>
        )}
      </div>
      {keep !== undefined && !going && (
        <Unfold open={keep} className="lc-cu-under">
          <p className="lc-cu-src">
            <I.comment size={14} />
            <span>Kept as the answer to: {seen(it.question!)}</span>
          </p>
        </Unfold>
      )}
      <FoldsAway of={card} />
    </section>
  );
}

/** How tall a customer's words stand before Show all: a stranger can write a hundred lines, and the reply under them must stay in sight. */
const CUT_PX = 178;
function Said({ it, media }: { it: Ask; /** What they sent that isn't words, and where it is. */ media?: string }) {
  const said = seen(it.said);
  const [all, setAll] = useState(false);
  const [long, setLong] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const measure = () => setLong(el.scrollHeight > CUT_PX + 2);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [said]);
  useGrow(() => body.current, String(all));
  return (
    <div className="lc-cu-said" role="group" aria-label={`${shortName(it.name)} wrote`}>
      {!it.tookBack &&
        it.about?.map((a, i) => (
          <p key={i} className="lc-cu-src lc-cu-about" title={a.text && aboutLine(a)}>
            <I.reply size={14} />
            <span dir="auto">{aboutLine(a)}</span>
          </p>
        ))}
      {said && (
        <div ref={body} className="lc-cu-q" data-cut={(long && !all) || undefined}>
          {said.split("\n").map((l, i) => (
            <p key={i} dir="auto">
              {l}
            </p>
          ))}
        </div>
      )}
      {long && (
        <button type="button" className="lc-bs-ul lc-cu-all l-focus" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show less" : "Show all"}
        </button>
      )}
      {it.said.length >= ASK_SAID_MAX && (all || !long) && <p className="lc-cu-src">There is more in their chat</p>}
      {it.tookBack && <p className="lc-cu-src">They took back what they wrote</p>}
      {media && !it.tookBack && (
        <p className="lc-cu-src">
          <I.attach size={14} />
          <span>{media}</span>
        </p>
      )}
    </div>
  );
}
