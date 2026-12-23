/*
  The git Liner Code runs by itself: its snapshots, status, diffs, logs and worktrees, anything the person didn't press. A repository
  can name programs for git to start: hooks, in a folder or in its settings, a file watcher, a signature checker, a pager, filters that
  files go through as they are read and written, a merge driver, a diff's text converter, the program it fetches with. None of the first
  four runs from here, in any folder, the person's own hooks neither. The others are left out while the person hasn't trusted the folder
  (claude-trust.ts), since a folder's .git/config isn't cloned but does come with a zip or a copied folder. exec.ts `run` puts every git
  through ownGit, so no caller has to remember it: one that carries out the person's own press on commit, land, push or pull says so
  (`git: "pressed"`), and then git runs as their own.

  A list of what can start a program is never whole: git 2.54 took hooks from settings, and each version may bring another. So a
  repository's own settings are read the other way round, against what is known to start nothing (startsNothing). One that isn't on that
  list is asked about by its name, and until the person trusts the folder Liner Code does without what it can't be sure of there
  (unsureOf): no snapshot, no worktree, and a status that reads no file. The same where settings can't be read or name something in
  bytes that can't be handed back to git, and where there are more repositories inside than are looked at.

  git itself says which repository a folder is in and what its settings are (`git rev-parse`, `git config --list`), never a look for
  names or a reading by hand: a folder can hold an empty .git, or files called HEAD and config, which git passes over.
*/
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { gitTrusted } from "./providers/claude-trust.ts";

/**
  Whose git it is. None: Liner Code's own. "pressed": the person pressed commit, push or pull, and it runs as their git would. "land":
  they pressed Land, which is their git but for the hooks, as a copy may have rewritten them. "full": Liner Code's own, for a session at
  Full access, where the repository's filters run as they always did. "raw": Liner Code's own with every filter left out but git-lfs,
  the person's own and a trusted folder's too, for a snapshot that gives back the bytes as they were (checkpoints.ts).
*/
export type Whose = "pressed" | "land" | "full" | "raw";

/** What a repository's own settings name for git to start, those of the repositories inside it too. */
export type Programs = {
  /** Filters by name, but git-lfs and what the person's own settings name alike, with what stands in their place while they're left out. */
  filters: Map<string, Record<string, string>>;
  /** Every filter that isn't git-lfs as it writes itself down, whoever names it: what a snapshot leaves out. */
  every: string[];
  merges: string[];
  /** Text converters and diff programs, by the name of their section. */
  diffs: string[];
  /** Other files its settings take in. */
  includes: string[];
  /** Submodules whose settings name a command to bring them up to date with. */
  updates: string[];
  /** Hooks in its settings (`[hook "x"]`, git 2.54), and the same with the person's own among them, for switching off. */
  hooks: string[];
  switches: string[];
  /** It names a program to fetch or sign in with that isn't plain ssh or a helper of git's own. */
  fetches: boolean;
  /** It names a program to watch its files with. Liner Code's own git never starts it; an agent's would. */
  watcher: boolean;
  /** Its settings that aren't known to start nothing. */
  odd: string[];
  /** Why git here can't be told what to leave out, in words. */
  blind: string[];
  /** The settings that a reading command starts something for, or takes another file in, by name; `still`: git told to keep still doesn't (exec.ts stillGit). */
  reads: { name: string; still?: true }[];
  /** Where its hooks are looked for, as git says. */
  hooksAt?: string;
  /** All of it, as text, for the person's trust to be about: "" when it names nothing. */
  print: string;
};
const NOTHING: Programs = { filters: new Map(), every: [], merges: [], diffs: [], includes: [], updates: [], hooks: [], switches: [], fetches: false, watcher: false, odd: [], blind: [], reads: [], print: "" };

const read = (file: string) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};
const stamp = (file: string) => {
  try {
    const s = statSync(file);
    return `${file}:${s.ino}:${s.size}:${s.mtimeMs}:${s.ctimeMs}`;
  } catch {
    return `${file}:`;
  }
};
/** What stands under a name, a file by what it holds and a folder only by being there: git's own folders change with every command. */
const sign = (file: string) => {
  try {
    const s = lstatSync(file);
    return s.isDirectory() ? "d" : `${s.ino}:${s.size}:${s.mtimeMs}`;
  } catch {
    return "";
  }
};

