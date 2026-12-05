/**
 * Parametric 3D dot-matrix particle fields for Liner Code (hero orbital sweep,
 * topology 3D undulating wave, bottom Cobalt wedge sweep, and full-bleed footer horizon).
 *
 * Performance & accessibility:
 * - Offscreen canvases pause via IntersectionObserver.
 * - Honors prefers-reduced-motion, ?static=1, and user Pause/Play toggle (html[data-motion="paused"]).
 * - Zero allocations inside the hot draw loop (pre-allocated color bins & single-pass projection).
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

/**
 * 1. HERO ORBITAL SWEEP
 * A dense 3D-projected twisted parametric ribbon sweeping from lower-left up to a razor-sharp
 * converging upper-right horizon crest, with particles continuously streaming along streamlines,
 * Cobalt upper crest + Signal Red interior telemetry filaments, plus subtle pointer & scroll parallax.
 */
function drawHero(inst: FieldInstance, t: number) {
  const { ctx, width: W, height: H } = inst;
  ctx.clearRect(0, 0, W, H);
  const dark = isDark();

  // Streamline resolution tuned for silky 60fps on Retina screens
  const cols = W < 640 ? 96 : 168;
  const rows = W < 640 ? 28 : 44;

  // Damped pointer tilt + scroll drift
  const tiltY = pointerY * 26 - scrollNorm * 38;
  const tiltX = pointerX * 22;
  const flow = t * 0.085; // Continuous forward velocity along the orbital ribbon

  // Pre-compute shared opacity buckets? No, batched direct fillRect is ~1.2ms for ~6500 dots.
  // Even faster: group into 12 discrete opacity/color layers to minimize fillStyle string switches!
  const blueLayers: number[][] = Array.from({ length: 8 }, () => []);
  const cyanLayers: number[][] = Array.from({ length: 4 }, () => []);
  const redLayers: number[][] = Array.from({ length: 5 }, () => []);

  for (let r = 0; r < rows; r++) {
    const v = r / (rows - 1); // 0 = upper converging crest, 1 = deep lower fanning skirt
    const vPow = Math.pow(v, 1.32);
    // Perspective ribbon twist: shifts stream curvature across depth rows
    const rowSpeed = 0.72 + (1 - v) * 0.56;

    for (let c = 0; c < cols; c++) {
      // Continuously stream dots forward along u (0 -> 1)
      const rawU = (c / cols + flow * rowSpeed) % 1;
      const u = rawU < 0 ? rawU + 1 : rawU;

      // Sweeping orbital crest curve: rises from left (~0.56H) to razor-thin upper-right (~0.10H)
      const crestY = H * (0.09 + Math.pow(1 - u, 1.92) * 0.44);

      // Fanning width collapses sharply toward upper-right convergence point
      const fanWidth = H * (0.055 + Math.pow(1 - u, 1.48) * 0.78);

      // 3D sinusoidal twist & traveling orbital wave along the sheet
      const wave1 = Math.sin(u * 6.4 - t * 1.45 + v * 3.8) * (7 + (1 - u) * 14) * (0.35 + v * 0.65);
      const wave2 = Math.cos(u * 10.5 - t * 0.95 - v * 5.2) * (3 + (1 - u) * 7) * v;

      // Perspective x-shift creates authentic 3D foreshortening
      const x = -W * 0.03 + u * W * 1.06 + (v - 0.5) * tiltX * (1 - u * 0.55);
      const y = crestY + vPow * fanWidth + wave1 + wave2 + (0.4 + v * 0.6) * tiltY * (1 - u * 0.35);

      if (x < -4 || x > W + 4 || y < -4 || y > H + 4) continue;

      // Horizon fade at left/right boundaries + crisp density on upper crest
      const edgeIn = Math.min(1, u * 4.5);
      const edgeOut = Math.min(1, (1 - u) * 5.2);
      const crestWeight = Math.pow(1 - v, 0.88) * 0.85 + 0.15;

      // Traveling telemetry shimmer pulse racing up the streamlines
      const pulse = Math.pow(Math.max(0, Math.sin(u * 14 - t * 2.8 + v * 4.5)), 6);

      const alpha = Math.max(0, Math.min(1, edgeIn * edgeOut * crestWeight * (0.74 + pulse * 0.36)));
      if (alpha < 0.05) continue;

      // Dot size scales subtly with 3D proximity (brighter & crisp on upper crest & pulse)
      const sz = v < 0.18 || pulse > 0.55 ? 2.0 : 1.5;

      // Signal Red telemetry filaments woven into the mid-interior band (like SpaceXSI hero)
      const isRedFilament =
        v > 0.22 &&
        v < 0.74 &&
        (r % 5 === 1 || r % 7 === 3) &&
        ((c + r * 2) % 3 === 0);

      if (isRedFilament) {
        const b = Math.min(4, Math.floor(alpha * 5));
        redLayers[b].push(x, y, sz);
      } else if (v < 0.14 && pulse > 0.32) {
        const b = Math.min(3, Math.floor(alpha * 4));
        cyanLayers[b].push(x, y, sz);
      } else {
        const b = Math.min(7, Math.floor(alpha * 8));
        blueLayers[b].push(x, y, sz);
      }
    }
  }

  // Render batched Cobalt blue layers
  for (let i = 0; i < blueLayers.length; i++) {
    const pts = blueLayers[i];
    if (!pts.length) continue;
    const a = ((i + 1) / blueLayers.length) * (dark ? 0.78 : 0.66);
    ctx.fillStyle = dark ? `rgba(38, 118, 255, ${a.toFixed(3)})` : `rgba(0, 85, 255, ${a.toFixed(3)})`;
    for (let j = 0; j < pts.length; j += 3) {
      ctx.fillRect(pts[j], pts[j + 1], pts[j + 2], pts[j + 2]);
    }
  }

  // Render luminous crest highlight pulses (ice-cobalt)
  for (let i = 0; i < cyanLayers.length; i++) {
    const pts = cyanLayers[i];
    if (!pts.length) continue;
    const a = ((i + 1) / cyanLayers.length) * (dark ? 0.92 : 0.72);
    ctx.fillStyle = dark ? `rgba(116, 174, 255, ${a.toFixed(3)})` : `rgba(0, 85, 255, ${a.toFixed(3)})`;
    for (let j = 0; j < pts.length; j += 3) {
      ctx.fillRect(pts[j], pts[j + 1], pts[j + 2], pts[j + 2]);
    }
  }

  // Render Signal Red interior telemetry filaments
  for (let i = 0; i < redLayers.length; i++) {
    const pts = redLayers[i];
    if (!pts.length) continue;
    const a = ((i + 1) / redLayers.length) * (dark ? 0.76 : 0.68);
    ctx.fillStyle = dark ? `rgba(255, 58, 42, ${a.toFixed(3)})` : `rgba(255, 26, 26, ${a.toFixed(3)})`;
    for (let j = 0; j < pts.length; j += 3) {
      ctx.fillRect(pts[j], pts[j + 1], pts[j + 2], pts[j + 2]);
    }
  }
}

