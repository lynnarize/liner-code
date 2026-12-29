/*
  What a server can work with, as it says itself (servers.facts): Claude Code and Codex there, each signed in, not signed in or not
  installed, an API key of its own, and how many bots its memory holds at work. Shown once a server is added (Add a computer) and on its card
  in Where bots live. Sign in opens the Terminal here on that tool's own sign-in over the person's ssh: it happens on the server, and
  nothing of this computer's goes there. The row then waits for it, and says what the Terminal wants. What the server doesn't say is said to be
  unknown, never guessed. A computer that only sessions run on has the same rows from what it says itself (SignsThere).
*/
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { BotServer, Computer, ComputerTool, ServerFacts, ServerTool } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge, isNative } from "../bridge";
import { herePlace, rpcAt, rpcMac, useEngine } from "../engine";
import { ColourMark } from "../colour-logos";
import { I } from "../icons";
import { andList } from "../list-words";
import { oneAsk } from "../one-ask.ts";
import * as os from "../os";
import { Select } from "../Select";
import { useBox } from "../settings/InstaboxParts";
import { computerOfServer, mayUse, mayUseNames } from "../settings/environments.ts";
import { copyText, saidCopied } from "../ui";
import { isHome, toolsNeeded } from "./always-words";
import { roomWords, serverLine, signInCommand, signInHow, toolWords } from "./server-words";

const fail = (e: unknown): undefined => void toast.error(e instanceof Error ? e.message : String(e));
/** How often it is looked at again after a sign-in was opened, and for how long. */
const AGAIN_MS = 5000;
const AGAIN_FOR_MS = 10 * 60_000;

/** The sign-ins opened in the Terminal that haven't landed yet, by computer and tool, each till when it is waited for: kept past the page, which may be left meanwhile. */
const opened = new Map<string, number>();
const waitsFor = (id: string, tool: string) => (opened.get(`${id} ${tool}`) ?? 0) > Date.now();
const waitEnds = (id: string) => Math.max(0, ...[...opened].filter(([k, at]) => k.startsWith(`${id} `) && at > Date.now()).map(([, at]) => at));
/** Says once that a sign-in waited for is in, wherever its row shows. */
function landed(id: string, name: string, tools: readonly { id: string; label: string; signedIn?: boolean }[]) {
  for (const t of tools) if (t.signedIn === true && opened.delete(`${id} ${t.id}`)) toast.success(`${t.label} is signed in on ${name}`);
}

