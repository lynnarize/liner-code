const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const BPM = 128;
const B = 60 / BPM;           // a beat, in seconds; everything below is timed in beats
const END = 124;
const DURATION = END * B;
const cl = (x) => Math.max(0, Math.min(1, x));
const P = (b, a, z) => cl((b - a) / (z - a));
const eo = (x) => 1 - Math.pow(1 - x, 4);
const eio = (x) => (x < 0.5 ? 8 * x ** 4 : 1 - Math.pow(-2 * x + 2, 4) / 2);
const lerp = (a, z, x) => a + (z - a) * x;
const on = (b, a, z) => b >= a && b < z;
function focus(el, x, dy = 14, blur = 12) {
  el.style.opacity = x;
  el.style.filter = x >= 0.999 ? "none" : `blur(${((1 - x) * blur).toFixed(2)}px)`;
  el.style.transform = `translateY(${((1 - x) * dy).toFixed(2)}px)`;
}
function slam(el, b, at, from = 1.2) {
  if (b < at) { el.style.opacity = 0; return; }
  const x = eo(P(b, at, at + 0.25));
  el.style.opacity = Math.min(1, P(b, at, at + 0.06) + 0.001);
  el.style.transform = `scale(${lerp(from, 1, x).toFixed(4)})`;
  el.style.filter = x > 0.98 ? "none" : `blur(${((1 - x) * 14).toFixed(2)}px)`;
}

// ---------- The 0.2.2 window, from the layout study, driven frame by frame ----------
const win = $("#win");
const ptabs = $("#ptabs"), pbody = $("#pbody"), pmenu = $("#pmenu");
const TABS = { changes: ["Changes", "changes", "D"], files: ["Files", "file", "F"], notes: ["Tide notes", "note"] };
const ic = (n) => `<svg class="i"><use href="#i-${n}"/></svg>`;
let shown = "";
function mock(s) {
  const key = JSON.stringify([s.view, s.right, s.tabs, s.on, s.menu]);
  if (key !== shown) {
    shown = key;
    win.dataset.view = s.view;
    $$(".m-side [data-pick]", win).forEach((r) => {
      const p = r.dataset.pick;
      r.classList.toggle("pick", (s.view === "session" && p === "tide") || (s.view === "beside" && (p === "tide" || p === "offline") && r.classList.contains("sub")));
    });
    ptabs.innerHTML = s.tabs.map((id) => {
      const [label, icon, key] = TABS[id];
      const n = id === "changes" ? '<span class="m-n"><span class="ok">+3</span> <span class="bad">−1</span></span>' : "";
      return `<div class="m-tab${id === s.on ? " on" : ""}"><button type="button" class="m-tab-b" title="${label}${key ? ` (⌘⇧${key})` : ""}">${ic(icon)}<span>${label}</span>${n}</button><button type="button" class="m-tab-x" aria-label="Close ${label}">${ic("x")}</button></div>`;
    }).join("");
    const tpl = $("#tpl-" + s.on);
    pbody.innerHTML = tpl ? tpl.innerHTML : "";
    win.classList.toggle("no-right", !s.right);
    pmenu.hidden = !s.menu;
  }
  win.classList.toggle("has-bottom", s.bottom > 0);
  $('.m-view[data-v="session"] .m-bottom').style.height = (214 * s.bottom).toFixed(1) + "px";
  win.classList.toggle("ctx-on", s.ctx);
  win.classList.toggle("lim-on", s.lim);
}

