/*
  Nothing of the chat shows through or beside what stands at its foot, in real Electron with the app's own styles: the cache's line over the box had no ground, so
  the words scrolled under it ran through its own; the box's Tinted glass showed them as grey smears; and a quote's rule stood out under its round corner
  (the owner's picture, 2026-12-27). Read from the pixels, since each of the three was right by the stylesheet alone.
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

/* The session's own parts by their classes, as Session.tsx and Composer.tsx nest them. */
const PAGE = `
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import "../liner/foundation.css";
import "./app.css";
import "./surfaces.css";
import "./session-page.css";
import "./timeline.css";
const root = createRoot(document.getElementById("root"));
const words = "The harbour master's own table says 04:12, eight minutes after ours, and that is the drying height of the bar at low water. ";
const Chat = () => <div className="lc-scroll-in">{Array.from({ length: 14 }, (_, i) => <div key={i}><p style={{ margin: "0 0 12px", fontSize: 15 }}>{words.repeat(3)}</p><blockquote style={{ margin: "0 0 12px", paddingLeft: 12, borderLeft: "3px solid currentColor" }}>{words.repeat(2)}</blockquote></div>)}</div>;
const Page = ({ o }) => (
  <div className="lc-paper" style={{ position: "absolute", inset: 0, display: "grid" }}>
    <section className="lc-thread" style={{ position: "relative", display: "flex", flexDirection: "column", minHeight: 0, containerType: "inline-size" }}>
      <div className="lc-stage" style={{ position: "relative", display: "flex", flex: 1, minHeight: 0 }}><div className="lc-scroll"><Chat /></div></div>
      <div className="lc-thread-foot">
        {o.live && <div className="lc-lp"><div className="lc-lp-row"><button type="button" className="lc-lp-b">Working</button></div></div>}
        <div className="lc-compose">
          <div className="lc-composer" data-variant="session" data-box={o.tall ? undefined : "one"}>
            {o.strip && <div className="lc-cold"><span className="lc-cold-t">The cache has expired</span><button type="button" className="lc-cold-go">Compact now</button></div>}
            {o.card && <div className="lc-dock"><div className="lc-dask" style={{ height: 90 }}>Allow it?</div></div>}
            <div className="lc-tray">
              {o.queue && <div className="lc-queued"><div className="lc-queued-row">Queued</div></div>}
              <div className="lc-card" style={o.tall ? { height: 120 } : undefined}><div className="lc-field-box"><textarea className="lc-field" rows={1} /></div></div>
            </div>
            <div className="lc-under"><span className="lc-under-t">This Mac</span></div>
          </div>
        </div>
      </div>
    </section>
  </div>
);
window.look = (o) => {
  const h = document.documentElement;
  h.dataset.theme = o.theme ?? "dark";
  h.dataset.composer = o.glass ?? "solid";
  if (o.bg) h.dataset.bg = "";
  else delete h.dataset.bg;
  flushSync(() => root.render(<div className="l-root l-scope"><Page o={o} /></div>));
  const foot = document.querySelector(".lc-thread-foot").getBoundingClientRect();
  document.querySelector(".lc-thread").style.setProperty("--lc-dock-h", Math.round(foot.height) + "px");
  // Not the scrollbar's own strip at the edge, which is seen to its end.
  return { x: 0, y: Math.ceil(foot.top), width: Math.floor(foot.width) - 16, height: Math.floor(foot.height) };
};
window.up = (n) => { const s = document.querySelector(".lc-scroll"); s.scrollTop = s.scrollHeight - s.clientHeight - 260 - n; };
window.chat = (on) => { document.querySelector(".lc-scroll-in").style.visibility = on ? "" : "hidden"; };
`;

const LOOKS = [
  { name: "the cache's line, dark", strip: true },
  { name: "the cache's line, light", strip: true, theme: "light" },
  { name: "tinted, dark", strip: true, glass: "tinted" },
  { name: "tinted, light", strip: true, glass: "tinted", theme: "light" },
  { name: "clear", glass: "clear" },
  { name: "one line and nothing over it" },
  { name: "tall, with messages waiting", tall: true, queue: true },
  { name: "a card that asks, and the live line", card: true, live: true },
  { name: "over a picture, tinted", strip: true, glass: "tinted", bg: true },
];
const cases = new Map<string, { name: string; worst: number; height: number }>();

before(
  () => {
    if (skip) return;
    const out = mkdtempSync(join(tmpdir(), "lc-foot-"));
    const esbuild = require("esbuild") as typeof import("esbuild");
    esbuild.buildSync({ stdin: { contents: PAGE, resolveDir: join(root, "ui/src/app"), loader: "tsx", sourcefile: "page.tsx" }, bundle: true, format: "esm", platform: "browser", jsx: "automatic", alias: { "@liner": join(root, "ui/src/liner"), "@contracts": join(root, "contracts/src") }, loader: { ".png": "dataurl", ".svg": "dataurl", ".woff2": "dataurl", ".webp": "dataurl", ".jpg": "dataurl" }, outfile: join(out, "page.js"), logLevel: "error" });
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
    const r = spawnSync(electron, [join(here, "foot-ground.app.cjs")], { encoding: "utf8", timeout: 60_000, env: { ...env, PROFILE: join(out, "profile"), PAGE_JS: join(out, "page.js"), PAGE_CSS: join(out, "page.css"), LOOKS: JSON.stringify(LOOKS) } });
    const lines = r.stdout.split("\n");
    for (const l of lines) if (l.startsWith("CASE ")) ((c) => cases.set(c.name, c))(JSON.parse(l.slice(5)));
    assert.equal(r.status, 0, lines.find((l) => l.startsWith("FAILED")) ?? r.stderr.slice(-2000));
  },
  { timeout: 90_000 },
);

for (const { name } of LOOKS)
  test(`Scrolled anywhere, no pixel of the chat is seen from the foot's top down: ${name}`, { skip }, () => {
    const c = cases.get(name);
    assert.ok(c && c.height > 60, `it wasn't drawn: ${JSON.stringify(c)}`);
    assert.equal(c.worst, 0, `${c.worst} pixels of the chat show in the foot`);
  });
