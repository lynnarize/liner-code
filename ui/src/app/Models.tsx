/*
  Picking a model: one picker, the same wherever a model is picked (the composer's who panel, the Reviewer's menu,
  Settings, a new agent, a scan, an app). One card, its sizes in picker.ts: a rail of your tools, and beside it the list:
  Find with its sources' chip at its end, the rows a caller pins (Automatic) under it, the
  tool's models scrolling under them (the starred first, then one maker's after another, a hairline between), then a
  foot about the model picked (where it runs, its star, its effort levels exactly as its tool reports them), and last the
  row that opens the older versions in the list's place. Under the rail's tools, the places that open a list there too
  (your agents). In a menu or a dialog the same parts are drawn flat, with no foot. The models are the ones each tool on
  this Mac said it runs, not a list kept in the app; one model a tool offers from several sources is one row.
*/
import { createContext, Fragment, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as KeyEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import type { EffortInfo, ProviderInfo, Settings as EngineSettings } from "@contracts";
import { castOf, ENDPOINT_TOOL, familyOf, splitModel, VOUCHER } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { getState, rpc, useEngine } from "./engine";
import { I, ModelMark, type MarkKind } from "./icons";
import { allModels, effortsFor, everyModel, isGoModel, makerName, markOf, modelLabel, pairReady, shortName, sourceMarkOf, toolMarkOf, type ModelChoice } from "./model";
import { OTHER_TOOL } from "./once";
import { ADD_TOOL_PLACE, clickHow, effortIn, knobAt, pickedStop, leaveCallerList, listShown, effortShown, effortTrack, fillOf, footOf, LEVEL_SAID, levelName, levelNames, mergeOffers, noLevels, PICKER, pickCloses, sourcesAsChip, pickerOut, pickSends, pressPicks, releaseStop, sliderNow, sourceWriter, stopAt, stopKey, switchExtra, toggleStars, toolList, ultracodeOf, type EffortShown, type Offered, type PickHow } from "./picker";
import { WHOLE_MIN } from "./menu-place";
import { BackRow, ModelTag, Pop } from "./ui";
import { freshen } from "./arrive";
import { ColourMark } from "./colour-logos";
import "./models.css";

/**
  The bots' screens show the makers' marks in their own colours, as the sidebar does (colour-logos.tsx): a picker opened from
  them is drawn inside this, and every other picker keeps the one-colour marks.
*/
export const ColourMarks = createContext(false);
const Mark = ({ kind, size }: { kind: MarkKind; size: number }) => (useContext(ColourMarks) ? <ColourMark kind={kind} size={size} /> : <ModelMark kind={kind} size={size} />);

/** A tool with two sources or more shows them as a switch (OpenCode's Zen and Go); one with a source and models of no source does past this many. */
const SOURCES_FROM = 14;
/** A source's name from a model id's prefix ("opencode-go/kimi-k3" → "OpenCode Go"), when the tool didn't name it. */
const SOURCE_NAMES: Record<string, string> = { opencode: "OpenCode Zen", "opencode-go": "OpenCode Go", openrouter: "OpenRouter", deepseek: "DeepSeek", moonshotai: "Moonshot", zai: "Z.ai", "z-ai": "Z.ai", google: "Google", anthropic: "Anthropic", openai: "OpenAI", xai: "xAI", groq: "Groq", ollama: "Ollama", lmstudio: "LM Studio" };
/** Where a model comes from inside its tool: the source the tool reported (Nous Portal, OpenCode Go), else its id's prefix. */
function sourceOf(m: ModelChoice) {
  // OpenCode names its own catalogue after itself ("OpenCode/Big Pickle"): that's OpenCode Zen, beside OpenCode Go.
  // OpenCode now sends its providers' raw ids ("opencode", "opencode-go"): read through the same names as an id's prefix.
  if (m.group) return m.group === "OpenCode" ? "OpenCode Zen" : (SOURCE_NAMES[m.group] ?? m.group);
  const id = m.ref.slice(m.ref.indexOf(":") + 1);
  const at = id.indexOf("/");
  if (at < 1) return "";
  const key = id.slice(0, at).toLowerCase();
  return SOURCE_NAMES[key] ?? key.replace(/(^|[-_])(\w)/g, (_, sep: string, c: string) => `${sep ? " " : ""}${c.toUpperCase()}`);
}
/**
  A tool's sources, the biggest first (models no source claims last, as Other), and whether its
  list shows them as a switch: two sources or more, or a source and models of none past SOURCES_FROM.
*/
function sourcesIn(all: ModelChoice[]) {
  const count = (name: string) => all.filter((m) => !m.legacy && sourceOf(m) === name).length;
  const sources = [...new Set(all.filter((m) => !m.legacy).map(sourceOf))].sort((x, y) => Number(!x) - Number(!y) || count(y) - count(x));
  return { sources, stepped: sources.length > 1 && (sources.filter(Boolean).length > 1 || all.length > SOURCES_FROM) };
}
/** A source by its short name beside its tool's: "OpenCode Go" in OpenCode is "Go". */
const shortSource = (name: string, tool: string) => (name.startsWith(`${tool} `) ? name.slice(tool.length + 1) : name) || "Other";
/**
  The tool a model is listed under: its own, except OpenCode Go's models, which sit under OpenCode
  whichever tool reports them (Hermes runs them from a Go plan too). They still run in the tool that
  reported them, and their source says so ("through Hermes"). When OpenCode has Go itself, Hermes's
  never get here (allModels leaves them out).
*/
function tabberOf(tools: ProviderInfo[]) {
  const goTab = tools.find((p) => familyOf(p.id) === "opencode")?.id;
  return (m: ModelChoice) => (goTab && isGoModel({ group: m.group, id: m.ref.slice(m.ref.indexOf(":") + 1) }) ? goTab : m.providerId);
}
/** The tool whose list holds a model: its own, or OpenCode's for one of Go's that Hermes runs; undefined when no list has it. */
export function tabOfRef(ref: string, providers: ProviderInfo[]) {
  const tools = providers.filter((p) => p.available && p.adapter && p.models.length && p.id !== "demo");
  const m = allModels(tools, providers).find((x) => x.ref === ref);
  return m ? tabberOf(tools)(m) : undefined;
}
/** Every id of one model as the picker's lists hold it (the sources one tool offers it from), so a star outside them acts on all of them, as the foot's does. */
export function offerRefs(ref: string, providers: ProviderInfo[]) {
  const tools = providers.filter((p) => p.available && p.adapter && p.models.length);
  const models = allModels(tools, providers);
  const tabOf = tabberOf(tools);
  const m = models.find((x) => x.ref === ref);
  if (!m) return [ref];
  const name = modelLabel(ref, providers);
  return models.filter((x) => tabOf(x) === tabOf(m) && modelLabel(x.ref, providers) === name).map((x) => x.ref);
}
/** The promo's tool, from a redeemed voucher: its one model's maker on the rail, not the tool that runs it. */
const PROMO_TOOL = `${ENDPOINT_TOOL[VOUCHER.protocol]}.${VOUCHER.id}`;
/** A tool's mark on the rail: an API endpoint's service's logo (as markOf has it), the promo's model's, else the tool's own. */
const railMarkOf = (id: string): MarkKind => (id === PROMO_TOOL ? "deepseek" : /\.api-/.test(id) ? sourceMarkOf(id.slice(id.indexOf(".api-") + 5)) : toolMarkOf(id));

/**
  Fusion's mark, the two strokes of board Menus: the first in the ink it stands in, the second in the action colour. Wherever
  the pairing is labelled in the message box and the picker (the who chip, the Fusion switch), it is this mark.
*/
export function FusionMark({ size = 14 }: { size?: number }) {
  return (
    <svg className="lc-fz" width={size} height={size} viewBox="0 0 16 16" fill="none" strokeWidth={2} strokeLinecap="round" aria-hidden>
      <path d="M3.45 13.05 7.05 2.95" stroke="currentColor" />
      <path d="M8.95 13.05 12.55 2.95" stroke="var(--lc-act)" />
    </svg>
  );
}

/**
  The models you starred (Settings' favoriteModels), first in every tool's list, and the toggle that stars one: every id of
  a model one tool offers from several sources together (picker.ts toggleStars), so a row is never half starred.
*/
export function useStars() {
  const favs = useEngine((s) => s.settings.favoriteModels) ?? [];
  const star = (refs: string | string[]) => {
    const next = toggleStars(getState().settings.favoriteModels ?? [], typeof refs === "string" ? [refs] : refs);
    void rpc("settings.save", { favoriteModels: next }).catch((e) => toast.error(String(e?.message ?? e)));
  };
  return { favs, star };
}
/**
  The sources you chose, kept beside the stars (Settings.modelSources): for a model one tool offers from several (Zen or
  Go), by the tool and the model's name; the source you chose last in a tool (`last:` and the tool), which runs the models
  you chose for none; and where a tool's source switch was left (`switch:` and the tool). Each choice is written from the
  latest value, not the one this render saw, so two quick ones both stay (picker.ts sourceWriter).
*/
const writeSources = sourceWriter(
  () => getState().settings.modelSources,
  (next) => rpc("settings.save", { modelSources: next }).then((s) => s.modelSources),
);
export function useSources() {
  const kept = useEngine((s) => s.settings.modelSources) ?? {};
  const keep = (patch: Record<string, string | undefined>) => void writeSources(patch).catch((e) => toast.error(String(e?.message ?? e)));
  return { kept, keep };
}
/** One model in one tool: the tool's list it is in and its name. */
const offerKey = (tab: string, label: string) => `${tab}/${label}`;

/**
  A tool's models as rows, one a model however many sources offer it, each with the offer that runs it (picker.ts
  mergeOffers): the one you chose for it, else the one from the source you chose last in that tool, else the tool's first.
*/
function useOffered(current?: string) {
  const providers = useEngine((s) => s.providers);
  const { kept } = useSources();
  return (models: ModelChoice[], tabOf: (m: ModelChoice) => string) => mergeOffers(models, { keyOf: (m) => offerKey(tabOf(m), modelLabel(m.ref, providers)), refOf: (m) => m.ref, sourceOf, remembered: (k) => kept[k], lastSource: (m) => kept[`last:${tabOf(m)}`], current });
}
/**
  The arrow keys walk a column's rows (Home and End to its ends), as Tab does; from the search
  field only down leaves it. A list that takes the arrows itself (the search's results) has used them first.
  `within` walks a wider place than the column the key was pressed in; `skip`, a part of it the walk leaves to its own
  keys (the picker's foot, which Right goes into).
*/
export function rove(e: KeyEvent<HTMLElement>, within?: HTMLElement | null, skip?: HTMLElement | null) {
  if (e.defaultPrevented || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
  if (e.target instanceof HTMLInputElement && e.key !== "ArrowDown") return;
  const rows = [...(within ?? e.currentTarget).querySelectorAll<HTMLElement>("[data-rove]:not(:disabled)")].filter((r) => !skip?.contains(r));
  if (!rows.length) return;
  const i = rows.indexOf(document.activeElement as HTMLElement);
  const to = e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : i < 0 ? 0 : (i + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
  rows[to]?.focus();
  e.preventDefault();
}

/** The way back from a list opened in the list's place (older versions, the sources; your agents has the rail): the app's one back row (ui.tsx BackRow), one of the rows the arrows walk. */
export { BackRow };

/** The search over every tool and source. `autoFocus` marks it as where the keyboard starts when its panel opens (Pop). `icon`: the search mark's size, none at 0 (a field after a back arrow). */
export function FindField({ value, onChange, field, label = "Find a model", autoFocus, icon = 16 }: { value: string; onChange: (q: string) => void; field: RefObject<HTMLInputElement | null>; label?: string; autoFocus?: boolean; icon?: number }) {
  return (
    <label className="lc-mp-find lc-who-find">
      {icon > 0 && <I.search size={icon} />}
      <input ref={field} value={value} data-autofocus={autoFocus || undefined} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.key === "Escape" && value && (e.preventDefault(), onChange(""))} placeholder={label} aria-label={label} spellCheck={false} />
    </label>
  );
}

/**
  What a search finds, from every tool: one row a model, a model one tool offers from several sources once (the offer
  that runs it), the tool it runs in at its end in grey; which source runs it the picker's foot says once it is picked.
  The arrows and Enter come from the search field (`keysFrom`), whose focus stays put while the lit row is said through
  aria-activedescendant. `refuse` greys a row the place won't pick, as the list's (the sidekick's while Fusion is on);
  `hide` leaves out a model the place never offers, as the list does (a security model in Who checks).
*/
export function ModelSearch({ query, keysFrom, value, also = [], only, height = 330, hint, refuse, hide, onPick }: { query: string; keysFrom: RefObject<HTMLElement | null>; value?: string; also?: string[]; only?: (p: ProviderInfo) => boolean; height?: number; hint?: string; refuse?: (ref: string) => string | undefined; hide?: (ref: string, label: string) => boolean; onPick: (ref: string, how: PickHow) => void }) {
  const providers = useEngine((s) => s.providers);
  const { favs, star } = useStars();
  const showDemo = useEngine((s) => s.settings.showDemo === true);
  // The same merge as the list's, the place's own model running from its own source, so a row ticked here never moves it.
  const offered = useOffered(value);
  const tools = useMemo(() => providers.filter((p) => p.available && p.adapter && p.models.length && (showDemo || p.id !== "demo") && (!only || only(p))), [providers, only, showDemo]);
  // Judged against every tool, so a search of some tools still leaves out Hermes's Go models when OpenCode has Go.
  const models = useMemo(() => allModels(tools, providers).filter((m) => !hide?.(m.ref, m.label)), [tools, providers, hide]);
  const tabOf = tabberOf(tools);
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => offered(models.filter((m) => `${m.label} ${m.ref} ${m.group ?? ""} ${m.provider} ${m.description}`.toLowerCase().includes(q)), tabOf).slice(0, 80), [models, q, offered]);
  const isOn = (r: Offered<ModelChoice>) => Boolean(value && r.offers.some((m) => m.ref === value));
  const [hl, setHl] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const ids = useId();
  useEffect(() => setHl(Math.max(0, rows.findIndex(isOn))), [q]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>("[data-hl]")?.scrollIntoView({ block: "nearest" });
  }, [hl, rows[hl]?.pick.ref]);
  const keys = (e: KeyboardEvent) => {
    // The press stops here all the same, so ⌘1 to ⌘9 don't open a session from the sidebar while a model is being picked (App).
    if ((e.metaKey || e.ctrlKey) && /^[1-9]$/.test(e.key)) return void e.preventDefault();
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setHl((h) => Math.max(0, Math.min(rows.length - 1, h + (e.key === "ArrowDown" ? 1 : -1))));
    } else if (e.key === "Enter" && rows[hl]) {
      e.preventDefault();
      onPick(rows[hl].pick.ref, { shiftKey: e.shiftKey, key: true, again: isOn(rows[hl]) });
    }
  };
  const live = useRef(keys);
  live.current = keys;
  useEffect(() => {
    const el = keysFrom.current;
    if (!el) return;
    const on = (e: KeyboardEvent) => live.current(e);
    el.addEventListener("keydown", on);
    return () => el.removeEventListener("keydown", on);
  }, [keysFrom]);
  const lit = rows[hl] ? `${ids}-${hl}` : undefined;
  useEffect(() => {
    const el = keysFrom.current;
    if (!el) return;
    el.setAttribute("aria-controls", `${ids}-list`);
    if (lit) el.setAttribute("aria-activedescendant", lit);
    else el.removeAttribute("aria-activedescendant");
    return () => (el.removeAttribute("aria-activedescendant"), el.removeAttribute("aria-controls"));
  }, [keysFrom, lit]);
  return (
    <div className="lc-mp" style={{ "--lc-mp-max": `${height}px` } as CSSProperties}>
      <div ref={list} id={`${ids}-list`} className="lc-mp-list" role="listbox" aria-label="Models">
        {rows.length === 0 && <p className="lc-quiet lc-mp-none">No model matches that.</p>}
        {rows.map((r, k) => {
          const m = r.pick;
          const on = isOn(r);
          const fav = r.offers.some((x) => favs.includes(x.ref));
          const refused = refuse ? r.offers.map((x) => refuse(x.ref)).find(Boolean) : undefined;
          return (
            <div key={r.key} className="lc-mp-row" data-off={refused ? true : undefined} data-on={on || undefined} data-also={r.offers.some((x) => also.includes(x.ref)) || undefined} data-hl={k === hl || undefined} onMouseEnter={() => setHl(k)}>
              <button type="button" role="option" id={`${ids}-${k}`} aria-selected={on} aria-disabled={refused ? true : undefined} className="lc-mp-pick l-focus" onClick={(e) => pressPicks(Boolean(refused), e.detail === 0) && onPick(m.ref, { ...clickHow(e.detail, e.shiftKey), again: on })} title={refused ? refusedSaid(modelLabel(m.ref, providers), refused) : [m.description, hint].filter(Boolean).join(". ") || undefined}>
                <span className="lc-mp-t">
                  <b>
                    <ModelTag kind={markOf(m.ref)} label={modelLabel(m.ref, providers)} size={12} />
                    {m.isDefault && <span className="lc-mp-def">Default</span>}
                  </b>
                </span>
                <span className="lc-mp-from">{refused ?? r.pick.provider}</span>
              </button>
              <button type="button" className="lc-mp-star l-focus" data-on={fav || undefined} aria-label={fav ? `Unstar ${m.label}` : `Star ${m.label}`} aria-pressed={fav} onClick={() => star(r.offers.map((x) => x.ref))}>
                {fav ? <I.starOn size={14} /> : <I.star size={14} />}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Why a grey row isn't picked: it has a part in the pair already ("Opus 5.5 is the lead"), or it runs in another tool while the pick is for one message (once.ts). */
const refusedSaid = (label: string, word: string) => (word === OTHER_TOOL ? `${label} runs in another tool, and this pick is only for the next message` : `${label} is the ${word.toLowerCase()}`);

/**
  One model as a row, a menu row's 28 high: its maker's mark and the name (how hard it works is said once, in the foot,
  board 3 topic 4), then the tick on the one picked (a model added to compare gets a quiet one), else a starred model's place among your stars. No price and no
  sources: the foot says where the model picked runs. An older version reads in the third ink. With `star`, a star follows
  at its very end (a picker with no foot to star from), shown while the row is pointed at or focused, and always once
  starred. `title` says what a shift-click does, where it does something. `refused` is a row the place won't pick (the
  sidekick's while Fusion is on): grey, its word at its end, a click doing nothing (picker.ts pressPicks). `end` is a word
  the place says of the row, in grey before the tick (Who checks marks its Default so).
*/
export function ModelRow({ model: id, label, on, also, old, favNo, star, title, refused, end, onPick }: { model: string; label: string; on?: boolean; also?: boolean; old?: boolean; favNo?: number; star?: { on: boolean; toggle: () => void }; title?: string; refused?: string; end?: string; onPick: (ref: string, how: PickHow) => void }) {
  const pick = (
    <button
      type="button"
      className="lc-who-row lc-pk-row l-focus"
      data-rove
      data-on={on || undefined}
      data-also={also || undefined}
      data-old={old || undefined}
      data-off={refused ? true : undefined}
      aria-pressed={on}
      aria-disabled={refused ? true : undefined}
      title={refused ? refusedSaid(label, refused) : title}
      // Enter or Space on the row comes as a click of detail 0, a key's pick; a double click's second press as detail 2 (picker.ts clickHow).
      onClick={(e) => pressPicks(Boolean(refused), e.detail === 0) && onPick(id, clickHow(e.detail, e.shiftKey))}
    >
      <Mark kind={markOf(id)} size={14} />
      <span className="lc-who-row-t">{label}</span>
      {/* A row the place won't pick says why, in grey at its end. */}
      {refused && <span className="lc-pk-eff lc-pk-end">{refused}</span>}
      {!refused && end && <span className="lc-pk-endw">{end}</span>}
      {/* At the end a tick on the one picked, else a starred model's place among your stars. */}
      {!refused && (
        <span className="lc-pk-tick" aria-hidden data-fav={(!on && !also && favNo) || undefined}>
          {on || also ? <I.check size={14} /> : favNo ? favNo : null}
        </span>
      )}
    </button>
  );
  if (!star) return pick;
  return (
    <div className="lc-who-mrow">
      {pick}
      <button type="button" className="lc-mp-star l-focus" data-on={star.on || undefined} aria-label={star.on ? `Unstar ${label}` : `Star ${label}`} aria-pressed={star.on} onClick={star.toggle}>
        {star.on ? <I.starOn size={14} /> : <I.star size={14} />}
      </button>
    </div>
  );
}

/**
  The plate under the row the mouse is on, in a list that scrolls: one plate that slides from row to row instead of each
  row lighting and going out on its own, so running down the models reads as one motion. Over a maker's name or a rule
  it fades where it is, and slides on from there to the next row; it comes in place, without sliding, when the mouse
  enters the list. `reset` (the list shown) changing puts it away. Moved by hand, outside React, so a move draws nothing
  else. A keyboard walk has the focus ring instead.
*/
function HoverPlate({ within, reset }: { within: RefObject<HTMLElement | null>; reset: string }) {
  const plate = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);
  useEffect(() => {
    const box = within.current;
    const el = plate.current;
    if (!box || !el) return;
    const out = () => el.removeAttribute("data-on");
    const forget = () => ((placed.current = false), out());
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const row = e.target instanceof Element ? e.target.closest<HTMLElement>(".lc-who-row") : null;
      // A row that won't pick (disabled, or refused as the sidekick's is) gets no plate, as it lights nothing.
      if (!row || !box.contains(row) || row.matches(":disabled, [data-off]")) return out();
      const b = box.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      const fresh = !placed.current;
      if (fresh) el.style.transition = "none";
      el.style.transform = `translate(${r.left - b.left + box.scrollLeft}px, ${r.top - b.top + box.scrollTop}px)`;
      el.style.width = `${r.width}px`;
      el.style.height = `${r.height}px`;
      if (fresh) (el.getBoundingClientRect(), (el.style.transition = ""));
      placed.current = true;
      el.setAttribute("data-on", "");
    };
    box.addEventListener("pointerover", over);
    box.addEventListener("pointerleave", forget);
    return () => (box.removeEventListener("pointerover", over), box.removeEventListener("pointerleave", forget));
  }, [within]);
  // Put away when the list shows something else, and its box with it: left at an old row's place (row 40 of a long list),
  // the plate is an absolute box in the scroller and held its scroll height up, so a shorter list showed blank until
  // scrolled up. Before paint, so the list never draws at the old height.
  // The list itself starts again at its top (picker.ts listShown says when what it shows has changed).
  useLayoutEffect(() => {
    const el = plate.current;
    placed.current = false;
    if (within.current) within.current.scrollTop = 0;
    if (!el) return;
    el.removeAttribute("data-on");
    el.style.transform = "";
    el.style.width = "";
    el.style.height = "";
  }, [reset]);
  return <span ref={plate} className="lc-pk-plate" aria-hidden />;
}

/** The rail's own entries past the tools (the Demo): a mark, a name, and what the list shows for it. */
export type RailExtra = { id: string; label: string; mark: MarkKind; title?: string; body: ReactNode };
/**
  The rail: one 28px button a tool that is ready, its own mark, the tool whose models show pressed. A tool installed
  but not signed in is there all the same (its models can still be read), quieter, and says so in its name. Under a
  hairline, the places that open a list in the list's place (your agents): kept out of the list so the models have its
  whole height. A place pressed while its list is open, with a dot when what it holds is the pick. At its foot, Add a tool,
  which closes the place holding the picker first (`onClose`).
*/
function ToolRail({ tools, extras, places, on, open, rail, onPick, onPlace, onClose }: { tools: ProviderInfo[]; extras: RailExtra[]; places: Place[]; on: string; open: string; rail: RefObject<HTMLDivElement | null>; onPick: (id: string) => void; onPlace: (id: string) => void; onClose?: () => void }) {
  // In a dialog (a new agent, an app asking for a model) Settings would open under it, out of sight: no Add a tool there.
  // Any dialog, open or not: one drawn with the picker in it opens itself only after the picker is placed.
  const [inDialog, setInDialog] = useState(false);
  useLayoutEffect(() => setInDialog(Boolean(rail.current?.closest("dialog"))), []);
  return (
    <div ref={rail} className="lc-pk-rail" role="toolbar" aria-orientation="vertical" aria-label="Tools">
      {tools.map((p) => {
        const name = p.account ? `${p.label} · ${p.account}` : p.label;
        const say = p.signedIn === false ? `${name}, not signed in` : name;
        return (
          <button key={p.id} type="button" className="lc-pk-tool l-focus" data-off={p.signedIn === false || undefined} aria-pressed={p.id === on} aria-label={say} title={say} onClick={() => onPick(p.id)}>
            <Mark kind={railMarkOf(p.id)} size={14} />
          </button>
        );
      })}
      {extras.map((x) => (
        <button key={x.id} type="button" className="lc-pk-tool l-focus" aria-pressed={x.id === on} aria-label={x.label} title={x.title ?? x.label} onClick={() => onPick(x.id)}>
          <Mark kind={x.mark} size={14} />
        </button>
      ))}
      {places.length > 0 && <span className="lc-pk-rail-rule" role="presentation" />}
      {places.map((p) => {
        const say = p.note ? `${p.label} · ${p.note}` : p.label;
        return (
          <button key={p.id} type="button" className="lc-pk-tool l-focus" data-view={p.id} data-on={p.on || undefined} aria-pressed={open === p.id} aria-haspopup="true" aria-label={p.on ? `${say}, picked` : say} title={say} onClick={() => onPlace(p.id)}>
            {p.icon}
          </button>
        );
      })}
      {!inDialog && (
        <button type="button" className="lc-pk-tool lc-pk-add l-focus" aria-label="Add a tool" title="Add a tool" onClick={() => openAddTool(onClose)}>
          <I.plus size={14} />
        </button>
      )}
    </div>
  );
}

/**
  Add a tool, from the foot of every picker's rail: Settings › Agent tools, at its Add more group, where a model from an API
  key, another account or another agent is added. The pop-up holding the picker is closed first through its own close (the
  picker's onClose), so no picker stands over the sheet; a new tool is on the rail the next time it opens.
*/
export function openAddTool(close?: () => void) {
  close?.();
  window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: ADD_TOOL_PLACE }));
}

