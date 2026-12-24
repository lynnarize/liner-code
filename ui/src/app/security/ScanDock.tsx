/*
  The scans of pull requests and issues running in the background (started from Inbox's chips; boards ScanDone and the pill),
  mounted once in App.tsx at the window's bottom right, lifted above the message box when one is there. One scan shows as a
  card: its head (Scanning #131, the title, fold, close), who reads it (Read only), its steps with the live line, a box to
  tell it where to look or ask (sent to the scan's own session, queued or steering as any message is), and Show in Liner
  Security and Stop. Finished: its sentence, the problems it found, your questions and its answers, then Show in Liner
  Security, Comment on #131 (asks first) and Fix them (asks first too, in the card: FixAsk). The others fold into pills above it. Scan new PRs' scans come in as pills.

  Its height is written as --lc-scan-dock on the root, so another card at the bottom right (an app asking first, AppAsk)
  can stand above it.
*/
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Item, ScanRecord, SecurityFinding } from "@contracts";
import { SEVERITY_LABEL, targetName } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { shownWords } from "../chat-cards.ts";
import { loadItems, rpc, useEngine, useItems } from "../engine";
import { tw } from "../lang.ts";
import { setFace, useFace } from "../face";
import { I, ModelMark, StateMark, StepMark, type StepState } from "../icons";
import { duration, plural, toolMarkOf } from "../model";
import { prefersReducedMotion } from "@liner/lib/spring";
import { confirmPress } from "../confirm";
import { partingOf } from "../glide";
import { MOTION, SETTLE } from "../motion.ts";
import { PaneFold } from "../Pane";
import { goSecurity, useScan, useSecurity, useSecurityPage } from "./store";
import { closeScan, foldScan, useDock, watchScans } from "./target-store";
import { fixThemAsk } from "./target-summary";
import "./scans.css";

const GAP = 16;
/**
  A tool's name as Liner Security says it ("Codex", never "Codex CLI"): parts.tsx's toolName, written out here so the dock,
  which the Code face loads, doesn't bring Security's sheet and parts with it.
*/
const toolName = (label: string) => label.replace(/\s+CLI$/i, "").trim() || label;

/** Where each card and pill stands over the dock's foot, which is what holds still as they come and go. */
const placesOf = (dock: HTMLElement | null) => new Map(dock ? [...dock.querySelectorAll<HTMLElement>(":scope > [data-dock]")].map((el) => [el.dataset.dock!, el.offsetTop - dock.offsetHeight]) : []);

/** A card or a pill that goes (closed, folded into the other) leaves a still picture that fades where it stood: the dock is as small as what is left in it, so it can't fade in there. */
function useParts(there: boolean) {
  const me = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = me.current;
    if (!el) return;
    return () => {
      const r = el.getBoundingClientRect();
      partingOf(el, MOTION.menuOut, { into: document.body, put: (picture) => (Object.assign(picture.style, { position: "fixed", zIndex: "60", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: "0" }), picture) });
    };
  }, [there]);
  return me;
}