/** The environment git is asked in: nothing that points it at another repository or adds settings; where the person's own settings are stays. */
const plainEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_") || /^GIT_CONFIG_(?:GLOBAL|SYSTEM|NOSYSTEM)$/.test(k)));
const ask = (cwd: string, args: string[], timeout = 10_000) => spawnSync("git", args, { cwd, env: { ...plainEnv(), GIT_OPTIONAL_LOCKS: "0" }, timeout, maxBuffer: 256 * 1024 * 1024, windowsHide: true });

type Repo = { top?: string; git: string; common: string; no?: string };
const repos = new Map<string, { at: string; found: Repo | undefined }>();
/**
  The repository `cwd` is in, as git says: its top (none for a bare one), its git folder, and the one it shares with its worktrees.
  Undefined outside one. `no`: git won't go by the one that is there (its settings don't read, or it is another user's). Asked again once
  anything changed that git goes by in this folder or one above it.
*/
function repoOf(cwd: string): Repo | undefined {
  let here: string;
  try {
    here = realpathSync(cwd);
  } catch {
    return undefined;
  }
  const signs: string[] = [];
  for (let at = here; ; at = dirname(at)) {
    for (const d of [at, join(at, ".git")]) signs.push(["HEAD", "objects", "refs", "commondir"].map((n) => sign(join(d, n))).join(","));
    signs.push(sign(join(at, ".git")));
    if (dirname(at) === at) break;
  }
  const at = signs.join("|");
  const known = repos.get(here);
  if (known?.at === at) return known.found;
  // A bare one has no top, which git says last, and fails with: what it said before that holds.
  const said = ask(here, ["rev-parse", "--git-dir", "--git-common-dir", "--show-toplevel"]);
  const [git, common, top] = String(said.stdout ?? "").split("\n").filter(Boolean);
  if (git === undefined && said.status !== null && !/not a git repository/i.test(String(said.stderr))) return { git: here, common: here, no: String(said.stderr).trim() };
  const found = git === undefined ? undefined : { git: resolve(here, git), common: resolve(here, common ?? git), ...(top ? { top } : {}) };
  if (repos.size > 500) repos.clear();
  repos.set(here, { at, found });
  return found;
}
/** What a repository's trust is kept by, a worktree's and a folder's inside it the same: the git folder they share. */
export function repoKey(cwd: string): string | undefined {
  const r = repoOf(cwd);
  if (!r) return undefined;
  try {
    return realpathSync(r.common);
  } catch {
    return r.common;
  }
}

/** One setting as git lists it: whose file it is in, and whether all of it reads as UTF-8. */
type Setting = { own: boolean; from: string; key: string; value: string; whole: boolean };
/** Every setting git goes by there, whichever file it is in, the files taken in too. Undefined when git can't read them. */
function listed(cwd: string, ...more: string[]): Setting[] | undefined {
  const r = ask(cwd, [...more, "config", "--show-scope", "--show-origin", "--includes", "-z", "--list"]);
  if (r.status !== 0 || !r.stdout) return undefined;
  const out: Setting[] = [];
  const all = r.stdout;
  const part: Buffer[] = [];
  for (let from = 0; from < all.length; ) {
    const to = all.indexOf(0, from);
    if (to < 0) break;
    part.push(all.subarray(from, to));
    from = to + 1;
    if (part.length < 3) continue;
    const [scope, origin, said] = part.splice(0).map((b) => b.toString("utf8"));
    const cut = said.indexOf("\n");
    out.push({ own: scope !== "system" && scope !== "global", from: origin.replace(/^file:/, ""), key: cut < 0 ? said : said.slice(0, cut), value: cut < 0 ? "true" : said.slice(cut + 1), whole: !said.includes("\ufffd") });
  }
  return out;
}

