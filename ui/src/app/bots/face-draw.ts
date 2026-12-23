/*
  Draws a bot's face (faces.ts) as SVG text: Matrix, a dark LED panel in the body's shape whose lit dots glow in the bot's
  colour, or Sticker, a holographic sticker with a white edge and a peeling corner. Under 22px a simpler drawing, with bars for
  eyes and no dot grid.

  A face is shown as pictures, not as SVG in the page (Face.tsx): the glows and shadows are SVG filters, and a filter in the page
  is worked out again on every frame something inside it moves. As pictures they are painted once, and only whole pictures fade
  or squash, which the compositor does alone. So a face that moves comes as a few layers, one over the next, and one that keeps
  still as a single one. It also keeps every gradient's id inside its own picture, so none repeats in the page.

  No React and no alias imports here, so plain Node can test it (engine/test/bots-faces.test.ts).
*/
import type { BotFace } from "../../../../contracts/src/bots.ts";
import { SHAPE_META, SHAPE_PATH, shapeOf, TINT_GLOW, tintOf, type FaceState, type FaceStyle } from "./faces.ts";

/** What a face looks like, apart from its size: `dark` is the app's look (the panel's rim is lighter there), `tiny` the small drawing. */
export type FaceDraw = { face: Partial<BotFace> | undefined; state: FaceState; style: FaceStyle; dark: boolean; tiny: boolean };
/** One picture of a face. `base` is under the rest; `eyes` blink; `flap` is the sticker's corner, over the eyes; c1 to c3 are the running dots; `badge` is the sparkle. */
export type LayerKey = "base" | "eyes" | "flap" | "c1" | "c2" | "c3" | "badge";
export type FaceLayer = { k: LayerKey; svg: string };

/** Under this many pixels a face is the small drawing. */
export const TINY_UNDER = 22;
/** The room round the 32 box in each picture, for the shadow, the glow, the sticker's edge and the sparkle: a picture cuts off what is past its edge. */
export const PAD = 6;

const f2 = (v: number) => +v.toFixed(2);
/** The middle of a body's eyes, down the 32 box. */
const eyeY = (k: number) => f2(16 + 1.2 * k);
/** Where the eyes' middle is in a picture, in percent, for them to close towards. */
export const eyeLine = (shape: string | undefined) => f2(((eyeY(SHAPE_META[shapeOf(shape)].k) + PAD) / (32 + 2 * PAD)) * 100);

