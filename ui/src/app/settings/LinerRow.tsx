/*
  The Liner Code a computer runs, as a row of its page (Computers.tsx). One that is older than this Mac's, or was packed before it, is updated
  from here wherever this Mac can put its own there: the part its sessions run on (environments.update) and the part its bots live in
  (servers.update), one after the other by one press, since to the person it is one computer. The row says the step it is at, and in words
  what stopped it. The run goes on with the page shut, and is found here again. One paired with a code this Mac can't reach is updated there.
*/
import { useSyncExternalStore } from "react";
import type { BotServer, Computer, EnvTools } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { serverBehind, serverProblemWords, serverStepWords } from "../bots/server-words";
import { rpc, rpcMac, useEngine } from "../engine";
import * as os from "../os";
import { copyText, saidCopied } from "../ui";
import { isBehind, problemWords, stepWords } from "./environments.ts";
import { ActionRow, FactRow } from "./parts";

/** An update under way, or why it stopped, by the computer's id. */
type Update = { line: string; stopped?: true };
const updates = new Map<string, Update>();
const heard = new Set<() => void>();
const listen = (f: () => void) => (heard.add(f), () => void heard.delete(f));
const say = (id: string, u: Update | undefined) => (u ? updates.set(id, u) : updates.delete(id), heard.forEach((f) => f()));

/** How often a run is read while it goes. */
const RUN_EVERY_MS = 400;
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** Reads a run until it is over, saying the step at work; what stopped it is thrown in its own words. */
async function follow<R extends { steps: { state: string }[] }>(read: () => Promise<R>, at: { over: (r: R) => boolean; step: (r: R) => string | undefined; stopped: (r: R) => { title: string; line?: string } | undefined; say: (line: string) => void }) {
  for (;;) {
    const r = await read();
    const why = at.stopped(r);
    if (why) throw new Error([why.title, why.line].filter(Boolean).map((x) => x!.replace(/\.?$/, ".")).join(" "));
    if (at.over(r)) return;
    const now = at.step(r);
    if (now) at.say(now);
    await wait(RUN_EVERY_MS);
  }
}
async function update(id: string, name: string, parts: { computer?: string; server?: string }) {
  const at = (line: string) => say(id, { line });
  at(`Reaching ${name}`);
  try {
    if (parts.computer) {
      const { runId } = await rpc("environments.update", { computerId: parts.computer });
      await follow(() => rpc("environments.run", { runId }), { over: (r) => Boolean(r.computerId), step: (r) => { const s = r.steps.find((x) => x.state === "working"); return s && stepWords(s.key, name, "working"); }, stopped: (r) => r.problem && problemWords(r.problem, name), say: at });
    }
    if (parts.server) {
      const { runId } = await rpcMac("servers.update", { id: parts.server });
      await follow(() => rpcMac("servers.run", { runId }), { over: (r) => Boolean(r.serverId), step: (r) => { const s = r.steps.find((x) => x.state === "working"); return s && serverStepWords(s.key, name, "working"); }, stopped: (r) => r.problem && serverProblemWords(r.problem, name), say: at });
    }
    say(id, undefined);
    toast.success(`${name} has the new Liner Code`);
  } catch (e) {
    say(id, { line: e instanceof Error ? e.message : String(e), stopped: true });
  }
}

export function LinerRow({ id, name, computer: c, server, tools, version }: { id: string; name: string; computer?: Computer; server?: BotServer; tools?: EnvTools; version?: string }) {
  const here = useEngine((x) => x.version);
  const now = useSyncExternalStore(listen, () => updates.get(id));
  // A server alone is updated in Where bots live, with the rest of what is done to one.
  const parts = { ...(tools?.behind && c ? { computer: c.id } : {}), ...(c && server && serverBehind(server, here) ? { server: server.id } : {}) };
  const older = isBehind(version, here);
  if (now || parts.computer || parts.server)
    return (
      <ActionRow
        title={version ? `Liner Code ${version}` : "Liner Code"}
        note={
          now ? (
            <span className="lc-st-whole" data-tone={now.stopped && "warn"} role={now.stopped ? "alert" : "status"}>
              {now.line}
            </span>
          ) : older ? (
            `${os.Here} has ${here}.`
          ) : (
            `Older than the one on ${os.here}.`
          )
        }
        action={now?.stopped ? "Try again" : "Update"}
        busy={Boolean(now && !now.stopped)}
        disabled={Boolean(now && !now.stopped)}
        onAct={() => void update(id, name, parts)}
      />
    );
  if (c && older) return <ActionRow title={`Liner Code ${version}`} note={`${os.Here} has ${here}. Run liner update there.`} action="Copy" onAct={() => void copyText("liner update").then((ok) => ok && saidCopied(`Copied: run liner update on ${c.name}`))} />;
  return version ? <FactRow title="Liner Code" note="What it runs." fact={version} /> : null;
}
