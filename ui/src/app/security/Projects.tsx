/*
  Liner Security: Projects (board G). One table of the folders Liner Code knows, so a project's facts read as one row,
  each column named above its values: open problems as a thin bar, the last scan (by its kind's name, contracts
  scanName), What to protect (its SECURITY.md), the quick checks, and Scan (Start a scan for that folder). A row opens in
  place to two tiles: the areas What to protect names with a dot per open problem in each ("Open in your editor" opens
  the file), and its scans with who scans and who double-checks them. Tabs narrow the list (All, With open problems,
  Never scanned); Add a project is the app's own folder picker, added through security.project.add (the same words as
  the Code sidebar's). A project never scanned shows its Scan at all times, since that is what it wants; the
  others show theirs on hover, keyboard focus and when open. Builder U1.
*/
import { useEffect, useMemo, useRef, useState } from "react";
import type { ScanRecord, SecurityFinding, SecurityProject } from "@contracts";
import { FRAME_CHANGED, SEVERITIES, scanName } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "../bridge";
import { rpc, saidBy, useEngine } from "../engine";
import { I, MARK_WORD, ModelMark, StepMark, type StepState } from "../icons";
import { PaneField, PaneNote, PaneTool } from "../Pane";
import { Unfold } from "../ui";
import { modelLabel, plural, providerLabel, shortName, toolMarkOf } from "../model";
import { ProjectTile } from "../SideCards";
import { useSec } from "./data";
import { CountTabs, PageTop, SevBar, toolName } from "./parts";
import { addSecurityFolder, goSecurity, useSecurityProjects } from "./store";
import { shortPath, when, whenShort } from "./when";
import "./overview.css";

type Tab = "all" | "open" | "never";
const neverScanned = (p: SecurityProject) => !p.lastScan && !p.checks;

