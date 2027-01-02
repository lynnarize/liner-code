/*
  A working turn as one pill over the message box (ui/src/app/Timeline.tsx LiveLine): what it says, where it is, and what it opens. The
  words' pace is calm-words.test.ts's. The commands' few words run as a plain function; the wiring is read from the files as written, as
  layout-rules.test.ts does.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plainCommands } from "../../contracts/src/doing.ts";

const src = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const fn = (s: string, name: string) => {
  const at = s.search(new RegExp(`\\n(?:export )?function ${name}\\(`));
  assert.ok(at >= 0, `${name} is gone`);
  return s.slice(at, s.indexOf("\n}\n", at));
};

test("A command in the steps is a few words: its program and files by name, with no folders, flags or setting up", () => {
  assert.deepEqual(plainCommands('node "/private/var/folders/x/check-page.mjs" --width 1280'), ["node check-page.mjs"]);
  assert.deepEqual(plainCommands("pwd && ls -la && find . -name '*.js' | head -20"), ["ls", "find"]);
  assert.deepEqual(plainCommands("npm test"), ["npm test"]);
  // One that sets up alone still says what it is.
  assert.deepEqual(plainCommands("pwd"), ["pwd"]);
});

test("A command no few words stand for is said as it was typed: a loop, or quotes that never close", () => {
  for (const c of ["for f in *.js; do node $f; done", 'echo "half a quote']) assert.deepEqual(plainCommands(c), [], c);
});

test("Code, Liner Design, a scan and the side chat all say a working turn with the same pill over the message box", () => {
  for (const f of ["Session.tsx", "design/Chat.tsx", "security/ScanSession.tsx", "SideChat.tsx"]) assert.match(src(f), /<LiveLine threadId=/, `${f} has none`);
});

test("Escape shuts the pill's card and goes no further, so it doesn't stop the turn from the message box, and a press outside shuts it too", () => {
  const pill = fn(src("Timeline.tsx"), "LivePill");
  assert.match(pill, /e\.key === "Escape" && \(e\.preventDefault\(\), e\.stopPropagation\(\), setCard\(undefined\)\)/);
  assert.match(pill, /document\.addEventListener\("keydown", esc, true\);/, "the message box hears Escape first");
  assert.match(pill, /document\.addEventListener\("pointerdown", away, true\);/);
  assert.match(pill, /if \(!open\) return;/, "Escape is taken while no card is open");
});

test("The pill's words go by the calm rule, and never by each step as it comes", () => {
  assert.match(fn(src("Timeline.tsx"), "LivePill"), /const at = useCalm\(atNow\(/);
  // Two steps that say the same ("Running npm test" twice) slid one over the other, which said nothing new.
  assert.match(fn(src("Timeline.tsx"), "atNow"), /id: `\$\{verb\} \$\{target \?\? ""\}`/);
});

test("When a turn you watched ends, its folded line makes its own room, so the answer under it doesn't jump, and one that was over already stays still", () => {
  const sum = fn(src("Timeline.tsx"), "Summary");
  assert.match(sum, /if \(!came \|\| !row \|\| !next \|\| prefersReducedMotion\(\)\) return;/);
  assert.match(sum, /row\.animate\(\[\{ marginTop: /);
});
