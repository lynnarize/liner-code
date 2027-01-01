/*
  What another computer can run a session or a bot with (contracts/src/computers.ts ComputerTool), as the model picker, the message box, the
  card over a session that stopped and the computer's page say it: its tools as the picker reads tools, why one can't run now and the way on
  from there, which model a session there starts on, and the model picked for each computer, kept in this window's storage. No React and no
  alias imports, so plain Node can test it (engine/test/cloud-models-ui.test.ts).
*/
import type { ComputerTool, EnvTools, ProviderInfo, Thread, ToolModel } from "../../../contracts/src/index.ts";
import { ENDPOINT_TOOL, GO_KEY, isEndpoint, splitModel } from "../../../contracts/src/index.ts";
import { keptRead, keptWrite, type Store } from "./kept.ts";
import { shownName } from "./modelName.ts";

/** The tool its models' names begin with, which is what the picker goes by: OpenCode for Go's, and an endpoint's own ("opencode.api-fireworks" for the one whose id is "api-fireworks"). */
export const providerOf = (t: Pick<ComputerTool, "id" | "kind" | "models">): string => (t.models[0] ? splitModel(t.models[0].ref).provider : t.kind === "go" ? ENDPOINT_TOOL.chat : t.kind === "endpoint" ? `${ENDPOINT_TOOL.chat}.${t.id}` : t.id);
/** What runs a model there, by the model's name; undefined for one that computer hasn't got. */
export const toolOf = <T extends Pick<ComputerTool, "models">>(tools: readonly T[], ref: string | undefined): T | undefined => (ref ? tools.find((t) => t.models.some((m) => m.ref === ref)) : undefined);
/** A model as that computer lists it, with the levels it takes there; undefined for one it hasn't got. */
export const modelThere = (tools: readonly Pick<ComputerTool, "models">[], ref: string | undefined): ToolModel | undefined => toolOf(tools, ref)?.models.find((m) => m.ref === ref);
/** The level that goes with a message on a model there: the one picked, where that model takes it. One kept from another model that it hasn't got isn't sent. */
export const levelThere = (tools: readonly Pick<ComputerTool, "models">[], ref: string | undefined, effort: string | undefined): string | undefined => (effort && modelThere(tools, ref)?.efforts?.some((e) => e.id === effort) ? effort : undefined);
/** Whether that computer can run a model now. */
export const runsNow = (tools: readonly ComputerTool[], ref: string | undefined): boolean => {
  const t = toolOf(tools, ref);
  return Boolean(t && !t.why);
};

/** The tool a model there is of, also one of Go's that isn't in its list: while OpenCode is fetched there that list is empty, or this Mac's own. */
export const toolFor = (tools: readonly ComputerTool[], ref: string | undefined): ComputerTool | undefined => toolOf(tools, ref) ?? (ref && isGo(ref) ? tools.find((t) => t.kind === "go" && t.why === "fetching") : undefined);
/** Whether a model there is still being got ready and can be asked for all the same: that computer waits for it and then starts on it. An older Liner Code there refuses it. */
export const waitsFor = (t: EnvTools, ref: string | undefined): boolean => t.switches === true && toolFor(t.tools, ref)?.why === "fetching";

/**
  That computer's tools in the shape this Mac's own have, for the one model picker (Models.tsx PickFrom). OpenCode Go comes first: the
  picker lists Go's models under the first tool of OpenCode's, which an endpoint is too.
*/
export function asProviders(tools: readonly ComputerTool[]): ProviderInfo[] {
  return [...tools]
    .sort((a, b) => Number(b.kind === "go") - Number(a.kind === "go"))
    .map((t) => ({ id: providerOf(t) as ProviderInfo["id"], label: t.label, available: true, adapter: true, login: "", models: t.models.map((m) => ({ id: splitModel(m.ref).model, label: m.label, description: "", ...(m.efforts ? { efforts: m.efforts } : {}), ...(m.defaultEffort ? { defaultEffort: m.defaultEffort } : {}) })), supports: { approvals: true, resume: true, effort: t.models.some((m) => m.efforts), plan: true } }));
}

