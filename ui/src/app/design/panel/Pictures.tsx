/*
  The panel's Pictures tab (board Pictures): every picture in this design (pictures.list), three
  across, newest first, each with its maker's mark and its kind, the one shown ringed; a press shows it
  here and picks its box on the canvas when it sits in one. Under the grid: "This picture" (its words,
  who made it and where that ran, its size in px, when), "Change it" (cut out the background, extend,
  sharpen, recolour to the lean, a matching set: each a pictures.change; a row the maker can't do is
  greyed and says why), "Or use your own" (a file, or one of the project's: into the box picked; files
  dropped on the tab are added too, Drop.ts addPictures), and
  a quiet line at the foot: pictures are kept in the design's assets folder (a press shows it in Finder or File Explorer).
  The stores and asks are Pictures.tsx's, shared with the message box's picture mode.
*/
import { useEffect, useMemo, useState } from "react";
import type { PictureChange, PictureInfo } from "@contracts";
import { bridge } from "../../bridge";
import * as os from "../../os";
import { I, ModelMark, StateMark } from "../../icons";
import { ago, duration } from "../../model";
import { PaneButton, PaneNote, PaneRow, PaneRowIn, PaneTool } from "../../Pane";
import { D, insert } from "../Rail";
import { useLean } from "../lean";
import { useDesign } from "../store";
import { pickAndShow } from "../travel";
import { addPictures, carriesFiles } from "../Drop";
import { LOOKS, P, ProjectPictures, isPictureNode, makingHere, reloadPictures, changePicture, fromFile, fromProject, markOfPicture, modelFor, nameOf, pathOf, placePicture, srcFor, srcOf, stopMaking, useMaking, usePictureList, usePictureModels } from "../Pictures";

/** The ways to change a picture, as rows: what each says, its glyph, and its words for a maker that can't. */
const CHANGES: { how: PictureChange; title: string; cant: string; note?: string }[] = [
  { how: "cutout", title: "Cut out the background", cant: "cut out a background" },
  { how: "extend", title: "Extend it to fill the box", cant: "extend a picture" },
  { how: "sharpen", title: "Sharpen to twice the size", cant: "sharpen a picture" },
  { how: "recolour", title: "Recolour to the lean", cant: "recolour a picture" },
  { how: "set", title: "A matching set for other frames", cant: "make a matching set", note: "3 pictures" },
];
const HOW: Record<PictureChange, string> = { cutout: "Cut out", extend: "Extended", sharpen: "Sharpened", recolour: "Recoloured", set: "Set" };

/** When, said plainly: "just now", "5m ago", "Mon", "Dec 3". */
const when = (at: number) => {
  const a = ago(at);
  return a === "now" ? "just now" : /^\d+[mh]$/.test(a) ? `${a} ago` : a;
};

/** What a tile says in its corner: its kind, what was done to it, or whose it is. */
function kindOf(p: PictureInfo) {
  if (p.how) return HOW[p.how];
  if (p.look) return LOOKS.find((l) => l.id === p.look)?.label;
  return p.maker.kind === "you" ? "Yours" : p.maker.kind === "file" ? "File" : undefined;
}

