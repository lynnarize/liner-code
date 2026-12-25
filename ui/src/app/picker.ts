/*
  The model picker's rules that hold without a page, so plain Node can test them (engine/test/picker.test.ts): its one size,
  what stands under its list and when a pick closes it, how a tool's models are grouped in its list, how one model several
  sources offer is one row, and what its switches say. No React and no alias imports here.
*/
import type { FastInfo } from "../../../contracts/src/index.ts";
import { lineupOf, nearestEffort } from "../../../contracts/src/index.ts";
import { LANG } from "./lang.ts";

/**
  The picker as one card, in px (board ModelCards): one width, wider than the menus (menu-place.ts PICK_W), and one height whatever it shows, so nothing in it ever moves under the
  pointer as a tool, a list or Fusion comes and goes: only its list scrolls. The rail of tools stands at its left. In a dialog or
  a menu's side the same parts fill the place instead.
*/
export const PICKER = { width: 320, height: 400, rail: 32 } as const;
/**
  The Settings place the rail's Add a tool opens (an `lc:open-settings` name, settings/places.ts MOVED): Agent tools, at its
  Add more group, where a model from an API key, another account or another agent is added.
*/
export const ADD_TOOL_PLACE = "add-tool";

/**
  How a model was picked: shift held (to compare), by a key (Enter, or Space on a row) rather than a click, whether it was
  the row already picked, and whether it was the second click of a double click (`twice`).
*/
export type PickHow = { shiftKey: boolean; key?: boolean; again?: boolean; twice?: boolean };
/**
  How a press on a row came, from its click's `detail`: 0 is a key (Enter or Space on the row), 2 or more a double click's
  second press, which comes before the first pick's round trip has changed what is picked.
*/
export const clickHow = (detail: number, shiftKey: boolean): PickHow => ({ shiftKey, key: detail === 0, twice: detail >= 2 });
/**
  Whether a pick closes the one card. A click picks and leaves it open, so what stands under the list (where it runs from, its
  level, its switches) can be reached for the model just picked; a click on the row already picked closes it, so does a double click whatever the
  first click's pick has done yet, and so does Enter. (Flat in a menu or a dialog the caller closes on every pick.)
*/
export const pickCloses = (how: PickHow) => how.key === true || how.again === true || how.twice === true;
/** Whether a pick is sent: a double click's second press only closes, the first having sent the pick already. */
export const pickSends = (how: PickHow) => how.twice !== true;
/**
  Whether a press on a row picks: a row refused (the sidekick's while Fusion is on) does nothing under the mouse, which
  sees it grey; a key on it goes on, so the place can say why it is refused.
*/
export const pressPicks = (refused: boolean, key: boolean) => !refused || key;
/**
  What a press on the rail (a tool or a place) does to a list a caller has open in the list's place: leaves it whole
  (`onClose`), so what was pressed is what shows. Its back arrow and Escape go one step back instead, and from one of
  Fusion's line choices that step is the lines, which would still stand where the tool's models should be.
*/
export const leaveCallerList = (list: { onBack: () => void; onClose?: () => void } | undefined) => void (list ? (list.onClose ?? list.onBack)() : undefined);
/**
  Whose level, sources and switches stand under the list: the model the place says runs (`runs`: a session run
  by one of your agents, or moved to another model by a usage limit, runs a model the list ticks nothing for), else the
  model the place has picked; with neither, nothing. It never follows a row pointed at, and it holds the effort, so a level
  pressed there only sets the effort. It is drawn only beside its own tool's models (Models.tsx), never under another's.
*/
export const footOf = (value: string | undefined, runs: string | undefined): string | null => runs ?? value ?? null;
/**
  What the picker's list shows, as one key: the rail's tool or extra, a view opened in place (a place, the sources, the
  older versions), whether Find's results stand in for it, the source chip's choice, a caller's list opened in place, and Fusion's
  own rows. When the key changes the list starts at its top and its hover plate is put away; typing on in Find, or a pick that
  changes no part of it, keeps where the list was.
*/
export const listShown = (o: { tool: string; view: string; finding: boolean; source: string | null; inList?: string; /** Fusion's own rows stand in the models' place. */ pair?: boolean }) => JSON.stringify([o.tool, o.view, o.finding, o.source, o.inList ?? null, Boolean(o.pair)]);
/**
  What Fusion's How it works row says at its end, in the few letters it has: the sidekick's class ("Mid"), or that the ways are this
  session's own ("Yours") once a line was changed; `tip` says the whole of it.
*/
export const howWord = (word: string, changed: number) => (changed > 0 ? "Yours" : word);
export const howTip = (tag: string, changed: number) => (changed > 0 ? `${tag}, ${changed} changed for this session` : tag);