/**
  How hard a model works, for a picker that lets you choose it: the effort word held (`of`, as stored, "" for the tool's own,
  never resolved to the tool's default), whether a model holds it (`held`: the session's own model; another model's foot
  shows the level carried over, which a press picks rather than takes back), and what a press on a level does.
*/
export type EffortHook = { label?: string; of: (ref: string) => string | undefined; held?: (ref: string) => boolean; pick: (ref: string, id: string) => void; /** Levels the place can't run (a scan denies workflows, so no Ultracode there). */ leave?: string[] };
/**
  A list of a caller's in the list's place (Fusion's sidekick, how the pair works): its title, or a Find of its own that
  stands in the Find row after a back arrow, what it holds, and its way back (the arrow, Escape).
*/
export type InList = { title: string; find?: { value: string; onChange: (q: string) => void; field: RefObject<HTMLInputElement | null> }; body: ReactNode; onBack: () => void; /** Leaves it whole, for a press on the rail (picker.ts leaveCallerList); without it, onBack. */ onClose?: () => void };
/** A place on the rail, under the tools, that opens a list in the list's place (your agents). */
export type Place = { id: string; label: string; icon: ReactNode; on?: boolean; note?: string; body: ReactNode };

/** What Claude Code's Ultracode does, in plain words, as claude.ts sends it (extra high, workflows allowed); an extra of another name keeps its tool's description. */
const EXTRA_SAID: Record<string, string> = { ultracode: "Extra high, and it may run workflows" };
/** The one line under the track: what the level it runs at does, in its tool's words, or while Ultracode is on, what that does. */
const levelSay = (e: EffortInfo | undefined, extra?: EffortInfo) => (extra ? (EXTRA_SAID[extra.id] ?? extra.description ?? "") : e ? (e.description || LEVEL_SAID[e.id] || "") : "Its default until you pick one");

