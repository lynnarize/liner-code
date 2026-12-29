/*
  The Bots list beside the rail (Sidebar.tsx BotsPane), under its title: your pinned bots as big faces with their names, the
  main one wearing a star; then your own folders, each drawn as a project's folder is in Sessions, its icon and name in a colour of
  its own on the same two columns; then No folder; and those you hid, folded
  at the end (list-rules.ts botList has the order, and every bot is in it once). A row is 54 high: a face of 36, its name, and the
  line under it from words.ts botLine, which says it when it asks you something; a blue dot at its end when it wrote and you haven't
  looked. One that asks, or whose plan needs you, wears no mark at all, not even that one (the owner, 2026-12-27): its line says it, and
  Inbox and the rail count it. The open bot stands on the plate the open session has. View on the title (ViewMenu.tsx) sorts them, says when
  each last wrote, and makes a row one line of 36 with a face of 24; a bot that asks keeps its line there too.
  A right-click on a bot, the menu key (Shift F10) or a long press opens what you can do with it: pin it, move it to a folder, mark
  it unread, open it in a window of its own, copy its chat's id, hide it, delete it. The same on a folder of yours renames it,
  moves it up or down among your folders, or deletes it. A new folder is named in place. The list is one part beside the rail and as a pop-up.
  Each big face, folder and row is a stop of the list's ↑ and ↓ (.lc-sb-stop, SideList.tsx listArrows); ⌘1 to ⌘9 open the bots shown,
  by their data-bot (App.tsx).
  A row takes plain words, not the state they came from, so an answer that streams in one bot's chat redraws that bot's row alone.
  A bot that moved to another computer (Bot.lives) keeps its place, with where it lives and what it is doing there under its name
  (servers.bots, server-bots.ts); pressing it opens its chat like any other's. One made on a server, which this Mac has no record
  of, is a row too, in no folder (server-page.ts thereOnly).
  While all bots are paused a line on top says so, with Resume on it (bots/pause-all.ts).
  With no bot the list shows your main bot asleep and what it waits for (first-run.ts firstRunRow).
  Group chats follow while they are switched on (contracts GROUPS_ON), one row each. Styles: bot-list.css (class prefix lc-bl-).
*/
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type MutableRefObject, type PointerEvent } from "react";
import type { Bot, BotFace as Face, BotFolder, BotGroup, BotTask, Thread } from "@contracts";
import { BOT_FOLDER_NAME_MAX } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "../bridge";
import { getState, rpc, useEngine } from "../engine";
import { I } from "../icons";
import { wordRead, wordWrite } from "../kept.ts";
import { markUnread } from "../row-menu";
import { makeGlider, type Glider } from "../glide";
import { ContextMenu, copyText, Row, saidCopied, Sep, SubMenu, Tag } from "../ui";
import { NO_PROJECT_TINT, projectTint } from "../project-tint";
import { useProjectLook } from "../ProjectMark";
import { ProjectTile } from "../SideCards";
import { heldOrder, rowAgo } from "../side-folders.ts";
import { useRowLook } from "../ViewMenu";
import { shows } from "../view-settings.ts";
import { listArrows } from "../SideList";
import { DeleteBot } from "./DeleteBot";
import { BotFace, GroupFaces, helperMark } from "./Face";
import type { FaceState } from "./faces";
import { firstRunRow } from "./first-run";
import { isHome } from "./always-words";
import { botById, botLine, botState, jobLine, liveBots } from "./words";
import { groupFaceList, groupLine, liveGroups } from "./groups";
import { botList, botMenu, chatOf, folderMoves, HIDDEN, letterRow, newFolderName, NO_FOLDER, rowSays, rowUnread, sortBots, type BotSort, type ListPart } from "./list-rules";
import { pauseAllBots } from "./pause-all";
import { pauseWords } from "./safety-words";
import { botRows, ofRow, rowOf } from "./server-page";
import { frozenLine, groupLives, moveStopped, nowFace, twiceWords } from "./server-words";
import "./bot-list.css";

const fail = (e: unknown) => void toast.error(e instanceof Error ? e.message : String(e));

