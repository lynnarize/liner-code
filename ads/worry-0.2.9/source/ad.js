// The ad as one function of time. seek(t) draws the frame at t seconds; nothing runs by itself,
// so render.mjs can film it frame by frame and a browser can play it against the song.
//
// The clock is the song's own grid: 87.9 BPM, measured from its kicks. The ad starts on the song's
// bar 4 (10.879 s in), the drums come in on the ad's bar 4, the drop lands on bar 12 and falls away
// on bar 28. Every cut below is given in beats.
const T = 0.6826;                 // one beat, in seconds
const SONG_START = 10.879;        // where in the song the ad begins
const BEATS = 122;                // 30.5 bars
window.DURATION = BEATS * T;

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const P = (b, start, dur) => clamp((b - start) / dur);
const out = (x) => 1 - Math.pow(1 - x, 4);
const io = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const lerp = (a, b, p) => a + (b - a) * p;
const show = (el, on, as = "block") => { el.style.display = on ? as : "none"; };
const MARK = '<svg class="mark" viewBox="0 0 24 24"><path d="M5.2 19.6 10.6 4.4"/><path class="ac" d="M13.4 19.6 18.8 4.4"/></svg>';

// Words come into focus: the app's own entry, never a bounce.
function focus(el, p, dy = 16, blur = 14) {
  el.style.opacity = p;
  el.style.filter = p < 1 ? `blur(${((1 - p) * blur).toFixed(2)}px)` : "none";
  el.style.transform = p < 1 ? `translateY(${((1 - p) * dy).toFixed(2)}px)` : "none";
}
function split(el) {
  const words = el.textContent.trim().split(/\s+/);
  el.innerHTML = words.map((w, i) => `<span class="w">${w}${i < words.length - 1 ? " " : ""}</span>`).join("");
  return $$(".w", el);
}
const focusWords = (ws, b, start, stagger = 0.11, dur = 0.9) => ws.forEach((w, i) => focus(w, out(P(b, start + i * stagger, dur))));
function drawMark(svg, b, start) {
  const [a, c] = $$("path", svg);
  for (const [p, at] of [[a, start], [c, start + 0.3]]) {
    p.style.strokeDasharray = 16.2;
    p.style.strokeDashoffset = 16.2 * (1 - out(P(b, at, 0.8)));
    p.style.opacity = b >= at ? 1 : 0;
  }
}
// A capture wiping in over the one before it, with the canvas's blue edge leading.
function wipe(lay, edge, p, lw) {
  lay.style.clipPath = p >= 1 ? "none" : `inset(0 ${((1 - p) * 100).toFixed(3)}% 0 0)`;
  if (edge && p > 0 && p < 1) { edge.style.opacity = 1; edge.style.left = `${(p * lw - 1).toFixed(2)}px`; }
}

// ---------- 1. The worries ----------
const WORRIES = ["your agents write the code now.", "who checks it?", "what did it cost?", "is it safe to ship?"];
const intro = $("#s-intro");
intro.innerHTML = WORRIES.map((w, i) => `<div class="cl" style="top:${248 + i * 160}px">${MARK}<span><span class="tx"></span><i class="caret"></i></span></div>`).join("");
const introLines = $$(".cl", intro);
function drawIntro(b) {
  const leave = out(P(b, 14, 0.9));
  introLines.forEach((el, i) => {
    const at = i * 4, lb = b - at, text = WORRIES[i];
    const n = Math.round(text.length * P(lb, 0.15, 1.25));
    show(el, lb >= 0, "flex");
    $(".tx", el).textContent = text.slice(0, n);
    const last = i === 3 || b < at + 4;
    const caret = $(".caret", el);
    caret.style.visibility = last && (n < text.length || (lb % 1) < 0.5) ? "visible" : "hidden";
    const dimTo = last ? 1 : lerp(1, 0.3, out(P(b, at + 4, 0.8)));
    el.style.opacity = dimTo * (1 - leave);
    el.style.filter = leave > 0 ? `blur(${(leave * 16).toFixed(2)}px)` : "none";
    const m = $(".mark", el);
    m.style.opacity = out(P(lb, 0, 0.35));
  });
}

