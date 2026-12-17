/*
  The look of the two ads cut to "Power Trip" (ads/power-trip-0.3.2), on a slower song: the clock,
  the things that come and go, the words on the card, the band of dots that moves to the song, and
  the live takes in a window. An ad is a page that sets `window.AD` (how long a beat is and how many
  beats it lasts), loads this, then lists what happens on which beat.

  The song sets the clock. `song.wav` is already cut to the ad, one beat before the bar it starts on.
  `seek(t)` draws the frame at `t` seconds; nothing here keeps a clock of its own, so a frame can
  be filmed in any order. There is no whale in this one: the owner is drawing it anew.
*/
const AD = window.AD;
const BEAT = 60 / AD.bpm;
/** The ad starts one beat before the bar it is cut from, so beat 0 is that bar's first beat. */
// The beats before beat 0 (one, unless the page gives more: an opening that starts ahead of the song's count has beats below 0).
const LEAD = (window.AD.lead ?? 1) * BEAT;
const SONG_AT = 0;
const tb = (b) => LEAD + b * BEAT;
const DURATION = tb(AD.beats);
window.DURATION = DURATION;
window.SONG_AT = SONG_AT;

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, p) => a + (b - a) * p;
const eo = (p) => 1 - (1 - p) ** 3;
const eio = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
const ramp = (t, a, b) => clamp((t - a) / (b - a));
const hash = (a, b, c = 0) => {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

const stage = document.getElementById("stage");
const left = document.getElementById("left");
const card = document.getElementById("card");
const text = document.getElementById("text");
const el = (html) => {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
};

/* ---- The app's own drawings: icons, tool marks, the state mark. ---- */
const EXTRA = {
  frame: { g: 16, d: '<path d="M5.5 2.75v10.5M10.5 2.75v10.5M2.75 5.5h10.5M2.75 10.5h10.5" />' },
  picture: { g: 16, d: '<rect x="2.25" y="2.75" width="11.5" height="10.5" rx="2" /><path d="m2.75 11.25 3-3 2.5 2.5 2-2 3 3" />' },
  type: { g: 16, d: '<path d="M3.75 4.5V3.25h8.5V4.5M8 3.25v9.5M6.25 12.75h3.5" />' },
};
const ic = (name, size) => {
  const i = window.ICONS[name] ?? EXTRA[name];
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 ${i.g} ${i.g}" stroke-width="1.5">${i.d}</svg>`;
};
const brand = (key, size) => {
  const b = window.BRANDS[key];
  if (b.paths.length) return `<svg class="br" width="${size}" height="${size}" viewBox="0 0 24 24" fill-rule="evenodd">${b.paths.map((d) => `<path d="${d}" />`).join("")}</svg>`;
  // A tool with no logo to draw is its letters cut out of a rounded square, as the app does it.
  return `<svg width="${size}" height="${size}" viewBox="0 0 16 16"><rect width="16" height="16" rx="4.5" fill="currentColor" /><text x="8" y="8.7" text-anchor="middle" dominant-baseline="middle" fill="var(--cut, var(--bg))" font-family="Inter" font-weight="700" font-size="7.6" letter-spacing="-0.3">${b.letters}</text></svg>`;
};
/** A tool as a tile: its mark, or its letters where it has none. */
const tile = (key) => `<div class="tile">${window.BRANDS[key].paths.length ? brand(key, 92) : `<span>${window.BRANDS[key].letters}</span>`}</div>`;
const mk = (state, d = 7, g = 5) => `<span class="mk" data-s="${state}" style="--d:${d}px;--g:${g}px">${"<i></i>".repeat(9)}</span>`;
const st = (kind) => (kind === "tick" ? `<span class="st">${ic("check", 31)}</span>` : kind === "ring" ? '<span class="st"><span class="o"></span></span>' : `<span class="st">${mk("work", 6, 4)}</span>`);

/* ---- Things that come and go. ---- */
const items = [];
/** `node` shows from beat `a` to beat `b`. It comes in focus ("blur"), in squares ("pix") or at once ("cut"), and leaves in squares, by fading or at once. */
function it(node, a, b, o = {}) {
  const x = { el: node, a: tb(a), b: b == null ? Infinity : tb(b), inDur: 0.3, outDur: 0.22, in: "blur", out: "pix", dy: 18, blur: 16, seed: items.length, ...o };
  items.push(x);
  return node;
}
/** The squares an element is cut into while it arrives or leaves: those still showing at `level` (0 all, 1 none), the right side going first. */
function squares(x, level) {
  const w = x.el.offsetWidth, h = x.el.offsetHeight, C = x.cell ?? 20, pad = C;
  const cols = Math.ceil((w + pad * 2) / C), rows = Math.ceil((h + pad * 2) / C);
  let d = "";
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const v = hash(c, r, x.seed) * 0.62 + (1 - c / Math.max(1, cols - 1)) * 0.38;
      if (v >= level * 1.02 - 0.01) d += `M${c * C - pad} ${r * C - pad}h${C}v${C}h${-C}z`;
    }
  return d ? `path("${d}")` : "inset(50%)";
}
function show(x, t) {
  const s = x.el.style;
  const gone = t < x.a || t >= x.b + (x.out === "cut" ? 0 : x.outDur);
  if (gone) return void (s.visibility = "hidden");
  // A child takes its parent's visibility, so a block that has left takes its words with it.
  s.visibility = x.child ? "inherit" : "visible";
  let op = 1, bl = 0, ty = 0, clip = "none";
  if (x.in !== "cut" && t < x.a + x.inDur) {
    const p = (t - x.a) / x.inDur;
    if (x.in === "blur") { const e = eo(p); op = e; bl = (1 - e) * x.blur; ty = (1 - e) * x.dy; }
    else if (x.in === "pix") clip = squares(x, 1 - p);
    else op = p;
  }
  if (t >= x.b) {
    const q = (t - x.b) / x.outDur;
    if (x.out === "pix") clip = squares(x, q);
    else op = 1 - q;
  }
  s.opacity = op;
  s.filter = bl > 0.05 ? `blur(${bl.toFixed(2)}px)` : "none";
  s.transform = ty > 0.05 ? `translateY(${ty.toFixed(2)}px)` : "none";
  s.clipPath = clip;
}

