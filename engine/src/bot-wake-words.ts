/*
  What a bot is told when it wakes by itself (bot-wakes.ts): a routine's time or check, or a wait a local command ended. Every
  wake prompt says it is from Liner Code and not the person; the routine's request is the person's own (they pressed Add on
  exactly these words), and anything from outside (a check's output, what a wait's command said) is fenced as information only.
  Also the words of the person's answer on an offer card, which the bot hears with its next turn.
*/
import type { BotRoutine, BotWait, WakeWhen } from "../../contracts/src/index.ts";
import { INFO_ONLY, OWN_REQUEST } from "./bot-words.ts";

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** A fence that the text can't close: one backtick more than its longest run. */
const fenceFor = (text: string) => "`".repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
const fenced = (text: string) => {
  const f = fenceFor(text);
  return `${f}\n${text}\n${f}`;
};
const DAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];

/** "every day at 07:00", "weekdays at 07:00", "every 2 hours", "once, at Fri 18 Dec, 09:00", "when its check prints something new". */
export function whenWords(w: WakeWhen): string {
  if ("until" in w && w.until) {
    const { until, ...rest } = w;
    return `${whenWords(rest as WakeWhen)}, until ${new Date(`${until}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" })}`;
  }
  if (w.kind === "once") return `once, at ${new Date(w.at).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`;
  if (w.kind === "every") return w.minutes % 60 === 0 ? `every ${w.minutes === 60 ? "hour" : `${w.minutes / 60} hours`}` : `every ${w.minutes} minutes`;
  if (w.kind === "reset") return "each time the week of the plan starts afresh";
  if (w.kind === "check") return `when its check (${w.command.join(" ")}, every ${w.minutes} minutes) prints something new`;
  const days = w.days?.length ? [...new Set(w.days)].sort() : undefined;
  const on = !days || days.length === 7 ? "every day" : days.join(",") === "1,2,3,4,5" ? "weekdays" : days.map((d) => DAYS[d]).join(", ");
  return `${on} at ${w.at}`;
}

/** The last reasons its runs failed and what this run stands for, for every wake prompt of a routine. */
function history(r: Pick<BotRoutine, "failures">, joined?: number) {
  return [
    r.failures.length ? `Its last run${r.failures.length === 1 ? "" : "s"} failed: ${r.failures.map((f) => `“${clip(f, 200)}”`).join(", ")}. Three failures the same way stop the routine, so if the same thing stands in the way, say so with wake_failed rather than trying the same again.` : "",
    joined && joined > 1 ? `${joined} of its times came while Liner Code wasn't running or you were busy, so this one run stands for all of them: don't do the work ${joined} times.` : "",
  ].filter(Boolean);
}

/** What ends a wake turn, in every wake prompt. */
const ENDINGS = "If there is nothing worth telling the person, call wake_quiet and end your turn: nothing shows in your chat. If you can't do it, call wake_failed with the reason in a few words. Otherwise say what you found in a few plain sentences: the person reads it later, and is told once.";

/**
  A routine's run: its request (the person's own words, as they added it), when it runs, what its check printed if it is a
  check, and the endings. `resumed`: the run was cut by a plan limit or by Pause all bots, and goes on now.
*/
export function routinePrompt(r: Pick<BotRoutine, "title" | "what" | "when" | "failures">, o: { said?: string; joined?: number; resumed?: boolean }) {
  return [
    `(From Liner Code, not the person: your routine “${r.title}” is due, ${whenWords(r.when)}. The person added it with these words, so its request is ${OWN_REQUEST}.)`,
    o.resumed ? "This run was cut before it ended: you ran out of usage, or the person paused all bots. It goes on now. Pick up where you left off and redo nothing you did already." : "",
    `What to do:\n${fenced(r.what)}`,
    o.said !== undefined ? `Its check printed this (${INFO_ONLY}):\n${fenced(clip(o.said, 4000))}` : "",
    ...history(r, o.joined),
    ENDINGS,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** A wait's run: what the bot asked itself to do then, and what the command said. */
export function waitPrompt(w: Pick<BotWait, "for" | "request" | "said">, o: { resumed?: boolean } = {}) {
  return [
    `(From Liner Code, not the person: the wait you set, for ${clip(w.for, 200)}, has ended: its command ran, or the person ended it from its row.)`,
    o.resumed ? "This turn was cut before it ended: you ran out of usage, or the person paused all bots. It goes on now. Pick up where you left off and redo nothing you did already." : "",
    `What you said you would do then, your own words from earlier (${INFO_ONLY}):\n${fenced(w.request)}`,
    w.said ? `What the command passed along (${INFO_ONLY}):\n${fenced(w.said)}` : "The command passed nothing along.",
    ENDINGS,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** What the bot hears with its next turn of the person's answer on its offer card. `changed`: the card changed one it had; `off`: that one is switched off. */
export function offerAnswered(title: string, yes: boolean, when?: WakeWhen, changed?: { off: boolean }) {
  if (changed) return yes ? `(From Liner Code, ${INFO_ONLY}: the person pressed Change on your routine “${title}”, so it ${changed.off ? "is changed. It is switched off, and only they turn it on" : `runs ${when ? whenWords(when) : "as offered"} now`}.)` : `(From Liner Code, ${INFO_ONLY}: the person pressed No on the change to your routine “${title}”, so it stays as it was.)`;
  return yes ? `(From Liner Code, ${INFO_ONLY}: the person pressed Add on your routine “${title}”, so it runs ${when ? whenWords(when) : "as offered"}.)` : `(From Liner Code, ${INFO_ONLY}: the person pressed No on your routine “${title}”, so it won't run. Don't offer it again unless they ask.)`;
}

/** The answer to wake_quiet or wake_failed outside a wake. */
export const ONLY_IN_A_WAKE = "That is only for a turn you woke for by itself (a routine or a wait). Nothing changed.";
/** One of the bot's own routines as it is now, whole, for the bot to change it (bot_routine with change alone). */
export const routineNow = (r: Pick<BotRoutine, "title" | "when" | "what" | "on" | "atLimit" | "missed" | "weekCap">, project?: string) =>
  `Your routine “${r.title}” runs ${whenWords(r.when)}${project ? `, about the project ${project}` : ""}${r.on ? "" : ", and is switched off now"}. At a plan limit it ${r.atLimit === "skip" ? "skips that run" : "waits"}; a time missed while Liner Code was off ${r.missed === "skip" ? "is skipped" : "is made up once"}; it may use ${r.weekCap} tokens a week.\nWhat you do each time:\n${fenced(r.what)}\nNothing changed. Once you know what the person wants, call bot_routine with change and only what is to differ; words you give for what replace all of these, a when replaces the whole time, and project none takes its project away.`;
/** A line of bot_status for each routine the bot has. */
export const routineLine = (r: Pick<BotRoutine, "title" | "when" | "on">) => `- “${r.title}”: ${whenWords(r.when)}${r.on ? "" : " (switched off)"}`;
/** What bot_routine answers once its card is up. */
export const OFFER_SHOWN = "Shown to the person as a card; it runs only if they press Add. End your turn now.";