/** The repositories inside one, as git's own status and add go into them: its submodules, and any other folder it keeps as a commit of its own. */
const NESTED_MAX = 500;
function modulesOf(dir: string): string[] {
  const out: string[] = [];
  const walk = (at: string, deep: number) => {
    let names: string[];
    try {
      names = readdirSync(at);
    } catch {
      return;
    }
    const own = names.includes("HEAD") && names.includes("config");
    if (own) out.push(at);
    // A submodule's own submodules lie in its `modules`, and one named with a slash in a folder more.
    if (deep < 12 && out.length <= NESTED_MAX) for (const n of own ? ["modules"] : names) walk(join(at, n), deep + 1);
  };
  walk(join(dir, "modules"), 0);
  return out;
}
/** The mode git writes in its index for a repository inside (160000), as its four bytes. */
const LINK = Buffer.from([0, 0, 0xe0, 0]);
const links = new Map<string, { at: string; paths: string[] }>();
function linksIn(top: string, git: string): string[] {
  const index = join(git, "index");
  const at = stamp(index);
  const known = links.get(index);
  if (known?.at === at) return known.paths;
  let paths: string[] = [];
  try {
    const shared = readdirSync(git).filter((n) => n.startsWith("sharedindex."));
    // Its bytes first: only an index that may hold one is worth asking git to list.
    if (["index", ...shared].some((n) => readFileSync(join(git, n)).includes(LINK))) {
      const l = ask(top, ["-c", "core.fsmonitor=false", "ls-files", "-s", "-z"], 20_000);
      paths = String(l.stdout ?? "").split("\0").flatMap((x) => (x.startsWith("160000 ") ? [x.slice(x.indexOf("\t") + 1)] : []));
    }
  } catch {
    // No index yet.
  }
  if (links.size > 200) links.clear();
  links.set(index, { at, paths });
  return paths;
}

/** git-lfs as its own `git lfs install` writes it: the one filter that runs in any folder. */
const LFS: Record<string, RegExp> = { clean: /^git-lfs clean -- %f$/, smudge: /^git-lfs smudge (?:--skip )?-- %f$/, process: /^git-lfs filter-process(?: --skip)?$/, required: /^(?:true|false|)$/ };
/** ssh with a key, a port or a user, and git's own ways to keep a sign-in: these start nothing of the repository's. */
export const PLAIN_SSH = /^(?:ssh|\/usr\/bin\/ssh)(?: +(?:-i +[\w~./@+-]+|-p +\d+|-l +[\w.-]+|-[46aTqvx]|-o +(?:IdentitiesOnly|BatchMode|IdentityAgent)[= ][\w~./-]+))* *$/;
/** gh's too, as `gh auth setup-git` and GitHub Desktop write it, by its own name or where it is installed. */
const PLAIN_HELPER = /^(?:|osxkeychain|cache|store|manager(?:-core)?|libsecret|gnome-libsecret|wincred|!(?:\/(?:opt\/homebrew|usr\/local|usr)\/bin\/)?gh auth git-credential)(?: --[\w=./~-]+)*$/;
const PLAIN_PACK = /^git[- ](?:upload|receive)-pack$/;
/** An address by a transport git starts a program for (`ext::sh -c …`). */
const RUNS = /^[\w+.-]+::/;
const NUMBER_OR_SWITCH = /^(?:true|false|yes|no|on|off|-?\d+[kmg]?)?$/i;