/* ---- The words on the card. ---- */
const blocks = [];
/**
  A block of words at (x, y): x from the card's left edge, or from the frame's with `abs`, or its
  right edge `right` pixels in from the frame's, or in the middle with `center`. `how` is "words"
  (each word comes into focus in turn), "pix", "blur" or "cut". `max` is the widest it may be; a
  longer one is set smaller.
*/
function say(cls, html, x, y, a, b, o = {}) {
  const how = o.how ?? "words";
  const node = el(`<div class="blk ${cls}"></div>`);
  node.style.top = y + "px";
  text.appendChild(node);
  blocks.push({ el: node, x, abs: o.abs, max: o.max, center: o.center, right: o.right });
  if (how === "words" && !html.includes("<")) {
    html.split("\n").forEach((line, li) => {
      if (li) node.appendChild(document.createElement("br"));
      line.split(" ").forEach((w, wi, all) => node.appendChild(el(`<span class="w">${w}${wi < all.length - 1 ? " " : ""}</span>`)));
    });
    [...node.querySelectorAll(".w")].forEach((w, i) => it(w, a + (i * (o.stagger ?? 0.09)) / BEAT, null, { child: true, inDur: o.inDur ?? 0.3, blur: o.blur ?? 16, dy: o.dy ?? 14, out: "cut" }));
    it(node, a, b, { in: "cut", outDur: o.outDur ?? 0.22, out: o.out ?? "pix" });
  } else {
    node.innerHTML = html.replace(/\n/g, "<br>");
    it(node, a, b, { in: how === "words" ? "blur" : how, inDur: o.inDur ?? 0.3, blur: o.blur ?? 16, dy: o.dy ?? 14, outDur: o.outDur ?? 0.22, out: o.out ?? "pix", cell: o.cell });
  }
  return node;
}