/** How long a press rests on a row before it opens the row's menu, and how far it may move meanwhile. */
const LONG_PRESS = 500;
const PRESS_SLOP = 6;
/** What a row's presses reach, through one ref, so the rows (memoised) take no new callbacks. */
type Ctl = { open: (id: string) => void; fold: (id: string) => void; menu: (kind: "bot" | "folder", id: string, row: HTMLElement, at?: { x: number; y: number }) => void };
type CtlRef = MutableRefObject<Ctl>;
type Press = { timer: number; x: number; y: number; done?: true };

/**
  What every bot's row, big face and folder's name takes its menu by: a right-click, the menu key or Shift F10, and a press that
  rests, after which letting go doesn't open the bot as well.
*/
function useRowMenu(ctl: CtlRef, kind: "bot" | "folder", id: string) {
  const press = useRef<Press | null>(null);
  const drop = () => window.clearTimeout(press.current?.timer);
  useEffect(() => drop, []);
  return {
    /** Whether this click is the end of a long press, which has done its work. */
    spent: () => {
      const was = Boolean(press.current?.done);
      press.current = null;
      return was;
    },
    on: {
      onContextMenu: (e: MouseEvent<HTMLElement>) => {
        e.preventDefault();
        drop();
        // The menu key comes as a right-click too, at no place of the pointer's: under the row then.
        ctl.current.menu(kind, id, e.currentTarget, e.button === 2 || e.ctrlKey ? { x: e.clientX, y: e.clientY } : undefined);
      },
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        press.current = null;
        if (e.button !== 0 || e.ctrlKey) return;
        const row = e.currentTarget;
        const at = { x: e.clientX, y: e.clientY };
        const p: Press = { ...at, timer: window.setTimeout(() => ((p.done = true), ctl.current.menu(kind, id, row, at)), LONG_PRESS) };
        press.current = p;
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const p = press.current;
        if (p && !p.done && Math.hypot(e.clientX - p.x, e.clientY - p.y) > PRESS_SLOP) drop();
      },
      onPointerUp: drop,
      onPointerCancel: drop,
      onPointerLeave: drop,
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
          e.preventDefault();
          return ctl.current.menu(kind, id, e.currentTarget);
        }
        listArrows(e);
      },
    },
  };
}

/** One of the two parts that are no folder of yours, open or folded as you left it. */
function useFold(key: string, first: boolean) {
  const [shut, setShut] = useState(() => wordRead(localStorage, key, ["0", "1"], first ? "1" : "0") === "1");
  return [shut, () => (wordWrite(localStorage, key, shut ? "0" : "1"), setShut(!shut))] as const;
}

/** What a row draws, in words of its own: two alike draw nothing anew. */
type View = { id: string; name: string; face: Face; main: boolean; text: string; /** Trouble's colour; what it asks has none. */ tone?: "warn" | "danger"; /** It asks you something, for a screen reader. */ asks: boolean; unread: boolean; state: FaceState; open: boolean; /** Where a bot that moved away lives. */ there?: string; /** When it last wrote or was written to, where the list says so. */ ago?: string };
type Menu = { kind: "bot" | "folder"; id: string; x: number; y: number };

