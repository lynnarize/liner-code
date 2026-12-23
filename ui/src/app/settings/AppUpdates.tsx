/* Settings › About and upkeep › Updates: Liner Code's version and how it updates, then each agent tool's. */
import { useState, type ReactNode } from "react";
import type { AppUpdate, ToolUpdate, UpdateMode } from "@contracts";
import { updateModes } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { StreamedMarkdown } from "@liner/pro/ai-kit/streamed";
import { AppIconPicture } from "../Bend";
import { bridge, isNative } from "../bridge";
import { useEngine } from "../engine";
import { I, ModelMark } from "../icons";
import { markOf, plural, since } from "../model";
import * as os from "../os";
import { Badge, LookAgain } from "../ui";
import { appHasNews, sizeOf, updates } from "../Updates";
import { Row as Field, Section as Group } from "./parts";
import { save } from "./shared";
import { orList, UPDATED_TOOLS } from "./tools";
import { toolsRow } from "./upkeep";
import "./maintenance.css";

const UPDATE_MODES: { value: UpdateMode; label: string }[] = [
  { value: "auto", label: "Automatically" },
  { value: "notify", label: "Just tell me" },
  { value: "off", label: "Off" },
];

export function UpdatesPlace() {
  const u = useEngine((x) => x.updates);
  const s = useEngine((x) => x.settings);
  const [looking, setLooking] = useState(false);
  const a = u.app;
  const busy = looking || u.checking;
  const look = async () => {
    setLooking(true);
    await updates.check();
    setLooking(false);
  };
  const { app: appMode, tools: toolMode } = updateModes(s);
  const tools = toolsRow(u.tools);
  const looked = appMode === "off" && toolMode === "off" ? `Updates are off for Liner Code and the agent tools; Look again still looks${u.checkedAt ? `, last ${since(u.checkedAt)}` : ""}.` : u.checkedAt ? `Looked ${since(u.checkedAt)}, and again every six hours.` : "Looks a few seconds after it opens, then every six hours.";
  return (
    <>
      <Group anchor="updates">
        <AppRow a={a} end={<LookAgain looking={busy} onLook={() => void look()} />} />
        {appHasNews(a) && a.notes && (
          <Field below title={`What's new in ${a.latest}`}>
            <div className="lc-up-notes">
              <StreamedMarkdown className="lc-md" text={a.notes.replace(/^\s*#+\s*(what'?s new|changes|changelog|release notes)\b.*\n+/i, "")} animate={false} />
            </div>
          </Field>
        )}
      </Group>
      <Group title="Updates" note={looked}>
        <Field title="Liner Code" note={appMode === "auto" ? "Downloads a release in the background and checks it; it goes in when you restart or quit." : appMode === "notify" ? "Tells you on Home when a release is out, and you download it." : "Doesn't look for releases. Look again still does."}>
          <Segmented size="sm" value={appMode} onValueChange={(v) => save({ updateApp: v as UpdateMode })} options={UPDATE_MODES} aria-label="Liner Code's updates" />
        </Field>
        <Field title="Releases from" note={a.repo ? <span className="lc-mono">github.com/{a.repo}</span> : "No GitHub repository: this copy was built without one, so it has nowhere to look."}>
          {a.repo && (
            <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => bridge.openExternal(`https://github.com/${a.repo}/releases`)}>
              <I.external size={14} />
              Releases
            </button>
          )}
        </Field>
        <Field title="Agent tools" note={toolMode === "auto" ? "Runs a tool's updater as soon as a new version is out and nothing is working on it." : toolMode === "notify" ? "Tells you on Home when a tool has a new version, and you update it." : "Doesn't look for new versions. Look again still does."}>
          <Segmented size="sm" value={toolMode} onValueChange={(v) => save({ updateTools: v as UpdateMode })} options={UPDATE_MODES} aria-label="The agent tools' updates" />
        </Field>
      </Group>
      <Group title="Agent tools" note="Each tool updates with its own updater, and only while no session is working on it. New models show up with a new version.">
        {u.tools.length ? (
          <>
            <Field lead={tools.marks.length ? <Marks ids={tools.marks.map((t) => t.id)} /> : undefined} title={tools.title} note={tools.note}>
              {tools.due.length > 1 && (
                <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => updates.tool()}>
                  Update all {tools.due.length}
                </button>
              )}
            </Field>
            {u.tools.map((t) => (
              <ToolRow key={t.id} t={t} />
            ))}
          </>
        ) : (
          <Field title="No agent tools yet" note={u.checkedAt ? `None of the tools Liner Code keeps up to date, ${orList(UPDATED_TOOLS)}, is on ${os.here}. Install one in Agent tools.` : "They show here after the first look."} />
        )}
      </Group>
    </>
  );
}

/** A few tools' marks, each on a small round tile, laid over one another. */
function Marks({ ids }: { ids: string[] }) {
  if (!ids.length) return null;
  return (
    <span className="lc-mt-marks" aria-hidden>
      {ids.map((id) => (
        <span key={id} className="lc-mt-mark">
          <ModelMark kind={markOf(`${id}:`)} size={12} />
        </span>
      ))}
    </span>
  );
}

