/*
  How a pair works: what the lead is told about briefing, letting the sidekick look around, reading
  what comes back, taking work back and handing it over, by the class of its sidekick (small, mid or
  frontier-class, down the lists in tiers.ts). Settings move a model to another class and say how a
  lead hands over; a session can change any of it for itself. Pure, so the engine's rules for the
  lead and the app's picker read the same ways.
*/
import type { Settings } from "./index.ts";
import { splitModel } from "./index.ts";
import { frontierClass, makerOf } from "./cast.ts";
import { FRONTIER, MID, QUICKER, type Tier } from "./tiers.ts";

export type SidekickClass = "small" | "mid" | "frontier";
/** exact: the files and functions to change; scoped: the goal, the files and the limits; open: the goal and why. */
export type BriefStyle = "exact" | "scoped" | "open";
/** none: it doesn't go looking; bounded: a few searches; open: it reads what it needs. */
export type Exploring = "none" | "bounded" | "open";
/** all: every file it changed; diff: the diff, trusting a check it reported; risk: the diff where it matters. */
export type Reviewing = "all" | "diff" | "risk";
/** A job a lead may hand over: tests, builds and installs; big or repeated edits; small or tricky edits. Planning and reviewing are never one: they stay the lead's. */
export type PairJob = "runs" | "big" | "small";
/** The three jobs, in the order the slider hands them over. */
export const PAIR_JOBS: readonly PairJob[] = ["runs", "big", "small"];
/**
  What a lead hands over, by the jobs in it. The slider's four steps: asked (none, only when the person asks), runs, default (runs
  and the big edits, what a pair does of itself) and all. The others are the sets a person makes job by job, out of that order.
*/
export type HandOver = "asked" | "runs" | "default" | "all" | "big" | "small" | "runs-small" | "edits";
const HANDS: Record<HandOver, readonly PairJob[]> = { asked: [], runs: ["runs"], default: ["runs", "big"], all: ["runs", "big", "small"], big: ["big"], small: ["small"], "runs-small": ["runs", "small"], edits: ["big", "small"] };
/** Every hand-over there is: the slider's four steps in its order, then the mixes. */
export const HAND_OVERS = Object.keys(HANDS) as HandOver[];
/** The slider's steps, by how many jobs each hands over. */
export const HAND_STEPS: readonly HandOver[] = ["asked", "runs", "default", "all"];
/** The jobs a hand-over holds; one there isn't (a hand-edited file, another version of the app) is read as the automatic one. */
export const jobsOf = (h: HandOver): readonly PairJob[] => (Object.hasOwn(HANDS, h) ? HANDS[h] : HANDS.default);
/** Whether every edit is handed over, the big and the small: the lead then writes none itself, so nothing else it is told may offer it one. */
export const handsEdits = (h: HandOver) => jobsOf(h).includes("big") && jobsOf(h).includes("small");
/** The hand-over of a set of jobs, whatever order they come in. */
export const handOverOf = (jobs: readonly PairJob[]): HandOver => HAND_OVERS.find((h) => PAIR_JOBS.every((j) => HANDS[h].includes(j) === jobs.includes(j)))!;
/** Where a hand-over stands on the slider: how many jobs are handed over, 0 to 3. */
export const handPlace = (h: HandOver) => jobsOf(h).length;
/** Whether a hand-over is a mix of the person's own, not one of the slider's four steps. */
export const handMix = (h: HandOver) => HAND_STEPS[handPlace(h)] !== h && Object.hasOwn(HANDS, h);
/** A session's own changes to how its pair works; unset keys are automatic. */
export type PairTuning = { brief?: BriefStyle; explore?: Exploring; review?: Reviewing; takeBack?: 1 | 2; handOver?: HandOver };
/** What you changed of what a class of sidekick gets (Settings.classWays): the ways not named are the class's own. */
export type ClassWays = Partial<Record<SidekickClass, Pick<PairTuning, "brief" | "explore" | "review" | "takeBack">>>;
/**
  How a pair works, resolved. `placed`: one of the lists in tiers.ts knows the sidekick. `firm`: an
  automatic "default" for a lead that isn't frontier-class, told more firmly. `own`: the keys the
  session changed from automatic.
*/
export type PairWays = { cls: SidekickClass; placed: boolean; brief: BriefStyle; explore: Exploring; review: Reviewing; takeBack: 1 | 2; handOver: HandOver; firm: boolean; own: (keyof PairTuning)[] };

