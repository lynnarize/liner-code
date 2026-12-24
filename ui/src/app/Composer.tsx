/*
  The composer. One card, the same on Home, in a session, in Liner Design and in Liner Security: you
  write in it, and under what you write one row: the + on the left, then any start choice that
  differs from its default; on the right who works, the permissions and Send. One purpose, one
  control: a default stays out of sight. In a session what waits at the box (an ask, a sign-in, no
  internet, work to land) is one card of its own over it (`dock`). Over what you write, inside the
  box's own card and only while there is something to say, its rows: an ask docked here first (a
  bot's chat, Liner Design), then the prompt check, a drawing on
  the canvas or a face's own rows, then what's queued, each parted by a rule (app.css .lc-tray).

  - The + menu: attach files, the `/`, `$` and `@` lists, then the face's own start choices
    (Home's mode, Liner Design's skills and size), each with its value at the row's end.
  - Who works on this, and how hard: one panel (WhoPanel) with a search over every tool, Fusion
    (a lead with a sidekick it hands work to), a few of the tool's models, all of them, your
    agents, the tool and the effort. Picking Fusion shows who leads and who's its sidekick.
  - Access is Auto, Manual or Reviewer decides, with Full access last.
  - @ finds your bots, a folder or a file in the project; a message that names a bot goes to that bot's chat instead, and a
    line over the box says so (at-bots.ts). Files come from the + menu, a paste or a drop.
  - While an agent works, Enter queues the message for when the turn ends; ⌘Enter steers the
    running turn instead. Your pick becomes what Enter does. A queued message can be sent now
    (⌘⇧Enter for the first), or edited where it waits.
  - A paste of 32 KiB or more comes as a text file. Drafts outlast a restart.
*/
import { Fragment, isValidElement, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as KeyEvent, type ReactNode, type RefObject } from "react";
import type { Access, Bot, CommandInfo, SkillInfo, Effort, OnceRun, PairTuning, PairWays, Project, ProviderInfo, QueuedMessage, Item, SessionMode, SidekickClass, Thread } from "@contracts";
import { botsShown, castOf, frontierClass, listedHere, openCodeHasGo, picturesOf, shortlistOf, splitModel, waysOf } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { shownWords } from "./chat-cards.ts";
import { is } from "./keymap";
import { anyModal, MODAL } from "./menu-keys";
import { mirror } from "./mdMirror";
import { isPrompt, onStream, rpc, useEngine, useItemsWhere } from "./engine";
import { tr } from "./lang.ts";
import { serverName } from "./bots/server-words";
import { turnStartOf } from "./stop-clock";
import { Glyph, I, ModelMark, StateMark } from "./icons";
import { computerOf, MirrorChip } from "./mirror";
import { ACCESS_LEVELS, accessOf, ago, agentOf, compact, designPart, effortIn, effortsFor, isModelAgent, levelName, keepHandOver, markOf, modelLabel, pairEffortFor, pairReady, plural, shortName, wayOf, whoOf, type AccessLevel, type Way, toolMarkOn } from "./model";
import { onComposerInsert, toComposer } from "./Find";
import { loadDraftFiles, saveDraftFiles } from "./draftFiles";
import { EffortLine, EffortPart, FusionMark, ModelPicker, tabOfRef, type EffortHook, type InList } from "./Models";
import { howNote, PICKER, pickCloses, pickerOut, pickSends, stepEffort, type PickHow } from "./picker";
import { SideKeys } from "./TopBar";
import { BackRow, Held, HoverNote, MenuFoot, PanelHead, Pop, Row, Sep, SendButton, Unfold, usePresence } from "./ui";
import { prEnd } from "./surface-row";
import { useLook } from "./look";
import * as os from "./os";
import { drawingOf, setFace } from "./face";
import { Rules, type BoxAsk } from "./Ask";
import { ACCESS_ICONS } from "./access-icons";
import { usePrecheck, type SendHow } from "./Precheck";
import { takesSecrets, withoutKeys } from "@contracts";
import { typedKnown } from "./key-gate";
import { useKeyCatch } from "./VaultCatch";
import { draftRead, draftSaves } from "./kept";
import { cameBack, wentOut, type DraftPlace } from "./draft-back.ts";
import { setEnterMode, useEnterMode } from "./enter-mode.ts";
import { BOX_WORDS, boxTall, boxTurn, coldCompact, commandIconOf, commandsAsk, enterRow, mentionAt, pasteAttaches, skillsFor, stashKeyOf, steersHere, stepRow, suggestionShown, tabRow, takesSuggestion } from "./composer-rules";
import { Speed } from "./Speed";
import { ContextPill, contextPct } from "./ContextPop";
import { useCompact } from "./DetailsParts";
import { prefersReducedMotion } from "@liner/lib/spring";
import { botsFor, botsNamed, canName, handOut, handWords, keepWords, wordsFor } from "./at-bots";
import { BotFace } from "./bots/Face";
import { jobLine } from "./bots/words";
import { keepOnce, KEPT_WORDS, onceKept, onceNow, onceSent, OTHER_TOOL, otherToolWords, ownRuns, pickOnce, shownRuns, takesOnce, turnOnce, type Once } from "./once";
import { ARRIVE_EASE, arrived, arriveMs, arriving, firstOf, freshen, makeStack, partCard, shiftOf } from "./arrive";
import { EXIT_SLACK, MOTION, SETTLE } from "./motion";
import { CAME, useGlide } from "./glide";

/**
  Who works on a session and how. `agent` is the lead (a model, "@<provider>:<model>", or one of
  your agents); `sidekick`, set, makes it a pair: the model the lead hands work to. `review` is the
  session's own word on the Reviewer, unset following Settings. `tuning` is a pair's own changes to
  how it works (contracts' tuning.ts); unset, or a key left out, is automatic. In a patch, `tuning`
  undefined clears the session's own.
*/
export type RunSettings = { agent: string; sidekick?: string; model?: string; effort: Effort; access: Access; review?: boolean; tuning?: PairTuning };
/** `once`: this message only, on another model or effort of the session's tool (the prompt check's "Use <fast model>", Precheck.tsx; the picker's switch, once.ts). */
export type Outgoing = { text: string; files: { name: string; data: string }[]; mode: "queue" | "steer"; once?: string | OnceRun; /** A bot's chat: the message an edited queued message answered, when it goes as a new one. */ reply?: string };

type Props = {
  variant: "home" | "session";
  project: Project;
  thread?: Thread;
  /** Where this box keeps its draft when it has no session: unset is Code's Home. */
  draftKey?: string;
  settings: RunSettings;
  onSettings: (patch: Partial<RunSettings>) => void;
  onSend: (m: Outgoing) => void | Promise<void>;
  onStop?: () => void;
  onNewAgent?: () => void;
  busy?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  /** Home: text a new task starts with (Create your add-on), put in the box and not sent; `at` tells one ask from the next. */
  seed?: { text: string; at: number };
  /** Home: more models given the same ask, to compare and keep one ("@provider:model"). */
  compare?: string[];
  onCompare?: (refs: string[]) => void;
  /** A Home's start choices (Code's mode; Liner Design's skills, size, lean, pictures; the dock's pictures and skills), in the + menu and as chips after it. */
  choices?: PlusChoice[];
  /** Home: the box's text as it changes, so an add-on ask can switch the task's mode. */
  onText?: (text: string) => void;
  /**
    Home: you began a draft by hand (an empty box typed into: true), so the session it starts can open its tool ahead
    (thread.warmNew), or emptied it by hand (false), so that one closes. Only on those changes, never per keystroke.
  */
  onDraft?: (begun: boolean) => void;
  /**
    The card's rows over the field (an ask waiting on you, a scan's row, Liner Design's chat and
    rows, a skill that fits on its Home). A row that renders nothing leaves the head empty, and an
    empty head isn't drawn (app.css reads that with :empty, so a row coming or going needs no word
    from here).
  */
  top?: ReactNode;
  /**
    A session: the one card over the box, apart from it (an ask waiting on you, a tool that is signed out, a bot's work ready to
    land; Session.tsx picks which). It has its own edge, so the box under it stays the box. A part that renders nothing leaves no gap.
  */
  dock?: ReactNode;
  /**
    A session: the ask at the composer (Ask.tsx), which `top` shows. While it's up the box is
    where you tell the agent what to do instead, and Enter and Esc answer it as askKey says. A plan
    docked there takes the box's words as your changes, from Enter or Send.
  */
  ask?: BoxAsk;
  /**
    Liner Design's dock (design/Dock.tsx) passes these. `chips`: what's selected on the canvas, in
    the input row before the text. `canvas`: this composer is the canvas's own, so it doesn't offer
    "Watch on the canvas".
  */
  chips?: ReactNode;
  canvas?: boolean;
  /** More rows for the `/` list, first (Liner Design's skills): picking one runs `onPick` and takes the typed `/…` away. */
  slashRows?: SlashRow[];
  /** Home: the mode the session would start in, for the prompt check's split (Precheck.tsx); `checkOff`, no prompt check here (Workshop). */
  mode?: SessionMode;
  checkOff?: boolean;
  /** The access level can't be changed here (a Liner Security scan stays at Read only): the chip shows it with a lock, and this tip says why. */
  accessLock?: string;
  /**
    A side chat's box (SideChat.tsx), beside the session's own: one model answers a quick question, so the who panel
    offers no Fusion and no pair; ⌘⇧Enter steers its queue only while it holds the focus; ⌘S keeps its drafts apart.
  */
  aside?: boolean;
  /**
    A session: what its pull request opens on the line under the box (Session.tsx: the panel's Pull request tab). What it
    changed and Changes are no longer on the line (board Foot), so the pull request is all it hands over.
  */
  facts?: { onPr: () => void };
  /**
    Home, with one of your environments picked under the box: what runs there, said as a still chip ("devbox's own model")
    in place of the picker, the access menu, the + and the mode, none of which travel there (only the words go).
  */
  remoteWho?: string;
  /** A session's own box and the New session page: @ offers your bots too, and `onHanded` hears that a message went to them. */
  mates?: { onHanded?: (bots: Bot[]) => void };
  /**
    A bot's chat (bots/BotChat.tsx): the same box, with what belongs to a session left out (who works, the permissions, the
    commands, skills and files lists, the line under it and the prompt check), as the chat only talks and runs on the bot's own
    model. `paused`: it starts nothing until you turn it on, so the box says so and doesn't send. `onLetGo`: the next message
    answers one (its line is in `top`), and Esc in the empty box lets go of it.
  */
  bot?: { name: string; onLetGo?: () => void; paused?: { onTurnOn: () => void; /** Said under the box by its caller (New, With bots), not in a row over it. */ under?: boolean }; /** A group chat's box: what @ offers in place of files, its bots (bots/GroupChat.tsx). */ at?: AtRow[] };
};
/** A row of a group chat's @ list: a bot's face, its name and what picking it does; it puts "@Name " in the box, or runs `pick` (Bring it in). */
export type AtRow = { key: string; name: string; note: string; icon: ReactNode; pick?: () => void };
export type SlashRow = { name: string; hint?: string; note?: string; tag?: string; onPick: () => void };
/**
  A start choice of a face, kept in the + menu as a row with its value at the end: the row opens
  `body` in the menu's own place (`done` closes the menu). `chip`, when the caller sets it, stands
  after the + in the box's row: a choice that differs from its default, or one to keep in sight.
*/
export type PlusChoice = { key: string; label: string; icon: ReactNode; value?: ReactNode; say?: string; body: (done: () => void) => ReactNode; chip?: ReactNode };

/** A choice after the +, as the box shows one that isn't the default: its icon, its name, and a cross that puts the default back. */
export function ChoiceChip({ icon, label, clear, className }: { icon?: ReactNode; label: ReactNode; clear?: { label: string; onClear: () => void }; className?: string }) {
  return (
    <span className={className ? `lc-plus-chip ${className}` : "lc-plus-chip"}>
      {icon}
      <span className="lc-chip-name">{label}</span>
      {clear && (
        <button type="button" className="l-focus" aria-label={clear.label} title={clear.label} onClick={clear.onClear}>
          <I.close size={12} />
        </button>
      )}
    </span>
  );
}

/**
  A box to write to an agent outside the message box (a line in Changes, an agent at work, a comment
  on the canvas, a picture, an add-on to make): the same field with the same square Send inside it,
  which is Stop while `stop` is given and nothing is written. Enter sends (Shift-Enter is a new line
  in a box of several lines); Escape runs `onEscape`. Nothing goes under it: Send is the one button.
  With `enter="line"` (a box whose Send costs money each press, a paid picture) Enter is a new line and
  only ⌘Enter (Ctrl+Enter off the Mac) sends, so a stray Enter spends nothing.
*/
export function SendBox({ value, onChange, onSend, placeholder, label = "Message", lines, autoFocus, stop, disabled, field, onEscape, className, enter = "send", sendOff }: { value: string; onChange: (v: string) => void; onSend: () => void; placeholder?: string; label?: string; lines?: number; autoFocus?: boolean; stop?: { onStop: () => void; title?: string }; disabled?: boolean; field?: RefObject<HTMLInputElement | HTMLTextAreaElement | null>; onEscape?: () => void; className?: string; enter?: "send" | "line"; sendOff?: boolean }) {
  const ready = Boolean(value.trim()) && !disabled && !sendOff;
  const keys = (e: KeyEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    // Enter that picks an input method's word isn't a send.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (enter === "line" && e.key === "Enter") {
      if (!(os.macKeys ? e.metaKey : e.ctrlKey)) return;
      e.preventDefault();
      if (ready) onSend();
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (ready) onSend();
    } else if (e.key === "Escape" && onEscape) {
      e.preventDefault();
      onEscape();
    }
  };
  // One ref for either field: the caller only focuses it.
  const common = { ref: field as RefObject<never> | undefined, value, autoFocus, placeholder, "aria-label": label, disabled, onKeyDown: keys };
  return (
    <div className={className ? `lc-sbox ${className}` : "lc-sbox"}>
      {lines && lines > 1 ? <textarea {...common} rows={lines} onChange={(e) => onChange(e.target.value)} /> : <input {...common} onChange={(e) => onChange(e.target.value)} />}
      {/* Where Enter makes a new line (a paid picture), only ⌘Enter sends: the one key the tip still names, since nothing else says it. */}
      <SendButton ready={ready} disabled={!ready} stop={stop} label="Send" title={enter === "line" ? `Send (${os.mod}Enter)` : "Send"} onSend={onSend} />
    </div>
  );
}

type PlusRow = { key: string; label: string; icon: ReactNode; kbd?: string; title?: string; disabled?: boolean; onPick: () => void };
/** The arrow keys walk a menu's buttons (Home and End to its ends), except inside a group that takes them itself (a segmented switch). */
function roveButtons(e: KeyEvent<HTMLElement>) {
  if (e.defaultPrevented || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
  if (e.target instanceof HTMLElement && e.target.closest("[role='radiogroup'], [role='tablist'], input, textarea")) return;
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled)")];
  if (!rows.length) return;
  const i = rows.indexOf(document.activeElement as HTMLElement);
  const to = e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : i < 0 ? 0 : (i + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
  rows[to]?.focus();
  e.preventDefault();
}

/**
  Drawn last in a menu whose list gives way to another in its place: the list that takes over fades in, so the change reads as a page
  turned and not as a blink. The first one comes in with the menu itself.
*/
export function Turned({ page }: { page: string }) {
  const here = useRef<HTMLSpanElement>(null);
  const was = useRef(page);
  useLayoutEffect(() => {
    if (was.current === page) return;
    was.current = page;
    freshen([...(here.current?.parentElement?.children ?? [])]);
  }, [page]);
  return <span ref={here} hidden />;
}

/**
  The + menu: what goes in the message (files, a command, a skill, a file of the project), then
  after a rule the face's start choices. A choice opens in the menu's place with a way back on top;
  Escape goes back first, then closes the menu, and focus returns to the row that opened it.
*/
function PlusMenu({ rows, choices, close }: { rows: PlusRow[]; choices: PlusChoice[]; close: () => void }) {
  const [open, setOpen] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const choice = choices.find((c) => c.key === open);
  const focus = (sel: string) => requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(sel)?.focus({ preventScroll: true }));
  const back = () => {
    const was = open;
    setOpen("");
    focus(`[data-opens="${was}"]`);
  };
  const go = (key: string) => {
    setOpen(key);
    focus("[data-on], button:not(:disabled):not([data-back])");
  };
  return (
    <div
      ref={box}
      className="lc-plus-menu"
      onKeyDown={(e) => {
        if (e.key === "Escape" && choice && !e.defaultPrevented) {
          e.preventDefault();
          return back();
        }
        roveButtons(e);
      }}
    >
      {choice ? (
        <>
          <BackRow name={choice.label} rove={false} onBack={back} />
          {choice.body(close)}
        </>
      ) : (
        <>
          {/* The app's menu rows (ui.tsx Row): a choice's value with its ›, at the right end in grey. */}
          {rows.map((r) => (
            <Row key={r.key} title={r.label} icon={r.icon} note={r.title} disabled={r.disabled} onPick={() => (close(), r.onPick())} />
          ))}
          {choices.length > 0 && <Sep />}
          {choices.map((c) => (
            <Row key={c.key} title={c.label} icon={c.icon} end={c.value} opens={c.key} label={`${c.label}${c.say ? `: ${c.say}` : ""}. Change it`} onPick={() => go(c.key)} />
          ))}
        </>
      )}
      <Turned page={choice ? open : ""} />
    </div>
  );
}

/*
  What gives way, in order, when the tray's controls don't fit on one line: the queue-or-steer
  note shortens, then keeps only its key; access keeps only its icon, who drops its effort and then
  its name; last, the row wraps. Each is tried until nothing spills, so a long name or a narrow window costs words,
  never an overlap. It refits when the
  tray resizes, a control changes, or a font arrives.
*/
const GIVE = ["short", "note", "access", "effort", "who", "wrap"];
/*
  On the one-line box (`one`) the controls stand beside the words, so what must fit is the words' own room: the same things
  give way until the words have BOX_WORDS, and nothing wraps, since a box too narrow for that is tall (composer-rules.ts).
*/
/** One empty list for a thread with no items yet, never a fresh [] in a selector (Stop's clock, turnStartOf). */
const NO_TURN: Item[] = [];
function useTrayFit(tray: RefObject<HTMLDivElement | null>, one: boolean) {
  useLayoutEffect(() => {
    const row = tray.current;
    if (!row) return;
    const card = row.parentElement!;
    const words = one ? card.querySelector<HTMLElement>(":scope > .lc-field-box") : null;
    const steps = words ? GIVE.slice(0, -1) : GIVE;
    const spills = () => (words ? card.clientWidth > 0 && words.clientWidth < BOX_WORDS : row.scrollWidth > row.clientWidth);
    const fit = () => {
      let n = 0;
      row.dataset.give = "";
      while (n < steps.length && spills()) row.dataset.give = steps.slice(0, ++n).join(" ");
    };
    const sizes = new ResizeObserver(fit);
    const watch = () => {
      sizes.disconnect();
      // On the one line the row draws no box of its own (app.css), so its room is the card's.
      for (const el of [words ? card : row, ...row.children]) sizes.observe(el);
      fit();
    };
    watch();
    const changes = new MutationObserver(watch);
    changes.observe(row, { childList: true, subtree: true, characterData: true });
    document.fonts.addEventListener("loadingdone", fit);
    return () => (sizes.disconnect(), changes.disconnect(), document.fonts.removeEventListener("loadingdone", fit));
  }, [tray, one]);
}

