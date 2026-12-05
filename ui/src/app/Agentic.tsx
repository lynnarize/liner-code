/*
  Settings › Fusion and review, plain first: what a new session starts with (Fusion, or a model picked in the message
  box's own panel); the three who work on a change, side by side (the lead, its sidekick and the Reviewer, each
  automatic until you pick one); the Reviewer's rounds; then what most people never change, folded under Fine-tuning,
  each fold saying what it holds while shut: how the lead briefs each class of model (your models in their classes),
  how it hands over and its effort, helpers that only read, and Teamwork and Swarm. How one of your agents runs (with
  helpers or alone) is the agent's own setting, in Team.
*/
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { ModelPicks, ProviderInfo, Settings as EngineSettings, SidekickClass } from "@contracts";
import { castOf, clampSubagentMax, clampSwarmHibernate, clampSwarmMax, CLASS_WAYS, familyOf, frontierClass, isGoModel, makerOf, placedOf, reviewerOf, sidekickClassOf, SMALL_CHANGE, startOf } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "./engine";
import { I, ModelMark } from "./icons";
import { allModels, effortIn, effortsFor, markOf, modelLabel, plural, type ModelChoice } from "./model";
import { EffortPick, ModelPop, startModel, StartPick } from "./Models";
import { levelName, settingLevel } from "./picker";
import { Box, Boxes, Fold, HostTile, Pill, Section } from "./settings/parts";
import { MenuFoot, NamedSwitch, PanelHead, Pop, Row, Sep } from "./ui";
import "./agentic.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const save = (patch: Partial<EngineSettings>) => void rpc("settings.save", patch).catch(fail);

/** Your own picks for the pair and the Reviewer (unset is automatic), as Settings keep them. */
type Picks = ModelPicks;
export const myPicks = (s: Pick<EngineSettings, "picks">): Picks => s.picks ?? {};
/** Picks a model for a part (undefined: back to automatic), keeping your other picks. */
export function savePick(s: Pick<EngineSettings, "picks">, part: keyof Picks, ref: string | undefined) {
  const p: Picks = { ...myPicks(s), [part]: ref };
  save({ picks: Object.fromEntries(Object.entries(p).filter(([, v]) => v)) as Picks });
}
/** The lead and the sidekick both back to automatic; the Reviewer's pick stays. */
function clearPair(s: Pick<EngineSettings, "picks">) {
  const { lead: _l, sidekick: _s, ...rest } = myPicks(s);
  save({ picks: rest });
}

/**
  The Reviewer for those who write a change (the lead first, then a pair's sidekick): your pick unless it is one of them,
  else the best reader of another maker. Automatic leaves your pick out.
*/
export function reviewerFor(writers: string[], providers: ProviderInfo[], p: Picks, automatic = false) {
  return reviewerOf(writers, providers, automatic ? { ...p, checker: undefined } : p);
}

/** Who'd do what today, from your picks and what's ready, and what each part falls back to. */
function usePair() {
  const providers = useEngine((x) => x.providers);
  const settings = useEngine((x) => x.settings);
  return useMemo(() => {
    const picks = myPicks(settings);
    const cast = castOf(providers, { picks });
    const lead = cast?.lead;
    const side = cast?.sidekick;
    // What a part lands on left automatic, beside your pick for the other (a sidekick for a picked lead isn't it; with no frontier model ready a lead is the sidekick).
    const fall = { lead: castOf(providers, { picks: { ...picks, lead: undefined } })?.lead, sidekick: castOf(providers, { picks: { ...picks, sidekick: undefined } })?.sidekick };
    const models = providers.filter((p) => p.available && p.adapter && p.id !== "demo").reduce((n, p) => n + p.models.length, 0);
    return { providers, settings, picks, cast, fall, models, lead, side, two: Boolean(lead && side && lead !== side), label: (ref: string) => modelLabel(ref, providers) };
  }, [providers, settings]);
}
type Pair = ReturnType<typeof usePair>;

export function Agentic(_: { onOpen?: (threadId: string) => void }) {
  const c = usePair();
  return (
    <div className="lc-ag">
      <StartWith c={c} />
      <Trio c={c} />
      <Review c={c} />
      <Section title="Fine-tuning" aside="Most people never change these">
        <ClassesFold c={c} />
        <LeadFold c={c} />
        <HelpersFold c={c} />
        <TeamworkFold c={c} />
      </Section>
    </div>
  );
}