export function ScanDock() {
  const list = useDock();
  useEffect(() => watchScans(), []);
  const box = useRef<HTMLDivElement>(null);
  const [lift, setLift] = useState(GAP);
  // Above what sits at the foot under the dock's column: the message box, or an Inbox detail's foot with its answer box
  // (lc-wl-dfoot). Looked at as the window moves, and once a second.
  useEffect(() => {
    if (!list.length) return;
    const place = () => {
      let up = GAP;
      for (const el of document.querySelectorAll<HTMLElement>(".lc-composer, .lc-wl-dfoot")) {
        const r = el.getBoundingClientRect();
        // Only one at the window's foot: Home's message box, in the middle of the page, leaves the dock where it is.
        if (r.width > 0 && r.right > window.innerWidth - 420 - GAP && r.top < window.innerHeight && r.bottom > window.innerHeight - 140) up = Math.max(up, Math.round(window.innerHeight - r.top + 10));
      }
      setLift(up);
    };
    place();
    // A message box that grows as you write would run up under the dock until the next second's look: it moves with it.
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    for (const el of document.querySelectorAll<HTMLElement>(".lc-composer, .lc-wl-dfoot")) ro?.observe(el);
    window.addEventListener("resize", place);
    const t = window.setInterval(place, 1000);
    return () => (ro?.disconnect(), window.removeEventListener("resize", place), clearInterval(t));
  }, [list.length]);
  useLayoutEffect(() => {
    const el = box.current;
    const root = document.documentElement;
    if (!el || !list.length) {
      root.style.removeProperty("--lc-scan-dock");
      return;
    }
    const say = () => root.style.setProperty("--lc-scan-dock", `${Math.round(el.getBoundingClientRect().height + lift)}px`);
    say();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(say);
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.style.removeProperty("--lc-scan-dock");
    };
  }, [list.length, lift]);
  // Read as the dock is drawn again, before it changes: what stays glides from there to its new place.
  const was = placesOf(box.current);
  const dockKey = list.map((d) => `${d.scanId}:${d.folded}`).join("|");
  useLayoutEffect(() => {
    if (!box.current || prefersReducedMotion()) return;
    const now = placesOf(box.current);
    for (const el of box.current.querySelectorAll<HTMLElement>(":scope > [data-dock]")) {
      const from = was.get(el.dataset.dock!);
      const to = now.get(el.dataset.dock!)!;
      if (from === undefined || Math.abs(from - to) < 1) continue;
      // What a glide still on its way holds it off its place by, so the next one starts from where it is seen.
      const held = parseFloat(getComputedStyle(el).translate.split(" ")[1] ?? "0") || 0;
      el.animate([{ translate: `0 ${from - to + held}px` }, { translate: "0 0" }], { duration: MOTION.fold, easing: SETTLE });
    }
  }, [dockKey]);
  if (!list.length) return null;
  const open = [...list].reverse().find((d) => !d.folded);
  const pills = list.filter((d) => d !== open);
  return (
    <div ref={box} className="lst-dock" style={{ bottom: lift }} aria-label="Scans in the background">
      {pills.map((d) => (
        <Pill key={d.scanId} scanId={d.scanId} />
      ))}
      {open && <Card key={open.scanId} scanId={open.scanId} />}
    </div>
  );
}

/** "Scanning #131", "#131 scanned", "Checking #35", "#42 checked". */
function headWords(r: ScanRecord) {
  const name = r.target ? targetName(r.target) : r.title;
  const issue = r.target?.kind === "issue";
  const running = r.state === "running" || r.state === "asking";
  if (running) return `${issue ? "Checking" : "Scanning"} ${name}`;
  if (r.state === "done") return `${name} ${issue ? "checked" : "scanned"}`;
  return `${name} ${r.state === "failed" ? "didn't finish" : "stopped"}`;
}
/** Seconds since it started (or how long it took). */
const took = (r: ScanRecord, now: number) => Math.max(0, Math.round(((r.finishedAt ?? now) - r.startedAt) / 1000));
/** A scan session's timeline, fetched once and kept up by the stream while the card or pill shows. */
function useScanItems(threadId: string | undefined) {
  useEffect(() => {
    if (threadId) void loadItems(threadId).catch(() => {});
  }, [threadId]);
  return useItems(threadId);
}
/** Ticks once a second while a scan runs, for its clock. */
function useNow(on: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}
/** What it is doing now: its last tool row, in words ("Read src/alerts/store.ts"), or its file alone. */
function liveOf(items: Item[]): { file?: string; words?: string } {
  const last = items.findLast((x): x is Extract<Item, { kind: "tool" }> => x.kind === "tool");
  if (!last) return {};
  return { ...(last.path ? { file: last.path } : {}), words: tw(last.title.replace(/^mcp__liner__/, ""), 'Item.title<"tool">') };
}
const showIn = (r: ScanRecord) => {
  if (!r.threadId) return;
  // Its card would cover the scan's own page (and its Found panel): it folds to a pill there.
  foldScan(r.id, true);
  setFace("security");
  goSecurity({ kind: "scan", threadId: r.threadId });
};

function Pill({ scanId }: { scanId: string }) {
  const r = useScan(scanId);
  const items = useScanItems(r?.threadId);
  const running = r ? r.state === "running" || r.state === "asking" : false;
  const now = useNow(running);
  const { data: found } = useSecurity("security.findings.list", { ...(r ? { projectId: r.projectId } : {}), scan: scanId }, ["findings"]);
  const me = useParts(Boolean(r));
  if (!r) return null;
  const open = (found ?? []).filter((f) => f.state === "open");
  const live = liveOf(items).words;
  const what = running ? `${live ? `${live.charAt(0).toLowerCase()}${live.slice(1)} · ` : ""}${duration(took(r, now))}` : r.target?.kind === "issue" && r.verdict ? (r.verdict === "real" ? "real" : r.verdict === "not-real" ? "not real" : "couldn't tell") : open.length ? plural(open.length, "problem") : r.state === "done" ? "clean" : "";
  return (
    <div ref={me} className="lst-pill" data-dock={`pill:${scanId}`} data-running={running || undefined}>
      {running ? <StateMark state="working" size={12} /> : <I.shield size={14} />}
      <b>{headWords(r)}</b>
      {what && <span className="lst-pill-what">{what}</span>}
      <button type="button" className="lst-link l-focus" onClick={() => foldScan(scanId, false)}>
        Open
      </button>
      {!running && (
        <button type="button" className="lst-ib l-focus" aria-label="Close" onClick={() => closeScan(scanId)}>
          <I.close size={16} />
        </button>
      )}
    </div>
  );
}