// ---------- 2. The name ----------
const logo = $("#s-logo");
const logoLead = split($(".lead", logo));
const B = window.BRANDS, NAMES = { claudecode: "Claude Code", codex: "Codex", opencode: "OpenCode", hermes: "Hermes", cursor: "Cursor", grok: "Grok Build", antigravity: "Antigravity" };
$("#tools").innerHTML = Object.keys(NAMES).map((k) => {
  const b = B[k], two = b.letters.length > 1;
  const svg = b.paths.length
    ? `<svg viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd">${b.paths.map((d) => `<path d="${d}"/>`).join("")}</svg>`
    : `<svg viewBox="0 0 16 16"><mask id="cut-${k}"><rect width="16" height="16" rx="4.5" fill="#fff"/><text x="8" y="8.6" text-anchor="middle" dominant-baseline="middle" fill="#000" font-family="Inter Tight, Inter, sans-serif" font-weight="700" font-size="${two ? 7.6 : 9.6}" letter-spacing="${two ? -0.4 : 0}">${b.letters}</text></mask><rect width="16" height="16" rx="4.5" fill="currentColor" mask="url(#cut-${k})"/></svg>`;
  return `<li>${svg}${NAMES[k]}</li>`;
}).join("");
const toolEls = $$("#tools li");
function drawLockup(sc, b, at) {
  drawMark($(".lockup .mark", sc), b, at);
  focus($(".lockup .name", sc), out(P(b, at + 0.25, 1.1)), 0, 22);
}
function drawLogo(b) {
  drawLockup(logo, b, 16);
  focusWords(logoLead, b, 17.6);
  focus($(".toolsay", logo), out(P(b, 19.9, 0.7)), 10, 10);
  toolEls.forEach((el, i) => focus(el, out(P(b, 20 + i * 0.5, 0.7)), 14, 10));
}

// ---------- Live takes ----------
// Each take is the real app, filmed frame by frame with the time of every frame (takes.js). A scene maps its own
// beats to the take's seconds with a few pairs [beat, second], so a click can land on a beat and a long run can
// play faster than it happened. A second can be written from a moment marked while filming: "send+0.3".
const TK = window.TAKES;
let pending = [];
function showTake(img, name, t) {
  const f = TK[name].frames;
  let lo = 0, hi = f.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (f[m] <= t) lo = m; else hi = m - 1; }
  const src = `takes/${name}/${String(lo).padStart(5, "0")}.jpg`;
  if (img.dataset.f === src) return;
  img.dataset.f = src; img.src = src; (window.__used ??= new Set()).add(src);
  pending.push(img.decode().catch(() => {}));
}
const markTime = (take, v) => { if (typeof v === "number") return v; const m = /^([a-z]+)([+-][0-9.]+)?$/.exec(v); return TK[take].marks[m[1]] + +(m[2] ?? 0); };
const marked = (o) => { o.tm = o.tm.map(([b, v]) => [b, markTime(o.take, v)]); };
function tmap(tm, lb) {
  if (lb <= tm[0][0]) return tm[0][1];
  for (let i = 0; i < tm.length - 1; i++) if (lb < tm[i + 1][0]) return lerp(tm[i][1], tm[i + 1][1], (lb - tm[i][0]) / (tm[i + 1][0] - tm[i][0]));
  return tm[tm.length - 1][1];
}
// A camera over a take: keys are { b, r: [x, y, w], e }, the part of the app's window (in its own points) the lens shows.
function rectAt(keys, lb) {
  let k0 = keys[0], k1 = keys[0];
  for (let i = 0; i < keys.length - 1; i++) if (lb >= keys[i].b) { k0 = keys[i]; k1 = keys[i + 1]; }
  let p = k1 === k0 ? 0 : clamp((lb - k0.b) / (k1.b - k0.b));
  if (k1.e === "io") p = io(p);
  return k0.r.map((v, i) => lerp(v, k1.r[i], p));
}
function rectCam(cam, keys, lb, lw, takeW) {
  const [x, y, w] = rectAt(keys, lb), k = lw / w;
  cam.style.transform = `translate(${(-x * k).toFixed(3)}px, ${(-y * k).toFixed(3)}px) scale(${(takeW / w).toFixed(5)})`;
}

