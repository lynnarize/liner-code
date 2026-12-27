/*
  Thinks with, on a bot's page: its model, its backup, and how much of its plan is used. The backup is what it goes on with when that
  plan runs low (bot-backup.ts); None, the way it is until you pick one, keeps it waiting for the reset. While it is on its backup
  the card says so and when it comes back, with Switch back now under it.
  The backup's list shows models on another plan first, then those on the same plan, which run out together with its own, and says
  whose maker reads the chat meanwhile. BackupDefault is the same pick for every bot, for Settings.
*/
import { useEffect, useState, type ReactNode } from "react";
import type { BackupChoice, Bot } from "@contracts";
import { planWord } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { modelLabel, toolMarkOn } from "../model";
import { ColourMarks } from "../Models";
import { ColourMark } from "../colour-logos";
import { Pop } from "../ui";
import { PickChip } from "./PickChip";
import { backWords, usageRow } from "./safety-words";
import { botWindows } from "./wake-words";
import "./safety.css";

const fail = (e: unknown) => void toast.error(e instanceof Error ? e.message : String(e));
const bare = (ref: string) => ref.replace(/^@/, "");

export function ThinksWith({ bot, page }: { bot: Bot; /** On the page of its settings, whose rows each have an icon and whose choices stand in one kind of box. */ page?: boolean }) {
  const limits = useEngine((s) => s.limits);
  const fallback = useEngine((s) => s.settings.botBackup);
  const [busy, setBusy] = useState(false);
  const on = bot.onBackup;
  // Its own model's plan, also while it is on its backup: that is the one it waits for.
  const usage = usageRow(botWindows(limits, bot.agent));
  const pick = bot.backup ?? fallback;
  const icon = (i: ReactNode) => page && <span className="lc-bs-ic">{i}</span>;
  const back = () => {
    setBusy(true);
    void rpc("bots.backup", { id: bot.id, back: true }).catch(fail).finally(() => setBusy(false));
  };
  return (
    <ColourMarks.Provider value>
      {/* The profile draws "Thinks with" over it (BotPage.tsx Part). */}
      <div className="lc-sf-sec">
        <div className="lc-sf-box">
          <div className="lc-sf-row">
            {icon(<I.chip size={16} />)}
            <span className="lc-sf-rw">
              <span className="lc-sf-rk">Model</span>
              {on && <span className="lc-sf-rn">{backWords(on, Date.now(), bot.agent)}</span>}
            </span>
            <PickChip label="Its model" boxed={page} value={{ agent: bot.agent, ...(bot.effort ? { effort: bot.effort } : {}) }} onPick={(p) => void rpc("bots.update", { id: bot.id, agent: p.agent, effort: p.effort ?? "" }).then(() => toast("Model changed", { description: "It keeps its job and memory.", duration: 3000 }), fail)} />
          </div>
          <div className="lc-sf-row">
            {icon(<I.refresh size={16} />)}
            <span className="lc-sf-rw">
              <span className="lc-sf-rk">Backup</span>
              {on ? (
                <span className="lc-sf-rn" data-use>
                  In use now
                </span>
              ) : (
                bot.backup === undefined && fallback && <span className="lc-sf-rn">Every bot's, from Settings</span>
              )}
            </span>
            <BackupPick id={bot.id} name={bot.name} value={pick} onPick={(to) => void rpc("bots.backup", { id: bot.id, to }).catch(fail)} />
          </div>
          {usage && (
            <>
              <div className="lc-sf-row">
                {icon(<I.speed size={16} />)}
                <span className="lc-sf-rw">
                  <span className="lc-sf-rk">Usage</span>
                  <span className="lc-sf-rn">{usage.line}</span>
                </span>
                <span className="lc-sf-pct">{usage.percent}% used</span>
              </div>
              <span className="lc-sf-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={usage.percent} aria-label="Its plan's use">
                <i style={{ width: `${usage.percent}%` }} />
              </span>
            </>
          )}
        </div>
        {on && (
          <div className="lc-sf-end">
            <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} title={planWord(bot.agent) ? "It stays on its own model until the plan resets, and waits there if the plan runs out" : "It stays on its own model, and waits there if it is still at its limit"} onClick={back}>
              Switch back now
            </button>
          </div>
        )}
      </div>
    </ColourMarks.Provider>
  );
}

