/*
  Settings open as a pop-up over the app: a large rounded sheet over the dimmed window, with the
  places down its left (a search that narrows them, then four groups, the first and the last with no heading) and one
  place at a time on the right, under a header that says where you are and closes it. This file is the frame; each place is a
  file of its own in settings/ and settings/places.ts names them all. A page made of several old places starts with a row of
  jumps to its parts (settings/Jumps.tsx), and a page inside a place (a tool, a project, the shortcuts, Archive) opens over it.
  Every page has one shape: a title over each group, the group a bordered card, and each row a name, one line on why, and one
  control at its right end (settings/parts.tsx, which other pages use too). Looks live in this window (localStorage) and apply
  at once; the rest lives in the engine. Escape, the ×, ⌘, or a click on the dim closes it, and the keys go back to where
  they were.
*/
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import type { AgentProfile } from "@contracts";
import { Breadcrumb } from "@liner/components/breadcrumb/breadcrumb";
import { toast } from "@liner/components/toast/toast";
import { feedback } from "@liner/lib/feedback";
import { APP_ICON_EVENT } from "./app-icon";
import { BendMark } from "./Bend";
import { bridge } from "./bridge";
import { useEngine } from "./engine";
import { serverName } from "./bots/server-words";
import { I } from "./icons";
import { keptWrite, wordRead, wordWrite } from "./kept.ts";
import { applyLook, entering, LOOK_DEFAULT, LOOK_KEY, readLook, type Look } from "./look";
import * as os from "./os";
import { SureButton } from "./ui";
import { AboutPlace } from "./settings/About";
import { AgentsAndModes } from "./settings/Agents";
import { AgentToolsPlace, toolPageLabel } from "./settings/AgentTools";
import { Appearance } from "./settings/Appearance";
import { ArchivePlace } from "./settings/Archive";
import { BotsPlace } from "./settings/Bots";
import { ComputersPlace } from "./settings/Computers";
import { ConnectionsPlace } from "./settings/Connections";
import { General } from "./settings/General";
import { Jumps, jumpsHeight } from "./settings/Jumps";
import { Keyboard } from "./settings/Keyboard";
import { Tag } from "./settings/parts";
import { Safety } from "./settings/Permissions";
import { ARCHIVE_PAGE, findHits, firstOf, isInside, KEYBOARD_PAGE, MOVED, PAGE_IDS, partsNow, PLACES, placeOf, type PlaceGroup, type PlacePart, type SettingsPage } from "./settings/places";
import { PlanPlace } from "./settings/Plan";
import { ProjectsAndGit } from "./settings/ProjectsAndGit";
import { calm, save } from "./settings/shared";
import { vaultName, VaultPlace } from "./settings/Vault";
import "./settings.css";

const isMac = /Mac/.test(navigator.platform);

/** Each place's icon in the column; its name, group and search words are in settings/places.ts. */
const ICONS: Record<SettingsPage, ReactNode> = {
  general: <I.sliders />,
  appearance: <I.contrast />,
  tools: <I.chip />,
  agents: <I.agents />,
  permissions: <I.shield />,
  bots: <I.robot />,
  vault: <I.vault />,
  projects: <I.folder />,
  computers: <I.server />,
  connections: <I.plug />,
  plan: <I.cloud />,
  about: <I.info />,
};
const HEADINGS: PlaceGroup[] = ["", "Agents", "Where work happens", "foot"];
/** Each page's one grey line under its title (board Settings): what the page is for, in a sentence. */
const PAGE_LINES: Record<SettingsPage, string> = {
  general: "How Liner Code opens, how a new session starts, and when it tells you.",
  appearance: "How Liner looks: its icon and colours, what sits behind Home, and how things move.",
  tools: `Liner Code runs the agent tools already on ${os.here}, signed in as you. It has no model of its own.`,
  agents: "Who works on a session, how it starts, and who helps or checks.",
  permissions: "What an agent may do without asking, and what always asks.",
  vault: "The keys, secrets and logins Liner Code keeps for you, and who may use each one.",
  bots: "What the sessions your bots start run on, when a bot asks you first, and its backup model.",
  projects: "Your projects, where their code lives, and the worktrees sessions work in.",
  computers: "Where your sessions and bots run: this computer, your own servers, and a bot's computer.",
  connections: "MCP servers your agents use, add-ons that show inside Liner, and other apps that use Liner.",
  plan: "A computer in our cloud and models included, so you can start without a server or an AI plan of your own.",
  about: "Which version you have, keeping it up to date, tidying up, and sessions you put away.",
};
/** A page inside a place that Settings draws the title of (a tool's, a project's and Archive's draw their own). */
const INSIDE_LINES: Record<string, { label: string; line: string }> = {
  [KEYBOARD_PAGE]: { label: "Keyboard", line: "Every shortcut, and the keys you gave them." },
  [ARCHIVE_PAGE]: { label: "Archive", line: "" },
};