// ---------- 3. The faces ----------
const faces = $("#s-faces");
for (const img of $$(".lens > img.shot")) { const lay = document.createElement("div"); lay.className = "lay"; img.before(lay); lay.append(img); }
const faceEls = $$(".faces span", faces), capEls = $$(".caps p", faces), faceBg = $$(".bg", faces), faceLay = $$(".lay", faces);
const FACE_AT = [24, 32, 40];
// Code: type the ask, send it on the bar, open Agents. Design: type what to draw, send on the bar, frames arrive.
// Security: the Overview, then Findings.
const FACE_TAKE = [
  { take: "code", tm: [[0, "focus-0.45"], [0.6, "focus"], [3, "typed"], [4, "send"], [8.6, "send+3.4"]] },
  { take: "draw", tm: [[0, "focus-0.5"], [0.6, "focus"], [3, "typed"], [4, "send"], [8.6, "send+7.6"]] },
  { take: "sec", tm: [[0, "findings-1.4"], [2, "findings"], [5.2, "findings+2.2"], [8, "findings+2.2"]] },
];
FACE_TAKE.forEach(marked);
function drawFaces(b) {
  const cur = b < 32 ? 0 : b < 40 ? 1 : 2, held = b >= 46;
  const gone = out(P(b, 46, 0.7));
  faceEls.forEach((el, i) => {
    const on = held ? out(P(b, 46, 0.5)) : i === cur ? out(P(b, FACE_AT[i], 0.5)) : 0;
    const was = !held && i === cur - 1 ? 1 - out(P(b, FACE_AT[cur], 0.5)) : 0;
    const k = Math.max(on, was);
    el.style.color = `color-mix(in srgb, var(--ink) ${(k * 100).toFixed(1)}%, var(--dim))`;
    focus(el, out(P(b, 24 + i * 0.12, 0.8)), 14, 14);
  });
  const mid = io(P(b, 46, 1.1));
  $(".faces", faces).style.transform = `translateY(${(mid * 400).toFixed(2)}px) scale(${lerp(1, 1.3, mid).toFixed(4)})`;
  capEls.forEach((el, i) => { show(el, i === cur); focus(el, out(P(b, FACE_AT[i] + 0.2, 0.9)) * (1 - gone), 10, 10); });
  const stage = $(".fstage", faces), lens = $(".lens", faces), edge = $(".edge", faces);
  const rise = out(P(b, 24, 1.1));
  stage.style.opacity = 1 - gone;
  lens.style.transform = `translateY(${((1 - rise) * 70 + gone * 26).toFixed(2)}px) scale(${lerp(0.955, 1.03, P(b, 24, 24)).toFixed(5)})`;
  lens.style.opacity = P(b, 24, 0.5);
  edge.style.opacity = 0;
  faceLay.forEach((lay, i) => {
    const lb = b - FACE_AT[i];
    show(lay, lb >= 0);
    faceBg[i].style.opacity = i === 0 ? 1 : P(lb, 0, 0.9);
    if (lb < 0 || (i < 2 && lb > 9.2)) return;
    if (i > 0) wipe(lay, edge, out(P(lb, 0, 0.95)), 1216);
    showTake($("img", lay), FACE_TAKE[i].take, tmap(FACE_TAKE[i].tm, lb));
  });
}

