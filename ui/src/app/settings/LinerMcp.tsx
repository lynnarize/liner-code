/*
  Settings › Connections › Liner MCP (board Mcp, made plain 2026-12-02): apps outside Liner Code that reach it, and what
  Liner's own agents can reach. Let other apps in (the switch); How they reach it as two boxes, On this Mac (the server
  terminal agents start, with its setup command and their level) and From the internet (off, Tailscale Funnel, a
  Cloudflare quick tunnel or your own address, with its state, its address and its steps behind Details); the apps let in
  (each with its level and a ··· to rename or revoke it); the three levels a sentence each, their tools folded; and Ping an
  app (a webhook when a session needs you). Add an app (boards Pair, PairMuse) makes a key, shown once, and the message
  to send the app. The engine holds every app to its level (engine/src/mcp-apps.ts); this only shows and asks.
*/
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AddonInfo, McpApp, McpAppKind, McpLevel, McpNewKey, McpReach, McpStatus, Settings, TunnelCheck } from "@contracts";
import { MCP_KIND_NAMES, MCP_LEVEL_NAMES, MCP_TOOL_LEVELS } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { APP_LOGO } from "../app-logos";
import { bridge } from "../bridge";
import { onStream, rpc, useEngine } from "../engine";
import { I, StepMark } from "../icons";
import { ago, plural } from "../model";
import * as os from "../os";
import { ConfirmRow, MenuFoot, NamedSwitch, Pop, Row as MenuRow } from "../ui";
import { closeSheet, openSheet } from "../sheet";
import { wordRead, wordWrite } from "../kept";
import { Box, Boxes, Fold, HostTile, Mono, Pill, Row, RowMore, Section, SubRow, Tag } from "./parts";
import "./liner-mcp.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const save = (patch: Partial<Settings>) => rpc("settings.save", patch).catch((e) => (fail(e), null));
const copy = (text: string, said = "Copied") => void navigator.clipboard.writeText(text).then(() => toast(said));

/** An app's logo on a tile: the pictures for the four apps (app-logos.ts), an icon for a terminal agent or another app. */
export function AppLogo({ kind, size = 18 }: { kind: McpAppKind; size?: number }) {
  const src = APP_LOGO[kind];
  if (src) return <img src={src} width={size} height={size} alt="" className="lc-mcp-logo" />;
  return kind === "terminal" ? <I.terminal size={size - 4} /> : <I.cube size={size - 4} />;
}

/** The three levels in words, as each app's level menu and Add an app say them. */
const LEVEL_SAID: Record<McpLevel, string> = {
  read: "Reads sessions, pull requests, issues and findings.",
  ask: "Starts and messages sessions and scans once you allow each here.",
  trusted: "The same without asking, at your default permissions.",
};
/** The same, a sentence each, for What each level allows. */
const LEVEL_LONG: Record<McpLevel, string> = {
  read: "Sees your projects, sessions, pull requests, issues and scans. It changes nothing.",
  ask: "Also starts and messages sessions and starts scans, each once you allow it here. It answers a session's questions, never its permission asks.",
  trusted: "The same, without asking, at your default permissions. Never Full access: what a session asks still comes to you.",
};
const LEVELS = ["read", "ask", "trusted"] as const;
const toolsAt = (level: McpLevel) => Object.entries(MCP_TOOL_LEVELS).flatMap(([t, l]) => (l === level ? [t] : []));

/** The way in from the internet you used last, on this Mac: Add an app's Turn it on goes back to it. */
const REACH_KEY = "lc:mcp-reach";
const REACH: { value: McpReach; label: string; note: string }[] = [
  { value: "off", label: "Off", note: `Only apps on ${os.here}` },
  { value: "tailscale", label: "Tailscale Funnel", note: "Your tailnet's address, kept across launches" },
  { value: "cloudflare", label: "Cloudflare quick tunnel", note: "No account; a new address each launch" },
  { value: "own", label: "Your own address", note: "An https address you forward here" },
];

/** A small menu in a row's end: the choice on its button, the others under it. */
function Choice<T extends string>({ label, value, options, onPick, disabled }: { label: string; value: T; options: { value: T; label: string; note?: string }[]; onPick: (v: T) => void; disabled?: boolean }) {
  const shown = options.find((o) => o.value === value) ?? options[0];
  return (
    <Pop label={label} menu align="end" width={260} disabled={disabled} triggerClass="lc-btn" triggerAttrs={{ "data-kind": "plain", "data-size": "sm", "aria-label": label, title: label }} trigger={<>{shown.label}<I.chevD size={12} /></>}>
      {(close) => (
        <>
          {options.map((o) => (
            <MenuRow key={o.value} title={o.label} note={o.note} keepNote={Boolean(o.note)} on={o.value === value} onPick={() => (close(), onPick(o.value))} />
          ))}
        </>
      )}
    </Pop>
  );
}

/** Liner MCP's state from the engine, asked again whenever an app, a card or the tunnel changes. */
function useStatus() {
  const [s, setS] = useState<McpStatus | null>(null);
  const on = useEngine((x) => x.settings.outside === true);
  const reach = useEngine((x) => x.settings.mcpReach);
  const own = useEngine((x) => x.settings.mcpOwnUrl);
  const hook = useEngine((x) => x.settings.mcpWebhook);
  const keys = useEngine((x) => x.keys);
  useEffect(() => {
    let live = true;
    let t = 0;
    const read = () => void rpc("mcp.status", {}).then((r) => live && setS(r)).catch(() => {});
    read();
    // A burst (an app calling, the tunnel coming up) is read once.
    const off = onStream((e) => void (e.type === "mcp" && (clearTimeout(t), (t = window.setTimeout(read, 250)))));
    return () => ((live = false), clearTimeout(t), off());
  }, [on, reach, own, hook, keys]);
  return [s, setS] as const;
}