/**
  Keys known to start nothing, by section, the name between them left out: what git reads as plain words, numbers and paths, and what
  only starts something as a person asks for that (an editor, a pager for a terminal, a merge tool, their gpg as they sign), which
  neither Liner Code's own git nor a reading command does. Beside git's own sections those that tools keep notes of their own in.
*/
const KNOWN: Record<string, RegExp> = {
  core: /^(?:abbrev|attributesfile|autocrlf|bare|bigfilethreshold|checkroundtripencoding|checkstat|commentchar|commentstring|commitgraph|compression|createobject|deltabasecachelimit|editor|eol|excludesfile|filemode|filesreflocktimeout|fscache|fsync|fsyncmethod|fsyncobjectfiles|hidedotfiles|hookspath|ignorecase|ignorestat|logallrefupdates|longpaths|loosecompression|maxtreedepth|multipackindex|notesref|packedgitlimit|packedgitwindowsize|packedrefstimeout|pager|precomposeunicode|prefersymlinkrefs|preloadindex|protecthfs|protectntfs|quotepath|repositoryformatversion|restrictinheritedhandles|safecrlf|sharedrepository|sparsecheckout|sparsecheckoutcone|splitindex|symlinks|trustctime|unsetenvvars|untrackedcache|usebuiltinfsmonitor|usereplacerefs|warnambiguousrefs|whitespace|worktree)$/i,
  remote: /^(?:url|pushurl|fetch|push|mirror|tagopt|prune|prunetags|skipdefaultupdate|skipfetchall|pushdefault|promisor|partialclonefilter|proxy|proxyauthmethod|followremotehead|serveroption|gh-resolved|glab-resolved)$/,
  diff: /^(?:algorithm|autorefreshindex|binary|cachetextconv|colormoved|colormovedws|context|dirstat|dstprefix|funcname|guitool|ignoresubmodules|indentheuristic|interhunkcontext|mnemonicprefix|noprefix|orderfile|relative|renamelimit|renames|srcprefix|statgraphwidth|statnamewidth|submodule|suppressblankempty|tool|trustexitcode|wordregex|wserrorhighlight|xfuncname)$/,
  merge: /^(?:autostash|branchdesc|conflictstyle|defaulttoupstream|directoryrenames|ff|guitool|log|name|recursive|renamelimit|renames|renormalize|stat|suppressdest|tool|verbosity|verifysignatures)$/,
  extensions: /^(?:compatobjectformat|noop|objectformat|partialclone|preciousobjects|refstorage|relativeworktrees|submodulepathconfig|worktreeconfig)$/,
  gc: /^(?:aggressivedepth|aggressivewindow|auto|autodetach|autopacklimit|bigpackthreshold|cruftpacks|logexpiry|maxcruftsize|packrefs|pruneexpire|reflogexpire|reflogexpireunreachable|rerereresolved|rerereunresolved|worktreepruneexpire|writecommitgraph)$/,
  uploadpack: /^(?:allow\w*|hiderefs|keepalive|advertise\w*)$/,
  receive: /^(?:advertise\w*|autogc|certnonce\w*|deny\w*|fsckobjects|hiderefs|keepalive|maxinputsize|unpacklimit|updateserverinfo)$/,
};
const ANY = new Set(
  ("branch user author committer init push pull fetch rebase rerere status log color column pager alias gui gitk i18n format pretty tag commit gpg index pack repack maintenance transfer feature advice apply blame checkout clean grep help http safe stash versionsort notes am sendemail mailinfo mailmap browser web man difftool mergetool guitool bisect reftable scalar sequence splitindex ssh fsck fastimport showbranch rev-list worktree promisor bundle interactive add archive describe instaweb " +
    "github githubdesktop desktop gitlab glab hub gh gk gitkraken gitlens vscode code cursor windsurf fork tower sourcetree smartgit gitbutler gitflow git-town stack branchless absorb spr ghstack graphite gt gerrit gitreview review delta tig cola magit gitg annex nbstripout nbdime svn svn-remote git-p4 p4 husky oh-my-zsh codespaces dev-containers devcontainers lfs liner conductor worktrunk wt jj git-branchless trunk")
    .split(" "),
);
/** Whether a repository's setting is known to start nothing. A switch or a number names no program, whatever the key. */
function startsNothing(section: string, last: string, value: string) {
  return NUMBER_OR_SWITCH.test(value) || (Object.hasOwn(KNOWN, section) ? KNOWN[section].test(last) : ANY.has(section));
}
/** The events a hook in the settings may be for that no reading command has. */
const NO_READ = /^(?:applypatch-msg|pre-applypatch|post-applypatch|pre-commit|pre-merge-commit|prepare-commit-msg|commit-msg|post-commit|pre-rebase|post-checkout|post-merge|pre-push|pre-receive|update|proc-receive|post-receive|post-update|reference-transaction|push-to-checkout|pre-auto-gc|post-rewrite|sendemail-validate)$/;

/** A submodule's settings as git writes them, line by line, with nothing in them that needs reading any closer. */
const PLAIN_FILE = /^(?:\[(?:core|(?:remote|branch|submodule) "[\w./ @+-]+")\]\n(?:\t(?:repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks|worktree|url|fetch|remote|merge|active) = (?!\S*::)[\w./:@+*~= -]*\n)*)*$/;

