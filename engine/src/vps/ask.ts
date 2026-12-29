/*
  A server's password, handed to ssh once. ssh asks a program for it (SSH_ASKPASS) rather than a terminal: a few lines of sh in a fresh folder
  only this account may enter, which read it from a pipe with a name there. It is in that pipe's memory alone until then: never on a command
  line, in an environment or in a file.

  The program answers one prompt, once, and only one that asks for the account's password. A new password, a yes or no and a code from a phone get nothing,
  and what was asked for is left as an empty file's name, so the run can say it.

  The pipe is opened here for reading and writing at once, without waiting: ssh may never ask, and nothing here may hang on that. Closing it
  empties it. The folder goes with it, however the sign-in ends (vps.ts). Where the engine is killed in between, the program waits on a pipe that
  nobody writes to any more, so it ends itself after a while, and the folder goes as the engine starts next.
*/
import { execFile } from "node:child_process";
import { closeSync, constants, existsSync, mkdtempSync, openSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";

/** The longest password ssh takes from such a program. */
const MOST = 1000;
/** How long the program waits for it at most, in sh, whose own `read` knows no time everywhere. It is there before ssh starts. */
const LAST_SEC = 15;
/** Whether ssh can be handed it: one line, not too long. */
export const okPassword = (p: unknown): p is string => typeof p === "string" && p.length > 0 && !/[\0\r\n]/.test(p) && Buffer.byteLength(p) <= MOST;

/*
  Prompts, as ssh gives them: "user@host's password: " of its own, and what the server asks otherwise, with "(user@host) " in front from ssh 8.5 on.
  `mkdir` is the once: only the first to make it goes on.
*/
const PROGRAM = `#!/bin/sh
# Written by Liner Code for one sign-in. It holds no password.
LC_ALL=C; export LC_ALL
D=$(dirname "$0")
p=$1
case "$p" in "("*"@"*") "*) p=\${p#*) };; esac
case "$p" in
  *"'s old password: "|*"'s new password: "|*[Cc]urrent*|*UNIX*|*[Nn]ew*[Pp]assword*|*[Rr]e*type*|*[Rr]e-enter*) case "$p" in *"'s password: ") ;; *) : > "$D/new"; exit 1;; esac;;
esac
case "$p" in
  *"'s password: "|[Pp]assword:|[Pp]assword:" "|[Pp]assword|"Password for "*) ;;
  *) : > "$D/other"; exit 1;;
esac
mkdir "$D/asked" 2>/dev/null || exit 1
( trap 'kill "$s" 2>/dev/null; exit' TERM; sleep ${LAST_SEC} & s=$!; wait "$s"; kill -9 $$ ) < /dev/null > /dev/null 2>&1 &
k=$!
IFS= read -r w < "$D/pw"; r=$?
kill "$k" 2>/dev/null
[ "$r" = 0 ] || exit 1
printf '%s\\n' "$w"
`;

export type Ask = {
  /** What ssh's environment gets. The password is in none of it. */
  env: Record<string, string>;
  /** What ssh asked for: the password, which it was given; another one (it has expired there); something else. */
  asked(): "password" | "new" | "other" | undefined;
  /** The pipe emptied and the folder gone. Twice does nothing. */
  end(): void;
};

/** One hand-over, ready before ssh starts. `dir` is a folder of this account alone. */
export async function handOver(dir: string, password: Buffer, env: NodeJS.ProcessEnv): Promise<Ask> {
  const d = mkdtempSync(join(dir, "ask-"));
  let fd: number | undefined;
  let last: ReturnType<Ask["asked"]>;
  const asked = () => (existsSync(join(d, "new")) ? "new" : existsSync(join(d, "other")) ? "other" : existsSync(join(d, "asked")) ? "password" : last);
  const end = () => {
    last = asked();
    if (fd !== undefined) closeSync(fd);
    fd = undefined;
    rmSync(d, { recursive: true, force: true });
  };
  try {
    const pipe = join(d, "pw");
    await new Promise<void>((ok, no) => execFile("mkfifo", ["-m", "600", pipe], { env, timeout: 5000 }, (e) => (e ? no(new Error("Liner Code couldn't make the way it hands ssh a password.")) : ok())));
    fd = openSync(pipe, constants.O_RDWR | constants.O_NONBLOCK);
    const line = Buffer.concat([password, Buffer.from("\n")]);
    writeSync(fd, line);
    line.fill(0);
    writeFileSync(join(d, "ask"), PROGRAM, { mode: 0o700, flag: "wx" });
  } catch (e) {
    end();
    throw e;
  }
  // An ssh older than 8.4 knows no SSH_ASKPASS_REQUIRE: it asks such a program where there is a DISPLAY and no terminal, which it is started without.
  return { env: { SSH_ASKPASS: join(d, "ask"), SSH_ASKPASS_REQUIRE: "force", DISPLAY: env.DISPLAY || ":0" }, asked, end };
}
