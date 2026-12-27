/*
  Picking a model: one card, the same wherever a model is picked (the composer's who panel, Settings, a new agent, a scan), at one
  size in every state (picker.ts PICKER): nothing in it grows or moves as a tool or a list comes and goes, only its list
  scrolls. Fusion's own rows are the one thing it may stand taller for, so that none of them has to be scrolled to. A rail of your tools, your agents and Add a tool at its foot; beside it Find with its sources' chip, the rows a caller
  pins (Automatic), the tool's models (the starred first), then what goes with the model picked: where it runs from, its effort
  exactly as its tool reports the levels, and a switch for what its tool alone has (Ultracode, Fast). Older versions and Fusion are
  last. A list opened from it stands in the models' place with a way back on top. Its rows are the menus' own (ui.tsx Row's shape).
  In a dialog or a menu's side the same parts fill the place. The models are the ones each tool on this Mac said it runs, not a
  list kept in the app; one model a tool offers from several sources is one row.
*/
import { createContext, Fragment, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type KeyboardEvent as KeyEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref, type RefObject } from "react";
import type { EffortInfo, FastInfo, ProviderInfo, Settings as EngineSettings } from "@contracts";
import { castOf, ENDPOINT_TOOL, familyOf, hostedBy, pairLevel, splitModel, VOUCHER } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { getState, rpc, useEngine } from "./engine";
import { BLACK_WHITE, inkOn, paintOf } from "./brands";
import { I, ModelMark, type MarkKind } from "./icons";
import { allModels, effortsFor, everyModel, isGoModel, makerName, markOf, modelLabel, pairReady, shortName, sourceMarkOf, toolMarkOf, type ModelChoice } from "./model";
import { OTHER_TOOL } from "./once";
import { ADD_TOOL_PLACE, clickHow, effortIn, knobAt, pickedStop, leaveCallerList, listShown, effortShown, effortTrack, fastLine, fastSaid, fastTip, fillOf, footOf, LEVEL_SAID, levelName, mergeOffers, noLevels, olderInList, pairTall, PICKER, pickCloses, pickSends, pressPicks, releaseStop, sliderNow, sourceChip, sourceWriter, stopAt, stopKey, switchExtra, toggleStars, toolList, ultracodeOf, type EffortShown, type Offered, type PickHow } from "./picker";
import { BackRow, ModelName, ModelTag, Pop, saidWhole, Sep } from "./ui";
import { freshen } from "./arrive";
import { ColourMark } from "./colour-logos";
import "./models.css";

/**
  The bots' screens show the makers' marks in their own colours, as the sidebar does (colour-logos.tsx): a chip drawn inside this
  has them. The card a chip opens is the same everywhere, its marks in ink.
*/
export const ColourMarks = createContext(false);

/**
  Another place's tools for the picker to list instead of this Mac's own: a computer's, for a session that runs there (EnvModel.tsx). `off`
  says why a tool of it runs nothing now, which leaves its models in the list, grey, and in Find (`picks`: they can be picked all the same, and run once it is ready); `markOf` is a tool's mark on the rail, and
  `add` what the rail's + does there. Your stars and the Demo are this Mac's, so neither is there.
*/
export type PickPlace = { providers: ProviderInfo[]; off: (tool: string) => { short: string; line: string; picks?: boolean } | undefined; markOf: (tool: string) => MarkKind | undefined; add: { label: string; go: () => void } };
export const PickFrom = createContext<PickPlace | null>(null);
/** The tools a picker lists: the place's it is for, else this Mac's own. */
function useTools() {
  const own = useEngine((s) => s.providers);
  return useContext(PickFrom)?.providers ?? own;
}
/** Those of them it can show: ready here with models, or, of another place, every one that place says it has. */
const listed = (providers: ProviderInfo[], o: { from: PickPlace | null; showDemo: boolean; only?: (p: ProviderInfo) => boolean }) => (o.from ? providers : providers.filter((p) => p.available && p.adapter && p.models.length && (o.showDemo || p.id !== "demo"))).filter((p) => !o.only || o.only(p));

/** A tool with two sources or more shows them as a switch (OpenCode's Zen and Go); one with a source and models of no source does past this many. */
const SOURCES_FROM = 14;
/** A source's name from a model id's prefix ("opencode-go/kimi-k3" → "OpenCode Go"), when the tool didn't name it. */
const SOURCE_NAMES: Record<string, string> = { opencode: "OpenCode Zen", "opencode-go": "OpenCode Go", openrouter: "OpenRouter", deepseek: "DeepSeek", moonshotai: "Moonshot", zai: "Z.ai", "z-ai": "Z.ai", fireworks: "Fireworks", google: "Google", anthropic: "Anthropic", openai: "OpenAI", xai: "xAI", groq: "Groq", ollama: "Ollama", lmstudio: "LM Studio" };
/** Where a model comes from inside its tool: the source the tool reported (Nous Portal, OpenCode Go), else its id's prefix. */
function sourceOf(m: ModelChoice) {
  // OpenCode names its own catalogue after itself ("OpenCode/Big Pickle"): that's OpenCode Zen, beside OpenCode Go.
  // OpenCode now sends its providers' raw ids ("opencode", "opencode-go"): read through the same names as an id's prefix.
  if (m.group) return m.group === "OpenCode" ? "OpenCode Zen" : (SOURCE_NAMES[m.group] ?? m.group);
  const id = m.ref.slice(m.ref.indexOf(":") + 1);
  const at = id.indexOf("/");
  if (at < 1) return "";
  // "accounts/fireworks/models/glm-5p3" comes from the account it names, not from "Accounts".
  const key = (hostedBy(id) ?? id.slice(0, at)).toLowerCase();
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

const NO_STARS: string[] = [];
/**
  The models you starred (Settings' favoriteModels), first in every tool's list, and the toggle that stars one: every id of
  a model one tool offers from several sources together (picker.ts toggleStars), so a row is never half starred.
*/
export function useStars() {
  const kept = useEngine((s) => s.settings.favoriteModels) ?? [];
  const favs = useContext(PickFrom) ? NO_STARS : kept;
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
  const providers = useTools();
  const { kept } = useSources();
  return (models: ModelChoice[], tabOf: (m: ModelChoice) => string) => mergeOffers(models, { keyOf: (m) => offerKey(tabOf(m), modelLabel(m.ref, providers)), refOf: (m) => m.ref, sourceOf, remembered: (k) => kept[k], lastSource: (m) => kept[`last:${tabOf(m)}`], current });
}
/**
  The arrow keys walk a column's rows (Home and End to its ends), as Tab does; from the search
  field only down leaves it. A list that takes the arrows itself (the search's results) has used them first.
  `within` walks a wider place than the column the key was pressed in; `skip`, a part of it the walk leaves to its own
  keys (what stands under the picker's list, which Right goes into).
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

/** The way back from a list opened in the list's place (older versions, the sources): the app's one back row (ui.tsx BackRow), one of the rows the arrows walk. */
export { BackRow };

/** The search over every tool and source. `autoFocus` marks it as where the keyboard starts when its panel opens (Pop). `children`: what stands at its end (the sources' chip). */
export function FindField({ value, onChange, field, label = "Find a model", autoFocus, children }: { value: string; onChange: (q: string) => void; field: RefObject<HTMLInputElement | null>; label?: string; autoFocus?: boolean; children?: ReactNode }) {
  return (
    <div className="lc-pk-find">
      <label>
        <span className="lc-row-tick">
          <I.search size={16} />
        </span>
        <input ref={field} value={value} data-autofocus={autoFocus || undefined} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.key === "Escape" && value && (e.preventDefault(), onChange(""))} placeholder={label} aria-label={label} spellCheck={false} />
      </label>
      {children}
    </div>
  );
}

