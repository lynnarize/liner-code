// First: React's root listens as it is made.
import "./app/quiet-loops.ts";
import { StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/opsz.css";
import interLatin from "@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2?url";
import "@fontsource-variable/instrument-sans/wdth.css";
import "@fontsource/geist-mono/400.css";
import "@fontsource/geist-mono/500.css";
import "./liner/foundation.css";
import "./app/app.css";
// The shared parts of board 1 (system.tsx): after app.css, for the whole app, so a part looks the same wherever it is used.
import "./app/system.css";
import { App } from "./app/App";
import { botInWindow } from "./app/bots/bot-window.ts";
import { PLACE, startsIn } from "./app/place.ts";
import { inTray } from "./app/tray/tray-window.ts";
import { lazyAgain } from "./app/early";
import { Boundary } from "./app/Boundary";
import { enableWindowDrag, quietFields, quietMenus, ringsForKeys } from "./app/bridge";

// The first paint's text is Inter's latin face: fetched now, not when the stylesheet first asks for it.
// The same hashed file the @font-face points at, so it is fetched once.
const preload = Object.assign(document.createElement("link"), { rel: "preload", as: "font", type: "font/woff2", href: interLatin, crossOrigin: "anonymous" });
document.head.appendChild(preload);

document.body.classList.add("l-root", "l-scope");
// One solid ground: what floats is solid, and the session tray draws its own glass, so Liner's
// live blur and lens stay off.
enableWindowDrag();
quietFields();
quietMenus();
ringsForKeys();

// One bot's chat alone, when the shell opened this window for it (bots/BotWindow.tsx); its code is never loaded in the app's own window.
const bot = botInWindow();
const BotWindow = lazyAgain(() => import("./app/bots/BotWindow").then((m) => m.BotWindow));
// The panel under the menu bar item (tray/TrayPanel.tsx), in the small window the shell keeps for it.
const TrayPanel = lazyAgain(() => import("./app/tray/TrayPanel").then((m) => m.TrayPanel));
// A server's page, in a frame of the window's (place.ts): it draws what lives on that server, never the app round it.
const ServerFrame = lazyAgain(() => import("./app/bots/ServerFrame").then((m) => m.ServerFrame));

// In a frame that isn't the one the window made for a server the app doesn't start: nothing drawn, no engine asked.
if (startsIn(window)) createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Boundary label="Liner Code">
      {PLACE ? (
        <Suspense fallback={null}>
          <ServerFrame />
        </Suspense>
      ) : inTray() ? (
        <Suspense fallback={null}>
          <TrayPanel />
        </Suspense>
      ) : bot ? (
        <Suspense fallback={null}>
          <BotWindow id={bot} />
        </Suspense>
      ) : (
        <App />
      )}
    </Boundary>
  </StrictMode>,
);
