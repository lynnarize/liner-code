/*
  Settings › Connections › Computers: other computers that run Liner Code without a window, such as a bot's own, and
  report their sessions here (contracts/src/computers.ts). This Mac in one quiet row; each computer paired, awake or
  asleep, what it is, which of your API endpoints it may use, whether the bot may answer asks, whether it keeps the keys
  and where its sessions start; and Add a computer, a one-time code and the message for the bot, which gives way to the
  computer's row once it pairs. The other computer starts every call, through Liner MCP's listener: this page only shows
  and asks (engine/src/computers.ts holds the rest). Its sessions show in the sidebar as a project of their own.
*/
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Access, Computer, ComputerFacts, ComputerPairing, Endpoint, EndpointProtocol, GoKeySource } from "@contracts";
import { endpointKey, GO_KEY } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "../bridge";
import { onStream, rpc, useEngine } from "../engine";
import { I, StepMark } from "../icons";
import { accessOf, ago, plural } from "../model";
import * as os from "../os";
import { NamedSwitch, Pop, Row as MenuRow } from "../ui";
import { Choice, useNow } from "./LinerMcp";
import { HostTile, Mono, Row, RowMore, Section, SubRow } from "./parts";
import "./liner-mcp.css";
import "./computers.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const copy = (text: string, said = "Copied") => void navigator.clipboard.writeText(text).then(() => toast(said));
/** Another place in Settings, opened over this one (Liner MCP, Agent tools). */
const openPlace = (place: string) => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: place }));
const NONE: never[] = [];

/** Heard from within this long: awake. A computer that is up pushes or asks for its inbox well inside it. */
const AWAKE_MS = 2 * 60_000;
/** The levels a computer's sessions may start at, by the names the rest of the app gives them, lowest first. */
const LEVELS = (["read", "ask", "edits", "auto", "review", "full"] as const).map(accessOf);
/** Each protocol by the name Agent tools gives it; Responses runs through Codex, which that computer doesn't fetch yet. */
const PROTOCOL: Record<EndpointProtocol, string> = { anthropic: "Anthropic Messages", responses: "OpenAI Responses", chat: "OpenAI Chat Completions" };
const RUNNERS: Record<string, string> = { opencode: "OpenCode", claude: "Claude Code" };

const GB = 2 ** 30;
const gb = (n: number) => `${(n / GB).toFixed(n < 10 * GB ? 1 : 0)} GB`;
/** "Debian GNU/Linux 13 (trixie)" as "Debian 13"; the platform where the computer said no more. */
const osName = (f: ComputerFacts) => (f.os ?? `${f.platform} ${f.arch}`).replace(/ GNU\/Linux/, "").replace(/\s*\([^)]*\)\s*$/, "");
/** What the computer is, in one line: its system, cores, free memory, how many agents it takes and the tools it fetched. */
export function factsLine(f: ComputerFacts | undefined) {
  if (!f) return "Nothing heard about it yet";
  const tools = f.runners.length ? f.runners.map((r) => RUNNERS[r] ?? r).join(" and ") : "no agent tools fetched yet";
  return [osName(f), plural(f.cores, "core"), `${gb(f.memoryFree)} free`, `up to ${plural(f.maxAgents, "agent")} at once`, tools].join(" · ");
}
/** Awake, or asleep since it was last heard from. */
export function stateLine(seenAt: number | undefined, now: number) {
  if (seenAt && now - seenAt < AWAKE_MS) return "Awake";
  if (!seenAt) return "Asleep · not heard from yet";
  const when = ago(seenAt, now);
  return `Asleep · last seen ${/^\d+[mh]$/.test(when) ? `${when} ago` : when}`;
}

