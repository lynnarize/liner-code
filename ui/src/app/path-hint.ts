/*
  The grey hint after a project's name in Home's project picker (Projects.tsx ProjectQuickPick): the folder its folder
  sits in, since the folder's own name is the project's name already ("Sample project  …mple project" said it twice).
  Nothing when that would still repeat the name, or when there is no folder above it. No React and no aliases, so plain
  Node tests it (engine/test/polish-pages.test.ts).
*/

/** The parent folder of `path` (already shortened with ~), or undefined when it says nothing the name doesn't. */
export function parentHint(name: string, path: string): string | undefined {
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]/);
  if (parts.length < 2) return undefined;
  const parent = parts.slice(0, -1).join(path.includes("\\") && !path.includes("/") ? "\\" : "/");
  const last = parts[parts.length - 2];
  if (!parent || !last || last.toLowerCase() === name.trim().toLowerCase()) return undefined;
  return parent;
}

/** Which of a list share their name with another in it, by id: only those need their folder said beside the name. */
export function sharedNames(list: readonly { id: string; name: string }[]): Set<string> {
  const by = new Map<string, string[]>();
  for (const x of list) by.set(x.name, [...(by.get(x.name) ?? []), x.id]);
  return new Set([...by.values()].filter((ids) => ids.length > 1).flat());
}
