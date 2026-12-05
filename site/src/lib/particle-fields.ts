/**
 * Liner Code original 3D dot-matrix particle sculpture engine.
 *
 * Keeps the crisp, luminous dot-matrix particle medium (Electric Cobalt #0055FF,
 * Ice-Cobalt crest highlights, and Signal Red #FF1A1A telemetry threads — zero purple),
 * sculpted into an original 3D interlocking dual-ribbon topographic silk field rather
 * than a single SpaceX-style orbital arc.
 *
 * On first-launch Home (html.hero-opening), the particle sculpture unfolds smoothly
 * from a taut center-horizon filament into full 3D amplitude during the first ~700ms
 * BEFORE the Hero copy and app stage reveal over it.
 */

type FieldKind = 'hero' | 'wave' | 'sweep' | 'footer';

interface FieldInstance {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  kind: FieldKind;
  width: number;
  height: number;
  dpr: number;
  visible: boolean;
  phase: number;
}

const instances: FieldInstance[] = [];
let rafId = 0;
let lastTs = 0;
let pointerX = 0;
let pointerY = 0;
let targetPointerX = 0;
let targetPointerY = 0;
let scrollNorm = 0;
let openingStartTs = 0;
let isOpeningActive = false;

function isDark(): boolean {
  return document.documentElement.classList.contains('dark');
}

