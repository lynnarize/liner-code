/*
  Import bots from another computer of yours, inside the Import bots pop-up (ImportBots.tsx): the computers Liner knows and how each
  stands, then the bots that live on the one you pick, whole, in the review every source ends in, then how each one's move goes.

  Nothing is copied: a chosen bot moves here by the move its own page makes (servers.move, dir "from"; engine/src/servers.ts and
  bot-move.ts), so it lives in one place at a time, can't come while it works there, and a move that stopped halfway is settled as
  there: Try again, Leave it there, or Take it back anyway. The moves go on in the engine with the pop-up closed, one after another;
  a computer with one still open shows that first. Every call is the Mac's own engine's (rpcMac), also from a server's window, and
  the bots always come to this Mac. Words: import-words.ts.
*/
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { Bot, MoveParts, MovePlan, MoveState, ServerBot, ServerLink } from "@contracts";
import { BOT_LIMITS } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { goPlace, readServerBots, readServers, rpcMac, useEngine } from "../engine";
import { I, StateMark, StepMark } from "../icons";
import { tr } from "../lang.ts";
import { useEvery } from "../mirror";
import { AddEnvironment } from "../settings/AddEnvironment";
import { envState, workingOn } from "../settings/environments.ts";
import { useLinks } from "../settings/env-links";
import { ConfirmDialog, type DialogAction } from "../system";
import { BotFace } from "./Face";
import { ImportRow, type RowPart } from "./ImportRow";
import { cantShow, computerLine, endedLine, HERE, moveChecks, moveNotes, moveNow, movePartsOf, projectsNote, routineNote, sessionsOnly, toolLacking, unfinished, waitsTurn, waysOut } from "./import-words";
import { openBotPlaces } from "./places-nav";
import { joinNames } from "./server-words";
import { linesIn, plural, sizeWords, type PartKey } from "./settings/kit-words";
import { whenWords } from "./wake-words";

/** How often the bots there are looked at again while one can't come now (it works, say), and the moves while a server's window can't hear of them. */
const LOOK_MS = 5000;
const READ_MS = 1500;
const NONE: never[] = [];

type At = { k: "list" } | { k: "bots"; id: string } | { k: "moving"; id: string; moves: string[]; refused: { name: string; why: string }[] };
/** One bot living there: what its move would take, or why that couldn't be asked. */
type There = { b: ServerBot; plan?: MovePlan; why?: string };
/** What the pop-up around draws for this source: its title, Back, foot and body. */
export type FromComputer = { head: string; width: number; busy: boolean; back?: () => void; primary?: DialogAction; actions?: ReactNode; body: ReactNode };

