/*
  Import bots opens from more than one place (the menu of the Bots icon, Search, a copy's own words): one event App.tsx hears,
  which draws the pop-up once over everything.
*/
export const IMPORT_EVENT = "lc:import-bots";
export const openImportBots = () => window.dispatchEvent(new CustomEvent(IMPORT_EVENT));
