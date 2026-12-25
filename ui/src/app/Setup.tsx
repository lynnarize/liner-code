/*
  The first-time setup (the owner approved the playable mockup, 2026-12-23: "build it as shown"). It opens on a cover over the whole
  window: the mark folds in the middle, draws in, turns into a hole of its own shape, and the hole opens onto the welcome
  (bend-fold.ts has every value, worked out from the time). Then three steps, one thing each: Look, Agents and Projects. One mark and
  one main button go all the way through: each step says where they stand (data-head, data-foot) and they travel there, so nothing
  is drawn twice. Every step stays mounted, so a pick survives going back, and the ones not shown are inert. No step scrolls as a page: a list too
  long for the window scrolls inside its own panel (setup.css). At the end the setup's sheet narrows into the app's own, which is mounted
  under it by then (App.tsx), while the lists slide in from the left. Under Reduce motion the cover stands still for a moment, and
  every step and the way out are simply there.
*/
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { FoundRepo, ProviderInfo, Settings, SystemCheck } from "@contracts";
import { castOf, LANGUAGES, languageOf, type Language } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { prefersReducedMotion } from "@liner/lib/spring";
import { AppIconPicture, BendFolds } from "./Bend";
import { BLUE, COVER_MARK, DONE, GATHER, ICE, openingAt, put, STEP_MAX } from "./bend-fold.ts";
import { bridge } from "./bridge";
import { CanvasPick, canvasFor, setCanvas } from "./CanvasPick";
import { canvasOf, type LookSide } from "./canvas";
import { getState, rpc, useEngine } from "./engine";
import { I, ModelMark, StateMark, type MarkKind } from "./icons";
import { chooseLanguage, leftOff } from "./language";
import { sideOf, updateLook, useLook, type Look } from "./look";
import { ACCENTS, ACTIONS } from "./look-choices";
import { MOTION } from "./motion";
import { PaneCheck } from "./Pane";
import { Badge, LookAgain, takeFocus, Unfold, usePresence } from "./ui";
import { andList } from "./list-words";
import { modelLabel, pairReady, plural, shortName, since } from "./model";
import { startModel, StartPick } from "./Models";
import * as os from "./os";
import { Select } from "./Select";
import { AGENT_TOOLS } from "./settings/tools";
import { LOOK_FOR_MS, LOOK_MS } from "./sign-in-wait";
import { readThemes } from "./themes";
import "./setup.css";

type Start = NonNullable<Settings["start"]>;
type Adds = { count: number; run: () => Promise<void> };

/** Each tool shows its own mark, in the same ink as in the model picker; the tools, their order and names are the one list every place uses (settings/tools.ts). */
const TOOLS: { id: ProviderInfo["id"]; mark: MarkKind; name: string; beta?: boolean }[] = AGENT_TOOLS.map((t) => ({ id: t.id, mark: t.id === "claude" ? "claudecode" : t.id, name: t.name.replace(/ CLI$/, ""), beta: t.beta }));
/** The API key that stands in for a tool's own sign-in. */
const KEY_OF: Partial<Record<string, string>> = { claude: "anthropic", codex: "openai" };
/** A tool's state, the way its line says it: a tool still asking you to sign in (with no key standing in) isn't ready. */
const toolState = (p: ProviderInfo | undefined, id: string, keys: string[]) => (!p ? "looking" : p.available && p.adapter ? (p.signedIn === false && !keys.includes(KEY_OF[id] ?? "") ? "signin" : "ready") : p.available ? "soon" : "install");
type ToolRow = (typeof TOOLS)[number] & { p?: ProviderInfo; state: ReturnType<typeof toolState> };
/** Every tool with how it stands now. */
function useTools(): ToolRow[] {
  const providers = useEngine((s) => s.providers);
  const keys = useEngine((s) => s.keys);
  return useMemo(() => TOOLS.map((t) => ({ ...t, p: providers.find((x) => x.id === t.id), state: toolState(providers.find((x) => x.id === t.id), t.id, keys) })), [providers, keys]);
}
/** The keys that work today. The ones still to come are in Settings › Agent tools. */
const KEYS: { id: "anthropic" | "openai"; name: string }[] = [
  { id: "anthropic", name: "Anthropic" },
  { id: "openai", name: "OpenAI" },
];
/** Those a tool here can use: a key stands in for the sign-in of a tool that is installed, never for the tool. */
const keysFor = (tools: Pick<ToolRow, "id" | "state">[]) => KEYS.filter((k) => tools.some((t) => KEY_OF[t.id] === k.id && (t.state === "signin" || t.state === "ready")));
/** What to do while no tool is ready: only what would get you one. */
function noAgent(tools: Pick<ToolRow, "id" | "state">[]): string {
  const out = tools.filter((t) => t.state === "signin");
  if (!out.length) return "Install one to start. It runs on your own account, and Liner Code never sees a sign-in.";
  return out.some((t) => KEY_OF[t.id]) ? "Sign in to one, install another, or use an API key. It runs on your own account, and Liner Code never sees a sign-in." : "Sign in to one, or install another. It runs on your own account, and Liner Code never sees a sign-in.";
}

/** The steps, in order. The last one's button is what starts. */
export const STEPS = ["Welcome", "Look", "Agents", "Projects"] as const;
const LAST = STEPS.length - 1;
/** How long the mark, the button and the words take to a step (setup.css, --wel-go). */
const GO_MS = 460;
/** The way into the app (setup.css has the words' fade). */
const LEAVE_MS = 520;
const LEAVE_EASE = "cubic-bezier(0.2, 0, 0, 1)";

/** What of the setup a change of language carries over to the page it loads again as: the step, who works, and what is ticked and typed in Projects. */
type Kept = { step: number; start?: Start; picked: string[]; sample: boolean; clone: string };
const keptSetup = (): Partial<Kept> => {
  const back = leftOff();
  return back?.at === "setup" ? (back as Partial<Kept>) : {};
};

