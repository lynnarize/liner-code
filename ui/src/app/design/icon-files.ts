import { checkDrawing, checkIconStyle, iconDefault, type IconDrawing, type IconStyle } from "@contracts";

// Measure the accent that actually survives under the stroke at menu size. Thin fills can vanish entirely.
export function faintAccent(drawing: IconDrawing, style: IconStyle) {
  if (style.color === "none") return false;
  if (!drawing.accent || style.color.toLowerCase() === style.ink.toLowerCase()) return true;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 16;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  ctx.scale(16 / 24, 16 / 24);
  ctx.fill(new Path2D(drawing.accent), "evenodd");
  ctx.globalCompositeOperation = "destination-out";
  ctx.lineWidth = style.weight;
  ctx.lineCap = style.cap;
  ctx.lineJoin = style.cap === "round" ? "round" : "bevel";
  ctx.stroke(new Path2D(drawing.ink));
  const pixels = ctx.getImageData(0, 0, 16, 16).data;
  let area = 0;
  for (let i = 3; i < pixels.length; i += 4) area += pixels[i];
  return area < 2 * 255;
}

// The importer never attaches the source document. Only revalidated path numbers survive.
export function importIcon(html: string, id: string) {
  if (html.length > 16000 || /<!|<\?/i.test(html)) throw new Error("Choose a simple SVG without document declarations.");
  const root = new DOMParser().parseFromString(html, "image/svg+xml").documentElement;
  if (root.localName !== "svg" || root.getAttribute("viewBox")?.trim().split(/[\s,]+/).join(" ") !== "0 0 24 24" || root.querySelector("[transform],[style]") || root.hasAttribute("transform")) throw new Error("Choose a 24 × 24 SVG with plain paths.");
  const style: IconStyle = {
    ink: root.getAttribute("stroke") || iconDefault.ink,
    cap: root.getAttribute("stroke-linecap") === "square" ? "square" : "round",
    color: "none",
    weight: Number(root.getAttribute("stroke-width") || 1.5),
  };
  if (style.ink === "currentColor") style.ink = iconDefault.ink;
  const drawing = { id, ink: "", accent: "" };
  for (const child of root.children) {
    if (child.localName !== "path" || child.children.length || !child.getAttribute("d")) throw new Error("Only plain outline paths and an optional flat fill can be imported.");
    const fill = child.getAttribute("fill") ?? root.getAttribute("fill");
    if (fill === "none") drawing.ink += child.getAttribute("d");
    else if (fill && child.getAttribute("stroke") === "none" && !drawing.accent) {
      drawing.accent = child.getAttribute("d")!;
      style.color = fill;
    } else throw new Error("Choose an outline SVG with at most one separate accent path.");
  }
  checkIconStyle(style);
  return { drawing: checkDrawing(drawing), style };
}

export function downloadIcons(file: string, data: string | Uint8Array<ArrayBuffer>) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type: typeof data === "string" ? "image/svg+xml" : "application/zip" }));
  a.download = file;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
