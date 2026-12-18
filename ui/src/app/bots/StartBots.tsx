/*
  New, With bots: the same box as a code session's, without the model, the permissions and the place, since what you write goes
  into one bot's chat. Under it your bots' faces, to pick one (a radio group the arrows walk, the first picked), the Helper
  beside them (a switch of its own, the lead's tool logo, as a helper is a plain session on the lead's model), New bot at the
  end, and a line that says where the words go. The draft is the same as Code session's, so switching keeps what you wrote.
  A bot alone: your words go into its own chat, as before. A bot and the Helper: a project row under the box (the app's own
  project picker), and your words start a group chat that bot leads (botGroups.create), which shows you its plan first.
*/
import { useState, type ReactNode } from "react";
import type { Bot, Project } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { Composer } from "../Composer";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { BotFace, helperMark } from "./Face";
import { ColourMark } from "../colour-logos";
import { botState } from "./words";

/** The bot picked last, for as long as the window lives: New opens on it again. */
let lastPicked: string | undefined;

export function StartBots({ bots, onBot, helper: helperAtFirst = false, project: groupProject, picker, onGroup }: { bots: Bot[]; onBot: (id: string) => void; /** The Helper on as it opens (the Bots +'s New group chat). */ helper?: boolean; /** The project a group would work in, and the row that picks it (Home's own project chip). */ project?: Project; picker?: ReactNode; /** Opens a group chat, once its words were sent. */ onGroup?: (id: string) => void }) {
  const [pickedId, setPickedNow] = useState(() => (bots.some((b) => b.id === lastPicked) ? lastPicked : bots[0]?.id));
  const setPicked = (id: string) => ((lastPicked = id), setPickedNow(id));
  // The Helper is offered only where a group can open (Home hands over the project and where to go).
  const [helperWanted, setHelper] = useState(helperAtFirst);
  const helper = helperWanted && Boolean(groupProject && onGroup);
  const bot = bots.find((b) => b.id === pickedId) ?? bots[0];
  const project = useEngine((s) => s.projects.find((p) => p.id === bot?.projectId));
  const chat = useEngine((s) => s.chats.find((c) => c.id === bot?.threadId));
  const tasks = useEngine((s) => s.botTasks);
  if (!bot || !project) return null;
  const turnOn = () => void rpc("bots.update", { id: bot.id, paused: false }).catch((e: Error) => toast.error(e.message));
  const send = async (m: { text: string; files: { name: string; data: string }[] }) => {
    try {
      if (helper && groupProject && onGroup) {
        const g = await rpc("botGroups.create", { leadId: bot.id, projectId: groupProject.id, text: m.text, files: m.files });
        onGroup(g.id);
        return;
      }
      await rpc("thread.send", { id: bot.threadId, text: m.text, files: m.files });
      onBot(bot.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      // Thrown on, so the box puts the words back.
      throw e;
    }
  };
  const mark = helperMark(bot);
  return (
    <div className="lc-home-compose lc-wb-start">
      <Composer
        variant="home"
        project={project}
        settings={{ agent: bot.agent, effort: bot.effort ?? "", access: "read" }}
        onSettings={() => {}}
        onSend={send}
        placeholder={helper ? "What should the group do?" : `What should ${bot.name} do?`}
        autoFocus
        bot={{ name: bot.name, paused: bot.paused ? { onTurnOn: turnOn, under: true } : undefined }}
      />
      {helper && picker && <div className="lc-home-top lc-wb-where">{picker}</div>}
      <div className="lc-wb-faces">
        <div className="lc-wb-radios" role="radiogroup" aria-label="Which bot">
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
        </div>
        {groupProject && onGroup && (
          // A switch, not one more bot to pick: it adds a plain session to the bot you picked.
          <label className="lc-wb-face lc-wb-helper" data-on={helper || undefined} title={`A plain session on ${bot.name}'s model, with no job of its own`}>
            <input type="checkbox" className="l-sr-only" checked={helper} onChange={(e) => setHelper(e.target.checked)} />
            <span className="lc-wb-fc lc-wb-hc">
              <ColourMark kind={mark} size={28} />
              {helper && (
                <span className="lc-wb-tick" aria-hidden>
                  <I.check size={10} />
                </span>
              )}
            </span>
            <span className="lc-wb-fn">Helper</span>
          </label>
        )}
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
      ) : helper ? (
        <p className="lc-wb-goes">{bot.name} leads this group chat, and shows you the plan first.</p>
      ) : (
        <p className="lc-wb-goes">This goes into your chat with {bot.name}.</p>
      )}
    </div>
  );
}
