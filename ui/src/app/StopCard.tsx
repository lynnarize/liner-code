/*
  The one quiet card over a session's message box when it can't go on: its tool is signed out, or this computer has no internet
  (stop-card.ts says which and in what words). It takes the place of the red error in the chat, which stays one grey line there.

  An endpoint whose key was refused opens that endpoint's own page in Settings, where the key is. A session on another computer opens what
  helps there: that computer's page at its keys or its sign-ins, never this Mac's own sign-in.
  Signed out, Sign in opens the tool's own sign-in in the terminal, as Settings does; once the tool says it is in, the session you
  pressed it in goes on from where it stopped, also with another one open (sign-in-wait.ts), and so do the bots it says wait for this too. A tool that can't say so has Go on instead, for you to press. Another tool that is
  ready is a press too, never taken by itself. Offline goes away with the line's return. While
  something waits it has Send anyway, for a tool that answers from this computer in a way Liner Code can't read.
*/
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { getState, herePlace, rpc, subscribe, threadOf, useEngine } from "./engine";
import { serverName } from "./bots/server-words";
import { bridge, isNative } from "./bridge";
import { I, ModelMark } from "./icons";
import { agentOf, markOf } from "./model";
import { offlineSince, useOnline } from "./online";
import { LOOK_MS, signInWaits } from "./sign-in-wait";
import { labelThere, leaveProblem, modelNext, modelOn, nextModel, sendsAs, watchNext, wayTo } from "./cloud-models.ts";
import { markThere, openWay, useEnvTools } from "./EnvModel";
import { computerOf } from "./mirror";
import { alsoOut, alsoWords, stopCardOf, stopWords, whenWords, type StopCard as Card } from "./stop-card";
import * as os from "./os";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const tryAgain = (threadId: string) => rpc("thread.tryAgain", { id: threadId }).catch(fail);
const askTools = () => void rpc("providers.refresh", {}).catch(() => {});
const waits = signInWaits({
  signedIn: (provider) => getState().providers.find((p) => p.id === provider)?.signedIn,
  stopped: (threadId, provider) => {
    const s = getState();
    const t = threadOf(s, threadId);
    return t?.status === "error" && Boolean(t.problem) && (t.model ?? agentOf(t.agent, s.agents, s.providers).model ?? "").startsWith(`${provider}:`);
  },
  look: askTools,
  goOn: (threadId) => void tryAgain(threadId),
  watch: (check, look) => {
    const every = window.setInterval(look, LOOK_MS);
    window.addEventListener("focus", look);
    const off = subscribe(check);
    return () => (window.clearInterval(every), window.removeEventListener("focus", look), off());
  },
  now: Date.now,
});

/** The card a session shows now, or null (stop-card.ts): the page, its box's words and the chat's error row all read this one. */
export function useStopCard(thread: Thread | undefined): Card | null {
  const online = useOnline();
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const away = useEngine((s) => Boolean(s.server));
  const carries = useEngine((s) => s.settings?.continueAfterRestart ?? true);
  // A mirror goes by the model it ran on, by what its computer takes, and by the model picked in the box for its next message.
  const there = useEnvTools(thread?.remote?.computerId);
  const computers = useEngine((s) => s.computers);
  useSyncExternalStore(watchNext, () => nextModel(thread?.id));
  // In a server's own page the keys its bots think with came from this Mac, and are changed there.
  const server = useEngine((s) => serverName(s));
  const next = thread?.remote ? modelNext(thread) : undefined;
  const pick = next && next !== modelOn(thread!) ? { ref: next, label: labelThere(there?.tools ?? [], next) } : undefined;
  const on = thread?.remote ? { id: thread.remote.computerId, name: computerOf(thread, { ...getState(), computers })?.name ?? "", switches: there?.switches === true, ...(pick ? { pick } : {}) } : server ? { id: herePlace, name: server, switches: false } : undefined;
  return thread ? stopCardOf({ thread, ref: thread.remote ? modelOn(thread) : (thread.model ?? agentOf(thread.agent, agents, providers).model), providers, online, on, away, carries }) : null;
}

export function StopCard({ thread, card }: { thread: Thread; card: Card }) {
  if (card.kind === "signin" && card.there) return <RefusedThere thread={thread} card={card} there={card.there} />;
  return card.kind === "offline" ? <Offline thread={thread} card={card} /> : <SignedOut key={card.provider} thread={thread} card={card} />;
}

function Offline({ thread, card }: { thread: Thread; card: Extract<Card, { kind: "offline" }> }) {
  const w = stopWords(card, os.here);
  const since = offlineSince();
  return (
    <section className="lc-dask lc-stopc" data-calm="" role="status" aria-label={w.title}>
      <div className="lc-dask-top">
        <I.offline size={16} />
        <span className="lc-dask-h">{w.title}</span>
        <span className="lc-grow" />
        {since !== undefined && <span className="lc-dask-by">Since {whenWords(since)}</span>}
      </div>
      <div className="lc-dask-body">
        <p className="lc-stopc-line">{w.line}</p>
      </div>
      {card.held && !card.back && (
        <div className="lc-dask-acts">
          <button type="button" className="lc-btn l-focus" data-kind="plain" title="For a tool that answers from this computer" onClick={() => void rpc("thread.sendAnyway", { id: thread.id }).catch(fail)}>
            Send anyway
          </button>
        </div>
      )}
    </section>
  );
}

