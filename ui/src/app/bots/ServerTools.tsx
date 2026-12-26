/*
  What a server can work with, as it says itself (servers.facts): Claude Code and Codex there, each signed in, not signed in or not
  installed, an API key of its own, and how many bots its memory holds at work. Shown once a server is added (Add a computer) and on its card
  in Where bots live. Sign in opens the Terminal here on that tool's own sign-in over the person's ssh: it happens on the server, and
  nothing of this computer's goes there. What the server doesn't say is said to be unknown, never guessed.
*/
import { useCallback, useEffect, useState } from "react";
import type { BotServer, ServerFacts, ServerTool } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge, isNative } from "../bridge";
import { rpcAt, rpcMac } from "../engine";
import { ColourMark } from "../colour-logos";
import { I } from "../icons";
import { andList } from "../list-words";
import * as os from "../os";
import { Select } from "../Select";
import { useBox } from "../settings/InstaboxParts";
import { roomWords, serverLine, toolWords } from "./server-words";

const fail = (e: unknown): undefined => void toast.error(e instanceof Error ? e.message : String(e));
/** How often it is looked at again after a sign-in was opened, and for how long. */
const AGAIN_MS = 5000;
const AGAIN_FOR_MS = 10 * 60_000;

export type ServerSaid = { facts?: ServerFacts; at?: number; stale: boolean };
/** What a server says of itself now, or the last it said and how old (`stale`); `again` asks once more, `watch` for a while. */
export function useServerSaid(id: string, link?: string) {
  const [said, setSaid] = useState<ServerSaid | null>(null);
  const [until, setUntil] = useState(0);
  const again = useCallback(() => void rpcMac("servers.facts", { id }).then(setSaid, () => {}), [id]);
  useEffect(again, [again, link]);
  // Back from the Terminal the window has the focus again: the likeliest moment something changed.
  useEffect(() => {
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [again]);
  useEffect(() => {
    if (!until) return;
    const t = window.setInterval(() => (Date.now() > until ? setUntil(0) : again()), AGAIN_MS);
    return () => clearInterval(t);
  }, [until, again]);
  return { said, again, watch: () => setUntil(Date.now() + AGAIN_FOR_MS) };
}

export function ServerTools({ server, said, again, watch }: { server: Pick<BotServer, "id" | "name" | "target"> } & ReturnType<typeof useServerSaid>) {
  const [keyed, setKeyed] = useState(false);
  const box = useBox(server.id);
  const facts = said?.facts;
  if (!facts) return said ? <p className="lc-pl-none">{server.name} hasn’t said what it has yet.</p> : null;
  const run = async (t: ServerTool, what: "sign-in" | "install") => {
    // The person's own ssh doesn't know a computer made at Instabox: the engine wakes it and says how it is reached.
    const via = box && (await rpcMac("instabox.terminal", { id: box.id }).catch(fail));
    if (box && !via) return;
    bridge.runInTerminal(serverLine(server.target, t.id, what, os.windows, via?.ssh));
    // Outside the app's own window there is no Terminal to open: the line is copied (bridge.ts).
    if (!isNative()) toast("Copied the line to run in a terminal");
    watch();
  };
  const has = facts.tools.filter((t) => t.key);
  const drop = (t: ServerTool) => void rpcAt(server.id, "server.setKey", { tool: t.id, key: null }).then(again, fail);
  return (
    <div className="lc-srvt">
      <ul className="lc-pl-tools">
        {facts.tools.map((t) => {
          const w = toolWords(t);
          return (
            <li key={t.id}>
              <ColourMark kind={t.id} size={16} />
              <span className="lc-pl-tn">{t.label}</span>
              <span className="lc-pl-tw" data-tone={w.tone}>
                {w.text}
              </span>
              <span className="lc-grow" />
              {/* One made at Instabox is woken by the press (run); any other server has to answer first. */}
              {w.act && (!said.stale || box) && (
                <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" title={`${w.act === "install" ? "Installs it and signs in" : "Its own sign-in"}, on ${server.name}, in the Terminal`} onClick={() => void run(t, w.act!)}>
                  {w.act === "install" ? "Install" : "Sign in"}
                </button>
              )}
            </li>
          );
        })}
        <li>
          <I.key size={16} />
          <span className="lc-pl-tn">An API key</span>
          <span className="lc-pl-tw">{has.length ? `For ${andList(has.map((t) => t.label))}` : facts.takesKeys ? "Instead of a sign-in" : `Update Liner Code on ${server.name} to give it one`}</span>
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
        </li>
      </ul>
      {keyed && <KeyField server={server} tools={facts.tools.filter((t) => !t.key)} onDone={() => (setKeyed(false), again())} />}
      <p className="lc-pl-none">{roomWords(facts, server.name)}</p>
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
