/*
  Settings › Appearance: the look of the app. Looks live in this window (look.ts, localStorage) and apply at once. Your own
  pictures are in Backgrounds.tsx and your own themes in Themes.tsx.
*/
import type { ReactNode } from "react";
import type { BotFace as Face } from "@contracts";
import { carryOnOn } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { Slider } from "@liner/components/slider/slider";
import { BotFace } from "../bots/Face";
import type { FaceStyle } from "../bots/faces";
import { openBehindHome } from "../Dots";
import { useEngine } from "../engine";
import { I } from "../icons";
import { CONTRAST_MAX, CONTRAST_MIN, contrastOf, DESK_MAX, deskShow, homeInOf, homeOf, lessGlass, seeThrough, type ActionColour, type BehindHome, type DesignsWhere, type Glass, type Look, type Motion } from "../look";
import * as os from "../os";
import { readThemes } from "../themes";
import { NamedSwitch, Unfold } from "../ui";
import { AppIconPicker } from "./AppIconPicker";
import { Backgrounds } from "./Backgrounds";
import { Row as Field, Section as Group } from "./parts";
import { New, save } from "./shared";
import { Themes } from "./Themes";

const ACCENTS = [
  { id: "blue", color: "oklch(0.6 0.19 258)" },
  { id: "violet", color: "oklch(0.58 0.2 292)" },
  { id: "teal", color: "oklch(0.62 0.12 195)" },
  { id: "orange", color: "oklch(0.68 0.17 50)" },
  { id: "rose", color: "oklch(0.62 0.2 12)" },
];
/** The main buttons' colours (look.ts): red, the accent you picked, or ink. */
const ACTIONS: { id: ActionColour; label: string; color: string }[] = [
  { id: "red", label: "Red", color: "oklch(0.6 0.215 27)" },
  { id: "accent", label: "The accent", color: "var(--l-accent)" },
  { id: "ink", label: "Ink", color: "var(--lc-ctl)" },
];

/** Choices as cards: a small picture, the name, a line; the picked one ringed and ticked. */
function PictureCards<T extends string>({ label, value, options, onPick }: { label: string; value: T | ""; options: { value: T; title: string; note: string; picture: ReactNode }[]; onPick: (v: T) => void }) {
  return (
    <span className="lc-st-modes" role="radiogroup" aria-label={label} data-n={options.length}>
      {options.map((m) => (
        <button key={m.value} type="button" role="radio" aria-checked={value === m.value} className="lc-st-mode l-focus" data-on={value === m.value || undefined} onClick={() => onPick(m.value)}>
          {value === m.value && (
            <span className="lc-st-tick" aria-hidden>
              <I.check size={12} />
            </span>
          )}
          {m.picture}
          <span className="lc-st-mode-t">
            <b>{m.title}</b>
            <small>{m.note}</small>
          </span>
        </button>
      ))}
    </span>
  );
}

/** Bots' faces drawn each way, on the same four: the black and white one, a blue, a teal and a purple. */
const FACE_SAMPLES: Face[] = [
  { shape: "ghost", tint: "ink" },
  { shape: "squircle", tint: "navy" },
  { shape: "triangle", tint: "teal" },
  { shape: "octopus", tint: "plum" },
];
const facePicture = (drawn: FaceStyle) => (
  <span className="lc-st-pic lc-st-pic-faces" aria-hidden>
    {FACE_SAMPLES.map((f) => (
      <BotFace key={f.shape} face={f} drawn={drawn} size={40} />
    ))}
  </span>
);
const FACES: { value: FaceStyle; title: string; note: string; picture: ReactNode }[] = [
  { value: "matrix", title: "Matrix", note: "A dark LED panel with glowing eyes. The default.", picture: facePicture("matrix") },
  { value: "sticker", title: "Sticker", note: "Holographic stickers with a peeling corner.", picture: facePicture("sticker") },
];