/**
  A row of the card: the app's one menu row (ui.tsx Row), drawn here since the card's keys find its rows by what stands on them
  (data-rove, data-view, data-on). An icon, the name with a line under it where it has one, and at its end a value, then a tick
  (`on`; a quiet one for `also`, a model added to compare), a switch (`sw`) or a › (`opens`). `tip` is its tooltip; what had to be
  cut says itself whole there (saidWhole).
*/
export function CardRow({ icon, title, note, value, on, also, sw, opens, tip, ref, ...rest }: { icon?: ReactNode; title: ReactNode; note?: ReactNode; value?: ReactNode; on?: boolean; also?: boolean; sw?: boolean; opens?: boolean; tip?: string; ref?: Ref<HTMLButtonElement> } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title" | "value"> & { [k: `data-${string}`]: string | boolean | number | undefined }) {
  return (
    <button ref={ref} type="button" className="lc-row l-focus" data-rove data-on={on || undefined} data-also={also || undefined} title={tip} onPointerEnter={saidWhole} {...rest}>
      {icon && <span className="lc-row-tick">{icon}</span>}
      <span className="lc-row-t">
        <b>{title}</b>
        {note && <small>{note}</small>}
      </span>
      {(value !== undefined || on || also || sw !== undefined || opens) && (
        <span className="lc-row-end">
          {value !== undefined && <span className="lc-row-v">{value}</span>}
          {(on || also) && <I.check size={14} className="lc-row-on" />}
          {sw !== undefined && (
            <span className="lc-row-sw" data-on={sw || undefined} aria-hidden>
              <i />
            </span>
          )}
          {opens && <I.chevR size={12} />}
        </span>
      )}
    </button>
  );
}

/**
  What a search finds, from every tool: one row a model, a model one tool offers from several sources once (the offer
  that runs it), the tool it runs in at its end in grey.
  The arrows and Enter come from the search field (`keysFrom`), whose focus stays put while the lit row is said through
  aria-activedescendant. `refuse` greys a row the place won't pick, as the list's (the sidekick's while Fusion is on);
  `hide` leaves out a model the place never offers, as the list does (a security model in Who checks).
*/
export function ModelSearch({ query, keysFrom, value, also = [], only, hint, refuse, hide, onPick }: { query: string; keysFrom: RefObject<HTMLElement | null>; value?: string; also?: string[]; only?: (p: ProviderInfo) => boolean; hint?: string; refuse?: (ref: string) => string | undefined; hide?: (ref: string, label: string) => boolean; onPick: (ref: string, how: PickHow) => void }) {
  const providers = useTools();
  const from = useContext(PickFrom);
  const { favs, star } = useStars();
  const showDemo = useEngine((s) => s.settings.showDemo === true);
  // The same merge as the list's, the place's own model running from its own source, so a row ticked here never moves it.
  const offered = useOffered(value);
  const tools = useMemo(() => listed(providers, { from, showDemo, only }), [providers, from, only, showDemo]);
  // Judged against every tool, so a search of some tools still leaves out Hermes's Go models when OpenCode has Go.
  const models = useMemo(() => allModels(tools, providers).filter((m) => !hide?.(m.ref, m.label)), [tools, providers, hide]);
  const tabOf = tabberOf(tools);
  const q = query.trim().toLowerCase();
  // Those of a tool that runs nothing now come last, so Enter picks one that runs.
  const rows = useMemo(() => offered(models.filter((m) => `${m.label} ${m.ref} ${m.group ?? ""} ${m.provider} ${m.description}`.toLowerCase().includes(q)), tabOf).sort((a, b) => Number(Boolean(from?.off(a.pick.providerId))) - Number(Boolean(from?.off(b.pick.providerId)))).slice(0, 80), [models, q, offered]);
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
    <div ref={list} id={`${ids}-list`} className="lc-pk-found" role="listbox" aria-label="Models">
      {rows.length === 0 && <p className="lc-pk-say">No model has that name</p>}
      {rows.map((r, k) => {
        const m = r.pick;
        const on = isOn(r);
        const name = modelLabel(m.ref, providers);
        // A tool that runs nothing where the pick is for says why, before anything the place itself refuses.
        const off = from?.off(m.providerId);
        const refused = (off && !off.picks ? off.short : undefined) ?? (refuse ? r.offers.map((x) => refuse(x.ref)).find(Boolean) : undefined);
        return (
          <StarredRow key={r.key} name={name} starred={r.offers.some((x) => favs.includes(x.ref))} onStar={() => star(r.offers.map((x) => x.ref))} data-hl={k === hl || undefined} onMouseEnter={() => setHl(k)}>
            <CardRow icon={<ModelMark kind={markOf(m.ref)} size={16} />} title={name} value={refused ?? m.provider} on={on} also={r.offers.some((x) => also.includes(x.ref))} role="option" id={`${ids}-${k}`} aria-selected={on} aria-disabled={refused ? true : undefined} data-off={refused ? true : undefined} tip={off ? off.line : refused ? refusedSaid(name, refused) : [m.isDefault && "The tool's own default", m.description, hint].filter(Boolean).join(". ") || undefined} onClick={(e) => pressPicks(Boolean(refused), e.detail === 0) && onPick(m.ref, { ...clickHow(e.detail, e.shiftKey), again: on })} />
          </StarredRow>
        );
      })}
    </div>
  );
}

/** Why a grey row isn't picked: it has a part in the pair already ("Opus 5.5 is the lead"), or it runs in another tool while the pick is for one message (once.ts). */
const refusedSaid = (label: string, word: string) => (word === OTHER_TOOL ? `${label} runs in another tool, and this pick is only for the next message` : `${label} is the ${word.toLowerCase()}`);

/**
  A model's row with its star beside it, over the row's end while it is pointed at or the keyboard is in it, so a list at rest is only
  names. `onStar` is told whether a key pressed it: the row then moves under Starred, or back, and the keyboard goes with it (ModelPicker).
*/
function StarredRow({ name, starred, onStar, children, ...rest }: { name: string; starred: boolean; onStar: (byKey: boolean) => void; children: ReactNode; "data-hl"?: boolean; "data-model"?: string; onMouseEnter?: () => void }) {
  // Your stars are for this Mac's tools: another place's list has none to press.
  const starless = useContext(PickFrom) !== null;
  return (
    <div className="lc-pk-mrow" {...rest}>
      {children}
      {!starless && (
        <button type="button" className="lc-pk-star l-focus" data-on={starred || undefined} aria-label={starred ? `Unstar ${name}` : `Star ${name}`} title={starred ? "Starred" : "Star this model"} aria-pressed={starred} onClick={(e) => onStar(e.detail === 0)}>
          {starred ? <I.starOn size={14} /> : <I.star size={14} />}
        </button>
      )}
    </div>
  );
}

