import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { linerWords } from "./lang/transform.ts";
import { isWeightTable, keepWeights } from "./phosphor-weights.ts";

// In dev the engine runs on 7317 with the "liner-dev" token (npm run dev:engine); the proxy adds
// the token, so the app is one origin and nothing about the engine is baked into the bundle.
const engine = process.env.LINER_ENGINE ?? "http://127.0.0.1:7317";
const token = process.env.LINER_TOKEN ?? "liner-dev";
const proxy = { target: engine, changeOrigin: true, headers: { "x-liner-token": token } };

/**
  Whether a call to /rpc or /events may have the token added: one from the app's own page (or no page at all). The proxy
  adds the token to whatever it passes on, so without this any web page open while npm run dev runs could post to
  localhost:5179/rpc and drive the engine.
  The port is the one the call came in on, not 5179: the isolated runs in .claude/launch.json start Vite with --port.
*/
export const devCaller = (origin: string | undefined, port: number | undefined) => !origin || (!!port && [`http://localhost:${port}`, `http://127.0.0.1:${port}`, `http://[::1]:${port}`].includes(origin));
/** Refuses a call to /rpc or /events from another origin before the proxy takes it. /panel-frame and /dsh are asked for by opaque-origin frames, and keep their own keys. */
const ownCallers = (): Plugin => ({
  name: "own-callers",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      // A server's engine, seen through the Mac's (/remote/<id>/…), takes the same token, so everything under /remote has the same guard, and so have a bot's computer and the languages speech is written down in.
      if (!/^\/(?:(?:rpc|events)(?:[?/]|$)|remote\/|desk\/|voice\/)/.test(req.url ?? "") || devCaller(req.headers.origin, req.socket?.localPort)) return next();
      res.statusCode = 403;
      res.end("Forbidden");
    });
  },
});

/*
  The modules a ported DeepSeek Harness plugin's frame expects its host page to share (React and
  React DOM): the app's own React, bundled once into a script the frame runs
  before the plugin's client.js (contracts/src/dsh.ts). Imported as text: virtual:dsh-platform.
*/
const dshPlatform = (): Plugin => ({
  name: "dsh-platform",
  resolveId: (id) => (id === "virtual:dsh-platform" ? "\0dsh-platform" : null),
  async load(id) {
    if (id !== "\0dsh-platform") return null;
    const r = await build({
      stdin: { contents: 'self.__dshPlatform={react:require("react"),jsx:require("react/jsx-runtime"),dom:require("react-dom"),client:require("react-dom/client")};', resolveDir: fileURLToPath(new URL(".", import.meta.url)), loader: "js" },
      bundle: true,
      minify: true,
      format: "iife",
      platform: "browser",
      define: { "process.env.NODE_ENV": '"production"' },
      legalComments: "none",
      write: false,
    });
    return `export default ${JSON.stringify(r.outputFiles[0].text)};`;
  },
});

/** Phosphor's icons in the build carry only the weights the app draws (phosphor-weights.ts). The dev server's are left whole. */
const phosphorWeights = (): Plugin => ({
  name: "phosphor-weights",
  apply: "build",
  transform: (code, id) => (isWeightTable(id) ? { code: keepWeights(code), map: null } : null),
});

export default defineConfig({
  // The app's words go through the Indonesian dictionary first (lang/transform.ts), while the files are as they were written.
  plugins: [linerWords(), react(), dshPlatform(), ownCallers(), phosphorWeights()],
  base: "./",
  resolve: {
    alias: {
      "@liner": fileURLToPath(new URL("./src/liner", import.meta.url)),
      "@contracts": fileURLToPath(new URL("../contracts/src/index.ts", import.meta.url)),
    },
  },
  // The app's page alone: the phone's (phone.html) is a build of its own, with words this one doesn't make (vite.phone.config.ts).
  optimizeDeps: { entries: ["index.html"] },
  // cors: false, so a ported plugin's frame (an opaque origin) has its preflights for /dsh answered by the engine, not refused here first.
  server: { port: 5179, strictPort: true, cors: false, proxy: { "/rpc": proxy, "/events": proxy, "/panel-frame": proxy, "/dsh": proxy, "/remote": proxy, "^/desk/": proxy, "^/voice/": proxy } },
  // Looking a word up changes nothing, so a constant nobody uses still goes from the bundle with its words.
  build: { outDir: "dist", chunkSizeWarningLimit: 900, assetsInlineLimit: (file) => (file.endsWith("/voice/mic.js") ? false : undefined), rollupOptions: { treeshake: { manualPureFunctions: ["__t", "__tt", "__tn", "__tj", "__tjn"] } } },
});
