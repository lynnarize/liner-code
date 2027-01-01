/*
  The page of Liner Code Cli is written by hand and has no build, so nothing else notices when one of its numbers changes
  alone or a file it names is gone. Run with `node --test site-cli/page.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const page = read("public/index.html");

test("The headline, the squares, the comparison and the shared link's picture tell the same memory for 100 agents", () => {
  const mb = Number(/<dt>(\d+) MB<\/dt>/.exec(page)?.[1]);
  assert.ok(mb > 0, "the page has a memory row");
  for (const [name, html] of [["index.html", page], ["og.html", read("og.html")]]) {
    const agents = /<dd class="cells agents"[^>]*>(.*?)<\/dd>/.exec(html)![1];
    const memory = /<dd class="cells memory"[^>]*>(.*?)<\/dd>/.exec(html)![1];
    assert.equal(agents.match(/<i/g)!.length, 100, `${name} draws 100 agents`);
    assert.equal(memory.match(/<i/g)!.length, mb, `${name} draws a square for each megabyte`);
    assert.ok(html.includes(`<h1>100 agents in ${mb}&nbsp;MB</h1>`), `${name}'s headline`);
  }
  assert.ok(page.includes(`100 agents run at once in about ${mb} MB`), "the description");
  assert.ok(page.includes(`<canvas data-mb="${mb}" data-us`), "its row in the comparison");
});

test("Each tool's squares, its figure beside them and its cell in the table are the same number", () => {
  const rows = [...page.matchAll(/<dt>([^<]+)<span>.*?<p class="mb">([\d,]+) MB.*?data-mb="(\d+)"/g)];
  assert.equal(rows.length, 4);
  const peak = /<th scope="row">Peak memory<small>100 agents<\/small><\/th>(.*?)<\/tr>/.exec(page)![1];
  for (const [, tool, shown, drawn] of rows) {
    assert.equal(Number(shown.replace(",", "")), Number(drawn), tool);
    assert.ok(peak.includes(`data-l="${tool}">${shown} MB<`), `${tool} in the table`);
  }
});

test("Every file that the page, its pictures and its styles name is there", () => {
  const named = [...page.matchAll(/(?:src|srcset|href)="([^"#]+)"/g)].flatMap((m) => m[1].split(",").map((s) => s.trim().split(" ")[0]));
  const styles = [...read("public/style.css").matchAll(/url\('([^']+)'\)/g)].map((m) => m[1]);
  const shared = [...page.matchAll(/content="https:\/\/cli\.linercode\.dev\/([^"]+)"/g)].map((m) => m[1]);
  const files = [...named, ...styles, ...shared].filter((f) => !/^https?:/.test(f));
  assert.ok(files.length > 10, "the page names files");
  for (const f of files) assert.ok(existsSync(new URL(`public/${f}`, import.meta.url)), f);
});

test("The install line that the page shows before its script runs is one that the site answers", () => {
  const redirects = read("public/_redirects");
  for (const file of ["install.sh", "install.ps1"]) {
    assert.ok(read("public/page.js").includes(`https://cli.linercode.dev/${file}`), file);
    assert.match(redirects, new RegExp(`^/${file} https://raw\\.githubusercontent\\.com/lynnarize/Liner-Code-CLI/main/${file} 302$`, "m"));
  }
  assert.ok(page.includes("curl -fsSL https://cli.linercode.dev/install.sh | sh"));
});
