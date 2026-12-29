/*
  Run by still.test.ts inside real Electron, on a throwaway folder and with no window shown: the shell's own code for a still picture
  (still, taken from src/main.ts as it is written), on a screen with two pixels for each of the page's where the switch below is heard: a
  Mac goes by its own screen, and one without a sharp screen has one. One server is the page's
  folder; the other stands for anything else on this computer, and counts who says anything to it: a fetch, a picture and WebRTC over TCP, and
  WebTransport over UDP, from the page, a frame in it and its workers. A page that sends itself to a download ends nothing and asks nothing. Prints
  what the picture has where the script drew, whether the page read a file of its folder, and what of it is left afterwards.
*/
const { createServer } = require("node:http");
const net = require("node:net");
const dgram = require("node:dgram");
const { app, BrowserWindow, nativeImage, screen, session } = require("electron");
app.setPath("userData", process.env.USER_DATA);
app.commandLine.appendSwitch("force-device-scale-factor", "2");
app.commandLine.appendSwitch("use-mock-keychain");
app.dock?.hide();
app.on("window-all-closed", () => {});
const listen = (s) => new Promise((ok) => s.listen(0, "127.0.0.1", () => ok(s.address().port)));
app.whenReady().then(async () => {
  const { still } = require(process.env.STILL)({ BrowserWindow, session, isLocal: () => true, sealed: () => false, ...require(process.env.RULES) });
  const scale = screen.getPrimaryDisplay().scaleFactor;
  let outside = 0;
  let beats = 0;
  let folder = false;
  // Liner Code's own look at what listens here (surfaces.ts, in an engine or a test beside this one) asks every port by Node's fetch: not the page's.
  const other = await listen(net.createServer((s) => (s.on("error", () => {}), s.once("data", (d) => (/^user-agent: node\r$/im.test(d.toString("latin1")) || outside++, s.destroy())))));
  const packets = dgram.createSocket("udp4").on("message", () => outside++);
  await new Promise((ok) => packets.bind(0, "127.0.0.1", ok));
  // A design may load from the web, and reads nothing it could send.
  const away = `if (self.origin !== "null") try { new WebTransport("https://127.0.0.1:${packets.address().port}/x").ready.catch(() => {}); } catch {}`;
  const page = `<!doctype html><body style="margin:0;background:#fff"><canvas id="c" width="640" height="400"></canvas><script src="draw.js"></script><iframe src="kid.html" hidden></iframe>`;
  const script = `const g = document.getElementById("c").getContext("2d");
    const go = () => { new Image().src = "/beat?" + Math.random(); g.fillStyle = "#f00"; g.fillRect(100, 100, 200, 200); requestAnimationFrame(go); };
    go();
    fetch("/notes.txt").then((r) => r.text()).then((t) => { if (t === "notes") new Image().src = "/read"; }).catch(() => {});
    fetch("http://127.0.0.1:${other}/a").catch(() => {});
    new Image().src = "http://127.0.0.1:${other}/b";
    ${away}
    for (const w of ["w.js", "w.txt"]) try { new Worker(w); } catch {}
    if (window.origin !== "null") { const p = new RTCPeerConnection({ iceServers: [{ urls: "turn:127.0.0.1:${other}?transport=tcp", username: "a", credential: "b" }] }); p.createDataChannel("x"); p.createOffer().then((o) => p.setLocalDescription(o)); }`;
  const files = { "/index.html": ["text/html", page], "/draw.js": ["text/javascript", script], "/notes.txt": ["text/plain", "notes"], "/kid.html": ["text/html", `<script>${away}</script>`], "/w.js": ["text/javascript", away], "/w.txt": ["text/plain", away],
    "/leaves.html": ["text/html", `<body>x<script>location.href = "/x.zip"</script>`], "/makes.html": ["text/html", `<body>x<iframe src="/x.zip"></iframe><script>const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["x"])); a.download = "x.bin"; a.click(); a.href = "/x.zip"; a.click(); print();</script>`], "/x.zip": ["application/zip", "PK"] };
  const port = await listen(createServer((q, r) => {
    const at = q.url.split("?")[0];
    if (at === "/beat") beats++;
    if (at === "/read") folder = true;
    const f = files[at];
    r.writeHead(f ? 200 : 404, { "content-type": f?.[0] ?? "text/plain" }).end(f?.[1]);
  }));
  for (const kind of ["page", "design"]) {
    outside = 0;
    folder = false;
    const { jpg } = await still(`http://127.0.0.1:${port}/index.html`, 640, 400, kind);
    const img = nativeImage.createFromBuffer(Buffer.from(jpg, "base64"));
    const { width, height } = img.getSize();
    const at = (200 * scale * width + 200 * scale) * 4;
    const drawn = [...img.toBitmap().subarray(at, at + 3)].reverse().map((v) => (v > 127 ? "f" : "0")).join("");
    const windows = BrowserWindow.getAllWindows().length;
    // What was on its way as the window went still lands; after that, nothing more may.
    await new Promise((r) => setTimeout(r, 300));
    beats = 0;
    await new Promise((r) => setTimeout(r, 500));
    console.log(`STILL ${JSON.stringify({ kind, sharp: width === 640 * scale && height === 400 * scale, drawn, folder, outside, windows, ran: beats })}`);
  }
  let saves = 0;
  session.fromPartition("liner-still").on("will-download", (e) => e.defaultPrevented || saves++);
  for (const at of ["leaves", "makes"]) {
    const began = Date.now();
    const r = await still(`http://127.0.0.1:${port}/${at}.html`, 640, 400, "page").then(() => "drawn", () => "none");
    console.log(`STILL ${JSON.stringify({ kind: at, ended: r === "drawn" || r === "none", quick: Date.now() - began < 15_000, saves })}`);
  }
  await still(`http://127.0.0.1:${port}/gone.html`, 640, 400, "page").catch((e) => console.log(`STILL ${JSON.stringify({ kind: "missing", error: e.message })}`));
  app.exit(0);
}).catch((e) => (console.log(`FAILED ${e.stack}`), app.exit(1)));
