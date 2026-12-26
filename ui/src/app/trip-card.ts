/*
  A session that goes on on a server and comes back (contracts/src/trips.ts), in words: the one line or card over its message box, the
  line in its chat, its row's last line, and why one stays here. Everything is told from the trip's record and its ids, never from
  words, which are another language's on screen. `here` is this computer's name ("this Mac").
*/
import type { Thread, Trip, TripNote, TripPlan, TripStay, TripStray } from "../../../contracts/src/index.ts";
import { tr } from "./lang.ts";
import { andList } from "./list-words.ts";

/** What a press in the card does. */
export type TripAct = "back" | "now" | "here" | "look" | "there" | "mine" | "ok" | "chat";
export type TripCard = {
  kind: "packing" | "leaving" | "away" | "ended" | "coming" | "finishing" | "lost" | "stuck" | "cant" | "waits" | "asks" | "failed" | "other" | "beside" | "stayed";
  title: string;
  /** What more there is to say, under the title. */
  line?: string;
  /** What it does there now, in the engine's words. */
  doing?: string;
  acts: { act: TripAct; label: string; main?: true }[];
  /** It waits for the person to pick: the one of these that reads as asking. */
  asks?: true;
};

/** Where the engine keeps what a session does, as the look-up knows it: a server's session says it the same way. */
const DOING = "Thread.doing.text";
const files = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;
const some = (list: string[]) => (list.length > 3 ? `${list.slice(0, 2).join(", ")} and ${list.length - 2} more` : andList(list));