/** The level picked before Ultracode went on, for its switch to go back to: kept while the part is up, for this model's levels only. */
function useLevelBefore(track: EffortInfo[], shown: EffortShown) {
  const key = track.map((e) => e.id).join(" ");
  const before = useRef<{ key: string; level?: string }>({ key });
  if (before.current.key !== key) before.current = { key };
  if (shown.chosen) before.current.level = shown.level;
  return before;
}

/**
  Claude Code's Ultracode as an on/off switch with the track (the owner's ask, 2026-12-05), only where the model's list
  offers it: one compact row under the track's line, its name and the app's switch at the end, the whole row the switch as
  Fusion's is. On, the effort is "ultracode" (the knob stands on Extra high, which it runs at, and the line above says what
  it does); off, the level picked before it (picker.ts switchExtra), else the tool's own default. A level picked on the
  track while it is on turns it off, the engine holding one effort.
*/
function UltracodeSwitch({ extra, on, before, keyed, line, onPick }: { extra: EffortInfo; on: boolean; before: string | undefined; keyed?: boolean; line?: boolean; onPick: (id: string) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="lc-pk-ux l-focus" data-rove data-line={line || undefined} data-keyed={keyed || undefined} title={EXTRA_SAID[extra.id] ?? extra.description} onClick={() => onPick(switchExtra(extra.id, !on, before))}>
      <span className="lc-pk-ux-t">{levelName(extra.label)}</span>
      <span className="lc-pk-sw" data-on={on || undefined} aria-hidden />
    </button>
  );
}

