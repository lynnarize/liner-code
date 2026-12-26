/*
  The first bot, before there is one: what the Bots list shows in its place (firstRunRow), and which agent tools a bot could
  wake with, as the first-time page lists them (wakeTools). Nothing here starts anything: only the press on Wake it up does.
  No React and no alias imports, so plain Node can test it (engine/test/bots-page.test.ts).
*/
import type { Bot, BotFace, ProviderInfo } from "../../../../contracts/src/index.ts";
import { BOT_RUNS_ON, botRuns, familyOf, isEndpoint, MAIN_NAME, runsBots, splitModel } from "../../../../contracts/src/index.ts";
import { andList } from "../list-words.ts";

/** Your main bot's face before and after it wakes: black and white, a ghost. */
export const MAIN_FACE: BotFace = { shape: "ghost", tint: "ink" };

/** The API key that stands in for a tool's own sign-in, by the tool's maker. */
const KEY_OF: Record<string, string> = { claude: "anthropic", codex: "openai" };
/** Whether a tool that is here still asks you to sign in, with no key of its maker standing in. An endpoint has a key of its own. */
export const needsSignIn = (p: Pick<ProviderInfo, "id" | "signedIn">, keys: readonly string[]) => p.signedIn === false && !(!isEndpoint(p.id) && keys.includes(KEY_OF[familyOf(p.id)] ?? ""));

export type WakeTool = { id: string; label: string; state: "ready" | "signin"; /** The command that signs it in. */ login: string; /** The model it would wake on, as a ref. */ model?: string; /** What the row says under its name: an endpoint's address. */ note?: string };
export type MissingTool = { id: string; label: string; install?: string; /** What it needs first, where there is nothing to press for it (Windows without Node). */ why?: string };

/**
  The tools a bot can run on (Claude Code, Codex, OpenCode and Antigravity CLI, your other accounts of them, and your API endpoints): those that are
  here, ready or waiting for a sign-in, and the agent tools that aren't. Each wakes on the model your own sessions start with when
  it is that tool's, else on the tool's own default. A tool still being looked for is in neither list, nor is one whose copy here
  can't run a bot (runsBots) or an endpoint whose agent tool isn't here: that tool is the one to add.
*/
export function wakeTools(providers: readonly ProviderInfo[], keys: readonly string[], lead?: string): { here: WakeTool[]; missing: MissingTool[] } {
  const mine = providers.filter((p) => botRuns(p.id));
  const own = lead?.replace(/^@/, "");
  const here = mine
    .filter((p) => p.available && p.adapter && runsBots(p))
    .map((p): WakeTool => {
      const start = own && splitModel(own).provider === p.id && p.models.some((m) => `${p.id}:${m.id}` === own) ? own : undefined;
      const first = p.models.find((m) => m.isDefault) ?? p.models.find((m) => !m.legacy) ?? p.models[0];
      return { id: p.id, label: p.label, state: needsSignIn(p, keys) ? "signin" : "ready", login: p.login, model: start ?? (first ? `${p.id}:${first.id}` : undefined), ...(p.endpoint ? { note: p.endpoint } : {}) };
    });
  const missing = mine.filter((p) => !p.available && p.supports?.bots !== false && !p.account && !isEndpoint(p.id)).map((p): MissingTool => ({ id: p.id, label: p.label, install: p.install, ...(p.install ? {} : { why: p.detail }) }));
  return { here, missing };
}
/** The tool picked as the page opens: the one your own sessions start on, else the first that is ready. */
export const firstTool = (here: readonly WakeTool[], lead?: string) => here.find((t) => t.state === "ready" && lead && splitModel(lead.replace(/^@/, "")).provider === t.id) ?? here.find((t) => t.state === "ready");

/** How many tools the page lists before the rest fold behind a row that shows them. */
export const WAKE_ROWS = 4;
/** The rows of the page's list and how many are folded away: all of them when only one would be, and never the one picked. */
export function wakeRows(here: readonly WakeTool[], picked: string | undefined, all: boolean): { rows: readonly WakeTool[]; more: number } {
  if (all || here.length <= WAKE_ROWS + 1) return { rows: here, more: 0 };
  const rows = here.filter((t, i) => i < WAKE_ROWS || t.id === picked);
  return { rows, more: here.length - rows.length };
}

/** What the page says over its tools. `looking`: the engine hasn't said yet which tools are here. */
export function wakeWords(t: { here: readonly WakeTool[]; missing: readonly MissingTool[] }, at: string): { title: string; line: string } {
  if (t.here.some((x) => x.state === "ready")) return { title: "Wake your main bot", line: "It thinks with an agent tool or an API endpoint you already have, so pick one first. Then it can start sessions, suggest other bots and keep watch while you’re away." };
  if (t.here.length) return { title: "Sign in to wake your bot", line: `${andList(t.here.map((x) => x.label))} ${t.here.length === 1 ? "is" : "are"} on ${at} but not signed in, so your bot can’t think yet. Nothing runs until you sign in and wake it.` };
  return { title: "Add an agent tool to start", line: `A bot works through ${BOT_RUNS_ON}, and none is ready on ${at}. Add one, then come back here.` };
}

/**
  What the Bots list shows while you have no bots: your main bot asleep, and what it waits for. Undefined once there is one, or
  while the engine hasn't said which tools are here (`ready`), so the list never says a wrong thing for a moment.
*/
export function firstRunRow(o: { bots: readonly Pick<Bot, "retired">[]; providers: readonly ProviderInfo[]; keys: readonly string[]; ready?: boolean }): { name: string; line: string; face: BotFace; state: "asleep" } | undefined {
  if (o.ready === false || o.bots.some((b) => !b.retired)) return undefined;
  const { here } = wakeTools(o.providers, o.keys);
  const line = !o.providers.length || here.some((t) => t.state === "ready") ? "Pick a model to wake it." : here.length ? "Sign in to wake it." : "Needs an agent tool first.";
  return { name: MAIN_NAME, line, face: MAIN_FACE, state: "asleep" };
}