/**
  One model as a row: its maker's mark and the name, then a tick on the one picked (a quiet one for a model added to compare). No
  price and no sources: Runs from under the list says where the model picked runs. `tip` says what a shift-click does, where it does
  something. `refused` is a row the place won't pick (the sidekick's while Fusion is on): grey, its word at its end, a click doing
  nothing (picker.ts pressPicks). `end` is a word the place says of the row, in grey before the tick (Who checks marks its Default so). `off`: its
  tool runs nothing now, which the list says once over them all, so the row is only grey, with why in its tooltip.
*/
export function ModelRow({ model: id, label, on, also, star, tip, refused, off, end, onPick }: { off?: string; model: string; label: string; on?: boolean; also?: boolean; star: { on: boolean; toggle: (byKey: boolean) => void }; tip?: string; refused?: string; end?: string; onPick: (ref: string, how: PickHow) => void }) {
  return (
    <StarredRow name={label} starred={star.on} onStar={star.toggle} data-model={label}>
      <CardRow
        icon={<ModelMark kind={markOf(id)} size={16} />}
        title={label}
        // A row the place won't pick says why, in grey at its end.
        value={refused ?? end}
        on={on}
        also={also}
        data-off={refused || off ? true : undefined}
        aria-pressed={Boolean(on)}
        aria-disabled={refused || off ? true : undefined}
        tip={off ?? (refused ? refusedSaid(label, refused) : tip)}
        // Enter or Space on the row comes as a click of detail 0, a key's pick; a double click's second press as detail 2 (picker.ts clickHow).
        onClick={(e) => pressPicks(Boolean(refused || off), e.detail === 0) && onPick(id, clickHow(e.detail, e.shiftKey))}
      />
    </StarredRow>
  );
}

