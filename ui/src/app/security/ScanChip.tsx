/*
  A pull request's or an issue's Liner Security chip, in the Pull requests and Issues lists and their detail (board
  PullRequests). Never scanned: a split chip, "Scan" (or "Check" for an issue) on the left runs with the reader shown, and
  the right half, that reader's tool mark and a ⌄, opens "Who checks #128": the app's one model picker as a card, every
  model of every tool that can read for a scan, your default marked, the level picked for the model in its foot, then
  Specialist scan (its models open in the list's place) and whether a double-check follows. A pick is this project's next
  checks. Scanning: the nine-dot working mark. Done: what it found open ("1 high · 1 low", amber), "Clean", or for an issue
  what it decided ("Real · medium"). A press on a scan's state opens its card in the dock (ScanDock.tsx). Every scan only reads.
*/
import { useMemo, useState, type KeyboardEvent } from "react";
import type { ScanReaderChoice, ScanSummary, ScanTarget } from "@contracts";
import { targetName } from "@contracts";
import { useEngine } from "../engine";
import { I, ModelMark, StateMark } from "../icons";
import { modelLabel, toolMarkOf } from "../model";
import { ModelPicker, rove, type InList } from "../Models";
import { PICKER, pickCloses, pickerOut, pickSends } from "../picker";
import { Pop } from "../ui";
import { dockScan, levelFor, lookOn, pickedReader, setLevel, setLookOn, setPickedReader, startTargetScan, useReaders, useScanSummary } from "./target-store";
import { hiddenModel, lookTool, scanAsk, shownReader, specialEnd, tickedRef, whoTools, type Shown } from "./who-checks";
import "./scans.css";

export { startTargetScan, useScanSummary } from "./target-store";

/** What a finished scan found, in a few words: "1 high · 1 low", "Clean", "Real · medium", "Not real". */
export function summaryWords(s: ScanSummary, kind: ScanTarget["kind"]): { words: string; found: boolean; worst?: "high" | "medium" | "low" } {
  if (kind === "issue" && s.verdict) {
    if (s.verdict === "real") return { words: `Real${s.severity ? ` · ${s.severity === "critical" ? "critical" : s.severity}` : ""}`, found: true, worst: s.severity === "low" ? "low" : s.severity === "medium" ? "medium" : "high" };
    return { words: s.verdict === "not-real" ? "Not real" : "Couldn't tell", found: false };
  }
  const parts = [s.high && `${s.high} high`, s.medium && `${s.medium} medium`, s.low && `${s.low} low`].filter(Boolean) as string[];
  if (!parts.length) return { words: "Clean", found: false };
  return { words: parts.join(" · "), found: true, worst: s.high ? "high" : s.medium ? "medium" : "low" };
}

/** A reader's name as Liner Security says tools: "Codex · gpt-5.5", never "Codex CLI · gpt-5.5". */
const named = (r: ScanReaderChoice) => r.label.replace(/\s+CLI\b/g, "");
/** The mark of a reader's tool (brands.ts through model.ts), a cube when nobody's list knows it. */
const markOf = (tool?: string) => (!tool || tool === "other" ? "other" : tool === "demo" ? "demo" : toolMarkOf(tool));
/** Levels a scan can't run at: Ultracode lets the model run workflows, which a scan denies. */
const SCAN_LEAVES = ["ultracode"];
/** The list's height in the card, under its head line and over the rows pinned under it (Specialist scan, Double-check). */
const WHO_HEIGHT = 340;