/* ---- The card's edge and the looks. ---- */
const FULL = 21, SPLIT = 858, WIDE = 990;
/** An ad sets these: where the card's left edge is at `t`, which look holds from which beat, and what else a frame needs. */
const E = { cardLeft: () => FULL, lookAt: [[-9, "dark"]], frame: null };
/** The card's left edge from a list of [beat, edge, beats to get there]: it is there a tenth of a beat after its beat, having moved for 0.9 beats unless said. */
const edges = (list) => (t) => {
  const b = (t - LEAD) / BEAT, lead = (k) => list[k][2] ?? 0.9;
  let k = 0;
  while (k + 1 < list.length && b >= list[k + 1][0] - lead(k + 1)) k++;
  if (!k) return list[0][1];
  return lerp(list[k - 1][1], list[k][1], eio(ramp(b, list[k][0] - lead(k), list[k][0] + 0.1)));
};
const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const LOOK_KEYS = ["bg", "card", "ink", "ink2", "ink3", "line", "plate", "accent", "amber"];
const look = (...c) => c.map(rgb);
const LOOKS = {
  dark: look("#0b0c0c", "#141516", "#f2f2f2", "#a0a2a3", "#6c6e6f", "#26292a", "#1b1d1e", "#2d85fb", "#eebf6a"),
  light: look("#eceef0", "#ffffff", "#0e1012", "#5d6165", "#9da1a5", "#d6d9dc", "#dfe2e5", "#2a6fe8", "#b87a12"),
  night: look("#0c1222", "#151d33", "#d9e1f8", "#8f9cc4", "#5b678e", "#232d4a", "#1b2540", "#82aaff", "#ffcb6b"),
  warm: look("#1c1916", "#28241f", "#efe6d5", "#b5a68f", "#7e7260", "#3a342c", "#322d26", "#f0a84a", "#f0c674"),
  rose: look("#140f1a", "#1f1828", "#f2e9f7", "#ad9cbb", "#766785", "#342a40", "#2a2135", "#e56aa9", "#f0c27a"),
  // Home's own dark, new in 0.3.2: the paper near black beside a grey sidebar.
  sea: look("#131617", "#030303", "#f2f2f2", "#a0a2a3", "#6c6e6f", "#26292a", "#1d2122", "#2d85fb", "#eebf6a"),
};
function setLook(t) {
  const b = (t - LEAD) / BEAT, at = E.lookAt;
  let k = 0;
  while (k + 1 < at.length && b >= at[k + 1][0]) k++;
  const cur = LOOKS[at[k][1]], prev = LOOKS[at[Math.max(0, k - 1)][1]];
  const p = k ? clamp((t - tb(at[k][0])) / 0.1) : 1;
  LOOK_KEYS.forEach((key, i) => stage.style.setProperty("--" + key, `rgb(${cur[i].map((v, j) => Math.round(lerp(prev[i][j], v, p)))})`));
}

/* ---- The band of dots: the song, as it plays. ---- */
const band = document.getElementById("band");
const BW = 1878, BH = 252, CELL = 6;
band.width = BW; band.height = BH;
const bctx = band.getContext("2d");
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const n1 = (x, seed) => { const i = Math.floor(x), f = x - i, s = f * f * (3 - 2 * f); return lerp(hash(i, seed), hash(i + 1, seed), s); };
const PAL = ["#2f9c80", "#3f8fb4", "#4a7fd6", "#7a63dc", "#a457d2", "#cf5f9f", "#d8743f", "#c9973a", "#7fa24c"].map(rgb);
const pal = (p) => {
  p = (((p % 1) + 1) % 1) * PAL.length;
  const i = Math.floor(p), a = PAL[i], c = PAL[(i + 1) % PAL.length], f = p - i;
  return `rgb(${Math.round(lerp(a[0], c[0], f))},${Math.round(lerp(a[1], c[1], f))},${Math.round(lerp(a[2], c[2], f))})`;
};
const SP = window.SPEC, SPB = Uint8Array.from(atob(SP.data), (c) => c.charCodeAt(0)), SPROW = SP.bands + 1;
/** How loud band `k` is at `t` (0 to 1); band `SP.bands` is the kick. */
const level = (t) => {
  const f = clamp(t * SP.fps, 0, SP.frames - 1.001), i = Math.floor(f), p = f - i;
  return (k) => lerp(SPB[i * SPROW + k], SPB[(i + 1) * SPROW + k], p) / 255;
};
/**
  The band is the song's spectrum across the card, bass at the left: each column of square dots
  stands as tall as its band is loud, a full checker at the foot thinning to single dots at its
  top, and the whole ground lifts a little on each kick. The colour drifts through the spectrum as
  the ad goes. `cl` is the card's left edge, so the spectrum always spans what shows of the card.
*/
function drawBand(t, alpha, cl) {
  bctx.clearRect(0, 0, BW, BH);
  if (alpha <= 0) return;
  bctx.globalAlpha = alpha;
  const lv = level(t), kick = lv(SP.bands), span = 1899 - cl, rows = BH / CELL;
  for (let i = Math.max(0, Math.floor((cl - FULL) / CELL) - 1); i < BW / CELL; i++) {
    const x = i * CELL, u = clamp((FULL + x - cl) / span) * (SP.bands - 1), k = Math.min(SP.bands - 2, Math.floor(u)), f = u - k, s = lerp(lv(k), lv(k + 1), f * f * (3 - 2 * f));
    // Each column has a height of its own about its band's, so the top is ragged, as a field of dots is.
    const ridge = Math.min(BH - 8, 16 + (26 + 178 * s ** 1.12) * (0.72 + 0.5 * hash(i, 7)) + 20 * kick + 8 * n1(x * 0.02 + t * 0.4, 3));
    bctx.fillStyle = pal(0.03 + t * 0.0205 + x * 0.00017 + 0.05 * n1(x * 0.003 - t * 0.05, 4));
    for (let j = i & 1; j < rows; j += 2) {
      const d = clamp(1 - (j * CELL) / ridge) ** 1.5;
      const a = (i + j) >> 1, c = (i - j + 512) >> 1;
      if (d * 1.06 > (BAYER[(a & 3) * 4 + (c & 3)] + 0.5) / 16) bctx.fillRect(x, BH - (j + 1) * CELL, CELL, CELL);
    }
  }
  bctx.globalAlpha = 1;
}

