/*
  The rail at the window's left edge, always there: your sessions (Home), your bots, Liner Design and Liner Security, then an icon
  for each add-on app that has a page of its own; at its foot the Library, Inbox, plan usage and you. 52 wide, 8 from the edge, with 36 buttons,
  the one whose list is open filled in. Pressing one of the first four changes the list beside the rail and leaves the page.
  With the lists hidden (⌘\) it stays exactly as it is, on the page's sheet, which comes in under it, and a press opens that place's list as a
  pop-up over the page. Switched off in Settings › Bots, the Bots icon isn't there. Home and Bots wear a small blue
  dot while something finished there that you haven't opened; pointing at them opens nothing (the owner, 2026-12-23).
  Inbox wears one amber dot while anything needs you, a session or a bot; its name says how many. You are a circle with your
  initial, or a tile with the letter of the name you gave in Settings, and its menu holds a new version of the app, which puts a small
  dot on it until it goes in or you put it away, then Settings, usage, your agent tools and Add-ons; last in it Help, with what's new
  and the keys, and Quit where the app can be quit.
  Styles: rail.css (class prefix lc-rail-b, lc-rail).
*/
import { useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { botsShown, ROUTINES_ON, updateModes } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { appIcon } from "./Addon";
import { bridge } from "./bridge";
import { botsMenu } from "./bots-menu";
import { usePauseMenu } from "./bots/pause-all";
import { rpc, useEngine } from "./engine";
import { I, N } from "./icons";
import { plural } from "./model";
import { shortcutOf } from "./keymap";
import * as os from "./os";
import { initialOf } from "./person-name.ts";
import { helpPage, inboxWords, PLACE_NAME, placeSays, railPlaces, type RailPlace } from "./rail-rules.ts";
import { ContextMenu, Pop, Row, Sep, SubMenu } from "./ui";
import { appNotice, updates } from "./Updates";
import { RailUsage, usageNow } from "./UsageRing";
import { freshCount, newWords } from "./library-ui";
import { useInboxDot, useInboxWatch } from "./worklists-store";

export type RailProps = {
  /** The place whose list is open, or being shown as a pop-up: its icon is filled in. */
  at: RailPlace;
  /** Whether the lists stand beside the rail; hidden, an icon opens its list as a pop-up. */
  shown: boolean;
  /** The list open as a pop-up now, if one is. */
  pop: RailPlace | null;
  onPlace: (place: RailPlace) => void;
  bots: number;
  /** What finished on Home and with your bots and you haven't opened (rail-rules.ts placeNews): a small dot on each icon. */
  done: { code: number; bots: number };
  /** How many sessions and bots need you (inbox-list.ts countNeedsYou). */
  needs: number;
  /** An add-on panel placed as a page, and the one on screen. */
  onApp: (id: string) => void;
  appOn: string | null;
  onLibrary: () => void;
  libraryOn: boolean;
  onInbox: () => void;
  inboxOn: boolean;
  onRoutines: () => void;
  routinesOn: boolean;
  onSettings: () => void;
  onAddons: () => void;
  onUsage: () => void;
  onNewGroup?: () => void;
};

/** Each place's icon at rest and with its list open. */
const PLACE_ICON: Record<RailPlace, [ReactNode, ReactNode]> = {
  code: [<N.home />, <N.homeOn />],
  bots: [<N.bots />, <N.botsOn />],
  design: [<N.design />, <N.designOn />],
  security: [<N.security />, <N.securityOn />],
};

/** ↑ and ↓ walk the rail's icons, Home and End go to its first and last; Tab goes through them all as it does any button. */
const walk = (e: KeyboardEvent<HTMLElement>) => {
  if (e.metaKey || e.ctrlKey || e.altKey || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>(".lc-rail-b")];
  const at = all.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  e.preventDefault();
  all[e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : Math.max(0, Math.min(all.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))].focus();
};

export function Rail(p: RailProps) {
  // Read while the window is open, whichever list is: Inbox's dot is news from every project.
  useInboxWatch();
  const news = useInboxDot();
  const addons = useEngine((s) => s.addons);
  const apps = addons.filter((a) => a.panel?.place === "page" && a.enabled && !a.removed);
  const libraryNew = useEngine((s) => freshCount(s.library));
  const routines = useEngine((s) => s.routines);
  const handed = useEngine((s) => s.runs.filter((r) => r.status === "handed" && !r.test).length);
  // The menu of all your bots, from a right-click on their icon or the menu key on it.
  const [botsAt, setBotsAt] = useState<{ x: number; y: number } | null>(null);
  const pause = usePauseMenu();
  const showBots = useEngine((s) => botsShown(s.settings));
  const openBotsMenu = (at: { x: number; y: number }) => setBotsAt(at);
  const done = p.done;
  const besideIcon = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.right + 6), y: Math.round(r.top) };
  };
  const inbox = inboxWords(p.needs, news);

  /** One icon: its name to its right after a moment. */
  const icon = (o: { key: string; name: string; say?: string; on: boolean; icon: ReactNode; lit?: ReactNode; dot?: "warn" | "new"; page?: boolean; onClick: () => void; extra?: React.ButtonHTMLAttributes<HTMLButtonElement> }) => (
    <button key={o.key} type="button" className="lc-rail-b l-focus" data-name={o.name} aria-label={o.say ?? o.name} aria-current={o.on ? (o.page ? "page" : "true") : undefined} data-on={o.on || undefined} onClick={o.onClick} {...o.extra}>
      {o.on && o.lit ? o.lit : o.icon}
      {o.dot && <i className="lc-rail-dot" data-k={o.dot} aria-hidden />}
    </button>
  );

  return (
    <nav className="lc-rail" aria-label="Places" onKeyDown={walk}>
      <div className="lc-rail-top">
        {railPlaces(showBots).map((k) =>
          icon({
            key: k,
            name: PLACE_NAME[k],
            say: placeSays(k, k === "code" ? done.code : k === "bots" ? done.bots : 0),
            // Finished there while you were elsewhere. What asks you something is on Inbox.
            dot: (k === "code" && done.code) || (k === "bots" && done.bots) ? "new" : undefined,
            on: p.at === k,
            icon: PLACE_ICON[k][0],
            lit: PLACE_ICON[k][1],
            onClick: () => p.onPlace(k),
            extra: {
              "data-place": k,
              "data-quiet": p.pop !== null || undefined,
              // Hidden, it opens a pop-up; beside its list, it only changes which one shows.
              ...(p.shown ? {} : { "aria-haspopup": "dialog", "aria-expanded": p.pop === k }),
              ...(k === "bots"
                ? {
                    onContextMenu: (e: MouseEvent<HTMLButtonElement>) => (e.preventDefault(), openBotsMenu(e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : besideIcon(e.currentTarget))),
                    onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => {
                      if (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return;
                      e.preventDefault();
                      openBotsMenu(besideIcon(e.currentTarget));
                    },
                  }
                : {}),
            } as React.ButtonHTMLAttributes<HTMLButtonElement>,
          }),
        )}
        {/* Your add-on apps that are pages, each with its own icon, or a puzzle piece where it chose none. */}
        {apps.map((a) => {
          const Icon = a.panel?.icon ? appIcon(a.panel.icon) : I.puzzle;
          return icon({ key: a.id, name: a.name, on: p.appOn === a.id, page: true, icon: <Icon />, onClick: () => p.onApp(a.id) });
        })}
      </div>
      {ROUTINES_ON && icon({ key: "routines", name: "Routines", say: `Routines${handed ? `, ${handed} waiting` : routines.length ? `, ${routines.filter((r) => r.on).length} on` : ""}`, on: p.routinesOn, page: true, icon: <N.routines />, dot: handed ? "warn" : undefined, onClick: p.onRoutines })}
      {icon({ key: "library", name: libraryNew ? `Library, ${newWords(libraryNew)}` : "Library", on: p.libraryOn, page: true, icon: <N.shelf />, lit: <N.shelfOn />, dot: libraryNew ? "new" : undefined, onClick: p.onLibrary })}
      {icon({ key: "inbox", name: inbox, on: p.inboxOn, page: true, icon: <N.inbox />, lit: <N.inboxOn />, dot: p.needs > 0 || news ? "warn" : undefined, onClick: p.onInbox })}
      <RailUsage />
      <You {...p} />

      <ContextMenu at={botsAt} label="All your bots" onClose={() => setBotsAt(null)}>
        {(close) =>
          botsMenu({ bots: p.bots, pause, onNewGroup: p.onNewGroup }).map((x) => (
            <span key={x.id} className="lc-rail-mi">
              {x.parts && <Sep />}
              <Row title={x.keys ? <span data-hint={x.keys} className="lc-hintable">{x.label}</span> : x.label} icon={x.icon} note={x.note} onPick={() => (close(), x.onPick())} />
            </span>
          ))
        }
      </ContextMenu>
    </nav>
  );
}

