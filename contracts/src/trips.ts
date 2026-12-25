/*
  A session that goes on on a server of the person's while this Mac sleeps, and comes back (engine/src/trips.ts on the Mac,
  trip-guest.ts on the server). A trip is one going of one session to one server and back.

  One place runs a session at any moment, and what holds that is a number, not a clock: `Thread.epoch` goes up each time the session
  leaves. The Mac freezes the session on its own disk before it says "go", and takes it back only on the server's answer, never on a
  wait that ran out. The server remembers the highest number it has heard of for each session and refuses a "go" that isn't higher, so
  one that lay in a dead connection starts nothing when it comes late (hearGo, hearRecall, hearDisown: both engines and the model in
  engine/test/trips-model.test.ts go by these). Silence starts nothing: a Mac whose battery died says nothing, and its sessions wait.
*/
import type { Item, PermissionRule, Thread, Usage } from "./index.ts";

/* ---------- The number ---------- */

/** What a server holds of a session of the Mac's: `hold` is taken and not begun, `live` runs, `winding` ends at its next step's end, `back` has given it back, `aside` was taken back without this server, `done` is over: the Mac has it, and only what was packed stays a while. */
export type GuestState = "hold" | "live" | "winding" | "back" | "aside" | "done";
type Held = { id: string; epoch: number; state: GuestState } | undefined;

/** What a server does with a "go": takes it, answers what it answered before (the very same trip asked again), or refuses it: the number isn't higher than one it has heard of, or what it still holds of the session isn't given back yet. */
export const hearGo = (seen: number, held: Held, go: { id: string; epoch: number }): "take" | "same" | "old" | "held" =>
  held && held.id === go.id && held.epoch === go.epoch ? "same" : go.epoch <= seen ? "old" : held && held.state !== "done" ? "held" : "take";

/**
  What a server does as the Mac calls a session back. `never`: it has no such trip, and notes the number before it says so, or the
  "go" still on its way would start it. `unstarted`: it was taken and never begun. `wind`: it works, and ends first. `back`: given back.
  `old`: the server holds a newer trip of it, so this call is an old one.
*/
export const hearRecall = (held: Held, ran: boolean, call: { id: string; epoch: number }): "never" | "unstarted" | "wind" | "back" | "old" => {
  if (!held || held.epoch < call.epoch) return "never";
  if (held.id !== call.id || held.epoch > call.epoch) return "old";
  if (held.state === "hold") return "unstarted";
  return held.state === "live" || held.state === "winding" ? "wind" : ran ? "back" : "unstarted";
};

/** Whether a server stops what it holds of a session as the Mac says it took it back without it, with `epoch` above that trip's. */
export const hearDisown = (held: Held, epoch: number): boolean => Boolean(held && held.epoch < epoch && (held.state === "hold" || held.state === "live" || held.state === "winding"));

/** Whether an answer about a trip may move a session of the Mac's: it waits for one of this very trip. */
export const awaits = (trip: Pick<Trip, "step" | "epoch"> | undefined, epoch: number): boolean => Boolean(trip && trip.epoch === epoch && (trip.step === "leaving" || trip.step === "away" || trip.step === "calling"));

/* ---------- The Mac's side ---------- */

/**
  Where a trip is, saved before each step is taken. `packing`: the copy is being made and the turn brought to its step's end, nothing
  is frozen yet. `leaving`: the session is frozen here and "go" may have been heard. `away`: the server took it. `calling`: it is
  called back. `taking`: what it did is whole on this disk and is being taken in. `home`: it lives here again. `aside`: it lives here
  again and its changes wait beside for the person. `kept`: it lives here, it never began there. `forced`: taken back without the server.
*/
export type TripStep = "packing" | "leaving" | "away" | "calling" | "taking" | "home" | "aside" | "kept" | "forced";
/** The steps in which the session is frozen on the Mac. */
export const TRIP_OPEN: readonly TripStep[] = ["leaving", "away", "calling", "taking"];
export const tripOpen = (t: Pick<Trip, "step">): boolean => TRIP_OPEN.includes(t.step);

