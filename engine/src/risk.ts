/*
  How risky a tool call is, for the approval card: high risk is shown whole, offers no "don't ask
  again" and is never Auto's or the Reviewer's to answer, and in Full access the guard still asks about anything that can't be undone. Each table
  carries why it matched, so what the card says came from the check that decided (approval `why`).
*/
import { READS } from "./reads.ts";
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { posix, win32 } from "node:path";
import { ACCESS_NAMES, type ApprovalWhy, type PermissionRule, type Risk } from "../../contracts/src/index.ts";

/**
  Any start of a long flag's name as a pattern, `--h` up to `--hard`: git's parse-options takes each start only that flag
  begins with (`git reset --h` is --hard, `git clean --f` is --force, `git restore --sta --work` throws the worktree away).
*/
const startOf = (name: string) => `--${name[0]}` + [...name.slice(1)].reduceRight((rest, ch) => `(?:${ch}${rest})?`, "");

/** Gone for good: the text completes "Can't be undone: …". */
const HIGH: [RegExp, string][] = [
  // rm recursive and forced, however its flags are written: -rf, -r -f, -Rfv, --recursive --force,
  // and the --rec --f that GNU rm takes for them.
  [/\brm\b(?=[^;&|\n]*\s(?:-[a-zA-Z]*[rR][a-zA-Z]*|--r[a-z]*)\b)(?=[^;&|\n]*\s(?:-[a-zA-Z]*f[a-zA-Z]*|--f[a-z]*)\b)/, "deletes files for good"],
  [/\brm\s+-[a-z]*r\b.*\s(\/|~|\$HOME|\.\.?)(\s|$)/i, "deletes a whole folder for good"],
  // A refspec with a + in front (`git push origin +main`) forces that one.
  [/\bgit\s+push\b.*(--force|-f\b|--force-with-lease|\s\+[^\s;&|])/i, "writes over what the remote had"],
  [new RegExp(String.raw`\bgit\s+reset\b[^;&|\n]*\s${startOf("hard")}\b`, "i"), "throws away changes that aren't committed"],
  [new RegExp(String.raw`\bgit\s+clean\b[^;&|\n]*\s(?:-[a-zA-Z]*f[a-zA-Z]*|${startOf("force")})\b`, "i"), "deletes the files git doesn't track"],
  // What throws away work git can't give back: changes not committed, stashes, unmerged branches.
  // [^;&|\n]* keeps a rule to the one command, so a later one in a chain isn't read as its flag.
  [/\bgit\s+branch\b[^;&|\n]*\s-[a-zA-Z]*D/, "deletes a branch that may not be merged"],
  [new RegExp(String.raw`\bgit\s+branch\b(?=[^;&|\n]*\s(?:-[a-zA-Z]*d|${startOf("delete")})\b)(?=[^;&|\n]*\s(?:-[a-zA-Z]*f|${startOf("force")})\b)`), "deletes a branch that may not be merged"],
  [/\bgit\s+checkout\b[^;&|\n]*\s--(?:\s|$)/, "throws away changes that aren't committed"],
  [/\bgit\s+checkout\b[^;&|\n]*\s\.(?:\/[^\s;&|]*)?(?=[\s;&|]|$)/, "throws away changes that aren't committed"],
  [new RegExp(String.raw`\bgit\s+checkout\b[^;&|\n]*\s(?:-f|${startOf("force")})\b`), "throws away changes that aren't committed"],
  // git restore puts back the working tree unless it's told only --staged (the index).
  [/\bgit\s+restore\b(?![^;&|\n]*\s(?:--staged|-S)\b)/, "throws away changes that aren't committed"],
  [new RegExp(String.raw`\bgit\s+restore\b(?=[^;&|\n]*\s(?:${startOf("worktree")}|-W)\b)`), "throws away changes that aren't committed"],
  [/\bgit\s+stash\s+(?:clear|drop)\b/, "throws away stashed changes"],
  [new RegExp(String.raw`\bgit\s+switch\b[^;&|\n]*\s(?:${startOf("discard-changes")}|-[qdtm]*f|${startOf("force")})\b`), "throws away changes that aren't committed"],
  [new RegExp(String.raw`\bgit\s+worktree\s+remove\b[^;&|\n]*\s(?:${startOf("force")}|-f)\b`), "removes a worktree with its changes"],
  [/\bfind\b[^;&|\n]*\s['"]?-delete\b/, "deletes files for good"],
  [/\bfind\b[^;&|\n]*\s['"]?-exec(?:dir)?['"]?\s+['"]?rm\b/, "deletes files for good"],
  [/\bsudo\b/, "runs as the administrator"],
  [/\bmkfs\b|\bdd\s+if=/, "writes over a disk"],
  [new RegExp(String.raw`\bchmod\s+(?:-R|${startOf("recursive")})\s+777\b`), "opens every file in a folder to anyone"],
  [/(curl|wget)[^|]*\|\s*(sh|bash|zsh)\b/, "runs a script straight from the web"],
  [/\bdrop\s+(table|database)\b/i, "deletes a database table"],
  [/\btruncate\s+table\b/i, "empties a database table"],
  // Flags can stand in front of publish, and a flag's value with them (npm --prefix app publish), and cargo's +toolchain.
  [/\b(?:npm|pnpm|yarn|bun|cargo)(?:\s+-[^\s;&|]*(?:\s+[^-\s;&|][^\s;&|]*)?|\s+\+[^\s;&|]+)*\s+publish\b|\bgem\s+push\b|\btwine\s+upload\b|\bgh\s+release\s+create\b/, "publishes a release for everyone"],
  [/\bkubectl\s+delete\b|\bterraform\s+(apply|destroy)\b/, "changes live infrastructure"],
  [/>\s*\/dev\/(sd|disk)/, "writes over a disk"],
];
// On Windows, agents' commands are PowerShell's or cmd.exe's as often as bash's: their ways to delete
// a tree or a disk, to run a script straight from the web, and to run as administrator.
if (process.platform === "win32")
  HIGH.push(
    [/\b(?:Remove-Item|ri|rm|rmdir|rd|del|erase)\b(?=[^;&|\n]*\s-r(?:ecurse)?\b)(?=[^;&|\n]*\s-fo(?:rce)?\b)/i, "deletes files for good"],
    [/\b(?:rd|rmdir)\b[^;&|\n]*\s\/s\b/i, "deletes a whole folder for good"],
    [/\b(?:del|erase)\b[^;&|\n]*\s\/s\b/i, "deletes files for good"],
    [/\bformat\s+[a-z]:/i, "writes over a disk"],
    [/\b(?:Format-Volume|Clear-Disk|Remove-Partition)\b/i, "writes over a disk"],
    [/\b(?:iwr|irm|curl|wget|Invoke-WebRequest|Invoke-RestMethod)\b[^|]*\|\s*(?:iex|Invoke-Expression)\b/i, "runs a script straight from the web"],
    [/-Verb\s+RunAs\b/i, "runs as the administrator"],
  );
/** Medium: each with what it does, completing "… asks because ". */
const MEDIUM: [RegExp, ApprovalWhy][] = [
  [/\bgit\s+push\b/, { kind: "network", text: "it pushes to a remote" }],
  [/\bgit\s+(commit|merge|rebase|tag)\b/, { kind: "changes", text: "it changes the git history" }],
  [new RegExp(String.raw`\bgit\s+branch\b[^;&|\n]*\s(?:-d|${startOf("delete")})\b`), { kind: "changes", text: "it deletes a branch" }],
  [/\b(npm|pnpm|yarn|bun)\s+(i|install|add|remove)\b/, { kind: "changes", text: "it installs a package" }],
  [/\bpip\s+install\b/, { kind: "changes", text: "it installs a package" }],
  [/\bbrew\s+install\b/, { kind: "changes", text: "it installs a package" }],
  [/\bmv\b|\bcp\s+-r\b/, { kind: "changes", text: "it moves or copies files" }],
  [/\bgh\s+pr\s+(create|merge)\b/, { kind: "network", text: "it opens or merges a pull request" }],
  [/\bdocker\s+(rm|rmi|system\s+prune)\b/, { kind: "changes", text: "it removes Docker containers or images" }],
  [/\bcurl\b.*-X\s*(POST|PUT|DELETE|PATCH)/i, { kind: "network", text: "it sends a request that changes something on a server" }],
];

/** What's quoted in a word, single quotes then double, each one's text caught: a `\"` in double quotes stays in them, as reads.ts pairs them. */
export const QUOTES = String.raw`'([^']*)'|"((?:[^"\\]|\\[\s\S])*)"`;
/** One word as the shell reads it, so a quoted space stays inside it. */
const WORD = String.raw`(?:${QUOTES}|[^\s"';&|])+`;
/** A command's words as the shell reads them, quotes still on. */
export const shellWords = (command: string) => command.match(new RegExp(WORD, "g")) ?? [];
/**
  The options git takes before its command, which say nothing about what the command does: the ones
  whose value is the next word by name, then any other `--option` or `--option=value`, which git either
  takes or refuses. Not `-c alias.x=…`: that's the command itself, so it stays to be read.
*/
const GIT_OPTION = String.raw`-C\s+${WORD}|-c\s+(?!['"]?[aA][lL][iI][aA][sS]\.)${WORD}|--(?:git-dir|work-tree|namespace|config-env|attr-source)\s+${WORD}|--[a-z][a-z-]*(?:=${WORD})?|-[pP]`;
const GIT_OPTIONS = new RegExp(String.raw`\bgit(?:\s+(?:${GIT_OPTION}))+(?=\s)`, "g");

/** A command with those options taken out, so `git -C app reset --hard` reads as what it is. */
export const plainGit = (command: string) => command.replace(GIT_OPTIONS, "git");

/** The endings Windows finds a program by when it's named without one. */
const ENDING = String.raw`\.(?:exe|cmd|bat|com)`;
const ENDS_LIKE_A_PROGRAM = new RegExp(`${ENDING}$`);
const WINDOWS_PROGRAMS = new RegExp(String.raw`"(?:[^"\n]*[\\/])?([^"\n\\/]+)${ENDING}"|'(?:[^'\n]*[\\/])?([^'\n\\/]+)${ENDING}'|(?<![^\s;&|])(?:[^\s"';&|]*[\\/])?([^\s"';&|\\/]+)${ENDING}(?=$|[\s;&|])`, "gi");

/** A command with each Windows program as its bare name, so `C:\Git\git.exe push --force` reads as what it is. Only for reading its risk: see ruleFor. */
const bareNames = (command: string) => command.replace(WINDOWS_PROGRAMS, (_, a?: string, b?: string, c?: string) => (a ?? b ?? c ?? "").toLowerCase());

export function commandRisk(command: string): Risk {
  return riskOf(command).risk;
}

/** A command with a line that goes on after its `\` as one line, and a plain word's quotes off, as the shell reads both: `git 'push' \`, then `--force`. */
const laidOut = (command: string) => command.replace(/\\\r?\n/g, " ").replace(/(?<![\w"'\\])(["'])([\w@%+=:,./-]+)\1(?![\w"'])/g, "$2");

/** The rating and why, from the entry that matched: for high, what can't be undone. */
export function riskOf(command: string): { risk: Risk; why?: ApprovalWhy } {
  // As written too: what the plain text no longer shows (a quoted `rm -rf` in an option) still counts.
  const texts = [...new Set([command, bareNames(command), laidOut(command)].flatMap((c) => [c, plainGit(c)]))];
  const high = HIGH.find(([r]) => texts.some((c) => r.test(c)));
  if (high) return { risk: "high", why: { kind: "undo", text: high[1] } };
  const medium = MEDIUM.find(([r]) => texts.some((c) => r.test(c)));
  if (medium) return { risk: "medium", why: medium[1] };
  return { risk: "low" };
}

/** What the line of a heredoc may hold for writesDown: names and where the text goes, and nothing that hands it on (a pipe, a quote, a variable, a comment). */
const PLAIN_LINE = String.raw`[\w./~@+, \t>-]*`;
const WRITTEN = new RegExp(String.raw`^((?:[\w./~@+,\s;&>-]*[\n;&])?[ \t]*(?:cat|tee)\b${PLAIN_LINE})<<[ \t]*(['"]?)([\w.-]+)\2(?=[\s>])(${PLAIN_LINE})\n(?:([\s\S]*?)\n)??\3(?=\n|$)`);
/** A command without the texts its heredocs hand to `cat` or `tee`, but for one the shell itself runs something in. */
function withoutTexts(command: string) {
  let left = command;
  for (let m; (m = WRITTEN.exec(left)) && (m[2] || !/`|\$\(/.test(m[5] ?? "")); ) left = m[1] + m[4] + left.slice(m[0].length);
  return left;
}
/**
  Whether a command only writes text into files, by heredocs to `cat` or `tee` (`cat > install.md <<'EOF'`), and looks at what is there: words
  about `sudo` in a file are no `sudo`. Not one that does more, which may run what it wrote (`sh install.sh`), nor a text the shell itself
  runs something in: a `$(…)` where the end word stands without quotes.
*/
export function writesDown(command: string) {
  const left = withoutTexts(command);
  return left !== command && commandRisk(left) !== "high" && left.split(/[\n;&]+/).every((x) => /^\s*(?:(?:cat|tee|mkdir|touch|cd|ls|wc|head|tail|pwd|echo)\b[^`$(){}|<\\]*)?$/.test(x));
}

/**
  A command an agent sends as argv, as one shell line: each argument that holds a space, a quote or a pattern goes in single
  quotes, so it stays the one word the agent runs (`Application Support/…/Cookies`), and `['bash', '-lc', 'npm test']` still
  reads as a login shell's script (unwrapped).
*/
export const argvLine = (argv: unknown[]) => argv.map((a) => (/^[\w./:=@%+,-]+$/.test(String(a)) ? String(a) : `'${String(a).replace(/'/g, "'\\''")}'`)).join(" ");

/**
  The script a login shell is handed, the way Codex runs commands. Only when the outer shell hands it
  over as written: one quoted string with no quote of its kind inside it, and in double quotes no
  backslash, $ or backtick it would expand first.
*/
export const unwrapped = (command: string) => command.trim().replace(/^(?:\/bin\/)?(?:ba|z)?sh\s+-l?c\s+(?:'([^']*)'|"([^"\\$`]*)"|([^'"\\]*))$/, (_, a?: string, b?: string, d?: string) => a ?? b ?? d ?? "").trim();

/** `git branch` flags that only list, and the ones of them that take a value (a commit, a key, a format). */
const LISTS = /^--(?:all|remotes|verbose|list|show-current|ignore-case|no-color|no-column|no-abbrev|omit-empty|(?:color|column|abbrev|contains|no-contains|merged|no-merged|points-at|sort|format)(?:=.*)?)$/;
const TAKES = /^--(?:contains|no-contains|merged|no-merged|points-at|sort|format)$/;

/**
  `git branch` that only lists: listing flags alone, or --list with patterns. A name alone makes a
  branch, and -d, -D, -m, -M, -c, -C, -f, -u and the like change them. A name beside -l alone makes one too on a git from before 2.19.
*/
export function branchLists(args: string[]) {
  let list = false;
  let names = 0;
  for (let i = 0; i < args.length; i++) {
    const w = args[i];
    if (/^-[arvil]+$/.test(w)) continue;
    else if (LISTS.test(w)) {
      list ||= w === "--list";
      if (TAKES.test(w) && args[i + 1] && !args[i + 1].startsWith("-")) i++;
    } else if (w.startsWith("-")) return false;
    else names++;
  }
  return !names || list;
}

/** A name ending in .env or starting with it (.env, .env.local, prod.env), wherever it stands in a command. */
const ENV_NAME = /(?:^|[^\w.-])([\w.-]*\.env(?:\.[\w.-]+)?)(?![\w.-])/gi;

/**
  Whether a command names a .env file, which often holds keys: what the command prints goes to the model, and so to
  whoever runs the model. Auto and Reviewer decides let no such command through as a plain read, whatever it does with
  the file. Not an example (.env.example), which is made to be read, a folder (.env.d/x), nor code's own
  `process.env.X` and `import.meta.env`, which a search of the project is full of. The same files as acp.ts's secretFile.
  Named any way the shell or a program could make the name: with quotes in it, as a pattern or a variable that could
  stand for one (patternNamesSecret), .envrc, a search for what reads like a key, or a variable named like one.
  The answer for the command read last is kept: one ask has it read by the runtime, by Auto's rule and by the card's reasons, and
  a long file written with a heredoc took longer over that than over all the other checks of its text.
*/
export function namesSecret(command: string) {
  if (command !== readLast.command) readLast = { command, names: readsSecret(command) };
  return readLast.names;
}
let readLast = { command: "", names: false };
function readsSecret(command: string) {
  // The name as written, and as the shell hands it over with its quotes out (`.e""nv` is `.env`).
  for (const text of [command, ...shellWords(command).map(unquoted)]) {
    for (const m of text.matchAll(ENV_NAME)) {
      const name = m[1];
      const next = text[m.index + m[0].length] ?? "";
      if (next === "/" || next === "\\") continue;
      if (/\.example$/i.test(name) || /(?:^|\.)(?:process|meta)\.env(?:\.|$)/.test(name)) continue;
      return true;
    }
  }
  // direnv's .envrc holds keys as often as .env does.
  if (/(?:^|[^\w.-])[\w.-]*\.envrc(?![\w.-])/i.test(command)) return true;
  // A search for what reads like a key (`grep -r API_KEY .`): what it prints is the key's line.
  if (GREPS.test(command) && secretish(command)) return true;
  // A variable named like a key (`echo $OPENAI_API_KEY`) prints the key.
  for (const m of command.matchAll(/\$\{?([A-Za-z_][A-Za-z0-9_]*)/g)) if (secretish(m[1])) return true;
  return patternNamesSecret(command);
}

/** A name that reads like a key, a token or a password, as a search pattern or a variable has it (API_KEY, apiKey, GH_TOKEN, accessToken), not tokenize or monkey. */
const secretish = (s: string) => /(?:^|[^a-z])keys?(?:[^a-z]|$)|apikey|token(?![a-z])|secret|passw|credential/i.test(s) || /[a-z]Keys?(?![a-z])/.test(s);
/** Variables the shell sets to what's no .env file: a folder, a name, and the numbers it keeps (`npm test; echo $?`: how a command ended). */
const PLAIN_VARS = /\$\{?(?:HOME|PWD|OLDPWD|USER|LOGNAME|TMPDIR|SHELL)\b\}?|\$(?:[?#!$]|\{[?#!$]\})/g;
/** What a pattern ends with, written out, that no .env file ends with: code, documents, pictures. */
const CODE_END = /\.(?:[cm]?[jt]sx?|d\.ts|md|mdx|txt|py|go|rs|rb|java|kt|swift|c|h|cc|cpp|hpp|cs|php|css|scss|less|html|vue|svelte|astro|sh|sql|svg|png|jpe?g|gif|webp|ico|lua|ex|exs|dart|zig|log|csv|example|sample|template)$/i;
/** A program that searches files' text, as a word of a command. */
const GREPS = /(?:^|[\s;&|(`"'])(?:[ef]?grep|rg|ag|ack|findstr|select-string|sls)(?=[\s;&|)`"']|$)/i;

/**
  Whether a word the shell or the program fills in (a pattern `*`, `?`, `[…]`, a `{a,b}`, a variable or a substitution)
  could stand for a .env name: `cat .e*v`, `cat .en[v]`, `tail .e?v.local`, `cat .e${X}nv`. Read off the word's last
  part, with each such piece standing for any text. A search's own pattern, quoted whole so the shell leaves it alone
  (`grep -rn "foo.*bar" src`), is a pattern for the text, not a name, and isn't read; one written bare is, since the
  shell expands it to file names first.
*/
function patternNamesSecret(command: string) {
  // Command by command (a quoted separator splits too early, which only ever reads more words as names).
  for (const part of command.split(/[;&|\r\n]/)) {
    // A $ in double quotes that stands for itself is no variable (`grep "TODO$"`, a search's end of line).
    const words = shellWords(part).map((w) => w.replace(/"([^"]*)"/g, (_, inner: string) => `"${literalDollars(inner)}"`));
    // Searches and git match their own arguments against file names (`rg -g '.e*'`, `grep --include`, a pathspec), so in
    // them a quoted pattern counts too. Elsewhere only what the shell fills in: what isn't quoted, and what's in double
    // quotes when a `$` or a backtick is in them; text quoted plainly is dropped, which only lets the rest match more.
    const globs = words.some((w) => /^(?:[ef]?grep|rg|ag|ack|git|fd)$/i.test(unquoted(w)));
    let pattern = false;
    for (let i = 0; i < words.length; i++) {
      const raw = words[i];
      const w = globs ? unquoted(raw) : raw.replace(/'[^']*'/g, "").replace(/"([^"]*)"/g, (_, inner: string) => (/[$`]/.test(inner) ? inner : ""));
      if (/^(?:[ef]?grep|rg|ag|ack)$/i.test(w)) {
        pattern = true;
        continue;
      }
      // The search's pattern: its first word that isn't a flag, quoted whole, right after the program or flags that take
      // no value (so `rg -g '.e*'`, a flag's value, is still read as a name). -e and -f give the pattern another way.
      if (pattern && w.startsWith("-")) {
        if (!/^-[rRnliwvcosFEHhIsUP]+$|^--(?:line-number|ignore-case|recursive|count|fixed-strings|extended-regexp|word-regexp|no-heading|with-filename|smart-case)$/.test(w)) pattern = false;
        continue;
      }
      if (pattern) {
        pattern = false;
        if (/^'[^']*'$|^"[^"$`]*"$/.test(raw)) continue;
      }
      const filled = w.replace(PLAIN_VARS, "x");
      if (!/[*?[{$`]/.test(filled)) continue;
      const last = filled.split(/[\\/]/).pop() ?? "";
      // `*.ts`, `src/*.md`: what's written after the last pattern piece says it's code, not a key's file.
      if (CODE_END.test(/[^*?\]}$`]*$/.exec(last)?.[0] ?? "")) continue;
      if (globCouldBeEnv(last)) return true;
    }
  }
  return false;
}

/**
  Double-quoted text with each $ that stands for itself taken out: one at the end, or before a space, a |, a ), a /, a ., a
  backslash or a quote (`"TODO$"`, `"a$\|b$"`, a search's end of line), which the shell leaves as it is. Only those: zsh, a
  Mac's own shell, fills in `$=name`, `$~name`, `$^name` and `$+name` in double quotes too, so a $ before anything else is
  kept, for leaves to ask.
*/
export const literalDollars = (text: string) => text.replace(/\$(?=$|[\s|)/.\\'"])/g, "");

/**
  Whether a pattern could match a .env name: anything with `.env` at its end or followed by a dot, or `.envrc`. Read as
  one machine over both, the pattern's pieces against the name's, with letters standing for themselves (any case: a
  Mac's disk doesn't tell them apart) and `*`, `?`, a set, a `{…}` or a `$…` for what they can be.
*/
function globCouldBeEnv(pattern: string) {
  // Each piece: "*" any text, "?" one character, or the characters it may be ("x" standing for any other character).
  type Piece = { star: true } | { star: false; can: Set<string> };
  const REPS = [".", "e", "n", "v", "r", "c", "x"];
  const rep = (ch: string) => (REPS.includes(ch) ? ch : "x");
  const pieces: Piece[] = [];
  const p = pattern.toLowerCase();
  for (let i = 0; i < p.length; i++) {
    const ch = p[i];
    if (ch === "*" || ch === "{" || ch === "$" || ch === "`") {
      pieces.push({ star: true });
      // A `{…}`, `${…}` or `$(…)` stands for any text up to where it closes; a `$name` up to the name's end.
      const close = ch === "{" ? p.indexOf("}", i) : p[i + 1] === "{" ? p.indexOf("}", i) : p[i + 1] === "(" ? p.indexOf(")", i) : ch === "`" ? p.indexOf("`", i + 1) : -1;
      if (close > i) i = close;
      else if (ch === "$") while (/[a-z0-9_]/.test(p[i + 1] ?? "")) i++;
    } else if (ch === "?") pieces.push({ star: false, can: new Set(REPS) });
    else if (ch === "[" && p.indexOf("]", i + (/[!^]/.test(p[i + 1] ?? "") ? 3 : 2)) > i) {
      // A ] first in the set, or right after its ! or ^, is in it (`[!]a]`), as the shell reads it.
      const end = p.indexOf("]", i + (/[!^]/.test(p[i + 1] ?? "") ? 3 : 2));
      let body = p.slice(i + 1, end);
      // A POSIX class (`[[:alpha:]]`, `[[.x.]]`, `[[=e=]]`) isn't read here, and the shell makes it what it may: any name, then.
      if (/\[[:.=]/.test(body)) return true;
      const not = /^[!^]/.test(body);
      if (not) body = body.slice(1);
      const has = new Set<string>();
      for (let k = 0; k < body.length; k++) {
        if (body[k + 1] === "-" && body[k + 2]) {
          for (let c = body.charCodeAt(k); c <= body.charCodeAt(k + 2); c++) has.add(rep(String.fromCharCode(c)));
          k += 2;
        } else has.add(rep(body[k]));
      }
      // Negated, a set may be any character it doesn't name, and always some other one.
      pieces.push({ star: false, can: new Set(not ? REPS.filter((r) => r === "x" || !has.has(r)) : [...has]) });
      i = end;
    } else pieces.push({ star: false, can: new Set([rep(ch)]) });
  }
  // The name's machine: 0 anything so far, 1 ".", 2 ".e", 3 ".en", 4 ".env" (a match), 5 ".env." and then anything (a match), 6 ".envr", 7 ".envrc" (a match).
  const step = (s: number, c: string): number[] => {
    if (s === 0) return c === "." ? [0, 1] : [0];
    if (s === 5) return [5];
    const next: Record<number, [string, number][]> = { 1: [["e", 2]], 2: [["n", 3]], 3: [["v", 4]], 4: [[".", 5], ["r", 6]], 6: [["c", 7]] };
    return (next[s] ?? []).filter(([ch]) => ch === c).map(([, to]) => to);
  };
  const seen = new Set<string>();
  const todo: [number, number][] = [[0, 0]];
  while (todo.length) {
    const [i, s] = todo.pop()!;
    const key = `${i}:${s}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (i === pieces.length) {
      if (s === 4 || s === 5 || s === 7) return true;
      continue;
    }
    const piece = pieces[i];
    if (piece.star) {
      todo.push([i + 1, s]);
      for (const c of REPS) for (const t of step(s, c)) todo.push([i, t]);
    } else for (const c of piece.can) for (const t of step(s, c)) todo.push([i + 1, t]);
  }
  return false;
}

/** Rated low, yet a rating says too little about them for Auto to run them unasked. */
const ASKS: [RegExp, ApprovalWhy][] = [
  // Deleting, however small, and stopping programs that may not be its own.
  [/\b(?:rm|rmdir|unlink|shred|trash)\b/, { kind: "changes", text: "it deletes files" }],
  [/\b(?:kill|pkill|killall)\b/, { kind: "changes", text: "it stops programs that may not be its own" }],
  // A script that isn't a file of the project: piped into a shell or an interpreter, decoded, or put together as text.
  [/\|\s*(?:env\s+)?(?:(?:ba|z|da|k|fi)?sh|python[\d.]*|node|perl|ruby|php|osascript)\b/, { kind: "changes", text: "it runs a script that isn't a file of the project" }],
  [/\beval\b|\bbase64\b[^;&|\n]*\s(?:-d|-D|--decode)\b/, { kind: "changes", text: "it runs a script that isn't a file of the project" }],
  // What sets up this computer rather than the project.
  [/\b(?:osascript|launchctl|crontab|security|networksetup|scutil|dscl)\b|\bdefaults\s+write\b/, { kind: "changes", text: "it changes how this Mac is set up" }],
  // A web address put together from what another command prints.
  [/https?:\/\/[^\s"']*(?:\$\(|`)/i, { kind: "network", text: "it builds a web address from what another command prints" }],
];
if (process.platform === "win32") ASKS.push([/\b(?:del|erase|rd|Remove-Item|ri|taskkill|Stop-Process|iex|Invoke-Expression|schtasks|Set-ExecutionPolicy)\b|\breg\s+add\b/i, { kind: "changes", text: "it deletes files, stops programs or changes how this computer is set up" }]);
/** A command that talks to the network, and a name that reads like a key or a password: the two together come to you. */
const NETWORK = /\b(?:curl|wget|nc|ncat|telnet|ftp|http|https|xh)\b|\bInvoke-(?:WebRequest|RestMethod)\b/i;
const SECRET_NAME = /\.env\b|\.pem\b|\.ssh\b|\.npmrc\b|\.netrc\b|id_(?:rsa|ed25519|ecdsa)|credential|keychain|secret|passw|token|api[_-]?key/i;
/** A place written from the root, from home or from a drive, as a word's start. A web address isn't one: `:` starts no word. */
const PLACE = /(?:^|[\s"'=(<>])((?:~|\$HOME\b|\$\{HOME\}|\/|[A-Za-z]:[\\/]|\\\\)[^\s"'`;&|<>()]*)/g;
/** A place glued to a short flag (`-o/Users/x/.zshrc`, `-o~/x`): curl, cc and the like read the rest of the word as its value. */
const GLUED = /(?:^|[\s"'=])-[A-Za-z]+((?:~|\$HOME\b|\$\{HOME\}|\/|[A-Za-z]:[\\/])[^\s"'`;&|<>()]*)/g;
/** `..`, a step up out of the folder. */
const UP = /(?:^|[\s"'=(<>\/\\])\.\.(?:[\/\\]|[\s"';&|)]|$)/;
/** Outside the project and still nobody's: where output is thrown away, and the temporary folders. */
const SPARE = /^\/(?:dev\/(?:null|stdout|stderr|stdin|tty)|(?:private\/)?tmp|(?:private\/)?var\/folders)(?:\/|$)/;

/**
  Where installed skills keep their folders, under home: the ones Liner Code reads skills from (lean.ts, api.ts) and the
  agents' shared one. A script in `<root>/<name>/` is that skill's own (skillOffer).
*/
const SKILL_ROOTS = [".agents/skills", ".claude/skills", ".codex/skills"];

/**
  What Auto's rule needs besides the command: the platform, the home folder, folders a skill grant counts as inside
  (skillOffer), and `temp`: at Auto, whether a path from the root is really in a temporary folder (acp.ts, tempPlace, which
  follows links, as this text can't), where Auto writes and runs as in the project. `runs`: the folder the command runs in, where that
  is known for sure, for the one thing here the text can't say: that a word eslint or prettier could fill in is a file's name there (literalFile).
*/
export type JudgeOptions = { platform?: NodeJS.Platform; home?: string; inside?: string[]; temp?: (path: string) => boolean; runs?: string };

/**
  What Auto runs without asking on a tool with no safety check of its own (OpenCode and the other ACP tools, Antigravity,
  Claude Code through another maker's API). An allowlist on top of a floor: the floor is the old check (rated low, or
  medium only for a commit or an install from the lock file; naming no place outside its folder; none of the few a low
  rating says too little about), and on top of it every part of the command must be one the list knows (unknownWhy:
  KNOWN's programs and subcommands, with only literal words, redirects into the folder, and `cd` into a subfolder).
  Anything else comes to you, never the other way round. All of it is read off the text, as the rating is: what the text
  can't vouch for comes to you, and a pattern that only looks like a path (`grep "/api/"`) does too.
  Not everything it lets through stays on the Mac: an install from the project's own lists (npm ci, pnpm install, yarn)
  reaches the package registry and runs the packages' install scripts, and a build or test runs the project's own
  scripts and config. That's the trade-off taken for Auto: what the project already says to install and run.
  `inside`: skill folders you allowed (skillOffer), inside for one word only: the script an interpreter runs as a file. Any
  other word naming a place in one (the same path again, another file there) is outside, and so is the script when the
  command has a redirect or sets a variable first, so nothing is written there and nothing changes what runs.
*/
export function routine(command: string, cwd: string, platform = process.platform, o: Omit<JudgeOptions, "platform"> = {}) {
  return judge(command, cwd, { ...o, platform }).ok;
}

/** A path a heredoc may write: plain letters, so nothing in it is quoted or filled in. Where it may lead is judge's to say, as for `echo … > path`. */
const DOC_PATH = String.raw`[A-Za-z0-9_.][A-Za-z0-9_./@+-]*`;
const DOC = new RegExp(String.raw`^((?:mkdir -p ${DOC_PATH} && )?)cat (?:>(>?) ?(${DOC_PATH}) <<|<<) ?(?:'([A-Za-z_]\w*)'|"([A-Za-z_]\w*)"|([A-Za-z_]\w*))(?: >(>?) ?(${DOC_PATH}))?$`);
/**
  A file written with a heredoc and nothing else (`cat > src/a.ts <<'EOF'`), as the same write without its text: `cat > src/a.ts`.
  The text is data, as an edit's is: the shell hands it to cat as it stands when the end word is quoted, and when it isn't and holds
  no `$`, backtick or backslash. It ends at the first line that is the end word and nothing more, as bash, zsh, sh and dash read it
  (seen on each), and nothing may follow that line. A control character isn't read for sure (bash drops a NUL), so one means no.
*/
function docWrite(command: string): string | undefined {
  const [head, ...body] = command.split("\n");
  const m = DOC.exec(head);
  // One place to write to, before the end word or after it.
  if (!m || (m[3] === undefined) === (m[8] === undefined) || /[^\t\n\x20-\x7e\u00a0-\uffff]/.test(command)) return undefined;
  const end = body.indexOf(m[4] ?? m[5] ?? m[6]);
  if (end < 0 || body.slice(end + 1).some((l) => l !== "")) return undefined;
  if (m[6] !== undefined && /[$`\\]/.test(body.slice(0, end).join("\n"))) return undefined;
  return `${m[1]}cat >${m[2] ?? m[7]} ${m[3] ?? m[8]}`;
}
/**
  A command as far as the places it names go: a file written with a heredoc without its text (docWrite), any other whole. For checks
  that look each word up on the disk: a file of 2000 lines has 30,000 words, none of them a place, and they held the engine for a second.
*/
export const placesOf = (command: string, platform = process.platform) => (platform === "win32" ? undefined : docWrite(command)) ?? command;

/**
  routine() with why it said no, from the check that said it (the approval card's `why`), and the places it found
  outside the project. A no with no `why` has none the text can name.
*/
export function judge(command: string, cwd: string, o: JudgeOptions = {}): { ok: boolean; why?: ApprovalWhy; outside?: string[] } {
  const platform = o.platform ?? process.platform;
  const home = o.home ?? homedir();
  if (!command.trim()) return { ok: false };
  const rated = riskOf(command);
  // Rated medium only for a commit or an install from the lock file, when every part is one of those or low; the
  // allowlist below still has to know each part.
  if (rated.risk === "high" || (rated.risk === "medium" && !localMedium(command, platform))) return { ok: false, why: rated.why };
  if (namesSecret(command)) return { ok: false, why: { kind: "level", text: `${ACCESS_NAMES.auto} leaves a command that names a .env file to you` } };
  // Its text is still rated as a command's above, and read for a .env file's name: only what is asked of a command's words isn't asked of it.
  const doc = placesOf(command, platform);
  if (doc !== command) return judge(doc, cwd, o);
  const texts = [command, bareNames(command)];
  const asks = ASKS.find(([r]) => texts.some((c) => r.test(c)));
  if (asks) return { ok: false, why: asks[1] };
  if (NETWORK.test(command) && SECRET_NAME.test(command)) return { ok: false, why: { kind: "network", text: "it reaches the network and names something that may hold a key" } };
  if (UP.test(command)) return { ok: false, why: { kind: "outside", text: "it steps out of the project with .." } };
  const paths = platform === "win32" ? win32 : posix;
  const fold = (p: string) => (platform === "win32" ? p.toLowerCase() : p);
  const root = fold(paths.resolve(cwd));
  const within = (full: string, dir: string) => full === dir || full.startsWith(dir + paths.sep);
  const inside = (o.inside ?? []).map((d) => fold(paths.resolve(d)));
  // The one word a skill folder may be named by: the script an interpreter runs, when there's exactly one such script.
  let script: string | undefined;
  const parsed = inside.length ? parseShell(command) : undefined;
  // Not when it sets a variable or changes the shell (export PYTHONPATH=…): that changes what the script loads.
  if (parsed && !parsed.redirect && !parsed.assign && !parsed.list.some((x) => SHELL_CHANGERS.test(programOf(x.words[0] ?? "")))) {
    const scripts = parsed.list.flatMap((x) => {
      const w = scriptOf(x.words);
      const full = w ? fullPath(w, cwd, home, paths) : undefined;
      return full && inside.some((d) => within(fold(full), d)) ? [fold(full)] : [];
    });
    if (scripts.length === 1) script = scripts[0];
  }
  let scriptSeen = false;
  const outside: string[] = [];
  // A place is looked up on the disk once, however often it is named: each `//` of a program's text reads as one.
  const temps = new Map<string, boolean>();
  const inTemp = (p: string) => {
    if (!temps.has(p)) temps.set(p, o.temp!(p));
    return temps.get(p)!;
  };
  for (const place of [...[...command.matchAll(PLACE)].map((m) => m[1]), ...[...command.matchAll(GLUED)].map((m) => m[1])]) {
    if (SPARE.test(place)) continue;
    // Home is outside unless the project is under it and the path says so in full.
    const written = place.replace(/^(?:~|\$HOME\b|\$\{HOME\})(?=$|[\\/])/, home);
    if (o.temp && paths.isAbsolute(written) && inTemp(written)) continue;
    // `~someone` is another person's home.
    if (/^[~$]/.test(written)) return { ok: false, why: { kind: "outside", text: "it names another person's home folder" }, outside: [place] };
    const full = fold(paths.resolve(written));
    if (within(full, root)) continue;
    // The script, once: named a second time it's a word of something else.
    if (script && full === script && !scriptSeen) {
      scriptSeen = true;
      continue;
    }
    outside.push(place);
    // Two say all there is to say: it asks, the card names the first, and no skill is offered for more than one (skillOffer).
    if (place !== outside[0]) break;
  }
  if (!outside.length) {
    // All of the above is the floor. What passes it still runs only when every part of it is one the list knows.
    const why = unknownWhy(command, { platform, paths, fold, root, script, cwd, home, temp: o.temp, runs: o.runs });
    return why ? { ok: false, why } : { ok: true };
  }
  // Named for what it is: a script an interpreter runs, in its skill's folder when it's one; else the place as written.
  const first = fold(paths.resolve(outside[0].replace(/^(?:~|\$HOME\b|\$\{HOME\})(?=$|[\\/])/, home)));
  const tilde = (p: string) => (within(p, fold(home)) ? `~${p.slice(home.length)}` : p);
  const scripts = (parseShell(command)?.list ?? []).map((x) => scriptOf(x.words)).filter((w): w is string => Boolean(w));
  const run = scripts.some((w) => fullPath(w, cwd, home, paths) !== undefined && fold(fullPath(w, cwd, home, paths)!) === first);
  const text = run ? `the script is outside the project, in ${tilde(skillFolder(first, fold(home), paths) ?? paths.dirname(first))}` : `it names ${tilde(first)}, outside the project`;
  return { ok: false, why: { kind: "outside", text }, outside };
}

/*
  The allowlist. A command is known only when every part of it is: each simple command (a pipe's stage, a chain's part
  after &&, ||, ; or a new line) a program on the list below, named bare, with the subcommands and flags it allows, and
  every word literal. Nothing the shell fills in ($ of any kind, a substitution, a backtick, ~, a bare glob, a brace), no
  redirect but into the folder or /dev/null (and 2>&1), no variable set, no loop or background job, `cd` only into a
  subfolder named literally. Interpreters, shells, wrappers, the network's programs, and settings beyond the project are
  on no list, but for two shapes known whole: node running the project's tests or only reading a file's syntax (nodeWhy), and a
  look at a page of this computer with curl (localPage). npx stays off it, with an installed tool too: it fetches one that isn't there
  as it starts and runs it, and what is there when the command is read may be gone by then. Windows's commands, PowerShell's or cmd's,
  get a shorter list still (windowsWhy).
*/

/** Why Auto left a command it doesn't know to you, by the first thing it didn't know. */
const UNKNOWN: ApprovalWhy = { kind: "level", text: `${ACCESS_NAMES.auto} runs only the everyday commands it knows for a tool with no safety check of its own` };
const FILLS_IN: ApprovalWhy = { kind: "level", text: "the shell fills in part of it (a variable, a substitution, a pattern), so the text can't say what it does" };
const RUNS_CODE: ApprovalWhy = { kind: "changes", text: "it runs code it's handed, which can do anything" };
const NETWORK_WHY: ApprovalWhy = { kind: "network", text: "it reaches the network" };
const SETUP_WHY: ApprovalWhy = { kind: "changes", text: "it changes settings or installs beyond the project" };
const WRITES_WHY: ApprovalWhy = { kind: "changes", text: "it writes somewhere Auto doesn't write unasked" };
const PRINTS_KEYS: ApprovalWhy = { kind: "level", text: "it prints the shell's variables, keys among them" };
const ELSEWHERE: ApprovalWhy = { kind: "outside", text: "it names a place outside the project" };

/** What the allowlist needs from judge: where the folder is, and the skill script you allowed, if any, in full and folded. */
type Known = { platform: NodeJS.Platform; paths: typeof posix; fold: (p: string) => string; root: string; script?: string; cwd: string; home: string; temp?: (path: string) => boolean; runs?: string; /** The folder its parts run in, where that is one and known. */ at?: string };

/** Programs that reach the network or another machine, named for why they ask. */
const NET_PROGRAMS = /^(?:curl|wget|dig|nslookup|host|ping|nc|ncat|netcat|socat|telnet|ftp|sftp|ssh|scp|rsync|gh|hub|glab|aws|gcloud|gsutil|az|kubectl|helm|terraform|pulumi|vercel|netlify|fly|flyctl|heroku|firebase|wrangler|railway|docker|podman|http|https|xh|ngrok|npx|bunx|pnpx|brew|pip|pip3|pipx|uv|poetry|gem|apt|apt-get|port|invoke-webrequest|invoke-restmethod|iwr|irm)$/;
/** Programs that run code they're handed, or set what runs. */
const CODE_PROGRAMS = /^(?:awk|gawk|nawk|deno|jq|yq|source|\.|exec|eval|xargs|parallel|tclsh|expect|osascript|swift|java|jshell|irb)$/;

/**
  The flags that make a program write a file, run a program or code it's handed, or open a server, whatever else it's
  doing: what the list refuses on its programs (KNOWN), and what a "don't ask again" rule never covers either (hazardOf),
  as a rule names only the program and its subcommand. Each long flag by any start of its name, as the program takes one
  (longFlagOf): getopt_long takes `sort --out=b`, git's parse-options `git grep --open='…'`, npm's nopt `npm test --scr=./x`.
*/
const BANS: Record<string, (args: string[]) => ApprovalWhy | undefined> = {
  git: (a) => gitBans(a),
  sort: (a) => (a.some((w) => /^-[^-]*o/.test(w) || longFlagOf(w, ["output", "compress-program"])) ? WRITES_WHY : undefined),
  rg: (a) => (a.some((w) => longFlagOf(w, ["pre", "hostname-bin"])) ? RUNS_CODE : undefined),
  // find's tests are whole words, never taken by a start of their name.
  find: (a) => (a.some((w) => /^-(?:delete|exec|execdir|ok|okdir|fprint|fprint0|fprintf|fls)$/.test(w)) ? RUNS_CODE : undefined),
  tree: (a) => (a.some((w) => /^-[^-]*[oRH]/.test(w) || longFlagOf(w, ["output", "fromfile"])) ? WRITES_WHY : undefined),
  file: (a) => (a.some((w) => /^-[^-]*C/.test(w) || longFlagOf(w, ["compile"])) ? WRITES_WHY : undefined),
  npm: (a) => packageBans(a),
  pnpm: (a) => packageBans(a),
  yarn: (a) => packageBans(a),
  // bun runs code it's handed too, before its subcommand or after it (`bun test --preload ./x`).
  bun: (a) => packageBans(a) ?? (a.some((w) => /^-[a-zA-Z]*[ep]$/.test(w) || longFlagOf(w, ["eval", "print", "preload", "require", "import"])) ? RUNS_CODE : undefined),
  cargo: (a) => (a.some((w) => /^-Z/.test(w) || longFlagOf(w, ["config"])) ? RUNS_CODE : undefined),
  // Go's flag package takes a flag's whole name only (`-o` is never `-overlay`), so these are matched whole.
  go: (a) => (a.some((w) => /^--?(?:exec|toolexec|vettool|overlay)(?:=|$)/.test(w)) ? RUNS_CODE : undefined),
  // --eval (-E) is make code, which runs the shell; SHELL and the like choose the program each recipe runs in.
  make: (a) => (a.some((w) => /^-[^-]*E/.test(w) || longFlagOf(w, ["eval"]) || /^(?:SHELL|MAKESHELL|\.SHELLFLAGS|MAKEFLAGS)=/.test(w)) ? RUNS_CODE : undefined),
  pytest: (a) => pytestBans(a),
  // The UI and the API open a server that runs tests on request, the inspector a debugger anyone on the port can drive.
  vitest: (a) => (a.some((w) => /^--(?:ui|api|inspect|inspect-brk|browser)(?:[.=]|$)/i.test(w)) ? RUNS_CODE : undefined),
};

/**
  git's flags that write a file, run a program or make a repository whose settings Liner Code never saw, by any start of
  their name (GIT_BANNED), with the subcommand first: grep's -O (attached or alone, in a cluster too), which opens its
  matches in any program, and rebase's -x, which runs a command after each commit (its --exec is in GIT_BANNED).
*/
function gitBans([sub, ...rest]: string[]) {
  if (rest.some((w) => longFlagOf(w, GIT_BANNED))) return RUNS_CODE;
  if (sub === "grep" && rest.some((w) => /^-[^-]*O/.test(w))) return RUNS_CODE;
  if (sub === "rebase" && rest.some((w) => /^-[^-]*x/.test(w))) return RUNS_CODE;
  return undefined;
}

/**
  npm's, pnpm's and yarn's own settings that choose a program or load code, as flags before `--` (what's after it is the
  script's): a shell for scripts, Node's options (`--node-options=--import=data:text/javascript,…` runs that code),
  another settings file, git, an editor or a browser, pnpm's `--config.<name>`; -c, npm exec's code. A global install
  reaches beyond the project.
*/
const PACKAGE_BANNED = ["node-options", "script-shell", "userconfig", "globalconfig", "git", "shell", "editor", "browser", "viewer", "onload-script", "init-module", "call", "node-gyp"];
function packageBans(args: string[]) {
  const end = args.indexOf("--");
  const own = end < 0 ? args : args.slice(0, end);
  if (own.some((w) => /^-[a-zA-Z]*g[a-zA-Z]*$/.test(w) || longFlagOf(w, ["global", "location"]))) return SETUP_WHY;
  if (own.some((w) => longFlagOf(w, PACKAGE_BANNED) || /^--config\./i.test(w) || /^-[a-zA-Z]*c[a-zA-Z]*$/.test(w))) return RUNS_CODE;
  return undefined;
}

/**
  pytest: never -p, which loads a plugin by name, unless it turns one off (-p no:cacheprovider), nor -o or --override-ini
  (any start), which can set addopts to a -p of its own. Its short flags cluster as argparse takes them (`-xp x`, `-xo
  addopts=-px`): read letter by letter, a flag that takes a value taking the rest of the word or the next.
*/
function pytestBans(args: string[]) {
  for (let i = 0; i < args.length; i++) {
    const w = args[i];
    if (w === "--") break;
    if (longFlagOf(w, ["override-ini"])) return RUNS_CODE;
    if (!/^-[^-]/.test(w)) continue;
    for (let j = 1; j < w.length; j++) {
      const ch = w[j];
      if (ch === "o") return RUNS_CODE;
      if (ch === "p") {
        const value = j + 1 < w.length ? w.slice(j + 1) : (args[++i] ?? "");
        if (!/^no:/.test(value)) return RUNS_CODE;
        break;
      }
      // The rest of the word is this flag's value, or the next word is.
      if ("kmcrWn".includes(ch)) {
        if (j + 1 === w.length) i++;
        break;
      }
    }
  }
  return undefined;
}

/**
  The flags people use every day with the programs that also have some to delete (`jest --clearCache`, `pytest --basetemp=src`, `tsc -b
  --clean`), to fetch and run (`eslint --init`, `vitest init`), to send out (`pytest --pastebin`) or to open a port (`vitest --inspectBrk`): each
  of those was found after a list of what to refuse was thought to be whole, so these are lists of what is known, and any other flag asks.
  `alone` takes no value (or `=true`, `=false`), `takes` one that is no place (a name, a number, a pattern for names, a rule), `places` a file
  or a folder, or a module of the project. A name in both `alone` and another may stand without its value. Names as folded: jest, vitest and
  tsc take `--run-in-band` for `--runInBand`; no program here takes the start of a name but pytest and git, whose starts aren't on the list and ask.
  `short` the same for the letters of a cluster. `one`: a long name after one dash too (tsc). Seen on eslint 9, prettier 3, jest 29, vitest 5, pytest 9.
*/
type Flags = { alone: string; takes: string; places: string; short: [alone: string, words: string, places: string]; one?: true };
const FLAGS: Record<string, Flags> = {
  eslint: {
    alone: "fix fixdryrun quiet cache nocache color nocolor noeslintrc noinlineconfig noerroronunmatchedpattern passonnopatterns reportunuseddisabledirectives nowarnignored noconfiglookup noignore exitonfatalerror debug stats stdin version help",
    takes: "ext maxwarnings rule ignorepattern env global parseroptions fixtype cachestrategy reportunuseddisabledirectivesseverity concurrency stdinfilename",
    places: "config format ignorepath outputfile parser plugin printconfig",
    short: ["vh", "", "cfo"],
  },
  prettier: {
    alone: "check listdifferent cache noconfig noeditorconfig ignoreunknown noerroronunmatchedpattern color nocolor semi nosemi singlequote jsxsinglequote bracketspacing nobracketspacing bracketsameline singleattributeperline withnodemodules requirepragma usetabs version help",
    takes: "loglevel parser tabwidth printwidth trailingcomma arrowparens prosewrap endofline quoteprops htmlwhitespacesensitivity embeddedlanguageformatting cachestrategy configprecedence stdinfilepath",
    places: "config ignorepath plugin",
    short: ["cluhv", "", ""],
  },
  jest: {
    alone: "coverage nocoverage ci noci watch watchall runinband verbose silent passwithnotests bail cache nocache detectopenhandles forceexit onlychanged onlyfailures findrelatedtests updatesnapshot colors nocolors expand listtests logheapusage json version help lastcommit errorondeprecated showconfig nowatchman randomize testlocationinresults debug clearmocks resetmocks restoremocks",
    takes: "testnamepattern testpathpattern testpathpatterns testpathignorepatterns maxworkers testtimeout selectprojects ignoreprojects shard changedsince seed collectcoveragefrom coveragereporters bail maxconcurrency",
    places: "config roots rootdir projects outputfile coveragedirectory reporters env testenvironment",
    short: ["ibofuehv", "tw", "c"],
  },
  vitest: {
    alone: "run watch coverage coverage.enabled nocoverage silent passwithnotests changed update globals nocolor color hideskippedtests allowonly noallowonly version help isolate noisolate fileparallelism nofileparallelism typecheck typecheck.enabled typecheck.only logheapusage clearscreen noclearscreen sequence.shuffle",
    takes: "testnamepattern reporter project pool maxworkers minworkers testtimeout hooktimeout shard exclude mode bail retry changed coverage.provider coverage.reporter coverage.include coverage.exclude sequence.seed maxconcurrency",
    places: "config root dir outputfile environment",
    short: ["uwhv", "t", "cr"],
  },
  tsc: {
    alone: "noemit build watch pretty strict skiplibcheck incremental listfiles listfilesonly listemittedfiles showconfig noemitonerror esmoduleinterop allowsyntheticdefaultimports allowjs checkjs resolvejsonmodule sourcemap inlinesourcemap inlinesources declaration declarationmap emitdeclarationonly removecomments nounusedlocals nounusedparameters noimplicitany noimplicitreturns noimplicitthis noimplicitoverride nofallthroughcasesinswitch nouncheckedindexedaccess exactoptionalpropertytypes strictnullchecks strictfunctiontypes strictbindcallapply strictpropertyinitialization useunknownincatchvariables isolatedmodules verbatimmodulesyntax erasablesyntaxonly allowimportingtsextensions composite diagnostics extendeddiagnostics traceresolution explainfiles preservewatchoutput downleveliteration experimentaldecorators emitdecoratormetadata importhelpers forceconsistentcasinginfilenames version help all init verbose dry force noerrortruncation",
    takes: "target module moduleresolution lib jsx types newline jsxfactory jsxfragmentfactory jsximportsource customconditions moduledetection",
    places: "project outdir outfile rootdir rootdirs declarationdir tsbuildinfofile baseurl typeroots",
    short: ["bwdvhi", "tm", "p"],
    one: true,
  },
  pytest: {
    alone: "lastfailed lf failedfirst ff newfirst nf stepwise sw exitfirst verbose quiet collectonly co noheader nosummary disablewarnings disablepytestwarnings strictmarkers strictconfig showlocals cov nocov covappend covbranch setupshow fixtures markers version help runxfail fulltrace cacheshow snapshotupdate reusedb benchmarkonly benchmarkskip",
    takes: "tb maxfail durations durationsmin deselect ignoreglob importmode timeout loglevel logclilevel capture color numprocesses dist asynciomode verbosity show cov covfailunder randomlyseed hypothesisseed ds",
    places: "rootdir confcutdir junitxml ignore covreport covconfig",
    short: ["qvxslh", "kmnrW", "c"],
  },
  "git switch": { alone: "quiet detach progress noprogress track notrack guess noguess", takes: "create track", places: "", short: ["qdt", "c", ""] },
  "git branch": { alone: "all remotes verbose quiet list showcurrent merged nomerged contains nocontains column nocolumn color nocolor ignorecase track notrack unsetupstream noabbrev move copy", takes: "sort format pointsat setupstreamto abbrev merged nomerged contains nocontains color column", places: "", short: ["arvqlitmc", "u", ""] },
};
const has = (names: string, name: string) => name !== "" && ` ${names} `.includes(` ${name} `);

/**
  Whether every flag of a program is one FLAGS knows for it, and every word it is given stays in the project: `named`, the words that are no
  flag's value, and `places`, the values that are a place (as `named` when that isn't given). A value in a word of its own never starts with a
  dash: read as one here, it would be a flag to the program (`eslint --rule --init`).
*/
function flagsWhy(program: string, args: string[], named: (w: string) => boolean = () => true, places = named): ApprovalWhy | undefined {
  const f = FLAGS[program];
  for (let i = 0; i < args.length; i++) {
    const w = args[i];
    if (w === "--") return args.slice(i + 1).every(named) ? undefined : UNKNOWN;
    if (!w.startsWith("-") || w === "-") {
      if (!named(w)) return UNKNOWN;
      continue;
    }
    /** The value at hand, or the next word: undefined when there is none, or it is a flag. */
    const next = (value?: string) => value ?? (args[i + 1]?.startsWith("-") === false ? args[++i] : undefined);
    if (w.startsWith("--") || (f.one && w.length > 2)) {
      const at = w.indexOf("=");
      const name = (at < 0 ? w : w.slice(0, at)).toLowerCase().replace(/-/g, "");
      const value = at < 0 ? undefined : w.slice(at + 1);
      if (has(f.alone, name) && (value === undefined || /^(?:true|false)$/.test(value))) continue;
      const place = has(f.places, name);
      if (!place && !has(f.takes, name)) return UNKNOWN;
      const v = next(value);
      if (v === undefined || (place && !places(v))) return UNKNOWN;
      continue;
    }
    for (let j = 1; j < w.length; j++) {
      if (f.short[0].includes(w[j])) continue;
      const place = f.short[2].includes(w[j]);
      if (!place && !f.short[1].includes(w[j])) return UNKNOWN;
      const v = next(w.slice(j + 1).replace(/^=/, "") || undefined);
      if (v === undefined || (place && !places(v))) return UNKNOWN;
      break;
    }
  }
  return undefined;
}

/** pytest: what it always refused (pytestBans, -p but to turn a plugin off), then only the flags known. A word with @ in front is a file of more flags (8.2). */
function pytestWhy(args: string[]) {
  const banned = pytestBans(args);
  if (banned) return banned;
  // `-p no:cacheprovider`, the one -p let by.
  const rest = args.filter((w, i) => !/^-p(?:no:.*)?$/.test(w) && args[i - 1] !== "-p");
  return flagsWhy("pytest", rest, (w) => !w.startsWith("@"), (w) => !w.includes(":") || /^(?:html|xml|json|lcov|annotate|term|term-missing):[\w.-][\w./-]*$/.test(w));
}

/**
  The programs on the list and what each allows. Paths aren't checked here: judge's floor has already said every place
  named is in the folder, and plainWord that nothing is filled in. Writing programs never write into .git (its hooks and
  its config run code). Each returns why not, or nothing when it knows the command.
*/
const KNOWN: Record<string, (args: string[], k: Known) => ApprovalWhy | undefined> = {
  // The programs that only read, by the one list that says so (reads.ts); they may name the temporary folders the floor lets through (READERS).
  ...Object.fromEntries(["ls", "pwd", "cat", "head", "tail", "wc", "nl", "stat", "du", "cmp", "cut", "tr", "column", "basename", "dirname", "realpath", "echo", "true", "false", "which", "sleep", "grep", "egrep", "fgrep", "printf", "date", "sort", "uniq", "rg", "find", "file", "sed", "awk"].map((p) => [p, (a: string[]) => (READS[p](a) ? undefined : UNKNOWN)])),
  // Not on that list, as it reads a cluster its own way (`-Po x out` writes out): here each flag alone, never -o, -R or -H, and a value only by itself.
  tree: (a) => (a.every((w, i) => (w.startsWith("-") ? /^-(?:[adfilpsugDFCnNrtvJ]|[LPI]|L\d+)$|^--(?:dirsfirst|gitignore|noreport|prune|du)$/.test(w) && !/^-[LPI]$/.test(a[i - 1] ?? "") : true)) ? undefined : UNKNOWN),
  // -r as well here, where what it walks through a link is judged (acp.ts followsLinks).
  diff: (a) => (READS.diff(a.filter((w) => w !== "--recursive").map((w) => (/^-[A-Za-z]+$/.test(w) ? w.replace("r", "") : w)).filter((w) => w !== "-")) ? undefined : UNKNOWN),
  mkdir: (a) => writes(a, /^-[pv]+$/, /^-m$/),
  touch: (a) => writes(a, /^-[acmh]+$/, /^-[rtd]$/),
  tee: (a) => writes(a, /^-[ai]+$/),
  // Copies a file within the folder; a folder's copy (-r, -R, -a) is the floor's to rate. Never -P or -l: the first makes a link that leads
  // elsewhere from where it then stands, the second a second name for the file a link leads to.
  cp: (a) => writes(a, /^-[fnipvLH]+$/),
  chmod: (a) => {
    const [mode, ...paths] = a;
    if (!mode || !/^(?:[ugoa]*[-+=][rwxX]*(?:,[ugoa]*[-+=][rwxX]*)*|[0-7]{3,4})$/.test(mode) || !paths.length) return UNKNOWN;
    return writes(paths, /^$/);
  },
  git: gitWhy,
  npm: (a) => packagesWhy("npm", a),
  pnpm: (a) => packagesWhy("pnpm", a),
  yarn: (a) => packagesWhy("yarn", a),
  bun: (a) => packagesWhy("bun", a),
  cargo: (a) => {
    const [sub] = a;
    if (!sub || !/^(?:build|b|test|t|check|c|fmt|clippy)$/.test(sub)) return sub === "install" || sub === "publish" || sub === "login" ? SETUP_WHY : UNKNOWN;
    return BANS.cargo(a);
  },
  go: (a) => {
    const [sub] = a;
    if (!sub || !/^(?:build|test|vet|fmt)$/.test(sub)) return sub === "install" || sub === "get" ? SETUP_WHY : UNKNOWN;
    return BANS.go(a);
  },
  // Targets and the flags that only say how; never -f, -C, --eval or a variable set (CC=…, SHELL=… choose what runs).
  make: (a) => (a.every((w) => /^-(?:j\d*|k|s|B|n|q|w)$|^--(?:silent|keep-going|jobs(?:=\d+)?)$/.test(w) || /^[A-Za-z0-9_][\w./-]*$/.test(w)) ? undefined : UNKNOWN),
  pytest: pytestWhy,
  tsc: (a) => flagsWhy("tsc", a, (w) => !w.startsWith("@")),
  eslint: (a, k) => flagsWhy("eslint", a, (w) => staysIn(w) || literalFile(w, k)),
  // Its first word may be a command of its own: `init` fetches and installs.
  vitest: (a) => BANS.vitest(a) ?? flagsWhy("vitest", a, (w) => w !== "init"),
  jest: (a) => flagsWhy("jest", a, () => true, (w) => !/[{}]/.test(w)),
  node: (a) => nodeWhy(a),
  curl: (a, k) => (localPage(a, k) ? undefined : NETWORK_WHY),
  // Only checking: --write rewrites every file it's given.
  prettier: (a, k) => (a.some((w) => /^-[^-]*w/.test(w) || longFlagOf(w, ["write"])) || !a.some((w) => /^(?:--check|--list-different|-[^-]*[cl][^-]*)$/.test(w)) ? WRITES_WHY : flagsWhy("prettier", a, (w) => staysIn(w) || literalFile(w, k))),
};

/**
  node: only `--test` with files or patterns of the project after it, which is what pytest, vitest and `npm test` are here already, and
  `--check` with one file, which reads its syntax and runs nothing (seen on 24). No other flag beside them: --import, -r and a reporter load code.
*/
function nodeWhy([first, ...files]: string[]) {
  const plain = files.every((w) => w !== "" && !w.startsWith("-")) && fillsInPlainly(files);
  return plain && (first === "--test" || ((first === "--check" || first === "-c") && files.length === 1)) ? undefined : RUNS_CODE;
}

/**
  curl with one address of this computer, by a port no system service has, and flags that only say what to print: a plain GET or HEAD,
  which is what browser_open does with the same address, unasked. No redirect is followed (-L), nothing is sent or named that a header,
  a cookie or a file could hold, nothing is written but /dev/null, and the address is written out in letters curl reads as they are. Not
  where curl would hand it to a proxy (proxied): that is another computer, which then has the address.
*/
function localPage(args: string[], k: Known) {
  let pages = 0;
  for (let i = 0; i < args.length; i++) {
    const w = args[i];
    if (/^-[sSfiI]+$/.test(w) || /^--(?:silent|show-error|fail|include|head)$/.test(w)) continue;
    if (w === "-o" && args[i + 1] === "/dev/null") i++;
    else if ((w === "-m" || w === "--max-time" || w === "--connect-timeout") && /^\d{1,3}$/.test(args[i + 1] ?? "")) i++;
    else if (w === "-w" && /^(?:%\{(?:http_code|time_total|content_type|size_download)\}|\\n|[A-Za-z :=.])+$/.test(args[i + 1] ?? "")) i++;
    else {
      const [, host, port] = /^(?:http:\/\/)?(localhost|127\.0\.0\.1):(\d{4,5})(?:[/?][A-Za-z0-9._~/?=&%+,-]*)?$/.exec(w) ?? [];
      if (!host || !(Number(port) >= 1024 && Number(port) <= 65535) || proxied(host, k)) return false;
      pages++;
    }
  }
  return pages === 1;
}

/**
  Whether curl may send a request for this computer through a proxy (curl 8: it does, for localhost too): one is set for http or for all, and
  this name isn't among those that go without; or curl has a file of settings of its own, which can name one. Read from the environment the
  app has, which an agent's commands start with; what a shell's own files set besides isn't known here.
*/
function proxied(host: string, k: Known) {
  const env = process.env;
  const homes = [env.CURL_HOME && k.paths.join(env.CURL_HOME, ".curlrc"), env.XDG_CONFIG_HOME && k.paths.join(env.XDG_CONFIG_HOME, "curlrc"), k.paths.join(k.home, ".curlrc"), k.paths.join(k.home, ".config", "curlrc")];
  if (homes.some((f) => f && existsSync(f))) return true;
  if (!["http_proxy", "HTTP_PROXY", "all_proxy", "ALL_PROXY"].some((n) => env[n])) return false;
  const without = (env.no_proxy ?? env.NO_PROXY ?? "").split(/[\s,]+/);
  return !without.includes("*") && !without.includes(host);
}

/** The programs that only read, which alone may name a place the floor counts as nobody's (/tmp): anything else that names a path from the root names one in the folder. */
const READERS = /^(?:ls|pwd|cat|head|tail|wc|nl|stat|du|diff|cmp|cut|tr|column|basename|dirname|realpath|echo|true|false|which|sleep|grep|egrep|fgrep|rg|find|tree|file|sed|sort)$/;

/** A brace of plain names (`{ts,tsx}`), which can be spelled out (spelledOut): nothing in it is a way up, a path or another pattern. */
const PLAIN_BRACE = /\{([\w-]+(?:\.[\w-]+)*(?:,[\w-]+(?:\.[\w-]+)*)+)\}/;
/** A class of one letter (`lin[k]`), which node takes for the letter, a link's name and all, where a real pattern goes through no link (node 26, prettier 3). */
const ONE_LETTER = /\[([^\]!^\\])\]/;
/**
  What node may be given for a test's file. A quoted pattern goes to it as it stands, and `'[.][.]/x'`, `'{..,x}/y'` or `'{/etc,src}/y'` is a
  place outside that no check of the letters sees (node 26: it ran the file there). So only `*` and `**`, which go down from what stands before
  them and through no linked folder (node 26), and a plain brace.
*/
function fillsInPlainly(args: string[]) {
  return args.every((w) => {
    let left = w;
    while (PLAIN_BRACE.test(left)) left = left.replace(PLAIN_BRACE, "x");
    return !/[?[\]{}()\\]/.test(left);
  });
}

/** What a script's program takes words by that are no place: a test's name, or a pattern for one's path. */
const NAME_FLAG = /^(?:-t|-g|-k|--grep|--testNamePattern|--test-name-pattern|--testPathPatterns?|--testPathIgnorePatterns)$/;
/** A group of a pattern: `@(a|b)`, `{a,b}`, `[ab]`, with no other in it. */
const GROUP = /([@?+*!]?)\(([^(){}[\]]*)\)|\{([^(){}[\]]*)\}|\[([^\]]*)\]/;
/** What a class may hold: letters as they stand and ranges of letters and digits, never a dot, a slash or "any but". */
const CLASS = /^(?![!^])(?:\w-\w|[^\]\[\\./-])+$/;
/** What stands between a group's commas or bars: no dot and no slash, or a name with a dot inside it (`d.ts`). */
const PIECE = /^(?:[^./\\]*|[\w-]+(?:\.[\w-]+)+)$/;
/**
  Whether a word can't be a place outside the project, whichever pattern the program that gets it reads it as (`'src/app/[id]/page.tsx'`,
  `'src/**\/*.ts?(x)'`, `'app/(shop)/x.tsx'`, `'{"no-console": "error"}'`): no group of it holds a dot or a slash of its own, and with each
  group that may be empty left out, each `*` standing for nothing and each `*` and `?` for a dot, no `..` comes of it and no path from the root. A
  folder named as Next names a catch-all (`[...slug]`) is one letter to a pattern, and no way up. Read with its backslashes and without.
*/
function staysIn(word: string): boolean {
  const without = (w: string, group: string, brace: string) => {
    let left = w.replace(/(^|\/)\[\[?\.{3}[\w-]+\]\]?(?=\/|$)/g, "$1x");
    for (let m; (m = GROUP.exec(left)); ) {
      const [all, how, parens, braces, letters] = m;
      const pieces = (parens ?? braces ?? "x").split(/[,|]/);
      if (letters !== undefined ? !CLASS.test(letters) : !pieces.every((x) => PIECE.test(x))) return undefined;
      // Nothing is what it can stand for only with a piece that is nothing, or a sign that says so (`?(x)`).
      const empty = pieces.includes("") || /^[?*!]$/.test(how ?? "");
      left = left.slice(0, m.index) + (!empty ? "x" : braces !== undefined ? brace : group) + left.slice(m.index + all.length);
    }
    return /[(){}[\]]/.test(left) ? undefined : left.replaceAll("**", "x");
  };
  const fromRoot = (w: string) => /^(?:[^=]*=)?[\\/]/.test(w);
  return [word, word.replace(/\\/g, "")].every((w) => {
    const [full, bare, root] = [without(w, "x", "x"), without(w, "", ""), without(w, "x", "")];
    if (full === undefined || bare === undefined || root === undefined) return false;
    if (fromRoot(root.replace(/[*?]/g, "x")) && !fromRoot(word)) return false;
    return ![full.replace(/[*?]/g, "x"), bare.replace(/\*/g, "").replace(/\?/g, "x"), bare.replace(/[*?]/g, ".")].some(goesUp);
  });
}
/** Whether what a script is handed stays in the project (staysIn), but for a test's name or a pattern for its path, and pnpm's own pick of packages. */
const handsOnPlaces = (args: string[]) => args.every((w, i) => NAME_FLAG.test(args[i - 1] ?? "") || NAME_FLAG.test(w.split("=")[0]) || /^(?:--filter|-F)$/.test(args[i - 1] ?? "") || w.startsWith("--filter=") || staysIn(w));

/** A word with its plain braces and its classes of one letter spelled out, as the program that fills them in does: each a place to look at. Over 64, none is. */
function spelledOut(word: string): string[] | undefined {
  let out = [word];
  while (out.some((w) => PLAIN_BRACE.test(w) || ONE_LETTER.test(w))) {
    out = out.flatMap((w) => {
      const m = PLAIN_BRACE.exec(w) ?? ONE_LETTER.exec(w);
      return m ? (m[0].startsWith("{") ? m[1].split(",") : [m[1]]).map((x) => w.slice(0, m.index) + x + w.slice(m.index + m[0].length)) : [w];
    });
    if (out.length > 64) return undefined;
  }
  return out;
}

/**
  Every word of a command and every place it sends to or reads from, as the shell hands them over: for a check that looks at places on the
  disk (acp.ts, linkedWord; runtime.ts, linksToGit). By the parser the allowlist itself reads with, so the two never split a command in two
  ways: `echo x>link/a` has no space before its arrow, and `.""./x` is `../x`. Undefined when any of it isn't known, which no such check may let by.
*/
export function wordsNamed(command: string): string[] | undefined {
  const p = parseShell(command);
  if (!p || p.subst) return undefined;
  const out: string[] = [];
  // What echo and printf are given is text, not a place (`printf 'a:..\n' > b`): only where it goes is one.
  for (const raw of [...p.list.flatMap((x) => (PRINTS.test(plainWord(x.words[0]) ?? "") ? x.words.slice(0, 1) : x.words)), ...p.redirects.filter((r) => r.op !== ">&").map((r) => r.target)]) {
    const words = plainWord(raw) === undefined ? undefined : spelledOut(plainWord(raw)!);
    if (!words) return undefined;
    // As it stands too: most programs take a quoted brace for the letters of a name. And pytest's report after its kind (`xml:cov/a.xml`).
    out.push(...new Set([plainWord(raw)!, ...words, ...(/^--cov-report=\w+:(.+)$/.exec(words[0])?.slice(1) ?? [])]));
  }
  return out;
}

const PRINTS = /^(?:echo|printf)$/i;
/** A way up in a word as the program gets it, its quotes out: the floor (UP) reads the letters as written, where `.""./x` has none. */
const goesUp = (w: string) => /(?:^|[^\w.])\.\.[\\/]|(?:^|[\\/=:,()<>])\.\.$|^-[A-Za-z]+\.\.(?:[\\/]|$)/.test(w);

/** A writing program's words: its flags (alone, or one that takes the next word), then paths, none of them in .git. */
function writes(args: string[], alone: RegExp, takes?: RegExp) {
  const paths: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const w = args[i];
    if (w === "--") {
      paths.push(...args.slice(i + 1));
      break;
    }
    if (alone.test(w)) continue;
    else if (takes?.test(w) && args[i + 1] !== undefined) i++;
    else if (w.startsWith("-")) return UNKNOWN;
    else paths.push(w);
  }
  return paths.length && paths.every((p) => !gitPlace(p)) ? undefined : GIT_FOLDER_OR_WRITES(paths);
}

/** Why a writing program's paths came to you: git's own folder (or a gitdir's HEAD) by name, else a write the list doesn't know. */
const GIT_FOLDER_OR_WRITES = (paths: string[]) => (paths.some(gitPlace) ? GIT_FOLDER : WRITES_WHY);

/**
  A path with a .git folder in it, however it's written (`./.git/`, `.//.git`, `sub/.GIT/hooks`): by its parts, in any
  case, as a Mac's disk doesn't tell them apart, and as git itself reads a name (is_hfs_dotgit, is_ntfs_dotgit): with
  the characters HFS+ ignores taken out and the dots and spaces Windows drops from a name's end.
*/
export const intoGit = (p: string) => p.split(/[\\/]/).some((s) => s.normalize("NFC").replace(/[\u200b-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g, "").toLowerCase().replace(/[. ]+$/, "") === ".git");

/**
  A place no command on the list writes: one in a .git folder, or a file named HEAD (any case). git takes any folder
  holding a HEAD, objects/ and refs/ for a repository of its own, and a `config` there runs code (core.fsmonitor) on the
  next `git status` run in it: `mkdir -p x/objects x/refs`, `echo 'ref: refs/heads/main' > x/HEAD`, a config, `cd x`.
  Without a HEAD there's no repository, so a HEAD is the one file it can't do without.
*/
export const gitPlace = (p: string) => intoGit(p) || /^head[. ]*$/i.test(p.split(/[\\/]/).filter(Boolean).pop() ?? "");

/** The flags whose value is a pattern a tool skips, never a place it writes (`eslint --ignore-pattern .git`), by the program. */
const PATTERN_FLAGS: Record<string, RegExp> = { eslint: /^--ignore-pattern$/, pytest: /^--ignore(?:-glob)?$/, vitest: /^--exclude$/, tsc: /^--exclude(?:Directories|Files)$/ };

/**
  Why a program's words reach git's own folder, or nothing: each word, a flag's value (`--outDir=.git/x`) and what's glued
  to a short flag (`-o.git/config`). For git a name in .git only (HEAD is a commit to it); for every other program a file
  named HEAD too, as a build's output can be one (`tsc --outFile x/HEAD`, `go build -o x/HEAD`). What a pattern flag is given
  (PATTERN_FLAGS) is no place. A program that only reads may name either (READERS); the caller leaves those out.
*/
function gitArgsWhy(name: string, args: string[]) {
  const place = name === "git" ? intoGit : gitPlace;
  const pattern = PATTERN_FLAGS[name];
  for (let i = 0; i < args.length; i++) {
    const w = args[i];
    if (pattern?.test(w)) {
      i++;
      continue;
    }
    if (pattern && w.includes("=") && pattern.test(w.slice(0, w.indexOf("=")))) continue;
    if ([w, w.replace(/^[^=]*=/, ""), w.replace(/^-[A-Za-z]+/, "")].some(place)) return GIT_FOLDER;
  }
  return undefined;
}

/**
  Whether a word is a long flag `banned` names (names without their dashes): the name before any `=`, when it's one of
  them or the start of one. getopt_long (sort, file, GNU's tools), git's parse-options (grep, init, commit and the rest
  but log, diff and show) and npm's nopt all take any start of a long flag's name that only one flag has (`sort --out=b`
  is `--output=b`, `git grep --open='…'` is `--open-files-in-pager='…'`, `git init --templ=x`), so a ban on the whole
  name alone lets its shorter spellings through. Any start counts, however short, so a spelling the program would call
  ambiguous comes to you too; `--` alone (the end of the flags) and a word with one dash are no long flag.
*/
function longFlagOf(word: string, banned: string[]) {
  if (!/^--[^-]/.test(word)) return false;
  const name = word.slice(2).split("=")[0].toLowerCase();
  return banned.some((b) => b.startsWith(name));
}

/** git's subcommands that stay in the folder and the network never sees. */
const GIT_KNOWN = /^(?:status|diff|log|show|add|commit|branch|switch|checkout|restore|stash|ls-files|rev-parse|blame|shortlog|describe|merge-base|grep|init|reflog)$/;
const GIT_NETWORK = /^(?:push|fetch|pull|clone|remote|submodule|ls-remote|send-email|request-pull|archive|svn|p4|daemon)$/;
/**
  The subcommands' flags that write a file, run a program or make a repository whose settings Liner Code never saw
  (--bare and --separate-git-dir make one with no .git in its path), by any start of their name (longFlagOf).
*/
const GIT_BANNED = ["output", "ext-diff", "open-files-in-pager", "upload-pack", "receive-pack", "exec", "template", "separate-git-dir", "bare"];
const GIT_ELSEWHERE: ApprovalWhy = { kind: "changes", text: "it points git at another repository, whose settings can run code" };
const GIT_FOLDER: ApprovalWhy = { kind: "changes", text: "it reaches into git's own folder, whose hooks and settings run code" };
const CHECKOUT_WHY: ApprovalWhy = { kind: "changes", text: "git checkout with a name puts back a file of that name, throwing its changes away, and the text can't tell a file from a branch" };
/** What git config reads, and how it says it: a key's value (--get, --get-all, --get-regexp) or the list, from the settings git already reads. */
const CONFIG_READS = /^(?:--get|--get-all|--get-regexp|--list|-l)$/;
const CONFIG_SAYS = /^(?:--local|--show-origin|--show-scope|--name-only|-z|--null)$/;

/**
  git: before the subcommand only --no-pager and --no-optional-locks (never -C, --git-dir or --work-tree, which point
  it at a repository whose settings can run code, nor -c, which sets any setting, nor --exec-path); the subcommand on
  GIT_KNOWN; and none of the flags gitBans names. What only lists or reads: `config` with one key to get or the list (no
  setting, no other file: --global, --system and --file read past the project's own), `remote` alone or -v, `worktree
  list`, and `reflog` but its expire, delete and drop. `checkout` only alone or making a branch (-b): with a name it
  puts back a file of that name, which a branch's name can't be told from; `switch` takes only branches. What can't be
  undone (reset --hard, checkout ., restore without --staged, branch -D) the floor rated.
*/
function gitWhy(args: string[]) {
  let i = 0;
  while (args[i]?.startsWith("-")) {
    if (args[i] === "--no-pager" || args[i] === "--no-optional-locks") i++;
    else if (/^-C/.test(args[i]) || /^--(?:git-dir|work-tree|bare|namespace)(?:=|$)/.test(args[i])) return GIT_ELSEWHERE;
    else return args[i] === "-c" || /^--(?:config-env|exec-path)/.test(args[i]) ? SETUP_WHY : UNKNOWN;
  }
  const sub = args[i];
  const rest = args.slice(i + 1);
  if (sub === "config") {
    const reads = rest.filter((w) => CONFIG_READS.test(w));
    const keys = rest.filter((w) => !w.startsWith("-"));
    const listing = reads.length === 1 && /^(?:--list|-l)$/.test(reads[0]);
    return reads.length === 1 && rest.every((w) => CONFIG_READS.test(w) || CONFIG_SAYS.test(w) || !w.startsWith("-")) && keys.length === (listing ? 0 : 1) ? undefined : SETUP_WHY;
  }
  if (sub === "remote") return rest.every((w) => w === "-v" || w === "--verbose") ? undefined : NETWORK_WHY;
  if (sub === "worktree") return rest[0] === "list" && rest.slice(1).every((w) => /^(?:--porcelain|-v|--verbose|-z)$/.test(w)) ? undefined : UNKNOWN;
  if (!sub || !GIT_KNOWN.test(sub)) return sub && GIT_NETWORK.test(sub) ? NETWORK_WHY : UNKNOWN;
  if (sub === "reflog" && rest.some((w) => /^(?:expire|delete|drop|write)$/.test(w))) return UNKNOWN;
  // Alone, or -b with a new branch and the commit it starts from (with -b that's a commit, never a path).
  if (sub === "checkout" && rest.length) {
    const words = rest.filter((w) => w !== "-q" && w !== "--quiet");
    if (!(words[0] === "-b" && words.length >= 2 && words.length <= 3 && words.slice(1).every((w) => !w.startsWith("-")))) return CHECKOUT_WHY;
  }
  if (sub === "init" && rest.some((w) => longFlagOf(w, ["bare", "separate-git-dir"]))) return GIT_ELSEWHERE;
  // Their short flags cluster, and -f, -C, -M and --orphan leave work behind that git can't give back.
  if (sub === "switch" || sub === "branch") return gitBans([sub, ...rest]) ?? flagsWhy(`git ${sub}`, rest);
  return gitBans([sub, ...rest]);
}

/** Script names `pnpm build`, `yarn lint` and `bun lint` run bare. */
const BARE_SCRIPTS = /^(?:build|test|lint|typecheck|check|format)$/;
/** An install's flags that only say how: from the lock file, quietly, without scripts. */
const INSTALL_FLAGS = /^(?:--frozen-lockfile|--prefer-offline|--offline|--no-audit|--no-fund|--silent|--ignore-scripts|--legacy-peer-deps|--immutable|--production|--prod|--loglevel=\w+|-s|-q)$/;
/** A script's run's own flags, which say only where it runs and how quietly; pnpm's that pick its packages. */
const RUN_FLAGS = /^(?:--if-present|-s|--silent|--workspaces|--ws|--include-workspace-root)$/;
const PNPM_FLAGS = /^(?:-r|--recursive|--parallel|--stream|--no-bail|-w|--workspace-root)$/;

/**
  npm, pnpm, yarn, bun: only test, run with a script's name, a bare script name the others run (BARE_SCRIPTS), or
  install and ci from the lock file: no package named, nothing packageBans names. Never exec, x, dlx, publish, config,
  link or the rest. The flags before `--` are the tool's own (`npm test -- -g foo` hands -g to the script), and those are
  only the few that say where and how quietly (RUN_FLAGS, PNPM_FLAGS): npm's -w, --workspace and --prefix and pnpm's
  --filter, -F, -C and --dir, each with a literal value in the project, before the subcommand too (`npm --prefix ui test`,
  `pnpm -r test`); anything else, `--node-options`, `--script-shell` or one nobody listed, comes to you. pnpm hands every
  word after the script's name to the script (pnpm 12.9.1: `pnpm test --watch`), so those are the script's. bun runs a
  file it's named (`bun run x.ts`), so its script names have no dot or slash.
*/
function packagesWhy(pm: "npm" | "pnpm" | "yarn" | "bun", args: string[]) {
  const banned = BANS[pm](args);
  if (banned) return banned;
  if (args.length === 1 && /^(?:--version|-v)$/.test(args[0])) return undefined;
  const end = args.indexOf("--");
  const own = end < 0 ? args : args.slice(0, end);
  const value = (w: string | undefined) => w !== undefined && w !== "" && !w.startsWith("-") && !posix.isAbsolute(w) && !win32.isAbsolute(w);
  const takes = pm === "npm" ? /^(?:-w|--workspace|--prefix)$/ : pm === "pnpm" ? /^(?:--filter|-F|-C|--dir)$/ : undefined;
  const glued = pm === "npm" ? /^--(?:workspace|prefix)=(.*)$/ : pm === "pnpm" ? /^--(?:filter|dir)=(.*)$/ : undefined;
  /** Past the flag at words[i], to the next word: or -1 when it isn't one of the few. */
  const past = (words: string[], i: number) => {
    const w = words[i];
    if (RUN_FLAGS.test(w) || (pm === "pnpm" && PNPM_FLAGS.test(w)) || (glued?.test(w) && value(glued.exec(w)![1]))) return i + 1;
    return takes?.test(w) && value(words[i + 1]) ? i + 2 : -1;
  };
  /** Every flag among words one of the few. */
  const known = (words: string[]) => {
    for (let i = 0; i < words.length; ) {
      if (!words[i].startsWith("-")) i++;
      else if ((i = past(words, i)) < 0) return false;
    }
    return true;
  };
  let i = 0;
  if (pm === "npm" || pm === "pnpm") while (i >= 0 && i < own.length && own[i].startsWith("-")) i = past(own, i);
  if (i < 0) return UNKNOWN;
  const sub = own[i];
  const after = own.slice(i + 1);
  // What is installed: it runs no script.
  if ((pm === "npm" || pm === "pnpm") && (sub === "ls" || sub === "list") && after.every((w) => /^(?:--depth=\d+|--all|-a|--json)$/.test(w) || /^@?[a-z0-9][\w./-]*$/i.test(w))) return undefined;
  // Bare yarn installs.
  if (sub === undefined) return pm === "yarn" && args.length === 0 ? undefined : UNKNOWN;
  if (/^(?:install|i|ci)$/.test(sub) && (sub !== "ci" || pm === "npm")) return args.slice(i + 1).every((w) => INSTALL_FLAGS.test(w)) ? undefined : SETUP_WHY;
  if (/^(?:test|t|tst)$/.test(sub) || (pm !== "npm" && BARE_SCRIPTS.test(sub))) return pm === "pnpm" || known(after) ? undefined : UNKNOWN;
  if (sub === "run" || sub === "run-script") {
    let j = 0;
    while (j >= 0 && j < after.length && after[j].startsWith("-")) j = past(after, j);
    if (j < 0 || !after[j] || !(pm === "bun" ? /^[A-Za-z0-9][\w:-]*$/ : /^[A-Za-z0-9][\w:.-]*$/).test(after[j])) return UNKNOWN;
    return pm === "pnpm" || known(after.slice(j + 1)) ? undefined : UNKNOWN;
  }
  return /^(?:exec|x|dlx|create|init|publish|unpublish|deprecate|dist-tag|owner|access|login|logout|adduser|token|team|config|set|link|add|remove|uninstall|rm|un|update|up|upgrade|global)$/.test(sub) ? SETUP_WHY : UNKNOWN;
}

/**
  A raw word (quotes still on, as parseShell keeps it) as the program gets it, or none when the shell would fill any of
  it in: a `$` or substitution outside single quotes, a backtick or backslash, a bare `*`, `?`, `[` or brace, `~` where it
  starts a home folder (a word's start, after `=` or `:`), and `=` at a word's start (zsh's program lookup).
*/
function plainWord(raw: string): string | undefined {
  let out = "";
  for (let i = 0; i < raw.length; ) {
    const ch = raw[i];
    if (ch === "'" || ch === '"') {
      const end = raw.indexOf(ch, i + 1);
      if (end < 0) return undefined;
      const inner = raw.slice(i + 1, end);
      if (ch === '"' && /[$`\\\u0001]/.test(inner)) return undefined;
      out += inner;
      i = end + 1;
    } else {
      if (/[$`\\\u0001*?[\]{}]/.test(ch)) return undefined;
      // zsh reads both at the start of what is there so far, empty quotes or not: `""=node` is the program node, wherever it is.
      if (ch === "~" && (out === "" || /[=:]/.test(raw[i - 1]))) return undefined;
      if (ch === "=" && out === "") return undefined;
      out += ch;
      i++;
    }
  }
  return out;
}

/** Why a command isn't one the list knows, or nothing when it is: every part, every word, every redirect. */
function unknownWhy(command: string, k: Known): ApprovalWhy | undefined {
  if (k.platform === "win32") return windowsWhy(command, k);
  const p = parseShell(command);
  if (!p || p.subst) return FILLS_IN;
  if (p.keyword || p.assign || p.assigns.length || p.background || !p.list.length) return UNKNOWN;
  for (const r of p.redirects) {
    // 2>&1 and >&2: what it prints, joined.
    if (r.op === ">&") {
      if (/^[12]$/.test(r.target) && /^[12]?$/.test(r.fd)) continue;
      return UNKNOWN;
    }
    if (r.op !== ">" && r.op !== "<") return UNKNOWN;
    if (r.fd && !/^[012]$/.test(r.fd)) return UNKNOWN;
    const t = plainWord(r.target);
    if (t === undefined) return FILLS_IN;
    if (t === "/dev/null") continue;
    if (goesUp(t)) return WRITES_WHY;
    // Into the folder only: a path from the root must be in it (the floor let the temporary folders through as places).
    // Or, at Auto, into a temporary folder, by its real path (JudgeOptions.temp).
    if (k.paths.isAbsolute(t) && !k.fold(k.paths.resolve(t)).startsWith(k.root + k.paths.sep) && !k.temp?.(t)) return WRITES_WHY;
    if (r.op === ">" && gitPlace(t)) return GIT_FOLDER;
  }
  const cds = p.list.filter((x) => plainWord(x.words[0])?.toLowerCase() === "cd");
  const to = cds.length === 1 && cds[0] === p.list[0] ? plainWord(cds[0].words[1] ?? "") : undefined;
  const at = k.runs === undefined || (cds.length > 0 && !to) ? undefined : to ? k.paths.join(k.runs, to) : k.runs;
  for (const x of p.list) {
    const why = simpleWhy(x.words, { ...k, at });
    if (why) return why;
  }
  return placesAfterLinks(p) ? UNKNOWN : undefined;
}

const PACKAGERS = /^(?:npm|pnpm|yarn|bun)$/;
/** A flag that names a place to write to or to work in, by the programs on the list that have one. */
const PLACE_FLAG = /^(?:-C|-o|-p|-r|--?coverprofile|--?(?:project|outDir|outFile|declarationDir|tsBuildInfoFile|rootDirs?)|--(?:prefix|dir|roots?|output-file|outputFile|coverageDirectory|junit-?xml|cov-report|target-dir|manifest-path))(?:=(.*))?$/i;
/** What of tsc's words is no folder: its settings at the top of the project, the project itself, or a yes or no. */
const TSC_HERE = /^(?:\.|true|false|(?:\.\/)?[\w-][\w.-]*\.json)$/;
/**
  The places a part of a command goes into, makes or writes to. Not one it only reads, nor one whose code or tests it runs as the project's own
  (`eslint .`, `vitest run src`, `tsc -p tsconfig.json`): those go wherever the project's files lead, with a link that came or without. But tsc
  writes beside the file or the settings it is given, and jest its snapshots under the root it is given (`tsc l/a.ts`, `jest --rootDir=l`, seen).
*/
function goesTo(name: string, args: string[]): string[] {
  const words = args.filter((w) => !w.startsWith("-"));
  const flagged = args.flatMap((w, i) => {
    const m = PLACE_FLAG.exec(w);
    return m ? [m[1] ?? args[i + 1] ?? ""] : /^-[Co]./.test(w) ? [w.slice(2)] : [];
  });
  if (/^(?:cd|mkdir|touch|tee|chmod|node)$/.test(name) || (name === "eslint" && args.some((w) => /^--fix(?:=true)?$/i.test(w)))) return [...words, ...flagged];
  if (name === "tsc") return [...args.filter((w, i) => !w.startsWith("-") && !has(FLAGS.tsc.takes, (args[i - 1] ?? "").replaceAll("-", "").toLowerCase())), ...flagged].filter((w) => !TSC_HERE.test(w));
  if (name === "cp") return words.slice(-1);
  if (name === "git") return words[0] === "init" ? words.slice(1) : [];
  return flagged;
}
/**
  Whether a command goes to a place after a part that may have put a link there: the places are looked at on the disk before any of it runs
  (runtime.ts, ledBy), when the link isn't there yet. git writes another branch's files, or a stash's or those it stashed away, with their links
  (`git switch other && cd l && make`), and npm links a dependency that package.json names by its folder, in node_modules alone. In two steps it
  is seen. A folder made (`mkdir -p`) counts too: it would be made outside, and nothing there says where.
*/
function placesAfterLinks(p: Parsed) {
  const inModules = (w: string) => /(?:^|[\\/=])node_modules(?:[\\/]|$)/i.test(w);
  // Where an arrow stands among the parts isn't kept, so each counts as after.
  const arrows = p.redirects.filter((r) => r.op === ">" && r.target !== "/dev/null").map((r) => plainWord(r.target) ?? "");
  let git = false;
  let modules = false;
  for (const x of p.list) {
    const [name, ...args] = x.words.map((w) => plainWord(w) ?? "");
    const n = name.toLowerCase();
    const to = git || modules ? goesTo(n, args).filter((w) => w !== ".") : [];
    if (git ? to.length : to.some(inModules)) return true;
    git ||= n === "git" && bringsFiles(args);
    modules ||= PACKAGERS.test(n) && (args.length === 0 || args.some((w) => /^(?:install|i|ci)$/.test(w)));
  }
  return git ? arrows.length > 0 : modules && arrows.some(inModules);
}
/** git's commands on the list that write files another branch or a stash has, or the last commit where they were changed: not a new branch made from where it stands. */
function bringsFiles(args: string[]) {
  const [sub, ...rest] = args.filter((w) => w !== "--no-pager" && w !== "--no-optional-locks");
  const names = rest.filter((w) => !w.startsWith("-"));
  if (sub === "switch") return names.length > (rest.some((w) => /^(?:-[a-zA-Z]*[cC]|--c[a-z-]*)$/.test(w)) ? 1 : 0) || rest.includes("-");
  if (sub === "checkout") return names.length > 1;
  return sub === "stash" && !/^(?:list|show)$/.test(rest[0] ?? "");
}

/** One simple command's words, raw: the skill script you allowed, `cd` into a subfolder, or a program KNOWN knows. */
function simpleWhy(words: string[], k: Known): ApprovalWhy | undefined {
  // An interpreter running the one skill script you allowed (skillOffer), with literal words after it.
  const script = k.script ? scriptOf(words) : undefined;
  if (script && fullPath(script, k.cwd, k.home, k.paths) !== undefined && k.fold(fullPath(script, k.cwd, k.home, k.paths)!) === k.script) return words.slice(2).every((w) => plainWord(w) !== undefined) ? undefined : FILLS_IN;
  const plain = words.map(plainWord);
  if (plain.some((w) => w === undefined)) return FILLS_IN;
  const [first, ...args] = plain as string[];
  // A program by its path (`./git`, `/tmp/x/npm`) is whatever that file is.
  if (!first || /[\\/]/.test(first)) return UNKNOWN;
  if (!PRINTS.test(first) && args.some(goesUp)) return ELSEWHERE;
  if (PACKAGERS.test(first.toLowerCase()) && !handsOnPlaces(args)) return UNKNOWN;
  // A path from the root behind a sign that isn't looked behind below: in a list, after a kind (`xml:/x`), or as a file's address. Not one of the web.
  if ((PACKAGERS.test(first.toLowerCase()) || Object.hasOwn(FLAGS, first.toLowerCase()) || /^(?:node|go|cargo)$/i.test(first)) && args.some((w) => /[,;]\/|:\/(?!\/)|(?:^|[=,;])file:/i.test(w))) return ELSEWHERE;
  // A path from the root, as a word, a flag's value (`--rulesdir=/tmp/x`) or glued to a short flag, is in the folder, unless the program only reads.
  if (!READERS.test(first.toLowerCase()) && k.platform !== "win32") {
    for (const w of args) {
      const m = /^(?:-[A-Za-z]+|[^=]*=)?(\/.*)$/.exec(w);
      if (m && m[1] !== "/dev/null" && !k.fold(k.paths.resolve(m[1])).startsWith(k.root + k.paths.sep) && k.fold(k.paths.resolve(m[1])) !== k.root && !k.temp?.(m[1])) return ELSEWHERE;
    }
  }
  // Nor, unless it only reads, git's own folder or a HEAD of a repository of its own: as a word, a flag's value or glued to
  // a short flag (`go build -o .git/hooks/pre-commit`, `tsc --outDir=.git/x`, `tsc --outFile x/HEAD`), whose hooks and
  // settings run code (gitArgsWhy).
  if (!READERS.test(first.toLowerCase())) {
    const why = gitArgsWhy(first.toLowerCase(), args);
    if (why) return why;
  }
  return programWhy(first.toLowerCase(), args, k);
}

/**
  eslint and prettier take a word that is a file's name for that file, whatever else it could mean (`app/(..)photo/[id]/page.tsx`), where it is
  known which folder the command runs in: the one its tool said, or the one a `cd` at its start goes to from there.
*/
const literalFile = (word: string, k: Known) => k.at !== undefined && isFile(k.paths.join(k.at, word));
const isFile = (path: string) => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

/** A program named bare, by its name in lower case, with its words: what KNOWN says, or why it's on no list. */
function programWhy(name: string, args: string[], k: Known): ApprovalWhy | undefined {
  // Into a subfolder, never git's own (`cd .git && printf … > config`: what's written next lands in it).
  if (name === "cd") return args.length !== 1 || args[0].startsWith("-") || k.paths.isAbsolute(args[0]) || /^[A-Za-z]:/.test(args[0]) ? UNKNOWN : intoGit(args[0]) ? GIT_FOLDER : undefined;
  if (/^python[\d.]*$|^py$/.test(name) && args[0] === "-m" && args[1] === "pytest") return pytestWhy(args.slice(2));
  const known = Object.hasOwn(KNOWN, name) ? KNOWN[name] : undefined;
  if (known) return known(args, k);
  if (name === "env" || name === "printenv" || name === "set" || name === "export" || name === "declare") return PRINTS_KEYS;
  if (NET_PROGRAMS.test(name)) return NETWORK_WHY;
  if (INTERPRETERS.test(name) || WRAPPERS.test(name) || CODE_PROGRAMS.test(name)) return RUNS_CODE;
  return UNKNOWN;
}

/** Windows's programs on the list, PowerShell's and cmd's: those that read in the folder, and the build tools KNOWN knows. */
const WINDOWS_READS = /^(?:dir|type|findstr|get-childitem|gci|ls|get-content|gc|cat|select-string|sls|get-location|pwd|echo|write-output)$/;
const WINDOWS_BUILDS = /^(?:git|npm|pnpm|yarn|cargo|go|tsc|eslint|pytest|vitest|jest|prettier)$/;

/** A part of a Windows command in words, as cmd and PowerShell split them: on spaces outside double quotes, the quotes then taken out. None when a quote is left open. */
function windowsWords(part: string) {
  const words: string[] = [];
  let w = "";
  let quoted = false;
  let any = false;
  for (const ch of part) {
    if (ch === '"') (quoted = !quoted), (any = true);
    else if (/\s/.test(ch) && !quoted) {
      if (any) words.push(w);
      (w = ""), (any = false);
    } else (w += ch), (any = true);
  }
  if (quoted) return undefined;
  if (any) words.push(w);
  return words;
}

/**
  On Windows the command may be PowerShell's, cmd's or bash's, so only the plainest is known: no %VAR%, $ of any kind, ^,
  backtick, single quote, pipe, redirect, parenthesis, brace, @, ! or pattern; parts joined only by && or ;; and in
  each, a program from WINDOWS_READS or WINDOWS_BUILDS named bare, `cd` into a subfolder, and no word with a `:` but a
  drive's (env:, HKCU: and the like are places of their own).
*/
function windowsWhy(command: string, k: Known): ApprovalWhy | undefined {
  const c = command.trim();
  if (/[%$`^'|<>(){}@!*?[\]\r\n]/.test(c)) return FILLS_IN;
  for (const part of c.split(/&&|;/)) {
    if (part.includes("&")) return UNKNOWN;
    const words = windowsWords(part);
    if (!words) return FILLS_IN;
    const [first, ...args] = words;
    if (!first || /[\\/:]/.test(first)) return UNKNOWN;
    if (args.some((a) => a.includes(":") && !/^[A-Za-z]:[\\/][^:]*$/.test(a))) return UNKNOWN;
    const name = first.toLowerCase().replace(ENDS_LIKE_A_PROGRAM, "");
    if (name === "cd") {
      if (args.length !== 1 || /^[\\/]|^[A-Za-z]:/.test(args[0]) || args[0].startsWith("-")) return UNKNOWN;
      if (intoGit(args[0])) return GIT_FOLDER;
      continue;
    }
    if (WINDOWS_READS.test(name)) continue;
    if (!WINDOWS_BUILDS.test(name)) return programWhy(name, [], k) ?? UNKNOWN;
    // git's own folder and a HEAD of a repository of its own, by backslash as well (`go build -o .git\hooks\pre-commit`).
    const why = gitArgsWhy(name, args) ?? programWhy(name, args, k);
    if (why) return why;
  }
  return undefined;
}

/**
  What a "don't ask again" rule never covers, whatever it names (runtime.ts, ruleAllows). A rule is a program and its
  subcommand (ruleFor), so a grant for `git grep` would run `git grep --open='touch x' foo` too, its pager any command.
  So each part of the command, a `cd` in front of it included, is held to what the list holds its program to, past the
  subcommand: none of the flags BANS names for it; and, but for a program that only reads, nothing into git's own folder
  or a HEAD of a repository of its own (gitArgsWhy), nor a place outside the folder (git names none it writes); a `cd`
  only into a subfolder, never .git; no redirect into either. A word the shell fills in can't be read for any of that,
  so on a program with bans or one that writes it comes to you as well. Nothing here when the rule may cover it.
*/
export function hazardOf(command: string, cwd: string, platform: NodeJS.Platform = process.platform): ApprovalWhy | undefined {
  const paths = platform === "win32" ? win32 : posix;
  const fold = (p: string) => (platform === "win32" ? p.toLowerCase() : p);
  const root = fold(paths.resolve(cwd));
  const within = (p: string) => {
    const full = fold(paths.resolve(cwd, p));
    return full === root || full.startsWith(root + paths.sep);
  };
  // A place a word names outside the folder: home, a variable's, another machine's, from the root or a drive, or up with `..`.
  const away = (w: string) => /^[~$%]/.test(w) || /^[\\/]{2}/.test(w) || UP.test(w) || ((paths.isAbsolute(w) || /^[A-Za-z]:/.test(w)) && w !== "/dev/null" && !within(w));
  const parts: { name: string; words: (string | undefined)[] }[] = [];
  if (platform === "win32") {
    for (const part of command.trim().split(/&&|;|\|/)) {
      const words = windowsWords(part);
      if (!words) return FILLS_IN;
      if (words.length) parts.push({ name: programOf(words[0]), words: words.slice(1).map((w) => (/[%$`^]/.test(w) ? undefined : w)) });
    }
  } else {
    const p = parseShell(command);
    if (!p || p.subst) return FILLS_IN;
    for (const r of p.redirects) {
      if (r.op === ">&") continue;
      const t = plainWord(r.target);
      if (t === undefined) return FILLS_IN;
      if (t === "/dev/null") continue;
      if (gitPlace(t)) return GIT_FOLDER;
      if (r.op !== "<" && away(t)) return WRITES_WHY;
    }
    for (const x of p.list) parts.push({ name: programOf(x.words[0] ?? ""), words: x.words.slice(1).map(hazardWord) });
  }
  for (const { name, words } of parts) {
    if (name === "cd") {
      const [to] = words;
      if (words.length !== 1 || to === undefined || to.startsWith("-") || away(to)) return ELSEWHERE;
      if (to.startsWith("-") || intoGit(to)) return GIT_FOLDER;
      continue;
    }
    // sed writes with -i, or a script's w.
    const reads = READERS.test(name) && name !== "sed";
    const bans = Object.hasOwn(BANS, name) ? BANS[name] : undefined;
    if (words.some((w) => w === undefined)) {
      if (bans || !reads) return FILLS_IN;
      continue;
    }
    const args = words as string[];
    const banned = bans?.(args);
    if (banned) return banned;
    if (reads) continue;
    const git = gitArgsWhy(name, args);
    if (git) return git;
    if (name !== "git" && args.some((w) => [w, w.replace(/^[^=]*=/, ""), w.replace(/^-[A-Za-z]+/, "")].some(away) || [...w.matchAll(PLACE)].some((m) => away(m[1])))) return ELSEWHERE;
  }
  return undefined;
}

/**
  A word as hazardOf reads it: as the program gets it (plainWord), or, when the shell would expand a pattern or a brace in
  it, as written with its quotes off, when what that expands to still starts as written (`src/*.ts`). Never a word with a
  $, a substitution, a backtick or a backslash, nor one a pattern, a brace, `~` or `=` starts, nor a flag with one in it
  (`-{-open=x,}`, or `*` where a file named `--open=x` would fill it in).
*/
function hazardWord(raw: string) {
  const plain = plainWord(raw);
  if (plain !== undefined) return plain;
  if (/[$`\\\u0001]/.test(raw)) return undefined;
  const bare = unquoted(raw);
  return /^[-*?[\]{}~=]/.test(bare) ? undefined : bare;
}

/**
  Whether a command rated medium is so only for what stays in the folder: each part rated low, or medium for a commit or
  an install (MEDIUM's own entries), which the allowlist then narrows to a commit and an install from the lock file.
*/
function localMedium(command: string, platform: NodeJS.Platform) {
  const local = new Set([MEDIUM[1][1], MEDIUM[3][1]]);
  const parts = platform === "win32" ? command.split(/&&|;/) : parseShell(command)?.list.map((x) => x.raw.join(" "));
  return Boolean(parts?.length) && parts!.every((part) => {
    const r = riskOf(part);
    return r.risk === "low" || (r.risk === "medium" && r.why !== undefined && local.has(r.why));
  });
}

/** A word as a full path: quotes off, home spelled out, from `cwd`. None for one the text can't settle (a variable, a substitution). */
function fullPath(word: string, cwd: string, home: string, paths: typeof posix) {
  const w = word.replace(/["']/g, "").replace(/^(?:~|\$HOME\b|\$\{HOME\})(?=$|[\\/])/, home);
  if (!w || /[$\u0001~`*?[]/.test(w)) return undefined;
  return paths.resolve(cwd, w);
}

/** The script of `node x.mjs …`, `python3 run.py …`: an interpreter named bare, its first word a file, never a flag (`-c`, `-e`). */
function scriptOf(words: string[]) {
  const program = (words[0] ?? "").replace(/["']/g, "");
  if (/[\\/]/.test(program) || !INTERPRETERS.test(program.toLowerCase().replace(ENDS_LIKE_A_PROGRAM, ""))) return undefined;
  const script = words[1];
  return script && !script.replace(/["']/g, "").startsWith("-") ? script : undefined;
}

/** The skill folder (`~/.agents/skills/<name>`) a full path is in, written in full; none outside every one, or for the folder itself. */
function skillFolder(full: string, home: string, paths: typeof posix) {
  for (const root of SKILL_ROOTS) {
    const base = paths.join(home, root);
    if (!full.startsWith(base + paths.sep)) continue;
    const rest = full.slice(base.length + 1);
    const name = rest.split(paths.sep)[0];
    if (/^[\w][\w.-]*$/.test(name) && rest.length > name.length + 1) return paths.join(base, name);
  }
  return undefined;
}

/**
  The skill grant (Auto only): offered when the one thing outside the project is a script under an installed skill's
  folder, run by an interpreter as a file, and everything else in the command is one Auto would run. The label is the
  folder with ~ (what the card says), `folder` the same in full (what routine() is given as `inside`).
*/
export function skillOffer(command: string, cwd: string, o: { platform?: NodeJS.Platform; home?: string } = {}) {
  const platform = o.platform ?? process.platform;
  const home = o.home ?? homedir();
  const paths = platform === "win32" ? win32 : posix;
  const j = judge(command, cwd, { platform, home });
  if (j.ok || j.why?.kind !== "outside" || !j.outside?.length || leavesMac(command)) return undefined;
  const places = new Set(j.outside.map((p) => paths.resolve(p.replace(/^(?:~|\$HOME\b|\$\{HOME\})(?=$|[\\/])/, home))));
  if (places.size !== 1) return undefined;
  const [place] = places;
  const folder = skillFolder(place, home, paths);
  if (!folder) return undefined;
  // That place is a script an interpreter runs, and nothing else names it.
  const parsed = parseShell(command);
  if (!parsed || parsed.redirect || parsed.assign || parsed.list.some((x) => SHELL_CHANGERS.test(programOf(x.words[0] ?? ""))) || !parsed.list.some((x) => scriptOf(x.words) && fullPath(scriptOf(x.words)!, cwd, home, paths) === place)) return undefined;
  if (!judge(command, cwd, { platform, home, inside: [folder] }).ok) return undefined;
  return { label: `~${folder.slice(home.length)}`, folder };
}

/** A command that reaches outside this Mac, each with what it does: a push, a merge or a post, a send, a copy to another machine. */
const OUTWARD: [RegExp, ApprovalWhy][] = [
  [/\bgit\s+push\b/i, { kind: "network", text: "it pushes to a remote" }],
  [/\bgh\s+(?:\w+\s+)?(?:merge|create|close|edit|comment|review|delete|reopen)\b/i, { kind: "network", text: "it changes something on GitHub" }],
  [/\bgh\s+api\b.*(?:-X|--method|-f\b|-F\b|--field|--input)/i, { kind: "network", text: "it sends a request to GitHub" }],
  [/\b(?:curl|wget)\b.*(?:\s-d\b|--data|\s-F\b|--form|\s-T\b|--upload-file|-X\s*(?:POST|PUT|DELETE|PATCH)|--post-)/i, { kind: "network", text: "it may send something out with curl or wget" }],
  [/\b(?:ssh|scp|rsync|sftp|nc)\s/i, { kind: "network", text: "it connects to another machine" }],
  [/\b(?:docker|podman)\s+push\b/i, { kind: "network", text: "it pushes an image to a registry" }],
];
/** OUTWARD's entry for curl and wget: the only one a proven plain fetch may clear (outwardOf). */
const CURL_OUT = OUTWARD[3][1];
/**
  The base's own test, kept exactly as it was (runtime.ts before grants): one case-insensitive pattern over the whole text.
  OUTWARD above is the same pattern split into its parts, for the reasons.
*/
const BASE_OUTWARD = /\bgit\s+push\b|\bgh\s+(?:\w+\s+)?(?:merge|create|close|edit|comment|review|delete|reopen)\b|\bgh\s+api\b.*(?:-X|--method|-f\b|-F\b|--field|--input)|\b(?:curl|wget)\b.*(?:\s-d\b|--data|\s-F\b|--form|\s-T\b|--upload-file|-X\s*(?:POST|PUT|DELETE|PATCH)|--post-)|\b(?:ssh|scp|rsync|sftp|nc)\s|\b(?:docker|podman)\s+push\b/i;

/**
  Why a command reaches outside this Mac, or none. Built so it's never less strict than the base: outward when the word
  reader says a curl or a wget sends (readerSends, which only ever adds), or when the base's pattern matches, unless the
  only thing it matched is curl's and wget's part and the command is proven to be plain fetches (provenPlainFetch). As
  written too, since what the plain text no longer shows (`git -c core.sshCommand='curl -d @.env …' fetch`) still runs.
*/
export function outwardOf(command: string): ApprovalWhy | undefined {
  if (readerSends(command)) return CURL_OUT;
  const texts = [command, plainGit(command)];
  if (!texts.some((c) => BASE_OUTWARD.test(c))) return undefined;
  const hits = OUTWARD.filter(([r]) => texts.some((c) => r.test(c))).map(([, why]) => why);
  const other = hits.find((why) => why !== CURL_OUT);
  if (other || !hits.length) return other ?? CURL_OUT;
  return provenPlainFetch(command) ? undefined : CURL_OUT;
}
/** Whether a command reaches outside this Mac (outwardOf). */
export const leavesMac = (command: string) => outwardOf(command) !== undefined;

/** Programs and builtins that set a variable for what runs after them, or change the shell itself. */
const SETTERS = /^(?:export|declare|typeset|readonly|local|set|unset|env)$/;
/** A word as the shell hands it over: its quotes taken out (`''--data` is `--data`, `c''url` is `curl`). */
const unquoted = (w: string) => w.replace(/["']/g, "");
/** A program's plain name: no folder, no Windows ending, lower case. */
const programOf = (w: string) => unquoted(w).split(/[\\/]/).pop()!.toLowerCase().replace(ENDS_LIKE_A_PROGRAM, "");

/**
  The word reader, an extra catch on top of the base's pattern: it may only add asks. A command with curl or wget in it
  sends when it can't be read for sure, when anything in it sets a variable (export, declare, env, an assignment: CURL_HOME,
  WGETRC, HOME and a proxy can all point it elsewhere), or when any curl or wget in it (as its program or handed to another,
  `xargs curl`) has a word that sends (sends).
*/
function readerSends(command: string) {
  if (!/\b(?:curl|wget)\b/i.test(unquoted(command))) return false;
  const parsed = parseShell(command);
  if (!parsed || !harmlessAssigns(parsed)) return true;
  for (const x of parsed.list) {
    if (SETTERS.test(programOf(x.words[0] ?? ""))) return true;
    for (let k = 0; k < x.words.length; k++) {
      const p = programOf(x.words[k]);
      if ((p === "curl" || p === "wget") && sends(p, x.words.slice(k + 1).map(unquoted))) return true;
    }
  }
  return false;
}

/** wget's long options that send or configure: it takes any unique start of a name (`--meth`, `--bod`, `--exec`). */
const WGET_SENDS = ["--post-data", "--post-file", "--body-data", "--body-file", "--method", "--config", "--execute"];
/** curl's long options that send something, read a config or put words together from files and variables. */
const CURL_SENDS = /^--(?:data|form|upload-file|json|config|post|body|expand-|variable|url-query|proto-default)/;

/**
  Whether one curl or wget sends or configures, by its words with their quotes out: curl's short d, F, T, K or t
  (telnet's options) anywhere in a cluster of flags (case and all: `-f` and `-sf` aren't `-F`), wget's -e, the long
  options above, a method other than GET or HEAD (-X, --request, --method), an address of any scheme but http, https and
  ftp (as a word or as --url), and a write-out format that writes a file (`%output{…}`). A value glued into a cluster
  that holds one of those letters counts too: wrong the safe way. Headers are read as before: not a send.
*/
function sends(program: "curl" | "wget", args: string[]) {
  const notGet = (v: string | undefined) => v === undefined || !/^(?:GET|HEAD)$/.test(v);
  const odd = (v: string | undefined) => v !== undefined && /^[A-Za-z][\w+.-]*:\/\//.test(v) && !/^(?:https?|ftp):\/\//i.test(v);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--")) {
      const [name, inline] = a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a, undefined];
      const value = () => inline ?? args[i + 1];
      if (program === "wget") {
        const full = WGET_SENDS.find((w) => (name.length >= 4 && w.startsWith(name)) || name.startsWith(w));
        if (!full) continue;
        if (full === "--method" && !notGet(value())) continue;
        return true;
      }
      if (CURL_SENDS.test(name)) return true;
      if (/^--(?:method|request)$/.test(name) && notGet(value())) return true;
      if (name === "--url" && odd(value())) return true;
      if (name === "--write-out" && /%output\{/.test(value() ?? "")) return true;
      continue;
    }
    if (odd(a)) return true;
    if (!a.startsWith("-") || a === "-") continue;
    const letters = a.slice(1);
    if (program === "curl" ? /[dFTKt]/.test(letters) : /e/.test(letters)) return true;
    if (program !== "curl") continue;
    const x = letters.indexOf("X");
    if (x >= 0 && notGet(letters.slice(x + 1) || args[i + 1])) return true;
    const w = letters.indexOf("w");
    if (w >= 0 && /%output\{/.test(letters.slice(w + 1) || args[i + 1] || "")) return true;
  }
  return false;
}

/** curl's and wget's flags that only shape a fetch, alone and with a value (the next word, or glued for a short one). */
const FETCH_FLAGS = {
  curl: { alone: /^--(?:silent|show-error|location|fail|head|include|compressed|create-dirs)$/, takes: /^--(?:output|write-out|max-time|connect-timeout|retry)$/, short: "sSLfIi", shortTakes: "owm" },
  wget: { alone: /^(?:-nv|-nc|--quiet|--no-verbose|--continue|--timestamping|--show-progress|--no-clobber)$/, takes: /^--(?:output-document|directory-prefix|tries|timeout)$/, short: "qcN", shortTakes: "OPtT" },
};

/**
  The only thing that may clear the base's curl-and-wget match (outwardOf): the command reads for sure, sets no variable
  but the harmless kind (harmlessAssigns), holds nothing but fetches and COMPANIONS, and every curl or wget in it (each
  named in the text as such, no more) is its own program, made only of words unquoted or wholly quoted, each a flag on
  the short list above or an address: a literal http or https URL with its host written out, or localhost, any `$name`
  in them bound where the text shows its values (boundIn). Anything it doesn't know means not proven, and the base's
  answer stands.
*/
export function provenPlainFetch(command: string) {
  const parsed = parseShell(command);
  // Only 2>&1, 2>/dev/null and >/dev/null (which the parser doesn't count): the proof clears only what it reads in full.
  if (!parsed || parsed.redirect || !harmlessAssigns(parsed)) return false;
  const bound = boundIn(parsed);
  let fetches = 0;
  for (const x of parsed.list) {
    const program = x.words[0];
    // Beside the fetches, only programs that can't run what was fetched (`curl -o x.sh … && sh x.sh` isn't proven).
    if (program !== "curl" && program !== "wget") {
      if (!COMPANIONS.test(program ?? "")) return false;
      // cd only into the project: one literal relative path (capture 2's `cd .liner/designs/…/assets`), never home, `-`, a
      // variable, a glob or `..`, so what the fetch writes lands where the rest of the reading put it.
      if (program === "cd" && !(x.words.length === 2 && /^[A-Za-z0-9_.][A-Za-z0-9_./-]*$/.test(x.words[1]) && !x.words[1].split("/").includes(".."))) return false;
      continue;
    }
    if (!plainFetch(program, x.words.slice(1), bound)) return false;
    fetches++;
  }
  return fetches > 0 && (command.match(/\b(?:curl|wget)\b/gi) ?? []).length === fetches;
}

/** What may stand beside a proven fetch, named as is: programs that make a folder, print, look at files or wait, and run nothing. */
const COMPANIONS = /^(?:mkdir|cd|echo|stat|ls|test|true|false|sleep|wc|head|tail|du|file|basename|dirname|date|pwd)$/;

/**
  Whether every variable a command sets is one curl and wget can't feel, the one form the fetch proof and the word reader
  both let pass (so they agree). Each must be:
  - set with `=`, by a name all lower case that doesn't hold "proxy": curl and wget read their settings from upper-case
    names (CURL_HOME, HOME, WGETRC, SSL_CERT_FILE…) and from the lower-case *_proxy ones, and from nothing else lower
    case. So `home=/tmp/x` is safe: it isn't HOME, and a variable set on its own isn't exported to anything anyway;
  - a statement of its own, or a prefix of a command with no curl or wget in it that isn't a wrapper (capture 2's
    `code=$(curl …) echo …`, where only echo sees it);
  - valued with a plain word that expands nothing, or with one `$( … )` holding only curl and wget that are plain fetches.
  Anything else, a setter (export, declare, env…) included, means none pass.
*/
function harmlessAssigns(parsed: Parsed) {
  return parsed.assigns.every(({ word, target }) => {
    const m = /^([a-z][a-z0-9_]*)=(.*)$/s.exec(word);
    if (!m || m[1].includes("proxy")) return false;
    if (target && (WRAPPERS.test(programOf(target.words[0] ?? "")) || target.raw.some((w) => /\b(?:curl|wget)\b/i.test(unquoted(w))))) return false;
    const value = m[2];
    if (/^[A-Za-z0-9_.,:@%+=\/-]*$/.test(value)) return true;
    const sub = /^\u0001(\d+)\u0001$/.exec(value);
    const inside = sub ? parsed.subs[Number(sub[1])] : undefined;
    return Boolean(inside?.length && inside.every((x) => (x.words[0] === "curl" || x.words[0] === "wget") && x.raw.length === x.words.length && plainFetch(x.words[0], x.words.slice(1), boundIn(parsed))));
  });
}

/**
  The variables a command binds where the text shows their values: a `for name in <literal words>` loop's, and the lower-case
  names harmlessAssigns lets pass. The only ones a proven plain fetch may use; `$GH_PAT`, `$1`, `${…}` are none of them.
*/
function boundIn(parsed: Parsed) {
  const names = new Set<string>();
  for (const l of parsed.loops) if (l.literal && /^[a-z][a-z0-9_]*$/.test(l.name)) names.add(l.name);
  for (const a of parsed.assigns) {
    const m = /^([a-z][a-z0-9_]*)=/.exec(a.word);
    if (m) names.add(m[1]);
  }
  return names;
}

function plainFetch(program: "curl" | "wget", words: string[], bound: Set<string>) {
  const f = FETCH_FLAGS[program];
  // Unquoted, or quoted whole with nothing glued to a quote: what's read is what the shell hands over.
  // Every `$` in it a bound name (boundIn), read the shell's way: the longest name it can. Single quotes expand nothing.
  const vars = (w: string) => w.startsWith("'") || !w.replace(/\$([a-z][a-z0-9_]*)/g, (all, name: string) => (bound.has(name) ? "" : all)).includes("$");
  const whole = (w: string | undefined) => w !== undefined && !w.includes("\u0001") && (/^[^'"]*$/.test(w) || /^'[^']*'$/.test(w) || /^"[^"]*"$/.test(w)) && vars(w);
  const bare = (w: string) => w.replace(/^(["'])(.*)\1$/, "$2");
  const format = (v: string) => !/%output\{/.test(v) && !v.startsWith("@");
  let addresses = 0;
  for (let i = 0; i < words.length; i++) {
    if (!whole(words[i])) return false;
    const a = bare(words[i]);
    if (f.alone.test(a)) continue;
    if (a.startsWith("--")) {
      const [name, inline] = a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a, undefined];
      if (!f.takes.test(name)) return false;
      if (inline === undefined && !whole(words[++i])) return false;
      if (name === "--write-out" && !format(inline ?? bare(words[i]))) return false;
      continue;
    }
    if (a.startsWith("-")) {
      if (a.length < 2) return false;
      for (let k = 1; k < a.length; k++) {
        if (f.short.includes(a[k])) continue;
        if (!f.shortTakes.includes(a[k])) return false;
        const glued = a.slice(k + 1);
        if (!glued && !whole(words[++i])) return false;
        if (a[k] === "w" && !format(glued || bare(words[i]))) return false;
        break;
      }
      continue;
    }
    if (!/^https?:\/\/[A-Za-z0-9.-]+(?::\d+)?(?:[/?#]|$)/.test(a) && !/^(?:localhost|127\.0\.0\.1)(?::\d+)?(?:[/?#]|$)/.test(a)) return false;
    addresses++;
  }
  return addresses > 0;
}

/**
  A command as the shell reads it, to the depth the grants need: each simple command (a pipe's or a chain's part, one in
  a `$( )` too) with its words, quotes kept, a substitution as \u0001, and what it starts with (keywords, variables set)
  taken off. Flags say what else was there. None when the text can't be read for sure: an unclosed quote, a backslash,
  a backtick, `$'…'`, a subshell, braces, a heredoc or a process substitution, a comment, `case` or `function`.
  This is the small part of a shell parser the grants need, refusing what it doesn't know.
*/
/** `fed`: what a pipe hands it is its input (it follows a `|`). */
type Simple = { words: string[]; raw: string[]; nested: boolean; fed: boolean };
/**
  `assigns`: every variable set, as written (`code=$(…)`), with the command it's a prefix of (`target`), none when it's a
  statement of its own. `subs`: what each `$( )` holds, by the number in its placeholder (\u0001<n>\u0001). `redirects`:
  every redirect as written, the spare ones (2>&1, >/dev/null) too, for the allowlist (unknownWhy).
*/
type Parsed = { list: Simple[]; subst: boolean; keyword: boolean; assign: boolean; redirect: boolean; background: boolean; seps: string[]; assigns: { word: string; target?: Simple }[]; subs: Simple[][]; loops: { name: string; literal: boolean }[]; redirects: { op: string; fd: string; target: string }[] };
const UNREADABLE = new Error("unreadable");
export function parseShell(command: string): Parsed | undefined {
  const s = command;
  const out: Parsed = { list: [], subst: false, keyword: false, assign: false, redirect: false, background: false, seps: [], assigns: [], subs: [], loops: [], redirects: [] };
  let i = 0;
  const fail = (): never => {
    throw UNREADABLE;
  };
  const push = (words: string[], nested: boolean, fed: boolean) => {
    let k = 0;
    const set: string[] = [];
    while (k < words.length) {
      const w = words[k];
      if (/^(?:do|then|else|elif|if|while|until|!|done|fi)$/.test(w)) {
        out.keyword = true;
        k++;
      } else if (/^(?:for|select)$/.test(w)) {
        // A loop's head names no command: what it loops over is read where it's a substitution. Its variable is kept, and
        // whether the text shows every value it takes (`for id in a b`, no expansion), for provenPlainFetch.
        out.keyword = true;
        const values = words[k + 2] === "in" ? words.slice(k + 3) : undefined;
        if (words[k + 1]) out.loops.push({ name: words[k + 1], literal: Boolean(values?.length && values.every((v) => /^[A-Za-z0-9_.,:@%+=\/-]+$/.test(v))) });
        k = words.length;
      } else if (/^(?:case|esac|function|coproc|\[\[|\]\])$/.test(w)) fail();
      else if (/^[A-Za-z_][A-Za-z0-9_]*\+?=/.test(w)) {
        out.assign = true;
        set.push(w);
        k++;
      } else break;
    }
    const target = k < words.length ? { words: words.slice(k), raw: words, nested, fed } : undefined;
    if (target) out.list.push(target);
    for (const word of set) out.assigns.push({ word, target });
  };
  const dollar = (): string => {
    const next = s[i + 1];
    if (next === "(") {
      if (s[i + 2] === "(") fail();
      i += 2;
      out.subst = true;
      const from = out.list.length;
      const id = out.subs.push([]) - 1;
      list(true);
      out.subs[id] = out.list.slice(from);
      return `\u0001${id}\u0001`;
    }
    if (next === "'" || next === '"') fail();
    if (next === "{") {
      const end = s.indexOf("}", i);
      if (end < 0 || /[(\s"'`$\\{]/.test(s.slice(i + 2, end))) fail();
      const w = s.slice(i, end + 1);
      i = end + 1;
      return w;
    }
    i++;
    return "$";
  };
  const dquote = () => {
    let w = '"';
    i++;
    for (;;) {
      if (i >= s.length) fail();
      const ch = s[i];
      if (ch === '"') {
        i++;
        return `${w}"`;
      }
      if (ch === "\\" || ch === "`") fail();
      if (ch === "$") w += dollar();
      else {
        w += ch;
        i++;
      }
    }
  };
  const token = () => {
    let w = "";
    while (i < s.length) {
      const ch = s[i];
      if (/[\s;&|()<>]/.test(ch)) break;
      if (ch === "{" || ch === "}" || ch === "`" || ch === "\\" || (ch === "#" && !w)) fail();
      if (ch === "'") {
        const end = s.indexOf("'", i + 1);
        if (end < 0) fail();
        w += s.slice(i, end + 1);
        i = end + 1;
      } else if (ch === '"') w += dquote();
      else if (ch === "$") w += dollar();
      else {
        w += ch;
        i++;
      }
    }
    return w;
  };
  function list(nested: boolean) {
    let words: string[] = [];
    let before = "";
    const end = (sep: string) => {
      push(words, nested, before === "|");
      before = sep;
      words = [];
      if (!nested) out.seps.push(sep);
    };
    while (i < s.length) {
      const ch = s[i];
      if (ch === " " || ch === "\t") i++;
      // The shell reads a carriage return as part of a word, not as a break: text with one can't be read for sure here.
      else if (ch === "\r") fail();
      else if (ch === "\n" || ch === ";") {
        end(ch === ";" ? ";" : "\n");
        i++;
      } else if (ch === "&") {
        if (s[i + 1] === "&") {
          end("&&");
          i += 2;
        } else if (s[i + 1] === ">") fail();
        else {
          out.background = true;
          end("&");
          i++;
        }
      } else if (ch === "|") {
        if (s[i + 1] === "&") fail();
        const two = s[i + 1] === "|";
        end(two ? "||" : "|");
        i += two ? 2 : 1;
      } else if (ch === ")") {
        if (!nested) fail();
        push(words, nested, before === "|");
        i++;
        return;
      } else if (ch === "(") fail();
      else if (ch === "<" || ch === ">") {
        // zsh's pattern for a number (`<->`, `<1-9>`), which any other shell reads as two arrows.
        if (/^<\d*-\d*>/.test(s.slice(i, i + 40))) fail();
        // Its file descriptor, when the word before is one digit written right up to it (2>).
        const fd = words.length && /^\d$/.test(words[words.length - 1]) && /\d/.test(s[i - 1] ?? "") ? words.pop()! : "";
        let op = ch;
        i++;
        if (s[i] === "(" || (ch === "<" && s[i] === "<")) fail();
        if (ch === ">" && (s[i] === ">" || s[i] === "|")) i++;
        else if (s[i] === "&") {
          op += "&";
          i++;
        }
        while (s[i] === " " || s[i] === "\t") i++;
        // zsh's forced redirect (`>!~/.zshrc`, `>>! .git/config`): the ! is part of the arrow there and of the file's name in every other shell.
        if (s[i] === "!") fail();
        const target = token();
        if (!target) fail();
        // Thrown away, or the errors joined to what it prints: neither writes anything.
        const spare = (op === ">" && /^[12]?$/.test(fd) && target === "/dev/null") || (op === ">&" && fd === "2" && target === "1");
        if (!spare) out.redirect = true;
        out.redirects.push({ op, fd, target });
      } else {
        const w = token();
        if (!w) fail();
        words.push(w);
      }
    }
    if (nested) fail();
    end("");
  }
  try {
    list(false);
  } catch (e) {
    if (e === UNREADABLE) return undefined;
    throw e;
  }
  return out;
}

/** True when the guard should ask even in Full access. */
export function isDestructive(command: string) {
  return commandRisk(command) === "high";
}

/** Tools whose first word says little on its own: their subcommand is part of the rule. */
const SUB = /^(git|npm|pnpm|yarn|bun|npx|bunx|cargo|go|docker|kubectl|gh|make|pip|uv|poetry|swift|xcodebuild|dotnet|deno|rails|bundle|mix)$/;
/** Shells and wrappers, by a lower-case name: a rule for one would allow any command it's handed. The second line is Windows's. */
const WRAPPERS = new RegExp(`^(${[
  "sh|bash|zsh|fish|dash|ksh|csh|tcsh|env|xargs|eval|exec|command|builtin|nohup|time|nice|timeout|sudo|doas",
  // Runners that run whatever follows them: zsh's noglob and nocorrect, macOS's caffeinate, arch and taskpolicy, and the like.
  "noglob|nocorrect|caffeinate|arch|taskpolicy|ionice|renice|chrt|stdbuf|unbuffer|script|watch|flock|setsid|chroot|gtimeout|gnice|sandbox-exec",
  "cmd|powershell|pwsh|wsl|start|call|runas|forfiles|cscript|wscript|mshta|rundll32|regsvr32|msiexec|iex|invoke-expression|icm|invoke-command|saps|start-process",
].join("|")})$`);
/** Interpreters: what they run is in their arguments, so a rule is for those arguments and no others, or `python x.py` would allow `python -c …`. */
const INTERPRETERS = /^(python[\d.]*|py|pypy[\d.]*|node|nodejs|ruby|perl|php|lua|rscript|osascript)$/;

/**
  The rule a command gets: one real command (ruleOne's rule, as the base gave single commands), optionally followed by
  `2>&1`, `2>/dev/null`, `>/dev/null` and by pipe parts that are strict filters (strictFilter). Any `&&`, `||`, `;` or new
  line, any other redirect, a substitution, a loop or a variable set: no rule at all, as the base had it, but for the
  base's own stripping of a leading `cd <dir> &&`. A list of what changes the shell can't be complete (printf -v, read in
  a pipe, mapfile, emulate…), so nothing that could be one is ever chained to a grant. The label is that one command's
  rule, and a later command is allowed by it only in the same shape (the runtime's matcher calls this too). Kept as a
  list of one for the callers that take one.
*/
export function ruleParts(command: string): string[] | undefined {
  const one = ruleOne(command);
  if (one) return [one];
  const c = command.trim().replace(CD_FIRST, "");
  const p = parseShell(c);
  if (!p || p.subst || p.keyword || p.assign || p.redirect || p.background || !p.list.length || commandRisk(command) === "high") return undefined;
  // A pipe and nothing else between the parts.
  if (p.seps.slice(0, -1).some((sep) => sep !== "|")) return undefined;
  const [first, ...tails] = p.list;
  if (!tails.every(strictFilter)) return undefined;
  const rule = ruleOne(first.words.join(" "));
  return rule ? [rule] : undefined;
}

/** The base's leading `cd <dir> &&`, which a single command's rule has always looked past. */
const CD_FIRST = /^(?:cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*&&\s*)+/;
/** Builtins that change the shell for what follows (a variable, an alias, a trap, the folder) or run something else. */
const SHELL_CHANGERS = /^(?:export|declare|typeset|readonly|local|set|unset|shopt|setopt|hash|trap|alias|unalias|eval|exec|source|\.|builtin|command|enable|cd|pushd|popd)$/;
/** A pattern or a set as written: plain, or quoted whole, with nothing in it the shell expands. */
const LITERAL = /^(?:[^\s'"$`\\\u0001]+|'[^'$`\u0001]*'|"[^"$`\\\u0001]*")$/;
/** One character, plain or quoted whole: a delimiter. */
const ONE_CHAR = /^(?:[^\s'"$`\\\w]|'[^'$`]'|"[^"$`\\]")$/;
/**
  What each filter may be given, and nothing else (no file, no program, no long option):
  - head, tail: -n N, -c N (glued or apart), -N, -q
  - wc: -l -w -c -m, alone or together
  - sort: -r -n -u -f -b -h, alone or together; -k with a key (2, 2,3, 2n); -t with one character
  - uniq: -c -d -i -u, alone or together
  - cut: -d with one character; -f, -c, -b with a list of numbers (1,3-5); -s
  - tr: -d -s -c -C, alone or together, then one or two sets, each a literal
  - grep: -i -v -n -E -F -c -o -w -x -q -s, alone or together, then exactly one pattern, a literal, and nothing after it
*/
function strictFilter(x: Simple) {
  const [program, ...args] = x.words;
  if (!x.fed || !/^(?:head|tail|wc|sort|uniq|cut|tr|grep)$/.test(program ?? "")) return false;
  const cluster = (a: string, letters: string) => a.length > 1 && a.startsWith("-") && [...a.slice(1)].every((ch) => letters.includes(ch));
  const num = (a: string | undefined) => a !== undefined && /^\d+$/.test(a);
  const list = (a: string | undefined) => a !== undefined && /^[\d,-]+$/.test(a);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (program === "head" || program === "tail") {
      if (/^-\d+$/.test(a) || a === "-q" || /^-[nc]\d+$/.test(a)) continue;
      if ((a === "-n" || a === "-c") && num(args[i + 1])) i++;
      else return false;
    } else if (program === "wc") {
      if (!cluster(a, "lwcm")) return false;
    } else if (program === "sort") {
      if (cluster(a, "rnufbh")) continue;
      if (a === "-k" && /^\d+(?:\.\d+)?[bdfghinMRrV]*(?:,\d+(?:\.\d+)?[bdfghinMRrV]*)?$/.test(args[i + 1] ?? "")) i++;
      else if (a === "-t" && ONE_CHAR.test(args[i + 1] ?? "")) i++;
      else return false;
    } else if (program === "uniq") {
      if (!cluster(a, "cdiu")) return false;
    } else if (program === "cut") {
      if (a === "-s" || /^-[fcb][\d,-]+$/.test(a) || /^-d[^\s'"$`\\\w]$/.test(a)) continue;
      if (/^-[fcb]$/.test(a) && list(args[i + 1])) i++;
      else if (a === "-d" && ONE_CHAR.test(args[i + 1] ?? "")) i++;
      else return false;
    } else if (program === "tr") {
      if (cluster(a, "dscC")) continue;
      const sets = args.slice(i);
      return sets.length >= 1 && sets.length <= 2 && sets.every((w) => LITERAL.test(w) && !w.startsWith("-"));
    } else {
      // grep: its flags, then exactly one pattern and nothing after it.
      if (cluster(a, "ivnEFcowxqs")) continue;
      return i === args.length - 1 && LITERAL.test(a) && !a.startsWith("-");
    }
  }
  return program !== "tr" && program !== "grep";
}

/** The rule's label: the one command's rule. */
export function ruleFor(command: string): string | undefined {
  return ruleParts(command)?.join(", ");
}

/**
  What "Don't ask again for … this session" would allow for one command: a single plain command, named by its
  program (and subcommand, for git, npm and the like), after any leading `cd <dir> &&`. A
  compound command (&&, &, ;, |, a new line, redirects, substitutions) gets none, and neither
  does a shell or a wrapper that runs whatever follows it, so a rule can never carry something
  else along with it. Nor does one that starts by setting a variable (PATH, NODE_OPTIONS,
  GIT_EXTERNAL_DIFF can change what runs), nor a program that is one ($SHELL, %COMSPEC%), and the
  program is matched as written, so `./git` or `/tmp/x/npm` never passes for the `git` or `npm` a
  rule names. What a program is goes by its name in any case, with no folder and none of Windows's
  endings: a Mac's disk and Windows both find `BASH`, and `C:\Windows\System32\cmd.exe` is cmd.
  A bare `git.exe` is `git`, and the rule says so; one with a folder keeps it, as above.
*/
function ruleOne(command: string): string | undefined {
  const c = command.trim().replace(/^(?:cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*&&\s*)+/, "");
  if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(c)) return undefined;
  if (!c || /[&;|<>`\r\n]|\$\(/.test(c)) return undefined;
  const [first, ...rest] = shellWords(c);
  if (!first) return undefined;
  const path = first.replace(/["']/g, "");
  if (/[$%]/.test(path)) return undefined;
  const file = path.split(/[\\/]/).pop()?.toLowerCase() ?? "";
  const name = file.replace(ENDS_LIKE_A_PROGRAM, "");
  if (WRAPPERS.test(name) || SHELL_CHANGERS.test(name)) return undefined;
  const head = name !== file && !/[\\/]/.test(path) ? name : first;
  const whole = () => (commandRisk(c) === "high" ? undefined : [head, ...rest].join(" "));
  // An interpreter with nothing to run but what it's handed (alone, `-`, flags only) would run whatever comes next time.
  if (INTERPRETERS.test(name)) return rest.some((w) => w !== "-" && !w.startsWith("-")) ? whole() : undefined;
  if (SUB.test(name) && /^[-+]/.test(rest[0] ?? "")) {
    // `git -C app status` has no subcommand to name: the rule would be `git`, for every git command written that way.
    if (name === "git") return undefined;
    // The same goes for `make -j8 test` or `npm --prefix ui run build`, where a flag's value can't be told from a
    // subcommand, and `cargo +nightly test`: the rule is the whole command, which allows that one again and nothing else.
    return whole();
  }
  return SUB.test(name) && rest[0] ? `${head} ${rest[0]}` : head;
}

/** A letter as a pattern's compare: capitals and small ones the same, as a regular expression's `i` has it (no letter outside ASCII passes for one in it). */
const folded = (ch: string) => {
  const up = ch.toUpperCase();
  return up.length === 1 && (ch <= "\x7f" || up > "\x7f") ? up : ch;
};
/** One step of a pattern: a letter, one of anything, a star, and for `**` followed by a slash the folders before it, or none (`skip`, then `folders`). */
type GlobStep = { ch?: string; is: "letter" | "one" | "star" | "deep" | "skip" | "folders" };
/**
  A glob pattern as a check of a text (see globMatch). It keeps every place in the pattern the text so far can have led to, and reads the
  text once: as a regular expression, a pattern of a few stars tried every way to share out a long command, for minutes, with the engine
  held. `lines`: a star takes new lines too.
*/
function globOf(pattern: string, isPath = false, lines = false): (value: string) => boolean {
  const p = isPath ? pattern.replace(/\\/g, "/").trim() : pattern.trim();
  const steps: GlobStep[] = [];
  for (let i = 0; i < p.length; i++) {
    if (isPath && p.startsWith("**/", i)) {
      steps.push({ is: "skip" }, { is: "folders" });
      i += 2;
    } else if (isPath && p.startsWith("**", i)) {
      steps.push({ is: "deep" });
      i++;
    } else steps.push(p[i] === "*" ? { is: "star" } : p[i] === "?" ? { is: "one" } : { is: "letter", ch: folded(p[i]) });
  }
  // A star may take nothing, so the step after it is reached too. One reached already has had its own steps marked, so a pattern that is all stars costs no more.
  const reach = (at: Uint8Array, i: number) => {
    while (!at[i]) {
      at[i] = 1;
      const is = steps[i]?.is;
      if (is === "skip") at[i + 1] = 1;
      else if (is !== "star" && is !== "deep") return;
      i += is === "skip" ? 2 : 1;
    }
  };
  return (value) => {
    if (!p) return false;
    const v = isPath ? value.replace(/\\/g, "/").trim() : value.trim();
    let at = new Uint8Array(steps.length + 1);
    let next = new Uint8Array(steps.length + 1);
    reach(at, 0);
    for (const raw of v.split("")) {
      const ch = folded(raw);
      const any = lines || !/[\n\r\u2028\u2029]/.test(raw);
      const inFolder = isPath ? raw !== "/" : any;
      let alive = false;
      for (let i = 0; i < steps.length; i++) {
        if (!at[i]) continue;
        const { is, ch: letter } = steps[i];
        if (is === "letter" ? ch === letter : is === "one" && inFolder) reach(next, i + 1);
        else if (is === "star" ? inFolder : is === "deep" && any) reach(next, i);
        else if (is === "folders" && any) {
          next[i] = 1;
          if (raw === "/") reach(next, i + 1);
        } else continue;
        alive = true;
      }
      if (!alive) return false;
      [at, next] = [next, at];
      next.fill(0);
    }
    return at[steps.length] === 1;
  };
}

/** Matches a glob pattern (`**` across path separators, `*` single segment for paths or any chars for commands, `?` single char), capitals and small letters alike. */
export const globMatch = (pattern: string, value: string, isPath = false): boolean => globOf(pattern, isPath)(value);

/** Where the quote that opens at `i` is over, or -1 where nothing closes it. A `\"` stays inside double quotes, and a `\'` inside `$'…'`. */
function quoteEnd(text: string, i: number) {
  if (text[i] === "'" && text[i - 1] !== "$") return text.indexOf("'", i + 1) + 1 || -1;
  for (let k = i + 1; k < text.length; k++) {
    if (text[k] === "\\") k++;
    else if (text[k] === text[i]) return k + 1;
  }
  return -1;
}

/**
  A command, or a rule for one, with each run of spaces and tabs outside quotes as one space, as the shell reads them. From a quote
  nothing closes on it stands as written, since what is inside it can't be told: this is what an allow rule goes by too.
*/
function evened(text: string) {
  const t = text.trim();
  let out = "";
  for (let i = 0; i < t.length; ) {
    let end = i + 1;
    if (t[i] === "'" || t[i] === '"') end = quoteEnd(t, i);
    else if (t[i] === "\\") end = i + 2;
    else if (t[i] === " " || t[i] === "\t") {
      while (t[end] === " " || t[end] === "\t") end++;
      out += " ";
      i = end;
      continue;
    }
    if (end < 0) return out + t.slice(i);
    out += t.slice(i, end);
    i = end;
  }
  return out;
}

/** The options git takes before its command whose value is the next word. */
const GIT_TAKES = /^(?:-[Cc]|--(?:git-dir|work-tree|namespace|super-prefix|config-env|attr-source))$/;
/** What may stand before a command and isn't its name: the shell's own words, and variables set for it. */
const BEFORE = /^(?:\{|!|if|then|else|elif|do|while|until|[A-Za-z_]\w*\+?=[\s\S]*)$/;
/** Programs that run the command after them, and the options of theirs whose value is the next word; one that is a number is passed over anyway (nameAt). */
const RUNS_NEXT = /^(?:\S*[\\/])?(?:sudo|doas|env|nohup|time|command|exec|builtin|nice|timeout|xargs)$/;
const NEXT_TAKES = /^(?:-[ugCUDI]|--(?:user|group|chdir|unset|signal))$/;

/** Where a part's own command begins: after the shell's words, the variables set for it, and a program that only runs it (`sudo -u me`, `timeout 30`). */
function nameAt(words: string[]) {
  let i = 0;
  for (let runs = false; i < words.length; i++) {
    const w = words[i];
    if (RUNS_NEXT.test(w)) runs = true;
    else if (runs && w.startsWith("-")) i += NEXT_TAKES.test(w) ? 1 : 0;
    else if (!BEFORE.test(w) && !(runs && /^\d+(?:\.\d+)?[smhd]?$/.test(w))) return i;
  }
  return 0;
}

/** A part's words as a deny or ask rule names the command: what stands before it left out, and git's own options before its command, `-c alias.x=…` too, which plainGit leaves to be read. */
function named(words: string[]) {
  const out: string[] = [];
  for (let i = nameAt(words); i < words.length; i++) {
    out.push(words[i]);
    if (!/(?:^|[\\/])git(?:\.exe)?$/i.test(words[i])) continue;
    let k = i + 1;
    while (words[k]?.startsWith("-")) k += GIT_TAKES.test(words[k]) ? 2 : 1;
    // Options and no command after them: the rest are that git's, so they stay as they are.
    if (k >= words.length) return [...out, ...words.slice(i + 1)].join(" ");
    i = k - 1;
  }
  return out.join(" ");
}

/** What the shell runs inside double quotes: each `$(…)` and backtick pair, or all that is left where nothing closes it. */
function runInside(quoted: string): string[] {
  const out: string[] = [];
  const text = quoted.slice(1, -1);
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === "`") {
      const end = text.indexOf("`", i + 1);
      out.push(text.slice(i + 1, end < 0 ? undefined : end));
      i = end < 0 ? text.length : end;
    } else if (text[i] === "$" && text[i + 1] === "(") {
      let deep = 1;
      let k = i + 2;
      for (; k < text.length && deep; k++) {
        if (text[k] === "\\") k++;
        else if (text[k] === "(") deep++;
        else if (text[k] === ")") deep--;
      }
      out.push(text.slice(i + 2, deep ? undefined : k - 1));
      i = k - 1;
    }
  }
  return out;
}

/**
  The commands a text runs, for the rules that hold one back: split at what ends a command outside quotes (`;`, `&&`, `|`, a new line,
  brackets, a backtick) and with what double quotes run inside them (runInside), each as its words with one space between (`text`) and as named() has it. Unlike parseShell it reads any
  text: where it can't be sure it splits, which can only make such a rule meet more.
*/
function commandsIn(command: string): { text: string; named: string }[] {
  const text = withoutTexts(command);
  const parts: string[][] = [[]];
  const inside: string[] = [];
  let word = "";
  const end = () => {
    if (word) parts[parts.length - 1].push(word);
    word = "";
  };
  for (let i = 0; i < text.length; ) {
    const ch = text[i];
    const quoted = ch === "'" || ch === '"' ? quoteEnd(text, i) : -1;
    const joined = ch === "\\" ? /^\\\r?\n/.exec(text.slice(i, i + 3)) : null;
    // `2>&1`, `&>` and `>|` are one arrow each.
    const arrow = (ch === "&" && (/[<>]/.test(text[i - 1] ?? "") || text[i + 1] === ">")) || (ch === "|" && text[i - 1] === ">");
    let to = i + 1;
    if (quoted > 0) {
      word += text.slice(i, (to = quoted));
      if (ch === '"') inside.push(...runInside(text.slice(i, to)));
    }
    else if (joined) to = i + joined[0].length;
    else if (ch === "\\") word += text.slice(i, (to = i + 2));
    else if (ch === "#" && !word) to = text.indexOf("\n", i) < 0 ? text.length : text.indexOf("\n", i);
    else if (ch === " " || ch === "\t") end();
    else if (/[;&|\r\n()`]/.test(ch) && !arrow) {
      end();
      parts.push([]);
    } else word += ch;
    i = to;
  }
  end();
  return [...parts.filter((words) => words.length).map((words) => ({ text: words.join(" "), named: named(words) })), ...inside.flatMap(commandsIn)];
}

const STRICT: Record<PermissionRule["action"], number> = { allow: 0, ask: 1, deny: 2 };

/**
  Evaluates a last-match-wins glob permission matrix (`allow` / `ask` / `deny`) against a tool
  request's command and/or file path. Returns the last matching rule, or null if none matched.
  A command is read whole, and then each command in it on its own (commandsIn), where a deny or ask rule can only make the answer
  stricter: `git push*` meets the second half of `cd app && git  push`, and an allow rule never lets by what it didn't cover whole.
*/
export function evaluatePermissionMatrix(
  rules: readonly PermissionRule[],
  target: { command?: string; path?: string },
): { action: PermissionRule["action"]; rule: PermissionRule } | null {
  const { command, path } = target;
  const even = command !== undefined && rules.some((r) => r.kind === "command") ? evened(command) : undefined;
  const parts = command !== undefined && even !== undefined ? commandsIn(command) : [];
  const read = rules.map((rule) => {
    if (rule.kind === "path") {
      const whole = path !== undefined && globMatch(rule.pattern, path, true);
      return { rule, whole, part: () => whole };
    }
    if (rule.kind !== "command" || command === undefined || even === undefined) return { rule, whole: false, part: () => false };
    const pattern = evened(rule.pattern);
    const whole = globMatch(rule.pattern, command) || globMatch(pattern, even);
    // An allow rule that spells the whole command out is about each part of it, and with one part the whole is that part.
    const each = whole && (parts.length === 1 || (rule.action === "allow" && !/[*?]/.test(pattern)));
    const fits = globOf(pattern, false, rule.action !== "allow");
    return { rule, whole, part: (p: (typeof parts)[number]) => each || fits(p.text) || (rule.action !== "allow" && fits(p.named)) };
  });
  let matched = read.findLast((x) => x.whole)?.rule ?? null;
  for (const p of parts) {
    const rule = read.findLast((x) => x.part(p))?.rule;
    if (rule && STRICT[rule.action] > (matched ? STRICT[matched.action] : 0)) matched = rule;
  }
  return matched ? { action: matched.action, rule: matched } : null;
}
