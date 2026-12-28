/*
  The page is as tall as what the phone really shows of it. Safari lays its keyboard over the page and slides the page up under it, so a
  box at the foot would be behind the keys, or the head out of sight: the page is set to the part that is seen, and follows it. While the
  person has zoomed in by hand it is left as it is, or it would shrink under their fingers.
*/
export function fitToScreen() {
  const seen = window.visualViewport;
  const root = document.documentElement;
  if (!seen) return;
  const fit = () => {
    if (seen.scale > 1.01) return;
    root.style.setProperty("--ph-h", `${Math.round(seen.height)}px`);
    root.style.setProperty("--ph-y", `${Math.max(0, Math.round(seen.offsetTop))}px`);
    // The keys are up: the room kept for the line at the phone's foot is behind them.
    root.toggleAttribute("data-keys", window.innerHeight - seen.height > 120);
    // A field in a card is brought back in sight, as the chat round it just became half as high.
    const field = document.activeElement;
    if (field?.matches(".ph-feed textarea")) requestAnimationFrame(() => field.scrollIntoView({ block: "nearest" }));
  };
  seen.addEventListener("resize", fit);
  seen.addEventListener("scroll", fit);
  fit();
}
