/*
  The grey line under a tool that is ready in the first-time setup's Agents step (Setup.tsx): whose account it uses, and its version. It is for
  a person who has just met the app, so nothing here says how the tool is driven; the tool's own full words are the line's tooltip. No React
  and no alias imports, so plain Node can test it (engine/test/setup-tool-line.test.ts).
*/

/** The number in what a tool says of its version, and nothing else: "codex-cli 0.180.0" is 0.180.0, "opencode v2.6.7" is 2.6.7. Empty when there is none. */
export const versionNumber = (said: string | undefined): string => /\d+(?:\.\d+)+/.exec(said ?? "")?.[0] ?? "";

/**
  "Your Codex sign-in · 0.180.0". `key`: the maker whose API key it runs on instead of a sign-in. `signedIn` is what the tool said when it was
  asked: one that never says (an account can be a key kept in the tool itself) is called your setup, not a sign-in.
*/
export function readyLine(o: { name: string; version?: string; signedIn?: boolean; key?: string }): string {
  const whose = o.key ? `Your ${o.key} key` : o.signedIn ? `Your ${o.name} sign-in` : `Your ${o.name} setup`;
  return [whose, versionNumber(o.version)].filter(Boolean).join(" · ");
}
