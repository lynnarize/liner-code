/*
  All that a page drawn out of sight shows, as the engine looks through it before and after a picture once a login was ever filled
  (engine/src/agent-tools.ts picture): read by the browser itself (DOMSnapshot), so nothing of the page's own can answer for it, closed
  shadow roots and frames of its own site included. A frame of another site isn't in it: the look says that a part can't be looked into.
  No Electron here, so node can test it (desktop/test/outward.test.ts).
*/

export type Look = { doc: string; holds: boolean; cut: boolean; blind: boolean; text: string };
type Rare = { index: number[]; value: number[] };
/** The parts of a DOMSnapshot.captureSnapshot answer that are read: strings by their place in one list. */
export type Snapshot = {
  strings: string[];
  documents: { nodes: { nodeName?: number[]; attributes?: number[][]; inputValue?: Rare; contentDocumentIndex?: Rare }; layout: { nodeIndex: number[]; bounds: number[][]; text: number[] } }[];
};

/** The most that is looked through. */
const MOST = 600_000;

export function lookOf(s: Snapshot, doc: string): Look {
  const str = (i: number | undefined) => (i === undefined || i < 0 ? "" : (s.strings[i] ?? ""));
  const out: string[] = [];
  let blind = false;
  for (const d of s.documents) {
    for (const t of d.layout.text) if (t >= 0) out.push(str(t));
    const attrs = (n: number) => (d.nodes.attributes?.[n] ?? []).map(str);
    d.nodes.inputValue?.index.forEach((n, i) => {
      const a = attrs(n);
      const type = a[a.indexOf("type") + 1]?.toLowerCase();
      if (!a.includes("type") || type !== "password") out.push(str(d.nodes.inputValue!.value[i]));
    });
    const within = new Set(d.nodes.contentDocumentIndex?.index);
    d.layout.nodeIndex.forEach((n, i) => {
      if (/^(I?FRAME|OBJECT|EMBED)$/i.test(str(d.nodes.nodeName?.[n])) && !within.has(n) && (d.layout.bounds[i]?.[2] ?? 0) > 0 && (d.layout.bounds[i]?.[3] ?? 0) > 0) blind = true;
    });
  }
  const text = out.join("\n");
  return { doc, holds: false, cut: text.length > MOST, blind, text: text.slice(0, MOST) };
}

/** Looks now. `send` is the page's own debugger; its document's name is made new by the browser with each load. */
export async function lookAt(send: (method: string, params?: Record<string, unknown>) => Promise<unknown>): Promise<Look> {
  const { frameTree } = (await send("Page.getFrameTree")) as { frameTree: { frame: { loaderId: string } } };
  return lookOf((await send("DOMSnapshot.captureSnapshot", { computedStyles: [] })) as Snapshot, frameTree.frame.loaderId);
}