export type ServerSaid = { facts?: ServerFacts; at?: number; stale: boolean };
/** What a server says of itself now, or the last it said and how old (`stale`); `again` asks once more, `watch` for a while. */
export function useServerSaid(id: string, link?: string) {
  const [said, setSaid] = useState<ServerSaid | null>(null);
  const [until, setUntil] = useState(() => waitEnds(id));
  // One question at a time. The ticks of a sign-in that is waited for let go of theirs while one is due; anything else is asked again after it.
  const ask = useMemo(() => oneAsk(() => rpcMac("servers.facts", { id }).then(setSaid)), [id]);
  const again = useCallback(() => ask("after"), [ask]);
  useEffect(again, [again, link]);
  // Back from the Terminal the window has the focus again: the likeliest moment something changed.
  useEffect(() => {
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [again]);
  useEffect(() => {
    if (!until) return;
    const t = window.setInterval(() => (Date.now() > until ? setUntil(0) : ask()), AGAIN_MS);
    return () => clearInterval(t);
  }, [until, ask]);
  return { said, again, watch: (tool: string) => (opened.set(`${id} ${tool}`, Date.now() + AGAIN_FOR_MS), setUntil(Date.now() + AGAIN_FOR_MS)) };
}

/** Opens a tool's own sign-in on a server, or its install, in the person's Terminal. `boxId`: it is at Instabox, by its id there. False when it couldn't be opened. */
export async function openSignIn(target: string, tool: ServerTool["id"], what: "sign-in" | "install", boxId?: string): Promise<boolean> {
  // The person's own ssh doesn't know a computer made at Instabox: the engine wakes it and says how it is reached.
  const via = boxId && (await rpcMac("instabox.terminal", { id: boxId }).catch(fail));
  if (boxId && !via) return false;
  bridge.runInTerminal(serverLine(target, tool, what, os.windows, via ? via.ssh : undefined));
  // Outside the app's own window there is no Terminal to open: the line is copied (bridge.ts).
  if (!isNative()) toast("Copied the line to run in a terminal");
  return true;
}
/** Whether a sign-in opened in the Terminal is still waited for. */
export const signInWaits = (id: string, tool: ServerTool["id"]) => waitsFor(id, tool);

/** One tool's row: its mark in its own colours, its name, how it stands, and what helps at the end; what the Terminal wants of the person goes under it while its sign-in is waited for. */
function ToolRow({ id, label, words: w, children }: { id: ServerTool["id"]; label: string; words: { text: string; tone?: "warn"; how?: string }; children?: ReactNode }) {
  return (
    <li data-two={w.how ? "" : undefined}>
      <ColourMark kind={id} size={16} />
      <span className="lc-pl-tn">{label}</span>
      <span className="lc-pl-tw" data-tone={w.tone} role={w.how ? "status" : undefined}>
        {w.text}
      </span>
      <span className="lc-grow" />
      {children}
      {w.how && <small className="lc-srvt-how">{w.how}</small>}
    </li>
  );
}

/** `onKeys`: opens the computer's page at the keys it may use, where this isn't that page: its row says which those are. */
export function ServerTools({ server, said, again, watch, onKeys }: { server: Pick<BotServer, "id" | "name" | "target">; onKeys?: () => void } & ReturnType<typeof useServerSaid>) {
  const [keyed, setKeyed] = useState(false);
  const box = useBox(server.id);
  const facts = said?.facts;
  // Only a tool that a bot there thinks with, or one that waits to go there, is a thing to mend: any other that is out is simply so.
  const bots = useEngine((s) => s.bots);
  const waits = useEngine((s) => (isHome(s.alwaysOn, server.id) ? s.alwaysOn?.bots : undefined));
  const needed = useMemo(() => new Set<string>([...toolsNeeded(bots.filter((b) => !b.retired && (b.lives ? b.lives.on === server.id : herePlace === server.id))), ...(waits ?? []).flatMap((b) => (b.is === "waits" && b.tool ? [b.tool.id] : []))]), [bots, waits, server.id]);
  useEffect(() => landed(server.id, server.name, facts?.tools ?? []), [facts]);
  if (!facts) return said ? <p className="lc-pl-none">{server.name} hasn’t said what it has yet.</p> : null;
  const run = async (t: ServerTool, what: "sign-in" | "install") => void ((await openSignIn(server.target, t.id, what, box?.id)) && watch(t.id));
  const has = facts.tools.filter((t) => t.key);
  const drop = (t: ServerTool) => void rpcAt(server.id, "server.setKey", { tool: t.id, key: null }).then(again, fail);
  return (
    <div className="lc-srvt">
      <ul className="lc-pl-tools">
        {facts.tools.map((t) => {
          const { tone, ...rest } = toolWords(t, waitsFor(server.id, t.id));
          const w = { ...rest, ...(tone && needed.has(t.id) ? { tone } : {}) };
          return (
            <ToolRow key={t.id} id={t.id} label={t.label} words={w}>
              {/* One made at Instabox is woken by the press (run); any other server has to answer first. */}
              {w.act && (!said.stale || box) && (
                <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" title={`${w.act === "install" ? "Installs it and signs in" : "Its own sign-in"}, on ${server.name}, in the Terminal`} onClick={() => void run(t, w.act!)}>
                  {w.how ? "Open it again" : w.act === "install" ? "Install" : "Sign in"}
                </button>
              )}
            </ToolRow>
          );
        })}
        {/* The makers' own keys, for Claude Code and Codex there alone: those of the person's API endpoints are the keys the computer may use. */}
        <li data-two="">
          <I.key size={16} />
          <span className="lc-pl-tn">An Anthropic or OpenAI key</span>
          <span className="lc-grow" />
          {has.map((t) => (
            <button key={t.id} type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" disabled={said.stale} onClick={() => drop(t)}>
              {has.length > 1 ? `Remove ${t.label}’s` : "Remove"}
            </button>
          ))}
          {facts.takesKeys && has.length < facts.tools.length && !keyed && (
            <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={said.stale} onClick={() => setKeyed(true)}>
              Add a key
            </button>
          )}
          <small className="lc-srvt-how">{has.length ? `For bots on ${andList(has.map((t) => t.label))}` : facts.takesKeys ? "For bots, instead of a sign-in" : `Update Liner Code on ${server.name} to give it one`}</small>
        </li>
        {onKeys && <KeysRow server={server} onKeys={onKeys} />}
      </ul>
      {keyed && <KeyField server={server} tools={facts.tools.filter((t) => !t.key)} onDone={() => (setKeyed(false), again())} />}
      <p className="lc-pl-none">{roomWords(facts, server.name)}</p>
    </div>
  );
}

/** Which of the person's API endpoints and OpenCode Go a server's bots may use, in one row: they are switched on its own page, with its sessions'. */
function KeysRow({ server, onKeys }: { server: Pick<BotServer, "id" | "name" | "target">; onKeys: () => void }) {
  const servers = useEngine((s) => s.servers);
  const computers = useEngine((s) => s.computers);
  const boxes = useEngine((s) => s.instabox?.boxes);
  const endpoints = useEngine((s) => s.settings.endpoints) ?? [];
  // In a server's own window the computers and the endpoints are that server's, and none of this is known there.
  const away = useEngine((s) => Boolean(s.server));
  if (away) return null;
  const now = mayUse(computerOfServer(server, computers, boxes), servers.find((s) => s.id === server.id));
  return (
    <li>
      <I.layers size={16} />
      <span className="lc-pl-tn">Keys it may use</span>
      <span className="lc-pl-tw">{mayUseNames(now, endpoints)}</span>
      <span className="lc-grow" />
      <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" title={`Your API endpoints and OpenCode Go, on ${server.name}’s page`} onClick={onKeys}>
        Pick keys
      </button>
    </li>
  );
}

/**
  Claude Code and Codex on a computer that only sessions run on, from what it says it has (ComputerFacts.tools): the same rows, with the same
  sign-in over the person's ssh. One paired with a code can't be reached that way, so its row gives the command to run there.
*/
export function SignsThere({ computer, tools }: { computer: Pick<Computer, "id" | "name" | "ssh">; tools: readonly ComputerTool[] }) {
  const signs = tools.filter((t): t is ComputerTool & { id: ServerTool["id"] } => t.kind === "signin");
  const [, tick] = useState(0);
  const until = waitEnds(computer.id);
  // It says by itself when one is in (the `computers` event has its facts); here only the wait has to end.
  useEffect(() => {
    if (!until) return;
    const t = window.setTimeout(() => tick((n) => n + 1), until - Date.now() + 50);
    return () => clearTimeout(t);
  }, [until]);
  useEffect(() => landed(computer.id, computer.name, signs.map((t) => ({ ...t, signedIn: !t.why }))), [tools]);
  const signIn = (id: ServerTool["id"]) => {
    if (!computer.ssh) return void copyText(signInCommand(id)).then((ok) => ok && saidCopied(`Copied: run it on ${computer.name}`));
    bridge.runInTerminal(serverLine(computer.ssh.target, id, "sign-in", os.windows));
    if (!isNative()) toast("Copied the line to run in a terminal");
    opened.set(`${computer.id} ${id}`, Date.now() + AGAIN_FOR_MS);
    tick((n) => n + 1);
  };
  return (
    <div className="lc-srvt">
      <ul className="lc-pl-tools">
        {signs.map((t) => {
          // One that can't tell whether it is signed in says why itself, and is helped by no sign-in.
          const out = t.why === "signed-out" && !t.detail;
          const waits = out && waitsFor(computer.id, t.id);
          const w = waits ? { text: "Waiting for you in the Terminal", how: signInHow(t.id) } : out ? { text: "Not signed in", tone: "warn" as const } : t.why ? { text: t.why === "signed-out" ? "Can’t tell whether it’s signed in" : "It can’t run there now", how: t.detail } : { text: "Signed in" };
          return (
            <ToolRow key={t.id} id={t.id} label={t.label} words={w}>
              {out && (
                <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" title={computer.ssh ? `Its own sign-in, on ${computer.name}, in the Terminal` : `Copies ${signInCommand(t.id)}, to run on ${computer.name}`} onClick={() => signIn(t.id)}>
                  {!computer.ssh ? "Copy the command" : waits ? "Open it again" : "Sign in"}
                </button>
              )}
            </ToolRow>
          );
        })}
      </ul>
    </div>
  );
}

/** A key typed for this server alone: it goes to it through the tunnel, is kept there, and is never shown again. This computer keeps none of it. */
function KeyField({ server, tools, onDone }: { server: Pick<BotServer, "id" | "name">; tools: ServerTool[]; onDone: () => void }) {
  const [tool, setTool] = useState(tools[0]?.id ?? "claude");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const save = () => {
    if (!key.trim() || busy) return;
    setBusy(true);
    void rpcAt(server.id, "server.setKey", { tool, key: key.trim() }).then(() => (setKey(""), toast.success(`Key saved on ${server.name}`), onDone()), (e) => (setBusy(false), fail(e)));
  };
  return (
    <form className="lc-srvt-key" onSubmit={(e) => (e.preventDefault(), save())}>
      {tools.length > 1 && (
        <Select name="Which tool it is for" width={150} align="start" options={tools.map((t) => ({ value: t.id, label: t.label }))} value={tool} onValueChange={(v) => setTool(v as ServerTool["id"])} />
      )}
      <span className="lc-st-input">
        <I.lock size={14} />
        <input autoFocus type="password" value={key} placeholder={tool === "claude" ? "Anthropic key" : "OpenAI key"} aria-label={`An API key for ${server.name}`} spellCheck={false} autoComplete="off" onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), onDone())} />
      </span>
      <button type="submit" className="lc-btn l-focus" data-kind="ink" data-size="sm" disabled={!key.trim() || busy}>
        Save
      </button>
      <small>Kept on {server.name}, in a file only you can read there. Not on {os.here}.</small>
    </form>
  );
}
