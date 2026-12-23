/* Settings › Appearance › Background: what sits behind the work, as tiles to pick from. */
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "@liner/components/toast/toast";
import { ownChanged, useBackgroundUrl } from "../Backdrop";
import { rpc } from "../engine";
import { I } from "../icons";
import { seeThrough } from "../look";
import { fail } from "./shared";

/** One picture as a tile; None and Desktop draw their own. `off`: it can't be picked here, and says why. */
function BgTile({ id, label, on, onPick, children, off }: { id: string; label: string; on: boolean; onPick: () => void; children?: ReactNode; off?: string }) {
  const url = useBackgroundUrl(id);
  return (
    <button type="button" role="radio" aria-checked={on} aria-label={label} aria-disabled={off ? true : undefined} title={off ?? label} className="lc-bgs-t l-focus" data-on={on || undefined} data-id={id} onClick={off ? undefined : onPick}>
      {url ? <img src={url} alt="" draggable={false} /> : children}
    </button>
  );
}

/** None, the desktop behind the window, your own picture, and the landscapes this Mac keeps; a new picture of your own from a file. */
export function Backgrounds({ value, onPick }: { value: string; onPick: (id: string) => void }) {
  const [list, setList] = useState<{ pictures: { id: string; name: string }[]; own: boolean } | null>(null);
  const [n, setN] = useState(0);
  const [busy, setBusy] = useState(false);
  const desk = seeThrough();
  // Where Desktop can't be picked, why: the Mac app without its addon (a build from source without Node's headers), or not the Mac app.
  const why = window.linerShell?.platform === "darwin" ? "isn't available in this build" : "is only in the Mac app";
  useEffect(() => {
    void rpc("background.list", {})
      .then(setList)
      .catch(() => setList({ pictures: [], own: false }));
  }, [n]);
  const add = (file: File) => {
    setBusy(true);
    const r = new FileReader();
    r.onload = () => {
      const data = String(r.result).split(",")[1] ?? "";
      void rpc("background.save", { data, name: file.name })
        .then(() => {
          ownChanged();
          setN((x) => x + 1);
          onPick("own");
        })
        .catch((e) => toast.error(e instanceof Error ? e.message : String(e)))
        .finally(() => setBusy(false));
    };
    r.onerror = () => (setBusy(false), toast.error("Liner Code couldn't read that file."));
    r.readAsDataURL(file);
  };
  const remove = () =>
    void rpc("background.remove", {})
      .then(() => {
        ownChanged();
        setN((x) => x + 1);
        if (value === "own") onPick("none");
      })
      .catch(fail);
  return (
    <div className="lc-bgs">
      <div className="lc-bgs-grid" role="radiogroup" aria-label="Behind the work">
        <BgTile id="none" label="None" on={value === "none" || (value === "desktop" && !desk)} onPick={() => onPick("none")}>
          None
        </BgTile>
        <BgTile id="desktop" label="Desktop" on={value === "desktop" && desk} onPick={() => onPick("desktop")} off={desk ? undefined : `Desktop ${why}`}>
          <span className="lc-bgs-desk" />
          <span>Desktop</span>
        </BgTile>
        {list?.own && <BgTile id="own" label="Your picture" on={value === "own"} onPick={() => onPick("own")} />}
        {list?.pictures.map((p) => <BgTile key={p.id} id={p.id} label={p.name} on={value === p.id} onPick={() => onPick(p.id)} />)}
        <label className="lc-bgs-t lc-bgs-add l-focus-within" title="A picture of your own" data-busy={busy || undefined}>
          <input type="file" aria-label="A picture of your own" accept="image/jpeg,image/png,image/heic,image/heif,image/tiff,image/gif,image/webp" onChange={(e) => (e.target.files?.[0] && add(e.target.files[0]), (e.target.value = ""))} />
          {busy ? <span className="l-shimmer">Adding</span> : <I.plus size={16} />}
        </label>
      </div>
      <p className="lc-bgs-note">
        {list && !list.pictures.length ? "Add a picture of your own with +." : "Photos from this Mac's Desktop Pictures, or your own with +."}
        {desk ? " Desktop makes the window see-through." : ` Desktop, a see-through window, ${why}.`}
        {list?.own && (
          <>
            {" "}
            <button type="button" className="lc-linkbtn l-focus" onClick={remove}>
              Remove your picture
            </button>
          </>
        )}
      </p>
    </div>
  );
}
