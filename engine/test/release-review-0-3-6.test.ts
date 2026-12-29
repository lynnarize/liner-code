/*
  Faults found in the app's review before the 0.3.6 beta, each a thing a person would hit: an Escape that did two things, a
  mirrored session's keys acting on this Mac, Security's Archived offering only Archive, an asleep mirror's row moving as if
  it worked, a rename that dropped its name after an Escape, and Add-ons in the sidebar doing nothing from an add-on's page.
  Then an agent's page in the chat, which may come from a paired computer: its content policy could be stepped round, and
  its own script could open your browser with no press.
  The UI has no DOM runner here, so each is read from the source as written (precedent: message-box.test.ts).
  Run with `node --test engine/test/release-review-0-3-6.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { documentOf } from "../../ui/src/app/page-doc.ts";

const code = (file: string) =>
  readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

test("An Escape that puts the details card away stops no turn and answers no ask in the message box", () => {
  const composer = code("Composer.tsx");
  const from = composer.search(/onKeyDown=\{\(e\) => \{\s*if \(e\.nativeEvent\.isComposing/);
  assert.ok(from >= 0, "the message box's key handler moved");
  const keys = composer.slice(from);
  const guard = keys.search(/if \(e\.key === "Escape" && e\.nativeEvent\.defaultPrevented\) return;/);
  assert.ok(guard > 0, "the message box doesn't leave an Escape the details card took");
  assert.ok(guard < keys.indexOf("ask?.onKey(e)"), "an ask still hears the card's Escape first");
  assert.ok(guard < keys.indexOf('e.key === "Escape" && busy'), "Stop still hears the card's Escape first");
});

test("A mirrored session's keys open only what its own computer has for it, never a panel or a terminal on this Mac", () => {
  const session = code("Session.tsx");
  const from = session.search(/if \(!keysOn\.current\) return;\s*const has = thereNow\.current;\s*(?:\/\/[^\n]*\s*)?if \(has && !has\.surfaces\.length\) return;\s*(?:\/\/[^\n]*\s*)?if \(is\(e, "surface\.session"\)\)/);
  assert.ok(from >= 0, "the surface keys still act for a mirror");
  assert.match(session, /if \(!s \|\| !hasSurface\(has, s\.id\)\) return;/, "a key opens a surface a mirror doesn't have");
  // Its dock is shut where it has no surface (remote-panel.ts dockThere), so no room is made for a panel that is never drawn.
  assert.match(session, /const dock = useMemo\(\(\) => dockThere\(keptAs, there\)/, "a mirror still makes room for a panel it never draws");
  assert.match(session, /const belowOn = below && hasSurface\(there, "terminal"\);/, "a mirror still opens a terminal on this Mac");
});

test("Security's Archived rows bring a fix or a question back, rather than archive it again", () => {
  const side = code("security/Side.tsx");
  const button = side.slice(side.indexOf("const archiveButton ="), side.indexOf("const scanItem ="));
  assert.match(button, /t\.archived \?/, "an archived row still offers Archive");
  assert.match(button, /aria-label=\{`Bring \$\{name\} back`\}[^>]*onClick=\{\(\) => unarchive\(t, name\)\}/);
  assert.match(side, /const unarchive = \(t: Thread, name: string\) =>\s*void rpc\("thread\.update", \{ id: t\.id, archived: false \}\)/);
});

test("A mirror whose computer sleeps rests in its sidebar row, with no moving mark", () => {
  assert.match(code("Sidebar.tsx"), /const busy = !t\.archived && !asleepNow\(t\) && \(t\.status === "running"/, "an asleep mirror's row still draws the working mark");
});

test("Escape on a rename doesn't drop the next name given to a computer or an app", () => {
  // A computer's name is a field on its page: Escape puts the name back, and the flag goes with that blur.
  assert.match(code("settings/Computers.tsx"), /if \(dropped\.current \|\| !n\) el\.value = name;\s*else if \(n !== name\) onName\(n\);\s*dropped\.current = false;/);
  assert.match(code("settings/LinerMcp.tsx"), /title="Rename"[^\n]*setTimeout\(\(\) => \(\(dropped\.current = false\), setNaming\(a\.name\)\), 0\)/);
});

test("Add-ons in your menu comes back to the shelf from an add-on's own page", () => {
  const app = code("App.tsx");
  assert.match(app, /const showAddons = \(\) => \{[\s\S]*?go\(\{ kind: "library", part: "addons", at: Date\.now\(\) \}\);/);
  assert.match(app, /onAddons: showAddons,/);
  assert.match(app, /<LibraryPage key=\{view\.at\} /, "the page keeps the add-on open after a press on Add-ons");
});

test("An agent's page has its content policy before anything it wrote, however its document starts", () => {
  const policy = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\';';
  const pages = [
    // A <header> took the policy when it went after the first "<head".
    '<html><body><img src="http://x.test/a.png"><header>Hi</header></body></html>',
    // Content before <html> loaded before the policy, and put it outside the head, where it counts for nothing.
    '<img src="http://x.test/a.png"><html><head></head><body>Hi</body></html>',
    '<!DOCTYPE html><html><head><link rel="stylesheet" href="http://x.test/a.css"></head><body>Hi</body></html>',
    "<p>Just a fragment <img src=\"http://x.test/a.png\"></p>",
  ];
  for (const html of pages) {
    const doc = documentOf("p1", html, { "--ink": "#111" });
    assert.ok(doc.startsWith('<!doctype html><html><head><meta charset="utf-8">') || doc.startsWith('<!doctype html><meta charset="utf-8">'), `the page doesn't start with the policy: ${doc.slice(0, 60)}`);
    const at = doc.indexOf(policy);
    assert.ok(at > 0 && at < 80, "the policy isn't at the page's start");
    assert.ok(at < doc.indexOf("x.test"), `something the page loads comes before its policy: ${html}`);
    assert.equal(doc.match(/<!doctype/gi)?.length, 1, "the page has two doctypes");
    assert.match(doc, /parent\.postMessage\(\{__linerPage:id,h\}/, "the page no longer reports its height");
  }
});

test("A link out of an agent's page opens only after a press in that page, not when its own script asks", () => {
  const page = code("Page.tsx");
  assert.match(page, /const pressedIn = \(f: HTMLIFrameElement \| null\) => Boolean\(f\) && document\.activeElement === f && navigator\.userActivation\?\.isActive === true;/);
  assert.match(page, /if \(typeof e\.data\.open === "string"\) return void \(pressedIn\(frame\.current\) && /, "a page's script can open your browser by itself");
});
