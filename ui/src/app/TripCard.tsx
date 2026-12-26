/*
  A session that goes on on a server and comes back (contracts/src/trips.ts), as the app shows it: the row in its menu, the line or card over
  its message box, and the one question for each project before its code leaves this computer. trip-card.ts has the words and what
  is shown when; the engine does the rest (engine/src/trips.ts). Quiet all through: only changes that wait beside yours ask for you, with the hand on the session's row.
*/
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Thread, Trip, TripPlan, TripStray } from "@contracts";
import { tripsAsk, tripsAuto } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "./engine";
import { I } from "./icons";
import * as os from "./os";
import { askWords, endsWords, stayWords, strayWords, tripCardOf, tripOf, tripRow, withoutWords, type TripAct } from "./trip-card";
import { Row } from "./ui";

const fail = (e: unknown) => void toast.error(e instanceof Error ? e.message : String(e));

/* The question a press on Go on on NAME brings up, by session: over that session's box until it is answered. */
const asked = new Map<string, TripPlan>();
const hears = new Set<() => void>();
const ask = (threadId: string, plan: TripPlan | null) => {
  if (plan) asked.set(threadId, plan);
  else asked.delete(threadId);
  for (const f of hears) f();
};
const useAsked = (threadId: string) => useSyncExternalStore((f) => (hears.add(f), () => void hears.delete(f)), () => asked.get(threadId));

/** Go on on NAME: on its way, asked about first, or why it stays. */
async function send(t: Thread, ends?: true) {
  try {
    const plan = await rpc("trips.send", { threadId: t.id, ...(ends ? { ends } : {}) });
    if (plan.ask || plan.ends) ask(t.id, plan);
    else if (plan.stays) toast("It stays here", { description: stayWords(plan.stays, plan.detail, { server: plan.server?.name ?? "the server", here: os.here }) });
  } catch (e) {
    fail(e);
  }
}

/** Where work can go: the first server that answers and takes sessions, else the first there is. The engine picks the same way. */
function useServer() {
  const servers = useEngine((s) => s.servers);
  const links = useEngine((s) => s.serverLinks);
  // A window that shows a server's own engine has no server to send to.
  const there = useEngine((s) => Boolean(s.server));
  if (there || !servers.length) return undefined;
  const up = (id: string) => links[id]?.state === "connected";
  const s = servers.find((x) => up(x.id) && x.facts?.trips) ?? servers[0];
  return { id: s.id, name: s.name, connected: up(s.id), takes: s.facts?.trips === true };
}

/** A session's menu: Go on on NAME, or Bring it back; and, where sessions go by themselves, a tick that keeps this one here. Nothing without a server. */
export function TripRows({ t, close, size = 14 }: { t: Thread; close: () => void; size?: number }) {
  const server = useServer();
  const trip = useEngine((s) => tripOf(s.trips, t.id));
  // Switched off, only the way back is offered, to a session that is away all the same.
  const there = useEngine((s) => s.tripsOn);
  const on = useEngine((s) => s.tripsOn && tripsAuto(s.settings));
  const row = tripRow(t, { server: there ? server : undefined, trip });
  return (
    <>
      {row && (
        <Row
          title={row.title}
          icon={row.act === "send" ? <I.server size={size} /> : <I.laptop size={size} />}
          note={row.off}
          keepNote={Boolean(row.off)}
          disabled={Boolean(row.off)}
          onPick={() => {
            close();
            if (row.act === "send") void send(t);
            else void rpc("trips.back", { threadId: t.id }).catch(fail);
          }}
        />
      )}
      {on && server?.takes && !t.lives && !t.remote && !t.bot && !t.work && !t.sideOf && <Row title={`Keep on ${os.here}`} icon={<I.laptop size={size} />} note={`It waits while ${os.here} sleeps`} on={t.staysHere === true} onPick={() => (close(), void rpc("thread.update", { id: t.id, staysHere: t.staysHere ? null : true }).catch(fail))} />}
    </>
  );
}

const seenKey = (id: string) => `lc:trip-read:${id}`;
const wasRead = (id: string) => {
  try {
    return sessionStorage.getItem(seenKey(id)) !== null;
  } catch {
    return false;
  }
};

/** What stands over a session's box because of where it is, or null: the page asks this one before it gives the place to another card. `onLook` opens Changes, which shows a turn done there as any turn. */
export function useTripCard(thread: Thread, onLook: () => void): ReactNode | null {
  const trip = useEngine((s) => tripOf(s.trips, thread.id));
  const connected = useEngine((s) => (trip ? s.serverLinks[trip.serverId]?.state === "connected" : false));
  const [, read] = useState(0);
  const question = useAsked(thread.id);
  const own = useOwnAsk(thread);
  const plan = question ?? own;
  const card = tripCardOf(trip, { here: os.here, connected, running: thread.status === "running", seen: wasRead });
  const stray = useEngine((s) => s.tripStrays.find((x) => x.threadId === thread.id && x.here));
  if (card && trip) return <OnTrip key={`${trip.id}-${card.kind}`} trip={trip} card={card} onLook={onLook} onRead={() => (sessionStorage.setItem(seenKey(trip.id), "1"), read((n) => n + 1))} />;
  if (stray && !thread.lives) return <Twice key={stray.id} x={stray} />;
  // The question goes away with what it was about.
  if (question?.ends && !thread.lives) return <EndsFirst thread={thread} plan={question} />;
  if (plan?.server && plan.project && !thread.lives) return <AskFirst thread={thread} plan={plan} asleep={!question} />;
  return null;
}

