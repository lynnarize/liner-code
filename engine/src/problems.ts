/*
  Why a turn failed, as a short kind a bot or a person can act on (Thread.problem): read from the words the tool or its
  provider gave, and from a tool that exited, its exit code. Words are matched in order: a tool that died is the runner's
  problem whatever it printed last, then the key, then a limit, then the clock, then the line, then the model.
*/
import type { ProblemKind, TurnProblem } from "../../contracts/src/index.ts";
import { PROBLEM_WORDS } from "../../contracts/src/index.ts";

/** The longest message and stderr tail kept on a thread: enough to read, never a log. */
const MESSAGE_MAX = 1000;
const STDERR_MAX = 2000;

const KINDS: [ProblemKind, RegExp][] = [
  ["runner", /\b(exited|didn't start|did not start|isn't installed|not installed|ENOENT|spawn|crashed|server stopped|server exited|killed|SIGKILL|SIGSEGV|out of memory)\b/i],
  ["auth", /\b(401|403|unauthori[sz]ed|forbidden|invalid[_ ]api[_ ]key|incorrect api key|api key|authenticat\w*|credentials?|not signed in|sign in again|token (?:is )?(?:invalid|expired))\b/i],
  ["rate-limit", /\b(429|529|rate[- _]?limit\w*|too many requests|quota|usage limit|throttl\w*|overloaded|insufficient[_ ]quota|resource[_ ]exhausted)\b/i],
  ["timeout", /\b(timed? ?out|timeout|ETIMEDOUT|deadline exceeded|took too long)\b/i],
  ["network", /\b(ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|EPIPE|EHOSTUNREACH|ENETUNREACH|socket hang up|fetch failed|network|connection (?:reset|refused|closed|error|lost)|other side closed|unable to connect|getaddrinfo|terminated|UND_ERR\w*)\b/i],
  ["model", /\b(model|context (?:length|window)|too long|maximum context|invalid request|bad request|400|404|500|502|503|504|server error|server had an error|server encountered an error|internal error|bad gateway|service unavailable|refus\w*|content filter|not found)\b/i],
];

/** The kind of failure these words say. */
export function kindOf(message: string, exitCode?: number | null): ProblemKind {
  if (exitCode !== undefined && exitCode !== null) return "runner";
  for (const [kind, re] of KINDS) if (re.test(message)) return kind;
  return "unknown";
}

/** A problem as a thread keeps it, cut to size. Keys are taken out where it's kept (the headless redactor), not here. */
export function problemOf(message: string, o: { exitCode?: number | null; stderr?: string; kind?: ProblemKind; at?: number } = {}): TurnProblem {
  const words = message.trim() || "The tool gave no reason.";
  const tail = o.stderr?.trim().split("\n").slice(-12).join("\n").slice(-STDERR_MAX);
  return {
    kind: o.kind ?? kindOf(`${words}\n${tail ?? ""}`, o.exitCode),
    message: words.length > MESSAGE_MAX ? `${words.slice(0, MESSAGE_MAX)}…` : words,
    ...(typeof o.exitCode === "number" ? { exitCode: o.exitCode } : {}),
    ...(tail ? { stderr: tail } : {}),
    at: o.at ?? Date.now(),
  };
}

/**
  What a kind is, in a few words, for a line on the timeline: the app's own words (contracts PROBLEM_WORDS, which a session's
  row and Settings › Archive say too), and "unknown" where nothing is known.
*/
export const KIND_WORDS = { ...PROBLEM_WORDS, unknown: "unknown" } as Record<ProblemKind, string>;
