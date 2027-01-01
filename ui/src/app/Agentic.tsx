/*
  Settings › Agents and modes, the parts that say how models work together. Fusion: the three who work on a change as a picture (the
  lead, its sidekick and the Reviewer, each automatic until you pick one) and the Reviewer's two settings. How the lead briefs: a table of what each
  class of sidekick gets, what the lead hands over, its effort, and a page of its own with your models in their classes. Teamwork
  and Swarm: how many work at once, on which models and where. How one of your agents runs (with helpers or alone) is the agent's
  own setting, and what a new session starts with is in General.
*/
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ClassWays, HandOver, ModelPicks, ProviderInfo, Settings as EngineSettings, SidekickClass, SwarmMax } from "@contracts";
import { castOf, clampSubagentMax, clampSwarmHibernate, CLASS_WAYS, familyOf, frontierClass, HAND_OVERS, handMix, isGoModel, jobsOf, makerOf, placedOf, reviewerOf, sidekickClassOf, SMALL_CHANGE, startOf, swarmFamily, swarmMaxOf, swarmRoom, swarmRoomNow } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "./engine";
import { doesName, JOBS } from "./fusion-words";
import { I, ModelMark } from "./icons";
import { andList as andWords } from "./list-words";
import { allModels, markOf, modelLabel, plural, type ModelChoice } from "./model";
import { machine } from "./os";
import { EffortPick, ModelPop } from "./Models";
import { settingLevel } from "./picker";
import { Select } from "./Select";
import { useSetting } from "./settings/defaults";
import { ActionRow, BackArrow, ChoiceRow, OpenRow, Picture, Row, Section, SettingChoice, SettingSwitch, type RowProps } from "./settings/parts";
import { CLASSES_PAGE } from "./settings/places";
import { ModelTag } from "./ui";
import "./settings/pictures.css";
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

/** A picked model whose tool went away is automatic until it's back. */
const gone = (c: Pair, ref?: string) => Boolean(ref && !c.providers.some((p) => p.available && p.adapter && ref.startsWith(`${p.id}:`)));
/** Another place in Settings, opened over this one. */
const openPlace = (place: string) => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: place }));
/** JSON leaves an undefined out, so a setting goes back to unset by null, which every reader of it takes as unset (`??`, `!`). */
const UNSET = null as unknown as undefined;

/* ---------------------------------- Fusion: Lead, Sidekick, Reviewer ---------------------------------- */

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

/** One of the three in the picture: what it is, what it does (or why it can't now), and its model. The arrow puts it back to automatic. */
function Part({ icon, name, line, warn, back, children }: { icon: ReactNode; name: string; line: string; warn?: boolean; back?: () => void; children: ReactNode }) {
  return (
    <div className="lc-node">
      <span className="lc-node-i" aria-hidden>
        {icon}
      </span>
      <b>
        {name}
        {back && <BackArrow name={name} onBack={back} />}
      </b>
      <small data-tone={warn ? "warn" : undefined}>{line}</small>
      {children}
    </div>
  );
}

