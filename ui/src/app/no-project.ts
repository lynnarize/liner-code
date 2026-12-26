/*
  What the folder for work with no project is called on screen. The engine keeps its name in English (contracts, NO_PROJECT) and hands
  it on where it names a project itself: on a card that asks, in what a piece of work waits for. The projects of the store come through
  here (engine.ts, named), and so does a name that comes any other way. Apart from React and with no alias imports, so plain Node can
  test what uses it.
*/
import { NO_PROJECT } from "../../../contracts/src/index.ts";

export const NO_PROJECT_SAID = "No project";
/** A project's name as it is shown. */
export const projectSaid = <N extends string | undefined>(name: N) => (name === NO_PROJECT ? NO_PROJECT_SAID : name);