// ---------- 4. The drop ----------
// One part of the app per cut, each a live take: tm maps the scene's beats to the take's seconds, cam says what the lens shows.
const SPLITS = [
  { at: 48, len: 8, side: "L", stage: "mist", sect: "01 / code", lw: 960, lh: 600, take: "code",
    tm: [[0, "send+0.3"], [8.5, "send+10.3"]],
    cam: [{ b: 0, r: [0, 0, 1100] }, { b: 0.2, r: [0, 0, 1100] }, { b: 1.7, r: [256, 34, 792], e: "io" }, { b: 8.5, r: [262, 38, 780] }],
    txts: [{ at: 0, tag: "// code it", head: "One ask, several agents.", sub: "The lead sends them out under its plan, each on the model that suits the job." }] },
  { at: 56, len: 8, side: "R", stage: "sky", sect: "01 / code", lw: 790, lh: 790, take: "fusion",
    tm: [[0, "send-0.35"], [0.5, "send"], [8.5, "send+10.1"]],
    cam: [{ b: 0, r: [0, 0, 720] }, { b: 3.2, r: [0, 0, 720] }, { b: 4.4, r: [14, 66, 654], e: "io" }, { b: 8.5, r: [14, 66, 654] }],
    txts: [{ at: 0, tag: "// who checks it?", head: "A lead that hands work down.", sub: "It briefs a quicker sidekick, then reads the diff that comes back." }] },
  { at: 64, len: 8, side: "L", stage: "steel", sect: "01 / code", lw: 968, lh: 620, take: "wall",
    tm: [[0, "run-1.285"], [2, "run"], [8.5, "run+5.9"]],
    cam: [{ b: 0, r: [0, 0, 1000] }, { b: 0.5, r: [0, 0, 1000] }, { b: 1.7, r: [0, 44, 512], e: "io" }, { b: 8.5, r: [0, 44, 512] }],
    txts: [{ at: 0, tag: "// the wall", head: "Every live session, answerable.", sub: "Answer, allow or settle, without opening the session." }] },
  { at: 72, len: 8, side: "R", stage: "sand", sect: "01 / code", lw: 968, lh: 605, take: "session",
    tm: [[0, "open-0.68"], [1, "open"], [8.5, "open+4.77"]],
    cam: [{ b: 0, r: [0, 0, 1100] }, { b: 1.3, r: [0, 0, 1100] }, { b: 2.6, r: [250, 0, 850], e: "io" }, { b: 8.5, r: [250, 0, 850] }],
    txts: [{ at: 0, tag: "// what did it cost?", head: "Who works, and what it cost.", sub: "Context, cache hit, the branch, and every model on the session." }] },
  { at: 80, len: 8, side: "L", stage: "chart", sect: "02 / design", lw: 968, lh: 605, take: "draw",
    tm: [[0, "send+6.5"], [8.5, "send+23"]],
    cam: [{ b: 0, r: [0, 0, 1100] }, { b: 8.5, r: [0, 36, 830] }],
    txts: [{ at: 0, tag: "// design it", head: "Say what to draw.", sub: "Any agent you have draws it frame by frame, while you watch." }] },
  { at: 88, len: 8, side: "L", stage: "chart", sect: "02 / design", lw: 968, lh: 658, take: "point",
    tm: [[0, "sel-0.7"], [1, "sel"], [3.8, "checks-0.7"], [4.7, "checks"], [8.5, "checks+3.2"]],
    cam: [{ b: 0, r: [0, 0, 1000] }, { b: 1.2, r: [0, 0, 1000] }, { b: 2.3, r: [30, 40, 620], e: "io" }, { b: 3.9, r: [30, 40, 620] }, { b: 4.9, r: [400, 0, 600], e: "io" }, { b: 8.5, r: [400, 0, 600] }],
    txts: [{ at: 0, tag: "// design it", head: "Then point at what's wrong.", sub: "Restyle a layer yourself, or tell the agent what should change." },
      { at: 4, tag: "// design it", head: "Check it, then build it.", sub: "Build turns the frames into code, in the same session." }] },
  { at: 96, len: 8, side: "R", stage: "steel", sect: "03 / security", lw: 968, lh: 605, take: "sec",
    tm: [[0, "open-0.67"], [1, "open"], [3.4, "open+1.63"], [8.5, "open+2.2"]],
    cam: [{ b: 0, r: [0, 0, 1100] }, { b: 1.5, r: [0, 0, 1100] }, { b: 2.9, r: [712, 0, 388], e: "io" }, { b: 4.6, r: [712, 0, 388] }, { b: 8.5, r: [712, 150, 388] }],
    txts: [{ at: 0, tag: "// is it safe to ship?", head: "A security scan that only reads.", sub: "Each finding in plain words: what is wrong, who can do it, and what they get." }] },
  { at: 104, len: 4, side: "L", stage: "mist", sect: "03 / security", lw: 968, lh: 605, take: "sec",
    tm: [[0, "look-0.85"], [1.4, "look"], [4.5, "look+1.9"]], ring: "look", ringAt: 1.4,
    cam: [{ b: 0, r: [712, 208, 388] }, { b: 4.5, r: [712, 218, 388] }],
    txts: [{ at: 0, tag: "// is it safe to ship?", head: "A second look from another maker.", sub: "So the two don't share blind spots." }] },
];
const splitsRoot = $("#splits");
for (const sc of SPLITS) {
  marked(sc);
  const left = Math.round((1064 - sc.lw) / 2), top = Math.round((910 - sc.lh) / 2), tw = TK[sc.take].w, k = sc.lw / tw;
  let ring = "";
  if (sc.ring) { const [x, y, w, h] = TK[sc.take][sc.ring], z = tw / sc.cam[0].r[2]; ring = `<i class="ring" style="left:${(x - 5) * k}px;top:${(y - 5) * k}px;width:${(w + 10) * k}px;height:${(h + 10) * k}px;border-width:${2 / z}px;border-radius:${12 / z}px"></i>`; }
  const el = document.createElement("section");
  el.className = `split ${sc.side}`;
  el.innerHTML = `<div class="panel"><img class="bg" src="stage/${sc.stage}.webp" alt=""/><div class="lens" style="left:${left}px;top:${top}px;width:${sc.lw}px;height:${sc.lh}px"><div class="lay"><div class="cam"><img class="shot" alt=""/>${ring}</div></div></div></div>`
    + `<div class="col">${sc.txts.map((s) => `<div class="txt"><div class="tag mono">${s.tag}</div><h2>${s.head}</h2><p>${s.sub}</p></div>`).join("")}</div>`;
  splitsRoot.append(el);
  sc.el = el; sc.lens = $(".lens", el); sc.cam_ = $(".cam", el); sc.img = $(".shot", el); sc.ring_ = $(".ring", el); sc.txtEls = $$(".txt", el);
  sc.txtEls.forEach((t) => { t.heads = split($("h2", t)); });
}
function drawSplit(sc, lb) {
  const settle = out(P(lb, 0, 0.5));
  sc.lens.style.transform = `scale(${lerp(1.04, 1, settle).toFixed(5)})`;
  sc.lens.style.opacity = P(lb, 0, 0.14);
  showTake(sc.img, sc.take, tmap(sc.tm, lb));
  rectCam(sc.cam_, sc.cam, lb, sc.lw, TK[sc.take].w);
  if (sc.ring_) sc.ring_.style.opacity = out(P(lb, sc.ringAt, 0.6));
  let cur = 0;
  sc.txts.forEach((s, i) => { if (lb >= s.at) cur = i; });
  sc.txtEls.forEach((t, i) => {
    show(t, i === cur, "flex");
    if (i !== cur) return;
    const sb = lb - sc.txts[i].at;
    focus($(".tag", t), i === 0 ? out(P(sb, 0, 0.6)) : 1, 8, 8);
    focusWords(t.heads, sb, 0.06, 0.1, 0.8);
    focus($("p", t), out(P(sb, 0.9, 1)), 12, 10);
  });
}

