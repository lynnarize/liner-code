/*
  New bot, in the app's dialog: its face large, then a name, a face (fourteen bodies and eleven colours, each a radio group the
  arrows walk), its model (Claude Code's and Codex's only), and under Advanced its job and what it may do. Enter in the name
  creates it, and its chat opens. With no job it asks you for one in its first message. Opened on a bot (`edit`), it changes
  only the name and the face.
*/
import { useEffect, useMemo, useRef, useState } from "react";
import type { Bot, BotLimit, BotShape, BotTint, ProviderId } from "@contracts";
import { BOT_JOB_MAX, BOT_LIMITS, BOT_NAME_MAX, BOT_NAME_TAKEN, BOT_SHAPES, BOT_TINTS, botNamed, botNameOf, botRuns, splitModel, startOf } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { everyModel } from "../model";
import { ColourMarks, ModelPop } from "../Models";
import { Dialog } from "../system";
import { BotFace } from "./Face";
import { SHAPE_NAME, TINT_COLOUR, TINT_NAME } from "./faces";

/** A face a new bot starts with: one no bot of yours has yet, when there is one. */
export function freshFace(bots: Pick<Bot, "face">[], at = Date.now()): { shape: BotShape; tint: BotTint } {
  const taken = new Set(bots.map((b) => `${b.face.shape}:${b.face.tint}`));
  const tints = BOT_TINTS.filter((t) => t !== "ink");
  for (let i = 0; i < BOT_SHAPES.length * tints.length; i++) {
    const n = (at + i * 7) % (BOT_SHAPES.length * tints.length);
    const face = { shape: BOT_SHAPES[n % BOT_SHAPES.length], tint: tints[n % tints.length] };
    if (!taken.has(`${face.shape}:${face.tint}`)) return face;
  }
  return { shape: "round", tint: "teal" };
}

/**
  The model a new bot starts on: the lead new sessions start with when it runs on Claude Code or Codex, else the first model of
  either that is ready. None when neither is.
*/
export function firstModel(lead: string | undefined, ready: { ref: string; providerId: string }[]): string | undefined {
  const own = lead?.replace(/^@/, "");
  if (own && botRuns(splitModel(own).provider as ProviderId) && ready.some((m) => m.ref === own)) return own;
  return ready.find((m) => botRuns(m.providerId as ProviderId))?.ref;
}

