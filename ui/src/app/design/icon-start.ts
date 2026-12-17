import type { IconLocation } from "../../../../contracts/src/icon-sets.ts";

type Start = IconLocation & { model: string; text: string; title: string };
let waiting: Start | undefined;

// Only Send on Design Home creates a request. A restored tab or a second mount cannot send it again.
export function startIcons(start: Start) {
  waiting = start;
}
export function iconStart(loc: IconLocation) {
  return waiting?.cwd === loc.cwd && waiting.file === loc.file ? waiting : undefined;
}
export function takeIconStart(loc: IconLocation) {
  const request = iconStart(loc);
  if (request) waiting = undefined;
  return request;
}