/** You: a tile with the letter of your name (Settings › General), or without one a circle with the initial of the name your computer gives, and the menu of what is yours rather than a session's. */
function You(p: Pick<RailProps, "onSettings" | "onAddons" | "onUsage">) {
  const given = useEngine((s) => s.settings.name);
  const name = given || (window.__LINER__?.user?.trim() ?? "");
  const update = useEngine((s) => s.updates);
  const on = useEngine((s) => updateModes(s.settings).app) !== "off";
  // A new Liner Code, ready or on its way in: a dot on the circle and a row in its menu, until it goes in or you put it away (until a newer one).
  const fresh = on && update.dismissed.app !== update.app.latest && (update.app.state === "ready" || update.app.state === "downloading") ? appNotice(update.app) : null;
  const tap = useDemoTaps();
  return (
    <span className="lc-rail-you" onClick={tap}>
      <Pop
        label={`${name || "You"}: Settings, usage and more${fresh ? `. ${fresh.title}` : ""}`}
        menu
        side="right"
        triggerClass="lc-rail-b lc-rail-me"
        triggerAttrs={{ "data-name": name || "You", "data-hint": "settings" }}
        trigger={
          <>
            <b className="lc-rail-mark" data-tile={given ? "" : undefined} aria-hidden>
              {name ? initialOf(name) : <N.you />}
            </b>
            {fresh && <i className="lc-rail-dot" data-k="new" aria-hidden />}
          </>
        }
      >
        {(close) => <YouMenu {...p} fresh={fresh} close={close} />}
      </Pop>
    </span>
  );
}

