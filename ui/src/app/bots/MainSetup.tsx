/*
  Your first bot, before there is one: its face asleep, the agent tools and API endpoints here it could think with (past four, the
  rest behind one row), and Wake it up,
  whose press makes your main bot and starts its one hello turn. Nothing runs before that press. With no tool a bot can use, the
  page says which to add; with one that isn't signed in, it offers Sign in (the tool's own, in the Terminal), and nothing is
  spent. Leaving it changes nothing: the setup waits as you left it.

  <MainSetup sidebar onSidebar onMade /> is the page; firstRunRow (first-run.ts) is what the Bots list shows meanwhile.
*/
import { useEffect, useMemo, useRef, useState } from "react";
import type { BotPick } from "@contracts";
import { splitModel, startOf } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "../bridge";
import { rpc, useEngine } from "../engine";
import { ColourMark } from "../colour-logos";
import { I } from "../icons";
import { toolMarkOn } from "../model";
import * as os from "../os";
import { ShowSidebar } from "../ui";
import { BotFace } from "./Face";
import { firstTool, MAIN_FACE, wakeRows, wakeTools, wakeWords } from "./first-run";
import { useGrow } from "./leaving";
import { PickChip } from "./PickChip";
import { openBotPlaces } from "./places-nav";
import { serverName } from "./server-words";
import "./bots.css";
import "./bot-page.css";

/** What was picked, kept while the window lives, so going Home and back finds the setup as it was left. */
let kept: { tool?: string; picks: Record<string, BotPick> } = { picks: {} };

