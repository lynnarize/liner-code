/*
  New, With bots: the same box as a code session's, without the model, the permissions and the place, since what you write goes
  into one bot's chat. Under it your bots' faces, to pick one (a radio group the arrows walk, the first picked), New bot at the
  end, and a line that says where the words go. The draft is the same as Code session's, so switching keeps what you wrote.
*/
import { useState } from "react";
import type { Bot } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { Composer } from "../Composer";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { BotFace } from "./Face";
import { botState } from "./words";

/** The bot picked last, for as long as the window lives: New opens on it again. */
let lastPicked: string | undefined;

export function StartBots({ bots, onBot }: { bots: Bot[]; onBot: (id: string) => void }) {
  const [pickedId, setPickedNow] = useState(() => (bots.some((b) => b.id === lastPicked) ? lastPicked : bots[0]?.id));
  const setPicked = (id: string) => ((lastPicked = id), setPickedNow(id));
  const bot = bots.find((b) => b.id === pickedId) ?? bots[0];
  const project = useEngine((s) => s.projects.find((p) => p.id === bot?.projectId));
  const chat = useEngine((s) => s.chats.find((c) => c.id === bot?.threadId));
  const tasks = useEngine((s) => s.botTasks);
  if (!bot || !project) return null;
  const turnOn = () => void rpc("bots.update", { id: bot.id, paused: false }).catch((e: Error) => toast.error(e.message));
  const send = async (m: { text: string; files: { name: string; data: string }[] }) => {
    try {
      await rpc("thread.send", { id: bot.threadId, text: m.text, files: m.files });
      onBot(bot.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      // Thrown on, so the box puts the words back.
      throw e;
    }
  };
  return (
    <div className="lc-home-compose lc-wb-start">
      <Composer
        variant="home"
        project={project}
        settings={{ agent: bot.agent, effort: bot.effort ?? "", access: "read" }}
        onSettings={() => {}}
        onSend={send}
        placeholder={`What should ${bot.name} do?`}
        autoFocus
        bot={{ name: bot.name, paused: bot.paused ? { onTurnOn: turnOn, under: true } : undefined }}
      />
      <div className="lc-wb-faces" role="radiogroup" aria-label="Which bot">
        {bots.map((b) => (
          <label key={b.id} className="lc-wb-face" data-on={b.id === bot.id || undefined}>
            <input type="radio" className="l-sr-only" name="lc-wb-bot" checked={b.id === bot.id} onChange={() => setPicked(b.id)} />
            <span className="lc-wb-fc">
              <BotFace face={b.face} state={b.id === bot.id ? botState(b, chat?.id === b.threadId ? chat : undefined, tasks) : b.paused ? "asleep" : "awake"} size={40} />
              {b.id === bot.id && (
                <span className="lc-wb-tick" aria-hidden>
                  <I.check size={10} />
                </span>
              )}
            </span>
            <span className="lc-wb-fn">{b.name}</span>
          </label>
        ))}
        <button type="button" className="lc-wb-face lc-wb-new l-focus" onClick={() => window.dispatchEvent(new CustomEvent("lc:new-bot"))}>
          <span className="lc-wb-fc lc-wb-plus" aria-hidden>
            <I.plus size={16} />
          </span>
          <span className="lc-wb-fn">New bot</span>
        </button>
      </div>
      {bot.paused ? (
        <p className="lc-wb-goes lc-wb-paused" role="status">
          {bot.name} is paused. Turn it on first.
          <button type="button" className="lc-btn l-focus" data-size="sm" onClick={turnOn}>
            Turn on
          </button>
        </p>
      ) : (
        <p className="lc-wb-goes">This goes into your chat with {bot.name}.</p>
      )}
    </div>
  );
}
