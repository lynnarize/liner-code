/*
  Modes: how the agent works in a session, picked when it starts and fixed for its life.
  Standard is everyday work. Workshop changes Liner Code itself through
  conversation: the agent makes connections, panels and apps, each asked for on a card. A custom mode
  is one of your named agents, laid over whichever model the session runs: named agents are only ever
  a way to give a model instructions.

  Here: the rows Home's + menu opens, the chip beside a session's title, Settings › Modes,
  and the one way into a Workshop session from anywhere.
*/
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { AgentProfile, SessionMode, Thread } from "@contracts";
import { BUILTIN_MODES, modeName, startOf } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { openSession } from "./Addon";
import { getState, rpc, useEngine } from "./engine";
import { Glyph, I } from "./icons";
import { copyText, Row, Sep, Tag } from "./ui";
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
    <div className="lc-mode-menu">
      {BUILTIN_MODES.map((m) => (
        <Row key={m.id} keepIcon icon={<ModeIcon mode={m.id} agents={agents} size={16} />} title={m.name} note={m.id === "creator" ? "Add connections, panels and apps to Liner Code" : "Everyday work on your code"} on={value === m.id} onPick={() => (onPick(m.id), done())} />
      ))}
      {customs(agents).map((a) => (
        <Row key={a.id} keepIcon icon={<ModeIcon mode={`agent:${a.id}`} agents={agents} size={16} />} title={a.name} note={`Its instructions, on the model you pick${a.role ? ` · ${a.role}` : ""}`} on={value === `agent:${a.id}`} onPick={() => (onPick(`agent:${a.id}`), done())} />
      ))}
      <Sep />
      <Row icon={<I.sliders size={16} />} title="Modes in Settings…" onPick={() => (done(), window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "modes" })))} />
    </div>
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

/** A mode's guide, opened from its card, on the one dialog (system.tsx): Mode details, or How to use with tasks to copy, picked by two chips. */
function GuideDialog({ name, guide, tab, onTab, onClose }: { name: string; guide: Guide; tab: "details" | "how"; onTab: (t: "details" | "how") => void; onClose: () => void }) {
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
    <Dialog onClose={onClose} title={name} description={guide.intro} width={600} className="lc-mode-guide">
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
  One mode's card: its name, badge, what it's for; Mode details and How to use open its guide; "Make
  default" at its foot makes it the default for new sessions. Every card is a plain card: the default one
  says so in its badge, as quietly as the others say Built-in. Only a mode of yours shows its id, the name
  of its file; a built-in one's (Workshop's is still `creator`) means nothing to you.
*/
function ModeCard({ id, name, badge, blurb, guide, isDefault, onDefault, showId, end }: { id: string; name: string; badge: string; blurb: string; guide: Guide; isDefault: boolean; onDefault: () => void; showId?: boolean; end?: ReactNode }) {
  const [open, setOpen] = useState<"details" | "how" | null>(null);
  return (
    <article className="lc-mode-card" data-default={isDefault || undefined} aria-label={name}>
      <header>
        <b>{name}</b>
        <Tag tone={isDefault ? "muted" : "neutral"}>{isDefault ? "Default" : badge}</Tag>
        {showId && <code>{id}</code>}
      </header>
      <p>{blurb}</p>
      <footer>
        <button type="button" className="lc-mode-link l-focus" onClick={() => setOpen("details")}>
          Mode details
        </button>
        <button type="button" className="lc-mode-link l-focus" onClick={() => setOpen("how")}>
          How to use
        </button>
        {end}
        <span className="lc-grow" />
        {!isDefault && (
          <button type="button" className="lc-mode-link l-focus" aria-label={`Make ${name} the default for new sessions`} onClick={onDefault}>
            Make default
          </button>
        )}
      </footer>
      {open && <GuideDialog name={name} guide={guide} tab={open} onTab={setOpen} onClose={() => setOpen(null)} />}
    </article>
  );
}

/** Settings › Modes: the built-in ones, yours, and a way to make one with the agent. */
export function ModesPlace({ onAgent, onClose }: { onAgent: (agent?: AgentProfile) => void; onClose: () => void }) {
  const agents = useEngine((s) => s.agents);
  const current = useEngine((s) => s.settings.defaultMode ?? "standard");
  const setDefault = (m: SessionMode) => void rpc("settings.save", { defaultMode: m }).then(() => toast(`${modeName(m, agents)} is the new task default`)).catch(fail);
  const mine = customs(agents);
  return (
    <div className="lc-modes">
      <span className="lc-modes-k">Built-in</span>
      <div className="lc-modes-grid">
        {BUILTIN_MODES.map((m) => (
          <ModeCard key={m.id} id={m.id} name={m.name} badge="Built-in" blurb={m.blurb} guide={m} isDefault={current === m.id} onDefault={() => setDefault(m.id)} />
        ))}
      </div>
      <span className="lc-modes-k">Custom</span>
      {mine.length > 0 && (
        <div className="lc-modes-grid">
          {mine.map((a) => (
            <ModeCard
              key={a.id}
              id={`agent:${a.id}`}
              name={a.name}
              badge="Custom"
              blurb={a.role || a.soul.split("\n")[0] || "Instructions of your own."}
              guide={{
                intro: `Pick ${a.name} beside the project when you start a session. The model is still yours to choose.`,
                details: [
                  { h: "What it gives the model", p: `Its instructions${a.skills?.length ? `, ${a.skills.length} skill${a.skills.length === 1 ? "" : "s"}` : ""}${a.contextFiles?.length ? ` and ${a.contextFiles.length} context file${a.contextFiles.length === 1 ? "" : "s"}` : ""}, on top of whichever model the session runs. It's one of your agents in Settings › Agents and modes, where you change them.` },
                  { h: "Its instructions", p: a.soul.length > 900 ? `${a.soul.slice(0, 900)}…` : a.soul || "None yet." },
                ],
                examples: [{ h: "Start one", ask: `In ${a.name} mode: `, expect: "A session that works the way its instructions say. Permissions still decide what it may do." }],
              }}
              isDefault={current === `agent:${a.id}`}
              onDefault={() => setDefault(`agent:${a.id}`)}
              showId
              end={
                <button type="button" className="lc-mode-link l-focus" onClick={() => onAgent(a)}>
                  Edit
                </button>
              }
            />
          ))}
        </div>
      )}
      <button
        type="button"
        className="lc-modes-make l-focus"
        onClick={() => {
          onClose();
          void startCreator({ title: "Make a mode", text: "Help me make a mode of my own for Liner Code. Ask me what it's for and how the model should work in it, then add it with mode_add." });
        }}
      >
        <I.plus size={14} />
        Let the agent help me make one
      </button>
    </div>
  );
}
