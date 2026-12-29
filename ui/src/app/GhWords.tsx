/*
  What someone wrote on GitHub or Linear, drawn as GitHub shows it: a description and a comment in Inbox. gh-words.ts leaves
  out what GitHub hides and makes markdown of the HTML it takes, and Liner's own renderer draws that, so nothing written
  there is ever run as HTML here. A link opens in the browser. Styles: worklists.css (lc-wl-prose, lc-wl-fold).
*/
import { useMemo } from "react";
import { MarkdownLinks, parseMarkdown, renderMarkdown, type Block, type Run } from "@liner/pro/ai-kit/markdown";
import "@liner/pro/ai-kit/ai-kit.css";
import { bridge } from "./bridge";
import { BREAK, drawable, ghParts, type GhPart } from "./gh-words.ts";

const LINKS = { openExternal: (href: string) => bridge.openExternal(href) };

/** The lines a writer broke, as new lines in the text (its style keeps them): the parser would have joined them. */
const broken = (runs: Run[]): Run[] => runs.map((r) => ("runs" in r ? { ...r, runs: broken(r.runs) } : r.kind === "text" ? { ...r, text: r.text.replaceAll(BREAK, "\n") } : r));
const lined = (blocks: Block[]): Block[] =>
  blocks.map((b): Block => {
    if (b.kind === "p" || b.kind === "h") return { ...b, runs: broken(b.runs) };
    if (b.kind === "quote") return { ...b, blocks: lined(b.blocks) };
    if (b.kind === "list") return { ...b, items: b.items.map((it) => ({ ...it, runs: broken(it.runs), children: lined(it.children) })) };
    if (b.kind === "table") return { ...b, head: b.head.map((c) => ({ ...c, runs: broken(c.runs) })), rows: b.rows.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c, runs: broken(c.runs) })) })) };
    return b;
  });

function Parts({ parts }: { parts: GhPart[] }) {
  return parts.map((p, i) =>
    "md" in p ? (
      <div key={i} className="l-md lc-md">
        {drawable(p.md) ? renderMarkdown(lined(parseMarkdown(p.md)), { chunks: null }) : <p>{p.md.replaceAll(BREAK, "\n")}</p>}
      </div>
    ) : (
      <details key={i} className="lc-wl-fold">
        <summary className="l-focus">{p.fold || "Details"}</summary>
        <Parts parts={p.parts} />
      </details>
    ),
  );
}

/** The words, or `none` quietly when there are none, or only ones GitHub hides. */
export function GhWords({ text, none }: { text?: string; none: string }) {
  const parts = useMemo(() => ghParts(text ?? ""), [text]);
  if (!parts.length) return <p className="lc-wl-prose lc-quiet">{none}</p>;
  return (
    <div className="lc-wl-prose" data-md>
      <MarkdownLinks.Provider value={LINKS}>
        <Parts parts={parts} />
      </MarkdownLinks.Provider>
    </div>
  );
}