/**
  A setting's row (settings/parts.tsx's Row, with a `lead` before its words), whose one line on why is read with its
  control. The controls come from elsewhere (a picker's trigger, a switch, a segmented row), so the line is tied on
  here, after each render, as NamedSwitch names its switch.
*/
function Line({ title, note, lead, off, below, children }: { title: ReactNode; note: ReactNode; lead?: ReactNode; off?: boolean; below?: boolean; children: ReactNode }) {
  const noteId = useId();
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    box.current?.querySelector('[role="switch"], [role="radiogroup"], button, input')?.setAttribute("aria-describedby", noteId);
  });
  return (
    <div className="lc-st-row" data-off={off || undefined} data-below={below || undefined}>
      {lead && <span className="lc-st-lead">{lead}</span>}
      <span className="lc-st-t">
        <b>{title}</b>
        <small id={noteId}>{note}</small>
      </span>
      <span ref={box} className="lc-st-c">
        {children}
      </span>
    </div>
  );
}

/**
  A model picker that starts on Automatic, which says what it lands on now. In a box (`bare`), whose title already
  names that model, its trigger says "Automatic" alone; its menu and its name for a screen reader still say what.
*/
function Pick({ c, title, part, fallback, bare, align }: { c: Pair; title: string; part: keyof Picks; fallback: string | undefined | null; bare?: boolean; align?: "start" | "end" }) {
  const automatic = {
    id: "auto",
    title: "Automatic",
    note: fallback ? `${c.label(fallback)} now, from what's ready` : "Nothing ready yet",
    show: bare ? (
      <span className="lc-ag-who">
        <span>Automatic</span>
      </span>
    ) : (
      <span className="lc-ag-who">
        <span className="lc-quiet">Automatic</span>
        <b>{fallback ? c.label(fallback) : "none"}</b>
      </span>
    ),
  };
  const pick = (v: string) => {
    const ref = v === "auto" ? undefined : v;
    if (part !== "checker" && oneModelPair(c, part, ref)) return part === "lead" ? toast("The lead and its sidekick are two different models", { description: "Pick another sidekick first, or another lead." }) : toast("The lead and its sidekick are two different models", { description: `${c.lead ? c.label(c.lead) : "The lead"} leads: pick another model to work for it.` });
    savePick(c.settings, part, ref);
  };
  return <ModelPop label={title} value={c.picks[part] ?? "auto"} choices={[automatic]} onPick={pick} align={align} />;
}

/**
  A pair is two models, as the composer holds it: a pick that would make the lead and the sidekick the same
  model is refused, while more than one model is ready (with one, both are it, and the page says so).
  An automatic lead with no frontier model to take is the sidekick, whichever it is (castOf): that's Liner
  Code's one model, not a clash, so then a sidekick you pick is held to the lead shown now.
*/
function oneModelPair(c: Pair, part: "lead" | "sidekick", ref: string | undefined) {
  const picks = { ...c.picks, [part]: ref };
  const next = castOf(c.providers, { picks });
  if (!next || next.lead !== next.sidekick || c.models < 2) return false;
  if ((!picks.lead || gone(c, picks.lead)) && !frontierClass(next.lead)) return part === "sidekick" && ref === c.lead;
  return true;
}

/** A pick whose tool went away is automatic until it's back. */
const gone = (c: Pair, ref?: string) => Boolean(ref && !c.providers.some((p) => p.available && p.adapter && ref.startsWith(`${p.id}:`)));
const GONE = " Your pick's tool isn't ready, so it's automatic for now.";

/* ---------------------------------- What a session starts with ---------------------------------- */

function StartWith({ c }: { c: Pair }) {
  const { settings, lead, two, label } = c;
  // Unset, a new session starts as a pair when two different models are ready, else on the one there is.
  const start = settings.start ?? (two ? "pair" : "best");
  // Fusion, or the one model it starts on (a Best or Fast saved before reads as the lead or the sidekick alone).
  const shown = startModel(start, c.cast);
  // Who does what in Fusion is the boxes' to say, under this.
  const line = shown === "pair" ? "You can still pick one model for a session in its message box." : shown ? `${label(shown)} alone.` : "No model is ready yet.";
  return (
    <div className="lc-st-group">
      <div className="lc-st-card">
        <Line
          lead={
            <HostTile>
              <I.fusion size={16} />
            </HostTile>
          }
          title="New sessions start with"
          note={two || shown !== lead ? line : lead && c.models > 1 ? `No model of a lead's class is ready, so ${label(lead)} does it all. Pick a lead below for Fusion.` : lead ? `Fusion needs a second model, and ${label(lead)} is the only one ready. Sign in to another tool, or add an API endpoint in Settings › Agent tools.` : "No model is ready yet."}
        >
          <StartPick value={start} onPick={(v) => save({ start: v })} />
        </Line>
      </div>
    </div>
  );
}

