/*
  Bots from the apps on this computer, one app or all of them at once, with what only a database holds: OpenBot's bots, OpenClaw's jobs
  and chats, and the last conversation of a Hermes profile. Each app is read apart from the others: one that can't be read now is said
  in the review, and the rest still comes. What is read here ends in the same fit() as a file (bot-import.ts).
*/
import { join } from "node:path";
import type { ImportApp } from "../../../contracts/src/index.ts";
import { IMPORT_HERE } from "../../../contracts/src/index.ts";
import { APP_NAMES, count, findBots, finish, type Found, gather, type Gathered, hermesDir, type Read, type ReadFrom } from "../bot-import.ts";
import { hermesPast, hermesTold } from "../imports/hermes.ts";
import { telling } from "../imports/shared.ts";
import { uid } from "../store.ts";
import type { ChatLine, FoundChat } from "./chat.ts";
import { openbotBots } from "./openbot.ts";
import { openclawBots } from "./openclaw.ts";

/** The newest conversation the person had with a Hermes home at a desk. Null: its database can't be read now. */
async function hermesChat(env: NodeJS.ProcessEnv, at: string): Promise<FoundChat | null | undefined> {
  const own = { ...env, HERMES_HOME: join(hermesDir(env), at) };
  const all = await hermesPast({ env: own });
  if (all === null) return null;
  const last = all.reduce<(typeof all)[number] | undefined>((a, b) => (!a || b.at > a.at ? b : a), undefined);
  if (!last) return undefined;
  const t = telling("hermes", uid);
  if (!(await hermesTold(own, last.id, last.cwd, t))) return undefined;
  return { title: last.title, lines: t.result().items.flatMap((x): ChatLine[] => (x.kind === "user" ? [{ who: "you", text: x.text, at: x.at }] : x.kind === "text" ? [{ who: "bot", text: x.text, at: x.at }] : [])) };
}

async function gatherApp(app: ImportApp, o: ReadFrom): Promise<Gathered> {
  const here = o.here ?? "this Mac";
  if (app === "openbot") {
    const r = await openbotBots(o.env, count());
    if (r === null) throw new Error("OpenBot's bots can't be read right now. Quit OpenBot and try again.");
    if (!r?.found.length) throw new Error(`OpenBot has no bots on ${here}.`);
    return { where: `OpenBot on ${here}`, found: r.found, left: ["OpenBot's own sign-ins and keys stay in OpenBot."], passed: r.passed };
  }
  if (app === "openclaw") {
    const r = await openclawBots(o.env, count());
    if (!r.found.length) throw new Error(`OpenClaw has no agents on ${here}.`);
    return { where: `OpenClaw on ${here}`, found: r.found, left: [...r.left, "OpenClaw's own sign-ins and keys stay in OpenClaw, and so do its chats in groups and channels."], passed: r.passed };
  }
  const g = gather({ ...o, from: app });
  if (app !== "hermes" || o.data) return g;
  for (const f of g.found) {
    const chat = await hermesChat(o.env, f.at ?? "");
    if (chat) f.chat = chat;
    if (chat === null) f.left = [...(f.left ?? []), "Its chat can't be read right now. Quit Hermes and read the bots in again to bring it."];
  }
  return g;
}

/** Reads bots from any source into what the review shows. Throws in the person's words when there is nothing to read. */
export async function readFrom(o: ReadFrom): Promise<Read> {
  if (o.from !== "here") return finish(o, await gatherApp(o.from, o));
  const there = findBots(o.env, o.projects);
  const found: Found[] = [];
  const left: string[] = [];
  const passed: string[] = [];
  for (const app of IMPORT_HERE) {
    if (!there[app]) continue;
    try {
      const g = await gatherApp(app, o);
      found.push(...g.found.map((f) => ({ ...f, app })));
      left.push(...g.left);
      passed.push(...g.passed);
    } catch (e) {
      left.push(`${APP_NAMES[app]}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (!found.length) throw new Error(left[0] ?? `There are no bots in OpenBot, Hermes, OpenClaw or Claude Code on ${o.here ?? "this Mac"}.`);
  return finish(o, { where: `the apps on ${o.here ?? "this Mac"}`, found, left, passed });
}