// The plan-limits pop, as Sidebar.tsx's PlanLimits draws it, and the ring at its busiest window.
$(".m-side", win).insertAdjacentHTML("beforeend", `<div class="m-menu lim" id="lim">
  <div class="lh"><b>Claude Code</b><span>Max</span></div>
  <div class="lw"><span class="ll"><span>5-hour</span><span class="mono">62%</span></span><span class="bar"><i data-to="62"></i><b style="left:48%"></b></span><small>Resets in 1h 48m, 16:40</small></div>
  <div class="lw"><span class="ll"><span>Weekly</span><span class="mono">38%</span></span><span class="bar"><i data-to="38"></i><b style="left:52%"></b></span><small>Resets in 3d 4h, Mon 09:00</small></div>
  <div class="lh"><b>Codex</b><span>Pro</span></div>
  <div class="lw"><span class="ll"><span>5-hour</span><span class="mono">21%</span></span><span class="bar"><i data-to="21"></i><b style="left:30%"></b></span><small>Resets in 3h 12m, 18:04</small></div>
  <div class="lw"><span class="ll"><span>Weekly</span><span class="mono">46%</span></span><span class="bar"><i data-to="46"></i><b style="left:41%"></b></span><small>Resets in 4d 1h, Tue 08:00</small></div>
  <div class="m-hr"></div>
  <div class="m-mi">${ic("gauge")}<span class="t">Usage and cost</span></div>
</div>`);
$(".m-foot .m-ring circle:last-child", win).setAttribute("stroke-dasharray", `${(0.62 * 37.7).toFixed(1)} 38`);
// The update card's Restart, for when nothing is working any more.
$(".m-update .m-ib", win).insertAdjacentHTML("beforebegin", '<button type="button" class="m-qb" id="upRestart" style="height:24px;padding:0 9px;background:var(--plate);color:var(--ink);font-size:12px;display:none">Restart</button>');
const upText = $(".m-update .tx span", win);
const chartRow = $$(".m-row.sub", win).find((r) => r.textContent.includes("Add a weekly tide chart"));

// ---------- Captions ----------
const CAPS = [
  [4.5, 9.4, "under", "The agents you already use,"],
  [9.6, 14.2, "under", "in one quiet window."],
  [20.6, 24, "under", "A new icon. Light or dark, with your Mac."],
  [24.4, 29, "top", "A cleaner window."],
  [37.4, 44, "low", 'See what <em class="warnc">needs you</em>.'],
  [44.6, 48.6, "low", "One quiet header."],
  [49.3, 52.4, "high", "A bottom panel for your shells."],
  [53.1, 59.7, "low", "Watch every helper work."],
  [60.1, 63, "mid", "Open two sessions side by side."],
  [73.2, 80, "high", "Every plan limit, at a glance."],
  [80.8, 85.3, "low", "Changes, one click away."],
  [85.7, 88.2, "low", "The rest, from one <em class=\"bluec\">+</em>."],
  [88.8, 95.6, "low", "Updates wait for your sessions."],
  [96.2, 99.4, "mid", "And everything from 0.2."],
  [102.5, 108.5, "mid", "Agents at a small cost.<br>Designs. Workshop. Add-ons."],
];
const capMid = $("#capMid"), capLow = $("#capLow");
let capShown = { mid: -1, low: -1 }, capHigh = false;
function caption(b) {
  const slots = { mid: null, low: null };
  CAPS.forEach((c, i) => { if (on(b, c[0], c[1])) slots[c[2] === "low" || c[2] === "high" ? "low" : "mid"] = i; });
  for (const [slot, el] of [["mid", capMid], ["low", capLow]]) {
    const i = slots[slot];
    if (i === null) { el.style.opacity = 0; continue; }
    const [a, z, pos, html] = CAPS[i];
    if (capShown[slot] !== i) {
      capShown[slot] = i;
      // Words come into focus one after another; tags stay whole.
      el.innerHTML = "<div>" + html.split(/(<br>)/).map((part) => part === "<br>" ? part : part.replace(/(<[^>]+>)|([^\s<]+)/g, (m, tag, word) => tag ? tag : `<span class="w">${word}</span>`)).join("") + "</div>";
      el.style.alignItems = pos === "top" ? "flex-start" : pos === "under" ? "flex-end" : "center";
      if (slot === "low") { el.style.top = pos === "high" ? "96px" : "auto"; el.style.bottom = pos === "high" ? "auto" : "104px"; capHigh = pos === "high"; }
      el.style.paddingTop = pos === "top" ? "120px" : "0";
      el.style.paddingBottom = pos === "under" ? "190px" : "0";
    }
    el.style.opacity = 1 - eio(P(b, z - 0.45, z));
    el.style.filter = b > z - 0.45 ? `blur(${(P(b, z - 0.45, z) * 14).toFixed(1)}px)` : "none";
    $$(".w", el).forEach((w, k) => focus(w, eo(P(b, a + k * 0.11, a + k * 0.11 + 0.6)), 16, 14));
  }
  return slots.low !== null;
}