/* ---------------------------------- Lead → Sidekick → Reviewer ---------------------------------- */

/** A model's mark on a tile, for a box's head. */
const Mark = ({ modelRef }: { modelRef?: string | null }) =>
  modelRef ? (
    <HostTile>
      <ModelMark kind={markOf(modelRef)} size={18} />
    </HostTile>
  ) : undefined;

/**
  The three who work on a change, as boxes that hand on to each other: each its role, the model it lands on now, one
  line on its job, and its picker at its foot. The Reviewer's box carries its switch; off, the box goes quiet and its
  pick still holds.
*/
function Trio({ c }: { c: Pair }) {
  const { settings, picks, providers, label, lead, side } = c;
  const on = settings.review !== false;
  // There's no session here: the writers are those new sessions start with (the lead, and the sidekick in a pair).
  const start = startOf(settings, providers);
  const writers = start ? [start.agent.slice(1), ...(start.sidekick ? [start.sidekick] : [])] : [];
  const now = writers.length ? reviewerFor(writers, providers, picks) : null;
  const auto = writers.length ? reviewerFor(writers, providers, picks, true) : null;
  const same = Boolean(now && writers.length && makerOf(now) === makerOf(writers[0]));
  // Nobody to read a change (the same test as the session's Reviewer menu, "Nobody ready"): the switch still says what you
  // chose and still turns it off, and the note says review starts when a second tool is ready.
  const nobody = !now;
  const reads = !on ? "Off: changes in new sessions are yours as they are." : nobody ? "Reads each change once a second tool is ready." : same ? `Reads each change before it's yours. ${label(now)} is of the lead's own maker: ${now === picks.checker ? "your pick" : "nothing of another maker is ready"}.` : "Reads each change before it's yours. From another maker, so it doesn't share their blind spots.";
  return (
    <div className="lc-st-group lc-ag-trio">
      <Boxes joined>
        <Box kicker="Lead" lead={<Mark modelRef={lead} />} title={lead ? label(lead) : "None ready"} note={<>{lead ? "Plans, makes the calls, and checks the sidekick's work." : "No model is ready yet."}{gone(c, picks.lead) ? GONE : ""}</>} foot={<Pick c={c} title="Lead model" part="lead" fallback={c.fall.lead} bare align="start" />} />
        <Box kicker="Sidekick" lead={<Mark modelRef={side} />} title={side ? label(side) : "None ready"} note={<>Does the work the lead hands it: spelled-out edits, the same change across files, slow test runs.{gone(c, picks.sidekick) ? GONE : ""}</>} foot={<Pick c={c} title="Sidekick model" part="sidekick" fallback={c.fall.sidekick} bare align="start" />} />
        <Box
          kicker={
            <>
              <span data-ag-off={!on || undefined}>Reviewer</span>
              <NamedSwitch name="Read each change" size="sm" checked={on} onCheckedChange={(review) => save({ review })} />
            </>
          }
          lead={<Mark modelRef={now} />}
          title={now ? label(now) : "Nobody yet"}
          note={<>{reads}{gone(c, picks.checker) ? GONE : ""}</>}
          foot={<Pick c={c} title="Reviewer model" part="checker" fallback={auto} bare align="start" />}
        />
      </Boxes>
      {(picks.lead || picks.sidekick) && (
        <p className="lc-ag-both">
          <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => clearPair(settings)}>
            Both automatic
          </button>
        </p>
      )}
    </div>
  );
}

/* ---------------------------------- Review ---------------------------------- */

