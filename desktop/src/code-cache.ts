/*
  Chromium keeps the compiled code of the page's scripts beside its cache, so a launch reads the app's two megabytes of code ready made.
  Two things kept that from the app. Its reader of answers off the main thread (BackgroundResourceFetch) starts to compile a script
  before it knows that the compiled one is there, and then uses its own (seen in a trace of Electron 44, Chromium 152). And the compiled code is
  only kept from a script's second load on, which for the app is its second launch after an update. main.ts calls this before Electron
  is ready.
*/
type App = { commandLine: { appendSwitch(name: string, value: string): void; getSwitchValue(name: string): string } };

export function useCompiledCode(app: App) {
  // Beside any the app was opened with: a switch given twice is taken once.
  const off = [app.commandLine.getSwitchValue("disable-features"), "BackgroundResourceFetch"].filter(Boolean).join(",");
  app.commandLine.appendSwitch("disable-features", off);
}
/** For a window of the app's own pages: its compiled code is kept from the first load on. */
export const KEEP_COMPILED = { v8CacheOptions: "bypassHeatCheck" } as const;