// ---------- 5. Also only here ----------
const also = $("#s-also"), alsoRows = $$(".row", also);
function drawAlso(b) {
  focus($(".tag", also), out(P(b, 108, 0.5)), 8, 8);
  alsoRows.forEach((r, i) => {
    const lb = b - 108 - i * 0.75;
    r.style.borderTopColor = lb >= 0 ? "" : "transparent";
    focus($("b", r), out(P(lb, 0, 0.55)), 14, 12);
    focus($("span", r), out(P(lb, 0.25, 0.7)), 10, 10);
  });
}

// ---------- 6. Each worry, answered ----------
const ticks = $("#s-ticks");
ticks.innerHTML = WORRIES.slice(1).map((w, i) => `<div class="cl" style="top:${328 + i * 160}px">${MARK}<span class="tx">${w}</span><svg class="ok" viewBox="0 0 24 24"><path d="M4 12.5 9.5 18 20 6.5"/></svg></div>`).join("");
const tickLines = $$(".cl", ticks);
function drawTicks(b) {
  const leave = out(P(b, 115.2, 0.8));
  tickLines.forEach((el, i) => {
    show(el, true, "flex");
    const at = 112.45 + i * 0.9, on = out(P(b, at, 0.5));
    el.style.opacity = lerp(0.3, 1, on) * out(P(b, 112, 0.5)) * (1 - leave);
    el.style.filter = leave > 0 ? `blur(${(leave * 16).toFixed(2)}px)` : "none";
    const ok = $(".ok path", el);
    ok.style.strokeDasharray = 23.5;
    ok.style.strokeDashoffset = 23.5 * (1 - out(P(b, at, 0.6)));
    ok.style.opacity = b >= at ? 1 : 0;
  });
}