const NOBODY = "nobody";
/** The Fusion group: who leads, who builds and who checks, and how the Reviewer goes about it. */
export function FusionGroup() {
  const c = usePair();
  const { settings, picks, providers, label, lead } = c;
  const review = useSetting("review", (s) => s.review !== false);
  const on = review.value;
  // There's no session here: the writers are those new sessions start with (the lead, and the sidekick in a pair).
  const start = startOf(settings, providers);
  const writers = start ? [start.agent.slice(1), ...(start.sidekick ? [start.sidekick] : [])] : [];
  const now = writers.length ? reviewerFor(writers, providers, picks) : null;
  const auto = writers.length ? reviewerFor(writers, providers, picks, true) : null;
  const same = Boolean(now && writers.length && makerOf(now) === makerOf(writers[0]));
  // Automatic shows the model it lands on, and its list ticks Automatic: the arrow beside the name says which ones you picked.
  const automatic = (fallback: string | null | undefined) => ({
    id: "auto",
    title: "Automatic",
    note: fallback ? label(fallback) : "Nothing is ready yet",
    show: fallback ? <ModelTag kind={markOf(fallback)} label={label(fallback)} size={12} /> : <span>None ready</span>,
  });
  const pick = (part: "lead" | "sidekick", v: string) => {
    const ref = v === "auto" ? undefined : v;
    if (oneModelPair(c, part, ref)) return void toast("The lead and its sidekick are two different models", { description: part === "lead" ? "Pick another sidekick first, or another lead." : `${lead ? label(lead) : "The lead"} leads: pick another model to work for it.` });
    savePick(settings, part, ref);
  };
  const pickReviewer = (v: string) => {
    if (v === NOBODY) return review.set(false);
    if (!on) review.set(true);
    savePick(settings, "checker", v === "auto" ? undefined : v);
  };
  const GONE = "Your pick isn’t ready";
  return (
    <Section title="Fusion" anchor="fusion">
      <Picture className="lc-fus">
        <Part icon={<I.compass size={24} />} name="Lead" line={gone(c, picks.lead) ? GONE : "Plans"} warn={gone(c, picks.lead)} back={picks.lead ? () => savePick(settings, "lead", undefined) : undefined}>
          <ModelPop label="Lead" value={picks.lead ?? "auto"} choices={[automatic(c.fall.lead)]} onPick={(v) => pick("lead", v)} align="start" />
        </Part>
        <I.forward size={20} className="lc-fus-to" />
        <Part icon={<I.hammer size={24} />} name="Sidekick" line={gone(c, picks.sidekick) ? GONE : "Builds"} warn={gone(c, picks.sidekick)} back={picks.sidekick ? () => savePick(settings, "sidekick", undefined) : undefined}>
          <ModelPop label="Sidekick" value={picks.sidekick ?? "auto"} choices={[automatic(c.fall.sidekick)]} onPick={(v) => pick("sidekick", v)} align="start" />
        </Part>
        <I.forward size={20} className="lc-fus-to" />
        {/* One of the lead's own maker may share its blind spots, and with one tool nobody else can read: both are said where the job is. */}
        <Part
          icon={<I.reviewer size={24} />}
          name="Reviewer"
          line={!on ? "Off" : gone(c, picks.checker) ? GONE : !now ? "Needs a second tool" : same ? "Same maker as the lead" : "Checks"}
          warn={on && gone(c, picks.checker)}
          back={picks.checker || review.back ? () => (review.back?.(), picks.checker && savePick(settings, "checker", undefined)) : undefined}
        >
          <ModelPop label="Reviewer" value={on ? (picks.checker ?? "auto") : NOBODY} choices={[automatic(auto), { id: NOBODY, title: "Nobody" }]} onPick={pickReviewer} align="end" />
        </Part>
      </Picture>
      {!c.two && lead && <OpenRow title="Fusion needs a second model" note={c.models > 1 ? `${label(lead)} does it all. Pick a lead above.` : `Only ${label(lead)} is ready. Add one in Agent tools.`} onOpen={() => openPlace("tools")} />}
      <SettingChoice title="Reviewer sends work back" note={on ? "Then it is yours to decide." : "While there is a Reviewer."} words="review rounds before it's yours" off={!on} keys="reviewRounds" read={(s) => String(s.reviewRounds ?? 2)} write={(v) => ({ reviewRounds: Number(v) })} options={[{ value: "1", label: "Once" }, { value: "2", label: "2 times" }, { value: "3", label: "3 times" }]} />
      <SettingSwitch title="Review small changes" note={`${SMALL_CHANGE} lines or fewer, or only docs.`} words="small changes too check" off={!on} keys="reviewSmall" read={(s) => s.reviewSmall === true} />
    </Section>
  );
}

/* ---------------------------------- How the lead briefs ---------------------------------- */

/** The three classes a sidekick can be in (contracts' tuning.ts), strongest first. */
const CLASSES: { cls: SidekickClass; name: string; tag: string }[] = [
  { cls: "frontier", name: "Strong", tag: "Could lead itself" },
  { cls: "mid", name: "Medium", tag: "Capable, with a clear goal" },
  { cls: "small", name: "Small", tag: "Quick and literal" },
];