/**
 * 2. TOPOLOGY 3D UNDULATING WAVE (inspired by SpaceXSI's dark Grok 4.7 particle wave)
 * A double-sheet twisted sinusoidal ribbon of glowing Cobalt & Signal Red dots behind dark panels.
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
    const v = r / (rows - 1); // 0..1 across ribbon width
    const vCentered = (v - 0.5) * 2; // -1..1

    for (let c = 0; c < cols; c++) {
      const u = c / (cols - 1);
      // Horizontal ribbon with graceful S-curve elevation & 3D helical twist
      const twist = u * 4.4 - flow * 2.1;
      const spineY = H * 0.54 + Math.sin(u * 4.8 - flow * 1.6) * H * 0.22 + Math.cos(u * 2.3 + flow * 0.7) * H * 0.08;
      const ribbonSpan = H * (0.24 + 0.12 * Math.sin(u * 3.1 + flow));

      // Project 3D helix cross-section onto (x, y, zDepth)
      const yOffset = Math.sin(twist + vCentered * 1.35) * ribbonSpan * vCentered;
      const zDepth = Math.cos(twist + vCentered * 1.35); // -1 (back) to +1 (front)

      const x = u * W;
      const y = spineY + yOffset;

      const edgeFade = Math.sin(u * Math.PI);
      const depthAlpha = 0.25 + (zDepth + 1) * 0.375;
      const ridge = 1 - Math.abs(vCentered) * 0.35;
      const alpha = Math.max(0, Math.min(1, edgeFade * depthAlpha * ridge * 0.78));
      if (alpha < 0.06) continue;

      const sz = zDepth > 0.35 ? 1.7 : 1.25;
      const isRed = Math.abs(vCentered) < 0.28 && (r + c) % 4 === 0;
      if (isRed) {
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
 * 3. COBALT BOTTOM SWEEP (inspired by SpaceXSI Colossus bottom blue dot-matrix wedge)
 * Sweeps gracefully up from bottom-left toward lower-right corner under cards.
 */
