/*
  What the shell answers when a page asks for something of the computer's. Electron says yes to everything unless told otherwise;
  here the app's own page gets the three it uses (the clipboard for Copy, notifications, and the microphone to talk instead of
  typing), and every other page and permission gets no. The microphone is held tighter than the other two: only sound, never a
  camera with it, and only for the app's page itself, not for what else is served at the engine's address (a panel's frame, a
  plugin's, an add-on being checked).
*/
const ALLOWED = new Set(["clipboard-sanitized-write", "notifications"]);

/** `media`: what it would hear or see, as Electron says it: a list with a request, one word with a check. */
export function mayAsk(permission: string, url: string | undefined, appOrigin: string, media: readonly (string | undefined)[] = []): boolean {
  let at: URL;
  try {
    at = new URL(url ?? "");
  } catch {
    return false;
  }
  if (!appOrigin || at.origin !== appOrigin) return false;
  if (permission === "media") return media.length > 0 && media.every((m) => m === "audio") && (at.pathname === "/" || at.pathname === "/index.html");
  return ALLOWED.has(permission);
}

/** Where macOS and Windows turn an app's microphone on again after a no: the one place of the system's settings the page may open. */
export const micSettings = (platform: string) => (platform === "darwin" ? "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone" : platform === "win32" ? "ms-settings:privacy-microphone" : undefined);
