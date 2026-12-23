/*
  Settings › Appearance › App icon: the four finishes of Liner's icon (Bend.tsx), one of which the Dock wears while the app is open.
  Only the Mac app has a Dock to dress, so elsewhere there is no picker. The shell keeps the choice (desktop/src/main.ts, appIcon).
*/
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { APP_ICON_EVENT, APP_ICON_NAMES, APP_ICONS, isAppIcon, type AppIcon } from "../app-icon";
import { AppIconPicture } from "../Bend";
import { bridge } from "../bridge";
import { Section } from "./parts";
import { fail } from "./shared";
import "./app-icon.css";

export function AppIconPicker() {
  const [on, setOn] = useState<AppIcon | null>(null);
  const tiles = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    if (!bridge.dressesDock()) return;
    const read = () => void bridge.appIcon().then((x) => setOn(isAppIcon(x) ? x : "white")).catch(() => {});
    read();
    window.addEventListener(APP_ICON_EVENT, read);
    return () => window.removeEventListener(APP_ICON_EVENT, read);
  }, []);
  // A shell from before the choice doesn't answer: no picker, rather than one that does nothing.
  if (!on) return null;
  const pick = (x: AppIcon) => void bridge.appIcon(x).then((now) => setOn(isAppIcon(now) ? now : x)).catch(fail);
  // One stop for Tab, and the arrows move the pick, as in any group of radios.
  const arrows = (e: KeyboardEvent) => {
    const by = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    const next = (APP_ICONS.indexOf(on) + by + APP_ICONS.length) % APP_ICONS.length;
    pick(APP_ICONS[next]);
    tiles.current[next]?.focus();
  };
  return (
    <Section title="App icon">
      <div className="lc-ai">
        <span className="lc-ai-set" role="radiogroup" aria-label="App icon" onKeyDown={arrows}>
          {APP_ICONS.map((x, i) => (
            <button key={x} ref={(el) => void (tiles.current[i] = el)} type="button" role="radio" aria-checked={on === x} tabIndex={on === x ? 0 : -1} className="lc-ai-t l-focus" data-on={on === x || undefined} onClick={() => pick(x)}>
              <AppIconPicture finish={x} size={44} />
              <span>{APP_ICON_NAMES[x]}</span>
            </button>
          ))}
        </span>
        <small>In the Dock while Liner Code is open. White turns Dark when your Mac is dark.</small>
      </div>
    </Section>
  );
}
