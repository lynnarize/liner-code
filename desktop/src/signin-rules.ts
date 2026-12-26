/*
  What a sign-in page shown inside the app may load and where it may go (signin-page.ts does the showing). It is somebody else's page,
  so everything is no until it is on the short list here: https, to a site of the internet by its name. Never plain http, never this
  computer or one on its network, so not the engine, whose address the page is told as the place to come back to. Coming back is not a
  visit: the one address of the engine's that a sign-in ends at is taken from the page and asked by the shell itself.
  No Electron here, so node can test it (desktop/test/signin-page.test.ts).
*/

/** Names that mean this computer or its own network, whatever they resolve to. A name with no dot in it is one too. */
const NEAR = /(?:^|\.)(?:localhost|local|localdomain|internal|intranet|lan|home|corp|private|home\.arpa)$/;

/** Whether a host is a site of the internet by its name: no number, no name of this computer's network. */
export function isSite(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, "");
  // Every way of writing an IPv4 address (hex, one big number) is four numbers by the time the URL was read, and an IPv6 one is in brackets.
  return h.includes(".") && !h.startsWith("[") && !/^[\d.]+$/.test(h) && !NEAR.test(h);
}

/**
  Whether the page may ask for this at all: its own document, a frame, a script, a picture, a call or a socket. `standIn`: the origin of
  a stand-in on this computer, for a copy run from source with one (LINER_COMPOSIO_URL), and nothing in an app as it ships.
*/
export function mayLoad(url: string, standIn = ""): boolean {
  const u = URL.parse(url);
  if (!u) return false;
  // Made by the page itself, in its own memory.
  if (u.protocol === "data:" || u.protocol === "blob:") return true;
  if (standIn && u.origin === standIn) return true;
  return (u.protocol === "https:" || u.protocol === "wss:") && !u.username && !u.password && isSite(u.hostname);
}

/** Whether the window's own address may be this: as above, and never a page the page wrote itself, whose address says nothing of whose it is. */
export const mayShow = (url: string, standIn = ""): boolean => /^https?:/i.test(url) && mayLoad(url, standIn);

/** Google signs nobody in inside another program's window (its own rule), so a page that gets there goes on in the person's browser. */
export const needsBrowser = (url: string): boolean => {
  const u = URL.parse(url);
  return u?.protocol === "https:" && /^accounts\.(?:google\.[a-z.]{2,6}|youtube\.com)$/.test(u.hostname);
};

/** The one address a sign-in comes back to: the engine's own, at exactly this path (engine server.ts /apps/signed-in). */
export const comesBack = (url: string, engine: string): boolean => {
  const u = URL.parse(url);
  return Boolean(u && engine) && u!.origin === engine && u!.pathname === "/apps/signed-in" && !u!.username && !u!.password;
};

/** The stand-in's origin, from the environment of a copy run from source: by the engine's own rule (apps-composio/account.ts composioUrl), http on 127.0.0.1 alone. */
export function standInOf(env: NodeJS.ProcessEnv, packaged: boolean): string {
  const u = packaged ? null : URL.parse(env.LINER_COMPOSIO_URL ?? "");
  return u?.protocol === "http:" && u.hostname === "127.0.0.1" && !u.username && !u.password ? u.origin : "";
}

/** What stands over the page as its address: the host it is at, whole, in the letters a browser would use for a name that isn't what it looks like. */
export function hostOf(url: string): string {
  const u = URL.parse(url);
  return u && /^https?:$/.test(u.protocol) ? u.host : "";
}

/**
  Whose document a page shows, to stand over it as its name: the host of its address, and only where the frame's own origin says that it
  is that site's. "" where nobody can be named: an empty page (it is whoever's that opened it, and that one writes in it and reads what is
  typed there), one the page made itself (data, blob), and one held apart from its own site (sandboxed), whose origin is none.
*/
export function ownerOf(url: string, origin: string): string {
  const u = URL.parse(url);
  return u && u.origin !== "null" && u.origin === origin ? hostOf(url) : "";
}

export type Rect = { x: number; y: number; width: number; height: number };
/**
  Where the page stands in the window, from the place the app's page left for it (in its own pixels, at its zoom): whole pixels, inside
  the window, and nothing at all where there is no room or the numbers are no place.
*/
export function placeIn(r: Rect, zoom: number, size: { width: number; height: number }): Rect | undefined {
  const at = [r.x, r.y, r.width, r.height].map((n) => (Number.isFinite(n) ? n * zoom : NaN));
  if (at.some(Number.isNaN)) return undefined;
  const x = Math.max(0, Math.round(at[0]));
  const y = Math.max(0, Math.round(at[1]));
  const width = Math.min(size.width, Math.round(at[0] + at[2])) - x;
  const height = Math.min(size.height, Math.round(at[1] + at[3])) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : undefined;
}

/** The browser's own name for itself, without the app's and Electron's: a site is told which browser draws it, and not which program it is in. */
export const plainAgent = (agent: string): string => agent.replace(/\s(?:Liner[ -]?Code|Electron|@?[\w-]*liner[\w/-]*)\/\S+/gi, "");