/** A part of a tool's list: the models you starred (named Starred over them), or a maker's, each in the tool's order. */
export type Section<T> = { kind: "starred" | "maker"; label: string; items: T[] };

/**
  A tool's list as the picker shows it. The starred first, under Starred, and a line under them. Then one part a maker, in the
  order the tool first names each (`newest` comes so, contracts' lineupOf), with no name over it and no line between two: the marks
  on the rows say the maker. A tool of one maker (Claude Code, Codex) is one part. `older` are the
  older versions, behind their own row; one starred is with the starred, not there.
*/
export function sectionsOf<T>(groups: { maker: string; newest: T[]; older: T[] }[], o: { starred: (t: T) => boolean }): { sections: Section<T>[]; older: T[]; makers: number } {
  const all = groups.flatMap((g) => [...g.newest, ...g.older]);
  const starred = all.filter(o.starred);
  const makers = groups.filter((g) => g.newest.some((t) => !o.starred(t)) || g.older.some((t) => !o.starred(t))).length;
  const sections: Section<T>[] = starred.length ? [{ kind: "starred", label: "Starred", items: starred }] : [];
  for (const g of groups) {
    const items = g.newest.filter((t) => !o.starred(t));
    if (items.length) sections.push({ kind: "maker", label: g.maker, items });
  }
  return { sections, older: groups.flatMap((g) => g.older).filter((t) => !o.starred(t)), makers };
}

/**
  One model from several sources of one tool (OpenCode Zen and Go both offer GLM-5.3, as two ids with one name) is one row.
  `keyOf` says which are one model (the tool and the name); each row keeps every offer in the tool's order and the one that
  runs it: the one you chose for that model (`remembered`, a ref), else the one from the source you chose last for any
  model (`lastSource`, asked of the row's first offer since it is the tool's, by `sourceOf`), else the first the tool lists. Rows keep the order each model is first named in. Each
  offer stays its own id: its effort levels are never merged with another's (Kimi K3 takes low, high and max
  from Zen, only max from Go).
*/
export type Offered<T> = { key: string; pick: T; offers: T[] };
/**
  `current` is the model the place runs now (a session's): its row runs from the source it runs from, whatever is kept for
  the model, so a row ticked as the session's never moves it to another source when picked. Find and the list both merge
  through here, so they can't disagree.
*/
export function mergeOffers<T>(items: T[], o: { keyOf: (t: T) => string; refOf: (t: T) => string; sourceOf: (t: T) => string; remembered?: (key: string) => string | undefined; lastSource?: (t: T) => string | undefined; current?: string }): Offered<T>[] {
  const rows = new Map<string, T[]>();
  for (const t of items) {
    const k = o.keyOf(t);
    const had = rows.get(k);
    if (had) had.push(t);
    else rows.set(k, [t]);
  }
  return [...rows].map(([key, offers]) => {
    const kept = o.remembered?.(key);
    const last = o.lastSource?.(offers[0]);
    const pick = (o.current ? offers.find((t) => o.refOf(t) === o.current) : undefined) ?? offers.find((t) => o.refOf(t) === kept) ?? (last !== undefined ? offers.find((t) => o.sourceOf(t) === last) : undefined) ?? offers[0];
    return { key, pick, offers };
  });
}

/**
  A tool's list under its source switch (`source`, null for All): the rows, its parts, the older versions behind their own
  row and the count by its name all follow the switch, so narrowed to Go nothing of Zen's is offered or counted. A row is
  starred when any source's id of its model is, whatever the switch, so its star is pressed exactly when it is under Starred.
*/
export function toolList<T>(items: T[], o: { source: string | null; sourceOf: (t: T) => string; merge: (items: T[]) => Offered<T>[]; nameOf: (t: T) => string; makerOf: (t: T) => string; legacy: (t: T) => boolean; starred: (t: T) => boolean }) {
  const all = o.merge(items);
  const rows = o.source === null ? all : o.merge(items.filter((t) => o.sourceOf(t) === o.source));
  const starredKeys = new Set(all.filter((r) => r.offers.some(o.starred)).map((r) => r.key));
  const isStarred = (r: Offered<T>) => starredKeys.has(r.key);
  const groups = lineupOf(rows, (r) => o.nameOf(r.pick), (r) => o.makerOf(r.pick), (r) => o.legacy(r.pick));
  const { sections, older } = sectionsOf(groups, { starred: isStarred });
  return { all, rows, sections, older, count: rows.length, isStarred };
}

