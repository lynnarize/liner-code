// The changelog, read from the repository's CHANGELOG.md at build time and turned into HTML.
// It only needs what that file uses: ## and ### headings ("## 0.2.4 (beta), 2026-11-09"),
// paragraphs, "- " lists with "  - " lists inside an item, **bold**, `code` and [links](url).
// Vite reads the file into the build itself (?raw), so it works wherever the pages are rendered.
// Taken as it is from site/src/lib/changelog.ts.
import text from '../../../CHANGELOG.md?raw';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s: string) =>
  esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" rel="noopener">$1</a>');

// lead is the release's first paragraph as written, body the HTML without it when it only says how to update (every
// release repeats that): the changelog page shows the lead's highlights as a line under the version instead.
export type Release = { version: string; date: string; title: string; html: string; lead: string; body: string };

export function releases(): Release[] {
  const out: Release[] = [];
  let cur: Release | null = null;
  let html: string[] = [];
  let para: string[] = [];
  let list: string[] | null = null;
  let item: string[] | null = null;
  // An item's own list ("  - " under it), the one of those being read, and the item's words after it.
  let subs: string[] | null = null;
  let sub: string[] | null = null;
  let after: string[] | null = null;
  const flushSub = () => { if (sub && subs) subs.push(`<li>${inline(sub.join(' '))}</li>`); sub = null; };
  const flushItem = () => {
    flushSub();
    if (item && list) list.push(`<li>${inline(item.join(' '))}${subs ? `<ul>${subs.join('')}</ul>` : ''}${after ? `<p>${inline(after.join(' '))}</p>` : ''}</li>`);
    item = null; subs = null; after = null;
  };
  const flushList = () => { flushItem(); if (list) html.push(`<ul>${list.join('')}</ul>`); list = null; };
  const flushPara = () => {
    if (!para.length) return;
    // The first thing under a version, when it is a paragraph, is its lead.
    if (lead === null && html.length === 0) { lead = para.join(' '); leadAt = 1; }
    html.push(`<p>${inline(para.join(' '))}</p>`);
    para = [];
  };
  let lead: string | null = null;
  let leadAt = 0;
  const close = () => {
    flushPara(); flushList();
    if (cur) { cur.html = html.join('\n'); cur.lead = lead ?? ''; cur.body = html.slice(lead !== null && /Update from/.test(lead) ? leadAt : 0).join('\n'); out.push(cur); }
    html = []; lead = null; leadAt = 0;
  };
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    const h2 = /^## (.+)$/.exec(line);
    if (h2) {
      close();
      const m = /^(\d+\.\d+\.\d+)\s*(\(([^)]+)\))?,?\s*(.*)$/.exec(h2[1]);
      cur = { version: m ? m[1] : h2[1], title: m?.[3] ?? '', date: m?.[4] ?? '', html: '', lead: '', body: '' };
      continue;
    }
    if (!cur) continue;
    const h3 = /^### (.+)$/.exec(line);
    if (h3) { flushPara(); flushList(); html.push(`<h3>${inline(h3[1])}</h3>`); continue; }
    if (/^- /.test(line)) { flushPara(); if (!list) list = []; flushItem(); item = [line.slice(2)]; continue; }
    if (item && /^\s{2,}- /.test(line)) { flushSub(); subs ??= []; sub = [line.trim().slice(2)]; continue; }
    if (item && /^\s{2,}\S/.test(line)) {
      if (sub && /^\s{4,}/.test(line)) sub.push(line.trim());
      else if (subs) { flushSub(); (after ??= []).push(line.trim()); }
      else item.push(line.trim());
      continue;
    }
    if (!line.trim()) { flushPara(); if (item) flushItem(); continue; }
    flushList();
    para.push(line.trim());
  }
  close();
  return out;
}

const day = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T12:00:00Z') : null);
/** 2026-11-19 as 19 Nov. */
export const shortDate = (d: string) => day(d)?.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) ?? d;
/** 2026-11-19 as 19 November 2026. */
export const longDate = (d: string) => day(d)?.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) ?? d;
export const isoDate = (d: string) => (day(d) ? d : undefined);

/** What a release is about in a few words: the phrases its lead puts in bold, or else those its first items start with. */
export function highlights(r: Release, most = 3): string[] {
  const said = [...r.lead.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]);
  const clean = (list: string[]) =>
    list.map((t) => t.trim().replace(/[.:,]+$/, '').replace(/^New: /, '')).filter((t) => t && !/^(update from|the first beta)/i.test(t)).map((t) => t[0].toUpperCase() + t.slice(1));
  const picked = clean(said);
  const list = picked.length ? picked : clean([...r.body.matchAll(/<li><strong>([^<]+)<\/strong>/g)].map((m) => m[1]));
  // "Compact" and "/compact" are one thing said twice.
  const key = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, '');
  const once = list.filter((t, i) => list.findIndex((u) => key(u) === key(t)) === i);
  if (!once.length) { const head = /^([^:.]{3,40}):/.exec(r.lead); return head ? [head[1]] : []; }
  return once.slice(0, most);
}

/** 2026-11-19 as November 2026. */
export const monthOf = (d: string) => day(d)?.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) ?? d;
