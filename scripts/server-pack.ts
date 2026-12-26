/*
  npm run server:pack: Liner Code's engine as one package for your own server, where bots live day and night.
    dist/server/                          the package: package.json, LICENSE, contracts/src and engine/src as they are
    dist/liner-code-server-<version>.tgz  what Liner Code on your Mac sends there over SSH (engine/src/servers.ts)
  Unlike Liner headless, nothing is bundled: the server runs the whole engine from its .ts files on Node 24, unpacked into a
  folder of its own (~/.liner-server/app/<version>-<checksum>), not node_modules, where Node won't strip types. Its one
  dependency, the Agent SDK, is installed there by npm with its optional binary for that system. Of ui/ only
  the Indonesian words go in (ui/lang/id), and nothing of desktop/. The same files are packed on the fly when the engine runs from source and there is no packed file.
*/
import { join } from "node:path";
import { serverManifest, stageServer, tarFolder } from "../engine/src/servers.ts";

const root = join(import.meta.dirname, "..");
const { version } = serverManifest(root);
const dir = stageServer(join(root, "dist", "server"), root);
const file = join(root, "dist", `liner-code-server-${version}.tgz`);
await tarFolder(dir, file);
console.log(`dist/liner-code-server-${version}.tgz`);
