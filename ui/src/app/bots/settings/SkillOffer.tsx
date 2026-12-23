/*
  A skill the bot offers in its chat (bot_suggest): the card holds all of its text, as the bot wrote it, and nothing is saved before
  you press Save the skill. One that would change a skill it has shows what changes, line by line. Change it first opens the words
  to edit in place, and what is saved then is yours. Answered, one quiet line says how.
*/
import { useRef, useState } from "react";
import type { Bot, Item, SkillDraft } from "@contracts";
import { SKILL_NAME_MAX, SKILL_TEXT_MAX, SKILL_WHEN_MAX } from "@contracts";
import { rpc } from "../../engine";
import { I } from "../../icons";
import { Unfold } from "../../ui";
import { FoldsAway } from "../leaving";
import { linesIn, skillChanges } from "./kit-words";
import { Whole } from "./Whole";
import "./settings.css";

const SAID = { saved: "Saved as a skill", declined: "Not saved", replaced: "It offered newer words for this one" };

export function SkillOffer({ it, threadId, bot }: { it: Extract<Item, { kind: "skilloffer" }>; threadId: string; bot: Bot | undefined }) {
  const [edit, setEdit] = useState<SkillDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [whole, setWhole] = useState(false);
  const who = bot?.name ?? "It";
  const asking = it.state === "asking";
  const answer = (yes: boolean) => {
    setBusy(true);
    setError(null);
    void rpc("bots.answerSkill", { threadId, item: it.id, yes, ...(yes && edit ? { edited: edit } : {}) }).then(
      () => (setBusy(false), setEdit(null)),
      (e: Error) => (setBusy(false), setError(e.message)),
    );
  };
  const card = useRef<HTMLElement>(null);
  // Answered while it shows, the line that says so comes in as the card goes.
  const [asked] = useState(asking);
  const line = !asking && (
    <p className="lc-sko-done" data-came={asked || undefined}>
      <I.sparkle size={14} />
      <span>
        {it.draft.name}: {SAID[it.state as keyof typeof SAID].toLowerCase()}
      </span>
      {/* One it replaced has no words left: the newer card holds them all. */}
      {it.state !== "replaced" && (
        <button type="button" className="lc-bs-ul l-focus" aria-label={`Show the words of ${it.draft.name}`} onClick={() => setWhole(true)}>
          Show
        </button>
      )}
    </p>
  );
  const put = (p: Partial<SkillDraft>) => (setEdit((d) => ({ ...(d ?? it.draft), ...p })), setError(null));
  const all = (
    <section ref={card} className="lc-ccard lc-sko" data-asking={asking || undefined} aria-label={asking ? `${who} asks: ${it.was ? "change" : "make"} the skill ${it.draft.name}?` : it.draft.name}>
      <div className="lc-sko-h">
        <I.sparkle size={16} />
        <h3>{it.was ? "Change this skill?" : "Make this a skill?"}</h3>
        <span className="lc-sko-n">{it.draft.name}</span>
      </div>
      {edit ? (
        <div className="lc-sko-e">
          <input className="lc-bs-in l-focus" aria-label="Its name" value={edit.name} maxLength={SKILL_NAME_MAX} autoFocus onChange={(e) => put({ name: e.target.value })} />
          <input className="lc-bs-in l-focus" aria-label="When it is for" value={edit.when} maxLength={SKILL_WHEN_MAX} onChange={(e) => put({ when: e.target.value })} />
          <textarea className="lc-bs-in lc-bs-area lc-mono l-focus" aria-label="What to do" rows={Math.min(16, edit.text.split("\n").length + 2)} value={edit.text} maxLength={SKILL_TEXT_MAX} spellCheck={false} onChange={(e) => put({ text: e.target.value })} />
        </div>
      ) : (
        <>
          <p className="lc-sko-w">For: {it.draft.when}</p>
          {asking && it.was?.off && <p className="lc-sko-w">You switched this skill off. Saving turns it on again.</p>}
          {it.was ? (
            <Whole label="What changes" lines={linesIn(it.draft.text)} className="lc-sko-t lc-mono">
              {skillChanges(it.was, it.draft).map((l, i) => (
                <div key={i} data-k={l.k}>
                  <span className="l-sr-only">{l.k === "in" ? "Added: " : l.k === "out" ? "Taken out: " : ""}</span>
                  <span aria-hidden className="lc-sko-s">
                    {l.k === "in" ? "+" : l.k === "out" ? "−" : ""}
                  </span>
                  <span>{l.text || "\u00a0"}</span>
                </div>
              ))}
            </Whole>
          ) : (
            <Whole label="Its words" lines={linesIn(it.draft.text)} className="lc-sko-t lc-mono">
              <pre>{it.draft.text}</pre>
            </Whole>
          )}
        </>
      )}
      {error && (
        <p className="lc-bs-err" role="alert">
          {error}
        </p>
      )}
      <div className="lc-sko-a">
        {asking ? (
          <>
            <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" disabled={busy || (edit !== null && (!edit.name.trim() || !edit.when.trim() || !edit.text.trim()))} onClick={() => answer(true)}>
              {it.was ? "Save the change" : "Save the skill"}
            </button>
            {edit ? (
              <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={() => (setEdit(null), setError(null))}>
                Back to its words
              </button>
            ) : (
              <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={() => setEdit(it.draft)}>
                Change it first
              </button>
            )}
            <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={() => answer(false)}>
              No thanks
            </button>
          </>
        ) : (
          <>
            <span className="lc-bs-ln">{SAID[it.state as keyof typeof SAID]}</span>
            <span className="lc-grow" />
            <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={() => setWhole(false)}>
              Hide
            </button>
          </>
        )}
      </div>
      {asking && <FoldsAway of={card} />}
    </section>
  );
  return asking ? all : (
    <>
      {/* One folds as the other opens, so the chat goes from one height to the other and never back and forth. */}
      <Unfold open={!whole}>{line}</Unfold>
      <Unfold open={whole}>{all}</Unfold>
    </>
  );
}
