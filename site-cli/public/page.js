// The system's own install line first, and the copy button.
const code = document.getElementById('install-line');
const buttons = [...document.querySelectorAll('.os button')];
const lines = {
  unix: 'curl -fsSL https://cli.linercode.dev/install.sh | sh',
  win: 'irm https://cli.linercode.dev/install.ps1 | iex',
};
const notes = { unix: 'macOS 15 or newer on Apple Silicon, or x86-64 Linux.', win: 'Windows 10 or 11, x86-64, in PowerShell. Experimental.' };

function show(os) {
  code.textContent = lines[os];
  code.dataset.os = os;
  document.getElementById('install-note').textContent = notes[os];
  for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.os === os));
}
for (const b of buttons) b.addEventListener('click', () => show(b.dataset.os));
show(/Windows/i.test(navigator.userAgent) ? 'win' : 'unix');

// `command` events don't bubble, so they are caught on the way down. Browsers from before them get a click instead.
let timer, last = '';
async function copy(button, target) {
  let said = 'Copied';
  try { await navigator.clipboard.writeText(target.textContent.trim()); } catch { said = 'Copy failed'; }
  const tip = button.nextElementSibling;
  clearTimeout(timer);
  tip.textContent = '';
  // VoiceOver skips a message that is the same as the one before it.
  last = said === last ? said + '\u00a0' : said;
  requestAnimationFrame(() => { tip.textContent = last; });
  timer = setTimeout(() => { tip.textContent = ''; }, 2000);
}
if ('CommandEvent' in window) document.addEventListener('command', (e) => { if (e.command === '--copy') copy(e.source, e.target); }, true);
else document.addEventListener('click', (e) => {
  const b = e.target.closest('button[command="--copy"]');
  if (b) copy(b, document.getElementById(b.getAttribute('commandfor')));
});

// One square is one megabyte, the same size in every row. They fill once, when they come into view.
const still = matchMedia('(prefers-reduced-motion: reduce)');
const fields = [...document.querySelectorAll('canvas[data-mb]')];
function draw(canvas, part) {
  const mb = Number(canvas.dataset.mb), us = canvas.dataset.us === '';
  const width = canvas.parentElement.clientWidth;
  const size = width < 560 ? 4 : 7, gap = width < 560 ? 1 : 2, step = size + gap;
  const columns = Math.floor((width + gap) / step), rows = Math.ceil(mb / columns);
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const w = columns * step - gap, h = rows * step - gap;
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr; canvas.height = h * dpr;
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  }
  const c = canvas.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  c.fillStyle = us ? '#ff4d4a' : '#5d595c';
  for (let i = 0, n = Math.round(mb * part); i < n; i++) c.fillRect((i % columns) * step, Math.floor(i / columns) * step, size, size);
}
function play(canvas) {
  const time = Math.min(1800, 300 + Number(canvas.dataset.mb) / 3), start = performance.now();
  requestAnimationFrame(function tick(now) {
    const part = Math.min(1, Math.max(0, (now - start) / time));
    draw(canvas, part);
    if (part < 1) requestAnimationFrame(tick);
    else canvas.dataset.done = '';
  });
}
const seen = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { seen.unobserve(e.target); play(e.target); }
}, { rootMargin: '0px 0px -10% 0px' });
for (const canvas of fields) {
  if (still.matches) { draw(canvas, 1); canvas.dataset.done = ''; }
  else { draw(canvas, 0); seen.observe(canvas); }
}
let wide = innerWidth;
addEventListener('resize', () => {
  if (innerWidth === wide) return; // a phone's address bar, which changes only the height
  wide = innerWidth;
  for (const canvas of fields) draw(canvas, 'done' in canvas.dataset ? 1 : 0);
});
