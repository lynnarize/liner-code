/*
  Liner Design's first-open sheet: the first time a person's window shows the Design face, one sheet
  over it says what the face is for. A picture on the canvas ground, then four points; each point
  opens its own picture, a short story that plays again. Until a point is picked the sheet moves on
  by itself every 9s, the open point's plate filling as it goes. Start drawing, the cross, Esc or a
  click outside closes it for good (localStorage; once per window where there's none).

  Still, by the system's Reduce motion, no story plays and the sheet doesn't move on: each picture
  rests where its story ends. The app's Quick motion leaves the stories alone: Quick is the default
  and is about navigation, and this sheet is a film shown once. App.tsx mounts it, lazily, wherever the
  Design face shows (Design Home or the canvas); nothing of it loads in the Code face.
*/
import { useEffect, useRef, useState, type ReactNode } from "react";
import { I, N } from "../icons";
import { closeSheet, openSheet, useSheetParting } from "../sheet";
import landing from "./intro/landing.jpg";
import brand from "./intro/brand.jpg";
import desktop from "./intro/desktop.jpg";
import "./intro.css";

const KEY = "liner.design.intro";
let seenHere = false;
const seen = () => {
  if (seenHere) return true;
  try {
    return localStorage.getItem(KEY) === "seen";
  } catch {
    return false;
  }
};
const markSeen = () => {
  seenHere = true;
  try {
    localStorage.setItem(KEY, "seen");
  } catch {
    // no storage: once per window
  }
};