/** Why a tool there runs nothing now: `short` ends a model's row in Find and names it on the rail, `line` is said over its models, and `way` is what helps, on the computer's page. */
export type WhyWords = { short: string; line: string; way?: string; note?: string };
export function whyWords(t: Pick<ComputerTool, "why" | "detail" | "kind">, where: string): WhyWords | undefined {
  switch (t.why) {
    case "refused":
      return { short: "Key refused", line: "Its key was refused", way: "Put a new one in" };
    case "no-key":
      if (t.kind === "cli") return { short: "No endpoint", line: `${where} may use no API endpoint yet`, way: "Pick one" };
      return { short: "No key", line: "It has no key yet", way: "Put one in" };
    case "signed-out":
      // One that can't tell says so itself, and signing in there wouldn't change it.
      if (t.detail) return { short: "Can’t tell", line: "Can’t tell whether it’s signed in", note: t.detail };
      return { short: "Not signed in", line: `Not signed in on ${where}`, way: "Sign in there" };
    case "fetching":
      return { short: "Being fetched", line: "Still being fetched", note: `${where} gets it ready by itself.` };
    case "failed":
      // That computer says why, which needn't be the fetching: an older Liner Code there can't run every endpoint.
      return t.detail ? { short: "Can’t run now", line: `It can’t run on ${where} now`, note: t.detail } : { short: "Not ready", line: `It couldn’t be fetched on ${where}` };
    default:
      return undefined;
  }
}

/** Which part of a computer's page helps with a tool: its sign-ins, or the keys it may use. */
export type PagePart = "keys" | "sign-ins";
/** Where to go for a tool that can't run: its key's own page for an endpoint, whose key is this Mac's for every computer, else that computer's page. */
export const wayTo = (t: Pick<ComputerTool, "id" | "kind" | "models">, computerId: string): { place: string; part?: PagePart } => (t.kind === "endpoint" ? { place: `tool:${providerOf(t)}` } : { place: `computer:${computerId}`, part: t.kind === "signin" ? "sign-ins" : "keys" });

/**
  The model a new session there runs on: the one picked for that computer; else the one this Mac's own Home has, when that computer can run it
  on a key that nothing is said against (`doubt`: it was turned away lately, or its service runs on this Mac itself), and never on Claude Code's
  or Codex's sign-in there, which nobody picked; else that computer's first. One picked that can't run now is
  kept, and `held` says why another stands in for it; one that is only still being got ready there stays the pick (`waits`), and is sent.
*/
export function envPick(t: EnvTools | undefined, o: { kept?: string; here?: string }): { ref?: string; waits?: true; held?: { ref: string; why?: ComputerTool } } {
  if (!t) return {};
  if (waitsFor(t, o.kept)) return { ref: o.kept, waits: true };
  if (o.kept && runsNow(t.tools, o.kept)) return { ref: o.kept };
  const by = toolOf(t.tools, o.here);
  const usual = by && !by.why && !by.doubt && by.kind !== "signin" ? o.here : undefined;
  const ref = usual ?? t.first;
  return { ...(ref ? { ref } : {}), ...(o.kept ? { held: { ref: o.kept, why: toolFor(t.tools, o.kept) } } : {}) };
}

/** What a model is called there: as that computer lists it, by the name the picker shows ("glm-5.4" is GLM-5.4), else the last part of its own. */
export const labelThere = (tools: readonly Pick<ComputerTool, "models">[], ref: string): string => shownName(toolOf(tools, ref)?.models.find((m) => m.ref === ref)?.label ?? (splitModel(ref).model.split("/").pop() || ref));

/** The same by this Mac's own list of an endpoint's models or Go's, for the moment before that computer has said its own. */
export const labelHere = (providers: readonly Pick<ProviderInfo, "id" | "models">[], ref: string): string => labelThere(providers.map((p) => ({ models: p.models.map((m) => ({ ref: `${p.id}:${m.id}`, label: m.label })) })), ref);