/** A card with no title over it, for the page's first switch and its last row: the page's own title says what they are. */
function Card({ children }: { children: ReactNode }) {
  return (
    <section className="lc-st-group">
      <div className="lc-st-card">{children}</div>
    </section>
  );
}

/*
  The page answers first (board Mcp): one switch lets other apps in; two boxes say how they reach it, on this Mac and
  from the internet, each with its one control; the apps, a row each with its level and a ··· for the rest; the three
  levels a sentence each; and a last card for pinging an app, with the other direction (your own agents' connections)
  as its foot. Tool names, stdio and the tunnel's steps are folded away until asked for.
*/
export function LinerMcpPlace() {
  const [s, setS] = useStatus();
  const on = useEngine((x) => x.settings.outside === true);
  const reach = useEngine((x) => x.settings.mcpReach ?? "off");
  const [adding, setAdding] = useState(false);
  const [details, setDetails] = useState(false);
  // An address that's up but doesn't reach this Mac is no way in, so its tile's dot isn't green.
  const up = s?.tunnel.state === "up" && !s.tunnel.checks?.some((c) => c.id === "reaches" && c.state === "bad");
  const tunnel = on && reach !== "off" && s ? s : null;
  // While every step passed, the steps wait behind Details; one that failed, or a tunnel starting, shows them by itself.
  const fine = tunnel ? tunnelFine(tunnel) : true;
  const showSteps = Boolean(tunnel) && (details || !fine);
  const steps = tunnel?.tunnel.checks?.length ?? 0;
  return (
    <>
      <Card>
        <Row
          lead={
            <HostTile>
              <I.plug size={16} />
            </HostTile>
          }
          title="Let other apps in"
          // The line says what the switch does now: who can reach it while it's on, that nothing can while it's off.
          note={on ? `Apps on ${os.here} can reach it${reach === "off" ? "; nothing from the internet can" : ", and from the internet through the address below"}.` : "While it's off, nothing outside Liner Code can reach it."}
        >
          <NamedSwitch name="Let other apps in" checked={on} onCheckedChange={(outside) => void save({ outside })} />
        </Row>
      </Card>

      <Section title="How they reach it" bare>
        <div className="lc-mcp-ways" data-off={!on || undefined}>
          <Boxes>
            <Box
              lead={
                <HostTile>
                  <I.terminal size={16} />
                </HostTile>
              }
              title={`On ${os.here}`}
              note={`Claude Code, Codex or Hermes in a terminal. Nothing leaves the ${os.machine}.`}
              foot={
                <>
                  <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={!on || !s?.command} onClick={() => s?.command && copy(s.command, "Copied. Run it once in a terminal.")}>
                    <I.copy size={13} />
                    Copy setup command
                  </button>
                  {s && <Choice label="What terminal agents may do" disabled={!on} value={s.stdioLevel} options={LEVELS.map((l) => ({ value: l, label: MCP_LEVEL_NAMES[l], note: LEVEL_SAID[l] }))} onPick={(mcpStdioLevel) => void save({ mcpStdioLevel }).then(() => rpc("mcp.status", {}).then(setS))} />}
                </>
              }
            />
            <Box
              lead={
                <HostTile on={on && reach !== "off" ? up : undefined}>
                  <I.globe size={16} />
                </HostTile>
              }
              title="From the internet"
              tag={<Tag tone="new">New</Tag>}
              note={`For apps in the cloud, such as Grok Bot and Muse: they need an https address that reaches ${os.here}. Liner starts the tunnel you pick and stops it when it quits.`}
              foot={
                <>
                  <span className="lc-mcp-said">
                    {tunnel && fine && (
                      <>
                        {steps ? `${plural(steps, "check")} passed · ` : null}
                        <button type="button" className="lc-mcp-inlink l-focus" aria-expanded={showSteps} onClick={() => setDetails(!details)}>
                          {details ? "Hide details" : "Details"}
                        </button>
                      </>
                    )}
                  </span>
                  <Choice label="From the internet" value={reach} options={REACH} onPick={(mcpReach) => (mcpReach !== "off" && wordWrite(localStorage, REACH_KEY, mcpReach), void save({ mcpReach }))} />
                </>
              }
            >
              <ReachPill s={s} on={on} reach={reach} />
              {reach === "own" && <OwnAddress />}
              {tunnel?.publicUrl && (
                <span className="lc-mcp-field">
                  <Mono>{tunnel.publicUrl}</Mono>
                  <button type="button" className="lc-ib l-focus" aria-label="Copy the address" onClick={() => copy(tunnel.publicUrl!)}>
                    <I.copy size={16} />
                  </button>
                </span>
              )}
            </Box>
          </Boxes>
        </div>
        {tunnel && showSteps && <Reach s={tunnel} onRetry={() => void rpc("mcp.retry", {}).then(setS).catch(fail)} onCheck={() => void rpc("mcp.checkAgain", {}).then(setS).catch(fail)} onHalt={() => void rpc("mcp.halt", {}).then(setS).catch(fail)} />}
      </Section>

      <Section
        title="Apps"
        end={
          // While apps are kept out there's no address to give one, so the engine makes no key: said here rather than after.
          <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={!on} title={on ? undefined : "Let other apps in first"} onClick={() => setAdding(true)}>
            <I.plus size={13} />
            Add an app
          </button>
        }
      >
        {s?.apps.length ? s.apps.map((a) => <AppRow key={a.id} a={a} stdioLevel={s.stdioLevel} publicUp={Boolean(s.publicUrl)} />) : <Row title="No apps yet" note={on ? "Add one, or start Liner's server from a terminal agent with the setup command." : "Let other apps in first, then add one."} />}
      </Section>

      <Section title="What each level allows" bare>
        <Boxes>
          {LEVELS.map((l) => (
            <Box key={l} title={MCP_LEVEL_NAMES[l]} note={LEVEL_LONG[l]} />
          ))}
        </Boxes>
        <div className="lc-st-card">
          <Fold title="Technical details" value={plural(Object.keys(MCP_TOOL_LEVELS).length, "tool")}>
            {LEVELS.map((l) => (
              <Row key={l} below title={MCP_LEVEL_NAMES[l]} note={l === "read" ? undefined : l === "ask" ? `Read only's ${toolsAt("read").length}, and these:` : "The same tools as Asks first, without the asking."}>
                {l !== "trusted" && (
                  <span className="lc-mcp-tools">
                    {toolsAt(l).map((t) => (
                      <Mono key={t}>{t}</Mono>
                    ))}
                  </span>
                )}
              </Row>
            ))}
            <Row title={`On ${os.here}`} note={`A terminal agent starts Liner's server on stdio, with the command Copy setup command copies. It runs once per tool and stays on ${os.here}.`} />
            <Row title="From the internet" note="Apps call the address over HTTP with a key of their own (or a sign-in, for Claude and ChatGPT), each held to its level by Liner Code." />
          </Fold>
        </div>
      </Section>

      <Card>
        <TellAnApp />
        <Reaches />
      </Card>

      {adding && <AddApp status={s} onClose={() => (setAdding(false), void rpc("mcp.status", {}).then(setS).catch(() => {}))} />}
    </>
  );
}

