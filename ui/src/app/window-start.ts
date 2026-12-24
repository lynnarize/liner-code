/*
  What every window of the app does as it starts, the app's own (App.tsx) and a bot's (bots/BotWindow.tsx): it connects to the
  engine, wears your look and follows the system's, speaks your language, says when the engine turns a command down, lets no dropped file take the
  window away from its page, and reads your shortcuts.
*/
import { useEffect, useState } from "react";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "./bridge";
import { EngineAway, RpcError, startEngine, useEngine } from "./engine";
import { menuKeys, setBindings } from "./keymap";
import { useLanguage } from "./language";
import { applyLook, LOOK_KEY, readLook } from "./look";
import { startOnline } from "./online";

export function useWindowStart() {
  useLanguage();
  // Files dropped where nothing takes them (the composer, the canvas and the panel take theirs) do nothing: the window never navigates to them.
  useEffect(() => {
    const none = (e: DragEvent) => {
      if (e.defaultPrevented || !e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      if (e.type === "dragover") e.dataTransfer.dropEffect = "none";
    };
    window.addEventListener("dragover", none);
    window.addEventListener("drop", none);
    return () => {
      window.removeEventListener("dragover", none);
      window.removeEventListener("drop", none);
    };
  }, []);
  useEffect(() => {
    startEngine();
    startOnline();
    applyLook(readLook());
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const follow = () => readLook().theme === "system" && applyLook(readLook());
    mq.addEventListener("change", follow);
    // Reduce transparency turned on or off: the see-through window goes solid or comes back (look.ts, lessGlass).
    const glass = matchMedia("(prefers-reduced-transparency: reduce)");
    const again = () => applyLook(readLook());
    glass.addEventListener("change", again);
    // Picked in another window of the app: this one wears it as well.
    const theirs = (e: StorageEvent) => e.key === LOOK_KEY && again();
    window.addEventListener("storage", theirs);
    return () => {
      mq.removeEventListener("change", follow);
      glass.removeEventListener("change", again);
      window.removeEventListener("storage", theirs);
    };
  }, []);
  // A command with no catch of its own (Pin, Stop, a rename) says when the engine turned it down, rather than nothing happening.
  useEffect(() => {
    const on = (e: PromiseRejectionEvent) => {
      if (!(e.reason instanceof RpcError)) return;
      e.preventDefault();
      if (!(e.reason instanceof EngineAway)) toast.error(e.reason.message);
    };
    window.addEventListener("unhandledrejection", on);
    return () => window.removeEventListener("unhandledrejection", on);
  }, []);
}

/** Your shortcuts, read again as you change them. Counts the times, for what shows a key beside a name. */
export function useKeyBindings() {
  // Your shortcuts: the keymap reads them, and the Mac app's menu takes the same keys.
  const keybindings = useEngine((s) => s.settings.keybindings);
  const [keysSeen, setKeysSeen] = useState(0);
  useEffect(() => {
    setBindings(keybindings);
    bridge.setMenuKeys(menuKeys());
    setKeysSeen((n) => n + 1);
  }, [JSON.stringify(keybindings ?? [])]);
  return keysSeen;
}
