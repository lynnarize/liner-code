// Run by code-cache.test.ts in real Electron: a page with a big module script, loaded as the app's is, in one process after another.
// Says of each load how the script was read, from Chromium's own trace.
const { app, BrowserWindow, contentTracing } = require("electron");
const { createServer } = require("node:http");
const { readFileSync } = require("node:fs");
const { KEEP_COMPILED, useCompiledCode } = require(process.env.BUNDLE);
app.setPath("userData", process.env.USER_DATA);
if (process.env.AS_IT_IS !== "1") useCompiledCode(app);
const script = Array.from({ length: 6000 }, (_, i) => `export function f${i}(a) { const b = a + ${i}; return b * 2 > ${i} ? b : f${(i + 1) % 6000}(b); }`).join("\n") + "\nf1(2);\ndocument.title = 'run';";
app.whenReady().then(async () => {
  const server = createServer((req, res) => {
    if (req.url === "/big.js") return void res.writeHead(200, { "content-type": "text/javascript", "cache-control": "public, max-age=31536000, immutable" }).end(script);
    res.writeHead(200, { "content-type": "text/html", "cache-control": "no-cache" }).end('<!doctype html><title>x</title><script type="module" src="/big.js"></script>');
  });
  await new Promise((r) => server.listen(Number(process.env.PORT), "127.0.0.1", r));
  await contentTracing.startRecording({ included_categories: ["devtools.timeline", "v8", "disabled-by-default-v8.compile"] });
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, ...(process.env.AS_IT_IS === "1" ? {} : KEEP_COMPILED) } });
  await w.loadURL(`http://127.0.0.1:${server.address().port}/`);
  // The compiled code is written once the page is idle.
  await new Promise((r) => setTimeout(r, 2500));
  const { traceEvents } = JSON.parse(readFileSync(await contentTracing.stopRecording(), "utf8"));
  const read = traceEvents.find((e) => e.name === "v8.compileModule" && /big\.js/.test(e.args?.data?.url ?? ""))?.args.data;
  console.log(`READ ${JSON.stringify({ port: server.address().port, title: w.webContents.getTitle(), streamed: read?.streamed, ready: (read?.consumedCacheSize ?? 0) > 0 && read?.cacheRejected === false })}`);
  app.exit(0);
}).catch((e) => (console.log("FAILED", e), app.exit(1)));