/** Where designs and pages open, each drawn small: the chat with a card and the design in the panel, or the design wide in the chat. */
const DESIGNS: { value: DesignsWhere; title: string; note: string; picture: ReactNode }[] = [
  {
    value: "panel",
    title: "Beside the chat",
    note: "Full size in the panel, a small card in the chat",
    picture: (
      <span className="lc-st-pic" data-kind="panel" aria-hidden>
        <span className="lc-st-pic-chat">
          <span className="lc-st-pic-l" style={{ width: "70%" }} />
          <span className="lc-st-pic-card" />
          <span className="lc-st-pic-l" style={{ width: "80%" }} />
          <span className="lc-st-pic-in" />
        </span>
        <span className="lc-st-pic-panel">
          <span className="lc-st-pic-art" />
        </span>
      </span>
    ),
  },
  {
    value: "chat",
    title: "In the chat",
    note: "Wide, as part of the answer",
    picture: (
      <span className="lc-st-pic" data-kind="chat" aria-hidden>
        <span className="lc-st-pic-chat">
          <span className="lc-st-pic-l" style={{ width: "55%" }} />
          <span className="lc-st-pic-art" />
          <span className="lc-st-pic-in" />
        </span>
      </span>
    ),
  },
];

/** What's behind Home, under its control. */
const HOME_NOTES: Record<BehindHome, string> = {
  none: "Plain paper behind the message box on Home.",
  sea: "A whale in fine dots swims behind the message box on Home.",
  dots: "A picture, words or a drawing of your own, in dots, behind the message box on Home.",
};

/** What each level of Motion does, under its control. */
const MOTION_NOTES: Record<Motion, string> = {
  full: "Every view slides in and comes into focus each time you open it. Reduce motion turns it all off.",
  quick: "A view you open is there at once; what arrives while you watch still comes into focus.",
};

/**
  Carry on's one switch (the owner's ruling, 2026-11-27): on by default; off, Home has no import banner, the sidebar's Folders menu
  no Carry on row, and nothing looks for work to carry on (CarryOn.tsx is not mounted). It is the engine's, so it holds
  in every window.
*/
function CarryOnField() {
  const on = useEngine((x) => carryOnOn(x.settings));
  return (
    <Field title="Carry on" note="An offer at the foot of Home to import sessions from your other agent tools. Off, it leaves the sidebar's Sessions menu too.">
      <NamedSwitch name="Show Carry on on Home" checked={on} onCheckedChange={(carryOn) => save({ carryOn })} />
    </Field>
  );
}