/** Your own address, for From the internet's Your own address: kept as you leave the field or press Enter. */
function OwnAddress() {
  const own = useEngine((x) => x.settings.mcpOwnUrl ?? "");
  const [v, setV] = useState(own);
  useEffect(() => setV(own), [own]);
  return (
    <span className="lc-st-input lc-mcp-own">
      <input value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void save({ mcpOwnUrl: v.trim() })} onBlur={() => v.trim() !== own && void save({ mcpOwnUrl: v.trim() })} placeholder="https://liner.example.com" spellCheck={false} autoComplete="off" aria-label="Your own https address" />
    </span>
  );
}

/** How From the internet stands, in a pill: off, starting and on which step, on and through what, or down. */
function ReachPill({ s, on, reach }: { s: McpStatus | null; on: boolean; reach: McpReach }) {
  const t = s?.tunnel;
  const checks = t?.checks ?? [];
  const run = checks.findIndex((c) => c.state === "run");
  const now = useNow(t?.state === "starting");
  // Off, the menu under it already says so: a pill saying it again read as two Offs on one card.
  if (reach === "off") return null;
  if (!on) return <Pill tone="off">{`${REACH_NAMES[reach]}, once other apps are let in`}</Pill>;
  if (!s || !t) return <Pill tone="off">Looking</Pill>;
  if (t.state === "starting") return <Pill tone="warn">{run >= 0 ? `Starting · step ${run + 1} of ${checks.length} · ${secondsSince(checks[run]!.at, now)} s` : "Starting"}</Pill>;
  if (t.state === "up") {
    if (checks.some((c) => c.id === "reaches" && c.state === "bad")) return <Pill tone="warn">{`Up, but not reaching ${os.here}`}</Pill>;
    return <Pill tone="ok">{s.reach === "tailscale" ? "On, through Tailscale" : s.reach === "cloudflare" ? "On, through Cloudflare" : `On, to port ${s.port} on ${os.here}`}</Pill>;
  }
  if (t.state === "down") return <Pill tone="warn">Down</Pill>;
  return <Pill tone="off">Off</Pill>;
}

