/*
  What an import says and which sources it offers, apart from React so plain Node can test it (engine/test/import-card.test.ts).
*/
import { IMPORT_NAMES, IMPORT_SOURCES, type ImportedSession, type ImportSource } from "../../../contracts/src/imports.ts";
import type { Brand } from "./brands.ts";

/** Each source's logo. */
export const IMPORT_MARK: Record<ImportSource, Brand> = { claude: "claudecode", opencode: "opencode", codex: "codex", t3: "t3", hermes: "hermes" };

export type Offer = { source: ImportSource; count: number };

/**
  What Home offers, or nothing: the sources not brought in that have sessions, as long as one of them was never offered before. Closed
  or used, the offer keeps the sources it named (`seen`), so it is back only for a tool that turned up since, never for a newer session.
*/
export function offerOf(found: readonly Offer[], standing: readonly ImportSource[], seen: readonly string[]): Offer[] {
  const left = found.filter((o) => o.count > 0 && !standing.includes(o.source));
  return left.some((o) => !seen.includes(o.source)) ? left : [];
}

/**
  The card's rows: every source with something, those that stand with what waits from them, in the one order. A source's count is what
  the import would hold of it, so what already waits in Imported counts and what is found beside it isn't counted twice.
*/
export function cardRows(found: readonly Offer[], standing: readonly ImportSource[], waiting: readonly Pick<ImportedSession, "source">[]): Offer[] {
  return IMPORT_SOURCES.flatMap((source) => {
    const here = waiting.filter((x) => x.source === source).length;
    const count = Math.max(here, found.find((o) => o.source === source)?.count ?? 0);
    return count || standing.includes(source) ? [{ source, count }] : [];
  });
}

/** The sources that stand after a card is pressed: those ticked in it, and those that stood already and weren't in it, which Home's offer leaves out. */
export const standAfter = (standing: readonly ImportSource[], rows: readonly Pick<Offer, "source">[], picked: ReadonlySet<ImportSource>): ImportSource[] =>
  IMPORT_SOURCES.filter((s) => (rows.some((r) => r.source === s) ? picked.has(s) : standing.includes(s)));

/**
  What the card's button says and whether it can be pressed: how many sessions it brings that aren't in yet, or, when it only takes tools
  away, that it changes something. With nothing to do it can't be pressed.
*/
export function pressOf(rows: readonly Offer[], standing: readonly ImportSource[], on: ReadonlySet<ImportSource>): { brings: number | null; idle: boolean } {
  const added = rows.filter((r) => on.has(r.source) && !standing.includes(r.source));
  const taken = rows.some((r) => !on.has(r.source) && standing.includes(r.source));
  return { brings: added.length ? added.reduce((n, r) => n + r.count, 0) : null, idle: !added.length && !taken };
}

/** How long ago, in whole words: "just now", "5 minutes ago", "1 day ago". */
export function agoWhole(at: number, now: number): string {
  const m = Math.max(0, Math.floor((now - at) / 60_000));
  if (m < 1) return "just now";
  if (m < 60) return m === 1 ? "1 minute ago" : `${m} minutes ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return h === 1 ? "1 hour ago" : `${h} hours ago`;
  const d = Math.floor(h / 24);
  if (d < 14) return d === 1 ? "1 day ago" : `${d} days ago`;
  return d < 60 ? `${Math.floor(d / 7)} weeks ago` : `${Math.floor(d / 30)} months ago`;
}

/** The line over the message box of a session opened from Imported. */
export const fromLine = (source: ImportSource, at: number, now: number) => `From ${IMPORT_NAMES[source]}, ${agoWhole(at, now)}. Your follow-up carries it on here.`;
