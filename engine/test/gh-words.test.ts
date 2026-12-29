/*
  What people and bots write on GitHub, in the app (ui/src/app/gh-words.ts): what GitHub hides is left out, its HTML becomes
  the markdown the app draws, and code stays as written. Run with `node --test engine/test/gh-words.test.ts`.
*/
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { BREAK, drawable, ghParts, ghPlain } from "../../ui/src/app/gh-words.ts";
import { firstParagraph } from "../../ui/src/app/pr-over.ts";

const app = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
/** The one part a text without folds makes. */
const md = (text: string) => {
  const parts = ghParts(text);
  assert.ok(parts.length <= 1 && parts.every((p) => "md" in p), "the text made more than one part");
  return parts[0] && "md" in parts[0] ? parts[0].md : "";
};

/** Cloudflare's comment on a pull request, its data and addresses made short. */
const CLOUDFLARE = `[cloudflare-bot-data]: #eyJ2ZXJzaW9uIjoyLCJ3b3JrZXJfbmFtZSI6ImxpbmVyLWNvZGUifQ==

Cloudflare builds and deploys previews for this pull request. [Learn more about Cloudflare previews](https://developers.cloudflare.com/workers/#pull-request-comment).

<table>
  <thead>
    <tr>
      <th align="left">Worker</th>
      <th align="left">Status</th>
      <th align="left">Commit</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><a href="https://dash.cloudflare.com/?to=/59a4/production">site</a></td>
      <td align="center" valign="middle"><img src="https://imagedelivery.net/x/public" height="16" width="16" alt=""> <a href="https://dash.cloudflare.com/d/71cc">Deployed</a></td>
      <td>0ee09ce</td>
    </tr>
  </tbody>
</table>

<sub>Updated: <relative-time datetime="2026-12-29T04:42:44.897Z">Dec 29, 2026, 04:42 UTC</relative-time> | <a href="https://dash.cloudflare.com/p">Dashboard</a></sub>
`;

test("A bot's comment shows its words and its table, without the data it hides or a tag", () => {
  assert.equal(
    md(CLOUDFLARE),
    [
      "Cloudflare builds and deploys previews for this pull request. [Learn more about Cloudflare previews](https://developers.cloudflare.com/workers/#pull-request-comment).",
      "",
      "| Worker | Status | Commit |",
      "| --- | --- | --- |",
      "| [site](https://dash.cloudflare.com/?to=/59a4/production) | [Deployed](https://dash.cloudflare.com/d/71cc) | 0ee09ce |",
      "",
      "Updated: Dec 29, 2026, 04:42 UTC | [Dashboard](https://dash.cloudflare.com/p)",
    ].join("\n"),
  );
});

test("A description loses its hidden comments and keeps its markdown, and one that is only hidden says nothing", () => {
  assert.equal(md('<!-- data: {"a":"b"} -->\n_Asked by **Kai**_\n\n## What this changes\n\n- **One.** Two'), "_Asked by **Kai**_\n\n## What this changes\n\n- **One.** Two");
  assert.deepEqual(ghParts("<!-- only a template's note -->\n"), []);
  assert.deepEqual(ghParts("Words <!-- left open\nand the rest"), [{ md: "Words" }]);
  assert.deepEqual(ghParts(""), []);
});

test("Code stays as written: a comment, a tag or a link definition in it is not taken for one", () => {
  const code = "```html\n<!-- kept -->\n<b>kept</b>\n\n\n[kept]: #x\nlast &amp; line\n```";
  assert.equal(md(`Before\n\n${code}\n\nafter \`<!-- a -->\` and \`<td>\``), `Before\n\n${code}\n\nafter \`<!-- a -->\` and \`<td>\``);
  assert.equal(md("> ```\n> a\n> b\n> ```"), "> ```\n> a\n> b\n> ```");
  assert.equal(md("- one\n  ```\n  a\n    b\n  ```"), "- one\n  ```\n  a\n    b\n  ```");
  assert.equal(md("<pre>a &lt; b\n  c</pre>"), "````\na < b\n  c\n````");
});

test("The line breaks a writer made in a paragraph are kept, and lists, headings and tables keep their own lines", () => {
  assert.equal(md("one\ntwo<br>three"), `one${BREAK}two${BREAK}three`);
  assert.equal(md("# Head\nwords\n- a\n  more\n- b\n---\nend"), `# Head\nwords\n- a${BREAK}more\n- b\n---\nend`);
  assert.equal(md("say\n| a | b |\n|---|---|\n| 1 | 2 |"), "say\n| a | b |\n|---|---|\n| 1 | 2 |");
  assert.equal(md("> [!NOTE]\n> Mind this"), `> **Note**${BREAK}Mind this`);
});