/** Why a session stays on this Mac, as an id and never a sentence: the app says it in the person's language. */
export type TripStay =
  | "off"
  | "here"
  | "kind"
  | "tool"
  | "mac"
  | "git"
  | "ask"
  | "no"
  | "server"
  | "size"
  | "shared"
  | "asks"
  | "limit"
  | "midstep"
  | "copy"
  /** Nothing of it is at work, so there is nothing to go on with. */
  | "idle"
  /** Something else of it is under way: the Reviewer's reading, a worktree being set up, a trip not over yet. */
  | "busy";

/** What came of files that would not go into the folder: changed there too, one git doesn't know is in the way, the folder moved on (another commit or branch, a merge open), a commit made on the server, a path that can't be taken in (a secret's name, two names a Mac's disk holds as one, a submodule), a name that is only an old one written another way, a link that leads out of the project, files that steer an agent or run by themselves, work that came after the session went on here without it, or the person's own word to keep it beside. */
export type TripBeside = "changed" | "inway" | "moved" | "commits" | "path" | "names" | "links" | "steers" | "late" | "asked";

/**
  What a session's going to a server would take (trips.plan), and what became of a press (trips.send). `stays`: why it can't go, with
  what that is about in `detail` (a file, a command, the server's words). `ask`: its project's code hasn't been asked about for that
  server yet. `trip`: it is on its way.
*/
export type TripPlan = { server?: { id: string; name: string }; project?: { id: string; name: string }; stays?: TripStay; detail?: string; ask?: true; trip?: Trip; /** What it left running in the background, which ends as it goes: said first, and it goes once the person says so (trips.send `ends`). */ ends?: string[] };

/** What a server last said of a session it holds. `doing`: what its turn does now, in a few words. */
export type TripThere = { state: GuestState; at: number; doing?: string; status?: Thread["status"]; /** It ended its turn there: nothing runs until it is called back. */ ended?: true; /** Why it never began there, in the server's words. */ problem?: string; /** What it asks the person for, while its status is `waiting`; it is answered here, once it is back. */ asks?: string; /** What its turn failed with there, while its status is `error`. */ failed?: string };

/** One trip as the Mac keeps it, in the same file as its sessions. */
export type Trip = {
  id: string;
  threadId: string;
  projectId: string;
  serverId: string;
  /** The server's name in the app ("harbor"), also once it is forgotten. */
  server: string;
  epoch: number;
  /** The person sent it, or this Mac went to sleep. */
  by: "hand" | "sleep";
  step: TripStep;
  /** The turn it left at: what comes back is the turns after it. */
  turn: number;
  /** The folder as it left: its commit and branch, the copy that went, and that copy's tree. */
  head: string;
  branch?: string;
  commit: string;
  tree: string;
  /** Files that stayed here by their names (.env, keys). */
  left: string[];
  /** It had Full access here, and works as Auto there. */
  asAuto?: true;
  at: number;
  updatedAt: number;
  there?: TripThere;
  /** The person pressed Bring it back; `now` is Stop it and bring it back, `chat` without its files, which that server can't give back. */
  called?: "step" | "now" | "chat";
  /** That server answers and can't give it back (`error` says why): asked again ever less often, and the person may take it back without its files. */
  stuck?: true;
  /** The title of the session at work in the same folder, for whose end what came back waits. */
  waits?: string;
  /** Where what it did is when it is in no folder of the project's: a folder with it whole, on this disk or on that server (`on`). */
  where?: string;
  on?: "server";
  /** The home's id it was sent under, where that is another Mac's by now (Store.tripMac): it is that one's to call back, and this one's only by a press. */
  mac?: string;
  /** Its session was made here from what the server had of it (trips.stray): all of its chat comes from there. */
  found?: true;
  /** Why the last try to reach or take it in got nowhere, in words; `unreached`: no answer came at all. */
  error?: string;
  unreached?: true;
  /** What came back: the server's copy, how many files it changed, and which stand in the way of it (`beside`). */
  to?: string;
  files?: number;
  beside?: { why: TripBeside; files: string[]; /** Those among them that steer an agent or run by themselves, whatever else holds them back. */ steers?: string[] };
  /** How the person settled what waits beside. */
  settled?: "there" | "here";
  /** `kept`: why it stayed, with what that is about (TripPlan's `detail`). */
  why?: TripStay;
  detail?: string;
  /** Its turn was cut as it left, or there as it was called back, so it goes on with it once it is here. */
  cut?: "between" | "midstep";
  /** What the server has still to hear: that it was taken in, or that it was taken back without it. */
  owes?: "done" | "disown" | "seen";
  /** They were told that it waits for them there, or failed there: once a trip, as nothing they can do there changes it. */
  told?: true;
  /** The person has seen what stayed there for its name (`left`). */
  seen?: true;
};