/** Starring a row stars every id of its model (Zen's and Go's together), and unstarring one starred anywhere unstars them all. */
export function toggleStars(favs: string[], refs: string[]): string[] {
  return refs.some((r) => favs.includes(r)) ? favs.filter((f) => !refs.includes(f)) : [...favs, ...refs.filter((r) => !favs.includes(r))];
}

/**
  Writes the sources kept (Settings.modelSources) from the latest value: the one last written while the engine's copy hasn't
  caught up yet, else the engine's. Two quick choices each patch what the other left, so neither is lost.
*/
export function sourceWriter(read: () => Record<string, string> | undefined, save: (next: Record<string, string>) => Promise<Record<string, string> | undefined>) {
  let pending: Record<string, string> | undefined;
  const same = (a?: Record<string, string>, b?: Record<string, string>) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});
  return (patch: Record<string, string | undefined>) => {
    const stored = read();
    if (pending && same(pending, stored)) pending = undefined;
    const next: Record<string, string> = { ...(pending ?? stored ?? {}) };
    for (const [k, v] of Object.entries(patch)) if (v === undefined) delete next[k];
    else next[k] = v;
    pending = next;
    return save(next).then(
      (saved) => {
        // The engine's answer is what it kept (it keeps only so many); it stands until the engine's copy shows it.
        if (pending === next) pending = same(saved, read()) ? undefined : (saved ?? next);
      },
      (e) => {
        if (pending === next) pending = undefined;
        throw e;
      },
    );
  };
}
/** Claude Code's two extras, which the app adds after a model's own levels: a level its tool marks so, or one of these ids. */
const EXTRA_IDS = new Set(["ultracode", "ultrathink"]);
export const isExtraEffort = (e: { id: string; extra?: boolean }) => e.extra === true || EXTRA_IDS.has(e.id);
/**
  Extras the picker never offers, though the engine still runs them: Ultrathink (the owner's ask, 2026-12-05), so Ultracode
  is the one switch by the track. A place that holds one, saved earlier, shows the tool's own default (effortShown).
*/
const EXTRAS_LEFT = new Set(["ultrathink"]);
/** A model's effort levels as the picker lists them: its own, lowest first as its tool gives them, then the extras it offers apart. */
export function effortParts<E extends { id: string; extra?: boolean }>(list: E[]): { levels: E[]; extras: E[] } {
  return { levels: list.filter((e) => !isExtraEffort(e)), extras: list.filter((e) => isExtraEffort(e) && !EXTRAS_LEFT.has(e.id)) };
}
/** Claude Code's Ultracode where the model's list offers it, drawn as an on/off switch with the track, never a stop of it. */
export const ultracodeOf = <E extends { id: string; extra?: boolean }>(list: E[]): E | undefined => effortParts(list).extras.find((e) => e.id === "ultracode");
/**
  The level a model runs at, as the engine resolves it (runtime.ts effortFor, contracts' nearestEffort): the one asked for
  when the model takes it, else the nearest it takes, else its tool's default when the tool names one. None (no tick)
  when the model takes no level, or the tool's own default runs and the tool doesn't say which it is.
*/
export function effortIn(list: { id: string }[], asked: string | undefined, fallback: string | undefined): string | undefined {
  if (!list.length) return undefined;
  const runs = asked ? nearestEffort(asked, list, fallback) : fallback;
  return runs && list.some((e) => e.id === runs) ? runs : undefined;
}
/**
  The level a fresh start asks of a model before anyone picks one (a new session, the Demo, a preset the model doesn't take):
  only ever one its tool listed for it. Its tool's default when the tool names one it lists, else "": the tool is given no
  level and runs at its own, and the picker ticks none. Never a word of the app's own, which a model may not take (GLM-5.3
  has no Medium).
*/
export function startLevel(list: { id: string }[], fallback: string | undefined): string {
  return fallback && list.some((e) => e.id === fallback) ? fallback : "";
}
/**
  The level kept for a model when a level was asked (a pair's lead at Settings' word, an agent's preset or its saved level):
  the one asked when the model lists it. When it doesn't, a choice that was the person's own (`mine`) runs as the nearest the
  model lists, as the engine would run it; a word the app put there (a preset) is dropped for startLevel, so nothing is saved
  that the person never chose and the model never listed.
*/
export function keptLevel(list: { id: string }[], asked: string | undefined, fallback: string | undefined, mine: boolean): string {
  if (asked && list.some((e) => e.id === asked)) return asked;
  return (mine ? effortIn(list, asked, fallback) : undefined) ?? startLevel(list, fallback);
}
/** The levels most tools have, by the names shown: a tool may send one of them in small letters ("medium"), which only as this is known in another language. */
const LEVELS: Record<string, string> = { None: "None", Minimal: "Minimal", Low: "Low", Medium: "Medium", High: "High", "Extra high": "Extra high", Max: "Max" };
/** What a level does, in plain words, for a tool that names its levels and says no more of them (Claude Code, Codex). A level not here says nothing. */
export const LEVEL_SAID: Record<string, string> = { low: "Fastest, for small things", medium: "Quick and steady", high: "Slower, checks its work", xhigh: "Thinks longer on the hard parts", max: "Thinks the longest" };
/** A level's name as shown: the tool's own word, its first letter made a capital where the tool sent it lower case ("minimal" reads "Minimal"). */
export const levelName = (label: string) => {
  const name = label.charAt(0).toUpperCase() + label.slice(1);
  return LEVELS[name] ?? name;
};
/** A level by its id alone, in a sentence or after a dot ("medium"), where no list of a model's levels is at hand. */
export const levelWord = (id: string) => (LANG === "en" ? id : (id === "xhigh" ? LEVELS["Extra high"] : levelName(id)).toLowerCase());

