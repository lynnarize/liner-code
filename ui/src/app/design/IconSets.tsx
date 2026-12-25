import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "@liner/components/toast/toast";
import { iconCurrent, iconDefault, iconLimits, iconName, iconPrompt, iconReply, iconSlug, iconSvg, ideaStyle, startOf, type IconBrief, type IconDrawing, type IconLocation, type IconSet, type IconSource, type IconStyle, type IconSummary, type RpcResult } from "@contracts";
import { iconStart, takeIconStart } from "./icon-start";
import { onStream, rpc, useEngine } from "../engine";
import { I } from "../icons";
import { point } from "../lang.ts";
import { allModels, threadModel } from "../model";
import { Fades, Over } from "../Pane";
import { Select } from "../Select";
import { copyText, saidCopied } from "../ui";
import { toJsx } from "./inspect/convert";
import { downloadIcons, faintAccent, importIcon } from "./icon-files";
import { iconZip } from "./icon-zip";
import { openPanelTab, showPanelTab } from "./panel/tabs";
import { useTabShown } from "./panel/Panel";
import { design, getDesign, useDesign } from "./store";
import { noScripts } from "./thumb-doc";
import "./icon-sets.css";

const message = (e: unknown) => e instanceof Error ? e.message : String(e);
const copy = (text: string) => copyText(text).then((ok) => ok && saidCopied());
const tones = ["#87c4ff", "#75d5ba", "#ffb365", "#ff8c82", "#b6a3fa", "none"];
const blank = (): IconSet => ({ v: 1, title: "New icon set", style: iconDefault, icons: [], anchors: [] });
// The panel unmounts on an empty canvas. Remember the last saved selection when going to pick a target.
const last = new Map<string, { set: string; icon: string }>();
const current = (loc: IconLocation) => getDesign().cwd === loc.cwd && getDesign().file?.id === loc.file && getDesign().scrub === undefined;

function Drawing({ d, style, size = 24 }: { d: IconDrawing; style: IconStyle; size?: number }) {
  return <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={style.ink} strokeWidth={style.weight} strokeLinecap={style.cap} strokeLinejoin={style.cap === "round" ? "round" : "bevel"}>
    {d.accent && style.color !== "none" && <path d={d.accent} fill={style.color} fillRule="evenodd" stroke="none" />}
    <path d={d.ink} />
  </svg>;
}

export function IconSets() {
  const cwd = useDesign((s) => s.cwd);
  const file = useDesign((s) => s.file?.id);
  const old = useDesign((s) => s.scrub !== undefined || s.mock);
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.getElementById("ld-icons-host")), []);
  if (!cwd || !file || old || !host) return <div className="ld-is">Open the current version of a design to work with its icons. <button onClick={() => showPanelTab("design")}>Back to Design</button></div>;
  return <Workspace key={JSON.stringify([cwd, file])} loc={{ cwd, file }} host={host} />;
}