/* ---- The live takes: the whole app's window, filmed, played at the speed the cut needs. ---- */
const win = document.getElementById("win"), [wcan, wcan2] = win.querySelectorAll("canvas"), wctx = wcan.getContext("2d"), wctx2 = wcan2.getContext("2d");
const WW = wcan.width, WH = wcan.height;
wctx.imageSmoothingQuality = wctx2.imageSmoothingQuality = "high";
const shots = [], frames = new Map();
const drawn = ["", ""];
/**
  Take `name` plays in the window from beat `a` to beat `b`: from take second `from` to `to`, or
  placed so that its moment `mark` lands on beat `at` and it runs at `speed` times its real pace;
  or through `pts`, pairs of [beat, take second or "mark+seconds"], when its pace changes on the way.
  `view` moves in on a part of the window: pairs of [beat, x, y, scale], x and y the point of the
  take (0 to 1) that sits in the middle, eased from one to the next. `fin` and `fout` are the seconds
  the window takes to arrive and to leave, `mix` the seconds a shot takes to mix in over the one before.
*/
function shot(name, a, b, o = {}) {
  const T = window.TAKES[name], len = tb(b) - tb(a);
  const speed = o.speed ?? ((o.to ?? T.t0 + T.n / T.fps) - (o.from ?? T.t0)) / len;
  const from = o.mark ? T.marks[o.mark] - (tb(o.at) - tb(a)) * speed : o.from ?? T.t0;
  const at = (v) => (typeof v === "number" ? v : ((m) => T.marks[m[1]] + +(m[2] || 0))(/^([a-z]+)([+-][\d.]+)?$/.exec(v)));
  shots.push({ name, a: tb(a), b: tb(b), from, speed, enter: o.enter ?? true, fin: o.fin ?? 0.26, fout: o.fout ?? 0, mix: o.mix ?? 0, lights: o.lights, pts: o.pts?.map(([bt, v]) => [tb(bt), at(v)]), view: o.view?.map(([bt, ...v]) => [tb(bt), ...v]) });
}
/** Where a list of [time, value...] stands at `t`: each value eased from one row to the next. */
function along(list, t) {
  let k = 0;
  while (k + 1 < list.length && t >= list[k + 1][0]) k++;
  if (k + 1 >= list.length || t <= list[k][0]) return list[k].slice(1);
  const p = eio(ramp(t, list[k][0], list[k + 1][0]));
  return list[k].slice(1).map((v, i) => lerp(v, list[k + 1][i + 1], p));
}
/** Draws shot `s` as it stands at `t` into one of the window's two canvases. */
async function paint(ctx, slot, s, t) {
  let sec = s.from + (t - s.a) * s.speed;
  if (s.pts) {
    // Straight lines between the pairs: a take's own pace changes only at a pair.
    let i = 0;
    while (i + 2 < s.pts.length && t >= s.pts[i + 1][0]) i++;
    sec = lerp(s.pts[i][1], s.pts[i + 1][1], ramp(t, s.pts[i][0], s.pts[i + 1][0]));
  }
  const T = window.TAKES[s.name], k = clamp(Math.floor((sec - T.t0) * T.fps), 0, T.n - 1);
  const [vx, vy, vs] = s.view ? along(s.view, t) : [0.5, 0.5, 1];
  const key = `${s.name}/${String(k).padStart(4, "0")}`, sig = `${key} ${vx.toFixed(4)} ${vy.toFixed(4)} ${vs.toFixed(4)}`;
  (window.__used ??= new Set()).add(`takes/${key}.jpg`);
  if (sig === drawn[slot]) return;
  let im = frames.get(key);
  if (!im) {
    im = new Image();
    im.src = `${AD.takes ?? "takes"}/${key}.jpg`;
    await im.decode();
    frames.set(key, im);
    if (frames.size > 16) frames.delete(frames.keys().next().value);
  }
  // The part of the take that shows: the whole of it at scale 1, less of it about (vx, vy) as the scale grows, never past its edges.
  const sw = im.naturalWidth / vs, sh = im.naturalHeight / vs;
  const sx = clamp(vx * im.naturalWidth - sw / 2, 0, im.naturalWidth - sw), sy = clamp(vy * im.naturalHeight - sh / 2, 0, im.naturalHeight - sh);
  ctx.drawImage(im, sx, sy, sw, sh, 0, 0, WW, WH);
  if (s.lights) {
    // The Mac's three window buttons, where the app leaves room for them (the takes are filmed in a browser, which has none).
    // `lights` is how many points wide the take's window was; they move and grow with the view.
    const u = (im.naturalWidth / s.lights) * (WW / sw);
    ["#ff5f57", "#febc2e", "#28c840"].forEach((c, i) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc((28 + i * 20) * u - (sx / sw) * WW, 30 * u - (sy / sh) * WH, 6 * u, 0, 7); ctx.fill(); });
  }
  drawn[slot] = sig;
}
async function drawShot(t) {
  const s = shots.find((s) => t >= s.a && t < s.b);
  if (!s) return void (win.style.visibility = "hidden");
  await paint(wctx, 0, s, t);
  // A shot that follows another one mixes in over `mix` seconds: the one before it stands still on top and fades away.
  const prev = s.mix && t < s.a + s.mix ? shots.find((q) => Math.abs(q.b - s.a) < 1e-6) : null;
  if (prev) { await paint(wctx2, 1, prev, prev.b - 1e-4); wcan2.style.opacity = 1 - eio((t - s.a) / s.mix); }
  wcan2.style.visibility = prev ? "visible" : "hidden";
  const p = s.enter ? eo(clamp((t - s.a) / s.fin)) : 1, q = s.fout ? eio(clamp((s.b - t) / s.fout)) : 1;
  win.style.visibility = "visible";
  win.style.opacity = p * q;
  win.style.transform = p < 1 ? `translateY(${((1 - p) * 30).toFixed(2)}px) scale(${(0.98 + 0.02 * p).toFixed(4)})` : q < 1 ? `scale(${(0.985 + 0.015 * q).toFixed(4)})` : "none";
  win.style.filter = p < 0.98 ? `blur(${((1 - p) * 12).toFixed(2)}px)` : q < 0.98 ? `blur(${((1 - q) * 10).toFixed(2)}px)` : "none";
}

