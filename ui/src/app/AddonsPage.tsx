/*
  Add-ons, from the left sidebar, laid out like a magazine: the newest add-on as the cover story,
  everything you've added on a shelf of cards with a switch on each, ideas an agent can make for you
  in Workshop, and the other ways to add one. A card opens its story: what it does, what it can
  touch, its versions, who made it, and Remove. Settings › Add-ons keeps the detailed view.

  Nothing on this page is fetched or run. A cover is the add-on's own colour broken into dots and a
  small drawing of the window with its place lit, all in CSS; the ideas are words that come with the
  app (addon-ideas.ts), and Make it only starts a Workshop session with one.

  One from GitHub or a folder gets nothing an agent's draft doesn't. The engine checks it as it
  checks theirs (engine/src/sources.ts), it's shown on the same card with the network held, and
  only that card's yes adds it. It runs where every add-on does: never inside Liner Code itself.
*/
import { lazy, Suspense, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { AddonAsk, AddonInfo, ConnectionAsk, PanelAsk, PanelIcon, PanelPlace } from "@contracts";
import { addonKey, summaryOf } from "@contracts";
import { ApprovalCard } from "@liner/pro/approval-card/approval-card";
import { toast } from "@liner/components/toast/toast";
import { appIcon, dayOf, openApp, openSession } from "./Addon";
import { ADDON_IDEAS, IDEA_SHELVES, type AddonIdea, type IdeaShelf } from "./addon-ideas";
import { bridge, isNative } from "./bridge";
import { rpc, useEngine } from "./engine";
import { I, StepMark } from "./icons";
import { plural, since } from "./model";
import { startCreator } from "./Modes";
import { STOPPED_REASON, useStoppedPanels } from "./panelLife";
import { ConfirmRow, LookAgain, NamedSwitch, Pop, Row, Sep, ShowSidebar } from "./ui";
import { PageHead } from "./system";
import { PANE_TOOL } from "./Pane";
import * as os from "./os";
import { ALL_TOOLS } from "./settings/tools";
import { Dialog } from "./system";
import "./addons-page.css";

// The by-hand form for a connection lives with Settings, which loads only when it's needed.
const AddByHand = lazy(() => import("./Settings").then((m) => ({ default: m.AddByHand })));
const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error: /, "");

/** Each add-on's colour, by its icon: the same add-on always looks the same, on its tile and its cover. */
const TINT: Record<PanelIcon | "plug", [string, string]> = {
  notes: ["oklch(0.5 0.15 258)", "#fff"],
  list: ["oklch(0.62 0.13 152)", "#fff"],
  check: ["oklch(0.62 0.13 152)", "#fff"],
  clock: ["oklch(0.86 0.1 85)", "oklch(0.4 0.08 70)"],
  star: ["oklch(0.86 0.1 85)", "oklch(0.4 0.08 70)"],
  bolt: ["oklch(0.86 0.1 85)", "oklch(0.4 0.08 70)"],
  chart: ["oklch(0.6 0.11 200)", "#fff"],
  globe: ["oklch(0.55 0.12 235)", "#fff"],
  flask: ["oklch(0.58 0.16 340)", "#fff"],
  inbox: ["oklch(0.66 0.15 45)", "#fff"],
  app: ["oklch(0.4 0.03 265)", "#fff"],
  blocks: ["oklch(0.4 0.03 265)", "#fff"],
  plug: ["oklch(0.45 0.14 285)", "#fff"],
};
/** How an add-on is drawn: its icon (a connection's is the plug) and where it shows, which its cover lights. */
type Look = { icon: PanelIcon | "plug"; place: PanelPlace | "connection" };
const lookOf = (a: AddonInfo): Look => (a.kind === "connection" || !a.panel ? { icon: "plug", place: "connection" } : { icon: a.panel.icon ?? "blocks", place: a.panel.place });
const glyphOf = (icon: Look["icon"]) => (icon === "plug" ? I.plug : appIcon(icon));
const tint = (icon: Look["icon"]) => ({ "--ao-t": TINT[icon][0], "--ao-f": TINT[icon][1] }) as CSSProperties;

/** A white tile holding the add-on's coloured mark: flat on the page with the card's ring, no drop under it. */
function Tile({ icon, size = 52, glyph = 20 }: { icon: Look["icon"]; size?: number; glyph?: number }) {
  const Icon = glyphOf(icon);
  return (
    <span className="lc-ao-tile" style={{ width: size, height: size, ...tint(icon) }} aria-hidden>
      <span style={{ width: Math.round(size * 0.73), height: Math.round(size * 0.73) }}>
        <Icon size={glyph} />
      </span>
    </span>
  );
}

/**
  A cover: the add-on's colour, broken into dots toward one corner, and a small drawing of Liner Code's
  window with the add-on's place lit: the panel beside a session, a page of its own (and its entry in
  the sidebar), or, for a connection, the chat every agent tool brings it to. Drawn in CSS, so it
  costs no picture and nothing runs to draw it.
*/
function Cover({ look, size = "card" }: { look: Look; size?: "card" | "hero" | "band" }) {
  const Icon = glyphOf(look.icon);
  const mark = (
    <span className="lc-ao-wm">
      <Icon size={size === "card" ? 10 : 13} />
    </span>
  );
  const whole = look.place === "page" || look.place === "connection";
  return (
    <span className="lc-ao-cover" data-size={size} style={tint(look.icon)} aria-hidden>
      <span className="lc-ao-win">
        <span className="lc-ao-ws">
          <u />
          <u />
          <u data-lit={look.place === "page" || undefined} />
          <u />
        </span>
        <span className="lc-ao-wc" data-lit={whole || undefined}>
          {whole ? (
            <>
              {mark}
              <u />
              <u />
              <u />
            </>
          ) : (
            <>
              <u />
              <u className="lc-ao-wq" />
              <u />
              <u />
              <u className="lc-ao-wbox" />
            </>
          )}
        </span>
        {!whole && (
          <span className="lc-ao-wd" data-lit>
            {mark}
            <u />
            <u />
            <u />
          </span>
        )}
      </span>
    </span>
  );
}

// A tab and a dock panel both open in the panel now, under ··· › Your apps (Switcher.tsx), so they are told the same way.
const SHOWS: Record<PanelPlace, string> = { page: "Its own page, from the sidebar", tab: "In the panel beside your sessions, under ··· › Your apps", dock: "In the panel beside your sessions, under ··· › Your apps" };
const KIND: Record<PanelPlace, string> = { page: "App · its own page", tab: "App · beside your sessions", dock: "Panel · beside your sessions" };
const kindOf = (a: AddonInfo) => (a.panel ? KIND[a.panel.place] : "Connection · every agent tool");

