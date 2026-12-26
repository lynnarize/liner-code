/*
  Modes: how the agent works in a session, picked when it starts and fixed for its life.
  Standard is everyday work. Workshop changes Liner Code itself through
  conversation: the agent makes connections, panels and apps, each asked for on a card. A custom mode
  is one of your named agents, laid over whichever model the session runs: named agents are only ever
  a way to give a model instructions.

  Here: the rows Home's + menu opens, the chip beside a session's title, Modes in Settings,
  and the one way into a Workshop session from anywhere.
*/
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { AgentProfile, SessionMode, Thread } from "@contracts";
import { BUILTIN_MODES, modeName, startOf } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { openSession } from "./Addon";
import { getState, rpc, useEngine } from "./engine";
import { Glyph, I } from "./icons";
import { ActionRow, Row as SettingRow, Section, SmallButton } from "./settings/parts";
import { copyText, Row, Sep } from "./ui";
import { freshen } from "./arrive";
import { MOTION } from "./motion";
import { Chip, Dialog } from "./system";
import "./modes.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const ICON: Record<"standard" | "creator", (p: { size?: number }) => ReactNode> = { standard: I.code, creator: I.blocks };
const iconOf = (mode?: SessionMode) => (mode === "creator" ? ICON.creator : mode?.startsWith("agent:") ? I.agents : ICON.standard);
/** A mode's icon: Standard's code brackets, Workshop's blocks, and one of yours drawn with its agent's own glyph. */
export function ModeIcon({ mode, agents, size }: { mode: SessionMode; agents: AgentProfile[]; size: number }) {
  if (mode.startsWith("agent:")) {
    const a = agents.find((x) => `agent:${x.id}` === mode);
    return a ? <Glyph glyph={a.glyph} size={size} /> : <I.agents size={size} />;
  }
  const Icon = iconOf(mode);
  return <Icon size={size} />;
}
/** Your named agents that can be a mode: every one but the Demo's. */
const customs = (agents: AgentProfile[]) => agents.filter((a) => a.id !== "demo");

/**
  A Workshop session, from anywhere (the Add-ons page, Settings › Modes): in the project you were in,
  else your first one, else Scratch. With `text`, it's sent as the first message.
*/
export async function startCreator(o: { projectId?: string; text?: string; title?: string }) {
  try {
    const { projects, settings, providers } = getState();
    const projectId = o.projectId ?? projects.find((p) => p.agent !== "demo" && !p.kind)?.id ?? (await rpc("project.scratch", {})).id;
    // Who works starts as Settings say a new session starts: a pair, the best model or the fast one.
    const start = startOf(settings, providers);
    const t = await rpc("thread.create", { projectId, mode: "creator", ...(start ? { agent: start.agent, sidekick: start.sidekick } : {}), ...(o.title ? { title: o.title } : {}) });
    if (o.text) await rpc("thread.send", { id: t.id, text: o.text });
    openSession(t.id);
    return t;
  } catch (e) {
    fail(e);
  }
}

/**
  The modes a new session can start in, as the rows Home's + menu opens from its Mode row:
  Standard, Workshop, or one of yours, and the way to Settings › Modes. `done` closes the menu. A
  mode of yours is not the same as picking that agent under Your agents in who works: the mode lays
  its instructions over whichever model works, where the agent brings its own model. Its row says so.
*/
export function ModeRows({ value, onPick, done }: { value: SessionMode; onPick: (m: SessionMode) => void; done: () => void }) {
  const agents = useEngine((s) => s.agents);
  return (
    <>
      {BUILTIN_MODES.map((m) => (
        <Row key={m.id} keepIcon icon={<ModeIcon mode={m.id} agents={agents} size={16} />} title={m.name} note={m.id === "creator" ? "Add connections, panels and apps to Liner Code" : "Everyday work on your code"} on={value === m.id} onPick={() => (onPick(m.id), done())} />
      ))}
      {customs(agents).map((a) => (
        <Row key={a.id} keepIcon icon={<ModeIcon mode={`agent:${a.id}`} agents={agents} size={16} />} title={a.name} note={`Its instructions, on the model you pick${a.role ? ` · ${a.role}` : ""}`} on={value === `agent:${a.id}`} onPick={() => (onPick(`agent:${a.id}`), done())} />
      ))}
      <Sep />
      <Row icon={<I.sliders size={16} />} title="Modes in Settings…" onPick={() => (done(), window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "modes" })))} />
    </>
  );
}

