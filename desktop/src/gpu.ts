/*
  The app stays up when the graphics process can't: a driver fault, a bad external display or a remote desktop can end it again and
  again, and after the sixth time Chromium ends the whole app on purpose. The engine would go with it, and every turn, bot and
  routine on this computer, over a picture. main.ts calls this before Electron is ready.
*/

type App = {
  on(event: "child-process-gone", heard: (e: unknown, d: { type: string; reason: string; exitCode: number }) => void): unknown;
  off(event: "child-process-gone", heard: (e: unknown, d: { type: string; reason: string; exitCode: number }) => void): unknown;
  getGPUInfo(what: "basic"): Promise<unknown>;
  commandLine: { appendSwitch(name: string): void };
};

/**
  Takes Chromium's limit on those falls off, but only in its last way of drawing: the same switch also stops it going over to drawing
  in software, which is what helps, so it must have done that first. Then alone it gives no word of the graphics any more
  (getGPUInfo fails); what is drawn by then can't tell the two apart.
*/
export function keepAliveAfterLastGpuFallback(app: App) {
  const heard = (_e: unknown, d: { type: string; reason: string; exitCode: number }) => {
    if (d.type !== "GPU") return;
    console.error("[shell] the graphics process went:", d.reason, d.exitCode);
    app.getGPUInfo("basic").catch(() => {
      app.off("child-process-gone", heard);
      app.commandLine.appendSwitch("disable-gpu-process-crash-limit");
    });
  };
  app.on("child-process-gone", heard);
}
