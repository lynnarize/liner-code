/*
  Why a turn failed, as a short kind a bot or a person can act on (Thread.problem): read from the words the tool or its
  provider gave, and from a tool that exited, its exit code. Words are matched in order: a tool that died is the runner's
  problem whatever it printed last, then a limit (its words often name the key or ask to sign in), then the key, then the clock,
  then the line, then the model.
*/
import type { ProblemKind, TurnProblem } from "../../contracts/src/index.ts";
import { PROBLEM_WORDS } from "../../contracts/src/index.ts";

/** The longest message and stderr tail kept on a thread: enough to read, never a log. */
const MESSAGE_MAX = 1000;
const STDERR_MAX = 2000;

const KINDS: [ProblemKind, RegExp][] = [
  ["runner", /\b(exited|didn't start|did not start|isn't installed|not installed|ENOENT|spawn|crashed|server stopped|server exited|killed|SIGKILL|SIGSEGV|out of memory)\b/i],
  ["rate-limit", /\b(429|529|rate[- _]?limit\w*|too many requests|quota\w*|usage limit|(?<!(?:context|length|size|token|time|window) )limit exceeded|(?:spend(?:ing)?|monthly|weekly|daily|credit) limit|raise your limit|throttl\w*|overloaded|insufficient[_ ](?:quota|credits?|balance)|resource[_ ]exhausted)\b/i],
  // Only a sign-in or a key that was clearly refused: the card it puts up says to sign in (stop-card.ts). A bare 403 is mostly a
  // model or a country the account can't use, and a git server's or a connection's own sign-in is another one than the tool's.
  ["auth", /\b(?:401|unauthori[sz]ed|authentication[_ ](?:error|failed|required)|failed to authenticate|not authenticated|(?:invalid|incorrect|expired|missing|no)[_ ](?:x-)?api[_ -]key|api key (?:is |was |has been |has )?(?:not (?:valid|found|set)|invalid|incorrect|missing|required|expired|revoked|disabled)|(?:couldn't|could not|can't|failed to) (?:sign|log) ?in|not (?:signed|logged) in|(?:signed|logged) out|(?:sign|log) ?in (?:to [\w ]{1,40} )?again|please (?:sign|log) ?in|please run \/login|refused its key|has no key for|(?:access|auth|oauth|refresh|bearer|session)[_ ]?token (?:is |was |has )?(?:invalid|expired|revoked))\b/i],
  ["timeout", /\b(timed? ?out|timeout|ETIMEDOUT|deadline exceeded|took too long)\b/i],
  ["network", /\b(ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|EPIPE|EHOSTUNREACH|ENETUNREACH|socket hang up|fetch failed|stream disconnected|error sending request|network|connection (?:reset|refused|closed|error|lost)|other side closed|unable to connect|getaddrinfo|terminated|UND_ERR\w*)\b/i],
  ["model", /\b(model|context (?:length|window)|too long|maximum context|invalid request|bad request|400|403|404|forbidden|unsupported_country\w*|(?:does not|doesn't|do not|don't) have access|500|502|503|504|server error|server had an error|server encountered an error|internal error|bad gateway|service unavailable|refus\w*|content filter|not found)\b/i],
];

/** A line that tells of a sign-in that isn't the tool's own: a git server's, a connection's (MCP). */
const NOT_ITS_OWN = /\b(?:MCP|git|authentication failed for)\b/i;

/** What a provider's API answers with where a balance, a quota or a plan is why it refused. */
export const USAGE_STATUS = [401, 402, 403, 429];
/** Its words for that. */
const OUT_WORDS = String.raw`(?:insufficient[_ ](?:balance|credits?|funds|quota)|payment required|(?:you(?:'ve| have)? )?exceeded your current quota)\b`;
const OUT_SAID = new RegExp(String.raw`\b${OUT_WORDS}|\bCreditsError\b`, "i");
/** The same where no status came with them: as the message's own first words, or its error's type. Further in they may be a request of yours, quoted back by an API that couldn't read it. */
const OUT_ALONE = new RegExp(String.raw`^\s*(?:error:\s*)?${OUT_WORDS}|"(?:type|code)"\s*:\s*"(?:CreditsError|insufficient_quota)"`, "i");
/** The status in a tool's words for an API's refusal: Claude Code's "API Error: 402 …", Codex's "unexpected status 402 …". */
const STATUS_SAID = /\b(?:API Error:|unexpected status)\s*(\d{3})\b/i;
/**
  Whether an API's refusal says that a balance or a quota has run out, which no retry gets round: an API endpoint's way of being out
  of usage. `status`: what the API answered with, where the caller has it; else the one the words give. A 402 says it by itself.
*/
export function outOfCredit(message: string, status?: number): boolean {
  // An answer that began well and broke off with an error has a status that says nothing of it.
  const said = status !== undefined && status >= 400 ? status : Number(STATUS_SAID.exec(message)?.[1] ?? 0);
  if (!said) return OUT_ALONE.test(message);
  return said === 402 || (USAGE_STATUS.includes(said) && OUT_SAID.test(message));
}

/** What a 403 is about when it isn't the key: a model or a country the account can't use, or a request the service won't serve. */
const NOT_THE_KEY = /\b(?:models?|country|region|territory|location|moderat\w*|flagged|content|polic(?:y|ies)|terms)\b/i;
/** Words that can only be about a key that was refused or wasn't sent, for a failure that came without the status it was answered with. */
const KEY_SAID = /\b(?:(?:invalid|incorrect|expired|missing|no)[_ ](?:x-)?api[_ -]key|api key (?:you provided )?(?:is |was |has been |has )?(?:not (?:valid|found|set)|invalid|incorrect|missing|required|expired|revoked|disabled)|authentication[_ ](?:error|required)|unauthori[sz]ed)\b/i;
/** Whether an API endpoint's service refused the key it was called with, or was called with none. Not an empty balance answered the same way (outOfCredit). */
export function keyRefused(message: string, status?: number): boolean {
  const said = status !== undefined && status >= 400 ? status : Number(STATUS_SAID.exec(message)?.[1] ?? 0);
  if (outOfCredit(message, status)) return false;
  return said === 401 || (said === 403 && !NOT_THE_KEY.test(message)) || (!said && KEY_SAID.test(message));
}

/** The kind of failure these words say. */
export function kindOf(message: string, exitCode?: number | null): ProblemKind {
  if (exitCode !== undefined && exitCode !== null) return "runner";
  const own = message.split("\n").filter((line) => !NOT_ITS_OWN.test(line)).join("\n");
  for (const [kind, re] of KINDS) if (re.test(kind === "auth" ? own : message)) return kind;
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
