/*
  Search, ⌘K, over any page: one field that finds a session, a word said in a session or in a bot's chat, a file, or something to
  do, and Enter opens or does it. What the app itself knows (sessions, commands, bots, projects) answers as you type; words in
  messages and files come from the engine (engine/src/search.ts) a moment after, each kind under its own name and in one order
  (search-rules.ts). Work that is ready to land is among the things to do, as Land in its session: listed only when the engine says
  it can land now, and checked by it again as you press.

  It wears the command menu's look (models.css .l-cmd), but is its own part: that one orders groups by how well a row's letters
  match and holds what is typed to itself, so neither the order here nor the engine's answers could be had from it.
*/
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { FileHit, MessageHit, RpcResult, Thread } from "@contracts";
import { botsShown, IMPORT_NAMES } from "@contracts";
import { feedback } from "@liner/lib/feedback";
import { toast } from "@liner/components/toast/toast";
import "@liner/pro/command-menu/command-menu.css";
import { BotFace } from "./bots/Face";
import { serverName } from "./bots/server-words";
import { botById } from "./bots/words";
import { rpc, useEngine } from "./engine";
import { I, ModelMark } from "./icons";
import { IMPORT_MARK } from "./import-words.ts";
import { usePlaces } from "./Imported";
import { openImported, useImports } from "./imported-store";
import { heldAlone, JUMP_WAIT, keepsHints } from "./jump-keys.ts";
import { askSpot } from "./message-spot.ts";
import { agentOf, plural } from "./model";
import * as os from "./os";
import { enterRuns, laid, shown, startAt, stillHold, type Findable } from "./search-rules.ts";
import { readyToLand } from "./side-folders.ts";
import { SessionMark } from "./SideList";
import "./search.css";

export type SearchItem = Findable & {
  /** Drawn only for a row that shows: a long list has thousands that don't. */
  icon?: ReactNode | (() => ReactNode);
  /** Grey words at the row's end: where it is. `face`: the bot whose work it is, before them. */
  hint?: string;
  face?: string;
  /** A command's keys, at its end while ⌘ is held. */
  shortcut?: string[];
  /** A page of its own that picking it opens. */
  items?: Omit<SearchItem, "group">[];
  onSelect?: () => void;
  /** ⌘↵: opens it beside the session on screen. */
  onBeside?: () => void;
  keepOpen?: boolean;
};

export type SearchProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Things to do, bots and projects (App.tsx), after the sessions. */
  items: SearchItem[];
  /** Only `items`, for picking the session to open beside another. */
  only?: boolean;
  placeholder: string;
  /** The session on screen: not among the recent ones, since you are in it. */
  here?: string;
  onSession: (id: string) => void;
  onBeside?: (id: string) => void;
  onFile: (projectId: string, path: string) => void;
};

/** How many sessions show before anything is typed: the newest, then more under Sessions. */
const RECENT = 5;
const MORE = 20;
const NONE: SearchItem[] = [];

/** A session's row, as the list beside the rail has it: its sign, its title, then the face of the bot that is on it and its project. Who works on it is still found by its name. */
export const sessionRow = (t: Thread, project: string | undefined, agent: string): SearchItem => ({
  id: `t-${t.id}`,
  label: t.title || "New session",
  group: "Sessions",
  icon: () => <SessionMark t={t} />,
  hint: [t.security ? "Security" : undefined, project].filter(Boolean).join(" · "),
  face: t.work && !t.work.helper ? t.work.botId : undefined,
  keywords: [agent],
});
/** The sessions the search looks through: all of them once something is typed, else the newest. */
function useSessions(open: boolean, typed: boolean, here: string | undefined, onSession: (id: string) => void, onBeside: ((id: string) => void) | undefined): SearchItem[] {
  const threads = useEngine((s) => (open ? s.threads : null));
  const projects = useEngine((s) => s.projects);
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const imported = useImports().sessions;
  const placeOf = usePlaces();
  return useMemo(() => {
    if (!threads) return NONE;
    const names = new Map(projects.map((p) => [p.id, p.name]));
    const row = (t: Thread, group: string): SearchItem => ({
      ...sessionRow(t, names.get(t.projectId), agentOf(t.agent, agents, providers).name),
      group,
      onSelect: () => onSession(t.id),
      onBeside: onBeside && !t.security && t.id !== here ? () => onBeside(t.id) : undefined,
    });
    // Those brought in from other tools are found by what is typed, by their tool's name too, and never among the recent ones. One opened there and not written in is its row in that list.
    const brought = !typed ? NONE : imported.map((x): SearchItem => ({ id: `in-${x.key}`, label: x.title, group: "Sessions", icon: () => <ModelMark kind={IMPORT_MARK[x.source]} size={16} />, hint: `Imported · ${placeOf(x.path).name}`, keywords: [IMPORT_NAMES[x.source]], onSelect: () => void openImported(x.key).then((t) => t && onSession(t.id)) }));
    const live = threads.filter((t) => !t.archived && !t.imported).sort((a, b) => b.updatedAt - a.updatedAt);
    const own = live.filter((t) => !t.security);
    const security = live.filter((t) => t.security);
    // Once you type, a session that matches is under Sessions, wherever it was.
    if (typed) return [...own.map((t) => row(t, "Sessions")), ...brought, ...security.map((t) => row(t, "Security sessions"))];
    const recent = own.filter((t) => t.id !== here).slice(0, RECENT);
    return [...recent.map((t) => row(t, "Recent sessions")), ...own.filter((t) => !recent.includes(t)).slice(0, MORE).map((t) => row(t, "Sessions")), ...security.slice(0, RECENT).map((t) => row(t, "Security sessions"))];
  }, [threads, projects, agents, providers, typed, here, imported, placeOf]);
}

