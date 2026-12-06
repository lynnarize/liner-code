#!/usr/bin/env node
/*
  The `liner` command. `liner __daemon` is the daemon itself, as `liner start` runs it detached; everything else is the CLI,
  which loads none of the engine, so each command answers quickly.
*/
if (process.argv[2] === "__daemon") {
  const { daemonProcess } = await import("./daemon.ts");
  await daemonProcess();
} else {
  const { main } = await import("./cli.ts");
  process.exitCode = await main(process.argv.slice(2));
}
