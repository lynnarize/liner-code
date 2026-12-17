/*
  Ideas an agent can make, for the Add-ons page: a few lines of words that come with the app. Nothing is fetched and
  nothing is installed from here: Make it starts a Workshop session with the idea's ask, and what the agent makes still
  comes in through its card, as every add-on does. So the page reads like a shop without a shop behind it.
*/
// Relative, not @contracts, so the engine's tests can read the ideas as the app does.
import type { PanelIcon } from "../../../contracts/src/index.ts";

/** The three shelves the ideas sit on, in the order their tabs show. */
export const IDEA_SHELVES = [
  { id: "day", label: "Every day" },
  { id: "project", label: "For this project" },
  { id: "fun", label: "Just for fun" },
] as const;
export type IdeaShelf = (typeof IDEA_SHELVES)[number]["id"];

/** One idea: its name and line as the card shows them, where it would show and what it would touch, and the ask Workshop gets. */
export type AddonIdea = { id: string; shelf: IdeaShelf; icon: PanelIcon; place: "dock" | "page"; name: string; line: string; shows: string; ask: string };

// Each ask says where it shows and what it may touch, so the agent asks for no more than the card says, and ends on a check.
const check = "Check that it works, then ask me to add it.";
export const ADDON_IDEAS: AddonIdea[] = [
  { id: "pomodoro", shelf: "day", icon: "clock", place: "dock", name: "Pomodoro beside the chat", line: "A 25-minute timer in the panel, with the session it's beside as its title.", shows: "Panel · reads nothing", ask: `Make a panel beside my sessions: a 25-minute focus timer with a 5-minute break, showing the title of the session it's beside. It needs no files and no internet. ${check}` },
  { id: "standup", shelf: "day", icon: "list", place: "page", name: "Standup from your sessions", line: "Yesterday's sessions in three lines, ready to paste into your team chat.", shows: "Page · your sessions' titles", ask: `Make an app with its own page in the sidebar that writes my standup: what I did yesterday from my sessions' titles and changes, in three short lines with a Copy button. It needs no internet. ${check}` },
  { id: "asks", shelf: "day", icon: "inbox", place: "page", name: "Every ask in one list", line: "Each question an agent is waiting on, across your projects, in one place.", shows: "Page · your sessions", ask: `Make an app with its own page in the sidebar that lists every session waiting on me, across my projects, newest first, and opens one when I pick it. It needs no internet. ${check}` },
  { id: "todos", shelf: "project", icon: "check", place: "dock", name: "TODO board", line: "The TODOs in this project as cards. Send one to the agent with a press.", shows: "Panel · this project's files", ask: `Make a panel beside my sessions that finds the TODO and FIXME comments in this project and shows them as cards, with a button that puts one in the message box for me to send. It needs no internet. ${check}` },
  { id: "tests", shelf: "project", icon: "flask", place: "dock", name: "Failing tests, at a glance", line: "Which tests broke in the session it's beside, and the line each one stopped on.", shows: "Panel · the session it's beside", ask: `Make a panel beside my sessions that reads the session it's beside and lists the tests that failed in its last turn, each with its file and line. It needs no internet. ${check}` },
  { id: "notes", shelf: "project", icon: "star", place: "page", name: "Release notes in your words", line: "This week's commits turned into a changelog by a model you pick.", shows: "Page · files and a model you pick", ask: `Make an app with its own page in the sidebar that reads this project's recent commits and drafts release notes in plain sentences, using a model I pick. It needs no other internet. ${check}` },
  { id: "day", shelf: "fun", icon: "chart", place: "page", name: "How the day went", line: "Your sessions today, and what they changed, drawn as one small chart.", shows: "Page · your sessions", ask: `Make an app with its own page in the sidebar that draws one small chart of my sessions today: how many, which projects, and how much they changed. It needs no internet. ${check}` },
  { id: "sounds", shelf: "fun", icon: "bolt", place: "dock", name: "Focus sounds", line: "Rain, a café or plain noise, made in the page. Nothing to download.", shows: "Panel · its own storage", ask: `Make a panel beside my sessions that plays rain, café or plain noise, made with the Web Audio API in the page, and remembers my pick. No files to download and no internet. ${check}` },
  { id: "plant", shelf: "fun", icon: "notes", place: "dock", name: "A plant on your desk", line: "It grows a leaf for each session you settle, and wilts on a quiet week.", shows: "Panel · your sessions' titles", ask: `Make a panel beside my sessions with a small drawn plant that grows a leaf for each session I settle and wilts a little after a quiet week. It keeps its state in its own storage and needs no internet. ${check}` },
];

/**
  "Try making" on the All tab: up to `count` ideas whose name isn't the name of an add-on the person has (compared trimmed,
  in any case; removed ones are left out by the caller, so they count as not had). One from each shelf in turn, so the few
  shown differ, then more from whichever shelves still have some. Fewer when fewer are left, none when all are had.
*/
export function tryMaking(had: readonly string[], count = 3, ideas: readonly AddonIdea[] = ADDON_IDEAS): AddonIdea[] {
  const taken = new Set(had.map((n) => n.trim().toLowerCase()));
  const left = IDEA_SHELVES.map((s) => ideas.filter((x) => x.shelf === s.id && !taken.has(x.name.trim().toLowerCase())));
  const out: AddonIdea[] = [];
  for (let round = 0; out.length < count && left.some((l) => l.length > round); round++)
    for (const l of left) if (l[round] && out.length < count) out.push(l[round]);
  return out;
}