/**
  Effort, the same part wherever a level is picked (board 3 topic 4): a head with the label and the level it runs at, one
  track of exactly the levels its tool lists for the model in its tool's order (picker.ts effortTrack), one line under it
  of what that level does, then Claude Code's Ultracode as a switch where the model offers it (Ultrathink is never offered).
  The head is one line: the label, whose levels they are in grey (cut first when the room runs out, the whole sentence on
  its tooltip), and the level at its end. A model with no levels says so, and offers none.
*/
export function EffortPart({ list, fallback, value, held = true, label = "Effort", tool, said, onPick }: { list: EffortInfo[]; fallback?: string; value?: string; held?: boolean; label?: string; tool?: string; said?: boolean; onPick: (id: string) => void }) {
  const track = effortTrack(list);
  const shown = effortShown(list, value, fallback, held);
  const before = useLevelBefore(track, shown);
  const ultra = ultracodeOf(list);
  if (!list.length) return <p className="lc-pk-none">{noLevels(tool, said)}</p>;
  const level = track[shown.at];
  const name = level ? levelName(level.label) : "Its own default";
  return (
    <div className="lc-pk-ef">
      <div className="lc-pk-eh" title={tool ? (level ? `The levels as ${tool} lists them` : `The levels as ${tool} lists them. Its own default until you pick one`) : undefined}>
        <span className="lc-pk-eh-l">
          <b>{label}</b>
          {tool && <span className="lc-pk-eh-by">from {tool}</span>}
        </span>
        <span className="lc-pk-eh-now" data-own={!level || undefined}>
          {name}
        </span>
      </div>
      {track.length > 0 && <EffortSlider levels={track} shown={shown} fallback={fallback} label={label} name={name} onPick={onPick} />}
      <p className="lc-pk-esay">{levelSay(level, shown.extra ? ultra : undefined)}</p>
      {ultra && <UltracodeSwitch extra={ultra} on={shown.extra === ultra.id} before={before.current.level} onPick={onPick} />}
    </div>
  );
}

/**
  The levels as one round track: the stops stand from its start (the lowest) to its end (the highest), the round knob on the
  one it runs at, a small tick on every stop, which the fill covers as it passes. A press by a stop picks that level (its own again, the tool's default); a drag moves through the
  stops and picks on release. One focus stop: Left and Right change the level, Home and End go to the ends, Delete goes
  back to the tool's default, and Up and Down are left to the card, which walks its parts with them (rove).
  The fill is solid accent, without dots since 2026-12-04 (the owner's ask), running on round the knob to end as a half
  circle just outside it. The fill and the
  knob are one element, always there, moved by transform alone (models.css), so the motion never jitters.
*/
function EffortSlider({ levels, shown, fallback, label, name, onPick }: { levels: EffortInfo[]; shown: EffortShown; fallback?: string; label: string; name: string; onPick: (id: string) => void }) {
  const n = levels.length;
  // Where a press or drag is, drawn while the pointer is down (`moved` once it left the stop it began in); the pick waits for the release.
  const [drag, setDrag] = useState<{ at: number; moved: boolean } | null>(null);
  const press = useRef<{ from: number; moved: boolean } | null>(null);
  // A pick let go and not saved yet: the knob stays where it was let go (picker.ts knobAt), and lets go of that once the place
  // holds another level, or after a while if the place never takes it (a pick refused), so it can't stay on a level not held.
  const [sent, setSent] = useState<{ to: number; from: number } | null>(null);
  useEffect(() => {
    if (!sent) return;
    if (shown.at !== sent.from) return setSent(null);
    const t = window.setTimeout(() => setSent(null), 1500);
    return () => window.clearTimeout(t);
  }, [sent, shown.at]);
  const at = knobAt(drag?.at ?? null, sent, shown.at);
  const stopOfEvent = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return stopAt(e.clientX - r.left, r.width, n);
  };
  const keys = (e: KeyEvent<HTMLDivElement>) => {
    const to = stopKey(e.key, shown.at, n);
    if (to === undefined) return;
    // Taken only when the slider moves with it: Left at the lowest level, or with none held, is left to the picker, which goes back to the row the foot was entered from (picker.ts stopKey).
    e.preventDefault();
    if (to === "own") return (shown.chosen || shown.extra) && onPick("");
    if (to !== shown.at) onPick(levels[to].id);
  };
  const p = fillOf(at, n);
  return (
    <div
      className="lc-pk-slide l-focus"
      role="slider"
      tabIndex={0}
      data-rove
      data-drag={drag?.moved || undefined}
      data-empty={at < 0 || undefined}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={n - 1}
      aria-valuenow={sliderNow(shown.at)}
      aria-valuetext={name}
      style={{ "--lc-pk-fill": p } as CSSProperties}
      onKeyDown={keys}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const i = stopOfEvent(e);
        press.current = { from: i, moved: false };
        // A press moves the knob there with its slide; only a drag follows the pointer at once (data-drag).
        setDrag({ at: i, moved: false });
      }}
      onPointerMove={(e) => {
        if (!press.current) return;
        const i = stopOfEvent(e);
        if (i !== press.current.from) press.current.moved = true;
        setDrag({ at: i, moved: press.current.moved });
      }}
      onPointerUp={(e) => {
        const s = press.current;
        press.current = null;
        setDrag(null);
        if (!s) return;
        // Pressed and let go in one stop: a press, which takes back the level chosen there. Dragged: the stop let go in.
        const id = releaseStop(levels, shown, s.from, stopOfEvent(e), s.moved);
        if (id === undefined) return;
        setSent({ to: pickedStop(levels, id, fallback), from: shown.at });
        onPick(id);
      }}
      onPointerCancel={() => ((press.current = null), setDrag(null))}
    >
      {levels.map((e, i) => (
        <span key={e.id} className="lc-pk-slide-stop" aria-hidden data-end={i === n - 1 ? "end" : i === 0 ? "start" : undefined} data-half={(n > 1 && (i === 0 || i === n - 1)) || undefined} style={{ "--lc-pk-at": fillOf(i, n) } as CSSProperties} title={stopTitle(e, i, shown, fallback)} />
      ))}
      {/* After the stops, so it is drawn over their ticks; moved, never resized, with the knob at its right end (models.css). */}
      <span className="lc-pk-slide-fill" aria-hidden>
        <span className="lc-pk-slide-knob" />
      </span>
    </div>
  );
}
/** A stop's name for a mouse user, and on the one it runs at what a press there does. */
function stopTitle(e: EffortInfo, i: number, shown: EffortShown, fallback?: string) {
  const name = levelName(e.label);
  if (i !== shown.at) return name;
  if (shown.chosen) return `${name} · press again for its own default`;
  return e.id === fallback ? `${name} · its own default` : name;
}

/** The star as a 24px icon button in the picker's foot: it stars every id of its model together (picker.ts toggleStars), so a row is never half starred. */
export function StarButton({ refs }: { refs: string[] }) {
  const { favs, star } = useStars();
  const fav = refs.some((r) => favs.includes(r));
  const say = fav ? "Starred" : "Star this model";
  return (
    <button type="button" className="lc-pk-ib l-focus" data-rove aria-pressed={fav} aria-label={say} title={say} onClick={() => star(refs)}>
      {fav ? <I.starOn size={14} /> : <I.star size={14} />}
    </button>
  );
}

