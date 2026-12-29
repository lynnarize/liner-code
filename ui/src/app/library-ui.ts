/*
  What the Library page (LibraryPage.tsx) decides, with no React and no alias imports, so plain Node can test it
  (engine/test/library-ui.test.ts): which things a tab, a project and the search leave, the words for an empty pick and for
  when a thing was made, its state word, and the actions its header offers.
*/
import { stillGoes } from "../../../contracts/src/index.ts";
import type { LibraryContent, LibraryItem, LibraryKind } from "../../../contracts/src/library.ts";
import { locale } from "./lang.ts";
import { whenText } from "./when.ts";

export type Tab = "all" | LibraryKind;
/** The kinds, in their order: the menu at the tabs' end. */
export const TABS: { id: Tab; label: string }[] = [
  { id: "all", label: "All kinds" },
  { id: "app", label: "Apps" },
  { id: "page", label: "Pages" },
  { id: "design", label: "Designs" },
  { id: "document", label: "Documents" },
  { id: "picture", label: "Pictures" },
];
/** The Library's two halves: what your agents made, and the add-ons they or you added to Liner Code. */
export type Part = "made" | "addons";
/** The halves as the page's tabs, each with how many it holds ("Made by agents 12"); none is said by the page, not by a 0. */
export const partTabs = (made: number, addons: number): { id: Part; label: string }[] => [
  { id: "made", label: made ? `Made by agents ${made}` : "Made by agents" },
  { id: "addons", label: addons ? `Add-ons ${addons}` : "Add-ons" },
];
/** A kind as one word, under a thing's name. */
export const KIND_WORD: Record<LibraryKind, string> = { app: "App", page: "Page", design: "Design", document: "Document", picture: "Picture" };

/** How many stand on plates; the rest are rows. */
export const ON_PLATES = 3;
/** The search and the menus of kinds and projects show only once there is more than this. */
export const TOOLS_FROM = 3;
/** With this many things or fewer, "Try asking for" shows its three ideas under them. */
export const IDEAS_UP_TO = 4;
/** Frames (a page's sealed frame) mounted at once on the list, at most: only plates in view hold one. */
export const MOST_FRAMES = 6;

export const toolsShown = (all: readonly LibraryItem[]) => all.length > TOOLS_FROM;
export const ideasShown = (all: readonly LibraryItem[]) => all.length <= IDEAS_UP_TO;

/** What a tab, a project and the search leave, in the list's order. The search reads the name, the project's name, the kind's word and the bot that made it. */
export function pick(all: readonly LibraryItem[], o: { tab: Tab; project: string | null; q: string; projectName: (id: string) => string; botName?: (id: string | undefined) => string | undefined }): LibraryItem[] {
  const q = o.q.trim().toLowerCase();
  return all.filter((t) => (o.tab === "all" || t.kind === o.tab) && (!o.project || t.projectId === o.project) && (!q || `${t.name} ${o.projectName(t.projectId)} ${KIND_WORD[t.kind]} ${o.botName?.(t.botId) ?? ""}`.toLowerCase().includes(q)));
}
/** The first few on plates, the rest as rows. */
export const split = <T>(found: readonly T[]) => ({ plates: found.slice(0, ON_PLATES), rows: found.slice(ON_PLATES) });