export function useFromComputer({ on, title, onBack, onClose, onOpen }: { /** This source is the one shown. */ on: boolean; title: RefObject<HTMLSpanElement | null>; onBack: () => void; onClose: () => void; onOpen: (id: string) => void }): FromComputer {
  const [at, setAt] = useState<At>({ k: "list" });
  const [there, setThere] = useState<There[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [picks, setPicks] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // What was read of each bot before it moved: its last words here, once it is, say what to check.
  const seen = useRef(new Map<string, MoveParts>());
  const place = useEngine((s) => s.place);
  const servers = useEngine((s) => s.servers);
  const links = useEngine((s) => s.serverLinks);
  const moves = useEngine((s) => s.moves);
  const id = at.k === "list" ? "" : at.id;
  const server = servers.find((s) => s.id === id)?.name ?? "that computer";
  const link = links[id]?.state;

  // The newest read counts: one that answers after another computer was opened, or after a move began, is dropped.
  const turn = useRef(0);
  const opened = useRef(false);
  const read = useCallback(async (from: string) => {
    const mine = ++turn.current;
    try {
      const list = await rpcMac("servers.bots", { id: from });
      const all = await Promise.all(
        list.map((b): Promise<There> => rpcMac("servers.planMove", { botId: b.id, serverId: from, dir: "from", parts: true }).then((plan) => ({ b, plan, ...(plan.can ? {} : { why: plan.why ?? "It can't move now." }) }), (e: Error) => ({ b, why: e.message }))),
      );
      if (mine !== turn.current) return;
      for (const p of all.flatMap((x) => x.plan?.parts ?? [])) seen.current.set(p.id, p);
      setThere(all);
      setFailed(null);
      // Those that can come are ticked as the list opens, as in every source's review; after that the ticks are the person's, and
      // one that began to work since can't come now, so its tick goes.
      const again = opened.current;
      opened.current = true;
      const can = all.filter((t) => !t.why).map((t) => t.b.id);
      setPicks((was) => (again ? was.filter((x) => can.includes(x)) : can));
    } catch (e) {
      if (mine !== turn.current) return;
      setThere(null);
      setFailed(e instanceof Error ? e.message : String(e));
    }
  }, []);
  const looking = on && at.k === "bots" ? at.id : "";
  useEffect(() => {
    if (!looking) return;
    void read(looking);
    return () => void turn.current++;
  }, [looking, link, read]);
  const held = there?.some((t) => t.why) ?? false;
  useEffect(() => {
    if (!looking || !held) return;
    const t = window.setInterval(() => void (document.visibilityState === "visible" && read(looking)), LOOK_MS);
    return () => clearInterval(t);
  }, [looking, held, read]);
  const open = moves.filter((m) => m.serverId === id && unfinished(m));
  // A server's window hears nothing of the Mac's moves by itself.
  const going = on && Boolean(place) && open.length > 0;
  useEffect(() => {
    if (!going) return;
    const t = window.setInterval(() => readServers(true), READ_MS);
    return () => clearInterval(t);
  }, [going]);
  // Each step is said and read from the title, as the pop-up's own steps are.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    title.current?.focus();
    title.current?.closest("dialog")?.querySelector(".lc-dlg-body")?.scrollTo(0, 0);
  }, [at.k]);

  const enter = (to: string) => {
    setThere(null);
    setFailed(null);
    setPicks([]);
    opened.current = false;
    const under = moves.filter((m) => m.serverId === to && unfinished(m)).map((m) => m.id);
    setAt(under.length ? { k: "moving", id: to, moves: under, refused: [] } : { k: "bots", id: to });
  };
  const move = async () => {
    if (at.k !== "bots" || !there) return;
    setBusy(true);
    const begun: string[] = [];
    const along = new Set<string>();
    const refused: { name: string; why: string }[] = [];
    // One call each, in the order shown: the engine takes them in turn. One that goes along with another needs none of its own.
    for (const t of there.filter((x) => picks.includes(x.b.id))) {
      if (along.has(t.b.id)) continue;
      try {
        const m = await rpcMac("servers.move", { botId: t.b.id, serverId: at.id, dir: "from" });
        begun.push(m.id);
        for (const b of m.botIds) along.add(b);
      } catch (e) {
        refused.push({ name: t.b.name, why: e instanceof Error ? e.message : String(e) });
      }
    }
    readServers();
    setBusy(false);
    setAt({ k: "moving", id: at.id, moves: begun, refused });
  };

  if (at.k === "list") return { head: "Another computer of yours", width: 460, busy: false, back: onBack, actions: <></>, body: <Computers moves={moves} onPick={enter} /> };
  const toList = () => setAt({ k: "list" });
  if (at.k === "moving") {
    const mine = at.moves.map((x) => moves.find((m) => m.id === x)).filter((m): m is MoveState => Boolean(m));
    const still = mine.filter((m) => unfinished(m) && m.step !== "stuck").length > 0 || mine.length < at.moves.length;
    const arrived = mine.filter((m) => m.step === "done" || m.step === "forced");
    const came = arrived.length;
    const here = arrived.flatMap((m) => m.botIds).length;
    const stuck = mine.some((m) => m.step === "stuck");
    return {
      head: still ? `Moving ${plural(at.moves.length, "bot")} here` : here ? `${plural(here, "bot")} moved here` : stuck ? "A move to settle" : "Nothing moved",
      width: 460,
      busy: false,
      // To the computers, not the bots there: one with a move to settle shows that first, so Back would land here again.
      back: still ? undefined : toList,
      actions: (
        <button type="button" className="lc-btn" data-kind={still ? "plain" : "accent"} data-size="lg" onClick={onClose}>
          {still ? "Close" : "Done"}
        </button>
      ),
      body: (
        <>
          <div className="lc-bim-lead">
            <p>{still ? "They come one after another. You can close this: the moves go on by themselves." : endedLine(here, mine.length + at.refused.length > came, stuck, server)}</p>
          </div>
          <ul className="lc-bim-made">
            {mine.map((m) => (
              <Moving key={m.id} m={m} all={moves} server={server} linked={link === "connected"} seen={seen.current} onAgain={(next) => setAt({ ...at, moves: at.moves.map((x) => (x === m.id ? next : x)) })} onOpen={(bot) => (onClose(), place ? goPlace("", { kind: "bot", id: bot }) : onOpen(bot))} />
            ))}
            {at.refused.map((r) => (
              <li key={r.name}>
                <span className="lc-bs-tx">
                  <b>{r.name}</b>
                  <span className="lc-bs-ln">{`Stayed on ${server}`}</span>
                  <p className="lc-bs-warn">{tr(r.why)}</p>
                </span>
              </li>
            ))}
          </ul>
        </>
      ),
    };
  }
  return {
    head: `From ${server}`,
    width: 500,
    busy,
    back: toList,
    primary: there?.length ? { label: picks.length ? `Move ${plural(picks.length, "bot")} here` : "Move here", disabled: busy || !picks.length, onClick: () => void move() } : undefined,
    actions: there?.length ? undefined : <></>,
    body: <Bots there={there} failed={failed} server={server} link={link} picks={picks} onPicks={setPicks} onAgain={() => (setFailed(null), void read(at.id))} />,
  };
}

