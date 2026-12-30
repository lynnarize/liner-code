/*
  A bot's computer, over its chat: the whole screen of one on a server, or the page its browser shows on this Mac, live. The person watches,
  and nothing they press goes there until they take control; then the bot stops and sees nothing of it, till they hand it back. Beside Hand
  back stand what they may want meanwhile: a sign-in from their Vault, and showing the bot a task.

  A server's screen is drawn by @novnc/novnc, over plain requests (desk-line.ts); a browser's view is one picture after another. The keyboard
  is read by one hidden field for both, so letters of any keyboard, and what is pasted, arrive as they are.
*/
import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type PointerEvent, type WheelEvent } from "react";
import type RFB from "@novnc/novnc";
import type { Bot, DeskHand, DeskView as Seen } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { getState, herePlace, rpc, rpcMac, useEngine } from "../../engine";
import { I } from "../../icons";
import * as os from "../../os";
import { closeSheet, openSheet, useSheetParting } from "../../sheet";
import { MenuNone, Pop, Row } from "../../ui";
import { deskSays, keyHand, keysym, modsOf, pastes } from "./desk-words";
import { DeskChannel, handOf, pictures } from "./desk-line";
import { whileSeen } from "./while-seen.ts";
import type { DeskAsk } from "./open-desk";
import "./desk.css";

const fail = (e: unknown) => void toast.error(e instanceof Error ? e.message : String(e));
/** Longer than this is pasted there rather than typed letter by letter. */
const TYPED_MOST = 400;

/** What the keyboard and the clipboard do to a screen, whichever kind it is. */
type Hand = { key(e: KeyboardEvent, down: boolean): void; words(text: string): void; let(): void };