/** One canvas for every box: it measures a line of words without touching the page, so a key costs no layout. */
let ruler: CanvasRenderingContext2D | null = null;
/** The field's own font for the canvas. From its parts: the page gives no `font` shorthand for a field with its kerning off. */
const fontOf = (el: HTMLElement) => {
  const s = getComputedStyle(el);
  return `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
};
/** How wide a line of the box's words is, in px, in the field's font (fontOf). */
function wordsWide(text: string, font: string) {
  // No line of the box holds this many, whatever the letters.
  if (text.length > 400) return Infinity;
  ruler ??= document.createElement("canvas").getContext("2d");
  if (!ruler) return 0;
  ruler.font = font;
  // The field draws without kerning (surfaces.css .lc-field-box), so its mirror lines up.
  ruler.fontKerning = "none";
  // A canvas draws a tab as one space; the field gives it up to eight.
  return ruler.measureText(text.replaceAll("\t", "        ")).width;
}

/** A command row's icon, by its name (composer-rules.ts commandIconOf). */
function CommandIcon({ name }: { name: string }) {
  const Icon = (I as Record<string, (p: { size?: number }) => ReactNode>)[commandIconOf(name)] ?? I.slash;
  return <Icon size={14} />;
}

type Choice = { key: string; insert: string; label: string; kind: "@" | "/" | "$" | "#"; hint?: string; note?: string; path?: string; tag?: string; pick?: () => void; /** A folder: its own icon. */ dir?: true; /** A bot: its face, drawn in the file's icon's place. */ icon?: ReactNode };
const commandCache = new Map<string, Promise<{ commands: CommandInfo[]; skills: SkillInfo[] }>>();
const commandsFor = (projectId: string, agent: string, threadId: string | undefined, aside: boolean) => {
  const { key, ask } = commandsAsk(projectId, agent, threadId, aside);
  if (!commandCache.has(key)) commandCache.set(key, rpc("agent.commands", ask).catch(() => ({ commands: [], skills: [] })));
  return commandCache.get(key)!;
};

/** The name the who chip's slide goes by, as Queue and Steer come and go. */
const PILLS = "lc-pills";
/** How long Stop reads as heard while the turn goes on. */
const HALT_MS = 4000;
const LINE = 22;
const MAX_LINES = 8;

/*
  Drafts last: one per session and one for Home, in localStorage, so a restart finds them. A sent
  draft goes, and only the 50 newest are kept. Storage can be
  full or shut (a private window): then a draft lasts as long as the composer.
*/
const DRAFTS = "lc:drafts:v1";
const MAX_DRAFTS = 50;
type Drafts = Record<string, { text: string; at: number }>;
function readDrafts(): Drafts {
  try {
    const v = JSON.parse(localStorage.getItem(DRAFTS) || "{}") as unknown;
    return v && typeof v === "object" ? (v as Drafts) : {};
  } catch {
    return {};
  }
}
/** What is written under a key and not sent: a session's id, "home", or another box of its own (the Inbox's answers). */
export const draftOf = (key: string) => readDrafts()[key]?.text ?? "";
export function keepDraft(key: string, text: string) {
  // A key waiting in the words (VaultCatch.tsx) is never written down with them.
  text = withoutKeys(text, undefined, typedKnown);
  try {
    const all = readDrafts();
    if ((all[key]?.text ?? "") === text) return;
    if (text.trim()) all[key] = { text, at: Date.now() };
    else delete all[key];
    const newest = Object.entries(all)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, MAX_DRAFTS);
    localStorage.setItem(DRAFTS, JSON.stringify(Object.fromEntries(newest)));
  } catch {
    // Full or shut: the draft stays in the field.
  }
}

/** Words written to a session elsewhere, put after its draft for its composer to find when it opens. */
export function addToDraft(key: string, text: string) {
  const was = draftOf(key);
  keepDraft(key, was.trim() ? `${was.trimEnd()}\n\n${text}` : text);
}

/** The boxes on screen now, by their draft key (a session's id, "home", "design-home"), each with what it holds. */
const shownBoxes = new Map<string, DraftPlace<File>>();
/**
  Words put in a box from elsewhere, to send with its own Send (a lean from a site, a brand to start
  with): at the caret of the box when it's on screen, else after its draft, which it finds when it
  opens (a session just made, its dock not drawn yet).
*/
export function seedComposer(key: string, text: string) {
  if (shownBoxes.has(key)) toComposer(key, text);
  else addToDraft(key, text);
}

/** Files waiting to go, by draft: kept in memory, and in IndexedDB so a reload doesn't lose them (draftFiles.ts). */
const draftFiles = new Map<string, File[]>();
function keepFiles(key: string, files: File[]) {
  // Newest last, and at most MAX_DRAFTS drafts' files, as the drafts themselves are kept: a session left with files long ago lets them go.
  draftFiles.delete(key);
  if (files.length) draftFiles.set(key, files);
  for (const k of draftFiles.keys()) if (draftFiles.size > MAX_DRAFTS) draftFiles.delete(k);
  if (draftSaves(key, files)) void saveDraftFiles(key, files, MAX_DRAFTS);
}
/** Where a send whose box has gone finds its draft: in the box on screen for it by now, else as it is kept (draft-back.ts). */
const draftPlace = (key: string): DraftPlace<File> => shownBoxes.get(key) ?? { words: () => draftOf(key), files: () => draftFiles.get(key) ?? [], set: (text, files) => (keepDraft(key, text), keepFiles(key, files)) };
/** Each file's own name for as long as it is attached: by its place in the row, taking one away made every chip after it anew, all of them blinking out and in. */
const fileKeys = new WeakMap<File, number>();
let filesSeen = 0;
export const fileKey = (f: File) => fileKeys.get(f) ?? (fileKeys.set(f, ++filesSeen), filesSeen);
/** One attached file: its picture or icon, its name and size, and the way to take it off. Its picture is loaded once, for as long as the chip is there. */
function FileChip({ file, onRemove }: { file: File; onRemove: () => void }) {
  const picture = file.type.startsWith("image/");
  const [src, setSrc] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (!picture) return;
    const url = URL.createObjectURL(file);
    setSrc(url);
    // Not at once: the chip taken away is still seen for a moment, fading (arrive.ts makeStack).
    return () => void window.setTimeout(() => URL.revokeObjectURL(url), MOTION.menuOut + EXIT_SLACK);
  }, [file, picture]);
  return (
    <span className="lc-file-chip" data-image={picture || undefined}>
      {/* Its room is there before the picture is, so the chips after it have their places from the first frame. */}
      {!picture ? <I.file size={14} /> : src ? <img src={src} alt="" className="lc-file-thumb" /> : <span className="lc-file-thumb" />}
      <span className="lc-file-n" title={file.name}>{file.name}</span>
      <span>{file.size < 1024 ? `${file.size} B` : `${Math.round(file.size / 1024)} KB`}</span>
      <button type="button" className="l-focus" aria-label={`Remove ${file.name}`} onClick={onRemove}>
        <I.close size={12} />
      </button>
    </span>
  );
}

/*
  The one card over the box (Composer's `dock`), in a place of its own that is there with or without it: a card that goes, or gives
  way to another kind of card, leaves its picture there for the moment of its fade (arrive.ts partCard).
*/
function DockCard({ children }: { children: ReactNode }) {
  const card = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = card.current;
    return () => partCard(el);
  }, []);
  return (
    <div ref={card} className="lc-dock">
      {children}
    </div>
  );
}
function DockPlace({ dock, ask }: { dock: ReactNode; ask?: BoxAsk }) {
  // Asks to run something come one after another in one card (Ask.tsx CommandAsk moves its words on); every other card is itself.
  const id = !dock ? "" : !ask ? "card" : ask.kind === "command" && !ask.it.secret && !ask.it.login ? "ask" : ask.it.id;
  const type = isValidElement(dock) ? dock.type : null;
  const last = useRef<{ id: string; type: unknown; n: number }>({ id, type, n: 0 });
  if (last.current.id !== id || last.current.type !== type) last.current = { id, type, n: last.current.n + 1 };
  return <div className="lc-dock-at">{dock && <DockCard key={last.current.n}>{dock}</DockCard>}</div>;
}

/** How long after the last word of a drag over the window it counts as gone: the browser can miss saying that it left. */
const DRAG_GONE_MS = 500;
/** Whether files are being dragged anywhere over the window, for a box on screen that takes them (`takes`) to show where they can go. */
function useFilesNear(box: RefObject<HTMLElement | null>, takes: boolean) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!takes) return setNear(false);
    let timer = 0;
    const gone = () => (window.clearTimeout(timer), setNear(false));
    const over = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(gone, DRAG_GONE_MS);
      // A box kept out of sight (another session's), or under a dialog, takes nothing.
      setNear(Boolean(box.current?.offsetHeight) && !anyModal(document.querySelectorAll(MODAL)));
    };
    const left = (e: DragEvent) => e.relatedTarget === null && gone();
    window.addEventListener("dragenter", over, true);
    window.addEventListener("dragover", over, true);
    window.addEventListener("dragleave", left, true);
    window.addEventListener("drop", gone, true);
    window.addEventListener("dragend", gone, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("dragenter", over, true);
      window.removeEventListener("dragover", over, true);
      window.removeEventListener("dragleave", left, true);
      window.removeEventListener("drop", gone, true);
      window.removeEventListener("dragend", gone, true);
    };
  }, [takes]);
  return near;
}

/** What a queued message carries while it's dragged to a new place: a type of its own, as text it would drop its id into the message box. */
const QUEUED_DRAG = "application/x-liner-queued";
const MAX_FILES = 10;

/**
  You started writing in a session: its tool opens now, so it's up by the time you send (thread.warm; the engine decides whether
  it can). Once per session until a turn has run there since, or WARM_AGAIN_MS have passed (the engine closes an unused one then).
  Not on opening a session or clicking through them: only a draft you begin by hand.
*/
const warmed = new Map<string, { at: number; turns: number }>();
const WARM_AGAIN_MS = 10 * 60_000;
function warmFor(t: Thread) {
  if (t.status === "running" || t.archived || t.sideOf) return;
  const w = warmed.get(t.id);
  if (w && w.turns === t.turns && Date.now() - w.at < WARM_AGAIN_MS) return;
  warmed.set(t.id, { at: Date.now(), turns: t.turns });
  void rpc("thread.warm", { id: t.id }).catch(() => {});
}

/** A paste this big (in bytes) comes as a text file. */
const PASTE_AS_FILE = 32 * 1024;
const bytesOf = (s: string) => (s.length * 3 < PASTE_AS_FILE ? s.length : new TextEncoder().encode(s).byteLength);
/** pasted-143205.txt, by the time of the paste; a second in the same second gets -2. */
function pastedName(taken: string[]) {
  const d = new Date();
  const stamp = [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join("");
  for (let i = 1; ; i++) {
    const name = `pasted-${stamp}${i > 1 ? `-${i}` : ""}.txt`;
    if (!taken.includes(name)) return name;
  }
}

/** No bots: the same empty list each time, so nothing redraws for it. */
const NO_BOTS: Bot[] = [];
/** The who panel's list of your agents (no tool has this id). */
const AGENTS_TAB = "@agents";
/** The Demo has a row of its own in this panel (Demo run): the model lists in it leave it out, so it's never a lead, a sidekick or a model of its own. */
const notDemo = (p: ProviderInfo) => p.id !== "demo";
/**
  The tools whose models the picker lists: ready, with models to list, the Demo apart (it has a row
  of its own). A tool whose every model is left out (Hermes with only OpenCode Go's, while OpenCode
  has Go: listedHere, judged on `every` tool) isn't one.
*/
const toolsOf = (providers: ProviderInfo[], every: ProviderInfo[] = providers) => {
  const goHere = openCodeHasGo(every);
  return providers.filter((p) => p.available && p.adapter && p.id !== "demo" && p.models.some((m) => listedHere(p.id, m, goHere)));
};

const toBase64 = (f: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });

export function Composer({ variant, project, thread, draftKey: draftAt, settings: runsNow, onSettings: change, onSend, onStop, onNewAgent, busy, placeholder, autoFocus, seed, compare = [], onCompare, choices = [], onText, onDraft, top, dock, chips, canvas, slashRows, ask, mode: sessionMode, checkOff, accessLock, aside = false, facts, remoteWho, bot, mates }: Props) {
  // A session mirrored from another computer (Thread.remote): it takes words only, and what it runs with is set there.
  const mirrored = variant === "session" && Boolean(thread?.remote);
  // Whether the line under the box shows the session's changes and pull request (Settings, Appearance).
  const look = useLook();
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const draftKey = thread?.id ?? draftAt ?? "home";
  /*
    What the session runs (`own`), and the pick for one message that stands in its place while "Only for the next message" is on
    (once.ts): the box, its picker and its keys all read and change `settings`, and a change goes to the pick or to the session.
  */
  const onceFor = variant === "session" && !aside && !bot && !mirrored && !canvas && !thread?.security ? thread?.id : undefined;
  const [, redrawOnce] = useState(0);
  const own = ownRuns(runsNow, thread?.onceFrom, agentOf(runsNow.agent, agents, providers).effort);
  const ownModel = own.model ?? agentOf(own.agent, agents, providers).model;
  const once = onceFor ? onceNow(own, ownModel, onceKept(onceFor)) : undefined;
  const settings = shownRuns(own, once);
  const setOnce = (next: Once | undefined) => onceFor && (keepOnce(onceFor, next), redrawOnce((n) => n + 1));
  const onSettings = (patch: Partial<RunSettings>) => {
    if (!once) return change(patch);
    const p = pickOnce(once, patch);
    const from = splitModel(ownModel).provider;
    if (p.refused) return void toast("It stays with this session's tool", { description: otherToolWords(providers.find((x) => x.id === from)?.label ?? from) });
    setOnce(p.once ?? undefined);
    if (p.rest) change(p.rest);
  };
  // What ran as the picker opened: the switch gives it back to the session when what you picked since is for one message.
  const pickerWas = useRef({ ...own, runs: ownModel });
  const flipOnce = (on: boolean) => {
    if (!on) {
      const sent = onceSent(own, ownModel, once);
      setOnce(undefined);
      // Off, the pick is the session's.
      if (sent) change({ ...(sent.model !== ownModel ? { agent: `@${sent.model}`, model: undefined } : {}), effort: sent.effort ?? "" });
      return;
    }
    const t = turnOnce(pickerWas.current, { ...own, runs: ownModel });
    setOnce(t.once);
    if (t.back) change(t.back);
  };
  const [text, setText] = useState(() => draftOf(draftKey));
  // A queued message being edited: it keeps its place in the queue, and the draft it pushed aside comes back after.
  const [editing, setEditing] = useState<{ id: string; draft: string; /** The message it answers, in a bot's chat, held from the start: the queue may take it while you edit. */ reply?: string } | null>(null);
  const [files, setFiles] = useState<File[]>(() => draftFiles.get(draftKey) ?? []);
  // The app's one choice, which Settings can change over a session that stays open.
  const mode = useEnterMode();
  const [mention, setMention] = useState<{ start: number; query: string; kind: "@" | "/" | "$" | "#" } | null>(null);
  // A group chat's @ rows, read as the list opens or its query changes (a ref: a new array each render would ask again each render).
  const atRows = useRef(bot?.at);
  atRows.current = bot?.at;
  const [found, setFound] = useState<Choice[]>([]);
  // The bots the words name: they get the message, and not this session, unless you said it stays here.
  const botsAll = useEngine((s) => (mates && botsShown(s.settings) ? s.bots : NO_BOTS));
  const nameable = useMemo(() => canName(botsAll), [botsAll]);
  const [keepHere, setKeepHere] = useState(false);
  // While something is asked at the box, what you write there answers it, whoever it names.
  const named = editing || ask ? NO_BOTS : botsNamed(text, nameable);
  // Sent to two and refused by the second, the words come back: the first has them, and isn't sent the same ones again.
  const [had, setHad] = useState<{ text: string; ids: string[] } | null>(null);
  const has = (b: Bot) => had?.text === text && had.ids.includes(b.id);
  const handed = keepHere ? NO_BOTS : named.filter((b) => !has(b));
  useEffect(() => {
    if (!named.length) setKeepHere(false);
  }, [named.length]);
  const [tools, setTools] = useState<{ commands: CommandInfo[]; skills: SkillInfo[] } | null>(null);
  /** The / or $ and the letters after it that the rows were last looked up for, so "none matches" is said only once they were. */
  const [soughtFor, setSoughtFor] = useState("");
  const [hl, setHl] = useState(0);
  // Whether ↑, ↓ or the pointer moved in the list open now: until then Enter in the `$` list sends (composer-rules.ts enterRow).
  const [moved, setMoved] = useState(false);
  useEffect(() => setMoved(false), [mention?.start, mention?.kind]);
  const list = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  // Markdown styled as you type: the mirror behind the field draws the same text with its look.
  const mirrorRef = useRef<HTMLDivElement>(null);
  // A key pasted into the words holds Send until you say where it goes (VaultCatch.tsx), drawn covered meanwhile.
  const keyFor = agentOf(settings.agent, agents, providers);
  const keyTool = splitModel(settings.model ?? keyFor.model).provider;
  const caught = useKeyCatch({ text, setText, projectId: project.id, threadId: thread?.id, who: bot?.name ?? handed[0]?.name ?? providers.find((p) => p.id === keyTool)?.label ?? keyFor.name, where: mirrored ? "remote" : bot || handed.length ? "bot" : aside ? "side" : takesSecrets(keyTool) ? "session" : "tool" });
  const md = useMemo(() => mirror(text, caught.covers), [text, caught.holds]);
  const clip = useRef<HTMLInputElement>(null);
  const tray = useRef<HTMLDivElement>(null);
  /*
    One line while your words fit on it, tall once they don't (composer-rules.ts boxTall has the rule). A session's own box, a
    bot's chat and a group's have it; Home, Liner Design's dock, a side chat and Liner Security (whose boxes run no prompt
    check, `checkOff`) keep the tall one. The parts are the same in both, laid out by app.css from data-box, so the field is
    never made again and keeps its focus, its undo and what an input method is composing.
  */
  const lined = variant === "session" && !canvas && !aside && !checkOff;
  // The message the tool suggests you send next, in the empty box's grey words: Tab or → takes it (composer-rules.ts suggestionShown).
  const suggested = suggestionShown({ suggestion: variant === "session" ? thread?.suggestion : undefined, text, running: Boolean(busy), ask: Boolean(ask), editing: Boolean(editing), aside });
  const [grown, setGrown] = useState(() => boxTall(false, { text, files: files.length, editing: false, width: 0, words: 0, room: 0 }));
  const line = lined ? (grown ? "tall" : "one") : undefined;
  useTrayFit(tray, line === "one");

  // The lead: who you talk to, whose model the effort is for.
  const coder = agentOf(settings.agent, agents, providers);
  const model = settings.model ?? coder.model;
  // What the turn that runs, or ran last, is on: the speed and the context are its, whatever is picked for the next message.
  const modelNow = runsNow.model ?? agentOf(runsNow.agent, agents, providers).model;
  const lev = accessOf(settings.access);
  // Claude Code through another maker's API: its Auto can't run there, so it runs as Edits on its own (engine: claude.ts modeOf).
  const noAuto = model ? providers.find((p) => p.id === splitModel(model).provider)?.supports.auto === false : false;
  // Claude Code's settings turning its auto mode off here (engine: claude.ts autoOffBy): Auto can't be picked, and says why. Asked
  // again each time the picker opens, as the settings can change under it.
  const [autoOff, setAutoOff] = useState<string | null>(null);
  const autoAsked = useRef(0);
  const askAutoOff = () => {
    const n = ++autoAsked.current;
    if (!model || !project?.id) return setAutoOff(null);
    rpc("agent.autoOff", { projectId: project.id, model, threadId: thread?.id }).then(
      (r) => n === autoAsked.current && setAutoOff(r.why),
      () => n === autoAsked.current && setAutoOff(null),
    );
  };
  useEffect(askAutoOff, [project?.id, model, thread?.id]);
  const queue = thread?.queue ?? [];
  const usage = thread?.usage;

  const recall = useRef(-1);
  /** A draft is being written by hand here (onDraft): set at its first change, cleared once it's emptied by hand or sent. */
  const drafting = useRef(false);
  // Emptied otherwise (sent, stashed): the next change by hand begins a new draft. A stash lets the draft's session go; a send
  // doesn't, since the send itself takes it (Home's start).
  useEffect(() => {
    if (text.trim() || !drafting.current) return;
    drafting.current = false;
    if (!sending.current) onDraft?.(false);
  }, [text]);
  // The draft is kept per session (and Home's), a moment after you stop typing and when you leave.
  // While a queued message is edited, the draft kept is the one it pushed aside.
  const pendingDraft = useRef<{ key: string; text: string } | null>(null);
  const flushDraft = () => {
    const p = pendingDraft.current;
    pendingDraft.current = null;
    if (p) keepDraft(p.key, p.text);
  };
  useEffect(() => {
    pendingDraft.current = { key: draftKey, text: editing ? editing.draft : text };
    const t = setTimeout(flushDraft, 300);
    return () => clearTimeout(t);
  }, [text, draftKey, editing]);
  useEffect(() => flushDraft, [draftKey]);
  // Asked to before a box is swapped for another on the same key (Home's Code session | With bots): the new box reads the
  // draft as it mounts, before this one's cleanup would keep it.
  useEffect(() => {
    window.addEventListener("lc:flush-draft", flushDraft);
    return () => window.removeEventListener("lc:flush-draft", flushDraft);
  }, []);
  // The key can change under a box that stays (a design's dock gets its session's id): words seeded for the new key are taken
  // into an empty box, caret at their end, and the empty text never goes over them.
  const keyWas = useRef(draftKey);
  useEffect(() => {
    if (keyWas.current === draftKey) return;
    keyWas.current = draftKey;
    const saved = draftOf(draftKey);
    if (text.trim() || editing || !saved) return;
    pendingDraft.current = { key: draftKey, text: saved };
    caretToEnd.current = true;
    setText(saved);
  }, [draftKey]);
  // Quitting doesn't wait for that moment.
  useEffect(() => {
    window.addEventListener("beforeunload", flushDraft);
    return () => window.removeEventListener("beforeunload", flushDraft);
  }, []);
  // Hydrate persisted draft attachments from IndexedDB after a window reload.
  useEffect(() => {
    if (draftFiles.has(draftKey)) return void draftRead(draftKey);
    let live = true;
    void loadDraftFiles(draftKey).then((restored) => {
      draftRead(draftKey);
      // Kept in memory even when this box has gone meanwhile, so the next one to open the draft has them.
      if (restored.length && !draftFiles.has(draftKey)) draftFiles.set(draftKey, restored);
      if (!live || !restored.length) return;
      setFiles((cur) => (cur.length ? cur : restored));
    });
    return () => {
      live = false;
    };
  }, [draftKey]);
  useEffect(() => keepFiles(draftKey, files), [files, draftKey]);

  // The ask at the composer reads the box through this: its words are the reason a no carries.
  // Words that were there before the ask came are a draft of yours, not a reason: they stay put.
  const arrivedWith = useRef<{ id: string; text: string } | null>(null);
  if (ask && arrivedWith.current?.id !== ask.it.id) arrivedWith.current = { id: ask.it.id, text };
  // Every change to the box (a key, a paste, a message sent out of it) holds Enter back from the ask for a moment.
  const changedAt = useRef(0);
  const askNow = useRef(ask);
  askNow.current = ask;
  useEffect(() => {
    changedAt.current = Date.now();
    if (askNow.current) askNow.current.typedAt.current = changedAt.current;
  }, [text]);
  if (ask) {
    ask.typedAt.current = Math.max(ask.typedAt.current, changedAt.current);
    ask.box.current = {
      text: () => text,
      take: () => {
        const t = text.trim();
        if (!t || text === arrivedWith.current?.text) return undefined;
        // A reason is saved in the chat as a message is: one with a key in it waits as a message would.
        if (caught.holds) return caught.point(), undefined;
        setText("");
        setMention(null);
        return t;
      },
      focus: () => field.current?.focus(),
    };
  }

  // Decided from widths already known: the box's and the words' room are kept as they change (the observer below), and the
  // words are measured on a canvas, so a key never lays the page out to ask. The room is the one line's: tall, it isn't read.
  const room = useRef({ box: 0, words: 0, font: "", tray: 0 });
  const settle = useRef(() => {});
  settle.current = () => {
    if (!lined) return;
    const r = room.current;
    setGrown((was) => boxTall(was, { text, hint: suggested, files: files.length, editing: Boolean(editing), width: r.box, words: (was && text) || !(text || suggested) || !r.font ? 0 : wordsWide(text || suggested!, r.font), room: r.words, bot: Boolean(bot) }));
  };
  useLayoutEffect(() => {
    const el = field.current;
    // The first time only: after that the observer keeps them.
    if (lined && el && root.current && !room.current.font) room.current = { ...room.current, box: root.current.clientWidth, words: line === "one" ? el.clientWidth : 0, font: fontOf(el) };
    settle.current();
  }, [text, suggested, files.length, editing, lined]);

  // The field grows with what you write, up to eight lines, then scrolls. It measures again when
  // its width changes, or a height taken while the column was narrow (the placeholder wrapping)
  // would stay after it widens.
  const fit = (glide = true) => {
    const el = field.current;
    if (!el) return;
    // On the one line the field is that line: nothing to measure.
    if (root.current?.dataset.box === "one") {
      el.style.transition = "none";
      el.style.height = `${LINE}px`;
      return;
    }
    // Measured with the height's transition off: with it on, the height set to measure only starts
    // a transition, the old height is still what lays out, and the field never shrinks.
    const was = el.style.height;
    el.style.transition = "none";
    el.style.height = "0px";
    const next = `${Math.min(el.scrollHeight, LINE * MAX_LINES + 20)}px`;
    if (glide) {
      el.style.height = was;
      void el.offsetHeight;
      el.style.transition = "";
      el.style.height = next;
      return;
    }
    // A new width (the sidebar or the panel on its way) refits every frame: the field takes its
    // height in that frame, as the text in it does, rather than starting a glide each time.
    el.style.height = next;
    void el.offsetHeight;
    el.style.transition = "";
  };
  /*
    From one line to tall and back the box's own height eases, its foot staying where it is; the field takes its height at
    once inside it. From the height it has now (kept by the observer), so turning round half way goes on from there. The same
    when a row over the field comes or goes (what is queued, the prompt check, a key caught) or a file does: the rows that stay
    go with the box's edge, and one that left fades where it stood (arrive.ts makeStack). At once under Reduce motion, while the
    box travels here from Home, whose way sets its height, and with a list open over the box, which the moving edge would cut.
    Typed past the line's end it grows at once at Quick: moving, it would hide the words under your hands for its first frames.
  */
  const lineWas = useRef(line);
  const [turn] = useState(boxTurn);
  const [stack] = useState(makeStack);
  const gone = useRef<HTMLDivElement>(null);
  /** The words as they were last typed here, until something else than typing changes the box. */
  const byHand = useRef<string | null>(null);
  /** Queued messages taken out with their Remove: only those fade, since one the turn took is in the chat by then. */
  const takenOut = useRef(new Set<string>());
  /** Whether a list stands over the box now. */
  const listUp = useRef(false);
  useEffect(() => turn.stop, [turn]);
  const boxRows = (box: HTMLElement) => box.querySelectorAll<HTMLElement>(":scope > .lc-tray-head > *, :scope > .lc-queued > *, :scope > .lc-card > .lc-files > *");
  const moveBox = useRef(() => {});
  moveBox.current = () => {
    const box = root.current?.querySelector<HTMLElement>(":scope > .lc-tray");
    // Liner Design's docked box has its chat in it, and sizes of its own.
    if (!box || canvas) return;
    const go = !listUp.current && !box.hasAttribute("data-travel") && !prefersReducedMotion();
    const from = room.current.tray;
    turn.stop();
    // The field at the height it will have: still easing to it, the box would move to a height it is about to leave.
    if (go) fit(false);
    const by = box.offsetHeight - from;
    stack.pass(box, boxRows(box), {
      still: !go,
      // With the box's edge, on its time and curve (composer-rules.ts boxTurn); rows that only trade places take a list's.
      ...(Math.abs(by) < 1 ? {} : { ms: by > 0 ? 200 : 160, easing: ARRIVE_EASE }),
      // The prompt check's row and an ask fade in by their own sheets, as a file does.
      came: (el) => el.matches(".lc-queued-row, .lc-vcatch, .lc-tobot, .lc-bot-paused, .lc-replying"),
      // The last file goes with the box turning back to its line, and all of them with the message.
      went: (el) => (el.dataset.queued ? takenOut.current.delete(el.dataset.queued) : !el.classList.contains("lc-file-chip") || Boolean(box.querySelector(".lc-file-chip"))),
      into: gone.current,
    });
    if (go) turn.start(box, from, ARRIVE_EASE);
  };
  useLayoutEffect(() => {
    byHand.current = null;
    moveBox.current();
  }, [files, editing]);
  useLayoutEffect(() => {
    const turned = lineWas.current !== line;
    lineWas.current = line;
    fit(!turned);
    if (!turned) return;
    if (byHand.current === text && document.documentElement.dataset.motion !== "full") turn.stop();
    else moveBox.current();
  }, [text, line, suggested]);
  // The rows come and go with parts of their own (a scan's row, a drawing's), so the box looks at itself for them, before the frame is drawn.
  useLayoutEffect(() => {
    const box = root.current?.querySelector<HTMLElement>(":scope > .lc-tray");
    if (!box || canvas) return;
    const holds = (n: Node) => n === box || (n instanceof Element && n.parentElement === box && n.matches(".lc-tray-head, .lc-queued"));
    const rows = new MutationObserver((changes) => changes.some((c) => holds(c.target)) && moveBox.current());
    rows.observe(box, { childList: true, subtree: true });
    return () => rows.disconnect();
  }, [canvas]);
  // The field has already scrolled to the caret; the mirror keeps its line in the same frame, not after the scroll event.
  useLayoutEffect(() => {
    if (mirrorRef.current && field.current) mirrorRef.current.scrollTop = field.current.scrollTop;
  }, [text]);
  useEffect(() => {
    const el = field.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    const box = root.current?.querySelector<HTMLElement>(":scope > .lc-tray");
    const ro = new ResizeObserver(() => {
      if (box) room.current.tray = box.offsetHeight;
      // Where the rows stand is kept as the box changes for other reasons (a line typed, the window), so only a change of theirs moves them.
      if (box && !canvas) stack.keep(box, boxRows(box));
      // A hidden view measures 0, which says nothing about the box: the last widths stand.
      const wide = root.current?.clientWidth;
      // Tall, the one line's room can't be read: it changes by what the box does, so a suggestion that fits again gets its line.
      if (wide && room.current.words && root.current?.dataset.box === "tall") room.current.words = Math.max(1, room.current.words + wide - room.current.box);
      if (wide) room.current.box = wide;
      if (el.clientWidth && root.current?.dataset.box === "one") room.current.words = el.clientWidth;
      settle.current();
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit(false);
    });
    ro.observe(el);
    if (box) ro.observe(box);
    // The font arriving changes how the placeholder wraps too. Already here, the field was measured with it.
    if (document.fonts && document.fonts.status !== "loaded") void document.fonts.ready.then(() => fit(false));
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (autoFocus) field.current?.focus();
  }, [autoFocus, thread?.id]);

  // Invalidate cached slash commands when providers refresh or the engine reconnects.
  const connected = useEngine((s) => s.connected);
  const appSettings = useEngine((s) => s.settings);
  const prevConnected = useRef(connected);
  useEffect(() => {
    if (connected && !prevConnected.current) {
      commandCache.clear();
      setTools(null);
    }
    prevConnected.current = connected;
  }, [connected]);
  useEffect(() => {
    commandCache.clear();
    setTools(null);
  }, [providers]);
  // Invalidate slash-command cache immediately when an active ACP session pushes AvailableCommandsUpdate.
  useEffect(
    () =>
      onStream((e) => {
        if (e.type !== "commands") return;
        commandCache.clear();
        setTools(null);
      }),
    [],
  );
  // What / and $ offer: the tool's own commands and skills, asked once per tool, folder and thread (composer-rules.ts commandsAsk). Asked again once the list is let go, so a thread changing under an open / doesn't leave it asking.
  const who = settings.agent;
  useEffect(() => {
    if (mention?.kind !== "/" && mention?.kind !== "$") return;
    if (tools) return;
    let live = true;
    void commandsFor(project.id, who, thread?.id, aside).then((r) => live && setTools(r));
    return () => {
      live = false;
    };
  }, [mention?.kind, project.id, who, thread?.id, aside, !tools]);
  useEffect(() => setTools(null), [project.id, who, thread?.id, aside]);

  // @ looks up files as you type; / and $ filter the tool's commands and skills.
  useEffect(() => {
    if (!mention) {
      setFound([]);
      return;
    }
    // Rows from another kind of mention (files under a new / or $) never carry over.
    setFound((f) => (f[0] && f[0].kind !== mention.kind ? [] : f));
    let live = true;
    const q = mention.query.toLowerCase();
    const rank = (name: string) => (name.toLowerCase().startsWith(q) ? 0 : 1);
    if (mention.kind === "#") {
      const t = window.setTimeout(
        () =>
          void rpc("git.prs", { projectId: project.id, query: mention.query }).then((prs) => {
            if (!live) return;
            setFound(prs.map((p) => ({ key: `pr-${p.number}`, insert: `#${p.number}`, label: `#${p.number}`, hint: p.branch || undefined, note: p.title, kind: "#" })));
            setHl(0);
          }, () => live && setFound([])),
        100,
      );
      return () => {
        live = false;
        clearTimeout(t);
      };
    }
    // A group chat's @: its bots, filtered here at once by the start of their names.
    if (mention.kind === "@" && atRows.current) {
      setFound(atRows.current.filter((r) => r.name.toLowerCase().startsWith(q)).map((r): Choice => ({ key: r.key, insert: `@${r.name}`, label: r.name, note: r.note, kind: "@", icon: r.icon, pick: r.pick })));
      setHl(0);
      return;
    }
    if (mention.kind === "@") {
      // Asked once you pause (80 ms), not on every key: the rows found last stay meanwhile. / and $ filter here, at once.
      const t = window.setTimeout(
        () =>
          void rpc("fs.files", { projectId: project.id, threadId: thread?.id, query: mention.query, limit: 8, folders: true }).catch(() => []).then((r) => {
            if (!live) return;
            const mine = botsFor(nameable, mention.query).map((b): Choice => ({ key: `bot-${b.id}`, insert: `@${b.name}`, label: b.name, note: b.paused ? "Paused" : jobLine(b.job), kind: "@", icon: <BotFace face={b.face} who={b.id} size={18} /> }));
            setFound([...mine, ...r.map((f): Choice => ({ key: f.path, insert: `@${f.path}`, label: f.path, kind: "@", ...(f.dir ? { dir: true as const } : {}) }))]);
            setHl(0);
          }),
        80,
      );
      return () => {
        live = false;
        clearTimeout(t);
      };
    }
    else if (tools || (mention.kind === "/" && slashRows?.length)) {
      const extra = mention.kind === "/" ? (slashRows ?? []).filter((r) => `${r.name} ${r.note ?? ""}`.toLowerCase().includes(q)).map((r): Choice => ({ key: `+${r.name}`, insert: "", label: `/${r.name}`, hint: r.hint, note: r.note, kind: "/", tag: r.tag, pick: r.onPick })) : [];
      const list = !tools ? extra :
        mention.kind === "/"
          ? [...extra, ...tools.commands.filter((c) => `${c.name} ${c.description}`.toLowerCase().includes(q)).sort((a, b) => rank(a.name) - rank(b.name)).map((c): Choice => ({ key: c.name, insert: `/${c.name}`, label: `/${c.name}`, hint: c.hint, note: c.description, kind: "/" }))]
          : skillsFor(tools.skills, mention.query).map((x): Choice => ({ key: x.name, insert: `$${x.name}`, label: `$${x.name}`, note: x.description, kind: "$", path: x.path }));
      // Every command, the list scrolling past its height; skills stay at the first twelve.
      setFound(list.slice(0, mention.kind === "/" ? 80 : 12));
      if (tools) setSoughtFor(`${mention.kind}${mention.query}`);
      setHl(0);
    }
    return () => {
      live = false;
    };
  }, [mention, project.id, thread?.id, tools, slashRows, nameable]);

  /*
    The list over the box: up while it has rows, and for / and $ also while the tool is asked for its own and when none matches, which
    its foot line says. (With no match it used to go, and a letter taken back brought the whole list in again.) It closes as a menu does.
  */
  const asked = mention?.kind === "/" || mention?.kind === "$";
  const sought = Boolean(tools) && soughtFor === `${mention?.kind}${mention?.query}`;
  const listOn = Boolean(mention) && (found.length > 0 || asked);
  const listLife = usePresence(listOn, MOTION.menuOut);
  const listCut = useRef(false);
  if (listOn) listCut.current = false;
  const listName = useRef("");
  if (listOn && mention) listName.current = mention.kind === "@" ? (bot?.at ? "Bots" : nameable.length ? "Bots, folders and files" : "Folders and files") : mention.kind === "#" ? "Pull requests" : mention.kind === "/" ? "Commands" : "Skills";

  // The row lit is the one Enter would pick: in a `$` list you haven't moved in, none but a skill named in full.
  const lit = mention && found.length ? enterRow({ kind: mention.kind, moved, query: mention.query, rows: found, hl }) : -1;
  // The row under ↑ and ↓ stays in view in a list that scrolls (a short window).
  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!box || !row) return;
    if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight;
  }, [lit, found]);

  const onType = (v: string, caret: number) => {
    if (thread && !text.trim() && v.trim()) warmFor(thread);
    // Home: the first change by hand to a draft, one begun from empty or one kept from before (a restored draft), and its emptying.
    if (v.trim() && !drafting.current) {
      drafting.current = true;
      onDraft?.(true);
    } else if (!v.trim() && drafting.current) {
      drafting.current = false;
      onDraft?.(false);
    }
    setText(v);
    // Changed by hand, it's yours: ↑ on the first line no longer swaps it for an older message.
    recall.current = -1;
    // A command only at the very start; a file, skill, or #PR anywhere after a space; never a price or $PATH (composer-rules.ts mentionAt).
    // A bot's chat has no project files, commands or skills to offer.
    setMention(bot ? null : mentionAt(v.slice(0, caret)));
    // A group chat's @ offers its bots instead of files.
    if (bot?.at) {
      const m = mentionAt(v.slice(0, caret));
      if (m?.kind === "@") setMention(m);
    }
  };
  const skillsUsed = useRef(new Map<string, string | undefined>());
  const pickFile = (c: Choice) => {
    if (!mention) return;
    const end = mention.start + 1 + mention.query.length;
    if (c.pick) {
      setText(`${text.slice(0, mention.start)}${text.slice(end)}`.trimStart());
      setMention(null);
      c.pick();
      return void requestAnimationFrame(() => field.current?.focus());
    }
    const next = `${text.slice(0, mention.start)}${c.insert} ${text.slice(end)}`;
    if (c.kind === "$") skillsUsed.current.set(c.key, c.path);
    setText(next);
    setMention(null);
    requestAnimationFrame(() => {
      const el = field.current;
      if (!el) return;
      const at = mention.start + c.insert.length + 1;
      el.focus();
      el.setSelectionRange(at, at);
    });
  };

  // The prompt check (Precheck.tsx): its row in the tray's head, and its say before a session's message goes.
  const check = usePrecheck({ variant, project, thread, settings, mode: sessionMode, off: Boolean(canvas || checkOff || bot || editing || compare.length || ask || handed.length), busy, files: files.length, text, send: (how) => void send(mode, how), keep: (t) => (here.current ? setText((cur) => (cur.trim() ? cur : t)) : cameBack(draftPlace(draftKey), { text: t, kept: t, files: [] }, true, MAX_FILES)) });

  // One send at a time: a second Enter while the files are read, or while the first is on its way, does nothing.
  const sending = useRef(false);
  // Whether this box is still on screen: a send can outlast it (you opened another chat meanwhile), and what it has to say then goes to the draft.
  const here = useRef(true);
  useEffect(() => ((here.current = true), () => void (here.current = false)), []);
  // The box as it is now, for a send that waited on the check: what is in it after the wait is what goes.
  const box = useRef({ text, files, handed, editing });
  box.current = { text, files, handed, editing };
  const send = async (how: Outgoing["mode"] = bot ? "queue" : mode, way: SendHow = {}) => {
    if ((!text.trim() && !files.length) || sending.current) return;
    // A paused bot starts nothing: its row over the box says so, with Turn on.
    if (bot?.paused || handed.some((b) => b.paused)) return;
    // A key in the words waits for your choice first, whoever they go to.
    if (!way.keys && caught.holds) return caught.point();
    // A plan docked over the box takes its words as your changes to it, not as a message.
    if (ask?.kind === "plan" && ask.takeSend()) return;
    // OpenClaw-style `/steer <message>` forces mid-turn steering without switching the sticky mode.
    const steerCmd = /^\/steer\s+([\s\S]+)$/i.exec(text.trim());
    if (steerCmd) {
      how = "steer";
    }
    // Before anything reads the words, the check's own model too. Send anyway let go of the keys it showed (VaultCatch.tsx); a value Vault
    // keeps beside them is still asked about.
    if (!(await caught.mayGo(box.current.text)) || sending.current) return;
    // Read by the check first unless one of its own actions sends it; Send pressed while it reads goes past it.
    if (!way.checked && !editing && !(await check.beforeSend())) return;
    // The check can hold the send for seconds: a file attached meanwhile goes with it, and only the files sent leave the box.
    const { text: said, files: sent, handed: to } = box.current;
    let t = said.trim();
    const steerBody = /^\/steer\s+([\s\S]+)$/i.exec(t);
    if (steerBody) {
      how = "steer";
      t = steerBody[1].trim();
    }
    if ((!t && !sent.length) || sending.current) return;
    // An edited queued message goes back in its place. If the
    // turn ended and took it meanwhile, or files came along (a queued message holds only text), it
    // goes as a new message instead.
    const edit = editing;
    if (edit) {
      setEditing(null);
      const still = queue.some((x) => x.id === edit.id);
      if (still && !sent.length) {
        // Edited, it is your own words now: what Liner wrote for you to read of it no longer says it.
        setQueue(queue.map((x) => (x.id === edit.id ? { ...x, text: t, shown: undefined } : x)));
        setText(edit.draft);
        setMention(null);
        return;
      }
      if (still) setQueue(queue.filter((x) => x.id !== edit.id));
    }
    sending.current = true;
    const key = draftKey;
    // What was written, put back if the send fails, so nothing is lost.
    const draft = { text: said, kept: withoutKeys(said, undefined, typedKnown), files: sent, skills: new Map(skillsUsed.current) };
    let given = false;
    // Whether they left the box: words changed meanwhile stay, and need no putting back.
    let left = false;
    try {
      // $skill in the text: the tool is told to use it, by name (and where it lives, when known).
      const used = [...skillsUsed.current].filter(([name]) => t.includes(`$${name}`));
      if (used.length) t = `${t}\n\n${used.map(([name, path]) => `Use the ${name} skill${path ? ` (${path})` : ""}.`).join("\n")}`;
      skillsUsed.current.clear();
      const from = document.activeElement;
      const picked = onceSent(own, ownModel, once);
      // A command isn't the one message: it goes on the session's own model, and the pick waits for the next.
      const waits = Boolean(picked) && !takesOnce(t);
      const oneRun = way.once ?? (waits ? undefined : picked);
      const payload: Outgoing = { text: t || "Here are the files.", files: await Promise.all(sent.map(async (f) => ({ name: f.name, data: await toBase64(f) }))), mode: how, ...(oneRun ? { once: oneRun } : {}), ...(edit?.reply ? { reply: edit.reply } : {}) };
      // Reading the files can take a moment: words written in the box meanwhile aren't what was sent, so they stay.
      left = here.current ? box.current.text === said : wentOut(draftPlace(key), draft, edit?.draft);
      setText((cur) => (cur === said ? (edit?.draft ?? "") : cur));
      setFiles((cur) => cur.filter((f) => !sent.includes(f)));
      // A list still up goes with the message, not after it.
      listCut.current = true;
      setMention(null);
      check.reset();
      given = true;
      // The button pressed goes as the turn starts, and the keys would go with it.
      if (variant === "session" && (document.activeElement === from || document.activeElement === document.body)) field.current?.focus();
      // To the bots it names, each its own copy, and nothing of it to this session.
      if (to.length && !edit && !way.to) {
        const about = thread ? { threadId: thread.id } : { projectId: project.id };
        const r = await handOut(to, (b) => rpc("thread.send", { id: b.threadId, text: wordsFor(payload.text, b.name), files: payload.files, about }));
        if (!r.failed) return void mates?.onHanded?.(to);
        if (r.got.length) setHad({ text: said, ids: [...(had?.text === said ? had.ids : []), ...r.got.map((b) => b.id)] });
        toast.error(`${to[r.got.length].name} didn't get it`, { description: r.failed.why instanceof Error ? r.failed.why.message : String(r.failed.why) });
        throw r.failed.why;
      }
      // The check's "Start a new session" and split send it somewhere else.
      await (way.to ? way.to(payload, said.trim()) : onSend(payload));
      if (waits) return void toast(KEPT_WORDS.title, { description: KEPT_WORDS.note });
      // That was the one message: the box shows the session's own again.
      setOnce(undefined);
    } catch (e) {
      // The draft comes back to try again, unless you've started a new one. Whoever sent it has said what went wrong. With this box gone it
      // comes back to the draft it left, where the next box finds it.
      if (!here.current) cameBack(draftPlace(key), draft, left, MAX_FILES);
      setText((cur) => (cur.trim() ? cur : draft.text));
      setFiles((cur) => [...draft.files.filter((f) => !cur.includes(f)), ...cur].slice(0, MAX_FILES));
      skillsUsed.current = draft.skills;
      if (!given) toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      sending.current = false;
    }
  };

  const addFiles = (list: FileList | File[] | null) => {
    // Read now: the file picker's list empties as its field is cleared, before an update waiting its turn runs.
    const added = Array.from(list ?? []);
    if (!added.length) return;
    // A mirrored session's computer takes words only: a file here would never reach it.
    if (mirrored) return void toast("Files can't go to another computer", { description: "Only words go to a session that runs there." });
    const hasImages = added.some((f) => f.type.startsWith("image/") || /\.(?:png|jpe?g|gif|webp|avif|bmp)$/i.test(f.name));
    if (hasImages) {
      const ref = (settings.model || (settings.agent.startsWith("@") ? settings.agent.slice(1) : "")).trim();
      if (ref.includes(":")) {
        const { provider, model } = splitModel(ref);
        if (!picturesOf(provider, model, appSettings)) {
          toast("This model is marked text-only", { description: "Attached images may be ignored by this endpoint." });
        }
      }
    }
    if (files.length + added.length > MAX_FILES) toast(`A message takes ${MAX_FILES} files at most`, { description: `${plural(files.length + added.length - MAX_FILES, "file")} left out.` });
    setFiles((f) => [...f, ...added].slice(0, MAX_FILES));
  };

  const setQueue = (q: QueuedMessage[]) => {
    if (thread) void rpc("thread.queue", { id: thread.id, queue: q }).catch((e) => toast.error(e instanceof Error ? e.message : String(e)));
  };

  /** Edit a queued message in the field; it stays queued, in its place, until you save it. */
  const editQueued = (q: QueuedMessage) => {
    setEditing((e) => ({ id: q.id, draft: e ? e.draft : text, ...(q.reply ? { reply: q.reply.id } : {}) }));
    setText(q.text);
    setMention(null);
    requestAnimationFrame(() => {
      const el = field.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  };
  const stopEditing = () => {
    if (!editing) return;
    setText(editing.draft);
    setEditing(null);
  };

  /*
    Send now: out of the queue and into the running turn, read at its next step; with no turn
    running it starts one. A tool that can't take it mid-turn queues it again, at the end; it goes
    back where it was.
  */
  const steered = useRef<{ text: string; at: number; until: number } | null>(null);
  // The messages whose Send-now is on its way: a held shortcut or a second press must not send one twice.
  const sendingNow = useRef(new Set<string>());
  const sendNow = (q: QueuedMessage) => {
    if (!thread) return;
    if (sendingNow.current.has(q.id)) return;
    const at = queue.findIndex((x) => x.id === q.id);
    if (at < 0) return;
    sendingNow.current.add(q.id);
    // The one being edited goes as it reads now.
    const words = editing?.id === q.id ? text.trim() || q.text : q.text;
    if (editing?.id === q.id) stopEditing();
    const before = queue;
    steered.current = { text: words, at, until: Date.now() + 5000 };
    void rpc("thread.queue", { id: thread.id, queue: queue.filter((x) => x.id !== q.id) })
      .then(() => rpc("thread.send", { id: thread.id, text: words, mode: "steer", ...(q.shown && words === q.text ? { shown: q.shown } : {}), ...(q.once ? { once: q.once } : {}), ...(q.reply ? { reply: q.reply.id } : {}) }))
      .catch((e) => {
        sendingNow.current.delete(q.id);
        steered.current = null;
        void rpc("thread.queue", { id: thread.id, queue: before }).catch(() => {});
        toast.error(e instanceof Error ? e.message : String(e));
      });
  };
  useEffect(() => {
    // A send is in flight until its message leaves the queue; once gone, a later press may send it again.
    for (const id of [...sendingNow.current]) if (!queue.some((x) => x.id === id)) sendingNow.current.delete(id);
    const s = steered.current;
    if (!s || !thread) return;
    if (Date.now() > s.until) return void (steered.current = null);
    const last = queue.length - 1;
    if (last < 0 || !queue[last].text.startsWith(s.text)) return;
    steered.current = null;
    if (s.at < last) setQueue([...queue.slice(0, s.at), queue[last], ...queue.slice(s.at, last)]);
  }, [thread?.queue]);

  // ⌘⇧Enter sends the first queued message now, wherever the focus is in the session; beside another, only in the side you're in.
  const keys = useContext(SideKeys);
  const root = useRef<HTMLDivElement>(null);
  const near = useFilesNear(root, !mirrored && !canvas && !bot?.paused);
  const live = useRef({ queue, sendNow, keys, aside });
  /*
    A session started from Home just now: its box starts where Home's stood and travels to its place here, the line under
    it going with it (arrive.ts). The size is laid out first (as tall as Home's box, in at the sides by what this one is
    wider), then the whole composer is shifted back to Home's place; both run on one curve, so the box's edges go straight.
    Before the first frame, so the box is never seen at rest here and then gone back.
  */
  const arriveId = variant === "session" && !aside ? thread?.id : undefined;
  useLayoutEffect(() => {
    const el = root.current;
    const tray = el?.querySelector<HTMLElement>(":scope > .lc-tray");
    const from = arriveId ? arriving(arriveId, Date.now()) : null;
    if (!el || !tray || !arriveId || !from) return;
    if (prefersReducedMotion()) return arrived(arriveId);
    const session = el.closest<HTMLElement>(".lc-session");
    // First, so the paper's own fade and slide are over before anything is measured. Ended here and not switched off by a
    // rule on data-arrive: taking that mark off again would start the paper's entry a second time, after the box had landed.
    for (const a of session?.getAnimations() ?? []) a.finish();
    session?.setAttribute("data-arrive", "");
    el.setAttribute("data-travel", "");
    tray.setAttribute("data-travel", "");
    const timing = { duration: arriveMs(document.documentElement.dataset.motion), easing: ARRIVE_EASE };
    const rest = tray.getBoundingClientRect();
    const first = firstOf(from, rest);
    // Its corner too: Home's box has the tall box's, the one line it becomes has its own. The height it lands on is said, since
    // from a length to the sheet's own `auto` nothing eases: the box dropped to its size half way down.
    const size = tray.animate([{ offset: 0, minHeight: `${first.height}px`, marginLeft: `${first.inset}px`, marginRight: `${first.inset}px`, borderRadius: "var(--lc-r-box)" }, { offset: 1, minHeight: `${rest.height}px` }], timing);
    const shift = shiftOf(from, tray.getBoundingClientRect());
    const move = el.animate([{ offset: 0, transform: `translate(${shift.x}px, ${shift.y}px)` }], timing);
    let over = false;
    const end = () => {
      if (over) return;
      over = true;
      session?.removeAttribute("data-arrive");
      el.removeAttribute("data-travel");
      tray.removeAttribute("data-travel");
    };
    // Your words come in after the box has landed at Quick, so the mark on the session stays until both are done.
    const done = window.setTimeout(() => (arrived(arriveId), end()), Math.max(timing.duration, 500) + 100);
    return () => {
      clearTimeout(done);
      size.cancel();
      move.cancel();
      end();
    };
  }, [arriveId]);
  live.current = { queue, sendNow, keys, aside };
  useEffect(() => {
    if (!thread) return;
    const onKey = (e: KeyboardEvent) => {
      if (!live.current.keys) return;
      // A key something else took (⌘K runs its row on any Enter) is not the session's (defaultPrevented first).
      if (e.defaultPrevented) return;
      // A held key repeats, and each repeat would send the next queued message: only the first press sends.
      if (e.key !== "Enter" || !e.shiftKey || !(e.metaKey || e.ctrlKey) || e.altKey || e.isComposing || e.repeat) return;
      // Nor is one pressed in a dialog. This walks the page, so it comes after the key test and not on every letter typed.
      if (anyModal(document.querySelectorAll(MODAL))) return;
      // The side chat's box hears the key too: only one box steers, the one with the focus, else the session's own (composer-rules.ts).
      const at = document.activeElement;
      const focus = at && root.current?.contains(at) ? "mine" : at?.closest(".lc-composer") ? "other" : "none";
      if (!steersHere(focus, live.current.aside)) return;
      const first = live.current.queue[0];
      if (!first) return;
      e.preventDefault();
      live.current.sendNow(first);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [thread?.id]);

  // Compact, for the box's Compact now once the cache runs out: pressed as the details card's Compact is (one press at a time). Every tool takes it but the Demo.
  const { compactNow } = useCompact(thread);
  const tool = splitModel(model).provider;
  /** The session's tool by its own name ("Demo", "Codex CLI"), for what it can't do. */
  const toolName = providers.find((p) => p.id === tool)?.label ?? coder.name;
  // Past the cache's end, the next message re-reads the whole thread at full price. It shows once
  // the time comes, without waiting for anything else to change.
  const [, tick] = useState(0);
  const [coldSeen, setColdSeen] = useState<number | undefined>(undefined);
  const cacheUntil = thread?.cacheUntil;
  useEffect(() => {
    if (!cacheUntil || cacheUntil <= Date.now()) return;
    const t = setTimeout(() => tick((n) => n + 1), Math.min(cacheUntil - Date.now() + 500, 2 ** 31 - 1));
    return () => clearTimeout(t);
  }, [cacheUntil]);
  const cold = variant === "session" && Boolean(thread) && !busy && coldCompact({ provider: tool, cacheUntil, seen: coldSeen, now: Date.now(), contextTokens: usage?.contextTokens });

  useEffect(() => onText?.(text), [text]);

  // Text a new task starts with: an empty box takes it, else it follows what's there as a paragraph of
  // its own, once. It isn't sent: the caret waits at its end.
  const caretToEnd = useRef(false);
  useEffect(() => {
    if (!seed) return;
    caretToEnd.current = true;
    setText((cur) => (!cur.trim() ? seed.text : cur.includes(seed.text) ? cur : `${cur.trimEnd()}\n\n${seed.text}`));
  }, [seed?.at]);
  useEffect(() => {
    const el = field.current;
    if (!caretToEnd.current || !el) return;
    caretToEnd.current = false;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [text, seed?.at]);

  // A message that didn't go comes back after what you are writing here by now (draft-back.ts): the caret stays in your words, or the next letter would go into the ones that came back.
  const caretStays = useRef<readonly [number, number] | null>(null);
  useLayoutEffect(() => {
    const at = caretStays.current;
    caretStays.current = null;
    if (at) field.current?.setSelectionRange(at[0], at[1]);
  }, [text]);
  // Text sent here from elsewhere (a quote, a terminal excerpt, words seeded for a box with no session) lands at the caret.
  useEffect(() => {
    // While a queued message is edited, the draft is the one it pushed aside.
    const mine: DraftPlace<File> = {
      words: () => box.current.editing?.draft ?? box.current.text,
      files: () => box.current.files,
      set: (words, now) => {
        const el = field.current;
        if (box.current.editing) setEditing((e) => e && { ...e, draft: words });
        else {
          if (el && document.activeElement === el && words !== box.current.text) caretStays.current = [el.selectionStart, el.selectionEnd];
          setText(words);
        }
        setFiles(now);
      },
    };
    shownBoxes.set(draftKey, mine);
    const off = onComposerInsert(draftKey, (add) => {
      // Asked here, once: an update function can run twice, and by then focus may have moved.
      const box = field.current;
      const caret = box && document.activeElement === box ? box.selectionStart : null;
      let end = -1;
      setText((cur) => {
        const before = cur.slice(0, caret ?? cur.length);
        const lead = before && !before.endsWith("\n") ? "\n\n" : "";
        end = before.length + lead.length + add.length;
        return `${before}${lead}${add}${cur.slice(caret ?? cur.length)}`;
      });
      requestAnimationFrame(() => {
        const el = field.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(end < 0 ? el.value.length : end, end < 0 ? el.value.length : end);
      });
    });
    return () => {
      off();
      if (shownBoxes.get(draftKey) === mine) shownBoxes.delete(draftKey);
    };
  }, [draftKey]);

  // ↑ in an empty composer brings back what you sent here, newest first; ↓ comes forward.
  // Only your messages: a reply streaming in doesn't redraw the composer.
  const items = useItemsWhere(thread?.id, isPrompt);
  const sent = items.flatMap((x) => (x.kind === "user" && !x.steer ? [x.text] : []));
  useEffect(() => {
    recall.current = -1;
  }, [thread?.id, sent.length]);

  // ⌘S keeps the draft for later; on an empty composer it brings one back. A side chat keeps its own (composer-rules.ts).
  const stashKey = stashKeyOf(project.id, aside);
  const readStash = (): { text: string; at: number }[] => {
    try {
      return JSON.parse(localStorage.getItem(stashKey) || "[]") as { text: string; at: number }[];
    } catch {
      return [];
    }
  };
  const [stashOpen, setStashOpen] = useState(false);
  const stashLife = usePresence(stashOpen, MOTION.menuOut);
  listUp.current = listLife.mounted || stashLife.mounted;
  const [stashHl, setStashHl] = useState(0);
  // The dragged message by its id: one the turn takes mid-drag sends no dragend, and the next in its place looked dragged for good.
  const [dragQueueId, setDragQueueId] = useState<string | null>(null);
  const dragAt = dragQueueId === null ? -1 : queue.findIndex((q) => q.id === dragQueueId);
  const dragQueueIdx = dragAt < 0 ? null : dragAt;
  const [overQueueIdx, setOverQueueIdx] = useState<number | null>(null);
  const stash = () => {
    const list = readStash();
    if (text.trim()) {
      try {
        localStorage.setItem(stashKey, JSON.stringify([{ text: withoutKeys(text, undefined, typedKnown), at: Date.now() }, ...list].slice(0, 20)));
      } catch {
        return void toast.error("Couldn't stash it: storage is full", { description: "The draft stays in the composer." });
      }
      setText("");
      toast("Stashed the draft", { description: `${os.mod}S on an empty composer brings it back.` });
      return;
    }
    if (list.length === 1) {
      setText(list[0].text);
      try {
        localStorage.setItem(stashKey, "[]");
      } catch {
        // Storage full: it stays stashed too, which loses nothing.
      }
    } else if (list.length > 1) setStashOpen(true);
    else toast("Nothing stashed", { description: `${os.mod}S keeps a draft for later.` });
  };
  const unstash = (i: number) => {
    const list = readStash();
    setText(list[i]?.text ?? "");
    try {
      localStorage.setItem(stashKey, JSON.stringify(list.filter((_, k) => k !== i)));
    } catch {
      // Storage full: it stays stashed too, which loses nothing.
    }
    setStashOpen(false);
    requestAnimationFrame(() => field.current?.focus());
  };

  // What the chip and the access level say, changed here (picked, or stepped with the effort's keys): only what changed fades in. By
  // their ids and not their words, which a tool's list can change as it arrives; a session just opened has nothing it changed from.
  const fusedNow = Boolean(settings.sidekick) && settings.agent !== "demo";
  const saidNow = { who: fusedNow ? "fusion" : `${settings.agent} ${settings.model ?? ""}`, effort: settings.effort, access: settings.access };
  const saidWas = useRef<typeof saidNow | null>(null);
  useLayoutEffect(() => {
    const was = saidWas.current;
    saidWas.current = saidNow;
    const el = root.current;
    if (!was || !el) return;
    if (was.who !== saidNow.who) freshen(el.querySelectorAll(".lc-who > *"));
    else if (was.effort !== saidNow.effort) freshen(el.querySelectorAll(".lc-who > .lc-who-eff"));
    if (was.access !== saidNow.access) freshen(el.querySelectorAll(".lc-access > *"));
  }, [saidNow.who, saidNow.effort, saidNow.access]);

  // Who works, as the chip names them (the owner's ruling, board Main): with a sidekick on, one chip, Fusion's two strokes
  // and "Fusion", and nothing else (never two models); alone, the lead's mark bare (an agent's glyph, as bare), its name,
  // then how hard in grey when the model takes effort levels. The Demo run keeps its own mark and name.
  const whoNow = whoOf(settings, agents, providers);
  const fused = Boolean(settings.sidekick) && settings.agent !== "demo";
  const levels = effortsFor(model, providers);
  const effortShown = effortIn(levels.list, settings.effort, levels.fallback);
  const effortRow = levels.list.find((e) => e.id === effortShown);
  const effortLabel = effortRow && levelName(effortRow.label);
  const whoChip = fused ? (
    <>
      <FusionMark size={14} />
      <span className="lc-chip-name" title={whoNow.full}>
        Fusion
      </span>
    </>
  ) : (
    <>
      {whoNow.agent ? <Glyph glyph={whoNow.agent.glyph} size={14} /> : <ModelMark kind={settings.agent === "demo" ? whoNow.marks[0] : toolMarkOn(model)} size={14} />}
      <span className="lc-chip-name" title={whoNow.full !== whoNow.name ? whoNow.full : undefined}>
        {whoNow.name}
      </span>
      {effortLabel && <span className="lc-who-eff">{effortLabel}</span>}
      {once && <span className="lc-who-once">once</span>}
    </>
  );
  // Permissions as a short list (Claude Code's own): Auto, Manual and Reviewer decides, each a
  // number away while it's open, and Full access last, a row of its own that you enable.
  // The who and access menus start on their chip's left edge; on the one line, where the chips stand at the box's right end, they end on its right edge.
  const hang = line === "one" ? ("end" as const) : ("start" as const);
  const LevelIcon = ACCESS_ICONS[settings.access] ?? I.ahead;
  const picks = ACCESS_LEVELS.filter((l) => l.id !== "full");
  const full = ACCESS_LEVELS.find((l) => l.id === "full")!;
  // In a session the permissions stand on the line under the box, after its speed (the owner's ask, 2026-12-23): the box holds what
  // you write, who works and Send. Where there is no such line (Home, a side chat, a bot's chat, the canvas) they stay in the box.
  const accessUnder = variant === "session" && Boolean(thread) && !canvas && !aside && !bot && !mirrored;
  const accessPick = accessLock ? (
    // Held where it is (a scan stays at Read only): a chip that says so, with nothing to open.
    <span className={accessUnder ? "lc-under-u lc-access" : "lc-seg-b lc-access"} data-locked="" role="note" title={accessLock} aria-label={`Permissions: ${lev.label}. ${accessLock}`}>
      <I.lock size={14} />
      <span className="lc-ctl-label">{lev.short}</span>
    </span>
  ) : (
    <Pop
      label={`Permissions: ${lev.label}. Change them`}
      side={variant === "home" ? "bottom" : "top"}
      keep={variant === "home"}
      onOpenChange={(open) => open && askAutoOff()}
      align={accessUnder ? "end" : hang}
      width={340}
      triggerClass={accessUnder ? "lc-under-u lc-under-b lc-access" : "lc-seg-b lc-access"}
      trigger={
        <>
          <LevelIcon size={14} />
          <span className="lc-ctl-label">{lev.short}</span>
        </>
      }
    >
      {(close) => (
        <AccessMenu threadId={variant === "session" ? thread?.id : undefined}>
          {(more) => <PermissionRows levels={picks} apart={full} value={settings.access} more={more} noteOf={(l) => (l.id === "auto" && autoOff ? tr(autoOff) : l.id === "auto" && noAuto ? "With this model Liner Code decides what's routine itself, by simple rules: the safety check Auto relies on only runs on Anthropic's own models." : l.note)} off={(l) => l.id === "auto" && Boolean(autoOff)} onPick={(access) => (onSettings({ access }), close())} />}
        </AccessMenu>
      )}
    </Pop>
  );

  /*
    The line under the box (the redesign, 2026-12-22), in a session's own box only: where it runs, in three words (which computer,
    which project, which branch), and how many agents it sent still work (a small green dot while they do); at the right its pull
    request, which opens it (Settings, Appearance, Under the message box switches that off), how fast the model writes (Speed.tsx),
    and how full its context is, as a small pill that opens what fills it with Compact now (ContextPop.tsx). Each goes when there is
    nothing to say; in a narrow box the words give way first and the figures stay (app.css .lc-under-w).
  */
  const server = useEngine((s) => serverName(s));
  const working = thread?.agentsAtWork ?? 0;
  const shown = look.underFacts !== false && !mirrored && facts;
  const pr = shown && thread?.pr ? prEnd(thread.pr) : null;
  const branch = thread?.worktree?.branch ?? (project.git ? project.branch : undefined);
  /*
    The figures at its right end come one by one as a session gets going (its speed, its context, its pull request) and stand against
    that end, so one that comes would push the others along in a frame: they slide over for it and it fades in. A new width moves nothing.
  */
  const underLine = useRef<HTMLDivElement>(null);
  const underShown = [pr && "pr", thread?.speed && "speed", thread && contextPct(thread) !== undefined && "context"].filter(Boolean).join(" ");
  const underParts = { pick: ".lc-under-b, .lc-speed, .lc-access", key: (el: HTMLElement) => (el.matches(".lc-access") ? "access" : el.matches(".lc-speed") ? "speed" : el.matches(".lc-ctxp-b") ? "context" : "pr") };
  const underGlide = useGlide(() => underLine.current, () => underParts, [underShown]);
  useEffect(() => {
    const el = underLine.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => void underGlide.pass(el, { ...underParts, still: true }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [underGlide, thread?.id]);
  const under = variant === "session" && thread && !canvas && !aside && !bot && (
    <div ref={underLine} className="lc-under">
      {thread.remote ? (
        // A mirrored session runs on the computer it came from (mirror.tsx), never in a folder here.
        <span className="lc-under-u" title={`It runs on that computer; ${os.here} shows it`}>
          <I.server size={14} />
          <span className="lc-under-t">{computerOf(thread)?.name}</span>
        </span>
      ) : (
        <span className="lc-under-at" title={thread.worktree ? `In a worktree of its own: ${thread.worktree.path}` : `In the project's own folder on ${server ?? os.here}`}>
          <span className="lc-under-u">
            {server ? <I.server size={14} /> : <I.laptop size={14} />}
            <span className="lc-under-t">{server ?? os.Here}</span>
          </span>
          <span className="lc-under-u" data-k="project">
            <I.folder size={14} />
            <span className="lc-under-t">{project.name}</span>
          </span>
          {branch && (
            <span className="lc-under-u" data-k="branch">
              <I.branch size={14} />
              <span className="lc-under-t">{branch}</span>
            </span>
          )}
        </span>
      )}
      {working > 0 && (
        <span className="lc-under-u">
          <I.agents size={14} />
          {plural(working, "agent")} working
          <i className="lc-under-dot" aria-hidden />
        </span>
      )}
      <span className="lc-grow" />
      {pr && thread.pr && (
        <button type="button" className="lc-under-u lc-under-b l-focus" title={`Pull request #${thread.pr.number}: ${pr.word}. Open it`} onClick={facts!.onPr}>
          <I.pr size={14} />
          <span className="l-num">#{thread.pr.number}</span>
          <span className="lc-under-w" data-tone={pr.tone}>
            {pr.tone === "bad" && thread.pr.checks?.failed ? `${plural(thread.pr.checks.failed, "check")} failed` : pr.word}
          </span>
        </button>
      )}
      {!mirrored && <Speed thread={thread} model={modelNow} />}
      {accessUnder && accessPick}
      <ContextPill thread={thread} model={modelNow} still={mirrored} />
    </div>
  );

  const ready = Boolean(text.trim() || files.length);
  /*
    Send has two faces, Send and Stop (ui.tsx, SendButton): while a turn runs it is Stop until you
    write. Editing a queued message, or sending to several models, it stays Send; the row says so in
    words left of who works, and the button's name says what it does.
  */
  const turning = busy && variant === "session";
  // When the running turn began, from its own mark on the timeline (stop-clock.ts), so Stop can say how long it has run; a number, so a new item redraws nothing.
  const turnFrom = useEngine((s) => (turning && thread ? turnStartOf(s.items[thread.id] ?? NO_TURN) : undefined));
  // Stop was pressed, here or with Escape, and the tool is still winding down: the button says it was heard. Until the turn ends or
  // another begins, or for a few seconds at most, since a stop that never got there must not leave it looking heard.
  const [halting, setHalting] = useState(false);
  const halt = () => {
    if (!onStop) return;
    if (turning) setHalting(true);
    onStop();
  };
  useEffect(() => setHalting(false), [turning, turnFrom]);
  useEffect(() => {
    if (!halting) return;
    const t = window.setTimeout(() => setHalting(false), HALT_MS);
    return () => window.clearTimeout(t);
  }, [halting]);
  // Steer is offered only while the tool running the turn can take a message mid-turn (the engine says so, Thread.steers);
  // with one that can't, Enter queues whatever was last picked, and a ⌘Enter steer waits in the queue saying why.
  const canSteer = turning && Boolean(thread?.steers);
  // A bot's chat has no such choice (the owner, 2026-12-23): you write as to anyone and it reads it next, whatever a session was last
  // set to. Send now on a message that waits, ⌘Enter and /steer still go into the turn.
  const enterMode = canSteer && !bot ? mode : "queue";
  const comparing = !editing && !turning && compare.length > 0;
  const sendSay = handed.length ? `Send to ${handed.map((b) => b.name).join(", ")}` : editing ? "Save it in its place" : comparing ? `Send to ${compare.length + 1} models` : "Send";
  const sendTitle = handed.length || editing || comparing || !turning ? `${sendSay} (Enter)` : bot ? `Send: ${bot.name} reads it next (Enter)` : enterMode === "queue" ? "Send: it waits for this turn to end (Enter)" : "Send: read at the turn's next step (Enter)";
  const sendButton = <SendButton ready={ready && !bot?.paused && !handed.some((b) => b.paused) && !caught.holds} disabled={(Boolean(editing) && !ready) || Boolean(bot?.paused) || (ready && handed.some((b) => b.paused)) || (caught.holds && !(turning && !editing))} className={halting && turning ? "lc-halting" : undefined} stop={turning && !editing ? { title: halting ? "Stopping" : "Stop (Esc)", from: turnFrom, onStop: () => (halt(), field.current?.focus()) } : undefined} label={sendSay} title={sendTitle} onSend={() => void send(enterMode)} />;
  const pills = useRef<HTMLSpanElement>(null);
  // Primary Queue vs Steer segmented toggle while a turn is active, replacing a hidden-only menu.
  const steerNote = !bot && !editing && !handed.length && canSteer && (
    <span ref={pills} className="lc-seg" role="group" aria-label="Mid-turn delivery">
      <button
        type="button"
        className="lc-seg-b l-focus"
        aria-pressed={mode === "queue"}
        title="Queue for next turn"
        onClick={() => setEnterMode("queue")}
      >
        Queue
      </button>
      <button
        type="button"
        className="lc-seg-b l-focus"
        aria-pressed={mode === "steer"}
        title="Steer active turn mid-flight (or type /steer <message>)"
        onClick={() => setEnterMode("steer")}
      >
        Steer
      </button>
    </span>
  );
  /*
    On the one line who works stands straight before the two pills, so as they come or go it slides over by their width instead of
    jumping; the pills fade in once it is out of their place. By a microtask, once the row has given way to them (useTrayFit) and
    before anything is drawn; a chip that lost or got back a word then is simply where it is.
  */
  const steerOn = Boolean(steerNote);
  const pillsWas = useRef({ on: steerOn, wide: 0 });
  useLayoutEffect(() => {
    const was = pillsWas.current;
    const flipped = was.on !== steerOn;
    was.on = steerOn;
    const chip = tray.current?.querySelector<HTMLElement>(":scope > .lc-seg:has(.lc-who)");
    const wide = chip?.offsetWidth;
    const held = chip && flipped ? parseFloat(getComputedStyle(chip).translate) || 0 : 0;
    if (flipped && !prefersReducedMotion()) pills.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: CAME.ms, delay: CAME.wait, easing: "ease-out", fill: "backwards" });
    queueMicrotask(() => {
      if (pills.current) was.wide = pills.current.offsetWidth;
      if (!flipped || !chip || chip.offsetWidth !== wide || line !== "one" || prefersReducedMotion()) return;
      for (const a of chip.getAnimations()) if (a.id === PILLS) a.cancel();
      // 10 is the one line's gap between two parts (app.css).
      chip.animate([{ translate: `${held + (steerOn ? 1 : -1) * (was.wide + 10)}px 0` }, { translate: "0px 0" }], { duration: MOTION.fold, easing: SETTLE, id: PILLS });
    });
  }, [steerOn, line]);
  /**
    What the + menu's `/`, `$` and `@` rows do: the key typed into the box as if pressed there, its
    list opening. A command only starts a message, so `/` waits for an empty box; `$` and `@` go at
    the end of what's written, after a space.
  */
  const typeKey = (k: "/" | "$" | "@") => {
    const next = k === "/" ? (text.startsWith("/") ? text : "/") : `${text}${text && !/\s$/.test(text) ? " " : ""}${k}`;
    onType(next, next.length);
    requestAnimationFrame(() => {
      const el = field.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.length, next.length);
    });
  };
  const slashOff = Boolean(text.trim()) && !text.startsWith("/");
  const plusRows: PlusRow[] = bot ? [{ key: "attach", label: "Attach files…", icon: <I.attach size={14} />, onPick: () => clip.current?.click() }] : [
    { key: "attach", label: "Attach files…", icon: <I.attach size={14} />, onPick: () => clip.current?.click() },
    { key: "/", label: "Commands", icon: <I.slash size={14} />, disabled: slashOff, title: slashOff ? "Commands start a message: clear the box first" : undefined, onPick: () => typeKey("/") },
    { key: "$", label: "Skills", icon: <I.notes size={14} />, onPick: () => typeKey("$") },
    { key: "@", label: nameable.length ? "A bot, a folder or a file" : "A folder or a file", icon: <I.file size={14} />, onPick: () => typeKey("@") },
  ];
  const plus = bot ? (
    // A bot's box adds files and nothing else: the + is that, named for it, with no menu of one row.
    <button type="button" className="lc-plus-b l-focus" aria-label="Attach files" title="Attach files" onClick={() => clip.current?.click()}>
      <I.plus size={16} />
    </button>
  ) : (
    // out: the + stands 10 in from the box's edge on both boxes, and the menu starts on the box's edge, where the / and @ lists start.
    <Pop label={`Add: files, commands, skills${choices.length ? `, ${choices.map((c) => c.label.toLowerCase()).join(", ")}` : ""}`} side={variant === "home" ? "bottom" : "top"} keep={variant === "home"} width={272} out={10} triggerClass="lc-plus-b" tip="Add files, commands and skills" trigger={<I.plus size={16} />}>
      {(close) => <PlusMenu rows={plusRows} choices={choices} close={close} />}
    </Pop>
  );

  // What waits for the next turn: a head row each, inside the box's card over the field, on every face.
  const queued = queue.length > 0 && (
    <div className="lc-queued" role="list" aria-label={`Queued for the next turn: ${queue.length}`}>
      {queue.map((q, i) => (
        <div
          key={q.id}
          className="lc-queued-row"
          role="listitem"
          data-editing={editing?.id === q.id || undefined}
          data-queued={q.id}
          // Where it would land: on the side of this row it is dragged from the far side of, as the drop puts it.
          data-over={overQueueIdx === i && dragQueueIdx !== null && dragQueueIdx !== i ? (dragQueueIdx > i ? "top" : "bottom") : undefined}
          data-dragging={dragQueueIdx === i || undefined}
          draggable={queue.length > 1}
          onDragStart={(e) => {
            setDragQueueId(q.id);
            setOverQueueIdx(null);
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData(QUEUED_DRAG, q.id);
          }}
          onDragOver={(e) => {
            if (dragQueueIdx === null) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            if (overQueueIdx !== i) setOverQueueIdx(i);
          }}
          onDragEnd={() => {
            setDragQueueId(null);
            setOverQueueIdx(null);
          }}
          onDrop={(e) => {
            if (dragQueueIdx === null) return;
            e.preventDefault();
            e.stopPropagation();
            if (dragQueueIdx !== i && dragQueueIdx >= 0 && dragQueueIdx < queue.length) {
              const next = [...queue];
              const [moved] = next.splice(dragQueueIdx, 1);
              next.splice(i, 0, moved);
              setQueue(next);
            }
            setDragQueueId(null);
            setOverQueueIdx(null);
          }}
        >
          {/* The head row's icon: the handle to drag it by while there are several, else the clock of what waits. */}
          <span className="lc-queued-handle" aria-hidden title={queue.length > 1 ? "Drag to reorder" : undefined}>
            {queue.length > 1 ? <I.drag size={14} /> : <I.clock size={14} />}
          </span>
          <span className="lc-queued-k" title="Queued for the next turn">Queued</span>
          {/* A line Liner wrote for you: the whole of what the agent will be told is its tooltip (a fold has no room in the row). */}
          <span className="lc-queued-t" title={q.shown ? q.text : undefined}>{(q.shown?.text && shownWords(q)) || designPart(q.text).said}</span>
          {/* Sent to steer, but the tool couldn't take it mid-turn: the row says why it waits. Editing it is said once, by the box. */}
          {q.unsteered && (
            <span className="lc-queued-why" title={`${toolName} can't take a message mid-turn: it goes when the turn ends`}>
              {toolName} can't take a message mid-turn: queued
            </span>
          )}
          {/* Mid-turn, sending now is a steer: with a tool that can't take one it would only queue the message again, at the end.
              Nor with no internet, where the card over the box has Send anyway for all that waits. */}
          {q.once && (
            <span className="lc-queued-why" title="Only this message runs on it">
              on {[shortName(modelLabel(q.once.model, providers)), q.once.effort && levelName(effortsFor(q.once.model, providers).list.find((e) => e.id === q.once!.effort)?.label ?? "")].filter(Boolean).join(" ")}
            </span>
          )}
          {q.reply && (
            <span className="lc-queued-why" title={q.reply.text}>
              a reply
            </span>
          )}
          {/* One for another model can't go into this turn either. */}
          {!(busy && q.once) && (!busy || thread?.steers) && !q.offline && (
            <button type="button" className="lc-btn l-focus" data-size="sm" title={busy ? "Steer it into this turn now" : "Send it now"} onClick={() => sendNow(q)}>
              Send now
            </button>
          )}
          {i > 0 && (
            <button type="button" className="lc-ib l-focus" aria-label="Move up" onClick={() => setQueue([...queue.slice(0, i - 1), q, queue[i - 1], ...queue.slice(i + 1)])}>
              <I.chevU size={14} />
            </button>
          )}
          {i < queue.length - 1 && (
            <button type="button" className="lc-ib l-focus" aria-label="Move down" onClick={() => setQueue([...queue.slice(0, i), queue[i + 1], q, ...queue.slice(i + 2)])}>
              <I.chevD size={14} />
            </button>
          )}
          <button type="button" className="lc-ib l-focus" aria-label="Edit" aria-pressed={editing?.id === q.id} title="Edit it in place" onClick={() => (editing?.id === q.id ? stopEditing() : editQueued(q))}>
            <I.edit size={14} />
          </button>
          <button
            type="button"
            className="lc-ib l-focus"
            aria-label="Remove"
            onClick={() => {
              if (editing?.id === q.id) stopEditing();
              takenOut.current.add(q.id);
              setQueue(queue.filter((x) => x.id !== q.id));
            }}
          >
            <I.close size={14} />
          </button>
        </div>
      ))}
    </div>
  );

  return (
    <div
      ref={root}
      className="lc-composer"
      data-variant={variant}
      data-box={line}
      data-drag={drag ? "over" : near ? "near" : undefined}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDrag(true);
        }
      }}
      // Moving over its own parts is no leaving.
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDrag(false)}
      onDrop={(e) => {
        setDrag(false);
        // Words dragged in are the field's to take.
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        addFiles(e.dataTransfer.files);
      }}
    >
      <Unfold open={cold}>
        <div className="lc-cold" role="status">
          <I.clock size={14} />
          <span className="lc-cold-t">The cache has expired: this message re-reads {compact(usage?.contextTokens ?? 0)} tokens</span>
          {/* The Session card's own words for the same act. */}
          <button type="button" className="lc-cold-go l-focus" onClick={compactNow}>
            Compact now
          </button>
          <button type="button" className="lc-ib l-focus" aria-label="Dismiss" title="Dismiss" onClick={() => setColdSeen(cacheUntil)}>
            <I.close size={16} />
          </button>
        </div>
      </Unfold>

      {variant === "session" && <DockPlace dock={dock} ask={ask} />}
      <div className="lc-tray" data-variant={variant}>
        {/* The card's rows over the field (board One card), only while there is something to say; while an ask is docked here
            it is the first of them, and the box's own rows step aside (app.css, .lc-tray-head[data-ask]). */}
        {(variant === "session" || check.row || top || caught.holds || handed.length > 0) && (
          <div className="lc-tray-head" data-ask={ask ? "" : undefined}>
            {top}
            {bot?.paused && !bot.paused.under && (
              <div className="lc-bot-paused" role="status">
                <span className="lc-bot-paused-t">{bot.name} is paused</span>
                <button type="button" className="lc-btn l-focus" data-size="sm" onClick={bot.paused.onTurnOn}>
                  Turn on
                </button>
              </div>
            )}
            {/* An agent drawing on a design file of this session's folder: the canvas is a press away. */}
            {thread && !canvas && !bot && <WatchCanvas thread={thread} />}
            {named.length > 0 && !keepHere && (
              <div className="lc-tobot" role="status">
                <span className="lc-tobot-f" aria-hidden>
                  {named.slice(0, 3).map((b) => (
                    <BotFace key={b.id} face={b.face} who={b.id} size={18} />
                  ))}
                </span>
                <span className="lc-tobot-t">{handWords(handed, variant === "home", named.filter(has))}</span>
                <button type="button" className="lc-btn l-focus" data-size="sm" onClick={() => setKeepHere(true)}>
                  {keepWords(variant === "home")}
                </button>
              </div>
            )}
            {check.row}
            {caught.row(() => void send(enterMode, { keys: true, checked: true }))}
          </div>
        )}
        {queued}
        <div className="lc-card">
          {files.length > 0 && (
            <div className="lc-files">
              {files.map((f) => (
                <FileChip key={fileKey(f)} file={f} onRemove={() => setFiles((x) => x.filter((y) => y !== f))} />
              ))}
            </div>
          )}
          {chips && <div className="lc-chips">{chips}</div>}
          <div className="lc-field-box">
          <div ref={mirrorRef} className="lc-field lc-field-md" aria-hidden>
            {md}
          </div>
          <textarea
            ref={field}
            className="lc-field"
            data-md=""
            onScroll={(e) => mirrorRef.current && (mirrorRef.current.scrollTop = e.currentTarget.scrollTop)}
            rows={variant === "home" ? 3 : 1}
            value={text}
            placeholder={ask ? (ask.kind === "plan" ? ask.hint : ask.mode === "back" ? `Tell ${ask.who} what to do instead` : `Or tell ${ask.who} what to do instead`) : !editing && enterMode === "steer" ? "Write to steer: read at the turn's next step" : (suggested ?? placeholder)}
            aria-label="Message"
            onChange={(e) => {
              // The first key into an empty box while an ask is up starts sending it back: what you write is what to do instead.
              if (ask?.mode === "choose" && !text && e.target.value) ask.setMode("back");
              byHand.current = e.target.value;
              onType(e.target.value, e.target.selectionStart);
              setStashOpen(false);
            }}
            // A list open on a word you've left is no use: it goes when the caret leaves the word, or the field.
            onSelect={(e) => mention && e.currentTarget.selectionEnd !== mention.start + 1 + mention.query.length && setMention(null)}
            onBlur={() => (setStashOpen(false), setMention(null))}
            onPaste={(e) => {
              // Text copied from Word or Keynote comes with a picture of itself: the text goes in, the picture doesn't (composer-rules.ts pasteAttaches).
              if (pasteAttaches({ files: [...e.clipboardData.files], plain: e.clipboardData.getData("text/plain"), html: e.clipboardData.getData("text/html") })) {
                e.preventDefault();
                addFiles(e.clipboardData.files);
                return;
              }
              // A big paste (a log, a file's worth) comes as a text file instead, to keep the message
              // readable; the toast puts it in the message after all if that's what you meant.
              const plain = e.clipboardData.getData("text/plain");
              if (!plain || bytesOf(plain) < PASTE_AS_FILE || files.length >= MAX_FILES) return;
              e.preventDefault();
              const el = e.currentTarget;
              const at = { start: el.selectionStart, end: el.selectionEnd };
              const file = new File([plain], pastedName(files.map((f) => f.name)), { type: "text/plain" });
              addFiles([file]);
              toast(`Pasted as ${file.name}`, {
                description: `${Math.round(file.size / 1024)} KB of text, sent as a file`,
                action: {
                  label: "Put it in the message",
                  onClick: () => {
                    setFiles((list) => list.filter((f) => f !== file));
                    setText((cur) => `${cur.slice(0, Math.min(at.start, cur.length))}${plain}${cur.slice(Math.min(at.end, cur.length))}`);
                  },
                },
              });
            }}
            onKeyDown={(e) => {
              // Enter, Tab, Escape and the arrows belong to the input method while it composes.
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              // An Escape the details card already took (Session.tsx, in the capture phase) put the card away: it stops no turn and answers no ask.
              if (e.key === "Escape" && e.nativeEvent.defaultPrevented) return;
              if (mention && found.length) {
                const rule = { kind: mention.kind, moved, query: mention.query, rows: found, hl };
                const at = enterRow(rule);
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setHl(stepRow(at, e.key === "ArrowDown", found.length));
                  setMoved(true);
                  return;
                }
                if (e.key === "Enter" && at >= 0) {
                  e.preventDefault();
                  pickFile(found[at]);
                  return;
                }
                // Tab always completes (composer-rules.ts tabRow): left to itself it moved the focus out of the box.
                if (e.key === "Tab" && tabRow(rule) >= 0) {
                  e.preventDefault();
                  pickFile(found[tabRow(rule)]);
                  return;
                }
                // A `$word` you never moved into the list for is a word of the message: Enter sends it, with the list let go.
                if (e.key === "Enter") setMention(null);
                if (e.key === "Escape") {
                  e.preventDefault();
                  setMention(null);
                  return;
                }
              }
              if (stashOpen) {
                const stashed = readStash();
                if (stashed.length) {
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    setStashHl((h) => (h + (e.key === "ArrowDown" ? 1 : stashed.length - 1)) % stashed.length);
                    return;
                  }
                  if (e.key === "Enter" || e.key === "Tab") {
                    e.preventDefault();
                    unstash(Math.min(stashHl, stashed.length - 1));
                    return;
                  }
                }
              }
              // A list still showing (commands on their way, nothing matching, stashed drafts) closes first; Escape stops the turn only after.
              if (e.key === "Escape" && ((mention && mention.kind !== "@") || stashOpen)) {
                e.preventDefault();
                setMention(null);
                setStashOpen(false);
                return;
              }
              // Escape leaves a queued message as it was, and brings back the draft it pushed aside.
              if (e.key === "Escape" && editing) {
                e.preventDefault();
                stopEditing();
                return;
              }
              // A key waits in the words: Enter sends nothing, to anyone, and goes to where the choice is.
              if (e.key === "Enter" && !e.shiftKey && caught.holds) {
                e.preventDefault();
                caught.point();
                return;
              }
              // An ask at the composer takes Enter and Esc as askKey says (ask-text.ts); else they do what they do below.
              if (ask?.onKey(e)) return;
              // Taken as if you'd typed it, so the tool warms up as it does for your own first key.
              if (suggested && takesSuggestion(e, suggested)) {
                e.preventDefault();
                onType(suggested, suggested.length);
                return;
              }
              // ⌃⇧, and ⌃⇧. step the session's effort as the picker's track would, never round past an end (picker.ts stepEffort).
              // A mirrored session runs at what its own computer set, so it has no effort to change here.
              const stepUp = is(e.nativeEvent, "effort.up");
              if (stepUp || is(e.nativeEvent, "effort.down")) {
                e.preventDefault();
                const id = mirrored ? undefined : stepEffort(levels.list, settings.effort, levels.fallback, stepUp);
                if (id !== undefined) onSettings({ effort: id });
                return;
              }
              if (is(e.nativeEvent, "stash")) {
                e.preventDefault();
                stash();
                return;
              }
              // ↑ recalls only when the caret is on the first line, so editing a long draft still moves up.
              // ⌥↑/⌥↓ pass through to the session's prompt navigation.
              if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.altKey && !mention && sent.length && (!text || recall.current >= 0) && !(e.key === "ArrowUp" && !text && queue.length)) {
                const el = e.currentTarget;
                const firstLine = !el.value.slice(0, el.selectionStart).includes("\n");
                if (e.key === "ArrowUp" && firstLine && recall.current < sent.length - 1) {
                  e.preventDefault();
                  recall.current += 1;
                  setText(sent[sent.length - 1 - recall.current]);
                  return;
                }
                if (e.key === "ArrowDown" && recall.current >= 0) {
                  e.preventDefault();
                  recall.current -= 1;
                  setText(recall.current >= 0 ? sent[sent.length - 1 - recall.current] : "");
                  return;
                }
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send(busy && (e.metaKey || e.ctrlKey) ? "steer" : busy ? enterMode : "queue");
              } else if (e.key === "Escape" && !text && bot?.onLetGo) {
                // Before it stops anything: the message it would answer is what is in the box.
                e.preventDefault();
                bot.onLetGo();
              } else if (e.key === "Escape" && busy) {
                // Taken: Escape stops the turn that runs.
                e.preventDefault();
                halt();
              } else if (e.key === "ArrowUp" && !e.altKey && !text && queue.length) {
                // The last queued message, to edit where it is.
                e.preventDefault();
                editQueued(queue[queue.length - 1]);
              }
            }}
          />
          </div>
          {stashLife.mounted && (
            <div className="lc-mention l-glass" role="listbox" aria-label="Stashed drafts" data-closing={stashLife.closing || undefined} inert={stashLife.closing || undefined} aria-hidden={stashLife.closing || undefined} onTransitionEnd={stashLife.onEnd}>
              <Held hold={stashLife.closing}>{stashLife.closing ? null : <>
              <PanelHead>Stashed drafts</PanelHead>
              {readStash().map((x, i) => (
                <button key={x.at} type="button" role="option" aria-selected={i === stashHl} className="lc-mention-row l-focus" onMouseEnter={() => setStashHl(i)} onMouseDown={(e) => (e.preventDefault(), unstash(i))}>
                  <I.edit size={14} />
                  <span className="lc-mention-d lc-stash-t">{x.text.split("\n")[0]}</span>
                  <span className="lc-quiet">{ago(x.at)}</span>
                </button>
              ))}
              </>}</Held>
            </div>
          )}
          {listLife.mounted && !(listLife.closing && listCut.current) && (
            // Closing, it is drawn as it was when it closed, and the keys below act on the words alone, never on it.
            <div ref={list} className="lc-mention l-glass" role="listbox" aria-label={listName.current} data-closing={listLife.closing || undefined} inert={listLife.closing || undefined} aria-hidden={listLife.closing || undefined} onTransitionEnd={listLife.onEnd} onMouseDown={(e) => e.preventDefault()}>
              <Held hold={listLife.closing}>{listLife.closing || !mention ? null : <>
              {/* How the list stands is its grey foot line, as a menu's is: still asking, or nothing matching. */}
              {asked && !sought && (
                <MenuFoot>
                  <span className="l-shimmer">Asking the tool for its {mention.kind === "/" ? "commands" : "skills"}</span>
                </MenuFoot>
              )}
              {found.map((f, i) =>
                f.kind === "/" ? (
                  // A command's row: its icon, its name without the slash, what it does in grey; Liner Code's own read as the tools' do, no tag. A row that does something else when picked keeps its tag (a design skill's Load for this design).
                  <button key={f.key} type="button" role="option" aria-selected={i === lit} className="lc-mention-row l-focus" data-kind="/" title={f.hint ? `${f.label} ${f.hint}` : f.label} onMouseEnter={() => (setHl(i), setMoved(true))} onMouseDown={(e) => (e.preventDefault(), pickFile(f))}>
                    <CommandIcon name={f.label.slice(1)} />
                    <span className="lc-mention-n">{f.label.slice(1)}</span>
                    {f.note && <span className="lc-mention-d">{f.note}</span>}
                    {f.tag && <span className="lc-mp-def">{f.tag}</span>}
                  </button>
                ) : (
                  <button key={f.key} type="button" role="option" aria-selected={i === lit} className="lc-mention-row l-focus" data-kind={f.icon ? "bot" : f.kind} onMouseEnter={() => (setHl(i), setMoved(true))} onMouseDown={(e) => (e.preventDefault(), pickFile(f))}>
                    {/* A group's bot (a group chat's @): its face where a file's icon goes, and its name in the menu's own words, not a path's mono. */}
                    {f.icon ? <span className="lc-mention-f">{f.icon}</span> : f.dir ? <I.folder size={14} /> : f.kind === "@" ? <I.file size={14} /> : f.kind === "$" ? <I.notes size={14} /> : f.kind === "#" ? <I.branch size={14} /> : null}
                    <span className={f.icon ? "lc-mention-n" : "lc-mono lc-mention-n"}>
                      {f.label}
                      {f.hint && <span className="lc-quiet"> {f.hint}</span>}
                    </span>
                    {f.note && <span className="lc-mention-d">{f.note}</span>}
                    {f.tag && <span className="lc-mp-def">{f.tag}</span>}
                  </button>
                ),
              )}
              {asked && sought && found.length === 0 && <MenuFoot>No {mention.kind === "/" ? "command" : "skill"} matches that.</MenuFoot>}
              </>}</Held>
            </div>
          )}
          {/*
            One row under what you write, the same on every face: the + and any choice that differs from its
            default on the left; a note, who works and how hard, the permissions and Send on the right, Send last.
            On the one-line box (data-box="one") app.css sets the same parts round your words instead: the + before
            them, the rest after. The page's own order, which Tab follows, stays: your words, then the +, then the rest.
          */}
          <div className="lc-card-row" ref={tray}>
            {mirrored && thread ? (
              // A mirrored session runs with what its computer set: a plain chip, with no +, picker, effort or access menu (mirror.tsx).
              <MirrorChip thread={thread} />
            ) : remoteWho ? (
              // Home on one of your environments: it runs with what that computer set, so nothing of this Mac's is offered here.
              <span className="lc-mirror-chip lc-remote-who" title="Set on that computer; only your words go there">
                <I.server size={14} />
                <span className="lc-mirror-chip-m">{remoteWho}</span>
              </span>
            ) : bot ? (
              plus
            ) : (
              <>
                {plus}
                {/* Who works and the access level stand straight after the +, as boards Main and Home draw the row; their menus open from their left edge (`hang`). */}
                <span className="lc-seg">
                  <Pop label={`Who works on this, and how hard: ${whoNow.full}${effortLabel ? `, ${effortLabel}` : ""}${once ? ", only for the next message" : ""}. Change it`} onOpenChange={(open) => open && (pickerWas.current = { ...own, runs: ownModel })} side={variant === "home" ? "bottom" : "top"} align={hang} width={PICKER.width} out={pickerOut(hang)} bare keep={variant === "home"} triggerClass="lc-seg-b lc-who" trigger={whoChip}>
                    {(close) => <WhoPanel project={project} settings={settings} onSettings={onSettings} compare={compare} onCompare={onCompare} onNewAgent={onNewAgent} close={close} solo={aside} once={onceFor && !own.sidekick && own.agent !== "demo" ? { on: Boolean(once), flip: flipOnce, tool: splitModel(ownModel).provider } : undefined} />}
                  </Pop>
                  {!accessUnder && accessPick}
                </span>
                {choices.map((c) => c.chip && <Fragment key={c.key}>{c.chip}</Fragment>)}
              </>
            )}
            <span className="lc-grow" />
            {editing ? <span className="lc-tray-note" title="Enter saves it, Esc leaves it as it was">Editing a queued message</span> : comparing && <span className="lc-tray-note">Sending to {compare.length + 1} models</span>}
            {steerNote}
            {sendButton}
          </div>
          <input ref={clip} type="file" multiple hidden onChange={(e) => (addFiles(e.target.files), (e.target.value = ""))} />
        </div>
        {/* What has just left the box fades here, over its place (moveBox). */}
        <div ref={gone} className="lc-tray-gone" aria-hidden />
      </div>
      {under}
    </div>
  );
}