function Card({ scanId }: { scanId: string }) {
  const r = useScan(scanId);
  const face = useFace();
  const page = useSecurityPage();
  const here = Boolean(r?.threadId) && face === "security" && page.kind === "scan" && page.threadId === r?.threadId;
  return here ? <Pill scanId={scanId} /> : <CardBody scanId={scanId} />;
}

function CardBody({ scanId }: { scanId: string }) {
  const r = useScan(scanId);
  const items = useScanItems(r?.threadId);
  const providers = useEngine((s) => s.providers);
  const running = r ? r.state === "running" || r.state === "asking" : false;
  const now = useNow(running);
  const { data: found } = useSecurity("security.findings.list", { ...(r ? { projectId: r.projectId } : {}), scan: scanId }, ["findings"]);
  // Fix them asks first: its ask takes the foot's place until you start the fix or cancel.
  const [fixAsk, setFixAsk] = useState(false);
  const me = useParts(Boolean(r));
  if (!r) return null;
  const open = (found ?? []).filter((f) => f.state === "open");
  const asks = fixAsk && !running && Boolean(r.target) && open.length > 0;
  const issue = r.target?.kind === "issue";
  // Who reads it: the scan's lead, as its tool and model name it.
  const ref = r.reader ? (r.reader.kind === "own" ? r.reader.agent : r.reader.model) : "";
  const [pid, ...rest] = ref.replace(/^@/, "").split(":");
  const tool = providers.find((p) => p.id === pid);
  const model = tool?.models.find((m) => m.id === rest.join(":"))?.label ?? rest.join(":");
  // Tools by the name Liner Security gives them (parts.tsx toolName): "Codex", never "Codex CLI".
  const lookTool = r.secondLook ? providers.find((p) => p.id === r.secondLook!.split(":")[0]) : undefined;
  const lookBy = r.secondLook ? (lookTool ? toolName(lookTool.label) : r.secondLook) : undefined;
  return (
    // A region, not a dialog: the card floats beside your work, and a dialog would hold every shortcut while it shows (hasOpenModal).
    <div className="lst-card" ref={me} data-dock={`card:${scanId}`} data-scan={r.id} role="region" aria-label={`Liner Security scan of ${r.target ? targetName(r.target) : r.title}`}>
      <div className="lst-head">
        <I.shield size={14} />
        <b>{headWords(r)}</b>
        <span className="lst-head-sub">{running ? r.targetTitle : r.state === "done" ? `${issue && r.verdict ? "" : `${plural(open.length, "problem")} · `}${duration(took(r, now))}` : r.error}</span>
        <button type="button" className="lst-ib l-focus" aria-label="Fold into a pill" onClick={() => foldScan(scanId, true)}>
          <I.chevD size={16} />
        </button>
        <button type="button" className="lst-ib l-focus" aria-label={running ? "Close (it keeps scanning)" : "Close"} onClick={() => closeScan(scanId)}>
          <I.close size={16} />
        </button>
      </div>
      <div className="lst-body">
        {running ? (
          <>
            <div className="lst-who">
              <ModelMark kind={tool ? toolMarkOf(tool.id) : "other"} size={12} />
              {tool ? `${toolName(tool.label)} · ${model}` : ref || "A scan"}
              {r.reader?.kind === "specialist" && <span className="lst-tag">Specialist</span>}
              <span className="lst-dot">·</span>
              <I.lock size={12} />
              Read only
            </div>
            <Steps r={r} found={open.length} lookBy={lookBy} />
            <Live items={items} seconds={took(r, now)} />
          </>
        ) : (
          <Done r={r} open={open} items={items} />
        )}
      </div>
      {r.threadId && <Ask threadId={r.threadId} running={running} />}
      {/* The ask and the foot change places on one fold, as on a problem's own panel. */}
      <PaneFold open={asks}>
        {r.target && (
          <FixAsk
            r={r}
            n={open.length}
            // Back from the ask, the keyboard goes back to Fix them.
            onCancel={() => (setFixAsk(false), requestAnimationFrame(() => document.querySelector<HTMLElement>(`.lst-card[data-scan="${CSS.escape(r.id)}"] .lst-fix`)?.focus({ preventScroll: true })))}
          />
        )}
      </PaneFold>
      <PaneFold open={!asks} still>
      <div className="lst-foot">
        <button type="button" className="lst-btn l-focus" onClick={() => showIn(r)} disabled={!r.threadId}>
          <I.external size={14} />
          Show in Liner Security
        </button>
        <span className="lst-grow" />
        {running ? (
          <button type="button" className="lst-btn lst-ghost l-focus" data-danger onClick={() => void rpc("security.scan.stop", { id: r.id }).catch((e: Error) => toast.error(e.message))}>
            Stop
          </button>
        ) : (
          <>
            {r.target && r.state === "done" && <Comment r={r} />}
            {open.length > 0 && <FixThem onAsk={() => setFixAsk(true)} />}
          </>
        )}
      </div>
      </PaneFold>
    </div>
  );
}

