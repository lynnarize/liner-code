/*
  Settings › Appearance › Background, Behind the work: what sits behind the work, as pictures to pick from: none, the desktop itself through a see-through
  window, a picture of your own, and the landscapes this Mac keeps. The last tile takes a file. What a pick needs set stands in rows under the picture
  (Appearance.tsx).
*/
import { useEffect, useState } from "react";
import { toast } from "@liner/components/toast/toast";
import { ownChanged, useBackgroundUrl } from "../Backdrop";
import { rpc } from "../engine";
import { I } from "../icons";
import { seeThrough } from "../look";
import { ActionRow, PictureTile, PictureTiles } from "./parts";
import { fail } from "./shared";

const H = 78;

/** Said on the window when the picture of your own came or went, so the tiles and the row that removes it agree. */
const OWN_EVENT = "lc:bg-own";
type Pictures = { pictures: { id: string; name: string }[]; own: boolean };
let known: Pictures | null = null;
/** What there is to pick, asked again when your own picture comes or goes. */
function usePictures() {
  const [list, setList] = useState(known);
  useEffect(() => {
    let live = true;
    const read = () =>
      void rpc("background.list", {})
        .catch((): Pictures => ({ pictures: [], own: false }))
        .then((x) => ((known = x), live && setList(x)));
    read();
    window.addEventListener(OWN_EVENT, read);
    return () => ((live = false), window.removeEventListener(OWN_EVENT, read));
  }, []);
  return list;
}

function PhotoTile({ id, label, on, onPick }: { id: string; label: string; on: boolean; onPick: () => void }) {
  const url = useBackgroundUrl(id);
  return (
    <PictureTile label={label} on={on} onPick={onPick} height={H} title={label}>
      {url && <img className="lc-st-photo" src={url} alt="" draggable={false} />}
    </PictureTile>
  );
}

export function Backgrounds({ value, onPick }: { value: string; onPick: (id: string) => void }) {
  const list = usePictures();
  const [busy, setBusy] = useState(false);
  const desk = seeThrough();
  // Where Desktop can't be picked, why: the Mac app without its addon (a build from source without Node's headers), or not the Mac app.
  const why = desk ? undefined : window.linerShell?.platform === "darwin" ? "Isn't in this build" : "Only in the Mac app";
  const add = (file: File) => {
    setBusy(true);
    const r = new FileReader();
    r.onload = () => {
      const data = String(r.result).split(",")[1] ?? "";
      void rpc("background.save", { data, name: file.name })
        .then(() => (ownChanged(), onPick("own")))
        .catch((e) => toast.error(e instanceof Error ? e.message : String(e)))
        .finally(() => setBusy(false));
    };
    r.onerror = () => (setBusy(false), toast.error("Liner Code couldn't read that file."));
    r.readAsDataURL(file);
  };
  return (
    <PictureTiles label="Behind the work" columns={6}>
      <PictureTile label="None" on={value === "none" || (value === "desktop" && !desk)} onPick={() => onPick("none")} height={H} />
      <PictureTile label="Desktop" on={value === "desktop" && desk} onPick={() => onPick("desktop")} height={H} disabled={!desk} title={why ? `Desktop: ${why}` : "The window is see-through"}>
        <span className="lc-st-desk">{why && <span>{why}</span>}</span>
      </PictureTile>
      {list?.own && <PhotoTile id="own" label="Your picture" on={value === "own"} onPick={() => onPick("own")} />}
      {list?.pictures.map((p) => <PhotoTile key={p.id} id={p.id} label={p.name} on={value === p.id} onPick={() => onPick(p.id)} />)}
      <label className="lc-st-tileb lc-st-addpic l-focus-within" title="A picture of your own" data-busy={busy || undefined}>
        <input type="file" aria-label="A picture of your own" accept="image/jpeg,image/png,image/heic,image/heif,image/tiff,image/gif,image/webp" onChange={(e) => (e.target.files?.[0] && add(e.target.files[0]), (e.target.value = ""))} />
        <span className="lc-st-tilef" style={{ height: H }}>
          <I.plus size={20} />
        </span>
        <span className="lc-st-tilen">{busy ? "Adding" : "Your own"}</span>
      </label>
    </PictureTiles>
  );
}

/** The picture of your own, once there is one: the way to let it go. */
export function OwnPictureRow({ value, onPick }: { value: string; onPick: (id: string) => void }) {
  if (!usePictures()?.own) return null;
  const remove = () =>
    void rpc("background.remove", {})
      .then(() => (ownChanged(), value === "own" && onPick("none")))
      .catch(fail);
  return <ActionRow title="Your picture" note="Kept by Liner. The file it came from stays." words="background wallpaper remove" action="Remove" onAct={remove} />;
}