export function ScanChip(p: { target: ScanTarget; verb?: "Scan" | "Check" }) {
  const verb = p.verb ?? (p.target.kind === "issue" ? "Check" : "Scan");
  const s = useScanSummary(p.target);
  const readers = useReaders(p.target.projectId);
  const providers = useEngine((x) => x.providers);
  const name = targetName(p.target);
  const ing = verb === "Check" ? "Checking" : "Scanning";
  // Its split half and its card say the same verb: "Who checks #42" on the lists, "Who scans" where a scan is the word.
  const who = `Who ${verb === "Check" ? "checks" : "scans"} ${name}`;
  if (s && s.state === "running")
    return (
      <button type="button" className="lst-chip l-focus" data-state="running" onClick={() => dockScan(s.scanId)} aria-label={`${ing} ${name}: open its card`}>
        <StateMark state="working" size={12} />
        {ing}
      </button>
    );
  if (s && s.state === "done") {
    const w = summaryWords(s, p.target.kind);
    return (
      <button type="button" className="lst-chip l-focus" data-state={w.found ? "found" : "clean"} data-worst={w.worst} onClick={() => dockScan(s.scanId)} title={s.lead} aria-label={`${name}: ${w.words}. Open the scan`}>
        {w.found ? <i className="lst-sq" data-sev={w.worst} aria-hidden /> : <I.check size={14} />}
        {w.words}
      </button>
    );
  }
  // The pick made for this project while the picker still offers it, else the default (who-checks.ts shownReader).
  const reader = shownReader({ picked: pickedReader(p.target.projectId), readers, providers });
  const listed = reader && readers?.find((r) => r.id === reader.id);
  const readerName = listed ? named(listed) : reader ? `${providers.find((x) => x.id === reader.tool)?.label ?? reader.tool} · ${modelLabel(reader.id.slice(1), providers)}` : "";
  const again = s && (s.state === "failed" || s.state === "stopped");
  const ask = scanAsk(reader, levelFor);
  return (
    <span className="lst-split" data-again={again || undefined} title={again ? (s!.state === "failed" ? "The last scan didn't finish" : "The last scan was stopped") : undefined}>
      <button type="button" className="lst-run l-focus" disabled={readers !== null && !reader} onClick={() => void startTargetScan(p.target, ask.reader, ask.effort)} aria-label={`${verb} ${name}${reader ? ` with ${readerName}${ask.effort ? `, ${ask.effort}` : ""}` : ""}`}>
        <I.shield size={14} />
        {verb}
      </button>
      <Pop
        label={who}
        align="end"
        width={PICKER.width}
        out={pickerOut("end")}
        bare
        triggerClass="lst-who"
        trigger={
          <>
            <ModelMark kind={markOf(reader?.tool)} size={12} />
            <I.chevD size={12} />
          </>
        }
      >
        {(close) => <WhoChecks who={who} projectId={p.target.projectId} readers={readers} shown={reader} onClose={close} />}
      </Pop>
    </span>
  );
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
  "Who checks #128": the app's one model picker (Models.tsx ModelPicker) as a card. Its rail holds every tool ready to scan
  (who-checks.ts whoTools) with Add a tool at its foot; its list every model of the tool pressed, or of every tool while
  Find is typed in, a security model left out (it runs only as its Specialist scan); your default marked Default, the pick
  ticked; the foot the pick with its Effort, exactly the levels its tool lists for it (none that would let a scan run
  workflows). Pinned under it: Specialist scan, one row that opens its models in the list's place, the double-check, and
  the line that says what a pick does. A click picks and leaves the card open for the level; Enter or a second click closes it.
*/
function WhoChecks({ who, projectId, readers, shown, onClose }: { who: string; projectId: string; readers: ScanReaderChoice[] | null; shown?: Shown; onClose: () => void }) {
  const providers = useEngine((x) => x.providers);
  const picks = useEngine((x) => x.settings.picks);
  const [special, setSpecial] = useState(false);
  const only = useMemo(() => whoTools(readers), [readers]);
  const def = readers?.find((r) => r.default);
  const defRef = def?.id.startsWith("@") ? def.id.slice(1) : undefined;
  const specials = readers?.filter((r) => r.specialist) ?? [];
  const look = readers?.find((r) => r.look);
  const lookBy = lookTool(shown, providers, picks, look?.note);
  const on = lookOn();
  const pickedSpecial = shown?.specialist ? shown.id : undefined;
  const specialList: InList | undefined = special
    ? {
        title: "Specialist scan",
        onBack: () => setSpecial(false),
        body: (
          <div role="radiogroup" aria-label="Specialist scan">
            {specials.map((r) => (
              <button key={r.id} type="button" role="radio" aria-checked={r.id === pickedSpecial} className="lc-who-row l-focus" data-rove data-on={r.id === pickedSpecial || undefined} onClick={() => (setPickedReader(projectId, r.id), setSpecial(false))}>
                <ModelMark kind={markOf(r.brand)} size={14} />
                <span className="lc-who-row-t">{named(r)}</span>
                {r.note && <span className="lc-pk-endw">{r.note}</span>}
                <span className="lc-pk-tick" aria-hidden>
                  {r.id === pickedSpecial && <I.check size={14} />}
                </span>
              </button>
            ))}
            <p className="lst-wc-say">It runs alone: none of your skills, plugins or add-ons load into it.</p>
          </div>
        ),
      }
    : undefined;
  const under = (
    <div className="lst-wc" onKeyDown={(e: KeyboardEvent<HTMLElement>) => rove(e)}>
      {specials.length > 0 && (
        <button type="button" className="lc-who-row l-focus" data-rove data-on={pickedSpecial ? true : undefined} aria-haspopup="true" aria-expanded={special} onClick={() => setSpecial(!special)}>
          <I.shield size={14} />
          <span className="lc-who-row-t lc-pk-word">Specialist scan</span>
          <span className="lst-tag">Professional</span>
          <span className="lst-wc-end">{specialEnd(specials, pickedSpecial)}</span>
          <I.chevR size={12} />
        </button>
      )}
      {look && (
        <button type="button" className="lc-who-row l-focus" data-rove aria-pressed={on} title={on ? "Another maker's model double-checks what it finds. Press to check without it." : "Off for checks from this window. Press to turn it on."} onClick={() => setLookOn(!on)}>
          <I.eye size={14} />
          <span className="lc-who-row-t lc-pk-word">Double-check</span>
          <span className="lst-wc-end">{on ? (lookBy ?? "None ready") : "Off"}</span>
          <span className="lc-pk-tick" aria-hidden>
            {on && <I.check size={14} />}
          </span>
        </button>
      )}
      <p className="lst-wc-foot">It only reads. Picked here: this project's next checks. Default in Settings.</p>
    </div>
  );
  if (readers === null) return <p className="lst-mlab">Looking for your tools…</p>;
  return (
    <ModelPicker
      value={tickedRef(shown)}
      only={only}
      hide={hiddenModel}
      autoFocus
      side="foot"
      height={WHO_HEIGHT}
      effort={{ of: levelFor, held: () => true, pick: (ref, id) => setLevel(ref, id), leave: SCAN_LEAVES }}
      endOf={(ref) => (ref === defRef ? "Default" : undefined)}
      inList={specialList}
      head={(n) => (
        <>
          <div className="lst-mlab">{who}</div>
          <span className="lst-wc-count">
            {plural(n.models, "model")} in {plural(n.tools, "tool")}
          </span>
        </>
      )}
      under={under}
      onClose={onClose}
      onPick={(ref, how) => {
        if (pickSends(how)) setPickedReader(projectId, `@${ref}`);
        if (pickCloses(how)) onClose();
      }}
    />
  );
}
