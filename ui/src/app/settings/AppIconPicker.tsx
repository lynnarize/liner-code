/*
  Settings › Appearance › Layout, App icon: the finishes of Liner's icon (Bend.tsx), one of which the Dock wears while the app is open.
  Only the Mac app has a Dock to dress, so elsewhere there is no row. The shell keeps the choice (desktop/src/main.ts, appIcon).
*/
import { useEffect, useState } from "react";
import { APP_ICON_EVENT, APP_ICON_NAMES, APP_ICONS, isAppIcon, type AppIcon } from "../app-icon";
import { AppIconPicture } from "../Bend";
import { bridge } from "../bridge";
import { ChoiceRow } from "./parts";
import { fail } from "./shared";

export function AppIconPicker() {
  const [on, setOn] = useState<AppIcon | null>(null);
  useEffect(() => {
    if (!bridge.dressesDock()) return;
    const read = () => void bridge.appIcon().then((x) => setOn(isAppIcon(x) ? x : "white")).catch(() => {});
    read();
    window.addEventListener(APP_ICON_EVENT, read);
    return () => window.removeEventListener(APP_ICON_EVENT, read);
  }, []);
  // A shell from before the choice doesn't answer: no row, rather than one that does nothing.
  if (!on) return null;
  const pick = (x: AppIcon) => void bridge.appIcon(x).then((now) => (setOn(isAppIcon(now) ? now : x), window.dispatchEvent(new Event(APP_ICON_EVENT)))).catch(fail);
  return <ChoiceRow title="App icon" note="In the Dock. White turns dark with your Mac." words="logo icons bend white sky cobalt dark" value={on} options={APP_ICONS.map((x) => ({ value: x, label: APP_ICON_NAMES[x], icon: <AppIconPicture finish={x} size={16} /> }))} onPick={pick} back={on === "white" ? undefined : () => pick("white")} />;
}
