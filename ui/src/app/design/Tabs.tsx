/*
  The Design face's open designs ("tabs"): named in the top row with a menu of them (TabTitle), each
  with its × there (and a middle-click) to close it, gone through with ⌃Tab (useTabKeys), and the one
  that shows closed with ⌘W (File › Close Design, the shell's menu while a design shows: App.tsx).
  Which are open is face.ts's, kept for the window. Since board A of 2026-12-02 the sidebar lists your
  designs (Drawer.tsx), not the open tabs; ⌃Tab goes through the open ones in the order the sidebar
  lists them (setListOrder, told by the sidebar as it draws), else, before it has drawn, by its
  Group by (VIEW_KEY, kept here and set there).

  Since the redraw (2026-12-13) the title's menu also holds what the top row's ··· held, under a
  separator (DesignFace.tsx useMore hands it in as `more`). Also here, Build in a project
  (design.attach) for a design on its own, which that menu and a design's menu in the sidebar offer:
  the tab carries on in the project.
*/
import { useEffect, useState, type ReactNode } from "react";
import { HashIcon } from "@phosphor-icons/react";
import type { Project, Thread } from "@contracts";
import { DESIGNS_FOLDER } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { getState, rpc } from "../engine";
import { closeTab, getTabs, HOME_TAB, moveTab, showTab, subscribeTabs, tabKey, useTabs, type DesignTab } from "../face";
import { I, ph } from "../icons";
import { type SideState } from "../SideList";
import { sideStateOf } from "../session-state";
import * as os from "../os";
import { Pop, Row, Sep } from "../ui";
import { dropIfUntouched, newDesign, sessionOf } from "./session";
import { design, getDesign } from "./store";

/** A frame, as the canvas's rail draws it (Rail.tsx). */
const FrameIcon = ph(HashIcon);

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

/**
  Closes a tab: what it parked in the store goes with it, and nothing of a design is touched; but a
  design still untouched since New design made it is removed too, quietly (session.ts).
*/
export function close(key: string) {
  const tab = getTabs().list.find((t) => tabKey(t) === key);
  closeTab(key);
  design.forget(key);
  if (tab?.fresh) void dropIfUntouched(tab);
}

// The last design tab closed (here, by the shell for a project that went, or in another window): the store lets its file go,
// so no watch, build check or hidden check runs on for a design nothing shows.
subscribeTabs(() => void (!getTabs().list.length && getDesign().file && design.close()));

const nameOf = (t: DesignTab) => t.title ?? "Design";

/** Choices set in this window, so a read outside React (⌃Tab) sees what the list shows even where localStorage can't keep it. */
const keptNow = new Map<string, unknown>();
/** A choice kept in localStorage (how the list shows, what you folded), read where it's needed; a private window keeps it until it closes. */
export function readKept<T>(key: string, fallback: T, ok: (v: unknown) => v is T): T {
  if (keptNow.has(key)) return keptNow.get(key) as T;
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return ok(v) ? v : fallback;
  } catch {
    return fallback;
  }
}
export function useKept<T>(key: string, fallback: T, ok: (v: unknown) => v is T) {
  const [value, setValue] = useState<T>(() => readKept(key, fallback, ok));
  const set = (v: T) => {
    setValue(v);
    keptNow.set(key, v);
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {
      // private window: the choice lasts until the window closes
    }
  };
  return [value, set] as const;
}
/** How the sidebar groups the designs (Drawer.tsx Group by), which ⌃Tab follows too. */
export type View = "folder" | "status";
export const isView = (v: unknown): v is View => v === "folder" || v === "status";
/** Designs on their own share one folder in the list, whichever project each is. */
const OWN = "own";
export const VIEW_KEY = "ld:sb-list";
/** By status's groups, in order, and the marks each holds: Needs you is waiting on you, a problem or its plan's limit, as Code's is. */
const STATUS: [string, SideState[]][] = [["Needs you", ["needs", "error", "limited"]], ["Working", ["working"]], ["Finished", ["done"]]];

/** How a design's session stands, as its row's mark shows it. */
const standOf = (t: DesignTab, threads: Thread[]) => {
  const s = sessionOf(t, threads);
  // As Code's rows mark it (session-state.ts), but a design's row has no "not started" mark.
  return { s, state: sideStateOfDesign(s) };
};
/** How a design's session stands, for a row that has the session (or none). */
export const sideStateOfDesign = (s: Thread | undefined): SideState => {
  const mark = s ? sideStateOf(s) : "done";
  return mark === "new" ? "done" : mark;
};

/** Every design as the sidebar lists it now (its folders, folded ones too, or its flat list by status), by tab key; null until it has drawn. */
let listOrder: string[] | null = null;
/** The sidebar (Drawer.tsx) says the order it lists the designs in, so ⌃Tab walks the open ones as you see them there. */
export const setListOrder = (keys: string[]) => void (listOrder = keys);

/**
  The open designs in the order ⌃Tab walks them before the sidebar has said its order, from the tabs,
  the sidebar's grouping, the sessions and the projects alone: by folder, one folder per project in
  the order their first design was opened (designs on their own share one); by status, those waiting
  on you, then at work, then the rest.
*/
function laidOut(list: DesignTab[], view: View, threads: Thread[], projects: Project[]) {
  const folderOf = (t: DesignTab) => (projects.find((p) => p.id === t.projectId)?.kind === "design" ? OWN : t.projectId);
  // By folder: one folder per project, in the order their first design was opened; designs on their own share "On its own".
  const folders: { id: string; tabs: DesignTab[] }[] = [];
  for (const t of list) {
    const id = folderOf(t);
    let f = folders.find((x) => x.id === id);
    if (!f) folders.push((f = { id, tabs: [] }));
    f.tabs.push(t);
  }
  const rank = (t: DesignTab) => (view === "folder" ? folders.findIndex((f) => f.id === folderOf(t)) : STATUS.findIndex(([, sts]) => sts.includes(standOf(t, threads).state)));
  const order = list.map((t, i) => [rank(t), i, t] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, , t]) => tabKey(t));
  return { order };
}

