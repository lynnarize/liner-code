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