function Workspace({ loc, host }: { loc: IconLocation; host: HTMLElement }) {
  const key = JSON.stringify([loc.cwd, loc.file]);
  const shown = useTabShown();
  const providers = useEngine((s) => s.providers);
  const threadId = useDesign((s) => s.threadId);
  const preferred = useEngine((s) => {
    const thread = s.threads.find((t) => t.id === threadId);
    return thread ? threadModel(thread, s.agents, s.providers) : startOf(s.settings, s.providers)?.agent.slice(1);
  });
  const models = useMemo(() => allModels(providers.filter((p) => p.id !== "demo" && p.signedIn !== false)), [providers]);
  const [initial] = useState(() => iconStart(loc));
  const [idea, setIdea] = useState(!!initial);
  const [chosen, choose] = useState(initial?.model ?? "");
  const model = chosen || (models.some((m) => m.ref === preferred) ? preferred! : "");
  const [sets, setList] = useState<IconSummary[]>([]);
  const [source, setSource] = useState<IconSource>();
  const [set, edit] = useState<IconSet>(() => initial ? { ...blank(), title: initial.title, style: ideaStyle(initial.text) } : blank());
  const [pick, focus] = useState(0);
  const [checks, check] = useState<string[]>([]);
  const [size, resize] = useState(56);
  const [mode, inspect] = useState("Artwork");
  const [subjects, name] = useState("");
  const [description, describe] = useState(initial?.text ?? "");
  const [redraw, revise] = useState(false);
  const [drafts, stage] = useState<IconDrawing[]>([]);
  const [skip, exclude] = useState<string[]>([]);
  const [inspecting, setInspecting] = useState(false);
  const kept = drafts.filter((d) => !skip.includes(d.id));
  const board = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const [manual, paste] = useState(false);
  const [reply, answer] = useState("");
  const [error, fail] = useState("");
  const [busy, wait] = useState("");
  const [dark, theme] = useState(false);
  const [preview, see] = useState<(RpcResult<"icons.preview"> & { frame: string; base: string; node?: string })>();
  const call = useRef("");
  const serial = useRef(0);
  const svgFile = useRef<HTMLInputElement>(null);
  const sel = useDesign((s) => s.sel);
  const frames = useDesign((s) => s.file?.frames);
  const frame = frames?.find((f) => f.id === (sel.length === 1 ? sel[0].frame : undefined));
  const frameBase = useDesign((s) => frame && s.revs[frame.id]);
  const assetBase = useDesign((s) => s.base);
  const node = useDesign((s) => s.node);
  const at = sel[0]?.node;
  const svgPicked = !!at && node?.id === at && node.tag.toLowerCase() === "svg";
  const master = set.icons[pick];
  const icon = master && iconCurrent(master);
  const refs = set.anchors.map((a) => set.icons.find((x) => x.id === a.id)!.versions[a.at]);
  const dirty = source && (source.set.title !== set.title || source.set.style !== set.style);
  const pinned = icon && refs.some((x) => x === icon);
  const locked = !!busy || drafts.length > 0 || !!preview;
  const style = set.style;
  const faint = useMemo(() => drafts.filter((d) => faintAccent(d, style)).map((d) => iconName(d.id)), [drafts, style]);
  const change = (s: Partial<IconStyle>) => edit({ ...set, style: { ...style, ...s } });
  const batch = set.icons.filter((x) => !checks.length || checks.includes(x.id)).map(iconCurrent);
  const chooseIcon = (i: number) => { focus(i); revise(false); inspect("Artwork"); fail(""); };
  useEffect(() => {
    if (drafts.length || preview) {
      scroll.current?.scrollTo(0, 0);
      setInspecting(false);
    }
    exclude([]);
  }, [drafts, preview]);

  function stop() {
    const id = call.current;
    call.current = "";
    if (id) void rpc("icons.stop", { call: id }).catch(() => {});
  }
  function open(src?: IconSource) {
    setIdea(false);
    setSource(src);
    edit(src?.set ?? blank());
    const previous = last.get(key);
    chooseIcon(src && src.id === previous?.set ? Math.max(0, src.set.icons.findIndex((m) => m.id === previous.icon)) : 0);
    check([]);
    name("");
    describe("");
    stage([]);
    paste(false);
    answer("");
    see(undefined);
  }
  async function load(id: string) {
    const token = ++serial.current;
    wait("Opening");
    try {
      const next = id ? await rpc("icons.read", { ...loc, id }) : undefined;
      if (serial.current === token) open(next);
    } catch (e) { fail(message(e)); }
    finally { if (serial.current === token) wait(""); }
  }
  useEffect(() => {
    let live = true;
    // Wait for the mount to stick before consuming the one-shot request, including React's development remount.
    if (initial) void Promise.resolve().then(() => {
      if (live && takeIconStart(loc)) void draw("model");
    });
    void rpc("icons.list", loc).then((list) => {
      if (!live) return;
      setList(list);
      const first = list.find((x) => !x.error && x.id === last.get(key)?.set) ?? list.find((x) => !x.error);
      if (first && !serial.current) void load(first.id);
    }, (e) => live && fail(message(e)));
    return () => { live = false; stop(); };
  }, []);
  useEffect(() => {
    if (source && icon) last.set(key, { set: source.id, icon: icon.id });
  }, [key, source, icon]);
  useEffect(() => onStream((e) => {
    if (e.type !== "canvas.changed" || e.frame || e.cwd !== loc.cwd || e.file !== loc.file) return;
    void rpc("icons.list", loc).then(setList, () => {});
    if (!source || busy) return;
    const token = serial.current;
    void rpc("icons.read", { ...loc, id: source.id }).then((fresh) => {
      if (serial.current !== token || fresh.rev === source.rev) return;
      if (dirty || drafts.length || preview) return fail("This set changed. Reopen it before saving.");
      setSource(fresh);
      edit(fresh.set);
      focus((i) => Math.min(fresh.set.icons.length - 1, i));
    }, () => fail("This set has changed or moved. Reopen it to continue."));
  }), [source, busy, dirty, drafts, preview]);
  async function save(next: IconSet, index = pick, added: string[] = []) {
    if (busy || !current(loc)) return;
    const token = ++serial.current;
    wait("Saving");
    fail("");
    try {
      const previous = source && { id: source.id, rev: source.rev };
      const saved = await rpc("icons.save", { ...loc, set: next, previous });
      if (!current(loc) || token !== serial.current) return;
      if (source && saved.rev !== source.rev) {
        const id = saved.id;
        const restore = async (before: IconSource, after: IconSource) => {
          await rpc("icons.save", { ...loc, previous: { id, rev: before.rev }, set: after.set });
        };
        design.record({ label: "Change icon set", undo: () => restore(saved, source), redo: () => restore(source, saved) });
      }
      setSource(saved);
      edit(saved.set);
      chooseIcon(index);
      setList(await rpc("icons.list", loc));
      if (drafts.length) {
        setIdea(false);
        check(added);
        stage([]);
        name(skip.join(", "));
        describe("");
        answer("");
        paste(false);
      }
    } catch (e) { fail(message(e)); }
    finally { wait(""); }
  }

  function request(): IconBrief {
    const ids = redraw && icon ? [icon.id] : subjects.split(/[,\n]/).filter((x) => x.trim()).map(iconSlug);
    if (!set.title.trim()) throw new Error("Name the icon set first.");
    if (idea) return { subjects: [], description, style, references: [], idea: true };
    if (!redraw && ids.some((id) => set.icons.some((m) => id === m.id))) throw new Error("That name is taken. Select the icon and choose Redraw.");
    if (!redraw && set.icons.length + ids.length > iconLimits.icons) throw new Error("Start another set. This one would exceed 120 icons.");
    if (redraw && master.versions.length >= iconLimits.versions) throw new Error("This icon already has 12 versions.");
    return { subjects: ids, description, style, references: refs.filter((x) => !redraw || x.id !== icon.id), ...(redraw ? { redraw: icon } : {}) };
  }
  async function draw(how: "model" | "copy" | "paste") {
    if (busy || !current(loc)) return;
    fail("");
    try {
      const brief = request();
      const prompt = iconPrompt(brief);
      if (how === "copy") return void copy(prompt);
      const token = ++serial.current;
      call.current = crypto.randomUUID();
      wait("Drawing");
      const data = how === "paste" ? iconReply(reply, brief.subjects, brief.idea ? brief.description : undefined) : await rpc("icons.draw", { ...loc, brief, call: call.current, model });
      if (token !== serial.current || !call.current || !current(loc)) return;
      if (redraw && master.versions.some((v) => v.ink === data[0].ink && v.accent === data[0].accent)) throw new Error("That version already exists. Describe what to change.");
      stage(data);
    } catch (e) { fail(message(e)); }
    finally { wait(""); call.current = ""; }
  }
  function keep() {
    if (redraw) {
      const icons = set.icons.map((m, i) => i === pick ? { ...m, at: m.versions.length, versions: [...m.versions, ...drafts] } : m);
      return void save({ ...set, icons });
    }
    if (!kept.length) return;
    const icons = [...set.icons, ...kept.map((d) => ({ id: d.id, at: 0, versions: [d] }))];
    const anchors = set.icons.length ? set.anchors : icons.slice(0, 3).map(({ id, at }) => ({ id, at }));
    void save({ ...set, icons, anchors }, set.icons.length, kept.map((x) => x.id));
  }
  function bring(html: string, id: string) {
    try {
      const value = importIcon(html, id);
      if (set.icons.some((x) => x.id === id)) throw new Error("That icon name is already in this set.");
      if (!set.icons.length) edit({ ...set, style: value.style });
      fail(""); revise(false); stage([value.drawing]);
    } catch (e) { fail(message(e)); }
  }
  async function place() {
    if (!frame || !frameBase || !current(loc)) return;
    fail("");
    wait("Opening");
    try {
      if (!preview) {
        const p = await rpc("icons.preview", { ...loc, frame: frame.id, base: frameBase, node: at, drawing: icon, style, size: size === 56 ? 24 : size });
        see({ ...p, frame: frame.id, base: frameBase, node: at });
      } else {
        if (preview.frame !== frame.id || preview.base !== frameBase || preview.node !== at) throw new Error("The target changed. Preview it again.");
        const r = await design.apply(frame.id, [preview.op], { base: preview.base, own: true });
        if (!r?.ok) throw new Error(r?.error || "The frame is no longer available.");
        if (!current(loc)) return;
        design.select([{ frame: frame.id, node: preview.layer }]);
        see(undefined);
        showPanelTab("design");
        toast("Placed " + iconName(icon.id), { description: "Undo to restore the frame." });
      }
    } catch (e) { fail(message(e)); see(undefined); }
    finally { wait(""); }
  }

  const gallery = <Over plain open={shown} boxRef={board} className="ld-is ld-is-board" data-ld-ui data-inspecting={inspecting || undefined}>
    <div className="is-line">
      <button onClick={() => openPanelTab("design")}><I.back />Canvas</button>
      <button className="is-narrow" onClick={() => setInspecting(true)}>Inspector</button>
      <Select name="Open icon set" width={196} align="start" disabled={locked || !!dirty} options={[{ value: "", label: "New set" }, ...sets.map((x) => ({ value: x.id, label: x.title, hint: x.error, end: x.error ? undefined : String(x.count), disabled: !!x.error }))]} value={source?.id ?? ""} onValueChange={(v) => void load(v)} />
      <button onClick={() => void load("")} disabled={locked || !!dirty}><I.plus />New set</button>
      <span className="lc-grow" />
      {icon && <button disabled={locked} onClick={() => downloadIcons((iconSlug(set.title) || "icons") + ".zip", iconZip(batch, style))}><I.download />Export {batch.length} · ZIP</button>}
    </div>
    <div className="is-scroll" ref={scroll}>
      {preview && frame ? <div className="is-preview">
        <h2>{frame.name} · Preview</h2>
        <p>Scroll to inspect the frame at actual size. Scripts are paused.</p>
        <iframe sandbox="" title="Icon in frame" width={frame.w} height={frame.h} srcDoc={noScripts(preview.html).replace(/<head\b[^>]*>/i, (h) => h + (assetBase ? '<base href="' + assetBase.replace(/\/?$/, "/") + 'frames/">' : "") + '<style>[data-l="' + preview.layer + '"]{outline:1px dashed #458aff;outline-offset:3px}</style>')} />
      </div> : <div className="is-sheet">
        <div className="is-line">
          <input aria-label="Set name" maxLength={80} disabled={locked} className="is-title" value={set.title} onFocus={(e) => e.target.select()} onChange={(e) => edit({ ...set, title: e.target.value })} />
          {icon && <span>{set.icons.length} {set.icons.length === 1 ? "icon" : "icons"}</span>}
          <span className="lc-grow" />
          <button onClick={() => theme(!dark)}>{dark ? "Light background" : "Dark background"}</button>
        </div>
        {drafts.length ? <div className="is-review">
          <h2>{redraw ? "Compare versions" : "Review additions"}</h2>
          {!!faint.length && <small>Check the accent at 16 px. It may disappear on {faint.join(", ")}.</small>}
          <div className="is-grid" data-night={dark || undefined}>
            {(redraw ? [icon, ...drafts] : drafts).map((x, i) => <div className="is-cell is-tile" key={i}>
              {drafts.length > 1 && <input type="checkbox" aria-label={"Keep " + x.id} checked={!skip.includes(x.id)} disabled={!!busy} onChange={(e) => exclude(e.target.checked ? skip.filter((id) => id !== x.id) : [...skip, x.id])} />}
              <Drawing d={x} style={style} size={56} /><Drawing d={x} style={style} size={16} />
              {redraw ? i ? "New" : "Current" : iconName(x.id)}
            </div>)}
          </div>
          <div className="is-line"><button disabled={!!busy} onClick={() => { stage([]); fail(""); }}>Discard</button><button className="is-go" disabled={!!busy || !kept.length} onClick={keep}>{redraw ? "Keep new version" : "Keep " + kept.length + (kept.length === 1 ? " icon" : " icons")}</button></div>
        </div> : null}
        {icon ? <>
          <div className="is-grid" data-night={dark || undefined}>
            {set.icons.map((m, i) => <div className="is-cell" key={m.id}>
              <button className="is-tile" aria-pressed={i === pick} disabled={locked} onClick={() => chooseIcon(i)}>
                <Drawing style={style} d={iconCurrent(m)} size={size} /><span>{iconName(m.id)}</span>
              </button>
              <input type="checkbox" aria-label={"Export " + m.id} checked={checks.includes(m.id)} onChange={(e) => check(e.target.checked ? [...checks, m.id] : checks.filter((id) => id !== m.id))} />
            </div>)}
          </div>
          <div className="is-line"><span>24 × 24 grid</span>{!!checks.length && <button onClick={() => check([])}>Clear selection</button>}<span className="lc-grow" />{[16,20,24,32,56].map((n) => <button key={n} aria-pressed={size === n} onClick={() => resize(n)}>{n} px</button>)}</div>
        </> : !drafts.length && idea ? <div className="is-empty">
          <I.blocks size={36} /><h2>{busy === "Drawing" ? "Drawing your icon set…" : "Describe your icon set"}</h2>
          <p>{description}</p>
          <button disabled={locked} onClick={() => { setIdea(false); describe(""); fail(""); }}>Enter individual names</button>
        </div> : !drafts.length && <div className="is-empty">
          <I.blocks size={36} /><h2>What icons do you need?</h2>
          <p>Start with a few subjects. The first three you keep become references for the next batch.</p>
          {["Sailboat, lighthouse, anchor", "Sun, cloud, rain", "Inbox, archive, send"].map((x) => <button key={x} disabled={locked} onClick={() => name(x)}>{x}</button>)}
        </div>}
      </div>}
    </div>
    {error && <div className="is-line is-error" role="alert">{error}{source && <button disabled={!!busy} onClick={() => void load(source.id)}>Reopen</button>}</div>}
    {!drafts.length && !preview && <form className="is-compose" onSubmit={(e) => { e.preventDefault(); void draw("model"); }}>
      {!idea && (redraw ? <div className="is-line"><strong>Redraw {iconName(icon.id)}</strong><button type="button" disabled={locked} onClick={() => revise(false)}>Cancel</button></div> :
        <input aria-label="Icon subjects" placeholder="Up to 12 icon names, separated by commas" disabled={locked} value={subjects} maxLength={480} onChange={(e) => name(e.target.value)} />)}
      <input aria-label="Drawing guidance" disabled={locked} maxLength={600} value={description} onChange={(e) => { describe(e.target.value); if (idea) change({ ...ideaStyle(e.target.value), ink: style.ink }); }} placeholder={idea ? "Describe up to 12 icons" : redraw ? "What should change?" : "Style and details, optional"} />
      {manual && <div className="is-line"><button type="button" onClick={() => void draw("copy")}>Copy brief</button><textarea aria-label="Model JSON" value={reply} onChange={(e) => answer(e.target.value)} placeholder="Paste model JSON" /><button type="button" disabled={locked} onClick={() => void draw("paste")}>Review</button></div>}
      <div className="is-line">
        <Select name="Icon model" width={196} align="start" disabled={locked} placeholder="Choose a model" options={models.map((m) => ({ value: m.ref, label: m.label, group: m.provider }))} value={model} onValueChange={choose} />
        <button type="button" title="Copy a model brief or paste a reply" aria-pressed={manual} onClick={() => paste(!manual)}><I.code />Brief</button>
        <span className="lc-grow" />
        {busy === "Drawing" ? <button type="button" onClick={stop}><I.stop />Stop</button> : <button className="is-go" disabled={locked || !model || (idea ? !description.trim() : !redraw && !subjects.trim())}>{redraw ? "Redraw" : "Draw icons"}</button>}
      </div>
      <small aria-live="polite">{busy === "Drawing" ? "Drawing icons…" : "Sends names, guidance, style and reference paths to the selected model. Normal usage applies."}</small>
    </form>}
    <Fades of={board} />
  </Over>;

  return <>
    {createPortal(gallery, host)}
    <div className="ld-is ld-is-panel">
      <button className="is-narrow" onClick={() => setInspecting(false)}><I.back />Back to icons</button>
      {icon && <>
        <div className="is-line"><h2>{iconName(icon.id)}</h2><span className="lc-grow" /><button disabled={locked} onClick={() => { revise(true); describe(""); }}>Redraw</button></div>
        <div className="is-line">{["Artwork","Outline","SVG"].map((m) => <button key={m} aria-pressed={mode === m} onClick={() => inspect(m)}>{m}</button>)}</div>
        <div className="is-zoom" data-night={dark || undefined}>{mode === "SVG" ? <pre>{iconSvg(icon, style)}</pre> : <Drawing d={icon} style={mode === "Outline" ? { ...style, color: "none" } : style} size={144} />}</div>
        <div className="is-sizes" data-night={dark || undefined}>{[16,20,24,32].map((n) => <span key={n}><Drawing d={icon} style={style} size={n} />{n} px</span>)}</div>
        <strong>Versions</strong>
        <div className="is-line is-versions">{master.versions.map((v, i) => <button key={i} aria-label={"Use version " + (i+1)} aria-pressed={i === master.at} disabled={locked} onClick={() => void save({ ...set, icons: set.icons.map((x) => x === master ? { ...x, at: i } : x) })}><Drawing d={v} style={style} size={32} /></button>)}</div>
      </>}
      <strong>Set style</strong>
      <label>Stroke <input disabled={locked} type="range" min={1} max={2} step={.25} value={style.weight} onChange={(e) => change({ weight: Number(e.target.value) })} /><span>{point(style.weight)} px</span></label>
      <label>Ink <input type="color" disabled={locked} value={style.ink} onChange={(e) => change({ ink: e.target.value })} />{style.ink}</label>
      <div className="is-line">Accent {tones.map((t, i) => <button key={t} disabled={locked} aria-label={["Sky","Mint","Apricot","Coral","Lilac","No fill"][i]} className="is-swatch" aria-pressed={style.color === t} style={{ backgroundColor: t === "none" ? "transparent" : t }} onClick={() => change({ color: t })}>{t === "none" && "/"}</button>)}</div>
      <div className="is-line">Ends {(["round","square"] as const).map((cap) => <button key={cap} disabled={locked} aria-pressed={style.cap === cap} onClick={() => change({ cap })}>{cap === "round" ? "Round" : "Square"}</button>)}</div>
      {dirty && <div className="is-line"><button className="is-go" disabled={locked} onClick={() => void save(set)}>Save changes</button><button disabled={locked} onClick={() => edit(source.set)}>Reset</button></div>}
      <strong>References · {refs.length} of 3</strong>
      <div className="is-line">{refs.map((x) => <button key={x.id} title={"Remove " + x.id} aria-label={"Remove reference " + x.id} disabled={locked} onClick={() => void save({ ...set, anchors: set.anchors.filter((a) => a.id !== x.id) })}><Drawing d={x} style={style} /><I.close size={12} /></button>)}
        {icon && !pinned && <button disabled={locked || (refs.length >= 3 && !refs.some((x) => x.id === icon.id))} onClick={() => void save({ ...set, anchors: [...set.anchors.filter((x) => x.id !== icon.id), { id: icon.id, at: master.at }] })}><I.pin />Pin</button>}
      </div>
      <input ref={svgFile} hidden type="file" accept=".svg" onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file && file.size <= 16000) void file.text().then((html) => bring(html, iconSlug(file.name.replace(/\.svg$/i, ""))), (e) => fail(message(e)));
        else if (file) fail("Choose an SVG up to 16 KB.");
      }} />
      <div className="is-line"><button disabled={locked} onClick={() => svgFile.current?.click()}>Import SVG</button>{svgPicked && <button disabled={locked} onClick={() => bring(node!.html, iconSlug(node!.name))}>Use selected SVG</button>}</div>
      {!icon && <p>Import a 24 × 24 SVG with simple outline paths. Review it before keeping it.</p>}
      {icon && <div className="is-actions">
        <div className="is-line"><button onClick={() => void copy(iconSvg(icon, style))}>Copy SVG</button><button onClick={() => void copy(toJsx(iconSvg(icon, style)))}>Copy JSX</button><button onClick={() => downloadIcons(icon.id + ".svg", iconSvg(icon, style))}><I.download />SVG</button></div>
        {frame?.kind === "drawn" && !frame.missing && frameBase ? <>
          <small>{svgPicked ? "Replace SVG" : "Insert icon"} · {frame.name}{at && node?.id === at ? " / " + node.name : ""}</small>
          <button disabled={!!busy || !!drafts.length} className="is-go" onClick={() => void place()}>{preview ? svgPicked ? "Replace SVG" : "Place in frame" : "Preview in frame"}</button>
          {preview && <button onClick={() => see(undefined)}>Back to set</button>}
        </> : <button onClick={() => openPanelTab("design")}>Pick a drawn frame on the canvas</button>}
      </div>}
    </div>
  </>;
}