/** The steps a scan of a target goes through, from its record: what it read, the quick checks, its own look, the double-check. */
function Steps({ r, found, lookBy }: { r: ScanRecord; found: number; lookBy?: string }) {
  const issue = r.target?.kind === "issue";
  const reading: StepState = r.looking ? "done" : "working";
  const rows: { state: StepState; words: string; num?: string }[] = issue
    ? [
        { state: "done", words: "Read the issue" },
        { state: reading, words: "Check it against the code", num: found ? `${found} so far` : undefined },
      ]
    : [
        { state: "done", words: "Read what it changes", ...(r.targetFiles !== undefined ? { num: plural(r.targetFiles, "file") } : {}) },
        { state: r.changedChecks ? "done" : "working", words: "Quick checks: passwords and keys in what it adds", ...(r.changedChecks ? { num: r.changedChecks.state === "found" ? `${r.changedChecks.count} found` : r.changedChecks.state === "clean" ? "none" : "skipped" } : {}) },
        { state: r.changedChecks ? reading : "waiting", words: "Look for injection, access and escaping", ...(r.changedChecks ? { num: `${found} so far` } : {}) },
      ];
  if (lookBy) rows.push({ state: r.looking ? "working" : "waiting", words: `Double-check, by ${lookBy}` });
  return (
    <div className="lst-steps">
      {rows.map((s) => (
        <div key={s.words} className="lst-step" data-step={s.state}>
          <StepMark state={s.state} size={14} />
          {s.words}
          {s.num && <span className="lst-num">{s.num}</span>}
        </div>
      ))}
    </div>
  );
}

function Live({ items, seconds }: { items: Item[]; seconds: number }) {
  const l = liveOf(items);
  return (
    <div className="lst-live">
      {l.file ? <span className="lst-mono">{l.file}</span> : <span>{l.words ?? "Starting"}</span>}
      <span className="lst-q">· {duration(seconds)}</span>
    </div>
  );
}

/** A finished scan: its sentence, its open problems, and the questions you asked it with its answers. */
function Done({ r, open, items }: { r: ScanRecord; open: SecurityFinding[]; items: Item[] }) {
  // Your messages after its first one, and what it said after the last of them.
  const asks = items.filter((x): x is Extract<Item, { kind: "user" }> => x.kind === "user").slice(1);
  const last = asks.at(-1);
  const answer = last ? items.filter((x): x is Extract<Item, { kind: "text" }> => x.kind === "text" && x.turn >= last.turn && x.at >= last.at).map((x) => x.text).join("").trim() : "";
  const lead = r.summary ?? (r.state === "done" ? (open.length ? undefined : "It found nothing worth acting on.") : r.error);
  return (
    <>
      {lead && <p className="lst-lead">{lead}</p>}
      {open.map((f) => (
        <button type="button" key={f.id} className="lst-find l-focus" onClick={() => (setFace("security"), goSecurity({ kind: "findings", finding: f.id }))}>
          <i className="lst-sq" data-sev={f.severity === "critical" ? "high" : f.severity} aria-hidden />
          <b>{f.title}</b>
          <span className="lst-sev">{SEVERITY_LABEL[f.severity]}</span>
          <small>
            {/* The whole path, as the board writes it; a long one is cut from its left, so the file and line stay. */}
            {f.file && (
              <span className="lst-mono lst-path" title={`${f.file}${f.line ? `:${f.line}` : ""}`}>
                <bdi>{`${f.file}${f.line ? `:${f.line}` : ""}`}</bdi>
              </span>
            )}
            {f.look.state !== "none" && <span>{f.look.state === "confirmed" ? " · double-checked" : " · not sure"}</span>}
          </small>
        </button>
      ))}
      {last && (
        <div className="lst-chat">
          <div className="lst-bubble">{shownWords(last)}</div>
          {answer ? <p className="lst-ans">{answer}</p> : <p className="lst-ans lst-q">Reading…</p>}
        </div>
      )}
    </>
  );
}

