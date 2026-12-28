/*
  The Indonesian words, as the build and the scripts read them: ui/lang/id/*.json, English → Indonesian, one file for each area of the
  app. A key is a piece as pieces.ts spells it. An entry whose key is a path ("@ui/src/app/Home.tsx") holds the words of that one
  file: the same English with another meaning there, and the lone lower-case words that are for a person there and a value elsewhere.
  not-words.json holds what was asked about and isn't for a person, under its reasons, and what the app compares with its own shown
  words (`same`), which has to change with them. said.json lists the pieces the engine says, and gaps.json which of its words can stand
  in their gaps (`npm run words` writes both).
*/
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GAPS, gapsIn, PLURALS, type KeptGaps } from "../../contracts/src/saying.ts";
import { bare, type Left, type Site } from "./pieces.ts";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const ID_DIR = join(ROOT, "ui", "lang", "id");
export type Words = { [english: string]: string | Words };
/** `nots`: a piece, or a file and a piece ("path\npiece"), to the reason it isn't for a person. `same`: by file, the compared words to translate as the shown ones are, each with the file whose words it has when that isn't its own ("today@ui/src/app/bots/wake-words.ts"). */
export type Dictionary = { words: Map<string, string>; here: Map<string, Map<string, string>>; nots: Map<string, string>; same: Map<string, Map<string, string>>; areas: Map<string, string>; hash: string };
export type NotWords = { reasons: Record<string, string[]>; same: Record<string, string[]>; settled: Record<string, string> };

const read = <T>(file: string, otherwise: T): T => (existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : otherwise);
export const readNots = (dir = ID_DIR): NotWords => ({ reasons: {}, same: {}, settled: {}, ...read<Partial<NotWords>>(join(dir, "not-words.json"), {}) });
/** What stands beside the words and is none itself. */
const NOT_AREAS = new Set(["not-words.json", "said.json", "gaps.json"]);
export const areaFiles = (dir = ID_DIR) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json") && !NOT_AREAS.has(f)).sort() : []);
/** The pieces the engine says and a window or the phone shows, as the dictionary spells them: only these are looked for in a text that is already whole. In the folder of the words, which goes along to a server (engine/src/say.ts). */
export const SAID_FILE = join(ID_DIR, "said.json");
export const readSaid = (): string[] => read<string[]>(SAID_FILE, []);
/** What can stand in their gaps (gaps.ts works it out), which goes along with them. */
export const GAPS_FILE = join(ID_DIR, "gaps.json");
export const readGaps = (): KeptGaps => read<KeptGaps>(GAPS_FILE, { of: {}, in: {}, near: {} });

