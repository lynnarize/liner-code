/*
  Settings › MCP and add-ons, Other apps (Liner MCP): apps outside Liner Code that reach it. Let other apps in (the switch); what agents in a terminal on
  this Mac may do, with their setup command; the way in from the internet (off, Tailscale Funnel, a Cloudflare quick tunnel or your own address), whose
  address, state and steps are a page inside; the apps let in, each with its level and a ··· to rename or revoke it; Add an app, which makes a
  key, shown once, and the message to send the app; Ping an app (a webhook when a session needs you) and What each level allows, a page each.
  The engine holds every app to its level (engine/src/mcp-apps.ts); this only shows and asks.
*/
import { useEffect, useRef, useState } from "react";
import type { McpApp, McpAppKind, McpLevel, McpNewKey, McpReach, McpStatus, Settings, TunnelCheck } from "@contracts";
import { MCP_KIND_NAMES, MCP_LEVEL_NAMES, MCP_TOOL_LEVELS } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { APP_LOGO } from "../app-logos";
import { bridge } from "../bridge";
import { onStream, rpc, useEngine } from "../engine";
import { I, StepMark } from "../icons";
import { agoSaid, plural } from "../model";
import * as os from "../os";
import { ConfirmRow, CopyIcon, copyText, MenuFoot, Pop, Row as MenuRow, saidCopied, UnfoldRows } from "../ui";
import { Dialog, type Done } from "../system";
import { wordRead, wordWrite } from "../kept";
import { Select } from "../Select";
import { ActionRow, CHOICE_W, FactRow, HostTile, Mono, OpenRow, Row, Section, SettingChoice, SettingSwitch, SmallButton } from "./parts";
import { LEVELS_PAGE, PING_PAGE, REACH_PAGE } from "./places";
import { fail } from "./shared";
import { LOCALE, tr } from "../lang.ts";
import "./liner-mcp.css";

const save = (patch: Partial<Settings>) => rpc("settings.save", patch).catch((e) => (fail(e), null));
const copy = (text: string, said?: string) => void copyText(text).then((ok) => ok && saidCopied(said));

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
/** The same in a list's few words. */
const LEVEL_HINT: Record<McpLevel, string> = { read: "Looks, changes nothing", ask: "You allow each step here", trusted: "Never asks you first" };
/** The same, a sentence each, for What each level allows. */
const LEVEL_LONG: Record<McpLevel, string> = {
  read: "Sees your projects, sessions, pull requests, issues and scans. It changes nothing.",
  ask: "Also starts and messages sessions and starts scans, each once you allow it here. It answers a session's questions, never its permission asks.",
  trusted: "The same, without asking, at your default permissions. Never Full access: what a session asks still comes to you.",
};
const LEVELS = ["read", "ask", "trusted"] as const;
const LEVEL_OPTIONS = LEVELS.map((l) => ({ value: l, label: MCP_LEVEL_NAMES[l], hint: LEVEL_HINT[l] }));
const toolsAt = (level: McpLevel) => Object.entries(MCP_TOOL_LEVELS).flatMap(([t, l]) => (l === level ? [t] : []));

/** The way in from the internet you used last, on this Mac: Add an app's Turn it on goes back to it. */
const REACH_KEY = "lc:mcp-reach";
/** The row that picks the way in, for Add an app to open. */
const REACH_ID = "lc-mcp-way";
const REACH: { value: McpReach; label: string; hint: string }[] = [
  { value: "off", label: "Off", hint: `Only apps on ${os.here}` },
  { value: "tailscale", label: "Tailscale Funnel", hint: "An address that stays" },
  { value: "cloudflare", label: "Cloudflare tunnel", hint: "No account, a new one each time" },
  { value: "own", label: "Your own address", hint: "Https, forwarded here by you" },
];