/** Under the effort: whether what is picked here is for the next message alone (board SModelPick). */
function OnceSwitch({ on, onFlip }: { on: boolean; onFlip: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="lc-who-row lc-pk-once l-focus" data-rove title={on ? "After that message this session goes back to its own model" : "On, what you pick here is for one message"} onClick={() => onFlip(!on)}>
      <span className="lc-who-row-t">Only for the next message</span>
      <span className="lc-pk-sw" data-on={on || undefined} aria-hidden />
    </button>
  );
}

/** `solo`: one model answers here (a side chat), so the panel offers no Fusion and nothing that makes a pair. */
type PanelProps = { project: Project; settings: RunSettings; onSettings: (patch: Partial<RunSettings>) => void; compare: string[]; onCompare?: (refs: string[]) => void; onNewAgent?: () => void; close: () => void; solo?: boolean; /** A session: the switch "Only for the next message" (once.ts), and the tool its session stays with while it is on. */ once?: { on: boolean; flip: (on: boolean) => void; tool: string } };

/*
  How a pair works, as six lines a session can change for itself: four follow the sidekick's class
  (tuning.ts, CLASS_WAYS), two belong to the lead (handing over, and its effort, which is the
  session's own effort). Each choice has its one line of what it means to the lead.
*/
type TuneKey = keyof PairTuning;
type HowKey = TuneKey | "effort";
const HOW: { k: TuneKey; name: string; opts: { v: string | number; label: string; note: string }[] }[] = [
  {
    k: "brief",
    name: "Brief",
    opts: [
      { v: "exact", label: "Exact files and functions", note: "Names each file and function and what to leave alone. One task per brief." },
      { v: "scoped", label: "Goal, files and limits", note: "The goal, the files involved and the limits. The sidekick finds the lines." },
      { v: "open", label: "Goal and why", note: "What you want and why. The how is left to the sidekick, and it may push back." },
    ],
  },
  {
    k: "explore",
    name: "Exploration",
    opts: [
      { v: "none", label: "None", note: "The brief names every file. The sidekick does not go looking." },
      { v: "bounded", label: "A few searches", note: "It may run a few searches to find callers, inside the folders the brief names." },
      { v: "open", label: "Open", note: "It reads what it needs to and reports what it found." },
    ],
  },
  {
    k: "review",
    name: "Review",
    opts: [
      { v: "all", label: "Every changed file", note: "The lead reads every file the brief changed before it builds on it." },
      { v: "diff", label: "Diff, trusts its checks", note: "The lead reads the diff. A check the sidekick ran and reported is not run again." },
      { v: "risk", label: "Diff where it matters", note: "The lead reads the parts of the diff that carry risk and skims the rest." },
    ],
  },
  {
    k: "takeBack",
    name: "Take the work back after",
    opts: [
      { v: 1, label: "1 failure", note: "After one failed brief the lead does that piece itself." },
      { v: 2, label: "2 failures", note: "The lead sends one correction. After a second failure it does the piece itself." },
    ],
  },
  {
    k: "handOver",
    name: "Hands over",
    opts: [
      { v: "default", label: "By default", note: "Slow runs, edits across files and repeated changes go to the sidekick unless there is a reason not to." },
      { v: "asked", label: "When asked", note: "The lead keeps the work unless you ask it to use its sidekick." },
    ],
  },
];
const CLASS_TAG: Record<SidekickClass, string> = { small: "Small sidekick", mid: "Mid sidekick", frontier: "Frontier-class sidekick" };
const CLASS_WORD: Record<SidekickClass, string> = { small: "Small", mid: "Mid", frontier: "Frontier-class" };
/**
  The pair's ways in one sentence, the lead's short name first: how it briefs, how it reads what
  comes back and when it takes the work back, with a clause when it hands over only when asked.
*/
function howSaid(ways: PairWays, lead: string, side: string) {
  const brief = { exact: "writes exact briefs, one task each", scoped: "gives the goal, the files and the limits", open: "says what it wants and why" }[ways.brief];
  const review = { all: `reads every file ${side} changes`, diff: `reads the diff and trusts ${side}'s checks`, risk: "reads the diff where it matters" }[ways.review];
  const asked = ways.handOver === "asked" ? "hands work over only when you ask, " : "";
  return `${lead} ${asked}${brief}, ${review}, and takes the work back after ${ways.takeBack === 1 ? "one failure" : "two failures"}.`;
}
/** A model by name alone, for a sentence: "Opus 5.5" is Opus, "GPT-6.1 Sol" Sol, "DeepSeek V4.1 Flash" DeepSeek Flash. */
const nameAlone = (label: string) => label.split(" ").filter((w) => !/\d/.test(w)).join(" ") || label;

