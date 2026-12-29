/*
  The words and the ways of "I have a VPS" (AddVps.tsx; contracts/src/vps.ts): which box of the form a problem goes under, which screen a
  run leads to, its six steps, and what the ready screen says of the server, the answer it gave and Make it safer.
  No React and no alias imports, so plain Node can test it (engine/test/vps-ui.test.ts).
*/
import { VPS_STEPS } from "../../../../contracts/src/vps.ts";
import type { VpsHello, VpsProblem, VpsReady, VpsRun, VpsSafer, VpsStepKey } from "../../../../contracts/src/vps.ts";
import { tr } from "../lang.ts";

/** One step as RunSteps.tsx draws it, said here as Node reads no view. */
type RunStep = { key: string; state: "waiting" | "working" | "done" | "failed"; title: string; note?: string };
/** With the server's password, or with a line the person pastes in the provider's web console. */
export type VpsWay = VpsRun["way"];
/** The screens: the form, the pasted line, the three that stop before anything was done, the fingerprint, the steps, and the server ready. */
export type VpsAt = "form" | "line" | "keys" | "expired" | "changed" | "sure" | "run" | "ready";

/** Under which box a problem is said, and how. `all`: under them all, as it is about none of them alone. */
export type FieldWrong = { field: "address" | "user" | "password" | "all"; text: string };
/** `named`: the name of the server that is in the list already comes in the problem's `message`. */
export function wrongOf(p: VpsProblem): FieldWrong {
  switch (p.kind) {
    case "address":
      return { field: "address", text: "This isn't an address. It looks like 203.0.113.25, or a name such as vps.example.com." };
    case "user":
      return { field: "user", text: "This isn't a username. It is often root or ubuntu." };
    case "reach":
      return { field: "address", text: "Nothing answered there. Check the address, and that the server is on." };
    case "listed":
      return { field: "address", text: p.message ? `This server is in your list already, as ${p.message}.` : "This server is in your list already." };
    case "password":
      return { field: "password", text: "The server didn't take this password. Check it, or set a new one with Reset password on your provider's page." };
    case "root-password":
      return { field: "user", text: "The server didn't take this password for root. Many servers never let root sign in with one. Try the other username your provider names, often ubuntu, or press I don't have a password." };
    case "key":
      return { field: "all", text: "The server didn't let this key in. Check that the line went in, signed in as the same username, then connect again." };
    default:
      return { field: "all", text: tr(p.message) || "That didn't work. Try again in a moment." };
  }
}

/** Where the form for a way is. */
export const formOf = (way: VpsWay): VpsAt => (way === "key" ? "line" : "form");
/** The screen a problem leads to: one of its own, the form with the box it is about, or, once the server was reached, the steps with what is done left done. `done`: how many are; unset, there is no run yet, and so no steps to show. */
export function screenOf(p: VpsProblem, way: VpsWay, done?: number): VpsAt {
  if (p.kind === "keys-only") return way === "key" ? "line" : "keys";
  if (p.kind === "expired" || p.kind === "changed") return p.kind;
  if (p.kind === "key" && way === "key") return "line";
  if (p.kind === "password" || p.kind === "root-password" || p.kind === "address" || p.kind === "user" || p.kind === "listed") return formOf(way);
  if (done === undefined || (p.kind === "reach" && !done)) return formOf(way);
  return "run";
}
/** The screen a run stands on as it was last read. */
export const screenAfter = (r: VpsRun): VpsAt => (r.ready ? "ready" : r.problem ? screenOf(r.problem, r.way, r.steps.filter((s) => s.state === "done").length) : "run");

