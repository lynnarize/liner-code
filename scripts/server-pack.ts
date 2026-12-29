/*
  npm run server:pack: Liner Code's engine as one package for your own server, where bots live day and night.
    dist/server/                          the package: package.json, the licences, contracts/src and engine/src as they are
    dist/liner-code-server-<version>.tgz  what Liner Code on your Mac sends there over SSH (engine/src/servers.ts)
  Unlike Liner headless, nothing is bundled: the server runs the whole engine from its .ts files on Node 24, unpacked into a
  folder of its own (~/.liner-server/app/<version>-<checksum>), not node_modules, where Node won't strip types. Its one
  dependency, the Agent SDK, is installed there by npm with its optional binary for that system. Of ui/ only
  the Indonesian words go in (ui/lang/id) and the phone's page (ui/dist-phone, which `npm run build -w ui` makes before this, and
  this makes where it isn't there), and nothing of desktop/. The same files are packed on the fly when the engine runs from source and there is no packed file.
*/
import { existsSync } from "node:fs";
import { join } from "node:path";
import { serverManifest, stageServer, tarFolder } from "../engine/src/servers.ts";

const root = join(import.meta.dirname, "..");
const { version } = serverManifest(root);
const dir = stageServer(join(root, "dist", "server"), root);
// Bots would live there all the same, but a phone would open an empty page: no such package is handed out.
if (!existsSync(join(dir, "ui", "dist-phone", "phone.html"))) {
  console.error("The phone's page isn't in the package: run npm run build -w ui, and look at what it says.");
  process.exit(1);
}
const file = join(root, "dist", `liner-code-server-${version}.tgz`);
await tarFolder(dir, file);
console.log(`dist/liner-code-server-${version}.tgz`);