/** A small menu in a row's end, outside Settings' own rows: the choice on its button, the others under it. */
export function Choice<T extends string>({ label, value, options, onPick, disabled }: { label: string; value: T; options: { value: T; label: string; note?: string }[]; onPick: (v: T) => void; disabled?: boolean }) {
  const shown = options.find((o) => o.value === value) ?? options[0];
  return (
    <Pop label={label} menu align="end" disabled={disabled} triggerClass="lc-btn" triggerAttrs={{ "data-kind": "plain", "data-size": "sm", "aria-label": label, title: label }} trigger={<>{shown.label}<I.chevD size={12} /></>}>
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

/** Other apps: whether they are let in, how they come in, each of them, and the way to add one. */
export function OtherAppsGroup({ onOpen }: { onOpen: (id: string) => void }) {
  const [s, setS] = useStatus();
  const on = useEngine((x) => x.settings.outside === true);
  const reach = useEngine((x) => x.settings.mcpReach ?? "off");
  const hook = useEngine((x) => x.settings.mcpWebhook ?? "");
  const [adding, setAdding] = useState(false);
  const stands = useStands(s, on, reach);
  return (
    <Section title="Other apps" anchor="apps">
      <SettingSwitch title="Let other apps in" note={on ? "They read and start sessions." : "Nothing outside can reach Liner Code."} words="liner mcp apps can reach outside agents" keys="outside" read={(x) => x.outside === true} />
      <SettingChoice<McpLevel> title={`On ${os.here}`} note="Agents in a terminal." words="what terminal agents may do claude code codex hermes stdio level" keys="mcpStdioLevel" off={!on} disabled={!on} read={(x) => x.mcpStdioLevel ?? "trusted"} options={LEVEL_OPTIONS} />
      <ActionRow title="Setup command" note="Run it once in a terminal." words="copy setup command stdio" off={!on} action="Copy" disabled={!on || !s?.command} onAct={() => s?.command && copy(s.command, "Copied. Run it once in a terminal.")} />
      {/* Add an app opens this choice by its id (turnOn): by its words, which the window may have in another language, it was never found. */}
      <div id={REACH_ID}>
        <SettingChoice<McpReach> title="From the internet" note="Through a tunnel Liner starts." words="tunnel tailscale funnel cloudflare own address cloud apps grok bot muse" keys="mcpReach" off={!on} read={(x) => x.mcpReach ?? "off"} write={(mcpReach) => (mcpReach !== "off" && wordWrite(localStorage, REACH_KEY, mcpReach), { mcpReach })} options={REACH} />
      </div>
      {/* The way in stands or doesn't: said here as soon as one is picked, whole when something is wrong, with its steps a press away. */}
      {reach !== "off" && <OpenRow title="The way in" note={stands.bad ? <span className="lc-st-whole" data-tone="warn">{stands.words}</span> : stands.words} to={REACH_PAGE} value={stands.up ? "Up" : undefined} onOpen={() => onOpen(REACH_PAGE)} />}
      <UnfoldRows className="lc-st-unrows" view={Boolean(s)}>
        {(s?.apps ?? []).map((a) => (
          <AppRow key={a.id} a={a} publicUp={Boolean(s?.publicUrl)} />
        ))}
      </UnfoldRows>
      {/* While apps are kept out there's no address to give one, so the engine makes no key: said here rather than after. */}
      <ActionRow lead={<I.plus size={18} />} title="Add an app" note={on ? "Grok Bot, Muse, Claude, ChatGPT or another." : "Let other apps in first."} words="connector key pair" action="Add" disabled={!on} onAct={() => setAdding(true)} />
      <ActionRow title="Ping an app" note={hook ? `Posts to ${safeHost(hook)}.` : "When a session needs you."} words="webhook notify phone tell an app" action={hook ? "Change" : "Set up"} onAct={() => onOpen(PING_PAGE)} />
      <OpenRow title="What each level allows" note="Read only, Asks first and Trusted." to={LEVELS_PAGE} onOpen={() => onOpen(LEVELS_PAGE)} />
      {adding && <AddApp status={s} onClose={() => (setAdding(false), void rpc("mcp.status", {}).then(setS).catch(() => {}))} />}
    </Section>
  );
}

/** The way in from the internet, a page inside: your own address, the one apps call, and each step it went through with the way out of one that failed. */
export function ReachPage() {
  const [s, setS] = useStatus();
  const on = useEngine((x) => x.settings.outside === true);
  const reach = useEngine((x) => x.settings.mcpReach ?? "off");
  const stands = useStands(s, on, reach);
  const go = (method: "mcp.retry" | "mcp.checkAgain" | "mcp.halt") => () => void rpc(method, {}).then(setS).catch(fail);
  const up = on && reach !== "off" ? s : null;
  return (
    <>
      <Section>
        <FactRow title={REACH_NAMES[reach]} note={stands.bad ? <span className="lc-st-whole" data-tone="warn">{stands.words}</span> : stands.words} />
        {reach === "own" && <OwnAddress />}
        {up?.publicUrl && (
          <Row title="Address" note={<Mono>{up.publicUrl}</Mono>}>
            <CopyIcon text={up.publicUrl} label="Copy the address" />
          </Row>
        )}
        {reach === "cloudflare" && <FactRow title="New each time" note="Apps you added need the new address." />}
        {reach === "tailscale" && <FactRow title="Yours for good" note="Your tailnet’s own, kept across launches." />}
        {(reach === "cloudflare" || reach === "tailscale") && <FactRow title="Only while Liner Code is open" note="It starts the tunnel, and stops it as it quits." />}
      </Section>
      {up && <Reach s={up} onRetry={go("mcp.retry")} onCheck={go("mcp.checkAgain")} onHalt={go("mcp.halt")} />}
    </>
  );
}

/** What each level allows, a page inside: a sentence each, then the tools of each by name, for who wants them. */
export function LevelsPage() {
  return (
    <>
      <Section>
        {LEVELS.map((l) => (
          <FactRow key={l} title={MCP_LEVEL_NAMES[l]} note={<span className="lc-st-whole">{LEVEL_LONG[l]}</span>} />
        ))}
      </Section>
      <Section title="Technical details" aside={plural(Object.keys(MCP_TOOL_LEVELS).length, "tool")}>
        {LEVELS.map((l) => (
          <Row key={l} below title={MCP_LEVEL_NAMES[l]} note={l === "read" ? undefined : l === "ask" ? `Read only's ${toolsAt("read").length}, and these.` : "The same tools as Asks first, without the asking."}>
            {l !== "trusted" && (
              <span className="lc-mcp-tools">
                {toolsAt(l).map((t) => (
                  <Mono key={t}>{t}</Mono>
                ))}
              </span>
            )}
          </Row>
        ))}
        <FactRow title={`On ${os.here}`} note={<span className="lc-st-whole">A terminal agent starts Liner’s server on stdio, with the setup command. It runs once per tool and nothing leaves {os.here}.</span>} />
        <FactRow title="From the internet" note={<span className="lc-st-whole">Apps call the address over HTTP with a key of their own (or a sign-in, for Claude and ChatGPT), each held to its level by Liner Code.</span>} />
      </Section>
    </>
  );
}

/** Your own address, for From the internet's Your own address: kept as you leave the field or press Enter. */
function OwnAddress() {
  const own = useEngine((x) => x.settings.mcpOwnUrl ?? "");
  const [v, setV] = useState(own);
  useEffect(() => setV(own), [own]);
  return (
    <Row title="Your address" note="An https one you forward here.">
      <input className="lc-input lc-mono lc-mcp-own" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void save({ mcpOwnUrl: v.trim() })} onBlur={() => v.trim() !== own && void save({ mcpOwnUrl: v.trim() })} placeholder="https://liner.example.com" spellCheck={false} autoComplete="off" aria-label="Your own https address" />
    </Row>
  );
}

/** How the way in stands, in a line: waiting for apps to be let in, starting and on which step, up and through what, or down and why. */
function useStands(s: McpStatus | null, on: boolean, reach: McpReach): { words: string; bad?: boolean; up?: boolean } {
  const t = s?.tunnel;
  const checks = t?.checks ?? [];
  const run = checks.findIndex((c) => c.state === "run");
  const now = useNow(t?.state === "starting");
  if (reach === "off") return { words: "Off. Only apps on this computer can call." };
  if (!on) return { words: "Once other apps are let in." };
  if (!s || !t) return { words: "Looking." };
  if (t.state === "starting") return { words: run >= 0 ? `Starting, step ${run + 1} of ${checks.length}, ${secondsSince(checks[run]!.at, now)} s.` : "Starting." };
  if (t.state === "up") {
    if (checks.some((c) => c.id === "reaches" && c.state === "bad")) return { words: `Up, but not reaching ${os.here}.`, bad: true };
    const warns = !tunnelFine(s);
    return { words: warns ? "Up. One step needs a look." : s.reach === "own" ? `To port ${s.port} on ${os.here}.` : s.reach === "tailscale" ? "Through Tailscale." : "Through Cloudflare.", bad: warns, up: true };
  }
  if (t.state === "down") return { words: checks.some((c) => c.state === "bad" && c.why) ? "Down. See which step failed." : t.note ? `Down. ${tr(t.note)}` : "Down.", bad: true };
  return { words: "Off." };
}

/** After this long on one step, the list says so and offers Stop: the tools give up at 30 seconds. */
const SLOW_MS = 20_000;
/** The tunnel's state, a word of the shared types, as Copy details writes it. */
const TUNNEL_WORDS: Record<McpStatus["tunnel"]["state"], string> = { off: "off", starting: "starting", up: "up", down: "down" };
const REACH_NAMES: Record<McpReach, string> = { off: "Off", tailscale: "Tailscale Funnel", cloudflare: "Cloudflare quick tunnel", own: "Your own address" };
const secondsSince = (at: number | undefined, now: number) => Math.max(0, Math.round((now - (at ?? now)) / 1000));
const linkWord = (link: string) => (/(^|\.)tailscale\.com$/.test(safeHost(link)) ? "Open Tailscale" : "Open the page");
const clock = (at: number) => new Date(at).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });

