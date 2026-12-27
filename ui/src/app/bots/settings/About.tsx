/*
  About, in a bot's settings: its job, written straight into its box, with Save once it differs and Undo while there is something
  to go back to; its quick asks, the buttons under its message box, which are your own words and send them as such; a fresh start for
  its chat, which keeps the messages but tells it none of them; and what is to come, said as such. How it talks stands on the page
  before this one (Overview.tsx).
*/
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Bot } from "@contracts";
import { BOT_JOB_MAX, QUICK_LEN, QUICK_MAX } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc } from "../../engine";
import { I } from "../../icons";
import { TwoPress } from "../../system";
import { Tag, Unfold } from "../../ui";
import { jobEdit } from "../words";
import { useInner, useLeaving } from "./inner";
import { Leaving } from "./Leaving";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

export function About({ bot, inner, onBack }: { bot: Bot; /** How to leave a job that is being written, for the page's back arrow. */ inner: RefObject<(() => void) | null>; /** Back to the page of its settings. */ onBack: () => void }) {
  return (
    <>
      <Job bot={bot} inner={inner} onBack={onBack} />
      <Quick bot={bot} />
      <section className="lc-bs-card">
        <div className="lc-bs-row">
          <span className="lc-bs-ic">
            <I.rotate size={16} />
          </span>
          <span className="lc-bs-tx">
            <span className="lc-bs-nm">Start a fresh chat</span>
            <span className="lc-bs-ln">Job, memory and skills stay</span>
          </span>
          <TwoPress size="sm" sure="Start fresh?" onConfirm={() => void rpc("bots.freshChat", { id: bot.id }).then(() => toast(`${bot.name} starts fresh from here`, { duration: 3000 }), fail)}>
            Start fresh
          </TwoPress>
        </div>
      </section>
      <section className="lc-bs-card">
        {/* Only a word of what is to come: nothing is behind it, so it is no button. */}
        <div className="lc-bs-row">
          <span className="lc-bs-ic">
            <I.comment size={16} />
          </span>
          <span className="lc-bs-tx">
            <span className="lc-bs-nm">Reach it from</span>
            <span className="lc-bs-ln">Slack</span>
          </span>
          <Tag tone="muted">Soon</Tag>
        </div>
      </section>
    </>
  );
}

function Job({ bot, inner, onBack }: { bot: Bot; inner: RefObject<(() => void) | null>; onBack: () => void }) {
  // The job as it was when typing began, so one changed meanwhile (by the bot, in another window) is never saved over unseen.
  const [edit, setEdit] = useState<{ base: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const st = edit ? jobEdit(edit.base, edit.text, bot.job) : undefined;
  useEffect(() => {
    if (st?.take !== undefined) setEdit(null);
  }, [bot.job]);
  // Words that differ from the job as it stands are asked about before the arrow or the × drops them. Escape in the box still only undoes them.
  const typed = Boolean(edit && edit.text.trim() !== edit.base.trim());
  const leaving = useLeaving(typed, () => (setEdit(null), onBack()));
  useInner(inner, typed ? leaving.leave : null);
  const save = () => {
    if (!edit || !st?.canSave) return;
    setBusy(true);
    void rpc("bots.update", { id: bot.id, job: edit.text.trim() })
      .then(() => setEdit(null), fail)
      .finally(() => setBusy(false));
  };
  const text = edit?.text ?? bot.job;
  return (
    <>
      <div className="lc-bs-sl">
        <h3 id="lc-bs-job">Its job</h3>
        {bot.jobBefore !== undefined && (
          <button type="button" className="lc-bs-act l-focus" style={edit ? { visibility: "hidden" } : undefined} title="Put back what its job said before" onClick={() => void rpc("bots.undoJob", { id: bot.id }).catch(fail)}>
            Undo the last change
          </button>
        )}
      </div>
      <section className="lc-bs-card lc-bs-pad">
        <textarea
          className="lc-bs-in lc-bs-area l-focus"
          aria-labelledby="lc-bs-job"
          value={text}
          maxLength={BOT_JOB_MAX}
          rows={5}
          placeholder="What should it look after? Without a job it asks you for one."
          onChange={(e) => setEdit({ base: edit?.base ?? bot.job, text: e.target.value })}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "Escape" && edit) (e.preventDefault(), e.stopPropagation(), setEdit(null));
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) (e.preventDefault(), save());
          }}
        />
        {st?.changed && (
          <div className="lc-bp-meanwhile" role="status">
            <b>The job changed meanwhile</b>
            <p>{bot.job.trim() || "It has no job now."}</p>
          </div>
        )}
        <Unfold open={edit !== null} className="lc-bs-more">
          {leaving.asking ? (
            <Leaving of={leaving} what="Its job" />
          ) : (
            <div className="lc-bs-acts">
              <span className="lc-grow" />
              <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={() => setEdit(null)}>
                Cancel
              </button>
              <button type="button" className="lc-btn l-focus" data-kind="accent" data-size="sm" disabled={busy || !st?.canSave} onClick={save}>
                {st?.label ?? "Save"}
              </button>
            </div>
          )}
        </Unfold>
      </section>
    </>
  );
}

