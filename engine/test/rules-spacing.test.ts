/*
  A command rule goes by the command, not by how it is spaced. `git push*` set to Never let `git  push`, `git<tab>push`,
  `git --no-pager push` and `cd app && git push` by, as the rule was held against the whole text, letter by letter. What a rule
  of yours lets go ahead covers no more for it. Asked of the runtime's own check, which every tool's steps come through. Run with
  `node --test engine/test/rules-spacing.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "./temp.ts";
import type { PermissionRule, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { globMatch } from "../src/risk.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";

const store = new Store(mkdtempSync(join(tmpdir(), "lc-rules-spacing-")));
store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-rules-spacing-dir-")), git: false, createdAt: Date.now() });
store.putThread({ id: "t", projectId: "p", title: "New session", agent: "forge", status: "idle", access: "auto", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() } as Thread);
const runtime = new Runtime(store, process.env);
type Target = { command?: string; path?: string };
const check = runtime as unknown as { ruleFor(t: Thread, target: Target): { action: PermissionRule["action"]; rule: PermissionRule } | null };

const rule = (action: PermissionRule["action"], pattern: string, kind: PermissionRule["kind"] = "command"): PermissionRule => ({ kind, pattern, action });
/** What the person's rules say of a command, as the runtime asks before a step. */
const says = (rules: PermissionRule[], command: string, more: Target = {}) => {
  store.settings.permissionRules = rules;
  return check.ruleFor(store.thread("t"), { command, ...more })?.action;
};

test("A deny or ask rule meets a command however many spaces and tabs stand between its words", () => {
  for (const action of ["deny", "ask"] as const)
    for (const command of ["git push", "git  push", "git\tpush origin main", "  git \t push  origin", "git \\\n  push origin", "git pu\\\nsh"]) assert.equal(says([rule(action, "git push*")], command), action, JSON.stringify(command));
  assert.equal(says([rule("deny", "git  push\t*")], "git push origin"), "deny", "the rule's own spaces count as one too");
  assert.equal(says([rule("deny", "git push*")], "git pushy"), "deny", "as it always was: the star takes anything");
  assert.equal(says([rule("deny", "git push*")], "git pull"), undefined);
});

test("Spaces inside quotes are part of the word, for the command and for the rule", () => {
  assert.equal(says([rule("deny", 'echo "a b"')], 'echo  "a b"'), "deny");
  assert.equal(says([rule("deny", 'echo "a b"')], 'echo "a  b"'), undefined);
  assert.equal(says([rule("deny", "echo 'a  b'*")], "echo   'a  b' c"), "deny");
  assert.equal(says([rule("allow", "cat 'a b'")], "cat 'a  b'"), undefined);
  assert.equal(says([rule("allow", String.raw`cat a\ b`)], String.raw`cat a\  b`), undefined, "an escaped space is a letter of its word, and the next one ends it");
});

test("Git's own options before the subcommand don't hide it from a deny or ask rule", () => {
  const hidden = ["git --no-pager push", "git  --no-pager   push origin", "git -C app push", "git -C 'my app' push", String.raw`git -C my\ app push`, "git -c user.name=x push", "git -c alias.x=status push", "git -c 'a.b=c d' push -f", "git --git-dir=/tmp/x push", "git --git-dir /tmp/x --work-tree . push", "git -P -C a -C b push", "/usr/bin/git --no-pager push"];
  for (const command of hidden)
    for (const action of ["deny", "ask"] as const) assert.equal(says([rule(action, command.startsWith("/") ? "*git push*" : "git push*")], command), action, command);
  assert.equal(says([rule("deny", "git push*")], "git -C push status"), undefined, "a folder called push is no push");
  assert.equal(says([rule("deny", "git push*")], "git log --grep push"), undefined);
  assert.equal(says([rule("deny", "git --no-pager push*")], "git --no-pager  push"), "deny", "a rule that names the option still meets it");
});

test("An allow rule covers what it did and the same command spaced wider, and nothing else", () => {
  const allow = [rule("allow", "git status*")];
  assert.equal(says(allow, "git status --short"), "allow");
  assert.equal(says(allow, "git \t status"), "allow");
  for (const command of ["git --no-pager status", "git -C /elsewhere status", "git -c core.pager=x status", "cd app && git status", "git status\nrm -rf src", "git \\\n status", "ls; git status"]) assert.equal(says(allow, command), undefined, command);
  // The person's order still decides for one command: a later allow that names it wins over a wider no before it.
  assert.equal(says([rule("deny", "git push*"), rule("allow", "git push origin docs")], "git push  origin docs"), "allow");
  assert.equal(says([rule("deny", "git push*"), rule("allow", "git push origin docs")], "git --no-pager push origin docs"), "deny");
  assert.equal(says([rule("ask", "npm *"), rule("allow", "npm test #*")], "npm test # all of it"), "allow");
  assert.equal(says([rule("deny", "git push*"), rule("allow", "src/**", "path")], "git push", { path: "src/a.ts" }), "allow", "a rule for a file that comes last wins, as before");
});