/** The Reviewer's rounds and whether it reads small changes: quiet while it's off, and a pick made then still holds. */
function Review({ c }: { c: Pair }) {
  const { settings } = c;
  const on = settings.review !== false;
  const rounds = settings.reviewRounds ?? 2;
  const small = settings.reviewSmall === true;
  return (
    <Section title="Review" note={on ? undefined : "The Reviewer is off, so these wait until it's back on."}>
      <Line title="Rounds before it's yours" note="How many times the Reviewer sends work back. After that, you decide." off={!on}>
        <Segmented size="sm" value={String(rounds)} onValueChange={(v) => save({ reviewRounds: Number(v) })} options={["1", "2", "3"].map((v) => ({ value: v, label: v }))} aria-label="Rounds before it's yours" />
      </Line>
      <Line title="Small changes too" note={`${SMALL_CHANGE} lines or fewer, or docs alone, go through as they are unless this is on.`} off={!on}>
        <NamedSwitch name="Small changes too" checked={small} onCheckedChange={(reviewSmall) => save({ reviewSmall })} />
      </Line>
    </Section>
  );
}

/* ---------------------------------- How the lead briefs each model ---------------------------------- */

/*
  The three classes a sidekick can be in (contracts' tuning.ts): what each is like, what the lead does with it in a
  line, and its four ways as words. What a class means isn't set here; which class a model is in is, one model at a time.
*/
const CLASSES: { cls: SidekickClass; name: string; tag: string; line: string }[] = [
  { cls: "frontier", name: "Frontier-class", tag: "Could lead itself", line: "Gets the goal and why, and explores freely. Could lead itself." },
  { cls: "mid", name: "Mid", tag: "Capable with a clear goal", line: "Gets the goal, the files and the limits, and a few searches." },
  { cls: "small", name: "Small", tag: "Quick and literal", line: "Gets exact files and functions, and is taken back after one failure." },
];
const BRIEF_WORD = { exact: "Exact files and functions", scoped: "Goal, files and limits", open: "Goal and why" } as const;
const EXPLORE_WORD = { none: "None", bounded: "A few searches", open: "Open" } as const;
const REVIEW_WORD = { all: "Every changed file", diff: "The diff, trusts a reported check", risk: "The diff where it matters" } as const;
const classWord = (cls: SidekickClass) => CLASSES.find((x) => x.cls === cls)!.name;

/*
  JSON leaves an undefined out, so a setting goes back to unset by null, which every reader of it
  takes as unset (`??`, `!`).
*/
const UNSET = null as unknown as undefined;

/** Where a model's chips sit: one of the classes, or "Not placed yet". */
type Place = SidekickClass | "unplaced";
/**
  One model as its chip shows it: every copy of it the ready tools serve (`refs`), in one place. A model two tools serve
  is one model, so it's one chip, unless you moved one copy and not the other: then they're classed apart, and each
  chip says its tools.
*/
type Chip = { key: string; at: Place; cls: SidekickClass; own: boolean; placed: boolean; name: string; refs: string[]; where: string[] };