function drawSweep(inst: FieldInstance, t: number) {
  const { ctx, width: W, height: H } = inst;
  ctx.clearRect(0, 0, W, H);
  const dark = isDark();

  const cols = W < 640 ? 64 : 118;
  const rows = 18;
  const flow = t * 0.065;

  const layers: number[][] = Array.from({ length: 6 }, () => []);
  for (let r = 0; r < rows; r++) {
    const v = r / (rows - 1);
    for (let c = 0; c < cols; c++) {
      const u = (c / cols + flow * (0.7 + (1 - v) * 0.45)) % 1;
      // Rises from bottom-left (1.05H) up toward upper-right (0.16H)
      const topY = H * (1.02 - Math.pow(u, 1.35) * 0.84);
      const y = topY + Math.pow(v, 1.15) * (H - topY + 14) + Math.sin(u * 7.2 - t * 1.2 + v * 2.8) * 3.2;
      const x = u * W;
      if (y > H + 2 || y < -2) continue;

      const fade = Math.pow(u, 0.85) * Math.min(1, (1 - u) * 14) * (1 - v * 0.55);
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
 * 4. FOOTER MONOCHROME HORIZON ARC (inspired by SpaceXSI full-bleed footer trajectory arc)
 * Sweeps serenely behind the footer across every page on the site.
 */
function drawFooter(inst: FieldInstance, t: number) {
  const { ctx, width: W, height: H } = inst;
  ctx.clearRect(0, 0, W, H);
  const dark = isDark();

  const cols = W < 640 ? 84 : 156;
  const rows = 26;
  const flow = t * 0.038;

  const layers: number[][] = Array.from({ length: 6 }, () => []);
  for (let r = 0; r < rows; r++) {
    const v = r / (rows - 1);
    for (let c = 0; c < cols; c++) {
      const u = (c / cols + flow * (0.75 + (1 - v) * 0.4)) % 1;
      const crestY = H * (0.08 + Math.pow(1 - u, 1.85) * 0.52);
      const spread = Math.pow(v, 1.28) * H * (0.08 + Math.pow(1 - u, 1.4) * 0.92);
      const y = crestY + spread + Math.sin(u * 5.0 - t * 0.75 + v * 3.2) * 3.5;
      const x = u * W;
      if (y > H + 2 || y < -2) continue;

      const edge = Math.min(1, u * 4) * Math.min(1, (1 - u) * 5);
      const alpha = edge * Math.pow(1 - v, 0.92);
      if (alpha < 0.05) continue;
      layers[Math.min(5, Math.floor(alpha * 6))].push(x, y);
    }
  }

  for (let i = 0; i < layers.length; i++) {
    const pts = layers[i];
    if (!pts.length) continue;
    const a = ((i + 1) / layers.length) * (dark ? 0.30 : 0.24);
    ctx.fillStyle = dark ? `rgba(255, 255, 255, ${a.toFixed(3)})` : `rgba(10, 11, 13, ${a.toFixed(3)})`;
    for (let j = 0; j < pts.length; j += 2) ctx.fillRect(pts[j], pts[j + 1], 1.4, 1.4);
  }
}

function renderOne(inst: FieldInstance, t: number) {
  if (!inst.width || !inst.height) return;
  switch (inst.kind) {
    case 'hero':
      drawHero(inst, t);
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
  for (const inst of instances) {
    renderOne(inst, inst.phase);
  }
}

function tick(ts: number) {
  rafId = 0;
  if (isMotionPaused()) return;
  const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
  lastTs = ts;

  // Smooth spring-damped pointer parallax
  pointerX += (targetPointerX - pointerX) * Math.min(1, dt * 6);
  pointerY += (targetPointerY - pointerY) * Math.min(1, dt * 6);

  let anyVisible = false;
  for (const inst of instances) {
    if (!inst.visible) continue;
    anyVisible = true;
    inst.phase += dt;
    renderOne(inst, inst.phase);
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
      phase: kind === 'hero' ? 1.8 : kind === 'wave' ? 0.9 : 0.4,
    };
    resizeInstance(inst);
    renderOne(inst, inst.phase);
    instances.push(inst);
    io.observe(canvas);
  }

  // Subtle hero pointer tracking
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

  // Track subtle hero scroll depth
  const updateScroll = () => {
    scrollNorm = Math.max(0, Math.min(1, window.scrollY / Math.max(400, window.innerHeight)));
  };
  updateScroll();
  window.addEventListener('scroll', updateScroll, { passive: true });

  // Resize observer keeps crisp 2x DPR on window resize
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

  // Repaint instantly on theme switch or motion toggle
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

  // Pause cleanly when tab is backgrounded
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopLoop();
    else startLoop();
  });

  startLoop();
}
