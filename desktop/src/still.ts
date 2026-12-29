/*
  What a page may load while its still picture for the Library is taken (main.ts still). Nobody pressed anything for that: the
  Library takes it by itself, of a page an agent wrote, so it gets less than the same page in the Browser. No Electron here, so
  node can test it (desktop/test/still.test.ts).

  - A page in a file ("page") runs at its folder's own address, since a script it imports loads no other way, and could so read the
    project's files. It reaches that address and the hosts below, which hand out published code and fonts to anyone, and nothing
    else: what it read has nowhere to go.
  - A design ("design") loads from the web as its frame on Liner Design's canvas does, and like there it has no origin, so it can
    read nothing of the folder.
*/
export type StillKind = "page" | "design";

/** Hosts a page names for a library, a style or a font. Only what anyone can publish a package to or that serves fixed files, never one that answers for a site of its own. */
export const LIBRARY_HOSTS: ReadonlySet<string> = new Set(["unpkg.com", "cdn.jsdelivr.net", "fastly.jsdelivr.net", "esm.sh", "esm.run", "cdnjs.cloudflare.com", "ga.jspm.io", "cdn.skypack.dev", "ajax.googleapis.com", "cdn.tailwindcss.com", "code.jquery.com", "d3js.org", "threejs.org", "fonts.googleapis.com", "fonts.gstatic.com", "www.gstatic.com"]);

/** Whether the page whose picture is taken, served at `home`, may ask for `url`. */
export function mayLoad(kind: StillKind, home: string, url: string, method = "GET") {
  const to = URL.parse(url);
  const at = URL.parse(home);
  if (!to || !at) return false;
  if (to.protocol === "data:" || to.protocol === "blob:") return true;
  if (method !== "GET" && method !== "HEAD") return false;
  if (to.protocol === at.protocol && to.host === at.host) return true;
  if (to.protocol !== "https:") return false;
  return kind === "design" || (to.port === "" && LIBRARY_HOSTS.has(to.hostname));
}

/**
  What an answer is given on its way in. A page: a Connection-Allowlist, since WebRTC and WebTransport ask nothing of the rules above
  (contracts/src/panel.ts has why); a library's address without its version is a redirect, which the list lets through and the rules
  still judge. It also may not download, print or ask, which would put a window of the system's before the person. A design: no origin.

  A frame in the page and a worker's file have a list of their own or none, so every answer gets it, not the page's alone: a worker runs
  whatever its file says it is. But a frame's that isn't a page is a file to download, and on that this header ends the whole app (Electron 44).
*/
export function stillHeaders(kind: StillKind, home: string, a: { type?: string; frame: "main" | "sub" | undefined }): Record<string, string[]> {
  if (kind === "design") return a.frame === "main" ? { "content-security-policy": ["sandbox allow-scripts"] } : {};
  if (a.frame && !PAGE.test(a.type ?? "")) return {};
  const places = [new URL(home).origin, ...[...LIBRARY_HOSTS].map((h) => `https://${h}`)];
  return { "connection-allowlist": [`(${places.map((p) => `"${p}/*"`).join(" ")});redirects=allow`], "content-security-policy": ["sandbox allow-scripts allow-same-origin"] };
}
/** What a page or a frame that runs anything is. */
const PAGE = /html|xml|svg/i;

/** One header of an answer, whatever the case of its name. */
export const headerOf = (all: Record<string, string[]> | undefined, name: string) => Object.entries(all ?? {}).find(([k]) => k.toLowerCase() === name)?.[1]?.join(", ");

/** Whether an answer isn't let in: a file to download, or a page or a frame that doesn't say what it is, which would be guessed after its headers were set. */
export const turnedAway = (a: { type?: string; disposition?: string; frame: "main" | "sub" | undefined }) => /^\s*attachment/i.test(a.disposition ?? "") || (a.frame !== undefined && !a.type);