/** Now, ticking each second while `on`, for a step's seconds. */
export function useNow(on: boolean) {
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
    return { id: "called", label, state: "ok", value: `${heard.name}, ${agoSaid(heard.lastCallAt!, now)}` };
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
  const lines = [`Liner MCP · ${REACH_NAMES[s.reach]}`, `Tunnel: ${TUNNEL_WORDS[s.tunnel.state]}${s.tunnel.note ? `: ${s.tunnel.note}` : ""}`, `Address: ${s.publicUrl ?? "none yet"}`];
  for (const c of checks) {
    lines.push(`${mark[c.state]} ${tr(c.label)}${c.value ? ` (${tr(c.value)})` : ""}`);
    if (c.why) lines.push(`    ${tr(c.why)}`);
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
              <CopyIcon text={c.fix} label="Copy the command" />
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

/** The way in's steps: the tunnel's (or the forwarding's) own words, then each step it went through. */
function Reach({ s, onRetry, onCheck, onHalt }: { s: McpStatus; onRetry: () => void; onCheck: () => void; onHalt: () => void }) {
  const found = s.tunnel.found;
  const missing = (s.reach === "tailscale" && found && !found.tailscale) || (s.reach === "cloudflare" && found && !found.cloudflared);
  const steps = Boolean(s.tunnel.checks?.length);
  return (
    <Section title="Steps">
      <Row title={s.reach === "own" ? "Forwarding" : "Tunnel"} note={<TunnelLine s={s} />}>
        {/* The check list carries the way out of a step that failed; without one (an older engine), it sits here. */}
        {!steps && s.tunnel.state === "down" && s.tunnel.link && (
          <SmallButton onClick={() => bridge.openExternal(s.tunnel.link!)}>{linkWord(s.tunnel.link)}</SmallButton>
        )}
        {((!steps && s.tunnel.state === "down") || missing) && (
          <SmallButton onClick={onRetry}>Try again</SmallButton>
        )}
      </Row>
      {steps ? <Checks s={s} onRetry={onRetry} onCheck={onCheck} onHalt={onHalt} /> : null}
    </Section>
  );
}

/**
  One app let in: its logo and name, one plain line (how it comes in, when it last called, how long its key lasts), its
  level, and a ··· with Rename and Revoke; the machine's side (its last tool, its key's end) is the menu's foot.
*/
function AppRow({ a, publicUp }: { a: McpApp; publicUp: boolean }) {
  const [naming, setNaming] = useState<string | null>(null);
  // Escape drops the name; the field's blur as it goes away mustn't save it after all. React runs no blur for a field it
  // takes away, so the flag can outlive that Escape: Rename clears it as it starts, or the next name would be dropped too.
  const dropped = useRef(false);
  const rename = () => {
    if (dropped.current) return void ((dropped.current = false), setNaming(null));
    const n = naming?.trim();
    setNaming(null);
    if (n && n !== a.name) void rpc("mcp.rename", { id: a.id, name: n }).catch(fail);
  };
  const days = a.via === "stdio" ? null : Math.max(0, Math.ceil((a.expiresAt - Date.now()) / 86_400_000));
  // How it really comes in now: an app with a key reaches the internet address only while one is up, else this Mac's.
  const way = a.via === "stdio" ? "In a terminal" : !publicUp ? `Over HTTP on ${os.here}` : a.auth === "oauth" ? "Signed in, from the internet" : "From the internet";
  const what = a.auth === "oauth" ? "Its sign-in" : "Its key";
  // A key at its end is what matters of it: said once it is near, and always in the menu's foot.
  const ends = days === null ? undefined : days ? `${what} lasts ${plural(days, "more day")}` : `${what} ran out`;
  const line = `${way}, ${a.lastCallAt ? `used ${agoSaid(a.lastCallAt)}` : "no call yet"}.${ends && days! <= 7 ? ` ${ends}.` : ""}`;
  // What only a bug report needs: the tool it last called and the end of its key.
  const tech = [...(ends ? [ends] : []), ...(a.lastTool ? [`last called ${a.lastTool}`] : []), ...(a.keyEnd && a.auth === "key" ? [`key …${a.keyEnd}`] : [])];
  const revoke = () => void rpc("mcp.revoke", { id: a.id }).then(() => toast(a.via === "stdio" ? `Liner turns ${a.name} away by its name` : `${a.name} can't reach Liner Code any more`, a.via === "stdio" ? { description: "To keep every terminal agent out, switch Let other apps in off." } : undefined)).catch(fail);
  const logo = (
    <HostTile label={a.name}>
      <AppLogo kind={a.kind} />
    </HostTile>
  );
  if (a.blocked) return <ActionRow off lead={logo} title={a.name} note="Turned away, by the name it gives." action="Let in again" onAct={() => void rpc("mcp.unblock", { id: a.id }).catch(fail)} />;
  return (
    <Row
      lead={logo}
      title={
        naming !== null ? (
          <input className="lc-input lc-mcp-rename" autoFocus value={naming} maxLength={60} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => (e.key === "Enter" ? rename() : e.key === "Escape" ? (e.preventDefault(), (dropped.current = true), setNaming(null)) : undefined)} onBlur={rename} aria-label={`A name for ${a.name}`} />
        ) : (
          a.name
        )
      }
      note={line}
      words="app level rename revoke"
    >
      {/* A terminal agent's level is On this Mac's, with none of its own. */}
      {a.via !== "stdio" && <Select name={`What ${a.name} may do`} width={CHOICE_W} options={LEVEL_OPTIONS} value={a.level} onValueChange={(level) => void rpc("mcp.setLevel", { id: a.id, level: level as McpLevel }).catch(fail)} />}
      <Pop label={`More for ${a.name}`} menu align="end" triggerClass="lc-ib" triggerAttrs={{ title: "More" }} trigger={<I.more size={16} />}>
        {(close) => (
          <>
            {/* The field takes the keyboard once the menu has given it back to its button. */}
            {a.via !== "stdio" && <MenuRow title="Rename" icon={<I.edit size={16} />} onPick={() => (close(), window.setTimeout(() => ((dropped.current = false), setNaming(a.name)), 0))} />}
            <ConfirmRow title={a.via === "stdio" ? "Turn it away" : "Revoke"} sure={a.via === "stdio" ? "Turn it away by name" : "Revoke it"} note={a.via === "stdio" ? "Liner refuses it by the name it gives" : "Its key stops working at once"} icon={<I.trash size={16} />} red onConfirm={() => (close(), revoke())} />
            {tech.length > 0 && <MenuFoot>{tech.join(" · ")}</MenuFoot>}
          </>
        )}
      </Pop>
    </Row>
  );
}

/** Ping an app, a page inside: an https address posted to when a session needs you, and an optional secret kept in the keychain. */
export function PingPage({ onDone }: { onDone: () => void }) {
  const url = useEngine((x) => x.settings.mcpWebhook ?? "");
  const hasSecret = useEngine((x) => x.keys.includes("mcp.webhook"));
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
    onDone();
    toast.success(u.trim() ? "Liner pings it when a session needs you" : "Pinging an app is off");
  };
  const remove = async () => {
    await save({ mcpWebhook: "" });
    await bridge.keychainSet("key:mcp.webhook", null).catch(() => {});
    await rpc("keys.set", { provider: "mcp.webhook", key: null }).catch(() => {});
    onDone();
  };
  return (
    <Section>
      <Row title="Address" note="Of the app’s webhook, such as a Grok Bot routine.">
        <input className="lc-input lc-mono lc-mcp-own" value={u} onChange={(e) => setU(e.target.value)} placeholder="https://…" spellCheck={false} autoComplete="off" aria-label="The webhook's https address" />
      </Row>
      <Row title="Secret" note="If it wants one. Sent as a bearer token.">
        <input className="lc-input lc-mcp-own" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={hasSecret ? `Kept in ${os.keyStore()}` : "None"} spellCheck={false} autoComplete="off" aria-label="The webhook's secret" />
      </Row>
      <FactRow title="What is sent" note={<span className="lc-st-whole">One line, with the session’s title. No code or words from the session go with it. It works even while apps are kept out.</span>} />
      <Row title={url ? "Pinging" : "Off"} note={url ? `Posts to ${safeHost(url)}${hasSecret ? ", with your secret" : ""}.` : "Nothing is sent until you save an address."}>
        {url && <SmallButton onClick={() => void remove()}>Turn off</SmallButton>}
        <SmallButton main disabled={!u.trim()} onClick={() => void keep()}>
          Save
        </SmallButton>
      </Row>
    </Section>
  );
}
const safeHost = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
};