type Found = { filters: Map<string, Record<string, string>>; merges: Set<string>; diffs: Set<string>; includes: Set<string>; updates: Set<string>; hooks: Set<string>; fetches: boolean; watcher: boolean; odd: Set<string>; blind: Set<string>; reads: Map<string, { name: string; still?: true }>; said: Set<string> };
/** What a repository's own settings name, added to `all`. `git`: its git folder, for the hooks in a folder. */
function take(settings: Setting[], all: Found) {
  const keys = settings.filter((s) => s.own);
  const lfs = !keys.some(({ key: k, value: v }) => /^lfs\.(?:extension\.|customtransfer\.|standalonetransferagent$|.*\.standalonetransferagent$)/i.test(k) || (/^filter\.lfs\./.test(k) && LFS[k.slice(11)] !== undefined && !LFS[k.slice(11)].test(v)));
  let partial = false;
  let ssh: string | undefined;
  const hooked = new Map<string, { events: string[]; key: string }>();
  for (const { key, value, whole } of keys) {
    const first = key.slice(0, key.indexOf("."));
    const last = key.slice(key.lastIndexOf(".") + 1);
    const name = key.slice(first.length + 1, Math.max(first.length + 1, key.length - last.length - 1));
    const say = () => void all.said.add(`${key}\n${value}`);
    const starts = (still?: true) => void all.reads.set(key, { name: key, ...(still ? { still } : {}) });
    // Handed back to git, a name with bytes that aren't UTF-8 is another name.
    if (!whole && /^(?:filter|merge|diff|hook)$/.test(first)) (all.blind.add("a name in its settings that isn't plain text"), say());
    if (first === "include" || first === "includeif") (all.includes.add(value), say(), starts());
    else if (first === "hook") {
      const h = hooked.get(name) ?? { events: [], key };
      if (last === "event") h.events.push(value);
      hooked.set(name, h);
      say();
    } else if (first === "filter") {
      if (/^(?:clean|smudge|process|required)$/.test(last) && !(name === "lfs" && lfs)) {
        all.filters.set(name, { ...all.filters.get(name), [last]: value });
        say();
        if (last === "clean" || last === "process") starts();
      }
    } else if (first === "lfs" && !lfs) {
      // git-lfs with a program of the repository's in it is left out whoever names the filter: the person's own settings do where it is installed.
      if (!all.filters.has("lfs")) all.filters.set("lfs", {});
      say();
      starts();
    } else if (first === "submodule" && last === "update" && value.startsWith("!")) (all.updates.add(name), say());
    else if (first === "submodule") continue;
    else if (first === "merge" && last === "driver") (all.merges.add(name), say());
    else if (first === "diff" && /^(?:textconv|command|external)$/.test(last)) (all.diffs.add(name || last), say(), starts());
    else if (key === "core.sshcommand") {
      if (PLAIN_SSH.test(value)) continue;
      ssh = key;
      all.fetches = true;
      say();
    } else if (key === "core.fsmonitor") {
      if (!NUMBER_OR_SWITCH.test(value)) ((all.watcher = true), say(), starts(true));
    } else if (key === "core.askpass" || key === "core.gitproxy" || key === "core.alternaterefscommand" || (first === "credential" && last === "helper" && !PLAIN_HELPER.test(value)) || (first === "remote" && ((/^(?:uploadpack|receivepack)$/.test(last) && !PLAIN_PACK.test(value)) || last === "vcs" || (/^(?:url|pushurl)$/.test(last) && RUNS.test(value)))) || (first === "url" && RUNS.test(name)) || (first === "protocol" && last === "allow" && value !== "never")) {
      all.fetches = true;
      say();
      if (key === "core.gitproxy" || (first === "remote" && last !== "receivepack" && last !== "pushurl")) starts();
    } else if (first === "url" || first === "protocol" || first === "credential" || (first === "remote" && /^(?:uploadpack|receivepack)$/.test(last))) continue;
    else {
      if (first === "remote" && last === "promisor" && !/^(?:false|no|off|0)$/i.test(value)) partial = true;
      if (key === "extensions.partialclone") partial = true;
      // The person's gpg, as commits are listed: no program of the repository's unless gpg.program names one, and off where git is told to keep still.
      if ((key === "log.showsignature" && !/^(?:false|no|off|0)$/i.test(value)) || (/^(?:format|pretty)$/.test(first) && /%[-+ ]?G/.test(value)) || (/^(?:branch|tag)$/.test(first) && last === "sort" && /signature/i.test(value))) starts(true);
      if (!whole || !startsNothing(first, last, value)) (all.odd.add(key), say(), starts());
    }
  }
  for (const [name, h] of hooked) {
    all.hooks.add(name);
    if (!h.events.length || h.events.some((e) => !NO_READ.test(e))) all.reads.set(h.key, { name: `hook.${name}`, still: true });
  }
  if (partial && ssh) all.reads.set(ssh, { name: ssh, still: true });
}