// ---------- The mark, the orbit and the agents ----------
const mark = $("#mark"), mkOut = $("#mkOut"), mkIn = $("#mkIn");
const LO = mkOut.getTotalLength(), LI = mkIn.getTotalLength();
const ags = $$("#agents .ag");
function draw(path, len, x) { path.style.strokeDasharray = `${len} ${len}`; path.style.strokeDashoffset = (len * (1 - x)).toFixed(1); }
function intro(b) {
  const vis = b < 16;
  mark.style.display = vis ? "" : "none";
  $("#orbit").style.display = $("#agents").style.display = vis ? "" : "none";
  if (!vis) return;
  draw(mkOut, LO, eio(P(b, 0.3, 2.6)));
  draw(mkIn, LI, eio(P(b, 1.3, 3.2)));
  // Big in the middle, then small at the orbit's centre, then big again for the title.
  const shrink = eio(P(b, 3.6, 5.0)), grow = eio(P(b, 14, 15.6));
  const s = lerp(lerp(0.72, 0.15, shrink), 0.42, grow);
  const cy = lerp(lerp(540, 380, shrink), 540, grow);
  mark.style.transform = `translate(${(960 - 250).toFixed(1)}px, ${(cy - 259).toFixed(1)}px) scale(${s.toFixed(4)})`;
  mark.style.opacity = 1 - P(b, 15.6, 16);
  // The orbit draws, turns slowly, and folds into the centre at the end.
  const oe = $("#orbitE"), L = 2 * Math.PI * Math.sqrt((640 ** 2 + 250 ** 2) / 2);
  const fold = eio(P(b, 13.6, 15.2));
  draw(oe, L, eio(P(b, 4.0, 5.8)));
  oe.setAttribute("rx", (640 * (1 - fold)).toFixed(1));
  oe.setAttribute("ry", (250 * (1 - fold)).toFixed(1));
  oe.setAttribute("cy", 380 + 90 * 0);
  oe.style.opacity = 1 - fold;
  const tilt = (-9 * Math.PI) / 180, turn = (b - 4) * 0.075;
  ags.forEach((g, i) => {
    const th = (i / ags.length) * Math.PI * 2 + turn;
    let x = 640 * Math.cos(th) * (1 - fold), y = 250 * Math.sin(th) * (1 - fold);
    const X = 960 + x * Math.cos(tilt) - y * Math.sin(tilt), Y = 380 + x * Math.sin(tilt) + y * Math.cos(tilt);
    const depth = (Math.sin(th) + 1) / 2;              // 0 behind, 1 in front
    const a = eo(P(b, 5 + i * 0.22, 5.6 + i * 0.22)) * (1 - fold);
    g.style.left = X.toFixed(1) + "px"; g.style.top = Y.toFixed(1) + "px";
    g.style.opacity = (a * (0.55 + 0.45 * depth)).toFixed(3);
    g.style.transform = `translate(-50%, -50%) scale(${(0.82 + 0.28 * depth).toFixed(3)})`;
    g.style.zIndex = depth > 0.5 ? 3 : 1;
  });
}

// ---------- Title and icon ----------
let tvShift = 0;
function title(b) {
  const t = $("#title");
  t.style.display = on(b, 16, 20) ? "flex" : "none";
  if (on(b, 16, 20)) {
    slam($(".tmark", t), b, 16, 1.4);
    slam($(".tw", t), b, 16.1, 1.25);
    slam($(".tv", t), b, 18, 1.35);
    t.style.transform = `translateX(${(tvShift * (1 - eo(P(b, 18, 18.4)))).toFixed(1)}px)`;
  }
  const ic = $("#icons");
  ic.style.display = on(b, 20, 24) ? "" : "none";
  if (on(b, 20, 24)) {
    slam(ic, b, 20, 1.25);
    const d = eio(P(b, 22, 22.5));
    $("#icDark").style.opacity = d;
    $("#icLight").style.opacity = 1 - d;
    ic.style.transform += ` translateY(${(Math.sin((b - 20) * 0.8) * 4).toFixed(1)}px)`;
  }
}

