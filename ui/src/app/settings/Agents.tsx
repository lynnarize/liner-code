/*
  Settings › Agents and modes: your agents, the modes a new session starts in (Modes.tsx), and Fusion and review (Agentic.tsx: who
  leads, who is its sidekick, and who reads each change), which was a place of its own.
*/
import type { AgentProfile } from "@contracts";
import { Agentic } from "../Agentic";
import { useEngine } from "../engine";
import { I } from "../icons";
import { effortIn, effortsFor, levelName, markOf, modelLabel, plural } from "../model";
import { ModesPlace } from "../Modes";
import { Disc, ModelTag } from "../ui";
import { Part, Row as Field, Section as Group } from "./parts";

function Team({ onAgent }: { onAgent: (agent?: AgentProfile) => void }) {
  const agents = useEngine((x) => x.agents);
  const providers = useEngine((x) => x.providers);
  // An agent's effort by its model's own name for it; a level its model doesn't take reads as the model's default, and a model of no levels shows none.
  const effortNameOf = (model: string, asked: string) => {
    const { list, fallback } = effortsFor(model, providers);
    const at = effortIn(list, asked, fallback);
    const level = list.find((e) => e.id === at);
    return level ? levelName(level.label) : "";
  };
  const threads = useEngine((x) => x.threads);
  // The Demo stays out of sight until you turn it on, here as in the pickers.
  const showDemo = useEngine((x) => x.settings.showDemo === true);
  return (
    <Group
      title="Agents"
      anchor="agents"
      note="A name, a model, its effort, and a soul.md that says how it works."
      end={
        <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => onAgent()}>
          <I.plus size={14} />
          New agent
        </button>
      }
    >
      {agents.filter((a) => a.id !== "demo" || showDemo).map((a) => {
        const used = threads.filter((t) => t.agent === a.id).length;
        return (
          <Field key={a.id} lead={<span className="lc-st-mark"><Disc agent={a} size={20} /></span>} title={a.name} note={[a.role, a.id === "demo" ? "scripted, no account" : "", plural(used, "session")].filter(Boolean).join(" · ")}>
            {/* Its effort after its model's name, as the message box's who reads: "Sonnet 5.5 · High". */}
            <ModelTag kind={markOf(a.model)} label={a.id === "demo" ? modelLabel(a.model, providers) : [modelLabel(a.model, providers), effortNameOf(a.model, a.effort)].filter(Boolean).join(" · ")} />
            {a.id !== "demo" && (
              <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => onAgent(a)}>
                Edit
              </button>
            )}
          </Field>
        );
      })}
    </Group>
  );
}

/** The page: your agents, the modes a new session starts in, then Fusion and review, which were three places. */
export function AgentsAndModes({ onAgent, onClose, onOpen }: { onAgent: (agent?: AgentProfile) => void; onClose: () => void; onOpen?: (threadId: string) => void }) {
  return (
    <>
      <Team onAgent={onAgent} />
      <Group title="Modes" anchor="modes" bare note="Standard for everyday tasks, Workshop to add to Liner Code, or one of your own.">
        <ModesPlace onAgent={onAgent} onClose={onClose} />
      </Group>
      <Part title="Fusion and review" anchor="fusion" note="Who leads, who is its sidekick, and who reads each change.">
        <Agentic onOpen={onOpen} />
      </Part>
    </>
  );
}