/** The computers Liner knows: the servers bots live on, each a press away, then those that only run sessions, and Add a computer. */
function Computers({ moves, onPick }: { moves: MoveState[]; onPick: (id: string) => void }) {
  const servers = useEngine((s) => s.servers);
  const links = useEngine((s) => s.serverLinks);
  const bots = useEngine((s) => s.serverBots);
  const place = useEngine((s) => s.place);
  // In a server's window the list of paired computers is that server's own, which are none of this Mac's.
  const paired = useEngine((s) => (s.place ? NONE : s.computers));
  const threads = useEngine((s) => s.threads);
  const ssh = useLinks(paired);
  const now = useEvery(15_000);
  const [adding, setAdding] = useState(false);
  const up = servers.filter((s) => links[s.id]?.state === "connected").map((s) => s.id).join(" ");
  useEffect(() => {
    if (place) readServers(true);
    for (const id of up.split(" ").filter(Boolean)) readServerBots(id);
  }, [up, place]);
  const face = (icon: ReactNode, name: string, line: string, badge?: string) => (
    <>
      <span className="lc-bim-ic">{icon}</span>
      <span className="lc-bs-tx">
        <span className="lc-bs-nm">{name}</span>
        <span className="lc-bs-ln">{line}</span>
      </span>
      {badge && <span className="lc-bim-n">{badge}</span>}
    </>
  );
  return (
    <>
      <div className="lc-bim-lead">
        <b>{servers.length ? "Which computer are they on?" : "No computer with bots yet"}</b>
        <p>{servers.length ? `Your bots move to ${HERE} with their chats. Nothing is copied: a bot lives on one computer at a time.` : `Add the computer your bots live on, and they can move to ${HERE} with their chats.`}</p>
      </div>
      <div className="lc-bim-srcs">
        {servers.map((s) => {
          const linked = links[s.id]?.state === "connected";
          const names = linked ? bots[s.id]?.map((b) => b.name) : undefined;
          return (
            <button key={s.id} type="button" className="lc-bim-src l-focus" onClick={() => onPick(s.id)}>
              {face(<I.server size={18} />, s.name, computerLine(links[s.id], names, moves.some((m) => m.serverId === s.id && unfinished(m))), names?.length ? plural(names.length, "bot") : undefined)}
              <I.chevR size={12} className="lc-bs-go" />
            </button>
          );
        })}
        {paired.map((c) => (
          <div key={c.id} className="lc-bim-src" data-still="">
            {face(<I.laptop size={18} />, c.name, sessionsOnly(envState(c, ssh[c.id], workingOn(c.id, threads), now).word))}
          </div>
        ))}
        <button type="button" className="lc-bim-src l-focus" onClick={() => setAdding(true)}>
          {face(<I.plus size={18} />, "Add a computer", "Any Linux machine you reach over SSH.")}
          <I.chevR size={12} className="lc-bs-go" />
        </button>
      </div>
      <p className="lc-bim-foot">
        <I.lock size={14} />
        They come over your own SSH, never through Liner.
      </p>
      {adding && <AddEnvironment bots onInstabox={() => openBotPlaces({ add: "instabox" })} onOpenEnv={() => {}} onClose={() => (setAdding(false), readServers())} />}
    </>
  );
}

