/*
  Who checks a pull request or an issue: the rules of the picker on its chip (ScanChip.tsx) that hold without a page, so plain
  Node can test them (engine/test/who-checks.test.ts). Which tools and models it offers, which reader the chip runs with,
  what a Check sends, and the words its pinned rows end with. No React and no alias imports here.
*/
import type { ModelPicks, ProviderInfo, ScanReaderChoice } from "../../../../contracts/src/index.ts";
import { reviewerOf, scanReady, specialistModel } from "../../../../contracts/src/index.ts";

/**
  The tools the picker's rail offers: those ready to scan (the engine's own rule, contracts' scanReady), the Demo only where it
  is the project's default (its own sample), as the engine refuses it anywhere else.
*/
export function whoTools(readers: ScanReaderChoice[] | null) {
  const demo = Boolean(readers?.some((r) => r.default && r.brand === "demo"));
  return (p: ProviderInfo) => scanReady(p) && (p.id !== "demo" || demo);
}

/** A security model is never a plain reader: the list leaves it out, and it is offered under Specialist scan instead. */
export const hiddenModel = (ref: string, label = "") => {
  const at = ref.indexOf(":");
  return at > 0 && specialistModel(ref.slice(0, at), ref.slice(at + 1), label);
};

/** The reader the chip runs with: its id as the engine takes it, the tool whose mark the chip shows, and what kind it is. */
export type Shown = { id: string; tool: string; specialist: boolean; isDefault: boolean };

/**
  The reader the chip runs with: the one picked for this project while the picker still offers it (a model of a ready tool
  its tool still lists, or a Specialist scan still listed), else the project's default, else the first that can read.
  Undefined while who can read isn't known yet, or nobody can.
*/
export function shownReader(o: { picked?: string; readers: ScanReaderChoice[] | null; providers: ProviderInfo[] }): Shown | undefined {
  if (!o.readers) return undefined;
  const def = o.readers.find((r) => r.default) ?? o.readers.find((r) => !r.look && !r.specialist);
  const p = o.picked;
  if (p?.startsWith("@")) {
    const ref = p.slice(1);
    const at = ref.indexOf(":");
    const tool = o.providers.find((x) => x.id === ref.slice(0, at));
    const m = tool?.models.find((x) => x.id === ref.slice(at + 1));
    if (tool && m && whoTools(o.readers)(tool) && !hiddenModel(ref, m.label)) return { id: p, tool: tool.id, specialist: false, isDefault: p === def?.id };
  } else if (p) {
    const s = o.readers.find((r) => r.id === p && r.specialist);
    if (s) return { id: s.id, tool: s.brand, specialist: true, isDefault: false };
  }
  if (!def) return undefined;
  return { id: def.id, tool: def.id.startsWith("@") ? def.id.slice(1).split(":")[0] : def.brand, specialist: Boolean(def.specialist), isDefault: true };
}

/** The model ref the picker ticks for a reader: none for a Specialist scan or one of your agents, which aren't models of a tool. */
export const tickedRef = (r?: Shown) => (r && !r.specialist && r.id.startsWith("@") ? r.id.slice(1) : undefined);

/**
  What a Check sends: the reader, unless it is the default (which the engine finds itself), and the level picked for its
  model, only for a model of a tool (a Specialist scan runs at its own) and never the tool's own default (""), which is no level.
*/
export function scanAsk(r: Shown | undefined, levelOf: (ref: string) => string | undefined): { reader?: string; effort?: string } {
  if (!r) return {};
  const ref = tickedRef(r);
  const effort = ref ? levelOf(ref) : undefined;
  return { ...(r.isDefault ? {} : { reader: r.id }), ...(effort ? { effort } : {}) };
}

/** Specialist scan's row ends with the one picked, else how many there are. */
export const specialEnd = (specials: ScanReaderChoice[], picked?: string) => specials.find((s) => s.id === picked)?.label ?? (specials.length === 1 ? "1 model" : `${specials.length} models`);

/**
  Who double-checks a scan read by `r`, as the engine picks it when the scan starts (security-targets.ts lookFor): the
  Demo's own on the Demo, else another maker's model (contracts' reviewerOf); its tool's name, for the row's end. A Specialist
  scan from an endpoint, or a reader of yours, says the default's (`fallback`, security.readers' second look).
*/
export function lookTool(r: Shown | undefined, providers: ProviderInfo[], picks: ModelPicks | undefined, fallback?: string): string | undefined {
  const ref = r?.id.startsWith("@") ? r.id.slice(1) : r?.id.startsWith("cli:") ? r.id.slice(4) : undefined;
  if (!ref) return fallback;
  const by = ref.split(":")[0] === "demo" ? "demo:demo" : reviewerOf([ref], providers, picks ?? {});
  if (!by) return undefined;
  return providers.find((p) => p.id === by.split(":")[0])?.label ?? fallback;
}
