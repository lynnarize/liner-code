/*
  Where bots live opens from more than one place (the Bots +, a bot page's home line, its Add a server): one event App.tsx
  hears, which draws the pop-up once over everything. `add` opens it on Add a server, or, "instabox", opens the pop-up that makes one there.
*/
export const PLACES_EVENT = "lc:bot-places";
export const openBotPlaces = (o: { add?: boolean | "instabox" } = {}) => window.dispatchEvent(new CustomEvent(PLACES_EVENT, { detail: o }));