/** Now, every `ms`: enough for a computer to fall asleep on the page without a push to say so. */
function useEvery(ms: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** The computers, read once as the page opens and then from each `computers` event (the list isn't in the snapshot). */
function useComputers() {
  const [list, setList] = useState<Computer[] | null>(null);
  useEffect(() => {
    let live = true;
    // An event that comes before the first read answers is newer than that answer, so the answer is dropped.
    let heard = false;
    void rpc("computers.list", {})
      .then((r) => live && !heard && setList(r))
      .catch((e) => live && (setList((l) => l ?? []), fail(e)));
    const off = onStream((e) => void (e.type === "computers" && ((heard = true), setList(e.computers))));
    return () => ((live = false), off());
  }, []);
  return [list, setList] as const;
}

/**
  Where the Go key a computer would get comes from (one pasted into Liner Code, or OpenCode's own sign-in here once you
  agreed to its being read), asked again whenever a key or that agreement changes.
*/
function useGoSource(keys: string[]) {
  const readGoKey = useEngine((x) => x.settings.readGoKey === true);
  const pasted = keys.includes(GO_KEY);
  const [go, setGo] = useState<GoKeySource["source"] | null>(null);
  useEffect(() => {
    let live = true;
    void rpc("computers.goSource", {}).then((r) => live && setGo(r.source)).catch(() => live && setGo("none"));
    return () => void (live = false);
  }, [readGoKey, pasted]);
  return go;
}

export function ComputersPlace() {
  const [list, setList] = useComputers();
  const endpoints = useEngine((x) => x.settings.endpoints) ?? NONE;
  const keys = useEngine((x) => x.keys);
  const go = useGoSource(keys);
  const [adding, setAdding] = useState(false);
  const now = useEvery(15_000);
  const changed = (c: Computer) => setList((l) => (l ? l.map((x) => (x.id === c.id ? c : x)) : l));
  const gone = (id: string) => setList((l) => (l ? l.filter((x) => x.id !== id) : l));
  return (
    <Section
      title="Computers"
      note="Each shows its sessions in the sidebar as a project of its own. It starts every call, through Liner MCP."
      end={
        !adding && (
          <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => setAdding(true)}>
            <I.plus size={13} />
            Add a computer
          </button>
        )
      }
    >
      <Row
        lead={
          <HostTile>
            <I.laptop size={14} />
          </HostTile>
        }
        title={os.Here}
        note="Where you see and answer every session. It never connects to the others."
      />
      {list?.map((c) => <ComputerRow key={c.id} c={c} now={now} endpoints={endpoints} keys={keys} go={go} onChange={changed} onGone={gone} />)}
      {list && !list.length && !adding && <Row title="No other computers yet" note="Add one to send its bot a code. Everyday coding and work you'd rather keep off this Mac both fit there." />}
      {adding && <AddComputer list={list} onClose={() => setAdding(false)} onPaired={(c) => (setAdding(false), toast.success(`${c.name} paired`, { description: "Its sessions show in the sidebar under its name." }))} />}
    </Section>
  );
}

/** A name over a quiet line (and a second when `n2` says more), for a sub-row whose switch needs a word on what it does. */
const Said = ({ t, n, n2 }: { t: ReactNode; n: ReactNode; n2?: ReactNode }) => (
  <span className="lc-cmp-said">
    <span>{t}</span>
    <small>{n}</small>
    {n2 && <small>{n2}</small>}
  </span>
);

/** Names in a sentence: "A", "A and B", "A, B and C". */
const listed = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
/** Said with Forget, the first time and once it's done: what a computer could still have a copy of, and that only you can revoke it. */
const REVOKE = "Forget stops it fetching them again. If you think that computer was misused, revoke these at each provider too.";
/** A key used from two places within this long is still news on the row. */
const TWO_COPIES_MS = 24 * 3600_000;
/** A time as the amber line says it: its hour and minute today, with the day before that. */
const when = (at: number, now: number) => {
  const d = new Date(at);
  const hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date(now).toDateString() ? hm : `${d.toLocaleDateString([], { weekday: "short" })} ${hm}`;
};

/** One computer: its name (rename), awake or asleep and what it is, Forget, and under it what it may use and do. */
function ComputerRow({ c, now, endpoints, keys, go, onChange, onGone }: { c: Computer; now: number; endpoints: Endpoint[]; keys: string[]; go: GoKeySource["source"] | null; onChange: (c: Computer) => void; onGone: (id: string) => void }) {
  const awake = Boolean(c.seenAt && now - c.seenAt < AWAKE_MS);
  const update = (patch: { name?: string; endpoints?: string[]; botAnswers?: boolean; keepKeys?: boolean; access?: Access; opencodeGo?: boolean }) => void rpc("computers.update", { id: c.id, ...patch }).then(onChange).catch(fail);
  const [naming, setNaming] = useState<string | null>(null);
  // Escape drops the name; the field's blur as it goes away mustn't save it after all.
  const dropped = useRef(false);
  const rename = () => {
    if (dropped.current) return void ((dropped.current = false), setNaming(null));
    const n = naming?.trim();
    setNaming(null);
    if (n && n !== c.name) update({ name: n });
  };
  /*
    Forget can't be undone (its key stops working and its sessions here go), so it asks first, and says what that computer
    was given: it may still hold copies of those keys, which only their providers can take back. The toast after says it
    again and stays long enough to read the list.
  */
  const [sure, setSure] = useState(false);
  const held = [...c.endpoints.map((id) => endpoints.find((e) => e.id === id)?.label ?? id), ...(c.opencodeGo ? ["your OpenCode Go key"] : [])];
  const heldLine = held.length ? `It was given ${listed(held)}. ${REVOKE}` : "It was given no keys.";
  const forget = () =>
    void rpc("computers.forget", { id: c.id })
      .then(() => (onGone(c.id), toast(`${c.name} is forgotten`, held.length ? { description: `It was given ${listed(held)}. ${REVOKE}`, duration: 12_000 } : { description: "Its key stopped working, and its sessions here are gone." })))
      .catch(fail);
  const twice = c.twoCopiesAt && now - c.twoCopiesAt < TWO_COPIES_MS ? c.twoCopiesAt : 0;
  const using = new Set(c.endpoints);
  const use = (id: string, on: boolean) => update({ endpoints: on ? [...c.endpoints.filter((x) => x !== id), id] : c.endpoints.filter((x) => x !== id) });
  return (
    <>
      <Row
        lead={
          <HostTile on={awake} label={`${c.name}, ${awake ? "awake" : "asleep"}`}>
            <I.server size={14} />
          </HostTile>
        }
        title={
          naming !== null ? (
            <span className="lc-st-input lc-mcp-rename">
              <input autoFocus value={naming} maxLength={60} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => (e.key === "Enter" ? rename() : e.key === "Escape" ? ((dropped.current = true), setNaming(null)) : undefined)} onBlur={rename} aria-label={`A name for ${c.name}`} />
            </span>
          ) : (
            c.name
          )
        }
        note={`${stateLine(c.seenAt, now)} · ${factsLine(c.facts)}`}
      >
        {/* Rename and Forget sit in its menu, as an app's do in Liner MCP; Forget opens its question under the row. */}
        <Pop label={`More for ${c.name}`} menu align="end" width={220} triggerClass="lc-ib" triggerAttrs={{ title: "More" }} trigger={<I.more size={16} />}>
          {(close) => (
            <>
              {/* The field takes the keyboard once the menu has given it back to its button. */}
              <MenuRow title="Rename" icon={<I.edit size={16} />} onPick={() => (close(), window.setTimeout(() => setNaming(c.name), 0))} />
              <MenuRow title="Forget" note="Asks first" icon={<I.trash size={16} />} red onPick={() => (close(), setSure(true))} />
            </>
          )}
        </Pop>
      </Row>
      {twice > 0 && !sure && (
        <div className="lc-mcp-fix lc-cmp-note lc-cmp-two" data-tone="warn">
          <span>Its key was used from two places at once at {when(twice, now)}. If that wasn't you, Forget it and revoke its keys.</span>
          <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => setSure(true)}>
            Forget
          </button>
        </div>
      )}
      {sure && (
        <div className="lc-mcp-fix lc-cmp-note" role="alert">
          <span>
            <b>Forget {c.name}?</b> Its key stops working and its sessions here go. {heldLine}
          </span>
          <span className="lc-mcp-acts">
            <button type="button" className="lc-btn" data-kind="danger" data-size="sm" onClick={forget}>
              Forget it and its sessions
            </button>
            <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => setSure(false)}>
              Keep it
            </button>
          </span>
        </div>
      )}
      <RowMore>
        <SubRow
          title={
            <Said
              t={
                <>
                  OpenCode Go <span className="lc-cmp-quiet">· your Go plan</span>
                </>
              }
              n={go === "liner" ? "With the Go key you gave Liner Code" : go === "opencode" ? `With the key OpenCode signed in with on ${os.here}` : go === "none" ? "No Go key here yet" : "Looking for a Go key"}
              n2={c.opencodeGo ? "Your plan's own key; it can't be capped." : undefined}
            />
          }
        >
          {/* With no key to send, the engine refuses to turn it on: the switch says so before it is pressed. One already on stays switchable, to turn off. */}
          <NamedSwitch name={`${c.name} may use OpenCode Go`} checked={c.opencodeGo} disabled={!c.opencodeGo && go !== "liner" && go !== "opencode"} onCheckedChange={(opencodeGo) => update({ opencodeGo })} />
        </SubRow>
        {go === "none" && <GoKey />}
        <SubRow title={<Said t="API endpoints it may use" n="Their keys go to it, and no others." />}>{endpoints.length ? `${endpoints.filter((e) => using.has(e.id)).length} of ${endpoints.length}` : null}</SubRow>
        {endpoints.length ? (
          <div className="lc-cmp-eps">
            {endpoints.map((e) => {
              // Responses runs through Codex, which that computer can't run yet: one already on stays switchable, to turn off.
              const later = e.protocol === "responses";
              const keyless = !keys.includes(endpointKey(e.id));
              return (
                <SubRow key={e.id} title={<Said t={e.label} n={`${PROTOCOL[e.protocol]}${later ? " · not on that computer yet" : keyless ? ` · no key on ${os.here}` : ""}`} />}>
                  <NamedSwitch name={`${c.name} may use ${e.label}`} checked={using.has(e.id)} disabled={later && !using.has(e.id)} onCheckedChange={(on) => use(e.id, on)} />
                </SubRow>
              );
            })}
          </div>
        ) : (
          <SubRow title={<Said t="No API endpoints yet" n="A computer works only through API endpoints you added, with their keys." />}>
            <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => openPlace("tools")}>
              Open Agent tools
            </button>
          </SubRow>
        )}
        <SubRow title={<Said t="Let the bot answer asks" n="Off: every ask its agents make waits for you here." />}>
          <NamedSwitch name={`Let the bot on ${c.name} answer asks`} checked={c.botAnswers} onCheckedChange={(botAnswers) => update({ botAnswers })} />
        </SubRow>
        <SubRow title={<Said t="Keep keys on that computer" n={`On: kept in a file only its user can read, not encrypted, so it works while ${os.here} is off. Off: held in its memory only, and fetched again from ${os.here} when it starts.`} />}>
          <NamedSwitch name={`Keep keys on ${c.name}`} checked={c.keepKeys} onCheckedChange={(keepKeys) => update({ keepKeys })} />
        </SubRow>
        <SubRow title={<Said t="Its sessions start at" n={`A higher level lets it work on while ${os.here} is off.`} />}>
          <Choice label={`Where ${c.name}'s sessions start`} value={c.access} options={LEVELS.map((l) => ({ value: l.id, label: l.label, note: l.note }))} onPick={(access) => update({ access })} />
        </SubRow>
      </RowMore>
    </>
  );
}

