/*
  Bring your bots with you: Import bots as a first welcome, a pop-up in the middle of the window and one size all the way. Your other apps stand round Liner's face and light up, you pick what
  comes along, and each bot flies across with its parts behind it. It opens by itself once, over the page that wakes a first bot,
  and again from Settings › Bots or the pop-up (import-nav.ts, App.tsx).
  It is the pop-up's own import: the same review with every part to read and a tick on each, the same model, the same list of what to
  look at after (ImportBots.tsx). The bots are made before the first one flies, so the flight shows what is so, and Skip skips only
  the picture. Reduce motion has no flight at all.
  The flight is written straight to its elements, a frame at a time, from bring-motion.ts: React hears only which bot is on its way.
*/
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { ImportApp, ImportBot, ImportedBot, ImportFound, ImportPart, ImportReview } from "@contracts";
import { IMPORT_HERE } from "@contracts";
import { rpc, useEngine } from "../engine";
import { ColourMark } from "../colour-logos";
import { I, ModelMark } from "../icons";
import * as os from "../os";
import { closeSheet, openSheet, useSheetParting } from "../sheet";
import { across, doors, FACE, faceAt, flightS, flown, FLY_MAX, flying, landed, lineAt, partAt, placed, RISE_S, seats, STAGE, TRAIL, trailAt, type At } from "./bring-motion";
import { BotFace } from "./Face";
import { TINT_GLOW, tintOf } from "./faces";
import { APPS, Claw, MadeBots, ReviewBots, ThinkWith, useImportModel, WontCome } from "./ImportBots";
import { hasBots, NONE_FOUND } from "./bring-rules";
import { MAIN_FACE } from "./first-run";
import { openImportWays } from "./import-nav";
import { serverName } from "./server-words";
import { firstPicks, partsOf, plural, type PartKey } from "./settings/kit-words";
import { appZone } from "./zone";
import "./bring.css";

/** One bot on its way: what was made of it, and where it came from. */
type Flyer = { made: ImportedBot; app: ImportApp; parts: PartKey[] };
type Step = { k: "find" } | { k: "choose"; r: ImportReview } | { k: "move" | "here"; bots: Flyer[] };

const LINER = { shape: MAIN_FACE.shape, tint: "sky" } as const;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const PART: Record<Exclude<PartKey, "job">, ReactNode> = { chat: <I.think size={12} />, skills: <I.book size={12} />, memory: <I.brain size={12} />, routines: <I.clock size={12} />, files: <I.files size={12} />, connections: <I.plug size={12} /> };
/** Where the apps stand round the face, from the left, on the stage. */
const ARC = [[52, 180], [130, 136], [214, 108], [306, 108], [390, 136], [468, 180]] as const;

