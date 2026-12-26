/*
  New, With bots: the same box as a code session's, without the model, the permissions and the place, since what you write goes
  to your bots. Under it your bots' faces, each a button that picks it or unpicks it (aria-pressed), 2 to 6 of them for a group:
  the first picked leads and says "Leads" under its name, and unpicking it makes the next picked lead; a seventh is off, its
  title saying why. The Helper beside them is a button of the same kind (the lead's tool logo, as a helper is a plain session on
  the lead's model), New bot at the end, and a line that says where the words go. Real buttons, not hidden checkboxes in labels:
  a click from the accessibility tree reaches a button in the Electron window, and it never reached those. The draft is the same
  as Code session's, so switching keeps what you wrote.
  One bot alone: your words go into its own chat, as before. Two or more bots, or a bot and the Helper: the project
  beside what to start, over the box (Home's own pickers), and your words start a group chat the first picked leads (botGroups.create), which shows
  you its plan first.
*/
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Bot, Project } from "@contracts";
import { GROUP_BOTS_MAX, GROUPS_ON } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { afterStart, leaveHome } from "../arrive";
import { Composer } from "../Composer";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { BotFace, helperMark } from "./Face";
import { ColourMark } from "../colour-logos";
import { botState } from "./words";
import { PICK_FULL, startLine, togglePick } from "./groups";
import { useStops } from "./stops";

/** The bots picked last, in their order, for as long as the window lives: New opens on them again. */
let lastPicked: string[] = [];