/* ---- The left side: the app's sidebar and cards, drawn large. ---- */
const scene = (cls, a, b, o) => { const s = el(`<div class="scene ${cls}"></div>`); left.appendChild(s); it(s, a, b, { dy: 0, blur: 10, ...o }); return s; };
const topRow = () => `<div class="top" style="width:774px">${ic("sidebar", 40)}<span class="fade">${ic("back", 40)}</span><span class="fade">${ic("forward", 40)}</span><div class="chip">${mk("work", 5, 3)}<span>2</span>${mk("ask", 5, 3)}<span>1</span></div></div>`;
const rowHtml = (r, size, extra = "") =>
  `<div class="row${r.sel ? " sel" : ""}" style="padding-right:${size === "C" ? 46 : 42}px">${mk(r.s, size === "C" ? 8 : 7, size === "C" ? 6 : 5)}<div class="tx"><div class="ti">${r.t}</div><div class="su${r.s === "ask" ? " ask" : ""}">${r.u}</div></div><div class="rt"><span class="tm">${r.m}</span><span class="gl">${r.wt ? `<span class="wt">${ic("branch", size === "C" ? 34 : 28)}</span>` : ""}${r.b ? `<span class="tl">${brand(r.b, size === "C" ? 32 : 27)}</span>` : ""}</span></div>${extra}</div>`;
