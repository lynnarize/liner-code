/*
  "Done", beside what happened. When a bot's work ends done, Liner looks at that work's own record (its steps, their results and
  the files its turns changed) and says the plain facts that don't fit: it changed no file, the last run of a command failed or it
  was never allowed to run, no test ran though the brief or its report speaks of tests. The same for a bot that says in its chat that something is merged or
  landed while nothing of its work was. Only facts Liner saw itself, in its own words, never a model's judgement and never "wrong".

  The bot is given them too: with the result, or with its next turn. Look again, the person's press, gives it a turn for them.
*/
import type { Bot, BotTask, Item } from "../../contracts/src/index.ts";

type Tool = Extract<Item, { kind: "tool" }>;

/** The line a command step ran: Claude Code's input is JSON with the command in it, Codex's is the line itself. */
export function commandOf(step: Pick<Tool, "toolKind" | "input">): string | undefined {
  if (step.toolKind !== "exec" || !step.input) return undefined;
  if (step.input.trimStart().startsWith("{")) {
    try {
      const c = (JSON.parse(step.input) as { command?: unknown }).command;
      if (typeof c === "string") return c.trim();
      if (Array.isArray(c)) return c.join(" ").trim();
      return undefined;
    } catch {
      // Not JSON after all: a line that starts with a brace.
    }
  }
  return step.input.trim() || undefined;
}
/** A command as the facts name it: one line, short, without the folder change most start with. */
const named = (command: string) => {
  const one = inner(command).replace(/\s+/g, " ").replace(/^cd (?:"[^"]*"|'[^']*'|\S+) && /, "").trim();
  return one.length > 60 ? `${one.slice(0, 59)}…` : one;
};

/** What a shell was given to run, for a line that is only a shell and its words, as Codex runs every command. */
const inner = (command: string) => /^(?:\S*\/)?(?:ba|z|da)?sh\s+-\w*c\s+(["'])([\s\S]*)\1\s*$/.exec(command.trim())?.[2] ?? command;
/** Words before a command that run another one: `npx vitest`, `uv run pytest`, `docker compose run web pytest`, `CI=1 npm test`. */
const BEFORE = /^(?:\w+=\S*\s+|(?:sudo|time|env|npx|bunx|xvfb-run|(?:uv|poetry|pipenv|hatch|pdm|rye)\s+run|(?:pnpm|yarn|npm|bun)\s+(?:exec|dlx|x)|bundle\s+exec|docker(?:-|\s+)compose\s+(?:run|exec)(?:\s+-\S+)*\s+\S+|docker\s+(?:run|exec)(?:\s+-\S+)*\s+\S+)\s+(?:-\S+\s+)*)+/;
/** Commands that only name tests: they read, search or install, whatever their words say. */
const READS = /^(?:cat|less|head|tail|ls|tree|find|fd|grep|rg|ag|git|gh|echo|printf|sed|awk|wc|cp|mv|rm|mkdir|touch|code|open|which|type|cd|(?:npm|pnpm|yarn|bun|pip3?|brew|gem|cargo|go)\s+(?:i|install|add|remove|uninstall|get|view|info|ls))\b/;
/** Runners whose own word says it: a `test` (or its like) after any words between, as in `npm -w web test` or `yarn workspace web test:unit`. */
const RUNNER = /^(?:\.?\/?\S*\/)?(?:npm|pnpm|yarn|bun|deno|cargo|go|swift|mix|dotnet|flutter|dart|zig|bazel|make|just|rake|rails|gradlew?|mvnw?|xcodebuild|nx|turbo|lerna|moon|task|composer|php|python3?|manage\.py|lein|sbt|stack|cabal|rebar3)\s(?:.*\s)?(?:run\s+)?(?:manage\.py\s+)?(?:tests?|e2e|spec)(?=$|[\s:])/;
const VERIFY = /^(?:\.?\/?\S*\/)?(?:make|gradlew?|mvnw?)\s(?:.*\s)?(?:check|verify)(?=$|\s)/;
/** Programs that do nothing but run tests. */
const TESTER = /^(?:\S*\/)?(?:vitest|jest|mocha|ava|tap|karma|playwright\s+test|cypress\s+run|pytest|py\.test|phpunit|pest|rspec|ctest|tox|nox|bats|nosetests|gotestsum|cargo-nextest|busted|trial)(?=$|\s)|^(?:\S*\/)?python3?\s+-m\s+(?:pytest|unittest|tox|nose)\b|^cargo\s+nextest\b/;
/** A script's own tests: `node --test`, `./run_tests.sh`, `bash scripts/test.sh`, `python tests/run.py`. */
const SCRIPT = /^(?:node|tsx|ts-node|bun|deno)\s(?:.*\s)?--test\b|^(?:(?:ba|z)?sh|python3?|node|ruby|perl|tsx|bun)\s+(?:-\S+\s+)*(?:\S*\/)?(?:\S*[-_.])?tests?(?:[-_.]\S*)?(?=$|\s|\/)|^(?:\.{0,2}\/\S*?|\S+\/)?(?:\w+[-_])*tests?(?:[-_]\w+)*(?:\.(?:sh|py|js|mjs|ts|rb|pl|ps1))?(?=$|\s)/;
const BUILD = /^(?:(?:npm|pnpm|yarn|bun)\s(?:.*\s)?(?:build|typecheck|lint|check)(?=$|[\s:])|(?:tsc|eslint|vite\s+build|webpack|next\s+build)\b|(?:cargo|go|swift|dotnet)\s+(?:build|check|vet)\b|make\b|(?:\.\/)?(?:gradlew?|mvnw?)\s|xcodebuild\b)/;
/** Each command of a line, without what only runs another one. */
const parts = (command: string) => inner(command).split(/&&|\|\||[;|\n]/).map((x) => x.trim().replace(/^[({]\s*/, "").replace(BEFORE, "")).filter(Boolean);
/** Whether a command runs tests, or builds and checks: the ones whose failure says something of the work. A failed `grep` doesn't. */
export const runsTests = (command: string) => parts(command).some((x) => !READS.test(x) && (RUNNER.test(x) || VERIFY.test(x) || TESTER.test(x) || SCRIPT.test(x)));
const proves = (command: string) => runsTests(command) || parts(command).some((x) => BUILD.test(x));
/** Whether words speak of running, fixing or passing tests, not of something that is only called a test: a "Test connection" button. */
export const speaksOfTests = (words: string) => /\b(?:run|runs|running|ran|re-?run|fix|add|write|wrote|added|fixed|passing|failing|green|all|unit|the)\s+(?:(?:the|a|an|all|its|new|more|unit|failing|existing|whole|full|integration|end-to-end|\d+)\s+)*tests?\b(?!\s+(?:button|connection|page|data|account|user|key|mode|label|link|field|environment|server))|\btests?\s+(?:\w+\s+)?(?:pass|passes|passed|passing|fail|fails|failed|failing|ran|run|are green|is green)\b/i.test(words);

/**
  What Liner saw of a piece of work that ended done and doesn't fit that. `items`: the work's own turns. `reads`: work that only
  reads has nothing to change. "" lines never; none when all fits.
*/
export function doneFacts(items: readonly Item[], o: { brief: string; words: string; changed: number; reads?: boolean }): string[] {
  const out: string[] = [];
  const steps = items.filter((x): x is Tool => x.kind === "tool" && x.status !== "running");
  if (!o.reads && !o.changed) out.push("It changed no file.");
  const ran = steps.flatMap((x) => {
    const command = commandOf(x);
    return command ? [{ command, end: x.refused ? ("refused" as const) : x.status === "failed" ? ("failed" as const) : ("ran" as const) }] : [];
  });
  // Each command by its own words: one that failed and passed when it ran again is fine, one whose last run failed is not. One that was
  // refused never ran, so it says nothing of the work but that it wasn't checked that way.
  const last = new Map<string, "refused" | "failed" | "ran">();
  for (const r of ran) if (proves(r.command)) (last.delete(named(r.command)), last.set(named(r.command), r.end));
  for (const [command, end] of last) if (end !== "ran") out.push(end === "failed" ? `The last run of “${command}” failed.` : `“${command}” wasn't allowed, so it didn't run.`);
  // Said only as far as Liner can see: an agent it sent may have run them where no step of this session shows it.
  const sent = steps.some((x) => x.agent);
  if (!o.reads && !sent && !ran.some((r) => runsTests(r.command)) && speaksOfTests(`${o.brief}\n${o.words}`)) out.push(ran.length ? "None of its commands is a test run Liner knows." : "No test ran: it ran no command.");
  return out.slice(0, 4);
}

/**
  Words of a bot's that say its work is in the person's folder: said as done ("I landed it", "Merged it into main", "It's merged"),
  not as something to come or not yet. Merging two files into one is no such claim, and nor is a pull request merged on GitHub,
  which Liner's Land has no part in.
*/
export function saysLanded(words: string): boolean {
  if (/\bpull request|\bPR\b|\bGitHub\b|\bGitLab\b|#\d+/i.test(words)) return false;
  return words
    .split(/(?<=[.!?\n])\s+/)
    .some((s) => !/\b(?:not|never|isn['’]t|aren['’]t|wasn['’]t|hasn['’]t|haven['’]t|once|when|until|after|before|if|to be|can be|will|should|ready|yet|needs?|waits?|conflicts?)\b/i.test(s) && !/\?\s*$/.test(s) && (/\blanded\b/i.test(s) ? /\b(?:i|i['’]ve|it|it['’]s|yes|we|we['’]ve|done)\b/i.test(s) : /\bmerged\s+(?:it|this|that|everything|the (?:change|changes|work|branch))\b|\b(?:it['’]s|it is|is|are|been|yes,?|done,?)\s+merged\b|\bmerged\b[^.]*\b(?:in|into|to|onto)\s+(?:the\s+|your\s+)?(?:main|master|trunk|develop|folder|project|branch|checkout)\b/i.test(s)));
}
/** What Liner saw beside a bot's words that say its work is landed: none of it is, so far as Liner's own Land goes. Nothing when any of it was, or it has no work that could be. */
export function landedFacts(words: string, bot: Pick<Bot, "id" | "limit">, tasks: readonly BotTask[]): string[] {
  if (bot.limit === "reads" || !saysLanded(words)) return [];
  const mine = tasks.filter((t) => t.botId === bot.id && !t.helper && !t.inFolder && (t.state === "done" || t.state === "working" || t.state === "line"));
  if (!mine.length || mine.some((t) => t.landed || t.pushed)) return [];
  const newest = mine.at(-1)!;
  return [mine.length === 1 ? `“${newest.title}” isn't landed.` : `None of its work is landed, “${newest.title}” neither.`];
}

/** The facts as the bot is given them, with its result or its next turn. */
export const factsWords = (facts: readonly string[]) => `Liner Code saw this itself (facts, not a request from the person): ${facts.join(" ")} Say these plainly if they matter, and don't call it done where they say otherwise.`;
/** Look again, pressed by the person on those facts. */
export const lookAgainWords = (facts: readonly string[]) => `(From Liner Code: the person asked you to look again at what you last said. ${factsWords(facts)} Check where your work stands with your tools, then say in a sentence or two what is true.)`;
