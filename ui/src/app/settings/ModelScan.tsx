/*
  Finding a service's models (Settings › Agent tools): a row that asks the service for its list, and under it the list, each model with a tick that
  has it or not. The same on a service's own page, where a tick is saved at once, and on the page that adds one. A model the list lacks is typed in
  the list's last line. Which rows there are and in what order is model-picks.ts. A model says the effort levels it takes there, where they are known.
*/
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { hostedNames, type EffortInfo, type ListedModel } from "@contracts";
import { RpcError } from "../engine";
import { I, ModelMark } from "../icons";
import { levelName, markOf } from "../model";
import { takeFocus, Unfold } from "../ui";
import { FindField } from "./FindField";
import { hasNoList, rowsOfPicks, typedIds, type PickRows } from "./model-picks.ts";
import { ActionRow, SmallButton } from "./parts";

/** From how many models a list gets a Find field. */
export const FINDS_FROM = 8;

/** Where a scan stands. `bad` is why the last one failed, `none` that the service has no list to give, and `shown` that one has ended: what is under the row stays open from then on. */
export type Scan = { busy: boolean; ids: string[] | null; /** The effort levels of those that are known to take some. */ efforts?: Record<string, EffortInfo[]>; bad?: string; none?: boolean; shown?: boolean };
const NOT_YET: Scan = { busy: false, ids: null };
/** A model's effort levels as a line of words: "Low, High, Max". */
export const levelsLine = (efforts: readonly EffortInfo[]) => efforts.map((l) => levelName(l.label)).join(", ");
export function useScan() {
  const [now, setNow] = useState<Scan>(NOT_YET);
  // Only the last one asked for counts: a slow answer from the service picked before it is nobody's.
  const nth = useRef(0);
  const scan = async (ask: () => Promise<ListedModel[]>) => {
    const n = ++nth.current;
    // Asked again, what the last one failed with no longer holds.
    setNow((was) => ({ ...was, busy: true, bad: undefined }));
    const next: Scan = await ask().then(
      (all) => ({ busy: false, ids: all.map((m) => m.id), efforts: Object.fromEntries(all.flatMap((m) => (m.efforts?.length ? [[m.id, m.efforts]] : []))), none: !all.length }),
      // What it listed before stays to pick from.
      (e: unknown) => ({ busy: false, ids: null, bad: e instanceof Error ? e.message : String(e), none: hasNoList(e instanceof RpcError ? e.said : String(e)) }),
    );
    if (n === nth.current) setNow((was) => ({ ...next, ids: next.ids ?? was.ids, efforts: next.ids ? next.efforts : was.efforts, shown: true }));
  };
  const forget = () => (nth.current++, setNow(NOT_YET));
  return { ...now, scan, forget };
}

/** The row that asks, and what it lists unrolled under it. `whose` is the service's name, or nothing while it has none yet; `off` is on while there is nothing to ask yet; with `early` the list is there before it was ever asked, for a service that names models of its own. */
export function ModelScan({ title, whose, scan, off, early, onScan, have, only, mark, onTick, onType }: { title: string; whose: string; scan: Scan; off?: boolean; early?: boolean; onScan: () => void; have: readonly string[]; /** The one that can't be taken away: a service needs a model. */ only?: string; /** What a model's mark is read from. */ mark: string; onTick: (id: string, on: boolean) => void; onType: (ids: string[]) => void }) {
  const line = scan.bad ? (
    <span className="lc-st-whole" role="alert" data-tone="warn">
      {scan.bad}
    </span>
  ) : scan.none ? (
    "It doesn’t list its models."
  ) : scan.ids ? (
    scan.ids.length === 1 ? "It lists 1 model." : `It lists ${scan.ids.length} models.`
  ) : whose ? (
    `See what ${whose} has.`
  ) : (
    "Give its address first."
  );
  return (
    <>
      <ActionRow title={title} note={line} action={scan.busy ? "Scanning" : scan.shown ? "Scan again" : "Scan"} busy={scan.busy} disabled={off || scan.busy} onAct={onScan} />
      <Unfold open={Boolean(scan.shown || early)} className="lc-st-unfold">
        <Picks listed={scan.ids} efforts={scan.efforts} have={have} only={only} mark={mark} whose={whose} typing={Boolean(scan.none)} onTick={onTick} onType={onType} />
      </Unfold>
    </>
  );
}