export function Projects({ sidebar, onSidebar, projectId }: { sidebar: boolean; onSidebar: () => void; /** The card open, when one is. */ projectId?: string }) {
  const { data: everyOne, error, reload } = useSec("security.projects", {});
  // Never the Demo's Sample project (store.ts useSecurityProjects).
  const { hidden } = useSecurityProjects();
  const data = useMemo(() => everyOne?.filter((p) => !hidden(p.projectId)) ?? null, [everyOne, hidden]);
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null | undefined>(projectId);
  const find = useRef<HTMLInputElement>(null);
  const list = data ?? [];
  // With nothing asked for, the first project with something open starts open, as on board G.
  const shown = open === undefined ? (list.find((p) => p.open > 0)?.projectId ?? null) : open;
  useEffect(() => setOpen(projectId), [projectId]);

  const counts = { all: list.length, open: list.filter((p) => p.open > 0).length, never: list.filter(neverScanned).length };
  const q = (query ?? "").trim().toLowerCase();
  const rows = list.filter((p) => (tab === "all" || (tab === "open" ? p.open > 0 : neverScanned(p))) && (!q || p.name.toLowerCase().includes(q) || p.path.toLowerCase().includes(q)));

  const add = async () => {
    const id = await addSecurityFolder(hidden);
    if (!id) return;
    reload();
    setTab("all");
    setOpen(id);
  };

  return (
    <div className="ls-page">
      <PageTop title="Projects" sidebar={sidebar} onSidebar={onSidebar}>
        <button type="button" className="lc-btn l-focus" data-size="sm" onClick={() => void add()}>
          Add a project
        </button>
      </PageTop>
      <div className="ls-scroll">
        <div className="lo-col lo-col-g" data-loading={data === null || undefined}>
          <h2 className="lo-h1">{data ? plural(list.length, "project") : "Projects"}</h2>
          <p className="lo-sub">The folders you work on in Liner Code. Open one to see what its scans found and what it protects.</p>
          <div className="lo-tabs">
            <CountTabs<Tab>
              value={tab}
              onChange={setTab}
              label="Which projects"
              tabs={[
                { value: "all", label: "All", count: counts.all },
                { value: "open", label: "With open problems", count: counts.open },
                { value: "never", label: "Never scanned", count: counts.never },
              ]}
            />
          </div>
          {/* The find field right above the list it searches, at its width, as on Problems and in a scan's Found panel (board 6,
              FACES-32: the top row keeps the title and the one action). Always there, the panel's own (PaneField); Escape empties it. */}
          <PaneField className="lo-find" icon={<I.search size={14} />}>
            <input ref={find} value={query ?? ""} placeholder="Find a project" aria-label="Find a project" onChange={(e) => setQuery(e.target.value || null)} onKeyDown={(e) => e.key === "Escape" && query && (e.preventDefault(), setQuery(null))} />
          </PaneField>
          {error && !data ? (
            <PaneNote icon={<I.folder size={16} />} title="The projects didn't load">{error}</PaneNote>
          ) : data && !list.length ? (
            <PaneNote icon={<I.folder size={16} />} title="No projects yet">Add a folder you work on, then scan it. Add a project is at the top.</PaneNote>
          ) : data && !rows.length ? (
            <PaneNote icon={<I.search size={16} />} title={q ? `No project matches “${query?.trim()}”` : tab === "open" ? "No project has anything open" : "Every project has been scanned"} />
          ) : (
            <div className="ls-card lo-ptable" role="table" aria-label="Projects">
              <div className="lo-tr lo-th" role="row">
                <span className="lo-td" role="columnheader">Project</span>
                <span className="lo-td" role="columnheader">Open problems</span>
                <span className="lo-td" role="columnheader">Last scan</span>
                <span className="lo-td lo-td-tm" role="columnheader">What to protect</span>
                <span className="lo-td lo-td-fc" role="columnheader">Quick checks</span>
                <span className="lo-td lo-td-act" role="columnheader"><span className="l-sr-only">Actions</span></span>
              </div>
              {rows.map((p) => <ProjectRow key={p.projectId} p={p} open={p.projectId === shown} onToggle={() => setOpen(p.projectId === shown ? null : p.projectId)} />)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
  One folder as a row of the table: its name, open problems as a thin bar and a count, the last scan, What to protect and
  the quick checks, each short enough for its column; Scan and the open chevron at the end, shown on hover, on keyboard
  focus and on the open row (a project never scanned shows its Scan always). A click anywhere on it opens it in
  place, with its areas and its scans under it in the same box.
*/
function ProjectRow({ p, open, onToggle }: { p: SecurityProject; open: boolean; onToggle: () => void }) {
  const never = neverScanned(p);
  const found = p.checks?.results.reduce((n, r) => n + (r.state === "found" ? r.count : 0), 0) ?? 0;
  const checked = p.checks?.results.some((r) => r.state === "clean" || r.state === "found");
  const last = p.lastScan ? `${scanName(p.lastScan)} · ${whenShort(p.lastScan.finishedAt ?? p.lastScan.startedAt)}` : "";
  const model = p.threatModel.exists ? `${p.threatModel.file} · ${plural(p.threatModel.areas.length, "area")}` : "";
  return (
    <div className="lo-tr-wrap" data-open={open || undefined} data-never={never || undefined} role="rowgroup">
      <div className="lo-tr" role="row" onClick={(e) => !(e.target as HTMLElement).closest(".lo-scan") && onToggle()}>
        <span className="lo-td lo-td-name" role="cell">
          <button type="button" className="lo-pname l-focus" aria-expanded={open} aria-label={`${p.name}, ${open ? "shut" : "open"} it`} title={`${p.name}\n${p.path}`} onClick={(e) => (e.stopPropagation(), onToggle())}>
            {/* The project's one mark, as in the sidebar and on Overview: its tile, not a folder icon. */}
            <ProjectTile id={p.projectId} name={p.name} />
            <span className="lo-tl1">
              <b className="lo-ell">{p.name}</b>
              {open && <small className="lo-mono lo-ell">{shortPath(p.path, 40)}</small>}
            </span>
          </button>
        </span>
        <span className={never ? "lo-td lo-ell" : "lo-td"} role="cell">
          {never ? (
            <span className="lo-q">Never scanned</span>
          ) : (
            <span className="lo-pf" data-quiet={!p.open || undefined}>
              <SevBar counts={p.bySeverity} width={64} />
              <b>{p.open}</b>
            </span>
          )}
        </span>
        <span className="lo-td lo-ell" role="cell" title={last || undefined}>{last || <span className="lo-q">Never</span>}</span>
        <span className="lo-td lo-td-tm lo-ell" role="cell" title={model || undefined}>
          {p.threatModel.exists ? (
            <>
              <span className="lo-mono">{p.threatModel.file}</span> · {plural(p.threatModel.areas.length, "area")}
            </>
          ) : (
            <span className="lo-q">None yet</span>
          )}
        </span>
        <span className="lo-td lo-td-fc lo-ell" role="cell">{!p.checks || !checked ? <span className="lo-q">Not run</span> : found ? `${found} found` : <span className="lo-stt" data-tone="ok">None found</span>}</span>
        <span className="lo-td lo-td-act" role="cell">
          {/* The one look of a row's action (the wash button); a project never scanned says so in its Last scan cell. */}
          <button type="button" className="lc-btn lo-scan l-focus" data-size="sm" aria-label={`Scan ${p.name}`} onClick={() => goSecurity({ kind: "start", projectId: p.projectId })}>
            Scan
          </button>
          <span className="lo-chev" aria-hidden><I.chevD size={14} /></span>
        </span>
      </div>
      <Unfold open={open}>
        <div className="lo-tr-in" role="row">
          <Inside p={p} />
        </div>
      </Unfold>
    </div>
  );
}

/** The open card's two tiles: What to protect's areas with what is open in each, and the scans with who scans and who double-checks them. */
function Inside({ p }: { p: SecurityProject }) {
  const { data: findings } = useSec("security.findings.list", { projectId: p.projectId }, ["findings"]);
  const providers = useEngine((s) => s.providers);
  const all = findings ?? [];
  const open = all.filter((f) => f.state === "open");
  const areas = p.threatModel.areas;
  const inArea = (name: string) => open.filter((f) => f.area?.trim().toLowerCase() === name.trim().toLowerCase());
  const outside = open.filter((f) => !areas.some((a) => a.name.trim().toLowerCase() === f.area?.trim().toLowerCase()));
  const readFile = () => bridge.openIn(`${p.path.replace(/\/$/, "")}/${p.threatModel.file}`, "editor");

  // Who runs its scans: each reader once ("scans"), then the double-checks ("double-checks").
  const who = useMemo(() => {
    const rows: { ref: string; word: string }[] = [];
    for (const r of p.readers) if (r !== "free checks" && !rows.some((x) => x.ref === r)) rows.push({ ref: r, word: "scans" });
    for (const s of p.scans) if (s.secondLook && !rows.some((x) => x.ref === s.secondLook)) rows.push({ ref: s.secondLook, word: "double-checks" });
    return rows;
  }, [p.readers, p.scans]);

  const [editingMd, setEditingMd] = useState(false);
  const [mdText, setMdText] = useState("");
  const [mdSaving, setMdSaving] = useState(false);
  // The file's revision when the editor read it, and the newer text when a save found it changed (a scan's answers, your
  // own editor): Save never writes over what it didn't show you.
  const mdRev = useRef("");
  const [mdTheirs, setMdTheirs] = useState<{ text: string; rev: string } | null>(null);
  const openInlineEditor = async () => {
    try {
      const r = await rpc("security.model.text", { projectId: p.projectId });
      mdRev.current = r.rev;
      setMdTheirs(null);
      setMdText(r.text || `# What to protect in ${p.name}\n\n## Areas\n\n### Sign-in and sessions\n- Where people sign in, the tokens they get, and how long a session lasts.\n\n### Data and storage\n- What is saved, who may read or change it.\n`);
      setEditingMd(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };
  /** `base`: "Keep mine", written on the newer text the refusal brought (still refused if it moves on again). */
  const saveInlineEditor = async (base = mdRev.current) => {
    setMdSaving(true);
    try {
      await rpc("security.model.write", { projectId: p.projectId, text: mdText, base });
      toast.success(`Saved ${p.threatModel.file}`);
      setMdTheirs(null);
      setEditingMd(false);
    } catch (e) {
      // Changed since it was read: your text stays in the box, nothing is overwritten, and you choose. When the new text
      // can't be read, there is nothing to load over yours: the Save row stays, and the next Save is refused and reads again.
      if (saidBy(e).startsWith(FRAME_CHANGED)) return void rpc("security.model.text", { projectId: p.projectId }).then((r) => setMdTheirs({ text: r.text, rev: r.rev }), () => toast.error(`${p.threatModel.file} changed since you opened it and couldn't be read again`, { description: "Your text is still here, not saved." }));
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setMdSaving(false);
    }
  };
  const loadTheirs = () => {
    if (!mdTheirs) return;
    mdRev.current = mdTheirs.rev;
    setMdText(mdTheirs.text);
    setMdTheirs(null);
  };

  return (
    <div className="lo-ptiles">
      <div className="lo-ptile">
        <div className="ls-blkh">
          What to protect
          <span className="lo-q lo-mono lo-file">{p.threatModel.file}</span>
          <button type="button" className="lo-lk l-focus" onClick={() => (editingMd ? setEditingMd(false) : void openInlineEditor())}>
            {editingMd ? "Close editor" : p.threatModel.exists ? `Edit ${p.threatModel.file}` : `Draft ${p.threatModel.file}`}
          </button>
          {/* Open in your editor is the open-elsewhere icon, as at the end of a file's row in Changes. */}
          {p.threatModel.exists && <PaneTool label={`Open ${p.threatModel.file} in your editor`} icon={<I.external size={16} />} onClick={readFile} />}
        </div>
        {editingMd ? (
          <div className="lo-md">
            <textarea
              className="lc-input lc-mono"
              rows={10}
              aria-label={`Edit ${p.threatModel.file}`}
              value={mdText}
              onChange={(e) => setMdText(e.target.value)}
            />
            {mdTheirs ? (
              <div className="lo-md-acts" role="alert">
                <span className="lo-q lo-md-clash">{p.threatModel.file} changed since you opened it. Your text is still here, not saved.</span>
                <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" disabled={mdSaving} onClick={loadTheirs}>
                  Load its new text
                </button>
                <button type="button" className="lc-btn l-focus" data-kind="accent" data-size="sm" disabled={mdSaving} onClick={() => void saveInlineEditor(mdTheirs.rev)}>
                  Keep mine
                </button>
              </div>
            ) : (
              <div className="lo-md-acts">
                <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" disabled={mdSaving} onClick={() => setEditingMd(false)}>
                  Cancel
                </button>
                <button type="button" className="lc-btn l-focus" data-kind="accent" data-size="sm" disabled={mdSaving} onClick={() => void saveInlineEditor()}>
                  {mdSaving ? "Saving…" : `Save ${p.threatModel.file}`}
                </button>
              </div>
            )}
          </div>
        ) : !p.threatModel.exists ? (
          <p className="lo-q lo-tilep">No {p.threatModel.file} yet. Draft it here, or let the first full scan propose one.</p>
        ) : (
          <>
            {areas.map((a) => (
              <AreaRow key={a.name} name={a.name} line={a.line} found={findings ? inArea(a.name) : null} count={a.open} />
            ))}
            {outside.length > 0 && <AreaRow name="Outside the areas" found={outside} count={outside.length} />}
          </>
        )}
      </div>
      <div className="lo-ptile">
        <div className="ls-blkh">Scans</div>
        {p.scans.length ? p.scans.map((s) => <ScanRow key={s.id} s={s} found={all.filter((f) => f.scan === s.id)} />) : <p className="lo-q lo-tilep">Not scanned yet.</p>}
        <div className="ls-blkh lo-sp2">Who scans it</div>
        {who.length ? (
          who.map((w) => {
            const ref = w.ref.replace(/^@/, "");
            const model = shortName(modelLabel(ref, providers));
            const tool = toolName(providerLabel(ref, providers));
            return (
              <div key={w.ref} className="lo-prow">
                <span className="lo-grow lo-wm">
                  <ModelMark kind={toolMarkOf(ref.split(":")[0])} size={14} />
                  <span className="lo-ell">{model && toolName(model) !== tool ? `${tool} · ${model}` : tool}</span>
                </span>
                <span className="lo-q">{w.word}</span>
              </div>
            );
          })
        ) : (
          <p className="lo-q lo-tilep">{p.readers.includes("free checks") ? "Only the quick checks so far, no AI." : "Nobody yet. Start a scan picks who scans it."}</p>
        )}
      </div>
    </div>
  );
}

/** An area and what is open in it: a dot per open problem in its severity's colour, worst first, and the count. */
function AreaRow({ name, line, found, count }: { name: string; line?: string; found: SecurityFinding[] | null; count: number }) {
  const n = found?.length ?? count;
  const squares = (found ?? []).slice().sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity)).slice(0, 8);
  return (
    <div className="lo-prow" title={line || undefined}>
      <span className="lo-grow lo-ell">{name}</span>
      {n > 0 ? (
        <>
          <span className="lo-dots" aria-hidden>
            {squares.map((f) => (
              <i key={f.id} data-tone={f.severity} />
            ))}
          </span>
          <span>{n} open</span>
        </>
      ) : (
        <span className="lo-q">Nothing open</span>
      )}
    </div>
  );
}

/** A scan's mark in the list of its scans, as every list of steps draws it (StepMark): working, a ring while it waits on you or after you stopped it (stopped by you is not a failure, as the scan's own screen says it), a cross only when it failed, else the tick. */
const scanStep = (s: ScanRecord): StepState => (s.state === "running" ? "working" : s.state === "asking" ? "waiting" : s.state === "stopped" ? "skipped" : s.state === "failed" ? "failed" : "done");

/** One of its scans: its state mark, its name, when, and what came of it ("2 new problems", "1 new, fixed", "1 new, not a problem"). Opens its session. */
function ScanRow({ s, found }: { s: ScanRecord; found: SecurityFinding[] }) {
  const at = s.finishedAt ?? s.startedAt;
  const ago = when(at);
  // What it found new (counts.fresh), as the sidebar and the scan's own screen count it; ", fixed" or ", not a problem" once every one of them is.
  const fate = found.length && found.length === s.counts.fresh ? (found.every((f) => f.state === "dismissed") ? "not a problem" : found.every((f) => f.state === "fixed") ? "fixed" : "") : "";
  // Worded as the sidebar's rows word a scan: Working, Needs you, Stopped, Ran into a problem, else what it found ("1 new, fixed").
  const res = s.state === "running" ? MARK_WORD.working : s.state === "asking" ? MARK_WORD.needs : s.state === "stopped" ? "Stopped" : s.state === "failed" ? MARK_WORD.problem : s.counts.fresh ? (fate ? `${s.counts.fresh} new, ${fate}` : plural(s.counts.fresh, "new problem")) : "Nothing new";
  const body = (
    <>
      <StepMark state={scanStep(s)} size={14} label={s.state === "stopped" ? "Stopped" : res} />
      <span className="lo-grow lo-ell">{scanName(s)}</span>
      <span className="lo-q lo-when">{ago}</span>
      <span className="lo-res">{res}</span>
    </>
  );
  return s.threadId ? (
    <button type="button" className="lo-prow lo-prow-go l-focus" onClick={() => goSecurity({ kind: "scan", threadId: s.threadId! })} aria-label={`${scanName(s)}, ${ago}: ${res}. Open the scan`}>
      {body}
    </button>
  ) : (
    <div className="lo-prow">{body}</div>
  );
}
