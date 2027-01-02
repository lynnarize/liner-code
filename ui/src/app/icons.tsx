/*
  Liner Code's icons are one set of its own, drawn on a grid of 16 with a round line of 1.25 (docs/brand/icons), so a screen
  carries one line and every icon is by the same hand. The names here are the app's own (`I.settle`, `N.session`) and say what
  an icon means in Liner; which drawing stands for it is decided once, here, and the call sites never take a drawing themselves.
  One meaning per icon still holds: Settle is a ticked circle, not the plain tick; Snooze is a moon, not a clock.
  The drawings are lines, with a filled part only where the drawing has one, and they keep their 1.25 wherever they stand:
  `wt` and `lean` (the lighter --lc-stroke of menus) are for the few marks below that are still written out as lines here.
  What the set has no drawing for is Phosphor's (phosphoricons.com, MIT), brought to the same line by `ph`: a planet and a
  crosshair for an agent's disc, and Liner Design's own tools (design/Rail.tsx, design/Pictures.tsx).
  What stays written out here is not an icon but a mark: Liner's own two strokes (`mark`, `markMono`, `fusion`), the
  status marks (`dot`, `ring`, `now`, StateMark, StepMark) whose size is matched to a column of steps, the level's
  bars, which are a meter, and the logos of models, tools and code hosts.
  The mark is the line comment, two slanted strokes, the first in ink and the second in the accent, as the app icon,
  the website and its favicon have it.
*/
import { useId, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { CrosshairIcon, PlanetIcon, type Icon as PhosphorIcon, type IconWeight } from "@phosphor-icons/react";
import type { AgentGlyph, SessionIconName } from "@contracts";
import { BRANDS, TINTS, type Brand } from "./brands";
import { icon, type IconProps as P } from "./icon-draw";
import * as set from "./icon-set";
import type { MarkState } from "./session-state";
export type { MarkState } from "./session-state";

/** The one weight a Phosphor glyph is drawn at (`ph`). */
export const WEIGHT: IconWeight = "regular";

/** The stroke, in grid units, that lands at a real 1.5px from 14px up and 1.25px below, for the marks still drawn as lines; `w` is the mark's own weight at 1.5, kept in proportion. */
export const wt = (size: number, grid: number, w = 1.5) => +((((size >= 14 ? 1.5 : 1.25) * grid) / size) * (w / 1.5)).toFixed(3);

/** The stroke as a style: `sw` scaled by the place's --lc-stroke (1 unless a menu, a pop-up or the details card says less). In px, which inside an SVG are its own units. */
export const lean = (sw: number, style?: CSSProperties): CSSProperties => ({ strokeWidth: `calc(${sw}px * var(--lc-stroke, 1))`, ...style });

/** A mark drawn by hand on the 16 grid (see the header for which ones still are). */
const S = ({ size = 16, children, className, style, w = 1.5 }: P & { children: ReactNode; w?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={wt(size, 16, w)} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className} style={w === 1.5 ? lean(wt(size, 16), style) : style}>
    {children}
  </svg>
);

/**
  A Phosphor glyph, for what the set has no drawing of. Its lines are filled outlines 16 wide on a grid of 256, thinner than the set's, so
  each gets an edge of its own ink, 2 to either side: 20 of 256 is the set's 1.25 of 16, and the two stand side by side as one family.
*/
export const ph = (Glyph: PhosphorIcon) => {
  const Icon = ({ size = 16, className, style }: P) => <Glyph size={size} weight={WEIGHT} stroke="currentColor" strokeWidth={4} strokeLinejoin="round" className={className} style={style} aria-hidden focusable={false} />;
  return Icon;
};
const Planet = ph(PlanetIcon);
const Crosshair = ph(CrosshairIcon);

/** The pictures a session's own icon can be (SessionIcon.tsx), by the names it is kept under (contracts/src/session-icon.ts). */
export const SESSION_GLYPHS: Record<SessionIconName, (p: P) => ReactNode> = {
  waves: icon(set.Waves), compass: icon(set.Compass), map: icon(set.Map), chart: icon(set.Chart), bug: icon(set.Bug), flask: icon(set.Flask),
  rocket: icon(set.Rocket), leaf: icon(set.Leaf), bolt: icon(set.Lightning), lifebuoy: icon(set.Lifebuoy), clipboard: icon(set.Clipboard), book: icon(set.Book),
  camera: icon(set.Camera), palette: icon(set.Palette), wrench: icon(set.Wrench), bell: icon(set.Bell), heart: icon(set.Heart), star: icon(set.Star),
};

export const I = {
  /** The model a bot's own sessions run on: a note being written. What starts a session is `newSession`. */
  compose: icon(set.NewSession),
  /** New session wherever it is offered: a plus, the same as over its list (N.newSession). */
  newSession: icon(set.Add),
  search: icon(set.Search),
  filter: icon(set.Filter),
  sort: icon(set.Sort),
  routines: icon(set.Routines),
  folder: icon(set.Folder),
  /** An open folder: a project in the sidebar whose sessions show. */
  folderOpen: icon(set.OpenFolder),
  folderPlus: icon(set.NewFolder),
  folderMinus: icon(set.RemoveFolder),
  pin: icon(set.Pin),
  snooze: icon(set.Snooze),
  settle: icon(set.Settle),
  /** The Reviewer passed the changes: a seal, apart from Settle's ticked circle so either can change. */
  verified: icon(set.Verified),
  /** The small chevron after a title that opens its menu. */
  caret: icon(set.ChevronDown),
  check: icon(set.Check),
  chevR: icon(set.ChevronRight),
  chevL: icon(set.ChevronLeft),
  chevD: icon(set.ChevronDown),
  chevU: icon(set.ChevronUp),
  sidebar: icon(set.Sidebar),
  /** The panel beside the session: the sidebar's drawing turned to the right. */
  panel: icon(set.RightPanel),
  /** A panel along the foot: a window with its bar turned down to the foot. */
  panelBottom: icon(set.BottomPanel),
  split: icon(set.SplitView),
  /** The page split in two, one session over the other; `split` is one beside the other. */
  splitDown: icon(set.StackedView),
  /** A diff in one column, the mirror of `split`. */
  unified: icon(set.StackedView),
  /** The Library: what your agents made, a stack of cards. */
  library: icon(set.Library),
  shrink: icon(set.Shrink),
  /** The New tab guide: a grid. */
  guide: icon(set.Guide),
  /** A small app: a window with its title bar. */
  app: icon(set.AppWindow),
  list: icon(set.List),
  /** Plan, in Home's box and its first quick start: steps, each with its line. */
  plan: icon(set.Plan),
  bug: icon(set.Bug),
  notes: icon(set.Notes),
  flask: icon(set.Flask),
  /** A page that takes the whole paper. */
  page: icon(set.Page),
  /** A tab beside Chat. */
  tab: icon(set.Tabs),
  agents: icon(set.Agents),
  /** You: what a bot keeps about the person. */
  person: icon(set.Person),
  /** Work sent off: a stem that branches to its agents. */
  fanout: icon(set.FanOut),
  changes: icon(set.Changes),
  branch: icon(set.Branch),
  attach: icon(set.Attach),
  send: icon(set.Send),
  stop: icon(set.Stop, 11),
  /** A turn that was stopped, at a session's row: the outline, as nothing there stops anything. */
  stopped: icon(set.Stopped),
  plug: icon(set.Plug),
  /** Taking an app out (Disconnect): the plug and its socket apart. */
  unplug: icon(set.Unplug),
  blocks: icon(set.Shapes),
  lock: icon(set.Lock),
  /** A key: pairing another computer with a one-time code (Add environment's With a code). */
  key: icon(set.Key),
  /** A login in Vault: a site's user name and password. */
  password: icon(set.Password),
  effort: icon(set.Effort),
  /** How fast the model writes (the speed under the message box). */
  speed: icon(set.Effort),
  laptop: icon(set.Laptop),
  /** An app that started a session through Liner MCP (Grok Bot), where a row says where the session runs. */
  robot: icon(set.Bot),
  /** Settings › Vault, and Settings › Liner plan (a computer in our cloud, which isn't here yet). */
  vault: icon(set.Vault),
  cloud: icon(set.Cloud),
  details: icon(set.Details),
  terminal: icon(set.Terminal),
  push: icon(set.Upload),
  download: icon(set.Download),
  external: icon(set.OpenLink),
  file: icon(set.File),
  plus: icon(set.Add),
  close: icon(set.Close),
  expand: icon(set.Expand),
  wrap: icon(set.AlignLeft),
  /** Show spaces and tabs: the pilcrow, as editors mark their invisibles. */
  pilcrow: icon(set.Paragraph),
  /** Fold or unfold every file of a diff: two chevrons apart, up and down. */
  fold: icon(set.FoldAll),
  /** A folded row's small triangle: it points down open, and the row turns it to point at the words shut. */
  twist: icon(set.Disclosure),
  usage: icon(set.Usage),
  timeline: icon(set.Timeline),
  settings: icon(set.Settings),
  globe: icon(set.Browser),
  undo: icon(set.Undo),
  /** Carry on (work begun elsewhere): a path that bends and goes on. */
  carry: icon(set.Continue),
  /** Answer one message of a chat, and react to it (bots/MessageActions.tsx). */
  reply: icon(set.Reply),
  smile: icon(set.Smile),
  /** Past a question, with no answer given. */
  skip: icon(set.Skip),
  commit: icon(set.Commit),
  drag: icon(set.Drag),
  info: icon(set.Info),
  help: icon(set.Help),
  /** Quit, in your menu. */
  power: icon(set.Power),
  /** A folder one place up or down in its list. */
  up: icon(set.Up),
  down: icon(set.Down),
  layers: icon(set.Layers),
  /** The four-point star, for AI pictures and brand starts in Design only; whatever an agent made or is takes `mark`. */
  sparkle: icon(set.Sparkle),
  refresh: icon(set.Refresh),
  copy: icon(set.Copy),
  /** The rest of what a right-click does with words (WordsMenu.tsx): out, in, all of it, and asked about. */
  cut: icon(set.Cut),
  paste: icon(set.Paste),
  selectAll: icon(set.SelectAll),
  quote: icon(set.Quote),
  edit: icon(set.Edit),
  trash: icon(set.Delete),
  /** Add-ons: a puzzle piece, as browsers and editors mark extensions. */
  puzzle: icon(set.AddOn),
  /** How hard it thinks: three bars that step up, as many dark as the level (1 to 3). A meter, so it stays drawn by hand. */
  level: ({ n = 2, ...p }: P & { n?: number }) => (
    <S {...p} w={1.8}>
      <path d="M3.5 12.25V10" strokeOpacity={n >= 1 ? 1 : 0.28} />
      <path d="M8 12.25V6.75" strokeOpacity={n >= 2 ? 1 : 0.28} />
      <path d="M12.5 12.25V3.5" strokeOpacity={n >= 3 ? 1 : 0.28} />
    </S>
  ),
  /** Goes ahead on its own: two arrowheads. */
  auto: icon(set.CollapseRail),
  /** The session's list folded to its small rail (`small`), and opened again (`big`): the way each press moves its edge. */
  small: icon(set.CollapseRail),
  big: icon(set.ExpandRail),
  /** Keeps this computer awake. */
  coffee: icon(set.StayAwake),
  /** Goes on on another computer, and moves to another project. */
  goOn: icon(set.ContinueElsewhere),
  moveTo: icon(set.MoveTo),
  /** Opens in another app. */
  openIn: icon(set.OpenIn),
  /** A whole conversation as one text. */
  text: icon(set.TextFile),
  /** The box's commands: a prompt in a window, apart from the open prompt of `terminal`. */
  slash: icon(set.TerminalWindow),
  more: icon(set.More),
  fork: icon(set.Fork),
  sliders: icon(set.Sliders),
  contrast: icon(set.Contrast),
  bell: icon(set.Bell),
  keyboard: icon(set.Keyboard),
  chip: icon(set.Processor),
  /** The Reviewer, wherever it is meant: another model that reads. The shield is what may happen without asking (Permissions) and what is safe (Security, add-ons). */
  reviewer: icon(set.Reviewer),
  shield: icon(set.ShieldCheck),
  shieldOff: icon(set.ShieldOff),
  box: icon(set.Archive),
  back: icon(set.Back),
  forward: icon(set.Forward),
  pr: icon(set.PullRequest),
  merge: icon(set.Merge),
  link: icon(set.Link),
  device: icon(set.Phone),
  camera: icon(set.Camera),
  target: icon(set.Pointer),
  /** Design, the surface and Liner Design: a brush, so it is never taken for a pen that edits words. */
  design: icon(set.Design),
  play: icon(set.Play),
  /** Stop all work in a group chat (Go on carries it on): a pause, not the turn's square Stop. */
  pause: icon(set.Pause),
  /** A group chat: the Bots +'s New group chat. */
  group: icon(set.Team),
  /** A dev server: racks. */
  server: icon(set.Server),
  bolt: icon(set.Lightning),
  /** A model run in its tool's faster way (the model card's Fast). */
  fast: icon(set.FastForward),
  clock: icon(set.Clock),
  /** A calendar page: a period to pick (Security's Overview). */
  calendar: icon(set.Calendar),
  hand: icon(set.Hand),
  comment: icon(set.Chat),
  label: icon(set.Label),
  eye: icon(set.Show),
  /** Out of a list, still there: Hide from sidebar. */
  eyeOff: icon(set.Hide),
  /** In a window of its own. */
  windows: icon(set.Windows),
  offline: icon(set.Offline),
  home: icon(set.Home),
  rotate: icon(set.RotateLeft),
  inbox: icon(set.Inbox),
  /** A check on a pull request that passed, or failed (Inbox's Checks): ringed, so they read as a result, not as Settle or Close. */
  checkPassed: icon(set.Settle),
  checkFailed: icon(set.Failed),
  dot: (p: P) => <S {...p} w={0}><circle cx="8" cy="8" r="3" fill="currentColor" /></S>,
  /** Not started, or waiting its turn: an empty ring, the size of the tick's reach, so a list of steps keeps one column. */
  ring: (p: P) => <S {...p}><circle cx="8" cy="8" r="4.25" /></S>,
  /** The step in work, held still: the same ring with its middle lit (line and dot, 2026-11-27). */
  now: (p: P) => <S {...p}><circle cx="8" cy="8" r="4.25" /><circle cx="8" cy="8" r="1.75" fill="currentColor" stroke="none" /></S>,
  star: icon(set.Star),
  /** A favourite: the star filled, where `star` is the outline to tick. */
  starOn: icon(set.StarFilled),
  flow: icon(set.Workflow),
  alert: icon(set.Warning),
  monitor: icon(set.Monitor),
  tablet: icon(set.Tablet),
  code: icon(set.Code),
  /** Goes ahead by itself (the Auto permission): a step forward, up to a bar. */
  ahead: icon(set.StepForward),
  /** One model on its own: a single node. */
  node: icon(set.Issue),
  /** An issue: a ringed dot, as the trackers draw it. */
  issue: icon(set.Issue),
  minus: icon(set.Minus),
  fit: icon(set.Fit),
  /** Actual size, 100%: a 1, as `expand` already means the full canvas. */
  actual: icon(set.ActualSize),
  tool: icon(set.Wrench),
  /** Who leads, and who builds (Settings, Fusion). */
  compass: icon(set.Compass),
  hammer: icon(set.Build),
  /**
    Liner's mark in small: the line comment, two slanted strokes, the first in ink and the second in the accent, the site's
    24 grid (site/src/components/Mark.astro) scaled onto this 16 one about its centre. Drawn at 2, heavier than a line glyph
    on purpose, as the logo is a bold mark. For what an agent made, or an agent with no logo.
  */
  mark: (p: P) => <S {...p} w={2}><path d="M3.45 13.05 7.05 2.95" /><path d="M8.95 13.05 12.55 2.95" stroke="var(--l-accent)" /></S>,
  /** The mark in one ink, where the accent would shout (the Demo's mark, a custom agent's disc). */
  markMono: (p: P) => <S {...p} w={2}><path d="M3.45 13.05 7.05 2.95M8.95 13.05 12.55 2.95" /></S>,
  /** Fusion: the mark with its second stroke in the action colour, two models working as one. */
  fusion: (p: P) => <S {...p} w={2}><path d="M3.45 13.05 7.05 2.95" /><path d="M8.95 13.05 12.55 2.95" stroke="var(--lc-act)" /></S>,
  /** Modes: a switch, because you pick how it works. */
  toggle: icon(set.Toggle),
  /** Thinking: a bubble with three dots, the agent mid-thought. */
  think: icon(set.Thinking),
  /** Talk instead of typing. */
  mic: icon(set.Microphone),
  /** Asks before it goes on: a bubble with words in it. */
  ask: icon(set.Question),
  /** Some package: a plain cube, for a model or tool with no logo of its own. */
  cube: icon(set.Package),
  /** A bot's own settings: who it is, what it knows how to do, what it remembers, its files, a copy to share. */
  idcard: icon(set.IdCard),
  book: icon(set.Book),
  brain: icon(set.Memory),
  files: icon(set.Files),
  share: icon(set.Share),
  bulb: icon(set.Idea),
  wand: icon(set.Wand),
  shuffle: icon(set.Shuffle),
};

/** An agent's glyph, for its disc. The ids are what saved profiles hold, so they keep their names when a drawing changes: `sun` is drawn as a planet, `scope` as a crosshair, `pen` as the pencil, and `spark` (the default, a custom agent) as the mark in one ink. */
export function Glyph({ glyph, size = 14 }: { glyph: AgentGlyph; size?: number }) {
  switch (glyph) {
    case "sun":
      return <Planet size={size} />;
    case "moon":
      return <I.snooze size={size} />;
    case "pen":
      return <I.edit size={size} />;
    case "code":
      return <I.code size={size} />;
    case "scope":
      return <Crosshair size={size} />;
    case "lens":
      return <I.search size={size} />;
    case "shapes":
      return <I.blocks size={size} />;
    case "leaf":
      return <SESSION_GLYPHS.leaf size={size} />;
    default:
      return <I.markMono size={size} />;
  }
}

/*
  The navigation icons, for the sidebar's rows, the rail of surfaces and the top row: the same drawings as `I`
  at 20px. A few mean something of their own here (the session's details, Security's findings).
*/
const n = (drawing: set.Drawing) => icon(drawing, 20);
export const N = {
  sidebar: n(set.Sidebar),
  back: n(set.Back),
  forward: n(set.Forward),
  plus: n(set.Add),
  search: n(set.Search),
  /** Cards laid out as tiles (Liner Design's Library, as cards), and Group in a list's View menu. */
  tiles: n(set.Tiles),
  /** The Library, and Liner Design's own of every design you have: a stack of cards. */
  library: n(set.Library),
  puzzle: n(set.AddOn),
  routines: n(set.Routines),
  settings: n(set.Settings),
  session: n(set.Details),
  changes: n(set.Changes),
  folder: n(set.Folder),
  globe: n(set.Browser),
  terminal: n(set.Terminal),
  design: n(set.Design),
  agents: n(set.Agents),
  app: n(set.AppWindow),
  /** Liner Security's Overview: a shield, as the face's own mark. */
  shield: n(set.Protection),
  /** Start a scan: the shield with a plus, so it never reads as Overview's shield (board 6, FACES-20). */
  shieldPlus: n(set.NewScan),
  /** Findings: a list being looked through. */
  findings: n(set.Findings),
  comment: n(set.Chat),
  pr: n(set.PullRequest),
  link: n(set.Link),
  device: n(set.Phone),
  issue: n(set.Issue),
  /** Inbox at the rail's foot: everything that waits for you in one tray. */
  inbox: n(set.Inbox),
  more: n(set.More),
  /** The rail's places and what is at its foot (Rail.tsx). The one whose list is open is the same drawing filled in. */
  home: n(set.Home),
  homeOn: n(set.HomeActive),
  bots: n(set.Bots),
  botsOn: n(set.BotsActive),
  designOn: n(set.DesignActive),
  security: n(set.ShieldCheck),
  securityOn: n(set.SecurityActive),
  shelf: n(set.Layers),
  shelfOn: n(set.ShelfActive),
  inboxOn: n(set.InboxActive),
  /** What New makes in each place (Sidebar.tsx): a plus for a session, and the place's own glyph with a plus. Security's is `shieldPlus`. */
  newSession: n(set.Add),
  newBot: n(set.NewBot),
  newDesign: n(set.NewDesign),
  /** You, where the system gave no name to take an initial from. */
  you: n(set.Person),
  caretL: n(set.ChevronLeft),
  caretR: n(set.ChevronRight),
};

/** Whose model it is, or which tool runs it: its logo in the current ink. A model nobody's list knows gets a plain cube; the Demo gets the turn in one ink. */
export type MarkKind = Brand | "other" | "demo";
export function ModelMark({ kind, size = 12 }: { kind: MarkKind; size?: number }) {
  const cut = useId();
  // The logo's own colour rides on --lc-tint, which only a place that wants colour (the model picker, models.css) paints with.
  const tint = kind !== "demo" && kind !== "other" ? TINTS[kind] : undefined;
  if (kind !== "demo" && kind !== "other" && BRANDS[kind].paths.length)
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="lc-mark" data-brand={kind} fill="currentColor" fillRule="evenodd" style={tint ? ({ "--lc-tint": typeof tint === "string" ? tint : `url("#${cut}")` } as CSSProperties) : undefined}>
        {Array.isArray(tint) && (
          <defs>
            <linearGradient id={cut} x1="0" y1="0" x2="1" y2="1">
              {tint.map((c, i) => (
                <stop key={c} offset={i / (tint.length - 1)} stopColor={c} />
              ))}
            </linearGradient>
          </defs>
        )}
        {BRANDS[kind].paths.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </svg>
    );
  if (kind === "demo") return <I.markMono size={size} />;
  if (kind === "other") return <I.cube size={size} className="lc-mark" />;
  const { letters, plain } = BRANDS[kind];
  // The app's own type, as wide as a logo is: a name written, and nobody's drawing.
  if (plain)
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="lc-mark" data-brand={kind} fill="currentColor" style={typeof tint === "string" ? ({ "--lc-tint": tint } as CSSProperties) : undefined}>
        <text x="12" y="18" textAnchor="middle" fontFamily="var(--l-font-body, system-ui)" fontWeight="650" fontSize="18">
          {letters}
        </text>
      </svg>
    );
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden className="lc-mark" data-brand={kind} fill="currentColor" style={typeof tint === "string" ? ({ "--lc-tint": tint } as CSSProperties) : undefined}>
      <mask id={cut}>
        <rect width="16" height="16" rx="4.5" fill="#fff" />
        <text x="8" y="8.6" textAnchor="middle" dominantBaseline="middle" fill="#000" fontFamily="var(--l-font-display, system-ui)" fontWeight="700" fontSize={letters.length > 1 ? 7.6 : 9.6} letterSpacing={letters.length > 1 ? -0.4 : 0}>
          {letters}
        </text>
      </mask>
      <rect width="16" height="16" rx="4.5" mask={`url("#${cut}")`} />
    </svg>
  );
}