/** The six steps by name: what it does, what it did, and its quiet line. `forgotten`: the password is gone from the engine too, which holds it until the server is ready where sudo asks for it. `as`: whose account agents work in there, where none could be made for them. */
function stepOf(key: VpsStepKey, way: VpsWay, who: string, here: string, forgotten: boolean, as?: string): { todo: string; did: string; note: string } {
  switch (key) {
    case "signin":
      return way === "key" ? { todo: "Sign in with the key", did: "Signed in with the key", note: who } : { todo: "Sign in with your password", did: "Signed in with your password", note: who };
    case "key":
      return way === "key" ? { todo: "Check the key", did: "Checked the key", note: "No password was needed" } : { todo: "Switch to a key", did: "Switched to a key", note: forgotten ? "Your password is forgotten" : "Checked with a new sign-in" };
    case "ready":
      return { todo: "Get the server ready", did: "Got the server ready", note: as ? `Git and Node. It works as ${as} there` : "Git, Node and an account just for Liner" };
    case "install":
      return { todo: "Install Liner Code", did: "Installed Liner Code", note: `The same version as ${here}'s` };
    case "stay":
      return { todo: "Keep it on", did: "It stays on", note: "It starts by itself after a restart" };
    case "hello":
      return { todo: "Say hello", did: "It said hello", note: "A real answer from your server" };
  }
}
/** The steps as RunSteps draws them. With no run read yet the first one is at work. */
export function vpsSteps(run: Pick<VpsRun, "steps" | "ownAccount"> | null, way: VpsWay, user: string, address: string, here: string): RunStep[] {
  // Both are so once the server is ready.
  const forgotten = run?.steps.find((s) => s.key === "ready")?.state === "done";
  return VPS_STEPS.map((key, i) => {
    const state = run?.steps.find((s) => s.key === key)?.state ?? (!run && i === 0 ? "working" : "waiting");
    const w = stepOf(key, way, `${user} at ${address}`, here, forgotten, forgotten && run?.ownAccount ? user : undefined);
    return { key, state, title: state === "done" ? w.did : w.todo, note: w.note };
  });
}
/** How far it is and about how long the rest takes, in the foot. */
export function leftLine(steps: readonly Pick<RunStep, "state">[]): string {
  const done = steps.filter((s) => s.state === "done").length;
  const at = Math.min(steps.length, done + 1);
  return done < 2 ? `Step ${at} of ${steps.length}, about 3 minutes left` : done < 4 ? `Step ${at} of ${steps.length}, about 2 minutes left` : `Step ${at} of ${steps.length}, about a minute left`;
}
/** Tried again: what is done stays done, and the step that stopped is at work. */
export const goesOn = (r: VpsRun): VpsRun => ({ id: r.id, address: r.address, user: r.user, way: r.way, ...(r.ownAccount ? { ownAccount: true } : {}), steps: r.steps.map((s) => (s.state === "failed" ? { key: s.key, state: "working" } : s)) });
/** A run that can't be read any more, as one that stopped: no step goes on beside the problem. */
export const lostVps = (r: VpsRun, message: string): VpsRun => ({ ...r, steps: r.steps.map((s) => (s.state === "working" ? { key: s.key, state: "failed" } : s)), problem: { kind: "other", message } });

/** The panel under the steps once they stopped. */
export function stopWords(p: VpsProblem): { title: string; line: string; /** What to do with its command: the engine's sentence is only the reason. */ how?: string } {
  if (p.kind === "dropped" || p.kind === "reach") return { title: "Your VPS stopped answering", line: "What's done stays done. Try again goes on from here." };
  if (p.kind === "key") return { title: "The server didn't let this key in", line: "What's done stays done. Try again goes on from here." };
  return { title: "Your VPS isn't ready yet", line: tr(p.message) || "What's done stays done. Try again goes on from here.", ...(p.command ? { how: "Paste this in your provider's web console, then try again." } : {}) };
}

/* ---------- Ready ---------- */

const GB = 1024 ** 3;
/** "Ubuntu 24.04, 2 cores, 4 GB". A server of 4 GB has a little less to give, so it is rounded to what it was sold as. */
export function serverLine(r: Pick<VpsReady, "system" | "cores" | "memory">): string {
  const cores = r.cores ? (r.cores === 1 ? "1 core" : `${r.cores} cores`) : "";
  const memory = r.memory ? (r.memory >= 0.9 * GB ? `${Math.max(1, Math.round(r.memory / GB))} GB` : `${Math.round(r.memory / 1024 ** 2)} MB`) : "";
  return [r.system, cores, memory].filter(Boolean).join(", ");
}
const sessionsWord = (n: number) => (n === 1 ? "1 session" : `${n} sessions`);
const botsWord = (n: number) => (n === 1 ? "1 bot" : `${n} bots`);
/** How much works there at once. Bots are named only to someone with bots. Nothing where the server can't tell. */
export function atOnce(r: Pick<VpsReady, "sessions" | "bots">, withBots: boolean): string {
  const s = r.sessions === undefined ? "" : sessionsWord(r.sessions);
  const b = withBots && r.bots !== undefined ? botsWord(r.bots) : "";
  return s && b ? `${s} and ${b}` : s || b;
}
/** Why there is no answer in a bubble, though the server is ready. */
export function noHello(h: Extract<VpsHello, { none: string }>): string {
  if (h.none === "no-model") return "It works, but no model can run there yet. Add an API key, or sign in to a tool on the server's page in Settings, and it has one.";
  const why = h.why && tr(h.why);
  return why ? `It works, but its model didn't answer this time: ${why}` : "It works, but its model didn't answer this time. Start a session there to try again.";
}
/** What goes to the server with the bots, said before the press that sends them: the keys they use stay there, so that is said too. */
export const botsGo = (customers: boolean) => (customers ? "With their chats, memory, routines and customers on Telegram, once you press Done. The keys they use are kept there too." : "With their chats, memory and routines, once you press Done. The keys they use are kept there too.");