/** The tool a copy comes through, with OpenCode Go named, as it's a service of its own beside OpenCode's. */
const whereOf = (m: ModelChoice) => (isGoModel({ group: m.group, id: m.ref.slice(m.ref.indexOf(":") + 1) }) ? (familyOf(m.providerId) === "opencode" ? "OpenCode Go" : `${m.provider} (OpenCode Go)`) : m.provider);
/**
  Which model a ref is, whichever tool serves it: its id past the source ("nous:moonshotai/kimi-k3", "opencode/kimi-k3"
  and "kimi-k3" are one), without Claude's own prefix, and with its dots, dashes and spaces left out, as tools spell a
  version both ways ("glm-5.3", "claude-opus-5-5"). What tells two models apart (a date, "[1m]", "fast") stays.
*/
const modelKey = (ref: string) => {
  const id = ref.slice(ref.indexOf(":") + 1);
  return id.slice(Math.max(id.lastIndexOf("/"), id.lastIndexOf(":")) + 1).toLowerCase().replace(/^claude-/, "").replace(/[^a-z0-9[\]]/g, "");
};
/** A name that is only an id ("claude-opus-5-5"), which a copy with a name of its own ("Opus 5.5") gives way to. */
const idLike = (name: string) => /^[a-z0-9][a-z0-9.\-[\]]*$/.test(name);
/** "OpenCode", "OpenCode and Hermes", "OpenCode, OpenCode Go and Hermes". */
const andWords = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/**
  Each class with your own ready models in it, a chip a model; a chip is a small menu that moves the model to another
  class, or back to where the lists put it. A model no list knows waits under "Not placed yet", treated as small until
  you place it. Each class opens on its own, to its chips and its four ways.
*/
function ClassesFold({ c }: { c: Pair }) {
  const { providers, settings } = c;
  const moved = settings.classes ?? {};
  // A tool's "default" (an ACP tool's "Hermes default", Codex's configured model) names no model a class could hold: left out.
  const models = useMemo(() => [...new Map(allModels(providers).filter((m) => m.providerId !== "demo" && !m.legacy && !m.ref.endsWith(":default")).map((m) => [m.ref, m])).values()], [providers]);
  const chips = useMemo(() => {
    const out = new Map<string, Chip>();
    for (const m of models) {
      const own = Boolean(moved[m.ref]);
      const placed = placedOf(m.ref);
      const cls = sidekickClassOf(m.ref, moved);
      const at: Place = own || placed ? cls : "unplaced";
      // Named as a person reads it ("Kimi K3.1 Pro", which Hermes reports as "moonshotai/kimi-k3.1-pro").
      const name = modelLabel(m.ref, providers);
      const key = `${at} ${own} ${modelKey(m.ref)}`;
      const where = whereOf(m);
      const had = out.get(key);
      if (had) {
        had.refs.push(m.ref);
        had.placed ||= placed;
        if (idLike(had.name) && !idLike(name)) had.name = name;
        if (!had.where.includes(where)) had.where.push(where);
      } else out.set(key, { key, at, cls, own, placed, name, refs: [m.ref], where: [where] });
    }
    return [...out.values()];
  }, [models, moved, providers]);
  const [open, setOpen] = useState<Set<Place>>(() => new Set());
  const flip = (p: Place) => setOpen((o) => (o.has(p) ? new Set([...o].filter((x) => x !== p)) : new Set(o).add(p)));
  // Past six not placed, the rest wait behind "Show all".
  const [allUnplaced, setAllUnplaced] = useState(false);
  // A moved chip is a new one in another row: that row opens, and the focus follows the chip there once Settings come back.
  const card = useRef<HTMLDivElement>(null);
  const follow = useRef<string | null>(null);
  const focusOn = (ref: string) => requestAnimationFrame(() => card.current?.querySelector<HTMLElement>(`[data-refs~="${CSS.escape(ref)}"]`)?.focus({ preventScroll: true }));
  useEffect(() => {
    const ref = follow.current;
    if (!ref) return;
    follow.current = null;
    focusOn(ref);
  }, [settings.classes]);
  // A move moves every copy of the model; one to the class the lists give it anyway isn't kept as one, unless it places a model no list knows.
  const place = (refs: string[], cls: SidekickClass | undefined) => {
    follow.current = refs[0];
    const next = { ...moved };
    for (const ref of refs) {
      if (!cls || (cls === sidekickClassOf(ref) && placedOf(ref))) delete next[ref];
      else next[ref] = cls;
    }
    const to: Place = cls ?? (refs.some(placedOf) ? sidekickClassOf(refs[0]) : "unplaced");
    setOpen((o) => new Set(o).add(to));
    save({ classes: next });
  };
  const chip = (e: Chip, twice: boolean) => {
    const shown = twice ? `${e.name} · ${e.where.join(", ")}` : e.name;
    const through = andWords(e.where);
    return (
      <Pop
        key={e.key}
        menu
        width={260}
        label={`${shown}: ${e.own || e.placed ? `${classWord(e.cls)}${e.own ? ", moved by you" : ""}` : "not placed yet, treated as small"}. Move it`}
        triggerClass="lc-ag-mchip"
        triggerAttrs={{ "data-own": e.own || undefined, "data-refs": e.refs.join(" "), title: `${e.name}, through ${through}` }}
        trigger={
          <>
            <ModelMark kind={markOf(e.refs[0])} size={12} />
            <span>{shown}</span>
          </>
        }
      >
        {(close) => (
          <>
            <PanelHead>Move {e.name} as a sidekick</PanelHead>
            {CLASSES.map((k) => (
              <Row key={k.cls} title={k.name} note={k.tag} on={(e.own || e.placed) && e.cls === k.cls} onPick={() => (place(e.refs, k.cls), close())} />
            ))}
            {e.own && (
              <>
                <Sep />
                <Row title="Back to automatic" note={e.placed ? `${classWord(sidekickClassOf(e.refs[0]))}, from the lists` : "Not placed yet, treated as small"} onPick={() => (place(e.refs, undefined), close())} />
              </>
            )}
            {e.where.length > 1 && <MenuFoot>Through {through}: a move moves it in each.</MenuFoot>}
          </>
        )}
      </Pop>
    );
  };
  // A model shown twice in one place (one copy moved there, one placed there by the lists) says its tools.
  const chipsIn = (list: Chip[]) => {
    const keys = list.map((e) => modelKey(e.refs[0]));
    return list.map((e, i) => chip(e, keys.indexOf(keys[i]) !== keys.lastIndexOf(keys[i])));
  };
  const unplaced = chips.filter((e) => e.at === "unplaced");
  const mine = chips.filter((e) => e.own).length;
  const movedAny = Object.keys(moved).length > 0;
  const value = mine ? `${plural(mine, "model")} moved by you` : "By how capable it is";
  return (
    <Fold title="How the lead briefs each model" value={value}>
      <div ref={card} className="lc-ag-classes">
        {CLASSES.map((k) => {
          const ways = CLASS_WAYS[k.cls];
          const here = chips.filter((e) => e.at === k.cls);
          return (
            <ClassRow key={k.cls} name={k.name} note={k.line} count={here.length} open={open.has(k.cls)} onFlip={() => flip(k.cls)}>
              <div className="lc-ag-models">{here.length ? chipsIn(here) : <span className="lc-quiet">None of your models</span>}</div>
              <dl className="lc-ag-ways">
                <div>
                  <dt>Brief</dt>
                  <dd>{BRIEF_WORD[ways.brief]}</dd>
                </div>
                <div>
                  <dt>Exploration</dt>
                  <dd>{EXPLORE_WORD[ways.explore]}</dd>
                </div>
                <div>
                  <dt>Review</dt>
                  <dd>{REVIEW_WORD[ways.review]}</dd>
                </div>
                <div>
                  <dt>Take back after</dt>
                  <dd>{plural(ways.takeBack, "failure")}</dd>
                </div>
              </dl>
            </ClassRow>
          );
        })}
        {unplaced.length > 0 && (
          <ClassRow
            warn
            name="Not placed yet"
            note={`${unplaced.length === 1 ? "No list knows this model, so it is" : "No list knows these models, so they are"} treated as small until you place ${unplaced.length === 1 ? "it" : "them"}.`}
            count={unplaced.length}
            open={open.has("unplaced")}
            onFlip={() => (flip("unplaced"), !open.has("unplaced") && focusOn(unplaced[0].refs[0]))}
          >
            <div className="lc-ag-models">
              {chipsIn(allUnplaced ? unplaced : unplaced.slice(0, 6))}
              {!allUnplaced && unplaced.length > 6 && (
                <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => (setAllUnplaced(true), focusOn(unplaced[6].refs[0]))}>
                  Show all {unplaced.length}
                </button>
              )}
            </div>
          </ClassRow>
        )}
        {movedAny && (
          <Line title="Moved by you" note="All automatic puts every model you moved back where the lists place it.">
            <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => save({ classes: {} })}>
              All automatic
            </button>
          </Line>
        )}
      </div>
    </Fold>
  );
}