/**
  No Go key yet: a field to paste one, kept the way an endpoint's key is (the app's keychain, then the engine's memory),
  or, while Liner Code may not read OpenCode's sign-in, the way to agree to that, in the words the app already asks with.
*/
function GoKey() {
  const readGoKey = useEngine((x) => x.settings.readGoKey === true);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const keep = async () => {
    const k = key.trim();
    if (!k) return;
    setBusy(true);
    try {
      await bridge.keychainSet(`key:${GO_KEY}`, k);
      await rpc("keys.set", { provider: GO_KEY, key: k });
      setKey("");
      toast.success("Go key saved", { description: `Kept in ${os.keyStore()}.` });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="lc-cmp-go">
      <span className="lc-cmp-go-row">
        <span className="lc-st-input lc-cmp-go-in">
          <I.lock size={14} />
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void keep()} placeholder="Paste your OpenCode Go key" spellCheck={false} autoComplete="off" aria-label="Your OpenCode Go key" />
        </span>
        <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={!key.trim() || busy} onClick={() => void keep()}>
          Save
        </button>
      </span>
      {readGoKey ? (
        <small className="lc-cmp-quiet">OpenCode on {os.here} isn't signed in to Go, so there is no key to read.</small>
      ) : asking ? (
        <small className="lc-cmp-quiet">
          Liner Code can read the Go key OpenCode saved on {os.here}, and send it only to opencode.ai, to ask what's left, and to a computer you let use Go. It doesn't read that sign-in until you agree.{" "}
          <button type="button" className="lc-btn" data-kind="ink" data-size="sm" onClick={() => void rpc("settings.save", { readGoKey: true }).catch(fail)}>
            Read the Go key
          </button>
        </small>
      ) : (
        <button type="button" className="lc-linkbtn l-focus" onClick={() => setAsking(true)}>
          Or use OpenCode's sign-in on {os.here}
        </button>
      )}
    </div>
  );
}