/** A tool of more models than this fills the list by itself, so its older versions stand at the list's end. */
const LONG_LIST = 8;
/**
  Where a tool's Older versions row stands: at the card's foot where the list is short (Claude Code, Codex), and as the last row
  inside the list where the tool has sources or more than about eight models, so a long list keeps the room the row would take.
*/
export const olderInList = (stepped: boolean, shown: number) => stepped || shown > LONG_LIST;

/**
  The sidekick Fusion's switch gives a session: its tool's own pair's (`cast`), unless that is the model that leads, else the first of the
  quicker ones that isn't. `lead` is the model the session itself runs, never one picked for a single message, or a session on
  that very sidekick would get its own model to help it.
*/
export const sideFor = (lead: string, cast: string | undefined, quicker: string[]): string | undefined => (cast && cast !== lead ? cast : quicker.find((r) => r !== lead));

/** What the sources' chip says: the source the list is narrowed to, else All and how many models that is ("All 33"). */
export const sourceChip = (source: string | null, count: number) => (source === null ? `All ${count}` : source);

/**
  A pair's lead never runs with Ultracode: two models at work already are what it would add, so with Fusion on its switch is off and
  grey, and says so. The engine holds the same (contracts' pairLevel), so nothing of it is sent, and it is back once the pair ends (throughPair).
*/
export const ultraOff = "Off with Fusion";
/**
  What stands under Fast, in the few words the card has, true for the tool and the sign-in it is on (contracts' FastInfo): the plan
  goes faster, it is billed on top, or, where the tool says it uses no more, the tool's own words ("1.5x speed").
*/
export const fastLine = (f: Pick<FastInfo, "cost" | "description">) => (f.cost === "plan" ? "Uses plan faster" : f.cost === "extra" ? "Billed extra" : f.description || "Answers sooner");
/** The same in full, for its tooltip. Past a plan's own allowance Codex goes on with the credits you bought, if any, as with any message. */
export const fastTip = (f: Pick<FastInfo, "cost" | "description">, tool: string) =>
  f.cost === "extra" ? `${tool} answers faster, and each answer costs more` : f.cost === "plan" ? `${tool}: ${f.description || "faster"}. It reaches your plan's limit sooner, and any credits you bought after that` : `${tool}: ${f.description || "faster"}`;
