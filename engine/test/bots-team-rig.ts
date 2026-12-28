/*
  What the tests of bots working together from their own chats share (bots-messages.test.ts, bots-plan.test.ts): an engine with
  group chats off, as the app has them, Claude Code faked (bots-stand-in.ts), a project and three bots, and every turn of a bot's
  own chat told apart by who speaks. A bot's tool call is made from inside its fake turn, as its MCP server would pass it on.
*/
import { cpSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Bot, BotAsk, EngineEvent, Item } from "../../contracts/src/index.ts";
import type { McpResult } from "../src/agent-tools.ts";
import type { OpenOptions, TurnSink } from "../src/providers/types.ts";
import { addProject, boot, fake, makeBot, repo, within, type Engine } from "./bots-stand-in.ts";

export const said = (r: McpResult) => r.content.map((c) => (c.type === "text" ? c.text : "")).join("\n");
export const idle = (e: Engine, id: string) => !e.runtime.isRunning(id);

/** A turn: `who` speaks (a bot's name in its own chat, "" in a session of work), and `call` is a tool call from its chat. */
export type Turn = (x: { e: Engine; who: string; text: string; sink: TurnSink; signal: AbortSignal; cwd: string; o: OpenOptions; call: (tool: string, args: Record<string, unknown>) => Promise<string> }) => Promise<void> | void;

/** The engine with Cove, Keel and Gull (who only reads) in a project of the person's, nothing said yet; `turn` answers every turn. */
export async function rig(turn: Turn = ({ sink }) => sink.text("OK."), o: { dir?: string } = {}) {
  const box: { e?: Engine; turn: Turn } = { turn };
  const f = fake(async (text, sink, signal, cwd, opened) => {
    const e = box.e!;
    const who = /^You are (\w+), a bot in Liner Code\. This chat/.exec(opened.soul)?.[1] ?? "";
    const chat = e.store.bots.find((b) => b.name === who)?.threadId ?? "";
    await box.turn({ e, who, text, sink, signal, cwd, o: opened, call: async (tool, args) => said(await within(e.bots.call(chat, tool, args), tool)) });
  });
  const e = boot(undefined, false);
  box.e = e;
  const events: EngineEvent[] = [];
  e.store.on((x) => void events.push(x));
  const dir = o.dir ?? (await repo());
  const p = await addProject(e, dir);
  const cove = await makeBot(e, { name: "Cove", job: "Plan the work and keep it moving." });
  const keel = await makeBot(e, { name: "Keel", job: "Look after the tests." });
  const gull = await makeBot(e, { name: "Gull", job: "Read pull requests.", limit: "reads" });
  return { f, e, box, events, dir, p, cove, keel, gull };
}
export type Rig = Awaited<ReturnType<typeof rig>>;

/**
  The engine as it starts again on what was saved at this moment, as after a crash: on a copy of the home, so what the first one
  still had going (its turns end once the test lets them) writes nothing into it.
*/
export function again(r: Rig) {
  r.e.store.flush();
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-team-again-")));
  cpSync(r.e.home, home, { recursive: true });
  r.e.bots.draining = true;
  const e = boot(home, false);
  r.box.e = e;
  return e;
}

/** The person writes in a bot's chat. */
export const write = (e: Engine, b: Bot, text: string) => e.call("thread.send", { id: b.threadId, text });
export const asks = (e: Engine): BotAsk[] => e.store.botAsks;
export const lines = (e: Engine, b: Bot) => e.store.timeline(b.threadId).flatMap((x) => (x.kind === "botline" ? [x] : []));
export const talk = (e: Engine, b: Bot) => e.bots.asks.talkOf(b.id);
export const words = (items: Item[]) => items.flatMap((x) => (x.kind === "text" && x.text.trim() ? [x.text] : []));
/** The prompt that gives a bot another's message, and the one that gives it an answer. */
export const WROTE = /another of the person's bots, wrote to you/;
export const ANSWERED = /answered your message|your message to \w+ was dropped|messages you sent together/;
