/*
  Settings open as a pop-up over the app: a large rounded sheet over the dimmed window, with the places down its left (Find a setting on top,
  you at the foot), which stand still whichever is open, and one place at a time on the right, under a bar that says where you are down to the
  group you're at, puts the place's defaults back and closes it. This file is the frame; each place is a file of its own in settings/ and settings/places.ts names them all. A page inside a place (a tool, a
  project, the shortcuts, Archive) opens over it, with the place's name in the bar as the way back.
  Every page has one shape: groups with a name in bold over a card, and in it rows of a name, one short line and one control (settings/parts.tsx).
  Typed in Find a setting, a search shows the rows themselves, from every page, each working where it stands.
  Looks live in this window (localStorage) and apply at once; the rest lives in the engine. Escape, the ×, ⌘, or a click on the dim closes it, and
  the keys go back to where they were.
*/
import { memo, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { RESTORES, type AgentProfile } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { feedback } from "@liner/lib/feedback";
import { APP_ICON_EVENT, isAppIcon } from "./app-icon";
import { bridge } from "./bridge";
import { getState, useEngine } from "./engine";
import { enterMode, setEnterMode } from "./enter-mode.ts";
import { serverName } from "./bots/server-words";
import { I } from "./icons";
import { keptWrite, textRead, wordRead, wordWrite } from "./kept.ts";
import { firstName, initialOf } from "./person-name.ts";
import { applyLook, entering, LOOK_DEFAULT, LOOK_KEY, readLook, type Look } from "./look";
import * as os from "./os";
import { AboutPlace } from "./settings/About";
import { AgentsAndModes } from "./settings/Agents";
import { AgentToolsPlace, toolPageLabel } from "./settings/AgentTools";
import { Appearance } from "./settings/Appearance";
import { BotsPlace } from "./settings/Bots";
import { ComputersPlace } from "./settings/Computers";
import { ConnectionsPlace } from "./settings/Connections";
import { putBack } from "./settings/defaults";
import { followFirst } from "./settings/enter-search.ts";
import { General } from "./settings/General";
import { GroupCrumb, topOf } from "./settings/Jumps";
import { backTo } from "./settings/look-back.ts";
import { loosened, stayed } from "./settings/loosened.ts";
import { MaintenancePlace } from "./settings/Maintenance";
import { InsidePage, NameInside, OpenRow, SearchIn, type Searching } from "./settings/parts";
import { Safety } from "./settings/Permissions";
import { findsFor, fitter, groupsNow, insideOf, MOVED, PAGE_IDS, PLACES, placeOf, computerAsked, toolAsked, type PlaceGroup, type SettingsPage } from "./settings/places";
import { PlanPlace } from "./settings/Plan";
import { ProjectsAndGit } from "./settings/ProjectsAndGit";
import { calm, fail } from "./settings/shared";
import { UNDO_MS, UndoneNote, type Undone } from "./settings/Undone";
import { VaultPlace } from "./settings/Vault";
import { part, windowBack, type Part } from "./settings/window-back.ts";
import "./settings.css";

const isMac = /Mac/.test(navigator.platform);

/** Each place's icon in the list; its name, group and search words are in settings/places.ts. */
const ICONS: Record<SettingsPage, ReactNode> = {
  general: <I.sliders size={18} />,
  appearance: <I.contrast size={18} />,
  tools: <I.chip size={18} />,
  agents: <I.agents size={18} />,
  permissions: <I.shield size={18} />,
  vault: <I.vault size={18} />,
  bots: <I.robot size={18} />,
  projects: <I.folder size={18} />,
  computers: <I.server size={18} />,
  connections: <I.plug size={18} />,
  plan: <I.cloud size={18} />,
  maintenance: <I.tool size={18} />,
  about: <I.info size={18} />,
};
const HEADINGS: PlaceGroup[] = ["", "Agents", "Where work happens", "foot"];
/** Places with nothing to put back: what you made and what isn't there yet. */
const NO_RESTORE: SettingsPage[] = ["vault", "plan"];
/** A page inside a place that places.ts names and that still draws its own head (design/Pictures.tsx). */
const OWN_HEAD = ["@pictures"];

type Props = { initial?: string; onClose: () => void; onAgent: (agent?: AgentProfile) => void; onOpen?: (threadId: string) => void; /** Shut and on its way out (App keeps it for its fade, as a dialog's): it takes no presses and has given the keyboard back. */ closing?: boolean };

/** What can take the keyboard inside the sheet, for keeping Tab in it. */
const TABBABLE = "a[href], button:not(:disabled), input:not(:disabled):not([type='hidden']), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1']), [contenteditable='true']";

/** Memoised: App hands it callbacks of one identity, so a session's news elsewhere doesn't redraw the page you're reading. */
export const Settings = memo(function Settings({ initial = "general", onClose, onAgent, onOpen: onOpenSession, closing: leaving = false }: Props) {
  // The place asked for last (App writes it for lc:open-settings), by its own id or an old one (settings/places.ts MOVED), or one tool's or one computer's page.
  const [ask] = useState(() => {
    const said = textRead(sessionStorage, "lc:settings", null);
    return placeOf(wordRead(sessionStorage, "lc:settings", [...PAGE_IDS, ...Object.keys(MOVED)], said !== null && (toolAsked(said) || computerAsked(said)) ? said : initial));
  });
  const [page, setPage] = useState<SettingsPage>(ask.page);
  // The group to bring up once the page is drawn, when an old place became one of a page's (Worktrees in Projects and git),
  // and a count that moves with each ask, so asking for the same group again goes back to it.
  const [at, setAt] = useState<{ part: string; n: number } | null>(!ask.at || insideOf(ask) ? null : { part: ask.at, n: 0 });
  // A page inside a place: in Agent tools one tool's own (its provider's id, asked for as "tool:" and the id) or AI pictures' (asked for as "pictures"), in
  // Projects and git one project's own (its id), in General the shortcuts, in Maintenance Archive. Shut by any change of place.
  const [tool, setTool] = useState<string | null>(insideOf(ask));
  const toolNow = useRef(tool);
  toolNow.current = tool;
  const [query, setQuery] = useState("");
  // Where the open page stood as a search began: it stays as it is behind the search, a form half written in it too, and is come back to there.
  const left = useRef<number | null>(null);
  const search = (typed: string) => {
    if (typed && !query) left.current = scroller.current?.scrollTop ?? 0;
    // Come back to by its scroll, the page is at the group in view, not at the one it was opened at.
    if (typed) setAt(null);
    setQuery(typed);
  };
  const [look, setLook] = useState<Look>(readLook);
  const [sound, setSound] = useState(feedback.enabled);
  const scroller = useRef<HTMLDivElement>(null);
  const find = useRef<HTMLInputElement>(null);
  const nav = useRef<HTMLElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // At Quick motion each place shows as it is when you open it, its header's crumbs too (look.ts, entering).
  const paper = useRef<HTMLElement>(null);
  useLayoutEffect(() => entering(paper.current), [page]);
  const place = PLACES.find((p) => p.id === page) ?? PLACES[0];
  // Groups that show only once another computer is added aren't in the bar's list and aren't found before that.
  const computers = useEngine((s) => s.computers.length);
  const groups = groupsNow(place, { computers });
  // The open page's name inside its place, for the bar (Settings / Agent tools / Hermes): named in places.ts, or by the page itself as it draws.
  const inside = tool ? place.parts.find((p) => p.at === tool) : undefined;
  const [said, setSaid] = useState("");
  const toolLabel = useEngine((s) => (!tool ? "" : (inside?.label ?? (said || (page === "projects" ? (s.projects.find((p) => p.id === tool)?.name ?? "") : page === "tools" ? toolPageLabel(tool, s.providers, s.settings) : "")))));

  useEffect(() => wordWrite(sessionStorage, "lc:settings", page), [page]);
  // The sheet takes the keyboard as it opens (its page's heading, for a screen reader), and gives it back, when it
  // closes, to what had it: the button or the field you opened Settings from.
  // It gives it back as it starts to leave, not when its fade ends. What had it is read as the sheet is first drawn: by the
  // time an effect runs, the app under it has gone inert and the browser has already moved the focus off it to the page.
  const [was] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  const giveBack = useRef(() => {});
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    let given = false;
    giveBack.current = () => {
      if (given) return;
      given = true;
      if (was?.isConnected && !was.closest("[inert]")) was.focus({ preventScroll: true });
    };
    return () => giveBack.current();
  }, []);
  useEffect(() => {
    if (leaving) giveBack.current();
  }, [leaving]);
  // To a place, and the part of it asked for: a group to bring up, or a page inside it to open. A search that was on has done its work.
  const land = (to: { page: SettingsPage; at?: string }) => {
    left.current = null;
    setQuery("");
    setPage(to.page);
    setAt((was) => (!to.at || insideOf(to) ? null : { part: to.at, n: (was?.n ?? 0) + 1 }));
    setTool(insideOf(to));
  };
  // Asked for a place while already open (Check for Updates…, a notice's Details); the place's heading takes the focus.
  useEffect(() => {
    const on = (e: Event) => {
      land(placeOf((e as CustomEvent).detail));
      requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
    };
    window.addEventListener("lc:open-settings", on);
    return () => window.removeEventListener("lc:open-settings", on);
  }, []);
  // A place opens at its top, or at the group asked for; a page inside it, and the list it goes back to, at the top too.
  useLayoutEffect(() => {
    const sc = scroller.current;
    if (!sc) return;
    if (query) return void (sc.scrollTop = 0);
    const stood = left.current;
    left.current = null;
    sc.scrollTop = stood ?? (at ? (topOf(sc, at.part) ?? 0) : 0);
  }, [page, at, tool, Boolean(query)]);
  // Into a tool's or a project's page or back out of it: its heading takes the focus, as a change of place gives it.
  const openTool = (id: string | null) => {
    setAt(null);
    setTool(id);
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  };
  // Maintenance's projects with rules of their own: a project's own page, or the list when there's no one project to open.
  const openProject = (id: string | null) => {
    setAt(null);
    setPage("projects");
    openTool(id);
  };
  useEffect(() => {
    const off = feedback.subscribe(setSound);
    return () => void off();
  }, []);
  // Escape closes, unless something inside (a menu, a field, a dialog) takes it first; ⌘F finds a setting. The listener stays; it calls the latest onClose.
  const closing = useRef(onClose);
  closing.current = onClose;
  const asking = useRef(query);
  asking.current = query;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((isMac ? e.metaKey : e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        find.current?.focus();
        find.current?.select();
        return;
      }
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const t = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || document.querySelector("dialog[open]")) return;
      // A search is let go first, then a tool's or a project's page goes back to its list; the next one closes Settings.
      if (asking.current) return (e.preventDefault(), setQuery(""), find.current?.focus());
      if (toolNow.current) return (e.preventDefault(), openTool(null));
      closing.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Tab and Shift-Tab go round the sheet, never out to the app under it.
  const trap = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab" || e.defaultPrevented) return;
    const box = sheet.current;
    if (!box || !box.contains(e.target as Node)) return;
    // A dialog opened from Settings (a confirm) is drawn inside the sheet: Tab is its own there, the browser keeps it inside.
    if ((e.target as HTMLElement).closest("dialog[open]")) return;
    const all = [...box.querySelectorAll<HTMLElement>(TABBABLE)].filter((el) => el.checkVisibility() && !el.closest("[inert]"));
    if (!all.length) return;
    const first = all[0];
    const last = all[all.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === heading.current)) (e.preventDefault(), last.focus());
    else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
  };
  // In Find a setting: Escape clears what you typed and keeps the field, the next one closes Settings; Enter goes to the first row found.
  const [entered, setEntered] = useState(0);
  const onFindKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      return query ? setQuery("") : onClose();
    }
    if (e.key !== "Enter" || e.nativeEvent.isComposing || !query.trim()) return;
    e.preventDefault();
    setEntered((n) => n + 1);
  };
  // A click that starts and ends on the dim closes; one that starts in the sheet (a text selection dragged out) doesn't.
  const downOnDim = useRef(false);

  const wear = (next: Look) => {
    setLook(next);
    keptWrite(localStorage, LOOK_KEY, next);
    applyLook(next);
  };
  const setLookPart = (patch: Partial<Look>) => wear({ ...look, ...patch });

  // The open place again goes back to the top of its page; `part` goes to one part of it, or the page inside it.
  const go = (id: SettingsPage, part?: string) => {
    if (part) return (land({ page: id, at: part }), feedback.play("tick", 3));
    left.current = null;
    setAt(null);
    setQuery("");
    // The open place again from a tool's page goes back to its list.
    if (id === page && tool) return openTool(null);
    if (id === page) return query ? undefined : scroller.current?.scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" });
    setTool(null);
    setPage(id);
    feedback.play("tick", 3);
  };

  // From your name at the foot of the list to its row in General, with the keyboard in it. Counted, so a second press goes back to it; after the draw, once the page is there.
  const [naming, setNaming] = useState(0);
  const toName = () => (go("general", "basics"), setNaming((n) => n + 1));
  useEffect(() => {
    const field = naming ? scroller.current?.querySelector<HTMLInputElement>('[data-page="general"] [data-your-name]') : null;
    field?.focus({ preventScroll: true });
    field?.select();
  }, [naming]);

  // The list keeps the open place in sight when it runs past the column.
  useEffect(() => {
    const box = nav.current;
    const el = box?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!box || !el) return;
    const b = box.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const room = 32;
    const by = r.top < b.top + room ? r.top - b.top - room : r.bottom > b.bottom - room ? r.bottom - b.bottom + room : 0;
    if (by) box.scrollBy({ top: by, behavior: calm() ? "auto" : "smooth" });
  }, [page]);
  // The list fades where it runs on past an edge.
  useEffect(() => {
    const box = nav.current;
    if (!box) return;
    const edges = () => {
      box.toggleAttribute("data-up", box.scrollTop > 2);
      box.toggleAttribute("data-down", box.scrollTop + box.clientHeight < box.scrollHeight - 2);
    };
    edges();
    box.addEventListener("scroll", edges, { passive: true });
    const ro = new ResizeObserver(edges);
    ro.observe(box);
    if (box.firstElementChild) ro.observe(box.firstElementChild);
    return () => (box.removeEventListener("scroll", edges), ro.disconnect());
  }, []);
  // Up and Down walk the places, Home and End jump to the ends.
  const walk = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const items = [...(nav.current?.querySelectorAll<HTMLElement>("[data-walk]") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  };

  // Restore defaults: this place's switches and choices, each to its own default (contracts restore.ts; the look's is look.ts LOOK_DEFAULT), with a
  // notice that undoes it for six seconds. What you made (accounts, keys, projects, rules, themes, servers, sessions, a colour or dots of your own) stays.
  const kept: Partial<Record<SettingsPage, Part[]>> = {
    general: [part({ now: () => feedback.enabled, set: (on) => feedback.setEnabled(on), first: () => false }), part({ now: enterMode, set: setEnterMode, first: () => "queue" as const })],
    appearance: [
      part({ now: readLook, set: wear, first: (was) => backTo(was, LOOK_DEFAULT) }),
      // The app icon is the shell's to keep, so it is put back there.
      ...(bridge.dressesDock() ? [part({ now: async () => ((x) => (isAppIcon(x) ? x : "white"))(await bridge.appIcon()), set: (x) => void bridge.appIcon(x).then(() => window.dispatchEvent(new Event(APP_ICON_EVENT))).catch(() => {}), first: () => "white" as const })] : []),
    ],
  };
  const [undone, setUndone] = useState<Undone | null>(null);
  const restore = async () => {
    try {
      const engine = await putBack(RESTORES[page]);
      const here = await windowBack(kept[page] ?? []);
      const lines = [...loosened(RESTORES[page], engine.was, engine.now, os.here), ...stayed(page, getState().settings, engine.now)];
      setUndone((was) => ({ n: (was?.n ?? 0) + 1, title: `${place.label} is back to its defaults`, lines, undo: () => (engine.undo(), here()) }));
    } catch (e) {
      fail(e);
    }
  };
  // Closed while it can still be undone, the notice goes on over the app.
  useEffect(() => {
    if (leaving && undone) toast(undone.title, { description: undone.lines.join(" ") || undefined, duration: UNDO_MS, action: { label: "Undo", onClick: undone.undo } });
    if (leaving) setUndone(null);
  }, [leaving]);
  // In a server's page these are that server's own settings, and it says so.
  const onServer = useEngine((x) => serverName(x));
  const whose = onServer ? `Settings on ${onServer}` : "Settings";

  /** One place's page. `open` is the page inside it that is open, and `onOpen` opens one or goes back. */
  const drawn = (id: SettingsPage, open: string | null, onOpen: (id: string | null) => void): ReactNode => {
    if (id === "general") return <General open={open} onOpen={onOpen} onSetup={onClose} sound={sound} />;
    if (id === "appearance") return <Appearance look={look} set={setLookPart} open={open} onOpen={onOpen} />;
    if (id === "tools") return <AgentToolsPlace open={open} onOpen={onOpen} heading={heading} />;
    if (id === "agents") return <AgentsAndModes onAgent={onAgent} onClose={onClose} />;
    if (id === "permissions") return <Safety />;
    if (id === "vault") return <VaultPlace open={open} onOpen={onOpen} />;
    if (id === "bots") return <BotsPlace />;
    if (id === "projects") return <ProjectsAndGit open={open} onOpen={onOpen} heading={heading} />;
    if (id === "computers") return <ComputersPlace />;
    if (id === "connections") return <ConnectionsPlace />;
    if (id === "plan") return <PlanPlace />;
    if (id === "maintenance") return <MaintenancePlace open={open} onOpen={onOpen} onProject={openProject} onSession={onOpenSession} />;
    return <AboutPlace onSetup={onClose} />;
  };
  // Typing is never held up by the rows: they follow a letter behind while a page is slow to draw.
  const asked = useDeferredValue(query.trim());
  // The bar's name for the page is its heading, unless the page draws its own (a tool's, a project's).
  const ownHead = Boolean(tool) && !query && !said && (!inside || OWN_HEAD.includes(tool!));
  const Title = ownHead ? "span" : "h1";

  return (
    <div
      className="lc-st-pop"
      data-closing={leaving || undefined}
      inert={leaving || undefined}
      onPointerDown={(e) => (downOnDim.current = e.target === e.currentTarget)}
      onClick={(e) => e.target === e.currentTarget && downOnDim.current && onClose()}
    >
      <div ref={sheet} className="lc-st-sheet" role="dialog" aria-modal="true" aria-label="Settings" onKeyDown={trap}>
        <div className="lc-st-side">
          <div className="lc-sb-find lc-st-find" role="search">
            <I.search size={16} />
            <input ref={find} value={query} onChange={(e) => search(e.target.value)} placeholder="Find a setting" aria-label="Find a setting" onKeyDown={onFindKey} />
            {query && (
              <button type="button" className="lc-ib l-focus" aria-label="Clear" onClick={() => (setQuery(""), find.current?.focus())}>
                <I.close size={16} />
              </button>
            )}
          </div>
          <nav ref={nav} className="lc-st-nav" aria-label="Settings" onKeyDown={walk}>
            <div className="lc-st-nav-in">
              {HEADINGS.map((g) => (
                <div key={g || "first"} className="lc-st-grp" role="group" aria-label={g === "" ? "Liner Code" : g === "foot" ? "The plan, upkeep and about" : g} data-foot={g === "foot" || undefined}>
                  {g !== "" && g !== "foot" && (
                    <span className="lc-st-label" aria-hidden>
                      {g}
                    </span>
                  )}
                  <ul className="lc-st-places">
                    {PLACES.filter((p) => p.group === g).map((p) => {
                      const on = p.id === page && !query;
                      return (
                        <li key={p.id}>
                          <button type="button" className="lc-st-place l-focus" data-walk aria-current={on ? "page" : undefined} onClick={() => go(p.id)}>
                            <span className="lc-st-place-i" aria-hidden>
                              {ICONS[p.id]}
                            </span>
                            <span className="lc-st-place-t">{p.label}</span>
                            {p.tag && <small>{p.tag === "new" ? "New" : "Soon"}</small>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </nav>
          {/* In a server's page the settings are that server's, which is told no name. */}
          {!onServer && <YouFoot onName={toName} />}
        </div>
        <main ref={paper} className="lc-st-paper">
          <header className="lc-st-top">
            <div className="lc-st-crumbs">
              {tool && !query && (
                <button type="button" className="lc-ib l-focus lc-st-backto" aria-label={`Back to ${place.label}`} title={`Back to ${place.label}`} onClick={() => openTool(null)}>
                  <I.chevL size={16} />
                </button>
              )}
              {/* In a narrow window it gives its room to the names after it; on a server's page it stays, since it says whose settings these are. */}
              <button type="button" className="lc-st-crumb l-focus" data-first={!onServer || undefined} onClick={() => go("general")}>
                {whose}
              </button>
              <i aria-hidden>/</i>
              {query ? (
                <h1 ref={heading} tabIndex={-1}>
                  Search
                </h1>
              ) : tool ? (
                <>
                  <button type="button" className="lc-st-crumb l-focus" onClick={() => openTool(null)}>
                    {place.label}
                  </button>
                  <i aria-hidden>/</i>
                  <Title {...(ownHead ? {} : { ref: heading, tabIndex: -1 })}>{toolLabel}</Title>
                </>
              ) : (
                <>
                  <h1 ref={heading} tabIndex={-1}>
                    {place.label}
                  </h1>
                  {groups.length > 0 && (
                    <>
                      <i aria-hidden>/</i>
                      <GroupCrumb key={page} parts={groups} scroller={scroller} asked={at} />
                    </>
                  )}
                </>
              )}
            </div>
            <span className="lc-grow" />
            {!query && !tool && !NO_RESTORE.includes(page) && (
              <button type="button" className="lc-st-restore l-focus" aria-label="Restore defaults" title="Restore defaults" onClick={() => void restore()}>
                <I.rotate size={14} />
                <span>Restore defaults</span>
              </button>
            )}
            <UndoneNote note={undone} onUndo={() => (undone?.undo(), setUndone(null), heading.current?.focus({ preventScroll: true }))} onGone={() => setUndone(null)} />
            <button type="button" className="lc-ib l-focus" aria-label="Close Settings" title="Close (Esc)" onClick={onClose}>
              <I.close size={16} />
            </button>
          </header>
          <div ref={scroller} className="lc-st-scroll">
            {/* The open page stays drawn behind a search, out of sight and out of reach, so what was half written in it is there after. */}
            <div className="lc-st-col" key={page} data-page={page} hidden={Boolean(query)} inert={Boolean(query)}>
              <NameInside value={setSaid}>
                <InsidePage value={{ open: tool, onOpen: openTool, heading }}>{drawn(page, tool, openTool)}</InsidePage>
              </NameInside>
            </div>
            {query && <Found query={asked || query.trim()} typed={query.trim()} entered={entered} whose={whose} computers={computers} go={(id, part) => land({ page: id, at: part })} open={(id, inner) => (land({ page: id }), openTool(inner))} drawn={drawn} />}
          </div>
        </main>
      </div>
    </div>
  );
});

/** You, at the foot of the list: your letter, your name and whose workspace it is, or the way to add a name. A press goes to the name's row. */
function YouFoot({ onName }: { onName: () => void }) {
  const name = useEngine((s) => s.settings.name);
  return (
    <button type="button" className="lc-st-you l-focus" aria-label={name ? `${name}: change your name` : undefined} onClick={onName}>
      <b className="lc-rail-mark" data-tile={name ? "" : undefined} data-none={name ? undefined : ""} aria-hidden>
        {name ? initialOf(name) : <I.person size={18} />}
      </b>
      <span>
        <b title={name}>{name || "Add your name"}</b>
        {name && <small>{`${firstName(name)}'s workspace`}</small>}
      </span>
      <I.chevR size={14} />
    </button>
  );
}

/**
  What a search finds: the settings themselves, from every page, each a live row with where it lives as its line; before them a line for each thing a
  picture sets, which goes to it. Every page is drawn for it, in the list's order, and only what fits is left (settings/parts.tsx, SearchIn).
*/
function Found({ query, typed, entered, whose, computers, go, open, drawn }: { query: string; /** What stands in the field: the rows are a letter behind it while a page is slow to draw. */ typed: string; /** How many times Enter was pressed there. */ entered: number; whose: string; computers: number; go: (page: SettingsPage, at?: string) => void; open: (page: SettingsPage, inside: string | null) => void; drawn: (id: SettingsPage, open: string | null, onOpen: (id: string | null) => void) => ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [n, setN] = useState<number | null>(null);
  const fits = useMemo(() => fitter(query), [query]);
  // Counted from what is drawn: a page's rows come as its data does, and a group's own line gives way to a row beside it.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const count = () => setN([...el.querySelectorAll<HTMLElement>(".lc-st-row")].filter((r) => r.offsetParent !== null).length);
    count();
    const seen = new MutationObserver(count);
    seen.observe(el, { childList: true, subtree: true });
    return () => seen.disconnect();
  }, [query]);
  // Enter goes to the first row drawn, once the rows are those of what is typed.
  const followed = useRef(entered);
  useLayoutEffect(() => {
    if (followed.current === entered || query !== typed || !box.current) return;
    followed.current = entered;
    followFirst(box.current.querySelectorAll<HTMLElement>(".lc-st-row"), (page, at) => go(page as SettingsPage, at));
  }, [entered, query, typed]);
  return (
    <div className="lc-st-col" data-page="search">
      <section className="lc-st-group">
        <header hidden={!n}>
          <span>
            <h2 aria-live="polite">{n === 1 ? "1 setting" : `${n ?? 0} settings`}</h2>
          </span>
        </header>
        <div ref={box} className="lc-st-card lc-st-hits">
          {findsFor(query, { computers }).map((f) => (
            <SearchIn key={`${f.page}/${f.at}/${f.label}`} value={{ typed: query, fits, page: f.page, place: f.place, open: () => {} }}>
              <OpenRow go title={f.label} onOpen={() => go(f.page, f.at)} />
            </SearchIn>
          ))}
          {PLACES.map((p) => {
            const inThis: Searching = { typed: query, fits, page: p.id, place: p.label, open: (at) => go(p.id, at) };
            const into = (id: string | null) => id && open(p.id, id);
            return (
              <div key={p.id} className="lc-st-hitplace">
                <SearchIn value={inThis}>
                  <InsidePage value={{ open: null, onOpen: into }}>{drawn(p.id, null, into)}</InsidePage>
                </SearchIn>
                {/* Found by the place's own name or words and by nothing in it: the way to the place. */}
                {fits(`${p.label} ${p.words}`) && (
                  <SearchIn value={{ ...inThis, place: whose }}>
                    <OpenRow go title={p.label} onOpen={() => go(p.id)} />
                  </SearchIn>
                )}
              </div>
            );
          })}
        </div>
      </section>
      {n === 0 && <p className="lc-st-nothing">No setting has that name</p>}
    </div>
  );
}
