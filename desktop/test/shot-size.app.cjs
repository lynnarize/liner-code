/*
  Run by shot-size.test.ts inside real Electron, on a throwaway folder and with no window shown: the shell's own code for a picture of a
  page out of sight (shoot, taken from src/main.ts as it is written), on a screen with two pixels for each of the page's. Prints how
  large the picture is, and what colour it has where the page has its button.
*/
const { app, BrowserWindow, nativeImage } = require("electron");
app.setPath("userData", process.env.USER_DATA);
// As a Mac's own screen has them, whatever screen this runs on.
app.commandLine.appendSwitch("force-device-scale-factor", "2");
app.commandLine.appendSwitch("use-mock-keychain");
app.dock?.hide();
app.on("window-all-closed", () => {});
app.whenReady().then(async () => {
  const { shoot } = require(process.env.SHOOT)({ BrowserWindow, isLocal: () => true, sealed: () => false, lookAt: async () => ({ doc: "d", text: "" }) });
  // A red button of 40 by 40 with its corner at 300, 200, on white.
  const url = `data:text/html,${encodeURIComponent('<body style="margin:0;background:#fff"><div style="position:absolute;left:300px;top:200px;width:40px;height:40px;background:#f00"></div>')}`;
  for (const looked of [false, true]) {
    const { png, looks } = await shoot(url, 800, 600, looked);
    const img = nativeImage.createFromBuffer(Buffer.from(png, "base64"));
    const { width, height } = img.getSize();
    // BGRA, a row after the other.
    const at = (x, y) => [...img.toBitmap().subarray((y * width + x) * 4, (y * width + x) * 4 + 3)].reverse().map((v) => (v > 127 ? "f" : "0")).join("");
    console.log(`SHOT ${JSON.stringify({ looked, width, height, button: at(320, 220), beside: at(360, 220), looks: looks?.length })}`);
  }
  app.exit(0);
}).catch((e) => (console.log(`FAILED ${e.stack}`), app.exit(1)));