/**
  What is said in the list's place before Fast is turned on the first time where it is billed extra, one line each, in the order that
  matters. Claude Code's are Anthropic's own terms: never in a plan, paid from the first message, the conversation read again once, and
  the agents it sends off on the same model run in it too (seen on 2.1.358). Another tool's say only what is known of it.
*/
export const fastSaid = (claude: boolean) =>
  claude
    ? ["Answers come faster, and each one costs more.", "On a Claude plan it is paid from your usage credits from the first message, even with plan usage left. With an API key, each token costs more.", "Turned on in a session under way, the conversation so far is billed once more. Agents it sends off on this model run in Fast too."]
    : ["Answers come faster, and each one costs more.", "With an API key, each token is billed at the tool's Fast price."];

/** Where a level sits on the Effort slider: its stop among the model's own levels (effortParts' `levels`), -1 for none. */
export const stopOf = (levels: { id: string }[], id: string | undefined) => (id ? levels.findIndex((e) => e.id === id) : -1);
/**
  What the Effort slider shows for the effort a place holds (`value`: the word it stores, a level, one of Claude Code's
  extras, or "" for the tool's own, never one already resolved to the tool's default): the stop it runs at (`at`, -1 for an
  empty track), that level, the extra switched on, and whether that very level was asked for plainly (`chosen`), which a
  press on its stop takes back. `held` false is a model's card that doesn't hold the effort (another model than the
  session's, another tool's pair): the level carried over shows, but nothing there was chosen for that model, so a press
  picks it. A level the model lacks shows as the nearest it takes, which isn't chosen either. Drawn from what the engine
  sends: Ultracode runs at extra high (claude.ts sdkEffort sends "xhigh" with ultracode on), and Ultrathink sends no level
  at all, only its word in each message, so the tool's own default runs under it whatever was picked before. Ultrathink is
  no extra the picker offers, so it is never `extra` here and its switch is never shown on.
*/
export type EffortShown = { at: number; level: string | undefined; extra: string | undefined; chosen: boolean };
export function effortShown(list: { id: string; extra?: boolean }[], value: string | undefined, fallback: string | undefined, held = true): EffortShown {
  const { levels, extras } = effortParts(list);
  const extra = value && extras.some((e) => e.id === value) ? value : undefined;
  const asked = extra === "ultracode" ? "xhigh" : extra || (value && EXTRA_IDS.has(value)) ? undefined : value;
  const level = effortIn(levels, asked, fallback);
  return { at: stopOf(levels, level), level, extra, chosen: held && !extra && Boolean(value) && level === value };
}
/**
  A model's Effort track (board 3 topic 4): exactly its own levels in its tool's order, Low to Max as its tool lists them.
  Claude Code's Ultracode is a switch beside it (ultracodeOf), never a stop; a model with no levels has no track.
*/
export function effortTrack<E extends { id: string; extra?: boolean }>(list: E[]): E[] {
  return effortParts(list).levels;
}
/**
  What a press on stop `i` asks for: its level; the level asked for plainly pressed again, the tool's own default (""), so
  there is a way back to it without a button of its own. With an extra on, any stop is a level picked, turning the extra off.
*/
export function pressStop(levels: { id: string }[], shown: EffortShown, i: number): string | undefined {
  if (i < 0 || i >= levels.length) return undefined;
  return shown.chosen && i === shown.at ? "" : levels[i].id;
}
/**
  The effort Ultracode's switch leaves, the engine holding one effort a session: switched on, the extra (so no level is
  picked); switched off, the level picked before it while the picker was open, else the tool's own default.
*/
export const switchExtra = (id: string, on: boolean, before: string | undefined) => (on ? id : (before ?? ""));
/**
  What letting go of a press on the track asks for: let go in the stop it began in, a press (pressStop); dragged, the stop
  let go in, unless that is the level already chosen there. A level only shown (the tool's default, or one carried over from
  another model) is picked, so a drag onto it on another model's card picks that model at it.
*/
export function releaseStop(levels: { id: string }[], shown: EffortShown, from: number, to: number, moved: boolean): string | undefined {
  if (to < 0 || to >= levels.length) return undefined;
  if (!moved && to === from) return pressStop(levels, shown, to);
  return to !== shown.at || shown.extra || !shown.chosen ? levels[to].id : undefined;
}
/**
  Where the Effort knob stands. Under a press or a drag, the stop under the pointer. Once let go with a pick sent
  (`sent`: the stop it goes to, and the one the place held when it was sent), that stop, until the place holds
  something else: the pick is saved a moment later, and drawing the old level in between slid the knob back and then
  forward again, a bounce. Else the level the place runs at.
*/
export function knobAt(drag: number | null, sent: { to: number; from: number } | null, at: number): number {
  if (drag !== null) return drag;
  return sent && at === sent.from ? sent.to : at;
}
/**
  What ⌃⇧, (down) and ⌃⇧. (up) ask for: the model's level beside the one it runs at, on its own track, as Left and Right on the
  slider (stopKey) would pick it. At either end, nothing: it doesn't go round to the other end. From the tool's own default with
  no level known, up starts at the lowest and down does nothing; a model with no levels has none to step to.
*/
export function stepEffort(list: { id: string; extra?: boolean }[], value: string | undefined, fallback: string | undefined, up: boolean): string | undefined {
  const levels = effortTrack(list);
  const { at } = effortShown(list, value, fallback);
  const to = stopKey(up ? "ArrowRight" : "ArrowLeft", at, levels.length);
  return typeof to === "number" && to !== at ? levels[to].id : undefined;
}
/** The stop a pick lands on, as the place will show it (effortShown): a level's own stop, and for the tool's own default ("") the default's stop, or none. */
export const pickedStop = (levels: { id: string }[], id: string, fallback: string | undefined) => effortShown(levels, id, fallback).at;
/**
  The slider's aria-valuenow, which a role="slider" must always have: the stop it runs at, and on an empty track (the tool's
  own default) the lowest stop, the one Right would go to, with aria-valuetext saying "Its own default" so it is read as none.
*/
export const sliderNow = (at: number) => Math.max(0, at);
/** What a place that saves its effort in Settings stores for a pick: a level, and for the tool's own default no word (null), which Settings takes as unset where "" is refused. */
export const settingLevel = (id: string): string | null => id || null;
/** The stop a pointer `x` px along a track `width` px wide is nearest: the stops stand at equal steps from the track's start (the lowest) to its end (the highest), the ends taking what lies past them. */
export function stopAt(x: number, width: number, stops: number): number {
  if (stops < 1 || width <= 0) return -1;
  if (stops === 1) return 0;
  return Math.min(stops - 1, Math.max(0, Math.round((x / width) * (stops - 1))));
}
/**
  Where the slider's knob stands, as a share of its travel: the start for a model's lowest level and the end for its highest,
  so the lowest of two (OpenCode's "none") is an empty track and never half of one. One level alone stands at the end; none, 0.
*/
export const fillOf = (at: number, stops: number) => (at < 0 || stops < 1 ? 0 : stops === 1 ? 1 : at / (stops - 1));
/**
  A key on the slider: Left one level lower, Right one higher (from an empty track Right starts at the lowest), Home and
  End the ends, Delete or Backspace the tool's own default ("own"). Left at the lowest level, or with none held, is not
  the slider's: it goes on to the picker, which takes it back to the row its foot was entered from. Up and Down are not
  its either: they walk the foot's parts.
*/
export function stopKey(key: string, at: number, stops: number): number | "own" | undefined {
  if (stops < 1) return undefined;
  if (key === "Delete" || key === "Backspace") return "own";
  if (key === "Home") return 0;
  if (key === "End") return stops - 1;
  if (key === "ArrowLeft") return at > 0 ? at - 1 : undefined;
  if (key === "ArrowRight") return Math.min(stops - 1, at + 1);
  return undefined;
}

/**
  Why a model shows no levels, in the words of what its tool said: that it takes none (OpenCode lists no variants for it), or
  nothing yet (a Hermes model no session has run on, before its listing showed Hermes's levels are the same for every model).
  One line said both once, and a model that takes Hermes's levels read as taking none. Unknown (`said` unset): the plain line.
*/
export function noLevels(tool: string | undefined, said: boolean | undefined): string {
  if (said === undefined) return "This model has no effort levels.";
  const who = tool ?? "Its tool";
  return said ? `${who} lists no effort levels for this model.` : `${who} hasn't said which effort levels this model takes, so it thinks at its own default.`;
}
