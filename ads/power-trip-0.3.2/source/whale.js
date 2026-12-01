// The whale on Home, as the app builds it (ui/src/app/Sea.tsx, buildWhale): the same seeded cloud
// of points on a humpback's body, flippers, flukes and fin. Only the drawing here is the ad's own:
// one pass across the card, counted into a grid of square dots.
(() => {
  const BODY = 0, FLIPPER = 1, FLUKE = 2, FIN = 3, EYE = 4;
  const seeded = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const profile = (u) => {
    if (u <= 0 || u >= 1.02) return 0;
    if (u < 0.24) return Math.sqrt(1 - ((0.24 - u) / 0.24) ** 2);
    return Math.max(0.06, 1 - 0.94 * ((u - 0.24) / 0.76) ** 1.6);
  };
  const R = 0.105, FLIP_ROOT = [0.19, -0.05, 0.075], FLIP_DIR = [-0.45, -0.38, 0.81], FLIP_SPAN = 0.32;
  function buildWhale(n) {
    const rnd = seeded(7);
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), u = new Float32Array(n), part = new Uint8Array(n);
    const set = (i, x, y, z, nx, ny, nz, uu, p) => {
      const j = (rnd() - 0.5) * 0.004, l = Math.hypot(nx, ny, nz) || 1;
      pos[i * 3] = x + j; pos[i * 3 + 1] = y + j; pos[i * 3 + 2] = z - j;
      nor[i * 3] = nx / l; nor[i * 3 + 1] = ny / l; nor[i * 3 + 2] = nz / l;
      u[i] = uu; part[i] = p;
    };
    for (let i = 0; i < n; i++) {
      const pick = rnd();
      if (pick < 0.68) {
        let uu = 0;
        do uu = rnd() * 1.02; while (rnd() > profile(uu) + 0.04);
        const p = profile(uu);
        let a = rnd() * Math.PI * 2;
        const groove = uu > 0.03 && uu < 0.5 && Math.cos(a) < -0.55 && rnd() < 0.55;
        if (groove) a = Math.PI + Math.round((a - Math.PI) / 0.085) * 0.085;
        const top = Math.cos(a) > 0;
        const ry = R * p * (top ? (uu < 0.22 ? 0.86 : 1) : 1.14), rz = R * p * 0.9;
        const slope = (profile(uu + 0.01) - profile(uu - 0.01)) / 0.02;
        set(i, 0.5 - uu, ry * Math.cos(a), rz * Math.sin(a), R * slope * 0.9, Math.cos(a) / (ry || 1e-3), Math.sin(a) / (rz || 1e-3), uu, BODY);
      } else if (pick < 0.81) {
        const s = rnd(), w = rnd(), sd = rnd() < 0.5 ? -1 : 1;
        const chord = 0.065 * (1 - s * 0.72), bump = 0.005 * Math.sin(s * 46);
        set(i, FLIP_ROOT[0] + FLIP_DIR[0] * FLIP_SPAN * s - (w * chord - bump), FLIP_ROOT[1] + FLIP_DIR[1] * FLIP_SPAN * s, sd * (FLIP_ROOT[2] + FLIP_DIR[2] * FLIP_SPAN * s), 0.1, 1, -0.35 * sd, 0.3, FLIPPER);
      } else if (pick < 0.96) {
        const sd = rnd() < 0.5 ? -1 : 1, s = Math.sqrt(rnd()), w = rnd();
        const lead = -0.52 - 0.145 * s ** 1.6, trail = -0.555 - 0.11 * s ** 0.6;
        set(i, lead + (trail - lead) * w, (rnd() - 0.5) * 0.006, sd * s * 0.2, 0, 1, 0, 1, FLUKE);
      } else if (pick < 0.97) {
        const sd = rnd() < 0.5 ? -1 : 1, a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * 0.0065, p = profile(0.115);
        set(i, 0.385 + Math.cos(a) * rr, -0.006 + Math.sin(a) * rr, sd * (R * p * 0.9 + 0.002), 0, 0, sd, 0.115, EYE);
      } else {
        const s = rnd(), h = rnd(), uu = 0.6 + s * 0.12, top = R * profile(uu);
        set(i, 0.5 - uu - h * 0.03, top + h * 0.03 * (1 - Math.abs(s - 0.55) * 1.6), (rnd() - 0.5) * 0.008, 0, 0.4, 1, uu, FIN);
      }
    }
    return { pos, nor, u, part, n };
  }

  const N = 14000, cloud = buildWhale(N), CELL = 7;
  const STEPS = [0.14, 0.32, 0.56, 0.9, 1.35, 1.95], SIZES = [0.8, 1.1, 1.5, 1.9, 2.4, 2.9], ALPHAS = [0.38, 0.52, 0.66, 0.78, 0.9, 1];
  const rs = seeded(11), snow = Array.from({ length: 150 }, () => [rs(), rs(), 0.3 + rs() * 0.7]);
  /**
    Draws the whale `s` seconds into its pass on a canvas of w by h, in `ink` ("r,g,b"), at `alpha`.
    It comes in from the right, heading a little towards us, and beats its tail as it goes.
  */
  window.drawSea = (ctx, w, h, s, ink, alpha) => {
    ctx.clearRect(0, 0, w, h);
    if (alpha <= 0) return;
    const cols = Math.ceil(w / CELL), rows = Math.ceil(h / CELL), grid = new Float32Array(cols * rows);
    const len = 860, cx = w * 0.88 - s * 190, cy = h * 0.81 + Math.sin(s * 0.9) * 14;
    const yaw = 0.5 + s * 0.05, pitch = -0.1 + Math.sin(s * 0.7) * 0.04, roll = 0.16;
    const cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
    const { pos, nor, u, part } = cloud, beat = s * 4.2;
    for (let i = 0; i < N; i++) {
      let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      const uu = u[i];
      // The tail's beat: a wave that grows towards the flukes; the flippers row a little against it.
      y += 0.075 * Math.sin(beat - uu * 3.4) * uu ** 1.7 - 0.012 * Math.sin(beat);
      if (part[i] === FLIPPER) y += 0.03 * Math.sin(beat + 1.2) * Math.abs(z) * 3;
      // Roll, then yaw (the head swings left, the far side falls back), then pitch.
      let y1 = y * cr - z * sr, z1 = y * sr + z * cr;
      // It swims to the left: its nose (x ahead) points to the screen's left.
      const x2 = -(x * cyw + z1 * syw), z2 = -x * syw + z1 * cyw;
      const y2 = y1 * cp - z2 * sp, z3 = y1 * sp + z2 * cp;
      const px = cx + x2 * len, py = cy - y2 * len;
      const c = (px / CELL) | 0, r = (py / CELL) | 0;
      if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
      const ny = nor[i * 3 + 1] * cr - nor[i * 3 + 2] * sr;
      const light = part[i] === EYE ? 1.6 : 0.42 + 0.5 * Math.max(0, ny) + 0.25 * Math.max(0, z3 * 4 + 0.3);
      grid[r * cols + c] += light * 0.5;
    }
    for (let k = 0; k < 6; k++) {
      ctx.fillStyle = `rgba(${ink},${ALPHAS[k] * alpha})`;
      ctx.beginPath();
      const sz = SIZES[k] * (CELL / 4);
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const v = grid[r * cols + c];
        if (v >= STEPS[k] && (k === 5 || v < STEPS[k + 1])) ctx.rect(c * CELL + (CELL - sz) / 2, r * CELL + (CELL - sz) / 2, sz, sz);
      }
      ctx.fill();
    }
    // Snow, falling slowly at three depths' pace.
    ctx.fillStyle = `rgba(${ink},${0.3 * alpha})`;
    for (const [sx, sy, d] of snow) {
      const y = ((sy + s * 0.02 * d) % 1) * h, x = ((sx + s * 0.006 * d) % 1) * w;
      ctx.fillRect(Math.round(x / CELL) * CELL, Math.round(y / CELL) * CELL, 2 * d + 1, 2 * d + 1);
    }
  };
})();
