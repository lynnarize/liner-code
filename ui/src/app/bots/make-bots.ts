/*
  What the card of bots that another bot makes shows (MakeCard.tsx): which models it offers them, each in a row, and, once they are made,
  what each is called now. No React and no alias imports, so plain Node can test it (engine/test/bots-page.test.ts).
*/
import type { Bot, BotPick, Item, ProviderInfo } from "../../../../contracts/src/index.ts";
import { runsBots, sameTool, splitModel } from "../../../../contracts/src/index.ts";
import { needsSignIn } from "./first-run.ts";

type Make = Extract<Item, { kind: "botmake" }>;
/** `same`: it is the very model, at the very effort, of the bot that makes them. */
export type ModelRow = { pick: BotPick; same?: true };

/** How many models the card offers beside the suggested one. */
const OTHERS = 3;
const alike = (a: BotPick, b: BotPick | undefined) => a.agent === b?.agent && (a.effort ?? "") === (b.effort ?? "");
/**
  The models on the card, in the order of its letters: the suggested one, then up to three others, one of each other tool or endpoint that
  is ready here (the one that tool starts on), and with too few of those the next ones of the tools already there, the suggested one's first.
  Two accounts of one tool are one tool. Only what can answer now: a tool that isn't here or signed in has no row, the suggested one's too,
  and an older model of a tool is left to the picker under the last row, which has them all.
*/
export function modelRows(o: { suggested: BotPick; maker?: BotPick; providers: readonly ProviderInfo[]; keys: readonly string[] }): ModelRow[] {
  const ready = o.providers.filter((p) => p.available && p.adapter && runsBots(p) && p.models.length > 0 && !needsSignIn(p, o.keys));
  const own = ready.find((p) => p.id === splitModel(o.suggested.agent.replace(/^@/, "")).provider);
  const rows: BotPick[] = own ? [o.suggested] : [];
  const most = rows.length + OTHERS;
  const tools = own ? [own] : [];
  for (const p of ready) {
    if (rows.length === most) break;
    if (tools.some((t) => sameTool(`${t.id}:`, `${p.id}:`))) continue;
    const first = p.models.find((m) => m.isDefault) ?? p.models.find((m) => !m.legacy) ?? p.models[0];
    tools.push(p);
    rows.push({ agent: `@${p.id}:${first.id}` });
  }
  for (const p of tools) {
    const at = p.models.findIndex((m) => rows.some((r) => r.agent === `@${p.id}:${m.id}`));
    for (const m of [...p.models.slice(at + 1), ...p.models.slice(0, Math.max(at, 0))]) {
      if (rows.length === most) break;
      if (!m.legacy) rows.push({ agent: `@${p.id}:${m.id}` });
    }
  }
  return rows.map((pick) => ({ pick, ...(alike(pick, o.maker) ? { same: true as const } : {}) }));
}

/**
  The cards that say nothing any more: dropped, with every bot on them on a later card. That one took its place, as when you asked for the
  same bot again, or named the model in your own words while it asked: you never said "Not now". Cards for different bots ask side by side.
*/
export function putAgain(items: readonly Item[]): Set<string> {
  const out = new Set<string>();
  const later = new Set<string>();
  for (const it of [...items].reverse()) {
    if (it.kind !== "botmake") continue;
    if (it.state === "dropped" && it.drafts.every((d) => later.has(d.name.toLowerCase()))) out.add(it.id);
    for (const d of it.drafts) later.add(d.name.toLowerCase());
  }
  return out;
}

/** The bots a card made, each by the name it has now. One deleted since has no `bot`, and keeps the name it was made with. */
export const madeNow = (made: NonNullable<Make["made"]>, bots: readonly Bot[]): { id: string; name: string; bot?: Bot }[] =>
  made.map(({ id, name }) => {
    const bot = bots.find((b) => b.id === id);
    return bot ? { id, name: bot.name, ...(bot.retired ? {} : { bot }) } : { id, name };
  });
