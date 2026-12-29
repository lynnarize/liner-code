// Films of the real app, one for each scene, look and size. A still of the scene stands in until its film can play.
import { calm, isDark, onLook } from './calm.ts';

const byName = (found: Record<string, unknown>) => new Map(Object.entries(found).map(([path, url]) => [/([^/]+)\.\w+$/.exec(path)![1], url as string]));
const films = byName(import.meta.glob('../assets/home/films/v-*.mp4', { eager: true, query: '?url', import: 'default' }));
const stills = byName(import.meta.glob('../assets/home/films/p-*.webp', { eager: true, query: '?url', import: 'default' }));

// The website's host sends a file only whole, and Safari plays a film only from a host that can send a part of it. So a film is
// fetched first and played from memory, which also lets it start again or change its look at any moment.
const got = new Map<string, Promise<string>>();
function fetched(url: string): Promise<string> {
  let film = got.get(url);
  if (!film) {
    film = fetch(url).then(async (r) => {
      if (!r.ok) throw new Error(`${r.status} for ${url}`);
      return URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: 'video/mp4' }));
    });
    // A failed one is asked for again the next time it is wanted.
    film.catch(() => got.delete(url));
    got.set(url, film);
  }
  return film;
}

export class Reel {
  id = '';
  playing = true;
  /** Shows the scene's still instead of its film. */
  still = false;
  private el: HTMLElement;
  private img: HTMLImageElement;
  private done: (id: string) => void;
  private film: HTMLVideoElement | undefined;
  private on = '';
  /** Close enough to the window to be worth fetching, and far enough in it to play. */
  private near = false;
  private seen = false;

  /** `share`: how much of it must be in view before it plays. `done` is called when a film reaches its end. */
  constructor(el: HTMLElement, done: (id: string) => void, share = 0) {
    this.el = el;
    this.done = done;
    this.img = el.querySelector('img')!;
    new ResizeObserver(() => this.id && this.load(true)).observe(el);
    new IntersectionObserver((all) => {
      if (this.near || !all[all.length - 1].isIntersecting) return;
      this.near = true;
      if (this.id) this.load(true);
    }, { rootMargin: '600px' }).observe(el);
    new IntersectionObserver((all) => {
      const last = all[all.length - 1];
      this.seen = last.isIntersecting && last.intersectionRatio >= share;
      this.go();
    }, { threshold: [0, share] }).observe(el);
    onLook(() => this.id && this.load(true));
  }

  private key(id = this.id) {
    return `${id}-${isDark() ? 'dark' : 'light'}-${this.el.clientWidth <= 600 ? 'p' : 'd'}`;
  }

  play(id: string, still = calm()) {
    this.id = id;
    this.still = still;
    this.load(false);
  }

  /** Fetches a scene's film ahead of its turn. */
  ready(id: string) {
    const url = films.get(`v-${this.key(id)}`);
    if (url) fetched(url).catch(() => {});
  }

  hold(on: boolean) {
    this.playing = !on;
    this.go();
  }

  /** `keep`: the look or the size changed, so the new film goes on from the same moment. */
  private load(keep: boolean) {
    const key = this.key();
    const old = this.film;
    if (key === this.on) {
      if (!keep && old) {
        old.currentTime = this.still ? (old.duration || 0) * 0.985 : 0;
        this.go();
      }
      return;
    }
    const at = keep && old?.duration ? old.currentTime / old.duration : 0;
    this.img.src = stills.get(`p-${key}`)!;
    old?.pause();
    if (!this.near || this.still) {
      // The still shows the scene near its end already, so nothing is fetched for it.
      this.on = '';
      this.film = undefined;
      this.clear();
      return;
    }
    this.on = key;
    const film = (this.film = document.createElement('video'));
    film.muted = true;
    film.playsInline = true;
    film.preload = 'auto';
    film.tabIndex = -1;
    film.onloadedmetadata = () => { if (at) film.currentTime = at * film.duration; };
    film.onloadeddata = () => {
      if (this.film !== film) return;
      film.classList.add('in');
      this.go();
      setTimeout(() => this.clear(), 400);
    };
    film.onended = () => { if (this.film === film) this.done(this.id); };
    this.el.append(film);
    fetched(films.get(`v-${key}`)!).then(
      (url) => { if (this.film === film) film.src = url; },
      () => { if (this.film === film) { this.on = ''; this.film = undefined; this.clear(); } },
    );
  }

  /** Takes away every film but the one that is on. */
  private clear() {
    for (const film of this.el.querySelectorAll('video')) if (film !== this.film) film.remove();
  }

  private go() {
    if (!this.film) return;
    if (this.playing && this.seen && !this.still) this.film.play().catch(() => {});
    else this.film.pause();
  }
}