function isMotionPaused(): boolean {
  if (document.documentElement.dataset.motion === 'paused') return true;
  if (new URLSearchParams(location.search).get('static') === '1') return true;
  return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function resizeInstance(inst: FieldInstance) {
  const rect = inst.canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  inst.width = rect.width;
  inst.height = rect.height;
  inst.dpr = dpr;
  inst.canvas.width = Math.max(1, Math.round(rect.width * dpr));
  inst.canvas.height = Math.max(1, Math.round(rect.height * dpr));
  inst.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function easeOutExpo(x: number): number {
  return x >= 1 ? 1 : 1 - Math.pow(2, -9 * x);
}

/**
 * 1. HERO: 3D INTERLOCKING DUAL-RIBBON SILK SCULPTURE
 * Two counter-flowing harmonic 3D dot-matrix surfaces projected in true perspective:
 * - Ribbon A (Primary Silk Cloth): broad undulating Cobalt & Ice-Blue 3D topographic folds
 *   draping gracefully across the entire hero viewport with shimmering ridge highlights.
 * - Ribbon B (Interlocking Counter-Current): slimmer harmonic stream weaving across Ribbon A
 *   in luminous Electric Cobalt & Signal Red threads, creating an organic moire dance.
 */
function drawHero(inst: FieldInstance, t: number, bloom: number) {
  const { ctx, width: W, height: H } = inst;
  ctx.clearRect(0, 0, W, H);
  const dark = isDark();

  // Perspective camera parameters gently steered by cursor & scroll
  const fov = Math.min(W, H) * 1.15;
  const camDist = 3.15;
  const pitch = 0.42 + pointerY * 0.14 + scrollNorm * 0.16;
  const yaw = -0.14 + pointerX * 0.16;
  const cosP = Math.cos(pitch), sinP = Math.sin(pitch);
  const cosY = Math.cos(yaw), sinY = Math.sin(yaw);

  // Opening bloom unfolds amplitude (0.08 -> 1) and sweeps horizontally across canvas
  const ampScale = 0.08 + bloom * 0.92;
  const sweepLimit = 0.18 + bloom * 1.05;

  // Batched color/opacity buckets for ultra-fast 60fps draw
  const deepBlue: number[][] = Array.from({ length: 7 }, () => []);
  const iceBlue: number[][] = Array.from({ length: 4 }, () => []);
  const signalRed: number[][] = Array.from({ length: 5 }, () => []);

  const project = (wx: number, wy: number, wz: number) => {
    // Rotate around Y (yaw), then X (pitch)
    const rx = wx * cosY - wz * sinY;
    const rz1 = wx * sinY + wz * cosY;
    const ry = wy * cosP - rz1 * sinP;
    const rz = wy * sinP + rz1 * cosP;
    const depth = camDist + rz;
    if (depth <= 0.35) return null;
    const scale = fov / depth;
    return {
      sx: W * 0.50 + rx * scale * 1.38,
      sy: H * 0.50 + ry * scale * 0.96,
      depth,
      scale,
    };
  };

  // --- Ribbon A: Primary 3D Sculpted Silk Sheet ---
  const colsA = W < 640 ? 92 : 156;
  const rowsA = W < 640 ? 24 : 36;
  const flowA = t * 0.072;

  for (let r = 0; r < rowsA; r++) {
    const v = r / (rowsA - 1); // 0..1 across cloth depth
    const vc = (v - 0.5) * 2; // -1..1
    const rowSpeed = 0.85 + (1 - v) * 0.35;

    for (let c = 0; c < colsA; c++) {
      const rawU = (c / colsA + flowA * rowSpeed) % 1;
      const u = rawU < 0 ? rawU + 1 : rawU;
      if (u > sweepLimit) continue;

      const uc = (u - 0.5) * 2; // -1..1 along horizontal span

      // Organic sculpted 3D silk geometry: gentle diagonal S-drape + harmonic standing ripples
      const wx = uc * 2.55;
      const baseTilt = -uc * 0.34 + Math.sin(uc * 2.15 - 0.4) * 0.24;
      const fold1 = Math.sin(uc * 3.8 - t * 0.92 + vc * 2.15) * 0.30 * ampScale;
      const fold2 = Math.cos(uc * 6.2 + t * 0.58 - vc * 3.1) * 0.11 * ampScale;
      const twist = Math.sin(uc * 2.6 - t * 0.48) * vc * 0.26 * ampScale;

      const wy = baseTilt + fold1 + fold2 + twist;
      const wz = vc * 1.18 + Math.cos(uc * 3.2 - t * 0.72 + vc * 1.9) * 0.22 * ampScale;

      const p = project(wx, wy, wz);
      if (!p || p.sx < -4 || p.sx > W + 4 || p.sy < -4 || p.sy > H + 4) continue;

      // Soft horizontal & depth edge fade + crest luminance on raised folds
      const edgeU = Math.min(1, u * 5.0) * Math.min(1, (1 - u) * 5.0);
      const edgeV = 1 - Math.pow(Math.abs(vc), 2.4) * 0.72;
      const crest = Math.max(0, Math.min(1, 0.52 - (fold1 + fold2) * 1.15));
      const depthFade = Math.max(0.18, Math.min(1, (4.3 - p.depth) / 2.3));
      const shimmer = Math.pow(Math.max(0, Math.sin(u * 13.5 - t * 2.3 + v * 5.2)), 6);

      const alpha = Math.max(0, Math.min(1, edgeU * edgeV * depthFade * (0.58 + crest * 0.42 + shimmer * 0.32) * (0.25 + bloom * 0.75)));
      if (alpha < 0.05) continue;

      const sz = p.depth < 2.65 || shimmer > 0.48 ? 2.0 : p.depth < 3.35 ? 1.55 : 1.15;

      // Raised illuminated silk ridges glow luminous Ice-Cobalt; interior bands weave deep Cobalt
      if ((crest > 0.74 && p.depth < 3.1) || shimmer > 0.52) {
        iceBlue[Math.min(3, Math.floor(alpha * 4))].push(p.sx, p.sy, sz);
      } else {
        deepBlue[Math.min(6, Math.floor(alpha * 7))].push(p.sx, p.sy, sz);
      }
    }
  }

  // --- Ribbon B: Interlocking Counter-Current Filament Stream (Cobalt + Signal Red) ---
  const colsB = W < 640 ? 78 : 132;
  const rowsB = W < 640 ? 12 : 18;
  const flowB = t * 0.095;

  for (let r = 0; r < rowsB; r++) {
    const v = r / (rowsB - 1);
    const vc = (v - 0.5) * 2;
    const isRedRow = r % 3 === 1;

    for (let c = 0; c < colsB; c++) {
      // Flows in gentle counter-phase creating living parallax weave
      const rawU = (c / colsB + flowB * (0.78 + v * 0.32)) % 1;
      const u = rawU < 0 ? rawU + 1 : rawU;
      if (u > sweepLimit) continue;

      const uc = (u - 0.5) * 2;
      const wx = uc * 2.58;
      // Counter-arching harmonic wave that intersects Ribbon A cleanly in 3D space
      const arch = uc * 0.20 + Math.cos(uc * 2.4 + 0.35) * 0.28;
      const weaveY = Math.cos(uc * 4.4 - t * 1.12 - vc * 2.2) * 0.24 * ampScale;
      const wy = arch + weaveY + vc * 0.15 * ampScale;
      const wz = vc * 0.62 + Math.sin(uc * 3.6 - t * 0.88) * 0.48 * ampScale;

      const p = project(wx, wy, wz);
      if (!p || p.sx < -4 || p.sx > W + 4 || p.sy < -4 || p.sy > H + 4) continue;

      const edgeU = Math.min(1, u * 4.6) * Math.min(1, (1 - u) * 4.6);
      const edgeV = 1 - Math.abs(vc) * 0.62;
      const depthFade = Math.max(0.22, Math.min(1, (4.35 - p.depth) / 2.2));
      const pulse = Math.pow(Math.max(0, Math.sin(u * 11 - t * 2.6 - v * 3.5)), 5);

      const alpha = Math.max(0, Math.min(1, edgeU * edgeV * depthFade * (0.64 + pulse * 0.36) * (0.2 + bloom * 0.8)));
      if (alpha < 0.05) continue;

      const sz = p.depth < 2.8 || pulse > 0.5 ? 1.9 : 1.35;

      if (isRedRow && (c + r) % 2 === 0) {
        signalRed[Math.min(4, Math.floor(alpha * 5))].push(p.sx, p.sy, sz);
      } else if (pulse > 0.45) {
        iceBlue[Math.min(3, Math.floor(alpha * 4))].push(p.sx, p.sy, sz);
      } else {
        deepBlue[Math.min(6, Math.floor(alpha * 7))].push(p.sx, p.sy, sz);
      }
    }
  }

  // Paint batched Electric Cobalt layers
  for (let i = 0; i < deepBlue.length; i++) {
    const pts = deepBlue[i];
    if (!pts.length) continue;
    const a = ((i + 1) / deepBlue.length) * (dark ? 0.78 : 0.64);
    ctx.fillStyle = dark ? `rgba(34, 114, 255, ${a.toFixed(3)})` : `rgba(0, 85, 255, ${a.toFixed(3)})`;
    for (let j = 0; j < pts.length; j += 3) ctx.fillRect(pts[j], pts[j + 1], pts[j + 2], pts[j + 2]);
  }

  // Paint luminous Ice-Cobalt ridge crests
  for (let i = 0; i < iceBlue.length; i++) {
    const pts = iceBlue[i];
    if (!pts.length) continue;
    const a = ((i + 1) / iceBlue.length) * (dark ? 0.94 : 0.76);
    ctx.fillStyle = dark ? `rgba(130, 184, 255, ${a.toFixed(3)})` : `rgba(0, 85, 255, ${a.toFixed(3)})`;
    for (let j = 0; j < pts.length; j += 3) ctx.fillRect(pts[j], pts[j + 1], pts[j + 2], pts[j + 2]);
  }

  // Paint Signal Red interlocking telemetry filaments
  for (let i = 0; i < signalRed.length; i++) {
    const pts = signalRed[i];
    if (!pts.length) continue;
    const a = ((i + 1) / signalRed.length) * (dark ? 0.80 : 0.70);
    ctx.fillStyle = dark ? `rgba(255, 58, 42, ${a.toFixed(3)})` : `rgba(255, 26, 26, ${a.toFixed(3)})`;
    for (let j = 0; j < pts.length; j += 3) ctx.fillRect(pts[j], pts[j + 1], pts[j + 2], pts[j + 2]);
  }
}

/**
 * 2. TOPOLOGY PANEL: 3D DOUBLE-HELIX DOT-MATRIX RIBBON WAVE
 */
function drawWave(inst: FieldInstance, t: number) {
  const { ctx, width: W, height: H } = inst;
  ctx.clearRect(0, 0, W, H);

  const cols = W < 520 ? 68 : 112;
  const rows = 24;
  const flow = t * 0.14;

  const blueLayers: number[][] = Array.from({ length: 6 }, () => []);
  const redLayers: number[][] = Array.from({ length: 4 }, () => []);

  for (let r = 0; r < rows; r++) {
    const v = r / (rows - 1);
    const vCentered = (v - 0.5) * 2;
    for (let c = 0; c < cols; c++) {
      const u = c / (cols - 1);
      const twist = u * 4.6 - flow * 2.0;
      const spineY = H * 0.52 + Math.sin(u * 4.5 - flow * 1.5) * H * 0.21 + Math.cos(u * 2.2 + flow * 0.7) * H * 0.08;
      const ribbonSpan = H * (0.24 + 0.11 * Math.sin(u * 3.1 + flow));
      const yOffset = Math.sin(twist + vCentered * 1.35) * ribbonSpan * vCentered;
      const zDepth = Math.cos(twist + vCentered * 1.35);

      const x = u * W;
      const y = spineY + yOffset;
      const edgeFade = Math.sin(u * Math.PI);
      const depthAlpha = 0.26 + (zDepth + 1) * 0.37;
      const alpha = Math.max(0, Math.min(1, edgeFade * depthAlpha * (1 - Math.abs(vCentered) * 0.35) * 0.78));
      if (alpha < 0.06) continue;

      const sz = zDepth > 0.35 ? 1.7 : 1.25;
      if (Math.abs(vCentered) < 0.26 && (r + c) % 4 === 0) {
        redLayers[Math.min(3, Math.floor(alpha * 4))].push(x, y, sz);
      } else {
        blueLayers[Math.min(5, Math.floor(alpha * 6))].push(x, y, sz);
      }
    }
  }

  for (let i = 0; i < blueLayers.length; i++) {
    const pts = blueLayers[i];
    if (!pts.length) continue;
    const a = ((i + 1) / blueLayers.length) * 0.56;
    ctx.fillStyle = `rgba(48, 128, 255, ${a.toFixed(3)})`;
    for (let j = 0; j < pts.length; j += 3) ctx.fillRect(pts[j], pts[j + 1], pts[j + 2], pts[j + 2]);
  }
  for (let i = 0; i < redLayers.length; i++) {
    const pts = redLayers[i];
    if (!pts.length) continue;
    const a = ((i + 1) / redLayers.length) * 0.62;
    ctx.fillStyle = `rgba(255, 58, 42, ${a.toFixed(3)})`;
    for (let j = 0; j < pts.length; j += 3) ctx.fillRect(pts[j], pts[j + 1], pts[j + 2], pts[j + 2]);
  }
}

/**
 * 3. SUPPORT & FUND DOCK: FLOWING COBALT DOT-MATRIX WAVE HORIZON
 */
function drawSweep(inst: FieldInstance, t: number) {
  const { ctx, width: W, height: H } = inst;
  ctx.clearRect(0, 0, W, H);
  const dark = isDark();

  const cols = W < 640 ? 64 : 112;
  const rows = 16;
  const flow = t * 0.068;

  const layers: number[][] = Array.from({ length: 6 }, () => []);
  for (let r = 0; r < rows; r++) {
    const v = r / (rows - 1);
    for (let c = 0; c < cols; c++) {
      const u = (c / cols + flow * (0.72 + (1 - v) * 0.42)) % 1;
      const wave = Math.sin(u * 5.8 - t * 1.15 + v * 2.4) * 14 * (0.4 + u * 0.6);
      const topY = H * (0.86 - Math.sin(u * Math.PI * 0.62) * 0.58) + wave;
      const y = topY + Math.pow(v, 1.18) * (H - topY + 18);
      const x = u * W;
      if (y > H + 2 || y < -2) continue;

      const fade = Math.pow(u, 0.9) * Math.min(1, (1 - u) * 10) * (1 - v * 0.55);
      if (fade < 0.05) continue;
      layers[Math.min(5, Math.floor(fade * 6))].push(x, y);
    }
  }

  for (let i = 0; i < layers.length; i++) {
    const pts = layers[i];
    if (!pts.length) continue;
    const a = ((i + 1) / layers.length) * (dark ? 0.52 : 0.40);
    ctx.fillStyle = dark ? `rgba(56, 132, 255, ${a.toFixed(3)})` : `rgba(0, 85, 255, ${a.toFixed(3)})`;
    for (let j = 0; j < pts.length; j += 2) ctx.fillRect(pts[j], pts[j + 1], 1.5, 1.5);
  }
}

/**
 * 4. FOOTER: FULL-BLEED MONOCHROME 3D UNDULATING DOT-MATRIX SILK HORIZON
 */
function drawFooter(inst: FieldInstance, t: number) {
  const { ctx, width: W, height: H } = inst;
  ctx.clearRect(0, 0, W, H);
  const dark = isDark();

  const cols = W < 640 ? 84 : 156;
  const rows = 24;
  const flow = t * 0.042;

  const layers: number[][] = Array.from({ length: 6 }, () => []);
  for (let r = 0; r < rows; r++) {
    const v = r / (rows - 1);
    const vc = (v - 0.5) * 2;
    for (let c = 0; c < cols; c++) {
      const u = (c / cols + flow * (0.76 + (1 - v) * 0.36)) % 1;
      const fold = Math.sin(u * 5.2 - t * 0.65 + v * 3.1) * 18 + Math.cos(u * 8.4 + t * 0.42 - v * 2.2) * 7;
      const spine = H * (0.48 - Math.sin(u * Math.PI) * 0.16);
      const y = spine + vc * H * (0.28 + Math.sin(u * 3.1 + 0.5) * 0.10) + fold;
      const x = u * W;
      if (y > H + 2 || y < -2) continue;

      const edge = Math.min(1, u * 4.5) * Math.min(1, (1 - u) * 4.5);
      const alpha = edge * (1 - Math.abs(vc) * 0.68);
      if (alpha < 0.05) continue;
      layers[Math.min(5, Math.floor(alpha * 6))].push(x, y);
    }
  }

  for (let i = 0; i < layers.length; i++) {
    const pts = layers[i];
    if (!pts.length) continue;
    const a = ((i + 1) / layers.length) * (dark ? 0.32 : 0.25);
    ctx.fillStyle = dark ? `rgba(255, 255, 255, ${a.toFixed(3)})` : `rgba(10, 11, 13, ${a.toFixed(3)})`;
    for (let j = 0; j < pts.length; j += 2) ctx.fillRect(pts[j], pts[j + 1], 1.4, 1.4);
  }
}

function getHeroBloom(ts: number): number {
  if (!isOpeningActive) return 1;
  if (!openingStartTs) openingStartTs = ts;
  const elapsed = (ts - openingStartTs) / 920;
  if (elapsed >= 1) {
    isOpeningActive = false;
    return 1;
  }
  return easeOutExpo(Math.max(0, elapsed));
}

function renderOne(inst: FieldInstance, t: number, ts = performance.now()) {
  if (!inst.width || !inst.height) return;
  switch (inst.kind) {
    case 'hero':
      drawHero(inst, t, getHeroBloom(ts));
      break;
    case 'wave':
      drawWave(inst, t);
      break;
    case 'sweep':
      drawSweep(inst, t);
      break;
    case 'footer':
      drawFooter(inst, t);
      break;
  }
}

function renderAllStatic() {
  isOpeningActive = false;
  for (const inst of instances) {
    renderOne(inst, inst.phase);
  }
}

function tick(ts: number) {
  rafId = 0;
  if (isMotionPaused()) return;
  const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
  lastTs = ts;

  pointerX += (targetPointerX - pointerX) * Math.min(1, dt * 5.5);
  pointerY += (targetPointerY - pointerY) * Math.min(1, dt * 5.5);

  let anyVisible = false;
  for (const inst of instances) {
    if (!inst.visible) continue;
    anyVisible = true;
    inst.phase += dt;
    renderOne(inst, inst.phase, ts);
  }

  if (anyVisible) {
    rafId = requestAnimationFrame(tick);
  }
}

function startLoop() {
  if (isMotionPaused()) {
    renderAllStatic();
    return;
  }
  if (!rafId && instances.some((i) => i.visible)) {
    lastTs = 0;
    rafId = requestAnimationFrame(tick);
  }
}

function stopLoop() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
}

export function bootParticleFields() {
  const canvases = Array.from(document.querySelectorAll<HTMLCanvasElement>('canvas[data-field]'));
  if (!canvases.length) return;

  isOpeningActive = document.documentElement.classList.contains('hero-opening') && !isMotionPaused();
  openingStartTs = 0;

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const inst = instances.find((i) => i.canvas === entry.target);
        if (inst) {
          inst.visible = entry.isIntersecting;
          if (inst.visible && (!inst.width || !inst.height)) resizeInstance(inst);
        }
      }
      if (instances.some((i) => i.visible)) startLoop();
      else stopLoop();
    },
    { rootMargin: '120px 0px' },
  );

  for (const canvas of canvases) {
    const kind = (canvas.dataset.field as FieldKind) || 'hero';
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    const inst: FieldInstance = {
      canvas,
      ctx,
      kind,
      width: 0,
      height: 0,
      dpr: 1,
      visible: true,
      phase: kind === 'hero' ? 1.4 : kind === 'wave' ? 0.9 : 0.4,
    };
    resizeInstance(inst);
    renderOne(inst, inst.phase);
    instances.push(inst);
    io.observe(canvas);
  }

  const heroEl = document.querySelector<HTMLElement>('.hero');
  if (heroEl) {
    heroEl.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerType !== 'mouse' || isMotionPaused()) return;
        const r = heroEl.getBoundingClientRect();
        targetPointerX = ((e.clientX - r.left) / r.width - 0.5) * 2;
        targetPointerY = ((e.clientY - r.top) / r.height - 0.5) * 2;
      },
      { passive: true },
    );
    heroEl.addEventListener(
      'pointerleave',
      () => {
        targetPointerX = 0;
        targetPointerY = 0;
      },
      { passive: true },
    );
  }

  const updateScroll = () => {
    scrollNorm = Math.max(0, Math.min(1, window.scrollY / Math.max(400, window.innerHeight)));
  };
  updateScroll();
  window.addEventListener('scroll', updateScroll, { passive: true });

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      for (const inst of instances) {
        resizeInstance(inst);
        renderOne(inst, inst.phase);
      }
    }, 90);
  });

  window.addEventListener('liner-theme', () => {
    for (const inst of instances) renderOne(inst, inst.phase);
  });
  window.addEventListener('liner-motion', () => {
    if (isMotionPaused()) {
      stopLoop();
      renderAllStatic();
    } else {
      startLoop();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopLoop();
    else startLoop();
  });

  startLoop();
}
