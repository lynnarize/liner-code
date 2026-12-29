// The dots behind the headline: two rows of waves that drift at the sides and leave the words alone.
import { calm, isDark, onCalm, onLook } from './calm.ts';

const FRAME_MS = 40;

export function openField(canvas: HTMLCanvasElement) {
  let raf = 0, last = 0, seen = true;
  const draw = (ms: number) => {
    const w = canvas.clientWidth, h = canvas.clientHeight, k = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k)) { canvas.width = Math.round(w * k); canvas.height = Math.round(h * k); }
    const g = canvas.getContext('2d');
    if (!g) return;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, w, h);
    const t = ms / 5200, dark = isDark();
    for (let r = 0; r < 24; r++) for (let x = 0; x < w; x += 13) {
      const u = x / Math.max(w, 700), side = Math.abs(u - 0.5) * 2;
      const y = 330 + Math.sin(u * 5.2 + t + r * 0.09) * 88 + Math.cos(u * 9 - t * 0.7) * 26 + (r - 12) * (9 + 7 * Math.sin(u * 3 + t * 0.5));
      const a = Math.min(1, Math.max(0, side - 0.42) * 2.4) * (1 - Math.abs(r - 12) / 13) * (dark ? 0.85 : 0.62) * Math.min(1, Math.max(0, (540 - y) / 130));
      if (a < 0.03) continue;
      g.fillStyle = `rgba(${dark ? '91,147,255' : '0,85,255'},${a.toFixed(2)})`;
      g.fillRect(x + (r % 2) * 6, y, 1.7, 1.7);
    }
  };
  const step = (ms: number) => {
    raf = 0;
    if (calm() || !seen) return;
    raf = requestAnimationFrame(step);
    if (ms - last < FRAME_MS) return;
    last = ms;
    draw(ms);
  };
  // One picture at once, then it moves while it is in view and nobody asked it to keep still.
  const start = () => { draw(last); if (!raf) raf = requestAnimationFrame(step); };
  new IntersectionObserver((all) => { seen = all[all.length - 1].isIntersecting; if (seen) start(); }).observe(canvas);
  new ResizeObserver(() => draw(last)).observe(canvas);
  onCalm(start);
  onLook(() => draw(last));
}
