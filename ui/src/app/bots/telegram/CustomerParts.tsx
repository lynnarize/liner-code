/* What the customers' cards, list and chat share: a customer's circle and name, and reading what the engine keeps of them. */
import { useEffect, useState } from "react";
import type { Bot } from "@contracts";
import { EngineAway, useEngine } from "../../engine";
import { I } from "../../icons";
import { hueOf, letterOf, nameOf, shortName } from "./customer-words.ts";
import "../settings/settings.css";
import "./customers.css";

/** The first letter of a customer's name in a colour of their own; a name with no letter has a face. */
export const Circle = ({ id, name }: { id: string; name: string }) => (
  <span className="lc-cu-av" data-h={hueOf(id)} aria-hidden>
    {letterOf(name) || <I.person size={14} />}
  </span>
);
/** A customer's name, kept to its own direction so it can't turn the line it stands in. `short`: on a card in the chat, where a long one could read as the card's own words. */
export const Name = ({ name, short }: { name: string; short?: boolean }) => <bdi title={short ? nameOf(name) : undefined}>{short ? shortName(name) : nameOf(name)}</bdi>;

/** Something of a bot's customers, read now and again whenever one of them changed or the engine came back. */
export function useOfCustomers<T>(bot: Bot, key: string, read: () => Promise<T>, first?: T): { now: T | undefined; failed: string; again: () => void } {
  const up = useEngine((s) => s.connected);
  const [got, setGot] = useState<{ key: string; now: T } | undefined>(first === undefined ? undefined : { key, now: first });
  const [failed, setFailed] = useState("");
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!up) return;
    let live = true;
    read().then(
      (now) => live && (setGot({ key, now }), setFailed("")),
      (e: unknown) => live && !(e instanceof EngineAway) && setFailed(e instanceof Error ? e.message : String(e)),
    );
    return () => void (live = false);
  }, [key, bot.customersAt, up, n]);
  return { now: got?.key === key ? got.now : undefined, failed, again: () => setN((x) => x + 1) };
}