/** A session's mode, beside its title, when it isn't Standard. */
export function ModeChip({ thread }: { thread: Thread }) {
  const agents = useEngine((s) => s.agents);
  if (!thread.mode || thread.mode === "standard") return null;
  return (
    <span className="lc-mode-chip" title={thread.mode === "creator" ? "Workshop: this session adds to Liner Code, each add-on on a card" : "A mode of yours: its instructions, on this session's model"}>
      <ModeIcon mode={thread.mode} agents={agents} size={14} />
      {modeName(thread.mode, agents)}
    </span>
  );
}

type Guide = { intro: string; details: { h: string; p: string }[]; examples: { h: string; ask: string; expect: string }[] };

/** A mode's guide, opened from its row, on the one dialog (system.tsx): Mode details, or How to use with tasks to copy, picked by two chips. */
function GuideDialog({ name, guide, tab, onTab, onClose, onEdit }: { name: string; guide: Guide; tab: "details" | "how"; onTab: (t: "details" | "how") => void; onClose: () => void; /** One of yours: the way to change it. */ onEdit?: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  // It says Copied for a moment and is ready to be pressed again, as every Copy is.
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(null), MOTION.copied);
    return () => window.clearTimeout(t);
  }, [copied]);
  const panel = useRef<HTMLDivElement>(null);
  const tabWas = useRef(tab);
  useLayoutEffect(() => {
    if (tabWas.current !== tab) freshen([...(panel.current?.children ?? [])]);
    tabWas.current = tab;
  }, [tab]);
  return (
    <Dialog onClose={onClose} title={name} description={guide.intro} width={600} className="lc-mode-guide" cancel={onEdit && "Close"} primary={onEdit && { label: "Edit", onClick: (done) => done(onEdit) }}>
      <div className="lc-mode-tabs" role="tablist" aria-label="Guide sections">
        <Chip role="tab" aria-selected={tab === "details"} on={tab === "details"} onClick={() => onTab("details")}>
          Mode details
        </Chip>
        <Chip role="tab" aria-selected={tab === "how"} on={tab === "how"} onClick={() => onTab("how")}>
          How to use
        </Chip>
      </div>
      <div ref={panel} className="lc-mode-guide-body" role="tabpanel">
        {tab === "details"
          ? guide.details.map((d) => (
              <section key={d.h}>
                <h3>{d.h}</h3>
                <p>{d.p}</p>
              </section>
            ))
          : guide.examples.map((x) => (
              <section key={x.h}>
                <h3>
                  {x.h}
                  {/* The example's chip copies it: "Example task", Copy while you point at it, then Copied. */}
                  <button
                    type="button"
                    className="lc-mode-example l-focus"
                    aria-label={`Copy the example task: ${x.h}`}
                    data-copied={copied === x.h || undefined}
                    onClick={() => void copyText(x.ask).then((ok) => ok && setCopied(x.h))}
                  >
                    <I.notes size={12} />
                    <span data-say="idle">Example task</span>
                    <span data-say="copy">{copied === x.h ? "Copied" : "Copy"}</span>
                  </button>
                </h3>
                <blockquote>{x.ask}</blockquote>
                <p className="lc-mode-expect">Expected output: {x.expect.charAt(0).toLowerCase() + x.expect.slice(1)}</p>
              </section>
            ))}
      </div>
    </Dialog>
  );
}