/** What it can touch, a row each with its icon: "This project's files", then the internet, which is always said. */
function touchRows(a: AddonInfo): { icon: ReactNode; words: string; none?: boolean }[] {
  const p = a.panel;
  // A ported plugin's program reaches what its page can't: its card said how far.
  if (p?.dsh?.host || (!p && a.dsh)) return [{ icon: <I.chip size={14} />, words: "Its own program on this Mac: your files and the internet, as its card said" }, ...(p?.access.ai ? [{ icon: <I.sparkle size={14} />, words: "A model you pick" }] : [])];
  if (!p) {
    return [
      { icon: <I.plug size={14} />, words: `Every agent tool: ${ALL_TOOLS}` },
      a.secrets.length ? { icon: <I.lock size={14} />, words: `Signs in with your ${a.secrets.map((k) => k.label).join(" and ")}` } : { icon: <I.lock size={14} />, words: "It needs no key", none: true },
    ];
  }
  const x = p.access;
  const rows: { icon: ReactNode; words: string; none?: boolean }[] = [];
  if (x.files) rows.push({ icon: <I.file size={14} />, words: "This project's files" });
  if (x.sessions === "this") rows.push({ icon: <I.tab size={14} />, words: p.place === "tab" ? "This session" : "The session it's beside" });
  if (x.sessions === "all") rows.push({ icon: <I.tab size={14} />, words: "Your sessions' titles and changes" });
  if (x.composer) rows.push({ icon: <I.edit size={14} />, words: "The message box, to put text in for you" });
  if (x.storage) rows.push({ icon: <I.box size={14} />, words: rows.length ? "Its own storage" : "Only its own storage" });
  if (x.ai) rows.push({ icon: <I.sparkle size={14} />, words: "A model you pick" });
  rows.push(x.network ? { icon: <I.globe size={14} />, words: `${x.network}, and no other address` } : { icon: <I.globe size={14} />, words: "No internet", none: true });
  return rows;
}

/** Who added it: an agent in a session (a link to it), or you, from GitHub or a folder. */
function madeBy(a: AddonInfo, open: boolean): ReactNode {
  if (a.by.from) return `You, from ${a.by.from}`;
  if (!a.by.title) return a.by.agent;
  return (
    <>
      {a.by.agent}, in{" "}
      {open && a.by.threadId ? (
        <button type="button" className="lc-ao-link l-focus" onClick={() => openSession(a.by.threadId!)}>
          “{a.by.title}”
        </button>
      ) : (
        `“${a.by.title}”`
      )}
    </>
  );
}
/** The byline under a name: "Made by Opus 5.5, in “Notes beside the session”", or "You added it from github.com/…". */
const byline = (a: AddonInfo, open: boolean): ReactNode => (a.by.from ? `You added it from ${a.by.from}` : <>Made by {madeBy(a, open)}</>);
/** When its version in use came, for sorting the shelf newest first and for the byline. */
const whenOf = (a: AddonInfo) => a.dates?.[a.version] ?? a.by.at;
const dayWords = (at: number) => (new Date(at).toDateString() === new Date().toDateString() ? "today" : dayOf(at));