export function DeskView({ bot, ask, onClose }: { bot: Bot; ask: DeskAsk; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const keys = useRef<HTMLTextAreaElement>(null);
  const hand = useRef<Hand | null>(null);
  const [seen, setSeen] = useState<Seen | null>(null);
  const [live, setLive] = useState(false);
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const [round, again] = useState(0);
  const desk = useEngine((s) => s.desks.list.find((d) => d.botId === bot.id));
  const mine = Boolean(seen && desk?.control === seen.view);
  const ours = useRef(false);
  useSheetParting(ref);
  useEffect(() => openSheet(ref.current), []);

  // A view of its own each time: asked for, it wakes the computer.
  const wants = useRef(ask.take);
  useEffect(() => {
    let on = true;
    setSeen(null);
    setLive(false);
    setFailed("");
    void rpc("desk.watch", { botId: bot.id }).then(
      (v) => on && setSeen(v),
      (e: Error) => on && setFailed(e.message),
    );
    return () => void (on = false);
  }, [bot.id, round]);
  const over = useCallback(() => (setLive(false), setSeen(null), setFailed(getState().desks.list.some((d) => d.botId === bot.id) ? "The line to its computer was lost." : "Its computer went to sleep.")), [bot.id]);
  const up = useCallback(() => setLive(true), []);
  const take = () => {
    if (!seen || busy) return;
    setBusy(true);
    void rpc("desk.take", { botId: bot.id, view: seen.view }).catch(fail).finally(() => setBusy(false));
  };
  // It asked for exactly this, so the press that opened the view was the yes to it.
  useEffect(() => {
    if (live && wants.current) ((wants.current = undefined), take());
  }, [live]);
  useEffect(() => {
    if (mine) keys.current?.focus({ preventScroll: true });
    else hand.current?.let();
  }, [mine]);
  // Left with control still taken (another chat was opened): the bot has it again.
  const held = useRef(false);
  held.current = mine;
  useEffect(() => () => void (held.current && rpc("desk.back", { botId: bot.id }).catch(() => {})), [bot.id]);

  const leave = () => {
    ours.current = true;
    closeSheet(ref.current, onClose);
  };
  const back = () => {
    if (busy) return;
    setBusy(true);
    void rpc("desk.back", { botId: bot.id })
      .then(() => ask.take && leave(), fail)
      .finally(() => setBusy(false));
  };
  const show = (on: boolean, keep = true) => void rpc("desk.show", { botId: bot.id, on, keep }).then(() => !on && toast(keep ? `${bot.name} learns it once you hand back` : "Thrown away"), fail).finally(() => keys.current?.focus({ preventScroll: true }));
  const onKey = (down: boolean) => (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!mine) return;
    e.stopPropagation();
    if (e.nativeEvent.isComposing || e.key === "Process" || e.key === "Dead") return;
    // Its words come with the paste itself.
    if (pastes(e, os.macKeys)) return;
    e.preventDefault();
    hand.current?.key(e, down);
  };
  const onPaste = (e: ClipboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const text = e.clipboardData.getData("text/plain");
    if (mine && text) hand.current?.words(text);
  };
  const plain = Boolean(desk?.plain && seen?.kind === "browser");
  return (
    <dialog
      ref={ref}
      className="lc-sheet lc-dk"
      data-mine={mine || undefined}
      aria-label={`${bot.name}’s computer`}
      onClose={(e) => e.target === e.currentTarget && !ours.current && onClose()}
      // With control taken Escape is a key there, as any other.
      onCancel={(e) => e.target === e.currentTarget && (e.preventDefault(), mine || leave())}
    >
      <div className="lc-sheet-frame lc-dk-frame">
        <div className="lc-dk-screen" data-kind={seen?.kind} onPointerDown={() => mine && queueMicrotask(() => keys.current?.focus({ preventScroll: true }))}>
          {seen && !failed && (seen.kind === "desktop" ? <Desktop key={seen.view} bot={bot.id} seen={seen} mine={mine} hand={hand} onUp={up} onOver={over} /> : <Page key={seen.view} bot={bot.id} seen={seen} mine={mine && !plain} on={desk?.on} hand={hand} onUp={up} onOver={over} />)}
          {failed ? (
            <div className="lc-dk-say" role="alert">
              <span>{failed}</span>
              <button type="button" className="lc-btn l-focus" data-kind="plain" onClick={() => again((n) => n + 1)}>
                Open it again
              </button>
            </div>
          ) : plain ? (
            <p className="lc-dk-say" role="status">
              {desk?.control ? "This site is open in a Chrome window of its own. Sign in there, then hand it back." : "Coming back…"}
            </p>
          ) : (
            !live && (
              <p className="lc-dk-say l-shimmer" role="status">
                Waking its computer…
              </p>
            )
          )}
          <textarea ref={keys} className="lc-dk-keys" aria-label={`Keyboard of ${bot.name}’s computer`} tabIndex={mine ? 0 : -1} autoCapitalize="off" autoComplete="off" spellCheck={false} onKeyDown={onKey(true)} onKeyUp={onKey(false)} onPaste={onPaste} onBlur={() => hand.current?.let()} onInput={(e) => {
            // Letters made by an input method, or a dead key and the letter after it, come whole.
            if ((e.nativeEvent as InputEvent).isComposing) return;
            const text = e.currentTarget.value;
            e.currentTarget.value = "";
            if (mine && text) hand.current?.words(text);
          }} onCompositionEnd={(e) => {
            const text = e.currentTarget.value || e.data;
            e.currentTarget.value = "";
            if (mine && text) hand.current?.words(text);
          }} />
        </div>
        <div className="lc-dk-bar" role="group" aria-label="Control">
          <span className="lc-dk-how" role="status">
            {deskSays(desk, mine)}
          </span>
          {!mine && (
            <button type="button" className="lc-dk-exit l-focus" onClick={leave}>
              Exit
            </button>
          )}
          {mine && desk?.showing && (
            <>
              <button type="button" className="lc-dk-exit l-focus" onClick={() => show(false, false)}>
                Throw away
              </button>
              <button type="button" className="lc-dk-go l-focus" onClick={() => show(false)}>
                Done
              </button>
            </>
          )}
          {mine && !desk?.showing && (
            <>
              {!plain && <Fill bot={bot.id} view={seen!.view} onDone={() => keys.current?.focus({ preventScroll: true })} />}
              {!desk?.plain && (
                <button type="button" className="lc-dk-exit l-focus" title={`${bot.name} is told what you press and where you write, never what`} onClick={() => show(true)}>
                  Show a task
                </button>
              )}
            </>
          )}
          {!desk?.showing && (
            <button type="button" className="lc-dk-go l-focus" disabled={busy || !live} onClick={mine ? back : take}>
              {mine ? "Hand back" : "Take control"}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}

type Shown = { bot: string; seen: Seen; mine: boolean; hand: { current: Hand | null }; onUp: () => void; onOver: () => void };

/** A server's whole screen. */
function Desktop({ bot, seen, mine, hand, onUp, onOver }: Shown) {
  const box = useRef<HTMLDivElement>(null);
  const rfb = useRef<RFB | null>(null);
  useEffect(() => {
    let on = true;
    let r: RFB | undefined;
    // Its code comes only as somebody looks at one.
    void import("@novnc/novnc").then(({ default: Screen }) => {
      if (!on || !box.current) return;
      r = rfb.current = new Screen(box.current, new DeskChannel(bot, seen.view), { shared: true });
      Object.assign(r, { viewOnly: true, scaleViewport: true, focusOnClick: false, background: "transparent", qualityLevel: 7, compressionLevel: 4 });
      r.addEventListener("connect", () => on && onUp());
      r.addEventListener("disconnect", () => on && onOver());
    }, () => on && onOver());
    return () => {
      on = false;
      rfb.current = null;
      r?.disconnect();
    };
  }, [bot, seen.view]);
  useEffect(() => {
    if (rfb.current) rfb.current.viewOnly = !mine;
  }, [mine]);
  useEffect(() => {
    const down = new Set<number>();
    const press = (k: number, is: boolean) => (is ? down.add(k) : down.delete(k), rfb.current?.sendKey(k, "", is));
    const free = () => [...down].forEach((k) => press(k, false));
    hand.current = {
      key: (e, is) => {
        const k = keysym(e.key, os.macKeys);
        if (k === undefined || (!is && !down.has(k))) return;
        press(k, is);
        // A Mac says nothing of a letter let go while ⌘ is held.
        if (is && os.macKeys && e.metaKey && e.key !== "Meta") press(k, false);
      },
      words: (text) => {
        free();
        if (text.length <= TYPED_MOST) return void [...text.replace(/\r\n?/g, "\n")].forEach((c) => rfb.current?.sendKey(c === "\n" ? 0xff0d : c === "\t" ? 0xff09 : keysym(c, false) ?? 0x20, ""));
        rfb.current?.clipboardPasteFrom(text);
        (press(0xffe3, true), press(0x76, true), press(0x76, false), press(0xffe3, false));
      },
      let: free,
    };
    return () => void (hand.current = null);
  }, []);
  return <div ref={box} className="lc-dk-rfb" />;
}

/** The page a browser on this Mac shows, with the little of a browser that it needs: back, and where it is. */
function Page({ bot, seen, mine, on, hand, onUp, onOver }: Shown & { on?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [to, setTo] = useState("");
  const send = useRef<(h: DeskHand) => void>(() => {});
  useEffect(() => {
    let there = true;
    let up = false;
    const draw = (jpeg: Blob) =>
      void createImageBitmap(jpeg).then((b) => {
        const c = canvas.current;
        if (!there || !c) return b.close();
        if (c.width !== b.width || c.height !== b.height) ((c.width = b.width), (c.height = b.height));
        c.getContext("2d")!.drawImage(b, 0, 0);
        b.close();
        if (!up) ((up = true), onUp());
      }, () => {});
    const [show, off] = whileSeen(draw, document);
    const stop = pictures(bot, seen.view, show, onOver);
    send.current = handOf(bot, seen.view, () => {});
    hand.current = { key: (e, down) => send.current(keyHand(e.nativeEvent, down)), words: (text) => send.current({ t: "text", text }), let: () => {} };
    return () => ((there = false), off(), stop(), void (hand.current = null));
  }, [bot, seen.view]);
  const at = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: Math.round(((e.clientX - r.left) / r.width) * seen.width), y: Math.round(((e.clientY - r.top) / r.height) * seen.height) };
  };
  const point = (t: "move" | "down" | "up") => (e: PointerEvent) => {
    if (!mine) return;
    if (t === "down") e.currentTarget.setPointerCapture(e.pointerId);
    send.current({ t, ...at(e), ...(t === "move" ? {} : { button: (["left", "middle", "right"] as const)[e.button] ?? "left", count: Math.max(1, clicks.current(e, t)) }), buttons: e.buttons, mods: modsOf(e) });
  };
  // A pointer's own events don't count a double click.
  const last = useRef({ at: 0, x: 0, y: 0, n: 0 });
  const clicks = useRef((e: PointerEvent, t: "down" | "up") => {
    const l = last.current;
    if (t === "down") last.current = { at: e.timeStamp, x: e.clientX, y: e.clientY, n: e.timeStamp - l.at < 400 && Math.abs(e.clientX - l.x) < 5 && Math.abs(e.clientY - l.y) < 5 ? (l.n % 3) + 1 : 1 };
    return last.current.n;
  });
  return (
    <div className="lc-dk-page">
      <form
        className="lc-dk-where"
        onSubmit={(e) => {
          e.preventDefault();
          if (to.trim()) (send.current({ t: "go", to: to.trim() }), setTo(""));
        }}
      >
        <button type="button" className="lc-ib l-focus" aria-label="Back a page" title="Back" disabled={!mine} onClick={() => send.current({ t: "back" })}>
          <I.back size={16} />
        </button>
        <input className="lc-dk-addr" aria-label="Address" value={to} placeholder={on ?? "No page yet"} disabled={!mine} spellCheck={false} onPointerDown={(e) => e.stopPropagation()} onChange={(e) => setTo(e.target.value)} />
      </form>
      <canvas ref={canvas} width={seen.width} height={seen.height} role="img" aria-label="The page it has open" onPointerMove={point("move")} onPointerDown={point("down")} onPointerUp={point("up")} onContextMenu={(e) => e.preventDefault()} onWheel={(e: WheelEvent) => mine && send.current({ t: "wheel", ...at(e), dx: e.deltaX, dy: e.deltaY, mods: modsOf(e) })} />
    </div>
  );
}

/** A sign-in from this Mac's Vault, typed into the page in front if it is that site's: the engine looks, not the page. */
function Fill({ bot, view, onDone }: { bot: string; view: string; onDone: () => void }) {
  return (
    <Pop label="Sign in from Vault" menu align="center" side="top" triggerClass="lc-dk-ib" triggerAttrs={{ title: "Sign in from Vault" }} trigger={<I.key size={16} />}>
      {(close) => <Logins bot={bot} view={view} onPick={() => (close(), onDone())} />}
    </Pop>
  );
}
function Logins({ bot, view, onPick }: { bot: string; view: string; onPick: () => void }) {
  const [said, setSaid] = useState<{ origin?: string; logins: { id: string; user: string }[] } | null>(null);
  const [failed, setFailed] = useState("");
  const at = { botId: bot, view, ...(herePlace ? { serverId: herePlace } : {}) };
  useEffect(() => {
    let on = true;
    void rpcMac("desk.logins", at).then((r) => on && setSaid(r), (e: Error) => on && setFailed(e.message));
    return () => void (on = false);
  }, []);
  const site = said?.origin?.replace(/^https:\/\/(www\.)?/, "");
  if (failed || !said) return <MenuNone busy={!failed}>{failed || "Looking in Vault…"}</MenuNone>;
  if (!said.logins.length) return <MenuNone>{site ? `Vault has no login for ${site}` : "Open a sign-in page first"}</MenuNone>;
  return (
    <>
      {said.logins.map((l) => (
        <Row
          key={l.id}
          title={l.user || site}
          icon={<I.key size={16} />}
          onPick={() => {
            onPick();
            void rpcMac("desk.signIn", { ...at, login: l.id }).then((r) => !r.user && !r.password && toast("Found no field to fill"), fail);
          }}
        />
      ))}
    </>
  );
}