/**
  Effort as a line of the picker's foot (board 3 topic 4): the label (`keyed`: a 58px key, as Fusion's lines have), the
  track of exactly the levels the model's tool lists (EffortSlider, the app's one track), and the level it runs at, grey
  and plain while its tool's own default runs; then one line under it of what that level does, and Claude Code's
  Ultracode as a switch under that where the model offers it. Effort shows here once: the model rows above say none.
  Whose levels they are is on the line's tooltip. A model whose tool lists no levels says "Its own default" and has no
  track (Fusion's lines leave it out).
*/
export function EffortLine({ list, fallback, value, held = true, label = "Effort", say = label, keyed, tool, onPick }: { list: EffortInfo[]; fallback?: string; value?: string; held?: boolean; label?: string; say?: string; keyed?: boolean; tool?: string; onPick: (id: string) => void }) {
  const track = effortTrack(list);
  const shown = effortShown(list, value, fallback, held);
  const before = useLevelBefore(track, shown);
  const ultra = ultracodeOf(list);
  // The level's column holds every one of the model's names stacked in one cell, so the widest sets its width and it never
  // changes as the level does; that width is rounded up to a whole pixel, as the label's is (models.css), so the track
  // between them starts and ends on whole pixels and the knob's edge stays sharp.
  const names = levelNames(track);
  const column = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = column.current;
    if (!el) return;
    el.style.width = "";
    el.style.width = `${Math.ceil(el.getBoundingClientRect().width)}px`;
  }, [names.join("\n")]);
  if (!track.length)
    return keyed ? null : (
      <div className="lc-pk-fl" data-none>
        <span className="lc-pk-fl-l">{label}</span>
        <span className="lc-pk-fl-now" data-own>
          Its own default
        </span>
      </div>
    );
  const level = track[shown.at];
  const now = level ? levelName(level.label) : "Default";
  const tip = tool ? (level ? `The levels as ${tool} lists them` : `The levels as ${tool} lists them. Its own default until you pick one`) : undefined;
  return (
    <>
      <div className="lc-pk-fl" title={tip}>
        <span className={keyed ? "lc-pk-k" : "lc-pk-fl-l"}>{label}</span>
        <EffortSlider levels={track} shown={shown} fallback={fallback} label={say} name={level ? levelName(level.label) : "Its own default"} onPick={onPick} />
        <span ref={column} className="lc-pk-fl-now" data-own={!level || undefined}>
          {names.map((n) => (
            <span key={n} aria-hidden={n !== now || undefined} data-now={n === now || undefined}>
              {n}
            </span>
          ))}
        </span>
      </div>
      <p className="lc-pk-fl-say" data-keyed={keyed || undefined}>
        {levelSay(level, shown.extra ? ultra : undefined)}
      </p>
      {ultra && <UltracodeSwitch extra={ultra} on={shown.extra === ultra.id} before={before.current.level} keyed={keyed} line onPick={onPick} />}
    </>
  );
}

/**
  The foot's words for the model the place has picked, never one pointed at: its mark and its name (what its tool says it
  is on the name's tooltip), where it runs (two sources as small chips, the one that runs it pressed, a press choosing it
  for that model; three or more as one chip naming the one that runs it, which opens them as a list in the list's place
  (`onSources`, picker.ts sourcesAsChip); one, its tool's name, with the source after a dot where it has one), its star,
  then its Effort where the place lets you choose it.
*/
function ModelFoot({ row, effort, onSource, onSources }: { row: Offered<ModelChoice>; effort?: EffortHook; onSource: (ref: string) => void; onSources: () => void }) {
  const providers = useEngine((s) => s.providers);
  const m = row.pick;
  const toolLabel = providers.find((p) => p.id === m.providerId)?.label ?? m.provider;
  const every = effortsFor(m.ref, providers);
  const list = effort?.leave ? every.list.filter((e) => !effort.leave!.includes(e.id)) : every.list;
  const fallback = every.fallback;
  const src = sourceOf(m);
  const where = (x: ModelChoice) => shortSource(sourceOf(x), providers.find((p) => p.id === x.providerId)?.label ?? x.provider);
  return (
    <>
      <div className="lc-pk-sh">
        <Mark kind={markOf(m.ref)} size={14} />
        <span className="lc-pk-sh-t" title={m.description || undefined}>
          {modelLabel(m.ref, providers)}
        </span>
        {sourcesAsChip(row.offers.length) ? (
          <button type="button" className="lc-pk-chip lc-pk-srcchip l-focus" data-rove data-view="runs" aria-haspopup="true" aria-label={`Runs from ${where(m)}. Change it`} title={sourceOf(m) || "Other"} onClick={onSources}>
            <b>{where(m)}</b>
            <I.chevD size={12} />
          </button>
        ) : row.offers.length > 1 ? (
          <span className="lc-pk-seg" role="group" aria-label="Where it runs from">
            {row.offers.map((x) => (
              <button key={x.ref} type="button" className="lc-pk-segb l-focus" data-rove aria-pressed={x.ref === m.ref} title={sourceOf(x) || "Other"} onClick={() => onSource(x.ref)}>
                <Mark kind={sourceMarkOf(sourceOf(x))} size={12} />
                {where(x)}
              </button>
            ))}
          </span>
        ) : (
          <span className="lc-pk-sh-by">{src && src !== toolLabel ? `${toolLabel} · ${shortSource(src, toolLabel)}` : toolLabel}</span>
        )}
        <StarButton refs={row.offers.map((x) => x.ref)} />
      </div>
      {effort && <EffortLine list={list} fallback={fallback} value={effort.of(m.ref)} held={effort.held?.(m.ref) ?? true} label={effort.label ?? "Effort"} tool={toolLabel} onPick={(id) => effort.pick(m.ref, id)} />}
    </>
  );
}

type Props = {
  /** The model picked now, as "<provider>:<model>". */
  value?: string;
  /** Others picked alongside, to compare. */
  also?: string[];
  /** A model picked, and how (picker.ts PickHow): the caller decides by pickCloses whether that closes it. */
  onPick: (ref: string, how: PickHow) => void;
  /** Which tools to offer; all that are ready by default. */
  only?: (p: ProviderInfo) => boolean;
  /** The card's one height (picker.ts PICKER); in a menu or a dialog (`side` false) it is the place's own. */
  height?: number;
  autoFocus?: boolean;
  /** A line under the picker, like why some models aren't in it. */
  foot?: ReactNode;
  /** Rows pinned under Find for picks that aren't a model (Automatic), given the rail's tool. */
  first?: ReactNode | ((tool: string) => ReactNode);
  /** Places on the rail, under the tools, that open a list in the list's place (your agents); `open` opens on one. */
  places?: Place[];
  open?: string;
  /** The rail's entries past the tools (the Demo). */
  railExtras?: RailExtra[];
  /** The tool the rail opens on, when it isn't the one holding `value`. */
  startTool?: string;
  /** What a shift-click does, on each row's tooltip. */
  hint?: string;
  /** A line pinned over the foot (who else gets the ask). */
  note?: ReactNode;
  /** The one card, with the model picked in its foot (`"foot"`), or drawn flat in a menu or a dialog (false), with no foot. */
  side?: "foot" | false;
  /** How hard a model works, where the place lets you choose it. */
  effort?: EffortHook;
  /** Another source chosen for the model picked now: by default it is picked as any model is. */
  onSource?: (ref: string) => void;
  /** Fusion's pair while it runs: its rows, which the card opens on in the list's place. Given the way to the models that may lead. */
  details?: (lead: () => void) => ReactNode;
  /** A list of the caller's shown in the list's place, with its own Find or title and its way back. */
  inList?: InList;
  /** At the foot row's right, beside Older versions: the caller's switch (Fusion's). */
  footEnd?: ReactNode;
  /** A row under the picked model's effort, in its foot (the message box's "Only for the next message"). */
  detEnd?: ReactNode;
  /** A row the place won't pick, and the word at its end (the sidekick's, while Fusion is on). */
  refuse?: (ref: string) => string | undefined;
  /** The model the place says runs, when it isn't `value` (a session run by one of your agents, or moved by a usage limit): the foot shows it (picker.ts footOf). */
  runs?: string;
  /** A line over the whole card, given how many models and tools it offers (Who checks #131 · 24 models in 6 tools). */
  head?: (count: { models: number; tools: number }) => ReactNode;
  /** Rows pinned under the whole card, past the foot (Who checks' Specialist scan and Double-check, and its last line). */
  under?: ReactNode;
  /** Models the place never offers, left out of the list and of Find (a security model in Who checks, which runs only as its Specialist scan). */
  hide?: (ref: string, label: string) => boolean;
  /** A word the place says of a row, in grey before its tick (Who checks' Default). */
  endOf?: (ref: string) => string | undefined;
  /** Closes the place holding the picker (its Pop's close): Add a tool calls it before Settings opens over the app. */
  onClose?: () => void;
};