/** The rail's own entries past the tools (the Demo): a mark, a name, and what the list shows for it. */
export type RailExtra = { id: string; label: string; mark: MarkKind; title?: string; body: ReactNode };
/**
  The rail: one 32px button a tool that is ready, its own mark, the tool whose models show pressed. A tool installed
  but not signed in is there all the same (its models can still be read), quieter, and says so in its name. At its foot, which
  stays put however many tools scroll over it, the places that open a list in the list's place (your agents), pressed while that
  list is open and said to hold the pick where they do, and Add a tool, which closes the place holding the picker first (`onClose`).
*/
function ToolRail({ tools, extras, places, on, open, rail, onPick, onPlace, onClose }: { tools: ProviderInfo[]; extras: RailExtra[]; places: Place[]; on: string; open: string; rail: RefObject<HTMLDivElement | null>; onPick: (id: string) => void; onPlace: (id: string) => void; onClose?: () => void }) {
  // In a dialog (a new agent, an app asking for a model) Settings would open under it, out of sight: no Add a tool there.
  // Any dialog, open or not: one drawn with the picker in it opens itself only after the picker is placed.
  const from = useContext(PickFrom);
  const [inDialog, setInDialog] = useState(false);
  useLayoutEffect(() => setInDialog(Boolean(rail.current?.closest("dialog"))), []);
  return (
    <div ref={rail} className="lc-pk-rail" role="toolbar" aria-orientation="vertical" aria-label="Tools">
      <div className="lc-pk-tools">
        {tools.map((p) => {
          const name = p.account ? `${p.label} · ${p.account}` : p.label;
          const off = from?.off(p.id);
          const say = off ? `${name}: ${off.short}` : p.signedIn === false ? `${name}, not signed in` : name;
          return (
            <button key={p.id} type="button" className="lc-pk-tool l-focus" data-off={p.signedIn === false || Boolean(off) || undefined} aria-pressed={p.id === on} aria-label={say} title={say} onClick={() => onPick(p.id)}>
              <ModelMark kind={from?.markOf(p.id) ?? railMarkOf(p.id)} size={16} />
            </button>
          );
        })}
        {extras.map((x) => (
          <button key={x.id} type="button" className="lc-pk-tool l-focus" aria-pressed={x.id === on} aria-label={x.label} title={x.title ?? x.label} onClick={() => onPick(x.id)}>
            <ModelMark kind={x.mark} size={16} />
          </button>
        ))}
      </div>
      {places.map((p) => {
        const say = p.note ? `${p.label} · ${p.note}` : p.label;
        return (
          <button key={p.id} type="button" className="lc-pk-tool l-focus" data-view={p.id} data-on={p.on || undefined} aria-pressed={open === p.id} aria-haspopup="true" aria-label={p.on ? `${say}, picked` : say} title={say} onClick={() => onPlace(p.id)}>
            {p.icon}
          </button>
        );
      })}
      {!inDialog && (
        <button type="button" className="lc-pk-tool lc-pk-add l-focus" aria-label={from?.add.label ?? "Add a tool"} title={from?.add.label ?? "Add a tool"} onClick={() => (from ? (onClose?.(), from.add.go()) : openAddTool(onClose))}>
          <I.plus size={16} />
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
  never resolved to the tool's default), whether a model holds it (`held`: the session's own model; another model's card
  shows the level carried over, which a press picks rather than takes back), and what a press on a level does.
*/
export type EffortHook = { label?: string; /** What a screen reader hears it as, where that is more than the label ("The lead's effort"). */ say?: string; of: (ref: string) => string | undefined; held?: (ref: string) => boolean; pick: (ref: string, id: string) => void; /** Levels the place can't run (a scan denies workflows, so no Ultracode there). */ leave?: string[]; /** It leads a pair, where Ultracode is off (contracts' pairLevel) and so isn't offered. */ pair?: boolean };
/**
  Fast, for a place whose session can have it: whether it is on for the model that runs (`on`, contracts' runsFast), and what turning
  it on or off does. The switch is there only for a model whose tool lists a fast way of running it (ModelInfo.fast). `held`: why it can't be
  changed just now, in words.
*/
export type FastHook = { on: (ref: string) => boolean; flip: (ref: string, on: boolean) => void; held?: string };
/**
  A list of a caller's in the list's place (how the pair works): its title on the way back, what it holds, and its way back (the arrow, Escape).
*/
export type InList = { title: string; body: ReactNode; onBack: () => void; /** Leaves it whole, for a press on the rail (picker.ts leaveCallerList); without it, onBack. */ onClose?: () => void };
/** A place on the rail, at its foot, that opens a list in the list's place (your agents). */
export type Place = { id: string; label: string; icon: ReactNode; on?: boolean; note?: string; body: ReactNode };

/** What Claude Code's Ultracode does, in plain words, as claude.ts sends it (extra high, workflows allowed); an extra of another name keeps its tool's description. */
const EXTRA_SAID: Record<string, string> = { ultracode: "Extra high, and it may run workflows" };
/** What the level it runs at does, in its tool's words, for the Effort row's tooltip, or while Ultracode is on, what that does. */
const levelSay = (e: EffortInfo | undefined, extra?: EffortInfo) => (extra ? (EXTRA_SAID[extra.id] ?? extra.description ?? "") : e ? (e.description || LEVEL_SAID[e.id] || "") : "Its default until you pick one");

/** The level picked before Ultracode went on, for its switch to go back to: kept while the part is up, for this model's levels only. */
function useLevelBefore(track: EffortInfo[], shown: EffortShown) {
  const key = track.map((e) => e.id).join(" ");
  const before = useRef<{ key: string; level?: string }>({ key });
  if (before.current.key !== key) before.current = { key };
  if (shown.chosen) before.current.level = shown.level;
  return before;
}

/** The one kind of switch the card has, for Ultracode, Fast, a pick for one message and Fusion alike: the whole row is the switch. */
export function SwitchRow({ icon, title, note, on, tip, disabled, onFlip, ...rest }: { icon: ReactNode; title: string; note?: string; on: boolean; tip?: string; disabled?: boolean; onFlip: (on: boolean) => void; "aria-label"?: string; "data-kind"?: string }) {
  return <CardRow role="switch" aria-checked={on} icon={icon} title={title} note={note} sw={on} tip={tip} disabled={disabled} onClick={() => onFlip(!on)} {...rest} />;
}

/**
  Effort, the same part wherever a level is picked: a row with the level it runs at at its end, one track of exactly the levels its
  tool lists for the model in its tool's order (picker.ts effortTrack), then Claude Code's Ultracode as a switch where the model
  offers it (Ultrathink is never offered). On, the effort is "ultracode" (the knob stands on Extra high, which it runs at); off, the
  level picked before it (picker.ts switchExtra), else the tool's own default. A level picked on the track while it is on turns it
  off, the engine holding one effort. The lead of a pair (`pair`) isn't offered it: two models at work are what it would add, and it is back
  as it was once the pair ends (throughPair). Whose levels they are and what this one does are the
  row's tooltip. A model whose tool lists no levels has none of this. `brief`: another switch follows, so Ultracode's line goes
  to its tooltip and the list keeps the room. `waits`: the row says Default till a level is picked, also where the tool names which
  level that is (a pair's sidekick). `lighter`: the track in the lighter shade of its maker's colour (brands.ts alike).
*/
export function EffortPart({ list, fallback, value, held = true, label = "Effort", say = label, tool, of, pair, brief, waits, lighter, onPick }: { /** The model they are for: its maker's colour fills the track. */ of?: string; list: EffortInfo[]; fallback?: string; value?: string; held?: boolean; label?: string; say?: string; tool?: string; pair?: boolean; brief?: boolean; waits?: boolean; lighter?: boolean; onPick: (id: string) => void }) {
  const track = effortTrack(list);
  const shown = effortShown(list, pair && value ? pairLevel(value) : value, fallback, held);
  const before = useLevelBefore(track, shown);
  const ultra = ultracodeOf(list);
  const level = waits && !value ? undefined : track[shown.at];
  // The level pointed at or dragged to: its name stands in the row meanwhile, so no dot has to be guessed.
  const [peek, setPeek] = useState<number | null>(null);
  const peeked = peek === null ? undefined : track[peek];
  const does = levelSay(level, shown.extra ? ultra : undefined);
  const name = level ? levelName(level.label) : "Its own default";
  return (
    <>
      {track.length > 0 && (
        <>
          <div className="lc-row" data-still title={[does, tool && `The levels as ${tool} lists them`].filter(Boolean).join(". ")}>
            <span className="lc-row-t">
              <b>{label}</b>
            </span>
            <span className="lc-row-end" data-own={(!level && !peeked) || undefined}>
              <span className="lc-row-v">{peeked ? levelName(peeked.label) : level ? name : "Default"}</span>
            </span>
          </div>
          <EffortSlider levels={track} shown={shown} fallback={fallback} label={say} name={name} paint={of ? paintOf(markOf(of), lighter) : undefined} dark={Boolean(of) && inkOn(markOf(of!), lighter) === "dark"} onPeek={setPeek} onPick={onPick} />
        </>
      )}
      {ultra && !pair && <SwitchRow data-kind="ultracode" icon={<I.bolt size={16} />} title={levelName(ultra.label)} note={brief ? undefined : "May run workflows"} on={shown.extra === ultra.id} tip={EXTRA_SAID[ultra.id] ?? ultra.description} onFlip={(on) => onPick(switchExtra(ultra.id, on, before.current.level))} />}
    </>
  );
}

/**
  The levels as one round track: the stops stand from its start (the lowest) to its end (the highest), the round knob on the
  one it runs at. A press by a stop picks that level (its own again, the tool's default); a drag moves through the
  stops and picks on release. One focus stop: Left and Right change the level, Home and End go to the ends, Delete goes
  back to the tool's default, and Up and Down are left to the card, which walks its parts with them (rove).
  The fill is in the colour of the model's maker, else the app's accent, and runs on round the knob to end as a half circle just
  outside it. A dot stands at every level (the owner, 2026-12-25: nobody should have to guess the steps), white on the fill and
  grey past it, and pointing at one names it in the row above (`onPeek`). The fill and the knob are one element, always there, moved by transform alone (models.css), so the motion never jitters.
*/
function EffortSlider({ levels, shown, fallback, label, name, paint, dark, onPeek, onPick }: { levels: EffortInfo[]; shown: EffortShown; fallback?: string; label: string; name: string; paint?: string; /** The fill is a light colour, which a white dot is lost on. */ dark?: boolean; onPeek: (i: number | null) => void; onPick: (id: string) => void }) {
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
      data-bw={paint === BLACK_WHITE || undefined}
      data-dark={dark || undefined}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={n - 1}
      aria-valuenow={sliderNow(shown.at)}
      aria-valuetext={name}
      style={{ "--lc-pk-fill": p, ...(paint ? { "--lc-pk-paint": paint } : {}) } as CSSProperties}
      onKeyDown={keys}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const i = stopOfEvent(e);
        press.current = { from: i, moved: false };
        // A press moves the knob there with its slide; only a drag follows the pointer at once (data-drag).
        setDrag({ at: i, moved: false });
      }}
      onPointerLeave={() => press.current || onPeek(null)}
      onPointerMove={(e) => {
        const i = stopOfEvent(e);
        onPeek(i < 0 ? null : i);
        if (!press.current) return;
        if (i !== press.current.from) press.current.moved = true;
        setDrag({ at: i, moved: press.current.moved });
      }}
      onPointerUp={(e) => {
        const s = press.current;
        press.current = null;
        setDrag(null);
        // The row says the level held again, which a press on it may have made the tool's own.
        onPeek(null);
        if (!s) return;
        // Pressed and let go in one stop: a press, which takes back the level chosen there. Dragged: the stop let go in.
        const id = releaseStop(levels, shown, s.from, stopOfEvent(e), s.moved);
        if (id === undefined) return;
        setSent({ to: pickedStop(levels, id, fallback), from: shown.at });
        onPick(id);
      }}
      onPointerCancel={() => ((press.current = null), setDrag(null), onPeek(null))}
    >
      {levels.map((e, i) => (
        <span key={e.id} className="lc-pk-slide-stop" aria-hidden data-end={i === n - 1 ? "end" : i === 0 ? "start" : undefined} data-half={(n > 1 && (i === 0 || i === n - 1)) || undefined} style={{ "--lc-pk-at": fillOf(i, n) } as CSSProperties} title={stopTitle(e, i, shown, fallback)} />
      ))}
      {/* After the stops, so it is drawn over their ticks; moved, never resized, with the knob at its right end (models.css). */}
      <span className="lc-pk-slide-fill" aria-hidden>
        <span className="lc-pk-slide-knob" />
      </span>
      {/* Over the fill, one at each level's place; the knob stands on the one it runs at, which has none. */}
      {levels.map((e, i) => (
        <span key={e.id} className="lc-pk-slide-dot" aria-hidden data-on={i < at || undefined} data-under={i === at || undefined} style={{ "--lc-pk-at": fillOf(i, n) } as CSSProperties} />
      ))}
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

/**
  What goes with the model that runs, under the list (or among Fusion's rows): where it runs from, since in OpenCode that is who
  bills it (Zen, Go or OpenRouter). Of several sources the row opens them in the list's place; the only one is said, with nothing to press. Then its effort, where the place lets you choose it; and the switch for what its
  tool alone has. Fast billed extra opens what that means first, once a tool (`onSay`), before it is ever on.
*/
function ModelUnder({ row, effort, fast, onSources, onSay }: { row: Offered<ModelChoice>; effort?: EffortHook; fast?: FastHook; onSources: () => void; onSay: () => void }) {
  const providers = useTools();
  const told = useEngine((s) => s.settings.fastTold);
  const m = row.pick;
  const toolLabel = providers.find((p) => p.id === m.providerId)?.label ?? m.provider;
  const every = effortsFor(m.ref, providers);
  const list = effort?.leave ? every.list.filter((e) => !effort.leave!.includes(e.id)) : every.list;
  const quick = fast ? fastOf(m.ref, providers) : undefined;
  const on = Boolean(quick && fast!.on(m.ref));
  return (
    <>
      {row.offers.length > 1 && <CardRow icon={<I.layers size={16} />} title="Runs from" value={shortSource(sourceOf(m), toolLabel)} opens data-view="runs" aria-haspopup="true" aria-label={`Runs from ${sourceOf(m) || "Other"}. Change it`} onClick={onSources} />}
      {onlySource(row, providers) && (
        <div className="lc-row" data-still data-view="from" title={`${sourceOf(m)} is the only source ${toolLabel} has it from`}>
          <span className="lc-row-tick">
            <I.layers size={16} />
          </span>
          <span className="lc-row-t">
            <b>Runs from</b>
          </span>
          <span className="lc-row-end">
            <span className="lc-row-v">{shortSource(sourceOf(m), toolLabel)}</span>
          </span>
        </div>
      )}
      {effort && <EffortPart list={list} fallback={every.fallback} value={effort.of(m.ref)} held={effort.held?.(m.ref) ?? true} label={effort.label} say={effort.say} tool={toolLabel} of={m.ref} pair={effort.pair} brief={Boolean(quick)} onPick={(id) => effort.pick(m.ref, id)} />}
      {quick && <SwitchRow data-kind="fast" icon={<I.fast size={16} />} title="Fast" note={fastLine(quick)} on={on} disabled={Boolean(fast!.held)} tip={fast!.held ?? fastTip(quick, toolLabel)} onFlip={(next) => (next && quick.cost === "extra" && !told?.includes(m.providerId) ? onSay() : fast!.flip(m.ref, next))} />}
    </>
  );
}
/** Whether a model has one source and its tool names it: one that is the tool itself (Claude Code, Codex) says nothing the rail doesn't. */
const onlySource = (row: Offered<ModelChoice>, providers: ProviderInfo[]) => {
  const src = sourceOf(row.pick);
  return row.offers.length === 1 && src !== "" && src !== (providers.find((p) => p.id === row.pick.providerId)?.label ?? row.pick.provider);
};
/** The tool's faster way of running a model, as the tool said it; undefined where it lists none. */
export function fastOf(ref: string, providers: ProviderInfo[]): FastInfo | undefined {
  const { provider, model } = splitModel(ref);
  return providers.find((p) => p.id === provider)?.models.find((m) => m.id === model)?.fast;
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
  /** Its height where it fills a place of another's (a dialog, a menu's side); as a card of its own (`side`) it is picker.ts PICKER's. */
  height?: number;
  /** The card's height while Fusion is on, and how the card says what its rows need: the caller's, so every list the pair opens stands as tall and nothing jumps on the way. */
  tall?: { px: number; set: (px: number) => void };
  autoFocus?: boolean;
  /** A line under the picker, like why some models aren't in it. */
  foot?: ReactNode;
  /** Rows pinned under Find for picks that aren't a model (Automatic), given the rail's tool. */
  first?: ReactNode | ((tool: string) => ReactNode);
  /** Places at the rail's foot that open a list in the list's place (your agents); `open` opens on one. */
  places?: Place[];
  open?: string;
  /** The rail's entries past the tools (the Demo). */
  railExtras?: RailExtra[];
  /** The tool the rail opens on, when it isn't the one holding `value`. */
  startTool?: string;
  /** What a shift-click does, on each row's tooltip. */
  hint?: string;
  /** A line pinned under the list (who else gets the ask). */
  note?: ReactNode;
  /** The one card, with what goes with the model picked under its list (`"foot"`), or filling a dialog or a menu's side (false), with the list alone. */
  side?: "foot" | false;
  /** How hard a model works, where the place lets you choose it. */
  effort?: EffortHook;
  /** Fast, where the place's session can have it. */
  fast?: FastHook;
  /** Another source chosen for the model picked now: by default it is picked as any model is. */
  onSource?: (ref: string) => void;
  /** Fusion's pair while it runs: its rows, which the card opens on in the list's place. Given the way to the models that may lead, and what goes with the lead (its level, its switches). */
  details?: (lead: () => void, under: ReactNode) => ReactNode;
  /** A list of the caller's shown in the list's place, with its title and its way back. */
  inList?: InList;
  /** The whole card is a list opened from another (who helps in a pair): its title and way back stand over Find. */
  back?: { title: string; onBack: () => void };
  /** The card's last row, under Older versions: the caller's switch (Fusion's). */
  footEnd?: ReactNode;
  /** A row under the picked model's effort (the message box's "Just this once"). */
  detEnd?: ReactNode;
  /** A row the place won't pick, and the word at its end (the sidekick's, while Fusion is on). */
  refuse?: (ref: string) => string | undefined;
  /** The model the place says runs, when it isn't `value` (a session run by one of your agents, or moved by a usage limit): its level and switches show (picker.ts footOf). */
  runs?: string;
  /** A line over the list, given how many models and tools it offers (Who checks #131). */
  head?: (count: { models: number; tools: number }) => ReactNode;
  /** Rows pinned at the card's foot (Who checks' Specialist scan and Double-check, and its last line). */
  under?: ReactNode;
  /** Models the place never offers, left out of the list and of Find (a security model in Who checks, which runs only as its Specialist scan). */
  hide?: (ref: string, label: string) => boolean;
  /** A word the place says of a row, in grey before its tick (Who checks' Default). */
  endOf?: (ref: string) => string | undefined;
  /** Closes the place holding the picker (its Pop's close): Add a tool calls it before Settings opens over the app. */
  onClose?: () => void;
  /** The card itself, for a caller that puts the keyboard back on a row of its own in it. */
  box?: RefObject<HTMLDivElement | null>;
};

/**
  The picker, wherever a model is picked: the rail, and the list with (`side`) what goes with the model picked under it. Pressing a
  tool only changes which models are listed; the pick is a model, and what stands under the list is always about the pick, beside its
  own tool's models. A click picks and leaves the card open; whether a pick closes it is the caller's, by picker.ts pickCloses and
  pickSends. Keys: Up and Down walk the rows, Left goes to the rail, Right to what goes with the pick (Left or Escape there comes back
  to the row it left), Enter picks, a letter goes to Find, Escape steps back out of a list opened in place.
*/
export function ModelPicker({ value, also = [], onPick, only, height, tall, autoFocus, foot, first, places = [], open, railExtras = [], startTool, hint, note, side = false, effort, fast, onSource, details, inList, back, footEnd, detEnd, refuse, runs, head, under, hide, endOf, onClose, box }: Props) {
  const providers = useTools();
  const from = useContext(PickFrom);
  const showDemo = useEngine((s) => s.settings.showDemo === true);
  const { favs, star } = useStars();
  const { kept, keep } = useSources();
  // The model picked now runs from the source it was picked from, whatever is kept for the others: its row says that one (as Find's does).
  const offered = useOffered(value);
  const tools = useMemo(() => listed(providers, { from, showDemo, only }), [providers, from, only, showDemo]);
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
    With Fusion on (`details`) the card opens on the pair's own rows alone, with no list over them (the owner's note, 2026-12-23).
    Its Lead row or a tool on the rail shows the models to lead (`leading`), and a pick there comes back to the pair.
  */
  const [leading, setLeading] = useState(false);
  const paired = side === "foot" && details !== undefined;
  const form = paired && !leading && !view && !inList;
  // Narrowed to one source, a row is that source's; across all, one row a model however many sources offer it. The older
  // versions follow the switch too (picker.ts toolList).
  const listOf = (from: string | null) => toolList(toolModels, { source: from, sourceOf, merge: (list) => offered(list, tabOf), nameOf, makerOf: (m) => makerName(m.ref), legacy: (m) => Boolean(m.legacy), starred: (m) => favs.includes(m.ref) });
  const { all: rowsAll, rows, sections, older, isStarred, count } = listOf(stepped ? source : null);
  const tabOfModel = (ref: string) => {
    const m = models.find((x) => x.ref === ref);
    return m ? tabOf(m) : undefined;
  };
  const labelOf = (ref: string) => modelLabel(ref, providers);
  const rowOf = (ref: string) => offered(models.filter((m) => m.ref === ref || (tabOf(m) === tabOfModel(ref) && nameOf(m) === labelOf(ref))), tabOf).find((r) => r.offers.some((m) => m.ref === ref));
  const every = useMemo(() => everyModel(providers), [providers]);

  const find = useRef<HTMLInputElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const mid = useRef<HTMLElement>(null);
  const det = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  // The row the keyboard went under the list from, for Left and Escape there to come back to.
  const leftRow = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (autoFocus && !open) find.current?.focus({ preventScroll: true });
  }, []);

  const pickSource = (ref: string) => {
    const r = rowOf(ref);
    if (!r) return;
    const m = r.offers.find((x) => x.ref === ref)!;
    keep({ [r.key]: ref, [`last:${tabOf(m)}`]: sourceOf(m) });
    if (value && value !== ref && r.offers.some((m) => m.ref === value)) (onSource ?? ((x: string) => onPick(x, { shiftKey: false })))(ref);
  };
  // What stands under the list follows what runs (picker.ts footOf): the model the place says runs, else the one picked, with nothing
  // pointed at ever standing in; its row runs from the very id that runs, whatever source is kept for the model.
  const shownKey = side === "foot" ? footOf(value, runs) : null;
  const shownAt = shownKey ? (rowOf(shownKey) ?? (every.some((m) => m.ref === shownKey) ? { key: shownKey, pick: every.find((m) => m.ref === shownKey)!, offers: [every.find((m) => m.ref === shownKey)!] } : undefined)) : undefined;
  const shownRow = shownAt && { ...shownAt, pick: shownAt.offers.find((m) => m.ref === shownKey) ?? shownAt.pick };
  // Beside its own tool's models only: under another tool's list it would read as that list's.
  const shownHere = shownRow !== undefined && (form || (Boolean(tool) && (tabOfModel(shownRow.pick.ref) ?? shownRow.pick.providerId) === tool!.id));

  // Brought into sight in the list alone: a row at its end (Older versions) has the keyboard again as the list starts at its top.
  const refocus = (el: () => HTMLElement | null | undefined) =>
    requestAnimationFrame(() => {
      const to = el();
      to?.focus({ preventScroll: true });
      if (to && scroll.current?.contains(to)) to.scrollIntoView({ block: "nearest" });
    });
  const ROWS = ".lc-pk-scroll [data-rove]:not([data-back])";
  const pickedRow = () => mid.current?.querySelector<HTMLElement>(".lc-pk-scroll [data-rove][data-on]:not([data-back])");
  // What Fast costs is read with the keyboard on Not now, so a second Enter never turns on what is billed.
  const enter = (v: string) => (setView(v), setQuery(""), refocus(() => (v === "fast" ? mid.current?.querySelector<HTMLElement>('.lc-pk-acts [data-kind="ghost"]') : pickedRow()) ?? mid.current?.querySelector<HTMLElement>(ROWS)));
  const leave = () => {
    const was = view;
    setView("");
    refocus(() => mid.current?.querySelector<HTMLElement>(`[data-view="${was}"], [data-kind="${was}"]`) ?? rail.current?.querySelector<HTMLElement>(`[data-view="${was}"]`) ?? find.current);
  };
  // A list of the caller's open in the list's place goes first, so what was pressed is what shows.
  const pickTool = (id: string) => (leaveCallerList(inList), setToolId(id), setView(""), setQuery(""), setLeading(paired));
  /** From the pair's Lead row to the models of the tool that leads, and back to the pair with nothing changed. */
  const toLead = () => (home && setToolId(home), setLeading(true), refocus(() => pickedRow() ?? find.current));
  const toPair = () => (setLeading(false), setView(""), setQuery(""), refocus(() => mid.current?.querySelector<HTMLElement>('[data-view="lead"]')));
  const toRail = () => (rail.current?.querySelector<HTMLElement>("[aria-pressed='true']") ?? rail.current?.querySelector<HTMLElement>("button"))?.focus();
  const toList = () => (pickedRow() ?? mid.current?.querySelector<HTMLElement>(ROWS) ?? find.current)?.focus();
  /** Right from the list: the first control under it, remembering the row it came from. */
  const toFoot = (from: HTMLElement) => {
    const to = det.current?.querySelector<HTMLElement>("[data-rove]:not(:disabled)");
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
      else if (back) (e.preventDefault(), back.onBack());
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
    // Under the list Up and Down walk its controls; Left (which the slider takes for itself) comes back to the row it left.
    if (det.current?.contains(t)) {
      if (e.key === "ArrowLeft" && !typing) (e.preventDefault(), backFromFoot());
      else rove(e, det.current);
      return;
    }
    if (mid.current?.contains(t)) {
      if (e.key === "ArrowLeft" && !typing) (e.preventDefault(), toRail());
      else if (e.key === "ArrowRight" && !typing) {
        if (toFoot(t)) e.preventDefault();
      } else if (!typing && e.key.length === 1 && /\S/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) find.current?.focus();
      else rove(e, mid.current, det.current);
    }
  };

  // What the list shows (picker.ts listShown): when it is something else, it starts at its top. The long ones say there is more below by fading at their foot.
  const page = inList ? inList.title : form ? "pair" : view;
  const shownList = listShown({ tool: toolId, view, finding: Boolean(query.trim()), source, inList: inList?.title, pair: form });
  const [more, setMore] = useState(false);
  const measure = () => {
    const el = scroll.current;
    if (el) setMore(el.scrollHeight - el.clientHeight - el.scrollTop > 4);
  };
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [shownList]);
  useLayoutEffect(measure);
  // Fusion's rows are all in sight: the card is as tall as they need (a lead with Fast, or from several sources, has a row or two more), and
  // never lower than it always is. What stands round the scrolling part never changes with the height, so one look says it. A list of
  // the pair's own that needs more keeps it till the pair's rows are back; the lists of models only scroll.
  useLayoutEffect(() => {
    const el = scroll.current;
    const rows = el?.firstElementChild;
    const card = el?.closest<HTMLElement>(".lc-pk");
    if (!tall || !el || !card || !(rows instanceof HTMLElement) || !(form || (paired && inList))) return;
    const px = pairTall(card.offsetHeight - el.offsetHeight + rows.offsetHeight, form ? undefined : tall.px);
    if (px !== tall.px) tall.set(px);
  });
  // A row that comes under the list (Just this once, as a pick makes it mean something) never hides the model just picked.
  const extraRow = Boolean(detEnd);
  useLayoutEffect(() => {
    if (extraRow) pickedRow()?.scrollIntoView({ block: "nearest" });
  }, [extraRow]);
  // What stands in the list's place, when it isn't a tool's models (which fade in by themselves, .lc-pk-fade): a list opened there or left fades in, its head with it.
  const pageWas = useRef(page);
  useLayoutEffect(() => {
    if (pageWas.current === page) return;
    pageWas.current = page;
    freshen(mid.current?.querySelectorAll(":scope > .lc-pk-top, :scope > .lc-pk-scroll > :not(.lc-pk-fade)") ?? []);
  }, [page]);

  // A star pressed by a key: its row is drawn anew under Starred, or back among its maker's, and the keyboard goes on its star there. One
  // that left the list shown (an older version, starred) leaves it on the list's first row.
  const starring = useRef<string | null>(null);
  useLayoutEffect(() => {
    const name = starring.current;
    if (name === null) return;
    starring.current = null;
    if (mid.current?.contains(document.activeElement)) return;
    const row = [...(mid.current?.querySelectorAll<HTMLElement>(".lc-pk-mrow[data-model]") ?? [])].find((x) => x.dataset.model === name);
    const to = row?.querySelector<HTMLElement>(".lc-pk-star") ?? mid.current?.querySelector<HTMLElement>(ROWS) ?? mid.current?.querySelector<HTMLElement>("[data-rove]");
    to?.focus({ preventScroll: true });
    to?.scrollIntoView({ block: "nearest" });
    // By what is starred and not by the list itself, which is a new one each time while nothing is.
  }, [favs.join("\n")]);

  if (!tools.length && !railExtras.length) return <p className="lc-pk-say">No tool is signed in yet. Settings › Agent tools connects one.</p>;
  /** Why a tool's rows are grey, where they are. */
  const offLine = (id: string) => ((off) => (off?.picks ? undefined : off?.line))(from?.off(id));
  const row = (r: Offered<ModelChoice>) => (
    <ModelRow
      key={r.key}
      model={r.pick.ref}
      label={nameOf(r.pick)}
      on={Boolean(value && r.offers.some((m) => m.ref === value))}
      also={r.offers.some((m) => also.includes(m.ref))}
      tip={[r.pick.description, hint].filter(Boolean).join(". ") || undefined}
      refused={refuse ? r.offers.map((m) => refuse(m.ref)).find(Boolean) : undefined}
      off={offLine(r.pick.providerId)}
      end={endOf ? r.offers.map((m) => endOf(m.ref)).find(Boolean) : undefined}
      star={{ on: isStarred(r), toggle: (byKey) => ((starring.current = byKey ? nameOf(r.pick) : null), star((rowsAll.find((x) => x.key === r.key) ?? r).offers.map((x) => x.ref))) }}
      // With Fusion on a pick is a new lead: back on the pair with it, the card still open.
      onPick={(ref, how) => (onPick(ref, { ...how, again: Boolean(value && r.offers.some((m) => m.ref === value)) }), paired && toPair())}
    />
  );
  const placeOpen = places.find((p) => p.id === view);
  const sourceName = (s: string | null) => (s === null ? "All" : tool ? shortSource(s, tool.label) : s || "Other");
  const level = shownRow && <ModelUnder row={shownRow} effort={effort} fast={fast} onSources={() => enter("runs")} onSay={() => enter("fast")} />;
  // Fast billed extra, said before it is ever on: kept as said first (Settings.fastTold), since the engine sends none until it is.
  const sayFast = view === "fast" && shownRow ? shownRow.pick : undefined;
  const turnFast = () => {
    if (!sayFast) return;
    const told = getState().settings.fastTold ?? [];
    void rpc("settings.save", { fastTold: [...told.filter((x) => x !== sayFast.providerId), sayFast.providerId] })
      .then(() => fast?.flip(sayFast.ref, true))
      .catch((e) => toast.error(String(e?.message ?? e)));
    leave();
  };
  // The lists opened in the list's place, each with a way back on top.
  const opened: { title: string; onBack: () => void; body: ReactNode } | undefined = inList
    ? inList
    : view === "runs" && shownRow
      ? {
          title: "Runs from",
          onBack: leave,
          body: (
            <div role="radiogroup" aria-label="Where it runs from">
              {shownRow.offers.map((x) => (
                <CardRow key={x.ref} role="radio" aria-checked={x.ref === shownRow.pick.ref} icon={<ModelMark kind={sourceMarkOf(sourceOf(x))} size={16} />} title={sourceOf(x) || "Other"} on={x.ref === shownRow.pick.ref} onClick={() => (pickSource(x.ref), leave())} />
              ))}
            </div>
          ),
        }
      : view === "sources" && tool
        ? {
            title: "Sources",
            onBack: leave,
            body: (
              <div role="radiogroup" aria-label="Where a model comes from">
                {[null, ...sources].map((s) => (
                  <CardRow key={s ?? "\u0000all"} role="radio" aria-checked={source === s} icon={<ModelMark kind={s === null ? railMarkOf(tool.id) : sourceMarkOf(s)} size={16} />} title={sourceName(s)} value={listOf(s).count} on={source === s} tip={s === null ? `Every source ${tool.label} has` : s || undefined} onClick={() => (setSource(s), leave())} />
                ))}
              </div>
            ),
          }
        : view === "older"
          ? { title: "Older versions", onBack: leave, body: older.map(row) }
          : sayFast
            ? {
                title: "Fast is billed extra",
                onBack: leave,
                body: (
                  <div className="lc-pk-told">
                    {fastSaid(familyOf(sayFast.providerId) === "claude").map((x) => (
                      <p key={x}>{x}</p>
                    ))}
                    <div className="lc-pk-acts">
                      <button type="button" className="lc-btn" data-size="sm" data-kind="accent" data-rove onClick={turnFast}>
                        Turn on Fast
                      </button>
                      <button type="button" className="lc-btn" data-size="sm" data-kind="ghost" data-rove onClick={leave}>
                        Not now
                      </button>
                    </div>
                  </div>
                ),
              }
            : undefined;
  const olderRow = older.length > 0 && <CardRow icon={<I.clock size={16} />} title="Older versions" value={older.length} opens data-view="older" aria-haspopup="true" aria-label={`Older versions: ${older.length}`} onClick={() => enter("older")} />;
  const olderIn = olderInList(stepped, rows.length - older.length);
  let body: ReactNode;
  if (opened) body = opened.body;
  else if (form) body = <div className="lc-fc-pair" role="group" aria-label="Fusion">{details!(toLead, level)}</div>;
  // A place on the rail (your agents) is its own short list: the rail is its way back, so it draws none of its own.
  else if (placeOpen) body = placeOpen.body;
  else if (query.trim()) body = <ModelSearch query={query} keysFrom={find} value={value} also={also} only={only} hint={hint} refuse={refuse} hide={hide} onPick={(ref, how) => (onPick(ref, how), paired && toPair())} />;
  else if (extra) body = extra.body;
  else if (tool)
    body = (
      <div key={tool.id} className="lc-pk-fade" role="group" aria-label={source === null ? `${tool.label}'s models` : `${tool.label}'s models from ${shortSource(source, tool.label)}`}>
        {/* The starred under their name and a line after them; then one maker's after another, with no name and no line between (picker.ts sectionsOf). */}
        {sections.map((s, i) => (
          <Fragment key={`${s.kind}:${s.label}:${i}`}>
            {s.kind === "starred" && <div className="lc-pk-lab">Starred</div>}
            {s.items.map(row)}
            {s.kind === "starred" && sections.length > 1 && <Sep />}
          </Fragment>
        ))}
        {/* One that runs nothing where the pick is for has its reason over the list already. */}
        {rows.length === 0 && !from?.off(tool.id) && <p className="lc-pk-say">This tool reported no models.</p>}
        {olderIn && olderRow}
      </div>
    );
  // The way back on top, for a list opened in place and for the models of a pair's lead or its sidekick (the caller's `back`).
  const over = opened ?? (paired && leading ? { title: "Who leads", onBack: toPair } : back);
  // Find goes away only where there is nothing to find among: a list opened in place, a place's, the pair's rows.
  const finds = !opened && !placeOpen && !form;
  const pinned = typeof first === "function" ? first(tool?.id ?? toolId) : first;
  // On the tool's own list, and nowhere else: what goes with the pick, the older versions and the caller's rows.
  const plain = finds && !query.trim();
  // A model with no source to name, no levels and no switch has nothing to say there, and no line for it either.
  const says = shownRow && (shownRow.offers.length > 1 || onlySource(shownRow, providers) || (effort && effortsFor(shownRow.pick.ref, providers).list.some((e) => !effort.leave?.includes(e.id))) || (fast && fastOf(shownRow.pick.ref, providers)));
  const under1 = side === "foot" && plain && !extra && shownHere && says && level;
  const olderFoot = plain && !extra && !olderIn;
  const counted = head ? { models: offered(models, tabOf).length, tools: tools.length } : undefined;
  return (
    <div ref={box} className="lc-pk" data-side={side || undefined} data-least={side ? "all" : undefined} style={{ "--lc-pk-h": `${side ? (tall?.px ?? PICKER.height) : (height ?? PICKER.height - 10)}px` } as CSSProperties} onKeyDown={keys}>
      {/* While a place's list or the pair's rows are open no tool is pressed: the rail says what the list shows. */}
      <ToolRail tools={tools} extras={railExtras} places={places} on={placeOpen || form || inList ? "" : extra ? extra.id : (tool?.id ?? "")} open={view} rail={rail} onPick={pickTool} onPlace={(id) => (leaveCallerList(inList), view === id ? leave() : enter(id))} onClose={onClose} />
      <section ref={mid} className="lc-pk-mid" aria-label="Models">
        {counted && head!(counted)}
        {over && (
          <div className="lc-pk-top">
            <BackRow name={over.title} onBack={over.onBack} />
            <Sep />
          </div>
        )}
        {placeOpen && (
          <div className="lc-pk-top">
            <div className="lc-pk-lab" data-head>{placeOpen.label}</div>
            <Sep />
          </div>
        )}
        {finds && (
          <div className="lc-pk-top">
            <FindField value={query} onChange={(q) => (setQuery(q), q && setView(""))} field={find} label={over ? "Find a model" : stepped ? "Find" : tool ? `Find in ${tool.label.replace(/ CLI$/, "")}` : "Find a model"} autoFocus>
              {plain && tool && stepped && (
                <button type="button" className="lc-pk-chip l-focus" data-view="sources" aria-haspopup="true" aria-label={`Where a model comes from: ${source === null ? "all sources" : sourceName(source)}. Change it`} title={source === null ? `Every source ${tool.label} has` : source || "Other"} onClick={() => enter("sources")}>
                  <span>{sourceChip(source === null ? null : sourceName(source), count)}</span>
                  <I.chevD size={10} />
                </button>
              )}
            </FindField>
            <Sep />
          </div>
        )}
        {pinned && plain && (
          <div className="lc-pk-pin">
            {pinned}
            <Sep />
          </div>
        )}
        <div ref={scroll} className="lc-pk-scroll" data-more={more || undefined} onScroll={measure}>
          {body}
        </div>
        {note && plain && <div className="lc-pk-note">{note}</div>}
        {(under1 || (detEnd && plain && !paired)) && (
          <div ref={det} className="lc-pk-det" role="group" aria-label={shownRow ? nameOf(shownRow.pick) : undefined}>
            {/* What it holds fades in afresh when the pick turns to another model. */}
            <div key={shownRow?.key ?? ""} className="lc-pk-fade">
              <Sep />
              {under1}
            </div>
            {detEnd}
          </div>
        )}
        {((olderFoot && olderRow) || (footEnd && (plain || form) && !over)) && (
          <div className="lc-pk-foot">
            <Sep />
            {olderFoot && olderRow}
            {!over && footEnd}
          </div>
        )}
        {under && !opened && !form && (
          <div className="lc-pk-foot">
            <Sep />
            {under}
          </div>
        )}
      </section>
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
        <CardRow key={c.id} icon={c.icon} title={c.title} value={c.note} on={value === c.id} aria-pressed={value === c.id} disabled={c.disabled} tip={c.note} aria-label={c.note ? `${c.title}, ${c.note}` : c.title} onClick={() => onPick(c.id)} />
      ))}
    </>
  );
}