/** Each state of the mark in words, for a screen reader and a tooltip: what a caller passes as `label` when it has nothing more exact to say. */
export const MARK_WORD: Record<MarkState, string> = {
  working: "Working",
  needs: "Needs you",
  fresh: "Finished, not opened yet",
  done: "Finished",
  seen: "Waits for your answer",
  new: "Not started",
  pr: "Pull request open",
  checks: "Checks running",
  ready: "Ready to merge",
  merged: "Merged",
  problem: "Ran into a problem",
  limit: "Hit its plan's limit",
  stopped: "Stopped",
};

/*
  The pixel and the gap for each box size (line and dot, 2026-11-27): a compact box of square pixels, set in the middle of
  the mark's own square so it lines up with the icons beside it. 14 is the board's (3px pixels a pixel apart, 11 across);
  the others keep every pixel and gap on a whole device pixel at 2x. A size off the set scales from 14.
*/
const MARK_GRID: Record<number, [number, number]> = { 12: [2.5, 1], 14: [3, 1], 16: [3, 1], 20: [4.5, 1.5] };
const markGrid = (size: number): [number, number] => {
  if (MARK_GRID[size]) return MARK_GRID[size];
  return [Math.max(2, Math.round((size * 6) / 14) / 2), Math.max(1, Math.round((size * 2) / 14) / 2)];
};