export function Appearance({ look, set }: { look: Look; set: (p: Partial<Look>) => void }) {
  // One of your themes holds the mode and the accent; choosing either goes back to Liner's own.
  const own = look.custom ? readThemes().find((t) => t.id === look.custom) : undefined;
  const held = own ? `${own.name} sets this while it's in use. Choosing one here goes back to Liner's own.` : undefined;
  return (
    <>
      <AppIconPicker />
      <Group title="Bot faces" bare>
        <div className="lc-st-faces">
          <PictureCards label="Bot faces" value={look.faces} options={FACES} onPick={(faces) => set({ faces })} />
          <div className="lc-st-card">
            <Field title="Faces move" note="They blink, think, and look up when they need you.">
              <NamedSwitch name="Faces move" checked={look.facesMove} onCheckedChange={(facesMove) => set({ facesMove })} />
            </Field>
            <Field title="Border around faces" note="Each face in a rounded square of its bot's colour. Small ones stay as they are.">
              <NamedSwitch name="Border around faces" checked={look.facesBox} onCheckedChange={(facesBox) => set({ facesBox })} />
            </Field>
          </div>
        </div>
      </Group>
      <Group title="Theme">
        <Field title="Mode" note={held ?? `Light, dark, or whatever ${os.windows ? "Windows" : "the Mac"} is set to.`}>
          <Segmented
            size="sm"
            value={own ? "" : look.theme}
            onValueChange={(theme) => set({ theme: theme as Look["theme"], custom: undefined })}
            options={[
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
              { value: "system", label: "System" },
            ]}
            aria-label="Mode"
          />
        </Field>
        <Field title="Text contrast" note="How strongly words stand out from the page, in both looks. 100% is Liner's own; less is softer on the eyes.">
          <span className="lc-st-contrast">
            <Slider label="Text contrast" min={CONTRAST_MIN} max={CONTRAST_MAX} step={5} unit="%" marks={false} value={contrastOf(look)} onValueChange={(contrast) => set({ contrast: contrast === 100 ? undefined : contrast })} />
            {contrastOf(look) !== 100 && (
              <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => set({ contrast: undefined })}>
                Reset
              </button>
            )}
          </span>
        </Field>
        <Field title="Accent" note={held ?? "One colour, spent on selection and focus."}>
          <span className="lc-swatches" role="radiogroup" aria-label="Accent">
            {ACCENTS.map((a) => (
              <button key={a.id} type="button" role="radio" aria-checked={!own && look.accent === a.id} aria-label={a.id} title={a.id} className="lc-swatch l-focus" data-on={(!own && look.accent === a.id) || undefined} style={{ background: a.color }} onClick={() => set({ accent: a.id, custom: undefined })} />
            ))}
            {look.accentColor && (
              <button type="button" role="radio" aria-checked={!own && look.accent === "own"} aria-label="Your own colour" title="Your own colour" className="lc-swatch l-focus" data-on={(!own && look.accent === "own") || undefined} style={{ background: look.accentColor }} onClick={() => set({ accent: "own", custom: undefined })} />
            )}
          </span>
        </Field>
        <Field title="A colour of your own" note="Liner keeps the text on it easy to read.">
          <label className="lc-btn lc-st-colour l-focus-within" data-kind="secondary" data-size="sm">
            <input type="color" aria-label="A colour of your own" value={look.accentColor ?? "#2f7ae5"} onChange={(e) => set({ accent: "own", accentColor: e.target.value, custom: undefined })} />
            {look.accentColor && <span className="lc-st-colour-dot" style={{ background: look.accentColor }} aria-hidden />}
            Choose a colour
          </label>
        </Field>
      </Group>
      <Group title="Home" tag={<New />}>
        <Field title="Behind Home" note={HOME_NOTES[homeOf(look)]}>
          <Segmented
            size="sm"
            value={homeOf(look)}
            onValueChange={(home) => set({ home })}
            options={[
              { value: "none", label: "Nothing" },
              { value: "sea", label: "The sea" },
              { value: "dots", label: "Your dots" },
            ]}
            aria-label="Behind Home"
          />
        </Field>
        <Unfold open={homeOf(look) !== "none"}>
          <Field title="Shows in" note="For the sea or your dots. With one look only, the other shows plain paper.">
            <Segmented
              size="sm"
              value={homeInOf(look)}
              onValueChange={(homeIn) => set({ homeIn })}
              options={[
                { value: "both", label: "Both looks" },
                { value: "dark", label: "Dark only" },
                { value: "light", label: "Light only" },
              ]}
              aria-label="Shows in"
            />
          </Field>
        </Unfold>
        <Unfold open={homeOf(look) === "dots"}>
          <Field lead={<span className="lc-st-tile lc-st-dots" aria-hidden />} title="Your dots" note="The picture, dots, colour, light and motion are set on Home itself.">
            <button type="button" className="lc-btn" data-kind="secondary" data-size="sm" onClick={openBehindHome}>
              Change on Home
            </button>
          </Field>
        </Unfold>
        <CarryOnField />
      </Group>
      <Group title="Main buttons" note="Send, and the one main action of a dialog or form, such as Start in the first-run setup.">
        <Field title="Colour">
          <span className="lc-swatches" role="radiogroup" aria-label="Main buttons">
            {ACTIONS.map((a) => (
              <button key={a.id} type="button" role="radio" aria-checked={look.action === a.id} aria-label={a.label} title={a.label} className="lc-swatch l-focus" data-on={look.action === a.id || undefined} style={{ background: a.color }} onClick={() => set({ action: a.id })} />
            ))}
            {look.actionColor && (
              <button type="button" role="radio" aria-checked={look.action === "own"} aria-label="Your own colour" title="Your own colour" className="lc-swatch l-focus" data-on={look.action === "own" || undefined} style={{ background: look.actionColor }} onClick={() => set({ action: "own" })} />
            )}
          </span>
        </Field>
        <Field title="A button colour of your own" note="Liner keeps the text on it easy to read.">
          <label className="lc-btn lc-st-colour l-focus-within" data-kind="secondary" data-size="sm">
            <input type="color" aria-label="A colour of your own for the main buttons" value={look.actionColor ?? "#e5484d"} onChange={(e) => set({ action: "own", actionColor: e.target.value })} />
            {look.actionColor && <span className="lc-st-colour-dot" style={{ background: look.actionColor }} aria-hidden />}
            Choose a colour
          </label>
        </Field>
      </Group>
      <Group title="Glass">
        <Field title="Message box" note="How much of the thread shows through the message box, blurred.">
          <Segmented
            size="sm"
            value={look.composer}
            onValueChange={(composer) => set({ composer: composer as Glass })}
            options={[
              { value: "clear", label: "Clear" },
              { value: "tinted", label: "Tinted" },
              { value: "solid", label: "Solid" },
            ]}
            aria-label="Message box glass"
          />
        </Field>
      </Group>
      <Group title="Under the message box">
        <Field title="Pull request" note="A session's pull request and how it stands, a press away. Off, the line says only where it runs and who works; a context nearly full still shows.">
          <NamedSwitch name="Pull request under the message box" checked={look.underFacts !== false} onCheckedChange={(on) => set({ underFacts: on })} />
        </Field>
      </Group>
      <Group title="Motion">
        <Field title="How much moves" note={MOTION_NOTES[look.motion]}>
          <Segmented
            size="sm"
            value={look.motion}
            onValueChange={(motion) => set({ motion: motion as Motion })}
            options={[
              { value: "full", label: "Full" },
              { value: "quick", label: "Quick" },
            ]}
            aria-label="Motion"
          />
        </Field>
      </Group>
      <Group title="Designs and pages" note="Where a design or page an agent shows you opens; each can still open the other way.">
        <Field title="Open them" below>
          <PictureCards label="Where designs and pages open" value={look.designs} options={DESIGNS} onPick={(designs) => set({ designs })} />
        </Field>
        <Field title="Bring the panel up when an agent shows one" note="Beside the chat only, and not while you're in Changes or a terminal." off={look.designs === "chat"}>
          <NamedSwitch name="Bring the panel up when an agent shows one" checked={look.designsAuto} disabled={look.designs === "chat"} onCheckedChange={(designsAuto) => set({ designsAuto })} />
        </Field>
      </Group>
      <Group title="Background" note="A picture behind the session, or the desktop behind the whole window.">
        <Field title="Behind the work" below>
          <Backgrounds value={look.background ?? "none"} onPick={(background) => set({ background })} />
        </Field>
        <Unfold open={look.background === "desktop" && seeThrough()} className="lc-st-unrows">
              {lessGlass() && <Field title="The window stays solid" note="Reduce transparency is on (System Settings › Accessibility › Display); turn it off to see the desktop." />}
              <Field title="Shows through" note="How much of the desktop comes through, never so much that the text gets hard to read.">
                <Slider label="Shows through" min={15} max={DESK_MAX * 100} step={5} unit="%" marks={false} value={Math.round(deskShow(look) * 100)} onValueChange={(v) => set({ bgShow: v / 100 })} />
              </Field>
              <Field title="Blur the desktop" note="Softens what's behind into colour; it costs the graphics card more when something moves behind.">
                <NamedSwitch name="Blur the desktop" checked={look.bgFrost === true} onCheckedChange={(bgFrost) => set({ bgFrost })} />
              </Field>
        </Unfold>
        <Unfold open={Boolean(look.background) && look.background !== "none" && look.background !== "desktop"} className="lc-st-unrows">
            <Field title="Blur" note="Softer keeps the eye on the work.">
              <Slider label="Blur" min={8} max={48} step={2} unit="px" marks={false} value={look.bgBlur ?? 28} onValueChange={(bgBlur) => set({ bgBlur })} />
            </Field>
            <Field title="Shows through" note="How much of the picture comes through.">
              <Slider label="Shows through" min={15} max={75} step={5} unit="%" marks={false} value={Math.round((look.bgShow ?? 0.45) * 100)} onValueChange={(v) => set({ bgShow: v / 100 })} />
            </Field>
        </Unfold>
      </Group>
      <Themes look={look} set={set} />
    </>
  );
}