/** The chip's tooltip on Home: where it runs, and, for a pick that can't run now, what stands in for it and why. */
export function pickTip(t: EnvTools, pick: ReturnType<typeof envPick>, where: string): string {
  if (pick.waits) return `On ${where}, which still gets it ready. A message sent now waits for it.`;
  if (!pick.held) return `On ${where}`;
  const was = labelThere(t.tools, pick.held.ref);
  const why = pick.held.why && whyWords(pick.held.why, where);
  return why ? `On ${where}. ${was} can’t run there now: ${why.short.toLowerCase()}. It is picked again once it can.` : `On ${where}, which hasn’t got ${was} any more.`;
}
/**
  A computer with no model to name yet that is no worse for it: a tool of it is still being got ready, or can run and is only being looked at. A
  session sent now waits there and starts by itself. The tool that is on its way comes first; Claude Code or Codex signed in there doesn't stand
  in for it unasked, and can be picked. Nothing for one with no tool that runs or is on its way.
*/
export const readying = (t: EnvTools): ComputerTool | undefined => (t.first ? undefined : (t.tools.find((x) => x.kind !== "signin" && x.why === "fetching") ?? t.tools.find((x) => x.why === "fetching" || !x.why)));
export const readyingTip = (where: string): string => `${where} picks a model once OpenCode is ready. You can send now.`;
/** Why there is no model to pick, for the chip that says so: the first reason a tool there gives. */
export function noneTip(t: EnvTools, where: string): string {
  const why = t.tools.map((x) => ({ x, w: whyWords(x, where) })).find((y) => y.w);
  return why ? `${why.x.label}: ${why.w!.line.charAt(0).toLowerCase()}${why.w!.line.slice(1)}` : `Give ${where} a key it may use, or sign in there`;
}

/** A thing that is said later (`hear` tells of each change): as it is once it is there, or undefined after `ms`. */
export const soon = <T>(get: () => T | undefined, hear: (f: () => void) => () => void, ms: number) =>
  new Promise<T | undefined>((ok) => {
    const done = () => (off(), clearTimeout(t), ok(get()));
    const off = hear(() => get() !== undefined && done());
    const t = setTimeout(done, ms);
    if (get() !== undefined) done();
  });

/* ---------- The model picked for a computer ---------- */

const PICKS_KEY = "lc:env-models";
const isPicks = (v: unknown): v is Record<string, string> => Boolean(v) && typeof v === "object" && !Array.isArray(v) && Object.values(v as object).every((x) => typeof x === "string");
/** The model picked on Home for a computer, by its id. */
export const envPickRead = (s: Store, id: string): string | undefined => {
  const all = keptRead(s, PICKS_KEY, {}, isPicks);
  return Object.hasOwn(all, id) ? all[id] : undefined;
};
export const envPickKeep = (s: Store, id: string, ref: string) => keptWrite(s, PICKS_KEY, { ...keptRead(s, PICKS_KEY, {}, isPicks), [id]: ref });

const EFFORTS_KEY = "lc:env-efforts";
/** The level picked on Home for a computer, by its id; undefined for the model's own default. */
export const envEffortRead = (s: Store, id: string): string | undefined => {
  const all = keptRead(s, EFFORTS_KEY, {}, isPicks);
  return (Object.hasOwn(all, id) && all[id]) || undefined;
};
export const envEffortKeep = (s: Store, id: string, effort: string) => keptWrite(s, EFFORTS_KEY, { ...keptRead(s, EFFORTS_KEY, {}, isPicks), [id]: effort });

/* ---------- The model picked for a session that is going there ---------- */

