/*
  What the Mac asks about a session here (contracts/src/computers.ts InboxCommand "ask"), answered by this computer's own engine: the same
  call the app makes for a session of its own Mac's. Only a call on the list (ASKS), only for a session that is here and the Mac was told of,
  and with only the fields that call has (askParams): the project and the folder are always the session's own, never the Mac's word.
*/
import { ASKS, askParams, type InboxCommand } from "../../../contracts/src/computers.ts";
import { onlyOpened, type Thread } from "../../../contracts/src/index.ts";

export async function answerAsk(o: { threads: () => Thread[]; call: (method: string, params: unknown) => Promise<unknown> }, c: Extract<InboxCommand, { kind: "ask" }>): Promise<unknown> {
  if (!ASKS.includes(c.method)) throw new Error("The Liner Code on this computer doesn't answer that. Update it from your Mac.");
  const all = o.threads();
  const t = all.find((x) => x.id === c.threadId);
  if (!t || onlyOpened(t, all)) throw new Error("That session isn't on this computer any more.");
  const p = askParams(c.method, c.params && typeof c.params === "object" ? c.params : {});
  if (c.method === "thread.update") {
    if (Object.keys(p).length) await o.call("thread.update", { id: t.id, ...p });
    return null;
  }
  // The commands are its own tool's, whatever the Mac has by that name. A team is seen and led from a Mac's own sessions alone, so none is offered.
  if (c.method === "agent.commands") return o.call("agent.commands", { projectId: t.projectId, threadId: t.id, agent: t.agent, team: false });
  return o.call(c.method, { ...p, threadId: t.id, projectId: t.projectId });
}
