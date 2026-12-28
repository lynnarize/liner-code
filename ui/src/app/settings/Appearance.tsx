/*
  Settings › Appearance: the look of the app, with a small window on top that shows it as it is now (LookPreview.tsx). Looks live in this window
  (look.ts, localStorage) and apply at once; look.ts LOOK_DEFAULT is what each goes back to. Your own pictures are in Backgrounds.tsx, and your own themes
  are a page inside this one (Themes.tsx).
*/
import { useContext, type ReactNode } from "react";
import { carryOnOn, type BotFace as Face } from "@contracts";
import { BotFace } from "../bots/Face";
import type { FaceStyle } from "../bots/faces";
import { bridge } from "../bridge";
import { CANVASES, canvasOf, setCanvas, type Canvas } from "../canvas";
import { openBehindHome } from "../Dots";
import { CONTRAST_MAX, CONTRAST_MIN, contrastOf, DESK_MAX, deskShow, homeInOf, homeOf, lessGlass, LOOK_DEFAULT, seeThrough, sideOf, useLook, type BehindHome, type DesignsWhere, type Glass, type HomeIn, type Look, type Motion } from "../look";
import { ACCENTS, ACTIONS } from "../look-choices";
import * as os from "../os";
import { readThemes } from "../themes";
import { UnfoldRows } from "../ui";
import { AppIconPicker } from "./AppIconPicker";
import { Backgrounds, OwnPictureRow } from "./Backgrounds";
import { LookPreview, Sea } from "./LookPreview";
import { ActionRow, ChoiceRow, FactRow, OpenRow, Picture, PictureName, PictureTile, PictureTiles, Row, SearchIn, Section, SettingSwitch, SwitchRow, type RowProps } from "./parts";
import { THEMES_PAGE } from "./places";
import { Themes } from "./Themes";
import "./appearance.css";

/** Bots' faces drawn each way, on the same four: the black and white one, a blue, a teal and a purple. */
const FACE_SAMPLES: Face[] = [
  { shape: "ghost", tint: "ink" },
  { shape: "squircle", tint: "navy" },
  { shape: "triangle", tint: "teal" },
  { shape: "octopus", tint: "plum" },
];
const FACES: { value: FaceStyle; label: string }[] = [
  { value: "matrix", label: "Matrix" },
  { value: "sticker", label: "Sticker" },
  { value: "flat", label: "Flat" },
];
/** Where the faces come from: their shapes, their eyes and how they move are bloub's own (bots/bloub). */
const BLOUB = "https://github.com/meowsora/bloub";

/** A window drawn small in a look's own colours: the left tab with three lines in it, the sheet, and a box on it. */
function Mini({ c, half }: { c: Pick<Canvas, "tab" | "sheet" | "card" | "line">; half?: boolean }) {
  return (
    <span className="lc-lkm" data-half={half || undefined} style={{ background: c.tab, color: c.line }}>
      <span className="lc-lkm-lines" />
      <span className="lc-lkm-sheet" style={{ background: c.sheet }}>
        <span className="lc-lkm-box" style={{ background: c.card }} />
      </span>
    </span>
  );
}

const HOMES: { value: BehindHome; label: string; picture?: ReactNode }[] = [
  { value: "none", label: "Nothing" },
  { value: "sea", label: "The sea", picture: <Sea /> },
  { value: "dots", label: "Your dots", picture: <span className="lc-lkm-word">LINER</span> },
];
const GLASSES: { value: Glass; label: string }[] = [
  { value: "clear", label: "Clear" },
  { value: "tinted", label: "Tinted" },
  { value: "solid", label: "Solid" },
];