/** What a service lists, each with its tick, those you have first. Past a few screens of them it scrolls in its own box. */
function Picks({ listed, efforts, have, only, mark, whose, typing, onTick, onType }: { listed: string[] | null; efforts?: Record<string, EffortInfo[]>; have: readonly string[]; only?: string; mark: string; whose: string; typing: boolean; onTick: (id: string, on: boolean) => void; onType: (ids: string[]) => void }) {
  const [query, setQuery] = useState("");
  const kept = useRef<PickRows | null>(null);
  const rows = (kept.current = rowsOfPicks(kept.current, have, listed)).ids;
  const names = useMemo(() => hostedNames(rows), [rows]);
  const has = new Set(have);
  const q = query.trim().toLowerCase();
  const shown = rows.map((id, i) => ({ id, name: names[i] })).filter((m) => !q || `${m.name} ${m.id}`.toLowerCase().includes(q));
  const box = useRef<HTMLDivElement>(null);
  // The rows over it on the page come and go with a tick. The page scrolls by as much, so the list stays under the pointer and the next press lands on what it was meant for.
  const stood = useRef<number | null>(null);
  const tick = useRef(onTick);
  tick.current = onTick;
  const press = useCallback((id: string, on: boolean) => {
    stood.current = box.current?.getBoundingClientRect().top ?? null;
    tick.current(id, on);
  }, []);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (stood.current !== null) {
      const by = el.getBoundingClientRect().top - stood.current;
      const page = el.closest(".lc-st-scroll");
      if (by && page) page.scrollTop += by;
      stood.current = null;
    }
    // One stop for Tab, and the arrows walk the rest: four hundred stops would lie between the list and what is under it.
    const all = [...el.querySelectorAll<HTMLElement>("[data-pick]")];
    const stop = all.find((x) => x === document.activeElement) ?? all[0];
    for (const x of all) x.tabIndex = x === stop ? 0 : -1;
  });
  const walk = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-pick]")];
    const at = all.indexOf(e.target as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    const to = all[e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : Math.min(all.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)))];
    all[at].tabIndex = -1;
    to.tabIndex = 0;
    to.focus();
  };
  return (
    <div className="lc-picks">
      {rows.length >= FINDS_FROM && <FindField value={query} onChange={setQuery} placeholder="Find a model" label={`Find a model of ${whose}`} />}
      {rows.length > 0 && (
        <div ref={box} className="lc-picks-box" role="group" aria-label={`Models of ${whose}`} onKeyDown={walk}>
          {shown.map((m) => (
            <Pick key={m.id} id={m.id} name={m.name} levels={efforts?.[m.id] && levelsLine(efforts[m.id])} mark={mark} on={has.has(m.id)} held={m.id === only} onPress={press} />
          ))}
          {!shown.length && <p className="lc-picks-none">No model by that name</p>}
        </div>
      )}
      <TypeOne key={String(typing)} open={typing} have={has} onType={(ids) => (setQuery(""), box.current?.scrollTo({ top: 0 }), onType(ids))} />
    </div>
  );
}

/** One model: its mark, its name, its long id where that says more, its effort levels and the tick. A press anywhere on it ticks it. */
const Pick = memo(function Pick({ id, name, levels, mark, on, held, onPress }: { id: string; name: string; levels?: string; mark: string; on: boolean; held: boolean; onPress: (id: string, on: boolean) => void }) {
  return (
    <button type="button" role="checkbox" className="lc-picks-row l-focus" data-pick aria-checked={on} aria-disabled={held || undefined} title={held ? "It needs one model. Tick another first." : undefined} onClick={() => !held && onPress(id, !on)}>
      <span className="lc-picks-m">
        <ModelMark kind={markOf(`${mark}:${id}`)} size={16} />
      </span>
      <b>{name}</b>
      {name !== id && <small>{id}</small>}
      {levels && <span className="lc-picks-lv" title={`Effort: ${levels}`}>{levels}</span>}
      <span className="lc-pane-check" aria-checked={on} aria-hidden>
        <I.check size={12} />
      </span>
    </button>
  );
});

/** The list's last line: a model it lacks, by its id. A press turns it into the field; Enter adds, Escape puts the line back. `open` for a service with no list, whose models are all typed. */
function TypeOne({ open: from, have, onType }: { open: boolean; have: ReadonlySet<string>; onType: (ids: string[]) => void }) {
  const [open, setOpen] = useState(from);
  const [text, setText] = useState("");
  const field = useRef<HTMLInputElement | null>(null);
  const meet = useCallback((el: HTMLInputElement | null) => ((field.current = el), takeFocus(el)), []);
  const line = useRef<HTMLButtonElement>(null);
  const [left, setLeft] = useState(false);
  useLayoutEffect(() => {
    if (left) (line.current?.focus({ preventScroll: true }), setLeft(false));
  }, [left]);
  const ids = typedIds(text).filter((m) => !have.has(m));
  const add = () => {
    if (!ids.length) return;
    onType(ids);
    setText("");
    field.current?.focus({ preventScroll: true });
  };
  if (!open)
    return (
      <button ref={line} type="button" className="lc-picks-type l-focus" onClick={() => setOpen(true)}>
        <span className="lc-picks-m">
          <I.plus size={16} />
        </span>
        Type a model id
      </button>
    );
  return (
    <div className="lc-picks-type">
      <input
        className="lc-input lc-mono"
        ref={meet}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) return void (e.preventDefault(), add());
          if (e.key !== "Escape") return;
          e.preventDefault();
          setText("");
          if (!from) (setOpen(false), setLeft(true));
        }}
        placeholder="Model id"
        aria-label="Model id"
        autoComplete="off"
        spellCheck={false}
      />
      <SmallButton disabled={!ids.length} onClick={add}>
        Add
      </SmallButton>
    </div>
  );
}