/** After this long on one step, the list says so and offers Stop: the tools give up at 30 seconds. */
const SLOW_MS = 20_000;
const REACH_NAMES: Record<McpReach, string> = { off: "Off", tailscale: "Tailscale Funnel", cloudflare: "Cloudflare quick tunnel", own: "Your own address" };
const secondsSince = (at: number | undefined, now: number) => Math.max(0, Math.round((now - (at ?? now)) / 1000));
const linkWord = (link: string) => (/(^|\.)tailscale\.com$/.test(safeHost(link)) ? "Open Tailscale" : "Open the page");
const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** Now, ticking each second while `on`, for a step's seconds. */
function useNow(on: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

/** A step as the list shows it; the last one, worked out here, may name the app that needs the new address. */
type Step = TunnelCheck & { app?: McpAppKind };

/** The last step, worked out here from the apps' last calls: whether any app came in since this tunnel started. */
function calledCheck(s: McpStatus, now: number): Step | null {
  const t = s.tunnel;
  const apps = s.apps.filter((a) => a.via === "internet" && !a.blocked);
  if (!t.checks?.length || !apps.length) return null;
  const label = "An app has called in";
  if (t.state !== "up") return { id: "called", label, state: "wait" };
  const since = t.since ?? 0;
  const heard = apps.filter((a) => (a.lastCallAt ?? 0) >= since).sort((a, b) => (b.lastCallAt ?? 0) - (a.lastCallAt ?? 0))[0];
  if (heard) {
    const when = ago(heard.lastCallAt!, now);
    return { id: "called", label, state: "ok", value: `${heard.name}, ${when === "now" ? "just now" : `${when} ago`}` };
  }
  // A quick tunnel's address is new each start: an app heard from before it has the old one.
  const old = s.reach === "cloudflare" ? apps.find((a) => a.lastCallAt && a.lastCallAt < since) : undefined;
  if (old) return { id: "called", label, state: "warn", value: "none since it started", why: `${old.name} still has the address from before. A quick tunnel's address is new each time Liner starts it, so its calls go to an address that's gone. Send it the new one, or pick Tailscale Funnel for an address that stays.`, app: old.kind };
  return { id: "called", label, state: "wait", value: "none yet" };
}

/** The tunnel's state in a few words: the step it's on while starting, and an address that doesn't reach this Mac. */
function TunnelLine({ s }: { s: McpStatus }) {
  const t = s.tunnel;
  const checks = t.checks ?? [];
  const run = checks.findIndex((c) => c.state === "run");
  const now = useNow(t.state === "starting");
  const away = t.state === "up" && checks.some((c) => c.id === "reaches" && c.state === "bad");
  const said = checks.some((c) => c.state === "bad" && c.why);
  const words =
    t.state === "starting"
      ? run >= 0
        ? `Starting · step ${run + 1} of ${checks.length} · ${secondsSince(checks[run]!.at, now)} s`
        : "Starting"
      : t.state === "up"
        ? away
          ? `Up, but not reaching ${os.here}`
          : (t.note ?? (s.reach === "own" ? `To port ${s.port} on ${os.here}` : "Up"))
        : t.state === "down"
          ? said
            ? "Down"
            : (t.note ?? "Down")
          : "Off";
  return (
    <span className="lc-mcp-state" data-state={away ? "down" : t.state}>
      <i />
      {words}
    </span>
  );
}

/** The steps as text, for Copy details: what a bug report or a friend needs, and nothing else. */
function detailsOf(s: McpStatus, checks: TunnelCheck[]) {
  const mark = { ok: "✓", bad: "✗", warn: "!", run: "…", wait: "·" } as const;
  const lines = [`Liner MCP · ${REACH_NAMES[s.reach]}`, `Tunnel: ${s.tunnel.state}${s.tunnel.note ? `: ${s.tunnel.note}` : ""}`, `Address: ${s.publicUrl ?? "none yet"}`];
  for (const c of checks) {
    lines.push(`${mark[c.state]} ${c.label}${c.value ? ` (${c.value})` : ""}`);
    if (c.why) lines.push(`    ${c.why}`);
    if (c.fix) lines.push(`    Fix: ${c.fix}`);
  }
  if (s.tunnel.checkedAt) lines.push(`Checked at ${new Date(s.tunnel.checkedAt).toISOString()}`);
  return lines.join("\n");
}

/** Whether every step passed (a last "an app has called in" still waiting is fine): then the steps wait behind Details. */
function tunnelFine(s: McpStatus) {
  const called = calledCheck(s, Date.now());
  const checks: Step[] = called ? [...(s.tunnel.checks ?? []), called] : (s.tunnel.checks ?? []);
  return s.tunnel.state === "up" && checks.every((c) => c.state === "ok" || (c.id === "called" && c.state === "wait"));
}

/**
  The steps the tunnel went through, one line each: passed, failed, at work or waiting on one before it. A step that
  failed opens what went wrong and the way out under it (a page, a command, Try again or Check again); a step at work too
  long offers Stop. While every step passed they wait behind the box's Details (Hide details puts them back); one that
  fails, or a tunnel starting, shows them by itself.
*/
function Checks({ s, onRetry, onCheck, onHalt }: { s: McpStatus; onRetry: () => void; onCheck: () => void; onHalt: () => void }) {
  const t = s.tunnel;
  const engine = t.checks ?? [];
  const running = engine.some((c) => c.state === "run");
  const now = useNow(running || t.state === "up");
  const called = calledCheck(s, now);
  const checks: Step[] = called ? [...engine, called] : engine;
  const firstBad = checks.findIndex((c) => c.state === "bad");
  const run = checks.findIndex((c) => c.state === "run");
  return (
    <div className="lc-mcp-checks">
      <div className="lc-mcp-checks-h">
        <span>Checks</span>
        <span className="lc-mcp-checks-end">
          {run >= 0 ? `step ${run + 1} of ${engine.length}` : t.checkedAt ? `Checked at ${clock(t.checkedAt)}${t.state === "up" ? " · again every 5 min" : ""}` : null}
          <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => copy(detailsOf(s, checks), "Details copied")}>
            <I.copy size={13} />
            Copy details
          </button>
        </span>
      </div>
      {checks.map((c, i) => (
        <CheckRow key={c.id} c={c} after={firstBad >= 0 && i === firstBad + 1} now={now} s={s} onRetry={onRetry} onCheck={onCheck} onHalt={onHalt} />
      ))}
      {checks.some((c) => c.id === "reaches") && <p className="lc-mcp-checks-fine">To check, Liner sends one request to its own address through the tunnel, and nothing anywhere else.</p>}
    </div>
  );
}