/**
  The picker, wherever a model is picked: the rail, and the list with (`side`) its foot. Pressing a tool only changes
  which models are listed; the pick is a model, and the foot is always about the pick (picker.ts footOf), never about the
  row pointed at, so it holds still while the pointer runs down the list. A click picks and leaves the card open on the
  foot; whether a pick closes it is the caller's, by picker.ts pickCloses and pickSends. Keys: Up and Down walk the rows, Left goes to
  the rail, Right into the foot (Left or Escape there comes back to the row it left), Enter picks, a letter goes to Find,
  Escape steps back out of a list opened in place.
*/
export function ModelPicker({ value, also = [], onPick, only, height = PICKER.height, autoFocus, foot, first, places = [], open, railExtras = [], startTool, hint, note, side = false, effort, onSource, details, inList: callerList, footEnd, detEnd, refuse, runs, head, under, hide, endOf, onClose }: Props) {
  const providers = useEngine((s) => s.providers);
  const showDemo = useEngine((s) => s.settings.showDemo === true);
  const { favs, star } = useStars();
  const { kept, keep } = useSources();
  // The model picked now runs from the source it was picked from, whatever is kept for the others: its row says that one (as Find's does).
  const offered = useOffered(value);
  const tools = useMemo(() => providers.filter((p) => p.available && p.adapter && p.models.length && (showDemo || p.id !== "demo") && (!only || only(p))), [providers, only, showDemo]);
  const models = useMemo(() => allModels(tools, providers).filter((m) => !hide?.(m.ref, m.label)), [tools, providers, hide]);
  const tabOf = tabberOf(tools);
  const picked = value ? models.find((m) => m.ref === value) : undefined;
  // The tool that holds the place's own pick, which the rail opens on.
  const home = startTool ?? (picked ? tabOf(picked) : tools.find((p) => value?.startsWith(`${p.id}:`))?.id);
  const [toolId, setToolId] = useState(() => home ?? tools[0]?.id ?? railExtras[0]?.id ?? "");
  const extra = railExtras.find((x) => x.id === toolId);
  const tool = extra ? undefined : (tools.find((p) => p.id === toolId) ?? tools[0]);
  const toolModels = useMemo(() => (tool ? models.filter((m) => tabOf(m) === tool.id) : []), [models, tool?.id]);
  const { sources, stepped } = sourcesIn(toolModels);
  // Where the tool's source switch was left, kept for the tool; a source it no longer has reads as All.
  const leftOn = tool ? kept[`switch:${tool.id}`] : undefined;
  const source = leftOn !== undefined && sources.includes(leftOn) ? leftOn : null;
  const setSource = (s: string | null) => tool && keep({ [`switch:${tool.id}`]: s ?? undefined });
  const [view, setView] = useState(open ?? "");
  const [query, setQuery] = useState("");
  const nameOf = (m: ModelChoice) => modelLabel(m.ref, providers);
  /*
    With Fusion on (`details`) the card opens on the pair's own rows alone, whole, with no list over them: both at once left each
    too little room and two scrollers (the owner's note, 2026-12-23). Its Lead row, a tool on the rail or a word in Find shows
    the models to lead (`leading`), and a pick there comes back to the pair.
  */
  const [leading, setLeading] = useState(false);
  const paired = side === "foot" && details !== undefined;
  const form = paired && !leading && !view && !query.trim() && !callerList;
  // Shown whole, as tall as it is: the pair's rows, and a list of the caller's (how the pair works).
  const fits = form || Boolean(callerList);
  // Narrowed to one source, a row is that source's; across all, one row a model however many sources offer it. The older
  // versions follow the switch too (picker.ts toolList).
  const { all: rowsAll, rows, sections, older, isStarred } = toolList(toolModels, { source: stepped ? source : null, sourceOf, merge: (list) => offered(list, tabOf), nameOf, makerOf: (m) => makerName(m.ref), legacy: (m) => Boolean(m.legacy), starred: (m) => favs.includes(m.ref) });
  const rowOf = (ref: string) => offered(models.filter((m) => m.ref === ref || (tabOf(m) === tabOfModel(ref) && nameOf(m) === labelOf(ref))), tabOf).find((r) => r.offers.some((m) => m.ref === ref));
  const every = useMemo(() => everyModel(providers), [providers]);
  const tabOfModel = (ref: string) => {
    const m = models.find((x) => x.ref === ref);
    return m ? tabOf(m) : undefined;
  };
  const labelOf = (ref: string) => modelLabel(ref, providers);

  const find = useRef<HTMLInputElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const mid = useRef<HTMLElement>(null);
  const det = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  // The row the keyboard went into the foot from, for Left and Escape there to come back to.
  const leftRow = useRef<HTMLElement | null>(null);
  // A line over the card and rows under it (Who checks) take their height from the list's, so the whole card still fits its room.
  const card = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const underRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const more = (headRef.current?.offsetHeight ?? 0) + (underRef.current?.offsetHeight ?? 0);
    if (more) (el.style.setProperty("--lc-pk-more", `${more}px`), el.setAttribute("data-more", ""));
    else (el.style.removeProperty("--lc-pk-more"), el.removeAttribute("data-more"));
  });
  useEffect(() => {
    if (autoFocus && !open) find.current?.focus({ preventScroll: true });
  }, []);
  // The floating card's lists open as tall as the first tool's own models and foot (never under PICKER.least, or a tool with one
  // model would leave the next one's list no room), and then stand still while it is open, so moving along the rail never
  // resizes it under the pointer. Read again only if that tool learns of other models. A part shown whole (`fits`) is as tall as it is.
  const opened = useRef<string | null>(null);
  const count = toolModels.length;
  useLayoutEffect(() => {
    const el = card.current;
    if (!el || !side || fits) return;
    opened.current ??= toolId;
    if (toolId !== opened.current) return;
    el.style.removeProperty("--lc-pk-keep");
    const tall = Math.max(mid.current?.offsetHeight ?? 0, rail.current?.scrollHeight ?? 0, PICKER.least);
    if (el.isConnected) el.style.setProperty("--lc-pk-keep", `${tall}px`);
  }, [count, side, fits, toolId]);

  const withFoot = side === "foot";
  const pickSource = (ref: string) => {
    const r = rowOf(ref);
    if (!r) return;
    const m = r.offers.find((x) => x.ref === ref)!;
    keep({ [r.key]: ref, [`last:${tabOf(m)}`]: sourceOf(m) });
    if (value && value !== ref && r.offers.some((m) => m.ref === value)) (onSource ?? ((x: string) => onPick(x, { shiftKey: false })))(ref);
  };
  // The foot follows what runs (picker.ts footOf): the model the place says runs, else the one picked, from whichever tool,
  // with nothing pointed at ever standing in; its row runs from the very id that runs, whatever source is kept for the model.
  const shownKey = withFoot ? footOf(value, runs, details !== undefined) : null;
  const shownAt = shownKey && shownKey !== "pair" ? (rowOf(shownKey) ?? (every.some((m) => m.ref === shownKey) ? { key: shownKey, pick: every.find((m) => m.ref === shownKey)!, offers: [every.find((m) => m.ref === shownKey)!] } : undefined)) : undefined;
  const shownRow = shownAt && { ...shownAt, pick: shownAt.offers.find((m) => m.ref === shownKey) ?? shownAt.pick };

  const refocus = (el: () => HTMLElement | null | undefined) => requestAnimationFrame(() => el()?.focus({ preventScroll: true }));
  const enter = (v: string) => (setView(v), refocus(() => mid.current?.querySelector<HTMLElement>(".lc-pk-scroll [data-rove][data-on]:not([data-back]), .lc-pk-scroll [data-rove]:not([data-back])")));
  const leave = () => {
    const was = view;
    setView("");
    refocus(() => mid.current?.querySelector<HTMLElement>(`[data-view="${was}"]`) ?? rail.current?.querySelector<HTMLElement>(`[data-view="${was}"]`) ?? find.current);
  };
  // A list of the caller's open in the list's place goes first, so what was pressed is what shows.
  const pickTool = (id: string) => (leaveCallerList(callerList), setToolId(id), setView(""), setQuery(""), setLeading(paired));
  /** From the pair's Lead row to the models of the tool that leads, and back to the pair with nothing changed. */
  const toLead = () => (home && setToolId(home), setLeading(true), refocus(() => mid.current?.querySelector<HTMLElement>(".lc-pk-scroll [data-rove][data-on]") ?? find.current));
  const toPair = () => (setLeading(false), setView(""), setQuery(""), refocus(() => mid.current?.querySelector<HTMLElement>('[data-view="lead"]')));
  const toRail = () => rail.current?.querySelector<HTMLElement>("[aria-pressed='true']")?.focus();
  const toList = () => (mid.current?.querySelector<HTMLElement>(".lc-pk-scroll [data-rove][data-on]") ?? mid.current?.querySelector<HTMLElement>(".lc-pk-scroll [data-rove]") ?? find.current)?.focus();
  /** Right from the list: the foot's first control, remembering the row it came from. */
  const toFoot = (from: HTMLElement) => {
    const to = det.current?.querySelector<HTMLElement>("[data-rove]:not(:disabled)") ?? det.current?.querySelector<HTMLElement>("button:not(:disabled)");
    if (!to) return false;
    leftRow.current = from;
    to.focus();
    return true;
  };
  const backFromFoot = () => (leftRow.current?.isConnected && mid.current?.contains(leftRow.current) && !det.current?.contains(leftRow.current) ? leftRow.current.focus() : toList());
  const keys = (e: KeyEvent<HTMLDivElement>) => {
    if (e.defaultPrevented) return;
    const t = e.target as HTMLElement;
    const typing = t instanceof HTMLInputElement;
    if (e.key === "Escape") {
      if (det.current?.contains(t)) (e.preventDefault(), backFromFoot());
      else if (inList) (e.preventDefault(), inList.onBack());
      else if (view && !typing) (e.preventDefault(), leave());
      else if (paired && leading) (e.preventDefault(), toPair());
      return;
    }
    if (rail.current?.contains(t)) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const bs = [...rail.current.querySelectorAll<HTMLElement>("button")];
        bs[(bs.indexOf(t) + (e.key === "ArrowDown" ? 1 : -1) + bs.length) % bs.length]?.focus();
        e.preventDefault();
      } else if (e.key === "ArrowRight") (e.preventDefault(), toList());
      return;
    }
    // In the foot Up and Down walk its controls; Left (which the slider takes for itself) comes back to the row it left.
    if (det.current?.contains(t)) {
      if (e.key === "ArrowLeft" && !typing) (e.preventDefault(), backFromFoot());
      else rove(e, det.current);
      return;
    }
    if (mid.current?.contains(t)) {
      if (e.key === "ArrowLeft" && !typing) (e.preventDefault(), toRail());
      else if (e.key === "ArrowRight" && !typing) {
        if (toFoot(t)) e.preventDefault();
      } else if (!typing && e.key.length === 1 && /\S/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) (inList?.find?.field.current ?? find.current)?.focus();
      else rove(e, mid.current, det.current);
    }
  };

  /** A starred row's place among your stars, counted from one, as board Menus numbers them. */
  const favNoOf = (r: Offered<ModelChoice>) => {
    const i = favs.findIndex((f) => r.offers.some((m) => m.ref === f));
    return i < 0 ? undefined : i + 1;
  };
  if (!tools.length && !railExtras.length) return <p className="lc-quiet lc-mp-none">No tool is signed in yet. Settings › Agent tools connects one.</p>;
  const row = (r: Offered<ModelChoice>, old?: boolean) => {
    const on = Boolean(value && r.offers.some((m) => m.ref === value));
    const refused = refuse ? r.offers.map((m) => refuse(m.ref)).find(Boolean) : undefined;
    return (
      <ModelRow
        key={r.key}
        model={r.pick.ref}
        label={nameOf(r.pick)}
        on={on}
        also={r.offers.some((m) => also.includes(m.ref))}
        old={old}
        favNo={favNoOf(r)}
        title={hint}
        refused={refused}
        end={endOf ? r.offers.map((m) => endOf(m.ref)).find(Boolean) : undefined}
        star={side === false ? { on: isStarred(r), toggle: () => star((rowsAll.find((x) => x.key === r.key) ?? r).offers.map((x) => x.ref)) } : undefined}
        // With Fusion on a pick is a new lead: back on the pair with it, the card still open.
        onPick={(ref, how) => (onPick(ref, { ...how, again: on }), paired && toPair())}
      />
    );
  };
  const placeOpen = places.find((p) => p.id === view);
  // Three sources or more of the foot's model: the one chip naming the one that runs it opens them here, a tick on that one.
  const sourcesList: InList | undefined =
    view === "runs" && shownRow
      ? {
          title: "Where it runs from",
          onBack: leave,
          body: (
            <div role="radiogroup" aria-label="Where it runs from">
              {shownRow.offers.map((x) => (
                <button key={x.ref} type="button" role="radio" aria-checked={x.ref === shownRow.pick.ref} className="lc-who-row l-focus" data-rove data-on={x.ref === shownRow.pick.ref || undefined} onClick={() => (pickSource(x.ref), leave())}>
                  <Mark kind={sourceMarkOf(sourceOf(x))} size={14} />
                  <span className="lc-who-row-t">{sourceOf(x) || "Other"}</span>
                  {x.ref === shownRow.pick.ref && <I.check size={14} className="lc-who-tick" />}
                </button>
              ))}
            </div>
          ),
        }
      : undefined;
  const inList = callerList ?? sourcesList;
  const sourceName = (s: string | null) => (s === null ? "All" : tool ? shortSource(s, tool.label) : s || "Other");
  let body: ReactNode;
  if (inList) body = inList.body;
  else if (form) body = <div className="lc-pk-det lc-pk-form" data-pair role="group" aria-label="Fusion">{details!(toLead)}</div>;
  else if (view === "sources" && tool)
    body = (
      <>
        <BackRow name="Where a model comes from" onBack={leave} />
        <div role="radiogroup" aria-label="Where a model comes from">
          {[null, ...sources].map((s) => (
            <button key={s ?? "\u0000all"} type="button" role="radio" aria-checked={source === s} className="lc-who-row l-focus" data-rove data-on={source === s || undefined} onClick={() => (setSource(s), leave())}>
              {s === null ? <I.layers size={14} /> : <Mark kind={sourceMarkOf(s)} size={14} />}
              <span className="lc-who-row-t">{s === null ? `Every source ${tool.label} has` : sourceName(s)}</span>
              {source === s && <I.check size={14} className="lc-who-tick" />}
            </button>
          ))}
        </div>
      </>
    );
  else if (view === "older")
    body = (
      <>
        <BackRow name="Older versions" onBack={leave} />
        {older.map((r) => row(r, true))}
      </>
    );
  // A place on the rail (your agents) is its own short list: the rail is its way back, so it draws none of its own.
  else if (placeOpen) body = placeOpen.body;
  else if (query.trim()) body = <ModelSearch query={query} keysFrom={find} value={value} also={also} only={only} height={2000} hint={hint} refuse={refuse} hide={hide} onPick={(ref, how) => (onPick(ref, how), paired && toPair())} />;
  else if (extra) body = extra.body;
  else if (tool)
    body = (
      <div key={tool.id} className="lc-pk-models lc-pk-fade" role="group" aria-label={source === null ? `${tool.label}'s models` : `${tool.label}'s models from ${shortSource(source, tool.label)}`}>
        {/* The starred under their name; then one maker's after another with no name over them, a hairline between (picker.ts sectionsOf). */}
        {sections.map((s, i) => (
          <Fragment key={`${s.kind}:${s.label}:${i}`}>
            {i > 0 && <div className="lc-pk-rule" role="presentation" />}
            {s.kind === "starred" && <div className="lc-pk-lab">Starred</div>}
            {s.items.map((r) => row(r))}
          </Fragment>
        ))}
        {rows.length === 0 && <p className="lc-who-note">This tool reported no models.</p>}
      </div>
    );
  // At the Find row's end, the tool's sources as one chip naming the choice, which opens them as a list in place. Out of the
  // way while a search is typed. The plan is said in the usage pop-up (board SModelPick has none here).
  const ends = !query.trim() && tool && !placeOpen && !form;
  const top = inList ? (
    <div className="lc-pk-top" data-in>
      <button type="button" className="lc-pk-ib lc-pk-back l-focus" aria-label={`Back from ${inList.title}`} title="Back" onClick={inList.onBack}>
        <I.chevL size={14} />
      </button>
      {inList.find ? <FindField value={inList.find.value} onChange={inList.find.onChange} field={inList.find.field} label={inList.title} icon={0} /> : <span className="lc-pk-top-t">{inList.title}</span>}
    </div>
  ) : placeOpen ? (
    // Its name where Find was: it has nothing to find among (a model's search would leave it), so it says what it is.
    <div className="lc-pk-top" data-place>
      <span className="lc-pk-top-t">{placeOpen.label}</span>
    </div>
  ) : (
    <div className="lc-pk-top" data-in={(paired && leading) || undefined}>
      {paired && leading && (
        <button type="button" className="lc-pk-ib lc-pk-back l-focus" aria-label="Back to Fusion" title="Back" onClick={toPair}>
          <I.chevL size={14} />
        </button>
      )}
      <FindField value={query} onChange={(q) => (setQuery(q), q && setView(""))} field={find} label={form ? "Find a model to lead" : tool ? `Find in ${tool.label}` : "Find a model"} icon={paired && leading ? 0 : 14} autoFocus />
      {ends && stepped && (
        <button type="button" className="lc-pk-chip lc-pk-srcchip l-focus" data-view="sources" aria-haspopup="true" aria-label={`Where a model comes from: ${source === null ? "all sources" : sourceName(source)}. Change it`} title={source === null ? `Every source ${tool.label} has` : source || "Other"} onClick={() => (view === "sources" ? leave() : enter("sources"))}>
          <b>{sourceName(source)}</b>
          <I.chevD size={12} />
        </button>
      )}
    </div>
  );
  const pinned = typeof first === "function" ? first(toolId) : first;
  // What the list shows (picker.ts listShown): when it is something else, it starts at its top.
  // What stands in the list's place, when it isn't a tool's models (which fade in by themselves, .lc-pk-fade): a list opened there or left fades in, its head with it.
  const page = inList ? inList.title : form ? "pair" : view;
  const pageWas = useRef(page);
  useLayoutEffect(() => {
    if (pageWas.current === page) return;
    pageWas.current = page;
    freshen(mid.current?.querySelectorAll(":scope > .lc-pk-top, :scope > .lc-pk-scroll > :not(.lc-pk-plate, .lc-pk-fade)") ?? []);
  }, [page]);
  const shownList = listShown({ tool: toolId, view, finding: Boolean(query.trim()), source, inList: inList?.title, pair: form });
  // The pair's rows and a list opened in place have the room to themselves: no older versions of a tool that isn't shown, and no foot about the model picked.
  const olderHere = older.length > 0 && !form && !inList;
  const hasFoot = olderHere || Boolean(footEnd);
  const shows = withFoot && !paired && !inList && shownRow !== undefined;
  const counted = head ? { models: offered(models, tabOf).length, tools: tools.length } : undefined;
  return (
    <div ref={card} className="lc-pk" data-side={side || undefined} data-fits={fits || undefined} data-least={side ? (fits ? "all" : WHOLE_MIN) : undefined} style={{ "--lc-pk-h": `${height}px` } as CSSProperties} onKeyDown={keys}>
      {counted && (
        <div ref={headRef} className="lc-pk-under lc-pk-cap">
          {head!(counted)}
        </div>
      )}
      {/* While a place's list is open no tool is pressed: the rail says what the list shows. */}
      <ToolRail tools={tools} extras={railExtras} places={places} on={placeOpen || fits ? "" : extra ? extra.id : (tool?.id ?? "")} open={view} rail={rail} onPick={pickTool} onPlace={(id) => (callerList ? (leaveCallerList(callerList), enter(id)) : view === id ? leave() : enter(id))} onClose={onClose} />
      <section ref={mid} className="lc-pk-mid" aria-label="Models">
        {top}
        {pinned && !inList && <div className="lc-pk-pin">{pinned}</div>}
        <div ref={scroll} className="lc-pk-scroll">
          <HoverPlate within={scroll} reset={shownList} />
          {body}
        </div>
        {note && <div className="lc-pk-note">{note}</div>}
        {shows && (
          <div ref={det} className="lc-pk-det" role="group" aria-label={shownRow ? nameOf(shownRow.pick) : undefined}>
            {/* What it holds fades in afresh when the pick turns to another model. */}
            <div key={shownRow?.key ?? ""} className="lc-pk-det-in lc-pk-fade">
              {shownRow && <ModelFoot row={shownRow} effort={effort} onSource={pickSource} onSources={() => (view === "runs" ? leave() : enter("runs"))} />}
            </div>
            {detEnd}
          </div>
        )}
        {hasFoot && (
          <div className="lc-pk-foot">
            {olderHere && (
              <button type="button" className="lc-who-row l-focus" data-rove data-view="older" aria-label={`Older versions: ${older.length}`} onClick={() => enter("older")}>
                <I.clock size={14} />
                <span className="lc-who-row-t">Older versions</span>
                <span className="lc-who-row-n">{older.length}</span>
              </button>
            )}
            {footEnd}
          </div>
        )}
      </section>
      {under && (
        <div ref={underRef} className="lc-pk-under lc-pk-pins">
          {under}
        </div>
      )}
      {foot && <div className="lc-mp-foot lc-pk-under">{foot}</div>}
    </div>
  );
}

