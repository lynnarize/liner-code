/*
  Run by gpu.test.ts inside real Electron, on a throwaway folder and with no window shown: a page that draws, whose graphics process
  (this app's own, by the number Electron gives for it) is ended again and again, as a bad driver does. Prints a line when the app has
  outlived eight of them; without the guard Chromium ends the app at the sixth.
*/
const { app, BrowserWindow } = require("electron");
const { writeSync } = require("node:fs");
app.setPath("userData", process.env.USER_DATA);
let falls = 0;
app.on("child-process-gone", (_e, d) => d.type === "GPU" && falls++);
if (process.env.GPU_BUNDLE) require(process.env.GPU_BUNDLE).keepAliveAfterLastGpuFallback(app);
app.whenReady().then(async () => {
  app.dock?.hide();
  const w = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  await w.loadURL("data:text/html,<canvas id=c></canvas><script>setInterval(()=>{c.getContext('2d').fillRect(0,0,9,9)},16)</script>");
  const end = Date.now() + 25_000;
  let last = 0;
  const timer = setInterval(() => {
    const gpu = app.getAppMetrics().find((m) => m.type === "GPU");
    if (falls < 8 && Date.now() < end) {
      if (gpu && gpu.pid !== last) {
        last = gpu.pid;
        try {
          process.kill(gpu.pid, "SIGKILL");
        } catch {
          // gone by itself
        }
      }
      return;
    }
    clearInterval(timer);
    writeSync(1, `STILL HERE after ${falls}\n`);
    app.exit(0);
  }, 400);
});