function CheckRow({ c, after, now, s, onRetry, onCheck, onHalt }: { c: Step; after: boolean; now: number; s: McpStatus; onRetry: () => void; onCheck: () => void; onHalt: () => void }) {
  const secs = c.state === "run" ? secondsSince(c.at, now) : 0;
  const slow = c.state === "run" && secs * 1000 >= SLOW_MS;
  const value = c.state === "run" ? `${secs} s` : c.state === "wait" && after ? "waits on the step above" : c.value;
  const mark = c.state === "warn" ? <I.alert size={14} /> : <StepMark state={c.state === "ok" ? "done" : c.state === "bad" ? "failed" : c.state === "run" ? "working" : "waiting"} tone={c.state === "ok" ? "ok" : undefined} size={14} />;
  const tool = s.reach === "tailscale" ? "Tailscale" : s.reach === "cloudflare" ? "Cloudflare" : "The tunnel";
  return (
    <>
      <div className="lc-mcp-ck" data-state={c.state}>
        <span className="lc-mcp-ck-m">{mark}</span>
        <span className="lc-mcp-ck-t">{c.label}</span>
        {value && <span className="lc-mcp-ck-v">{value}</span>}
      </div>
      {c.state === "bad" && c.why && (
        <div className="lc-mcp-fix">
          <span>{c.why}</span>
          {c.fix && (
            <span className="lc-mcp-addr">
              <Mono>{c.fix}</Mono>
              <button type="button" className="lc-ib l-focus" aria-label="Copy the command" onClick={() => copy(c.fix!, "Command copied")}>
                <I.copy size={16} />
              </button>
            </span>
          )}
          <span className="lc-mcp-acts">
            {c.link && (
              <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => bridge.openExternal(c.link!)}>
                {linkWord(c.link)}
                <I.external size={12} />
              </button>
            )}
            {c.id === "reaches" && s.tunnel.state === "up" ? (
              <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={onCheck}>
                Check again
              </button>
            ) : (
              <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={onRetry}>
                Try again
              </button>
            )}
          </span>
        </div>
      )}
      {slow && (
        <div className="lc-mcp-fix" data-tone="warn">
          <span>
            {tool} hasn't answered in {secs} seconds. It usually takes a few. Liner gives up at 30 seconds and says what {tool} last printed.
          </span>
          <span className="lc-mcp-acts">
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={onHalt}>
              Stop
            </button>
          </span>
        </div>
      )}
      {c.state === "warn" && c.why && (
        <div className="lc-mcp-fix" data-tone="warn">
          <span>{c.why}</span>
          {s.publicUrl && (
            <span className="lc-mcp-acts">
              <button
                type="button"
                className="lc-btn"
                data-kind="plain"
                data-size="sm"
                onClick={() => {
                  const message = `Change the address of the Liner Code MCP server to ${s.publicUrl} and keep its header.`;
                  if (c.app === "grokbot") return copy(message, "Message copied. Paste it in Grok Bot."), bridge.openExternal("https://x.ai/bot");
                  copy(message, "Message copied");
                }}
              >
                {c.app === "grokbot" ? "Copy message and open Grok Bot" : "Copy the message"}
              </button>
            </span>
          )}
        </div>
      )}
    </>
  );
}

/** Under the two boxes, From the internet's details: the tunnel's (or the forwarding's) own words, its steps, and a note on the way picked. */
function Reach({ s, onRetry, onCheck, onHalt }: { s: McpStatus; onRetry: () => void; onCheck: () => void; onHalt: () => void }) {
  const found = s.tunnel.found;
  const missing = (s.reach === "tailscale" && found && !found.tailscale) || (s.reach === "cloudflare" && found && !found.cloudflared);
  const steps = Boolean(s.tunnel.checks?.length);
  return (
    <div className="lc-st-card lc-mcp-reach">
      <Row title={s.reach === "own" ? "Forwarding" : "Tunnel"} note={<TunnelLine s={s} />}>
        {/* The check list carries the way out of a step that failed; without one (an older engine), it sits here. */}
        {!steps && s.tunnel.state === "down" && s.tunnel.link && (
          <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => bridge.openExternal(s.tunnel.link!)}>
            {linkWord(s.tunnel.link)}
          </button>
        )}
        {((!steps && s.tunnel.state === "down") || missing) && (
          <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={onRetry}>
            Try again
          </button>
        )}
      </Row>
      {steps ? <Checks s={s} onRetry={onRetry} onCheck={onCheck} onHalt={onHalt} /> : null}
      {s.reach === "cloudflare" && <p className="lc-mcp-note">The address is new each time Liner starts the tunnel: apps you added need the new one.</p>}
      {s.reach === "tailscale" && <p className="lc-mcp-note">Or a Cloudflare quick tunnel: no account, a new address each launch.</p>}
    </div>
  );
}