export function BotList({ current, onBot, onFirst, firstOn, now, sort = "added" }: { current?: string | null; onBot: (id: string) => void; /** With no bot: opens the page that wakes your main one, and whether that page shows. */ onFirst: () => void; firstOn: boolean; now: number; /** The order inside each part (list-rules.ts sortBots). */ sort?: BotSort }) {
  const own = useEngine((s) => s.bots);
  const servers = useEngine((s) => s.servers);
  const serverBots = useEngine((s) => s.serverBots);
  const bots = useMemo(() => botRows({ bots: own, servers, serverBots }), [own, servers, serverBots]);
  const chats = useEngine((s) => s.chats);
  const tasks = useEngine((s) => s.botTasks);
  const threads = useEngine((s) => s.threads);
  const plans = useEngine((s) => s.botPlans);
  const talks = useEngine((s) => s.botTalks);
  const routines = useEngine((s) => s.botRoutines);
  const folders = useEngine((s) => s.botFolders);
  const pause = useEngine((s) => s.botsPause);
  const holds = useEngine((s) => s.botHolds);
  const needs = useMemo(() => new Set(bots.filter((b) => b.lives && serverBots[b.lives.on]?.some((x) => x.id === ofRow(b.id).id && x.now === "needs")).map((b) => b.id)), [bots, serverBots]);
  const wrote = useMemo(() => new Set(bots.filter((b) => b.lives && serverBots[b.lives.on]?.some((x) => x.id === ofRow(b.id).id && x.unread)).map((b) => b.id)), [bots, serverBots]);
  const links = useEngine((s) => s.serverLinks);
  const moving = useEngine((s) => s.moves);
  const always = useEngine((s) => s.alwaysOn);
  const [noneShut, foldNone] = useFold("lc:sb-bots-none", false);
  const [hiddenShut, foldHidden] = useFold("lc:sb-bots-hidden", true);
  // Compact or not, and what stands on a row (ViewMenu.tsx).
  const look = useRowLook("bots");
  /** When a bot's chat last moved: its own here, else what the server it lives on says of it. */
  const movedAt = (b: Bot) => (b.lives ? serverBots[b.lives.on]?.find((x) => x.id === ofRow(b.id).id)?.at : undefined) ?? chatOf(b, chats)?.updatedAt;
  // Sorted by last message, a bot that writes goes to the top of its part, but never from under the pointer: while that is on the list each keeps its place.
  const [over, setOver] = useState(false);
  const drawnIn = useRef<string[]>([]);
  const sorted = (bs: Bot[]) => {
    const next = sortBots(bs, sort, movedAt);
    return over && sort === "wrote" ? heldOrder(next, drawnIn.current, (b) => b.id) : next;
  };
  const list = useMemo(() => botList({ bots, chats, folders, tasks, plans, threads, talks, routines, needs, wrote, sorted }, { none: noneShut, hidden: hiddenShut }), [bots, chats, folders, tasks, plans, threads, talks, routines, needs, wrote, noneShut, hiddenShut, sort, over, serverBots]);
  useLayoutEffect(() => void (drawnIn.current = [...list.pins, ...list.parts.flatMap((p) => p.bots)].map((b) => b.id)), [list]);
  const root = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [asked, setDeleting] = useState<string | null>(null);
  // Gone meanwhile, elsewhere: there is nothing left to ask about.
  const deleting = botById(bots, asked ?? undefined);
  const asking = deleting && !deleting.retired ? deleting : undefined;
  // The folder whose name is being typed; `making` while a new one is on its way from the engine.
  const [typing, setNaming] = useState<string | null>(null);
  const naming = folders.some((f) => f.id === typing) ? typing : null;
  const [making, setMaking] = useState(false);

  /*
    A row that a press here moved, folded away or deleted took the keyboard with it: it goes back to that bot's row where it stands
    now, else to the row that took its place.
  */
  const back = useRef<{ id: string; at: number; until: number } | null>(null);
  const stops = () => [...(root.current?.querySelectorAll<HTMLElement>(".lc-sb-stop") ?? [])].filter((x) => !x.closest("[data-picture]"));
  const stopOf = (id: string) => stops().find((x) => x.dataset.bot === id || x.dataset.folder === id);
  /*
    What a press here moved goes to its new place, on the glide every list has (glide.ts), and only then: a bot that wrote or an order
    that came from the engine is simply there. A folder that opens unrolls its bots and one that folds leaves them fading; so does
    a bot that was hidden or deleted. One that turns from a row into a pinned face, or back, is another thing in another place: it
    fades in there and doesn't fly.
  */
  const mine = useRef<{ until: number; fold?: boolean; went?: boolean }>({ until: 0 });
  const moved = (o: { fold?: boolean; went?: boolean } = {}) => (mine.current = { ...o, until: Date.now() + 2000 });
  const wasPaused = useRef(Boolean(pause));
  const shape = [Boolean(pause), ...list.pins.map((b) => b.id), "/", ...list.parts.map((p) => [p.id, p.folded, p.headed, ...(p.folded ? [] : p.bots.map((b) => b.id))].join())].join("|");
  const glider = useRef<Glider | null>(null);
  glider.current ??= makeGlider();
  useLayoutEffect(() => {
    const el = root.current;
    const m = mine.current;
    const flipped = wasPaused.current !== Boolean(pause);
    wasPaused.current = Boolean(pause);
    glider.current!.pass(el, {
      pick: ".lc-bl-paused, .lc-sb-stop:is([data-bot], [data-folder])",
      key: (x) => (x.classList.contains("lc-bl-paused") ? "paused" : x.dataset.folder ? `folder:${x.dataset.folder}` : `${x.classList.contains("lc-bl-pin") ? "pin" : "row"}:${x.dataset.bot}`),
      still: !flipped && Date.now() > m.until,
      scroller: el?.closest<HTMLElement>(".lc-sb-scroll"),
      came: m.fold ? { most: Infinity, wait: 120 } : {},
      went: m.fold ? { most: 12, alone: true } : m.went || flipped ? {} : false,
    });
  }, [shape]);
  useLayoutEffect(() => () => glider.current?.forget(), []);
  const keep = (id: string, o?: { went?: boolean }) => (moved(o), back.current = { id, at: Math.max(0, stops().findIndex((x) => x.dataset.bot === id || x.dataset.folder === id)), until: Date.now() + 2000 });
  useEffect(() => {
    const b = back.current;
    if (!b || menu || asking || naming || making) return;
    if (Date.now() > b.until) return void (back.current = null);
    if (document.activeElement && document.activeElement !== document.body) return;
    const all = stops();
    (stopOf(b.id) ?? all[Math.min(b.at, all.length - 1)])?.focus({ preventScroll: true });
  });

  const viewOf = (b: Bot): View => {
    const chat = chatOf(b, chats);
    const last = shows(look, "when") ? movedAt(b) : undefined;
    const base = { id: b.id, name: b.name, face: b.face, main: Boolean(b.main), ago: last === undefined ? undefined : rowAgo(last, now), open: b.id === current || (b.lives !== undefined && rowOf(ofRow(b.id).id, b.lives.on) === current) };
    if (b.lives) {
      const far = serverBots[b.lives.on]?.find((x) => x.id === ofRow(b.id).id);
      const at = far?.now;
      // Down on purpose (an Instabox computer nothing uses now) is no trouble to say.
      const link = links[b.lives.on]?.resting ? undefined : links[b.lives.on]?.state;
      const line = frozenLine(b.lives, at, link === undefined ? undefined : link === "connected", moveStopped(moving, ofRow(b.id).id), isHome(always, b.lives.on) ? jobLine(b.job) || "Always on" : undefined);
      return { ...base, text: rowSays(line), asks: Boolean(line.asks), unread: rowUnread(line, far?.unread), state: nowFace(at), there: b.lives.state === "gone" ? b.lives.name : undefined };
    }
    const line = botLine(b, chat, tasks, { now, pause, holds, bots, plans, threads, talks, routines });
    // A server runs a copy of it as well: said until that copy is held (contracts BotTwice), unless it asks you something.
    const twice = line.asks ? undefined : twiceWords(b.id, servers);
    return { ...base, text: twice?.text ?? rowSays(line), tone: twice ? twice.tone : line.tone, asks: Boolean(line.asks), unread: rowUnread(line, chat?.unread), state: botState(b, chat, tasks, threads, Boolean(pause), plans, { talks, routines, now }) };
  };

  const ctl = useRef<Ctl>(null as unknown as Ctl);
  ctl.current = {
    open: onBot,
    fold: (id) => (moved({ fold: true, went: true }), id === NO_FOLDER ? foldNone() : id === HIDDEN ? foldHidden() : void rpc("bots.folder.update", { id, folded: !folders.find((f) => f.id === id)?.folded }).catch(fail)),
    menu: (kind, id, row, at) => {
      // The menu hands the keyboard back to what had it: the row it was opened on, except in a list that only floats.
      row.focus({ preventScroll: true });
      const r = row.getBoundingClientRect();
      setMenu({ kind, id, x: Math.round(at?.x ?? r.left + 44), y: Math.round(at?.y ?? r.bottom - 8) });
    },
  };

  const newFolder = (botId: string) => {
    moved();
    setMaking(true);
    void show(botId)
      .then(() => rpc("bots.folder.add", { name: newFolderName(getState().botFolders), botId }))
      .then((f) => setNaming(f.id))
      .catch(fail)
      .finally(() => setMaking(false));
  };
  const rename = (f: BotFolder, name: string | null) => {
    setNaming(null);
    back.current = { id: f.id, at: 0, until: Date.now() + 2000 };
    if (name && name !== f.name) void rpc("bots.folder.update", { id: f.id, name }).catch(fail);
  };

  const first = useFirstRun();
  // Bots made on a server count: with none on this Mac they are still the list.
  if (first && !liveBots(bots).length)
    return (
      <div className="lc-bl" data-first>
        <button type="button" className="lc-bl-pin lc-sb-stop l-focus" aria-current={firstOn ? "page" : undefined} aria-label={`${first.name}, asleep. ${first.line}`} onClick={onFirst} onKeyDown={listArrows}>
          <span className="lc-bl-pf">
            <BotFace face={first.face} state={first.state} size={54} />
          </span>
          <span className="lc-bl-pn">{first.name}</span>
        </button>
        <p className="lc-bl-hint" aria-hidden>
          {first.line}
        </p>
      </div>
    );
  const at = menu?.kind === "bot" ? botById(bots, menu.id) : undefined;
  const atFolder = menu?.kind === "folder" ? folders.find((f) => f.id === menu.id) : undefined;
  const moves = atFolder ? folderMoves(folders, atFolder.id) : {};
  /** The folders in another order; the keyboard goes along with the one that moved. */
  const reorder = (id: string, ids: string[], close: () => void) => () => (keep(id), close(), void rpc("bots.folder.order", { ids }).catch(fail));
  return (
    <div ref={root} className="lc-bl" data-compact={look.compact || undefined} onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)}>
      {pause && (
        <div className="lc-bl-paused">
          <I.pause size={14} />
          <span>Paused&nbsp;·</span>
          <button type="button" className="lc-sb-stop l-focus" aria-label="Resume all bots" title={pauseWords(pause, bots, now)} onClick={() => (keep(""), void pauseAllBots(false))} onKeyDown={listArrows}>
            Resume
          </button>
        </div>
      )}
      {list.pins.length > 0 && (
        <div className="lc-bl-pins" role="group" aria-label="Pinned" data-many={list.pins.length > 2 || undefined}>
          {list.pins.map((b) => (
            <BotPin key={b.id} {...viewOf(b)} held={menu?.id === b.id} ctl={ctl} />
          ))}
        </div>
      )}
      {list.parts.map((p) => (
        <div key={p.id} className="lc-bl-part" role="group" aria-label={p.headed ? p.name : "Bots"}>
          {p.headed && <PartName part={p} naming={naming === p.id} onNamed={(name) => rename(folders.find((f) => f.id === p.id)!, name)} held={menu?.id === p.id} ctl={ctl} />}
          {!p.folded && p.bots.map((b) => <BotRow key={b.id} {...viewOf(b)} worded={shows(look, "doing") && !look.compact} compact={look.compact} held={menu?.id === b.id} ctl={ctl} />)}
        </div>
      ))}
      <ContextMenu at={menu} label={at ? `What to do with ${at.name}` : `The folder ${atFolder?.name ?? ""}`} onClose={() => setMenu(null)}>
        {(close) => (
          <div className="lc-bl-menu" onKeyDown={letters}>
            {/* One made on a server is that server's: this Mac has no record of it to pin, sort or hide. */}
            {at && !own.includes(at) && <Row title="Copy conversation ID" icon={<I.copy size={16} />} disabled={!at.threadId} onPick={() => (close(), void copyText(at.threadId).then((ok) => ok && saidCopied("Copied the conversation ID", { duration: 2500 })))} />}
            {at && own.includes(at) && <BotMenuRows bot={at} chat={chatOf(at, chats)} folders={folders} windows={bridge.opensWindows()} close={close} keep={(o) => keep(at.id, o)} onNewFolder={() => newFolder(at.id)} onDelete={() => setDeleting(at.id)} />}
            {atFolder && (
              <>
                <Row title="Rename" icon={<I.edit size={16} />} onPick={() => (close(), setNaming(atFolder.id))} />
                {moves.up && <Row title="Move up" icon={<I.up size={16} />} onPick={reorder(atFolder.id, moves.up, close)} />}
                {moves.down && <Row title="Move down" icon={<I.down size={16} />} onPick={reorder(atFolder.id, moves.down, close)} />}
                <Row title="Delete folder" note={atFolder.bots.length ? "Its bots stay, in No folder" : undefined} keepNote icon={<I.trash size={16} />} forGood onPick={() => (keep(atFolder.id), close(), void rpc("bots.folder.remove", { id: atFolder.id }).catch(fail))} />
              </>
            )}
          </div>
        )}
      </ContextMenu>
      {asking && <DeleteBot bot={asking} onClose={() => (keep(asking.id, { went: true }), setDeleting(null))} />}
    </div>
  );
}

