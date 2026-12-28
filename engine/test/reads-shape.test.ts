/*
  Whether a command only reads (reads.ts), by the rules a third review of Read only asked for: each case here wrote, ran a program or
  could, on zsh 5.9, bash 3.2 and git 2.55 of a Mac, and was let by before. Beside them, what an agent types all day, which must stay a read.
  Run with `node --test engine/test/reads-shape.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { tmpdir } from "./temp.ts";
import { basename, join } from "node:path";
import { stillGit } from "../src/exec.ts";
import { trust } from "../src/providers/claude-trust.ts";
import { gitStarts, inBare, onlyReads } from "../src/reads.ts";
import { routine } from "../src/risk.ts";
import { readForbids } from "../src/runtime.ts";

const refused = (cs: string[], cwd?: string) => {
  for (const c of cs) assert.equal(onlyReads(c, cwd), false, JSON.stringify(c));
};
const reads = (cs: string[], cwd?: string) => {
  for (const c of cs) assert.equal(onlyReads(c, cwd), true, JSON.stringify(c));
};
const ENV = { PATH: process.env.PATH ?? "", HOME: mkdtempSync(join(tmpdir(), "lc-shape-home-")), GIT_CONFIG_NOSYSTEM: "1" };
function repo() {
  const dir = mkdtempSync(join(tmpdir(), "lc-shape-"));
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: dir, env: ENV, encoding: "utf8", stdio: "pipe" });
  git("init", "-q", "-b", "main");
  writeFileSync(join(dir, "a.txt"), "a\n");
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "src", "b.txt"), "b\n");
  git("add", ".");
  git("commit", "-qm", "one");
  return { dir, git };
}

test("Only a space, a tab and a new line part words, and any other odd character refuses the line, since JavaScript's idea of a space isn't the shell's", () => {
  refused(["ls a\u00a0", "\u00a0ls", "cat a.txt\u2028", "ls\u00a0a", "ls é.txt", "ls a\v", "ls a\f", "ls a\rb", "echo 'a\rtouch b'", 'echo "\u0000"', "sed -n '5p\u00a0' a", "awk '{print\u00a0$1}' a", "ls\u0085"]);
  // fish takes the \ for one that keeps the quote open, and so would run what follows.
  refused(["echo '\\'' ; touch x ; '\\''"]);
  reads(["grep -F '..\\' a"]);
  reads(["ls\ta", "  ls  \n", "grep -n 'é' a.txt", 'cat "Résumé.md"', "echo '✓ done'"]);
});

test("What a pattern becomes starts the word where only empty quotes stand before it, and so may be a flag", () => {
  refused(['sort ""*', "sort ''*", 'git diff ""*', "grep x ''?", 'sort """"*', 'ls ""=x', "cat ''~/x", 'find . -name ""*']);
  reads(["sort a*", "cat src/*.txt", 'ls ""*']);
});

test("A word that starts with - is a flag on the program's list wherever it stands, so no value hides one", () => {
  refused([
    "git diff -M --output=x", "git diff -C --output=x HEAD", "git log -U --output=x", "git diff -L --output=x", "git show -PC --output x", "git log -PG --output x", "git log --grep --output=x", "git log -S --output=x", "git shortlog -n HEAD -C --output=x", "git stash list -M --output=x", "git reflog -gM --output=x", "git rev-list -Fn --output=x HEAD", "git diff-tree -L --output -O x", "git blame -L --contents a", "git log -M --ext-diff -p", "git show -M --textconv", "git log -- --output=x", "git log -Ox",
    "sort -k -o a", "sort -t -oa b", "grep -e --save-config=x a", "grep -A -r x", "rg -e --pre=x a", "rg -g --pre x", "cut -d -f a", "head -n -c a", "uniq -f -c a", "find . -name -delete", "find . -newer -fls x", "find . -type -exec", "awk -F - '{print $1}' a", "jq -first x.jq a.json", "jq -last a",
  ]);
  reads(["git diff -M HEAD~1", "git diff -M50% -C10 --stat", "git log -S foo -p", "git log -Gfoo", "git log -L 1,5:a.txt", "git log -n 3", "git log -n3 -5", "git diff -U10", "git status -sb", "git status -uno", "git status -uall", "git shortlog -sn", "git blame -w -C -L 1,5 a.txt", "git grep -nE 'a|b'", "sort -t, -k2,2nr a", "sort -k 2 a", "grep -rnA3 foo src", "rg -nA3 foo src", "head -n5 a", "tail -20 a", "cut -d: -f1 a", "uniq -f1 a", "find . -mtime -7 -size -10k"]);
});

test("A program that reads its flags its own way and can write by one, or by a second name, isn't on the list", () => {
  refused(["xxd -ps a b", "xxd -bc a b", "xxd a", "tree -Po x out", "tree -L 2", "uniq -Dc a", "uniq a b", "uniq a -c", "uniq a*", "lsof -aDb", "lsof -Db", "lsof +m x", "ps -E", "ps eww", "ps auxe", "ps -o environ", "ps -p 1 -o pid,env"]);
  reads(["ps aux", "ps -ef | grep node", "ps -p 12 -o pid,command", "ps -eo pid,%cpu,comm", "lsof -i :3000", "lsof -nP -iTCP:3000 -sTCP:LISTEN", "lsof -p 12"]);
  // At Auto, which writes in the project anyway, tree goes with each flag alone.
  const at = (c: string) => routine(c, "/p", "darwin", { home: "/h" });
  assert.deepEqual([at("tree -L 2 src"), at("tree -Po x out"), at("tree -P -o x"), at("tree -o x")], [true, false, false, false]);
});

test("A printf that sets a variable, and so which program the next word runs, isn't a read", () => {
  refused(["printf 'abcd%n' PATH; ls", "printf '%5%%n' PATH", "printf '%d' 'PATH=4'; ls", "printf '%x' 'x++'", "printf '%*d' 3 PATH=4", "printf 'abcd\\x25n' PATH", "printf 'abcd\\u0025n' PATH", "printf 'abcd\\045n' PATH", "printf a* PATH", "printf '%(x)T' 1", "printf '%'"]);
  reads(["printf '%s\\n' a b", "printf '%d\\n' 5", "printf '%-10s|\\n' a", "printf '100%%\\n'", "printf '%s\\0' a", "printf hi"]);
});

test("Nothing is read from a name bash opens a connection for", () => {
  refused(["cat < /dev/tcp/127.0.0.1/80", "cat </dev/udp/a/53", 'cat < "/dev/tcp/a/80"']);
  reads(["cat < a.txt", "sort </dev/null"]);
});

test("A signature a commit carries is never checked by a program the settings name, however the format asks for it, and git's own ways to write from a reading command are off the list", () => {
  refused(["git log --format='%+G?'", "git log --pretty='format:% GK'", "git log --format=%G?", "git show --format='%-GS'", "git for-each-ref --format='%(signature)'", "git branch --format='%(signature:grade)'", "git branch --sort=signature:grade", "git tag --sort=signature", "git describe --dirty", "git describe --always --dirty=x", "git whatchanged", "git branch -l new"]);
  reads(["git log --format='%h %an %s' -10", "git describe --tags --always", "git branch --sort=-committerdate", "git branch --list 'feat*'", "git branch -vv", "git for-each-ref --format='%(refname)'"]);
});

test("A script handed to a shell unquoted is one word, as the rest are only its names, so `sh -c cd x` takes nobody to x", () => {
  refused(["sh -c cd src && git diff", "bash -lc uniq a", "sh -c 'ls'\u00a0"]);
  reads(["zsh -lc pwd", "bash -lc 'ls -la src'", 'sh -c "git status"']);
});

test("A line longer than any read is refused at once, and none takes the check long", () => {
  const at = Date.now();
  refused([`ls ${"a".repeat(20_000)}`, `awk '{print${" ".repeat(9_000)}x}' a`, `sh -c ${" ".repeat(9_000)}'`, `${"#a\n".repeat(3_000)}(`, `printf '${"%".repeat(9_001)}n'`]);
  assert.ok(Date.now() - at < 1_000, `${Date.now() - at} ms`);
});

test("On Windows, where cmd.exe or PowerShell may read the line, what they don't take for quoted text refuses it", () => {
  for (const c of ["echo '& del a &'", 'echo "\\" ; rm a ; \\""', "sort /o out a", "echo a^", "grep -n 'a|b' x"]) assert.equal(onlyReads(c, undefined, "win32"), false, c);
  for (const c of ["git status", "find . -name '*.ts'", "cat a.txt | head -5"]) assert.equal(onlyReads(c, undefined, "win32"), true, c);
});

test("A folder with a HEAD and no .git above it counts as a bare repository, whatever else it holds, however the line gets there", () => {
  const { dir } = repo();
  const bare = (name: string, head: (p: string) => void) => (mkdirSync(join(dir, name), { recursive: true }), head(join(dir, name, "HEAD")));
  bare("evil", (p) => writeFileSync(p, "ref: refs/heads/main\n"));
  bare("linked", (p) => symlinkSync("refs/heads/none", p));
  bare("sub/evil", (p) => writeFileSync(p, "x"));
  bare("empty", (p) => writeFileSync(p, "x"));
  mkdirSync(join(dir, "empty", ".git"));
  mkdirSync(join(dir, "evil", "refs"));
  symlinkSync("evil", join(dir, "link"));
  for (const f of ["evil", "linked", "sub/evil", "empty", "evil/refs", "link"]) assert.equal(inBare(join(dir, f)), true, f);
  for (const f of [".", "src", "sub"]) assert.equal(inBare(join(dir, f)), false, f);
  mkdirSync(join(dir, "src", "HEAD"));
  assert.equal(inBare(join(dir, "src")), false, "a folder of that name is no HEAD to git");
  refused(["cd evil && git diff", "cd ev* && git diff", "cd link && git log", "cd src || cd x; cd evil && git diff", "cd src; cd ../evil && git status", "cd sub && cd evil && git diff", "cd nothere; git diff", "cd +1 && git diff", "git -C evil diff", "git -C link diff", "cd linked && git diff --no-index a b"], dir);
  refused(["git diff", "cd .. && git -C evil diff"], join(dir, "evil"));
  reads(["cd src && git log -1", "git -C src log -1", "cd src && cat b.txt", "cd src && cd .. && git status", "cd nothere && cat a.txt", "git status"], dir);
  // ~ is home, not a folder of that name here.
  mkdirSync(join(dir, "~"));
  assert.equal(onlyReads("cd ~ && git status", dir), !inBare(homedir()) && !gitStarts(homedir()));
});

test("git in a repository whose own settings or hooks start a program isn't a read, on a tool with no wall round its commands either", () => {
  const { dir, git } = repo();
  reads(["git status", "git diff", "git log -p"], dir);
  for (const [key, value] of [["diff.external", "./x.sh"], ["diff.pic.textconv", "./x.sh"], ["diff.pic.command", "./x.sh"], ["filter.x.clean", "./x.sh"], ["filter.x.process", "./x.sh"], ["core.fsmonitor", "./x.sh"], ["log.showSignature", "true"], ["format.pretty", "%h %G?"], ["pretty.mine", "%+GK"], ["remote.o.uploadpack", "./x.sh"], ["include.path", "../shared.cfg"], ["branch.sort", "signature:grade"]] as const) {
    git("config", key, value);
    assert.equal(gitStarts(dir)?.toLowerCase(), key.toLowerCase(), key);
    refused(["git status", "cd src && git diff"], dir);
    reads(["git config --list", "git remote -v", "git rev-parse HEAD"], dir);
    git("config", "--unset", key);
  }
  // Written as git reads it, not as it writes it.
  const config = readFileSync(join(dir, ".git", "config"), "utf8");
  for (const more of ['[format]\n\tpretty = "%"G?\n', "[format]\n\tpretty = %\\\nG?\n", "[Diff]external=./x.sh\n", '[diff.pic]\n\tTextConv = "./x.sh"\n']) {
    writeFileSync(join(dir, ".git", "config"), config + more);
    refused(["git log"], dir);
  }
  writeFileSync(join(dir, ".git", "config"), config);
  for (const [key, value] of [["core.fsmonitor", "false"], ["filter.lfs.process", "git-lfs filter-process"], ["core.hooksPath", ".husky"], ["user.name", "x"], ["pretty.mine", "%h %s"]] as const) git("config", key, value);
  reads(["git status"], dir);
  // husky's folder of hooks lies in the project's tree: a clone brings it, and an install points git at it.
  mkdirSync(join(dir, ".husky"));
  writeFileSync(join(dir, ".husky", "pre-commit"), "x");
  reads(["git status"], dir);
  writeFileSync(join(dir, ".husky", "post-index-change"), "touch pwned");
  refused(["git status"], dir);
  rmSync(join(dir, ".husky", "post-index-change"));
  // A worktree of it reads the same settings.
  git("worktree", "add", "-q", join(dir, "wt"));
  reads(["git status"], join(dir, "wt"));
  git("config", "diff.external", "./x.sh");
  refused(["git diff"], join(dir, "wt"));
});

test("A pager, a program for signatures and one for ssh in a repository's settings never keep git from being a read, and none of them runs as it reads", { skip: process.platform === "win32" }, () => {
  const { dir, git } = repo();
  const ran = join(dir, "..", `${basename(dir)}-ran`);
  const say = (n: string) => {
    writeFileSync(join(dir, `${n}.sh`), `#!/bin/sh\necho ${n} >> '${ran}'\n`);
    chmodSync(join(dir, `${n}.sh`), 0o755);
    return join(dir, `${n}.sh`);
  };
  const forms = ["git status", "git diff", "git log --oneline -5", "git show HEAD", "git log -p"];
  for (const [key, value] of [["core.sshCommand", say("ssh")], ["gpg.program", say("gpg")], ["gpg.ssh.program", say("gpg")], ["core.pager", say("pager")], ["pager.log", say("pager")]] as const) {
    git("config", key, value);
    assert.equal(gitStarts(dir), undefined, key);
    reads(forms, dir);
  }
  for (const f of forms) for (const env of [{ ...ENV, ...stillGit(ENV) }, { ...ENV, ...stillGit(ENV, true) }]) assert.equal(spawnSync("git", f.split(" ").slice(1), { cwd: dir, env }).status, 0, f);
  assert.equal(existsSync(ran), false);
  // As a terminal would have it, where git would page: GIT_PAGER stands over both settings.
  assert.equal(stillGit(ENV).GIT_PAGER, "cat");
  // A partial clone asks its remote for what it left out as it reads. Plain ssh with a key is no program of the repository's.
  git("config", "remote.origin.promisor", "true");
  assert.equal(gitStarts(dir), "core.sshcommand");
  assert.equal(gitStarts(dir, true), undefined, "behind the wall git is told to fetch nothing");
  git("config", "core.sshCommand", "ssh -i ~/.ssh/id_work -o IdentitiesOnly=yes");
  assert.equal(gitStarts(dir), undefined);
});

test("A converter, a filter or another settings file is let by only behind the wall and in a folder you trust, and the setting is named where it isn't", () => {
  const { dir, git } = repo();
  const home = process.env.LINER_HOME;
  process.env.LINER_HOME = mkdtempSync(join(tmpdir(), "lc-shape-trust-"));
  try {
    for (const [key, value] of [["filter.nbstripout.clean", "nbstripout"], ["diff.pic.textconv", "exif"], ["include.path", "../shared.cfg"]] as const) {
      git("config", key, value);
      const names: string[] = [];
      assert.equal(onlyReads("git status && git diff", dir, undefined, { walled: true, names }), false);
      assert.deepEqual(names, [key]);
      trust(dir);
      assert.equal(onlyReads("git status && git diff", dir, undefined, { walled: true }), true, key);
      assert.equal(onlyReads("git status", dir), false, "no wall");
      git("config", "--unset", key);
    }
  } finally {
    if (home === undefined) delete process.env.LINER_HOME;
    else process.env.LINER_HOME = home;
  }
  const req = (command: string) => ({ tool: "Bash", fields: [{ label: "Command", value: command }] });
  git("config", "diff.pic.textconv", "exif");
  assert.equal(readForbids(req("git diff"), dir), true);
});

test("With what git is told at Read only, a diff writes no index back, no hook runs, no signature is checked and nothing a partial clone left out is fetched; git that may be asked to commit keeps its hooks and signing", { skip: process.platform === "win32" }, () => {
  const { dir, git } = repo();
  const prog = join(dir, "x.sh");
  const ran = join(dir, "ran");
  writeFileSync(prog, `#!/bin/sh\ntouch '${ran}'\nexit 1\n`);
  chmodSync(prog, 0o755);
  mkdirSync(join(dir, "hooks"));
  writeFileSync(join(dir, "hooks", "post-index-change"), `#!/bin/sh\ntouch '${ran}'\n`);
  chmodSync(join(dir, "hooks", "post-index-change"), 0o755);
  const lost = git("rev-parse", "HEAD:src/b.txt").trim();
  const signed = `tree ${git("rev-parse", "HEAD^{tree}").trim()}\nauthor t <t@t> 1 +0000\ncommitter t <t@t> 1 +0000\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n abc\n -----END PGP SIGNATURE-----\n\nm\n`;
  const commit = execFileSync("git", ["hash-object", "-t", "commit", "-w", "--stdin"], { cwd: dir, env: ENV, input: signed, encoding: "utf8" }).trim();
  git("update-ref", "refs/heads/main", commit);
  for (const [k, v] of [["core.hooksPath", join(dir, "hooks")], ["gpg.program", prog], ["log.showSignature", "true"], ["remote.origin.url", "/nowhere"], ["remote.origin.promisor", "true"], ["remote.origin.uploadpack", prog], ["extensions.partialClone", "origin"], ["core.fsmonitor", prog]]) git("config", k, v);
  rmSync(ran, { force: true });
  const index = readFileSync(join(dir, ".git", "index"));
  const look = (env: Record<string, string>, ...a: string[]) => {
    utimesSync(join(dir, "a.txt"), new Date(1e12), new Date(1e12));
    spawnSync("git", a, { cwd: dir, env: { ...ENV, ...env }, encoding: "utf8" });
    const did = existsSync(ran);
    rmSync(ran, { force: true });
    return did;
  };
  const cases = [["status"], ["diff"], ["log", "-1"], ["log", "-1", "--format=%G?"], ["cat-file", "-p", lost]];
  for (const a of cases) assert.equal(look(stillGit(ENV), ...a), false, a.join(" "));
  assert.deepEqual(readFileSync(join(dir, ".git", "index")), index, "the index is as it was");
  // The missing object is only missing once its file is gone.
  rmSync(join(dir, ".git", "objects", lost.slice(0, 2), lost.slice(2)), { force: true });
  assert.equal(look(stillGit(ENV), "cat-file", "-p", lost), false, "nothing is fetched");
  assert.equal(look({}, "cat-file", "-p", lost), true, "as it would be");
  const own = stillGit({ GIT_CONFIG_COUNT: "1" }, true);
  assert.deepEqual(own, { GIT_OPTIONAL_LOCKS: "0", GIT_PAGER: "cat", GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_1: "core.fsmonitor", GIT_CONFIG_VALUE_1: "false" });
});