/**
  One app let in: its logo and name, one plain line (how it comes in, when it last called, how long its key lasts), its
  level, and a ··· with Rename and Revoke; the machine's side (its last tool, its key's end) is the menu's foot.
*/
function AppRow({ a, stdioLevel, publicUp }: { a: McpApp; stdioLevel: McpLevel; publicUp: boolean }) {
  const [naming, setNaming] = useState<string | null>(null);
  // Escape drops the name; the field's blur as it goes away mustn't save it after all.
  const dropped = useRef(false);
  const rename = () => {
    if (dropped.current) return void ((dropped.current = false), setNaming(null));
    const n = naming?.trim();
    setNaming(null);
    if (n && n !== a.name) void rpc("mcp.rename", { id: a.id, name: n }).catch(fail);
  };
  const level = a.via === "stdio" ? stdioLevel : a.level;
  const days = a.via === "stdio" ? null : Math.max(0, Math.ceil((a.expiresAt - Date.now()) / 86_400_000));
  const recent = Boolean(a.lastCallAt && Date.now() - a.lastCallAt < 10 * 60_000);
  // How it really comes in now: an app with a key reaches the internet address only while one is up, else this Mac's.
  const way = a.via === "stdio" ? `On ${os.here}, in a terminal` : !publicUp ? `Over HTTP on ${os.here}` : a.auth === "oauth" ? "From the internet, signed in" : "From the internet";
  const when = a.lastCallAt ? ago(a.lastCallAt) : "";
  const what = a.auth === "oauth" ? "its sign-in" : "its key";
  const bits = [way, a.lastCallAt ? `last used ${when === "now" ? "just now" : /^\d/.test(when) ? `${when} ago` : when}` : "waiting for its first call", ...(days === null ? [] : [days ? `${what} lasts ${plural(days, "more day")}` : `${what} ran out`])];
  // What only a bug report needs: the tool it last called and the end of its key.
  const tech = [...(a.lastTool ? [`last called ${a.lastTool}`] : []), ...(a.keyEnd && a.auth === "key" ? [`key …${a.keyEnd}`] : [])];
  const revoke = () => void rpc("mcp.revoke", { id: a.id }).then(() => toast(a.via === "stdio" ? `Liner turns ${a.name} away by its name` : `${a.name} can't reach Liner Code any more`, a.via === "stdio" ? { description: "To keep every terminal agent out, switch Let other apps in off." } : undefined)).catch(fail);
  if (a.blocked)
    return (
      <Row
        off
        lead={
          <HostTile label={a.name}>
            <AppLogo kind={a.kind} />
          </HostTile>
        }
        title={
          <>
            {a.name} <Tag tone="warn">Turned away</Tag>
          </>
        }
        note={`On ${os.here}, in a terminal · refused by the name it gives`}
      >
        <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => void rpc("mcp.unblock", { id: a.id }).catch(fail)}>
          Let in again
        </button>
      </Row>
    );
  return (
    <Row
      lead={
        <HostTile on={recent} label={a.name}>
          <AppLogo kind={a.kind} />
        </HostTile>
      }
      title={
        naming !== null ? (
          <span className="lc-st-input lc-mcp-rename">
            <input autoFocus value={naming} maxLength={60} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => (e.key === "Enter" ? rename() : e.key === "Escape" ? ((dropped.current = true), setNaming(null)) : undefined)} onBlur={rename} aria-label={`A name for ${a.name}`} />
          </span>
        ) : (
          <>
            {a.name}
            {/* A terminal agent's level is the setting's, with no menu of its own: said here. The others show it in their menu alone. */}
            {a.via === "stdio" && <Tag>{MCP_LEVEL_NAMES[level]}</Tag>}
          </>
        )
      }
      note={bits.join(" · ")}
    >
      {a.via !== "stdio" && <Choice label={`What ${a.name} may do`} value={a.level} options={LEVELS.map((l) => ({ value: l, label: MCP_LEVEL_NAMES[l], note: LEVEL_SAID[l] }))} onPick={(level) => void rpc("mcp.setLevel", { id: a.id, level }).catch(fail)} />}
      <Pop label={`More for ${a.name}`} menu align="end" width={240} triggerClass="lc-ib" triggerAttrs={{ title: "More" }} trigger={<I.more size={16} />}>
        {(close) => (
          <>
            {/* The field takes the keyboard once the menu has given it back to its button. */}
            {a.via !== "stdio" && <MenuRow title="Rename" icon={<I.edit size={16} />} onPick={() => (close(), window.setTimeout(() => setNaming(a.name), 0))} />}
            <ConfirmRow title={a.via === "stdio" ? "Turn it away" : "Revoke"} sure={a.via === "stdio" ? "Turn it away by name" : "Revoke it"} note={a.via === "stdio" ? "Liner refuses it by the name it gives" : "Its key stops working at once"} icon={<I.trash size={16} />} red onConfirm={() => (close(), revoke())} />
            {tech.length > 0 && <MenuFoot>{tech.join(" · ")}</MenuFoot>}
          </>
        )}
      </Pop>
    </Row>
  );
}

/** Ping an app (Tell an app before): an https address posted to when a session needs you, and an optional secret kept in the keychain. */
function TellAnApp() {
  const url = useEngine((x) => x.settings.mcpWebhook ?? "");
  const hasSecret = useEngine((x) => x.keys.includes("mcp.webhook"));
  const [open, setOpen] = useState(false);
  const [u, setU] = useState(url);
  const [secret, setSecret] = useState("");
  useEffect(() => setU(url), [url]);
  const keep = async () => {
    const r = await save({ mcpWebhook: u.trim() });
    if (!r) return;
    if (secret.trim()) {
      try {
        await bridge.keychainSet("key:mcp.webhook", secret.trim());
        await rpc("keys.set", { provider: "mcp.webhook", key: secret.trim() });
      } catch (e) {
        return fail(e);
      }
    }
    setSecret("");
    setOpen(false);
    toast.success(u.trim() ? "Liner pings it when a session needs you" : "Pinging an app is off");
  };
  const remove = async () => {
    await save({ mcpWebhook: "" });
    await bridge.keychainSet("key:mcp.webhook", null).catch(() => {});
    await rpc("keys.set", { provider: "mcp.webhook", key: null }).catch(() => {});
    setOpen(false);
  };
  return (
    <>
      <Row
        lead={
          <HostTile>
            <I.bell size={16} />
          </HostTile>
        }
        title={
          <>
            Ping an app when a session needs you <Tag tone="new">New</Tag>
          </>
        }
        note={url ? `Posts to ${safeHost(url)}${hasSecret ? " with your secret" : ""}. No code or words from the session go with it, only its title. Works even while apps are kept out.` : "Posts one line to an app's webhook, such as a Grok Bot routine, so it can reach you on your phone. No code or words from the session go with it. Works even while apps are kept out."}
      >
        <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => setOpen((o) => !o)}>
          {url ? "Change" : "Set up"}
        </button>
      </Row>
      {open && (
        <RowMore>
          <SubRow title="Address">
            <span className="lc-st-input lc-mcp-own">
              <input autoFocus value={u} onChange={(e) => setU(e.target.value)} placeholder="https://…" spellCheck={false} autoComplete="off" aria-label="The webhook's https address" />
            </span>
          </SubRow>
          <SubRow title="Secret, if it wants one">
            <span className="lc-st-input lc-mcp-own">
              <I.lock size={14} />
              <input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={hasSecret ? `Kept in ${os.keyStore()}` : "Sent as a bearer token"} spellCheck={false} autoComplete="off" aria-label="The webhook's secret" />
            </span>
          </SubRow>
          <SubRow title="">
            <span className="lc-mcp-acts">
              {url && (
                <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => void remove()}>
                  Turn off
                </button>
              )}
              <button type="button" className="lc-btn" data-kind="primary" data-size="sm" disabled={!u.trim()} onClick={() => void keep()}>
                Save
              </button>
            </span>
          </SubRow>
        </RowMore>
      )}
    </>
  );
}
const safeHost = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
};