/**
  The top row's name of what shows (Home, or the design), and a menu of the open designs under it:
  the way between them while the sidebar is hidden, and where a tab closes (its ×, a middle-click, or
  Close at the menu's foot for the one that shows, ⌘W's). ⌃Tab and ⇧⌃Tab go through them too (useTabKeys).
  Closing never deletes or stops anything, but a design untouched since New design made it goes (close). `more`: the rows
  for the design that shows, after a separator at the menu's foot (the live server, Show in Finder, Compare, its HTML,
  Turn checks on, Build in a project).
*/
export function TabTitle({ more }: { more?: (close: () => void) => ReactNode }) {
  const { list, at } = useTabs();
  const here = list.find((t) => tabKey(t) === at);
  const name = here ? nameOf(here) : "Home";
  // The Code face's title pick (app.css .lc-tt, .lc-title): one title style in every face.
  return (
    <Pop label={`${name}: the open designs`} className="lc-tt-pop" triggerClass="lc-tt ld-tt" trigger={<><span className="lc-title">{name}</span><I.caret size={16} /></>} menu>
      {(done) => (
        <>
          <Row title="Home" icon={<I.home size={16} />} on={!here} keepIcon onPick={() => (done(), showTab(HOME_TAB))} />
          {list.map((t) => {
            const k = tabKey(t);
            return (
              // Its × beside the row, not in it (a row is a button): for the pointer, as a browser tab's is; the keyboard has ⌘W and Close below.
              // A middle-click closes it too, as the sidebar's open designs once did.
              <div key={k} className="ld-tt-r" onMouseDown={(e) => e.button === 1 && e.preventDefault()} onAuxClick={(e) => e.button === 1 && (e.preventDefault(), close(k))}>
                {/* A neutral frame in the icon place: the tick at the row's end alone says which shows; how each design stands is the sidebar's to say. */}
                <Row title={nameOf(t)} icon={<FrameIcon size={16} />} on={k === at} keepIcon onPick={() => (done(), showTab(k))} />
                <button type="button" className="ld-tt-x" tabIndex={-1} aria-label={`Close ${nameOf(t)}`} title="Close: the design stays" onClick={() => close(k)}>
                  <I.close size={16} />
                </button>
              </div>
            );
          })}
          <Sep />
          <Row title="New design" icon={<I.plus size={16} />} onPick={() => (done(), void newDesign().catch(fail))} />
          {here && <Row title={`Close ${nameOf(here)}`} note="The design stays in the sidebar" icon={<I.close size={16} />} end={os.keys("mod+w")} onPick={() => (done(), close(at))} />}
          {here && more && (
            <>
              <Sep />
              {more(done)}
            </>
          )}
        </>
      )}
    </Pop>
  );
}

/** Where ⌃Tab is someone else's: a field that takes typing (the terminal's too), or a dialog over the face. */
const notOurs = (t: EventTarget | null) =>
  (t instanceof Element && Boolean(t.closest("input, textarea, select, [contenteditable]:not([contenteditable='false']), .xterm"))) || Boolean(document.querySelector("dialog[open], [aria-modal='true']"));

/** ⌃Tab and ⇧⌃Tab: the next and the last of Home and the open designs (in the sidebar's order, folded folders too), round. Heard while Liner Design shows, and nothing that takes typing or a dialog has the keyboard. */
export function useTabKeys() {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !e.ctrlKey || e.metaKey || e.altKey || e.isComposing || notOurs(e.target)) return;
      const { list, at } = getTabs();
      // As the sidebar lists them now, whether or not it shows (it draws while hidden); an open design it doesn't list (yet) after them.
      const { threads, projects } = getState();
      const open = laidOut(list, readKept(VIEW_KEY, "folder", isView), threads, projects).order;
      const listed = listOrder ? listOrder.filter((k) => open.includes(k)) : [];
      const ring = [HOME_TAB, ...listed, ...open.filter((k) => !listed.includes(k))];
      const i = Math.max(0, ring.indexOf(at));
      e.preventDefault();
      e.stopPropagation();
      showTab(ring[(i + (e.shiftKey ? -1 : 1) + ring.length) % ring.length]);
    };
    addEventListener("keydown", on, true);
    return () => removeEventListener("keydown", on, true);
  }, []);
}

/** "Liner Designs / sign-in-screen": where a design on its own is, said short. */
export const ownPlace = (p: Project) => `${DESIGNS_FOLDER} / ${p.path.replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop()}`;

/** Moves a design on its own into a project (an existing one, or a folder that becomes one); its tab, canvas and conversation carry on. */
export async function buildIn(tab: DesignTab, to: { projectId: string } | { path: string }) {
  const from = tabKey(tab);
  const r = await rpc("design.attach", { projectId: tab.projectId, to });
  const thread = sessionOf(tab, getState().threads);
  const next: DesignTab = { projectId: r.project.id, file: r.file.id, title: r.file.title, ...(thread && r.moved.includes(thread.id) ? { threadId: thread.id } : {}) };
  design.moved(from, tabKey(next), r.project.path, r.file.id);
  moveTab(from, next);
  toast(`Moved ${r.file.title} into ${r.project.name}`, { description: r.left ?? "The canvas and the conversation carry on there.", duration: 5000 });
  return r;
}
