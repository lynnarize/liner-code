/*
  Settings › Agents and modes: how models work together (Agentic.tsx: Fusion, how the lead briefs, Teamwork and Swarm), your agents, and the
  modes a new session starts in (Modes.tsx). Your models in their classes are a page inside it.
*/
import type { AgentProfile } from "@contracts";
import { BriefGroup, ClassesPage, CrewGroup, FusionGroup } from "../Agentic";
import { useEngine } from "../engine";
import { Glyph, I } from "../icons";
import { effortIn, effortsFor, levelName, modelLabel, plural } from "../model";
import { ModesPlace } from "../Modes";
import { ActionRow, FactRow, OpenRow, Section, useInsidePage } from "./parts";
import { CLASSES_PAGE } from "./places";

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
    <Section title="Agents" anchor="agents">
      {agents.filter((a) => a.id !== "demo" || showDemo).map((a) => {
        const used = threads.filter((t) => t.agent === a.id).length;
        const words = [a.role ? `${a.role.replace(/\.$/, "")}.` : "", used ? `${plural(used, "session")}.` : ""].filter(Boolean).join(" ");
        if (a.id === "demo") return <FactRow key={a.id} lead={<Glyph glyph={a.glyph} size={18} />} title={a.name} note={`Scripted, no account.${used ? ` ${plural(used, "session")}.` : ""}`} fact={modelLabel(a.model, providers)} />;
        // Its effort after its model's name, as the message box's who reads: "Sonnet 5.5, High".
        return <OpenRow key={a.id} lead={<Glyph glyph={a.glyph} size={18} />} title={a.name} note={words} words="edit" value={[modelLabel(a.model, providers), effortNameOf(a.model, a.effort)].filter(Boolean).join(", ")} onOpen={() => onAgent(a)} />;
      })}
      <ActionRow lead={<I.plus size={18} />} title="New agent" note="A name, a model and its rules." words="soul.md effort" action="Make one" onAct={() => onAgent()} />
    </Section>
  );
}

export function AgentsAndModes({ onAgent, onClose }: { onAgent: (agent?: AgentProfile) => void; onClose: () => void }) {
  const { open, onOpen } = useInsidePage();
  if (open === CLASSES_PAGE) return <ClassesPage />;
  return (
    <>
      <FusionGroup />
      <BriefGroup onOpen={onOpen} />
      <Team onAgent={onAgent} />
      <ModesPlace onAgent={onAgent} onClose={onClose} />
      <CrewGroup />
    </>
  );
}
