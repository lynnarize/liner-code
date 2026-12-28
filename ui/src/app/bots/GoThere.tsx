/*
  Said where a computer is added that bots could live on, before the press that adds it: that they go to live there by themselves, with
  all that is theirs, and a tick, on, to leave that off (contracts/src/always-on.ts, BotServer.told). Its callers draw
  it only for someone with bots whose bots have no such home yet (always-words.ts saysGo), and send `told` only as it was said.
*/
import { Checkbox } from "@liner/components/checkbox/checkbox";
import { useEngine } from "../engine";
import { goThere } from "./always-words";
import "./always.css";

export function GoThere({ on, onChange, there = "always" }: { on: boolean; onChange: (on: boolean) => void; /** What that computer does when nothing runs (always-words.ts goThere). */ there?: "always" | "sleeps" | "free" }) {
  const customers = useEngine((s) => s.bots.some((b) => !b.retired && !b.lives && Boolean(b.telegram)));
  const w = goThere(there, customers);
  return <Checkbox className="lc-gothere" checked={on} onCheckedChange={onChange} label={w.label} description={w.note} />;
}