/** The bots that live there, each whole, to pick from; or why they can't be shown. */
function Bots({ there, failed, server, link, picks, onPicks, onAgain }: { there: There[] | null; failed: string | null; server: string; link: ServerLink["state"] | undefined; picks: string[]; onPicks: (p: string[]) => void; onAgain: () => void }) {
  const tools = useEngine((s) => (s.place ? NONE : s.providers));
  const mine = useEngine((s) => s.bots);
  if (failed && link !== "connecting") {
    const w = cantShow(server, link === "connected", tr(failed));
    return (
      <>
        <div className="lc-bim-lead" role="alert">
          <b>{w.title}</b>
          <p>{w.line}</p>
          {w.said && <p className="lc-bim-note">{w.said}</p>}
        </div>
        <div className="lc-bim-acts">
          <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" onClick={onAgain}>
            Try again
          </button>
        </div>
      </>
    );
  }
  if (!there)
    return (
      <div className="lc-bim-lead" role="status">
        <p>{link === "connecting" ? `Connecting to ${server}…` : `Asking ${server} who lives there…`}</p>
      </div>
    );
  if (!there.length)
    return (
      <div className="lc-bim-lead">
        <b>{`No bots live on ${server}`}</b>
        <p>{`There is nothing to move here. A bot of ${HERE} moves there from its own page.`}</p>
      </div>
    );
  const plans = there.flatMap((t) => (t.plan && picks.includes(t.b.id) ? [t.plan] : []));
  const projects = projectsNote(plans);
  return (
    <>
      <div className="lc-bim-lead">
        <p>{`They live on ${server}. Pick who moves to ${HERE}: each comes with its chat, memory, skills, files and routines, and is on ${server} no longer.`}</p>
      </div>
      <ul className="lc-bim-bots">
        {there.map((t) => {
          const p = t.plan?.parts?.find((x) => x.id === t.b.id);
          const lacking = p && tools.length ? toolLacking(p.agent, tools) : undefined;
          // Who must come along is ticked with it: a group lives on one computer.
          const along = t.plan?.botIds ?? [t.b.id];
          return (
            <ImportRow key={t.b.id} name={t.b.name} face={t.b.face} limit={p && BOT_LIMITS[p.limit].name} on={picks.includes(t.b.id)} held={Boolean(t.why)} parts={p ? partsIn(p) : []} tick={`Move ${t.b.name} here`} onPick={(on) => onPicks(on ? [...new Set([...picks, ...along])] : picks.filter((x) => !along.includes(x)))}>
              {t.why && <p className="lc-bs-warn">{tr(t.why)}</p>}
              {lacking && <p className="lc-bs-warn">{`It thinks with ${lacking}, which isn't ready on ${HERE}.`}</p>}
              {t.plan &&
                moveNotes(t.plan, t.b.id, server, mine.some((b) => b.id === t.b.id && b.telegram && b.lives)).map((w) => (
                  <p key={w} className="lc-bim-note">
                    {w}
                  </p>
                ))}
            </ImportRow>
          );
        })}
      </ul>
      <div className="lc-bim-left">
        <b>Won't come</b>
        <span>{`Work sessions stay on ${server}, and so do its sign-ins.`}</span>
      </div>
      <p className="lc-bim-foot">
        <I.info size={14} />
        <span>{`${projects ? `${projects} ` : ""}On ${HERE} a bot works only while ${HERE} is awake.`}</span>
      </p>
    </>
  );
}