export function PicturesTab() {
  const { pictures, ready, dir } = usePictureList();
  const list = usePictureModels();
  const file = useDesign((s) => s.file);
  const mock = useDesign((s) => s.mock);
  const base = useDesign((s) => s.base);
  const old = useDesign((s) => s.scrub !== undefined);
  // The picture box picked, if one is: the picture in it is the one shown, and changes and your own go into it.
  // Read as one string, so a new object each time the store changes doesn't draw the tab again and again.
  const pickedKey = useDesign((s) => (s.sel.length === 1 && s.sel[0].node && s.node?.id === s.sel[0].node ? JSON.stringify([s.sel[0].frame, s.node.id, s.node.tag, pathOf(srcOf(s.node.html)) ?? "", isPictureNode(s.node)]) : ""));
  const picked = useMemo(() => {
    if (!pickedKey) return undefined;
    const [frame, id, tag, path, image] = JSON.parse(pickedKey) as [string, string, string, string, boolean];
    return { frame, node: { id, tag }, path: path || undefined, image };
  }, [pickedKey]);
  // Only what is being made for this design: another one's asks keep running, out of sight here.
  const making = makingHere(useMaking());
  const [chosen, setChosen] = useState<string | undefined>();
  const [own, setOwn] = useState(false);
  const [find, setFind] = useState<string | undefined>();
  const [drag, setDrag] = useState(false);
  // A box picked on the canvas shows its own picture here.
  useEffect(() => {
    if (picked?.path) setChosen(picked.path);
  }, [pickedKey]);
  const model = modelFor(file, list);
  // Recolouring needs the lean's colours (the engine sends only those, not the variables built from them).
  const colours = useLean()?.tokens.colours.some((c) => !/\(/.test(c.name)) ?? false;
  const shown = find?.trim() ? pictures.filter((p) => `${p.words ?? ""} ${p.path} ${p.maker.name}`.toLowerCase().includes(find.trim().toLowerCase())) : pictures;
  const p = pictures.find((x) => x.path === chosen) ?? pictures.find((x) => x.path === picked?.path) ?? pictures[0];
  if (mock) return <PaneNote icon={<D.picture size={20} />} title="The sample canvas keeps no pictures">Open a design of your own to make AI pictures and keep yours.</PaneNote>;
  if (!ready && !pictures.length) return <PaneNote icon={<D.picture size={20} />} title="Reading the design's pictures" loading />;
  const into = picked?.image ? { frame: picked.frame, node: picked.node } : undefined;
  // Pressing a tile shows it here, and picks the box it sits in when there is one on this design's canvas.
  const press = (x: PictureInfo) => {
    setChosen(x.path);
    const at = x.layers.find((l) => file?.frames.some((f) => f.id === l.frame));
    if (at) pickAndShow([{ frame: at.frame, node: at.id }]);
  };
  const inPicked = Boolean(p && into && p.layers.some((l) => l.frame === into.frame && l.id === into.node.id));
  // A change of the picture in the box picked goes in its place (one step to undo); any other waits in the grid, shown here.
  const change = (how: PictureChange) => p && void changePicture(p, how, how !== "set" && inPicked ? into : undefined).then((paths) => paths?.[0] && setChosen(paths[0]));
  const takes = p?.ask ? pictures.filter((x) => x.ask === p.ask).length : 0;
  const mark = p ? markOfPicture(p, list) : undefined;
  const maker = p && list.find((m) => m.id === p.maker.id);
  const where = p?.layers.map((l) => file?.frames.find((f) => f.id === l.frame)?.name).filter(Boolean) ?? [];
  return (
    <div
      className="ld-pics"
      inert={old || undefined}
      data-drag={drag || undefined}
      onDragOver={(e) => {
        if (!carriesFiles(e)) return;
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDrag(false)}
      onDrop={(e) => {
        setDrag(false);
        if (!carriesFiles(e)) return;
        e.preventDefault();
        void addPictures(e.dataTransfer.files, into).then((paths) => (paths.length ? reloadPictures().then(() => setChosen(paths[0])) : undefined));
      }}
    >
      <section className="ld-pn-pane" aria-label="Pictures">
        <div className="ld-pn-h">
          <span className="ld-pn-t">Pictures</span>
          <span className="ld-pn-about ld-ell">in this design · {pictures.length}</span>
          <span className="lc-grow" />
          {pictures.length > 0 && <PaneTool label="Find a picture" icon={<I.search size={16} />} pressed={find !== undefined} onClick={() => setFind(find === undefined ? "" : undefined)} />}
          <PaneTool label={into ? "Bring your own, into the box picked" : "Bring your own"} icon={<I.push size={16} />} onClick={() => fromFile(into?.frame, into?.node)} />
        </div>
        {find !== undefined && (
          <label className="lc-mp-find lc-who-find ld-pics-find">
            <I.search size={14} />
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a picture by its words" aria-label="Find a picture by its words" spellCheck={false} autoFocus onKeyDown={(e) => e.key === "Escape" && setFind(undefined)} />
          </label>
        )}
        {pictures.length ? (
          <div className="ld-pics-grid" role="list" aria-label="Pictures in this design">
            {shown.map((x) => {
              const m = markOfPicture(x, list);
              const k = kindOf(x);
              return (
                <button key={x.path} type="button" role="listitem" className="ld-pics-tile l-focus" aria-pressed={x.path === p?.path} aria-label={`${x.words || x.path.split("/").pop()}${x.layers.length ? "" : ", in no box"}`} title={x.words || x.path} onClick={() => press(x)}>
                  <img src={srcFor(base, x.path)} alt="" loading="lazy" />
                  <span className="ld-pics-by">{m ? <ModelMark kind={m} size={12} /> : <I.file size={12} />}</span>
                  {k && <span className="ld-pics-k">{k}</span>}
                </button>
              );
            })}
            {making.filter((m) => !m.how).flatMap((m) => Array.from({ length: Math.max(0, m.count - m.done) }, (_, i) => <span key={`${m.key}:${i}`} className="ld-pics-tile ld-pic-soon" aria-hidden />))}
          </div>
        ) : (
          <div className="ld-pics-none">
            <PaneNote icon={<D.picture size={20} />} title="No pictures in this design yet" action={<PaneButton onClick={() => void insert("picture")}>Add a picture box</PaneButton>}>
              Pick a frame and add a picture box, then say in the message box what it shows. Or bring one of your own.
            </PaneNote>
          </div>
        )}
      </section>
      {p && (
        <section className="ld-pn-pane ld-pics-this" aria-label="This picture">
          <div className="ld-pn-h">
            <span className="ld-pn-t">This picture</span>
            {takes > 1 && p.take && <span className="ld-pn-about">take {p.take} of {p.of ?? takes}</span>}
          </div>
          <div className="ld-pics-facts">
            {p.words && <p className="ld-pics-words">{p.words}</p>}
            <div className="ld-pics-flds">
              <span className="ld-pics-fld" title={p.maker.name}>
                {mark ? <ModelMark kind={mark} size={14} /> : <I.file size={14} />}
                <span className="ld-ell">{maker ? nameOf(maker) : p.maker.kind === "codex" ? "ChatGPT" : p.maker.name}</span>
                {p.maker.kind === "codex" && <span className="ld-pics-u">{maker?.via ?? "via Codex"}</span>}
              </span>
              <span className="ld-pics-fld">{p.w && p.h ? `${p.w} × ${p.h}` : `${Math.max(1, Math.round(p.bytes / 1024))} KB`}</span>
            </div>
            <p className="ld-pics-when">{[where.length ? `In ${where.join(", ")}` : "In no box", when(p.at), p.ms ? `made in ${duration(p.ms / 1000)}` : ""].filter(Boolean).join(" · ")}</p>
          </div>
          {into && !inPicked && (
            <div className="ld-pics-sec ld-pics-put">
              <PaneRow icon={<D.picture size={14} />} value="One step to undo" quiet onClick={() => void placePicture(into.frame, into.node, p)}>
                Put it in the box picked
              </PaneRow>
            </div>
          )}
          <div className="ld-pics-sec">
            <div className="ld-pics-sec-h">Change it</div>
            {/* With no maker, one line says so for every row, rather than each row saying it again. */}
            {!model && (
              <p className="ld-pics-nomaker">
                {list.length ? "AI pictures are off for this design: pick a maker in the message box." : "No one makes AI pictures here yet."}{" "}
                {!list.length && (
                  <button type="button" className="ld-pics-link l-focus" onClick={() => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "pictures" }))}>
                    Set one up
                  </button>
                )}
              </p>
            )}
            {CHANGES.map((c) => {
              const run = making.find((m) => m.how === c.how && m.path === p.path);
              const why = !model ? "" : !model.can?.includes(c.how) ? `${nameOf(model)} can't ${c.cant}` : c.how === "recolour" && !colours ? "The lean has no colours yet" : undefined;
              const Glyph = P[c.how];
              return (
                <div key={c.how} className="ld-pics-row">
                  <button type="button" className="lc-pane-row l-focus" disabled={!model || Boolean(why) || Boolean(run)} title={why || (c.how === "set" ? "Three more pictures in the same light and style" : inPicked ? "The new picture goes in the box picked" : "A new picture, kept beside this one")} onClick={() => change(c.how)}>
                    <PaneRowIn icon={run ? <StateMark state="working" size={12} label="Changing it" /> : <Glyph size={14} />} value={run ? undefined : why ? <span className="ld-ell">{why}</span> : c.note} quiet>
                      {c.title}
                    </PaneRowIn>
                  </button>
                  {run && (
                    <button type="button" className="ld-pics-stop l-focus" onClick={() => stopMaking(run.key)}>
                      Stop
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <div className="ld-pics-sec">
            <div className="ld-pics-sec-h">Or use your own</div>
            <PaneRow icon={<I.file size={14} />} value="On this Mac" quiet opens onClick={() => fromFile(into?.frame, into?.node)}>
              From a file
            </PaneRow>
            <PaneRow icon={<I.folder size={14} />} value={own ? "Hide" : into ? undefined : "Pick a box first"} quiet opens={!own && Boolean(into)} onClick={() => into && setOwn((x) => !x)}>
              From the project
            </PaneRow>
            {own && into && <ProjectPictures onPick={(path) => (setOwn(false), void fromProject(into.frame, into.node, path))} />}
          </div>
        </section>
      )}
      <button type="button" className="ld-pics-foot l-focus" title={dir ? `Show ${dir} in ${os.fileManager}` : undefined} disabled={!dir} onClick={() => dir && bridge.reveal(dir)}>
        Pictures are saved beside the design, in its assets folder, and go into the code with Build.
      </button>
    </div>
  );
}
