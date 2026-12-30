/*
  docs/PRIVACY.md says what Liner Code sends out ("Your accounts and your data"), and docs/GUIDE.md how it looks for updates. What its git and gh reach is read out of the source here
  and held against a list, each with the words of those two that tell of it: a new one fails until it is written down there.
  Run with `node --test engine/test/sends-out.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";

const root = join(import.meta.dirname, "../..");
const said = ["docs/PRIVACY.md", "docs/GUIDE.md"].map((f) => readFileSync(join(root, f), "utf8")).join("\n").replace(/\s+/g, " ");

/** The commands that ask another computer something. */
const GIT = /^(?:clone|fetch|ls-remote|pull|push)$/;
const GH = /^(?:api|auth|comment|gist|issue|pr|release|repo|run|search|view|workflow)$/;
/** What may follow it: a list of the source that starts with one of those words and goes on with none of these is no command. */
const THEN = /^(?:checks|close|comment|create|diff|download|edit|list|merge|review|status|token|user|user\/repos|view)$/;
/** The words of a command written as a list in the source: options and what is worked out as it runs left out, and of a choice the last. */
const wordsOf = (list: string) => {
  const parts = list.split(/,(?=(?:[^"`]*["`][^"`]*["`])*[^"`]*$)/).map((x) => x.trim());
  return parts.filter((_, i) => !/^"-c"$/i.test(parts[i - 1] ?? "")).flatMap((x) => (x.startsWith("...") ? [] : [...x.matchAll(/(["`])((?:(?!\1).)*)\1/g)].slice(-1).map((m) => m[2]))).filter((x) => !x.startsWith("-"));
};
function calls(): string[] {
  const src = join(root, "engine/src");
  const out = new Set<string>();
  for (const f of readdirSync(src, { recursive: true, encoding: "utf8" })) {
    // The old Routines are switched off, and the Demo runs nothing.
    if (!f.endsWith(".ts") || f === "routines.ts" || /(?:^|[\\/])demo/.test(f)) continue;
    const text = readFileSync(join(src, f), "utf8");
    const gh = text.includes('"gh"');
    for (const line of text.split("\n")) {
      if (/^\s*(?:\/\/|\*)/.test(line)) continue;
      for (const [, list] of line.matchAll(/\[((?:[^[\]]|\[[^[\]]*\])*)\]/g)) {
        const [a, b = ""] = wordsOf(list);
        if (a === undefined) continue;
        const at = f.split(sep).join("/");
        if (GIT.test(a) && /\bgit\b|[Aa]rgs\b/.test(line)) out.add(`${at}: git ${a}`);
        else if (gh && GH.test(a) && (THEN.test(b.replace(/\?.*/, "")) || (/^(?:api|comment|view)$/.test(a) && /\brun\(/.test(line)))) out.add(`${at}: gh ${a}${THEN.test(b.replace(/\?.*/, "")) ? ` ${b.replace(/\?.*/, "")}` : ""}`);
      }
    }
  }
  return [...out].sort();
}

/** Every one there is, with what those pages say of it. */
const SAID: Record<string, string> = {
  "api.ts: gh api user": "`gh auth status`, `gh api user`, `gh api user/repos`",
  "api.ts: gh api user/repos": "The GitHub list in Add project, and the folder menu as you search in it or open its GitHub list, asks `gh` whether you're signed in, your name and the repositories you can reach",
  "api.ts: gh auth status": "The GitHub list in Add project",
  "api.ts: gh pr list": "It also lists a project's open pull requests through `gh` when you type `#` in the message box",
  "api.ts: git clone": "and `git clone` brings the one you pick",
  "api.ts: git fetch": "A session's pull request tab fetches the branch it would go into (`git fetch origin <branch>`) by itself, at most once a minute for a project",
  "api.ts: git pull": "runs `git fetch` and `git pull` against your remote when you press Fetch and pull",
  "api.ts: git push": "Push, and opening a pull request, send your branch with `git push`",
  "bot-move.ts: git clone": "the server clones the projects it works in from their remotes",
  "bots.ts: git push": "The server pushes only when you press Land there",
  "headless/repo.ts: git clone": "That computer clones the repository, or fetches it again, with the git sign-in it has there",
  "headless/repo.ts: git fetch": "or fetches it again",
  "land-here.ts: git fetch": "Land here then fetches that branch into your folder on this Mac",
  "security-bringin.ts: gh api": "`gh api repos/<repo>/dependabot/alerts`",
  "security-bringin.ts: gh auth status": "Bring in from GitHub reads the repository's open Dependabot and code-scanning alerts through your `gh` sign-in",
  "security-targets.ts: gh issue comment": "Its summary goes on the pull request or issue (`gh pr comment`, `gh issue comment`) only when you press Comment",
  "security-targets.ts: gh issue view": "or a GitHub issue (`gh issue view`; Linear's can't be scanned yet)",
  "security-targets.ts: gh pr diff": "`gh pr diff`",
  "security-targets.ts: gh pr view": "It reads a pull request through `gh` (`gh pr view`,",
  "security-targets.ts: git fetch": "`git fetch origin pull/<n>/head`",
  "sourcecontrol.ts: gh auth list": "asks each tool it finds (git, gh, glab, az, fj or tea, Cursor's `origin`) for its version and whether it's signed in",
  "sourcecontrol.ts: gh auth status": "asks each tool it finds (git, gh, glab, az, fj or tea, Cursor's `origin`) for its version and whether it's signed in",
  "sources.ts: git clone": "An add-on from a GitHub address is shallow-cloned from github.com",
  "surfaces.ts: gh auth status": "It reaches GitHub through your `gh` sign-in for pull requests: when you open one",
  "surfaces.ts: gh pr create": "It reaches GitHub through your `gh` sign-in for pull requests: when you open one",
  "surfaces.ts: gh pr list": "It also lists a project's open pull requests through `gh`",
  "surfaces.ts: gh pr merge": "Merge asks you first",
  "surfaces.ts: gh pr view": "It reaches GitHub through your `gh` sign-in for pull requests: when you open one",
  "surfaces.ts: git push": "Push, and opening a pull request, send your branch with `git push`",
  "trip-guest.ts: git fetch": "brings it up to date before a session goes there (`git fetch origin`)",
  "updates.ts: gh auth token": "it asks again once with the GitHub CLI's sign-in (`gh auth token`)",
  "watch.ts: gh api user": "asks `gh` once an hour who is signed in",
  "watch.ts: gh pr view": "once a minute in the background for a session's open pull request while its checks run",
  "watch.ts: git pull": "runs `git pull --ff-only` every 15 minutes in each project whose folder is on that branch with nothing changed in it",
  "worklists.ts: gh api user": "`gh api user` to tell which are yours",
  "worklists.ts: gh auth status": "Inbox reads each GitHub project's through `gh` in its folder",
  "worklists.ts: gh comment": "Comment posts your words with `gh pr comment` or `gh issue comment`",
  "worklists.ts: gh issue list": "`gh issue list`",
  "worklists.ts: gh issue view": "`gh issue view`",
  "worklists.ts: gh pr checks": "`gh pr checks`",
  "worklists.ts: gh pr list": "`gh pr list`",
  "worklists.ts: gh pr review": "Request changes and a review's Comment use `gh pr review`",
  "worklists.ts: gh pr view": "`gh pr view`",
  "worklists.ts: gh run view": "`gh run view --log-failed`",
  "worklists.ts: gh view": "`gh pr view --json comments`",
};

test("Every git and gh that reaches out is written down in the docs, with what starts it", () => {
  const found = calls();
  assert.deepEqual(found.filter((c) => !Object.hasOwn(SAID, c)), [], "written in docs/PRIVACY.md, and on the list here");
  assert.deepEqual(Object.keys(SAID).filter((c) => !found.includes(c)), [], "no call on the list that is gone");
  assert.deepEqual(Object.entries(SAID).filter(([, words]) => !said.includes(words)), []);
});