/** Out of Hidden first, for a press that puts a bot somewhere in the list: pinned or in a folder, it is there to be seen. */
const show = async (id: string) => void (botById(getState().bots, id)?.hidden && (await rpc("bots.hide", { id, hidden: false })));

/** Your main bot, asleep, while you have none (first-run.ts); nothing until the engine has said which tools are here. */
function useFirstRun() {
  const bots = useEngine((s) => s.bots);
  const providers = useEngine((s) => s.providers);
  const keys = useEngine((s) => s.keys);
  const ready = useEngine((s) => s.ready);
  return useMemo(() => firstRunRow({ bots, providers, keys, ready }), [bots, providers, keys, ready]);
}

/** A letter goes to the next row that begins with it, in the menu or in the one at its side. */
function letters(e: KeyboardEvent<HTMLElement>) {
  if (e.key.length !== 1 || e.key === " " || e.metaKey || e.ctrlKey || e.altKey) return;
  const rows = [...((e.target as HTMLElement).closest('[role="menu"]')?.querySelectorAll<HTMLElement>("[role^='menuitem']:not(:disabled)") ?? [])];
  const to = letterRow(rows.map((r) => r.textContent ?? ""), rows.indexOf(document.activeElement as HTMLElement), e.key);
  if (to < 0) return;
  e.preventDefault();
  e.stopPropagation();
  rows[to].focus();
}