type Dot = [number, number];
/* The panel has no column of dots on the middle line, so two eyes sit evenly either side of it: columns are odd numbers. */
const cx = (n: number) => f2(16 + 0.6 * n);
const mirror = (list: Dot[]) => list.flatMap(([n, m]): Dot[] => [[-n, m], [n, m]]);
const grid = (ns: number[], ms: number[]) => ns.flatMap((n) => ms.map((m): Dot => [n, m]));
const disk = (cn: number, cm: number, r: number) => {
  const out: Dot[] = [];
  for (let n = -15; n <= 15; n += 2) for (let m = -8; m <= 8; m++) if (Math.hypot((n - cn) * 0.6, (m - cm) * 1.2) <= r) out.push([n, m]);
  return out;
};
/** A lit dot's own colour: its glow, mostly white. */
const lit = (glow: string) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(glow.slice(i, i + 2), 16) * 0.3 + 255 * 0.7).toString(16).padStart(2, "0")).join("");
/** Two blurs of a shape in one colour behind it, one wide and one near. */
const glowF = (id: string, colour: string, wide: number, near: number) =>
  `<filter id="${id}" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur in="SourceAlpha" stdDeviation="${wide}" result="a"/><feFlood flood-color="${colour}"/><feComposite in2="a" operator="in" result="w"/><feGaussianBlur in="SourceAlpha" stdDeviation="${near}" result="b"/><feFlood flood-color="${colour}"/><feComposite in2="b" operator="in" result="n"/><feMerge><feMergeNode in="w"/><feMergeNode in="n"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;

/** A face's parts, as SVG that can go in one picture or in several; `defs` are the gradients and filters each needs. */
type Part = { defs: string; body: string };
const picture = (...parts: Part[]) => `<svg xmlns="http://www.w3.org/2000/svg" width="${32 + 2 * PAD}" height="${32 + 2 * PAD}" viewBox="${-PAD} ${-PAD} ${32 + 2 * PAD} ${32 + 2 * PAD}"><defs>${parts.map((p) => p.defs).join("")}</defs>${parts.map((p) => p.body).join("")}</svg>`;

/** How bright each running dot is when nothing moves: they fade to the right. */
export const DOT_REST = { full: [1, 0.75, 0.5], tiny: [1, 0.6, 0.3] } as const;

function matrix(d: FaceDraw): { base: Part; eyes: Part; dots: Part[]; badge?: Part } {
  const { state: st, tiny, dark } = d;
  const shape = SHAPE_PATH[shapeOf(d.face?.shape)];
  const M = SHAPE_META[shapeOf(d.face?.shape)];
  const g = TINT_GLOW[tintOf(d.face?.tint)];
  const core = lit(g);
  const ey = eyeY(M.k);
  const dots = (list: Dot[]) => list.map(([n, m]) => `<circle cx="${cx(n)}" cy="${f2(16 + 1.2 * (m + M.k))}" r=".56"/>`).join("");
  const W = M.small ? [3, 5] : [3, 5, 7];
  let eyes = "";
  let run: string[] = [];
  if (tiny) {
    const ex = M.small ? 3 : 3.6;
    const w = M.small ? 2.6 : 3.1;
    const bar = (hh: number, dy = 0) => [-1, 1].map((s) => `<rect x="${f2(16 + s * ex - w / 2)}" y="${f2(ey + dy - hh / 2)}" width="${w}" height="${hh}" rx="${f2(Math.min(w, hh) / 2)}"/>`).join("");
    const arc = (x: number) => `M${f2(x - 2)} ${f2(ey + 1.2)}L${f2(x)} ${f2(ey - 0.8)}L${f2(x + 2)} ${f2(ey + 1.2)}`;
    if (st === "needs") eyes = `<circle cx="12.5" cy="${f2(ey + 0.7)}" r="${M.small ? 2.1 : 2.6}"/><circle cx="19.7" cy="${f2(ey - 0.4)}" r="${M.small ? 2.5 : 3.1}"/>`;
    else if (st === "working") run = [-5.4, 0, 5.4].map((x) => `<circle cx="${f2(16 + x)}" cy="${ey}" r="1.6"/>`);
    else if (st === "asleep") eyes = bar(1.7, 1.2);
    else if (st === "glad") eyes = `<path d="${arc(16 - ex)}${arc(16 + ex)}" fill="none" stroke="${core}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`;
    else eyes = bar(M.small ? 4.4 : 6.8);
  } else if (st === "working") run = [[-11, -9, -7], [-1, 1], [7, 9, 11]].map((ns) => dots(grid(ns, [-1, 0, 1])));
  else if (st === "needs") eyes = dots(M.small ? [...disk(-5, 0.4, 1.9), ...disk(5, -0.3, 2.4)] : [...disk(-6, 0.6, 2.5), ...disk(6, -0.4, 3.1)]);
  else if (st === "asleep") eyes = dots(mirror(grid(W, [1])));
  else if (st === "glad") eyes = dots(mirror(M.small ? [[3, 1], [5, 0], [7, 1]] : [[3, 1], [5, 0], [7, 0], [9, 1]]));
  else eyes = dots(mirror(grid(W, M.small ? [-1, 0, 1] : [-2, -1, 0, 1, 2])));

  const glow = (id: string) => glowF(id, g, tiny ? 0.9 : 2, tiny ? 0.3 : 0.5);
  const defs =
    `<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2739"/><stop offset=".55" stop-color="#191622"/><stop offset="1" stop-color="#0e0c15"/></linearGradient>` +
    `<clipPath id="c"><path d="${shape}"/></clipPath>` +
    `<linearGradient id="r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="${dark ? 0.5 : 0.32}"/><stop offset=".42" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
    `<radialGradient id="l" cx="16" cy="${ey}" r="11" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${g}" stop-opacity="${st === "asleep" ? 0.1 : 0.34}"/><stop offset="1" stop-color="${g}" stop-opacity="0"/></radialGradient>` +
    `<filter id="s" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy=".8" stdDeviation=".8" flood-color="#1d1730" flood-opacity="${dark ? 0.6 : 0.32}"/></filter>` +
    `<filter id="v" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${tiny ? 0.8 : 1.1}"/></filter>` +
    (tiny ? "" : `<pattern id="p" x=".4" y="1" width="1.2" height="1.2" patternUnits="userSpaceOnUse"><circle cx=".6" cy=".6" r=".37" fill="#433d5e"/></pattern>`);
  const body =
    `<path d="${shape}" fill="url(#g)" filter="url(#s)"/>` +
    (tiny ? "" : `<rect width="32" height="32" fill="url(#p)" clip-path="url(#c)"/>`) +
    `<rect width="32" height="32" fill="url(#l)" clip-path="url(#c)"/>` +
    `<g clip-path="url(#c)"><path d="${shape}" fill="none" stroke="#05040a" stroke-width="${tiny ? 2.4 : 3.2}" opacity=".75" filter="url(#v)"/><path d="${shape}" fill="none" stroke="url(#r)" stroke-width="1.1"/></g>` +
    `<path d="${shape}" fill="none" stroke="${dark ? (tiny ? "#a39dc4" : "#6f6890") : "#0a0910"}" stroke-width="${tiny ? (dark ? 1.7 : 1) : 0.8}" stroke-linejoin="round"/>`;
  const badge =
    st !== "needs"
      ? undefined
      : {
          defs: glowF("b", "#2f8cff", tiny ? 0.9 : 1.1, 0.4),
          body: tiny
            ? `<circle cx="27" cy="5" r="3.3" fill="#d9eeff" filter="url(#b)"/>`
            : `<g fill="#bfe2ff" filter="url(#b)">${[[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1], [0, 1], [0, -2], [0, 2], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => `<circle cx="${f2(26.4 + a * 1.12)}" cy="${f2(5.6 + b * 1.12)}" r=".5"/>`).join("")}</g>`,
        };
  return {
    base: { defs, body },
    eyes: eyes ? { defs: glow("e"), body: `<g fill="${core}" filter="url(#e)"${st === "asleep" ? ' opacity=".6"' : ""}>${eyes}</g>` } : { defs: "", body: "" },
    // Each dot glows by itself, so it can be a picture of its own and fade with its glow.
    dots: run.map((dot, i) => ({ defs: glow(`e${i}`), body: `<g fill="${core}" filter="url(#e${i})">${dot}</g>` })),
    badge,
  };
}