type Props = { initial?: string; onClose: () => void; onAgent: (agent?: AgentProfile) => void; onOpen?: (threadId: string) => void; /** Shut and on its way out (App keeps it for its fade, as a dialog's): it takes no presses and has given the keyboard back. */ closing?: boolean };

/** What can take the keyboard inside the sheet, for keeping Tab in it. */
const TABBABLE = "a[href], button:not(:disabled), input:not(:disabled):not([type='hidden']), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1']), [contenteditable='true']";

/** Memoised: App hands it callbacks of one identity, so a session's news elsewhere doesn't redraw the page you're reading. */
export const Settings = memo(function Settings({ initial = "general", onClose, onAgent, onOpen, closing: leaving = false }: Props) {
  // The place asked for last (App writes it for lc:open-settings), by its own id or an old one (settings/places.ts MOVED).
  const [ask] = useState(() => placeOf(wordRead(sessionStorage, "lc:settings", [...PAGE_IDS, ...Object.keys(MOVED)], initial)));
  const [page, setPage] = useState<SettingsPage>(ask.page);
  // The part to bring up once the page is drawn, when an old place became one part of a page (Worktrees in Projects and git),
  // and a count that moves with each ask, so asking for the same part again goes back to it.
  const [at, setAt] = useState<{ part: string; n: number } | null>(!ask.at || isInside(ask.at) ? null : { part: ask.at, n: 0 });
  // A page inside a place: in Agent tools one tool's own (its provider's id) or AI pictures' (asked for as "pictures"), in
  // Projects and git one project's own (its id), in General the shortcuts, in About and upkeep Archive. Shut by any change of place.
  const [tool, setTool] = useState<string | null>(isInside(ask.at) ? ask.at : null);
  const toolNow = useRef(tool);
  toolNow.current = tool;
  const [query, setQuery] = useState("");
  const [look, setLook] = useState<Look>(readLook);
  const [sound, setSound] = useState(feedback.enabled);
  // Held here, not in General, so Restore defaults shows the Enter it puts back.
  const [enter, setEnter] = useState<"queue" | "steer">(() => wordRead(localStorage, "lc:enter", ["queue", "steer"], "queue") as "queue" | "steer");
  const scroller = useRef<HTMLDivElement>(null);
  const find = useRef<HTMLInputElement>(null);
  const nav = useRef<HTMLElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // At Quick motion each place shows as it is when you open it, its header's crumbs too (look.ts, entering).
  const paper = useRef<HTMLElement>(null);
  useLayoutEffect(() => entering(paper.current), [page]);
  const place = PLACES.find((p) => p.id === page) ?? PLACES[0];
  // Parts that show only once another computer is added have no jump and aren't found before that.
  const computers = useEngine((s) => s.computers.length);
  // The open page's name inside its place, for the crumbs (Settings / Agent tools / Hermes, Settings / Projects and git / Liner UI).
  const inside = tool ? INSIDE_LINES[tool] : undefined;
  const toolLabel = useEngine((s) => (!tool ? "" : inside ? inside.label : page === "vault" ? vaultName(tool) : page === "projects" ? (s.projects.find((p) => p.id === tool)?.name ?? "") : toolPageLabel(tool, s.providers, s.settings)));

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
  // To a place, and the part of it asked for: a group to bring up, or a page inside it to open.
  const land = (to: { page: SettingsPage; at?: string }) => {
    setPage(to.page);
    setAt((was) => (!to.at || isInside(to.at) ? null : { part: to.at, n: (was?.n ?? 0) + 1 }));
    setTool(isInside(to.at) ? to.at : null);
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
  // A place opens at its top, or at the part an old place became; a tool's page, and the list it goes back to, at the top too.
  useLayoutEffect(() => {
    const sc = scroller.current;
    if (!sc) return;
    const el = at ? sc.querySelector<HTMLElement>(`[data-anchor="${at.part}"]`) : null;
    // Measured from the page's top (its scroll so far added back), so a second run, as React makes while developing, lands on the same group.
    sc.scrollTop = el ? Math.max(0, sc.scrollTop + el.getBoundingClientRect().top - sc.getBoundingClientRect().top - 16 - jumpsHeight(sc)) : 0;
  }, [page, at, tool]);
  // A jump at the page's top: the part glides up under the row of jumps.
  const jump = (part: string) => {
    const sc = scroller.current;
    const el = sc?.querySelector<HTMLElement>(`[data-anchor="${part}"]`);
    if (sc && el) sc.scrollTo({ top: Math.max(0, sc.scrollTop + el.getBoundingClientRect().top - sc.getBoundingClientRect().top - 16 - jumpsHeight(sc)), behavior: calm() ? "auto" : "smooth" });
  };
  // Into a tool's or a project's page or back out of it: its heading takes the focus, as a change of place gives it.
  const openTool = (id: string | null) => {
    setTool(id);
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  };
  // Tidy up's Change in Projects: a project's own page, or the list when there's no one project to open.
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
      // On a tool's or a project's page Escape goes back to its list first; the next one closes Settings.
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
  // In Find a setting: Escape clears what you typed and keeps the field, the next one closes Settings; Enter opens the first thing found, at its part.
  const onFindKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      return query ? setQuery("") : onClose();
    }
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    const first = firstOf(query, { computers });
    if (first) (e.preventDefault(), go(first.page, first.at));
  };
  // A click that starts and ends on the dim closes; one that starts in the sheet (a text selection dragged out) doesn't.
  const downOnDim = useRef(false);

  const setLookPart = (patch: Partial<Look>) => {
    const next = { ...look, ...patch };
    setLook(next);
    keptWrite(localStorage, LOOK_KEY, next);
    applyLook(next);
  };

  // A search narrows the places to those whose name or settings match, each with the parts that do under it.
  const groups = useMemo(() => {
    const hits = findHits(query, { computers });
    return HEADINGS.map((g) => ({ id: g, items: hits.filter((h) => h.place.group === g) })).filter((g) => g.items.length);
  }, [query, computers]);
  // The open place again goes back to the top of its page; `part` goes to one part of it, or the page inside it.
  const go = (id: SettingsPage, part?: string) => {
    if (part) return (land({ page: id, at: part }), feedback.play("tick", 3));
    setAt(null);
    // The open place again from a tool's page goes back to its list.
    if (id === page && tool) return openTool(null);
    if (id === page) return scroller.current?.scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" });
    setTool(null);
    setPage(id);
    feedback.play("tick", 3);
  };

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

  // The app icon is the shell's to keep, so Appearance's defaults put it back there.
  const iconBack = () => void (bridge.dressesDock() && bridge.appIcon("white").then(() => window.dispatchEvent(new Event(APP_ICON_EVENT))).catch(() => {}));
  // What "Restore defaults" puts back on each place, if anything. General's takes Notifications' with it, as they share a page now.
  const restore: Partial<Record<SettingsPage, () => void>> = {
    general: () => {
      save({ worktrees: false, notify: true, badge: true, menuBar: true });
      feedback.setEnabled(false);
      setEnter("queue");
      wordWrite(localStorage, "lc:enter", "queue");
    },
    // The parts LOOK_DEFAULT has no word for (your own theme, colours and picture) go too, or they'd stay on.
    appearance: () => (setLookPart({ ...LOOK_DEFAULT, custom: undefined, accentColor: undefined, actionColor: undefined, background: undefined, bgBlur: undefined, bgShow: undefined, bgFrost: undefined, contrast: undefined, sea: undefined, home: "none", homeIn: undefined, dots: undefined, underFacts: undefined }), iconBack()),
    agents: () => save({ review: true, reviewRounds: 2, reviewSmall: false, maxActiveSubagents: 4 }),
    permissions: () => save({ defaultAccess: "auto", guardDestructive: true }),
  };
  // A page inside a place has none of its own, and Agents and modes' covers only its last part, so it says which.
  const reset = tool ? undefined : restore[page];
  const resetWords = page === "agents" ? "Restore the defaults for helpers and review" : "Restore defaults";
  // In a server's page these are that server's own settings, and it says so.
  const onServer = useEngine((x) => serverName(x));
  const whose = onServer ? `Settings on ${onServer}` : "Settings";
  // The app's version, at the foot of the column of places.
  const version = useEngine((x) => x.version);

  const row = ({ place: p, parts }: { place: (typeof PLACES)[number]; parts: PlacePart[] }) => {
    const on = p.id === page;
    return (
      <li key={p.id}>
        <button type="button" className="lc-st-place l-focus" data-walk aria-current={on ? "page" : undefined} onClick={() => go(p.id)}>
          <span className="lc-st-place-i" aria-hidden>
            {ICONS[p.id]}
          </span>
          <span className="lc-st-place-t">{p.label}</span>
          {p.tag && <Tag tone={p.tag === "new" ? "new" : "muted"}>{p.tag === "new" ? "New" : "Soon"}</Tag>}
        </button>
        {parts.map((x) => (
          <button key={x.at} type="button" className="lc-st-place lc-st-hit l-focus" data-walk aria-label={`${x.label}, in ${p.label}`} onClick={() => go(p.id, x.at)}>
            <span className="lc-st-place-t">{x.label}</span>
          </button>
        ))}
      </li>
    );
  };
  // A page that draws its own head: a tool's, AI pictures', a project's and Archive's (its find field sits in it).
  const ownHead = Boolean(tool) && !(inside && inside.line);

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
            <input ref={find} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a setting" aria-label="Find a setting" onKeyDown={onFindKey} />
            {query && (
              <button type="button" className="lc-ib l-focus" aria-label="Clear" onClick={() => (setQuery(""), find.current?.focus())}>
                <I.close size={16} />
              </button>
            )}
          </div>
          <nav ref={nav} className="lc-st-nav" aria-label="Settings" onKeyDown={walk}>
            <div className="lc-st-nav-in">
              {groups.map((g) => (
                <div key={g.id || "first"} className="lc-st-grp" role="group" aria-label={g.id === "" ? "Liner Code" : g.id === "foot" ? "The plan and about" : g.id} data-foot={(g.id === "foot" && !query) || undefined}>
                  {g.id !== "" && g.id !== "foot" && (
                    <span className="lc-st-label" aria-hidden>
                      {g.id}
                    </span>
                  )}
                  <ul className="lc-st-places">{g.items.map(row)}</ul>
                </div>
              ))}
              {query && !groups.length && <p className="lc-sb-empty">No setting matches that.</p>}
            </div>
          </nav>
          {version && (
            <p className="lc-st-version">
              <BendMark size={14} />
              Liner Code {version}
            </p>
          )}
        </div>
        <main ref={paper} className="lc-st-paper">
          <header className="lc-st-top">
            <Breadcrumb separator="slash" items={tool ? [{ label: whose, onSelect: () => go("general") }, { label: place.label, onSelect: () => openTool(null) }, { label: toolLabel }] : [{ label: whose, onSelect: () => go("general") }, { label: place.label }]} className="lc-st-crumbs" />
            <span className="lc-grow" />
            <button type="button" className="lc-ib l-focus" aria-label="Close Settings" title="Close (Esc)" onClick={onClose}>
              <I.close size={16} />
            </button>
          </header>
          <div ref={scroller} className="lc-st-scroll">
            <div className="lc-st-col" key={page}>
              {/* The page's title in the name's face and one grey line on what it is for; focus lands on the title when Settings opens or changes place. */}
              {/* A tool's or a project's page draws its own head (its mark or tile, name and state), with the same heading; Archive's holds its find field. */}
              {!ownHead && (
                <header className="lc-st-head">
                  <h1 ref={heading} tabIndex={-1}>
                    {inside ? inside.label : place.label}
                  </h1>
                  <p>{inside ? inside.line : PAGE_LINES[place.id]}</p>
                </header>
              )}
              {!tool && <Jumps parts={partsNow(place, { computers })} scroller={scroller} onJump={jump} />}
              {page === "general" && (tool === KEYBOARD_PAGE ? <Keyboard /> : <General go={go} onSetup={onClose} enter={enter} setEnter={setEnter} sound={sound} />)}
              {page === "appearance" && <Appearance look={look} set={setLookPart} />}
              {page === "tools" && <AgentToolsPlace open={tool} onOpen={openTool} heading={heading} />}
              {page === "agents" && <AgentsAndModes onAgent={onAgent} onClose={onClose} onOpen={onOpen} />}
              {page === "permissions" && <Safety />}
              {page === "vault" && <VaultPlace open={tool} onOpen={openTool} heading={heading} />}
              {page === "bots" && <BotsPlace />}
              {page === "projects" && <ProjectsAndGit open={tool} onOpen={openTool} heading={heading} />}
              {page === "computers" && <ComputersPlace />}
              {page === "connections" && <ConnectionsPlace />}
              {page === "plan" && <PlanPlace />}
              {page === "about" && (tool === ARCHIVE_PAGE ? <ArchivePlace heading={heading} onOpen={onOpen} /> : <AboutPlace onProject={openProject} onArchive={() => openTool(ARCHIVE_PAGE)} />)}
              {reset && (
                <p className="lc-st-restore">
                  {/* It can't be undone (Appearance's takes your dots and picture choices with it), so it asks first. */}
                  <SureButton key={page} className="lc-linkbtn l-focus" sure="Press again to restore the defaults" onConfirm={() => (reset(), toast("Put back as it came"))}>
                    {resetWords}
                  </SureButton>
                </p>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
});
