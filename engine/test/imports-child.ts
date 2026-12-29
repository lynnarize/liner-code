/*
  An engine of its own for imports-safe.test.ts, on the made-up Mac its home holds: it opens a session from Imported, sends to it, and
  dies as if the power went. `openToSend`, `sendToKill`: the milliseconds between. Never run by itself.
*/
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { engine } from "./imports-rig.ts";

const [, , home, openToSend, sendToKill] = process.argv;
const wait = (ms: number) => (ms ? new Promise((r) => setTimeout(r, ms)) : undefined);
const e = engine({ home, env: JSON.parse(readFileSync(join(home, "env.json"), "utf8")) } as Parameters<typeof engine>[0]);
await e.call("imports.bring", { sources: ["claude"] });
await wait(200);
const t = await e.call<{ id: string }>("imports.open", { key: "claude:c1" });
await wait(Number(openToSend));
await e.call("thread.send", { id: t.id, text: "Said here" });
await wait(Number(sendToKill));
process.kill(process.pid, "SIGKILL");