/** Round colours to pick from, the last a colour of your own: picked, it stands beside them, and a press on the + changes it. */
function Swatches({ label, colours, value, own, first, onPick, onOwn }: { label: string; colours: { id: string; name: string; color: string }[]; value: string; own?: string; /** What the system's colour picker opens on. */ first: string; onPick: (id: string) => void; onOwn: (colour: string) => void }) {
  return (
    <span className="lc-swatches" role="radiogroup" aria-label={label}>
      {[...colours, ...(own ? [{ id: "own", name: "Your own colour", color: own }] : [])].map((c) => (
        <button key={c.id} type="button" role="radio" aria-checked={value === c.id} aria-label={c.name} title={c.name} className="lc-swatch l-focus" data-on={value === c.id || undefined} style={{ background: c.color }} onClick={() => onPick(c.id)} />
      ))}
      <label className="lc-swatch lc-swatch-add l-focus-within" title="A colour of your own. Liner keeps the words on it easy to read.">
        <input type="color" aria-label={`A colour of your own for ${label.toLowerCase()}`} value={own ?? first} onChange={(e) => onOwn(e.target.value)} />
      </label>
    </span>
  );
}

/** A slider's row: the bar filled up to the knob, and the value beside it. */
function SliderRow({ value, min, max, step, unit, onChange, ...row }: Omit<RowProps, "children" | "below"> & { value: number; min: number; max: number; step: number; unit: string; onChange: (value: number) => void }) {
  return (
    <Row {...row}>
      <input type="range" className="lc-st-range" min={min} max={max} step={step} value={value} aria-label={typeof row.title === "string" ? row.title : undefined} aria-valuetext={`${value}${unit}`} style={{ "--p": (value - min) / (max - min) } as React.CSSProperties} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="lc-st-rangev">
        {value}
        {unit}
      </span>
    </Row>
  );
}

