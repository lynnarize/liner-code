/*
  The document an agent's page (Page.tsx) loads in its sandboxed frame: the app's theme and a strict content policy first,
  what the agent wrote after them, and a line that reports its height and hands its links to the window. Kept apart from
  the card so the policy's place can be checked without a DOM. A page may come from a computer paired with this Mac (a
  mirrored session), so nothing in it may reach the network.
*/
import { PACE } from "../../../contracts/src/pace.ts";

/** The page as the frame loads it: the theme first, and how often it may move (pace.ts), then what the agent wrote, then a line that reports its height. */
export function documentOf(id: string, html: string, vars: Record<string, string>) {
  const root = Object.entries(vars)
    .map(([k, v]) => `${k}:${v || "initial"}`)
    .join(";");
  const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:"><style>:root{${root};color-scheme:light dark}html,body{margin:0}body{padding:16px 18px;background:var(--surface);color:var(--ink);font:13px/1.45 var(--font),system-ui,sans-serif}table{border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{padding:6px 10px;border-bottom:1px solid var(--line);text-align:left}th{font-weight:500;color:var(--ink-2)}code,pre{font-family:var(--font-mono),ui-monospace,monospace}</style><script>${PACE}</script>`;
  const tail = `<script>(()=>{const id=${JSON.stringify(id)};let last=0;const say=()=>{const b=document.body;const h=Math.ceil(b?b.getBoundingClientRect().height+parseFloat(getComputedStyle(b).marginTop)+parseFloat(getComputedStyle(b).marginBottom):document.documentElement.scrollHeight);if(h!==last){last=h;parent.postMessage({__linerPage:id,h},"*")}};new ResizeObserver(say).observe(document.body||document.documentElement);addEventListener("load",say);say();addEventListener("click",(e)=>{const a=e.target&&e.target.closest&&e.target.closest("a[href]");if(a&&/^(https?|mailto):/i.test(a.href)){e.preventDefault();parent.postMessage({__linerPage:id,open:a.href},"*")}});addEventListener("message",(e)=>{if(e.source!==parent||!e.data)return;if(e.data.__linerPing){last=0;say()}if(e.data.__linerTheme)for(const[k,v]of Object.entries(e.data.__linerTheme))document.documentElement.style.setProperty(k,v)})})()</script>`;
  const whole = /<html[\s>]/i.test(html);
  if (!whole) return `<!doctype html><html><head>${head}</head><body>${html}${tail}</body></html>`;
  /*
    A whole document gets the content policy at its very start, before anything it wrote: put after its first <head>, a
    <header> took it, and anything before <html> (an <img>, a <link>) loaded before it or left it out of the head, where
    the policy counts for nothing, so the page could reach the network. Its own <html> and <head> after it are read as
    the same ones, and its own doctype at the start gives way to this one.
  */
  const own = html.replace(/^\s*<!doctype[^>]*>/i, "");
  const withHead = `<!doctype html>${head}${own}`;
  return /<\/body>/i.test(withHead) ? withHead.replace(/<\/body>/i, `${tail}</body>`) : `${withHead}${tail}`;
}