/** Work that can land now, asked of the engine as the search opens: "Land “Add a week view”". */
function useLand(open: boolean): SearchItem[] {
  const ready = useEngine((s) => (open ? s.threads.filter((t) => readyToLand(t) && t.worktree && !t.archived && t.status !== "running").sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 8).map((t) => `${t.id}:${t.turns}`).join(" ") : ""));
  const threads = useEngine((s) => (ready ? s.threads : null));
  const server = useEngine((s) => serverName(s));
  const [can, setCan] = useState<Record<string, RpcResult<"bots.landing">>>({});
  useEffect(() => {
    setCan({});
    if (!ready) return;
    let live = true;
    for (const key of ready.split(" ")) {
      const id = key.slice(0, key.lastIndexOf(":"));
      const taskId = threads?.find((t) => t.id === id)?.work?.taskId;
      if (taskId) void rpc("bots.landing", { taskId }).then((l) => live && l.can && l.files > 0 && setCan((was) => ({ ...was, [id]: l })), () => {});
    }
    return () => void (live = false);
  }, [ready]);
  return useMemo(
    () =>
      Object.entries(can).flatMap(([id, l]) => {
        const t = threads?.find((x) => x.id === id);
        const taskId = t?.work?.taskId;
        if (!t || !taskId) return [];
        const land = () =>
          void rpc("bots.land", { taskId }).then(
            (r) => toast.success(server ? `Pushed the branch of “${t.title}”` : `Landed “${t.title}”`, { description: `${plural(r.files, "file")}${r.onto ? ` on ${r.onto}` : ""}` }),
            (e: Error) => toast.error(`“${t.title}” didn't land`, { description: e.message }),
          );
        return [{ id: `land-${id}`, label: server ? `Push the branch of “${t.title}”` : `Land “${t.title}”`, group: "Do", care: true, icon: <I.merge size={16} />, hint: server ? plural(l.files, "file") : l.onto ? `On ${l.onto}` : "", onSelect: land }];
      }),
    [can, threads, server],
  );
}

type Found = { messages: MessageHit[]; files: FileHit[] };
const NOTHING: Found = { messages: [], files: [] };
/** What the engine finds for the words, asked a moment after you stop typing, and again while it says it hasn't read everything yet. */
function useFound(q: string, on: boolean): Found & { looking: boolean } {
  const [found, setFound] = useState<Found>(NOTHING);
  const [looking, setLooking] = useState(false);
  const asks = on && q.length > 1;
  useEffect(() => {
    if (!asks) return void (setFound(NOTHING), setLooking(false));
    let live = true;
    let timer = 0;
    // Until the answer comes, what was found before stays where it still holds the words.
    setFound((was) => ({ messages: stillHold(was.messages, (m) => m.snippet, q), files: stillHold(was.files, (f) => f.path, q) }));
    setLooking(true);
    const left = new Set(["messages", "files"]);
    const ask = <K extends "messages" | "files">(what: K, tries: number) =>
      void rpc(`search.${what}`, { query: q }).then(
        (r) => {
          if (!live) return;
          const { hits, more } = r as { hits: Found[K]; more?: true };
          setFound((was) => ({ ...was, [what]: hits }));
          if (more && tries < 100) return void window.setTimeout(() => live && ask(what, tries + 1), 250);
          left.delete(what);
          if (!left.size) setLooking(false);
        },
        () => live && (left.delete(what), !left.size && setLooking(false)),
      );
    timer = window.setTimeout(() => (ask("messages", 0), ask("files", 0)), 90);
    return () => ((live = false), clearTimeout(timer));
  }, [q, asks]);
  return { ...found, looking };
}