/** What is yours, in groups: a new version of the app while there is one, Settings, what you use, then help and the way out. Your name is on the circle it opens from. */
function YouMenu({ fresh, close, onSettings, onAddons, onUsage }: Pick<RailProps, "onSettings" | "onAddons" | "onUsage"> & { fresh: ReturnType<typeof appNotice>; close: () => void }) {
  const providers = useEngine((s) => s.providers);
  const limits = useEngine((s) => s.limits);
  const update = useEngine((s) => s.updates.app);
  const working = useEngine((s) => s.threads.filter((t) => !t.archived && t.status === "running").length);
  // The agent tools ready to work, an account each, not the Demo nor an API endpoint, which is no tool you sign in to.
  const ready = providers.filter((x) => x.available && x.adapter && x.signedIn !== false && x.id !== "demo" && !x.endpoint).length;
  const pick = (fn: () => void) => () => (close(), fn());
  const settings = (page: string) => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: page }));
  const isReady = update.state === "ready";
  return (
    <>
      {fresh && (
        <>
          {/* A restart stops what works now, so that is said under the row, not in its tooltip alone. */}
          <Row title={isReady ? (fresh.action?.label ?? fresh.title) : fresh.title} end={isReady ? update.latest : undefined} note={working && isReady ? `${plural(working, "session")} ${working === 1 ? "is" : "are"} working` : fresh.body} tip={fresh.body} keepNote={isReady && working > 0} icon={<I.download size={16} />} disabled={!fresh.action} onPick={pick(() => fresh.action?.onClick?.())} />
          <Row title="Not now" note="Until a newer version" icon={<I.close size={16} />} onPick={pick(() => updates.dismiss("app"))} />
          <Sep />
        </>
      )}
      <Row title="Settings" icon={<I.settings size={16} />} end={hintKeys("settings") || undefined} onPick={pick(onSettings)} />
      <Sep />
      <Row title={<span data-hint="usage" className="lc-hintable">Usage and cost</span>} icon={<I.usage size={16} />} end={usageNow(limits)} onPick={pick(onUsage)} />
      <Row title="Agent tools" icon={<I.tool size={16} />} end={ready ? `${ready} ready` : "None ready"} onPick={pick(() => settings("tools"))} />
      <Row title="Add-ons" icon={<I.puzzle size={16} />} onPick={pick(onAddons)} />
      <Sep />
      <SubMenu title="Help" icon={<I.help size={16} />} label="Help">
        {() => (
          <>
            <Row title="Questions and answers" note={update.repo ? "On GitHub" : "linercode.dev"} icon={<I.comment size={16} />} onPick={pick(() => bridge.openExternal(helpPage(update.repo)))} />
            <Row title="What's new" icon={<I.sparkle size={16} />} onPick={pick(() => settings("updates"))} />
            <Row title="Keyboard shortcuts" icon={<I.keyboard size={16} />} onPick={pick(() => settings("keyboard"))} />
          </>
        )}
      </SubMenu>
      {bridge.canQuit() && <Row title="Quit Liner" icon={<I.power size={16} />} onPick={pick(() => bridge.quit())} />}
    </>
  );
}

/*
  Six taps on your circle within a few seconds show the Demo, or hide it again (the app's name carried this before
  there was a rail). The circle also opens its menu, so each tap opens or shuts it: six leave it shut.
*/
function useDemoTaps() {
  const showDemo = useEngine((s) => s.settings.showDemo === true);
  const taps = useRef<number[]>([]);
  return (e: MouseEvent) => {
    // Presses in the menu come through React's tree too (it's a portal): only the circle counts.
    if (!(e.target as HTMLElement).closest(".lc-rail-me")) return;
    const now = Date.now();
    taps.current = [...taps.current.filter((t) => now - t < 3000), now];
    if (taps.current.length < 6) return;
    taps.current = [];
    void rpc("settings.save", { showDemo: !showDemo });
    toast(showDemo ? "The Demo is hidden" : "The Demo is on", { description: showDemo ? "Bring it back in Settings › About, or tap your button at the foot of the rail six times." : "Demo run is in Who works on this, and the sample project on Home." });
  };
}

/** The keys of what the rail and its buttons do, for the hints that show while ⌘ is held (jump-hints.ts). */
export const hintKeys = (id: string) => {
  const k = shortcutOf(id);
  return k ? os.keys(k) : "";
};