/** A pick over the models that isn't one (Automatic, Fusion): a row pinned under Find, with what it means now at its end. */
export type PickChoice = { id: string; title: string; note?: string; show?: ReactNode; icon?: ReactNode; disabled?: boolean };
function ChoiceRows({ choices, value, onPick }: { choices: PickChoice[]; value?: string; onPick: (id: string) => void }) {
  return (
    <>
      {choices.map((c) => (
        <button key={c.id} type="button" className="lc-who-row l-focus" data-rove data-on={value === c.id || undefined} aria-pressed={value === c.id} disabled={c.disabled} title={c.disabled ? c.note : undefined} aria-label={c.note ? `${c.title}, ${c.note}` : c.title} onClick={() => onPick(c.id)}>
          {c.icon}
          <span className="lc-who-row-t lc-pk-word">{c.title}</span>
          {c.note && (
            <span className="lc-pk-pair" title={c.note}>
              {c.note}
            </span>
          )}
          {value === c.id && <I.check size={14} className="lc-who-tick" />}
        </button>
      ))}
    </>
  );
}

/**
  A model as a chip that opens the picker, the one card with the model picked in its foot. `choices` are pinned under Find
  for picks that aren't a model ("Automatic", "Fusion"); `value` is then one of their ids or a model ref. A choice pinned
  closes the picker; a model picked by a click leaves it open on its foot (picker.ts pickCloses).
*/
export function ModelPop({ label, value, onPick, only, choices = [], align = "end" }: { label: string; value?: string; onPick: (v: string) => void; only?: (p: ProviderInfo) => boolean; choices?: PickChoice[]; align?: "start" | "end" }) {
  const providers = useEngine((s) => s.providers);
  const choice = choices.find((c) => c.id === value);
  // Its name from every model, so a pick the lists now leave out (Hermes's Go, when OpenCode has Go) is still named.
  const model = !choice && value ? everyModel(providers).find((m) => m.ref === value) : undefined;
  // Named with what it holds, as the composer's chips are ("Effort: High. Change it"): its own name alone would hide the pick.
  const now = choice ? [choice.title, choice.note].filter(Boolean).join(", ") : value ? (model?.label ?? value.slice(value.indexOf(":") + 1)) : "none picked";
  // On the bots' screens the chip shows the tool that runs it (Claude Code, Codex) in its colours, as the sidebar's rows do.
  const colour = useContext(ColourMarks);
  const tool = value && colour ? (/\.api-/.test(splitModel(value).provider) ? markOf(value) : toolMarkOf(splitModel(value).provider)) : undefined;
  return (
    <Pop
      label={`${label}: ${now}. Change it`}
      width={PICKER.width}
      out={pickerOut(align)}
      bare
      align={align}
      triggerClass="lc-mpop"
      trigger={
        <>
          {choice ? (
            (choice.show ?? <span>{choice.title}</span>)
          ) : value && tool ? (
            <span className="lc-model">
              <ColourMark kind={tool} size={14} />
              {model?.label ?? value.slice(value.indexOf(":") + 1)}
            </span>
          ) : value ? (
            <ModelTag kind={markOf(value)} label={model?.label ?? value.slice(value.indexOf(":") + 1)} size={12} />
          ) : (
            <span className="lc-quiet">Pick a model</span>
          )}
          <I.chevD size={12} />
        </>
      }
    >
      {(close) => <ModelPicker value={model?.ref} only={only} autoFocus side="foot" onClose={close} first={choices.length > 0 && <ChoiceRows choices={choices} value={value} onPick={(id) => (onPick(id), close())} />} onPick={(ref, how) => (pickSends(how) && onPick(ref), pickCloses(how) && close())} />}
    </Pop>
  );
}