export function NewBot({ edit, onClose, onMade }: { edit?: Bot; onClose: () => void; onMade: (id: string) => void }) {
  const bots = useEngine((s) => s.bots);
  const providers = useEngine((s) => s.providers);
  const settings = useEngine((s) => s.settings);
  const ready = useMemo(() => everyModel(providers).filter((m) => botRuns(m.providerId)), [providers]);
  const [name, setName] = useState(edit?.name ?? "");
  const [face, setFace] = useState(() => edit?.face ?? freshFace(bots));
  const [model, setModelNow] = useState(() => firstModel(startOf(settings, providers)?.agent, ready));
  // Tools found after the dialog opened (providers come in late) give it a model, until you pick one by hand.
  const [byHand, setByHand] = useState(false);
  const setModel = (ref: string) => (setByHand(true), setModelNow(ref));
  useEffect(() => {
    if (!byHand) setModelNow(firstModel(startOf(settings, providers)?.agent, ready));
  }, [ready, settings]);
  const [advanced, setAdvanced] = useState(false);
  const [job, setJob] = useState("");
  const [limit, setLimit] = useState<BotLimit>("shows");
  const [busy, setBusy] = useState(false);
  // Tab and Shift+Tab go round inside the dialog: with Create off, its last control is Cancel, and a Tab past it left the
  // dialog for the page under it.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dialog = box.current?.closest("dialog");
    if (!dialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const stops = [...dialog.querySelectorAll<HTMLElement>("button, input, textarea, select, [tabindex]")].filter((el) => !el.matches(":disabled, [tabindex='-1']") && el.offsetParent !== null && !(el instanceof HTMLInputElement && el.type === "radio" && !el.checked));
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus());
      else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
    };
    dialog.addEventListener("keydown", onKey);
    return () => dialog.removeEventListener("keydown", onKey);
  }, []);
  const noTool = !edit && ready.length === 0;
  // Another bot of yours has this name: said under it, and nothing is made (the engine refuses it too).
  // Not its own name as it is, nor while it is being made, when the new bot is in the list already.
  const taken = !busy && botNameOf(name) !== edit?.name && Boolean(botNamed(bots, name, edit?.id));
  const can = Boolean(name.trim()) && !taken && !busy && (edit ? name.trim() !== edit.name || face.shape !== edit.face.shape || face.tint !== edit.face.tint : Boolean(model));
  const go = () => {
    if (!can) return;
    setBusy(true);
    const call = edit ? rpc("bots.update", { id: edit.id, name: name.trim(), face }) : rpc("bots.create", { name: name.trim(), face, agent: `@${model}`, ...(job.trim() ? { job: job.trim() } : {}), limit });
    void call.then(
      (b) => (onClose(), onMade(b.id)),
      (e: Error) => (setBusy(false), toast.error(e.message)),
    );
  };
  return (
    <Dialog
      onClose={onClose}
      title={edit ? `Change ${edit.name}` : "New bot"}
      width={420}
      className="lc-newbot"
      primary={{ label: edit ? "Save" : "Create", onClick: go, disabled: !can }}
    >
      <div ref={box} className="lc-nb">
        <div className="lc-nb-big">
          <BotFace face={face} size={84} />
        </div>
        <label className="lc-nb-l" htmlFor="lc-nb-name">
          Name
        </label>
        <input
          id="lc-nb-name"
          className="lc-nb-in l-focus"
          value={name}
          maxLength={BOT_NAME_MAX}
          // The dialog hands its first focus to data-autofocus (system.tsx), else to its ×: the name is what you came to write.
          data-autofocus
          autoComplete="off"
          spellCheck={false}
          placeholder="Bug Hunter"
          aria-invalid={taken || undefined}
          aria-describedby={taken || (!edit && !job.trim()) ? "lc-nb-hint" : undefined}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "Enter") (e.preventDefault(), go());
          }}
        />
        {taken ? (
          <p id="lc-nb-hint" className="lc-nb-hint" data-k="warn" role="status">
            {BOT_NAME_TAKEN}
          </p>
        ) : (
          !edit &&
          !job.trim() && (
            <p id="lc-nb-hint" className="lc-nb-hint">
              Next, it asks you what to look after.
            </p>
          )
        )}
        <span className="lc-nb-l" id="lc-nb-face">
          Face
        </span>
        <div className="lc-nb-faces">
          <div className="lc-nb-shapes" role="radiogroup" aria-labelledby="lc-nb-face">
            {BOT_SHAPES.map((s) => (
              <label key={s} className="lc-nb-shape" data-on={face.shape === s || undefined} title={SHAPE_NAME[s]}>
                <input type="radio" className="l-sr-only" name="lc-nb-shape" checked={face.shape === s} aria-label={SHAPE_NAME[s]} onChange={() => setFace((f) => ({ ...f, shape: s }))} />
                <BotFace face={{ shape: s, tint: face.tint }} size={26} />
              </label>
            ))}
          </div>
          <div className="lc-nb-tints" role="radiogroup" aria-label="Colour">
            {BOT_TINTS.map((t) => (
              <label key={t} className="lc-nb-tint" data-on={face.tint === t || undefined} title={TINT_NAME[t]}>
                <input type="radio" className="l-sr-only" name="lc-nb-tint" checked={face.tint === t} aria-label={TINT_NAME[t]} onChange={() => setFace((f) => ({ ...f, tint: t }))} />
                <span className="lc-nb-dot" style={{ background: TINT_COLOUR[t] }} aria-hidden />
              </label>
            ))}
          </div>
        </div>
        {!edit && (
          <div className="lc-nb-box">
            {noTool ? (
              <div className="lc-nb-none" role="note">
                <p>A bot runs on Claude Code or Codex, and neither is ready on this Mac.</p>
                <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={() => (onClose(), window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "tools" })))}>
                  Set one up
                </button>
              </div>
            ) : (
              <div className="lc-nb-row">
                <span className="lc-nb-rk">Model</span>
                <span className="lc-grow" />
                <ColourMarks.Provider value>
                  <ModelPop label="Its model" value={model} only={(p) => botRuns(p.id)} onPick={setModel} />
                </ColourMarks.Provider>
              </div>
            )}
            <button type="button" className="lc-nb-row lc-nb-adv l-focus" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>
              <span className="lc-nb-rk">Advanced</span>
              <span className="lc-grow" />
              <I.chevD size={12} className="lc-nb-chev" />
            </button>
            {advanced && (
              <div className="lc-nb-more">
                <label className="lc-nb-l" htmlFor="lc-nb-job">
                  Its job
                </label>
                <textarea id="lc-nb-job" className="lc-nb-in lc-nb-job l-focus" rows={3} maxLength={BOT_JOB_MAX} value={job} placeholder="What should it look after? Leave it empty and it asks you" onChange={(e) => setJob(e.target.value)} />
                <span className="lc-nb-l" id="lc-nb-lim">
                  What it may do
                </span>
                <div className="lc-nb-lims" role="radiogroup" aria-labelledby="lc-nb-lim">
                  {(Object.keys(BOT_LIMITS) as BotLimit[]).map((k) => (
                    <label key={k} className="lc-nb-lim">
                      <input type="radio" className="l-focus" name="lc-nb-limit" checked={limit === k} onChange={() => setLimit(k)} />
                      <span className="lc-nb-lw">
                        <span>{BOT_LIMITS[k].name}</span>
                        <span className="lc-nb-ln">{BOT_LIMITS[k].note}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