export function AddonsPage({ sidebar, onSidebar, onMake }: { sidebar: boolean; onSidebar: () => void; onMake: () => void }) {
  const addons = useEngine((x) => x.addons);
  const off = useEngine((x) => x.addonsOff);
  const threads = useEngine((x) => x.threads);
  const stopped = useStoppedPanels();
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<"source" | "connect" | null>(null);
  const [looking, setLooking] = useState(false);
  const [shelf, setShelf] = useState<IdeaShelf>("day");
  const [showRemoved, setShowRemoved] = useState(false);
  // Newest first: the one at the front is the cover story.
  const shown = addons.filter((a) => !a.removed).sort((x, y) => whenOf(y) - whenOf(x));
  const removed = addons.filter((a) => a.removed);
  const picked = addons.find((a) => a.id === open);
  const update = (id: string, p: { enabled?: boolean; version?: number; removed?: boolean }) => void rpc("addons.update", { id, ...p }).catch(fail);
  const failed = (a: AddonInfo) => a.enabled && stopped.has(a.id);
  // A panel runs only where it's shown, and nothing is shown behind this page: Retry goes to where it
  // ran, its session or its own page, and the frame that comes up there is the retry. Its Problem
  // stays until that frame is back (panelLife.ts), and comes back if it stops again.
  const retry = (a: AddonInfo) => {
    const at = threads.find((t) => t.id === stopped.get(a.id) && !t.archived);
    if (at && a.panel && a.panel.place !== "page") openSession(at.id, { id: a.id, place: a.panel.place });
    else openApp({ id: a.id, place: "page" });
  };
  const refresh = () => {
    setLooking(true);
    void rpc("addons.list", {})
      .catch(fail)
      .finally(() => setLooking(false));
  };
  const lead = !sidebar && <ShowSidebar onShow={onSidebar} />;
  if (picked && !picked.removed)
    return (
      <div className="lc-apppage lc-ao-page">
        <Story a={picked} lead={lead} failed={failed(picked)} onRetry={() => retry(picked)} onToggle={(enabled) => update(picked.id, { enabled })} onClose={() => setOpen(null)} />
      </div>
    );
  const cover = shown[0];
  const on = shown.filter((a) => a.enabled).length;
  return (
    <div className="lc-apppage lc-ao-page">
      {/* The one page header (board 2 topic 3): the title, how many are added, and the page's two actions at 28. */}
      <PageHead title="Add-ons" count={shown.length ? `${shown.length} added` : undefined} lead={lead}>
        <LookAgain size="md" looking={looking} onLook={refresh} />
        <span className="lc-ao-split">
          <button type="button" className="lc-btn l-focus" data-kind="accent" onClick={() => setAdding("source")}>
            <I.plus size={14} />
            Add one
          </button>
          {/* The other ways, in the one menu shape: each way's note is its row's tooltip. */}
          <Pop label="More ways to add one" menu align="end" width={260} triggerClass="lc-btn lc-ao-split-more" triggerAttrs={{ "data-kind": "accent" }} trigger={<I.chevD size={12} />}>
            {(close) => (
              <>
                <Row title="Make one with an agent" note="Describe it, and Workshop builds it" icon={<I.mark size={14} />} onPick={() => (close(), onMake())} />
                <Row title="From GitHub, npm or a folder" note="One someone else made, or a DeepSeek Harness plugin" icon={<I.link size={14} />} onPick={() => (close(), setAdding("source"))} />
                <Row title="Connect a service" note="Linear, Sentry and others, with a key" icon={<I.plug size={14} />} onPick={() => (close(), setAdding("connect"))} />
              </>
            )}
          </Pop>
        </span>
      </PageHead>
      <div className="lc-ao-scroll">
        <div className="lc-ao-col">
          {off && <p className="lc-ao-banner">Add-ons are off until Liner Code starts again: none reach any tool.</p>}
          {cover ? (
            <CoverStory a={cover} failed={failed(cover)} onOpen={() => setOpen(cover.id)} onRetry={() => retry(cover)} onToggle={(enabled) => update(cover.id, { enabled })} />
          ) : (
            <FirstCover onMake={onMake} onSource={() => setAdding("source")} />
          )}
          {(shown.length > 0 || removed.length > 0) && (
            <section className="lc-ao-sec" aria-labelledby="lc-ao-shelf">
              <div className="lc-ao-sh">
                <h2 id="lc-ao-shelf">On your shelf</h2>
                {shown.length > 0 && <span className="lc-ao-n">{on === shown.length ? (on === 1 ? "on" : "all on") : on === 0 ? (shown.length === 1 ? "off" : "all off") : `${on} of ${shown.length} on`}</span>}
                <span className="lc-grow" />
                {removed.length > 0 && (
                  <button type="button" className="lc-ao-quiet l-focus" aria-expanded={showRemoved} onClick={() => setShowRemoved((x) => !x)}>
                    Removed · {removed.length}
                    <I.chevD size={12} />
                  </button>
                )}
              </div>
              {showRemoved && (
                <div className="lc-ao-removed">
                  {removed.map((a) => (
                    <div key={a.id} className="lc-ao-row" data-removed>
                      <Tile icon={lookOf(a).icon} size={40} glyph={16} />
                      <span>
                        <b>{a.name}</b>
                        <small>Removed {since(a.removed!)}. Its files are kept, so it can come back.</small>
                      </span>
                      <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => update(a.id, { removed: false })}>
                        Bring it back
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {shown.length > 0 && (
                <div className="lc-ao-grid">
                  {shown.map((a) => (
                    <ShelfCard key={a.id} a={a} failed={failed(a)} onOpen={() => setOpen(a.id)} onRetry={() => retry(a)} onToggle={(enabled) => update(a.id, { enabled })} />
                  ))}
                  <button type="button" className="lc-ao-new l-focus" onClick={onMake}>
                    <span>
                      <I.plus size={18} />
                    </span>
                    <b>Make one with an agent</b>
                    <small>Say what you'd like. Workshop builds it, and you see its card before it's added.</small>
                  </button>
                </div>
              )}
            </section>
          )}
          <section className="lc-ao-sec" aria-labelledby="lc-ao-ideas">
            <div className="lc-ao-sh">
              <h2 id="lc-ao-ideas">Ideas an agent can make</h2>
              <span className="lc-grow" />
              <div className="lc-ao-tabs" role="tablist" aria-label="Kinds of idea">
                {IDEA_SHELVES.map((s) => (
                  <button key={s.id} type="button" role="tab" className="l-focus" aria-selected={shelf === s.id} onClick={() => setShelf(s.id)}>
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
            <p className="lc-ao-lede">Pick one and Workshop makes it in a new session, with your model. These ideas are words that come with Liner Code: nothing is downloaded.</p>
            <div className="lc-ao-grid" role="tabpanel">
              {ADDON_IDEAS.filter((x) => x.shelf === shelf).map((x) => (
                <IdeaCard key={x.id} x={x} />
              ))}
            </div>
          </section>
          <section className="lc-ao-sec" aria-labelledby="lc-ao-ways">
            <div className="lc-ao-sh">
              <h2 id="lc-ao-ways">Other ways in</h2>
            </div>
            <div className="lc-ao-ways">
              <button type="button" className="l-focus" onClick={() => setAdding("source")}>
                <span>
                  <I.link size={16} />
                </span>
                <span>
                  <b>From GitHub, npm or a folder</b>
                  <small>One someone else made, or a DeepSeek Harness plugin. You see what it can touch first.</small>
                </span>
              </button>
              <button type="button" className="l-focus" onClick={() => setAdding("connect")}>
                <span>
                  <I.plug size={16} />
                </span>
                <span>
                  <b>Connect a service</b>
                  <small>Linear, Sentry and others, with a key kept in {os.keyStore("this Mac's keychain")}.</small>
                </span>
              </button>
              <button type="button" className="l-focus" onClick={onMake}>
                <span>
                  <I.mark size={16} />
                </span>
                <span>
                  <b>Describe your own</b>
                  <small>Anything that isn't above. An agent makes it in Workshop.</small>
                </span>
              </button>
            </div>
          </section>
        </div>
      </div>
      {adding === "source" && (
        <AddFrom
          onClose={() => setAdding(null)}
          onMake={() => {
            setAdding(null);
            onMake();
          }}
        />
      )}
      {/* Connect a service is the one dialog (system.tsx), drawn by the form itself (Settings.tsx AddByHand) so its Add it sits in the dialog's foot. */}
      {adding === "connect" && (
        <Suspense fallback={null}>
          <AddByHand dialog onDone={() => setAdding(null)} />
        </Suspense>
      )}
    </div>
  );
}

type CardProps = { a: AddonInfo; failed: boolean; onOpen: () => void; onRetry: () => void; onToggle: (enabled: boolean) => void };

/** The switch, or Retry when it stopped: the one thing to do with an add-on without opening it. */
function Act({ a, failed, onRetry, onToggle }: Omit<CardProps, "onOpen">) {
  return failed ? (
    <button type="button" className="lc-btn" data-size="sm" title="Opens it where it ran, which starts it again" onClick={onRetry}>
      Retry
    </button>
  ) : (
    <NamedSwitch name={a.enabled ? `Turn off ${a.name}` : `Turn on ${a.name}`} checked={a.enabled} onCheckedChange={onToggle} />
  );
}

/** The cover story: the newest add-on, large, with who made it and what it touches in a few chips. */
function CoverStory({ a, failed, onOpen, onRetry, onToggle }: CardProps) {
  const threads = useEngine((x) => x.threads);
  const look = lookOf(a);
  const page = a.panel?.place === "page" && a.enabled && !failed;
  const chips = [{ icon: look.place === "page" ? <I.app size={13} /> : look.place === "connection" ? <I.plug size={13} /> : <I.panel size={13} />, words: look.place === "page" ? "Its own page" : look.place === "connection" ? "Every agent tool" : "Beside your sessions" }, ...touchRows(a).filter((r) => r.words)].slice(0, 4);
  return (
    <section className="lc-ao-hero" aria-labelledby="lc-ao-hero-t" data-off={!a.enabled || undefined}>
      <div className="lc-ao-hero-tx">
        <span className="lc-ao-kick">Latest on your shelf</span>
        <h2 id="lc-ao-hero-t">
          {a.name}
          {failed && <StepMark state="failed" size={14} label="Ran into a problem" className="lc-ao-mk" />}
        </h2>
        <p className="lc-ao-deck" data-state={failed ? "failed" : undefined}>
          {failed ? STOPPED_REASON : summaryOf(a)}
        </p>
        <p className="lc-ao-by">
          {byline(a, threads.some((t) => t.id === a.by.threadId))} · v{a.version} · {dayWords(whenOf(a))}
        </p>
        <div className="lc-ao-do">
          {failed ? (
            <button type="button" className="lc-btn l-focus" data-kind="accent" title="Opens it where it ran, which starts it again" onClick={onRetry}>
              Retry
            </button>
          ) : page ? (
            <button type="button" className="lc-btn l-focus" data-kind="accent" onClick={() => openApp({ id: a.id, place: "page" })}>
              Open it
            </button>
          ) : (
            !a.enabled && (
              <button type="button" className="lc-btn l-focus" data-kind="accent" onClick={() => onToggle(true)}>
                Turn it on
              </button>
            )
          )}
          <button type="button" className="lc-btn l-focus" data-kind="ghost" onClick={onOpen}>
            Read more
            <I.chevR size={12} />
          </button>
          {a.enabled && !failed && (
            <span className="lc-ao-hero-sw">
              <NamedSwitch name={`Turn off ${a.name}`} checked onCheckedChange={onToggle} />
            </span>
          )}
        </div>
        <div className="lc-ao-chips">
          {chips.map((c) => (
            <span key={c.words} className="lc-ao-chip">
              {c.icon}
              {c.words}
            </span>
          ))}
        </div>
      </div>
      <Cover look={look} size="hero" />
    </section>
  );
}

/** Nothing added yet: the cover says what an add-on is and how one comes, with the way to make one. */
function FirstCover({ onMake, onSource }: { onMake: () => void; onSource: () => void }) {
  return (
    <section className="lc-ao-hero" aria-labelledby="lc-ao-hero-t">
      <div className="lc-ao-hero-tx">
        <span className="lc-ao-kick">Your first add-on</span>
        <h2 id="lc-ao-hero-t">Say what you'd like. An agent makes it.</h2>
        <p className="lc-ao-deck">A panel beside your sessions, a page of its own, or a connection your agents can use. Workshop builds it, and nothing goes in without your yes.</p>
        <div className="lc-ao-do">
          <button type="button" className="lc-btn l-focus" data-kind="accent" onClick={onMake}>
            <I.mark size={14} />
            Make one with an agent
          </button>
          <button type="button" className="lc-btn l-focus" data-kind="ghost" onClick={onSource}>
            From GitHub or a folder
          </button>
        </div>
        <div className="lc-ao-chips">
          <span className="lc-ao-chip">
            <I.lock size={13} />
            Runs sealed, never inside Liner Code
          </span>
          <span className="lc-ao-chip">
            <I.eye size={13} />
            You see what it can touch first
          </span>
        </div>
      </div>
      <Cover look={{ icon: "check", place: "dock" }} size="hero" />
    </section>
  );
}

/** One card on the shelf: its cover and name open its story; its switch (or Retry) works in place. */
function ShelfCard({ a, failed, onOpen, onRetry, onToggle }: CardProps) {
  return (
    <article className="lc-ao-card" data-off={!a.enabled || undefined} data-state={failed ? "failed" : undefined}>
      {/* The cover opens it too, for the pointer; the keyboard has the name, so the cover is no second stop. */}
      <button type="button" className="lc-ao-card-cover" tabIndex={-1} aria-hidden onClick={onOpen}>
        <Cover look={lookOf(a)} />
      </button>
      <div className="lc-ao-card-bd">
        <div className="lc-ao-card-nm">
          <button type="button" className="lc-ao-card-t l-focus" aria-label={`Details for ${a.name}`} onClick={onOpen}>
            {a.name}
          </button>
          {failed && <StepMark state="failed" size={12} label="Ran into a problem" className="lc-ao-mk" />}
          <span className="lc-grow" />
          <Act a={a} failed={failed} onRetry={onRetry} onToggle={onToggle} />
        </div>
        <p>{failed ? STOPPED_REASON : summaryOf(a)}</p>
        <small>
          {kindOf(a)} · v{a.version}
        </small>
      </div>
    </article>
  );
}

/** An idea: its colour and mark, its name and line, what it would touch, and Make it, which starts Workshop with its ask. */
function IdeaCard({ x }: { x: AddonIdea }) {
  return (
    <article className="lc-ao-card lc-ao-idea">
      <span className="lc-ao-cover" data-size="strip" style={tint(x.icon)} aria-hidden>
        <Tile icon={x.icon} size={44} glyph={18} />
      </span>
      <div className="lc-ao-card-bd">
        <div className="lc-ao-card-nm">
          <b>{x.name}</b>
        </div>
        <p>{x.line}</p>
        <div className="lc-ao-go">
          <small>{x.shows}</small>
          <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" aria-label={`Make ${x.name} with an agent`} onClick={() => void startCreator({ title: x.name, text: x.ask })}>
            <I.mark size={12} />
            Make it
          </button>
        </div>
      </div>
    </article>
  );
}

/**
  One add-on's story, in the page's place with the way back to Add-ons: its cover, its name and who
  made it with its switch, what it does, what it can touch, its versions (and a way to any kept one),
  and its facts. Ask an agent to change it, its files, and Remove, which keeps its files so it can
  come back, are in its ···.
*/
function Story({ a, lead, failed, onRetry, onToggle, onClose }: { a: AddonInfo; lead: ReactNode; failed: boolean; onRetry: () => void; onToggle: (enabled: boolean) => void; onClose: () => void }) {
  const projects = useEngine((x) => x.projects);
  const keys = useEngine((x) => x.keys);
  const threads = useEngine((x) => x.threads);
  const home = useEngine((x) => x.home);
  const [files, setFiles] = useState<{ path: string; size: number }[] | null>(null);
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && onClose();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [onClose]);
  // Another version has other files: the list shown was the old one's.
  useEffect(() => setFiles(null), [a.id, a.version]);
  const update = (p: { version?: number; removed?: boolean }) => rpc("addons.update", { id: a.id, ...p });
  const prev = Math.max(0, ...a.versions.filter((v) => v < a.version));
  const latest = Math.max(...a.versions);
  const day = a.dates?.[a.version];
  const when = day ? (dayWords(day) === "today" ? "updated today" : dayOf(day)) : "";
  const where = a.project ? (projects.find((p) => p.id === a.project)?.name ?? "One project") : "Every project";
  const missing = a.secrets.filter((k) => !k.optional && !keys.includes(addonKey(a.id, k.name)));
  const look = lookOf(a);
  const facts: [string, ReactNode][] = a.panel
    ? [
        ["Shows", a.panel.place === "page" ? `Its own page, from ${a.name} in the sidebar` : SHOWS[a.panel.place]],
        ...(a.panel.dsh?.tools?.length ? [["Gives your agents", a.panel.dsh.tools.join(", ")] as [string, ReactNode]] : []),
        ["Version", [`v${a.version}`, when, a.version < latest ? `v${latest} is kept` : ""].filter(Boolean).join(" · ")],
        [a.by.from ? "Added by" : "Made by", madeBy(a, threads.some((t) => t.id === a.by.threadId))],
        ["Projects", a.panel.place === "page" ? "Every project" : where],
      ]
    : [
        ["Works with", ALL_TOOLS],
        ...(a.dsh
          ? ([
              ["Runs", "Its own program on this Mac: your files and the internet, as its card said"],
              ["Gives your agents", (a.dsh.tools ?? []).join(", ")],
            ] as [string, ReactNode][])
          : []),
        ["Signs in", !a.secrets.length ? "It needs no key" : missing.length ? `Its ${missing[0].label} is missing: type it in Settings › Add-ons` : `With your ${a.secrets.map((k) => k.label).join(" and ")}, kept in ${os.keyStore("this Mac's keychain")}`],
        ["Version", [`v${a.version}`, when, a.version < latest ? `v${latest} is kept` : ""].filter(Boolean).join(" · ")],
        ["Added by", madeBy(a, threads.some((t) => t.id === a.by.threadId))],
        ["Projects", where],
      ];
  const showFiles = async () => {
    if (files) return setFiles(null);
    if (!a.panel) return setFiles([{ path: "addon.json", size: 0 }]);
    try {
      const got = await rpc("addons.files", { id: a.id });
      setFiles(Object.entries(got.files).map(([path, text]) => ({ path, size: new Blob([text]).size })));
    } catch (e) {
      fail(e);
    }
  };
  const change = () => {
    onClose();
    void startCreator({ title: `Change ${a.name}`, text: `I'd like to change the ${a.name} add-on (${a.id}). Read how it is now with liner_inspect, then ask me what to change.` });
  };
  // Remove keeps the files, so it asks in the ··· as a confirm row that isn't red.
  const remove = () => void update({ removed: true }).then(() => (toast(`Removed ${a.name}`, { description: "Its files are kept: Bring it back, under Removed, returns it." }), onClose()), fail);
  const useVersion = (v: number) => void update({ version: v }).then(() => toast(`${a.name} is on v${v}`), fail);
  const page = a.panel?.place === "page" && a.enabled;
  const versions = [...a.versions].sort((x, y) => y - x);
  return (
    <>
      <header className="lc-top" data-drag>
        {lead}
        <button type="button" className="lc-apppage-back l-focus" onClick={onClose}>
          <I.back size={14} />
          <span>Add-ons</span>
        </button>
        <span className="lc-quiet" aria-hidden>
          /
        </span>
        <span className="lc-apppage-name">
          <h1 className="lc-title">{a.name}</h1>
        </span>
        <span className="lc-grow" data-drag />
        <Pop label={`More for ${a.name}`} menu align="end" width={260} triggerClass={PANE_TOOL} triggerAttrs={{ title: "More" }} trigger={<I.more size={16} />}>
          {(close) => (
            <>
              {prev > 0 && <Row title={`Back to v${prev}`} icon={<I.undo size={14} />} onPick={() => (close(), useVersion(prev))} />}
              {a.version < latest && <Row title={`Up to v${latest}`} icon={<I.download size={14} />} onPick={() => (close(), useVersion(latest))} />}
              {/* Someone else's package: it changes with its next version from npm, not by an agent's edit. */}
              {!a.panel?.dsh && <Row title="Ask an agent to change it" icon={<I.mark size={14} />} onPick={() => (close(), change())} />}
              <Row title="Its files" note="The list, on this page" icon={<I.file size={14} />} on={Boolean(files)} onPick={() => (close(), void showFiles())} />
              <Sep />
              <ConfirmRow title="Remove" sure="Remove it" sureNote="It turns off everywhere. Its files are kept, so it can come back." icon={<I.trash size={14} />} onConfirm={() => (close(), remove())} />
            </>
          )}
        </Pop>
      </header>
      <div className="lc-ao-scroll">
        <article className="lc-ao-col lc-ao-story" aria-labelledby="lc-ao-story-t">
          <Cover look={look} size="band" />
          <div className="lc-ao-story-head">
            <Tile icon={look.icon} size={72} glyph={28} />
            <div>
              <span className="lc-ao-kick">{kindOf(a)}</span>
              <h2 id="lc-ao-story-t">
                {a.name}
                {failed && <StepMark state="failed" size={14} label="Ran into a problem" className="lc-ao-mk" />}
              </h2>
              <p className="lc-ao-by">
                {byline(a, threads.some((t) => t.id === a.by.threadId))}
              </p>
            </div>
            <span className="lc-grow" />
            {page && !failed && (
              <button type="button" className="lc-btn l-focus" data-kind="accent" onClick={() => (onClose(), openApp({ id: a.id, place: "page" }))}>
                Open it
              </button>
            )}
            {failed ? (
              <button type="button" className="lc-btn l-focus" data-kind="accent" title="Opens it where it ran, which starts it again" onClick={onRetry}>
                Retry
              </button>
            ) : (
              <span className="lc-ao-story-sw">
                {a.enabled ? "On" : "Off"}
                <NamedSwitch name={a.enabled ? `Turn off ${a.name}` : `Turn on ${a.name}`} checked={a.enabled} onCheckedChange={onToggle} />
              </span>
            )}
          </div>
          <div className="lc-ao-story-cols">
            <div className="lc-ao-story-main">
              <h3>What it does</h3>
              <p className="lc-ao-read">{failed ? STOPPED_REASON : summaryOf(a)}</p>
              {a.description && a.description.trim() !== summaryOf(a) && <p className="lc-ao-read lc-ao-soft">{a.description}</p>}
              <h3>What it can touch</h3>
              <ul className="lc-ao-touch">
                {touchRows(a)
                  .filter((r) => r.words)
                  .map((r) => (
                    <li key={r.words} data-none={r.none || undefined}>
                      {r.icon}
                      {r.words}
                    </li>
                  ))}
              </ul>
              {versions.length > 1 && (
                <>
                  <h3>Versions</h3>
                  <ol className="lc-ao-vers">
                    {versions.map((v) => (
                      <li key={v} data-now={v === a.version || undefined}>
                        <i aria-hidden />
                        <b>
                          v{v}
                          {v === a.version ? " · in use" : " · kept"}
                        </b>
                        <span>{a.dates?.[v] ? dayOf(a.dates[v]) : ""}</span>
                        {v !== a.version && (
                          <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => useVersion(v)}>
                            {v < a.version ? `Back to v${v}` : `Up to v${v}`}
                          </button>
                        )}
                      </li>
                    ))}
                  </ol>
                </>
              )}
              {files && (
                <>
                  <h3>Its files</h3>
                  <p className="lc-ao-path lc-mono">{os.tilde(`${home}/addons/${a.id}/v${a.version}`)}</p>
                  <ul className="lc-ao-files">
                    {files.map((f) => (
                      <li key={f.path}>
                        <I.file size={14} />
                        <code>{f.path}</code>
                        <span>{f.size > 0 ? (f.size < 1000 ? `${f.size} B` : `${Math.round(f.size / 1000)} KB`) : ""}</span>
                      </li>
                    ))}
                  </ul>
                  {isNative() && (
                    <button type="button" className="lc-ao-quiet l-focus" onClick={() => bridge.reveal(`${home}/addons/${a.id}/v${a.version}`)}>
                      <I.folder size={14} />
                      Show in {os.fileManager}
                    </button>
                  )}
                </>
              )}
            </div>
            <dl className="lc-ao-facts">
              {facts.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </article>
      </div>
    </>
  );
}

type Opened = { token: string; from: string; ask: AddonAsk };

/**
  From GitHub or a folder: an address or a folder, then the card. "Add" asks the engine to fetch and
  check it; nothing is kept until the card's yes, and closing the dialog drops what was fetched.
*/
function AddFrom({ onClose, onMake }: { onClose: () => void; onMake: () => void }) {
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const [about, setAbout] = useState(false);
  const [opened, setOpened] = useState<Opened | null>(null);
  // Whatever was fetched and not answered goes when the dialog does.
  useEffect(() => () => void (opened && rpc("addons.drop", { token: opened.token }).catch(() => {})), [opened]);
  const look = async () => {
    setBusy(true);
    setWhy("");
    try {
      setOpened(await rpc("addons.source", { source }));
    } catch (e) {
      setWhy(message(e));
    } finally {
      setBusy(false);
    }
  };
  const pick = () =>
    void bridge.pickFolder().then((p) => {
      if (p) setSource(p);
    });
  return (
    <Dialog onClose={onClose} title="Add an add-on" width={520} className="lc-ao-add" primary={opened ? undefined : { label: busy ? (/github/i.test(source) ? "Fetching it from GitHub…" : /^\s*[~/.]|^\s*[A-Za-z]:\\/.test(source) ? "Reading it…" : "Fetching it from npm…") : "Add", disabled: !source.trim() || busy, onClick: () => void look() }}>
      {opened ? (
        <SourceCard
          o={opened}
          onAdded={(a) => {
            setOpened(null);
            onClose();
            toast.success(`${a.name} is added`, a.panel?.place === "page" ? { action: { label: "Open", onClick: () => openApp({ id: a.id, place: "page" }) } } : undefined);
          }}
          onNo={() => setOpened(null)}
        />
      ) : (
        <form
          className="lc-ao-from"
          onSubmit={(e) => {
            e.preventDefault();
            if (source.trim() && !busy) void look();
          }}
        >
          <p>Paste a GitHub address or a DeepSeek Harness plugin on npm, or choose a folder that has an add-on in it.</p>
          <input className="lc-input" type="text" aria-label="Where the add-on is" placeholder="github.com/someone/liner-pomodoro, or dsh-media-desk" spellCheck={false} autoComplete="off" autoFocus data-autofocus value={source} onChange={(e) => (setSource(e.target.value), setWhy(""))} aria-invalid={Boolean(why) || undefined} aria-describedby={why ? "lc-ao-why" : undefined} />
          {why && (
            <p id="lc-ao-why" className="lc-ao-why" role="alert">
              {why}
            </p>
          )}
          <div className="lc-ao-from-row">
            <button type="button" className="lc-ao-quiet l-focus" aria-expanded={about} onClick={() => setAbout((x) => !x)}>
              <I.chevR size={12} />
              What can I add?
            </button>
            <span className="lc-grow" />
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={pick}>
              <I.folder size={14} />
              Choose a folder…
            </button>
          </div>
          {about && (
            <p className="lc-ao-about">
              A connection, which lets your agents work with a service, or a panel or app, which shows beside your sessions or on a page of its own. It's a folder with an addon.json in it. On GitHub, paste the repository's address, or the address of the folder in it that holds the add-on. A DeepSeek Harness plugin on npm comes in by its name (dsh-media-desk, or npm i dsh-media-desk) when it has a page, a panel or an MCP server.
            </p>
          )}
          <div className="lc-ao-trust">
            <I.alert size={16} />
            <span>Add only what you trust. Before it's turned on, you'll see what it can touch, and it never runs inside Liner Code itself.</span>
          </div>
          <button type="button" className="lc-ao-quiet lc-ao-make l-focus" onClick={onMake}>
            <I.mark size={14} />
            Or describe it, and an agent makes it in Workshop
          </button>
        </form>
      )}
    </Dialog>
  );
}

/**
  A DeepSeek Harness plugin's card: its package, and when it has a program of its own, exactly what
  that program may do here and the tools it gives your agents, held to allow like the network. What
  of it Liner Code doesn't have is said, so nothing half-works by surprise. One that draws nothing
  and only gives tools is a connection: its program is the server every agent tool gets. What it
  tells your agents with its tools is there to read, folded, as read from its code; what its
  program works out as it runs (a tool's description, more words) can't be, and the card says so.
*/
function DshCard({ o, p: a, more, aside, yes, no }: { o: Opened; p: PanelAsk | ConnectionAsk; more: boolean; aside: (label: string) => ReactNode; yes: () => Promise<void>; no: () => Promise<void> }) {
  const d = a.dsh!;
  const p = a.kind === "panel" ? (a as PanelAsk) : null;
  const gives = d.gives ?? [];
  const mb = (n: number) => (n < 1_000_000 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1_000_000).toFixed(1)} MB`);
  const fields = [
    { label: "Plugin", value: <span className="lc-addon-wrap"><code className="lc-addon-mono">{d.package} {d.version}</code> · {mb(d.size)}</span> },
    { label: "Program", value: <span className="lc-addon-wrap lc-addon-long">{d.host ? (d.sandbox ?? "Runs as you, with no sandbox here: it can read and change your files and reach the internet.") : "None: only its page, in a sealed frame with no network"}</span> },
    ...(gives.length
      ? [
          {
            label: "Gives your agents",
            value: (
              <span className="lc-addon-wrap">
                {gives.map((t) => (
                  <span key={t.name} style={{ display: "block" }}>
                    <code className="lc-addon-mono">{t.name}</code>
                    {t.description ? ` · ${t.description.length > 140 ? `${t.description.slice(0, 139)}…` : t.description}` : <span className="lc-quiet"> · Described by its program as it runs.</span>}
                  </span>
                ))}
              </span>
            ),
          },
        ]
      : []),
    ...(d.instructions || d.instructionsLive
      ? [
          {
            label: "Tells them",
            value: (
              <details className="lc-ao-told">
                <summary className="l-focus">
                  <I.chevR size={12} />
                  What it tells your agents
                </summary>
                {d.instructions && <div className="lc-ao-told-text">{d.instructions}</div>}
                {d.instructionsLive && <p className="lc-ao-told-note">{d.instructions ? "Its program also works out more as it runs, which can't be shown here." : "Its program works out what it tells them as it runs, which can't be shown here."}</p>}
              </details>
            ),
          },
        ]
      : []),
    ...(p?.access.ai ? [{ label: "Model", value: "Asks a model you pick, billed to that model's account. Just a model: no tools or files" }] : []),
    ...(d.host ? [{ label: "Keeps", value: "What it makes, in Liner Code's DeepSeek Harness folder" }] : []),
    // Where it may save what you write in it: a folder Liner Code makes for it, or why it gets none.
    ...(d.saves
      ? [
          {
            label: "Saves",
            value: d.saves.why ? (
              <span className="lc-addon-wrap lc-addon-long lc-ao-cant">
                Can't save to {os.tilde(d.saves.path)}: {d.saves.why}
              </span>
            ) : (
              <span className="lc-addon-wrap lc-addon-long">Saves to {os.tilde(d.saves.path)}, a folder Liner Code makes for it</span>
            ),
          },
        ]
      : []),
    ...(d.left.length ? [{ label: "Left out", value: <span className="lc-addon-wrap">{d.left.map((l) => <span key={l} style={{ display: "block" }}>{l}</span>)}</span> }] : []),
    ...(a.replaces ? [{ label: "Replaces", value: `v${a.replaces}, which stays kept` }] : []),
    { label: "Where", value: !p ? `Every agent tool (${ALL_TOOLS}), in every project` : p.place === "page" ? "Under Add-ons, in the left sidebar" : "In the panel, under ··· › Your apps, in every project" },
    ...(more
      ? [
          ...(a.description ? [{ label: "About", value: <span className="lc-addon-wrap">{a.description}</span> }] : []),
          { label: "Manifest", value: <pre className="lc-ask-cmd lc-addon-json">{a.manifest}</pre> },
        ]
      : []),
  ];
  return (
    <div className="lc-addon lc-ao-card" data-kind={p ? "panel" : "connection"} data-net={d.host ? true : undefined}>
      <ApprovalCard
        agent={`An add-on from ${o.from}`}
        title={!p ? `${a.name}, tools for your agents` : p.place === "page" ? `${a.name}, a page of its own` : `${a.name}, beside your sessions`}
        ask={`A DeepSeek Harness plugin${d.host ? " with a program of its own" : ""}`}
        icon={d.host ? <I.chip size={16} /> : <I.blocks size={16} />}
        description={!p ? "Its program runs in a process of its own, never in Liner Code's engine, and does each call your agents make to its tools. A program runs as you, so add it only if you trust where it's from." : d.host ? `Its page runs in a sealed frame, and its program in a process of its own, never in Liner Code's engine${gives.length ? "; your agents' calls to its tools run there too" : ""}. A program runs as you, so add it only if you trust where it's from.` : `It runs in a sealed frame ${p.place === "page" ? "of its own" : "beside the session"}, never in Liner Code's engine.`}
        fields={fields}
        hold={d.host}
        aside={aside("Details")}
        approveLabel={d.host ? "Hold to allow" : "Add it"}
        denyLabel="Not this"
        onApprove={yes}
        onDeny={no}
        explain={false}
        approvedText="Added"
        deniedText="Not added"
      />
    </div>
  );
}

/** "Claude Code, Codex, OpenCode and Hermes". */
const andList = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const kbWords = (n: number) => (n >= 1024 && n % 1024 === 0 ? `${n / 1024} MB` : `${n} KB`);

/**
  The card for one from outside: the same words and fields as an agent's install card on the
  timeline, from where it came instead of who asked, for every project. A panel that reaches the
  internet is held to allow; a connection's keys go to the keychain and the engine before it's added.
*/
function SourceCard({ o, onAdded, onNo }: { o: Opened; onAdded: (a: AddonInfo) => void; onNo: () => void }) {
  const keys = useEngine((x) => x.keys);
  const [more, setMore] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const a = o.ask;
  const from = `From ${o.from}`;
  const yes = async () => {
    try {
      if (a.kind !== "panel")
        for (const k of a.secrets) {
          const v = values[k.name]?.trim();
          if (!v) continue;
          await bridge.keychainSet(`key:${addonKey(a.id, k.name)}`, v);
          await rpc("keys.set", { provider: addonKey(a.id, k.name), key: v });
        }
      const list = await rpc("addons.adopt", { token: o.token });
      const got = list.find((x) => x.id === a.id);
      if (got) onAdded(got);
    } catch (e) {
      fail(e);
      throw e;
    }
  };
  const no = async () => {
    await rpc("addons.drop", { token: o.token }).catch(() => {});
    onNo();
  };
  const aside = (label: string) => (
    <>
      <button type="button" className="lc-appr-more l-focus" aria-expanded={more} onClick={() => setMore((d) => !d)}>
        <I.chevR size={12} />
        {more ? "Less" : label}
      </button>
      <code className="lc-addon-path" title={o.from}>
        {o.from}
      </code>
    </>
  );
  if (a.dsh) return <DshCard o={o} p={a} more={more} aside={aside} yes={yes} no={no} />;
  if (a.kind === "panel") {
    const p = a as PanelAsk;
    const net = p.access.network;
    const Icon = net ? I.globe : appIcon(p.icon);
    const reads = [p.access.files && "Files in the project it's open in", p.access.sessions === "this" && (p.place === "tab" ? "This session: its title, changes and commands" : "The session it's beside: its title, changes and commands"), p.access.sessions === "all" && "Your sessions' titles and changes, in every project"].filter(Boolean).join(" · ") || "Nothing";
    const fields = [
      ...(net ? [{ label: "Network", value: <code className="lc-addon-mono">{net}</code> }] : []),
      { label: "Reads", value: <span className="lc-addon-wrap">{reads}</span> },
      { label: "Can do", value: p.access.composer ? "Put text in the message box, for you to send" : "Nothing but show itself" },
      ...(p.access.ai ? [{ label: "Model", value: "Asks a model you pick when it first asks, billed to that model's account. Just a model: no tools or files" }] : []),
      { label: "Keeps", value: p.access.storage ? `Its own storage, up to ${kbWords(p.access.storage)}` : "Nothing" },
      ...(net ? [] : [{ label: "Network", value: "None" }]),
      ...(p.replaces ? [{ label: "Replaces", value: `v${p.replaces}, which stays kept` }] : []),
      { label: "Where", value: p.place === "page" ? "Under Add-ons, in the left sidebar" : "In the panel, under ··· › Your apps, in every project" },
      ...(more
        ? [
            { label: "Files", value: <span className="lc-addon-files">{p.files.map((f) => <span key={f.path}><code>{f.path}</code> <small>{f.size < 1000 ? `${f.size} B` : `${Math.round(f.size / 1000)} KB`}</small></span>)}</span> },
            { label: "Manifest", value: <pre className="lc-ask-cmd lc-addon-json">{p.manifest}</pre> },
          ]
        : []),
    ];
    return (
      <div className="lc-addon lc-ao-card" data-kind="panel" data-net={net ? true : undefined}>
        <ApprovalCard
          agent={`An add-on ${from.toLowerCase()}`}
          title={p.place === "page" ? `${p.name}, a page of its own` : `${p.name}, beside your sessions`}
          ask={`${from}: ${p.place === "dock" ? "a panel" : "an app"}${net ? " that reaches the internet" : ""}`}
          icon={<Icon size={16} />}
          description={net ? `Whatever it reads could leave ${os.here} through ${net}. It can reach that one, and no other.` : `It runs in a sealed frame ${p.place === "page" ? "of its own" : "beside the session"}, never in Liner Code's engine, and gets only what it lists below.`}
          fields={fields}
          hold={Boolean(net)}
          aside={aside(`Its ${plural(p.files.length, "file")}`)}
          approveLabel={net ? "Hold to allow" : "Add it"}
          denyLabel="Not this"
          onApprove={yes}
          onDeny={no}
          explain={false}
          approvedText="Added"
          deniedText="Not added"
        />
      </div>
    );
  }
  const c = a as ConnectionAsk;
  // A key kept for the server it pointed at before isn't sent to a new one: it's typed again.
  const kept = (name: string) => !c.moved && keys.includes(addonKey(c.id, name));
  const missing = c.secrets.filter((k) => !k.optional && !values[k.name]?.trim() && !kept(k.name));
  const fields = [
    { label: "Server", value: <code className="lc-addon-mono">{os.tilde(c.server)}</code> },
    ...(c.moved ? [{ label: "Was", value: <code className="lc-addon-mono">{os.tilde(c.moved)}</code> }] : []),
    ...(c.replaces ? [{ label: "Replaces", value: `v${c.replaces}, which stays kept` }] : []),
    { label: "Reaches", value: c.reaches.length ? andList(c.reaches) : "Every agent tool" },
    { label: "Where", value: "Every project" },
    ...c.secrets.map((k) => ({
      label: k.label,
      value: (
        <span className="lc-addon-key">
          <input type="password" autoComplete="off" spellCheck={false} aria-label={k.label} placeholder={kept(k.name) ? "Kept from before · type to replace" : c.moved && keys.includes(addonKey(c.id, k.name)) ? "Type it again for the new server" : k.optional ? `${k.name} · optional: it works without one` : k.name} value={values[k.name] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [k.name]: e.target.value }))} />
          <small>
            <I.lock size={12} />
            {isNative() ? `Sealed in ${os.keyStore(`${os.here}'s keychain`)}, and never put in a chat.` : "Kept in Liner Code's memory until it quits, and never put in a chat."}
          </small>
        </span>
      ),
    })),
    ...(more
      ? [
          ...(c.description ? [{ label: "About", value: <span className="lc-addon-wrap">{c.description}</span> }] : []),
          ...(c.env?.length ? [{ label: "Gets", value: <span className="lc-addon-wrap">{c.env.join(", ")}</span> }] : []),
          { label: "Manifest", value: <pre className="lc-ask-cmd lc-addon-json">{c.manifest}</pre> },
        ]
      : []),
  ];
  return (
    <div className="lc-addon lc-ao-card">
      <ApprovalCard
        agent={`An add-on ${from.toLowerCase()}`}
        title={`${c.name}, for every agent tool`}
        ask={`${from}: a connection`}
        icon={<I.plug size={16} />}
        description={`Settings only: nothing runs inside Liner Code. Each tool ${c.transport === "http" ? "reaches" : "starts"} ${c.name}'s server itself${c.secrets.length ? (c.secrets.every((k) => k.optional) ? ", with the key below if you give one" : ", with the key below") : ""}.`}
        fields={fields}
        aside={aside("Details")}
        approveLabel="Add it"
        approveDisabled={missing.length > 0}
        approveHint={missing.length ? `Type the ${missing[0].label} first` : undefined}
        denyLabel="Not this"
        onApprove={yes}
        onDeny={no}
        explain={false}
        approvedText="Added"
        deniedText="Not added"
      />
    </div>
  );
}
