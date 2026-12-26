/*
  Where a Telegram bot's token is pasted: in the steps of connecting, and in the bot's settings when Telegram refuses the one it has.
  The token is read from the field once, handed to the engine, which keeps it in Vault, and wiped from the field in the same moment. It
  is never in this page's state, so nothing that draws, keeps or logs the page can hold it. @BotFather's whole message can be pasted.
*/
import { useRef, useState } from "react";
import type { TelegramSetup, TelegramWay } from "@contracts";
import { rpc } from "../../engine";
import { isWhole, NOT_A_TOKEN, tokenIn } from "./telegram-words";
import "./connect.css";

export function TokenField({ botId, way, words = "Paste the token", had, describedBy, onDone, onBusy }: { botId: string; way: TelegramWay; words?: string; /** One is kept already: the field shows it is there, and a paste replaces it. */ had?: boolean; describedBy?: string; onDone: (r: TelegramSetup) => void; /** While Telegram is asked about it. */ onBusy?: (busy: boolean) => void }) {
  const field = useRef<HTMLInputElement>(null);
  const [busy, setBusyNow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setBusy = (on: boolean) => (setBusyNow(on), onBusy?.(on));
  const take = () => {
    const el = field.current;
    if (!el || busy || !el.value.trim()) return;
    const token = tokenIn(el.value);
    if (!token) return setError(NOT_A_TOKEN);
    el.value = "";
    setBusy(true);
    setError(null);
    void rpc("telegram.connect", { botId, way, token }).then(
      (r) => (setBusy(false), onDone(r)),
      // The focus goes back to the field, which was off while it was asked: the next thing is another paste.
      (e: Error) => (setBusy(false), setError(e.message), requestAnimationFrame(() => field.current?.focus())),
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
          // A paste or a drop is all there is to come: it is checked at once. Typed letter by letter it is once it is whole, or at Enter;
          // never for leaving the field, which is also how somebody who changed their mind closes the pop-up.
          if (/^insertFrom(Paste|Drop)/.test((e.nativeEvent as InputEvent).inputType ?? "") || isWhole(e.currentTarget.value)) take();
        }}
        onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && (e.preventDefault(), take())}
      />
      {error && (
        <p className="lc-bs-err lc-tg-err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
