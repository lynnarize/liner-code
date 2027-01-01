/*
  The page of Liner Code Cli is written by hand and has no build, so nothing else notices when one of its numbers changes
  alone or a file it names is gone. Run with `node --test site-cli/page.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const page = read("public/index.html");

test("The squares, the headline, the figures and the shared link's picture tell the same memory for 100 agents", () => {
  const mb = Number(/<dt>([\d.]+) MB<\/dt>/.exec(page)?.[1]);
  assert.ok(mb > 0, "the page has a memory row");
  for (const [name, html] of [["index.html", page], ["og.html", read("og.html")]]) {
    const agents = /<dd class="cells agents"[^>]*>(.*?)<\/dd>/.exec(html)![1];
    const memory = /<dd class="cells memory"[^>]*>(.*?)<\/dd>/.exec(html)![1];
    assert.equal(agents.match(/<i/g)!.length, 100, `${name} draws 100 agents`);
    assert.equal(memory.match(/<i><\/i>/g)!.length, Math.floor(mb), `${name} draws a square for each whole megabyte`);
    assert.match(html, new RegExp(`<h1>100 agents in ${Math.round(mb)}&nbsp;MB</h1>`), `${name}'s headline`);
  }
  const part = Number(/\.memory \.part \{ width: (\d+)%/.exec(read("public/style.css"))![1]);
  assert.equal(part, Math.round((mb % 1) * 100), "the last square is as wide as what is left over");
  assert.ok(page.includes(`<dd>${mb} <small>MB</small></dd>`), "the figures");
  assert.ok(page.includes(`100 agents run at once in about ${Math.round(mb)} MB`), "the description");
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
