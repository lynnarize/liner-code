/*
  Where Claude Code and Codex keep their sign-ins on a computer with no keychain, for an engine there that offers them only once the person
  signed in (server-mode.ts, headless/daemon.ts). Whether one is signed in is told by its file being there: it is never opened, and no tool is started to ask.
*/
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type SignInTool = "claude" | "codex";

/** Each tool's sign-in file, by the environment it runs in. */
export function signInFiles(env: NodeJS.ProcessEnv): Record<SignInTool, string> {
  const home = env.HOME || homedir();
  return { claude: join(env.CLAUDE_CONFIG_DIR || join(home, ".claude"), ".credentials.json"), codex: join(env.CODEX_HOME || join(home, ".codex"), "auth.json") };
}

/** Whether a tool is signed in. Off Linux it may be in the keychain instead, so there a missing file says nothing (undefined). */
export const signedInBy = (file: string): boolean | undefined => (existsSync(file) ? true : process.platform === "linux" ? false : undefined);