/** "Tell it where to look, or ask": sent to the scan's own session, as a message there is (queued while it works). */
function Ask({ threadId, running }: { threadId: string; running: boolean }) {
  const [text, setText] = useState("");
  const send = () => {
    const t = text.trim();
    if (!t) return;
    setText("");
    void rpc("thread.send", { id: threadId, text: t, ...(running ? { mode: "queue" as const } : {}) }).catch((e: Error) => (setText(t), toast.error(e.message)));
  };
  return (
    <form className="lst-mini" onSubmit={(e) => (e.preventDefault(), send())}>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder={running ? "Tell it where to look, or ask" : "Ask about this scan"} aria-label={running ? "Tell it where to look, or ask" : "Ask about this scan"} />
      <button type="submit" className="lst-send l-focus" disabled={!text.trim()} aria-label="Send">
        <I.send size={16} />
      </button>
    </form>
  );
}

/** Comment on #131: posts the scan's sentence and its problems on GitHub with gh, after a second press. */
function Comment({ r }: { r: ScanRecord }) {
  const [asked, setAsked] = useState<number | null>(null);
  const [posting, setPosting] = useState(false);
  const name = targetName(r.target!);
  const press = () => {
    const now = Date.now();
    const d = confirmPress(asked, now);
    if (d === "ask") return setAsked(now);
    if (d === "wait") return;
    setAsked(null);
    setPosting(true);
    rpc("security.targetComment", { scanId: r.id }).then(
      (x) => (setPosting(false), toast(x.url ? `Posted on ${name}` : `Not posted: ${name} is the Demo's sample`)),
      (e: Error) => (setPosting(false), toast.error(e.message)),
    );
  };
  return (
    <button type="button" className="lst-btn lst-ghost l-focus" data-asking={asked !== null || undefined} disabled={posting} onClick={press} title="Posts the scan's sentence and its problems, a line each, as a comment" onBlur={() => setAsked(null)}>
      {posting ? "Posting" : asked !== null ? `Post it on ${name}?` : `Comment on ${name}`}
    </button>
  );
}

/** Fix them: asks first, in the card (FixAsk), as every Fix in Liner Security does; the press only opens the ask. */
function FixThem({ onAsk }: { onAsk: () => void }) {
  return (
    <button type="button" className="lst-btn lst-ink lst-fix l-focus" title="Asks first: what the fix does" onClick={onAsk}>
      Fix them
    </button>
  );
}

/**
  The ask in the foot's place: "Fix these 2 problems from #131?", what the fix does (target-summary.ts fixThemAsk), then
  Cancel or Start the fix: a session in a separate copy (at the pull request's head), with what the scan found as its brief,
  opened where Liner Security opens a fix. The keyboard lands on the question, which a screen reader reads out, never on
  Start the fix, so a second Enter on Fix them starts nothing; Escape is Cancel.
*/
function FixAsk({ r, n, onCancel }: { r: ScanRecord; n: number; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => head.current?.focus({ preventScroll: true }), []);
  const ask = fixThemAsk(n, r.target!);
  const start = () => {
    setBusy(true);
    rpc("security.targetFix", { scanId: r.id }).then(
      (t) => (setBusy(false), onCancel(), setFace("security"), goSecurity({ kind: "scan", threadId: t.id })),
      (e: Error) => (setBusy(false), toast.error(e.message)),
    );
  };
  return (
    <div
      className="lst-ask"
      role="group"
      aria-labelledby={`lst-ask-${r.id}`}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }}
    >
      <h3 ref={head} id={`lst-ask-${r.id}`} tabIndex={-1} data-back>
        {ask.head}
      </h3>
      {ask.lines.map((l) => (
        <p key={l}>{l}</p>
      ))}
      <div className="lst-ask-f">
        <button type="button" className="lst-btn lst-ghost l-focus" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="lst-btn lst-ink l-focus" disabled={busy} onClick={start}>
          {busy ? "Starting" : "Start the fix"}
        </button>
      </div>
    </div>
  );
}