/** The other direction, as the last card's foot: the connections (add-ons) Liner hands its own agents, counted here and changed in Add-ons. */
function Reaches() {
  const addons = useEngine((x) => x.addons);
  const list = addons.filter((a: AddonInfo) => a.kind === "connection" && !a.removed);
  const off = list.filter((a) => !a.enabled).length;
  return (
    <div className="lc-mcp-foot">
      <span>{list.length ? `The connections your own agents use (${list.length}${off ? `, ${off} of them off` : ""}) are in Add-ons.` : "The connections your own agents use are in Add-ons. There are none yet."}</span>
      <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "addons" }))}>
        Open Add-ons
      </button>
    </div>
  );
}

const KINDS: McpAppKind[] = ["grokbot", "muse", "claude", "chatgpt", "other"];

/** Add an app (boards Pair, PairMuse): which app, what it may do, and how to send it what it needs. The key shows once. */
function AddApp({ status, onClose: closed }: { status: McpStatus | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  // Every way out (Escape, the scrim, Close, Done) plays the sheet's exit first; then the settings page takes it away.
  const onClose = (then?: () => void) => closeSheet(ref.current, () => (closed(), then?.()));
  const pressedOutside = useRef(false);
  const [kind, setKind] = useState<McpAppKind>("grokbot");
  const [level, setLevel] = useState<McpLevel>("ask");
  const [made, setMade] = useState<McpNewKey | null>(null);
  const [named, setNamed] = useState("");
  const [turning, setTurning] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => openSheet(ref.current), []);
  const oauth = kind === "claude" || kind === "chatgpt";
  // An app that signs in itself: Liner takes a sign-in for the next 15 minutes, and none at any other time (mcp-oauth.ts).
  useEffect(() => {
    if (oauth || kind === "other") void rpc("mcp.expectSignIn", { kind }).catch(() => {});
  }, [kind, oauth]);
  const internet = Boolean(status?.publicUrl);
  const name = MCP_KIND_NAMES[kind];
  // A key for the app picked, made when you ask for it: one made and then left unused is revoked as you change the app or level.
  const make = async () => {
    setBusy(true);
    try {
      if (made) await rpc("mcp.revoke", { id: made.app.id }).catch(() => {});
      setMade(await rpc("mcp.addApp", { kind, level, ...(kind === "other" && named.trim() ? { name: named.trim() } : {}) }));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const change = (k: McpAppKind, l: McpLevel) => {
    if (made) void rpc("mcp.revoke", { id: made.app.id }).catch(() => {});
    setMade(null);
    setKind(k);
    setLevel(l);
  };
  /*
    From the internet, on: the way you used last (kept on this Mac as you pick one), and apps let in with it. With none
    used yet, the choice is yours: the sheet closes onto that row with its menu open.
  */
  const turnOn = async () => {
    const last = wordRead(localStorage, REACH_KEY, ["tailscale", "cloudflare", "own"], "");
    if (!last) {
      // Once the sheet has gone, so the menu opens on the page rather than under a dialog still leaving.
      onClose(() =>
        window.setTimeout(() => {
          const b = document.querySelector<HTMLElement>('[aria-label="From the internet"]');
          b?.scrollIntoView({ block: "center", behavior: "smooth" });
          b?.click();
        }, 80),
      );
      return;
    }
    setTurning(true);
    const r = await save({ outside: true, mcpReach: last as McpReach });
    setTurning(false);
    if (r) toast(`From the internet: ${REACH.find((x) => x.value === last)?.label ?? last}`, { description: "The address shows here once the tunnel is up." });
  };
  const url = made?.url ?? status?.publicUrl ?? "";
  const message = kind === "grokbot" ? `Add the MCP server ${url} with the header Authorization: Bearer ${made?.key ?? "<key>"} and connect it.` : kind === "muse" ? `Create a custom connector for the MCP server ${url}.` : `Add the MCP server ${url} with the header Authorization: Bearer ${made?.key ?? "<key>"}.`;
  return (
    <dialog ref={ref} className="lc-sheet lc-mcp-add" aria-labelledby="lc-mcp-add-t" onCancel={(e) => (e.preventDefault(), onClose())} onPointerDown={(e) => (pressedOutside.current = e.target === ref.current)} onClick={(e) => e.target === ref.current && pressedOutside.current && onClose()}>
      <div className="lc-sheet-frame">
        <div className="lc-sheet-head">
          <span>
            <b id="lc-mcp-add-t">Add an app</b>
          </span>
          <button type="button" className="lc-ib l-focus" aria-label="Close" onClick={() => onClose()}>
            <I.close size={16} />
          </button>
        </div>
        <div className="lc-mcp-add-body">
          <h3>
            <i>1</i>Which app
          </h3>
          <div className="lc-mcp-kinds" role="radiogroup" aria-label="Which app">
            {KINDS.map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} className="lc-mcp-kind l-focus" data-on={kind === k || undefined} onClick={() => change(k, level)}>
                <span className="lc-mcp-kind-logo">
                  <AppLogo kind={k} size={20} />
                </span>
                {MCP_KIND_NAMES[k]}
              </button>
            ))}
          </div>
          {kind === "other" && !made && (
            <span className="lc-st-input lc-mcp-own lc-mcp-named">
              <input value={named} maxLength={60} onChange={(e) => setNamed(e.target.value)} placeholder="Its name, like Home Assistant (Another app when left empty)" aria-label="The app's name" />
            </span>
          )}
          {!oauth && (
            <>
              <h3>
                <i>2</i>What it may do
              </h3>
              <div className="lc-mcp-levels" role="radiogroup" aria-label="What it may do">
                {(["read", "ask", "trusted"] as const).map((l) => (
                  <button key={l} type="button" role="radio" aria-checked={level === l} className="lc-mcp-level l-focus" data-on={level === l || undefined} onClick={() => change(kind, l)}>
                    <i className="lc-mcp-radio" />
                    <span>
                      <b>{MCP_LEVEL_NAMES[l]}</b>
                      <small>{LEVEL_SAID[l]}</small>
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
          <h3>
            <i>{oauth ? 2 : 3}</i>
            {oauth ? `Connect it in ${name}` : `Send it to ${name}`}
          </h3>
          {!internet && kind !== "other" ? (
            <div className="lc-mcp-step">
              <p>{name} works from the cloud, so it reaches Liner through an address from the internet. Turn From the internet on first, in Liner MCP.</p>
              <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={turning} onClick={() => void turnOn()}>
                {turning ? "Turning it on" : "Turn it on"}
              </button>
            </div>
          ) : oauth ? (
            <div className="lc-mcp-step">
              <p>{kind === "claude" ? "In claude.ai: Customize › Connectors › Add custom connector. Give it this address only; Claude signs in by itself." : "In ChatGPT: Settings › Connectors › Create, with this address and OAuth. ChatGPT signs in by itself."} The sign-in finishes on a card here in Liner, where you choose what it may do.</p>
              <pre className="lc-mcp-msg">{status?.publicUrl}</pre>
              <span className="lc-mcp-acts">
                <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => copy(status?.publicUrl ?? "", "Address copied")}>
                  <I.copy size={13} />
                  Copy the address
                </button>
                <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => bridge.openExternal(kind === "claude" ? "https://claude.ai/settings/connectors" : "https://chatgpt.com")}>
                  <I.external size={13} />
                  Open {name}
                </button>
              </span>
            </div>
          ) : !made ? (
            <div className="lc-mcp-step">
              <p>{kind === "other" ? `A key for an app that speaks MCP over HTTP, on ${os.here} or through your address from the internet. An app that signs in by itself can do so for the next 15 minutes; the sign-in finishes on a card here.` : `${name} works from the cloud, so it reaches Liner through your address from the internet.`}</p>
              <button type="button" className="lc-btn" data-kind="primary" data-size="sm" disabled={busy} onClick={() => void make()}>
                {busy ? "Making the key" : "Make its key"}
              </button>
            </div>
          ) : (
            <div className="lc-mcp-step">
              <p>
                {kind === "grokbot"
                  ? "Send any of your Grok Bots this; the connector is shared with all of them."
                  : kind === "muse"
                    ? "Muse has no form for this: you ask it in chat, and it asks for the key in its own secure prompt."
                    : "Give the app this address and the header."}
              </p>
              <pre className="lc-mcp-msg">{message}</pre>
              <span className="lc-mcp-acts">
                <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => copy(message, "Message copied")}>
                  <I.copy size={13} />
                  Copy the message
                </button>
                {kind === "grokbot" && (
                  <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => (copy(message, "Message copied. Paste it in Grok Bot."), bridge.openExternal("https://x.ai/bot"))}>
                    <I.external size={13} />
                    Open Grok Bot
                  </button>
                )}
                {kind === "muse" && (
                  <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => bridge.openExternal("https://muse.ai")}>
                    <I.external size={13} />
                    Open Muse
                  </button>
                )}
              </span>
              {kind === "muse" && (
                <span className="lc-mcp-keyrow">
                  <span>When Muse asks for a key</span>
                  <Mono>{made.key}</Mono>
                  <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => copy(made.key, "Key copied")}>
                    <I.copy size={13} />
                    Copy key
                  </button>
                </span>
              )}
              <small className="lc-mcp-quiet">{kind === "grokbot" ? "By hand: in Grok Bot, Connect apps › Add a custom connector › Remote HTTPS, with the address and that header." : kind === "muse" ? "Muse sends it as a bearer token. Paste it only into Muse's own prompt, never into the chat." : "Keep the key out of chats and files others can read."}</small>
            </div>
          )}
        </div>
        <div className="lc-sheet-foot lc-mcp-add-foot">
          <small>{oauth ? "A sign-in lasts 30 days. Revoke it in Liner MCP." : "The key shows once and lasts 30 days. Revoke it in Liner MCP."}</small>
          <button type="button" className="lc-btn" data-kind="primary" data-size="sm" onClick={() => onClose()}>
            Done
          </button>
        </div>
      </div>
    </dialog>
  );
}