/** Refused on the computer the session runs on: the way to its keys or its sign-ins, and Go on, which has it carry on once that is done. */
function RefusedThere({ thread, card, there }: { thread: Thread; card: Extract<Card, { kind: "signin" }>; there: NonNullable<Extract<Card, { kind: "signin" }>["there"]> }) {
  const [busy, setBusy] = useState(false);
  const w = stopWords(card, os.here);
  const goOn = () => {
    setBusy(true);
    const as = sendsAs(thread);
    void (thread.remote ? rpc("thread.send", { id: thread.id, text: "Continue where you left off.", ...as }).then(() => as.agent && leaveProblem(thread), fail) : tryAgain(thread.id)).finally(() => setBusy(false));
  };
  // With another model picked, going on needs no key: that is the press then, and the key can still be put right.
  const picked = there.next !== undefined;
  const on = (
    <button type="button" className="lc-btn l-focus" data-kind={picked ? "accent" : "plain"} title={thread.remote ? "It carries on where it stopped" : "Try the same message again"} disabled={busy} onClick={goOn}>
      Go on
    </button>
  );
  const tool = { ...there.tool, models: [] };
  return (
    <section className="lc-dask lc-stopc" data-calm="" aria-label={w.title}>
      <div className="lc-dask-top">
        <ModelMark kind={markThere(tool)} size={16} />
        <h3 className="lc-dask-h" role="status">{w.title}</h3>
      </div>
      <div className="lc-dask-body">
        <p className="lc-stopc-line">{w.line}</p>
      </div>
      <div className="lc-dask-acts">
        {picked && on}
        <button type="button" className="lc-btn l-focus" data-kind={picked ? "plain" : "accent"} onClick={() => openWay(wayTo(tool, there.id))}>
          {card.key ? "Put a new key in" : "Sign in there"}
        </button>
        {!picked && on}
      </div>
    </section>
  );
}

function SignedOut({ thread, card }: { thread: Thread; card: Extract<Card, { kind: "signin" }> }) {
  // Where the tool runs: this computer, or the server the window looks at.
  const where = useEngine((s) => serverName(s)) ?? os.here;
  // Sign in was pressed for this session: it goes on by itself once the tool is in, whether or not this card is on screen then.
  const asked = useSyncExternalStore(waits.subscribe, () => waits.has(thread.id, card.provider));
  const [busy, setBusy] = useState(false);
  const status = useEngine((s) => s.providers.find((p) => p.id === card.provider)?.signedIn);
  const go = () => {
    setBusy(true);
    void tryAgain(thread.id).finally(() => setBusy(false));
  };
  // The app's copy of the tool's own word can be from before it ran out: asked once as the card comes up.
  useEffect(askTools, []);
  // In again after your own Sign in here, for the moment before the session is at work.
  const back = asked && status === true;
  const w = back ? { title: `${card.label} is signed in`, line: "This session goes on from here." } : stopWords(card, where, thread.problem && whenWords(thread.problem.at));
  // Bots the same refusal stopped: the one sign-in is all they wait for too, so the same press has them go on after it.
  // A bot's own chat is in none of the lists of sessions (engine.ts chats), so both are looked through.
  const threads = useEngine((s) => s.threads);
  const chats = useEngine((s) => s.chats);
  const bots = useEngine((s) => s.bots);
  const also = useMemo(() => alsoOut(card.provider, thread, { threads: [...threads, ...chats], bots }), [card.provider, thread, threads, chats, bots]);
  const alsoSaid = back || card.key ? "" : alsoWords(also.bots);
  const signIn = () => {
    if (!card.login) return;
    bridge.runInTerminal(card.login);
    waits.ask(thread.id, card.provider);
    for (const id of also.threads) waits.ask(id, card.provider);
    if (!isNative()) toast(`Copied ${card.login}`, { description: "Run it in your terminal." });
  };
  // A tool that says it is out says when it is in, so nothing else is needed; one that can't has Go on, and so has a key you change.
  const goOn = !card.known || !card.login;
  const main = back ? null : card.key ? { label: "Open Settings", on: () => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: `tool:${card.provider}` })) } : card.login ? { label: asked && card.known ? "Sign in again" : "Sign in", on: signIn } : null;
  return (
    <section className="lc-dask lc-stopc" aria-label={w.title}>
      <div className="lc-dask-top">
        <ModelMark kind={markOf(`${card.provider}:`)} size={16} />
        <h3 className="lc-dask-h" role="status">{w.title}</h3>
        <span className="lc-grow" />
        <span className="lc-dask-by">On {where}</span>
      </div>
      <div className="lc-dask-body">
        <p className="lc-stopc-line">{asked && card.known ? `Finish signing in to ${card.label} in the terminal. This session goes on by itself after it.` : w.line}</p>
      </div>
      <div className="lc-dask-acts">
        {main && (
          <button type="button" className="lc-btn l-focus" data-kind="accent" title={card.login && !card.key ? `${card.login}, in the terminal` : undefined} onClick={main.on}>
            {main.label}
          </button>
        )}
        {goOn && (
          <button type="button" className="lc-btn l-focus" data-kind={main ? "plain" : "accent"} title="Try the same message again" disabled={busy} onClick={go}>
            Go on
          </button>
        )}
        {card.other && !back && (
          <button type="button" className="lc-btn l-focus" data-kind="plain" title="It takes over here, with the conversation so far" disabled={busy} onClick={() => (setBusy(true), rpc("thread.carryOn", { id: thread.id, model: card.other!.model }).catch(fail).finally(() => setBusy(false)))}>
            Go on with {card.other.label}
          </button>
        )}
        {alsoSaid && <span className="lc-stopc-also">{alsoSaid}</span>}
      </div>
    </section>
  );
}
