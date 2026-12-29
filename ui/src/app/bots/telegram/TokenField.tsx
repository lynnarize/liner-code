/*
  Where a Telegram bot's token is pasted: in the steps of connecting, and in the bot's settings when Telegram refuses the one it has.
  The token is read from the field once, handed to the engine, which keeps it in Vault, and wiped from the field in the same moment. It
  is never in this page's state, so nothing that draws, keeps or logs the page can hold it. One of another Telegram bot than the one this bot had
  before its backup is put back into the field, which alone holds it while the person is asked whether they mean it. @BotFather's whole message can be pasted.
*/
import { useLayoutEffect, useRef, useState } from "react";
import type { TelegramSetup, TelegramWay } from "@contracts";
import { confirmPress } from "../../confirm";
import { rpc, RpcError } from "../../engine";
import { isWhole, NOT_A_TOKEN, tokenIn } from "./telegram-words";
import "./connect.css";

export function TokenField({ botId, way, words = "Paste the token", had, describedBy, onDone, onBusy }: { botId: string; way: TelegramWay; words?: string; /** One is kept already: the field shows it is there, and a paste replaces it. */ had?: boolean; describedBy?: string; onDone: (r: TelegramSetup) => void; /** While Telegram is asked about it. */ onBusy?: (busy: boolean) => void }) {
  const field = useRef<HTMLInputElement>(null);
  const [busy, setBusyNow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** It is another Telegram bot's: asked whether it is meant, and since when what that does is said. */
  const [other, setOther] = useState<{ said: number | null } | null>(null);
  // The focus goes back to the field, which was off while it was asked, as soon as it can take it: the next thing is another paste. One that was put back is marked, so that takes its place.
  const back = useRef<"there" | "marked">(undefined);
  useLayoutEffect(() => {
    if (busy || !back.current) return;
    field.current?.focus();
    if (back.current === "marked") field.current?.select();
    back.current = undefined;
  }, [busy]);
  const setBusy = (on: boolean) => (setBusyNow(on), onBusy?.(on));
  const take = (anyway?: true) => {
    const el = field.current;
    if (!el || busy || !el.value.trim()) return;
    const token = tokenIn(el.value);
    if (!token) return setError(NOT_A_TOKEN);
    el.value = "";
    setBusy(true);
    setError(null);
    setOther(null);
    void rpc("telegram.connect", { botId, way, token, ...(anyway ? { other: true as const } : {}) }).then(
      (r) => (setBusy(false), onDone(r)),
      (e: Error) => {
        setBusy(false);
        setError(e.message);
        const another = e instanceof RpcError && e.code === "CONFLICT";
        if (another) (setOther({ said: null }), field.current && (field.current.value = token));
        back.current = another ? "marked" : "there";
      },
    );
  };
  return (
    <div className="lc-tg-token">
      <input
        ref={field}
        className="lc-nb-in l-focus"
        type="password"
        aria-label="The bot’s token"
        aria-describedby={describedBy}
        aria-invalid={error ? true : undefined}
        placeholder={busy ? "Asking Telegram…" : had ? "••••••••••••" : words}
        disabled={busy}
        autoComplete="off"
        spellCheck={false}
        data-autofocus={had ? undefined : true}
        data-1p-ignore
        data-lpignore="true"
        onChange={(e) => {
          setError(null);
          setOther(null);
          // A paste or a drop is all there is to come: it is checked at once. Typed letter by letter it is once it is whole, or at Enter;
          // never for leaving the field, which is also how somebody who changed their mind closes the pop-up.
          if (/^insertFrom(Paste|Drop)/.test((e.nativeEvent as InputEvent).inputType ?? "") || isWhole(e.currentTarget.value)) take();
        }}
        onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && (e.preventDefault(), take())}
      />
      {error && (
        <p className="lc-bs-err lc-tg-err" role="alert">
          {error}
          {other?.said != null && " If you use it, customers who wait now are left for you to answer."}
        </p>
      )}
      {other && (
        <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" onClick={() => ((now) => (confirmPress(other.said, now, undefined, Infinity) === "ask" ? setOther({ said: now }) : confirmPress(other.said, now, undefined, Infinity) === "do" && take(true)))(performance.now())}>
          {other.said === null ? "Use it anyway" : "Use it"}
        </button>
      )}
    </div>
  );
}
