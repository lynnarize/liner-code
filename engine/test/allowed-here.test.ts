/*
  What a session was allowed for good ("Allow npm test here", on an ask's card) is seen and taken back as Allowed here (ui/src/app/Allowed.tsx), on the session's own list and in the menus of its row. It was
  a list in the permissions menu until the owner had it taken out there (2026-12-25), and for a day nothing showed it at all. The engine's side, that a yes
  taken back is asked again, is grants.test.ts's.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { allowedWords, grantName, TURN_WORDS } from "../../ui/src/app/ask-text.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const part = (s: string, from: string, to = "\n}\n") => {
  const a = s.indexOf(from);
  assert.ok(a >= 0, `${from} is gone`);
  return s.slice(a, s.indexOf(to, a));
};

test("What a session no longer asks about is on its list, in its row's menu in the sidebar, and in a design's title and row, and the permissions menu hasn't it", () => {
  // Off the page's ··· menu since 2026-12-26: the list beside the chat has it, there only while there is something.
  assert.match(part(src("OnSession.tsx"), "function Rows("), /const n = allowed\.yeses\.length;[\s\S]*<MenuRow\s*there=\{n > 0\}[\s\S]*?\{\(\) => \(n > 0 \? <AllowedRows \{\.\.\.allowed\} \/> : <MenuNone>/);
  assert.match(part(src("Sidebar.tsx"), "function SessionMenu("), /<AllowedHere thread=\{t\} close=\{close\} \/>/);
  assert.match(part(src("design/DesignFace.tsx"), "function useMore("), /\{thread && <AllowedHere thread=\{thread\} close=\{close\} \/>\}/);
  assert.match(src("design/Drawer.tsx"), /\{sessions\.has\(mk\) && <AllowedHere key=\{mk\} thread=\{sessions\.get\(mk\)!\} close=\{close\} \/>\}/);
  assert.doesNotMatch(src("Composer.tsx"), /AllowedHere|approval\.rules/);
});

test("The row is there only while there is something, with how many at its end, and each yes is taken back by its own word, never by a press on its row", () => {
  const all = src("Allowed.tsx");
  const menu = part(all, "export function AllowedHere(");
  assert.match(menu, /if \(!allowed\.yeses\.length\) return null;/);
  assert.match(menu, /<SubMenu title="Allowed here"[^\n]*value=\{allowed\.yeses\.length\}/);
  // The rows and the taking back are one part, for the menus and the list alike.
  const row = part(all, "export function useAllowed(") + part(all, "export function AllowedRows(");
  assert.match(row, /const yeses: Yes\[\] = thread\.remote \? \[\] :/, "another computer's session is answered here");
  // The saved ones show at once; the engine is asked for the one that isn't saved, and again as they change.
  assert.match(row, /const rules = read \?\? \{ grants: thread\.grants \?\? \[\], turn: false \};/);
  assert.match(row, /\}, \[thread\.id, thread\.status, saved\]\);/);
  assert.match(row, /<StillRow\s[\s\S]*?end=\{\s*<button type="button" role="menuitem"[^\n]*aria-label=\{`\$\{word\}: \$\{w\.title\}`\} onClick=\{\(\) => \(\(at\.current = i\), void back\(\[y\]\)\)\}>/);
  assert.match(row, /rpc\("approval\.forget", \{ threadId: thread\.id, kind: y\.kind, label: y\.label \}\)/);
  assert.match(row, /yeses\.length > 1 && \([\s\S]*?<Row title="Ask again for all"[^\n]*onPick=\{\(\) => void back\(yeses\)\}/);
  // What is left is read from the engine, not worked out here, so a yes that couldn't be taken back stays in the list.
  assert.match(row, /const left = await rpc\("approval\.rules"/);
});

test("Each yes says what it is for and how far it goes: a command as code, a tool by its name, a skill by its folder, and the rest of a turn", () => {
  assert.deepEqual(allowedWords({ kind: "rule", label: "npm test" }), { title: "npm test", code: true, tip: "Only this command goes ahead. Anything else still asks." });
  assert.deepEqual(allowedWords({ kind: "rule", label: "git commit, git push" }).code, true);
  assert.deepEqual(allowedWords({ kind: "rule", label: "Edit" }), { title: "Edits", tip: "Other tools still ask." });
  assert.equal(allowedWords({ kind: "rule", label: "WebFetch" }).title, "WebFetch");
  for (const label of ["~/.claude/skills/release-notes", "~/.claude/skills/release-notes/", "C:\\skills\\release-notes"]) {
    const w = allowedWords({ kind: "skill", label });
    assert.equal(w.title, "release-notes scripts");
    assert.ok(w.tip.startsWith(`${label}\n`), "the whole folder isn't said");
  }
  assert.match(TURN_WORDS.tip, /Auto/);
});

test("An ask's button for the session doesn't say a long command over again, and names what it covers when that is more than the command on the card", () => {
  const long = 'node "/private/var/folders/zq/b_4w8hpn6sn04yrzx3pv85ww0000gn/T/opencode/cdp.mjs" race';
  const name = (label: string, command?: string) => grantName({ kind: "rule", label }, command);
  // The card shows it whole right over the button, so the button is "Allow for this session".
  assert.equal(name(long, long), undefined);
  assert.equal(name(long, `cd "/a b/c" && ${long.replace(" race", "  race")}`), undefined, "the folder it goes to first and a second space aren't part of the rule");
  // A wider rule is never hidden behind those words.
  assert.equal(name("npm install", "npm install left-pad"), "npm install");
  assert.equal(name("curl", "curl https://example.com"), "curl");
  assert.equal(name(long, `${long} twice`), long);
  // A program by its file's name when its path is long, with its subcommand, and never as the plain program of that name.
  assert.equal(name("/Users/someone/projects/app/node_modules/.bin/eslint", "/Users/someone/projects/app/node_modules/.bin/eslint src"), "…/eslint");
  assert.equal(name('"/Applications/Some Long App.app/Contents/git" push', '"/Applications/Some Long App.app/Contents/git" push origin'), "…/git push");
  assert.equal(name("./git", "./git status"), "./git");
  // A tool's rule has no command.
  assert.equal(name("Edit"), "edits");
  assert.equal(name("WebFetch"), "WebFetch");
});

test("The ask's answers stay in one row: only the name in the button for the session is cut, never the words that set it apart from a yes for once", () => {
  const ask = part(src("Ask.tsx"), "function CommandAsk(");
  assert.match(ask, /\{YES_WORD\} <span className="lc-dask-also-n">\{also\.short\}<\/span> for this session/);
  assert.match(ask, /also\.short === undefined \? \(\s*<>\{YES_WORD\} for this session<\/>/);
  // What it covers is whole in its tooltip.
  assert.match(ask, /title=\{\[also\.whole, also\.stays\]/);
  const name = part(src("surfaces.css"), "\n.lc-dask-also-n {");
  assert.match(name, /max-width: 16ch;[\s\S]*text-overflow: ellipsis;/);
  assert.doesNotMatch(src("surfaces.css") + src("session-page.css"), /\.lc-dask-also \{/, "the whole button can be cut, or is hidden, again");
});
