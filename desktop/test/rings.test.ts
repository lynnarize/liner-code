/*
  The ring round what has the keyboard, in real Electron with the app's own pop-up and styles. The browser rings whatever was pressed last as soon as any key goes
  down, Delete too: a pop-up got the system's own ring in the person's accent colour, its corners not the pop-up's, and a row of choices got a blue one (2026-12-26).
*/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "../../engine/test/temp.ts";
import { join } from "node:path";
import { before, test } from "node:test";

const here = import.meta.dirname;
const root = join(here, "../..");
const require = createRequire(import.meta.url);
const electron = (() => {
  try {
    return require("electron") as string;
  } catch {
    return "";
  }
})();
const noDisplay = process.platform === "linux" && !process.env.DISPLAY;
const skip = !electron || !existsSync(electron) ? "Electron isn't installed" : noDisplay ? "no display for Electron" : false;

const PAGE = `
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ringsForKeys } from "./bridge";
import { Dialog } from "./system";
import "../liner/foundation.css";
import "./app.css";
import "./system.css";
import "./bots/bots.css";
import "./bots/safety.css";
import "./settings/instabox.css";
ringsForKeys();
function Page() {
  const [way, set] = useState("one");
  const [size, setSize] = useState("s");
  return (
    <Dialog title="New computer" onClose={() => {}} width={500}>
      <p id="words">Nothing here takes the keyboard.</p>
      <input id="field" className="lc-field l-focus" defaultValue="cloud" />
      <div id="ways" className="lc-nb-box lc-sf-ways" role="radiogroup">
        {["one", "two"].map((id) => <label key={id} id={id} className="lc-sf-way"><input type="radio" name="way" className="l-sr-only" checked={way === id} onChange={() => set(id)} />{id}</label>)}
      </div>
      <label id="tile" className="lc-ibx-tile" style={{ position: "relative" }}><input type="radio" name="size" checked={size === "s"} onChange={() => setSize("s")} /><b>4 cores</b></label>
      <button type="button" id="shut">A plain button</button>
    </Dialog>
  );
}
createRoot(document.getElementById("root")).render(<div className="l-root l-scope"><Page /></div>);
`;

type Case = { name: string; has: string; rings: string[]; corners: number[][]; box: number };
const cases = new Map<string, Case>();

before(
  () => {
    if (skip) return;
    const out = mkdtempSync(join(tmpdir(), "lc-rings-"));
    const esbuild = require("esbuild") as typeof import("esbuild");
    esbuild.buildSync({ stdin: { contents: PAGE, resolveDir: join(root, "ui/src/app"), loader: "tsx", sourcefile: "page.tsx" }, bundle: true, format: "esm", platform: "browser", jsx: "automatic", alias: { "@liner": join(root, "ui/src/liner"), "@contracts": join(root, "contracts/src") }, loader: { ".png": "dataurl", ".svg": "dataurl", ".woff2": "dataurl", ".webp": "dataurl", ".jpg": "dataurl" }, outfile: join(out, "page.js"), logLevel: "error" });
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
    const r = spawnSync(electron, [join(here, "rings.app.cjs")], { encoding: "utf8", timeout: 60_000, env: { ...env, PROFILE: join(out, "profile"), PAGE_JS: join(out, "page.js"), PAGE_CSS: join(out, "page.css") } });
    const lines = r.stdout.split("\n");
    for (const l of lines) if (l.startsWith("CASE ")) ((c: Case) => cases.set(c.name, c))(JSON.parse(l.slice(5)));
    assert.equal(r.status, 0, lines.find((l) => l.startsWith("FAILED")) ?? r.stderr.slice(-2000));
  },
  { timeout: 90_000 },
);
const of = (name: string) => {
  const c = cases.get(name);
  assert.ok(c, `no result for ${name}`);
  return c;
};

test("Delete after a press in a pop-up draws no ring: not round the pop-up, a row of choices, a tile or a plain button", { skip }, () => {
  for (const id of ["words", "one", "tile", "shut"]) assert.deepEqual(of(`${id}, Delete`).rings, [], id);
});

test("A pop-up never gets a ring of its own, also where an arrow was pressed with nothing in it picked", { skip }, () => {
  assert.equal(of("words, Down").has, "dialog", "the pop-up has the keyboard, as it does in the app");
  assert.deepEqual(of("words, Down").rings, []);
});

test("The arrows and Tab still show where the keyboard is, and a choice's ring has the corners of its box", { skip }, () => {
  const [down, up] = [of("one, Down"), of("two, Up")];
  assert.deepEqual([down.rings, up.rings], [["two"], ["one"]]);
  const [first, last] = [up.corners[0], down.corners[0]];
  assert.deepEqual([first[0], first[1], last[2], last[3]], Array(4).fill(up.box), "a corner at the box's own isn't as round as it");
  assert.ok(first[2] < up.box && last[0] < up.box, "a corner between two rows is as round as the box's");
  assert.deepEqual(of("tile, Tab").rings, ["shut"]);
});

test("A field you type in keeps its ring as you delete in it", { skip }, () => {
  assert.deepEqual([of("field, Delete").has, of("field, Delete").rings], ["field", ["field"]]);
});