test("A command made of several parts is judged part by part, and the strictest answer holds", () => {
  const deny = [rule("deny", "git push*")];
  for (const command of ["a && git  push", "cd app && git push", "npm test; git push", "npm test;git\tpush", "true || git -C app push", "git status | git push", "sleep 1 & git push", "npm test\ngit push", "(git push)", "echo $(git --no-pager push)", "ls # it's\ngit push", "if npm test; then git push; fi", "{ git push; }", "npm test && CI=1 git push"]) assert.equal(says(deny, command), "deny", command);
  for (const command of ['git commit -m "a; git push"', "echo 'x && git push'", "npm test 2>&1", "ls # then git push", String.raw`echo a\;git push`]) assert.equal(says(deny, command), undefined, command);
  assert.equal(says([rule("deny", "git push*"), rule("allow", "git status*")], "git status && git push"), "deny", "what lets the first part by says nothing of the second");
  assert.equal(says([rule("deny", "git push*"), rule("ask", "npm *")], "npm test && git push"), "deny");
  assert.equal(says([rule("ask", "npm *"), rule("allow", "npm test && npm run lint")], "npm test && npm run lint"), "allow", "a rule that spells the whole of it out is about each part of it");
  assert.equal(says([rule("ask", "npm *")], "npm test && npm run lint"), "ask");
});

test("A step of several lines in quotes meets the rule, and the text of a file being written doesn't", () => {
  assert.equal(says([rule("deny", "git commit*")], 'git commit -m "one\n\ntwo"'), "deny");
  assert.equal(says([rule("deny", "git push*")], "cat > notes.md <<'EOF'\nThen it's\ngit push origin\nEOF\ngit add notes.md"), undefined);
  assert.equal(says([rule("deny", "git push*")], "cat > notes.md <<'EOF'\nThen it's\nEOF\ngit  push"), "deny");
  assert.equal(says([rule("deny", "git push*")], "bash <<'EOF'\ngit push origin\nEOF"), "deny", "a shell runs what it is handed");
});

test("A rule with many stars answers at once for a very long command", () => {
  const long = "a ".repeat(100_000);
  for (const command of [long, `git ${long}`, `"${"\\\"".repeat(100_000)}`, "'\"".repeat(100_000), "git --git-dir ".repeat(20_000), ";a".repeat(100_000), "cat <<".repeat(30_000), `git${" ".repeat(200_000)}x`]) {
    const from = performance.now();
    assert.equal(says([rule("deny", "*a*a*a*a*a*a*a*z"), rule("ask", "*? ?*? ?*q")], command), undefined);
    assert.equal(globMatch("**/a*a*a*a*a*/**/z", "a/".repeat(20_000), true), false);
    assert.ok(performance.now() - from < 10_000, `${command.slice(0, 20)} took ${Math.round(performance.now() - from)} ms`);
  }
});

test("A rule that is all stars is read like any other, however long", () => {
  const from = performance.now();
  assert.equal(says([rule("deny", "*".repeat(50_000))], "ls"), "deny");
  assert.equal(globMatch("**/".repeat(20_000), "a/b/", true), true);
  assert.ok(performance.now() - from < 10_000, `it took ${Math.round(performance.now() - from)} ms`);
});

test("A file's rule reads as it did: a star stays in its folder and two cross them", () => {
  for (const [pattern, path, fits] of [["**/.env*", ".env", true], ["**/.env*", "a/b/.env.local", true], ["**/.env*", "a.env", false], ["src/*.ts", "src/a.ts", true], ["src/*.ts", "src/a/b.ts", false], ["src/**", "src/a/b.ts", true], ["src/**/b.ts", "src/b.ts", true], ["src/**/b.ts", "src/xb.ts", false], ["a?c", "a/c", false], ["a?c", "ABC", true], ["src\\a.ts", "src/a.ts", true], ["a  b/*", "a b/c", false], ["(a|b)+", "a", false], ["", "a", false]] as const) assert.equal(globMatch(pattern, path, true), fits, `${pattern} ${path}`);
});

test("A deny or ask rule meets a command that double quotes run, and one a program such as sudo runs", () => {
  const rules = [rule("allow", "echo *"), rule("deny", "git push*")];
  for (const command of ['echo "$(git push)"', 'echo "a `git  push origin` b"', 'echo "$(cd app && git push)"', 'X="$(git push "origin")"', "sudo git push", "sudo -n -u me git push", "env A=1 git -C app push", "timeout -k 5 30s git push", "nohup git push &"]) assert.equal(says(rules, command), "deny", command);
  for (const command of ['echo "(git push)"', String.raw`echo "\$(git push)"`, "echo '$(git push)'", 'echo "$(date) git push"']) assert.equal(says(rules, command), "allow", command);
  assert.equal(says(rules, "git commit -m \"$(cat <<'EOF'\nSay when to\ngit push\nEOF\n)\""), undefined, "the words of a commit are no command");
  assert.equal(says([rule("deny", "sudo *")], "sudo git push"), "deny", "a rule that names the program still meets it");
  assert.equal(says([rule("allow", "git push*")], "sudo git push"), undefined, "an allow rule lets nothing more by");
});