export function Setup({ cover, leaving, onDone, onGone }: { /** Whether it opens on its cover (App.tsx). */ cover: boolean; /** You have been through it, and the app is mounted under it. */ leaving: boolean; /** The app is about to be set up: where it opens is Home. */ onDone: () => void; /** It has left the window. */ onGone: () => void }) {
  // After a change of language it goes on from the step it was on, and the cover, which has been seen, isn't.
  const [was] = useState(keptSetup);
  const [step, setStep] = useState(() => Math.min(LAST, Math.max(0, Math.trunc(Number(was.step) || 0))));
  const [covered, setCovered] = useState(cover && was.step === undefined);
  const root = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const bodies = useRef<(HTMLElement | null)[]>([]);
  const head = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  const skip = useRef<HTMLButtonElement>(null);

  // What the main button adds, kept here so its words can say it.
  const [adds, setAdds] = useState<Adds>({ count: 0, run: async () => {} });
  // Who works, once you have said so here. Until then it's what was saved, else what your tools make of it (startNow).
  const [start, setStart] = useState<Start | undefined>(was.start);
  const [busy, setBusy] = useState(false);
  const language = useEngine((s) => languageOf(s.settings.language));
  // What is ticked and typed in Projects, for a change of language to take along.
  const ticks = useRef<Pick<Kept, "picked" | "sample" | "clone">>({ picked: was.picked ?? [], sample: was.sample === true, clone: was.clone ?? "" });
  const tools = useTools();
  const looking = tools.every((t) => t.state === "looking");
  const ready = tools.filter((t) => t.state === "ready");

  /* ---------- The one mark and the one button ---------- */
  const at = useRef(step);
  // When what stands under the pointer last changed (the cover went, a step turned, the app is asked for). What moves just after it travels, and a window or a list that changes size later is simply followed; the second press of a double click just after it is held back (below).
  const went = useRef(-Infinity);
  const place = useCallback((travel: boolean) => {
    const b = bodies.current[at.current];
    const h = b?.querySelector<HTMLElement>("[data-head]");
    const f = b?.querySelector<HTMLElement>("[data-foot]");
    if (!b || !h || !f || !head.current || !foot.current) return;
    for (const el of [head.current, foot.current]) el.style.transition = travel ? "" : "none";
    head.current.style.transform = `translate(${Math.round(b.offsetWidth / 2 - 28)}px, ${Math.round(h.offsetTop + h.offsetHeight / 2 - 28)}px)`;
    foot.current.style.transform = `translateY(${Math.round(f.offsetTop)}px)`;
  }, []);
  useLayoutEffect(() => {
    const travel = at.current !== step;
    at.current = step;
    if (travel) went.current = performance.now();
    place(travel);
  }, [step]);
  useLayoutEffect(() => {
    // The panels too, not only the window: tools are found, a list opens and a key's field unrolls while you look.
    const ro = new ResizeObserver(() => place(performance.now() - went.current < GO_MS));
    ro.observe(sheet.current!);
    for (const b of bodies.current) for (const el of b?.children ?? []) ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const go = (to: number) => {
    setStep(to);
    // Back goes away on the welcome, so the keyboard goes to the button that stays.
    if (!to) main.current?.focus({ preventScroll: true });
  };
  const uncover = useCallback(() => {
    went.current = performance.now();
    setCovered(false);
  }, []);
  // No ring on Continue as the page takes the keyboard, unless it was the keyboard that brought you (bridge.ts ringsForKeys).
  useLayoutEffect(() => document.documentElement.setAttribute("data-pointer", ""), []);
  useEffect(() => {
    if (!covered) main.current?.focus({ preventScroll: true });
  }, [covered]);

  // One guard over the whole window, so no control needs one of its own and the app that comes in under the setup has it too.
  useEffect(() => {
    const second = (e: MouseEvent) => {
      if (!meantForBefore(e.detail, performance.now() - went.current)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const presses = ["mousedown", "click", "dblclick"] as const;
    for (const k of presses) window.addEventListener(k, second, true);
    // Under Reduce motion the setup is gone the moment you press, and the second press is still to come.
    return () => void window.setTimeout(() => presses.forEach((k) => window.removeEventListener(k, second, true)), SECOND_MS);
  }, []);

  /* ---------- The way out ---------- */
  // The button that was pressed has the keyboard back when it is yours to press again: disabled while the setup is busy, it lost it to the page.
  const pressed = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (busy || !pressed.current) return;
    if (!document.activeElement || document.activeElement === document.body) pressed.current.focus({ preventScroll: true });
    pressed.current = null;
  }, [busy]);
  const finish = async (skipped: boolean) => {
    if (busy) return;
    pressed.current = skipped ? skip.current : main.current;
    went.current = performance.now();
    setBusy(true);
    try {
      if (!skipped) await adds.run();
      // Skipped, nothing is said for you but that you have been here.
      const who = skipped ? undefined : startNow(start);
      // Before it is saved: the app is mounted the moment it is, and Home is what it should open on.
      onDone();
      await rpc("settings.save", { onboarded: true, ...(who && { start: who }) });
      // The app takes over as soon as it hears of it. Set back in the same moment (Start setup in another window) it never does, and the step is yours again.
      window.setTimeout(() => setBusy(false), 2000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  // Saves the key typed on Agents, while one is typed there and not saved. Going on saves it, or it would be gone with the page and nothing said.
  const unsaved = useRef<(() => Promise<boolean>) | null>(null);
  const next = async () => {
    if (busy) return;
    if (step === LAST) return finish(false);
    if (STEPS[step] === "Agents" && unsaved.current) {
      pressed.current = main.current;
      setBusy(true);
      const kept = await unsaved.current();
      setBusy(false);
      // Why not is said already, and the key is still in its field.
      if (!kept) return;
    }
    go(step + 1);
  };
  useLayoutEffect(() => (leaving ? leave(root.current!, sheet.current!, onGone) : undefined), [leaving]);

  const starting = busy ? (adds.count ? "Adding…" : "Starting…") : undefined;
  const words = step < LAST ? "Continue" : starting ?? (adds.count ? `Bring in ${plural(adds.count, "project")} and start` : looking || ready.length ? "Start" : "Start without an agent");
  // The marks on either side of Liner's on the Agents step: the tools you have, the ready ones first.
  const cards = [...tools].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state)).slice(0, 2);
  const agents = looking
    ? { title: "Looking for your agents", line: `Liner Code runs the tools you already have, on your own accounts. It is looking for them on ${os.here}.` }
    : ready.length
      ? { title: "Found your agents", line: "Liner Code runs the tools you already have, on your own accounts. It never sees a sign-in." }
      : { title: "No agent is ready yet", line: noAgent(tools) };
  const said = ["Welcome to Liner Code", "Make it yours", agents.title, "Bring in a project"][step];
  const page = (i: number) => ({ ref: (el: HTMLElement | null) => void (bodies.current[i] = el), at: i === step ? "on" : i < step ? "past" : "next", held: busy }) as const;

  return (
    <div ref={root} className="lc-wel" data-over={leaving || undefined}>
      <main ref={sheet} className="lc-wel-sheet" aria-label="Set up Liner Code" inert={covered || leaving || undefined}>
        <Page {...page(0)} label={STEPS[0]} big title="Welcome to Liner Code" line={`Choose how it looks, see which agents are on ${os.here}, and bring in a project.`}>
          <Foot />
          <button ref={skip} type="button" className="lc-wel-skip l-focus" disabled={busy} onClick={() => void finish(true)}>
            Skip for now
          </button>
        </Page>
        <Page {...page(1)} label={STEPS[1]} title="Make it yours" line="Pick a look and a canvas. The window changes as you choose.">
          <Looks />
          <Foot />
        </Page>
        <Page {...page(2)} label={STEPS[2]} title={agents.title} line={agents.line}>
          <Tools tools={tools} unsaved={unsaved}>
            <Work said={start} onSay={setStart} looking={looking} />
          </Tools>
          <Foot />
        </Page>
        <Page {...page(3)} label={STEPS[3]} title="Bring in a project" line="Tick the ones you want. Agents work inside them, and every turn can be undone.">
          <Projects onAdds={setAdds} ticks={ticks} />
          <Foot />
        </Page>

        <div ref={head} className="lc-wel-hd" data-n={step}>
          {cards.map((t, i) => (
            <span key={i} className="lc-wel-sd" data-of="2" data-side={i ? "right" : "left"} aria-hidden>
              <ModelMark kind={t.mark} size={22} />
            </span>
          ))}
          <span className="lc-wel-sd" data-of="3" data-side="left" aria-hidden>
            <I.folder size={22} />
          </span>
          <span className="lc-wel-sd" data-of="3" data-side="right" aria-hidden>
            <I.branch size={22} />
          </span>
          <span className="lc-wel-tile" aria-hidden>
            <AppIconPicture finish="white" size={56} bare />
          </span>
          <svg className="lc-wel-mk" viewBox="0 0 128 128" width={112} height={112} role="img" aria-label="Liner">
            <BendFolds ink={BLUE} />
          </svg>
        </div>
        <div ref={foot} className="lc-wel-ft">
          <div className="lc-wel-go" data-n={step}>
            <button type="button" className="lc-wel-back l-focus" aria-label="Back" disabled={!step || busy} onClick={() => go(step - 1)}>
              <I.back size={16} />
            </button>
            {/* The setup's one main button, in the action colour, all the way through. A held key presses it once. */}
            <button ref={main} type="button" className="lc-btn" data-kind="accent" data-size="lg" disabled={busy} onKeyDown={(e) => e.repeat && e.preventDefault()} onClick={next}>
              {words}
              <I.forward size={16} />
            </button>
          </div>
        </div>
        <span className="l-sr-only" role="status">
          {covered ? "" : said}
        </span>
        <Select name="Language" className="lc-wel-lang" align="end" options={LANGUAGES.map((l) => ({ value: l.id, label: l.name }))} value={language} onValueChange={(v) => !busy && void chooseLanguage(v as Language, { at: "setup", step, start, ...ticks.current }).catch((e: unknown) => toast.error(e instanceof Error ? e.message : String(e)))} />
      </main>
      {/* The window's top stays a place to drag it by; over the cover, only the corner its buttons are in, so a press anywhere else goes straight in. */}
      {!covered && <div className="lc-wel-drag" data-drag />}
      {covered && <Opening onOpen={uncover} />}
    </div>
  );
}

/** How long after the page changes under the pointer the second press of a double click may still come. */
const SECOND_MS = 600;
/** Whether a press was meant for what stood there before: the second or a later one of a double click (`detail` counts them) that comes just after the change. The keyboard's and a screen reader's are none of these, nor is one made on purpose later. */
function meantForBefore(detail: number, since: number): boolean {
  return detail > 1 && since < SECOND_MS;
}

/** Which tools stand beside the mark, first to last. */
const ORDER: ToolRow["state"][] = ["ready", "signin", "soon", "looking", "install"];

/* ---------- The opening ---------- */

/**
  The cover: the mark folds, rests, draws in and turns into a hole, and the hole opens onto the welcome behind it. It is drawn from refs
  in one frame loop, and React hears of it once, at the end. It starts when the welcome is drawn, its name's face loaded, so the hole opens
  onto a finished page. A press or any key goes straight in. Under Reduce motion the mark stands still for a moment and the cover goes.
*/
function Opening({ onOpen }: { onOpen: () => void }) {
  const cover = useRef<HTMLButtonElement>(null);
  const ground = useRef<HTMLSpanElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const mark = useRef<SVGGElement>(null);
  useLayoutEffect(() => {
    let raf = 0;
    let timer = 0;
    let gone = false;
    const frame = (t: number) => {
      const o = openingAt(t, cover.current!.offsetWidth, cover.current!.offsetHeight);
      put(mark.current!, o.pose, ICE);
      svg.current!.style.transform = `scale(${o.scale.toFixed(4)})`;
      svg.current!.style.opacity = String(o.opacity);
      ground.current!.style.clipPath = o.clip;
    };
    const still = prefersReducedMotion();
    // At GATHER it has folded and hasn't begun to draw in: the mark at rest.
    frame(still ? GATHER : 0);
    if (still) timer = window.setTimeout(onOpen, 700);
    else {
      let t = 0;
      let last = 0;
      const step = (now: number) => {
        t += Math.min(STEP_MAX, now - last);
        last = now;
        frame(t);
        if (t >= DONE) onOpen();
        else raf = requestAnimationFrame(step);
      };
      const begin = () => {
        if (gone) return;
        // The frame after the one that draws the welcome.
        raf = requestAnimationFrame(() => (raf = requestAnimationFrame((now) => ((last = now), step(now)))));
      };
      const wait = new Promise((r) => (timer = window.setTimeout(r, 400)));
      void Promise.race([document.fonts.load('600 30px "Instrument Sans Variable"').catch(() => {}), wait]).then(begin);
    }
    const key = (e: globalThis.KeyboardEvent) => {
      // The key that skips it does nothing more: Enter would press the button that takes the keyboard next.
      if (!e.metaKey && !e.ctrlKey && !e.altKey) e.preventDefault();
      onOpen();
    };
    window.addEventListener("keydown", key);
    return () => {
      gone = true;
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      window.removeEventListener("keydown", key);
    };
  }, [onOpen]);
  return (
    <>
      <button ref={cover} type="button" className="lc-wel-cover" tabIndex={-1} aria-label="Liner Code is opening. Press to go straight in." onClick={onOpen}>
        <span ref={ground} />
        <svg ref={svg} viewBox="0 0 128 128" width={COVER_MARK} height={COVER_MARK} aria-hidden>
          <BendFolds ref={mark} ink={ICE} />
        </svg>
      </button>
      <div className="lc-wel-corner" data-drag />
    </>
  );
}

/* ---------- Into the app ---------- */

/**
  The setup's sheet narrows into the app's own, wherever that stands (the lists hidden, dragged wider), while the lists slide in from
  the left and the words of one give way to the words of the other. What moves in the app is marked `data-arriving`, so the first
  moments at Quick motion don't end it (look.ts, entering). Returns the undoing, for a setup taken away before it was through.
*/
function leave(root: HTMLElement, sheet: HTMLElement, onGone: () => void) {
  if (prefersReducedMotion()) return void onGone();
  let raf = 0;
  let timer = 0;
  const moving: Animation[] = [];
  const arriving: Element[] = [];
  const begin = () => {
    const paper = document.querySelector<HTMLElement>(".lc-app > .lc-paper");
    if (!paper) return onGone();
    const from = sheet.getBoundingClientRect();
    const to = paper.getBoundingClientRect();
    const lists = [...document.querySelectorAll(".lc-app > .lc-side > *")];
    const page = [...paper.children];
    for (const el of [...lists, ...page]) (el.setAttribute("data-arriving", ""), arriving.push(el));
    const move = (el: Element, frames: Keyframe[], o: KeyframeAnimationOptions) => moving.push(el.animate(frames, { fill: "backwards", easing: "ease", ...o }));
    for (const el of lists) {
      move(el, [{ opacity: 0 }, {}], { duration: 260, delay: 120 });
      move(el, [{ translate: "-28px 0" }, { translate: "0 0" }], { duration: LEAVE_MS, easing: LEAVE_EASE });
    }
    for (const el of page) move(el, [{ opacity: 0 }, {}], { duration: 260, delay: 240 });
    const inset = [to.top - from.top, from.right - to.right, from.bottom - to.bottom, to.left - from.left].map((n) => `${n.toFixed(1)}px`).join(" ");
    move(sheet, [{ clipPath: "inset(-1px -1px -1px -1px round 13px)" }, { clipPath: `inset(${inset} round 12px)` }], { duration: LEAVE_MS, easing: LEAVE_EASE, fill: "both" });
    move(sheet, [{ opacity: 1 }, { opacity: 0 }], { duration: 180, delay: 260, fill: "both" });
    // Its words fade (setup.css).
    root.setAttribute("data-leaving", "");
    timer = window.setTimeout(onGone, LEAVE_MS + 20);
  };
  // The app is drawn under the setup before anything moves, so what mounting it costs isn't in the motion: it starts once two frames in a row have come on time, or after a moment whatever they do.
  const from = performance.now();
  let last = 0;
  let calm = 0;
  const settled = (now: number) => {
    calm = last && now - last < 40 ? calm + 1 : 0;
    last = now;
    if (calm > 1 || now - from > 400) begin();
    else raf = requestAnimationFrame(settled);
  };
  raf = requestAnimationFrame(settled);
  return () => {
    cancelAnimationFrame(raf);
    clearTimeout(timer);
    for (const a of moving) a.cancel();
    for (const el of arriving) el.removeAttribute("data-arriving");
  };
}

/* ---------- The parts of a step ---------- */

/** Where the main button stands in a step: room kept for it, since the one button travels there. */
const Foot = () => <div data-foot />;

/** A step: room for the mark, its title and line, and what is in it. `held`: what you chose is being brought in, so nothing in it changes until that is done or has failed. */
function Page({ ref, at, held, label, big, title, line, children }: { ref: (el: HTMLElement | null) => void; at: "past" | "on" | "next"; held: boolean; label: string; big?: boolean; title: string; line: ReactNode; children: ReactNode }) {
  return (
    <section ref={ref} className="lc-wel-step" data-at={at} data-big={big || undefined} aria-label={label} inert={at !== "on" || held || undefined}>
      <div data-head />
      <div className="lc-wel-t">
        <h1>{title}</h1>
        <p>{line}</p>
      </div>
      {children}
    </section>
  );
}

/** One of a few: one stop for Tab, and the arrows move the pick (as CanvasPick.tsx has it). */
function Radios({ label, className, children }: { label: string; className: string; children: ReactNode }) {
  const arrows = (e: KeyboardEvent<HTMLElement>) => {
    const by = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")];
    const i = all.indexOf(e.target as HTMLElement);
    if (!by || i < 0) return;
    e.preventDefault();
    const next = all[(i + by + all.length) % all.length];
    next.focus();
    next.click();
  };
  return (
    <span className={className} role="radiogroup" aria-label={label} onKeyDown={arrows}>
      {children}
    </span>
  );
}

/**
  A row: a tile with a mark (or a state mark for something this computer needs), a title over one grey line, and what you
  can do at its end.
*/
function Row({ lead, title, line, end, off }: { lead: ReactNode; title: ReactNode; line?: ReactNode; end?: ReactNode; off?: boolean }) {
  return (
    <div className="lc-wel-row" data-off={off || undefined}>
      <span className="lc-wel-ic">{lead}</span>
      <div className="lc-wel-rt">
        <div className="lc-wel-title">{title}</div>
        {line && <div className="lc-wel-line">{line}</div>}
      </div>
      {end && <div className="lc-wel-end">{end}</div>}
    </div>
  );
}

/** A quiet text button. */
const Tb = ({ children, onClick, title, disabled }: { children: ReactNode; onClick: () => void; title?: string; disabled?: boolean }) => (
  <button type="button" className="lc-wel-tb l-focus" title={title} disabled={disabled} onClick={onClick}>
    {children}
  </button>
);

/** Which maker a key is for. */
const Pill = ({ children, onClick, on }: { children: ReactNode; onClick: () => void; on?: boolean }) => (
  <button type="button" className="lc-wel-pill l-focus" aria-pressed={on} data-on={on || undefined} onClick={onClick}>
    {children}
  </button>
);

/* ---------- Look ---------- */

/** The window drawn small, in the canvas a look wears: the list at the left, the sheet with its message box. */
function Window({ look, side, half }: { look: Look; side: LookSide; half?: boolean }) {
  const c = canvasOf(look, side);
  return (
    <span className="lc-wel-win" data-half={half || undefined} style={{ background: c.tab, color: c.line }}>
      <i />
      <span style={{ background: c.sheet }} />
    </span>
  );
}
const MODES: { id: Look["theme"]; name: string }[] = [
  { id: "system", name: "System" },
  { id: "light", name: "Light" },
  { id: "dark", name: "Dark" },
];

/** Every choice goes on the page at once and is the one Settings › Appearance shows (updateLook). */
function Looks() {
  const look = useLook();
  // One of your own themes sets every colour whole, so none of these is the one in use while it is on; a press goes back to Liner's own, as in Settings.
  const own = Boolean(look.custom) && readThemes().some((t) => t.id === look.custom);
  const side = sideOf(look);
  const pick = (p: Partial<Look>) => void updateLook({ ...p, custom: undefined });
  const radio = (on: boolean, first: boolean) => ({ type: "button", role: "radio", "aria-checked": on, tabIndex: on || first ? 0 : -1 }) as const;
  const accent = !own && ACCENTS.some((a) => a.id === look.accent);
  // The main buttons' colour is no part of a theme, so its pick stands with one on, as in Settings.
  const action = ACTIONS.some((a) => a.id === look.action);
  return (
    <div className="lc-wel-pn">
      <div className="lc-wel-look">
        <div>
          <div className="lc-wel-lab">Mode</div>
          <Radios label="Mode" className="lc-wel-modes">
            {MODES.map((m, i) => (
              <button key={m.id} {...radio(!own && look.theme === m.id, own && !i)} className="lc-wel-mode l-focus" onClick={() => pick({ theme: m.id })}>
                <span className="lc-wel-pic" aria-hidden>
                  {m.id !== "dark" && <Window look={look} side="light" />}
                  {m.id !== "light" && <Window look={look} side="dark" half={m.id === "system"} />}
                </span>
                {m.name}
              </button>
            ))}
          </Radios>
        </div>
        <div>
          <div className="lc-wel-lab">Accent</div>
          <Radios label="Accent" className="lc-wel-sws">
            {ACCENTS.map((a, i) => (
              <button key={a.id} {...radio(accent && look.accent === a.id, !accent && !i)} className="lc-wel-sw l-focus" aria-label={a.name[0].toUpperCase() + a.name.slice(1)} style={{ background: a.color }} onClick={() => pick({ accent: a.id })} />
            ))}
          </Radios>
          <div className="lc-wel-lab">Main buttons</div>
          <Radios label="Main buttons" className="lc-wel-sws">
            {ACTIONS.map((a, i) => (
              <button key={a.id} {...radio(action && look.action === a.id, !action && !i)} className="lc-wel-sw l-focus" aria-label={a.label} style={{ background: a.color }} onClick={() => updateLook({ action: a.id })} />
            ))}
          </Radios>
        </div>
      </div>
      <div className="lc-wel-canvas">
        <div className="lc-wel-lab">
          Canvas <span>{canvasFor(side)}</span>
        </div>
        <CanvasPick look={look} side={side} onPick={(id) => pick({ canvas: setCanvas(look, side, id) })} />
      </div>
    </div>
  );
}

/* ---------- Agents ---------- */

/** What this computer lacks for agents to work, a row each, only when it does. The panel's one Look again checks it anew (Tools). */
function SystemRows({ mac, onRun }: { mac: SystemCheck | null; onRun: (command: string) => void }) {
  if (!mac) return null;
  return (
    <>
      {mac.install && (
        <Row
          lead={<StateMark state="needs" size={14} />}
          title={`${os.Here} needs Apple's command line tools`}
          line={`${andList([!mac.git && "Git", !mac.python && "Python"].filter((x) => x !== false)) || "Git and Python"} come with them. Apple's installer takes a few minutes.`}
          end={<Tb onClick={() => onRun(mac.install!)}>Install</Tb>}
        />
      )}
      {!mac.rg && (
        <Row
          lead={<StateMark state="needs" size={14} />}
          title={`${os.Here} needs ripgrep`}
          line={mac.rgInstall ? "Agents search code with it; without it, their first search fails." : "Agents search code with it. Install it from github.com/BurntSushi/ripgrep."}
          end={mac.rgInstall && <Tb onClick={() => onRun(mac.rgInstall!)}>Install</Tb>}
        />
      )}
    </>
  );
}

function Tools({ tools, unsaved, children }: { tools: ToolRow[]; /** Where it leaves how to save a key that is typed and not saved. */ unsaved: { current: (() => Promise<boolean>) | null }; /** Who works, between the tools and the key. */ children: ReactNode }) {
  const keys = useEngine((s) => s.keys);
  const [checking, setChecking] = useState(false);
  const [keyFor, setKeyFor] = useState<"anthropic" | "openai" | null>(null);
  const [value, setValue] = useState("");
  // The tools whose sign-in you opened, so their line says it is waited for until the tool says it is through.
  const [asked, setAsked] = useState<ReadonlySet<string>>(new Set());
  const here = tools.filter((r) => r.state !== "install");
  const gone = tools.filter((r) => r.state === "install");
  const loaded = here.some((r) => r.state !== "looking") || gone.length > 0;
  // On Windows both come by npm alone (engine providers/install.ts): with none there is nothing to press for them, so what they wait on is said.
  const needsNode = os.windows && gone.some((r) => (r.id === "claude" || r.id === "codex") && r.p && !r.p.install);

  // Whether it was kept.
  const save = async () => {
    const key = value.trim();
    if (!key || !keyFor) return false;
    try {
      // The engine takes it first, then the keychain keeps it for the next launch: a key it turns away isn't kept.
      await rpc("keys.set", { provider: keyFor, key });
      await bridge.keychainSet(`key:${keyFor}`, key);
      if (keyFor === "anthropic") await rpc("settings.save", { claudeBilling: "key" });
      toast.success(`${KEYS.find((k) => k.id === keyFor)?.name} key saved`, { description: `Kept in ${os.keyStore("this Mac's keychain")}.` });
      setKeyFor(null);
      setValue("");
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      return false;
    }
  };
  unsaved.current = keyFor && value.trim() ? save : null;
  // One you are typing stays open, whatever a look at the tools finds meanwhile.
  const usable = keysFor(tools);
  const [mac, setMac] = useState<SystemCheck | null>(null);
  const checkMac = () => rpc("system.check", {}).then(setMac, () => {});
  useEffect(() => void checkMac(), []);
  // One Look again for all of it: the tools and what this computer lacks, busy until both have answered. Tools that couldn't be looked for say so, as any call turned down does.
  const look = () => {
    setChecking(true);
    void Promise.allSettled([rpc("providers.refresh", {}), checkMac()]).then(([asked]) => {
      setChecking(false);
      if (asked.status === "rejected") throw asked.reason;
    });
  };
  // Back from the Terminal, where one was signed in or put in: they are looked for by themselves. Only once something was opened there from here.
  const went = useRef(false);
  const inTerminal = (command: string) => ((went.current = true), bridge.runInTerminal(command));
  const back = useRef(() => {});
  back.current = () => void (went.current && !checking && look());
  useEffect(() => {
    const on = () => back.current();
    window.addEventListener("focus", on);
    return () => window.removeEventListener("focus", on);
  }, []);
  // While a sign-in is waited for, as its row says, the tools are asked every few seconds too: a browser may finish it with this window in view.
  const waits = tools.some((r) => r.state === "signin" && asked.has(r.id));
  useEffect(() => {
    if (!waits) return;
    const until = Date.now() + LOOK_FOR_MS;
    const every = window.setInterval(() => (Date.now() < until ? void rpc("providers.refresh", {}).catch(() => {}) : window.clearInterval(every)), LOOK_MS);
    return () => window.clearInterval(every);
  }, [waits, asked]);
  // What a tool's row says under its name, and what it offers at its end: Ready, Sign in, or why there is nothing to press.
  const lineOf = (r: ToolRow) =>
    r.state === "looking" ? <span className="l-shimmer">Looking for it</span> : r.state === "ready" ? [r.p?.version, r.p?.detail].filter(Boolean).join(" · ") || "Installed" : r.state === "signin" ? [r.p?.version, asked.has(r.id) ? "waiting for the sign-in in Terminal" : "not signed in"].filter(Boolean).join(" · ") : "Installed · Liner Code can't drive it yet";
  const endOf = (r: ToolRow) =>
    r.state === "ready" ? (
      <span className="lc-wel-ok">
        <I.check size={12} />
        Ready
      </span>
    ) : r.state === "signin" ? (
      <Tb title={`${r.p!.login}, in Terminal`} onClick={() => (setAsked((s) => new Set(s).add(r.id)), inTerminal(r.p!.login))}>
        Sign in
      </Tb>
    ) : undefined;
  const nameOf = (r: ToolRow) => (
    <>
      {r.name}
      {r.beta && <Badge>Beta</Badge>}
    </>
  );

  return (
    <div className="lc-wel-pn">
      <div className="lc-wel-list">
        <SystemRows mac={mac} onRun={inTerminal} />
        {needsNode && <Row lead={<StateMark state="needs" size={14} />} title={`${os.Here} needs Node.js`} line="Claude Code and Codex are installed with it. Get it from nodejs.org, then open Liner Code again." />}
        {here.map((r) => (
          <Row key={r.id} off={r.state === "soon"} lead={<ModelMark kind={r.mark} size={14} />} title={nameOf(r)} line={<span className="lc-wel-cut">{lineOf(r)}</span>} end={endOf(r)} />
        ))}
        {gone.length > 0 && (
          <div className="lc-wel-gone">
            {gone.map((r) => (
              <div key={r.id}>
                <span className="lc-wel-ic">
                  <ModelMark kind={r.mark} size={14} />
                </span>
                <span className="lc-wel-title">{nameOf(r)}</span>
                {r.p?.install ? (
                  <Tb title={r.p.install} onClick={() => inTerminal(r.p!.install!)}>
                    Install
                  </Tb>
                ) : (
                  <span className="lc-wel-line">Not on {os.here}</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      {children}
      <div className="lc-wel-last">
        {(usable.length > 0 || keyFor) && (
          <button type="button" className="lc-wel-more l-focus" aria-expanded={Boolean(keyFor)} aria-controls="lc-wel-key" onClick={() => (setKeyFor((k) => (k ? null : usable[0].id)), setValue(""))}>
            <span>
              <I.key size={14} />
            </span>
            Use an API key instead
          </button>
        )}
        <LookAgain looking={!loaded || checking} onLook={look} />
      </div>
      <div id="lc-wel-key" className="lc-wel-keys">
          <Unfold open={Boolean(keyFor)}>
            <div className="lc-wel-key">
              {KEYS.filter((k) => usable.includes(k) || k.id === keyFor).map((k) => (
                <Pill key={k.id} on={keyFor === k.id} onClick={() => setKeyFor(k.id)}>
                  {keys.includes(k.id) && <I.check size={12} />}
                  {k.name}
                </Pill>
              ))}
              <span className="lc-wel-keyf">
                <I.lock size={12} />
                <input ref={takeFocus} type="password" placeholder={keyFor === "anthropic" ? "sk-ant-…" : "sk-…"} value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => (e.key === "Enter" ? void save() : e.key === "Escape" && (setKeyFor(null), setValue("")))} aria-label={`${KEYS.find((k) => k.id === keyFor)?.name} key`} />
              </span>
              <button type="button" className="lc-btn" disabled={!value.trim()} onClick={() => void save()}>
                Save
              </button>
            </div>
          </Unfold>
      </div>
    </div>
  );
}

/** Who a new session starts with: what you said here, else what was saved, so running the setup again doesn't change it; unset, a pair when there can be one. With no model yet it stays unset, which reads as Fusion once two are ready. */
function startNow(said: Start | undefined, s: { providers: ProviderInfo[]; settings: Settings } = getState()): Start | undefined {
  const pair = castOf(s.providers, { picks: s.settings.picks });
  return said ?? s.settings.start ?? (pair ? (pairReady(pair) ? "pair" : "best") : undefined);
}

/**
  Who works: Fusion when two models are ready, the lead alone or the sidekick alone, with what that means beside it. A saved start
  that is none of the three has the picker it was chosen in, so nothing you chose before is lost here.
*/
function Work({ said, onSay, looking }: { said?: Start; onSay: (s: Start) => void; looking: boolean }) {
  const providers = useEngine((s) => s.providers);
  const settings = useEngine((s) => s.settings);
  // Who'd work, from the tools found: the lead and its sidekick, your own picks first.
  const pair = useMemo(() => castOf(providers, { picks: settings.picks }), [providers, settings.picks]);
  const two = pairReady(pair);
  const start = startNow(said, { providers, settings }) ?? "best";
  const name = (ref: string) => modelLabel(ref, providers);
  const one = startModel(start, pair);
  const line = !pair || !one ? "The model you connect, on everything" : one === "pair" ? `${name(pair.lead)} leads, ${name(pair.sidekick)} helps` : `${name(one)} alone, on everything`;
  const choices = two && pair ? [{ value: "pair", label: "Fusion" }, ...[pair.lead, pair.sidekick].map((ref) => ({ value: ref, label: shortName(name(ref)) }))] : [];
  return (
    <div className="lc-wel-work">
      <b>Who works</b>
      <span className="lc-wel-line lc-wel-cut" title={looking ? undefined : line}>
        {looking ? <span className="l-shimmer">Looking for models</span> : line}
      </span>
      {choices.some((c) => c.value === one) ? <Segmented aria-label="Who works" value={one!} options={choices} onValueChange={(v) => onSay(v === "pair" ? "pair" : `@${v}`)} /> : pair && <StartPick value={start} onPick={onSay} align="end" />}
    </div>
  );
}

/* ---------- Projects ---------- */

/** How many repositories show before you ask for them all, a row's height, and how many of them the list is ever tall: the half says there is more under it. */
const NEWEST = 4;
const REPO_H = 44;
const TALLEST = 6.5;

function Projects({ onAdds, ticks }: { onAdds: (a: Adds) => void; /** What is ticked and typed here now, and what was before the page loaded again in another language. */ ticks: { current: Pick<Kept, "picked" | "sample" | "clone"> } }) {
  const [found, setFound] = useState<FoundRepo[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(ticks.current.picked));
  const [first, setFirst] = useState<string[]>([]);
  // The sample project is the Demo's, so it's offered only while the Demo is shown.
  const showDemo = useEngine((s) => s.settings.showDemo === true);
  // Not when it's in your projects already (Home knows it the same way: the project the Demo works in).
  const hasSample = useEngine((s) => s.projects.some((p) => p.agent === "demo"));
  const offer = showDemo && !hasSample;
  // Offered, never ticked for you: nothing is added to your projects that you did not pick (the owner, 2026-11-29:
  // "don't auto import folder").
  const [sample, setSample] = useState(ticks.current.sample);
  const [open, setOpen] = useState(false);
  const [clone, setClone] = useState(ticks.current.clone);
  ticks.current = { picked: [...picked], sample, clone };
  const [cloning, setCloning] = useState(false);
  const cloningNow = useRef(false);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // A scan that fails says nothing turned up, rather than looking for ever.
    void rpc("projects.scan", {})
      .then((r) => {
        setFound(r);
        // The newest four are shown as an offer and none is ticked: a repository found on this Mac becomes a project only when you tick it.
        const newest = r.filter((x) => !x.added).slice(0, NEWEST).map((x) => x.path);
        setFirst(newest);
      })
      .catch(() => setFound([]));
  }, []);
  const roots = useMemo(() => [...new Set((found ?? []).map((f) => os.tilde(f.path.replace(/[\\/][^\\/]+$/, ""))))].slice(0, 2), [found]);
  const count = picked.size + (offer && sample ? 1 : 0);

  // What the main button adds: each pick, marked added as it goes, so a second press after a failure doesn't add it twice.
  useEffect(() => {
    onAdds({
      count,
      run: async () => {
        for (const path of [...picked]) {
          await rpc("project.add", { path });
          setPicked((p) => new Set([...p].filter((x) => x !== path)));
          setFound((f) => (f ?? []).map((x) => (x.path === path ? { ...x, added: true } : x)));
        }
        if (offer && sample) {
          await rpc("project.add", { path: "@sample" });
          setSample(false);
        }
      },
    });
  }, [count, picked, sample, offer]);

  const addFolder = async () => {
    const path = await bridge.pickFolder();
    if (!path) return;
    try {
      const p = await rpc("project.add", { path });
      setFound((f) => [{ path: p.path, name: p.name, branch: p.branch, lastCommitAt: p.lastCommitAt, added: true }, ...(f ?? []).filter((x) => x.path !== p.path)]);
      setPicked((s) => new Set([...s].filter((x) => x !== p.path)));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };
  const doClone = async () => {
    // Enter in the field isn't held back by the button's disabled look: a second one would clone it twice.
    if (!clone.trim() || cloningNow.current) return;
    cloningNow.current = true;
    setCloning(true);
    try {
      const p = await rpc("project.clone", { url: clone.trim() });
      setFound((f) => [{ path: p.path, name: p.name, branch: p.branch, lastCommitAt: p.lastCommitAt, added: true }, ...(f ?? []).filter((x) => x.path !== p.path)]);
      setClone("");
      toast.success(`Cloned ${p.name}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      cloningNow.current = false;
      setCloning(false);
    }
  };
  const pick = (path: string, yes: boolean) =>
    setPicked((p) => {
      const n = new Set(p);
      if (yes) n.add(path);
      else n.delete(path);
      return n;
    });

  // The newest four first (offered, not ticked), and every other one a press away; one you added or ticked stays in view.
  const few = (found ?? []).filter((f) => first.includes(f.path) || picked.has(f.path) || f.added);
  const more = (found?.length ?? 0) - few.length;
  // Folding, every row is there until the list is short again.
  const life = usePresence(open, MOTION.fold);
  const shown = life.mounted ? (found ?? []) : few;
  const rows = (open ? (found?.length ?? 0) : few.length) + (offer ? 1 : 0);
  const where = roots.length ? ` in ${roots.join(", ")}` : "";
  const toggle = () => {
    if (open) list.current?.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    setOpen(!open);
  };

  return (
    <div className="lc-wel-pn">
      {found === null && <p className="lc-wel-say l-shimmer">Looking for Git repositories on {os.here}</p>}
      {found !== null && !found.length && !offer && <p className="lc-wel-say">No Git repositories in the usual places. Add a folder, or clone one.</p>}
      <div ref={list} id="lc-wel-projects" className="lc-wel-repos" style={{ maxHeight: Math.min(rows, TALLEST) * REPO_H }}>
          {offer && (
            <label className="lc-wel-repo">
              <PaneCheck checked={sample} label="Add the sample project" onChange={setSample} />
              <b>Sample project</b>
              <small className="lc-wel-path">
                <span className="lc-wel-cut">Tide tables, with the Demo agent</span>
              </small>
              <span className="lc-wel-grey">main</span>
            </label>
          )}
          {shown.map((f) => (
            <label key={f.path} className="lc-wel-repo" data-added={f.added || undefined}>
              {/* An added one is ticked for good: the same box, but not a control, so the row can't untick it. */}
              {f.added ? (
                <span className="lc-pane-check" role="checkbox" aria-checked="true" aria-disabled="true" aria-label={`${f.name}, added`}>
                  <I.check size={12} />
                </span>
              ) : (
                <PaneCheck checked={picked.has(f.path)} label={`Add ${f.name}`} onChange={(on) => pick(f.path, on)} />
              )}
              <b>{f.name}</b>
              <small className="lc-wel-path">
                <span className="lc-wel-cut lc-wel-mono">{os.tilde(f.path)}</span>
              </small>
              <span className="lc-wel-grey">
                {!f.added && f.branch && <span className="lc-wel-cut">{f.branch}</span>}
                {f.added ? "Added" : f.lastCommitAt ? `${f.branch ? "\u00a0· " : ""}${since(f.lastCommitAt)}` : ""}
              </span>
            </label>
          ))}
      </div>
      {(more > 0 || open) && (
        <button type="button" className="lc-wel-more l-focus" aria-expanded={open} aria-controls="lc-wel-projects" onClick={toggle}>
          <span className="lc-wel-cut">{open ? "Show the newest only" : `Look at all ${found?.length} found${where}`}</span>
          <I.chevR size={12} />
        </button>
      )}
      <div className="lc-wel-extras">
        <Tb onClick={() => void addFolder()}>
          <I.folder size={14} />
          Add a folder…
        </Tb>
        <input className="l-focus" placeholder="Clone owner/repo or a URL" aria-label="Clone from GitHub: owner/repo or a URL" value={clone} onChange={(e) => setClone(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void doClone()} />
        <Tb disabled={cloning || !clone.trim()} onClick={() => void doClone()}>
          {cloning ? "Cloning" : "Clone"}
        </Tb>
      </div>
    </div>
  );
}