/**
  Puts a Working mark in step with every other: its pixels' animations count from the page's own start, not from when this one came.
  Asked once as the mark comes, before it is drawn, and again when CSS starts them anew (a hidden list shown again): nothing runs in between.
*/
function inStep(mark: HTMLElement) {
  for (const pixel of mark.children) for (const a of pixel.getAnimations()) if (a instanceof CSSAnimation && a.startTime !== 0) a.startTime = 0;
}

/**
  How anything stands, as one mark everywhere (session-state.ts MarkState): a compact 3×3 box of square
  pixels (line and dot, 2026-11-27), each state its own shape as well as its colour (board 2, 2026-12-04), so
  colour is never the only difference. Working is the box twinkling: its pixels light up softly here and there, in
  the ink (2026-12-26, in place of the blue light that went round it): the one mark that moves, and only a session at work has it. Needs you and every warning light all nine
  in amber; Failed is an × in red; finished and not opened is a cross in ink; Stopped is the middle row in
  grey; Finished is the box at rest, all nine faint in grey (2026-12-12, in place of the green tick: a step that
  passed is StepMark's tick, not this). Every state keeps all nine pixels: the ones a shape leaves out stay faint. The sidebar's rows, ⌘K, the Library and the turn's live line all
  draw this one part, so a state reads the same wherever it is. No tint by model. `brand` is still taken (the places that pass a model's mark need no change)
  but no longer colours it, and nor does `tint`: a Working mark is the same ink wherever it is. Only a mark on a coloured chip (a Design frame's lead or sidekick tag)
  takes the chip's own white, from app.css, so a dark dot never sits on the lead's colour. Checks is a light
  crossing corner to corner, in the progress yellow. A change of `state` plays across the dots, so keep the mark mounted and
  change the state (don't key it by its state). With a `label` it is an image that says its state;
  without one it is decoration. Every Working mark on screen moves together (inStep), so many of them read as one thing.
  Styles: app.css, the block headed "The state mark".
*/
export function StateMark({ state, size = 14, label, tint, brand, className }: { state: MarkState; size?: number; label?: string; tint?: string; brand?: MarkKind; className?: string }) {
  const el = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => (state === "working" && el.current ? inStep(el.current) : undefined), [state]);
  const [d, g] = markGrid(size);
  // `tint` is taken and dropped (RULING 5): who runs a model is said by its name, never by the mark's colour.
  void tint;
  const style = { "--mk-d": `${d}px`, "--mk-g": `${g}px`, "--mk-box": `${size}px` } as CSSProperties;
  // A question you have seen and not answered yet ("Grey once seen", the owner's ruling): no mark is drawn, never the done tick,
  // since it still waits. Its name stays for a screen reader where one is given.
  if (state === "seen") return label ? <span className="l-sr-only" data-s="seen" role="img" aria-label={label} /> : null;
  return (
    <span ref={el} className={className ? `lc-mk ${className}` : "lc-mk"} data-s={state} onAnimationStart={state === "working" ? (e) => inStep(e.currentTarget) : undefined} data-brand={brand} style={style} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <i />
      <i />
      <i />
      <i />
      <i />
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

export type StepState = "waiting" | "working" | "done" | "skipped" | "failed";
const STEP_WORD: Record<StepState, string> = { waiting: "Waiting", working: "Working", done: "Finished", skipped: "Skipped", failed: "Ran into a problem" };
/* A step that waits or was skipped has not started, so both are the empty ring and its words tell them apart. The step in work is "now". */
const STEP_SHAPE: Record<StepState, "tick" | "ring" | "cross" | "now"> = { waiting: "ring", working: "now", done: "tick", skipped: "ring", failed: "cross" };
/**
  How a step stands, in lists of steps and agents (the Plan, Tasks, an agent's rows, step trails, tool
  checks, add-on steps): finished is a plain tick in the fourth ink; not started or waiting is an
  empty ring; failed is a cross in the danger colour; the step in work is a still ring with its middle
  lit, in ink (line and dot, 2026-11-27: in a plan nothing moves, and there is no 3×3 box). Every shape
  sits in one box of `size`, carries the classes lc-mk and lc-stepmark (so the lists that place a mark
  keep placing it) and data-step with its shape, and says its state to a screen reader. `tone="ok"` is
  for a check that passed (a pull request's checks, a build's): its tick is green, where a step that is
  done keeps the grey one. `live` is for a row that is the only sign that something runs (a tool check,
  a commit being pushed, a scan between turns): there the step in work is the state mark's moving
  Working box instead. Never for an agent's row: its model's logo stands there, and nothing in it moves.
*/
export function StepMark({ state, size = 16, label, tone, live, className }: { state: StepState; size?: number; label?: string; tone?: "ok"; live?: boolean; className?: string }) {
  const cls = [className ? `lc-stepmark ${className}` : "lc-stepmark", live ? "lc-mk-live" : ""].filter(Boolean).join(" ");
  const word = label ?? STEP_WORD[state];
  if (state === "working" && live) return <StateMark state="working" size={size} label={word} className={cls} />;
  const shape = STEP_SHAPE[state];
  const Icon = shape === "tick" ? I.check : shape === "cross" ? I.close : shape === "now" ? I.now : I.ring;
  return (
    <span className={`lc-mk ${cls}`} data-step={shape} data-tone={tone} style={{ width: size, height: size } as CSSProperties} role="img" aria-label={word}>
      <Icon size={size} />
    </span>
  );
}
