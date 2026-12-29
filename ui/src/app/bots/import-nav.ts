/*
  Import bots opens from more than one place (the menu of the Bots icon, Search, a copy's own words): one event App.tsx hears,
  which draws the pop-up once over everything. The same import in the whole window (BringBots.tsx) opens from Settings › Bots and the
  pop-up, and by itself once (bring-rules.ts).
*/
export const IMPORT_EVENT = "lc:import-bots";
export const openImportBots = () => window.dispatchEvent(new CustomEvent(IMPORT_EVENT));
/** The pop-up on its ways in (Grok Bot, a file, another computer), whatever was found here. */
export const openImportWays = () => window.dispatchEvent(new CustomEvent(IMPORT_EVENT, { detail: { ways: true } }));
export const BRING_EVENT = "lc:bring-bots";
export const openBringBots = () => window.dispatchEvent(new CustomEvent(BRING_EVENT));