test("GitHub's HTML becomes markdown, a name that isn't HTML's stays, and no picture or script address is kept as one", () => {
  assert.equal(md("<h2>Notes</h2><ul><li>One <b>two</b></li><li>Three<ul><li>Four</li></ul></li></ul>"), "## Notes\n\n- One **two**\n- Three\n  - Four");
  assert.equal(md("A Map<string> and a < b, <kbd>Esc</kbd>"), "A Map<string> and a < b, `Esc`");
  assert.equal(md('<a href="javascript:alert(1)">press</a>'), "press");
  assert.equal(md('![shot](https://x.test/a.png) <img src="https://x.test/b.png">'), "[shot](https://x.test/a.png) [Picture](https://x.test/b.png)");
  assert.equal(md("[![build](https://x.test/b.svg)](https://x.test/run)"), "[build](https://x.test/run)");
  assert.equal(md("See [the plan][1] and [docs].\n\n[1]: https://x.test/plan\n[docs]: <https://x.test/docs> \"Docs\""), "See [the plan](https://x.test/plan) and [docs](https://x.test/docs).");
  assert.equal(md("&lt;b&gt; &#42;as is&#42; &amp;"), "<b> \\*as is\\* &");
});

test("A part GitHub folds is a fold here too, with its markdown in it", () => {
  assert.deepEqual(ghParts("Bumps it.\n<details>\n<summary>Release <b>notes</b></summary>\n\n- one\n<details><summary>More</summary>two</details>\n</details>\nend"), [
    { md: "Bumps it." },
    { fold: "Release notes", parts: [{ md: "- one" }, { fold: "More", parts: [{ md: "two" }] }] },
    { md: "end" },
  ]);
});

test("A table whose cells have no row round them is a table all the same, and breaks no page", () => {
  assert.equal(md("<table><thead><th>Before</th><th>After</th></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>"), "| Before | After |\n| --- | --- |\n| 1 | 2 |");
  assert.equal(md("<table><td>one</td><td>two</td></table>"), "one\n\ntwo");
  assert.equal(firstParagraph("<table><td>one</td></table>"), "one");
});

test("A tag or a sign named like something JavaScript has is the writer's own words", () => {
  assert.equal(md("a <constructor> b &valueOf; <toString>c"), "a <constructor> b &valueOf; <toString>c");
});

test("What the app's renderer can't take is drawn as plain text: quotes inside quotes without end, and one line that never ends", () => {
  assert.equal(drawable("> > > said\n\n- a\n\n| a | b |\n| --- | --- |"), true);
  assert.equal(drawable("> ".repeat(2000) + "deep"), false);
  assert.equal(drawable("[".repeat(65_000)), false);
  assert.equal(drawable(`\`\`\`\n${"x".repeat(65_000)}\n\`\`\`\nafter`), true, "code is only laid out");
  assert.equal(drawable(`\`\`\`\na\n\`\`\`\n${"[".repeat(65_000)}`), false, "after the code it counts again");
  assert.match(app("GhWords.tsx"), /drawable\(p\.md\) \? renderMarkdown/);
});

test("Tags left open, closed twice or nested without end neither lose words nor hold the window up", () => {
  assert.equal(md("<b>bold and </i>on"), "**bold and on**");
  assert.equal(md("</td>words</table>"), "words");
  const began = performance.now();
  for (const s of ["<a ", "<b>", "<!-- ", "<table><tr><td>", "`a ``b ", "[a](", "![", "_a ", "<details>", "> ", "```\n", "<a \"", "[a]: ", "![a](" + " ".repeat(65_000)]) {
    const long = s.repeat(Math.max(1, Math.floor(65_536 / s.length)));
    ghParts(long);
    firstParagraph(long);
  }
  assert.ok(performance.now() - began < 4000, "a long text of marks takes seconds to read");
});

test("A pull request's first paragraph in the Overview is words, with no marks or hidden data", () => {
  assert.equal(firstParagraph('<!-- data -->\n_Asked by **Kai** · [the thread](https://x.test/a?b=c_d)_\n\n## What'), "Asked by Kai · the thread");
  assert.equal(firstParagraph("[bot-data]: #eyJ2\n\n- **Finds** `a_b*` and snake_case_name\n"), "- Finds `a_b*` and snake_case_name");
  assert.equal(ghPlain("2 * 3 * 4, __all__ \\*kept\\*"), "2 * 3 * 4, all *kept*");
});

test("Inbox draws a description and a comment through that, and never as HTML", () => {
  assert.match(app("worklists-parts.tsx"), /<GhWords text=\{text\} none="No description\." \/>/);
  assert.match(app("Inbox.tsx"), /<GhWords text=\{last\.body\} none="No words\." \/>/);
  assert.doesNotMatch(app("GhWords.tsx"), /dangerouslySetInnerHTML|innerHTML|<img/);
});