/**
  A model as a chip that opens the picker, the one card. `choices` are pinned under Find
  for picks that aren't a model ("Automatic", "Fusion"); `value` is then one of their ids or a model ref. A choice pinned
  closes the picker; a model picked by a click leaves it open (picker.ts pickCloses).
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
              <ModelName>{model?.label ?? value.slice(value.indexOf(":") + 1)}</ModelName>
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
  const tool = providers.find((p) => modelRef?.startsWith(`${p.id}:`))?.label;
  const shown = effortIn(list, value, fallback);
  const level = list.find((e) => e.id === shown);
  const name = level ? levelName(level.label) : list.length ? "Its own default" : "No effort levels";
  return (
    // One with no levels says why on the chip itself, which opens nothing.
    <Pop label={`${label}: ${name}. Change it`} align={align} triggerClass={triggerClass} disabled={!list.length} triggerAttrs={list.length ? undefined : { title: noLevels(tool, all.said) }} trigger={
        <>
          <span className="lc-ctl-label">{name}</span>
          <I.chevD size={12} />
        </>
      }
    >
      {() => (
        <div className="lc-pk-only" onKeyDown={rove}>
          {/* Left open after a pick: the slider's Left and Right and the switch change it a step at a time. */}
          {/* The stored word, not `shown`: resolved, "" would come in as the tool's default and read as chosen. */}
          <EffortPart list={list} fallback={fallback} value={value} held={held} say={label} tool={tool} of={modelRef} onPick={onChange} />
        </div>
      )}
    </Pop>
  );
}
