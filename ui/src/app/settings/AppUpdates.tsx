/*
  Updates in Settings, in three places: Liner Code's own version and the one thing to do about it (About, Version), how it and the agent tools update
  (Maintenance, Updates), and each tool's version, a page inside Maintenance.
*/
import { useState, type ReactNode } from "react";
import type { AppUpdate, ToolUpdate, UpdateMode } from "@contracts";
import { updateModes } from "@contracts";
import { StreamedMarkdown } from "@liner/pro/ai-kit/streamed";
import { bridge, isNative } from "../bridge";
import { useEngine } from "../engine";
import { ModelMark } from "../icons";
import { markOf, plural, since } from "../model";
import * as os from "../os";
import { Badge, LookAgain } from "../ui";
import { appHasNews, sizeOf, updates } from "../Updates";
import { ActionRow, FactRow, Mono, OpenRow, Row, Section, SettingChoice, SmallButton } from "./parts";
import { VERSIONS_PAGE } from "./places";
import { orList, UPDATED_TOOLS } from "./tools";
import { toolsRow } from "./upkeep";
import "./maintenance.css";

/** Looking for new versions now, whoever asked. */
function useLooking() {
  const checking = useEngine((x) => x.updates.checking);
  const [looking, setLooking] = useState(false);
  const look = async () => {
    setLooking(true);
    await updates.check();
    setLooking(false);
  };
  return { busy: looking || checking, look: () => void look() };
}
const LookButton = () => {
  const { busy, look } = useLooking();
  return <LookAgain looking={busy} onLook={look} />;
};

/* ---------- About: Liner Code's version ---------- */