const foot = (face, w) => `<div class="foot" style="width:${w}px;padding-right:${w > 900 ? 46 : 42}px"><span class="wm">Liner <b>${face}</b><span style="color:var(--ink3)">${ic("chevD", 30)}</span></span><span class="sp"></span><span class="ring"></span>${ic("L_settings", 44)}</div>`;
const nv = (icon, label, o = {}) => `<div class="nv${o.on ? " on" : ""}">${ic(icon, 36)}<span>${label}</span>${o.n ? `<span class="n">${o.n}</span>` : ""}</div>`;
/** Rows that come up one after another when their scene starts at beat `a`. */
const rise = (nodes, a, gap = 0.035, o = {}) => nodes.forEach((n, i) => it(n, a + (i * gap) / BEAT, null, { child: true, inDur: 0.2, dy: 12, blur: 8, out: "cut", ...o }));
/** Words that take turns in one place: [html, from beat, to beat]. */
function turns(parent, list, o = {}) {
  for (const [html, a, b] of list) {
    const s = el(`<span>${html}</span>`);
    parent.appendChild(s);
    it(s, a, b, { child: true, inDur: 0.16, dy: 6, blur: 6, out: "cut", ...o });
  }
}
/** Seconds that count up in a row while its agent works: { el, a, b } in beats. */
const counters = [];

/** The sample project's sessions, one for each tool, as the Demo names them. */
const TOOLS = [
  { b: "claudecode", n: "Claude Code", l1: "Your own sign-in", l2: "its own subagents", t: "Fix the tide time after midnight", u: "2 agents at work", m: "now", s: "work" },
  { b: "codex", n: "Codex", l1: "Your own sign-in", l2: "its own subagents", t: "Wrap round to tomorrow's first tide", u: "1 file to review", m: "1m", s: "review" },
  { b: "opencode", n: "OpenCode", l1: "A local server", l2: "subagents from Liner Code", t: "Mark tomorrow's first high tide", u: "Run npm test?", m: "3m", s: "ask" },
  { b: "hermes", n: "Hermes", l1: "Over ACP", l2: "its own subagents", t: "Rename tideHeight to heightAt", u: "1 file to review", m: "3m", s: "review" },
  { b: "antigravity", n: "Antigravity", l1: "Over ACP, in beta", l2: "its own subagents", t: "Show the next high tide first", u: "Finished", m: "4m", s: "review" },
  { b: "cursor", n: "Cursor", l1: "Over ACP, in beta", l2: "subagents from Liner Code", t: "Handle stations with only one tide", u: "3 agents at work", m: "6m", s: "work" },
  { b: "grok", n: "Grok Build", l1: "Over ACP, in beta", l2: "subagents from Liner Code", t: "Add a week view with tide ranges", u: "Finished", m: "9m", s: "review" },
];
/** Code's whole sidebar, as the looks are shown on. */
const codeSidebar = () => `${topRow()}<div class="nav">${nv("L_plus", "New session")}${nv("L_search", "Search")}${nv("L_wall", "The Wall")}${nv("L_puzzle", "Add-ons")}</div>
  <div class="hd" style="top:470px;width:774px">Sessions<span class="r">${ic("sliders", 36)}</span></div>
  <div class="rows sA" style="top:546px;width:858px">${rowHtml({ ...TOOLS[0], sel: 1 }, "A")}${rowHtml(TOOLS[1], "A")}${rowHtml(TOOLS[2], "A")}</div>${foot("Code", 858)}`;