/** What an agent asks, closed as a sentence, since another one follows it: a command has no full stop of its own. */
const whole = (s: string) => (/[.!?…:]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
/** Why a session stays on this computer, in a sentence. */
export function stayWords(stays: TripStay, detail: string | undefined, o: { server: string; here: string }): string {
  if (stays === "kind") return "Only an ordinary session with one model goes.";
  if (stays === "tool") return "Only Claude Code and Codex sessions go.";
  if (stays === "mac") return detail ? `It needs ${o.here}: ${detail}.` : `It needs ${o.here}.`;
  if (stays === "git") return tr(detail) ?? "Its project can’t be copied as it is.";
  if (stays === "no") return `You said no to this project on ${o.server}. Its page in Settings can change that.`;
  if (stays === "size") return detail ? `${detail} is too big to go.` : "Its files are too big to go.";
  if (stays === "shared") return detail ? `“${detail}” works in the same folder.` : "Another session works in the same folder.";
  if (stays === "asks") return "It waits for your answer first.";
  if (stays === "limit") return "It is out of usage.";
  if (stays === "midstep") return "Its step didn’t end in time.";
  if (stays === "idle") return "Nothing of it is at work.";
  if (stays === "busy") return "It is still busy here.";
  if (stays === "copy") return "Its files couldn’t be copied.";
  if (stays === "server") {
    if (detail === "none") return "Add a server first, in Settings.";
    if (detail === "old") return `Update Liner Code on ${o.server} first.`;
    if (detail === "tool") return `Its tool isn’t on ${o.server} yet.`;
    if (detail === "signin") return `Its tool isn’t signed in on ${o.server}.`;
    if (detail === "model") return `${o.server} doesn’t have its model.`;
    if (detail === "room") return `${o.server} is full for now.`;
    if (detail === "project") return `${o.server} couldn’t get the project.`;
    if (detail === "refused") return `${o.server} couldn’t take it.`;
    return `${o.server} can’t be reached.`;
  }
  return `You keep it on ${o.here}.`;
}

/** The trip a session is on, or the last one, of all there are. */
export const tripOf = (trips: readonly Trip[], threadId: string): Trip | undefined => trips.findLast((t) => t.threadId === threadId);
/** Whether what a session did on a server waits beside the person's files for them to pick. */
export const waitsBeside = (trip: Trip | undefined): boolean => trip?.step === "aside" && !trip.settled;

/** The line or card over a session's box while it is on a server or on its way, or null. `connected`: its server answers. `seen`: trips whose staying was read. */
export function tripCardOf(trip: Trip | undefined, o: { here: string; connected: boolean; running: boolean; seen: (id: string) => boolean }): TripCard | null {
  if (!trip) return null;
  const { server, there } = trip;
  const back = (main?: true) => ({ act: "back" as const, label: "Bring it back", ...(main ? { main } : {}) });
  const lost: TripCard = { kind: "lost", title: `${server} can’t be reached`, line: "This waits for it.", acts: [{ act: "here", label: "Go on here without it" }] };
  if (trip.step === "packing") return { kind: "packing", title: o.running ? `Goes to ${server} as this step ends` : `Getting ready for ${server}`, acts: [{ act: "back", label: "Keep it here" }] };
  // Sent from another Mac: that one calls it back, and this one only where it took its place.
  if (trip.mac && !trip.called) return { kind: "other", title: `On ${server}, sent from another computer`, line: `Bring it back only if ${o.here} took that one’s place.`, acts: [back()] };
  if (trip.step === "leaving") return trip.unreached || !o.connected ? lost : { kind: "leaving", title: `On its way to ${server}`, acts: [] };
  if (trip.step === "away") {
    if (!o.connected || trip.unreached) return lost;
    if (there?.status === "waiting") return { kind: "asks", asks: true, title: `It asks something on ${server}`, line: there.asks ? `${whole(tr(there.asks))} Bring it back to answer.` : "Bring it back to answer.", acts: [back(true)] };
    if (there?.status === "error") return { kind: "failed", title: `It failed on ${server}`, ...(there.failed ? { line: tr(there.failed) } : {}), acts: [back(true)] };
    if (there?.ended) return { kind: "ended", title: `${server} is done`, line: "Bring it back to have its changes here.", acts: [back(true)] };
    return { kind: "away", title: `On ${server}`, ...(there?.doing ? { doing: tr(there.doing, DOING) } : {}), acts: [back()] };
  }
  if (trip.step === "calling") {
    if (trip.unreached || !o.connected) return lost;
    if (trip.stuck) return { kind: "cant", title: `${server} can’t give it back`, ...(trip.error ? { line: tr(trip.error) } : {}), acts: [{ act: "back", label: "Try again", main: true }, ...(trip.called === "chat" ? [] : [{ act: "chat" as const, label: "Bring it back without its files" }]), { act: "here", label: "Go on here without it" }] };
    if (there?.state === "winding" && trip.called !== "now") return { kind: "finishing", title: `${server} is finishing a step`, ...(there.doing ? { doing: tr(there.doing, DOING) } : {}), ...(trip.error ? { line: tr(trip.error) } : {}), acts: [{ act: "now", label: "Stop it and bring it back" }] };
    return { kind: "coming", title: `On ${server}. Coming back`, ...(trip.error ? { line: tr(trip.error) } : {}), acts: [] };
  }
  if (trip.step === "taking" && trip.waits !== undefined) return { kind: "waits", title: `${server} is done`, line: `Its changes go in once “${trip.waits}” ends: it works in the same folder.`, acts: [{ act: "here", label: "Keep them beside" }] };
  if (trip.step === "taking") return trip.error ? { kind: "stuck", title: `${server}’s changes don’t go in`, line: tr(trip.error), acts: [{ act: "back", label: "Try again", main: true }, { act: "here", label: "Keep them beside" }] } : { kind: "coming", title: `On ${server}. Coming back`, acts: [] };
  if (waitsBeside(trip)) {
    const b = trip.beside;
    const why = b?.why;
    const list = some(b?.files ?? []);
    const steers = b?.steers?.length ? b.steers : why === "steers" ? (b?.files ?? []) : [];
    const told = steers.length ? `${some(steers)} can tell agents what to do or run by ${steers.length === 1 ? "itself" : "themselves"}. Look first.` : "";
    const first =
      why === "moved"
        ? "Your folder is on another commit or branch by now."
        : why === "commits"
          ? `It made commits on ${server}.`
          : why === "inway"
            ? `${list} ${b!.files.length === 1 ? "is" : "are"} in the way here.`
            : why === "path"
              ? `${list} can’t go in.`
              : why === "names"
                ? `${list} is only a name written another way, which ${o.here} takes for the same file.`
                : why === "links"
                  ? `${list} leads out of the project.`
                  : why === "late"
                    ? "It did this while the session went on here."
                    : why === "asked"
                      ? "You kept them beside."
                      : why === "steers"
                        ? ""
                        : `${list} changed here too.`;
    const line = [first, told].filter(Boolean).join(" ");
    return { kind: "beside", asks: true, title: `${server}’s changes are beside yours`, line, acts: steers.length ? [{ act: "look", label: "Look", main: true }, { act: "there", label: `Use ${server}’s files` }, { act: "mine", label: "Keep mine" }] : [{ act: "there", label: `Use ${server}’s files`, main: true }, { act: "mine", label: "Keep mine" }, { act: "look", label: "Look" }] };
  }
  if (trip.step === "kept" && trip.by === "hand" && trip.why && trip.why !== "here" && trip.why !== "idle" && !o.seen(trip.id)) return { kind: "stayed", title: "It stays here", line: stayWords(trip.why, trip.detail, { server, here: o.here }), acts: [{ act: "ok", label: "OK" }] };
  return null;
}

/** Said before a session is taken back from a server that gives no answer. */
export const withoutWords = (server: string) => `It may still run on ${server} until it answers. What it did there is then kept beside.`;

/** A trip's line in the chat. */
export function noteLine(n: TripNote, o: { here: string; Here: string }): string {
  const on = n.server ?? "the server";
  if (n.what === "went") return `${n.slept ? `${o.Here} went to sleep. Moved to ${on}.` : `Moved to ${on}.`}${n.asAuto ? " It works as Auto there, not with Full access." : ""}`;
  if (n.what === "waits") return `${o.Here} went to sleep. This waits for it.${n.doing ? ` It was in the middle of ${tr(n.doing, DOING)}.` : n.why ? ` ${stayWords(n.why, undefined, { server: on, here: o.here })}` : ""}`;
  if (n.what === "back") {
    const moved = n.files ? (n.slept ? `${o.Here} is awake. Moved back, with changes to ${files(n.files)}.` : `Moved back from ${on}, with changes to ${files(n.files)}.`) : n.slept ? `${o.Here} is awake. Moved back.` : `Moved back from ${on}.`;
    return `${moved}${n.left?.length ? ` ${n.where ? `${some(n.left)} stayed on ${on} for ${n.left.length === 1 ? "its name" : "their names"}, in ${n.where}.` : `${some(n.left)} stayed on ${on} for ${n.left.length === 1 ? "its name" : "their names"}.`}` : ""}`;
  }
  if (n.what === "apart") return n.on ? `Moved back from ${on} without its files. They are on ${on}, in ${n.where}.` : `Moved back from ${on}. Its files are in ${n.where}.`;
  if (n.what === "beside") return n.files ? `${on}’s changes are beside yours: ${files(n.files)} changed here too.` : `${on}’s changes are beside yours.`;
  if (n.what === "kept") return n.why === "server" ? `${on} doesn’t have this session any more. Going on from what is here.` : n.slept ? `${o.Here} is awake. Going on.` : `It never began on ${on}. Going on here.`;
  if (n.what === "late") return n.where ? `${on} answers again. What it did is in ${n.where}.` : `${on} answers again. What it did is beside your files.`;
  return `Going on here without ${on}.`;
}

/** What a row says of a session that is on a server: what stands after the server's name there. Undefined for one that is here. */
export function awayWords(t: Pick<Thread, "lives">, trip: Trip | undefined, connected: boolean, here: string): string | undefined {
  if (!t.lives) return undefined;
  if (trip?.mac && !trip.called) return "Sent from another computer";
  if (!connected || trip?.unreached) return "Can’t be reached";
  if (t.lives.state === "leaving") return "On its way";
  if (trip?.stuck) return "Can’t come back";
  if (trip?.step === "taking" && trip.waits !== undefined) return "Waits for the folder";
  if (trip?.step === "calling" || trip?.step === "taking") return "Coming back";
  if (trip?.there?.status === "waiting") return "Asks you";
  if (trip?.there?.status === "error") return "Failed";
  return trip?.there?.ended ? `Waits for ${here}` : "Working";
}

/** The menu's row for a session: go, or come back; null where there is no server or it could never go. */
export function tripRow(t: Thread, o: { server?: { name: string; connected: boolean; takes: boolean }; trip?: Trip }): { act: "send" | "back"; title: string; off?: string } | null {
  if (t.lives) return { act: "back", title: "Bring it back", ...((o.trip?.step === "calling" || o.trip?.step === "taking") && !o.trip.stuck && !o.trip.error ? { off: "It is coming back" } : {}) };
  if (o.trip?.step === "packing") return { act: "back", title: "Keep it here" };
  const { server } = o;
  if (!server?.takes || t.remote || t.bot || t.work || t.sideOf || t.sidekick || t.security || t.design || t.archived) return null;
  // Only one at work, or cut short, has anything to go on with.
  if (t.status !== "running" && !t.stopped) return null;
  return { act: "send", title: `Go on on ${server.name}`, ...(server.connected ? {} : { off: "It can’t be reached" }) };
}

/** The question asked once for each project, and its line. */
export const askWords = (p: TripPlan, asleep: boolean, here: string) => ({
  title: asleep ? `Go on on ${p.server?.name} when ${here} sleeps?` : `Go on on ${p.server?.name}?`,
  line: `${p.project?.name}’s code and this chat are copied there, changes you haven’t pushed too. Files named .env, keys and sign-ins stay here.`,
  yes: `Yes, for ${p.project?.name}`,
});

/** Said before a session goes that left something running here. */
export const endsWords = (p: TripPlan) => ({ title: `Go on on ${p.server?.name}?`, line: `This ends here: ${some((p.ends ?? []).map((x) => (x === "something in the background" ? tr(x) : x)))}.` });

/** A session a server holds and this one lives here too, and one this computer doesn't know at all. */
export const strayWords = (x: TripStray, here: string) =>
  x.here ? { title: `${x.server} has this session too`, line: x.works ? "It works there now. One of the two stays." : "One of the two stays. What the other did is kept beside it." } : { title: x.title, line: x.project ? `On ${x.server}, in ${x.project}. ${here} doesn’t know it.` : `On ${x.server}. ${here} doesn’t know it, nor its project.` };