/**
  One mode's row: its icon, its name and what it is for, and Make default, or that it is. A press on the row opens its guide: Mode details, How to
  use and, for one of yours, Edit.
*/
function ModeRow({ id, name, note, icon, guide, isDefault, onDefault, onEdit }: { id: SessionMode; name: string; note: string; icon: ReactNode; guide: Guide; isDefault: boolean; onDefault: () => void; onEdit?: () => void }) {
  const [open, setOpen] = useState<"details" | "how" | null>(null);
  return (
    <>
      <SettingRow title={name} note={note} lead={icon} words={`mode details how to use make default ${id}`}>
        {isDefault ? <span className="lc-st-fact">Default</span> : <SmallButton label={`Make ${name} the default for new sessions`} onClick={onDefault}>Make default</SmallButton>}
        <button type="button" className="lc-st-link l-focus" data-row aria-label={`About ${name}`} aria-haspopup="dialog" onClick={() => setOpen("details")}>
          <I.chevR size={14} />
        </button>
      </SettingRow>
      {open && <GuideDialog name={name} guide={guide} tab={open} onTab={setOpen} onClose={() => setOpen(null)} onEdit={onEdit} />}
    </>
  );
}

/** What a built-in mode is for, in a row's few words; its guide says the rest. */
const BUILTIN_SAID: Record<"standard" | "creator", string> = { standard: "Code, files and commands.", creator: "Builds panels and apps for Liner." };

/** Settings › Agents and modes, Modes: the built-in ones, yours (each of your agents, laid over whichever model you pick), and a way to make one with the agent. */
export function ModesPlace({ onAgent, onClose }: { onAgent: (agent?: AgentProfile) => void; onClose: () => void }) {
  const agents = useEngine((s) => s.agents);
  const now = useEngine((s): SessionMode => s.settings.defaultMode ?? "standard");
  // Said once it is kept: a save that failed says only that it failed.
  const setDefault = (m: SessionMode) => void rpc("settings.save", { defaultMode: m }).then(() => toast(`${modeName(m, agents)} is the new task default`)).catch(fail);
  return (
    <Section title="Modes" anchor="modes">
      {BUILTIN_MODES.map((m) => (
        <ModeRow key={m.id} id={m.id} name={m.name} note={BUILTIN_SAID[m.id as "standard" | "creator"] ?? m.blurb} icon={<ModeIcon mode={m.id} agents={agents} size={18} />} guide={{ ...m, details: [{ h: "What it is for", p: m.blurb }, ...m.details] }} isDefault={now === m.id} onDefault={() => setDefault(m.id)} />
      ))}
      {customs(agents).map((a) => (
        <ModeRow
          key={a.id}
          id={`agent:${a.id}`}
          name={a.name}
          note="Its instructions, on any model."
          icon={<ModeIcon mode={`agent:${a.id}`} agents={agents} size={18} />}
          guide={{
            intro: `Pick ${a.name} beside the project when you start a session. The model is still yours to choose.`,
            details: [
              ...(a.role ? [{ h: "What it is for", p: a.role }] : []),
              { h: "What it gives the model", p: `Its instructions${a.skills?.length ? `, ${a.skills.length} skill${a.skills.length === 1 ? "" : "s"}` : ""}${a.contextFiles?.length ? ` and ${a.contextFiles.length} context file${a.contextFiles.length === 1 ? "" : "s"}` : ""}, on top of whichever model the session runs. It's one of your agents in Settings › Agents and modes, where you change them.` },
              { h: "Its instructions", p: a.soul.length > 900 ? `${a.soul.slice(0, 900)}…` : a.soul || "None yet." },
              { h: "Its id", p: `agent:${a.id}` },
            ],
            examples: [{ h: "Start one", ask: `In ${a.name} mode: `, expect: "A session that works the way its instructions say. Permissions still decide what it may do." }],
          }}
          isDefault={now === `agent:${a.id}`}
          onDefault={() => setDefault(`agent:${a.id}`)}
          onEdit={() => onAgent(a)}
        />
      ))}
      <ActionRow
        title="Your own mode"
        note="An agent helps you write it."
        words="let the agent help me make one custom"
        lead={<I.plus size={18} />}
        action="Make one"
        onAct={() => {
          onClose();
          void startCreator({ title: "Make a mode", text: "Help me make a mode of my own for Liner Code. Ask me what it's for and how the model should work in it, then add it with mode_add." });
        }}
      />
    </Section>
  );
}
