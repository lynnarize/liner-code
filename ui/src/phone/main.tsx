/*
  The phone's page, begun once its words are there (start.ts): one line to the door for as long as the page shows, and what is drawn of it.
*/
import { createRoot } from "react-dom/client";
import type { Language } from "../../../contracts/src/index.ts";
import { ASKED } from "../app/lang.ts";
import { codeIn } from "./address.ts";
import { App } from "./App.tsx";
import { Phone } from "./store.ts";
import { fitToScreen } from "./viewport.ts";
import "./phone.css";

const storage = (which: "sessionStorage" | "localStorage") => {
  try {
    return window[which];
  } catch {
    // Shut, as in some private windows.
    return undefined;
  }
};

export function begin(scanned: ReturnType<typeof codeIn>, languageKey: string) {
  const browser = storage("localStorage");
  const phone = new Phone(
    {
      get: (url, init) => fetch(url, init),
      now: () => Date.now(),
      tab: storage("sessionStorage"),
      browser,
      online: () => navigator.onLine,
      shown: () => document.visibilityState === "visible",
      id: () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join(""),
      // The language of the Mac's app: the page is made in it from its first word, so another one is another load. Only where it is kept, or it would load for ever.
      language: (l: Language) => {
        if (l === ASKED || !browser) return;
        try {
          browser.setItem(languageKey, l);
          if (browser.getItem(languageKey) === l) location.reload();
        } catch {
          // It stays as it is.
        }
      },
    },
    scanned ? { code: scanned } : {},
  );
  const follow = () => (document.visibilityState === "visible" ? phone.show() : phone.hide());
  document.addEventListener("visibilitychange", follow);
  // A page Safari kept whole and brings back, or puts away with no word of it being hidden.
  window.addEventListener("pagehide", () => phone.hide());
  window.addEventListener("pageshow", (e) => e.persisted && follow());
  window.addEventListener("online", () => phone.net());
  window.addEventListener("offline", () => phone.net());
  // A second picture, opened in this very page.
  window.addEventListener("hashchange", () => {
    const c = codeIn(location.hash);
    if (!c) return;
    history.replaceState(null, "", location.pathname);
    phone.scanned(c);
  });
  fitToScreen();
  createRoot(document.getElementById("root")!).render(<App phone={phone} />);
  follow();
}