/** The buttons under its message box: each sends its words as yours. Pressed here, one opens to change or take out. */
function Quick({ bot }: { bot: Bot }) {
  const list = bot.quick ?? [];
  // The one being written: a new one at the end, or one of the list.
  const [at, setAt] = useState<{ i: number; text: string } | null>(null);
  const field = useRef<HTMLInputElement>(null);
  // The caret goes to it, a new one or another of the list, and the page doesn't scroll to a field that is still unfolding.
  useEffect(() => {
    if (at) field.current?.focus({ preventScroll: true });
  }, [at?.i]);
  const save = (next: string[]) => void rpc("bots.update", { id: bot.id, quick: next }).then(() => setAt(null), fail);
  const done = () => {
    if (!at) return;
    const text = at.text.trim();
    const next = at.i < list.length ? list.map((q, i) => (i === at.i ? text : q)) : [...list, text];
    if (!text && at.i >= list.length) return setAt(null);
    save(next.filter(Boolean));
  };
  return (
    <>
      <div className="lc-bs-sl">
        <h3 id="lc-bs-quick">Quick asks</h3>
        {list.length < QUICK_MAX && (
          // While one is written it is out of sight and keeps its room, so the card under it stays where it is.
          <button type="button" className="lc-bs-act l-focus" aria-label="Add a quick ask" style={at ? { visibility: "hidden" } : undefined} onClick={() => setAt({ i: list.length, text: "" })}>
            <I.plus size={12} />
            Add
          </button>
        )}
      </div>
      <section className="lc-bs-card lc-bs-pad" aria-labelledby="lc-bs-quick">
        <p className="lc-bs-ln">{list.length ? `Buttons under ${bot.name}'s message box. Press one there to send it.` : `What you ask ${bot.name} often, as buttons under its message box.`}</p>
        {list.length > 0 && (
          <div className="lc-bs-chips" role="group" aria-label="Quick asks">
            {list.map((q, i) => (
              <button key={q} type="button" className="lc-bs-chip l-focus" aria-label={`Change: ${q}`} aria-pressed={at?.i === i} onClick={() => setAt({ i, text: q })}>
                {q}
              </button>
            ))}
          </div>
        )}
        <Unfold open={at !== null} className="lc-bs-more">
          {at && (
            <div className="lc-bs-inline">
              <input
                ref={field}
                className="lc-bs-in l-focus"
                aria-label={at.i < list.length ? "The quick ask's words" : "A new quick ask"}
                value={at.text}
                maxLength={QUICK_LEN}
                placeholder="What's left for Friday?"
                onChange={(e) => setAt({ ...at, text: e.target.value })}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter") (e.preventDefault(), done());
                  if (e.key === "Escape") (e.preventDefault(), e.stopPropagation(), setAt(null));
                }}
              />
              {at.i < list.length && (
                <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={() => save(list.filter((_, i) => i !== at.i))}>
                  Remove
                </button>
              )}
              <button type="button" className="lc-btn l-focus" data-kind="accent" data-size="sm" disabled={!at.text.trim()} onClick={done}>
                Save
              </button>
            </div>
          )}
        </Unfold>
      </section>
    </>
  );
}