/** A bot's parts as they are there, each to open and read. */
function partsIn(b: MoveParts): RowPart[] {
  const body: Record<Exclude<PartKey, "chat" | "connections">, { lines: number; body: ReactNode }> = {
    job: {
      lines: linesIn(b.job.trim() || "-"),
      body: (
        <>
          <p>{b.job.trim() || "It has no job yet."}</p>
          {(b.talk || b.quick?.length) && <span>{[b.talk ? "Its answers are detailed." : "", b.quick?.length ? `Quick asks: ${b.quick.join(" · ")}` : ""].filter(Boolean).join(" ")}</span>}
        </>
      ),
    },
    skills: {
      lines: linesIn(...b.skills.map((s) => s.text)),
      body: b.skills.map((s) => (
        <div key={s.name}>
          <b>{s.name}</b>
          <span>For when {s.when}</span>
          <p>{s.text}</p>
        </div>
      )),
    },
    memory: { lines: b.memory.length, body: b.memory.map((m, i) => <p key={i}>{m}</p>) },
    routines: {
      lines: linesIn(...b.routines.flatMap((r) => (r.when.kind === "check" ? [r.when.command.join(" "), r.what] : [r.what]))),
      body: b.routines.map((r, i) => (
        <div key={i}>
          <b>{r.title}</b>
          <span>{`${whenWords(r.when)}. ${routineNote(r)}`}</span>
          {r.when.kind === "check" && <p>{r.when.command.join(" ")}</p>}
          <p>{r.what}</p>
        </div>
      )),
    },
    files: { lines: b.files.length, body: b.files.map((f) => <p key={f.name}>{`${f.name}, ${sizeWords(f.size)}`}</p>) },
  };
  return movePartsOf(b).map((p) => ({ ...p, ...body[p.k] }));
}

/** One move's row: who comes, where it stands, and, once it stopped, its ways out; once here, what to check and Open. */
function Moving({ m, all, server, linked, seen, onAgain, onOpen }: { m: MoveState; all: MoveState[]; server: string; linked: boolean; seen: Map<string, MoveParts>; /** The move that was started again in this one's place. */ onAgain: (id: string) => void; onOpen: (botId: string) => void }) {
  const mine = useEngine((s) => s.bots) as readonly Bot[];
  const tools = useEngine((s) => (s.place ? NONE : s.providers));
  const place = useEngine((s) => s.place);
  const [busy, setBusy] = useState(false);
  const [taking, setTaking] = useState(false);
  const who = m.bots ?? m.botIds.map((id) => mine.find((b) => b.id === id)).filter((b): b is Bot => Boolean(b));
  const name = joinNames(who.map((b) => b.name)) || "A bot";
  const now = moveNow(m, server, waitsTurn(m, all));
  const out = waysOut(m, linked, name, server);
  const press = (go: () => Promise<unknown>) => {
    setBusy(true);
    void go()
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : String(e)))
      .finally(() => (readServers(), setBusy(false)));
  };
  const checks = now.state === "done" ? m.botIds.flatMap((id) => ((b) => moveChecks(b, b && tools.length ? toolLacking(b.agent, tools) : undefined))(seen.get(id))) : [];
  return (
    <li>
      {who[0] && <BotFace face={who[0].face} who={who[0].id} size={26} />}
      <span className="lc-bs-tx">
        <b>{name}</b>
        <span className="lc-bs-ln" role="status">
          {now.line}
        </span>
        {now.warn && <p className="lc-bs-warn">{now.warn}</p>}
        {checks.map((c) => (
          <span key={c} className="lc-bs-ln">
            {c}
          </span>
        ))}
        {(now.state === "stuck" || now.state === "failed") && (
          <span className="lc-bim-acts">
            <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" disabled={busy} aria-label={`Try again to move ${name}`} onClick={() => press(now.state === "stuck" ? () => rpcMac("servers.retryMove", { id: m.id }) : () => rpcMac("servers.move", { botId: m.botId, serverId: m.serverId, dir: "from" }).then((n) => onAgain(n.id)))}>
              Try again
            </button>
            {out.leave && (
              <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={() => press(() => rpcMac("servers.keepHere", { id: m.id }))}>
                {`Leave it on ${server}`}
              </button>
            )}
            {out.takeBack && (
              <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" disabled={busy} onClick={() => setTaking(true)}>
                Take it back anyway
              </button>
            )}
          </span>
        )}
      </span>
      {now.state === "done" ? (
        <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" aria-label={`Open ${name}`} disabled={!place && !mine.some((b) => b.id === m.botId && !b.lives)} onClick={() => onOpen(m.botId)}>
          Open
        </button>
      ) : now.state === "working" ? (
        <StateMark state="working" size={16} />
      ) : (
        <StepMark state={now.state === "waiting" ? "waiting" : "failed"} size={16} />
      )}
      {taking && out.takeBack && <ConfirmDialog title={out.takeBack.title} description={out.takeBack.description} confirm="Take it back" keep="Wait for it" onConfirm={() => (setTaking(false), press(() => rpcMac("servers.takeBack", { id: m.id })))} onClose={() => setTaking(false)} />}
    </li>
  );
}