/**
  One class in the fold: its name, what the lead does with it, how many of your models are in it, and, opened, its
  chips. The row itself opens it; "Not placed yet" (`warn`, its name in amber) opens on its Place them.
*/
function ClassRow({ name, note, count, open, onFlip, warn, children }: { name: string; note: string; count: number; open: boolean; onFlip: () => void; warn?: boolean; children: ReactNode }) {
  const id = useId();
  const words = (
    <span className="lc-st-t">
      <b>{name}</b>
      <small>{note}</small>
    </span>
  );
  return (
    <div className="lc-ag-cls" data-open={open || undefined} data-warn={warn || undefined}>
      {warn ? (
        <div className="lc-ag-cls-h">
          {words}
          <Pill>{plural(count, "model")}</Pill>
          <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" aria-expanded={open} aria-controls={id} onClick={onFlip}>
            Place them
          </button>
        </div>
      ) : (
        <button type="button" className="lc-ag-cls-h" aria-expanded={open} aria-controls={id} onClick={onFlip}>
          {words}
          <Pill>{plural(count, "model")}</Pill>
          <I.chevR size={14} className="lc-ag-cls-chev" />
        </button>
      )}
      <div className="lc-fold">
        <div id={id} inert={!open || undefined}>
          <div className="lc-ag-cls-in">{children}</div>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------- The lead ---------------------------------- */

const HAND_OVER = [
  { id: "auto", title: "Automatic", note: "By default. A lead that isn't frontier-class is told more firmly." },
  { id: "default", title: "By default", note: "Slow runs, edits across files and repeated changes go to the sidekick." },
  { id: "asked", title: "When asked", note: "The lead keeps the work unless you ask it to use its sidekick." },
] as const;

/** How a pair's lead hands work over, and the effort a session gets when it becomes a pair. */
function LeadFold({ c }: { c: Pair }) {
  const { settings } = c;
  const hand = settings.handOver ?? "auto";
  const now = HAND_OVER.find((h) => h.id === hand) ?? HAND_OVER[0];
  // The effort as the picker shows it: the level the lead's model takes nearest your word, else its own.
  const efforts = c.lead ? effortsFor(c.lead, c.providers) : { list: [], fallback: undefined };
  const level = settings.pairEffort ? efforts.list.find((e) => e.id === effortIn(efforts.list, settings.pairEffort, efforts.fallback)) : undefined;
  const value = `Hands over ${hand === "asked" ? "when asked" : "by default"} · ${level ? `${levelName(level.label).toLowerCase()} effort` : "its own effort"}`;
  return (
    <Fold title="The lead" value={value}>
      <Line title="Hands over" note="A frontier-class lead hands over slow runs and spelled-out edits; any other is told more firmly.">
        <Pop
          menu
          width={300}
          align="end"
          label={`Hands over: ${hand === "auto" ? "Automatic, by default" : now.title}. Change it`}
          triggerClass="lc-mpop"
          trigger={
            <>
              <span className="lc-ag-who">
                {hand === "auto" ? (
                  <>
                    <span className="lc-quiet">Automatic</span>
                    <b>By default</b>
                  </>
                ) : (
                  <b>{now.title}</b>
                )}
              </span>
              <I.chevD size={12} />
            </>
          }
        >
          {(close) => HAND_OVER.map((h) => <Row key={h.id} title={h.title} note={h.note} on={hand === h.id} onPick={() => (save({ handOver: h.id === "auto" ? UNSET : h.id }), close())} />)}
        </Pop>
      </Line>
      <Line title="Its effort" note="The lead's effort in Fusion; planning and reading a diff rarely need its most.">
        {/* The levels your lead's model takes, as its tool lists them: Settings' word shows as the nearest it takes, unset as the lead's default. Its own default picked is no word (null): the engine refuses "". */}
        <EffortPick modelRef={c.lead} value={settings.pairEffort ?? ""} label="The lead's effort" onChange={(v) => save({ pairEffort: settingLevel(v) ?? UNSET })} />
      </Line>
    </Fold>
  );
}

/* ---------------------------------- Helpers that only read ---------------------------------- */

function HelpersFold({ c }: { c: Pair }) {
  const max = clampSubagentMax(c.settings.maxActiveSubagents);
  const choices = [1, 2, 4, 6, 8];
  if (!choices.includes(max)) {
    choices.push(max);
    choices.sort((a, b) => a - b);
  }
  return (
    <Fold title="Helpers that only read" value={`${max} at a time`}>
      <Line title="Side by side" note="Subagents that only read, for Cursor, Grok and added agents, which have none of their own. More use more memory; writers go one at a time.">
        <Segmented size="sm" value={String(max)} onValueChange={(v) => save({ maxActiveSubagents: Number(v) })} options={choices.map((v) => ({ value: String(v), label: String(v) }))} aria-label="Read-only helpers side by side" />
      </Line>
    </Fold>
  );
}

/* ---------------------------------- Teamwork and Swarm ---------------------------------- */

const HIBERNATE_CHOICES = [
  { value: "0", label: "Immediately" },
  { value: "30", label: "30 s" },
  { value: "120", label: "2 min" },
];

/** Liner Code's own board and pool of workers, across every tool and API endpoint. */
function TeamworkFold({ c }: { c: Pair }) {
  const maxActive = clampSwarmMax(c.settings.swarmMaxActive);
  const hibernate = clampSwarmHibernate(c.settings.swarmHibernateSec);
  const hibVal = HIBERNATE_CHOICES.some((x) => Number(x.value) === hibernate) ? String(hibernate) : "30";
  const workspace = c.settings.swarmWorkspace ?? "share";
  const stall = c.settings.swarmStallMonitor !== false;
  const autoPost = c.settings.swarmAutoPost !== false;
  const workerModel = c.settings.swarmWorkerModel?.trim() || "";
  const sameChoice = {
    id: "same",
    title: "Same as the session",
    note: "Workers use the session's own model and tool",
    show: (
      <span className="lc-ag-who">
        <span>Same as the session</span>
      </span>
    ),
  };
  const readerModel = c.settings.swarmReaderModel?.trim() || "";
  const readerEffort = c.settings.swarmReaderEffort === "lower" ? "lower" : "same";
  const sameAsWorkers = {
    id: "same",
    title: "Same as workers",
    note: "Readers use the workers' model",
    show: (
      <span className="lc-ag-who">
        <span>Same as workers</span>
      </span>
    ),
  };
  const value = workerModel && !gone(c, workerModel) ? `Workers use ${c.label(workerModel)}` : "Workers use the session's model";
  return (
    <Fold title="Teamwork and Swarm" value={value}>
      <Line title="Workers' model" note={workerModel && gone(c, workerModel) ? "Your picked tool isn't ready right now, so workers use the session's model instead." : "For new Swarm and Teamwork workers when none is asked for. Same as the session keeps every worker on the session's model."}>
        <ModelPop label="Workers' model" value={workerModel || "same"} choices={[sameChoice]} onPick={(v) => save({ swarmWorkerModel: v === "same" ? "" : v })} />
      </Line>
      <Line title="Readers' model" note={readerModel && gone(c, readerModel) ? "Your picked tool isn't ready right now, so readers use the workers' model instead." : "For workers that only read, other than the auditor, which stays on the session's model."}>
        <ModelPop label="Readers' model" value={readerModel || "same"} choices={[sameAsWorkers]} onPick={(v) => save({ swarmReaderModel: v === "same" ? "" : v })} />
      </Line>
      <Line title="Readers' effort" note="One lower runs workers that only read, the auditor aside, one effort level under the session's.">
        <Segmented size="sm" value={readerEffort} onValueChange={(v) => save({ swarmReaderEffort: v as "same" | "lower" })} options={[{ value: "same", label: "Same" }, { value: "lower", label: "One lower" }]} aria-label="Readers' effort" />
      </Line>
      <Line title="Workers at once" note="How many workers run at once in a Swarm; the rest wait their turn.">
        <Segmented size="sm" value={String(maxActive)} onValueChange={(v) => save({ swarmMaxActive: Number(v) })} options={[1, 2, 3, 4].map((v) => ({ value: String(v), label: String(v) }))} aria-label="Workers at once" />
      </Line>
      <Line title="Hibernate waiting workers" note="Closes a waiting worker's process once it posts to the board, and starts it again when someone on the board names it.">
        <Segmented size="sm" value={hibVal} onValueChange={(v) => save({ swarmHibernateSec: Number(v) })} options={HIBERNATE_CHOICES} aria-label="Hibernate waiting workers" />
      </Line>
      <Line title="Writer workspace" note="Workers that write each get a worktree of their own; those that research or check only read.">
        <Segmented size="sm" value={workspace} onValueChange={(v) => save({ swarmWorkspace: v as "share" | "inherit" })} options={[{ value: "share", label: "Worktree" }, { value: "inherit", label: "Shared folder" }]} aria-label="Writer workspace" />
      </Line>
      <Line title="Stall monitor" note="A free timer in Liner Code that nudges a worker someone named on the board who hasn't answered, and results nobody has read.">
        <NamedSwitch name="Stall monitor" checked={stall} onCheckedChange={(swarmStallMonitor) => save({ swarmStallMonitor })} />
      </Line>
      <Line title="Post for a worker that forgets" note="When a worker ends its turn without posting to the board, its last reply is posted to the coordinator for it.">
        <NamedSwitch name="Post for a worker that forgets" checked={autoPost} onCheckedChange={(swarmAutoPost) => save({ swarmAutoPost })} />
      </Line>
    </Fold>
  );
}