type Start = NonNullable<EngineSettings["start"]>;
/** What a start says: Fusion, or the one model it starts on (a saved Best is your lead, a saved Fast your sidekick). */
export function startModel(start: Start, cast: { lead: string; sidekick: string } | null): "pair" | string | undefined {
  if (start === "pair") return pairReady(cast) ? "pair" : cast?.lead;
  if (start.startsWith("@")) return start.slice(1);
  return start === "fast" ? cast?.sidekick : cast?.lead;
}
/**
  What a new session starts with, as the message box offers it: Fusion, or a model picked through
  the same picker. `value` is the saved start (a saved Best or Fast reads as the model it means).
*/
export function StartPick({ value, onPick, align = "end" }: { value: Start; onPick: (s: Start) => void; align?: "start" | "end" }) {
  const providers = useEngine((s) => s.providers);
  const picks = useEngine((s) => s.settings.picks);
  const cast = useMemo(() => castOf(providers, { picks }), [providers, picks]);
  const two = pairReady(cast);
  const label = (ref: string) => shortName(modelLabel(ref, providers));
  const fusion: PickChoice = {
    id: "pair",
    title: "Fusion",
    note: two && cast ? `${label(cast.lead)} + ${label(cast.sidekick)}` : "Needs two different models ready",
    icon: <I.fusion size={14} />,
    disabled: !two,
    show: (
      <span className="lc-model">
        <I.fusion size={12} />
        Fusion
      </span>
    ),
  };
  return <ModelPop label="New sessions start with" value={startModel(value, cast)} choices={[fusion]} align={align} onPick={(v) => onPick(v === "pair" ? "pair" : `@${v}`)} />;
}

/**
  The effort as a chip that opens its levels, outside the composer (a new agent, Fusion's lead in Settings): exactly the
  levels of `modelRef` as its tool reports them. Disabled for a model that takes none. A level saved that this model
  doesn't take shows as the model's default, which is what will run, and is never offered. `leave`: levels the place can't
  run (a security scan denies workflows, so no Ultracode there).
*/
export function EffortPick({ modelRef, value, held = true, label = "Effort", onChange, triggerClass = "lc-mpop", align = "end", leave }: { modelRef?: string; value: string; held?: boolean; label?: string; onChange: (id: string) => void; triggerClass?: string; align?: "start" | "end"; leave?: string[] }) {
  const providers = useEngine((s) => s.providers);
  const all = modelRef ? effortsFor(modelRef, providers) : { list: [], fallback: undefined };
  const list = leave ? all.list.filter((e) => !leave.includes(e.id)) : all.list;
  const fallback = all.fallback;
  const shown = effortIn(list, value, fallback);
  const level = list.find((e) => e.id === shown);
  const name = level ? levelName(level.label) : list.length ? "Its own default" : "No effort levels";
  return (
    <Pop label={`${label}: ${name}. Change it`} align={align} width={PICKER.width} triggerClass={triggerClass} disabled={!list.length} trigger={
        <>
          <span className="lc-ctl-label">{name}</span>
          <I.chevD size={12} />
        </>
      }
    >
      {() => (
        <div className="lc-mp" onKeyDown={rove}>
          {/* Left open after a pick: the slider's Left and Right and the switches change it a step at a time. */}
          {/* The stored word, not `shown`: resolved, "" would come in as the tool's default and read as chosen. */}
          <EffortPart list={list} fallback={fallback} value={value} held={held} label={label} tool={providers.find((p) => modelRef?.startsWith(`${p.id}:`))?.label} said={all.said} onPick={onChange} />
        </div>
      )}
    </Pop>
  );
}
