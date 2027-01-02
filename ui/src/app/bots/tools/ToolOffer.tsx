/*
  A tool the bot asks to install because you asked it to (bot_install): what it is, the exact command that runs, and for an MCP server who
  gets it, this bot or all of them. A key is typed here and goes to the keychain, so the bot never sees it. Nothing runs before your press.
  Settled, one quiet line says how; one that didn't work keeps its card, with why, to try again.
*/
import { useEffect, useRef, useState } from "react";
import type { Bot, Item } from "@contracts";
import { addonKey } from "@contracts";
import { bridge, isNative } from "../../bridge";
import { rpc, useEngine } from "../../engine";
import { I, StateMark } from "../../icons";
import { here, keyStore } from "../../os";
import { AppLogo } from "../apps/AppLogo";
import { FoldsAway } from "../leaving";
import { openTools } from "../telegram/open-part";
import { logoOf } from "./tool-words.ts";
import "../settings/settings.css";
import "./tools.css";

export const ToolLogo = ({ name, runs, size }: { name: string; runs: string; size: number }) => <AppLogo app={{ slug: logoOf(name, runs), name }} size={size} />;

export function ToolOffer({ it, threadId, bot }: { it: Extract<Item, { kind: "tooloffer" }>; threadId: string; bot: Bot }) {
  const d = it.draft;
  const keys = useEngine((s) => s.keys);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const card = useRef<HTMLElement>(null);
  const asking = it.state === "asking" || it.state === "failed";
  const [asked] = useState(asking);
  // Put in while you watch, it is shown where it is from now on.
  const was = useRef(it.state);
  useEffect(() => {
    if (was.current === "adding" && it.state === "added" && d.add) openTools(bot.id);
    was.current = it.state;
  }, [it.state]);
  const secrets = (!d.add?.has && d.add?.secrets) || [];
  const kept = (name: string) => keys.includes(addonKey(d.add!.id, name));
  const missing = secrets.some((k) => !k.optional && !values[k.name]?.trim() && !kept(k.name));
  const answer = async (yes: boolean, who?: "one" | "all") => {
    setBusy(true);
    setError(null);
    try {
      // The keys first, so they are there as it starts.
      if (yes)
        for (const k of secrets) {
          const v = values[k.name]?.trim();
          if (!v) continue;
          await bridge.keychainSet(`key:${addonKey(d.add!.id, k.name)}`, v);
          await rpc("keys.set", { provider: addonKey(d.add!.id, k.name), key: v });
        }
      await rpc("bots.answerTool", { threadId, item: it.id, yes, ...(who ? { who } : {}) });
      setValues({});
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const logo = (size: number) => (d.run ? <I.terminal size={size} /> : <ToolLogo name={d.name} runs={d.line} size={size} />);
  const why = error ?? (it.state === "failed" ? it.error : undefined);
  return (
    <>
      {!asking && (
        <p className="lc-sko-done" data-came={asked || undefined} role="status">
          {it.state === "adding" ? <StateMark state="working" size={14} /> : logo(14)}
          <span>
            {d.name}: {it.state === "adding" ? "installing" : it.state === "declined" ? "not installed" : d.run ? `installed on ${here}` : it.who === "all" ? "added for all bots" : `added for ${bot.name}`}
          </span>
        </p>
      )}
      {asking && (
        <section ref={card} className="lc-ccard lc-sko lc-bc-offer" aria-label={`${bot.name} asks: install ${d.name}?`}>
          <div className="lc-bc-ob lc-tl-ob">
            {logo(18)}
            <h3>{d.run ? `Install ${d.name}` : `Add ${d.name}`}</h3>
            {d.does && <p>{d.does}</p>}
          </div>
          <p className="lc-bc-ocmd">
            <code className="lc-mono">{d.line}</code>
          </p>
          {secrets.map((k) => (
            <label key={k.name} className="lc-tl-key">
              <span>{k.optional ? `${k.label} (optional)` : k.label}</span>
              <input
                type="password"
                className="lc-bs-in lc-tl-in l-focus"
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                placeholder={kept(k.name) ? "Kept from before. Paste to replace" : isNative() ? `Paste it here, kept in ${keyStore()}` : "Paste it here"}
                value={values[k.name] ?? ""}
                onChange={(e) => (setValues((v) => ({ ...v, [k.name]: e.target.value })), setError(null))}
              />
            </label>
          ))}
          {why && (
            <p className="lc-bs-err" role="alert">
              {why}
            </p>
          )}
          <div className="lc-sko-a">
            {d.run ? (
              <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="lg" disabled={busy} onClick={() => void answer(true)}>
                Install
              </button>
            ) : (
              <>
                <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="lg" disabled={busy || missing} onClick={() => void answer(true, "one")}>
                  Just {bot.name}
                </button>
                <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="lg" disabled={busy || missing} onClick={() => void answer(true, "all")}>
                  All bots
                </button>
              </>
            )}
            <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="lg" disabled={busy} onClick={() => void answer(false)}>
              Not now
            </button>
          </div>
        </section>
      )}
      {asking && <FoldsAway of={card} />}
    </>
  );
}