export function Appearance({ look, set, open, onOpen }: { look: Look; set: (p: Partial<Look>) => void; open: string | null; onOpen: (id: string | null) => void }) {
  // The canvases are the shown look's, so this page is drawn again when the system turns light or dark under Look's System.
  useLook();
  const searching = useContext(SearchIn);
  if (open === THEMES_PAGE) return <Themes look={look} set={set} />;
  // One of your themes holds the mode, the canvas and the highlights; choosing any of them goes back to Liner's own.
  const own = look.custom ? readThemes().find((t) => t.id === look.custom) : undefined;
  const side = sideOf(look);
  const [light, dark] = [canvasOf(look, "light"), canvasOf(look, "dark")];
  /** The way back for a part of the look that isn't as the app starts. */
  const back = <K extends keyof Look>(key: K, now: unknown = look[key], first: unknown = LOOK_DEFAULT[key]) => (now === first ? undefined : () => set({ [key]: LOOK_DEFAULT[key] } as Partial<Look>));
  const home = homeOf(look);
  const behind = look.background ?? "none";
  const onDesk = behind === "desktop" && seeThrough();
  const onPicture = behind !== "none" && behind !== "desktop";
  return (
    <>
      {!searching && <LookPreview look={look} />}
      <Section title="Theme" anchor="theme">
        <Picture className="lc-st-pics2">
          <div>
            <PictureName>Look</PictureName>
            <PictureTiles label="Look" columns={3}>
              <PictureTile label="Light" on={!own && look.theme === "light"} onPick={() => set({ theme: "light", custom: undefined })} height={66}>
                <Mini c={light} />
              </PictureTile>
              <PictureTile label="Dark" on={!own && look.theme === "dark"} onPick={() => set({ theme: "dark", custom: undefined })} height={66}>
                <Mini c={dark} />
              </PictureTile>
              <PictureTile label="System" on={!own && look.theme === "system"} onPick={() => set({ theme: "system", custom: undefined })} height={66} title={`As ${os.windows ? "Windows" : "the Mac"} is set`}>
                <Mini c={light} />
                <Mini c={dark} half />
              </PictureTile>
            </PictureTiles>
          </div>
          <div>
            <PictureName>Canvas</PictureName>
            <PictureTiles label="Canvas" columns={4}>
              {CANVASES[side].map((c) => (
                <PictureTile key={c.id} label={c.name} on={!own && canvasOf(look, side).id === c.id} onPick={() => set({ canvas: setCanvas(look, side, c.id), custom: undefined })} height={66}>
                  <Mini c={c} />
                </PictureTile>
              ))}
            </PictureTiles>
          </div>
        </Picture>
        <Row title="Highlights" note="Links and what is picked." words="accent colour color" back={own || look.accent === LOOK_DEFAULT.accent ? undefined : () => set({ accent: LOOK_DEFAULT.accent })}>
          <Swatches label="Highlights" colours={ACCENTS} value={own ? "" : look.accent} own={look.accentColor} first="#2f7ae5" onPick={(accent) => set({ accent, custom: undefined })} onOwn={(accentColor) => set({ accent: "own", accentColor, custom: undefined })} />
        </Row>
        <Row title="Main buttons" note="Send, and the one main action." words="action primary colour color red ink" back={back("action")}>
          <Swatches label="Main buttons" colours={ACTIONS.map((a) => ({ id: a.id, name: a.label, color: a.color }))} value={look.action} own={look.actionColor} first="#e5484d" onPick={(action) => set({ action: action as Look["action"] })} onOwn={(actionColor) => set({ action: "own", actionColor })} />
        </Row>
        <SliderRow title="Text contrast" note="Softer or stronger words." words="ink readable" min={CONTRAST_MIN} max={CONTRAST_MAX} step={5} unit="%" value={contrastOf(look)} onChange={(contrast) => set({ contrast: contrast === 100 ? undefined : contrast })} back={contrastOf(look) === 100 ? undefined : () => set({ contrast: undefined })} />
        <OpenRow title="Your themes" note={own ? "It sets the look, canvas and highlights now." : "Make one, or bring one from VS Code."} to={THEMES_PAGE} value={own ? own.name : "Liner"} onOpen={() => onOpen(THEMES_PAGE)} />
      </Section>
      <Section title="Background" anchor="background">
        <Picture>
          <div className="lc-st-pics2" data-even>
            <div>
              <PictureName>Behind Home</PictureName>
              <PictureTiles label="Behind Home" columns={3}>
                {HOMES.map((h) => (
                  <PictureTile key={h.value} label={h.label} on={home === h.value} onPick={() => set({ home: h.value })} height={74}>
                    {h.picture}
                  </PictureTile>
                ))}
              </PictureTiles>
            </div>
            <div>
              <PictureName>Message box</PictureName>
              <PictureTiles label="Message box" columns={3}>
                {GLASSES.map((g) => (
                  <PictureTile key={g.value} label={g.label} on={look.composer === g.value} onPick={() => set({ composer: g.value })} height={74}>
                    <span className="lc-lkm-glass" data-glass={g.value}>
                      <i />
                    </span>
                  </PictureTile>
                ))}
              </PictureTiles>
            </div>
          </div>
          <PictureName>Behind the work</PictureName>
          <Backgrounds value={behind} onPick={(background) => set({ background })} />
        </Picture>
        {/* What each pick needs set, under the pictures: it unrolls as the pick is made, and folds away with it. */}
        <UnfoldRows className="lc-st-unrows">
          {home !== "none" && <ChoiceRow<HomeIn> key="in" title="Behind Home shows in" note="The other look has plain paper." words="shows in dark only light only both sea dots" value={homeInOf(look)} options={[{ value: "both", label: "Both looks" }, { value: "dark", label: "Dark only" }, { value: "light", label: "Light only" }]} onPick={(homeIn) => set({ homeIn })} back={homeInOf(look) === "both" ? undefined : () => set({ homeIn: undefined })} />}
          {home === "dots" && <ActionRow key="dots" title="Your dots" note="Their picture, colour and motion." words="dot halftone mosaic pixel wallpaper" action="Set on Home" onAct={openBehindHome} />}
          {onDesk && lessGlass() && <FactRow key="solid" title="The window stays solid" note={<span className="lc-st-whole">Reduce transparency is on in System Settings › Accessibility › Display. Turn it off to see the desktop.</span>} />}
          {onDesk && <SliderRow key="desk-show" title="Shows through" note="How much of the desktop comes through." words="desktop see-through transparent" min={15} max={DESK_MAX * 100} step={5} unit="%" value={Math.round(deskShow(look) * 100)} onChange={(v) => set({ bgShow: v / 100 })} back={look.bgShow === undefined ? undefined : () => set({ bgShow: undefined })} />}
          {onDesk && <SwitchRow key="frost" title="Blur the desktop" note="Uses more of the graphics card." checked={look.bgFrost === true} onChange={(bgFrost) => set({ bgFrost })} back={look.bgFrost ? () => set({ bgFrost: undefined }) : undefined} />}
          {onPicture && <SliderRow key="blur" title="Blur" note="Softer keeps the eye on the work." words="background picture wallpaper" min={8} max={48} step={2} unit="px" value={look.bgBlur ?? 28} onChange={(bgBlur) => set({ bgBlur })} back={look.bgBlur === undefined ? undefined : () => set({ bgBlur: undefined })} />}
          {onPicture && <SliderRow key="show" title="Shows through" note="How much of the picture comes through." words="background picture wallpaper" min={15} max={75} step={5} unit="%" value={Math.round((look.bgShow ?? 0.45) * 100)} onChange={(v) => set({ bgShow: v / 100 })} back={look.bgShow === undefined ? undefined : () => set({ bgShow: undefined })} />}
        </UnfoldRows>
        <OwnPictureRow value={behind} onPick={(background) => set({ background })} />
      </Section>
      <Section title="Bot faces" anchor="faces">
        <Picture>
          <PictureTiles label="Bot faces" columns={3}>
            {FACES.map((f) => (
              <PictureTile key={f.value} label={f.label} on={look.faces === f.value} onPick={() => set({ faces: f.value })} height={104}>
                <span className="lc-lkm-faces">
                  {FACE_SAMPLES.map((x) => (
                    <BotFace key={x.shape} face={x} drawn={f.value} size={36} />
                  ))}
                </span>
              </PictureTile>
            ))}
          </PictureTiles>
          <p className="lc-lkm-thanks">
            Faces by{" "}
            <button type="button" className="l-focus" title={BLOUB} onClick={() => bridge.openExternal(BLOUB)}>
              bloub
            </button>
            , with thanks to MeowSora.
          </p>
        </Picture>
        <SwitchRow title="Faces move" note="They blink, think and look up." words="animation" checked={look.facesMove} onChange={(facesMove) => set({ facesMove })} back={back("facesMove")} />
        <SwitchRow title="Border around faces" note="In the bot’s own colour." words="square around" checked={look.facesBox} onChange={(facesBox) => set({ facesBox })} back={back("facesBox")} />
      </Section>
      <Section title="Layout" anchor="layout">
        <ChoiceRow<Motion> title="Motion" note="How much moves." words="animation animations slide fade reduce" value={look.motion} options={[{ value: "full", label: "Full", hint: "Every view slides in" }, { value: "quick", label: "Quick", hint: "A view you open is there at once" }]} onPick={(motion) => set({ motion })} back={back("motion")} />
        <ChoiceRow<DesignsWhere> title="Designs open" note="Beside the chat, or in it." words="pages html panel inline" value={look.designs} options={[{ value: "panel", label: "Beside the chat" }, { value: "chat", label: "In the chat" }]} onPick={(designs) => set({ designs })} back={back("designs")} />
        <SwitchRow title="Bring the panel up" note={look.designs === "chat" ? "Only with designs beside the chat." : "When an agent shows a design."} words="designs pages open" checked={look.designsAuto} disabled={look.designs === "chat"} off={look.designs === "chat"} onChange={(designsAuto) => set({ designsAuto })} back={back("designsAuto")} />
        <SwitchRow title="Pull request under the box" note="How it stands, one press away." words="pr message box" checked={look.underFacts !== false} onChange={(on) => set({ underFacts: on })} back={look.underFacts === false ? () => set({ underFacts: undefined }) : undefined} />
        {/* Off, Home has no offer, the sidebar's Folders menu no Carry on row, and nothing looks for work to carry on (CarryOn.tsx is not mounted). It is the engine's, so it holds in every window. */}
        <SettingSwitch title="Import offer on Home" note="Sessions from your other tools." words="carry on pick up recent" keys="carryOn" read={carryOnOn} />
        <AppIconPicker />
      </Section>
    </>
  );
}
