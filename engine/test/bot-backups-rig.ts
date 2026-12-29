/*
  What the tests of the backups on this Mac share (engine/src/bot-backups.ts): the two real engines of always-on-pair.ts, the Mac's Servers with its
  backups as main.ts wires them, a clock the test sets, and what the files of the backups hold, packed or not. Not a test file itself.
*/
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import type { Bot, BotBackup, BotRoutine, MoveBundle } from "../../contracts/src/index.ts";
import { BotBackups } from "../src/bot-backups.ts";
import { pair } from "./always-on-pair.ts";
import { fakeToken, type Rig, until } from "./telegram-line-rig.ts";

export const DAY = 24 * 3_600_000;
export const HOUR = 3_600_000;
/** An id as Liner Code gives a server, since forgetting one takes the files named after it. */
export const SRV = "s_0123abcd";

export async function backed() {
  const p = await pair();
  p.servers["saved"].servers[0].id = SRV;
  const clock = { ms: Date.now() };
  const said: string[] = [];
  const now: { backups: BotBackups } = {} as never;
  const wire = () => {
    now.backups?.stop();
    now.backups = new BotBackups({ store: p.mac.store, servers: p.servers, move: p.mac.bots.move, emit: (e) => p.mac.store.emit(e), now: () => clock.ms, log: (l) => void said.push(l) });
    p.servers.copies = now.backups;
    p.mac.bots.move.deleted = (id) => now.backups.drop([id]);
    p.mac.bots.move.now = () => clock.ms;
  };
  wire();
  const dir = join(p.mac.home, "backups");
  const idle = async () => {
    for (let n = -1; n !== now.backups["inLine"].size || n > 0; ) {
      n = now.backups["inLine"].size;
      await now.backups["line"];
      await new Promise((r) => setTimeout(r, 2));
    }
  };
  const files = (id: string) => (existsSync(join(dir, id)) ? readdirSync(join(dir, id)).sort() : []);
  /** What a whole file holds, unpacked: its first line, then each it packs. */
  const open = (id: string, name: string) => {
    const raw = readFileSync(join(dir, id, name));
    const at = raw.indexOf(10) + 1;
    return { head: JSON.parse(raw.toString("utf8", 0, at)) as Record<string, unknown>, lines: gunzipSync(raw.subarray(at, raw.length - 65)).toString("utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>), text: raw.toString("latin1") + gunzipSync(raw.subarray(at, raw.length - 65)).toString("utf8") };
  };
  return {
    ...p,
    clock, said, dir, wire, idle, files, open,
    get backups() { return now.backups; },
    /** The server answers, as every minute (servers.ts pingLink), and what is due then is done. */
    met: async () => {
      now.backups.met(SRV, await p.servers.bots({ id: SRV }));
      await idle();
    },
    of: (id: string): BotBackup | undefined => p.servers.backups({}).find((b) => b.botId === id),
    copies: (id: string) => files(id).filter((f) => f.endsWith(".backup")),
    bundle: (id: string, name: string) => open(id, name).lines[0] as unknown as MoveBundle,
    /** A bot moved to the server, as the person's press does it. */
    moved: async (id: string) => {
      const m = await p.servers.move({ botId: id, serverId: SRV, dir: "to" });
      await until(() => p.servers.moves().find((x) => x.id === m.id)!.step === "done", "it moved to the server");
    },
    /** Whatever goes a moment after a change of a bot's record. */
    settle: () => new Promise((r) => setTimeout(r, 30)),
    end: async () => {
      now.backups.stop();
      await p.end();
    },
  };
}
export type Backed = Awaited<ReturnType<typeof backed>>;

/** One turn of a bot's chat, waited for. */
export async function talk(r: Rig, b: Bot, text: string) {
  const turns = r.store.thread(b.threadId).turns;
  await r.call("thread.send", { id: b.threadId, text });
  await until(() => !r.runtime.isRunning(b.threadId) && r.store.thread(b.threadId).turns > turns, "it answered");
}
export const words = (r: Rig, id: string) => r.store.timeline(r.store.bot(id).threadId).flatMap((x) => ("text" in x && typeof x.text === "string" ? [x.text] : []));
export const routines = (r: Rig, id: string): BotRoutine[] => r.store.botRoutines.filter((x) => x.botId === id);
export const awakeOn = (r: Rig, id: string) => r.store.bots.some((b) => b.id === id && !b.retired && !b.lives);
export const TOKEN = fakeToken();