const Ver = ({ from, to }: { from?: string; to?: string }) => (
  <span className="lc-up-ver">
    {from ?? "?"}
    {to && to !== from && (
      <>
        {" "}
        <span className="lc-up-arrow">→</span> {to}
      </>
    )}
  </span>
);

/** Liner Code itself, first on the page: its icon, the version you have, how it stands and the one thing to do about it, then `end`. */
function AppRow({ a, end }: { a: AppUpdate; end: ReactNode }) {
  const native = isNative();
  const news = appHasNews(a);
  const page = a.url && (
    <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => bridge.openExternal(a.url!)}>
      <I.external size={14} />
      Release page
    </button>
  );
  let note: ReactNode = a.repo ? "Up to date" : "Built without a release feed";
  let control: ReactNode = null;
  if (a.state === "failed") {
    note = <span className="lc-up-err">{a.error}</span>;
    if (a.stuck) control = page;
    else if (news && a.can === "install")
      control = (
        <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={updates.download}>
          Try again
        </button>
      );
  } else if (a.state === "downloading") {
    note = `Downloading ${Math.round((a.progress ?? 0) * 100)}%${a.size ? ` of ${sizeOf(a.size)}` : ""}, then checking it`;
    control = (
      <span className="lc-up-bar" role="progressbar" aria-label="Download" aria-valuenow={Math.round((a.progress ?? 0) * 100)}>
        <i style={{ transform: `scaleX(${a.progress ?? 0})` }} />
      </span>
    );
  } else if (a.state === "ready") {
    note = native ? "Downloaded and checked. It goes in when you quit, or now." : "Downloaded and checked. It goes in when the app restarts.";
    if (native)
      control = (
        <button type="button" className="lc-btn" data-kind="accent" data-size="sm" onClick={() => void updates.restart()}>
          Restart to update
        </button>
      );
  } else if (a.state === "available") {
    if (a.can === "install") {
      note = `${a.latest} is out${a.size ? `, ${sizeOf(a.size)}` : ""}.`;
      control = (
        <button type="button" className="lc-btn" data-kind="accent" data-size="sm" onClick={updates.download}>
          <I.download size={14} />
          Download
        </button>
      );
    } else {
      note = a.can === "source" ? `${a.latest} is out. This copy runs from source: pull and build it to update.` : a.can === "manual" ? `${a.latest} is out. Download the new one from the release page.` : a.can === "translocated" ? `${a.latest} is out. Move Liner Code to Applications first, so it can update itself.` : `${a.latest} is out. Liner Code can't write to its folder, so get it from the release page.`;
      control = page;
    }
  } else if (a.state === "idle" && a.repo) note = "Hasn't looked yet";
  return (
    <Field
      lead={
        <span className="lc-up-icon">
          <AppIconPicture finish="white" size={42} />
        </span>
      }
      title={
        <>
          Liner Code <Ver from={a.current} to={news ? a.latest : undefined} /> {a.state === "current" && <Badge tone="ok">Up to date</Badge>}
        </>
      }
      note={a.state === "current" ? (a.publishedAt ? `The latest release, from ${since(a.publishedAt)}` : "The latest release") : note}
    >
      {control}
      {end}
    </Field>
  );
}

function ToolRow({ t }: { t: ToolUpdate }) {
  const fresh = t.state === "available" || t.state === "waiting" || t.state === "updating" || t.state === "failed";
  const cmd = t.command ? <span className="lc-mono">{t.command}</span> : null;
  const note: ReactNode =
    t.state === "available" ? (
      <>{t.latest} is out. Updates with {cmd}</>
    ) : t.state === "waiting" ? (
      `Waits for the ${plural(t.busy ?? 1, "session")} working on it`
    ) : t.state === "updating" ? (
      t.step ? <span className="lc-mono lc-up-step">{t.step}</span> : <>Running {cmd}</>
    ) : t.state === "updated" ? (
      `Updated from ${t.from}${t.at ? ` ${since(t.at)}` : ""}. Sessions on it pick it up on their next turn.`
    ) : t.state === "failed" ? (
      <span className="lc-up-err">{t.error}</span>
    ) : t.error ? (
      t.error
    ) : (
      <>Up to date{cmd && <>, updates with {cmd}</>}</>
    );
  return (
    <Field lead={<span className="lc-st-mark"><ModelMark kind={markOf(`${t.id}:`)} size={16} /></span>} title={<>{t.label} <Ver from={t.current} to={fresh ? t.latest : undefined} /></>} note={note}>
      {(t.state === "available" || t.state === "failed") && (
        <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => updates.tool(t.id)}>
          {t.state === "failed" ? "Try again" : "Update"}
        </button>
      )}
      {/* An update is a thing at work: the state mark, with how far the updater has got when it says. */}
      {t.state === "updating" && <Badge tone="neutral" mark="working">{t.progress === undefined ? "Updating" : `Updating, ${Math.round(t.progress * 100)}%`}</Badge>}
      {t.state === "waiting" && <Badge tone="warn">Waiting</Badge>}
      {t.state === "updated" && <Badge tone="ok">Updated</Badge>}
    </Field>
  );
}