function BotMenuRows({ bot, chat, folders, windows, close, keep, onNewFolder, onDelete }: { bot: Bot; chat: Thread | undefined; folders: readonly BotFolder[]; windows: boolean; close: () => void; keep: (o?: { went?: boolean }) => void; onNewFolder: () => void; onDelete: () => void }) {
  const inFolder = folders.find((f) => f.bots.includes(bot.id));
  const m = botMenu(bot, chat, { inFolder: Boolean(inFolder), windows });
  /** Does it and closes the menu; the keyboard follows the bot's row (BotList keep). */
  const act = (f: () => Promise<unknown>, o?: { went?: boolean }) => () => (keep(o), close(), void f().catch(fail));
  const move = (folder: string | null) => act(() => show(bot.id).then(() => rpc("bots.folder.put", { botId: bot.id, folder })));
  return (
    <>
      <Row title={m.pin} icon={<I.pin size={16} />} onPick={act(() => (m.pin === "Unpin" ? rpc("thread.update", { id: bot.threadId, pinned: false }) : show(bot.id).then(() => rpc("thread.update", { id: bot.threadId, pinned: true }))))} />
      <SubMenu title="Move to" icon={<I.folder size={16} />} label={`Move ${bot.name} to`}>
        {() => (
          <>
            {folders.map((f) => (
              <Row key={f.id} title={f.name} icon={<I.folder size={16} />} on={f === inFolder} onPick={move(f.id)} />
            ))}
            {folders.length > 0 && <Sep />}
            <Row title="New folder" icon={<I.folderPlus size={16} />} onPick={() => (close(), onNewFolder())} />
            {m.noFolder && <Row title="No folder" icon={<I.folderMinus size={16} />} onPick={move(null)} />}
          </>
        )}
      </SubMenu>
      {m.unread && <Row title={m.unread} icon={<I.bell size={16} />} onPick={act(() => (markUnread(bot.threadId, !chat?.unread), rpc("thread.update", { id: bot.threadId, unread: !chat?.unread })))} />}
      {m.window && <Row title="New window" icon={<I.windows size={16} />} onPick={act(() => bridge.botWindow(bot.id, bot.threadId))} />}
      <Sep />
      <Row title="Copy conversation ID" icon={<I.copy size={16} />} onPick={act(() => copyText(bot.threadId).then((ok) => ok && saidCopied("Copied the conversation ID", { duration: 2500 })))} />
      <Sep />
      <Row title={m.hide} icon={bot.hidden ? <I.eye size={16} /> : <I.eyeOff size={16} />} onPick={act(() => rpc("bots.hide", { id: bot.id, hidden: !bot.hidden }), { went: !bot.hidden })} />
      {m.remove && <Row title="Delete" icon={<I.trash size={16} />} forGood onPick={() => (close(), onDelete())} />}
    </>
  );
}

