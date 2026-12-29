/*
  npm run headless:pack: Liner headless as one npm package, for a computer with no screen (a bot's).
    dist/headless/                          the package: package.json, the `liner` command bundled, README, the licences
    dist/liner-code-headless-<version>.tgz  what's sent to that computer: npm install -g --omit=optional ./<it>.tgz
  The engine is bundled by esbuild into engine/src/liner.js, so paths.ts finds ../../package.json (the version) from there
  as it does in the app; a package can't run .ts files from node_modules. The Agent SDK stays outside the bundle, a pinned
  dependency, and goes inside the tarball (bundleDependencies) as its JavaScript alone: npm 11 ignores --omit=optional on a
  global install and would fetch its 270 MB platform binary and its unused peers. So the install needs no network, and the
  daemon fetches the one binary it needs when an Anthropic endpoint is turned on (engine/src/headless/runners.ts).
  Nothing of ui/ or desktop/ goes in, and none of the engine's files read at run time (skills, the Demo's frames, the frame
  agent): headless serves no Design, Security or add-ons.
*/
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const out = join(root, "dist", "headless");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string };
const sdk = (JSON.parse(readFileSync(join(root, "engine", "package.json"), "utf8")) as { dependencies: Record<string, string> }).dependencies["@anthropic-ai/claude-agent-sdk"];

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "engine", "src"), { recursive: true });

await build({
  entryPoints: [join(root, "engine", "src", "headless", "liner.ts")],
  outfile: join(out, "engine", "src", "liner.js"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  external: ["@anthropic-ai/claude-agent-sdk"],
  legalComments: "none",
  logLevel: "warning",
});
chmodSync(join(out, "engine", "src", "liner.js"), 0o755);

writeFileSync(
  join(out, "package.json"),
  `${JSON.stringify(
    {
      name: "@liner-code/headless",
      version,
      description: "Liner Code without a screen: runs coding agents on another computer (a bot's) and reports to Liner Code on your Mac.",
      license: "MIT",
      type: "module",
      bin: { liner: "engine/src/liner.js" },
      files: ["engine/src/liner.js", "README.md", "LICENSE", "THIRD_PARTY_NOTICES.md"],
      engines: { node: ">=24" },
      dependencies: { "@anthropic-ai/claude-agent-sdk": sdk },
      bundleDependencies: ["@anthropic-ai/claude-agent-sdk"],
    },
    null,
    2,
  )}\n`,
);
copyFileSync(join(root, "docs", "HEADLESS.md"), join(out, "README.md"));
for (const f of ["LICENSE", "THIRD_PARTY_NOTICES.md"]) copyFileSync(join(root, f), join(out, f));
// The SDK's own files only: none of its optional platform binaries, none of its peers (it imports neither), no scripts run.
execFileSync("npm", ["install", "--omit=optional", "--omit=peer", "--no-audit", "--no-fund", "--no-package-lock", "--ignore-scripts"], { cwd: out, stdio: "inherit" });

const packed = execFileSync("npm", ["pack", "--pack-destination", join(root, "dist")], { cwd: out, encoding: "utf8" }).trim().split("\n").at(-1);
console.log(`dist/${packed}`);
