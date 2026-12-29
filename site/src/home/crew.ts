/* The bots of the page, alive: the app's own faces (bloub), drawn on canvases. Their eyes follow the pointer, the one under it hops, and left alone they blink, glance and hop. */
import { playFace } from '../../../ui/src/app/bots/face-play.ts';
import { paintFaces, onSurface } from '../../../ui/src/app/bots/face-paint.ts';
import { faceColours } from '../../../ui/src/app/bots/faces.ts';
import { calm, isDark } from './calm.ts';

type One = { el: HTMLElement; c: HTMLCanvasElement; play: ReturnType<typeof playFace>; tint: string; tilt: number; near: boolean; dirty: boolean; blink: number; busy: number; px: number };
const pick = (a: number, b: number) => a + Math.random() * (b - a);

export function openCrew(root: HTMLElement) {
  const sec = () => performance.now() / 1000;
  const all: One[] = [...root.querySelectorAll<HTMLElement>('[data-shape]')].map((el) => {
    const c = document.createElement('canvas');
    c.style.cssText = 'position:absolute;left:-21%;top:-21%;width:142%;height:142%';
    el.append(c);
    return { el, c, play: playFace({ shape: el.dataset.shape, state: 'awake' }, sec()), tint: el.dataset.tint!, tilt: +(el.dataset.tilt ?? 0), near: false, dirty: true, blink: sec() + pick(1, 5), busy: 0, px: 0 };
  });
  let seen = true, dark: boolean | undefined, mouse: { x: number; y: number; at: number } | undefined, turn = sec() + 0.8, was = 0;
  const lean = (o: One, by: number) => { o.el.style.transform = `rotate(${o.tilt + by}deg)`; };
  for (const o of all) lean(o, 0);
  const eye = new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; }, { rootMargin: '80px' });
  eye.observe(root);
  const again = () => { for (const o of all) o.dirty = true; };
  onSurface(again);
  const move = (e: PointerEvent) => { if (e.pointerType !== 'touch') mouse = { x: e.clientX, y: e.clientY, at: sec() }; };
  /* A press makes the bot jump, on a touch screen too. */
  const press = (e: PointerEvent) => { const o = all.find((x) => x.el.contains(e.target as Node)); if (!o || calm()) return; o.play.hop(sec()); o.busy = sec() + 1.4; };
  document.addEventListener('pointermove', move, { passive: true });
  root.addEventListener('pointerdown', press);
  const to = (o: One, x: number, y: number) => { const r = (-o.tilt * Math.PI) / 180; o.play.look({ x: x * Math.cos(r) - y * Math.sin(r), y: x * Math.sin(r) + y * Math.cos(r) }); };
  /* What one does when nobody is pointing at it: a look around, a lean or a hop. */
  const idle = (now: number) => {
    if (now < turn) return;
    turn = now + pick(0.5, 1.3);
    const free = all.filter((o) => now > o.busy);
    const o = free[Math.floor(Math.random() * free.length)];
    if (!o) return;
    const k = Math.random();
    o.busy = now + pick(1.2, 2.2);
    if (k < 0.62) { to(o, pick(-1, 1), pick(-0.8, 0.5)); lean(o, pick(-7, 7)); }
    else if (k < 0.82) lean(o, pick(-9, 9));
    else { o.play.hop(now); lean(o, 0); }
  };
  const step = () => {
    requestAnimationFrame(step);
    if (!seen) return;
    const now = sec(), still = calm();
    const d = isDark();
    if (d !== dark) { dark = d; again(); }
    if (!still) {
      const live = mouse && now - mouse.at < 4 ? mouse : undefined;
      if (live) {
        for (const o of all) {
          const b = o.el.getBoundingClientRect(), x = live.x - (b.left + b.width / 2), y = live.y - (b.top + b.height / 2), far = Math.hypot(x, y), near = far < b.width * 0.62;
          if (near !== o.near) { o.near = near; if (near) { o.play.hop(now); lean(o, 0); } }
          const reach = Math.max(b.width * 2.4, 1); to(o, Math.max(-1, Math.min(1, x / reach)), Math.max(-1, Math.min(1, y / reach)));
        }
      } else {
        for (const o of all) { o.near = false; if (now > o.busy && o.busy) { o.busy = 0; o.play.look(undefined); } }
        idle(now);
      }
      for (const o of all) if (now > o.blink) { o.play.blink(now); o.blink = now + pick(2.6, 6.5); }
    }
    for (const o of all) {
      const w = o.el.offsetWidth * 1.42, px = Math.round(w * Math.min(2, devicePixelRatio || 1));
      if (px < 8) continue;
      if (px !== o.px) { o.px = o.c.width = o.c.height = px; o.dirty = true; }
      if (!o.dirty && !o.play.moving(now)) continue;
      const going = o.play.moving(now);
      const pic = paintFaces([{ frame: o.play.frame(now, w), colours: faceColours(o.tint, 'matrix', Boolean(dark)), style: 'matrix', px, size: w, clock: now }]);
      o.c.getContext('bitmaprenderer')!.transferFromImageBitmap(pic);
      o.dirty = going;
    }
  };
  requestAnimationFrame(step);
}