/** The backup every bot has unless it has its own (Settings.botBackup), as one row's picker. */
export function BackupDefault() {
  const value = useEngine((s) => s.settings.botBackup);
  return (
    <ColourMarks.Provider value>
      <BackupPick name="A bot" value={value} onPick={(to) => void rpc("settings.save", { botBackup: to }).catch(fail)} />
    </ColourMarks.Provider>
  );
}

/** The backup's chip and its list. `id`: the bot it is for; without one, every bot's. */
function BackupPick({ id, name, value, onPick }: { id?: string; name: string; value: string | undefined; onPick: (to: string) => void }) {
  const providers = useEngine((s) => s.providers);
  const none = !value || value === "none";
  const label = none ? "None" : modelLabel(bare(value), providers);
  return (
    <Pop
      label={`Backup: ${label}. Change it`}
      align="end"
      menu
      triggerClass="lc-mpop"
      trigger={
        <>
          {none ? (
            <span className="lc-model">None</span>
          ) : (
            <span className="lc-model">
              <ColourMark kind={toolMarkOn(bare(value))} size={14} />
              {label}
            </span>
          )}
          <I.chevD size={12} />
        </>
      }
    >
      {(close) => <BackupList id={id} name={name} value={none ? "none" : value} onPick={(to) => (close(), onPick(to))} />}
    </Pop>
  );
}

function BackupList({ id, name, value, onPick }: { id?: string; name: string; value: string; onPick: (to: string) => void }) {
  const [rows, setRows] = useState<BackupChoice[] | null>(null);
  // Without a plan of its own (an API endpoint, a model OpenCode runs on a key) nothing here is said of one. Every bot's pick is.
  const plan = useEngine((s) => (id ? planWord(s.bots.find((b) => b.id === id)?.agent ?? "@claude:x") !== undefined : true));
  useEffect(() => {
    let live = true;
    void rpc("bots.backups", id ? { id } : {}).then(
      (r) => live && setRows(r),
      () => live && setRows([]),
    );
    return () => {
      live = false;
    };
  }, [id]);
  const other = rows?.filter((r) => r.other) ?? [];
  const same = rows?.filter((r) => !r.other) ?? [];
  const row = (key: string, icon: ReactNode, title: string, note: string) => (
    <button key={key} type="button" role="menuitemradio" aria-checked={value === key} className="lc-sf-pick l-focus" onClick={() => onPick(key)}>
      <span className="lc-sf-pi">{icon}</span>
      <span className="lc-sf-pt">
        <span>{title}</span>
        <span>{note}</span>
      </span>
      {value === key && <I.check size={14} />}
    </button>
  );
  return (
    <div className="lc-sf-picks">
      <div className="lc-sf-plist">
        {other.length > 0 && <span className="lc-sf-ph">{!id ? "Models" : plan ? "On another plan" : "With a limit of their own"}</span>}
        {other.map((r) => row(r.model, <ColourMark kind={toolMarkOn(bare(r.model))} size={16} />, r.label, r.note))}
        {same.length > 0 && <span className="lc-sf-ph">{plan ? "On the same plan" : "With the same limit"}</span>}
        {same.map((r) => row(r.model, <ColourMark kind={toolMarkOn(bare(r.model))} size={16} />, r.label, r.note))}
        {rows && !other.length && <span className="lc-sf-pn">{plan ? "No model on another plan is ready." : "No model with a limit of its own is ready."} Set up {same.some((r) => r.model.startsWith("@codex:")) ? "Claude Code" : "Codex"} or OpenCode, or add an API endpoint, to have one.</span>}
      </div>
      <span className="lc-sep" role="separator" />
      {row("none", <I.pause size={16} />, "None", plan ? `${name} waits until the plan resets` : `${name} waits until its own model answers again`)}
      <span className="lc-sf-pn">While it's in use, {id ? "this chat goes" : "the bot's chat goes"} to the backup's maker.</span>
    </div>
  );
}
