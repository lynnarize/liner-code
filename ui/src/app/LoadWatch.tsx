/*
  Asks the engine for the Mac's load every two minutes while the window is open and the engine is there (machine.load, no
  `ps`), and says in a toast when memory, disk or the processors run short, once for each a day (load-notice.ts), with the way
  to Settings › Maintenance. Draws nothing of its own.
*/
import { useEffect } from "react";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "./engine";
import { LOAD_EVERY_MS, loadNotice } from "./load-notice.ts";
import * as os from "./os";

const SAID = "lc:load-said";

const readSaid = (): Record<string, string> => {
  try {
    const v = JSON.parse(localStorage.getItem(SAID) ?? "{}") as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
};

export function useLoadWatch() {
  const connected = useEngine((s) => s.connected);
  useEffect(() => {
    if (!connected) return;
    let gone = false;
    const look = () => {
      // A hidden window says nothing nobody sees: the next look after it shows does.
      if (document.hidden) return;
      void rpc("machine.load", {}).then(
        (l) => {
          if (gone) return;
          const n = loadNotice(l, readSaid(), Date.now(), os.machine);
          if (!n) return;
          try {
            localStorage.setItem(SAID, JSON.stringify(n.said));
          } catch {
            // private window: it may say so again
          }
          toast(n.title, { description: n.body, action: { label: "Maintenance", onClick: () => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "maintenance" })) }, duration: 12000 });
        },
        // An engine too old to know machine.load, or one that went: nothing to say.
        () => {},
      );
    };
    // The first look waits a little: the app's first seconds are for what you opened it for.
    const first = window.setTimeout(look, 20_000);
    const every = window.setInterval(look, LOAD_EVERY_MS);
    return () => {
      gone = true;
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, [connected]);
}
