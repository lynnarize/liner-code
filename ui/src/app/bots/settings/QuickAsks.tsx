/*
  A bot's quick asks under its message box: your own words, kept in its settings (About), each sent as a message of yours by one
  press. None while it is paused or lives on another computer, where nothing can be sent.
*/
import type { Bot } from "@contracts";
import "./settings.css";

export function QuickAsks({ bot, onAsk }: { bot: Bot; onAsk: (text: string) => Promise<void> }) {
  if (!bot.quick?.length || bot.paused || bot.lives) return null;
  return (
    <div className="lc-qa" role="group" aria-label={`Quick asks for ${bot.name}`}>
      {bot.quick.map((q) => (
        <button key={q} type="button" className="lc-bs-chip l-focus" title="Send this" onClick={() => void onAsk(q).catch(() => {})}>
          {q}
        </button>
      ))}
    </div>
  );
}