/** A session a server holds of this Mac's which this Mac knows nothing of, or which lives here too: its home was put back from a backup, or that server isn't what it was. Nothing is done about it until the person says. */
export type TripStray = { serverId: string; server: string; id: string; threadId: string; title: string; /** It works there now. */ works?: true; /** A session of the same id lives here. */ here: boolean; /** Its project's name here, or none this Mac knows. */ project?: string };

/** The line a trip leaves in the chat, drawn from this and never from its words (Item notice `trip`). */
export type TripNote = {
  id: string;
  what: "went" | "waits" | "back" | "beside" | "kept" | "forced" | "late" | "apart";
  /** The server's name, and whether the Mac's sleep sent it. */
  server?: string;
  slept?: true;
  /** `back`: how many files it changed. `beside`: how many stand in the way. */
  files?: number;
  /** `waits` and `kept`: why it stayed, and what it was in the middle of. */
  why?: TripStay;
  doing?: string;
  /** `went`: it had Full access here and works as Auto there. */
  asAuto?: true;
  /** `back`: files it made there that stayed there, as their names say they hold secrets. */
  left?: string[];
  /** Where those are, on that server; or, for `apart`, where all it did is (`on`: on that server, else on this disk). */
  where?: string;
  on?: "server";
};

/* ---------- What goes ---------- */

/** What the Mac allows a session, which a server holds it to beside its own rules, the stricter of both. `person`: Settings' and patch.json's rules; `project`: the repository's own (.liner/patch.json), which never travel with the files. */
export type TripRules = { person: PermissionRule[]; project: PermissionRule[]; guard: boolean; capUsd: number };

/** On a server: whose session this is and under which trip, how it stands, and the Mac's rules for it. */
export type TripGuest = {
  /** The Mac, by the random id it made for its home: two Macs on one server never see each other's trips. */
  mac: string;
  id: string;
  epoch: number;
  state: GuestState;
  /** The project here, and the Mac's own id for it. */
  from: string;
  rules: TripRules;
  turn: number;
  head: string;
  branch?: string;
  commit: string;
  tree: string;
  left: string[];
  /** When it was taken, by this server's clock, and how long it waits from then before it begins. */
  at: number;
  wait: number;
  /** It began a turn here. */
  ran?: true;
  /** Why it can't begin here, in words: it only waits to be called back. */
  problem?: string;
  /** Its running turn was cut to go back, in the middle of a step or between two. */
  cut?: "between" | "midstep";
};

/** A session's record as it goes: only what runs it. */
export type TripThread = Pick<Thread, "id" | "title" | "agent" | "access" | "turns" | "usage" | "createdAt"> & Partial<Pick<Thread, "effort" | "spendLimit">>;

/** A change to the chat the server holds a copy of: items put in place or added at the end, and ids that go. `digest` is of the whole list after it. */
export type TripChat = { items: Item[]; drop?: string[]; /** The list starts anew with `items`. */ whole?: true; digest: string };