/** Whether ⌘ (Ctrl off a Mac) is held alone, a moment after it went down: the commands' keys show only then, as every hint in the window does (jump-hints.ts). */
function useHeld(on: boolean) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!on) return setHeld(false);
    let timer = 0;
    const off = () => (clearTimeout(timer), (timer = 0), setHeld(false));
    const down = (e: KeyboardEvent) => {
      if (!heldAlone(e, os.macKeys) || !keepsHints(e.key)) return off();
      if (!timer && !e.repeat) timer = window.setTimeout(() => setHeld(true), JUMP_WAIT);
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", off, true);
    window.addEventListener("blur", off);
    return () => {
      off();
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", off, true);
      window.removeEventListener("blur", off);
    };
  }, [on]);
  return held;
}

/** A row's name with the letters that matched in a heavier hand. */
function Name({ text, hits }: { text: string; hits: number[] }) {
  if (!hits.length) return <>{text}</>;
  const at = new Set(hits);
  const out: ReactNode[] = [];
  let run = "";
  let marked = false;
  const end = (k: number) => {
    if (run) out.push(marked ? <mark key={k}>{run}</mark> : <Fragment key={k}>{run}</Fragment>);
    run = "";
  };
  for (let i = 0; i < text.length; i++) {
    if (at.has(i) !== marked) (end(i), (marked = !marked));
    run += text[i];
  }
  end(text.length);
  return <>{out}</>;
}