const INK = "#1e1b29";
const HOLO = ["#ffb8e6", "#cdb8ff", "#a6d8ff", "#b2f3dc", "#ffeca2", "#ffc6e4"];
/** The black and white bot's sticker is plain silver. */
const SILVER = ["#f7f7f9", "#dcdde4", "#f4f4f7", "#caccd5", "#eeeff3", "#d5d7de"];
/** A four-pointed sparkle. */
const star = (x: number, y: number, r: number, line = ` stroke="${INK}" stroke-width=".42" stroke-linejoin="round"`) => {
  const q = r * 0.14;
  return `<path d="M${f2(x)} ${f2(y - r)}C${f2(x + q)} ${f2(y - q)} ${f2(x + q)} ${f2(y - q)} ${f2(x + r)} ${f2(y)}C${f2(x + q)} ${f2(y + q)} ${f2(x + q)} ${f2(y + q)} ${f2(x)} ${f2(y + r)}C${f2(x - q)} ${f2(y + q)} ${f2(x - q)} ${f2(y + q)} ${f2(x - r)} ${f2(y)}C${f2(x - q)} ${f2(y - q)} ${f2(x - q)} ${f2(y - q)} ${f2(x)} ${f2(y - r)}Z" fill="#fff"${line}/>`;
};

/** `base` is the whole sticker without its eyes, corner and all, so its shadow is the whole sticker's; `flap` is the corner again, to go over the eyes. */
function sticker(d: FaceDraw): { base: Part; eyes: Part; flap: Part; dots: Part[]; badge?: Part } {
  const { state: st, tiny } = d;
  const shape = SHAPE_PATH[shapeOf(d.face?.shape)];
  const M = SHAPE_META[shapeOf(d.face?.shape)];
  const ey = eyeY(M.k);
  // At work the corner peels further, to make room for its dots.
  const c = st === "working" ? M.c - 4 : M.c;
  const turn = `matrix(0 -1 -1 0 ${c} ${c})`;
  const holo = tintOf(d.face?.tint) === "ink" ? SILVER : HOLO;
  const ex = M.small ? 3.1 : 3.5;
  let eyes = "";
  if (st === "needs") eyes = `<circle cx="12.4" cy="${f2(ey + 0.7)}" r="${M.small ? 1.9 : 2.5}"/><circle cx="19.8" cy="${f2(ey - 0.5)}" r="${M.small ? 2.3 : 3}"/>`;
  else if (st === "asleep" || st === "glad") {
    const one = (x: number) => (st === "asleep" ? `M${f2(x - 1.6)} ${f2(ey - 0.3)}q1.6 1.6 3.2 0` : `M${f2(x - 1.6)} ${f2(ey + 0.7)}q1.6 -1.9 3.2 0`);
    eyes = `<path d="${one(16 - ex)}${one(16 + ex)}" fill="none" stroke="${INK}" stroke-width="${tiny ? 1.7 : 1.15}" stroke-linecap="round"/>`;
  } else {
    const works = st === "working";
    const up = works ? (M.small ? 0.8 : 1.4) : 0;
    const [rx, ry, rot] = M.small ? [1.4, works ? 1.5 : 1.05, -6] : [1.45, works ? 2.7 : 2.55, 8];
    eyes = [-1, 1]
      .map((s) => {
        const x = f2(16 + s * ex + (works ? 0.5 : 0));
        const y = f2(ey - up);
        return `<ellipse cx="${x}" cy="${y}" rx="${f2(tiny ? rx * 1.25 : rx)}" ry="${f2(tiny ? ry * 1.2 : ry)}" transform="rotate(${rot} ${x} ${y})"/>`;
      })
      .join("");
  }
  const shadow = `<filter id="s" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy=".8" stdDeviation=".9" flood-color="#2b2440" flood-opacity=".24"/></filter>`;
  const foil = `<linearGradient id="h" x1="0" y1="0" x2="1" y2="1">${holo.map((col, i) => `<stop offset="${f2(i / 5)}" stop-color="${col}"/>`).join("")}</linearGradient>`;
  const edge = `<path d="${shape}" fill="none" stroke="#dcdbe4" stroke-width="${tiny ? 3.2 : 3.5}" stroke-linejoin="round"/><path d="${shape}" fill="url(#h)" stroke="#fff" stroke-width="${tiny ? 2.4 : 2.8}" stroke-linejoin="round" paint-order="stroke"/>`;
  const outline = `<path d="${shape}" fill="none" stroke="${INK}" stroke-width="${tiny ? 0.85 : 0.55}" stroke-linejoin="round"/>`;
  const badge =
    st !== "needs"
      ? undefined
      : {
          defs: `<linearGradient id="u" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7ec6ff"/><stop offset="1" stop-color="#2f7dff"/></linearGradient>`,
          body: `<circle cx="26.6" cy="5.6" r="${tiny ? 3.4 : 3.1}" fill="url(#u)" stroke="#fff" stroke-width="${tiny ? 1.3 : 1.1}"/>${tiny ? "" : star(26.6, 5.6, 1.7, "")}`,
        };
  const none = { defs: "", body: "" };
  if (tiny) return { base: { defs: shadow + foil, body: `<g filter="url(#s)">${edge}${outline}</g>` }, eyes: { defs: "", body: `<g fill="${INK}">${eyes}</g>` }, flap: none, dots: [], badge };

  // What each part of the full sticker needs: the body's outline (n: the sheet cut at the fold), and the fold's own side (f).
  const cut = (id: string) => `<mask id="${id}" maskUnits="userSpaceOnUse" x="-6" y="-6" width="44" height="44"><rect x="-6" y="-6" width="44" height="44" fill="#fff"/><path d="M${f2(c - 38)} 38L38 ${f2(c - 38)}V38Z" fill="#000"/></mask>`;
  const back = (n: string) =>
    `<clipPath id="f${n}"><path d="M-6 -6H${f2(c + 6)}L-6 ${f2(c + 6)}Z"/></clipPath>` +
    `<linearGradient id="g${n}" gradientUnits="userSpaceOnUse" x1="${f2(c / 2)}" y1="${f2(c / 2)}" x2="31" y2="31"><stop offset="0" stop-color="#cfcadd"/><stop offset=".45" stop-color="#f3f1f8"/><stop offset="1" stop-color="#fff"/></linearGradient>`;
  const corner = (n: string) => `<g clip-path="url(#f${n})"><g transform="${turn}"><path d="${shape}" fill="url(#g${n})" stroke="#fff" stroke-width="2.8" stroke-linejoin="round" paint-order="stroke"/><path d="${shape}" fill="none" stroke="${INK}" stroke-width=".55" stroke-linejoin="round"/></g></g>`;
  const defs =
    shadow +
    foil +
    `<clipPath id="c"><path d="${shape}"/></clipPath>` +
    `<linearGradient id="w" x1="0" y1="0" x2="1" y2="1"><stop offset=".26" stop-color="#fff" stop-opacity="0"/><stop offset=".33" stop-color="#fff" stop-opacity=".55"/><stop offset=".4" stop-color="#fff" stop-opacity="0"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset=".6" stop-color="#fff" stop-opacity=".35"/><stop offset=".65" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
    `<pattern id="t" width=".9" height=".9" patternUnits="userSpaceOnUse"><circle cx=".45" cy=".45" r=".23" fill="#fff"/></pattern>` +
    `<radialGradient id="q" cx="25" cy="25" r="12" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32"><rect width="32" height="32" fill="url(#q)"/></mask>` +
    cut("k") +
    back("0");
  const sheet =
    edge +
    `<rect width="32" height="32" fill="url(#w)" clip-path="url(#c)"/><rect width="32" height="32" fill="url(#t)" mask="url(#m)" clip-path="url(#c)" opacity=".75"/>` +
    outline +
    star(10, ey - 5.2, 2.1) +
    star(12.3, ey - 7.3, 0.95) +
    star(17.4, ey + (M.small ? 5.4 : 7.6), 1.5);
  return {
    base: { defs, body: `<g filter="url(#s)"><g mask="url(#k)">${sheet}</g>${corner("0")}</g>` },
    eyes: { defs: cut("ke"), body: `<g mask="url(#ke)"><g fill="${INK}">${eyes}</g></g>` },
    flap: {
      // The corner's soft shade on the sheet, over the eyes too, then the corner.
      defs: `<clipPath id="cf"><path d="${shape}"/></clipPath><filter id="bf" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation=".7"/></filter>` + cut("kf") + back("1"),
      body: `<g mask="url(#kf)"><g clip-path="url(#cf)"><g clip-path="url(#f1)"><g transform="translate(-.5 -.5)" opacity=".3" filter="url(#bf)"><g transform="${turn}"><path d="${shape}" fill="#2a2140"/></g></g></g></g></g>${corner("1")}`,
    },
    dots: st === "working" ? [-1, 0, 1].map((n) => ({ defs: "", body: `<circle cx="${f2(c / 2 - 0.9 + n * 1.15)}" cy="${f2(c / 2 - 0.9 - n * 1.15)}" r=".55" fill="${INK}"/>` })) : [],
    badge,
  };
}

/** A dot as it rests, in a picture that doesn't move. The sticker's are plain ink. */
const resting = (p: Part, i: number, d: FaceDraw): Part => (d.style === "sticker" ? p : { defs: p.defs, body: `<g opacity="${DOT_REST[d.tiny ? "tiny" : "full"][i]}">${p.body}</g>` });

/**
  A face as pictures, bottom first. One when nothing in it moves; `moves` splits off what does: full eyes that blink while it is
  awake, the three dots while it works, the sparkle while it needs you.
*/
export function faceLayers(d: FaceDraw, moves: boolean): FaceLayer[] {
  const p = { flap: { defs: "", body: "" }, ...(d.style === "sticker" ? sticker(d) : matrix(d)) };
  if (moves && d.state === "awake" && !d.tiny) {
    const over: FaceLayer[] = d.style === "sticker" ? [{ k: "flap", svg: picture(p.flap) }] : [];
    return [{ k: "base", svg: picture(p.base) }, { k: "eyes", svg: picture(p.eyes) }, ...over];
  }
  if (moves && p.dots.length) return [{ k: "base", svg: picture(p.base, p.eyes, p.flap) }, ...p.dots.map((dot, i): FaceLayer => ({ k: (["c1", "c2", "c3"] as const)[i], svg: picture(dot) }))];
  if (moves && p.badge) return [{ k: "base", svg: picture(p.base, p.eyes, p.flap) }, { k: "badge", svg: picture(p.badge) }];
  return [{ k: "base", svg: picture(p.base, p.eyes, p.flap, ...p.dots.map((dot, i) => resting(dot, i, d)), ...(p.badge ? [p.badge] : [])) }];
}

/** The body alone with room round it, for the thin ring of paper round a group's faces (used as a mask, so its colour is the page's). */
export const ringSvg = (shape: string | undefined) => picture({ defs: "", body: `<path d="${SHAPE_PATH[shapeOf(shape)]}" stroke="#000" stroke-width="3.4" stroke-linejoin="round"/>` });

/** SVG text as an address an <img> or a mask can take. */
export const dataUri = (svg: string) => "data:image/svg+xml," + svg.replace(/"/g, "'").replace(/[%#<>]/g, (c) => "%" + c.charCodeAt(0).toString(16));

export type FacePicture = { k: LayerKey; src: string };
const drawn = new Map<string, readonly FacePicture[]>();
/** A face's pictures, drawn once and kept: the same face in the same state is the same list, so rows of them share their pictures. */
export function facePictures(d: FaceDraw, moves: boolean): readonly FacePicture[] {
  const shape = shapeOf(d.face?.shape);
  const tint = tintOf(d.face?.tint);
  // A sticker is the same in both looks and in every tint but ink, so it is drawn once for them.
  const key = [shape, d.style === "sticker" ? tint === "ink" : tint, d.state, d.style, d.style === "matrix" && d.dark, d.tiny, moves].join();
  let made = drawn.get(key);
  if (!made) drawn.set(key, (made = faceLayers(d, moves).map((l) => ({ k: l.k, src: dataUri(l.svg) }))));
  return made;
}
const rings = new Map<string, string>();
export function ringPicture(shape: string | undefined): string {
  const s = shapeOf(shape);
  let made = rings.get(s);
  if (!made) rings.set(s, (made = `url("${dataUri(ringSvg(s))}")`));
  return made;
}