/** Where the person's own settings are, for telling that they changed. */
const personFiles = () => [process.env.GIT_CONFIG_GLOBAL ?? join(homedir(), ".gitconfig"), join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "git", "config"), process.env.GIT_CONFIG_SYSTEM ?? "/etc/gitconfig"];
/** How long the person's own settings are taken as read where they take in other files, whose changes don't show in their own. */
const PERSON_MS = 3000;
const cache = new Map<string, { at: string; until: number; files: string[]; found: Programs }>();
/** What the repository `cwd` is in names for git to start. Kept while none of its settings changed; read anew each time where they take in another file. */
export function programsOf(cwd: string): Programs {
  const r = repoOf(cwd);
  // git stops at those itself. Should one go on, nothing here knows what they name.
  if (r?.no !== undefined) return { ...NOTHING, blind: ["settings that can't be read"], reads: [{ name: "its .git/config, which can't be read" }], print: `unread\n${r.no}` };
  // Outside a repository only the person's own settings count, whose hooks are switched off all the same.
  const key = r?.git ?? "";
  // Every repository inside, theirs too: git goes into them with the environment it was given.
  const inside: { at: string; args: string[]; files: string[] }[] = [];
  const seen = new Set<string>();
  let many = false;
  const add = (at: string, args: string[], x: Repo) => {
    if (seen.has(x.git)) return;
    if (seen.size > NESTED_MAX) return void (many = true);
    seen.add(x.git);
    inside.push({ at, args, files: [join(x.common, "config"), join(x.git, "config.worktree")] });
    for (const m of new Set([...modulesOf(x.common), ...modulesOf(x.git)])) add(x.top ?? at, ["--git-dir", m], { git: m, common: m });
    if (x.top) for (const p of linksIn(x.top, x.git)) if (existsSync(join(x.top, p, ".git"))) {
      const inner = repoOf(join(x.top, p));
      if (inner && inner.top !== x.top) add(inner.top ?? inner.git, [], inner);
    }
  };
  if (r) add(r.top ?? r.git, [], r);
  const own = inside.flatMap((x) => x.files);
  const known = cache.get(key);
  const now = (files: string[]) => [...own, ...files].map(stamp).join("\n");
  if (known && known.until > Date.now() && known.at === now(known.files)) return known.found;
  const all: Found = { filters: new Map(), merges: new Set(), diffs: new Set(), includes: new Set(), updates: new Set(), hooks: new Set(), fetches: false, watcher: false, odd: new Set(), blind: new Set(), reads: new Map(), said: new Set() };
  let person: Setting[] = [];
  for (const [i, x] of (inside.length ? inside : [{ at: homedir(), args: [], files: [] as string[] }]).entries()) {
    if (i > 0 && !existsSync(x.files[1]) && PLAIN_FILE.test(read(x.files[0]))) continue;
    const set = listed(x.at, ...x.args);
    if (set) {
      if (i === 0) person = set.filter((s) => !s.own);
      take(set, all);
    } else if (x.files.some((f) => existsSync(f))) {
      // git can't go by settings it can't read, and says so each time; should it, nothing here knows what they name.
      all.blind.add("settings that can't be read");
      all.said.add(x.files.map(read).join("\n"));
      all.reads.set("", { name: "its .git/config, which can't be read" });
    }
  }
  if (many) (all.blind.add(`more than ${NESTED_MAX} repositories inside it`), all.said.add("many"), all.reads.set("many", { name: `more than ${NESTED_MAX} repositories inside it` }));
  // A filter the person's own settings name too is theirs: the repository's word for it is left out where it says another.
  const mine = (name: string, k: string) => person.filter((s) => s.key === `filter.${name}.${k}`).at(-1)?.value;
  const filters = new Map<string, Record<string, string>>();
  for (const [name, says] of all.filters) {
    // Here only where the repository adds to it or changes it (LFS above): not even as the person's own settings have it, which would run what was added.
    if (name === "lfs") {
      filters.set(name, { clean: "", smudge: "", process: "", required: "false" });
      continue;
    }
    if (Object.keys(says).length && Object.entries(says).every(([k, v]) => mine(name, k) === v)) continue;
    filters.set(name, { clean: mine(name, "clean") ?? "", smudge: mine(name, "smudge") ?? "", process: mine(name, "process") ?? "", required: mine(name, "required") ?? "false" });
  }
  const theirs = person.flatMap(({ key: k, value: v, whole }) => (/^filter\..*\.(?:clean|smudge|process)$/s.test(k) && whole && !(k.startsWith("filter.lfs.") && LFS[k.slice(11)]?.test(v)) ? [k.slice(7, k.lastIndexOf("."))] : []));
  const switches = new Set([...all.hooks, ...person.flatMap((s) => (s.key.startsWith("hook.") && s.key.lastIndexOf(".") > 5 ? [s.key.slice(5, s.key.lastIndexOf("."))] : []))]);
  const found: Programs = { filters, every: [...new Set([...all.filters.keys(), ...theirs])], merges: [...all.merges], diffs: [...all.diffs], includes: [...all.includes], updates: [...all.updates], hooks: [...all.hooks], switches: [...switches], fetches: all.fetches, watcher: all.watcher, odd: [...all.odd], blind: [...all.blind], reads: [...all.reads.values()], ...(r ? { hooksAt: resolve(r.top ?? r.git, String(ask(r.top ?? r.git, ["rev-parse", "--git-path", "hooks"]).stdout ?? "").trim() || "hooks") } : {}), print: [...all.said].sort().join("\0") };
  if (cache.size > 200) cache.clear();
  if (all.includes.size) cache.delete(key);
  else {
    const files = [...new Set([...personFiles(), ...person.map((s) => resolve(homedir(), s.from))])];
    cache.set(key, { at: now(files), until: person.some((s) => /^include(?:if)?\./.test(s.key)) ? Date.now() + PERSON_MS : Infinity, files, found });
  }
  return found;
}