/*
  Who works on this, and how hard: the model picker (Models.tsx ModelPicker) as one card, with the session's own parts. On
  the rail, your agents (also the way to make one) and the Demo when it's on. The foot says how hard the model picked
  works, in the levels its tool lists for it: a press there sets the session's effort. At the card's very bottom, Fusion's
  switch; while it is on, the foot is the pair: the lead (picked from the list above, or from your agents), its effort,
  the sidekick and how the pair works, the last two each a list in the list's place with its way back. A click on a model
  picks it and leaves the card open on its foot; a choice here is this session's own and leaves Settings as they are.
*/
function WhoPanel({ project, settings, onSettings, compare, onCompare, onNewAgent, close, solo = false, once }: PanelProps) {
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const picks = useEngine((s) => s.settings.picks);
  const showDemo = useEngine((s) => s.settings.showDemo === true) && agents.some((a) => a.id === "demo");
  const classes = useEngine((s) => s.settings.classes);
  const handOverSet = useEngine((s) => s.settings.handOver);
  const pairEffort = useEngine((s) => s.settings.pairEffort);
  // The model the session runs: its own when it has one (a usage limit moved it, or a named agent's override), else its agent's.
  const runs = settings.model ?? agentOf(settings.agent, agents, providers).model;
  const toolNow = settings.agent === "demo" ? "" : splitModel(runs).provider;
  const tools = useMemo(() => toolsOf(providers), [providers]);
  /** The pair a tool would start: its strongest model leading and its quickest helping; the Demo, or a tool that's gone, casts from them all. */
  const castFor = (tool: string) => {
    const own = providers.filter((p) => p.id === tool);
    return castOf(toolsOf(own, providers).length ? own : providers, { picks, every: providers });
  };
  const pairNow = useMemo(() => castFor(toolNow), [providers, toolNow, picks]);
  const way: Way | "demo" = settings.agent === "demo" ? "demo" : wayOf(settings, pairNow);
  const own = way === "pair";
  /*
    The tool the rail opens on: the one whose list holds the session's model (OpenCode's for one of Go's that Hermes runs),
    so its tick is in sight; else the session's tool, else (a tool that's gone) the first that's ready; the Demo's for the Demo.
  */
  // A pair's lead is ticked in the list as one model is: Fusion is a switch beside it (board Menus), not a row of its own.
  const oneValue = isModelAgent(settings.agent) && settings.agent !== "demo" ? settings.agent.slice(1) : undefined;
  const listedOn = tabOfRef(oneValue ?? runs, providers);
  const startTool = way === "demo" ? "demo" : (tools.find((p) => p.id === listedOn) ?? tools.find((p) => p.id === toolNow) ?? tools[0])?.id;
  const yours = agents.filter((a) => a.id !== "demo");
  /*
    What of Fusion's is open in the list's place: nothing (""), how the pair works as its lines ("lines"), or one line's
    choices (its key). The sidekick is picked in a pop-up of its own over this one, the whole picker (sideChooser).
  */
  const [open, setOpen] = useState<"" | "lines" | HowKey>("");
  const pairCol = useRef<HTMLDivElement>(null);
  const leadRow = useRef<HTMLDivElement>(null);
  const howBtn = useRef<HTMLButtonElement>(null);
  const line = open && open !== "lines" ? open : undefined;
  const label = (ref: string) => modelLabel(ref, providers);
  // A list that goes takes the focus it had back to what opened it, not to the page.
  const refocus = (el: () => HTMLElement | null | undefined) => requestAnimationFrame(() => el()?.focus({ preventScroll: true }));
  const shut = () => (setOpen(""), refocus(() => howBtn.current));
  /** The lines, on the one a list of choices was opened from (`from`), else the first. */
  const toLines = (from?: HowKey) => (setOpen("lines"), refocus(() => pairCol.current?.querySelector<HTMLElement>(from ? `[data-line="${from}"]` : ".lc-how-row")));
  const toLine = (k: HowKey) => (setOpen(k), refocus(() => pairCol.current?.querySelector<HTMLElement>(".lc-how-opt[data-on]") ?? pairCol.current?.querySelector<HTMLElement>(".lc-how-opt")));

  // The pair: this session's own when it is one, else the one Fusion would start.
  const lead = own ? settings.agent : pairNow ? `@${pairNow.lead}` : undefined;
  const side = own ? settings.sidekick : pairNow?.sidekick;
  const leadWho = lead ? agentOf(lead, agents, providers) : undefined;
  const leadName = !lead || !leadWho ? "" : isModelAgent(lead) ? label(lead.slice(1)) : leadWho.name;
  const leadModel = leadWho?.model;

  /** With Fusion on, the sidekick's model can't also lead: a pick of it from the list or at a level is refused, the same way. */
  const sidekickAsLead = (ref: string) => {
    if (!own || ref !== settings.sidekick) return false;
    toast("The lead and its sidekick are two different models", { description: `${label(ref)} is the sidekick: pick another model to lead, or turn Fusion off first.` });
    return true;
  };
  /**
    One model, from the list: with Fusion off it works alone. A click leaves the card open on its foot, Enter or a second
    click on it closes it (picker.ts pickCloses). Shift-click adds a model to compare instead: a comparison gives each
    model the ask alone, so a pair's lead goes on without its sidekick.
  */
  const pickOne = (ref: string, how: PickHow) => {
    const id = `@${ref}`;
    // A double click's second press only closes: the first press sent the pick, whose answer may not be back yet.
    if (!pickSends(how)) return close();
    if (how.shiftKey && onCompare) {
      if (settings.sidekick) onSettings({ sidekick: undefined });
      if (settings.agent === id) return;
      onCompare(compare.includes(id) ? compare.filter((x) => x !== id) : [...compare, id].slice(0, 3));
      return;
    }
    // With Fusion on, the model picked leads and the sidekick stays: the switch, not the list, turns Fusion off.
    if (sidekickAsLead(ref)) return;
    onSettings(own ? { agent: id, model: undefined } : { agent: id, sidekick: undefined, model: undefined });
    onCompare?.(compare.filter((x) => x !== id));
    if (pickCloses(how)) close();
  };
  /**
    One of your agents, from the rail's Your agents, and the panel closes. With Fusion on it leads and the sidekick stays,
    as a model picked from the list does; one that runs the sidekick's model is refused.
  */
  const pickAgent = (id: string) => {
    if (own && agentOf(id, agents, providers).model === side) return toast("The lead and its sidekick are two different models", { description: "Pick another sidekick first, or another lead." });
    onSettings(own ? { agent: id, model: undefined } : { agent: id, sidekick: undefined, model: undefined });
    close();
  };
  /** A sidekick picked in its pop-up, which closes (`done`) and leaves this card open on the pair, the new sidekick in it. */
  const pickSide = (ref: string, done: () => void) => {
    if (ref === leadModel) return toast("The lead and its sidekick are two different models", { description: `${leadName} leads: pick another model to work for it.` });
    // Another sidekick is another class: the session's own class lines go with the old one.
    onSettings(ref === side ? { sidekick: ref } : { sidekick: ref, tuning: keepHandOver(settings.tuning) });
    done();
  };

  /*
    How this pair works: its ways resolved (the sidekick's class, Settings, then this session's own), and what each would
    be left automatic. The lead's effort is the session's effort, in the levels the lead's model takes, and its automatic
    one is a pair's (Settings, Medium unless set) as near as the lead's model takes.
  */
  const leadRuns = own ? (settings.model ?? leadModel) : leadModel;
  const sett = { classes, handOver: handOverSet };
  const ways = leadRuns && side ? waysOf(leadRuns, side, sett, own ? settings.tuning : undefined) : undefined;
  const auto = leadRuns && side ? waysOf(leadRuns, side, sett) : undefined;
  const efforts = leadRuns ? effortsFor(leadRuns, providers) : { list: [], fallback: undefined };
  const effortAuto = leadRuns ? pairEffortFor(leadRuns, providers, pairEffort) : undefined;
  const effortNow = own ? effortIn(efforts.list, settings.effort, efforts.fallback) : effortAuto;
  const effortOwn = own && efforts.list.length > 0 && effortNow !== effortAuto;
  const changed = (own ? (ways?.own.length ?? 0) : 0) + (effortOwn ? 1 : 0);
  const clsWord = ways ? { small: "a small sidekick", mid: "a mid sidekick", frontier: "a frontier-class sidekick" }[ways.cls] : "";
  /** What the automatic choice of a line is marked with. */
  const autoNote = (k: HowKey) => (k === "effort" ? "Automatic in Fusion" : k !== "handOver" ? `Automatic for ${clsWord}` : handOverSet ? "From Settings" : leadRuns && frontierClass(leadRuns.replace(/^@/, "")) ? "Automatic for a frontier-class lead" : "Automatic, said more firmly to this lead");
  const lineLabel = (k: HowKey) => (k === "effort" ? levelName(efforts.list.find((e) => e.id === effortNow)?.label ?? "Default") : (HOW.find((h) => h.k === k)?.opts.find((o) => o.v === ways?.[k])?.label ?? ""));
  const lineOwn = (k: HowKey) => (k === "effort" ? effortOwn : Boolean(own && ways?.own.includes(k)));
  /** A choice made on a line: kept as the session's own unless it is what automatic is anyway, then back on the lines. */
  const pickLine = (k: HowKey, v: string | number) => {
    if (k === "effort") onSettings({ effort: String(v) });
    else if (auto) {
      const next: Record<string, unknown> = { ...settings.tuning };
      if (v === auto[k]) delete next[k];
      else next[k] = v;
      onSettings({ tuning: Object.keys(next).length ? (next as PairTuning) : undefined });
    }
    toLines(k);
  };
  /** Back to automatic: the session's own lines go, and its effort is a pair's again. */
  const unTune = () => {
    onSettings({ tuning: undefined, ...(effortOwn && effortAuto ? { effort: effortAuto } : {}) });
    refocus(() => pairCol.current?.querySelector<HTMLElement>(".lc-how-row"));
  };

  // A shift-click gives more models the same ask, side by side: said on the rows themselves, and while it's so, over the foot.
  const compareHint = onCompare ? (settings.sidekick ? "Shift-click more models to give them the same ask, side by side: each works alone, without the sidekick" : "Shift-click more models to give them the same ask, side by side") : undefined;
  const compareLine = onCompare && compare.length > 0 && <p className="lc-who-note">{`Sending to ${compare.length + 1}: each gets its own session and worktree from ${project.branch ?? "main"}. When they finish, compare and keep one.`}</p>;
  const agentRow = (a: (typeof agents)[number], on: boolean, onPick: () => void) => (
    <button key={a.id} type="button" className="lc-who-opt l-focus" data-rove data-on={on || undefined} aria-pressed={on} onClick={onPick}>
      <Glyph glyph={a.glyph} size={14} />
      <span className="lc-who-opt-t">{a.name}</span>
      <span className="lc-who-opt-n">{label(a.model)}</span>
      <span className="lc-who-opt-on" aria-hidden>{on && <I.check size={14} />}</span>
    </button>
  );

  /*
    The pair in the foot, while Fusion is on: the lead (picked from the list above, or from your agents on the rail), its
    effort, which is the session's own, the sidekick and how the pair works, the last two opening their lists in the
    list's place. Nothing here costs or prices: what the pair does is on How it works.
  */
  const leadTool = providers.find((p) => leadRuns?.replace(/^@/, "").startsWith(`${p.id}:`))?.label;
  /*
    The Sidekick line opens a pop-up of its own beside this card (over it where the window has no room): the whole picker
    the lead is picked from, every tool on its rail and every model each lists, with its Find. Any model may help except
    the lead's own, which stays in the list in grey with "Lead" at its end (pickSide says why to a key that picks it). A
    pick sets the sidekick and closes only that pop-up; so do Escape and a press outside it, the focus back on this line.
  */
  const sideChooser = (side: string) => (
    <Pop
      label={`Sidekick: ${label(side)}. Change it`}
      side="right"
      width={PICKER.width}
      bare
      over
      within={() => leadRow.current?.closest<HTMLElement>(".lc-pop-panel") ?? null}
      triggerClass="lc-who-row"
      triggerAttrs={{ "data-rove": true, title: "Pick the sidekick from every model" }}
      trigger={
        <>
          <span className="lc-pk-k">Sidekick</span>
          <ModelMark kind={markOf(side)} size={14} />
          <span className="lc-who-row-t lc-pk-name">{label(side)}</span>
          <I.chevR size={14} />
        </>
      }
    >
      {(done) => (
        <ModelPicker
          value={side}
          only={notDemo}
          side="foot"
          autoFocus
          refuse={(ref) => (ref === leadModel ? "Lead" : undefined)}
          onPick={(ref, how) => pickSends(how) && pickSide(ref, done)}
          // Another source of the same model is still this sidekick: it changes where it runs from and leaves the pop-up open.
          onSource={(ref) => onSettings({ sidekick: ref })}
          // Add a tool opens Settings over the app: both pop-ups go first.
          onClose={() => (done(), close())}
        />
      )}
    </Pop>
  );
  const pairBlock =
    own && lead && side ? (toLead: () => void) => (
      <div ref={leadRow} className="lc-pk-det-in">
        <button type="button" className="lc-who-row l-focus" data-rove data-view="lead" title="Pick another model to lead" onClick={toLead}>
          <span className="lc-pk-k">Lead</span>
          {isModelAgent(lead) ? <ModelMark kind={markOf(leadModel ?? "")} size={14} /> : leadWho && <Glyph glyph={leadWho.glyph} size={14} />}
          <span className="lc-who-row-t lc-pk-name">{leadName}</span>
          <I.chevR size={14} />
        </button>
        {/* The session's own pair holds the effort, so its stored word goes in, never one resolved to the tool's default. */}
        <EffortLine list={efforts.list} fallback={efforts.fallback} value={settings.effort} label="Effort" say="The lead's effort" keyed tool={leadTool} onPick={(id) => onSettings({ effort: id })} />
        {sideChooser(side)}
        {ways && (
          <HoverNote note={howSaid(ways, isModelAgent(lead) ? nameAlone(leadName) : leadName, nameAlone(label(side)))}>
            <button ref={howBtn} type="button" className="lc-who-row l-focus" data-rove data-own={changed > 0 || undefined} aria-pressed={open !== ""} aria-label={`How Fusion works here: ${CLASS_TAG[ways.cls]}${changed ? `, ${changed} changed for this session` : ""}. Change it for this session`} onClick={() => (open !== "" ? shut() : toLines())}>
              <span className="lc-pk-k lc-pk-how">How it works</span>
              <span className="lc-who-row-n lc-pk-note-n">{howNote(CLASS_TAG[ways.cls], changed, CLASS_WORD[ways.cls])}</span>
              <I.chevR size={14} />
            </button>
          </HoverNote>
        )}
      </div>
    ) : undefined;

  /** What of the pair's is open in the list's place: how the pair works, or one line's choices. */
  // A press on the rail leaves each whole (onClose) and puts no focus back on the foot; closeLists is reached through an
  // arrow since it is defined further down.
  let pairList: InList | undefined;
  if (own && open === "lines" && ways)
    pairList = {
      title: "How Fusion works here",
      onBack: shut,
      onClose: () => closeLists(),
      body: (
        <div ref={pairCol} className="lc-pk-own" role="group" aria-label="How Fusion works here">
          <div className="lc-how-h">
            <span>{CLASS_TAG[ways.cls]}</span>
          </div>
          {[...HOW.map((h) => h.k), ...(efforts.list.length ? (["effort"] as const) : [])].map((k) => (
            <Fragment key={k}>
              {k === "handOver" && <div className="lc-how-sub">The lead</div>}
              <button type="button" className="lc-how-row l-focus" data-rove data-line={k} data-own={lineOwn(k) || undefined} aria-label={`${k === "effort" ? "The lead's effort" : HOW.find((h) => h.k === k)!.name}: ${lineLabel(k)}, ${lineOwn(k) ? "changed for this session" : "automatic"}. Change it`} onClick={() => toLine(k)}>
                <span className="lc-how-k">{k === "effort" ? "The lead's effort" : HOW.find((h) => h.k === k)!.name}</span>
                <span className="lc-how-v">{lineLabel(k)}</span>
                <I.chevR size={12} />
              </button>
            </Fragment>
          ))}
          {changed > 0 && (
            <button type="button" className="lc-how-reset l-focus" data-rove onClick={unTune}>
              Back to automatic
            </button>
          )}
          <p className="lc-who-note">Only this session changes. New sessions keep the class setting.</p>
        </div>
      ),
    };
  else if (own && line && ways)
    pairList = {
      title: `${line === "effort" ? "The lead's effort" : HOW.find((h) => h.k === line)?.name}, for this session`,
      onBack: () => toLines(line),
      onClose: () => closeLists(),
      body: (
        <div ref={pairCol} className="lc-pk-own" role="group" aria-label={line === "effort" ? "The lead's effort" : HOW.find((h) => h.k === line)?.name}>
          {/* The lead's effort is the same part as everywhere a level is picked (the slider and the switches), not a list of its own. */}
          {line === "effort" && (
            <>
              <EffortPart list={efforts.list} fallback={efforts.fallback} value={settings.effort} label="The lead's effort" tool={providers.find((p) => leadRuns?.replace(/^@/, "").startsWith(`${p.id}:`))?.label} said={efforts.said} onPick={(id) => pickLine("effort", id)} />
              {effortAuto && <p className="lc-who-note">{`${autoNote("effort")}: ${levelName(efforts.list.find((e) => e.id === effortAuto)?.label ?? effortAuto)}`}</p>}
            </>
          )}
          {line !== "effort" && (HOW.find((h) => h.k === line)?.opts ?? []).map((o) => {
            const on = o.v === ways[line];
            const isAuto = o.v === auto?.[line];
            return (
              <button key={String(o.v)} type="button" className="lc-how-opt l-focus" data-rove data-on={on || undefined} aria-pressed={on} onClick={() => pickLine(line, o.v)}>
                <b>
                  {o.label}
                  {isAuto && <small>{autoNote(line)}</small>}
                </b>
                {o.note && <span>{o.note}</span>}
              </button>
            );
          })}
          <p className="lc-who-note">Only this session changes. New sessions keep the class setting.</p>
        </div>
      ),
    };

  /*
    Fusion's switch, at the card's very bottom beside Older versions. On, it makes the model the session runs the lead and
    gives it a sidekick: its tool's own pair's sidekick, else the quickest other model ready; a session that only now
    becomes a pair takes a pair's effort (Settings, Medium unless set), as picking Fusion always has. Off, the lead works
    alone. What the pair does is the switch's tooltip.
  */
  const freshSide = useMemo(() => {
    if (own || !runs) return undefined;
    const cast = castFor(toolNow);
    if (cast && pairReady(cast) && cast.sidekick !== runs) return cast.sidekick;
    return shortlistOf(providers, "quicker", { except: [runs] }).find((r) => r !== runs);
  }, [own, runs, toolNow, providers, picks]);
  // On, the switch sets the pair's effort; off again in the same look, the lead goes back to the level it ran at before,
  // unless a level was picked in between.
  const beforeFusion = useRef<{ effort: Effort; set: Effort } | null>(null);
  /** Fusion off or on starts the pair afresh: a list it had open in the list's place goes. */
  const closeLists = () => setOpen("");
  const fusionOn = () => {
    if (solo || own || !freshSide) return;
    closeLists();
    const set = pairEffortFor(runs, providers, pairEffort);
    beforeFusion.current = { effort: settings.effort, set };
    onSettings({ sidekick: freshSide, tuning: undefined, effort: set });
  };
  const fusionOff = () => {
    closeLists();
    const was = beforeFusion.current;
    beforeFusion.current = null;
    onSettings({ sidekick: undefined, tuning: undefined, ...(was && was.set === settings.effort ? { effort: was.effort } : {}) });
  };
  const fusionSwitch = (
    <button type="button" role="switch" aria-checked={own} className="lc-who-row lc-pk-fzrow l-focus" data-rove disabled={!own && !freshSide} title={own || freshSide ? "The lead plans, decides and reviews. The sidekick does the work the lead hands it." : "Needs two different models ready"} onClick={() => (own ? fusionOff() : fusionOn())}>
      <FusionMark size={14} />
      <span className="lc-who-row-t">Fusion</span>
      <span className="lc-pk-sw" data-on={own || undefined} aria-hidden />
    </button>
  );

  /*
    How hard a model works, in its tool's levels: the session's model takes the press as its effort; another is picked at that
    level. The stored word goes to every card, unresolved, so "" reads as the tool's own default; only the session's model
    holds it, so on another model's card the level carried over is one a press picks, never takes back. Either way the
    picker stays open, as Fusion's effort leaves it: the level can be tried a step at a time, and a click on the model's
    row or outside closes it.
  */
  const effort: EffortHook = {
    of: () => settings.effort,
    held: (ref) => ref === runs,
    pick: (ref, id) => {
      if (ref === runs) return onSettings({ effort: id });
      // Another model at that level leads, and with Fusion on its sidekick stays; the sidekick's own model is refused as a lead, as in the list.
      if (sidekickAsLead(ref)) return;
      onSettings({ agent: `@${ref}`, ...(own ? {} : { sidekick: undefined }), model: undefined, effort: id });
      onCompare?.(compare.filter((x) => x !== `@${ref}`));
    },
  };
  // One of your agents is the pick whether it works alone or leads a pair.
  const agentsOn = yours.some((a) => a.id === settings.agent);
  return (
    <ModelPicker
      value={oneValue}
      // The foot is about the model the session runs (one of your agents', or the one a usage limit moved it to), which holds the effort.
      runs={way === "demo" ? undefined : runs}
      also={compare.map((c) => c.slice(1))}
      only={notDemo}
      startTool={startTool}
      hint={compareHint}
      note={compareLine}
      side="foot"
      effort={effort}
      onPick={pickOne}
      onClose={close}
      onSource={(ref) => onSettings({ agent: `@${ref}`, model: undefined })}
      // A side chat is one model answering a quick question: no Fusion there; the Demo run is a scripted pair of its own.
      footEnd={solo || way === "demo" ? undefined : fusionSwitch}
      detEnd={once && way !== "demo" ? <OnceSwitch on={once.on} onFlip={once.flip} /> : undefined}
      details={solo ? undefined : pairBlock}
      inList={solo ? undefined : pairList}
      // While Fusion is on, the sidekick's row is grey and doesn't pick; a key's pick of it says why (sidekickAsLead).
      // While a pick is for one message, another tool's models are grey too, and a key's pick says why (once.ts).
      refuse={own && settings.sidekick ? (ref) => (ref === settings.sidekick ? "Sidekick" : undefined) : once?.on ? (ref) => (splitModel(ref).provider !== once.tool ? OTHER_TOOL : undefined) : undefined}
      places={[
        {
          id: AGENTS_TAB,
          label: "Your agents",
          icon: <I.group size={14} />,
          on: agentsOn,
          note: yours.length === 0 ? "None yet" : undefined,
          body: (
            <>
              {yours.map((a) => agentRow(a, settings.agent === a.id, () => pickAgent(a.id)))}
              {onNewAgent ? (
                <button type="button" className="lc-who-opt l-focus" data-rove onClick={() => (close(), onNewAgent())}>
                  <I.plus size={14} />
                  <span className="lc-who-opt-t">New agent</span>
                </button>
              ) : (
                yours.length === 0 && <p className="lc-who-note">None yet. Settings › Agents and modes makes one.</p>
              )}
            </>
          ),
        },
      ]}
      // A scripted Fusion run is a pair, so a side chat leaves it out.
      railExtras={
        showDemo && !solo
          ? [
              {
                id: "demo",
                label: "Demo run",
                mark: "demo",
                title: "A scripted Fusion run, no account",
                body: (
                  <button type="button" className="lc-who-row l-focus" data-rove data-on={way === "demo" || undefined} aria-pressed={way === "demo"} title="A scripted Fusion run, no account" onClick={() => (onSettings({ agent: "demo", sidekick: "demo:demo", model: undefined }), close())}>
                    <ModelMark kind="demo" size={14} />
                    <span className="lc-who-row-t">Demo run</span>
                    {way === "demo" && <I.check size={14} className="lc-who-tick" />}
                  </button>
                ),
              },
            ]
          : []
      }
    />
  );
}

