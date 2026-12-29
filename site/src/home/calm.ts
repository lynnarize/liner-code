// Whether the page should keep still: the visitor's system asks for less motion, they paused it in the footer, or the
// address says ?static=1. Asked each time, since all but the last can change while the page is open.
const system = matchMedia('(prefers-reduced-motion: reduce)');
const page = document.documentElement;

export const calm = () => system.matches || page.dataset.motion === 'paused' || page.dataset.static === '1';

export function onCalm(changed: () => void) {
  system.addEventListener('change', changed);
  window.addEventListener('liner-motion', changed);
}

export const isDark = () => page.classList.contains('dark');
export const onLook = (changed: () => void) => window.addEventListener('liner-theme', changed);
