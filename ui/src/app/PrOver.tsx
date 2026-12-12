/*
  The Pull request surface's Overview (board Main, lit sheets, 2026-12-12): over the card's sections, the pull
  request's title large, its number and the branch into its base, the facts each under its name as a chip, its own
  words, the Reviewer's findings as a card, and the checks as a card of rows. A finding that names a line opens to it
  in place: a small well with the lines around it, read from the session's folder as they are now (fs.read, what Files
  reads with). Every fact comes from what the surface already has, and one the app doesn't know isn't drawn.
*/
import { useEffect, useState, type ReactNode } from "react";
import type { Finding, Item } from "@contracts";
import { rpc, useEngine } from "./engine";
import { I, ModelMark, StepMark } from "./icons";
import { markOf, modelLabel } from "./model";
import { baseOf, dirOf, langOf, linesOf, tokensOf, Toks } from "./code";
import { findingGroups, peekRange, rangeSaid, reviewCount, shared, whereSaid, type OverCheck, type Tone } from "./pr-over.ts";

type Review = Extract<Item, { kind: "review" }>;
/** One fact: its name over a chip, the chip's small lead mark in the fact's tone, and its words. */
export type OverFact = { name: string; mark?: ReactNode; word: ReactNode; tone?: Tone };

const STEP = { queued: "waiting", running: "working", passed: "done", failed: "failed", skipped: "skipped" } as const;
const STATE: Record<OverCheck["state"], string> = { queued: "Queued", running: "Running", passed: "Passed", failed: "Failed", skipped: "Skipped" };

/** `code` in a pull request's words or the agent's note, in mono, as the card's note has always drawn it. */
export const withCode = (text: string) => text.split(/(`[^`]+`)/).map((part, i) => (part.startsWith("`") && part.length > 2 ? <code key={i}>{part.slice(1, -1)}</code> : part));

export function PrOverview({ threadId, title, number, tone, base, branch, by, facts, summary, note, review, checks }: { threadId?: string; title: string; number?: number; tone?: Tone; base: string; branch: string; by?: string; facts: OverFact[]; summary?: string; note?: ReactNode; review?: Review; checks: OverCheck[] }) {
  return (
    <div className="lc-pov">
      <h2 className="lc-pov-title">{title}</h2>
      <div className="lc-pov-way">
        {number ? (
          <span className="lc-pov-num" data-tone={tone}>
            <I.pr size={12} />#{number}
          </span>
        ) : null}
        <code title={`${base} ← ${branch}`}>
          {base} <span className="lc-pov-arrow">←</span> {branch}
        </code>
        {by && <span className="lc-pov-by">by {by}</span>}
      </div>
      {facts.length > 0 && (
        <div className="lc-pov-facts">
          {facts.map((f) => (
            <div key={f.name} className="lc-pov-fact">
              <span className="lc-pov-name">{f.name}</span>
              <span className="lc-chip">
                {f.mark && (
                  <span className="lc-pov-ic" data-tone={f.tone} aria-hidden>
                    {f.mark}
                  </span>
                )}
                {f.word}
              </span>
            </div>
          ))}
        </div>
      )}
      {summary && <p className="lc-pov-sum">{withCode(summary)}</p>}
      {note}
      {review && threadId && <ReviewerCard threadId={threadId} review={review} />}
      {checks.length > 0 && <ChecksCard checks={checks} />}
    </div>
  );
}

/** The checks as rows: how each stands (the app's step mark, its tick green), its name, what it said, and its state at the end. */
function ChecksCard({ checks }: { checks: OverCheck[] }) {
  return (
    <section className="lc-pov-card lc-pov-checks" aria-label="Checks">
      {checks.map((k) => (
        <div key={k.id} className="lc-pov-check" title={k.detail}>
          <StepMark state={STEP[k.state]} tone={k.state === "passed" ? "ok" : undefined} size={14} />
          <span className="lc-pov-check-n">{k.label}</span>
          {k.result && <span className="lc-pov-check-r">{k.result}</span>}
          <span className="lc-grow" />
          <span className="lc-pov-check-s">{STATE[k.state]}</span>
        </div>
      ))}
    </section>
  );
}

/** The session's last review: the Reviewer's mark and model, how many of each, then its findings, blockers first. */
function ReviewerCard({ threadId, review }: { threadId: string; review: Review }) {
  const providers = useEngine((s) => s.providers);
  const groups = findingGroups(review.findings);
  return (
    <section className="lc-pov-card lc-pov-rv" aria-label="The Reviewer">
      <div className="lc-pov-rv-h">
        <ModelMark kind={markOf(review.reviewer)} size={14} />
        <b>The Reviewer</b>
        <span className="lc-pov-rv-who">
          {modelLabel(review.reviewer, providers)} · {reviewCount(review)}
          {review.round > 1 ? ` · round ${review.round}` : ""}
        </span>
      </div>
      {review.summary && <p className="lc-pov-rv-sum">{withCode(review.summary)}</p>}
      {groups.map((g) => (
        <div key={g.key} className="lc-pov-grp" data-sev={g.key}>
          <div className="lc-pov-grp-h">{g.label}</div>
          {g.list.map((f, i) => (
            <FindingRow key={`${f.file}:${f.line ?? 0}:${i}`} threadId={threadId} f={f} />
          ))}
        </div>
      ))}
    </section>
  );
}

/** A finding: its note, where it is, and, when it names a line, the lines themselves opened under it on a press. */
function FindingRow({ threadId, f }: { threadId: string; f: Finding }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="lc-pov-find" data-sev={f.severity}>
      <span className="lc-pov-find-ic" aria-hidden>
        {f.severity === "blocking" ? <I.alert size={14} /> : <I.shield size={14} />}
      </span>
      <div className="lc-pov-find-b">
        <span className="lc-pov-find-t">{withCode(f.note)}</span>
        <span className="lc-pov-find-w">
          <code>{whereSaid(f)}</code>
          {f.line ? (
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
              <I.target size={12} />
              {open ? "Hide the lines" : "Show the lines"}
            </button>
          ) : null}
        </span>
        {open && f.line ? <Peek threadId={threadId} file={f.file} line={f.line} endLine={f.endLine} /> : null}
      </div>
    </div>
  );
}