const REDUCE = "(prefers-reduced-motion: reduce)";
const isStill = () => {
  try {
    return matchMedia(REDUCE).matches;
  } catch {
    return false;
  }
};
/** Reduce motion: the stories rest and the sheet waits for a pick. */
function useStill() {
  const [still, setStill] = useState(isStill);
  useEffect(() => {
    const on = () => setStill(isStill());
    const mq = matchMedia(REDUCE);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return still;
}

const STEP = 9000;

/** The pictures' icons: the app's own set, so the rail in them has the icons the rail beside them has. Their sizes and lines are intro.css's. */
type Glyph = (p: { className?: string }) => ReactNode;
const G = ({ of: Icon, more }: { of: Glyph; more?: string }) => <Icon className={more ? `ld-in-g ${more}` : "ld-in-g"} />;

type Point = { t: string; n: string; icon: Glyph };
const POINTS: Point[] = [
  { t: "Say what to draw", n: "Your agent draws real HTML and CSS.", icon: N.newDesign },
  { t: "Change anything yourself", n: "Click to style, double-click to go deeper.", icon: I.target },
  { t: "A lean keeps it yours", n: "DESIGN.md, and skills such as /awwwards.", icon: I.file },
  { t: "Check it, then build it", n: "Frames become code and stay in step.", icon: I.hammer },
];

/** The agent's pointer with its name, in the lead's colour. */
const Who = ({ name, className }: { name: string; className: string }) => (
  <div className={`ld-in-who ${className}`}>
    <G of={I.target} />
    <span>{name}</span>
  </div>
);

/**
  1 · The way to Design, as the app has it: the rail at the window's left edge (Home, Bots, Design, Security), its pick
  moving down to Design; then the agent drawing a frame beside two others.
*/
function Canvas({ agent }: { agent: string }) {
  return (
    <>
      {/* The rail at the window's left edge, as the app has it: Home, Bots, Design, Security. */}
      <div className="ld-in-sw">
        <b><G of={N.home} /></b>
        <b><G of={N.bots} /></b>
        <b className="on"><G of={N.designOn} /></b>
        <b><G of={N.security} /></b>
      </div>
      <div className="ld-in-fr ld-in-p1a"><div className="ld-in-fr-n">Web / Launch</div><img src={landing} alt="" /></div>
      <div className="ld-in-fr ld-in-p1b"><div className="ld-in-fr-n">Brand / Board</div><img src={brand} alt="" /></div>
      <div className="ld-in-fr ld-in-p1c"><div className="ld-in-fr-n">Desktop / Today</div><div className="ld-in-crop"><img src={desktop} alt="" /></div></div>
      <Who name={agent} className="ld-in-p1who" />
    </>
  );
}

/** 2 · You click the heading and say what to change; the agent takes it. */
function Change({ agent }: { agent: string }) {
  return (
    <>
      <div className="ld-in-fr ld-in-p2f"><img src={landing} alt="" /></div>
      <div className="ld-in-sel"><i /><i /><i /><i /><span>Heading</span></div>
      <Who name={agent} className="ld-in-p2who" />
      <div className="ld-in-box ld-in-ins">
        <div className="ld-in-tabs"><b className="on">Style</b><b>Code</b><b>Build</b></div>
        <div className="ld-in-lab">Type</div>
        <div className="ld-in-fld">Display<span>56</span></div>
        <div className="ld-in-lab">Fill, from the lean</div>
        <div className="ld-in-dabs"><i className="c-night on" /><i className="c-buoy" /><i className="c-sea" /><i className="c-marsh" /><i className="c-sand" /></div>
      </div>
      <div className="ld-in-box ld-in-say">
        <span className="ld-in-chip">Heading</span>
        <div><span className="ld-in-typed">Make it calmer</span><span className="ld-in-send"><G of={I.send} /></span></div>
      </div>
      <div className="ld-in-me ld-in-p2me"><G of={I.target} /></div>
    </>
  );
}

/** 3 · The lean fills in, and a skill is switched on and off. */
function Lean() {
  return (
    <>
      <div className="ld-in-box ld-in-lean">
        <div className="ld-in-lean-h">
          <span className="ld-in-quad"><i className="c-sand" /><i className="c-sea" /><i className="c-marsh" /><i className="c-chalk" /></span>
          <div><div className="ld-in-t">DESIGN.md</div><div className="ld-in-n">12 colours · 5 voices · 4 pt step</div></div>
        </div>
        <div className="ld-in-lab">Colours</div>
        <div className="ld-in-sws"><i className="c-sand" /><i className="c-sea" /><i className="c-marsh" /><i className="c-buoy" /><i className="c-night" /><i className="c-chalk" /></div>
        <div className="ld-in-lab">Voices</div>
        <div className="ld-in-voices"><b>Aa</b><em>Aa</em><span>14:32</span></div>
        <div className="ld-in-lab">Step</div>
        <div className="ld-in-bars"><i /><i /><i /><i /><i /></div>
      </div>
      <div className="ld-in-skills">
        <div className="ld-in-lab">Skills</div>
        <div className="ld-in-box ld-in-sk"><div><div className="ld-in-t">/awwwards</div><div className="ld-in-n">Sites at award level</div></div><span className="ld-in-switch on" /></div>
        <div className="ld-in-box ld-in-sk"><div><div className="ld-in-t">/brandkit</div><div className="ld-in-n">Brand boards and logos</div></div><span className="ld-in-switch on" /></div>
        <div className="ld-in-box ld-in-sk"><div><div className="ld-in-t">/stageshow</div><div className="ld-in-n">Product pictures that move</div></div><span className="ld-in-switch" /></div>
        <div className="ld-in-more"><G of={I.plus} />2 more skills</div>
      </div>
    </>
  );
}

/** 4 · Checks finds one thing, Fix clears it, Build puts the frame in step. */
function Build() {
  return (
    <>
      <div className="ld-in-fr ld-in-p4f">
        <div className="ld-in-fr-n">
          Desktop / Today
          <span className="ld-in-swap">
            <span className="warn ld-in-4w"><G of={I.alert} />1 to fix</span>
            <span className="ok ld-in-4p"><G of={I.check} />passed</span>
          </span>
        </div>
        <img src={desktop} alt="" />
      </div>
      <span className="ld-in-mark ld-in-p4m">1</span>
      <div className="ld-in-col">
        <div className="ld-in-box ld-in-find ld-in-p4find">
          <span className="ld-in-swap"><span className="ld-in-mark ld-in-4wm">1</span><span className="ld-in-mark done ld-in-4p"><G of={I.check} /></span></span>
          <div>
            <div className="ld-in-t">The week's bars run off the edge at 320 wide</div>
            <div className="ld-in-n">Desktop / Today<span className="ld-in-swap"><b className="ld-in-4w">Fix</b><span className="ok ld-in-4p">Fixed</span></span></div>
          </div>
        </div>
        <div className="ld-in-box ld-in-built">
          <div className="ld-in-bl"><G of={I.check} /><div><div className="ld-in-t">Web / Launch</div><code>src/pages/web-launch.html</code></div><span>In step</span></div>
          <div className="ld-in-rule" />
          <div className="ld-in-bl">
            <span className="ld-in-swap">
              <G of={I.ring} more="idle ld-in-4n" />
              <G of={I.check} more="ld-in-4b" />
            </span>
            <div><div className="ld-in-t">Desktop / Today</div><div className="ld-in-swap"><div className="ld-in-n ld-in-4n">Not built yet</div><code className="ld-in-4b">src/pages/desktop.html</code></div></div>
            <span className="ld-in-4b">In step</span>
          </div>
          <div className="ld-in-go">
            <span className="ld-in-n ld-in-swap"><span className="ld-in-4n">2 frames, 1 built</span><span className="ld-in-4b">2 frames, 2 built</span></span>
            <span className="ld-in-pill">Build</span>
          </div>
        </div>
      </div>
      <div className="ld-in-me ld-in-p4me"><G of={I.target} /></div>
    </>
  );
}

/** `agent`: the lead's name in the open session, where there is one. */
export function DesignIntro({ agent }: { agent?: string }) {
  const [open, setOpen] = useState(() => !seen());
  const [tab, setTab] = useState(0);
  const [auto, setAuto] = useState(true);
  const [hidden, setHidden] = useState(() => document.hidden);
  // Bumped when the window comes back, so the plate fills again with a fresh 9s.
  const [round, setRound] = useState(0);
  const still = useStill();
  const ref = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const pressedOutside = useRef(false);
  // The design it lies over closed under it (its folder gone): it still fades.
  useSheetParting(ref);

  // The keyboard starts on the sheet itself, not on Start drawing: a button given the focus as the sheet opens wore its
  // focus ring before any key was pressed. Tab reaches the points and Start drawing, and Enter on the sheet still starts.
  useEffect(() => {
    const d = ref.current;
    if (!open || !d) return;
    openSheet(d);
    frame.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    const on = () => {
      setHidden(document.hidden);
      if (!document.hidden) setRound((r) => r + 1);
    };
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);

  const playing = open && auto && !still && !hidden;
  useEffect(() => {
    if (!playing) return;
    const t = window.setTimeout(() => setTab((n) => (n + 1) % POINTS.length), STEP);
    return () => window.clearTimeout(t);
  }, [playing, tab, round]);

  if (!open) return null;
  const close = () => {
    markSeen();
    // The sheet and its scrim fade first (sheet.ts), then it closes.
    closeSheet(ref.current, () => setOpen(false));
  };
  const pick = (n: number) => {
    setTab(n);
    setAuto(false);
  };
  const agentName = agent || "Your agent";

  return (
    <dialog
      ref={ref}
      className="lc-sheet ld-intro"
      aria-labelledby="ld-in-title"
      data-still={still || undefined}
      onCancel={(e) => (e.preventDefault(), close())}
      onClose={() => open && close()}
      onPointerDown={(e) => (pressedOutside.current = e.target === ref.current)}
      onClick={(e) => e.target === ref.current && pressedOutside.current && close()}
    >
      <div ref={frame} className="lc-sheet-frame ld-in-frame" tabIndex={-1} onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && (e.preventDefault(), close())}>
        <div key={tab} className="ld-in-pic" aria-hidden>
          {tab === 0 ? <Canvas agent={agentName} /> : tab === 1 ? <Change agent={agentName} /> : tab === 2 ? <Lean /> : <Build />}
        </div>
        <button type="button" className="ld-in-x" aria-label="Close" onClick={close}>
          <I.close size={16} />
        </button>
        <div className="ld-in-copy">
          <div className="ld-in-kicker">Liner Design</div>
          <h2 id="ld-in-title" className="ld-in-title">Draw it here, build it in the same session</h2>
          <div className="ld-in-pts">
            {POINTS.map((p, i) => (
              <button key={p.t} type="button" className="ld-in-pt" aria-pressed={tab === i} data-auto={(playing && tab === i) || undefined} onClick={() => pick(i)}>
                {playing && tab === i && <i key={`${tab}.${round}`} className="ld-in-prog" />}
                <p.icon />
                <span>
                  <span className="ld-in-t">{p.t}</span>
                  <span className="ld-in-n">{p.n}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="ld-in-foot">
          <button type="button" className="lc-btn" data-kind="accent" onClick={close}>
            Start drawing
          </button>
        </div>
      </div>
    </dialog>
  );
}