const quoted = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** The names of the filters Liner Code's own git leaves out in `cwd` now: none where the person trusted the folder, or for a session at Full; every one but git-lfs for a snapshot ("raw"). */
export const filtersOut = (cwd: string, whose?: Whose): string[] => {
  if (whose === "pressed" || whose === "land" || whose === "full") return [];
  const { filters, every } = programsOf(cwd);
  if (whose === "raw") return every;
  return filters.size && !gitTrusted(cwd) ? [...filters.keys()] : [];
};
/** Why files that go through those filters may look changed, or stand as git keeps them. */
export const filterWords = (names: string[]) => `this repository's own ${names.length === 1 ? "filter" : "filters"} (${quoted(names)}), which Liner Code doesn't run until you trust this folder`;

/**
  Why Liner Code's own git does without in `cwd`, in words, or undefined where it knows what it leaves out: settings it doesn't know,
  while the folder isn't trusted, and what it can't switch off. At Full a repository's own programs run, so only that last counts.
*/
export function unsureOf(cwd: string, whose?: Whose): string | undefined {
  if (whose === "pressed" || whose === "land") return undefined;
  const { odd, blind } = programsOf(cwd);
  if ((!odd.length && !blind.length) || whose === "full" || gitTrusted(cwd)) return undefined;
  const what = [...(odd.length ? [`${odd.length === 1 ? "a setting" : "settings"} Liner Code doesn't know (${quoted(odd.slice(0, 4))}${odd.length > 4 ? " and more" : ""})`] : []), ...blind];
  return `this repository has ${quoted(what)}, which may start a program, and you haven't trusted this folder`;
}

/** Settings added after those the environment gives git already, which stand over the repository's own. */
export function withSettings(env: NodeJS.ProcessEnv, set: [string, string][]): Record<string, string> {
  const n = /^\d+$/.test(env.GIT_CONFIG_COUNT ?? "") ? Number(env.GIT_CONFIG_COUNT) : 0;
  return { GIT_CONFIG_COUNT: String(n + set.length), ...Object.fromEntries(set.flatMap(([key, value], i) => [[`GIT_CONFIG_KEY_${n + i}`, key], [`GIT_CONFIG_VALUE_${n + i}`, value]])) };
}