/** The files as they go: a git bundle (base64) holding `commit`, or none when the server has it. */
export type TripPack = { commit: string; tree: string; head: string; branch?: string; pack?: string };

/** What a server answers a "go" with. `refused` is said in an answer of its own, never as an error: only this word lets the Mac undo the freeze. `seen`: the highest number it has heard of, for a Mac put back from a backup whose own is lower. */
export type TripGo = { took: true } | { refused: "old" | "held" | "copy" | "chat" | "busy"; words: string; seen: number };

/** What a server answers a recall with; `now` is its clock. */
export type TripAnswer = { is: "never" | "unstarted" | "winding" | "back" | "old"; doing?: string; words?: string; now: number };

/** What a server answers `trip.can` with: its own id for the project and the commits it has, or why not. */
export type TripCan = { can: true; projectId: string; have: string[] } | { can: false; why: "tool" | "signin" | "model" | "room" | "project" | "busy"; words: string };

/** One session a server holds for this Mac (trip.held). */
export type TripHeld = { id: string; threadId: string; epoch: number; state: GuestState; turn: number; head: string; branch?: string; commit: string; tree: string; left: string[]; status?: Thread["status"]; doing?: string; ended?: true; ran?: true; problem?: string; asks?: string; failed?: string; /** What it is, for a Mac that knows nothing of it. */ title?: string; agent?: string; from?: string };

/** What a server gives back, the same each time it is asked: the files as a bundle, the turns done there and the chat of them. */
export type TripBack = {
  v: 1;
  id: string;
  threadId: string;
  epoch: number;
  /** The copy as it is after the work, on the commit the folder there stands at now. */
  commit: string;
  tree: string;
  head: string;
  pack: string;
  /** The copy that left, as a bundle of its own, for a Mac that has it no more (trip.out `have`). */
  base?: string;
  thread: { turns: number; usage: Usage; status: Thread["status"]; limit?: Thread["limit"]; problem?: Thread["problem"] };
  items: Item[];
  /** Secret files it made there, by name: they stay there. */
  left: string[];
  /** The folder it worked in there: what the chat says of it is of the project's folder here. */
  root?: string;
  /** Its files don't come along (`pack` is empty, and `commit` the copy that left): why, and where on that server they are. */
  apart?: { why: string; at: string };
  cut?: "between" | "midstep";
  /** The server's clock as it was made. */
  now: number;
};

/* ---------- The limits ---------- */

/** A pack of files at most, before base64 makes it a third larger: a call's body is at most 64 MiB. */
export const TRIP_PACK_MAX = 24_000_000;
/** The chat at most: past it the oldest turns stay here, the first message kept. */
export const TRIP_CHAT_MAX = 8_000_000;
/** What comes back at most: an answer is at most 256 MiB. */
export const TRIP_BACK_MAX = 150_000_000;
/** How much of a tool's output goes along. */
export const TRIP_OUTPUT_MAX = 8_000;
/** How long a server waits, by its own clock, before it begins what a sleeping Mac sent: a lid opened again at once costs nothing. */
export const TRIP_WAIT_MS = 60_000;
/** How long the Mac's sleep is held for "go" to be heard. The system goes to sleep by itself after 30 seconds. */
export const TRIP_SLEEP_MS = 8_000;
/** How long a server keeps its copy of a session after the Mac has it back. */
export const TRIP_KEPT_MS = 7 * 24 * 3_600_000;
/** The least time between two refreshes of a session's ready copy. */
export const TRIP_FRESH_MS = 60_000;

/** Whether work goes by itself, from Settings (Computers and devices): on unless it was turned off, and only while the Mac's sleep sends it on. */
export const tripsAuto = (s: { trips?: { auto?: boolean; sleep?: "go" | "wait" } }): boolean => s.trips?.auto !== false && s.trips?.sleep !== "wait";
/** Whether each project is asked about first: on unless it was turned off. */
export const tripsAsk = (s: { trips?: { ask?: boolean } }): boolean => s.trips?.ask !== false;
