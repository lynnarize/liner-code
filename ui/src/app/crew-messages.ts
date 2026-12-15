import type { Item } from "../../../contracts/src/index.ts";

type Turn = Extract<Item, { kind: "turn" }>;

/** A resumed turn or a fix after review still belongs to one message. Its last part gives the picker its status. */
export function crewMessages(items: Item[], selected: number | null) {
  const turns = new Map<number, Turn>();
  for (const it of items) if (it.kind === "turn") turns.set(it.turn, it);
  const messages = [...turns.values()].sort((a, b) => b.turn - a.turn);
  const latest = messages[0]?.turn;
  // Leave the full list with the latest message so crewOf can keep older background agents in view.
  const historical = selected !== null && selected !== latest && turns.has(selected);
  return { messages, latest, historical, items: historical ? items.filter((it) => it.turn === selected) : items };
}
