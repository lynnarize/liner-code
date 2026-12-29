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
  What the page's own answer is given on its way in. A page: a Connection-Allowlist, since WebRTC asks nothing of the rules above
  (contracts/src/panel.ts has why); a library's address without its version is a redirect, which the list lets through and the rules
  still judge. A design: no origin.
*/
export function stillHeaders(kind: StillKind, home: string): Record<string, string[]> {
  if (kind === "design") return { "content-security-policy": ["sandbox allow-scripts"] };
  const places = [new URL(home).origin, ...[...LIBRARY_HOSTS].map((h) => `https://${h}`)];
  return { "connection-allowlist": [`(${places.map((p) => `"${p}/*"`).join(" ")});redirects=allow`] };
}