/** What stands before a part's name, as Look has it for projects: its folder, open or shut, or its initials; an eye crossed out for the bots you hid; with None the column stays empty. */
function PartMark({ part }: { part: Pick<ListPart, "id" | "name" | "own" | "folded"> }) {
  const none = useProjectLook() === "none";
  if (none) return <i className="lc-pmark" aria-hidden />;
  if (part.id === HIDDEN) return <I.eyeOff size={16} className="lc-bl-hi" />;
  return <ProjectTile id={part.own ? part.id : undefined} name={part.name} open={!part.folded} />;
}

/** A part's name: a press folds it, and at its end, folded, a dot when a bot in it wrote, then the small arrow a project's folder has. A folder of yours is renamed in its place. */
function PartName({ part, naming, onNamed, held, ctl }: { part: ListPart; naming: boolean; /** The typed name, or null to leave it as it was. */ onNamed: (name: string | null) => void; held: boolean; ctl: CtlRef }) {
  const m = useRowMenu(ctl, "folder", part.id);
  if (naming)
    return (
      <div className="lc-bl-naming">
        <PartMark part={part} />
        <FolderName name={part.name} onDone={onNamed} />
      </div>
    );
  // Hidden is no folder: it has no colour of its own.
  const tint = part.own ? projectTint(part.id) : part.id === HIDDEN ? undefined : NO_PROJECT_TINT;
  return (
    <button
      type="button"
      className="lc-bl-h lc-sb-stop l-focus"
      data-folder={part.id}
      data-held={held || undefined}
      data-tint={tint ? "" : undefined}
      style={tint ? ({ "--lc-tile": tint } as CSSProperties) : undefined}
      aria-expanded={!part.folded}
      aria-label={`${part.name}, ${part.bots.length} ${part.bots.length === 1 ? "bot" : "bots"}${part.asks ? ", one of them asks you" : ""}${part.wrote ? ", one of them wrote" : ""}`}
      aria-haspopup={part.own ? "menu" : undefined}
      {...(part.own ? m.on : { onKeyDown: listArrows })}
      onClick={() => !m.spent() && ctl.current.fold(part.id)}
    >
      <PartMark part={part} />
      <span className="lc-bl-hn">{part.name}</span>
      {part.wrote && <i className="lc-bl-new" aria-hidden />}
      {part.folded && <I.chevR size={12} className="lc-bl-hc" />}
    </button>
  );
}