// ---------- 7. The end card ----------
const end = $("#s-end"), endLead = split($(".lead", end));
function drawEnd(b) {
  drawLockup(end, b, 116);
  focusWords(endLead, b, 117.2);
  focus($(".url", end), out(P(b, 118.6, 0.9)), 12, 10);
  focus($(".fine", end), out(P(b, 119.4, 0.9)), 0, 6);
}

// ---------- The sheet's own furniture ----------
const tickBar = $("#ticks");
tickBar.innerHTML = "<i></i>".repeat(16);
const tickEls = $$("i", tickBar), handles = $$("#rails .hd"), rails = $$("#rails .rail");
function drawSheet(b) {
  const drop = b >= 48 && b < 112;
  rails.forEach((r) => { r.style.opacity = out(P(b, 16, 2)); });
  for (const id of ["#top", "#foot"]) show($(id), drop, "flex");
  for (const id of ["#rule-t", "#rule-b"]) show($(id), drop);
  const beat = drop ? Math.pow(1 - ((b - 48) % 4) / 4, 3) : 0;   // a flash on each bar's first kick
  handles.forEach((h) => { show(h, drop); h.style.background = `color-mix(in srgb, var(--accent) ${(beat * 100).toFixed(1)}%, var(--ground))`; });
  if (!drop) return;
  const bar = Math.floor((b - 48) / 4);
  tickEls.forEach((t, i) => { t.style.background = i < bar ? "var(--faint)" : i === bar ? "var(--accent)" : "var(--dim)"; });
  const sc = SPLITS.find((s) => b >= s.at && b < s.at + s.len);
  $("#sect").textContent = sc ? sc.sect : "+ also only here";
}

// ---------- The clock ----------
window.seek = (t) => {
  const b = clamp(t, 0, window.DURATION) / T;
  pending = [];
  show(intro, b < 16);
  show(logo, b >= 16 && b < 24);
  show(faces, b >= 24 && b < 48);
  for (const sc of SPLITS) { const on = b >= sc.at && b < sc.at + sc.len; show(sc.el, on); if (on) drawSplit(sc, b - sc.at); }
  show(also, b >= 108 && b < 112);
  show(ticks, b >= 112 && b < 116);
  show(end, b >= 116);
  if (b < 16) drawIntro(b);
  else if (b < 24) drawLogo(b);
  else if (b < 48) drawFaces(b);
  else if (b >= 108 && b < 112) drawAlso(b);
  else if (b >= 112 && b < 116) drawTicks(b);
  else if (b >= 116) drawEnd(b);
  drawSheet(b);
  return Promise.all(pending).then(() => {});   // the frame is ready once every take's picture has loaded
};

window.ready = Promise.all([
  document.fonts.ready,
  ...["500 20px 'Inter Tight'", "600 20px 'Inter Tight'", "400 20px Inter", "500 20px 'JetBrains Mono'"].map((f) => document.fonts.load(f)),
  ...$$("img[src]").map((i) => i.decode().catch(() => {})),
]).then(() => window.seek(0));

// In a browser: ?b=52 holds one beat, ?t=30 one second; otherwise a click plays it against the song.
const q = new URLSearchParams(location.search);
if (!q.has("capture")) {
  const fit = () => { const k = Math.min(innerWidth / 1920, innerHeight / 1080); $("#frame").style.transform = `scale(${k})`; };
  addEventListener("resize", fit); fit();
  if (q.has("b") || q.has("t")) window.ready.then(() => window.seek(q.has("b") ? +q.get("b") * T : +q.get("t")));
  else {
    const song = new Audio("song.mp3");
    addEventListener("click", () => {
      if (!song.paused) return song.pause();
      if (song.currentTime < SONG_START || song.currentTime > SONG_START + window.DURATION) song.currentTime = SONG_START;
      song.play();
      const tick = () => { window.seek(song.currentTime - SONG_START); if (!song.paused && song.currentTime < SONG_START + window.DURATION) requestAnimationFrame(tick); else song.pause(); };
      tick();
    });
  }
}