const minutes = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
  Add a computer: a one-time code and the message the bot needs, with Copy and the code's time left. While Liner MCP's
  listener is off there is nothing to reach, so it says so with the way to it; an address only this Mac can reach is said
  too. When a computer this page hadn't seen pairs, the card gives way to its row.
*/
function AddComputer({ list, onClose, onPaired }: { list: Computer[] | null; onClose: () => void; onPaired: (c: Computer) => void }) {
  const outside = useEngine((x) => x.settings.outside === true);
  const [p, setP] = useState<ComputerPairing | null>(null);
  const [busy, setBusy] = useState(false);
  const before = useRef<Set<string>>(new Set());
  const make = async () => {
    setBusy(true);
    try {
      before.current = new Set((list ?? []).map((c) => c.id));
      setP(await rpc("computers.pair", {}));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  // A code as the card opens, and again once apps are let in (the card waited on that).
  useEffect(() => {
    if (outside && !p && !busy) void make();
  }, [outside]);
  useEffect(() => {
    const c = p && list?.find((x) => !before.current.has(x.id));
    if (c) onPaired(c);
  }, [list, p]);
  const now = useNow(Boolean(p));
  // The card sits at the foot of the list, and grows once the code comes: kept in view.
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => void card.current?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }), [Boolean(p), outside]);
  const left = p ? Math.max(0, p.expiresAt - now) : 0;
  const local = p ? /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/.test(p.to) : false;
  return (
    <div ref={card} className="lc-cmp-add">
      <div className="lc-cmp-add-h">
        <b>Add a computer</b>
        <button type="button" className="lc-ib l-focus" aria-label="Close" onClick={onClose}>
          <I.close size={16} />
        </button>
      </div>
      {!outside ? (
        <div className="lc-mcp-step">
          <p>The other computer reaches {os.here} through Liner MCP, so let apps outside Liner Code in first.</p>
          <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => openPlace("mcp")}>
            Open Liner MCP
          </button>
        </div>
      ) : !p ? (
        <div className="lc-mcp-step">
          <p>{busy ? "Making a code" : "No code yet."}</p>
          {!busy && (
            <button type="button" className="lc-btn" data-kind="primary" data-size="sm" onClick={() => void make()}>
              Make a code
            </button>
          )}
        </div>
      ) : !left ? (
        <div className="lc-mcp-step">
          <p>The code ran out. Make a new one and send the bot the new message.</p>
          <button type="button" className="lc-btn" data-kind="primary" data-size="sm" disabled={busy} onClick={() => void make()}>
            Make a new code
          </button>
        </div>
      ) : (
        <div className="lc-mcp-step">
          <p>Send this to the bot on the other computer. The code works once.</p>
          <pre className="lc-mcp-msg">{p.message}</pre>
          <span className="lc-mcp-acts">
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => copy(p.message, "Message copied")}>
              <I.copy size={13} />
              Copy the message
            </button>
            <span className="lc-mcp-quiet">
              Code <Mono>{p.code}</Mono> · works for {minutes(left)} more
            </span>
          </span>
          {local && (
            <div className="lc-mcp-fix" data-tone="warn">
              <span>No address from the internet yet, so only {os.here} can reach this one. Turn on From the internet in Liner MCP, then make a new code.</span>
              <span className="lc-mcp-acts">
                <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => openPlace("mcp")}>
                  Open Liner MCP
                </button>
                <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" disabled={busy} onClick={() => void make()}>
                  Make a new code
                </button>
              </span>
            </div>
          )}
          <span className="lc-cmp-wait">
            <StepMark state="working" size={14} />
            Waiting for it to pair. Its row shows here once it does.
          </span>
        </div>
      )}
    </div>
  );
}
