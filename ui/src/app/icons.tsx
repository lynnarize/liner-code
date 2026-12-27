/*
  Liner Code's icons are Phosphor's (phosphoricons.com, MIT), one family for the whole app, so a glyph reads as the
  thing people already know it by and every one of them is drawn by the same hand. The names here are the app's own
  (`I.settle`, `N.session`) and say what an icon means in Liner; which Phosphor glyph stands for it is decided once,
  here, and the call sites never import Phosphor themselves. One meaning per icon still holds: Settle is a ticked
  circle, not the plain tick; Snooze is a moon, not a clock.
  Every icon is drawn at one weight, WEIGHT, so a screen carries one line. Phosphor's glyphs are filled outlines, not
  strokes, so the old stroke rule (`wt`, and the lighter --lc-stroke of menus) no longer reaches them; `wt` and `lean`
  stay for the few marks below that are still drawn as lines.
  What stays drawn by hand is not an icon but a mark: Liner's own two strokes (`mark`, `markMono`, `fusion`), the
  status marks (`dot`, `ring`, `now`, StateMark, StepMark) whose size is matched to a column of steps, the level's
  bars, which are a meter, and the logos of models, tools and code hosts.
  The mark is the line comment, two slanted strokes, the first in ink and the second in the accent, as the app icon,
  the website and its favicon have it.
*/
import { useId, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import {
  AppWindowIcon, ArchiveIcon, ArrowBendUpRightIcon, ArrowClockwiseIcon, ArrowCounterClockwiseIcon, ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowSquareOutIcon, ArrowUpIcon, ArrowUUpLeftIcon, ArrowsDownUpIcon, ArrowsInIcon, ArrowsOutIcon, ArticleIcon,
  BellIcon, BrowserIcon, CalendarBlankIcon, CameraIcon, CaretDoubleRightIcon, CaretDownIcon, CaretLeftIcon, CaretRightIcon, CaretUpDownIcon, CaretUpIcon, CardsThreeIcon, ChartBarHorizontalIcon, ChartBarIcon, ChatCircleDotsIcon, ChatCircleTextIcon, ChatIcon,
  CheckCircleIcon, CheckIcon, CircleHalfIcon, ClockCounterClockwiseIcon, ClockIcon, CloudIcon, CodeIcon, CopyIcon, CornersOutIcon, CpuIcon, CrosshairIcon, CubeIcon, CursorIcon, DeviceMobileIcon, DeviceTabletIcon, DotsSixVerticalIcon, DotsThreeIcon,
  DownloadSimpleIcon, EyeIcon, FileIcon, FlaskIcon, FlowArrowIcon, FolderIcon, FolderOpenIcon, FolderPlusIcon, FunnelSimpleIcon, GaugeIcon, GearIcon, GitBranchIcon, GitCommitIcon, GitForkIcon, GitMergeIcon, GitPullRequestIcon, GhostIcon, GlobeIcon, GridFourIcon,
  HandPalmIcon, HardDrivesIcon, HouseIcon, InfoIcon, KeyboardIcon, KeyIcon, LaptopIcon, LeafIcon, LightningIcon, LinkIcon, ListBulletsIcon, ListMagnifyingGlassIcon, LockIcon, MagnifyingGlassIcon, MinusIcon, MonitorIcon, MoonIcon,
  NotePencilIcon, NotepadIcon, NumberSquareOneIcon, PaperclipIcon, PasswordIcon, ParagraphIcon, PauseIcon, PencilSimpleIcon, PlanetIcon, PlayIcon, PlugIcon, PlusIcon, PowerIcon, PushPinIcon, PuzzlePieceIcon, QuestionIcon, RadioButtonIcon, RobotIcon, SealCheckIcon, ShapesIcon,
  ShieldCheckIcon, ShieldIcon, ShieldPlusIcon, ShieldSlashIcon, SidebarSimpleIcon, SkipForwardIcon, FastForwardIcon, SlidersHorizontalIcon, SparkleIcon, SquareSplitHorizontalIcon, SquareSplitVerticalIcon, SquaresFourIcon, StackIcon, StarIcon, StopIcon, TabsIcon, TagIcon,
  TerminalIcon, TerminalWindowIcon, TextAlignLeftIcon, ToggleRightIcon, TrashIcon, TrayIcon, TreeStructureIcon, UploadSimpleIcon, UserIcon, UsersIcon, UsersThreeIcon, VaultIcon, WarningIcon, WifiSlashIcon, WrenchIcon, XCircleIcon, XIcon,
  type Icon as PhosphorIcon, type IconWeight,
} from "@phosphor-icons/react";
import { ArrowBendUpLeftIcon, ArrowLineRightIcon, BrowsersIcon, EyeSlashIcon, FolderMinusIcon, SmileyIcon } from "@phosphor-icons/react";
import { ClipboardTextIcon, QuotesIcon, ScissorsIcon, SelectionAllIcon } from "@phosphor-icons/react";
import { CompassIcon, HammerIcon } from "@phosphor-icons/react";
import { BookOpenIcon, BrainIcon, FilesIcon, IdentificationCardIcon, LightbulbIcon, MagicWandIcon, PlugsIcon, ShareNetworkIcon, ShuffleIcon } from "@phosphor-icons/react";
import { BugIcon, ChartLineIcon, ClipboardIcon, HeartIcon, LifebuoyIcon, MapTrifoldIcon, PaletteIcon, RocketIcon, WavesIcon } from "@phosphor-icons/react";
import { PlusMinusIcon } from "@phosphor-icons/react";
import { ArrowUpRightIcon, CaretDoubleLeftIcon, CoffeeIcon, FileTextIcon } from "@phosphor-icons/react";
import { EyeglassesIcon, PaintBrushIcon } from "@phosphor-icons/react";
import type { AgentGlyph, SessionIconName } from "@contracts";
import { BRANDS, TINTS, type Brand } from "./brands";
import type { MarkState } from "./session-state";
export type { MarkState } from "./session-state";

/** The one weight every icon is drawn at. */
export const WEIGHT: IconWeight = "regular";

/** The stroke, in grid units, that lands at a real 1.5px from 14px up and 1.25px below, for the marks still drawn as lines; `w` is the mark's own weight at 1.5, kept in proportion. */
export const wt = (size: number, grid: number, w = 1.5) => +((((size >= 14 ? 1.5 : 1.25) * grid) / size) * (w / 1.5)).toFixed(3);

/** The stroke as a style: `sw` scaled by the place's --lc-stroke (1 unless a menu, a pop-up or the details card says less). In px, which inside an SVG are its own units. */
export const lean = (sw: number, style?: CSSProperties): CSSProperties => ({ strokeWidth: `calc(${sw}px * var(--lc-stroke, 1))`, ...style });

type P = { size?: number; className?: string; style?: CSSProperties };
/** A mark drawn by hand on the 16 grid (see the header for which ones still are). */
const S = ({ size = 16, children, className, style, w = 1.5 }: P & { children: ReactNode; w?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={wt(size, 16, w)} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className} style={w === 1.5 ? lean(wt(size, 16), style) : style}>
    {children}
  </svg>
);

/** One of Liner's icons as a Phosphor glyph, at `fallback` size unless the call site asks for another. `mirrored` turns it to face the other way (the panel at the right is the sidebar's glyph turned), `flipped` stands it on its head (the panel at the foot is a window's bar turned down). */
const ph = (Glyph: PhosphorIcon, o: { weight?: IconWeight; mirrored?: boolean; flipped?: boolean; fallback?: number } = {}) => {
  const Icon = ({ size = o.fallback ?? 16, className, style }: P) => <Glyph size={size} weight={o.weight ?? WEIGHT} mirrored={o.mirrored} className={className} style={o.flipped ? { scale: "1 -1", ...style } : style} aria-hidden focusable={false} />;
  return Icon;
};

/** An icon with a second, smaller one set into its lower right corner, which is cut away for it so the two never touch: somewhere work goes on to. */
const corner = (Glyph: PhosphorIcon, Sub: PhosphorIcon, o: { x: number; y: number; k: number; cx: number; cy: number; r: number }) =>
  function Corner({ size = 16, className, style }: P) {
    const cut = useId();
    return (
      <svg width={size} height={size} viewBox="0 0 256 256" fill="currentColor" className={className} style={style} aria-hidden focusable={false}>
        <mask id={cut}>
          <rect width="256" height="256" fill="#fff" />
          <circle cx={o.cx} cy={o.cy} r={o.r} fill="#000" />
        </mask>
        <g mask={`url("#${cut}")`}>
          <Glyph size={256} weight={WEIGHT} />
        </g>
        <g transform={`translate(${o.x} ${o.y}) scale(${o.k})`}>
          <Sub size={256} weight="bold" />
        </g>
      </svg>
    );
  };

/** The pictures a session's own icon can be (SessionIcon.tsx), by the names it is kept under (contracts/src/session-icon.ts). */
export const SESSION_GLYPHS: Record<SessionIconName, (p: P) => ReactNode> = {
  waves: ph(WavesIcon), compass: ph(CompassIcon), map: ph(MapTrifoldIcon), chart: ph(ChartLineIcon), bug: ph(BugIcon), flask: ph(FlaskIcon),
  rocket: ph(RocketIcon), leaf: ph(LeafIcon), bolt: ph(LightningIcon), lifebuoy: ph(LifebuoyIcon), clipboard: ph(ClipboardIcon), book: ph(BookOpenIcon),
  camera: ph(CameraIcon), palette: ph(PaletteIcon), wrench: ph(WrenchIcon), bell: ph(BellIcon), heart: ph(HeartIcon), star: ph(StarIcon),
};

export const I = {
  compose: ph(NotePencilIcon),
  search: ph(MagnifyingGlassIcon),
  filter: ph(FunnelSimpleIcon),
  sort: ph(ArrowsDownUpIcon),
  routines: ph(ClockCounterClockwiseIcon),
  folder: ph(FolderIcon),
  /** An open folder: a project in the sidebar whose sessions show. */
  folderOpen: ph(FolderOpenIcon),
  folderPlus: ph(FolderPlusIcon),
  folderMinus: ph(FolderMinusIcon),
  pin: ph(PushPinIcon),
  snooze: ph(MoonIcon),
  settle: ph(CheckCircleIcon),
  /** The Reviewer passed the changes: a seal, apart from Settle's ticked circle so either can change. */
  verified: ph(SealCheckIcon),
  /** The small chevron after a title that opens its menu. */
  caret: ph(CaretDownIcon),
  check: ph(CheckIcon),
  chevR: ph(CaretRightIcon),
  chevL: ph(CaretLeftIcon),
  chevD: ph(CaretDownIcon),
  chevU: ph(CaretUpIcon),
  sidebar: ph(SidebarSimpleIcon),
  /** The panel beside the session: the sidebar's glyph turned to the right. */
  panel: ph(SidebarSimpleIcon, { mirrored: true }),
  /** A panel along the foot: a window with its bar turned down to the foot. */
  panelBottom: ph(BrowserIcon, { flipped: true }),
  split: ph(SquareSplitHorizontalIcon),
  /** The page split in two, one session over the other; `split` is one beside the other. */
  splitDown: ph(SquareSplitVerticalIcon),
  /** A diff in one column, the mirror of `split`. */
  unified: ph(SquareSplitVerticalIcon),
  /** The Library: what your agents made, a stack of cards. */
  library: ph(CardsThreeIcon),
  shrink: ph(ArrowsInIcon),
  /** The New tab guide: a grid. */
  guide: ph(GridFourIcon),
  /** A small app: a window with its title bar. */
  app: ph(AppWindowIcon),
  list: ph(ListBulletsIcon),
  notes: ph(NotepadIcon),
  flask: ph(FlaskIcon),
  /** A page that takes the whole paper. */
  page: ph(BrowserIcon),
  /** A tab beside Chat. */
  tab: ph(TabsIcon),
  agents: ph(UsersIcon),
  /** You: what a bot keeps about the person. */
  person: ph(UserIcon),
  /** Work sent off: a stem that branches to its agents. */
  fanout: ph(TreeStructureIcon),
  changes: ph(PlusMinusIcon),
  branch: ph(GitBranchIcon),
  attach: ph(PaperclipIcon),
  /** Send sits in a filled button and is read at a glance, so it is drawn bolder than the rest. */
  send: ph(ArrowUpIcon, { weight: "bold" }),
  stop: ph(StopIcon, { weight: "fill", fallback: 11 }),
  /** A turn that was stopped, at a session's row: the outline, as nothing there stops anything. */
  stopped: ph(StopIcon),
  plug: ph(PlugIcon),
  /** Taking an app out (Disconnect): the plug and its socket apart. */
  unplug: ph(PlugsIcon),
  blocks: ph(ShapesIcon),
  lock: ph(LockIcon),
  /** A key: pairing another computer with a one-time code (Add environment's With a code). */
  key: ph(KeyIcon),
  /** A login in Vault: a site's user name and password. */
  password: ph(PasswordIcon),
  effort: ph(GaugeIcon),
  /** How fast the model writes (the speed under the message box). */
  speed: ph(GaugeIcon),
  laptop: ph(LaptopIcon),
  /** An app that started a session through Liner MCP (Grok Bot), where a row says where the session runs. */
  robot: ph(RobotIcon),
  /** Settings › Vault, and Settings › Liner plan (a computer in our cloud, which isn't here yet). */
  vault: ph(VaultIcon),
  cloud: ph(CloudIcon),
  details: ph(ArticleIcon),
  terminal: ph(TerminalIcon),
  push: ph(UploadSimpleIcon),
  download: ph(DownloadSimpleIcon),
  external: ph(ArrowSquareOutIcon),
  file: ph(FileIcon),
  plus: ph(PlusIcon),
  close: ph(XIcon),
  expand: ph(ArrowsOutIcon),
  wrap: ph(TextAlignLeftIcon),
  /** Show spaces and tabs: the pilcrow, as editors mark their invisibles. */
  pilcrow: ph(ParagraphIcon),
  /** Fold or unfold every file of a diff: two chevrons apart, up and down. */
  fold: ph(CaretUpDownIcon),
  /** A folded row's small triangle: it points down open, and the row turns it to point at the words shut. */
  twist: ph(CaretDownIcon, { weight: "fill" }),
  usage: ph(ChartBarIcon),
  timeline: ph(ChartBarHorizontalIcon),
  settings: ph(GearIcon),
  globe: ph(GlobeIcon),
  undo: ph(ArrowUUpLeftIcon),
  /** Carry on (work begun elsewhere): a path that bends and goes on. */
  carry: ph(ArrowBendUpRightIcon),
  /** Answer one message of a chat, and react to it (bots/MessageActions.tsx). */
  reply: ph(ArrowBendUpLeftIcon),
  smile: ph(SmileyIcon),
  /** Past a question, with no answer given. */
  skip: ph(ArrowLineRightIcon),
  commit: ph(GitCommitIcon),
  drag: ph(DotsSixVerticalIcon),
  info: ph(InfoIcon),
  help: ph(QuestionIcon),
  /** Quit, in your menu. */
  power: ph(PowerIcon),
  /** A folder one place up or down in its list. */
  up: ph(ArrowUpIcon),
  down: ph(ArrowDownIcon),
  layers: ph(StackIcon),
  /** The four-point star, for AI pictures and brand starts in Design only; whatever an agent made or is takes `mark`. */
  sparkle: ph(SparkleIcon),
  refresh: ph(ArrowClockwiseIcon),
  copy: ph(CopyIcon),
  /** The rest of what a right-click does with words (WordsMenu.tsx): out, in, all of it, and asked about. */
  cut: ph(ScissorsIcon),
  paste: ph(ClipboardTextIcon),
  selectAll: ph(SelectionAllIcon),
  quote: ph(QuotesIcon),
  edit: ph(PencilSimpleIcon),
  trash: ph(TrashIcon),
  /** Add-ons: a puzzle piece, as browsers and editors mark extensions. */
  puzzle: ph(PuzzlePieceIcon),
  /** How hard it thinks: three bars that step up, as many dark as the level (1 to 3). A meter, so it stays drawn by hand. */
  level: ({ n = 2, ...p }: P & { n?: number }) => (
    <S {...p} w={2.5}>
      <path d="M4 12.25v-2.5" strokeOpacity={n >= 1 ? 1 : 0.28} />
      <path d="M8 12.25v-5.5" strokeOpacity={n >= 2 ? 1 : 0.28} />
      <path d="M12 12.25v-8.5" strokeOpacity={n >= 3 ? 1 : 0.28} />
    </S>
  ),
  /** Goes ahead on its own: two arrowheads. */
  auto: ph(CaretDoubleRightIcon),
  /** The session's list folded to its small rail (`small`), and opened again (`big`): the way each press moves its edge. */
  small: ph(CaretDoubleRightIcon),
  big: ph(CaretDoubleLeftIcon),
  /** Keeps this computer awake. */
  coffee: ph(CoffeeIcon),
  /** Goes on on another computer, and moves to another project. */
  goOn: corner(CloudIcon, LaptopIcon, { x: 116, y: 108, k: 0.56, cx: 190, cy: 184, r: 74 }),
  moveTo: corner(FolderIcon, ArrowUpRightIcon, { x: 128, y: 118, k: 0.5, cx: 196, cy: 188, r: 66 }),
  /** Opens in another app. */
  openIn: ph(ArrowUpRightIcon),
  /** A whole conversation as one text. */
  text: ph(FileTextIcon),
  /** The box's commands: a prompt in a window, apart from the open prompt of `terminal`. */
  slash: ph(TerminalWindowIcon),
  more: ph(DotsThreeIcon, { weight: "bold" }),
  fork: ph(GitForkIcon),
  sliders: ph(SlidersHorizontalIcon),
  contrast: ph(CircleHalfIcon),
  bell: ph(BellIcon),
  keyboard: ph(KeyboardIcon),
  chip: ph(CpuIcon),
  /** The Reviewer, wherever it is meant: another model that reads. The shield is what may happen without asking (Permissions) and what is safe (Security, add-ons). */
  reviewer: ph(EyeglassesIcon),
  shield: ph(ShieldCheckIcon),
  shieldOff: ph(ShieldSlashIcon),
  box: ph(ArchiveIcon),
  back: ph(ArrowLeftIcon),
  forward: ph(ArrowRightIcon),
  pr: ph(GitPullRequestIcon),
  merge: ph(GitMergeIcon),
  link: ph(LinkIcon),
  device: ph(DeviceMobileIcon),
  camera: ph(CameraIcon),
  target: ph(CursorIcon),
  /** Design, the surface and Liner Design: a brush, so it is never taken for a pen that edits words. */
  design: ph(PaintBrushIcon),
  play: ph(PlayIcon),
  /** Stop all work in a group chat (Go on carries it on): a pause, not the turn's square Stop. */
  pause: ph(PauseIcon),
  /** A group chat: the Bots +'s New group chat. */
  group: ph(UsersThreeIcon),
  /** A dev server: racks. */
  server: ph(HardDrivesIcon),
  bolt: ph(LightningIcon),
  /** A model run in its tool's faster way (the model card's Fast). */
  fast: ph(FastForwardIcon),
  clock: ph(ClockIcon),
  /** A calendar page: a period to pick (Security's Overview). */
  calendar: ph(CalendarBlankIcon),
  hand: ph(HandPalmIcon),
  comment: ph(ChatIcon),
  label: ph(TagIcon),
  eye: ph(EyeIcon),
  /** Out of a list, still there: Hide from sidebar. */
  eyeOff: ph(EyeSlashIcon),
  /** In a window of its own. */
  windows: ph(BrowsersIcon),
  offline: ph(WifiSlashIcon),
  home: ph(HouseIcon),
  rotate: ph(ArrowCounterClockwiseIcon),
  inbox: ph(TrayIcon),
  /** A check on a pull request that passed, or failed (Inbox's Checks): ringed, so they read as a result, not as Settle or Close. */
  checkPassed: ph(CheckCircleIcon),
  checkFailed: ph(XCircleIcon),
  dot: (p: P) => <S {...p} w={0}><circle cx="8" cy="8" r="3" fill="currentColor" /></S>,
  /** Not started, or waiting its turn: an empty ring, the size of the tick's reach, so a list of steps keeps one column. */
  ring: (p: P) => <S {...p}><circle cx="8" cy="8" r="4.25" /></S>,
  /** The step in work, held still: the same ring with its middle lit (line and dot, 2026-11-27). */
  now: (p: P) => <S {...p}><circle cx="8" cy="8" r="4.25" /><circle cx="8" cy="8" r="1.75" fill="currentColor" stroke="none" /></S>,
  star: ph(StarIcon),
  /** A favourite: the star filled, where `star` is the outline to tick. */
  starOn: ph(StarIcon, { weight: "fill" }),
  flow: ph(FlowArrowIcon),
  alert: ph(WarningIcon),
  monitor: ph(MonitorIcon),
  tablet: ph(DeviceTabletIcon),
  code: ph(CodeIcon),
  /** Goes ahead by itself (the Auto permission): a step forward, up to a bar. */
  ahead: ph(SkipForwardIcon),
  /** One model on its own: a single node. */
  node: ph(RadioButtonIcon),
  /** An issue: a ringed dot, as the trackers draw it. */
  issue: ph(RadioButtonIcon),
  minus: ph(MinusIcon),
  fit: ph(CornersOutIcon),
  /** Actual size, 100%: a 1, as `expand` already means the full canvas. */
  actual: ph(NumberSquareOneIcon),
  tool: ph(WrenchIcon),
  /** Who leads, and who builds (Settings, Fusion). */
  compass: ph(CompassIcon),
  hammer: ph(HammerIcon),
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
  toggle: ph(ToggleRightIcon),
  /** Thinking: a bubble with three dots, the agent mid-thought. */
  think: ph(ChatCircleDotsIcon),
  /** Asks before it goes on: a bubble with words in it. */
  ask: ph(ChatCircleTextIcon),
  /** Some package: a plain cube, for a model or tool with no logo of its own. */
  cube: ph(CubeIcon),
  /** A bot's own settings: who it is, what it knows how to do, what it remembers, its files, a copy to share. */
  idcard: ph(IdentificationCardIcon),
  book: ph(BookOpenIcon),
  brain: ph(BrainIcon),
  files: ph(FilesIcon),
  share: ph(ShareNetworkIcon),
  bulb: ph(LightbulbIcon),
  wand: ph(MagicWandIcon),
  shuffle: ph(ShuffleIcon),
};

/** An agent's glyph, for its disc. The ids are what saved profiles hold, so they keep their names when a drawing changes: `sun` is drawn as a planet, `scope` as a crosshair, `pen` as the pencil, and `spark` (the default, a custom agent) as the mark in one ink. */
export function Glyph({ glyph, size = 14 }: { glyph: AgentGlyph; size?: number }) {
  switch (glyph) {
    case "sun":
      return <PlanetIcon size={size} weight={WEIGHT} aria-hidden />;
    case "moon":
      return <MoonIcon size={size} weight="fill" aria-hidden />;
    case "pen":
      return <I.edit size={size} />;
    case "code":
      return <I.code size={size} />;
    case "scope":
      return <CrosshairIcon size={size} weight={WEIGHT} aria-hidden />;
    case "lens":
      return <I.search size={size} />;
    case "shapes":
      return <ShapesIcon size={size} weight={WEIGHT} aria-hidden />;
    case "leaf":
      return <LeafIcon size={size} weight={WEIGHT} aria-hidden />;
    default:
      return <I.markMono size={size} />;
  }
}

/*
  The navigation icons, for the sidebar's rows, the rail of surfaces and the top row: the same Phosphor glyphs as `I`
  at 20px. A few mean something of their own here (the session's details, Security's findings).
*/
const n = (Glyph: PhosphorIcon, o: { weight?: IconWeight; mirrored?: boolean } = {}) => ph(Glyph, { ...o, fallback: 20 });
/** A glyph with a small plus at its corner, in the hand of Phosphor's own ShieldPlus: the corner is cut away and the plus stands in the gap, so the two never touch at 18px. */
const withPlus = (Glyph: PhosphorIcon) =>
  function WithPlus({ size = 20, className, style }: P) {
    const cut = useId();
    return (
      <svg width={size} height={size} viewBox="0 0 256 256" fill="currentColor" className={className} style={style} aria-hidden focusable={false}>
        <mask id={cut}>
          <rect width="256" height="256" fill="#fff" />
          <circle cx="202" cy="202" r="64" fill="#000" />
        </mask>
        <g mask={`url("#${cut}")`}>
          <Glyph size={256} weight={WEIGHT} />
        </g>
        <path d="M202 158a8 8 0 0 1 8 8v28h28a8 8 0 0 1 0 16h-28v28a8 8 0 0 1-16 0v-28h-28a8 8 0 0 1 0-16h28v-28a8 8 0 0 1 8-8Z" />
      </svg>
    );
  };
export const N = {
  sidebar: n(SidebarSimpleIcon),
  back: n(ArrowLeftIcon),
  forward: n(ArrowRightIcon),
  plus: n(PlusIcon),
  search: n(MagnifyingGlassIcon),
  /** Cards laid out as tiles (Liner Design's Library, as cards). */
  tiles: n(SquaresFourIcon),
  /** The Library, and Liner Design's own of every design you have: a stack of cards. */
  library: n(CardsThreeIcon),
  puzzle: n(PuzzlePieceIcon),
  routines: n(ClockCounterClockwiseIcon),
  settings: n(GearIcon),
  session: n(ArticleIcon),
  changes: n(PlusMinusIcon),
  folder: n(FolderIcon),
  globe: n(GlobeIcon),
  terminal: n(TerminalIcon),
  design: n(PaintBrushIcon),
  agents: n(UsersIcon),
  app: n(AppWindowIcon),
  /** Liner Security's Overview: a shield, as the face's own mark. */
  shield: n(ShieldIcon),
  /** Start a scan: the shield with a plus, so it never reads as Overview's shield (board 6, FACES-20). */
  shieldPlus: n(ShieldPlusIcon),
  /** Findings: a list being looked through. */
  findings: n(ListMagnifyingGlassIcon),
  comment: n(ChatIcon),
  pr: n(GitPullRequestIcon),
  link: n(LinkIcon),
  device: n(DeviceMobileIcon),
  issue: n(RadioButtonIcon),
  /** Inbox at the rail's foot: everything that waits for you in one tray. */
  inbox: n(TrayIcon),
  more: n(DotsThreeIcon, { weight: "bold" }),
  /** The rail's places and what is at its foot (Rail.tsx). The one whose list is open is the same glyph filled in. */
  home: n(HouseIcon),
  homeOn: n(HouseIcon, { weight: "fill" }),
  bots: n(GhostIcon),
  botsOn: n(GhostIcon, { weight: "fill" }),
  designOn: n(PaintBrushIcon, { weight: "fill" }),
  security: n(ShieldCheckIcon),
  securityOn: n(ShieldCheckIcon, { weight: "fill" }),
  shelf: n(StackIcon),
  shelfOn: n(StackIcon, { weight: "fill" }),
  inboxOn: n(TrayIcon, { weight: "fill" }),
  /** What New makes in each place (Sidebar.tsx): a note to write on, and the place's own glyph with a plus. Security's is `shieldPlus`, which Phosphor draws itself. */
  newSession: n(NotePencilIcon),
  newBot: withPlus(GhostIcon),
  newDesign: withPlus(PaintBrushIcon),
  /** You, where the system gave no name to take an initial from. */
  you: n(UserIcon),
  caretL: n(CaretLeftIcon),
  caretR: n(CaretRightIcon),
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
  const { letters } = BRANDS[kind];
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