/** The reads out now, so two wells on one file opened together read it once; each opening after that reads the file as it is then. */
const reading = new Map<string, Promise<{ text: string; binary: boolean }>>();

/** The lines a finding names, with two on each side, in a well: the file's name, the range, and those lines marked. */
function Peek({ threadId, file, line, endLine }: { threadId: string; file: string; line: number; endLine?: number }) {
  const [got, setGot] = useState<{ lines: string[] } | { err: string } | null>(null);
  useEffect(() => {
    let live = true;
    shared(reading, `${threadId}|${file}`, () => rpc("fs.read", { threadId, path: file })).then((r) => live && setGot(r.binary ? { err: "It isn't a text file." } : { lines: linesOf(r.text) })).catch((e) => live && setGot({ err: e instanceof Error ? e.message : String(e) }));
    return () => {
      live = false;
    };
  }, [threadId, file]);
  const range = got && "lines" in got ? peekRange(got.lines.length, line, endLine) : undefined;
  const shown = range && got && "lines" in got ? got.lines.slice(range.from - 1, range.to) : [];
  const toks = range ? tokensOf(shown, langOf(file)) : [];
  return (
    <div className="lc-pov-peek">
      <div className="lc-pov-peek-h">
        <code>
          <span className="lc-pov-dir">{dirOf(file)}</span>
          {baseOf(file)}
        </code>
        <span className="lc-pov-peek-l">{rangeSaid(line, endLine)}</span>
      </div>
      {!got ? (
        <p className="lc-pov-peek-say l-shimmer">Reading the file</p>
      ) : "err" in got ? (
        <p className="lc-pov-peek-say">{got.err}</p>
      ) : !range ? (
        <p className="lc-pov-peek-say">The file has no line {line} now: it changed since the review.</p>
      ) : (
        <div className="lc-pov-lines">
          {shown.map((_, i) => {
            const n = range.from + i;
            const hot = n >= range.hotFrom && n <= range.hotTo;
            return (
              <div key={n} className="lc-pov-ln" data-hot={hot || undefined}>
                <span>{n}</span>
                <span>
                  <Toks line={toks[i]} />
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