/** The projects that have something, by name, for the filter's menu (after All projects). */
export function projectsWith(all: readonly LibraryItem[], projectName: (id: string) => string): { id: string; name: string }[] {
  const ids = [...new Set(all.map((t) => t.projectId))];
  return ids.map((id) => ({ id, name: projectName(id) })).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

/** Said in the list's place when a pick leaves nothing: “Nothing matches “x”.” for a search, else “No pictures in Reports yet.” */
export function nothingWords(o: { q: string; tab: Tab; projectName?: string }): string {
  const q = o.q.trim();
  if (q) return `Nothing matches “${q}”.`;
  const what = o.tab === "all" ? "results" : (TABS.find((t) => t.id === o.tab)?.label ?? "").toLowerCase();
  return `No ${what}${o.projectName ? ` in ${o.projectName}` : ""} yet.`;
}

const DAY = 86_400_000;
/** When a thing was made, in words: "Just now", "12 min ago", "1 hour ago", "Yesterday", "Saturday", "2 Dec", "2 Dec 2025". */
export function whenWords(at: number, now = Date.now()): string {
  const s = Math.max(0, (now - at) / 1000);
  if (s < 60) return "Just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  const d = new Date(at);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const start = today.getTime();
  if (at >= start) {
    const h = Math.floor(s / 3600);
    return `${h} ${h === 1 ? "hour" : "hours"} ago`;
  }
  if (at >= start - DAY) return "Yesterday";
  if (at >= start - 6 * DAY) return whenText(at, locale("en-GB"), { weekday: "long" });
  return whenText(at, locale("en-GB"), d.getFullYear() === today.getFullYear() ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
}

/** How many things are new to you: the small dot on the rail's Library, and its name's "2 new". */
export const freshCount = (all: readonly LibraryItem[]) => all.reduce((n, t) => n + (t.fresh ? 1 : 0), 0);
/** That count in words, or nothing when none is new. */
export const newWords = (n: number) => (n > 0 ? `${n} new` : "");

/** A thing's one state, as a plain coloured word after its name: Changing while its session works on it, Needs you while that session waits for you, Running for an app that runs, New until you open it. */
export type StateWord = { word: "Changing" | "Needs you" | "Running" | "Starting" | "New"; tone?: "ok" | "warn" } | null;
export function stateOf(t: LibraryItem, change: ChangeAt): StateWord {
  if (change === "needs") return { word: "Needs you", tone: "warn" };
  if (change) return { word: "Changing" };
  if (t.app?.state === "running") return { word: "Running", tone: "ok" };
  if (t.app?.state === "starting") return { word: "Starting", tone: "ok" };
  return t.fresh ? { word: "New" } : null;
}

/*
  A change sent from the Library (library.change): the thing says Changing while the session it went to works, and a few
  seconds before that session's turn has begun, so the word doesn't flicker off between the send and the turn's start.
*/
export const CHANGE_GRACE = 8000;
export type Change = { threadId: string; at: number };
/** Where a change sent from here has got to: "changing" while its session works, "needs" while that session waits for your answer or has stopped on a problem, null once it's done. */
export type ChangeAt = "changing" | "needs" | null;
export function changeAt(c: Change | undefined, session: { status: string; held?: string; agentsAtWork?: number; teamGoes?: boolean } | undefined, now = Date.now()): ChangeAt {
  if (!c) return null;
  if (session?.status === "waiting") return session.held === "review" ? null : "needs";
  if (session && (session.status === "running" || stillGoes(session))) return "changing";
  if (now - c.at < CHANGE_GRACE) return "changing";
  return session && (session.status === "error" || session.status === "limited") ? "needs" : null;
}
/** The line over the box while a change is under way: that it is being made, or that it won't go on without you. */
export const changeWords = (at: ChangeAt, session: { status: string } | undefined) =>
  at === "needs" ? (session?.status === "waiting" ? "It needs your answer before it can go on." : "It stopped before this was done.") : "Changing it now. This updates when it’s ready.";

/** What a thing's header offers, at its right: an app Start, or Stop and Open in browser while it runs; a file Open; a design Open in Liner Design; a page shown in a chat nothing. */
export type Action = "start" | "stop" | "browser" | "open" | "design";
export function actionsOf(t: LibraryItem): Action[] {
  if (t.kind === "app") return t.app?.state === "running" ? ["stop", "browser"] : t.app?.state === "starting" ? ["stop"] : ["start"];
  if (t.kind === "design") return ["design"];
  if (t.kind === "page") return t.path && !t.shown ? ["open"] : [];
  return t.path ? ["open"] : [];
}
/** Why there is nothing on an opened thing's stage, in the engine's words ("That file is over 10 MB, too big to show."). None while something of it shows, or while it is read; an app and a design have a drawing of their own there. */
export const stageSays = (kind: LibraryKind, c: LibraryContent | undefined, why: string | undefined) => (c || kind === "app" || kind === "design" ? undefined : why);
export const ACTION_WORD: Record<Action, string> = { start: "Start", stop: "Stop", browser: "Open in browser", open: "Open", design: "Open in Liner Design" };

/** The grey words after an opened thing's name: an app's state, else what it is, where and when. */
export function headWords(t: LibraryItem, projectName: string, now = Date.now(), here = "this computer", bot?: string): string {
  if (t.kind === "app") {
    const s = t.app?.state;
    if (s === "running") return `Running on ${here}`;
    if (s === "starting") return "Starting";
    if (t.app?.ended) return `Stopped: ${t.app.ended}`;
    return t.shot ? "Stopped. This is how it last looked." : "Stopped";
  }
  return `${KIND_WORD[t.kind]}${bot ? ` by ${bot}` : ""} · ${projectName} · ${whenWords(t.at, now)}`;
}
/**
  A plate's line under the name: who made it when a bot did, else what it is (which its picture shows as well), then where and
  when: "Pilot · foreshore · 1 hour ago", "Document · foreshore · 1 hour ago". A row's has room for both, and its project at its end.
*/
export const plateWords = (t: LibraryItem, projectName: string, bot: string | undefined, now = Date.now()) => `${bot ?? KIND_WORD[t.kind]} · ${projectName} · ${whenWords(t.at, now)}`;
export const rowSub = (t: LibraryItem, bot: string | undefined, now = Date.now()) => [bot, KIND_WORD[t.kind], whenWords(t.at, now)].filter(Boolean).join(" · ");
/** The session a change goes to: the one that made it, unless it is gone or archived, when the engine starts a new one (library.ts change). */
export const makerOf = (t: LibraryItem) => (t.from && !t.from.archived ? t.from : undefined);
/** The line under the box: where a change goes. */
export const goesWords = (t: LibraryItem, projectName: string) => (makerOf(t) && t.from ? `Goes to the session that made it: ${t.from.title}` : `Starts a new session in ${projectName}`);

/** The three ideas under few things, or none: pressed, Home opens with the words in its box, not sent. */
export const IDEAS: { text: string; kind: string; art: "site" | "report" | "chart" }[] = [
  { text: "Make a one-page site for my shop", kind: "App", art: "site" },
  { text: "Write up last month as a report", kind: "Document", art: "report" },
  { text: "Turn these numbers into a chart", kind: "Page", art: "chart" },
];
export const NONE_YET = "What your agents make shows up here, ready to open. Ask for something to start.";

/** A file's ext in words, for a paper page that can't show the file itself. */
const EXT_WORDS: Record<string, string> = { pdf: "PDF", docx: "Word document", doc: "Word document", odt: "Text document", rtf: "Text document", pptx: "Slides", ppt: "Slides", key: "Keynote slides", xlsx: "Spreadsheet", xls: "Spreadsheet", numbers: "Numbers spreadsheet", pages: "Pages document", csv: "Table", md: "Text", txt: "Text" };
export const extWords = (ext: string | undefined) => (ext ? (EXT_WORDS[ext] ?? `${ext.toUpperCase()} file`) : "File");

/** A csv's first rows as cells, for its small table: quoted cells keep their commas. */
export function csvRows(text: string, rows = 8, cols = 4): string[][] {
  const out: string[][] = [];
  for (const line of text.split(/\r?\n/)) {
    if (out.length >= rows) break;
    if (!line.trim()) continue;
    const cells: string[] = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quoted) {
        if (c === '"' && line[i + 1] === '"') (cur += '"'), i++;
        else if (c === '"') quoted = false;
        else cur += c;
      } else if (c === '"') quoted = true;
      else if (c === ",") cells.push(cur), (cur = "");
      else cur += c;
    }
    cells.push(cur);
    out.push(cells.slice(0, cols).map((x) => x.trim()));
  }
  return out;
}