/**
  What each class of sidekick gets unless someone changes it. A small one is told exactly what to
  change, doesn't look around, has every file it changed read and loses the piece at its first
  failure; a mid one gets the goal, the files and the limits, may search a little, has its diff
  read and gets one correction; a frontier-class one is told what and why and left the how.
*/
export const CLASS_WAYS: Record<SidekickClass, { brief: BriefStyle; explore: Exploring; review: Reviewing; takeBack: 1 | 2 }> = {
  small: { brief: "exact", explore: "none", review: "all", takeBack: 1 },
  mid: { brief: "scoped", explore: "bounded", review: "diff", takeBack: 2 },
  frontier: { brief: "open", explore: "open", review: "risk", takeBack: 2 },
};

/** A pair's lead comes as a bare model ("@claude:claude-opus-5-5") as often as a ref: either reads. */
const bare = (ref: string) => (ref.startsWith("@") ? ref.slice(1) : ref);

/** One of a list's rows knows the model, by its maker and its name, as cast.ts matches them. */
const listed = (ref: string, list: Tier[]) => {
  const { model } = splitModel(ref);
  const maker = makerOf(ref);
  return list.some(([m, res]) => m === maker && res.some((re) => re.test(model)));
};

/**
  Whether any list in tiers.ts knows the model. One none of them knows isn't placed yet: it's
  treated as small, the safe end, until the lists or the person place it.
*/
export function placedOf(ref: string): boolean {
  const r = bare(ref);
  return listed(r, MID) || listed(r, FRONTIER) || listed(r, QUICKER);
}

/**
  The class of a model as a sidekick: where the person moved it (`moved`, Settings.classes, by model
  ref), else mid when MID knows it, frontier when FRONTIER does, else small. MID comes before
  FRONTIER, so Sol, which leads when it's the best you have, is mid beside a stronger lead.
  The class is how the model works when it's handed work, so it goes by the lists alone, whichever
  tool serves it: OpenCode Go's allowance keeps its models from leading (frontierClass), not from
  being briefed as the same model is through OpenCode Zen or Hermes.
*/
export function sidekickClassOf(ref: string, moved?: Record<string, SidekickClass>): SidekickClass {
  const r = bare(ref);
  const mine = moved?.[r] ?? moved?.[ref];
  if (mine) return mine;
  if (listed(r, MID)) return "mid";
  if (listed(r, FRONTIER)) return "frontier";
  return "small";
}

/**
  How a pair works, resolved: the sidekick's class's ways, as Settings has them for that class, then Settings' word on handing
  over, then the session's own on top. Automatic hand-over is "default"; with a lead that isn't frontier-class
  it is told more firmly (`firm`), as such a lead keeps work it should hand over. "Most edits" set in
  Settings is the person's word and said plainly. A session's own "Most edits" only counts where
  Settings say another (otherwise it equals automatic, isn't kept, and the lead is told as
  automatic would be); there it is plain too, since Settings then have a word. A key the session
  set to what automatic would be anyway isn't counted in `own`.
*/
export function waysOf(lead: string, sidekick: string, settings: Pick<Settings, "classes" | "classWays" | "handOver">, own: PairTuning = {}): PairWays {
  const cls = sidekickClassOf(sidekick, settings.classes);
  const auto = { ...CLASS_WAYS[cls], ...settings.classWays?.[cls], handOver: settings.handOver ?? ("default" as HandOver) };
  const keys = ["brief", "explore", "review", "takeBack", "handOver"] as const;
  const mine = keys.filter((k) => own[k] !== undefined && own[k] !== auto[k]);
  const ways = { ...auto };
  for (const k of mine) (ways as Record<string, unknown>)[k] = own[k];
  const firm = ways.handOver === "default" && !settings.handOver && !frontierClass(bare(lead));
  return { cls, placed: placedOf(sidekick), ...ways, firm, own: [...mine] };
}
