/*
  Run by boot-look.test.ts inside real Electron: the shell itself (main.ts, bundled) as an installed copy starts it, on a throwaway
  home and beside an engine that never answers, so what is in the window is the shell's own boot screen. No window is shown. Prints
  what it is painted with, and the side the app is on.
*/
const { app, BrowserWindow, nativeTheme } = require("electron");
const { writeSync } = require("node:fs");
for (const k of ["show", "showInactive", "focus"]) BrowserWindow.prototype[k] = function () {};
app.focus = () => {};
require(process.env.SHELL_BUNDLE);
app.whenReady().then(async () => {
  app.dock?.hide();
  for (let i = 0; i < 200; i++) {
    const w = BrowserWindow.getAllWindows()[0];
    if (w && w.webContents.getURL().startsWith("data:") && !w.webContents.isLoading()) {
      writeSync(1, `SAW ${JSON.stringify({ ...(await w.webContents.executeJavaScript('({ ground: getComputedStyle(document.body).backgroundColor, says: document.body.innerText.trim(), seen: document.querySelector("p") ? getComputedStyle(document.querySelector("p")).opacity : "" })')), dark: nativeTheme.shouldUseDarkColors })}\n`);
      return app.exit(0);
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  app.exit(1);
});