// Liner Code's mark, the slanted ribbon (site/public/brand: the L in ink, the lane in the favicon's blue), set close in its box.
const MARK = (size) => `<svg width="${size}" height="${size}" viewBox="4 8 48 48" fill="none"><g transform="translate(32 32) skewX(-22) translate(-32 -32)"><path fill="var(--ink)" d="M17.6 12H22.9A2.6 2.6 0 0 1 25.5 14.6V40A1.5 1.5 0 0 0 27 41.5H46.4A2.6 2.6 0 0 1 49 44.1V49.4A2.6 2.6 0 0 1 46.4 52H18A3 3 0 0 1 15 49V14.6A2.6 2.6 0 0 1 17.6 12Z" /><rect x="30.5" y="12" width="10.5" height="40" rx="2.6" fill="#2E77FF" fill-opacity="0.86" /></g></svg>`;

/* ---- One frame. ---- */
let workMarks = [];
const RING = [0, 1, 2, 5, 8, 7, 6, 3];
const black = document.getElementById("black");
async function seek(t) {
  const b = (t - LEAD) / BEAT;
  setLook(t);
  const cl = E.cardLeft(t);
  card.style.left = cl + "px";
  card.style.width = 1899 - cl + "px";
  band.style.left = FULL - cl + "px";
  drawBand(t, 1, cl);

  for (const k of blocks) k.el.style.left = (k.center ? (1920 - k.el.offsetWidth) / 2 : k.right != null ? 1920 - k.right - k.el.offsetWidth : k.abs ? k.x : cl + k.x) + "px";
  for (const x of items) show(x, t);

  // A mark that works: three lit dots going round the ring, four steps a beat.
  const head = Math.floor(b * 4);
  for (const dots of workMarks) for (let i = 0; i < 8; i++) { const back = (((head - i) % 8) + 8) % 8; dots[RING[i]].style.opacity = back === 0 ? 1 : back === 1 ? 0.62 : back === 2 ? 0.3 : 0; }
  for (const c of counters) c.el.textContent = b < c.a ? "" : ((Math.min(b, c.b) - c.a) * BEAT * 0.82).toFixed(1) + "s";

  await drawShot(t);
  E.frame?.(t, b);
  black.style.opacity = t < 0.42 ? 1 - eo(t / 0.42) : b > AD.beats - AD.fade ? ramp(b, AD.beats - AD.fade, AD.beats - 0.3) : 0;
}
window.seek = seek;

/** Call when everything is listed: fits the long names, then plays, or holds a beat with ?b=. */
function start() {
  workMarks = [...document.querySelectorAll('.mk[data-s="work"]')].map((m) => [...m.children]);
  window.ready = (async () => {
    await document.fonts.load('600 100px "Inter"');
    await document.fonts.load('400 20px "Geist Mono"');
    await document.fonts.ready;
    // A picture in the words (another app's icon) is decoded before the first frame, so a still never catches it empty.
    await Promise.all([...document.images].map((im) => im.decode().catch(() => {})));
    for (const k of blocks) {
      if (!k.max) continue;
      const w = k.el.offsetWidth;
      if (w > k.max) {
        const fs = parseFloat(getComputedStyle(k.el).fontSize), to = (fs * k.max) / w;
        k.el.style.fontSize = to + "px";
        // A name set smaller keeps its foot where the full-size one's would be.
        if (k.el.classList.contains("name")) k.el.style.top = parseFloat(k.el.style.top) + (fs - to) * 0.86 + "px";
      }
    }
    await seek(0);
  })();
  const q = new URLSearchParams(location.search);
  if (q.has("capture")) return;
  const fit = () => (stage.style.transform = `scale(${Math.min(innerWidth / 1920, innerHeight / 1080)})`);
  fit();
  addEventListener("resize", fit);
  window.ready.then(() => {
    if (q.has("b")) return seek(tb(+q.get("b")));
    const song = new Audio(AD.song ?? "song.wav");
    const hint = el('<div id="play">Click to play</div>');
    document.body.appendChild(hint);
    addEventListener("click", () => {
      hint.remove();
      song.currentTime = SONG_AT;
      song.play();
      const tick = () => { const t = song.currentTime - SONG_AT; if (t < DURATION) { seek(t); requestAnimationFrame(tick); } else song.pause(); };
      tick();
    }, { once: true });
  });
}