export function StartBots({ bots, onBot, group: groupAtFirst = false, first, project: groupProject, picker, onGroup }: { bots: Bot[]; onBot: (id: string) => void; /** Opens on a group (the Bots +'s New group chat): the first two bots, or one and the Helper. */ group?: boolean; /** Opens on this bot alone (Home's Ask chip), whatever was picked last. */ first?: string; /** The project a group would work in, and the row that picks it (Home's own project chip). */ project?: Project; picker?: ReactNode; /** Opens a group chat, once its words were sent. */ onGroup?: (id: string) => void }) {
  // A group is offered only while group chats are on (contracts GROUPS_ON) and where one can open (Home hands over the project and where to go): without it, a pick replaces the last.
  const canGroup = GROUPS_ON && Boolean(groupProject && onGroup);
  const [picked, setPickedNow] = useState<string[]>(() => {
    if (first && bots.some((b) => b.id === first)) return [first];
    if (groupAtFirst && canGroup) return bots.slice(0, 2).map((b) => b.id);
    const kept = lastPicked.filter((id) => bots.some((b) => b.id === id));
    return kept.length ? (canGroup ? kept : kept.slice(0, 1)) : bots.slice(0, 1).map((b) => b.id);
  });
  const setPicked = (ids: string[]) => ((lastPicked = ids), setPickedNow(ids));
  const [helperWanted, setHelper] = useState(groupAtFirst && bots.length < 2);
  const helper = helperWanted && canGroup;
  const chosen = picked.map((id) => bots.find((b) => b.id === id)).filter((b): b is Bot => Boolean(b));
  const lead = chosen[0];
  const isGroup = canGroup && (chosen.length > 1 || (chosen.length === 1 && helper));
  // The box needs a home and a model to show while nothing is picked: the first bot's, which nothing is sent to.
  const base = lead ?? bots[0];
  const project = useEngine((s) => s.projects.find((p) => p.id === base?.projectId));
  const chats = useEngine((s) => s.chats);
  const tasks = useEngine((s) => s.botTasks);
  const plans = useEngine((s) => s.botPlans);
  const stops = useStops();
  const root = useRef<HTMLDivElement>(null);
  // Sent, the faces go as Home's own chips do, before the box travels to the bot's chat; one that failed brings them back.
  const [sending, setSending] = useState(false);
  // Whether this page is still on screen: the chat it wrote to opens only then (arrive.ts afterStart).
  const here = useRef(true);
  useEffect(() => ((here.current = true), () => void (here.current = false)), []);
  if (!base || !project) return null;
  const flip = (id: string) => setPicked(canGroup ? togglePick(picked, id) : picked[0] === id ? [] : [id]);
  const turnOn = () => lead && void rpc("bots.update", { id: lead.id, paused: false }).catch((e: Error) => toast.error(e.message));
  const send = async (m: { text: string; files: { name: string; data: string }[] }) => {
    try {
      if (!lead) throw new Error("Pick a bot first.");
      setSending(true);
      if (isGroup && groupProject && onGroup) {
        const g = await rpc("botGroups.create", { leadId: lead.id, others: chosen.slice(1).map((b) => b.id), helper, projectId: groupProject.id, text: m.text, files: m.files });
        if (afterStart({ here: here.current, quietly: false }) === "open") onGroup(g.id);
        else toast("Started in the background", { action: { label: "Open", onClick: () => onGroup(g.id) }, duration: 6000 });
        return;
      }
      await rpc("thread.send", { id: lead.threadId, text: m.text, files: m.files });
      if (afterStart({ here: here.current, quietly: false }) === "open") {
        // The chat's box starts from where this one stands (arrive.ts).
        const tray = root.current?.querySelector(":scope > .lc-composer > .lc-tray");
        if (tray) leaveHome(lead.threadId, tray.getBoundingClientRect(), Date.now());
        onBot(lead.id);
      } else toast(`Sent to ${lead.name}`, { description: "It answers in its own chat.", action: { label: "Open", onClick: () => onBot(lead.id) } });
    } catch (e) {
      setSending(false);
      toast.error(e instanceof Error ? e.message : String(e));
      // Thrown on, so the box puts the words back.
      throw e;
    }
  };
  const mark = helperMark(base);
  const full = canGroup && picked.length >= GROUP_BOTS_MAX;
  return (
    <div ref={root} className="lc-home-compose lc-wb-start" data-sending={sending || undefined}>
      {isGroup && picker && (
        <div className="lc-home-pick" role="group" aria-label="Where it works">
          {picker}
        </div>
      )}
      <Composer
        variant="home"
        project={project}
        settings={{ agent: base.agent, effort: base.effort ?? "", access: "read" }}
        onSettings={() => {}}
        onSend={send}
        placeholder={isGroup ? "What should the group do?" : lead ? `What should ${lead.name} do?` : "Pick a bot first"}
        autoFocus
        bot={{ name: base.name, paused: lead?.paused ? { onTurnOn: turnOn, under: true } : undefined }}
      />
      <div className="lc-wb-faces" role="group" aria-label={canGroup ? "Which bots" : "Which bot"}>
        {bots.map((b) => {
          const on = picked.includes(b.id);
          const leads = isGroup && b.id === lead?.id;
          const off = !on && full;
          return (
            <button
              key={b.id}
              type="button"
              className="lc-wb-face l-focus"
              data-on={on || undefined}
              aria-pressed={on}
              // Off, not disabled: it stays in the keyboard's path and its title says why.
              aria-disabled={off || undefined}
              title={off ? PICK_FULL : b.name}
              onClick={() => !off && flip(b.id)}
            >
              <span className="lc-wb-fc">
                <BotFace face={b.face} who={b.id} state={on ? botState(b, chats.find((c) => c.id === b.threadId), tasks, undefined, undefined, plans, stops) : b.paused ? "asleep" : "awake"} size={40} />
                {on && (
                  <span className="lc-wb-tick" aria-hidden>
                    <I.check size={10} />
                  </span>
                )}
              </span>
              <span className="lc-wb-fn">{b.name}</span>
              {leads && <span className="lc-wb-lead">Leads</span>}
            </button>
          );
        })}
        {canGroup && (
          // A plain session on the lead's model, not a bot: it is counted apart from the six.
          <button type="button" className="lc-wb-face lc-wb-helper l-focus" data-on={helper || undefined} aria-pressed={helper} title={`A plain session on ${base.name}'s model, with no job of its own`} onClick={() => setHelper(!helper)}>
            <span className="lc-wb-fc lc-wb-hc">
              <ColourMark kind={mark} size={28} />
              {helper && (
                <span className="lc-wb-tick" aria-hidden>
                  <I.check size={10} />
                </span>
              )}
            </span>
            <span className="lc-wb-fn">Helper</span>
          </button>
        )}
        <button type="button" className="lc-wb-face lc-wb-new l-focus" onClick={() => window.dispatchEvent(new CustomEvent("lc:new-bot"))}>
          <span className="lc-wb-fc lc-wb-plus" aria-hidden>
            <I.plus size={16} />
          </span>
          <span className="lc-wb-fn">New bot</span>
        </button>
      </div>
      {lead?.paused ? (
        <p className="lc-wb-goes lc-wb-paused" role="status">
          {lead.name} is paused. Turn it on first.
          <button type="button" className="lc-btn l-focus" data-size="sm" onClick={turnOn}>
            Turn on
          </button>
        </p>
      ) : (
        <p className="lc-wb-goes" aria-live="polite">
          {startLine(chosen.map((b) => b.name), helper)}
        </p>
      )}
    </div>
  );
}