/** How large the stage is drawn: as it is, but in a window with no room for all of it (bring.css keeps 16 clear on each side). */
function useStage() {
  const fit = () => Math.min(1, (innerWidth - 32) / STAGE.w, (innerHeight - 32) / STAGE.h);
  const [at, setAt] = useState(fit);
  useEffect(() => {
    const on = () => setAt(fit());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return at;
}

export function BringBots({ onClose, onOpen }: { onClose: () => void; /** Opens a bot's chat. */ onOpen: (id: string) => void }) {
  const [step, setStep] = useState<Step>({ k: "find" });
  const [found, setFound] = useState<ImportFound | null>(null);
  const [picks, setPicks] = useState<number[]>([]);
  const [without, setWithout] = useState<Record<number, ImportPart[]>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const thinks = useImportModel();
  const z = useStage();
  const here = useEngine((s) => serverName(s)) ?? os.here;
  const box = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  // A press that starts on the scrim and ends on it, as in the app's other pop-ups (system.tsx Dialog).
  const pressedOutside = useRef(false);
  useSheetParting(box);
  useEffect(() => {
    openSheet(box.current);
    box.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
    let on = true;
    void rpc("bots.importFound", {}).then((f) => on && setFound(f), () => on && setFound(NONE_FOUND));
    return () => void (on = false);
  }, []);
  // A new step is said and read from its title.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    title.current?.focus({ preventScroll: true });
  }, [step.k]);

  const leave = (then?: () => void) => !busy && closeSheet(box.current, () => (onClose(), then?.()));
  const look = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await rpc("bots.importRead", { from: "here" });
      setPicks(firstPicks(r.bots, true));
      setWithout({});
      setStep({ k: "choose", r });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const make = async (r: ImportReview) => {
    if (!thinks.model || !picks.length) return;
    setBusy(true);
    setError(null);
    try {
      const made = await rpc("bots.importMake", { id: r.id, picks, without, agent: `@${thinks.model}`, zone: appZone() });
      // They are made in the review's order.
      const from = r.bots.filter((b) => picks.includes(b.key));
      setStep({ k: still() ? "here" : "move", bots: made.map((m, i) => ({ made: m, app: from[i].app, parts: brought(from[i], without[from[i].key]) })) });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };

  const any = found ? hasBots(found) || found.claude > 0 : undefined;
  return (
    <dialog
      ref={box}
      className="lc-sheet lc-bring"
      aria-labelledby="lc-bring-t"
      style={{ "--bring-z": z } as CSSProperties}
      onCancel={(e) => (e.preventDefault(), leave())}
      onClose={() => box.current?.open || onClose()}
      onPointerDown={(e) => (pressedOutside.current = e.target === box.current)}
      onClick={(e) => e.target === box.current && pressedOutside.current && leave()}
    >
      <div className="lc-sheet-frame lc-bring-frame">
        {step.k === "find" && (
          <>
            <div className="lc-bring-stage">
              <Apps found={found} />
              <span className="lc-bring-liner">
                <BotFace face={LINER} size={104} />
              </span>
              <div className="lc-bring-hello">
                <Rise id="lc-bring-t" text="Bring your bots with you" />
                <p>{any === false ? `No bots found in your other apps on ${here}.` : "You choose what comes along. Your old apps keep their copies."}</p>
                <p className="lc-bs-err lc-bring-err" role="alert">
                  {error}
                </p>
              </div>
            </div>
            <div className="lc-bring-foot">
              {any !== false && (
                <span className="lc-bring-quiet" data-first>
                  <button type="button" className="l-focus" disabled={busy} onClick={() => leave(openImportWays)}>
                    Other ways
                  </button>
                </span>
              )}
              <span className="lc-bring-quiet">
                <button type="button" className="l-focus" disabled={busy} onClick={() => leave()}>
                  Not now
                </button>
              </span>
              {any === false ? (
                <button type="button" className="lc-bring-go l-focus" data-autofocus onClick={() => leave(openImportWays)}>
                  Bring them another way
                </button>
              ) : (
                <button type="button" className="lc-bring-go l-focus" data-autofocus aria-disabled={busy || !found || undefined} onClick={() => !busy && found && void look()}>
                  {busy ? "Reading your bots…" : "Continue"}
                </button>
              )}
            </div>
          </>
        )}
        {step.k === "choose" && (
          <div className="lc-bring-page">
            <h1 id="lc-bring-t" ref={title} tabIndex={-1}>
              What should come along?
            </h1>
            <p>Keys and passwords stay behind.</p>
            <div className="lc-bring-list lc-bim">
              <ReviewBots r={step.r} picks={picks} onPicks={setPicks} without={without} onWithout={setWithout} size={36} />
              <WontCome left={step.r.left} />
            </div>
            <p className="lc-bs-err lc-bring-err" role="alert">
              {error}
            </p>
            <div className="lc-bring-foot">
              <div className="lc-bring-with lc-newbot">
                <ThinkWith {...thinks} />
              </div>
              <span className="lc-bring-quiet">
                <button type="button" className="l-focus" disabled={busy} onClick={() => (setError(null), setStep({ k: "find" }))}>
                  Back
                </button>
              </span>
              <button type="button" className="lc-bring-go l-focus" disabled={busy || !picks.length || !thinks.model} onClick={() => void make(step.r)}>
                {busy ? "Making them…" : picks.length ? `Transfer ${plural(picks.length, "bot")}` : "Transfer"}
              </button>
            </div>
          </div>
        )}
        {(step.k === "move" || step.k === "here") && <Flight bots={step.bots} arrived={step.k === "here"} title={title} onArrived={() => setStep({ k: "here", bots: step.bots })} />}
        {step.k === "here" && (
          <div className="lc-bring-page" data-here>
            <h1 id="lc-bring-t" ref={title} tabIndex={-1}>
              {step.bots.length === 1 ? "Your bot is here" : "Your bots are here"}
            </h1>
            <p>Your old apps keep their copies.</p>
            <div className="lc-bring-list lc-bim">
              <MadeBots made={step.bots.map((b) => b.made)} onOpen={(id) => leave(() => onOpen(id))} />
            </div>
            <div className="lc-bring-foot">
              <button type="button" className="lc-bring-go l-focus" onClick={() => leave(() => onOpen(step.bots[0].made.id))}>
                {`Open ${step.bots[0].made.name}`}
              </button>
            </div>
          </div>
        )}
        {/* The first step has Not now, and the flight has Skip. */}
        {(step.k === "choose" || step.k === "here") && (
          <button type="button" className="lc-ib l-focus lc-bring-x" aria-label="Close" disabled={busy} onClick={() => leave()}>
            <I.close size={16} />
          </button>
        )}
      </div>
    </dialog>
  );
}

/** What of a bot came along, but its job, which always does. */
const brought = (b: ImportBot, out: readonly ImportPart[] = []) => partsOf(b).flatMap((p) => (p.k === "job" || (!p.fixed && out.includes(p.k)) ? [] : [p.k]));

/** A title whose words come in one after another. It is read as one. */
function Rise({ id, text }: { id: string; text: string }) {
  return (
    <h1 id={id} aria-label={text}>
      {text.split(" ").map((w, i) => (
        <span key={i} aria-hidden style={{ "--i": i } as CSSProperties}>
          {w}{" "}
        </span>
      ))}
    </h1>
  );
}

/** One app as a tile. */
function Tile({ mark, name, note, style }: { mark: ReactNode; name: string; note?: string; style?: CSSProperties }) {
  return (
    <li style={style}>
      <span>{mark}</span>
      <b>{name}</b>
      <small>{note}</small>
    </li>
  );
}

/** The apps round Liner's face, each with what was found in it once that is known. */
function Apps({ found }: { found: ImportFound | null }) {
  const has = (on: boolean) => (!found ? "" : on ? "Has bots" : "Not here");
  const claude = Boolean(found?.claude);
  const tiles = [
    { mark: MARKS.openbot, name: "OpenBot", note: has(Boolean(found?.openbot)) },
    { mark: MARKS.grok, name: "Grok Bot", note: "From a file" },
    { mark: MARKS.hermes, name: "Hermes", note: found?.hermes ? plural(found.hermes, "bot") : has(false) },
    { mark: MARKS.openclaw, name: "OpenClaw", note: has(Boolean(found?.openclaw)) },
    { mark: <ModelMark kind="openai" size={22} />, name: "ChatGPT", note: "Its memory" },
    { mark: MARKS.claude, name: claude ? "Claude Code" : "Claude", note: claude ? plural(found!.claude, "agent") : "Its memory" },
  ];
  return (
    <ul className="lc-bring-apps" data-found={found ? "" : undefined}>
      {tiles.map((t, i) => (
        <Tile key={i} {...t} style={{ "--x": `${ARC[i][0]}px`, "--y": `${ARC[i][1]}px`, "--i": i } as CSSProperties} />
      ))}
    </ul>
  );
}
const MARKS: Record<ImportApp, ReactNode> = {
  openbot: <I.robot size={22} />,
  hermes: <ModelMark kind="hermes" size={24} />,
  openclaw: <Claw size={22} />,
  claude: <ColourMark kind="claude" size={22} />,
  grok: <ModelMark kind="grok" size={20} />,
  file: <I.file size={20} />,
};

/** The bots crossing over, then in one line once they are here. */
function Flight({ bots, arrived, title, onArrived }: { bots: Flyer[]; arrived: boolean; title: React.RefObject<HTMLHeadingElement | null>; onArrived: () => void }) {
  const n = bots.length;
  const shown = bots.slice(0, flown(n));
  const apps = useMemo(() => IMPORT_HERE.filter((a) => bots.some((b) => b.app === a)), [bots]);
  const places = useMemo(() => seats(n), [n]);
  const ways = useMemo(() => ((from) => shown.map((b, i) => ({ from: from[apps.indexOf(b.app as (typeof apps)[number])], to: places[i] })))(doors(apps.length)), [bots]);
  const [now, setNow] = useState(0);
  const [done, setDone] = useState(0);
  const faces = useRef<(HTMLElement | null)[]>([]);
  const lights = useRef<(HTMLElement | null)[]>([]);
  const parts = useRef<(HTMLElement | null)[]>([]);
  const bar = useRef<HTMLElement>(null);
  const end = useRef(onArrived);
  end.current = onArrived;
  useLayoutEffect(() => {
    const put = (el: HTMLElement | null | undefined, p: At | null) => {
      if (!el) return;
      el.style.opacity = p ? p.op.toFixed(3) : "0";
      if (p) el.style.transform = placed(p);
    };
    const draw = (t: number) => {
      ways.forEach((w, i) => put(faces.current[i], arrived ? lineAt(w, i, n, t) : faceAt(w, i, n, t)));
      if (arrived) return;
      const up = flying(n, t);
      ways.forEach((w, i) => { for (let k = 0; k < TRAIL; k++) put(lights.current[i * TRAIL + k], trailAt(w, i, n, t, k)); });
      const mine = shown[up].parts;
      ORDER.forEach((k, i) => put(parts.current[i], mine.includes(k) ? partAt(ways[up], up, n, t, mine.indexOf(k)) : null));
      if (bar.current) bar.current.style.transform = `scaleX(${across(n, t).toFixed(4)})`;
      setNow(up);
      setDone(landed(n, t));
    };
    const last = arrived ? RISE_S : flightS(n) + 0.7;
    if (still()) return draw(last);
    let raf = 0;
    const t0 = performance.now();
    const step = (at: number) => {
      const t = Math.max(0, (at - t0) / 1000);
      draw(t);
      if (t < last) raf = requestAnimationFrame(step);
      else if (!arrived) end.current();
    };
    draw(0);
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [arrived, ways]);
  const all = done === shown.length;
  return (
    <>
      <div className="lc-bring-stage" data-arrived={arrived || undefined}>
        {!arrived && (
          <>
            <ul className="lc-bring-apps" data-doors>
              {doors(apps.length).map((d, i) => (
                <Tile key={apps[i]} mark={MARKS[apps[i]]} name={APPS[apps[i]].name} note={plural(bots.filter((b) => b.app === apps[i]).length, "bot")} style={{ "--x": `${d.x}px`, "--y": `${d.y}px`, "--i": i } as CSSProperties} />
              ))}
            </ul>
            <ul className="lc-bring-seats" aria-hidden>
              {places.map((p, i) => (
                <li key={i} data-in={i < done || (all && i >= shown.length) || undefined} style={{ left: p.x, top: p.y, width: p.size, height: p.size }}>
                  {i === FLY_MAX - 1 && n > FLY_MAX && <i>{`+${n - shown.length}`}</i>}
                  <b>{i < shown.length ? shown[i].made.name : ""}</b>
                </li>
              ))}
            </ul>
            {shown.map((b, i) => Array.from({ length: TRAIL }, (_, k) => <span key={`${i}-${k}`} ref={(el) => void (lights.current[i * TRAIL + k] = el)} className="lc-bring-light" aria-hidden style={{ "--c": TINT_GLOW[tintOf(b.made.face.tint)] } as CSSProperties} />))}
            {ORDER.map((k, i) => (
              <span key={k} ref={(el) => void (parts.current[i] = el)} className="lc-bring-part" aria-hidden>
                {PART[k]}
              </span>
            ))}
          </>
        )}
        {shown.map((b, i) => (
          <span key={b.made.id} ref={(el) => void (faces.current[i] = el)} className="lc-bring-face" aria-hidden style={{ width: FACE, height: FACE }}>
            <BotFace face={b.made.face} who={b.made.id} size={FACE} />
          </span>
        ))}
        {!arrived && (
          <div className="lc-bring-going">
            <h1 id="lc-bring-t" ref={title} tabIndex={-1}>
              {all ? (n === 1 ? "It is across" : `All ${n} are across`) : `Transferring ${now + 1} of ${n}`}
            </h1>
            <p>{all ? "Nothing changed in your old apps." : `${shown[now].made.name}, from ${APPS[shown[now].app].name}`}</p>
            <span className="lc-bring-bar" aria-hidden>
              <i ref={bar} />
            </span>
          </div>
        )}
      </div>
      {!arrived && (
        <div className="lc-bring-foot">
          <span className="lc-bring-quiet">
            <button type="button" className="l-focus" onClick={onArrived}>
              Skip
            </button>
          </span>
        </div>
      )}
    </>
  );
}
const ORDER = Object.keys(PART) as Exclude<PartKey, "job">[];
