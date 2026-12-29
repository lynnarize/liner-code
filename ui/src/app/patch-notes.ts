/*
  What the patch notes' one main button does for the version they are of, and what they say where there are none, apart from React so plain
  Node can test it (engine/test/patch-notes.test.ts). The dialog is PatchNotes.tsx.
*/
import type { AppUpdate, NotesView } from "../../../contracts/src/index.ts";
import { newerVersion } from "../../../contracts/src/index.ts";

/** The next thing to do about a version: `say` on the button, `why` in a line under it where the button alone would puzzle. */
export type NextStep = { act: "download" | "wait" | "restart" | "page" | "close"; say: string; why?: string };

const done: NextStep = { act: "close", say: "Got it" };
/** `native`: the shell is there to put an update in; in a browser this page can't restart the app. */
export function nextStep(a: AppUpdate, version: string, native: boolean): NextStep {
  // It is in, or it is an older one, or one passed over on the way to the latest: there is nothing to do about it.
  if (version !== a.latest || !newerVersion(version, a.current)) return done;
  if (a.state === "ready") return native ? { act: "restart", say: "Restart to update" } : { ...done, why: "Restart Liner Code to start using it." };
  if (a.state === "downloading") return { act: "wait", say: `Downloading, ${Math.round((a.progress ?? 0) * 100)}%` };
  const page = (why?: string): NextStep => ({ act: "page", say: "Release page", why });
  if (a.state === "failed" && a.stuck) return page(a.error);
  if (a.can === "source") return page("This copy runs from source: pull and build it to update.");
  if (a.can === "manual") return page("This copy doesn't update itself yet: download the new one from its release page.");
  if (a.can === "translocated") return page("Move Liner Code to Applications first, so it can update itself.");
  if (a.can === "readonly") return page("Liner Code can't write to the folder it's in, so get this one from its release page.");
  if (a.state === "failed") return { act: "download", say: "Try again", why: a.error };
  // Out, but with nothing for this computer to download yet.
  if (a.error) return page(a.error);
  return { act: "download", say: `Update to ${version}` };
}

/** The version the notes open on: the one asked for, else the one that is out, else the one here. */
export const notesOn = (a: AppUpdate, asked?: string) => asked ?? (newerVersion(a.latest, a.current) ? a.latest! : a.current);

/** Why the notes asked for aren't here, in a line. `older`: it was the release before the one shown. */
export function missingWords(why: NonNullable<NotesView["missing"]>, older: boolean): string {
  if (why === "offline") return older ? "Couldn't reach GitHub for the earlier notes. Try again once you're online." : "Couldn't reach GitHub, so what's new isn't here yet.";
  if (why === "off") return older ? "Updates are off, so earlier notes aren't asked for. All releases has them." : "Updates are off, so what's new wasn't asked for. All releases has it.";
  return older ? "There are no notes before this one." : "This version has no notes of its own.";
}

/** The page of one release, and of all of them. None for a copy with no place its releases come from. */
export const releasePage = (repo: string | undefined, version: string) => (repo ? `https://github.com/${repo}/releases/tag/v${version}` : undefined);
export const allReleases = (repo: string | undefined) => (repo ? `https://github.com/${repo}/releases` : undefined);
