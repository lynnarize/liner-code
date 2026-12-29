// Everything on the home page that moves or answers a press. The page reads whole without it.
import { bootDownloads } from '../lib/download-buttons.ts';
import { calm, onCalm } from './calm.ts';
import { openCrew } from './crew.ts';
import { openField } from './field.ts';
import { Reel } from './reel.ts';
import { openWeek } from './week.ts';

const one = <T extends Element>(selector: string) => document.querySelector<T>(selector)!;

bootDownloads();
openField(one('#field'));
openWeek(one('.week'));
openCrew(one('.solo'));

// The app at work: three films, one after another, until someone picks one or pauses it.
const TOUR = ['bots', 'code', 'design'];
const tabs = [...document.querySelectorAll<HTMLButtonElement>('[data-film]')];
const says = one<HTMLElement>('#film-says'), stage = one<HTMLElement>('#film'), pause = one<HTMLButtonElement>('#film-pause');
const after = (id: string) => TOUR[(TOUR.indexOf(id) + 1) % TOUR.length];
const film = new Reel(stage, (id) => show(after(id)));

function word() {
  const going = film.playing && !film.still;
  pause.setAttribute('aria-label', going ? 'Pause' : 'Play');
  pause.querySelector('path')!.setAttribute('d', going ? 'M5 3v10M11 3v10' : 'M4 2.5v11L13 8Z');
}
function show(id: string, still = film.still) {
  if (!still) film.playing = true;
  film.play(id, still);
  if (!still) film.ready(after(id));
  for (const tab of tabs) {
    const on = tab.dataset.film === id;
    tab.setAttribute('aria-pressed', String(on));
    if (on) { says.textContent = tab.dataset.says!; stage.setAttribute('aria-label', `Liner Code at work. ${tab.dataset.says}`); }
  }
  word();
}
for (const tab of tabs) tab.addEventListener('click', () => show(tab.dataset.film!));
pause.addEventListener('click', () => {
  if (film.still) return show(film.id, false);
  film.hold(film.playing);
  word();
});
show('bots', calm());

// The quick chat plays once each time it comes into view, then rests on its end.
const chat = new Reel(one('#chat'), () => {}, 0.5);
chat.play('chat');

onCalm(() => {
  const still = calm();
  film.hold(still);
  if (!still && film.still) show(film.id, false);
  word();
  chat.still = still;
  chat.hold(still);
  if (!still) chat.play('chat', false);
});

// The roles: pointing out one shows what it is told, what it knows and when it wakes.
const roles = [...document.querySelectorAll<HTMLButtonElement>('[data-role]')];
for (const button of roles) button.addEventListener('click', () => {
  const role = JSON.parse(button.dataset.role!) as Record<string, string>;
  for (const b of roles) b.setAttribute('aria-pressed', String(b === button));
  one<HTMLImageElement>('#role-face').src = button.querySelector('img')!.src;
  for (const [part, text] of Object.entries(role)) one(`#role-${part}`).textContent = text;
});
