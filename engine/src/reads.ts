/*
  Whether a command only reads: the one check a level is decided by, on every tool (Read only on each, Auto's and Reviewer decides'
  shortcuts, what an ACP agent or OpenCode asks). A command is let by for its shape, never for having nothing bad found in it: two
  reviews got past checks that looked for what writes. So each word must be one the shell hands on as written, each program must be
  in the list below, and each of its flags in that program's own list. awk, sed and jq are languages, so only a few whole forms of a
  program in them are known. Everything else counts as one that may write: a reader refused costs a sentence, a writer that slips by
  breaks what the level says.

  Three rules keep a wrong guess about a program from mattering. A space is a space, a tab or a new line, as the shells have it, and
  any other odd character refuses the line. A word that starts with - is one of the program's own flags on its list wherever it
  stands, so a value never starts with one: whichever flag takes the next word, no other can hide behind it. And a letter whose
  value is glued to it is on the list as one only where every version of the program reads it so.

  What isn't seen here: what a program does by the person's own settings (a pager or a diff driver of their ~/.gitconfig), whether a word
  names a key or leaves the project (acp.ts outsideWord, risk.ts namesSecret), and a program of that name that isn't the usual one.
*/
import { lstatSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { programsOf } from "./own-git.ts";
import { gitTrusted } from "./providers/claude-trust.ts";
import { branchLists, intoGit } from "./risk.ts";

/** A word as the program gets it. `filled`: a variable is in it, so its text isn't known. `glob`: names of files take its place; `front` where they start the word. `home`: it starts with the ~ the shell fills in. */
type Word = { text: string; filled: boolean; glob: boolean; front: boolean; home: boolean };
type Simple = Word[];

/** Longer than any read an agent writes, and long enough to make the check itself slow. */
const LONGEST = 10_000;
/** What no shell and no program needs in a reading command, quoted or not: a zero ends the line for some, \r is a new line to others. */
const ODD = /[\u0000-\u0008\u000b-\u001f\u007f]/;
/** By hand: a pattern for the end tries every run of spaces in the line. */
function trimmed(s: string) {
  let from = 0;
  let to = s.length;
  while (from < to && " \t\n".includes(s[from])) from++;
  while (to > from && " \t\n".includes(s[to - 1])) to--;
  return s.slice(from, to);
}
/** The script a login shell is handed whole: one quoted text, or one bare word (`sh -c cd x` runs a bare cd, and x is only its name). */
const script = (s: string) => trimmed(trimmed(s).replace(/^(?:\/bin\/)?(?:ba|z)?sh[ \t]+-l?c[ \t]+(?:'([^']*)'|"([^"\\$`]*)"|([\w.-]+))$/, (_, a?: string, b?: string, c?: string) => a ?? b ?? c ?? ""));

/** The commands of a line and what joins them, or undefined where a word, a join or a redirect isn't one known to be harmless. */
function lineOf(command: string): { commands: Simple[]; joins: string[] } | undefined {
  // Comment lines of plain words before the first command.
  if (command.length > LONGEST || ODD.test(command)) return undefined;
  const s = script(command.replace(/^(?:[ \t]*#[\w ,.:/-]*\n)+/, ""));
  const commands: Simple[] = [[]];
  const joins: string[] = [];
  const join = (by: string) => {
    joins.push(by);
    commands.push([]);
  };
  let i = 0;
  /** A variable by its bare name, `$name` or `${name}`, that no letter after it changes: zsh reads `$f:s/a/b/` and `$f[1]` as more. */
  const variable = (): boolean => {
    const m = /^\$(?:[A-Za-z_]\w*|\{[A-Za-z_]\w*\})(?![[:])/.exec(s.slice(i));
    if (!m) return false;
    i += m[0].length;
    return true;
  };
  const word = (): Word | undefined => {
    const w: Word = { text: "", filled: false, glob: false, front: false, home: false };
    const from = i;
    while (i < s.length && !/[ \t\n;&|<>]/.test(s[i])) {
      const ch = s[i];
      if (ch === "'") {
        const end = s.indexOf("'", i + 1);
        // A \ before the quote that ends the text keeps it open in fish, up to the next one.
        if (end < 0 || (s[end - 1] === "\\" && s.includes("'", end + 1))) return undefined;
        w.text += s.slice(i + 1, end);
        i = end + 1;
      } else if (ch === '"') {
        for (i++; s[i] !== '"'; ) {
          if (i >= s.length || s[i] === "`") return undefined;
          if (s[i] === "$") {
            // A $ that ends the text, or stands before what names no variable, is itself (`"TODO$"`, `"a$|b"`).
            if (/^\$(?=["|) /.,:;%\]\\])/.test(s.slice(i))) w.text += s[i++];
            else if (variable()) w.filled = true;
            else return undefined;
          } else if (s[i] === "\\") {
            // Kept as written before most letters, and dropped before a quote or itself. Before $, ` and a new line it changes what is read.
            if (!s[i + 1] || /[$`\n]/.test(s[i + 1])) return undefined;
            w.text += /["\\]/.test(s[i + 1]) ? s[i + 1] : s.slice(i, i + 2);
            i += 2;
          } else w.text += s[i++];
        }
        i++;
      } else if (ch === "$") {
        if (!variable()) return undefined;
        w.filled = true;
      } else if (/[*?^#]/.test(ch) && (ch !== "#" || i > from)) {
        // zsh with its extended patterns on reads ^ and # as patterns too.
        w.glob = true;
        // Nothing before it but empty quotes: what it becomes starts the word as well (`sort ""*`).
        w.front ||= w.text === "";
        w.text += ch;
        i++;
      } else if (/[\w./,:@%+-]/.test(ch) || (ch === "~" && (i > from ? w.text !== "" && !/[:=]/.test(s[i - 1]) : /^~(?:\/|(?=[ \t\n;&|<>]|$))/.test(s.slice(i)))) || (ch === "=" && w.text !== "")) {
        w.home ||= ch === "~" && i === from;
        w.text += ch;
        i++;
      } else {
        // `stash@{0}` and `@{u}`, which no shell writes out; and find's \( and \), each a word of its own.
        const at = /^\{[\w-]+\}/.exec(s.slice(i));
        if (at && s[i - 1] === "@" && i > from) {
          w.text += at[0];
          i += at[0].length;
        } else if (i === from && /^\\[()!](?=[ \t\n])/.test(s.slice(i))) {
          w.text = s[i + 1];
          i += 2;
          return w;
        } else if (i === from && /^[[\]!](?=[ \t\n;&|]|$)/.test(s.slice(i))) {
          w.text = ch;
          i++;
          return w;
        } else return undefined;
      }
    }
    return i > from ? w : undefined;
  };
  while (i < s.length) {
    const rest = s.slice(i);
    const spare = /^(?:[12]?>[ \t]*\/dev\/null|2>&1|1>&2|>&2)(?=[ \t\n;&|]|$)/.exec(rest);
    if (spare && (i === 0 || /[ \t\n;|&]/.test(s[i - 1]) || spare[0][0] === ">")) i += spare[0].length;
    else if (/^[ \t]/.test(rest)) i++;
    else if (/^(?:&&|\|\|)/.test(rest)) {
      join(rest.slice(0, 2));
      i += 2;
    } else if (/^[;|\n]/.test(rest)) {
      join(rest[0]);
      i++;
    } else if (/^<[ \t]*[^<>&( \t\n]/.test(rest)) {
      i++;
      while (/[ \t]/.test(s[i])) i++;
      const from = word();
      // bash opens a connection for a name under /dev/tcp.
      if (!from || from.filled || from.glob || (from.text.startsWith("/dev") && from.text !== "/dev/null")) return undefined;
    } else {
      const w = word();
      if (!w) return undefined;
      commands.at(-1)!.push(w);
    }
  }
  // An end with nothing after it (`ls;`, a last new line); nothing between two joins, or after | or &&, isn't a command.
  while (commands.length > 1 && !commands.at(-1)!.length && /^[;\n]$/.test(joins.at(-1)!)) {
    commands.pop();
    joins.pop();
  }
  return commands.every((c, at) => c.length > 0 || (joins[at] === "\n" && commands.length > 1)) ? { commands: commands.filter((c) => c.length), joins: joins.filter((_, at) => commands[at].length) } : undefined;
}

/**
  Whether a program's words are flags of its list and names. `alone`: a short flag, or a cluster of them. `takes`: one whose value is
  glued to it or the next word, in every version of the program; `digits` the same where only a number may be glued. `maybe`: one
  whose value may be left out, so it is only ever a number glued to it, never the next word (git's -M). `long`: a long one, whole,
  with `=value` where it says so; `longTakes` one whose value may be the next word too. `own`: a program that doesn't read clusters
  as getopt does, so a flag with a value stands alone. `most`: how many names it may have, for one that writes the next. A word that
  starts with - and isn't in the list is refused wherever it stands, after a flag that takes it as well.
*/
type Flags = { alone?: string; takes?: string; digits?: string; maybe?: string; long?: string; longTakes?: string; most?: number; number?: boolean; own?: boolean };
function flagsIn(args: string[], f: Flags): string[] | undefined {
  const names: string[] = [];
  const before = f.own || !f.alone ? "" : `[${f.alone}]*`;
  const some = (letters: string | undefined, re: (l: string) => string) => (letters ? new RegExp(re(letters), "s") : undefined);
  const short = some((f.alone ?? "") + (f.number ? "0-9" : ""), (l) => `^-[${l}]+$`);
  const glued = some(f.takes, (l) => `^-${before}[${l}](.*)$`);
  const digits = some(f.digits, (l) => `^-${before}[${l}](\\d*)$`);
  const maybe = some(f.maybe, (l) => `^-[${l}](?:\\d+%?)?$`);
  const long = some(f.long, (l) => `^--(?:${l})$`);
  const longTakes = some(f.longTakes, (l) => `^--(?:${l})(=.*)?$`);
  for (let i = 0; i < args.length; i++) {
    const w = args[i];
    // A Mac's own programs stop reading flags at the first name, and take the next word for a second one (`uniq a.txt -k` writes it).
    if (f.most !== undefined && names.length && w.startsWith("-")) return undefined;
    if (w === "--") {
      // What follows is a name to most of them, not to all, so it may not look like a flag.
      if (args.slice(i + 1).some((x) => x.startsWith("-"))) return undefined;
      names.push(...args.slice(i + 1));
      break;
    }
    if (!w.startsWith("-") || w === "-") names.push(w);
    else if (short?.test(w) || maybe?.test(w) || long?.test(w)) continue;
    else {
      const m = w.startsWith("--") ? longTakes?.exec(w) : (digits?.exec(w) ?? glued?.exec(w));
      if (!m) return undefined;
      // Its value is the next word.
      if (!m[1] && (++i >= args.length || args[i].startsWith("-"))) return undefined;
    }
  }
  return names.length <= (f.most ?? Infinity) ? names : undefined;
}
/** git's commands where a second name changes something, so a pattern, which may become several, is no name there. */
const GIT_ONE_NAME = /^(?:config|remote|branch|tag|stash|reflog|worktree)$/;
const flags = (f: Flags) => (args: string[]) => flagsIn(args, f) !== undefined;

/** Programs none of whose flags writes, so a variable or a pattern that starts a word can't make one do it. Their flags, all the same. */
const FREE: Record<string, Flags> = {
  ls: { alone: "A-Za-z1@%,", long: "all|almost-all|color(?:=\\w+)?|human-readable|recursive|reverse|sort=\\w+|time=\\w+|time-style=.*|group-directories-first|directory|full-time|classify|size|inode|no-group" },
  cat: { alone: "benstuvAET", long: "number|show-all|show-ends|show-tabs|squeeze-blank" },
  head: { alone: "qvz", takes: "nc", number: true, longTakes: "lines|bytes", long: "quiet|verbose" },
  tail: { alone: "qvzrfF", takes: "ncb", number: true, longTakes: "lines|bytes", long: "quiet|verbose" },
  wc: { alone: "clmwL", long: "lines|words|bytes|chars|max-line-length" },
  stat: { alone: "FLlnqrsx", takes: "fct", longTakes: "format|printf", long: "terse|dereference|file-system" },
  du: { alone: "aAcghHkLlmnPrsxh", takes: "dIBt", longTakes: "max-depth|exclude|threshold", long: "summarize|human-readable|total|all|apparent-size" },
  df: { alone: "abgHhiklmnPT", long: "human-readable|total" },
  nl: { alone: "p", takes: "bdfhilnsvw" },
  basename: { alone: "a", takes: "s" },
  dirname: {},
  realpath: { alone: "qesm", long: "relative-to=.*" },
  readlink: { alone: "fnemqsvz" },
  echo: { alone: "neE" },
  pwd: { alone: "LP" },
};
/**
  What reads its names and its flags' values alone, each word known. Not here, because a flag or a second name of theirs writes and
  they read their flags their own way: xxd (`-ps a b` is a dump of a into b) and tree (`-Po x out` writes out).
*/
const LISTED: Record<string, Flags> = {
  grep: { alone: "EFGPacHhilLnoqRrSsvwxI", takes: "ef", digits: "ABCm", number: true, longTakes: "file|include|exclude|exclude-dir|max-count|context|after-context|before-context|regexp", long: "color(?:=\\w+)?|colour(?:=\\w+)?|line-number|ignore-case|count|files-with-matches|files-without-match|only-matching|extended-regexp|fixed-strings|basic-regexp|perl-regexp|word-regexp|line-regexp|recursive|no-messages|with-filename|no-filename|invert-match|quiet|silent|text|dereference-recursive" },
  rg: {
    alone: "nNilcvwxFSsoHhuUpLaP.0qI", takes: "gtTer", digits: "ABCmjdM", longTakes: "glob|iglob|type|type-not|max-count|max-depth|context|after-context|before-context|replace|max-columns|sort|sortr|color|regexp|threads|context-separator",
    long: "files|files-with-matches|files-without-match|line-number|no-line-number|ignore-case|smart-case|case-sensitive|hidden|no-hidden|no-ignore|no-ignore-vcs|no-config|count|count-matches|only-matching|word-regexp|line-regexp|fixed-strings|multiline|multiline-dotall|pcre2|json|stats|heading|no-heading|with-filename|no-filename|column|vimgrep|trim|follow|text|null|invert-match|quiet|type-list|no-messages|pretty|passthru",
  },
  sort: { alone: "bdfghinrRuVMcCsz", takes: "kt", longTakes: "key|field-separator", long: "reverse|numeric-sort|unique|human-numeric-sort|ignore-case|version-sort|general-numeric-sort|month-sort|stable|check|ignore-leading-blanks|dictionary-order" },
  uniq: { alone: "cdiu", digits: "fs", long: "count|repeated|unique|ignore-case", most: 1 },
  cut: { alone: "nsw", takes: "bcdf", longTakes: "delimiter|fields|characters|bytes|output-delimiter", long: "complement|only-delimited" },
  tr: { alone: "cCdsu" },
  // Not -r: it walks through links, which the check of where a read goes doesn't follow for it.
  diff: { alone: "abBcdeEiNpqstTuwy", takes: "Ix", digits: "UCW", number: true, longTakes: "unified|exclude|width|ignore-matching-lines|label", long: "unified|brief|ignore-all-space|ignore-space-change|ignore-blank-lines|ignore-case|side-by-side|color(?:=\\w+)?|new-file|text|strip-trailing-cr|suppress-common-lines|minimal|report-identical-files" },
  cmp: { alone: "blsxz", digits: "n" },
  comm: { alone: "123i" },
  paste: { alone: "s", takes: "d" },
  fold: { alone: "bs", digits: "w" },
  rev: {},
  tac: {},
  column: { alone: "tx", takes: "cs" },
  file: { alone: "bhiILkN", takes: "f", long: "mime|mime-type|mime-encoding|brief|dereference|no-dereference" },
  shasum: { alone: "bt", digits: "a" },
  sha256sum: { alone: "bt" },
  md5: { alone: "qr" },
  md5sum: { alone: "bt" },
  cksum: {},
  od: { alone: "abcdhosxv", takes: "AjNt" },
  hexdump: { alone: "bcCdovx", takes: "ns" },
  seq: { alone: "w", takes: "fst" },
  uname: { alone: "amnoprsv" },
  whoami: { most: 0 },
  id: { alone: "Ggnpru" },
  true: { most: 0 },
  false: { most: 0 },
  which: { alone: "as" },
  type: { alone: "apt" },
  sleep: { most: 1 },
};

/**
  The flags `git log`, `diff`, `show` and the others that print changes may have. Never --output, --ext-diff, --textconv or
  --show-signature, which write a file or run a program. git takes -M, -C and -U for whole without a value, and once took the
  --output after them for a flag of its own while this list took it for theirs.
*/
const DIFF: Flags = {
  alone: "puswbazWRqiEFPcmtgr", takes: "SGL", digits: "n", maybe: "MCU", number: true, own: true,
  longTakes: "since|after|until|before|author|committer|grep|max-count|skip|diff-filter|unified|date|inter-hunk-context|stat|find-renames|format|pretty|word-diff-regex|glob|exclude|find-object",
  long: "stat|numstat|shortstat|dirstat|name-only|name-status|cached|staged|merge-base|oneline|graph|all|decorate(?:=\\w+)?|no-decorate|color(?:=\\w+)?|no-color|patch|no-patch|patch-with-stat|raw|summary|compact-summary|word-diff(?:=\\w+)?|color-words|ignore-all-space|ignore-space-change|ignore-space-at-eol|ignore-blank-lines|ignore-cr-at-eol|find-renames|find-copies|find-copies-harder|no-renames|no-ext-diff|no-textconv|abbrev(?:=\\d+)?|no-abbrev|abbrev-commit|no-abbrev-commit|pretty|follow|merges|no-merges|first-parent|reverse|relative(?:=.*)?|full-index|binary|function-context|check|exit-code|quiet|topo-order|date-order|author-date-order|left-right|left-only|right-only|cherry-pick|cherry-mark|cherry|tags(?:=.*)?|branches(?:=.*)?|remotes(?:=.*)?|no-index|minimal|patience|histogram|diff-algorithm=\\w+|text|no-prefix|parents|children|boundary|simplify-by-decoration|full-history|regexp-ignore-case|extended-regexp|fixed-strings|perl-regexp|invert-grep|all-match|walk-reflogs|submodule(?:=\\w+)?|ignore-submodules(?:=\\w+)?|root|count|objects|no-notes|no-mailmap|source|no-walk|max-parents=\\d+|min-parents=\\d+",
};
/** A commit's own signature is checked by a program the settings name, for these letters of a format, `%+G?` too, and for a ref's `signature` to show or sort by. */
const signed = (args: string[]) => args.some((w) => /%[-+ ]?G/.test(w));
const refSigned = (args: string[]) => signed(args) || args.some((w) => /signature/i.test(w));
const STATUS: Flags = { alone: "sbvzu", long: "short|branch|porcelain(?:=\\w+)?|untracked-files(?:=\\w+)?|ignored(?:=\\w+)?|long|show-stash|no-renames|ahead-behind|no-ahead-behind|verbose" };
const GIT: Record<string, Flags | ((args: string[]) => boolean)> = {
  status: (a) => flagsIn(a.filter((w) => !/^-u(?:no|normal|all)$/.test(w)), STATUS) !== undefined,
  // Not whatchanged: git lets an alias of a repository's take the place of a command it is dropping.
  ...Object.fromEntries(["diff", "log", "show", "rev-list", "shortlog"].map((s) => [s, (a: string[]) => !signed(a) && flagsIn(s === "shortlog" ? a.filter((w) => !/^-(?:sn|ns|s|n|e|sne)$|^--(?:summary|numbered|email|group=\w+)$/.test(w)) : a, DIFF) !== undefined])),
  blame: { alone: "wltsefnpbc", takes: "LS", maybe: "MC", own: true, longTakes: "date|since|ignore-rev", long: "porcelain|line-porcelain|incremental|show-email|show-name|show-number|root|abbrev=\\d+|reverse|first-parent" },
  "ls-files": { alone: "cdmoisuztv", takes: "xX", longTakes: "exclude", long: "cached|deleted|modified|others|exclude-standard|stage|full-name|error-unmatch|eol|deduplicate|ignored|directory|unmerged|abbrev(?:=\\d+)?" },
  "rev-parse": { alone: "q", long: "short(?:=\\d+)?|abbrev-ref(?:=\\w+)?|verify|quiet|show-toplevel|show-prefix|show-cdup|git-dir|git-common-dir|absolute-git-dir|is-inside-work-tree|is-inside-git-dir|is-bare-repository|is-shallow-repository|symbolic-full-name|show-superproject-working-tree|show-object-format|all|branches|tags|remotes" },
  grep: { alone: "nilLcwvEFPGhHoqrIpWaz", takes: "e", digits: "ABCm", number: true, longTakes: "max-depth|max-count|threads", long: "count|heading|break|untracked|cached|name-only|files-with-matches|files-without-match|line-number|column|ignore-case|word-regexp|fixed-strings|extended-regexp|perl-regexp|basic-regexp|only-matching|invert-match|quiet|text|and|or|not|all-match|show-function|function-context|full-name|no-index|exclude-standard|recursive|no-recursive|color(?:=\\w+)?|no-color|null" },
  // Not --dirty, which writes the index back, whatever git was told of locks.
  describe: { longTakes: "match|exclude|candidates", long: "tags|always|long|abbrev=\\d+|exact-match|contains|all|first-parent" },
  "cat-file": { alone: "tspe" },
  "ls-tree": { alone: "rtdlz", long: "name-only|name-status|object-only|long|full-tree|full-name|abbrev(?:=\\d+)?" },
  "merge-base": { alone: "a", long: "is-ancestor|all|fork-point|octopus|independent" },
  "name-rev": { long: "name-only|tags|all|always|no-undefined" },
  "for-each-ref": (a) => !refSigned(a) && flagsIn(a, { longTakes: "format|sort|count|contains|no-contains|merged|no-merged|points-at", long: "ignore-case|omit-empty" }) !== undefined,
  "show-ref": { alone: "sdq", long: "tags|heads|branches|head|hash(?:=\\d+)?|verify|dereference|quiet|abbrev(?:=\\d+)?" },
  "count-objects": { alone: "vH", long: "verbose|human-readable" },
  cherry: { alone: "v" },
  "diff-tree": (a) => !signed(a) && flagsIn(a, DIFF) !== undefined,
  branch: (a) => !refSigned(a) && branchLists(a),
  // Only what lists: a name alone makes a tag, and `reflog expire`, `stash drop` and the rest are commands of their own.
  tag: (a) => !a.length || (!refSigned(a) && (a[0] === "-l" || a[0] === "--list" || a.every((w) => /^-n\d*$|^--(?:sort|format)=/.test(w))) && flagsIn(a, { alone: "ln", number: true, longTakes: "sort|format|contains|no-contains|points-at|merged|no-merged", long: "list|ignore-case" }) !== undefined),
  reflog: (a) => !signed(a) && (a[0] === "show" ? flagsIn(a.slice(1), DIFF) !== undefined : flagsIn(a, DIFF)?.length === 0),
  stash: (a) => (a[0] === "list" || a[0] === "show") && !signed(a) && flagsIn(a.slice(1), DIFF) !== undefined,
  remote: (a) => !a.length || (a.length === 1 && /^(?:-v|--verbose)$/.test(a[0])) || (a.length === 2 && a[0] === "get-url" && !a[1].startsWith("-")),
  worktree: (a) => a[0] === "list" && a.slice(1).every((w) => /^(?:--porcelain|-v|--verbose|-z)$/.test(w)),
  config: (a) => {
    const say = a.filter((w) => !/^--(?:local|show-origin|show-scope|name-only|null)$|^-z$/.test(w));
    if (say.length === 1) return /^(?:-l|--list)$/.test(say[0]) || /^[A-Za-z][\w.-]*\.[\w.-]+$/.test(say[0]);
    return say.length === 2 && /^--(?:get|get-all|get-regexp)$/.test(say[0]) && !say[1].startsWith("-");
  },
};
GIT.annotate = GIT.blame;

/** `git` with its reading commands. Before the command only what changes nothing, and `-C` into a folder below, which is never git's own. */
function gitReads(args: string[]): boolean {
  const { at, into } = gitFront(args);
  if (!into.every(below)) return false;
  const [sub, ...rest] = args.slice(at);
  if (sub === "--version") return at === 0 && !rest.length;
  const known = sub !== undefined && Object.hasOwn(GIT, sub) ? GIT[sub] : undefined;
  return known !== undefined && (typeof known === "function" ? known(rest) : flagsIn(rest, known) !== undefined);
}
/** Where git's command stands in its words, and the folders `-C` takes it into before it. */
function gitFront(args: string[]) {
  const into: string[] = [];
  let at = 0;
  for (; /^--no-(?:pager|optional-locks)$/.test(args[at] ?? "") || args[at] === "-C"; at++) if (args[at] === "-C") into.push(args[++at] ?? "");
  return { at, into };
}
/** A folder below the one it is named from, never git's own: no way up, nothing from the root or home. */
const below = (p: string) => p !== "" && !/^[-/~]/.test(p) && !p.split("/").includes("..") && !intoGit(p);

/** find: folders first, then tests that only look, each with its value. */
const FIND_ALONE = /^(?:-not|!|-a|-and|-o|-or|\(|\)|-print|-print0|-empty|-prune|-depth|-d|-true|-false|-readable|-executable|-writable)$/;
const FIND_TAKES = /^-(?:i?name|i?path|i?wholename|i?regex|regextype|type|maxdepth|mindepth|mtime|mmin|ctime|cmin|atime|amin|newer|size|user|group|perm|links|inum)$/;
function findReads(args: string[]): boolean {
  let i = 0;
  while (/^-[HLPEsx]+$/.test(args[i] ?? "")) i++;
  while (i < args.length && !/^[-!()]/.test(args[i])) i++;
  for (; i < args.length; i++) {
    if (FIND_ALONE.test(args[i])) continue;
    // A value that starts with - is one of a time or a size (-mtime -7); any other could be read as the next test.
    const count = /^-(?:size|links|inum|[mca](?:time|min))$/.test(args[i]);
    if (!FIND_TAKES.test(args[i]) || args[++i] === undefined || (args[i].startsWith("-") && !(count && /^-\d+[a-zA-Z]?$/.test(args[i])))) return false;
  }
  return true;
}

/** sed: -n and lines to print by their numbers (`10,20p`, `5p;$p`), nothing else of its language. */
const SED = /^(?:\d+|\$)(?:,\+?(?:\d+|\$))?p(?:;(?:\d+|\$)(?:,\+?(?:\d+|\$))?p)*$/;
function sedReads(args: string[]): boolean {
  let i = 0;
  let quiet = false;
  while (/^-(?:n|E|r|nE|En)$/.test(args[i] ?? "")) quiet = /n/.test(args[i++]) || quiet;
  if (/^-n?e$/.test(args[i] ?? "")) quiet = /n/.test(args[i++]) || quiet;
  return quiet && SED.test(args[i] ?? "") && args.slice(i + 1).every((w) => !w.startsWith("-"));
}

/** awk: lines by number, by how many fields or by a field against a number, and `{print …}` of fields, counts and plain text. */
const CMP = String.raw`(?:NR|FNR|NF|\$\d+|\$NF)[ \t\n]*(?:==|!=|<=|>=|<|>)[ \t\n]*\d+(?:\.\d+)?`;
const ITEM = String.raw`(?:\$\d+|\$NF|NR|FNR|NF|"[^"\\]*")`;
const COND = String.raw`${CMP}(?:[ \t\n]*(?:&&|\|\|)[ \t\n]*${CMP})*`;
const AWK = new RegExp(String.raw`^[ \t\n]*(?:${COND}|(?:${COND}[ \t\n]*)?\{[ \t\n]*print(?:[ \t\n]*${ITEM})?(?:[ \t\n]*,[ \t\n]*${ITEM}|[ \t\n]*${ITEM})*[ \t\n]*;?[ \t\n]*\})[ \t\n]*$`);
function awkReads(args: string[]): boolean {
  let i = 0;
  if (args[i] === "-F") i += /^(?:[^-]|\\t|\\\|)$/.test(args[i + 1] ?? "") ? 2 : 0;
  else if (/^-F(?:.|\\t|\\\|)$/.test(args[i] ?? "")) i++;
  // A name with = in it sets a variable, and gawk opens a connection for one under /inet.
  return (args[i] ?? "").length < 500 && AWK.test(args[i] ?? "") && args.slice(i + 1).every((w) => !w.startsWith("-") && !w.includes("=") && !w.startsWith("/inet"));
}

/** jq: a path into the document, and a few words that count or list. Its other words read the environment and other files. */
function jqReads(args: string[]): boolean {
  let i = 0;
  while (/^(?:-[rcSesajCM]+|--(?:raw-output|compact-output|sort-keys|slurp|exit-status|tab|join-output))$/.test(args[i] ?? "")) i++;
  const filter = args[i];
  // jq takes a word that starts with - for its flags wherever it stands: `-first x` runs the program in x.
  if (filter === undefined || filter.startsWith("-") || !/^[\w.[\]"|, :-]*$/.test(filter)) return false;
  const words = filter.replace(/"[^"]*"/g, "").match(/(?<![\w.])[A-Za-z_]\w*/g) ?? [];
  return words.every((w) => /^(?:keys|length|type|values|first|last|add|unique|sort|reverse|to_entries|flatten|not|true|false|null)$/.test(w)) && args.slice(i + 1).every((w) => !w.startsWith("-"));
}

/** `test` and `[`: one question of a file or of two words. zsh and bash work out a number that is written as code (`a[$(x)] -eq 0`), so numbers aren't known here. */
function testReads(args: string[]): boolean {
  const a = args[0] === "!" ? args.slice(1) : args;
  const word = (w: string | undefined) => w !== undefined && /^[\w./@:+,-]*$/.test(w);
  return (a.length === 2 && /^-[edfrwxsLhnz]$/.test(a[0]) && word(a[1])) || (a.length === 3 && /^(?:=|!=)$/.test(a[1]) && word(a[0]) && word(a[2]));
}

/**
  printf: text and plain numbers, each % one of the few known. bash and zsh put how much was printed into the variable `%n` names, and
  zsh works out what a number format is given: either sets PATH, and the next command is one of the project's (`printf 'abcd%n' PATH; ls`
  ran 4/ls, seen on bash 3.2 and zsh 5.9).
*/
function printfReads(args: string[]): boolean {
  const [format, ...rest] = args;
  if (format === undefined || format.startsWith("-") || args.some((w) => /[`$[]/.test(w)) || /\\(?:[0-7]{2}|[xuU])/.test(format)) return false;
  const kinds = [...format.replaceAll("%%", "").matchAll(/%[-+ #0]*\d*(?:\.\d*)?(.?)/gs)].map((m) => m[1]);
  return kinds.every((k) => /^[sbcqdiuoxXeEfgG]$/.test(k)) && (kinds.every((k) => /^[sbcq]$/.test(k)) || rest.every((w) => /^-?\d+(?:\.\d+)?$/.test(w)));
}

/** ps: which processes and which columns of them. Never e or E, which print what each was started with in its environment, keys and all. */
const PS_COLUMN = "(?:p?pid|pgid|sid|sess|r?uid|r?user|group|rss|vsz|sz|[%p]cpu|[%p]mem|comm|ucomm|command|cmd|args|etimes?|time|cputime|start|lstart|stime|stat|state|tty?|ni|nice|pri|nlwp|wchan)(?::\\d+)?=?";
const PS_COLUMNS = new RegExp(`^${PS_COLUMN}(?:,${PS_COLUMN})*$`);
function psReads(args: string[]): boolean {
  for (let i = 0; i < args.length; i++) {
    if (/^-?[Aacdfhjlmrtuvwx]+$/.test(args[i]) || /^-e[fFlLjw]*$/.test(args[i])) continue;
    if (/^-(?:e|A|a|ax|x|axw|axww)?o$/.test(args[i]) && PS_COLUMNS.test(args[i + 1] ?? "")) i++;
    else if (args[i] === "-p" && /^\d+(?:,\d+)*$/.test(args[i + 1] ?? "")) i++;
    else return false;
  }
  return true;
}

/** lsof: what is open, by address, process, name or path. Not its -D, which writes a file of what it found, nor its + flags. */
function lsofReads(args: string[]): boolean {
  for (let i = 0; i < args.length; i++) {
    if (/^-(?:[anPtlU]|nP|Pn)$|^-n?P?i[46]?(?:TCP|UDP|tcp|udp)?(?:[@:][\w.:,-]*)?$|^-sTCP:[A-Z_]+$/.test(args[i])) continue;
    if (/^-[pcu]$/.test(args[i]) && /^[\w.,]+$/.test(args[i + 1] ?? "")) i++;
    else if (/^[-+]/.test(args[i])) return false;
  }
  return true;
}

/** Programs that print their version and follow no file of the project's to do it: yarn, pnpm, npm, cargo, rustc and go do. */
const VERSION = /^(?:node|deno|python3?|ruby|java|rg|jq|make|docker|gh)$/;

/** Each program known to read, on its words as it gets them. */
export const READS: Record<string, (args: string[]) => boolean> = {
  ...Object.fromEntries([...Object.entries(FREE), ...Object.entries(LISTED)].map(([name, f]) => [name, flags(f)])),
  egrep: flags(LISTED.grep),
  fgrep: flags(LISTED.grep),
  git: gitReads,
  find: findReads,
  sed: sedReads,
  awk: awkReads,
  jq: jqReads,
  test: testReads,
  "[": (a) => a.at(-1) === "]" && testReads(a.slice(0, -1)),
  // A format, UTC and the ISO spellings, and a Mac's -v that shifts the date it shows: never what sets the clock.
  date: (a) => a.every((w) => /^\+|^-u$|^-R$|^-I(?:date|hours|minutes|seconds|ns)?$|^-v[+-]?\d+[ymwdHMS]$|^--(?:iso-8601(?:=\w+)?|rfc-3339=\w+|rfc-email|utc|universal)$/.test(w)),
  printf: printfReads,
  ps: psReads,
  lsof: lsofReads,
  command: (a) => a.length === 2 && a[0] === "-v" && /^[\w.-]+$/.test(a[1]),
  // Any words: they are only printed.
  echo: () => true,
  // Not a + or a -: zsh goes to a folder it was in before.
  cd: (a) => a.length === 1 && a[0] !== "" && !/^[-+]/.test(a[0]) && !intoGit(a[0]),
};

/** What xargs may hand on: names it read, which may look like flags, so only to programs none of whose flags writes; to grep where find printed them, each starting with the folder it was given. */
function xargsReads(args: string[], before: Simple | undefined): boolean {
  let i = 0;
  while (/^-(?:0|r|n\d+|0r)$/.test(args[i] ?? "") || (args[i] === "-n" && /^\d+$/.test(args[i + 1] ?? "") && i++ >= 0)) i++;
  const [name, ...rest] = args.slice(i);
  if (name === undefined) return false;
  if (Object.hasOwn(FREE, name)) return READS[name](rest);
  return /^[ef]?grep$/.test(name) && before?.[0].text === "find" && before.length > 1 && /^[\w./]/.test(before[1].text) && READS.grep(rest);
}

/** What stands at a path itself, a link not followed: git takes a HEAD that is a link to nothing. */
const itself = (p: string) => {
  try {
    return lstatSync(p);
  } catch {
    return undefined;
  }
};
const isFolder = (p: string) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/**
  A folder that is a repository with no .git of its own (a bare one), or lies in one: git reads the settings in it, which name programs,
  and a clone can carry such a folder. A HEAD is all that is asked: its objects and settings may lie elsewhere (`commondir`), and what
  git takes for them has changed. An empty .git is passed over, as git does.
*/
export function inBare(folder: string): boolean {
  let real = folder;
  try {
    real = realpathSync(folder);
  } catch {
    // Not there: nothing to go into.
  }
  for (let here = real; ; here = dirname(here)) {
    const own = itself(join(here, ".git"));
    if (own && (!own.isDirectory() || itself(join(here, ".git", "HEAD")))) return false;
    const head = itself(join(here, "HEAD"));
    if (head && !head.isDirectory()) return true;
    if (dirname(here) === here) return false;
  }
}

/** git's commands that look at no file and no commit, so nothing its settings name is started. */
const SETTLED = /^(?:--version|config|remote|rev-parse|worktree)$/;
/**
  The first of a repository's own settings, or hooks, that names a program a reading git command starts, or undefined: a diff driver, a
  filter, a file watcher, a signature checked as commits are listed, a hook after the index is written, which `git status` does (husky
  points git at hooks in the project's tree, which a clone does carry), or a setting that isn't known to start nothing. Another file
  they take in counts too. As git itself reads them (own-git.ts programsOf), those of the repositories inside it among them, which a
  `git status` goes into. `walled`: the command runs behind the system's wall (wall.ts), where git is told to keep still: what that
  switches off is let by there, and the rest where the person trusts the folder. A pager, the program that checks signatures and the one
  git signs in with never count: no pager is started (GIT_PAGER, and no agent's shell is a terminal), no reading form known here checks a
  signature but by the settings that do count, and git fetches nothing as it reads, but in a partial clone, which asks its remote for
  what it left out: there a program named for that which isn't plain ssh counts too, where nothing tells git not to (GIT_NO_LAZY_FETCH).
*/
export function gitStarts(folder: string, walled = false): string | undefined {
  if (!isFolder(folder)) return "its .git/config, which can't be read here";
  const { reads, hooksAt } = programsOf(folder);
  const named = reads.find((x) => !walled || (!x.still && !gitTrusted(folder)));
  if (named) return named.name;
  return !walled && hooksAt !== undefined && itself(join(hooksAt, "post-index-change")) ? "its post-index-change hook" : undefined;
}

/** On Windows the line may be read by cmd.exe, to which '…' is no quote, or PowerShell, to which \" is none: what joins commands or sends output isn't taken for text there, and cmd's own sort has a flag that writes (/o). */
const windows = (command: string) => /\\"/.test(command) || (command.match(/'[^']*'|"[^"]*"/g) ?? []).some((q) => /[&|<>;\n]/.test(q)) || /\^|\bsort\b[^|;&\n]*[ \t"']\//.test(command);

/**
  Whether a command only reads, alone or piped and chained, a login shell's one included (script). `cwd`: the folder it runs in,
  where that is known: then a cd into a bare repository, or git in one or in a repository whose settings start a program, doesn't count
  as reading either. `walled`: it runs behind the system's wall (gitStarts). `names`: given the setting a git command was held for.
*/
export function onlyReads(command: string, cwd?: string, platform: NodeJS.Platform = process.platform, o: { walled?: boolean; names?: string[] } = {}): boolean {
  if (platform === "win32" && windows(command)) return false;
  const line = lineOf(command);
  if (!line?.commands.length) return false;
  // Every folder the line may be in by then: a cd that fails, comes after || or stands in a pipe leaves it where it was.
  let folders = cwd === undefined ? undefined : [cwd];
  // A cd to a folder that isn't there: it fails, or the shell isn't where it was said to be, so what git would read there isn't known.
  let lost = false;
  return line.commands.every((words, i) => {
    const [name, ...args] = words;
    if (name.filled || name.glob) return false;
    const free = Object.hasOwn(FREE, name.text);
    if (!free && args.some((w) => w.filled || w.front)) return false;
    // A pattern in a flag, or one that could be written out before it: only a name may hold one.
    if (!free && args.some((w) => w.glob && w.text.startsWith("-"))) return false;
    const texts = args.map((w) => w.text);
    // A pattern may become several names, and a second one is written by a program that takes one, or by some of git's commands.
    if (args.some((w) => w.glob) && (LISTED[name.text]?.most !== undefined || (name.text === "git" && texts.some((t) => GIT_ONE_NAME.test(t))))) return false;
    // Nor is it known then which folder a cd goes to, or what a printf's format says.
    if ((name.text === "cd" || name.text === "printf") && args[0]?.glob) return false;
    if (name.text === "xargs") return xargsReads(texts, line.joins[i - 1] === "|" ? line.commands[i - 1] : undefined);
    if (texts.length === 1 && VERSION.test(name.text) && (texts[0] === "--version" || (texts[0] === "-v" && name.text === "node"))) return true;
    if (!Object.hasOwn(READS, name.text)) return false;
    // What a variable is filled with isn't known, but for these programs no flag it could be writes.
    if (!READS[name.text](texts.filter((_, k) => !args[k].filled))) return false;
    if (folders && name.text === "cd") {
      const to = args[0].home ? join(homedir(), texts[0].slice(1)) : texts[0];
      const there = folders.map((f) => resolve(f, to)).filter(isFolder);
      folders = [...new Set([...folders, ...there])];
      lost ||= !there.length;
      return folders.length < 50 && !there.some(inBare);
    }
    if (name.text !== "git") return true;
    if (lost) return false;
    // `-C` only into a folder known to be the project's own: one with a .git of its own has settings nobody read.
    const { at, into } = gitFront(texts);
    const runs = folders?.map((f) => resolve(f, ...into));
    if (into.length && (!runs?.some(isFolder) || runs.some((f) => itself(join(f, ".git"))))) return false;
    if (runs?.some(inBare)) return false;
    const named = SETTLED.test(texts[at] ?? "") ? undefined : runs?.map((f) => gitStarts(f, o.walled)).find(Boolean);
    if (named) o.names?.push(named);
    return !named;
  });
}