/**
  Which plates in view hold their page's frame: the first `most` of them in the list's order, so a long list never holds
  more frames than that. A row never holds one.
*/
export const framed = (order: readonly string[], inView: ReadonlySet<string>, most = MOST_FRAMES) => new Set(order.filter((id) => inView.has(id)).slice(0, most));

/**
  Whether an app's picture is wanted now: it runs at an address, the engine says the port is the app's own (`app.own`), and it
  has none from this run. Without `own` the port may be another program's that took it first, so nothing is pictured: a
  picture of what answers there could show anything on this computer.
*/
export const ownPort = (app: NonNullable<LibraryItem["app"]>) => app.own === true;
export const wantsShot = (t: LibraryItem, taken: ReadonlySet<string>) => t.kind === "app" && t.app?.state === "running" && Boolean(t.app.url) && ownPort(t.app) && !taken.has(t.id);

/**
  Whether a page has all it needs in its own file, so that it runs in the sealed frame, which loads nothing: no script, style or
  import from another file or address. A picture or a font it lacks there leaves a gap, not an empty page.
*/
export function bringsAll(html: string) {
  const page = html.replace(/<!--[\s\S]*?-->/g, "");
  if (/<script\b[^>]*\s(?:src|href)\s*=\s*["']?(?!data:)[^\s"'>]/i.test(page)) return false;
  if ([...page.matchAll(/<link\b[^>]*>/gi)].some(([tag]) => /\srel\s*=\s*["']?[^"'>]*(?:stylesheet|modulepreload)/i.test(tag) && !/\shref\s*=\s*["']?data:/i.test(tag))) return false;
  const inside = [...page.matchAll(/<(script|style)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)].map((m) => m[2]).join("\n");
  return !/(?:^|[;\s}])import\s*(?:["'(]|[\w$*{][^;"'()]*\sfrom\s*["']|\{[^}]*\}\s*from\s*["'])|@import\s|importScripts\s*\(|\.src\s*=\s*["'`](?!data:|blob:)/.test(inside);
}