type WayKey = "brief" | "explore" | "review" | "takeBack";
/** What a class gets, a line of the table each, and what a session's lead is told for it (engine/src/sidekick.ts leadRules). */
const WAYS: { k: WayKey; name: string; opts: { value: string; label: string; hint: string }[] }[] = [
  { k: "brief", name: "Gets", opts: [{ value: "open", label: "Goal and why", hint: "The how is left to it" }, { value: "scoped", label: "Goal and files", hint: "And what to leave alone" }, { value: "exact", label: "Exact steps", hint: "Each file and function" }] },
  { k: "explore", name: "Looks around", opts: [{ value: "open", label: "Freely", hint: "Reads what it needs" }, { value: "bounded", label: "A little", hint: "A few searches near the work" }, { value: "none", label: "No", hint: "Only the files it is given" }] },
  { k: "review", name: "Lead reads", opts: [{ value: "risk", label: "Risky parts", hint: "And skims the rest" }, { value: "diff", label: "The diff", hint: "Trusts a check it reports" }, { value: "all", label: "Every file", hint: "Each one it changed" }] },
  { k: "takeBack", name: "Lead takes over after", opts: [{ value: "1", label: "1 fail", hint: "Then does it itself" }, { value: "2", label: "2 fails", hint: "After one correction" }] },
];