export function Search({ open, onOpenChange, items, only, placeholder, here, onSession, onBeside, onFile }: SearchProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const [pages, setPages] = useState<{ title: string; items: SearchItem[] }[]>([]);
  // The row picked, by its id: rows that come in from the engine never move it off what you were on.
  const [picked, setPicked] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [listH, setListH] = useState<number | null>(null);
  const [hl, setHl] = useState<{ y: number; h: number } | null>(null);
  const byPointer = useRef(false);
  const justOpened = useRef(false);
  // The row the arrows took you to: the only one of those that change something which Enter runs.
  const [moved, setMoved] = useState<string | null>(null);
  const held = useHeld(open);
  const page = pages.at(-1);
  const q = query.trim();

  const projects = useEngine((s) => s.projects);
  const bots = useEngine((s) => s.bots);
  // Switched off in Settings › Bots, what was said in bots' chats isn't found here either.
  const showBots = useEngine((s) => botsShown(s.settings));
  const whole = open && !only;
  const sessions = useSessions(whole, Boolean(q), here, onSession, onBeside);
  const land = useLand(whole);
  const found = useFound(q, whole && !page);
  const rows = useMemo((): SearchItem[] => {
    if (page) return page.items;
    if (only) return items;
    const project = (x: string) => projects.find((p) => p.id === x)?.name;
    const messages = found.messages.filter((m) => showBots || !m.botId).map((m): SearchItem => {
      const bot = botById(bots, m.botId);
      return { id: `m-${m.threadId}`, label: m.snippet, group: "Messages", found: true, icon: bot ? <BotFace face={bot.face} size={18} /> : <I.comment size={16} />, hint: bot?.name ?? m.title, onSelect: () => (askSpot(m.threadId, m.itemId), onSession(m.threadId)), onBeside: !bot && onBeside && m.threadId !== here ? () => (askSpot(m.threadId, m.itemId), onBeside(m.threadId)) : undefined };
    });
    const files = found.files.map((f): SearchItem => ({ id: `f-${f.projectId}-${encodeURIComponent(f.path)}:`, label: f.path, group: "Files", found: true, icon: <I.file size={16} />, hint: project(f.projectId), onSelect: () => onFile(f.projectId, f.path) }));
    const recent = sessions.filter((s) => s.group === "Recent sessions");
    return laid({ recent, items, land, sessions: sessions.filter((s) => s.group !== "Recent sessions"), found: [...messages, ...files] });
  }, [page, only, items, sessions, land, found.messages, found.files, projects, bots, showBots, here]);
  const now = useMemo(() => shown(rows, query), [rows, query]);
  // While it fades out it holds what it showed, not a list emptied by its closing.
  const kept = useRef(now);
  if (open) kept.current = now;
  const groups = open ? now : kept.current;
  const flat = groups.flatMap((g) => g.rows);
  const on = picked === null ? -1 : flat.findIndex((r) => r.row.id === picked);
  // -1: nothing is lit, since every row changes something and you haven't moved to one.
  const at = on < 0 ? startAt(flat) : on;
  const active = flat[at]?.row;

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      back.current = document.activeElement as HTMLElement | null;
      setClosing(false);
      setQuery("");
      setPages([]);
      setPicked(null);
      setListH(null);
      justOpened.current = true;
      d.showModal();
      requestAnimationFrame(() => input.current?.focus());
      feedback.play("tap", 4);
    } else if (open) {
      // Asked for again while it was fading out: it stays.
      setClosing(false);
      input.current?.focus();
    } else if (d.open) {
      setClosing(true);
      const t = window.setTimeout(() => {
        d.close();
        setClosing(false);
        // Without a scroll: the chat may be on its way to a message, and what had the focus can be far from it.
        back.current?.focus?.({ preventScroll: true });
      }, 160);
      return () => window.clearTimeout(t);
    }
  }, [open]);
  // Other words, or another page: from its first row again.
  useEffect(() => (setMoved(null), setPicked(null)), [query, pages.length]);
  useLayoutEffect(() => {
    const row = list.current?.querySelector<HTMLElement>(`[data-index="${at}"]`);
    if (row) {
      setHl({ y: row.offsetTop, h: row.offsetHeight });
      if (!byPointer.current) at === 0 ? list.current?.scrollTo({ top: 0 }) : row.scrollIntoView({ block: "nearest" });
    } else {
      setHl(null);
      if (at < 0) list.current?.scrollTo({ top: 0 });
    }
    byPointer.current = false;
  }, [at, groups]);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      // Out of sight it has no height, and one kept from then grew the list as the search opened.
      if (!el.offsetHeight) return;
      // The first since it opened is its height, not a change of it.
      if (list.current) list.current.style.transition = justOpened.current ? "none" : "";
      justOpened.current = false;
      setListH(Math.min(el.offsetHeight, 420));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, pages.length]);

  const select = (item: SearchItem | undefined, beside?: boolean) => {
    // Already chosen, and only fading out: a second press on the way runs nothing twice.
    if (!open || !item || (beside && !item.onBeside)) return;
    if (item.items) {
      setPages((p) => [...p, { title: item.label, items: item.items!.map((x) => ({ ...x, group: "" })) }]);
      setQuery("");
      feedback.play("tick", 5);
      return;
    }
    feedback.play("tap", 6);
    // Closed first, so what opens takes the keyboard and isn't sent back to where you were.
    if (!item.keepOpen) onOpenChange(false);
    // It goes on with another list (the sessions to open beside), where the words that found the row would find nothing.
    else setQuery("");
    if (beside) item.onBeside!();
    else item.onSelect?.();
  };
  const up = () => (setPages((p) => p.slice(0, -1)), setQuery(""));
  const move = (to: number) => {
    if (!flat.length) return;
    const id = flat[(to + flat.length) % flat.length].row.id;
    setMoved(id);
    setPicked(id);
  };

  let index = -1;
  return (
    <dialog
      ref={dialog}
      className="l-cmd"
      data-closing={closing || undefined}
      aria-labelledby={`${id}-title`}
      onCancel={(e) => (e.preventDefault(), pages.length ? up() : onOpenChange(false))}
      onPointerDown={(e) => e.target === e.currentTarget && onOpenChange(false)}
    >
      <div className="l-cmd__panel">
        <h2 id={`${id}-title`} className="l-sr-only">
          Search
        </h2>
        <div className="l-cmd__field">
          <span className="l-cmd__search" aria-hidden>
            <I.search size={16} />
          </span>
          {page && (
            <button type="button" className="l-cmd__crumb" onClick={up} aria-label={`Back from ${page.title}`}>
              {page.title}
              <I.chevR size={12} />
            </button>
          )}
          <input
            ref={input}
            className="l-cmd__input"
            value={query}
            placeholder={page ? `Search ${page.title.toLowerCase()}` : placeholder}
            role="combobox"
            aria-label={page ? page.title : placeholder}
            aria-expanded
            aria-controls={`${id}-list`}
            aria-activedescendant={active ? `${id}-${active.id}` : undefined}
            aria-autocomplete="list"
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              // Enter that ends a word being composed (Japanese, Chinese) is the keyboard's, not the row's.
              if (e.nativeEvent.isComposing) return;
              const go = { ArrowDown: at + 1, ArrowUp: Math.max(at, 0) - 1, Home: 0, End: -1 }[e.key] ?? (e.ctrlKey && e.key === "n" ? at + 1 : e.ctrlKey && e.key === "p" ? Math.max(at, 0) - 1 : undefined);
              // Home and End move in the words while there are some.
              if (go !== undefined && !(query && (e.key === "Home" || e.key === "End"))) return (e.preventDefault(), move(go));
              if (e.key === "Enter") return (e.preventDefault(), enterRuns(active, moved) && select(active, e.metaKey || e.ctrlKey));
              if (e.key === "Backspace" && !query && pages.length) (e.preventDefault(), up());
            }}
          />
          <kbd className="l-cmd__esc">esc</kbd>
        </div>
        <div className="l-cmd__list" ref={list} id={`${id}-list`} role="listbox" aria-label="Results" aria-busy={found.looking || undefined} style={listH !== null ? { height: listH } : undefined}>
          <div className="l-cmd__inner" ref={inner} key={pages.length} data-dir={pages.length ? "in" : undefined}>
            {hl && flat.length > 0 && <span className="l-cmd__hl" style={{ transform: `translateY(${hl.y}px)`, height: hl.h }} aria-hidden />}
            {!flat.length &&
              (found.looking ? (
                <p className="l-cmd__empty lc-find-wait">
                  <span className="l-shimmer">Looking through messages and files</span>
                </p>
              ) : (
                <p className="l-cmd__empty">
                  No results for <q>{q}</q>
                </p>
              ))}
            {groups.map(({ group, rows: list }) => (
              <div key={group || "_"} className="l-cmd__group" role="group" aria-label={group || undefined}>
                {group && <div className="l-cmd__heading">{group}</div>}
                {list.map(({ row, hits }) => {
                  const i = ++index;
                  return (
                    <div
                      key={row.id}
                      id={`${id}-${row.id}`}
                      role="option"
                      aria-selected={i === at}
                      data-index={i}
                      data-active={i === at || undefined}
                      className="l-cmd__item"
                      onPointerMove={() => i !== at && ((byPointer.current = true), setMoved(null), setPicked(row.id))}
                      onClick={(e) => select(row, (e.metaKey || e.ctrlKey) && Boolean(row.onBeside))}
                    >
                      {row.icon && <span className="l-cmd__icon">{typeof row.icon === "function" ? row.icon() : row.icon}</span>}
                      <span className="l-cmd__label" title={row.group === "Files" ? row.label : undefined}>
                        <Name text={row.label} hits={hits} />
                      </span>
                      {(row.hint || row.face) && (
                        <span className="l-cmd__hint lc-find-end">
                          {row.face && <Whose id={row.face} />}
                          <span>{row.hint}</span>
                        </span>
                      )}
                      {held && row.shortcut && (
                        <span className="l-cmd__keys">
                          {row.shortcut.map((k) => (
                            <kbd key={k}>{k}</kbd>
                          ))}
                        </span>
                      )}
                      {row.items && <I.chevR size={14} className="l-cmd__chev" />}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        <div className="l-cmd__foot">
          <span className="lc-cmd-foot" role="status">
            {whole && found.looking && flat.length > 0 ? <span className="l-shimmer">Looking through messages and files</span> : null}
          </span>
          <span className="l-cmd__help">
            <kbd>↑</kbd>
            <kbd>↓</kbd> to move
            {/* A row that changes something is run by Enter only once the arrows are on it, so the foot says Enter does it only then. */}
            {enterRuns(active, moved) && (
              <>
                {" "}
                <kbd>↵</kbd> {active!.care || (active!.group === "Do" && !active!.items) ? "to do it" : "to open"}
              </>
            )}
            {active?.onBeside && (
              <>
                {" "}
                <kbd>{os.keys("mod+enter")}</kbd> to open beside
              </>
            )}
            {pages.length > 0 && (
              <>
                {" "}
                <kbd>⌫</kbd> back
              </>
            )}
          </span>
        </div>
      </div>
    </dialog>
  );
}

/** The face of the bot whose work a session is, with its name for a screen reader. */
function Whose({ id }: { id: string }) {
  const bot = useEngine((s) => botById(s.bots, id));
  return bot ? (
    <span className="lc-find-who" role="img" aria-label={`${bot.name}'s work`} title={bot.name}>
      <BotFace face={bot.face} size={14} />
    </span>
  ) : null;
}