export function readDictionary(dir = ID_DIR): Dictionary {
  const d: Dictionary = { words: new Map(), here: new Map(), nots: new Map(), same: new Map(), areas: new Map(), hash: "" };
  const sum = createHash("sha1");
  for (const f of areaFiles(dir)) {
    const text = readFileSync(join(dir, f), "utf8");
    sum.update(f).update(text);
    for (const [k, v] of Object.entries(JSON.parse(text) as Words)) {
      if (typeof v === "string") {
        if (d.words.has(k)) throw new Error(`"${k}" is in ${d.areas.get(k)} and in ${f}: keep it in one of them.`);
        d.words.set(k, v);
        d.areas.set(k, f);
      } else d.here.set(k.slice(1), new Map([...(d.here.get(k.slice(1)) ?? []), ...(Object.entries(v) as [string, string][])]));
    }
  }
  const nots = readNots(dir);
  sum.update(JSON.stringify(nots.same));
  for (const [why, list] of Object.entries(nots.reasons)) for (const k of list) d.nots.set(k, why);
  for (const [path, list] of Object.entries(nots.same)) d.same.set(path, new Map(list.map((x) => (/@(?:ui|contracts)\//.test(x) ? [x.slice(0, x.lastIndexOf("@")), x.slice(x.lastIndexOf("@") + 1)] : [x, path]) as [string, string])));
  d.hash = sum.digest("hex").slice(0, 10);
  return d;
}

/** A piece's translation in one file: the file's own, then everyone's. A lone word that could be a value counts only where it was answered. */
export const wordFor = (d: Dictionary, path: string, s: Pick<Site, "key" | "here">): string | undefined => d.here.get(path)?.get(s.key) ?? (s.here ? undefined : d.words.get(s.key));
/** Why a piece was left in English, when it was asked about. */
export const notFor = (d: Dictionary, path: string, s: Pick<Site, "key" | "here">): string | undefined => d.nots.get(`${path}\n${s.key}`) ?? (s.here ? undefined : d.nots.get(s.key));

/**
  What the running app looks words up in. Its keys have bare gaps, so two pieces can come to one key ("{0} {1} changed", of files and
  of bots), and one file can have words of its own: a second translation of a key is kept as "key\u0001<n>", and the build says the
  number where it is meant.
*/
export type Shelf = { table: Record<string, string>; /** Of those, the engine's own sentences. */ said: Record<string, string>; numberOf: (key: string, to: string) => number };
export function shelve(d: Dictionary, saying: readonly string[] = readSaid(), gaps: KeptGaps = readGaps()): Shelf {
  const table: Record<string, string> = {};
  const seen = new Map<string, string[]>();
  const put = (key: string, to: string) => {
    const b = bare(key);
    const had = seen.get(b);
    if (!had) seen.set(b, [to]);
    else if (!had.includes(to)) had.push(to);
  };
  for (const [k, v] of d.words) put(k, v);
  for (const m of d.here.values()) for (const [k, v] of m) put(k, v);
  const plurals = new Set([...d.words.keys(), ...[...d.here.values()].flatMap((m) => [...m.keys()])].flatMap((k) => [...k.matchAll(/\{\d+:([^{}|]+)\|([^{}|]+)\}/g)].flatMap((m) => [m[1], m[2]])));
  if (plurals.size) table[PLURALS] = [...plurals].join("|");
  for (const [b, list] of seen) list.forEach((to, i) => (table[i ? `${b}\u0001${i}` : b] = to));
  const theirs = new Set(saying.flatMap((k) => (d.words.has(k) ? [...k.matchAll(/\{\d+:([^{}|]*)\|([^{}|]*)\}/g)].flatMap((m) => [m[1], m[2]].filter(Boolean)) : [])));
  const said: Record<string, string> = theirs.size ? { [PLURALS]: [...theirs].join("|") } : {};
  for (const k of saying) if (d.words.has(k)) said[bare(k)] ??= d.words.get(k)!;
  // A sentence is asked for by its bare key, what stands in a gap by its own.
  const plain = new Map([...d.words].map(([k, v]) => [bare(k), v] as const));
  said[GAPS] = gapsIn(gaps, (w, file) => (file ? d.here.get(file)?.get(w) : (d.words.get(w) ?? plain.get(w))));
  return { table, said, numberOf: (key, to) => Math.max(0, seen.get(bare(key))?.indexOf(to) ?? 0) };
}

/** Which file of ui/lang/id a new piece goes in, by the file it stands in. */
export function areaOf(path: string): string {
  if (path.startsWith("desktop/")) return "desktop";
  if (path.startsWith("engine/")) return "engine";
  if (path.startsWith("contracts/")) return /bot|telegram|wakes|servers|reactions|apps/.test(path) ? "bots" : /security/.test(path) ? "security" : /design|icon-sets/.test(path) ? "design" : "contracts";
  if (path.startsWith("ui/src/phone/")) return "phone";
  const at = path.replace("ui/src/app/", "");
  if (/^bots\/telegram\/|^bots\/settings\/Telegram/.test(at)) return "telegram";
  const folder = /^(bots|design|security|settings)\//.exec(at)?.[1];
  if (folder) return folder;
  if (/^(?:Setup|Settings|CanvasPick|look)/.test(at)) return "settings";
  if (/^(?:Design|DesignMini)\.tsx$/.test(at)) return "design";
  if (/^(?:Composer|Timeline|Ask|Session|Crew|Precheck|ask-|tool-output|trail-words|turn-|StopCard|stop-|composer-|SideChat|LandCard|Changes|Review|Commit|Ship|ship-|Pr|pr-)/.test(at)) return "session";
  return "app";
}

/** What of the app is never for a person, or for one of another kind: whole files ("*"), and the names in others that hold what an agent is told. */
export const LEFT: Left = {
  // The app's own pretend data for a page opened with ?ls-mock, and a page of the inspector alone. Only in development.
  "ui/src/app/security/mock.ts": ["*"],
  "ui/src/app/security/scan-mock.ts": ["*"],
  "ui/src/app/security/findings-mock.ts": ["*"],
  "ui/src/app/design/inspect/dev.tsx": ["*"],
  // Who a new agent of the team is, as it is told itself, and the skill another tool is given to pack its bots.
  "ui/src/app/AgentDialog.tsx": ["soul"],
  // What the person says to that tool, and what the bot there is called, stand in that skill too: it waits for these very words.
  "ui/src/app/bots/export-skill.ts": ["EXPORT_SKILL", "EXPORT_ASK", "EXPORT_HELPER"],
  // What an agent hears of the page in the Browser: why it can't be read, and whether a click was done.
  "ui/src/app/browser-page.ts": ["*"],
  // What the session's agent is asked from the Design face: it names files, ids and headings, and is one message in one language.
  "ui/src/app/design/BuildTab.tsx": ["buildAsk", "updateAsk", "bringAsk"],
  "ui/src/app/design/Compare.tsx": ["fixAsk"],
  "ui/src/app/design/checks.ts": ["askLine", "told", "RULE"],
  "ui/src/app/design/Ways.tsx": ["RULES"],
  "ui/src/app/design/LeanPage.tsx": ["SECTIONS"],
  // What the engine says and the code goes by, never what is shown: a refusal's first word, a question gone past, an error's own sentence.
  "contracts/src/design.ts": ["FRAME_CHANGED", "DESIGN_UNREADABLE"],
  "contracts/src/index.ts": ["SKIPPED", "WRITER_CANCELLED", "NO_PROJECT"],
  // A report another program reads: what was found, in the words it was found in.
  "ui/src/app/security/Findings.tsx": ["findingsToSarif"],
  // The labels of an ask's fields as the engine writes them, which say what is drawn as code.
  "ui/src/app/Timeline.tsx": ["CODE_FIELDS"],
  // A question's answers are told apart by their own words; the card says them in the language as it draws them (BotCards.tsx).
  "ui/src/app/bots/page-words.ts": ["questionRows"],
  // What a role's bot is given is saved in English, and New bot shows it as it is saved: its skills, and what its routine is called and asks for.
  "contracts/src/bot-roles.ts": ["skill", "more", "forIndonesia", "title", "what"],
  // A skill's name as its bot keeps it.
  "ui/src/app/bots/telegram/telegram-words.ts": ["SAFE_SKILL"],
  // What the agent that draws an icon set is asked.
  "contracts/src/icon-sets.ts": ["iconPrompt"],
  // The old Routines are switched off (contracts, ROUTINES_ON), and so is what only they draw with: nobody sees their words.
  "ui/src/app/Routines.tsx": ["*"],
  "ui/src/app/RoutineBuilder.tsx": ["*"],
  "ui/src/liner/pro/workflow-builder/canvas.tsx": ["*"],
  "ui/src/liner/pro/workflow-builder/inspector.tsx": ["*"],
  "ui/src/liner/pro/workflow-builder/model.ts": ["*"],
  "ui/src/liner/pro/workflow-builder/picker.tsx": ["*"],
  "ui/src/liner/pro/workflow-builder/sample.ts": ["*"],
  "ui/src/liner/pro/workflow-builder/workflow-builder.tsx": ["*"],
  // Made-up work the parts in ui/src/liner show on their own site.
  "ui/src/liner/pro/pr-flow/sample.ts": ["*"],
  "ui/src/liner/pro/agents/agents.tsx": ["*"],
  // The keys of a menu item as Electron names them.
  "desktop/src/main.ts": ["KEY_NAMES", "accelerator"],
};
