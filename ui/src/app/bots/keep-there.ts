/*
  The person's yes to a computer their bots may live on (contracts/src/always-on.ts), pressed on the quiet card, in Where bots live, in
  Settings or for all of them in the pop-up over a switch (KeepOn.tsx, which adds the one it was pressed for): for each bot of this Mac's by name, so one they switched off stays switched off, and then for those that come later. The engine
  takes a yes for one bot, on a computer it wasn't told of, for that one alone, and says no for the rest: so the last word is that they go by
  themselves. They go one by one.
*/
import { getState, rpcMac, takeAlwaysOn } from "../engine";

const theirs = () => getState().bots.filter((x) => !x.retired && !x.lives && !x.staysHere).map((b) => b.id);
export async function keepThere(serverId: string, ids: readonly string[] = theirs()): Promise<void> {
  for (const botId of ids) await rpcMac("alwaysOn.on", { botId, serverId });
  takeAlwaysOn(await rpcMac("alwaysOn.set", { auto: true, serverId }));
}
