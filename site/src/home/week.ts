/* The bots' week: a timetable that plays once when it comes into view. Each bot sleeps in its row until its job comes up, works while
   the red line crosses the job, and sleeps again. Pointing along the week moves the line there. Everything is worked out from one
   number, the day the line stands at, so the line can go either way. */
import { playFace } from '../../../ui/src/app/bots/face-play.ts';
import { paintFaces, onSurface } from '../../../ui/src/app/bots/face-paint.ts';
import { faceColours } from '../../../ui/src/app/bots/faces.ts';
import { calm, isDark } from './calm.ts';

type State = 'awake' | 'working' | 'asleep';
type Job = { el: HTMLElement; at: number; len: number; said: string };
type Row = { el: HTMLElement; shape: string; tint: string; face: HTMLElement; c: HTMLCanvasElement; play: ReturnType<typeof playFace>; jobs: Job[]; state: State; dirty: boolean; px: number; blink: number };

const DAYS = 7;
const A_DAY = 1.9;
const REST = 'Twelve jobs done, while you did yours.';

export function openWeek(root: HTMLElement) {
  const sec = () => performance.now() / 1000;
  const track = root.querySelector<HTMLElement>('.wk-hit')!, line = root.querySelector<HTMLElement>('.wk-line')!, says = root.querySelector<HTMLElement>('.wk-says');
  const heads = [...root.querySelectorAll<HTMLElement>('.wk-days i')];
  const rows: Row[] = [...root.querySelectorAll<HTMLElement>('.wk-row')].map((el) => {
    const face = el.querySelector<HTMLElement>('[data-shape]')!, c = document.createElement('canvas');
    c.style.cssText = 'position:absolute;left:-21%;top:-21%;width:142%;height:142%';
    face.append(c);
    const jobs = [...el.querySelectorAll<HTMLElement>('[data-at]')].map((j) => ({ el: j, at: +j.dataset.at!, len: +j.dataset.len!, said: j.dataset.said! }));
    return { el, shape: face.dataset.shape!, tint: face.dataset.tint!, face, c, play: playFace({ shape: face.dataset.shape, state: 'awake' }, sec()), jobs, state: 'awake', dirty: true, px: 0, blink: sec() + 1 + Math.random() * 4 };
  });
  let seen = false, begun = false, day = DAYS, was = sec(), aim: number | undefined, dark: boolean | undefined, word = '', mouse: { x: number; y: number } | undefined;
  const again = () => { for (const r of rows) r.dirty = true; };
  onSurface(again);

  /* It plays from Monday each time it comes into view, and stands finished for whoever asked for less motion. */
  const eye = new IntersectionObserver((e) => {
    const now = e[e.length - 1];
    seen = now.isIntersecting;
    if (!seen) begun = false;
    else if (!begun && now.intersectionRatio > 0.45) { begun = true; day = calm() ? DAYS : 0; }
  }, { threshold: [0, 0.46] });
  eye.observe(root);

  const at = (e: PointerEvent) => { const b = track.getBoundingClientRect(); return Math.max(0, Math.min(DAYS, ((e.clientX - b.left) / b.width) * DAYS)); };
  const move = (e: PointerEvent) => { mouse = e.pointerType === 'touch' ? undefined : { x: e.clientX, y: e.clientY }; if (e.pointerType !== 'touch' || e.buttons) aim = at(e); };
  const leave = () => { aim = undefined; mouse = undefined; };
  track.addEventListener('pointermove', move);
  track.addEventListener('pointerdown', move);
  track.addEventListener('pointerleave', leave);
  track.addEventListener('pointercancel', leave);

  const stateOf = (r: Row): State => {
    if (day >= DAYS) return 'awake';
    for (const j of r.jobs) {
      if (day >= j.at && day < j.at + j.len) return 'working';
      if (day >= j.at + j.len && day < j.at + j.len + 0.28) return 'awake';
    }
    return 'asleep';
  };
  const place = () => {
    line.style.transform = `translateX(${(day / DAYS) * 100}%)`;
    line.style.opacity = day >= DAYS ? '0' : '1';
    heads.forEach((h, i) => h.classList.toggle('on', day < DAYS && Math.floor(day) === i));
    let last: Job | undefined;
    for (const r of rows) for (const j of r.jobs) {
      const p = Math.max(0, Math.min(1, (day - j.at) / j.len));
      j.el.style.clipPath = p >= 1 ? 'none' : `inset(0 ${((1 - p) * 100).toFixed(2)}% 0 0 round 10px)`;
      if (p > 0.35 && (!last || j.at > last.at)) last = j;
    }
    const next = day >= DAYS ? REST : (last?.said ?? "Monday. Everyone's asleep.");
    if (says && next !== word) { word = next; says.textContent = next; }
  };
  const step = () => {
    requestAnimationFrame(step);
    const now = sec(), by = Math.min(0.1, now - was);
    was = now;
    // Out of view it stands still, each face drawn once.
    if (!seen && rows.every((r) => !r.dirty)) return;
    const d = isDark();
    if (d !== dark) { dark = d; again(); }
    if (calm() && aim === undefined) day = DAYS;
    else if (aim !== undefined) day += (aim - day) * Math.min(1, by * 9);
    else if (begun && seen) day = Math.min(DAYS, day + by / A_DAY);
    place();
    for (const r of rows) {
      const s = stateOf(r);
      if (s !== r.state) { r.state = s; r.play.be({ shape: r.shape, state: s }, now); if (s === 'awake' && day < DAYS && !calm()) r.play.hop(now); r.dirty = true; }
      if (s === 'awake' && !calm()) {
        if (mouse) { const b = r.face.getBoundingClientRect(); r.play.look({ x: Math.max(-1, Math.min(1, (mouse.x - b.left) / 500)), y: Math.max(-1, Math.min(1, (mouse.y - b.top) / 260)) }); }
        if (now > r.blink) { r.play.blink(now); r.blink = now + 2.6 + Math.random() * 4; }
      }
      const w = r.face.offsetWidth * 1.42, px = Math.round(w * Math.min(2, devicePixelRatio || 1));
      if (px < 8) continue;
      if (px !== r.px) { r.px = r.c.width = r.c.height = px; r.dirty = true; }
      const going = r.play.moving(now);
      if (!r.dirty && !going) continue;
      const pic = paintFaces([{ frame: r.play.frame(now, w), colours: faceColours(r.tint, 'matrix', Boolean(dark)), style: 'matrix', px, size: w, clock: now }]);
      r.c.getContext('bitmaprenderer')!.transferFromImageBitmap(pic);
      r.dirty = going;
    }
  };
  place();
  requestAnimationFrame(step);
}
