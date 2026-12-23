/*
  A bot's quick asks under its message box: your own words, kept in its settings (About), each sent as a message of yours by one
  press. None while it is paused or lives on another computer, where nothing can be sent.
*/
import type { Bot } from "@contracts";
import { Unfold } from "../../ui";
import "./settings.css";

export function QuickAsks({ bot, asks, onAsk }: { bot: Bot; /** It asks you something: what you send then is your answer, so none show. They fold away and come back, as the box stands on them. */ asks: boolean; onAsk: (text: string) => Promise<void> }) {
  const quick = bot.quick ?? [];
  return (
    <Unfold open={quick.length > 0 && !asks && !bot.paused && !bot.lives}>
      <div className="lc-qa" role="group" aria-label={`Quick asks for ${bot.name}`}>
        {quick.map((q) => (
          <button key={q} type="button" className="lc-bs-chip l-focus" title="Send this" onClick={() => void onAsk(q).catch(() => {})}>
            {q}
          </button>
        ))}
      </div>
    </Unfold>
  );
}