export function MainSetup({ sidebar, onSidebar, onMade }: { sidebar: boolean; onSidebar: () => void; /** Opens the bot that was made. */ onMade: (id: string) => void }) {
  const providers = useEngine((s) => s.providers);
  const settings = useEngine((s) => s.settings);
  const keys = useEngine((s) => s.keys);
  const server = useEngine((s) => serverName(s));
  const lead = useMemo(() => startOf(settings, providers)?.agent, [settings, providers]);
  const tools = useMemo(() => wakeTools(providers, keys, lead), [providers, keys, lead]);
  const [mine, setMine] = useState(kept);
  const set = (next: typeof kept) => setMine((kept = next));
  const [busy, setBusy] = useState(false);
  const [looking, setLooking] = useState(false);
  const at = server ?? os.here;
  const ready = tools.here.filter((t) => t.state === "ready");
  const tool = ready.find((t) => t.id === mine.tool) ?? firstTool(tools.here, lead);
  const [all, setAll] = useState(false);
  const list = wakeRows(tools.here, tool?.id, all);
  const card = useRef<HTMLDivElement>(null);
  useGrow(() => card.current, String(all));
  const pickOf = (t: { id: string; model?: string }): BotPick | undefined => mine.picks[t.id] ?? (t.model ? { agent: `@${t.model}` } : undefined);
  const words = wakeWords(tools, at);
  const look = () => {
    setLooking(true);
    void rpc("providers.refresh", {})
      .catch(() => {})
      .finally(() => setLooking(false));
  };
  // Back from the Terminal, where a tool was put in or signed in: it looks by itself, while there is nothing to wake with.
  useEffect(() => {
    if (ready.length || !providers.length) return;
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [ready.length > 0, providers.length > 0]);
  const pick = tool && pickOf(tool);
  const wake = () => {
    if (!pick) return;
    setBusy(true);
    void rpc("bots.create", { main: true, face: MAIN_FACE, agent: pick.agent, ...(pick.effort ? { effort: pick.effort } : {}) }).then(
      (b) => {
        kept = { picks: {} };
        // It keeps the big face it had asleep on top of the Bots list: pinned from the start, yours to unpin.
        void rpc("thread.update", { id: b.threadId, pinned: true }).catch(() => {});
        onMade(b.id);
      },
      (e: Error) => (setBusy(false), toast.error(e.message)),
    );
  };
  return (
    <section className="lc-mainsetup" aria-label="Your first bot">
      <header className="lc-top lc-ms-top" data-drag>
        <span className="lc-bc-side" data-drag>
          {!sidebar && <ShowSidebar onShow={onSidebar} />}
        </span>
        <span className="lc-ms-pill">
          <BotFace face={MAIN_FACE} state={busy ? "awake" : "asleep"} size={20} />
          Your bot
        </span>
        <span className="lc-bc-side" data-drag />
      </header>
      {!providers.length ? (
        <div className="lc-ms-in" role="status">
          <BotFace face={MAIN_FACE} state="asleep" size={68} />
          <p className="l-shimmer">Looking for your agent tools</p>
        </div>
      ) : (
        <div className="lc-ms-in">
          {/* Its eyes open under the press, not once its chat has. */}
          <BotFace face={MAIN_FACE} state={busy ? "awake" : "asleep"} size={68} />
          <h1>{words.title}</h1>
          <p>{words.line}</p>
          <div ref={card} className="lc-ms-card" role={ready.length ? "radiogroup" : undefined} aria-label={ready.length ? "What it thinks with" : undefined}>
            {tools.here.length > 0 && <div className="lc-ms-ch">Found on {at}</div>}
            {list.rows.map((t) => {
              const p = pickOf(t);
              return t.state === "ready" ? (
                <div key={t.id} className="lc-ms-row">
                  <label htmlFor={`lc-ms-${t.id}`}>
                    <ColourMark kind={toolMarkOn(`${t.id}:x`)} size={18} />
                    <span className="lc-ms-t">
                      {t.label}
                      {t.note && <small>{t.note}</small>}
                    </span>
                  </label>
                  <PickChip label={`${t.label}'s model`} value={p} empty="Its default model" mark={false} only={(x) => x.id === t.id} onPick={(x) => set({ tool: splitModel(x.agent.replace(/^@/, "")).provider, picks: { ...mine.picks, [t.id]: x } })} />
                  <input id={`lc-ms-${t.id}`} type="radio" name="lc-ms-tool" className="l-focus" checked={tool?.id === t.id} onChange={() => set({ ...mine, tool: t.id })} />
                </div>
              ) : (
                <div key={t.id} className="lc-ms-row">
                  <ColourMark kind={toolMarkOn(`${t.id}:x`)} size={18} />
                  <span className="lc-ms-t">
                    {t.label}
                    <small>
                      Not signed in
                      {server && t.login && (
                        <>
                          . On {server}, run <code className="lc-mono">{t.login}</code>
                        </>
                      )}
                    </small>
                  </span>
                  {!server && (
                    <button type="button" className="lc-btn l-focus" data-kind={ready.length ? "plain" : "ink"} data-size="sm" title={`${t.login}, in the Terminal`} onClick={() => bridge.runInTerminal(t.login)}>
                      Sign in
                    </button>
                  )}
                </div>
              );
            })}
            {list.more > 0 && (
              <button type="button" className="lc-ms-row lc-ms-more l-focus" onClick={() => setAll(true)}>
                <I.chevD size={18} />
                <span className="lc-ms-t">{list.more} more</span>
              </button>
            )}
            {/* With one here, to wake it or to sign in to, the tools that aren't are no news. */}
            {!tools.here.length &&
              tools.missing.map((t, i) => (
                <div key={t.id} className="lc-ms-row">
                  <ColourMark kind={toolMarkOn(`${t.id}:x`)} size={18} />
                  <span className="lc-ms-t">
                    {t.label}
                    <small>{t.why && !server ? t.why : t.id === "codex" ? "With a ChatGPT plan or an API key" : t.id === "opencode" ? "With OpenCode Go, or a key of any service it knows" : t.id === "antigravity" ? "With a Google account" : "With a Claude plan or an API key"}</small>
                  </span>
                  {t.install && !server && (
                    <button type="button" className="lc-btn l-focus" data-kind={i === 0 ? "ink" : "plain"} data-size="sm" title={`${t.install}, in the Terminal`} onClick={() => bridge.runInTerminal(t.install!)}>
                      Install
                    </button>
                  )}
                </div>
              ))}
            {!ready.length && tools.here.length > 0 && !server && (
              <div className="lc-ms-row">
                <I.key size={18} />
                <span className="lc-ms-t">
                  An API key
                  <small>In place of a sign-in, billed by its maker</small>
                </span>
                <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" onClick={() => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "tools" }))}>
                  Add a key
                </button>
              </div>
            )}
          </div>
          {ready.length ? (
            <>
              <div className="lc-ms-lives">
                {server ? <I.server size={14} /> : <I.laptop size={14} />}
                <span>It lives on</span>
                <button type="button" className="l-focus" title="Where bots live" onClick={() => openBotPlaces()}>
                  {server ?? os.Here}
                  <I.chevD size={11} />
                </button>
                <span aria-hidden>·</span>
                <span>You can change both later</span>
              </div>
              <button type="button" className="lc-ms-wake l-focus" disabled={busy || !pick} title="It says hello, which is one short turn of this model" onClick={wake}>
                {busy ? "Waking it up" : "Wake it up"}
              </button>
            </>
          ) : (
            <div className="lc-ms-lives">
              <span>{tools.here.length ? "Signed in just now?" : "Installed one just now?"}</span>
              <button type="button" className="l-focus" disabled={looking} onClick={look}>
                {looking ? "Looking" : "Look again"}
              </button>
            </div>
          )}
        </div>
      )}
      <div className="lc-ms-box" aria-hidden>
        <i>
          <I.plus size={16} />
        </i>
        <span>{ready.length ? "Pick a model to wake your bot" : "Your bot is asleep"}</span>
        <i>
          <I.send size={14} />
        </i>
      </div>
    </section>
  );
}
