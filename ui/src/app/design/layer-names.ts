/*
  What a layer is called in Layers, on the canvas's pick tag, in the dock's chip and in the inspector's head: by what it
  is and holds, never by a guess at its tag or a class's few letters ("Div", "Wm"), and never the same as a sibling's.
  The frame's own agent names what it can (a name, a label, a title, the words in a text, a role like Navigation or List);
  what it could only guess from the tag or a short class is named here by its kind: a group says how many things it
  holds, a picture is a Picture, anything else a Box. Siblings that would still share a name are numbered in order.
  Pure, so it is checked without a page (engine/test/polish-faces.test.ts).
*/
// By path, not "@contracts", so the engine's tests can load this file as it is.
import type { TreeNode } from "../../../../contracts/src/index.ts";

/** A name the agent only guessed: the tag itself ("Div", "Span") or a class too short to say anything ("Wm"). Words in a text are never a guess. */
const guessed = (n: TreeNode) => n.kind !== "text" && (!n.name.trim() || n.name.trim().toLowerCase() === n.tag.toLowerCase() || n.name.trim().length <= 2);

/**
  What the frame's agent calls an element that has no name of its own (nameOf in contracts/src/frame-agent.js). It runs in the frame and
  speaks English, so the outline says these itself. A text is named by its words, which are the design's and stay as they are.
*/
const KIND: Record<string, { label: string }> = {
  Picture: { label: "Picture" }, List: { label: "List" }, Item: { label: "Item" }, Navigation: { label: "Navigation" }, Header: { label: "Header" }, Footer: { label: "Footer" }, Button: { label: "Button" }, Link: { label: "Link" },
  Section: { label: "Section" }, Main: { label: "Main" }, Aside: { label: "Aside" }, Form: { label: "Form" }, Field: { label: "Field" },
};

/** One layer's name by what it is, when the agent's was only a guess. */
export function layerName(n: TreeNode) {
  if (!guessed(n)) return (n.kind !== "text" && Object.hasOwn(KIND, n.name) && KIND[n.name].label) || n.name;
  if (n.kind === "image") return "Picture";
  if (n.kind === "stack") return n.children.length === 1 ? "Group of 1" : `Group of ${n.children.length}`;
  return "Box";
}

/** The outline with every layer named (layerName), and siblings that share a name numbered from 1 ("Box 1", "Box 2"). */
export function nameLayers(root: TreeNode): TreeNode {
  const named = root.children.map((c) => ({ ...nameLayers(c), name: layerName(c) }));
  const seen = new Map<string, number>();
  for (const c of named) seen.set(c.name, (seen.get(c.name) ?? 0) + 1);
  const at = new Map<string, number>();
  const children = named.map((c) => {
    if ((seen.get(c.name) ?? 0) < 2) return c;
    const k = (at.get(c.name) ?? 0) + 1;
    at.set(c.name, k);
    // A name that ends in a number takes a dot before its own ("Group of 3 · 2"), so the two numbers never run together.
    return { ...c, name: /\d$/.test(c.name) ? `${c.name} · ${k}` : `${c.name} ${k}` };
  });
  return { ...root, children };
}

/** The name the outline gives a layer, for what reads one layer alone (the inspector's head). */
export function nameIn(root: TreeNode | undefined, id: string): string | undefined {
  if (!root) return undefined;
  for (const c of root.children) {
    if (c.id === id) return c.name;
    const deeper = nameIn(c, id);
    if (deeper) return deeper;
  }
  return undefined;
}