export function VersionSection() {
  const u = useEngine((x) => x.updates);
  const s = useEngine((x) => x.settings);
  const a = u.app;
  return (
    <Section title="Version" anchor="version">
      <AppRow a={a} looked={u.checkedAt} off={updateModes(s).app === "off"} />
      {appHasNews(a) && a.notes && (
        <Row below title={`What's new in ${a.latest}`}>
          <div className="lc-up-notes">
            <StreamedMarkdown className="lc-md" text={a.notes.replace(/^\s*#+\s*(what'?s new|changes|changelog|release notes)\b.*\n+/i, "")} animate={false} />
          </div>
        </Row>
      )}
      {a.repo ? (
        <ActionRow title="Releases" note="Every version, on GitHub." words={`github.com/${a.repo} release releases`} action="Open" onAct={() => bridge.openExternal(`https://github.com/${a.repo}/releases`)} />
      ) : (
        <FactRow title="Releases" note="This copy was built without a place to look." />
      )}
    </Section>
  );
}

/** Liner Code itself: the version you have, how it stands, and the one thing to do about it. */
function AppRow({ a, looked, off }: { a: AppUpdate; looked?: number; off: boolean }) {
  const native = isNative();
  const news = appHasNews(a);
  const page = a.url && <SmallButton onClick={() => bridge.openExternal(a.url!)}>Release page</SmallButton>;
  const last = looked ? ` Looked ${since(looked)}.` : "";
  let note: ReactNode = !a.repo ? "Built without a place to look." : off ? `Updates are off.${last}` : a.state === "idle" ? "Hasn't looked yet." : `Up to date.${last}`;
  let control: ReactNode = null;
  if (a.state === "failed") {
    note = <span role="alert">{a.error}</span>;
    if (a.stuck) control = page;
    else if (news && a.can === "install")
      control = (
        <SmallButton main onClick={updates.download}>
          Try again
        </SmallButton>
      );
  } else if (a.state === "downloading") {
    note = `Downloading ${Math.round((a.progress ?? 0) * 100)}%${a.size ? ` of ${sizeOf(a.size)}` : ""}, then checking it.`;
    control = (
      <span className="lc-up-bar" role="progressbar" aria-label="Download" aria-valuenow={Math.round((a.progress ?? 0) * 100)}>
        <i style={{ transform: `scaleX(${a.progress ?? 0})` }} />
      </span>
    );
  } else if (a.state === "ready") {
    note = `${a.latest} is ready. It goes in when you ${native ? "quit" : "restart"}.`;
    if (native)
      control = (
        <SmallButton main onClick={() => void updates.restart()}>
          Restart to update
        </SmallButton>
      );
  } else if (a.state === "available") {
    if (a.can === "install") {
      note = `${a.latest} is out${a.size ? `, ${sizeOf(a.size)}` : ""}.`;
      control = (
        <SmallButton main onClick={updates.download}>
          Download
        </SmallButton>
      );
    } else {
      note = <span className="lc-st-whole">{a.can === "source" ? `${a.latest} is out. This copy runs from source: pull and build it to update.` : a.can === "manual" ? `${a.latest} is out. Download the new one from the release page.` : a.can === "translocated" ? `${a.latest} is out. Move Liner Code to Applications first, so it can update itself.` : `${a.latest} is out. Liner Code can't write to its folder, so get it from the release page.`}</span>;
      control = page;
    }
  }
  return (
    <Row title={`Liner Code ${a.current}`} note={note} words="version update updates upgrade new">
      {a.state !== "downloading" && a.state !== "ready" && <LookButton />}
      {control}
    </Row>
  );
}

/* ---------- Maintenance: how they update ---------- */

const HINTS: Record<"app" | "tools", Record<UpdateMode, string>> = {
  app: { auto: "Goes in when you quit or restart", notify: "Says so on Home", off: "Look again still looks" },
  tools: { auto: "Once no session uses the tool", notify: "Says so on Home", off: "Look again still looks" },
};
const modesOf = (of: "app" | "tools") => [
  { value: "auto" as const, label: "Automatic", hint: HINTS[of].auto },
  { value: "notify" as const, label: "Ask me", hint: HINTS[of].notify },
  { value: "off" as const, label: "Never", hint: HINTS[of].off },
];

export function UpdatesSection({ onVersions }: { onVersions: () => void }) {
  const tools = useEngine((x) => x.updates.tools);
  const row = toolsRow(tools);
  return (
    <Section title="Updates" anchor="updates">
      <SettingChoice<UpdateMode> title="Liner Code" note="New versions of the app." words="update upgrade version release automatic just tell me off" keys="updateApp" read={(s) => updateModes(s).app} options={modesOf("app")} />
      <SettingChoice<UpdateMode> title="Agent tools" note="Never while a session uses one." words="update upgrade version claude codex opencode hermes grok automatic just tell me off" keys="updateTools" read={(s) => updateModes(s).tools} options={modesOf("tools")} />
      <OpenRow title="Tool versions" note={row.title.endsWith(".") ? row.title : `${row.title}.`} to={VERSIONS_PAGE} value={row.due.length || undefined} onOpen={onVersions} />
    </Section>
  );
}

/* ---------- A page inside Maintenance: each tool's version ---------- */

export function ToolVersions() {
  const u = useEngine((x) => x.updates);
  const tools = toolsRow(u.tools);
  return (
    <Section title="Agent tools" note="Each uses its own updater, while no session works on it." end={<LookButton />}>
      {tools.due.length > 1 && (
        <ActionRow title={`${tools.due.length} updates ready`} note="A working session updates when it ends." action="Update all" main onAct={() => updates.tool()} />
      )}
      {u.tools.map((t) => (
        <ToolRow key={t.id} t={t} />
      ))}
      {!u.tools.length && <FactRow title="No agent tools yet" note={<span className="lc-st-whole">{u.checkedAt ? `None of the tools Liner Code keeps up to date, ${orList(UPDATED_TOOLS)}, is on ${os.here}. Install one in Agent tools.` : "They show here after the first look."}</span>} />}
    </Section>
  );
}

function ToolRow({ t }: { t: ToolUpdate }) {
  const fresh = t.state === "available" || t.state === "waiting" || t.state === "updating" || t.state === "failed";
  const cmd = t.command ? <Mono>{t.command}</Mono> : null;
  const note: ReactNode =
    t.state === "available" ? (
      <>
        {t.latest} is out. {cmd}
      </>
    ) : t.state === "waiting" ? (
      `Waits for the ${plural(t.busy ?? 1, "session")} working on it.`
    ) : t.state === "updating" ? (
      t.step ? <span className="lc-mono lc-up-step">{t.step}</span> : <>Running {cmd}</>
    ) : t.state === "updated" ? (
      `Updated from ${t.from}${t.at ? ` ${since(t.at)}` : ""}. Sessions pick it up next turn.`
    ) : t.state === "failed" ? (
      <span role="alert">{t.error}</span>
    ) : t.error ? (
      <span className="lc-st-whole">{t.error}</span>
    ) : (
      <>Up to date. {cmd}</>
    );
  return (
    <Row lead={<ModelMark kind={markOf(`${t.id}:`)} size={18} />} title={`${t.label}${t.current ? ` ${t.current}` : ""}${fresh && t.latest && t.latest !== t.current ? ` → ${t.latest}` : ""}`} note={note}>
      {(t.state === "available" || t.state === "failed") && (
        <SmallButton label={`${t.state === "failed" ? "Try again" : "Update"}: ${t.label}`} onClick={() => updates.tool(t.id)}>
          {t.state === "failed" ? "Try again" : "Update"}
        </SmallButton>
      )}
      {/* An update is a thing at work: the state mark, with how far the updater has got when it says. */}
      {t.state === "updating" && <Badge tone="neutral" mark="working">{t.progress === undefined ? "Updating" : `Updating, ${Math.round(t.progress * 100)}%`}</Badge>}
      {t.state === "waiting" && <span className="lc-st-fact">Waiting</span>}
      {t.state === "updated" && <span className="lc-st-fact">Updated</span>}
    </Row>
  );
}
