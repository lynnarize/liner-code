/*
  Fusion's card in words and places, apart from the page so plain Node can test it (engine/test/fusion-card.test.ts): what the
  slider's steps and the three jobs are called, who does what in one line, the names a pair goes by, where on the bar a press is,
  and what of it all is the session's own. No React and no alias imports here.
*/
import type { HandOver, PairJob, PairTuning, PairWays, SidekickClass } from "../../../contracts/src/index.ts";
import { HAND_STEPS, handMix, handOverOf, handPlace, jobsOf, PAIR_JOBS } from "../../../contracts/src/index.ts";

/** The three jobs that may be handed over, as How it works lists them: the name, the same inside a sentence, and what it is in the row's tooltip. */
export const JOBS: readonly { k: PairJob; name: string; said: string; tip: string }[] = [
  { k: "runs", name: "Tests and builds", said: "tests and builds", tip: "Slow runs you would wait for" },
  { k: "big", name: "Big or repeated edits", said: "big or repeated edits", tip: "Across files, or the same change in many places" },
  { k: "small", name: "Small or tricky edits", said: "small or tricky edits", tip: "One-line fixes and hard bugs" },
];
const STEPS = ["Only when asked", "Tests and builds", "Most edits", "All the code"];
/** What the sidekick does, by name: the slider's step, or the person's own mix of the jobs. */
export const doesName = (h: HandOver) => (handMix(h) ? "Your mix" : STEPS[handPlace(h)]);
/** Who does what in one line, by the pair's short names. */
export function doesLine(h: HandOver, lead: string, side: string) {
  if (handMix(h)) return `${side}: ${JOBS.filter((j) => jobsOf(h).includes(j.k)).map((j) => j.said).join(", ")}. ${lead}: the rest.`;
  return [
    `${lead} writes the code. ${side} helps when you ask for it.`,
    `${side} runs tests and builds. ${lead} writes the code.`,
    `${side} also makes big or repeated edits. ${lead} keeps the small or tricky ones.`,
    `${side} writes every change. ${lead} plans, hands over and reviews.`,
  ][handPlace(h)];
}

/** A hand-over with one job given to the sidekick (`on`) or back to the lead, the others as they are. */
export const withJob = (h: HandOver, job: PairJob, on: boolean): HandOver => handOverOf(PAIR_JOBS.filter((j) => (j === job ? on : jobsOf(h).includes(j))));

/** A session's own ways with one of them picked: kept as its own unless it is what automatic is anyway (Settings, the sidekick's class); undefined once none is left. */
export function tuned<K extends keyof PairTuning>(own: PairTuning | undefined, k: K, v: PairTuning[K], auto: Pick<PairWays, K>): PairTuning | undefined {
  const { [k]: _was, ...rest } = own ?? {};
  const next = (v === auto[k] ? rest : { ...rest, [k]: v }) as PairTuning;
  return Object.keys(next).length ? next : undefined;
}

/** A pick of a session's own ways on its way to be saved: what they are with it, and the sidekick they are for (`of`). */
export type SentWays = { to: PairTuning | undefined; of: string };
/** The ways the card shows, and works the next pick out from: the last one sent, until it is saved, else what the session holds. One for another sidekick says nothing here. */
export const shownWays = (held: PairTuning | undefined, sent: SentWays | null, of: string) => (sent?.of === of ? sent.to : held);
const waysKey = (t: PairTuning | undefined) => JSON.stringify(Object.entries(t ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)));
/** Whether what the session now holds is the pick that was sent. Another answer on the way (the pick before it) isn't, and so changes nothing in the card. */
export const waysSaved = (held: PairTuning | undefined, sent: SentWays) => waysKey(held) === waysKey(sent.to);

/**
  What the How it works row says at its end: that something in there is this session's own, where the slider doesn't show it already.
  One of the slider's four steps does; a finer line, or a mix the session made job by job, doesn't.
*/
export const howEnd = (ways: Pick<PairWays, "own" | "handOver">) => (ways.own.some((k) => k !== "handOver" || handMix(ways.handOver)) ? "Yours" : undefined);

/** What a sidekick of its class does best with, in one sentence at the foot of How it works. */
export const bestWith = (cls: SidekickClass, side: string) =>
  ({
    small: `A small model like ${side} does best with exact steps and a full check.`,
    mid: `A medium model like ${side} does best with a clear goal and the files to work in.`,
    frontier: `A strong model like ${side} does best with the goal and why, and finds its own way.`,
  })[cls];

/** A model by name alone, for a sentence: "Opus 5.5" is Opus, "GPT-6.1 Sol" Sol, "DeepSeek V4.1 Flash" DeepSeek Flash. */
export const nameAlone = (label: string) => label.split(" ").filter((w) => !/\d/.test(w)).join(" ") || label;
/** The two of a pair as a sentence names them: each by name alone, and by the whole name where that would call both the same ("Kimi K3" and "Kimi K3.1"). `named`: the lead is one of the person's agents, whose name stays as it is. */
export function pairNames(lead: string, side: string, named = false): [string, string] {
  const short: [string, string] = [named ? lead : nameAlone(lead), nameAlone(side)];
  return short[0] === short[1] ? [lead, side] : short;
}
/** The same two in a switch too small for a whole name: without the words both have ("DeepSeek Flash" and "DeepSeek Pro" are Flash and Pro), unless one would be left with none. */
export function swapNames([lead, side]: [string, string]): [string, string] {
  const [a, b] = [lead.split(" "), side.split(" ")];
  const [x, y] = [a.filter((w) => !b.includes(w)), b.filter((w) => !a.includes(w))];
  return x.length && y.length ? [x.join(" "), y.join(" ")] : [lead, side];
}

/**
  The bar two models share, in px (fusion-card.css says the same): each keeps a part of 30 at its end whatever the other does, so its
  mark always shows, and the line between them stands in a gap of 10. The line's middle goes from 35 in at one end to 35 in at the other.
*/
export const BAR = { part: 30, gap: 10, in: 35 } as const;
/** How far along its way the line is for a pointer `x` px into a bar `width` px wide: 0 to 1. */
export const barShare = (x: number, width: number) => (width > BAR.in * 2 ? Math.min(1, Math.max(0, (x - BAR.in) / (width - BAR.in * 2))) : 0);
/** The step nearest a share of the way. */
export const stepAt = (share: number) => Math.round(share * (HAND_STEPS.length - 1));