const KINDS: McpAppKind[] = ["grokbot", "muse", "claude", "chatgpt", "other"];

/**
  Add an app (boards Pair, PairMuse), on the one dialog (system.tsx): which app, what it may do, and how to send it what
  it needs. The key shows once. Every way out (Escape, the scrim, the ×, Done) plays the dialog's exit first.
*/
function AddApp({ status, onClose: closed }: { status: McpStatus | null; onClose: () => void }) {
  const [kind, setKind] = useState<McpAppKind>("grokbot");
  const [level, setLevel] = useState<McpLevel>("ask");
  const [made, setMade] = useState<McpNewKey | null>(null);
  const [named, setNamed] = useState("");
  const [turning, setTurning] = useState(false);
  const [busy, setBusy] = useState(false);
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
  const turnOn = async (done: Done) => {
    const last = wordRead(localStorage, REACH_KEY, ["tailscale", "cloudflare", "own"], "");
    if (!last) {
      // Once the dialog has gone, so the menu opens on the page rather than under one still leaving.
      done(() => {
        const b = document.getElementById(REACH_ID)?.querySelector<HTMLElement>(".lc-sel");
        b?.scrollIntoView({ block: "center" });
        b?.click();
      });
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
    <Dialog onClose={closed} width={620} className="lc-mcp-add" title="Add an app" summary={oauth ? "A sign-in lasts 30 days. Revoke it in Liner MCP." : "The key shows once and lasts 30 days. Revoke it in Liner MCP."} cancel="Done">
        {(done) => <div className="lc-mcp-add-body">
          <h3>
            <i>1</i>Which app
          </h3>
          <div className="lc-mcp-kinds" role="radiogroup" aria-label="Which app">
            {KINDS.map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} className="lc-mcp-kind lc-choice l-focus" data-on={kind === k || undefined} onClick={() => change(k, level)}>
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
                  <button key={l} type="button" role="radio" aria-checked={level === l} className="lc-mcp-level lc-choice l-focus" data-on={level === l || undefined} onClick={() => change(kind, l)}>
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
              <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={turning} onClick={() => void turnOn(done)}>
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
              <button type="button" className="lc-btn" data-kind="accent" disabled={busy} onClick={() => void make()}>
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
        </div>}
    </Dialog>
  );
}
