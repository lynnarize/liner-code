/*
  The repositories on this computer and on GitHub, for the folder menu and the full chooser alike. Looking through the disk and asking
  GitHub take a moment, so the answers are kept while the app is open: what was found stands while it is asked again.
*/
import { useSyncExternalStore } from "react";
import type { FoundRepo, GitHubRepo } from "@contracts";
import { rpc } from "./engine";

export type GitHub = { gh: "ready" | "missing" | "signed-out"; detail?: string; login?: string; repos: GitHubRepo[] };
/** `detail`: why it couldn't be read, since an empty list alone would read as no repositories. */
export type Mac = { repos: FoundRepo[]; detail?: string };
type Finds = { mac: Mac | null; github: GitHub | null };

let finds: Finds = { mac: null, github: null };
const heard = new Set<() => void>();
const put = (p: Partial<Finds>) => {
  finds = { ...finds, ...p };
  for (const f of heard) f();
};
const listen = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};
const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** How long an answer stands before a menu that opens asks again. */
const STANDS = 60_000;
const at = { mac: 0, github: 0 };
const out = { mac: false, github: false };
function ask<K extends keyof Finds>(what: K, again: boolean, read: () => Promise<NonNullable<Finds[K]>>, failed: (detail: string) => NonNullable<Finds[K]>) {
  if (out[what] || (!again && Date.now() - at[what] < STANDS)) return;
  out[what] = true;
  void read()
    .catch((e) => failed(said(e)))
    .then((r) => {
      out[what] = false;
      at[what] = Date.now();
      put({ [what]: r } as Partial<Finds>);
    });
}
/** Looks through the code folders of this computer. `again`: now, whatever is known. */
export const lookMac = (again = false) => ask("mac", again, () => rpc("projects.scan", {}).then((repos) => ({ repos })), (detail) => ({ repos: finds.mac?.repos ?? [], detail }));
/** Asks GitHub, through its CLI. */
export const lookGitHub = (again = false) => ask("github", again, () => rpc("github.repos", {}), (detail) => ({ gh: "ready", repos: finds.github?.repos ?? [], detail }));
/** Look again, pressed: what was found goes, so the list says it is looking. */
export const lookAfresh = (what: keyof Finds) => (put({ [what]: null }), what === "mac" ? lookMac(true) : lookGitHub(true));

export const useFinds = (): Finds => useSyncExternalStore(listen, () => finds);