const NO_FOLDER = process.platform === "win32" ? "NUL" : "/dev/null";
/** Every hook switched off: those in a folder, and each that the settings git goes by in `cwd` name, the person's own too, which core.hooksPath doesn't touch. */
export function noHooks(cwd: string | undefined, env: NodeJS.ProcessEnv = {}): [string, string][] {
  const given = Object.entries(env).flatMap(([k, v]) => (/^GIT_CONFIG_KEY_\d+$/.test(k) && /^hook\..*\./is.test(v ?? "") ? [v!.slice(5, v!.lastIndexOf("."))] : []));
  return [["core.hooksPath", NO_FOLDER], ...[...new Set([...programsOf(cwd ?? homedir()).switches, ...given])].map((n): [string, string] => [`hook.${n}.enabled`, "false"])];
}
/** No signature made or checked, and no housekeeping, which has a hook of its own. The file watcher is stillGit's (exec.ts). */
const QUIET: [string, string][] = [["log.showSignature", "false"], ["commit.gpgSign", "false"], ["tag.gpgSign", "false"], ["gpg.program", "false"], ["gpg.x509.program", "false"], ["gpg.ssh.program", "false"], ["gc.auto", "0"], ["maintenance.auto", "false"]];
/** git's own way to merge a file, for a merge that is only looked at. */
const OWN_MERGE = "git merge-file -q --marker-size %L %A %O %B";
/** The commands that read or write files of the folder, through whatever filters its attributes name. */
const TOUCHES = /^(?:add|am|apply|checkout|cherry-pick|commit|diff|diff-files|diff-index|merge|pull|rebase|read-tree|reset|restore|revert|stash|status|submodule|switch|update-index|worktree)$/;

/** The command after git's own options. */
const commandAt = (args: string[]) => {
  let i = 0;
  while (i < args.length && args[i].startsWith("-")) i += /^(?:-c|-C|--git-dir|--work-tree|--namespace|--config-env)$/.test(args[i]) ? 2 : 1;
  return i;
};

/**
  Liner Code's own git, as run gives it: `env` with what the repository names switched off, and a diff asked for with no converter of
  its. `no`: why it isn't run at all, where it would touch files and what the settings name can't be switched off.
*/
export function ownGit(args: string[], env: NodeJS.ProcessEnv, cwd: string | undefined, whose?: Whose): { args: string[]; env: NodeJS.ProcessEnv; no?: string } {
  // A press that asks for no hooks (land.ts NO_HOOKS) means those in the settings too, which that option doesn't reach.
  const bare = args.includes(`core.hooksPath=${NO_FOLDER}`);
  if (whose === "pressed" && !bare) return { args, env };
  if (whose === "land" || whose === "pressed") return { args, env: { ...env, ...withSettings(env, noHooks(cwd, env)) } };
  const set = [...noHooks(cwd, env), ...QUIET];
  const more: Record<string, string> = {};
  const programs = cwd === undefined ? NOTHING : programsOf(cwd);
  const i = commandAt(args);
  const held = programs.print !== "" && whose !== "full" && !gitTrusted(cwd!);
  if (whose === "raw") for (const name of programs.every) for (const [k, v] of [["clean", ""], ["smudge", ""], ["process", ""], ["required", "false"]]) set.push([`filter.${name}.${k}`, v]);
  if (held) {
    if (whose !== "raw") for (const [name, says] of programs.filters) for (const [k, v] of Object.entries(says)) set.push([`filter.${name}.${k}`, v]);
    for (const name of programs.merges) set.push([`merge.${name}.driver`, OWN_MERGE]);
    for (const name of programs.updates) set.push([`submodule.${name}.update`, "checkout"]);
    if (programs.fetches) Object.assign(more, { GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "none", GIT_LFS_SKIP_SMUDGE: "1" });
  }
  const no = held && programs.blind.length && TOUCHES.test(args[i] ?? "") && !args.includes("--cached") ? `Liner Code didn't run git here: ${unsureOf(cwd!)}.` : undefined;
  const plain = /^(?:diff|log|show)$/.test(args[i] ?? "") ? [...args.slice(0, i + 1), "--no-ext-diff", "--no-textconv", ...args.slice(i + 1)] : args;
  return { args: plain, env: { ...env, ...more, ...withSettings(env, set) }, ...(no ? { no } : {}) };
}