/** "Watch on the canvas": while the running turn draws on a design file of this session's folder (face.ts says when). */
function WatchCanvas({ thread }: { thread: Thread }) {
  // Read as a word (the frame's name, "" for none, null when it isn't drawing), so a streamed reply redraws nothing here.
  const running = thread.status === "running";
  const frame = useEngine((s) => {
    const d = running ? drawingOf(s.items[thread.id] ?? []) : undefined;
    return d ? (d.frame ?? "") : null;
  });
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  if (frame === null) return null;
  return (
    <div className="lc-trow ld-watch" role="status">
      <StateMark state="working" />
      <span className="lc-trow-t">
        <b>{agentOf(thread.agent, agents, providers).name}</b> is drawing{frame ? ` ${frame}` : " on the canvas"}
      </span>
      <span className="lc-grow" />
      <button type="button" className="lc-trow-lk l-focus" onClick={() => setFace("design")}>
        Watch on the canvas
      </button>
    </div>
  );
}

/**
  Permissions as a short list, Claude Code's own, the same wherever a level is picked (the message
  box, a new agent, Settings), in board Menus' shape: a grey line on top, each level as its bare 14px
  icon (as every composer menu draws its icons), its name and one grey line of what it does, its
  number key and then a tick on the chosen one, and a grey foot line saying the number keys pick a
  level while the list is open. `apart` (Full access) is last, kept off the number keys, so its row
  shows none. `noteOf` changes a level's note where it reads otherwise (Auto on a model that isn't
  Anthropic's). `more` goes under the levels, over the foot (a session's grants, Composer's AccessMenu).
*/
/** `off`: a level that can't be picked here (Claude Code's Auto where its settings turn auto mode off); one you're already at stays, checked, its note saying why. */
export function PermissionRows({ levels, apart, value, noteOf = (l) => l.note, off = () => false, more, onPick }: { levels: AccessLevel[]; apart?: AccessLevel; value: Access; noteOf?: (l: AccessLevel) => string; off?: (l: AccessLevel) => boolean; more?: ReactNode; onPick: (a: Access) => void }) {
  const icon = (a: Access) => {
    const Icon = ACCESS_ICONS[a] ?? I.ahead;
    return (
      <span className="lc-perm-i" aria-hidden>
        <Icon size={14} />
      </span>
    );
  };
  // The tick has a column of its own on every row, empty where it isn't, so picking a level never reflows a row.
  const tick = (a: Access) => (
    <span className="lc-perm-tick" aria-hidden>
      {value === a && <I.check size={14} />}
    </span>
  );
  return (
    <>
    <div
      className="lc-perm"
      role="radiogroup"
      aria-label="Permissions"
      onKeyDown={(e) => {
        // The levels are radios, not a menu's rows, so the menu's own arrow keys pass them by: they move between them here.
        if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
          const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("[role='radio']:not(:disabled)")];
          if (!rows.length) return;
          const i = rows.indexOf(document.activeElement as HTMLElement);
          const to = e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
          rows[to]?.focus();
          e.preventDefault();
          return;
        }
        const l = levels[Number(e.key) - 1];
        if (!l || e.metaKey || e.ctrlKey || e.altKey || (off(l) && value !== l.id)) return;
        e.preventDefault();
        onPick(l.id);
      }}
    >
      <PanelHead>Permissions</PanelHead>
      {levels.map((l, i) => (
        <button key={l.id} type="button" role="radio" aria-checked={value === l.id} aria-keyshortcuts={String(i + 1)} className="lc-perm-r l-focus" data-on={value === l.id || undefined} data-off={off(l) || undefined} disabled={off(l) && value !== l.id} onClick={() => onPick(l.id)}>
          {icon(l.id)}
          <span className="lc-perm-t">
            <b>{l.label}</b>
            <small>{noteOf(l)}</small>
          </span>
          {/* Its number key, as the + menu shows its keys: the ones the foot line counts. */}
          {levels.length > 1 && <span className="lc-perm-k" aria-hidden>{i + 1}</span>}
          {tick(l.id)}
        </button>
      ))}
      {apart && (
        <button type="button" role="radio" aria-checked={value === apart.id} className="lc-perm-r lc-perm-full l-focus" data-on={value === apart.id || undefined} onClick={() => onPick(apart.id)}>
          {icon(apart.id)}
          <span className="lc-perm-t">
            <b>{apart.label}</b>
            <small>{noteOf(apart)}</small>
          </span>
          {tick(apart.id)}
        </button>
      )}
    </div>
      {more}
      {levels.length > 1 && <MenuFoot>{`1 to ${levels.length} picks a level while this is open`}</MenuFoot>}
    </>
  );
}

/**
  The message box's access menu: the levels, and in a session a row for what it no longer asks about (the grants given
  at its asks), which opens in the menu's place. It sits with the levels because each grant is an exception to the level,
  and the ask's own menu then only holds ways to say yes.
*/
function AccessMenu({ threadId, children }: { threadId?: string; children: (more: ReactNode) => ReactNode }) {
  const [rules, setRules] = useState(false);
  return (
    <>
      {threadId && rules ? (
        <Rules threadId={threadId} back="Back to the permissions" onBack={() => setRules(false)} />
      ) : (
        children(
          threadId && (
            <>
              <Sep />
              <Row title="What this session no longer asks about" icon={<I.list size={14} />} opens="rules" onPick={() => setRules(true)} />
            </>
          ),
        )
      )}
      <Turned page={rules ? "rules" : ""} />
    </>
  );
}