/** A folder's name while you type it: Enter or leaving it keeps what is there, Escape and an empty one leave it as it was. */
function FolderName({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const field = useRef<HTMLInputElement>(null);
  const over = useRef(false);
  const done = (v: string | null) => {
    if (over.current) return;
    over.current = true;
    onDone(v);
  };
  useEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.select();
    field.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <input
      ref={field}
      className="lc-bl-name"
      aria-label="Folder name"
      defaultValue={name}
      maxLength={BOT_FOLDER_NAME_MAX}
      spellCheck={false}
      onBlur={(e) => done(e.currentTarget.value.trim())}
      onKeyDown={(e) => {
        // Enter that ends a word being composed is the keyboard's own, not the end of the name.
        if (e.nativeEvent.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
        e.preventDefault();
        done(e.key === "Enter" ? e.currentTarget.value.trim() : null);
      }}
    />
  );
}

/** What a screen reader hears of a row: its name, that it is the main one, its line, and what the dots say. */
const said = (v: View) => `${v.name}${v.main ? ", your main bot" : ""}, ${v.text}${v.asks ? ", asks you" : v.unread ? ", unread" : ""}${v.there ? `. Lives on ${v.there}` : ""}`;
const tip = (v: View) => v.text;

/** `worded`: its line is drawn. A bot that asks, or that is in trouble, keeps it in a list without them: nothing else in its row says so. */
const BotRow = memo(function BotRow({ held, ctl, worded, compact, ...v }: View & { held: boolean; ctl: CtlRef; worded: boolean; compact: boolean }) {
  const m = useRowMenu(ctl, "bot", v.id);
  return (
    <button type="button" className="lc-sb-bot lc-sb-stop l-focus" data-bot={v.id} data-held={held || undefined} data-new={v.unread || undefined} aria-current={v.open ? "page" : undefined} aria-label={said(v)} aria-haspopup="menu" title={tip(v)} {...m.on} onClick={() => !m.spent() && ctl.current.open(v.id)}>
      <span className="lc-sb-bot-f">
        <BotFace face={v.face} who={v.id} state={v.state} size={compact ? 24 : 36} />
        {v.main && <Star />}
      </span>
      <span className="lc-sb-bot-t">
        <span className="lc-sb-bot-n">{v.name}</span>
        {(worded || v.asks || v.tone) && (
          <span className="lc-sb-bot-s" data-tone={v.tone}>
            {v.text}
          </span>
        )}
      </span>
      {v.unread && <i className="lc-bl-new" aria-hidden />}
      {v.ago && <span className="lc-bl-at">{v.ago}</span>}
    </button>
  );
});

/** A pinned bot: its face big, its name under it, and what its line would say as its tip. */
const BotPin = memo(function BotPin({ held, ctl, ...v }: View & { held: boolean; ctl: CtlRef }) {
  const m = useRowMenu(ctl, "bot", v.id);
  const keys = (e: KeyboardEvent<HTMLElement>) => {
    // Side by side, so ← and → walk them too.
    const next = e.key === "ArrowRight" ? e.currentTarget.nextElementSibling : e.key === "ArrowLeft" ? e.currentTarget.previousElementSibling : null;
    if (next && !e.metaKey && !e.ctrlKey && !e.altKey) return e.preventDefault(), (next as HTMLElement).focus();
    m.on.onKeyDown(e);
  };
  return (
    <button type="button" className="lc-bl-pin lc-sb-stop l-focus" data-bot={v.id} data-held={held || undefined} data-new={v.unread || undefined} aria-current={v.open ? "page" : undefined} aria-label={said(v)} aria-haspopup="menu" title={tip(v)} {...m.on} onKeyDown={keys} onClick={() => !m.spent() && ctl.current.open(v.id)}>
      <span className="lc-bl-pf">
        <BotFace face={v.face} who={v.id} state={v.state} size={54} />
        {v.main && <Star />}
        {v.unread && <i className="lc-bl-new" aria-hidden />}
      </span>
      <span className="lc-bl-pn">{v.name}</span>
    </button>
  );
});

/** Your main bot's mark, on its face. */
const Star = () => (
  <i className="lc-bl-star" aria-hidden>
    <I.starOn size={10} />
  </i>
);

/** The group chats, under the bots: the same rows, a stop each of the list's arrows. */
export function GroupList({ current, onGroup }: { current?: string | null; onGroup: (id: string) => void }) {
  const bots = useEngine((s) => s.bots);
  const chats = useEngine((s) => s.chats);
  const tasks = useEngine((s) => s.botTasks);
  const threads = useEngine((s) => s.threads);
  const all = useEngine((s) => s.botGroups);
  const groups = liveGroups(all);
  if (!groups.length) return null;
  return (
    <div className="lc-bl-rows" role="group" aria-label="Group chats">
      {groups.map((g) => (
        <GroupRow key={g.id} group={g} bots={bots} chat={chats.find((t) => t.id === g.threadId)} tasks={tasks} threads={threads} open={g.id === current} onGroup={onGroup} />
      ))}
    </div>
  );
}

const GroupRow = memo(function GroupRow({ group, bots, chat, tasks, threads, open, onGroup }: { group: BotGroup; bots: Bot[]; chat: Thread | undefined; tasks: BotTask[]; threads: Thread[]; open: boolean; onGroup: (id: string) => void }) {
  // A group lives where its lead does: moved away, its row says where.
  const lives = groupLives(group.leadId, bots);
  const line: { text: string; asks?: true; tone?: "warn" } = lives ? frozenLine(lives, undefined, undefined) : groupLine(group, bots, chat, tasks, threads);
  return (
    <button
      type="button"
      className="lc-sb-bot lc-sb-stop l-focus"
      data-group={group.id}
      aria-current={open ? "page" : undefined}
      aria-label={`${group.name}, group chat, ${line.text}${line.asks ? ", asks you" : ""}`}
      title={line.text}
      onClick={() => onGroup(group.id)}
      onKeyDown={listArrows}
    >
      <span className="lc-sb-bot-f">
        <GroupFaces faces={groupFaceList(group, bots)} helper={helperMark(botById(bots, group.leadId))} size={20} />
      </span>
      <span className="lc-sb-bot-t">
        <span className="lc-sb-bot-n">{group.name}</span>
        <span className="lc-sb-bot-s" data-tone={line.tone}>
          {line.text}
        </span>
      </span>
      {line.asks && <Tag tone="warn">Asks</Tag>}
    </button>
  );
});
