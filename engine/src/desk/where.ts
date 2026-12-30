/*
  Which addresses a bot's browser may open. On a server the fence round its account keeps it away from everything of the server's own
  (setup-script.ts); on the person's own computer nothing does but this, so a page can't have the bot open what only their network reaches:
  another program on this computer, a router's settings, a printer. Read by address, as a name can say anything.
*/
import { isIP } from "node:net";

/**
  The same for all a page loads, frames and workers in it too: Chrome finds none of these hosts. Rules of the browser's own, given as it
  starts, as what is told to one page never reaches another site's frame in it.
*/
export const HOST_RULES = ["localhost", "*.localhost", "*.local", "*.internal", "*.lan", "*.home.arpa", "127.*", "0.*", "10.*", "169.254.*", "192.168.*", ...Array.from({ length: 16 }, (_, i) => `172.${16 + i}.*`), ...Array.from({ length: 64 }, (_, i) => `100.${64 + i}.*`), "[*"].map((h) => `MAP ${h} ~NOTFOUND`).join(", ");

/** Whether an address is on this computer or the network it stands in. A bare number, an octal one and IPv6 come out as Chrome reads them. */
export function ownNetwork(url: URL): boolean {
  const h = url.hostname.toLowerCase().replace(/\.$/, "");
  // An IPv6 address typed by hand is nothing a bot needs.
  if (h.startsWith("[")) return true;
  if (!isIP(h)) return !h.includes(".") || /\.(?:localhost|local|internal|lan|home|arpa)$/.test(h);
  const [a, b] = h.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

/**
  Whether a page came from this computer or its network after all: a name on the web can lead there, whatever it says, and only the answer
  tells. One that came through a proxy of the person's on this computer has the proxy's port, not the page's own.
*/
export function cameFromHere(r: { url?: string; remoteIPAddress?: string; remotePort?: number }): boolean {
  const ip = (r.remoteIPAddress ?? "").toLowerCase().replace(/^\[|\]$/g, "").replace(/^::ffff:(?=\d+\.)/, "");
  const url = URL.parse(r.url ?? "");
  if (!url || !isIP(ip) || Number(url.port || (url.protocol === "https:" ? 443 : 80)) !== r.remotePort) return false;
  return isIP(ip) === 6 ? /^(?:::1?$|::ffff:|f[cd]|fe[89ab])/.test(ip) : ownNetwork(new URL(`http://${ip}/`));
}

export const OWN = "That address is on the person's own computer or network, which this browser doesn't open.";

/** The address a bot asked for, as one the browser may open: https where it named none. Else why not, in words. */
export function webAddress(typed: unknown): { url: string } | { why: string } {
  const s = typeof typed === "string" ? typed.trim() : "";
  if (!s || s.length > 4000 || /[\s\0]/.test(s)) return { why: "Say one web address, such as https://example.com/news." };
  const url = URL.parse(/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^/:]+:\d/.test(s) ? s : `https://${s}`);
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) return { why: "Only web pages open here (https or http)." };
  if (url.username || url.password) return { why: "An address with a name and a password in it isn't opened." };
  if (ownNetwork(url)) return { why: OWN };
  return { url: url.href };
}

/** Sites that sign nobody in while a program drives the browser: there the person gets the same browser with nothing driving it. */
export const PLAIN = /^(?:accounts\.google\.com|accounts\.youtube\.com)$/i;
export const wantsPlain = (url: string) => PLAIN.test(URL.parse(url)?.hostname ?? "");