// ---------- Recap ----------
const cards = $$("#collage img");
const SLOTS = [];
for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) SLOTS.push([c * 800 - 420 + (r % 2) * 400, r * 468 - 200]);
function collage(b) {
  const el = $("#collage");
  el.style.display = on(b, 99, 111) ? "" : "none";
  if (!on(b, 99, 111)) return;
  const drift = (b - 99) * 16, out = eio(P(b, 109.8, 111)), zoom = lerp(1, 0.86, P(b, 99, 111));
  el.style.opacity = 1 - out;
  el.style.transform = `translate(960px, 540px) rotate(-9deg) scale(${zoom.toFixed(4)}) translate(-960px, -540px)`;
  cards.forEach((img, i) => {
    const [x, y] = SLOTS[i + 1];
    const at = 99 + i * 0.25, x0 = eo(P(b, at, at + 0.4));
    img.style.opacity = P(b, at, at + 0.1);
    img.style.transform = `translate(${(x - drift).toFixed(1)}px, ${(y + (1 - x0) * 80).toFixed(1)}px) scale(${lerp(0.82, 1, x0).toFixed(4)})`;
    img.style.filter = x0 > 0.98 ? (on(b, 102.3, 108.7) ? "brightness(0.42)" : "none") : `blur(${((1 - x0) * 12).toFixed(1)}px)`;
  });
}

// ---------- End ----------
const emOut = $("#emOut"), emIn = $("#emIn");
let ewShift = 0;
function endCard(b) {
  const e = $("#end");
  e.style.display = b >= 112 ? "flex" : "none";
  if (b < 112) return;
  draw(emOut, LO, eio(P(b, 112, 113.4)));
  draw(emIn, LI, eio(P(b, 112.6, 113.8)));
  const line = $(".eline", e);
  line.style.transform = `translateX(${(ewShift * (1 - eio(P(b, 114, 114.6)))).toFixed(1)}px)`;
  slam($(".ew", e), b, 114, 1.25);
  focus($(".esub", e), eo(P(b, 115.4, 116.1)));
  focus($(".elink", e), eo(P(b, 116.4, 117.1)));
}

// ---------- Camera, cursor and clicks ----------
let T = {};       // targets in the window's own pixels
let keys = [];    // camera keyframes
let cursorSegs = [];
const CLICKS = [];
function rectOf(...els) {
  const rs = els.filter(Boolean).map((e) => e.getBoundingClientRect());
  const l = Math.min(...rs.map((r) => r.left)), t = Math.min(...rs.map((r) => r.top));
  const r = Math.max(...rs.map((r) => r.right)), bt = Math.max(...rs.map((r) => r.bottom));
  return { x: (l + r) / 2, y: (t + bt) / 2, w: r - l, h: bt - t, l, t };
}
function camAt(b) {
  if (!keys.length) return { cx: 680, cy: 400, s: 1.2 };
  if (b <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (b <= keys[i][0]) {
      const [a, A] = keys[i - 1], [z, Z] = keys[i];
      const m = eio(P(b, a, z));
      return { cx: lerp(A.cx, Z.cx, m), cy: lerp(A.cy, Z.cy, m), s: lerp(A.s, Z.s, m) };
    }
  }
  return keys[keys.length - 1][1];
}
// Keeps the frame on the window: no empty band past its edges at the scale chosen.
function aim(x, y, s) {
  const hx = 960 / s, hy = 540 / s, m = 30;
  return { cx: Math.max(hx - m, Math.min(1360 - hx + m, x)), cy: Math.max(hy - m, Math.min(800 - hy + m, y)), s };
}
const toFrame = (p, c) => [960 + (p[0] - c.cx) * c.s, 540 + (p[1] - c.cy) * c.s];
function cursor(b, c) {
  const el = $("#cursor");
  const seg = cursorSegs.find((s) => b >= s[0].b - 0.4 && b <= s[s.length - 1].b + 0.4);
  if (!seg) { el.style.opacity = 0; return; }
  el.style.opacity = Math.min(P(b, seg[0].b - 0.4, seg[0].b), 1 - P(b, seg[seg.length - 1].b, seg[seg.length - 1].b + 0.4));
  let p = seg[0].p;
  for (let i = 1; i < seg.length; i++) {
    if (b >= seg[i - 1].b && b <= seg[i].b) { const m = eio(P(b, seg[i - 1].b, seg[i].b)); p = [lerp(seg[i - 1].p[0], seg[i].p[0], m), lerp(seg[i - 1].p[1], seg[i].p[1], m)]; break; }
    if (b > seg[i].b) p = seg[i].p;
  }
  const [x, y] = toFrame(p, c);
  let s = 1;
  for (const k of seg) if (k.click && b > k.b && b < k.b + 0.35) s = 1 - 0.15 * Math.sin(Math.PI * P(b, k.b, k.b + 0.35));
  el.style.transform = `translate(${(x - 5).toFixed(1)}px, ${(y - 3).toFixed(1)}px) scale(${s.toFixed(3)})`;
  // A ripple where it pressed
  const rp = $("#ripple");
  const hit = CLICKS.find((k) => b >= k.b && b < k.b + 0.9);
  if (hit) {
    const x2 = P(b, hit.b, hit.b + 0.9), [rx, ry] = toFrame(hit.p, c);
    rp.style.opacity = (0.55 * (1 - x2)).toFixed(3);
    rp.style.background = hit.color;
    rp.style.transform = `translate(${rx.toFixed(1)}px, ${ry.toFixed(1)}px) scale(${(1 + eo(x2) * 5).toFixed(3)})`;
  } else rp.style.opacity = 0;
}

