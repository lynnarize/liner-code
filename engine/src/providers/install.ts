/*
  What a tool's Install button runs. npm comes with Node, which a new computer hasn't got, so there a tool is installed by its
  maker's own script, which needs neither Node nor a password. A script puts its tool in a folder of its own under the home
  folder, which is on the engine's PATH from the start (desktop/src/engine.ts), so Look again finds it.
*/
import { which } from "../exec.ts";

export type Install = {
  /** Its package on npm. */
  npm: string;
  /** Its maker's own script, for a Mac and Linux. */
  script: string;
  /** The folder that script puts it in, under the home folder. */
  dir: string;
  /** What signs it in right after, by the name it is then found by. */
  then?: string;
  /** Where npm is there, npm installs it all the same: the way Liner Code can update it by later (updates.ts). */
  npmFirst?: boolean;
};

/** The command, or none where there is no way without Node: Windows, whose scripts these aren't. */
export function installOf(o: Install, env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): string | undefined {
  const windows = platform === "win32";
  if (which("npm", env) && (windows || o.npmFirst)) return `npm install -g ${o.npm}${o.then ? ` && ${o.then}` : ""}`;
  if (windows) return undefined;
  // The Terminal it runs in has the PATH from before the install, so the sign-in after it is told where the tool went.
  return `${o.script}${o.then ? ` && PATH="$PATH:$HOME/${o.dir}" ${o.then}` : ""}`;
}

/** Why a tool isn't there, for a row with no Install to press: what it needs first. */
export const notInstalled = (label: string, install: string | undefined) => (install ? `${label} isn't installed.` : `${label} isn't installed. It needs Node.js first, from nodejs.org.`);
