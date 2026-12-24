/*
  What a sign-in or an install runs as in Terminal (main.ts, runInTerminal): the command, and under it whether it went through. A
  command that failed is never said to be done: the person would go back to the app and find nothing changed, with nothing to say why.
  Kept apart from Electron so a test can run it.
*/

const words = () => ({ runs: "Liner Code runs:", done: "Done. You can close this window and go back to Liner Code.", stopped: "That stopped before it was done. The lines above say why." });
const quoted = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** For a Mac and Linux: a .command file. A pipe counts as failed when any part of it did, so `curl … | bash` with no network isn't done either. */
export function shellScript(command: string): string {
  const w = words();
  return `#!/bin/zsh -l\nclear\nprintf '\\033[1m%s\\033[0m %s\\n' ${quoted(w.runs)} ${quoted(command)}\necho\nset -o pipefail\n${command}\nr=$?\necho\nif [ "$r" -eq 0 ]; then echo ${quoted(w.done)}; else echo ${quoted(w.stopped)}; fi\n`;
}

/**
  For Windows: a .cmd file, which opens in a console window the same way and waits for a key at the end. The command goes in a cmd
  of its own: an npm shim (npm.cmd, codex.cmd) run bare from a batch file never hands control back, and the window would close
  before the last line and the pause.
*/
export function cmdScript(command: string): string {
  const w = words();
  const said = command.replace(/"/g, "").replace(/%/g, "%%").replace(/[\^&|<>()]/g, "^$&");
  return `@echo off\r\ntitle Liner Code\r\necho ${w.runs} ${said}\r\necho.\r\ncmd /d /s /c "${command}"\r\nset "r=%errorlevel%"\r\necho.\r\nif "%r%"=="0" echo ${w.done}\r\nif not "%r%"=="0" echo ${w.stopped}\r\npause >nul\r\n`;
}