/*
  Picked in a session on another computer, a model goes with the next message (thread.send `agent`) and the session stays on it. Until that
  computer says so itself, the pick stands here, by session, for the chip to show. It stands over the model the session was on as it was made
  (`over`): once the session is on another one, this pick was sent and taken, or another window's came after it, and it is over.
*/
const next = new Map<string, { ref: string; over?: string }>();
const heard = new Set<() => void>();
export const nextModel = (threadId: string | undefined) => (threadId ? next.get(threadId)?.ref : undefined);
export const watchNext = (f: () => void) => (heard.add(f), () => void heard.delete(f));
const say = () => heard.forEach((f) => f());
/** `levels`: what the model takes. A level picked before that it hasn't got goes, so the next message isn't refused for it. */
export function pickNext(t: Pick<Thread, "id" | "agent" | "model">, ref: string, levels: readonly { id: string }[] = []) {
  const over = modelOn(t);
  const level = nextLevel.get(t.id)?.effort;
  if (level && !levels.some((e) => e.id === level)) nextLevel.delete(t.id);
  if (ref === over) next.delete(t.id);
  else next.set(t.id, { ref, over });
  say();
}
/** The pick that still stands for a session, and none that is over. */
function standing(t: Pick<Thread, "id" | "agent" | "model">): string | undefined {
  const p = next.get(t.id);
  if (!p) return undefined;
  const on = modelOn(t);
  // Made before that computer had said a model at all, it stands over the one it says first.
  if (p.over === undefined && on !== p.ref) p.over = on;
  if (on === p.over && on !== p.ref) return p.ref;
  next.delete(t.id);
  return undefined;
}
/** What stands for the model of a session its computer hasn't said a model of yet (engine/src/computers.ts). */
const NOT_SAID = "@remote:remote";
/** The model a session there runs, by its name; undefined until its computer picked one. */
export const modelOn = (t: Pick<Thread, "agent" | "model">): string | undefined => (t.agent === NOT_SAID ? undefined : t.agent.startsWith("@") ? t.agent.slice(1) : t.model);
/** The model a session there shows and its next message goes on: the one picked, until it is the session's own. */
export const modelNext = (t: Pick<Thread, "id" | "agent" | "model">): string | undefined => standing(t) ?? modelOn(t);

/** The level picked for a session's next message, kept as the model is: it stands over the one the session had (`over`), until that computer says it has it. "" is the model's own default. */
const nextLevel = new Map<string, { effort: string; over: string }>();
export const nextEffort = (threadId: string | undefined) => (threadId ? nextLevel.get(threadId)?.effort : undefined);
export function pickEffort(t: Pick<Thread, "id" | "effort">, effort: string) {
  const over = t.effort ?? "";
  if (effort === over) nextLevel.delete(t.id);
  else nextLevel.set(t.id, { effort, over });
  say();
}
function standingLevel(t: Pick<Thread, "id" | "effort">): string | undefined {
  const p = nextLevel.get(t.id);
  if (!p) return undefined;
  if ((t.effort ?? "") === p.over) return p.effort;
  nextLevel.delete(t.id);
  return undefined;
}
/** The level a session there shows and its next message goes at, "" for the model's own default. */
export const effortNext = (t: Pick<Thread, "id" | "effort">): string => standingLevel(t) ?? t.effort ?? "";

/** What goes with a message to a session there: the model and the level picked for it, or nothing. */
export const sendsAs = (t: Pick<Thread, "id" | "agent" | "model" | "effort" | "remote">): { agent?: string; effort?: string } => {
  if (!t.remote) return {};
  const ref = modelNext(t);
  const effort = standingLevel(t);
  return { ...(ref && ref !== modelOn(t) ? { agent: ref } : {}), ...(effort !== undefined ? { effort } : {}) };
};

/*
  A message sent on another model leaves the refusal the session stopped by behind, before that computer has said that it works again: the
  card over the box doesn't blame the new model for it. By the moment the refusal is from, which is that computer's own clock.
*/
const left = new Map<string, number>();
export const leftBehind = (t: Pick<Thread, "id" | "problem">) => t.problem !== undefined && left.get(t.id) === t.problem.at;
export const leaveProblem = (t: Pick<Thread, "id" | "problem">) => void (t.problem && (left.set(t.id, t.problem.at), say()));

/** Whether a model is one of OpenCode Go's, by its name: wherever a session's model is all there is to tell whose key it runs on. */
export const isGo = (ref: string) => splitModel(ref).model.startsWith(`${GO_KEY}/`);
/** Whether a session on another computer stopped on a refused key, and not on a sign-in: its computer doesn't say which, and its model does. */
export function refusedKey(t: Pick<Thread, "agent" | "model" | "remote" | "problem">): boolean {
  const ref = t.remote && t.problem?.kind === "auth" ? modelOn(t) : undefined;
  return Boolean(ref) && (isGo(ref!) || isEndpoint(splitModel(ref!).provider));
}
