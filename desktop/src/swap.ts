/*
  The script that swaps a downloaded Liner Code in (update.ts install), kept apart from Electron so a test can run it. It
  goes to bash as its own text (bash -c), never as a file: a file in the temporary folder is one any agent may write
  there, and a link or a pipe left at its name would have the shell write through it, or run what the agent feeds it.
*/

export const SCRIPT = `#!/bin/bash
# Liner Code's update: waits for the app to quit, then swaps the new copy in.
pid="$1"; new="$2"; dest="$3"; ready="$4"; reopen="$5"; shift 5
# What's left is --env NAME=VALUE pairs: a test copy (LINER_HOME) comes back as itself.
envs=("$@")
again() { [ "$reopen" = 1 ] && open -n "\${envs[@]}" "$dest"; }
# A swap that doesn't go through leaves why beside ready.json, for the app to say when it opens.
fail() { printf '%s\\n' "$1" > "$(dirname "$ready")/swap-failed.txt"; again; exit 1; }
for _ in $(seq 1 600); do kill -0 "$pid" 2>/dev/null || break; sleep 0.1; done
# Still running after a minute: leave everything as it is.
kill -0 "$pid" 2>/dev/null && exit 1
old="$(dirname "$dest")/.Liner Code (replaced $$).app"
if ! err="$(mv "$dest" "$old" 2>&1)"; then fail "$err"; fi
if ! err="$(mv "$new" "$dest" 2>&1)"; then mv "$old" "$dest"; fail "$err"; fi
rm -rf "$old" "$ready"
xattr -dr com.apple.quarantine "$dest" 2>/dev/null
again
exit 0
`;

/** /bin/bash's arguments for the swap: the text, then $0 and the five values ($1 to $5), then the --env pairs. */
export const swapArgs = (pid: number, s: { path: string; bundle: string; ready: string }, reopen: boolean, env: string[]) => ["-c", SCRIPT, "liner-update", String(pid), s.path, s.bundle, s.ready, reopen ? "1" : "0", ...env];
