type Page = { hidden: boolean; addEventListener(type: "visibilitychange", f: () => void): void; removeEventListener(type: "visibilitychange", f: () => void): void };
/**
  Pictures drawn only while the window can be seen: a busy page sends many a second, and behind another app each was unpacked and
  drawn for nobody. The newest that came meanwhile is drawn as the window is back, since a page that has gone still sends no more.
  Gives what takes the pictures, and the way to stop.
*/
export function whileSeen(draw: (jpeg: Blob) => void, page: Page): [show: (jpeg: Blob) => void, off: () => void] {
  let waits: Blob | undefined;
  const back = () => {
    if (page.hidden || !waits) return;
    draw(waits);
    waits = undefined;
  };
  page.addEventListener("visibilitychange", back);
  return [(jpeg) => (page.hidden ? void (waits = jpeg) : ((waits = undefined), draw(jpeg))), () => page.removeEventListener("visibilitychange", back)];
}