const updatesWord = (n: number) => (n === 1 ? "1 update" : `${n} updates`);
/** The provider's web console asks for the password itself, whatever ssh takes: the way in that stays. Someone who came with the pasted line may have none, so none is spoken of. */
const consoleLine = (here: string, way: VpsWay) => (way === "key" ? `If ${here} is ever lost, you can still get in through your provider's web console.` : `If ${here} is ever lost, your provider's web console still lets you in with the server's password.`);
/** What was put in, and whether it restarted for them or still has to. */
function upsLine(s: VpsSafer): string {
  const n = s.updates ?? 0;
  if (!n) return "";
  if (s.restartOwed) return n === 1 ? "1 update is in, and starts working after the next restart." : `${n} updates are in. Some start working after the next restart.`;
  if (s.restarted) return n === 1 ? "1 update is in, and it restarted by itself." : `${n} updates are in, and it restarted by itself.`;
  return n === 1 ? "1 update is in." : `${n} updates are in.`;
}
/** Who gets in now that password sign-in is off: the server's own settings may still let some accounts use one, which is left to them. */
const whoLine = (s: VpsSafer) => (s.exceptions ? "Password sign-in is off, but the server's own settings may still let some accounts use one." : "Only your key signs in.");
const doneLine = (s: VpsSafer) => ((ups) => (ups ? `${whoLine(s)} ${ups}` : whoLine(s)))(upsLine(s));
/** How password sign-in stands after it failed, as far as it was seen, and why it failed. */
function failedLine(s: VpsSafer): string {
  const how = s.keysOnly
    ? s.exceptions
      ? "Password sign-in is off, but the server's own settings may still let some accounts use one. The rest didn't go through."
      : "Password sign-in is off, and only your key signs in. The rest didn't go through."
    : s.returning
      ? "Password sign-in comes back on by itself within minutes."
      : s.unsure
        ? "Whether password sign-in is on can't be seen now."
        : "Password sign-in stays on.";
  const why = tr(s.problem?.message ?? "");
  return why ? `${how} ${why}` : how;
}
/**
  Make it safer as it stands: its title, its line, a second line where there is more to know, and its one button. Nothing at all when
  there is nothing to do: passwords are off already and no update waits.
*/
export function saferWords(s: VpsSafer, here: string, way: VpsWay): { title: string; line: string; more?: string; button?: string; works?: true; good?: true; bad?: true } | undefined {
  const n = s.updates ?? 0;
  switch (s.at) {
    case "ask": {
      if (s.keysOnly && !n) return undefined;
      const line = s.keysOnly ? `Installs ${updatesWord(n)}. About 4 minutes.` : n ? `Turns off password sign-in and installs ${updatesWord(n)}. About 4 minutes.` : "Turns off password sign-in. About a minute.";
      return { title: "Make it safer", line, more: consoleLine(here, way), button: "Do it" };
    }
    case "keys":
      return { title: "Turning off password sign-in", line: "If your key stops working, this undoes itself.", works: true };
    case "updates":
      return { title: n ? `Installing ${updatesWord(n)}` : "Installing updates", line: "You can close this. It goes on.", works: true };
    case "restart":
      return { title: "Restarting the server", line: "It comes back by itself in a few minutes. You can close this.", works: true };
    case "done":
      return { title: "Safer now", line: doneLine(s), more: consoleLine(here, way), good: true };
    // Where a password may not work now, the way in that is left is said too.
    case "failed":
      return { title: s.keysOnly ? "Partly done" : "That didn't work", line: failedLine(s), ...(s.keysOnly || s.returning || s.unsure ? { more: consoleLine(here, way) } : {}), button: "Try again", bad: true };
  }
}
/** How it ended, in a toast, for someone who closed the pop-up while it went. `bad`: it can be tried again. */
export type SaferSaid = { title: string; line: string; bad?: true };
export function saferToast(s: VpsSafer, address: string): SaferSaid | undefined {
  if (s.at === "done") return { title: `${address} is safer now`, line: doneLine(s) };
  if (s.at === "failed") return { title: s.keysOnly ? `${address} is only partly safer` : `${address} isn't safer yet`, line: failedLine(s), bad: true };
  return undefined;
}
/** The same where the engine knows of no such run any more, for the ready screen: nothing is at work that nobody can read. */
export const lostSafer = (r: VpsRun): VpsRun => (r.ready && saferGoes(r.ready.safer) ? { ...r, ready: { ...r.ready, safer: { at: "failed", unsure: true, ...(r.ready.safer!.keysOnly ? { keysOnly: true } : {}), updates: r.ready.safer!.updates } } } : r);
/** And in a toast. */
export const lostToast = (address: string): SaferSaid => ({ title: `Can't tell how making ${address} safer ended`, line: "Liner Code lost sight of it. What was started there may still go on.", bad: true });
/** Whether it is at work, so its state is read again. */
export const saferGoes = (s: VpsSafer | undefined) => s?.at === "keys" || s?.at === "updates" || s?.at === "restart";