/** What each class of sidekick gets, a column each. A pick is for every session's pair, and a session can still say otherwise. */
function BriefTable() {
  const mine = useSetting("classWays", (s): ClassWays => s.classWays ?? {});
  const put = (cls: SidekickClass, k: WayKey, v: string) => mine.set({ ...mine.value, [cls]: { ...mine.value[cls], [k]: k === "takeBack" ? Number(v) : v } });
  /** One line back to the classes' own, whichever of its columns were changed. */
  const back = (k: WayKey) => mine.set(Object.fromEntries(Object.entries(mine.value).map(([cls, ways]) => [cls, Object.fromEntries(Object.entries(ways).filter(([x]) => x !== k))])) as ClassWays);
  return (
    <Picture className="lc-brt-p">
      <table className="lc-brt" aria-label="What each class of sidekick gets">
        <thead>
          <tr>
            <td />
            {CLASSES.map((c) => (
              <th key={c.cls} scope="col" title={c.tag}>
                {c.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {WAYS.map((w) => (
            <tr key={w.k}>
              <th scope="row">
                <span>
                  {w.name}
                  {CLASSES.some((c) => mine.value[c.cls]?.[w.k] !== undefined) && <BackArrow name={w.name} onBack={() => back(w.k)} />}
                </span>
              </th>
              {CLASSES.map((c) => (
                <td key={c.cls}>
                  <Select plain boxClass="lc-brt-c" align="start" name={`${w.name}, ${c.name}`} options={w.opts} value={String(mine.value[c.cls]?.[w.k] ?? CLASS_WAYS[c.cls][w.k])} onValueChange={(v) => put(c.cls, w.k, v)} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Picture>
  );
}

/** What the sidekick does unless a session says otherwise: the slider's steps in the card (fusion-words.ts), each with what stays the lead's. */
const DOES: { value: HandOver | "auto"; label: string; hint: string }[] = [
  { value: "auto", label: "Automatic", hint: "Most edits" },
  { value: "asked", label: doesName("asked"), hint: "The lead writes the code" },
  { value: "runs", label: doesName("runs"), hint: "The lead writes the code" },
  { value: "default", label: doesName("default"), hint: "The lead keeps small ones" },
  { value: "all", label: doesName("all"), hint: "The lead plans and reviews" },
];

/** The group: the table, what the lead hands over, its effort, and the way to your models in their classes. */
export function BriefGroup({ onOpen }: { onOpen: (id: string) => void }) {
  const c = usePair();
  // A mix is made job by job in a session's card and never here, but a settings file may hold one: it is in the list then, so the row says what holds.
  const mix = c.settings.handOver && handMix(c.settings.handOver) ? c.settings.handOver : undefined;
  const effort = useSetting("pairEffort", (s) => s.pairEffort ?? "");
  const chips = useChips(c);
  const moved = chips.filter((x) => x.own).length;
  const waiting = chips.filter((x) => x.at === "unplaced").length;
  return (
    <Section title="How the lead briefs" anchor="brief">
      <BriefTable />
      <SettingChoice<HandOver | "auto">
        title="Sidekick does"
        note={mix ? `${JOBS.filter((j) => jobsOf(mix).includes(j.k)).map((j, i) => (i ? j.said : j.name)).join(", ")}.` : "What the lead hands over."}
        words="hands work over hand over how readily by default when asked tests builds edits code your mix fusion slider fine-tuning"
        keys="handOver"
        read={(s) => (s.handOver && HAND_OVERS.includes(s.handOver) ? s.handOver : "auto")}
        write={(v) => ({ handOver: v === "auto" ? UNSET : v })}
        options={mix ? [...DOES, { value: mix, label: doesName(mix), hint: "Picked job by job" }] : DOES}
      />
      <Row title="Lead’s effort" note="While it leads." words="its effort level fusion" back={effort.back}>
        {/* The levels your lead's model takes, as its tool lists them: Settings' word shows as the nearest it takes, unset as the lead's default. Its own default picked is no word (null): the engine refuses "". */}
        <EffortPick modelRef={c.lead} value={effort.value} label="The lead's effort" leave={["ultracode"]} onChange={(v) => save({ pairEffort: settingLevel(v) ?? UNSET })} />
      </Row>
      <OpenRow title="Models by class" note={waiting ? `${plural(waiting, "model")} not placed yet, so treated as small.` : "Move one if it is misjudged."} to={CLASSES_PAGE} value={moved ? `${moved} moved` : undefined} onOpen={() => onOpen(CLASSES_PAGE)} />
    </Section>
  );
}

/** Where a model sits: one of the classes, or "Not placed yet". */
type Place = SidekickClass | "unplaced";
/**
  One model as its row shows it: every copy of it the ready tools serve (`refs`), in one place. A model two tools serve
  is one model, so it's one row, unless you moved one copy and not the other: then they're classed apart, and each
  row says its tools.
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

/** Your ready models in their classes, one of each. */
function useChips(c: Pair): Chip[] {
  const { providers, settings } = c;
  const moved = settings.classes;
  // A tool's "default" (an ACP tool's "Hermes default", Codex's configured model) names no model a class could hold: left out.
  const models = useMemo(() => [...new Map(allModels(providers).filter((m) => m.providerId !== "demo" && !m.legacy && !m.ref.endsWith(":default")).map((m) => [m.ref, m])).values()], [providers]);
  return useMemo(() => {
    const out = new Map<string, Chip>();
    for (const m of models) {
      const own = Boolean(moved?.[m.ref]);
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
}

/**
  Models by class, a page inside: your ready models under the class each is briefed as, each with a choice that moves it. A model no list
  knows waits under Not placed yet, treated as small until you place it. A move moves every copy of the model.
*/
export function ClassesPage() {
  const c = usePair();
  const moved = c.settings.classes ?? {};
  const chips = useChips(c);
  // A moved model is a new row in another group: the focus follows it there once Settings come back.
  const box = useRef<HTMLDivElement>(null);
  const follow = useRef<string | null>(null);
  useEffect(() => {
    const ref = follow.current;
    if (!ref) return;
    follow.current = null;
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-refs~="${CSS.escape(ref)}"] .lc-sel`)?.focus());
  }, [c.settings.classes]);
  // One to the class the lists give it anyway isn't kept as a move, unless it places a model no list knows.
  const place = (refs: string[], cls: SidekickClass | undefined) => {
    follow.current = refs[0];
    const next = { ...moved };
    for (const ref of refs) {
      if (!cls || (cls === sidekickClassOf(ref) && placedOf(ref))) delete next[ref];
      else next[ref] = cls;
    }
    save({ classes: next });
  };
  const rows = (at: Place) =>
    chips
      .filter((e) => e.at === at)
      .map((e) => (
        <div key={e.key} className="lc-ag-mrow" data-refs={e.refs.join(" ")}>
          <ChoiceRow<Place>
            lead={<ModelMark kind={markOf(e.refs[0])} size={18} />}
            title={e.name}
            note={`${e.own ? "Moved by you. " : ""}Through ${andWords(e.where)}.`}
            value={at}
            placeholder="Not placed"
            options={CLASSES.map((k) => ({ value: k.cls as Place, label: k.name, hint: k.tag }))}
            onPick={(cls) => place(e.refs, cls as SidekickClass)}
            back={e.own ? () => place(e.refs, undefined) : undefined}
          />
        </div>
      ));
  const waiting = rows("unplaced");
  return (
    <div ref={box}>
      {waiting.length > 0 && (
        <Section title="Not placed yet" note="No list knows these, so they are treated as small.">
          {waiting}
        </Section>
      )}
      {CLASSES.map((k) => {
        const here = rows(k.cls);
        return (
          <Section key={k.cls} title={k.name} aside={k.tag}>
            {here.length ? here : <Row title="None of your models" />}
          </Section>
        );
      })}
      {Object.keys(moved).length > 0 && (
        <Section>
          <ActionRow title="Moved by you" note="Each goes back where the lists place it." action="All automatic" onAct={() => save({ classes: {} })} />
        </Section>
      )}
    </div>
  );
}

/* ---------------------------------- Teamwork and Swarm ---------------------------------- */

/** How many at once, as so many robots: a press on the third is three. `onAuto`: before them, Auto, where the number is nobody's to pick and the robots rest. */
function Heads({ name, most, value, onPick, onAuto }: { name: string; most: number; value: SwarmMax; onPick: (n: number) => void; onAuto?: () => void }) {
  const box = useRef<HTMLSpanElement>(null);
  const all = Array.from({ length: most }, (_, i) => i + 1);
  const stops: SwarmMax[] = onAuto ? ["auto", ...all] : all;
  return (
    <>
      <span
        ref={box}
        className="lc-crw"
        role="radiogroup"
        aria-label={name}
        onKeyDown={(e) => {
          const by = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
          const at = Math.min(stops.length - 1, Math.max(0, stops.indexOf(value) + by));
          if (!by) return;
          e.preventDefault();
          const next = stops[at];
          if (next !== value) next === "auto" ? onAuto?.() : onPick(next);
          box.current?.querySelectorAll<HTMLElement>("button")[at]?.focus();
        }}
      >
        {onAuto && (
          <button type="button" role="radio" className="lc-crw-auto l-focus" aria-checked={value === "auto"} tabIndex={value === "auto" ? 0 : -1} onClick={onAuto}>
            Auto
          </button>
        )}
        {all.map((n) => (
          <button key={n} type="button" role="radio" className="l-focus" aria-checked={n === value} aria-label={String(n)} tabIndex={n === value ? 0 : -1} data-on={(value !== "auto" && n <= value) || undefined} onClick={() => onPick(n)}>
            <I.robot size={20} />
          </button>
        ))}
      </span>
      <b className="lc-crw-n" aria-hidden>
        {value === "auto" ? "" : value}
      </b>
    </>
  );
}

/** How many workers the computer the engine is on has room for at the most, and as it is now, once it has said how its memory stands. Read as the page opens: a figure that moves while you look says no more. */
function useRoom(on: boolean, family: string): { most: number; now: number } | undefined {
  const [room, setRoom] = useState<{ most: number; now: number }>();
  useEffect(() => {
    if (on) void rpc("machine.load", {}).then((l) => setRoom({ most: swarmRoom(l.memTotalBytes, { family }), now: swarmRoomNow(l.memTotalBytes, l.memFreeBytes, family) }), () => {});
  }, [on, family]);
  return room;
}
/** The figure for now only where it is clearly less: with other apps open that is what the person will see. */
const autoWords = (room?: { most: number; now: number }) => {
  if (!room) return "The lead adds as many as the job needs.";
  return room.now < room.most * 0.75 ? `The lead adds as many as the job needs. This ${machine} can run up to about ${room.most}, now about ${room.now}.` : `The lead adds as many as the job needs. This ${machine} can run up to about ${room.most}.`;
};

/** A model for some of a team: what it is otherwise (`same`), or one you pick. One whose tool isn't ready is said, with who works instead. */
function TeamModel({ c, keys, same, instead, ...row }: Omit<RowProps, "children" | "below" | "back"> & { c: Pair; keys: "swarmWorkerModel" | "swarmReaderModel"; same: { title: string; note: string }; instead: string }) {
  const s = useSetting(keys, (x) => x[keys]?.trim() || "same", (v) => ({ [keys]: v === "same" ? "" : v }));
  return (
    <Row {...row} back={s.back} note={gone(c, s.value === "same" ? undefined : s.value) ? <span className="lc-st-whole" data-tone="warn">{instead}</span> : row.note}>
      <ModelPop label={String(row.title)} value={s.value} choices={[{ id: "same", ...same, show: <span>{same.title}</span> }]} onPick={s.set} />
    </Row>
  );
}

/** Liner Code's own board and pool of workers, across every tool and API endpoint, and the helpers that only read of the tools with none of their own. */
export function CrewGroup() {
  const c = usePair();
  const workers = useSetting("swarmMaxActive", (s) => swarmMaxOf(s.swarmMaxActive));
  // By the model picked for them; the session's own can be any, so it is counted as Claude Code's.
  const works = c.providers.find((p) => p.available && c.settings.swarmWorkerModel?.startsWith(`${p.id}:`));
  const room = useRoom(workers.value === "auto", works ? swarmFamily(works.id, works) : "claude");
  const readers = useSetting("maxActiveSubagents", (s) => clampSubagentMax(s.maxActiveSubagents));
  const apart = c.settings.swarmWorkspace !== "inherit";
  return (
    <Section title="Teamwork and Swarm" anchor="crew">
      <Row title="Workers at once" note={workers.value === "auto" ? <span className="lc-st-whole">{autoWords(room)}</span> : "In one team. The rest wait."} words="active processes parallel auto dynamic memory" back={workers.back}>
        <Heads name="Workers at once" most={4} value={workers.value} onPick={workers.set} onAuto={() => workers.set("auto")} />
      </Row>
      <Row title="Readers at once" note="For Cursor, Grok and agents you added." words="helpers that only read side by side subagents parallel" back={readers.back}>
        <Heads name="Readers at once" most={8} value={readers.value} onPick={readers.set} />
      </Row>
      <TeamModel c={c} keys="swarmWorkerModel" title="Workers’ model" note="For the ones that write." same={{ title: "The session’s", note: "Its own model and tool" }} instead="Your pick isn’t ready, so the session’s model works." />
      <TeamModel c={c} keys="swarmReaderModel" title="Readers’ model" note="For the ones that only read. Not the auditor." same={{ title: "The same", note: "As the workers" }} instead="Your pick isn’t ready, so the workers’ model reads." />
      <SettingChoice title="Readers’ effort" note="One step lower costs less." keys="swarmReaderEffort" read={(s) => (s.swarmReaderEffort === "lower" ? "lower" : "same")} options={[{ value: "same", label: "The same" }, { value: "lower", label: "One lower" }]} />
      <SettingChoice title="Waiting workers sleep" note="Frees memory. A message wakes one." words="hibernate waiting workers" keys="swarmHibernateSec" read={(s) => ((n) => ([0, 30, 120].includes(n) ? String(n) : "30"))(clampSwarmHibernate(s.swarmHibernateSec))} write={(v) => ({ swarmHibernateSec: Number(v) })} options={[{ value: "0", label: "At once" }, { value: "30", label: "After 30 seconds" }, { value: "120", label: "After 2 minutes" }]} />
      <SettingChoice title="Writers work in" note={apart ? "So no two edit one file." : "Two may edit one file at once."} words="writer workspace worktree shared folder" keys="swarmWorkspace" read={(s) => s.swarmWorkspace ?? "share"} options={[{ value: "share", label: "A copy each" }, { value: "inherit", label: "One folder" }]} />
      <SettingSwitch title="Nudge stuck workers" note="After a while with no answer." words="stall monitor timer" keys="swarmStallMonitor" read={(s) => s.swarmStallMonitor !== false} />
      <SettingSwitch title="Post for a quiet worker" note="Shares its last reply." words="worker that forgets board coordinator" keys="swarmAutoPost" read={(s) => s.swarmAutoPost !== false} />
    </Section>
  );
}