/** Asked by itself, once a project: as a session of it that could go works, where sessions go by themselves. */
function useOwnAsk(thread: Thread): TripPlan | undefined {
  const server = useServer();
  const settings = useEngine((s) => s.settings);
  const on = useEngine((s) => s.tripsOn);
  const said = useEngine((s) => (server ? s.projects.find((p) => p.id === thread.projectId)?.trips?.[server.id] : undefined));
  const may = Boolean(on && server?.connected && server.takes && !said && tripsAuto(settings) && tripsAsk(settings) && thread.status === "running" && !thread.staysHere && !thread.bot && !thread.work);
  const [plan, setPlan] = useState<TripPlan>();
  useEffect(() => {
    if (!may) return setPlan(undefined);
    let live = true;
    void rpc("trips.plan", { threadId: thread.id })
      .then((p) => live && setPlan(p.ask ? p : undefined))
      .catch(() => {});
    return () => void (live = false);
  }, [may, thread.id]);
  return may ? plan : undefined;
}

function Card({ icon, title, by, line, children }: { icon: ReactNode; title: string; by?: string; line?: ReactNode; children?: ReactNode }) {
  return (
    <section className="lc-dask lc-stopc lc-trip" data-calm="" aria-label={title}>
      <div className="lc-dask-top">
        {icon}
        <span className="lc-dask-h" role="status">
          {title}
        </span>
        <span className="lc-grow" />
        {by && <span className="lc-dask-by">{by}</span>}
      </div>
      {line && (
        <div className="lc-dask-body">
          <p className="lc-stopc-line">{line}</p>
        </div>
      )}
      {children && <div className="lc-dask-acts">{children}</div>}
    </section>
  );
}
const Btn = ({ children, main, onClick, disabled, title }: { children: ReactNode; main?: boolean; onClick: () => void; disabled?: boolean; title?: string }) => (
  <button type="button" className="lc-btn l-focus" data-kind={main ? "accent" : "plain"} title={title} disabled={disabled} onClick={onClick}>
    {children}
  </button>
);

function AskFirst({ thread, plan, asleep }: { thread: Thread; plan: TripPlan; asleep: boolean }) {
  const [busy, setBusy] = useState(false);
  const w = askWords(plan, asleep, os.here);
  const answer = async (yes: boolean) => {
    setBusy(true);
    try {
      await rpc("trips.answer", { projectId: plan.project!.id, serverId: plan.server!.id, yes });
      ask(thread.id, null);
      if (yes && !asleep) await send(thread);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card icon={<I.server size={16} />} title={w.title} line={w.line}>
      <Btn main disabled={busy} onClick={() => void answer(true)}>
        {w.yes}
      </Btn>
      <Btn disabled={busy} onClick={() => void answer(false)}>
        Not this project
      </Btn>
    </Card>
  );
}

/** What it left running ends as it goes: said, and it goes once the person says so. */
function EndsFirst({ thread, plan }: { thread: Thread; plan: TripPlan }) {
  const w = endsWords(plan);
  return (
    <Card icon={<I.server size={16} />} title={w.title} line={w.line}>
      <Btn main onClick={() => (ask(thread.id, null), void send(thread, true))}>
        Go on there
      </Btn>
      <Btn onClick={() => ask(thread.id, null)}>Stay here</Btn>
    </Card>
  );
}

/** A server says it holds a session that lives here: nothing is done about it until the person says. */
function Twice({ x }: { x: TripStray }) {
  const w = strayWords(x, os.Here);
  const say = (what: "bring" | "here") => void rpc("trips.stray", { id: x.id, do: what }).catch(fail);
  return (
    <Card icon={<I.server size={16} />} title={w.title} line={w.line}>
      <Btn main onClick={() => say("here")}>
        Keep this one
      </Btn>
      <Btn onClick={() => say("bring")}>Bring that one back</Btn>
    </Card>
  );
}

function OnTrip({ trip, card, onRead, onLook }: { trip: Trip; card: NonNullable<ReturnType<typeof tripCardOf>>; onRead: () => void; onLook: () => void }) {
  const [busy, setBusy] = useState(false);
  // Going on without that server is said plainly before it is done, and pressed twice.
  const [sure, setSure] = useState(false);
  const act = async (a: TripAct) => {
    if (a === "ok") return onRead();
    if (a === "here" && (card.kind === "lost" || card.kind === "cant") && !sure) return setSure(true);
    if (a === "look") return onLook();
    setBusy(true);
    try {
      if (a === "back" || a === "now" || a === "chat") await rpc("trips.back", { threadId: trip.threadId, ...(a === "now" ? { now: true } : {}), ...(a === "chat" ? { files: false } : {}) });
      else if (a === "here") await rpc("trips.here", { threadId: trip.threadId });
      else await rpc("trips.use", { tripId: trip.id, whose: a === "there" ? "there" : "here" });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
      setSure(false);
    }
  };
  return (
    <Card icon={card.kind === "stayed" || card.kind === "packing" ? <I.laptop size={16} /> : <I.server size={16} />} title={card.title} by={card.doing} line={sure ? withoutWords(trip.server) : card.line}>
      {card.acts.map((a) => (
        <Btn key={a.act} main={a.main} disabled={busy} onClick={() => void act(a.act)}>
          {a.label}
        </Btn>
      ))}
      {sure && <Btn onClick={() => setSure(false)}>Wait for it</Btn>}
    </Card>
  );
}
