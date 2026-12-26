/*
  The window login-fill.test.ts drives: one hidden window on the page it is given, scripts run in that page as they come in on stdin
  ({ id, js }), and pictures taken of it ({ id, shot: true }). Nothing here knows of logins.
*/
const { app, BrowserWindow } = require("electron");
const { createInterface } = require("node:readline");

app.setPath("userData", process.env.LOGIN_FILL_HOME);
app.commandLine.appendSwitch("use-mock-keychain");
app.dock?.hide();
app.on("window-all-closed", () => {});
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 900, height: 700, paintWhenInitiallyHidden: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  await w.loadURL(process.env.LOGIN_FILL_URL);
  const say = (x) => process.stdout.write(`SAID ${JSON.stringify(x)}\n`);
  createInterface({ input: process.stdin })
    .on("line", async (l) => {
      const { id, js, shot } = JSON.parse(l);
      try {
        say({ id, value: shot ? (await w.webContents.capturePage()).toPNG().toString("base64") : await w.webContents.executeJavaScript(js) });
      } catch (e) {
        say({ id, error: String(e?.message ?? e) });
      }
    })
    .on("close", () => app.exit(0));
  say({ id: "ready" });
});