// ---------- The app's state, beat by beat ----------
function appState(b) {
  const s = { view: "session", right: true, tabs: ["changes", "files", "notes"], on: "changes", menu: false, bottom: 0, ctx: false, lim: false };
  s.bottom = b < 52 ? eio(P(b, 48.6, 49.3)) : 1 - eio(P(b, 52.2, 52.8));
  if (on(b, 64.3, 65.7)) s.ctx = true;
  if (on(b, 65.7, 80)) s.view = "beside";
  if (on(b, 73.7, 80)) s.lim = true;
  if (on(b, 80, 82)) s.right = false;
  if (on(b, 85.65, 88.2)) s.menu = true;
  return s;
}
function app(b) {
  const vis = on(b, 24, 60) || on(b, 63, 96);
  win.style.display = vis ? "" : "none";
  $("#backdrop").style.opacity = on(b, 24, 96) ? (on(b, 60, 63) ? 0 : 1) * Math.min(P(b, 24, 25), 1 - P(b, 95.4, 96)) : 0;
  if (!vis) return null;
  const s = appState(b);
  mock(s);
  // The right panel slides in when View changes opens it.
  const panel = $('.m-view[data-v="session"] .m-panel');
  const pin = eo(P(b, 82, 82.45));
  panel.style.transform = on(b, 82, 82.45) ? `translateX(${((1 - pin) * 60).toFixed(1)}px)` : "";
  panel.style.opacity = on(b, 82, 82.45) ? pin : "";
  // The ring's limits fill in
  $$("#lim .bar i").forEach((i, k) => { const v = +i.dataset.to; i.style.width = (v * eo(P(b, 73.9 + k * 0.15, 74.9 + k * 0.15))).toFixed(1) + "%"; i.classList.toggle("hi", v >= 60); });
  // Working times tick, spinners turn
  const secs = Math.max(0, (b - 24) * B);
  const clock = (x) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, "0")}`;
  $$(".m-turnhead", win).forEach((h) => { if (!h.dataset.base && /working · (\d+):(\d+)/.test(h.innerHTML)) h.dataset.base = h.innerHTML; if (h.dataset.base) h.innerHTML = h.dataset.base.replace(/working · (\d+):(\d+)/, (m, mm, ss) => "working · " + clock(+mm * 60 + +ss + secs)); });
  $$(".m-agent em", win).forEach((e) => { if (!e.dataset.base) e.dataset.base = e.innerHTML; e.innerHTML = e.dataset.base.replace(/(\d+):(\d+)/, (m, mm, ss) => clock(+mm * 60 + +ss + secs)); });
  $$(".spin", win).forEach((sp) => { sp.style.transformOrigin = "50% 50%"; sp.style.transform = `rotate(${((b * B * 400) % 360).toFixed(1)}deg)`; });
  // The update waits for the sessions that work
  const left = b < 91.5 ? 2 : b < 93.5 ? 1 : 0;
  upText.textContent = left === 2 ? "Installs when 2 sessions finish" : left === 1 ? "Installs when 1 session finishes" : "Nothing is working now";
  $("#upRestart").style.display = left === 0 ? "" : "none";
  if (chartRow) {
    const sp = $(".spin", chartRow);
    if (sp) sp.style.display = left < 2 ? "none" : "";
    let e = $(".done-e", chartRow);
    if (!e) { chartRow.insertAdjacentHTML("beforeend", '<span class="e done-e">now</span>'); e = $(".done-e", chartRow); }
    e.style.display = left < 2 ? "" : "none";
  }
  // The rows the cursor picks
  T.needRow && (T.needRow.style.background = on(b, 40, 44) ? "var(--plate)" : "");
  // Camera
  let c = camAt(b);
  const rise = 1 - eo(P(b, 24.4, 26.6));
  win.style.transform = `translate(${(960 - c.cx * c.s).toFixed(1)}px, ${(540 - c.cy * c.s + rise * 900).toFixed(1)}px) scale(${c.s.toFixed(4)})`;
  win.style.opacity = Math.min(1, Math.min(P(b, 24.4, 25.2) * 1.5 + (b > 26 ? 1 : 0), 1) * (1 - P(b, 95.4, 96)) * (on(b, 59.6, 60) ? 1 - P(b, 59.6, 60) : 1) * (on(b, 63, 63.4) ? P(b, 63, 63.4) : 1));
  return c;
}

function measure() {
  // Measure with the window at its own size, at the frame's top left.
  win.style.display = ""; win.style.transform = "none"; win.style.opacity = 1;
  mock(appState(30));
  const sec = $$(".m-side .m-sec", win).find((e) => e.textContent.trim() === "Needs you");
  T.needRow = sec.nextElementSibling;
  T.needs = rectOf(sec, sec.nextElementSibling, sec.nextElementSibling.nextElementSibling);
  T.head = rectOf($('.m-view[data-v="session"] .m-head', win));
  T.bBottom = rectOf($("#b-bottom", win));
  T.col = rectOf($('.m-view[data-v="session"] .m-col', win));
  const ag = $('.m-view[data-v="session"] .m-agents', win);
  T.agents = rectOf(ag, ag.previousElementSibling, ag.previousElementSibling.previousElementSibling);
  T.offline = $('.m-row.sub[data-go="beside"]', win);
  const or = rectOf(T.offline);
  const ctx = $(".m-ctx", win);
  ctx.style.top = (or.t - 6).toFixed(0) + "px"; ctx.style.left = (or.l + 150).toFixed(0) + "px";
  mock(appState(64.5));
  T.open = rectOf($(".m-ctx .m-mi.on", win));
  T.proj = rectOf(T.offline, ctx);
  mock(appState(74));
  T.ring = rectOf($(".m-foot .m-ring", win));
  T.foot = rectOf($(".m-foot", win), $("#lim", win));
  mock(appState(81));
  T.view = rectOf($('.m-view[data-v="session"] .m-fold[data-open="changes"] .lnk', win));
  mock(appState(84));
  T.right = rectOf($('.m-view[data-v="session"] .m-col', win), $('.m-view[data-v="session"] .m-panel', win));
  T.add = rectOf($("#b-add", win));
  T.update = rectOf($(".m-update", win));
  T.offlineR = or;
  shown = "";

  const full = { cx: 680, cy: 400, s: 1.2 };
  const fit = (r, w = 1700, h = 900, max = 3.2) => Math.min(max, w / r.w, h / r.h);
  keys = [
    [24, { cx: 680, cy: 250, s: 1.0 }], [28.4, { cx: 680, cy: 262, s: 1.02 }], [30, full], [35.4, { cx: 650, cy: 400, s: 1.3 }],
    [36.6, aim(T.needs.x, T.needs.y, 3.0)], [43.6, aim(T.needs.x, T.needs.y, 3.15)],
    [44.6, aim(T.head.x, T.head.y + 60, fit(T.head, 1760, 900, 2.1))], [48.3, aim(T.head.x, T.head.y + 60, fit(T.head, 1760, 900, 2.1) * 1.03)],
    [49.4, aim(T.col.x, 420, 1.32)], [52.2, aim(T.col.x, 420, 1.36)],
    [53.1, aim(T.agents.x, T.agents.y, 2.5)], [59.7, aim(T.agents.x, T.agents.y, 2.7)],
    [63, full], [63.7, full], [64.1, aim(T.proj.x, T.proj.y, 2.0)], [65.6, aim(T.proj.x, T.proj.y, 2.05)], [66.4, full], [72, { cx: 680, cy: 400, s: 1.27 }],
    [72.9, aim(T.foot.x + 120, T.foot.y - 80, 2.3)], [79.6, aim(T.foot.x + 120, T.foot.y - 80, 2.42)],
    [80.5, aim(T.right.x, 330, 1.45)], [87.6, aim(T.right.x, 330, 1.5)],
    [88.5, aim(T.update.x + 200, T.update.y - 60, 2.8)], [95.6, aim(T.update.x + 200, T.update.y - 60, 2.95)],
  ];
  const pt = (r, dx = 0, dy = 0) => [r.x + dx, r.y + dy];
  const nr = rectOf(T.needRow);
  cursorSegs = [
    [{ b: 37.6, p: pt(nr, 140, 120) }, { b: 39.8, p: [nr.l + 40, nr.y] }, { b: 40, p: [nr.l + 40, nr.y], click: true }, { b: 42.5, p: [nr.l + 60, nr.y + 40] }],
    [{ b: 47.2, p: pt(T.bBottom, -120, 90) }, { b: 48.4, p: pt(T.bBottom), click: true }, { b: 49.2, p: pt(T.bBottom, -40, 120) }],
    [{ b: 63.4, p: pt(T.offlineR, 120, 120) }, { b: 64.2, p: pt(T.offlineR, 10), click: true }, { b: 65.3, p: pt(T.open, -40), click: true }, { b: 66.2, p: pt(T.open, 40, 80) }],
    [{ b: 72.9, p: pt(T.ring, -90, -60) }, { b: 73.6, p: pt(T.ring), click: true }, { b: 74.6, p: pt(T.ring, 40, 30) }],
    [{ b: 81, p: pt(T.view, -120, 80) }, { b: 81.9, p: pt(T.view), click: true }, { b: 85.5, p: pt(T.add), click: true }, { b: 86.6, p: pt(T.add, -30, 60) }],
  ];
  CLICKS.length = 0;
  cursorSegs.forEach((s) => s.forEach((k) => k.click && CLICKS.push({ b: k.b, p: k.p, color: k.b === 40 ? "oklch(0.84 0.15 75)" : "#fff" })));
  // The title and the end card start centred without what comes in after.
  const tt = $("#title"); tt.style.display = "flex"; tvShift = ($(".tv", tt).offsetWidth + 40) / 2; tt.style.display = "none";
  const en = $("#end"); en.style.display = "flex"; ewShift = ($(".ew", en).offsetWidth + 34) / 2; en.style.display = "none";
}

const IMPACTS = [[16, 1], [24.4, 0.35], [60, 0.7], [96.2, 0.5], [112, 0.8]];
const FLASH = [16, 112];
function render(t) {
  const b = t / B;
  const stage = $("#stage");
  stage.style.background = on(b, 20, 22) ? "#fff" : "#000";
  // The dark ground opens from the icon when it turns dark
  if (on(b, 22, 22.6)) {
    const r = eo(P(b, 22, 22.6)) * 1400;
    stage.style.background = `radial-gradient(circle at 960px 450px, #000 ${r.toFixed(0)}px, #fff ${(r + 2).toFixed(0)}px)`;
  }
  capMid.style.color = on(b, 20, 22.3) ? "oklch(0.21 0.008 265)" : "#fff";
  intro(b);
  title(b);
  const c = app(b);
  collage(b);
  endCard(b);
  const low = caption(b);
  $("#shade").style.opacity = low && c ? 1 : 0;
  $("#shade").style.transform = capHigh ? "scaleY(-1)" : "none";
  if (c) cursor(b, c); else { $("#cursor").style.opacity = 0; $("#ripple").style.opacity = 0; }
  // Backdrop turns, huge and slow
  $("#bdTurns").setAttribute("transform", `translate(${(-260 - (b - 24) * 3).toFixed(1)} ${(-560).toFixed(1)}) scale(3.4)`);
  let sx = 0, sy = 0;
  for (const [at, amp] of IMPACTS) if (b >= at && b < at + 0.8) { const d = (b - at) / 0.8, k = amp * 12 * Math.pow(1 - d, 2); sx += Math.sin(b * 61) * k; sy += Math.cos(b * 47) * k; }
  stage.style.transform = sx || sy ? `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)` : "none";
  let fl = 0;
  for (const at of FLASH) if (b >= at && b < at + 0.5) fl = Math.max(fl, 0.7 * (1 - P(b, at, at + 0.5)));
  $("#flash").style.opacity = fl;
}

window.DURATION = DURATION;
window.seek = (t) => render(t);
window.ready = Promise.all([document.fonts.ready, ...$$("img").map((i) => i.decode().catch(() => {}))]).then(() => { measure(); render(0); return true; });
const q = new URLSearchParams(location.search);
if (!q.has("capture")) {
  window.ready.then(() => {
    if (q.has("b")) return render(+q.get("b") * B);
    const t0 = performance.now();
    const tick = () => { render(((performance.now() - t0) / 1000) % DURATION); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
}
