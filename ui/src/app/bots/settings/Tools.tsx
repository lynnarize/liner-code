/*
  Tools and keys, in a bot's settings: the apps it may use in its chat (apps/AppsGroup.tsx), which of your add-ons its work gets,
  which of Vault's keys and logins it may use and when each asks you, how far it may go by itself, and whether it may suggest new bots.
  An add-on's switch only takes away: one that is off in Add-ons stays off for it. A key's switch is Vault's own rule for it, the same
  one its page there sets. The chat itself has the apps alone: add-ons and keys are for its work, and are used there.
*/
import { useMemo } from "react";
import type { Bot, BotLimit } from "@contracts";
import { BOT_LIMITS, isOwnProject, maySuggest } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../../engine";
import { I } from "../../icons";
import { useVault } from "../../settings/Vault";
import { NamedSwitch } from "../../ui";
import { AppsGroup } from "../apps/AppsGroup";
import { liveBots } from "../words";
import { botsWith, keyRows, type KeyRow } from "./kit-words";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const settings = (place: string) => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: place }));

/** The connections a bot's work may get: on in Add-ons and with tools to give (the engine's own choice, Addons.connections). */
export function useConnections() {
  const addons = useEngine((s) => s.addons);
  const off = useEngine((s) => s.addonsOff);
  return useMemo(() => (off ? [] : addons.filter((a) => a.enabled && !a.removed && (a.kind === "connection" ? !a.dsh || Boolean(a.dsh.tools?.length) : Boolean(a.panel?.dsh?.host && a.panel.dsh.tools?.length)))), [addons, off]);
}

export function Tools({ bot }: { bot: Bot }) {
  const all = useConnections();
  const projects = useEngine((s) => s.projects);
  const tasks = useEngine((s) => s.botTasks);
  const off = bot.connectionsOff ?? [];
  const going = tasks.some((t) => t.botId === bot.id && t.state === "working");
  const flip = (id: string, on: boolean) => void rpc("bots.update", { id: bot.id, connectionsOff: on ? off.filter((x) => x !== id) : [...off, id] }).catch(fail);
  const limit = (l: BotLimit) => l !== bot.limit && void rpc("bots.update", { id: bot.id, limit: l }).then(() => l === "reads" && going && toast("Its work going now only reads from here on", { duration: 4000 }), fail);
  return (
    <>
      {/* One that lives on another computer uses the apps connected there. */}
      {!bot.lives && <AppsGroup bot={bot} />}
      <div className="lc-bs-sl">
        <h3 id="lc-bs-conn">Add-ons</h3>
        <button type="button" className="lc-bs-act l-focus" aria-label="All of them, in Add-ons" onClick={() => settings("addons")}>
          All
          <I.chevR size={12} />
        </button>
      </div>
      {all.length ? (
        <ul className="lc-bs-card" aria-labelledby="lc-bs-conn">
          {all.map((a) => (
            <li key={a.id} className="lc-bs-row">
              <span className="lc-bs-ic">
                <I.cube size={16} />
              </span>
              <span className="lc-bs-tx">
                <span className="lc-bs-nm">{a.name}</span>
                <span className="lc-bs-ln">{a.project ? `Only in ${projects.find((p) => p.id === a.project)?.name ?? "one project"}` : off.includes(a.id) ? "Its work doesn't get this one" : "Its work can use it"}</span>
              </span>
              <NamedSwitch name={`${a.name} for ${bot.name}'s work`} checked={!off.includes(a.id)} onCheckedChange={(on) => flip(a.id, on)} />
            </li>
          ))}
        </ul>
      ) : (
        <section className="lc-bs-card lc-bs-pad">
          <p className="lc-bs-ln">None yet. One you add in Add-ons shows here, and you choose whether {bot.name}'s work gets it.</p>
        </section>
      )}
      <Keys bot={bot} />
      <div className="lc-bs-sl">
        <h3 id="lc-bs-lim">What it may do</h3>
      </div>
      <section className="lc-bs-card lc-bs-pad">
        <Segmented<BotLimit> size="sm" aria-label="What it may do" value={bot.limit} onValueChange={limit} options={(Object.keys(BOT_LIMITS) as BotLimit[]).map((k) => ({ value: k, label: BOT_LIMITS[k].name }))} />
        <p className="lc-bs-ln">{BOT_LIMITS[bot.limit].note}</p>
        <p className="lc-bs-ln">Liner holds this, and a bot can't change its own.</p>
      </section>
      <section className="lc-bs-card">
        <div className="lc-bs-row">
          <span className="lc-bs-ic">
            <I.robot size={16} />
          </span>
          <span className="lc-bs-tx">
            <span className="lc-bs-nm">Suggest new bots</span>
            <span className="lc-bs-ln">None is made until you press Make</span>
          </span>
          <NamedSwitch name={`${bot.name} may suggest new bots`} checked={maySuggest(bot)} onCheckedChange={(suggests) => void rpc("bots.update", { id: bot.id, suggests }).catch(fail)} />
        </div>
      </section>
    </>
  );
}

/** Vault as this bot meets it: the keys and logins for the projects it may work in. */
export function useKeys(bot: Bot) {
  const { view, failed } = useVault();
  const projects = useEngine((s) => s.projects);
  return { view, failed, rows: view ? keyRows(view, bot, projects.filter((p) => isOwnProject(p) && (!bot.folders || bot.folders.includes(p.id)))) : [] };
}

/** Those keys and logins, each with its switch and when it asks you. Its chat gets none of them, only its work. */
function Keys({ bot }: { bot: Bot }) {
  const { view, failed, rows } = useKeys(bot);
  const bots = useEngine((s) => s.bots);
  const flip = (r: KeyRow, on: boolean) => {
    const now = (r.kind === "secret" ? view!.entries : view!.logins).find((x) => x.id === r.id);
    if (!now) return;
    const next = botsWith(now.bots, bot.id, on, liveBots(bots).map((b) => b.id));
    void rpc(r.kind === "secret" ? "vault.update" : "vault.login.update", { id: r.id, bots: next }).then(() => r.every && !on && toast(`${bot.name}'s work doesn't get ${r.name}`, { description: "Your other bots keep it. A bot you make from now on doesn't get it by itself.", duration: 5000 }), fail);
  };
  return (
    <>
      <div className="lc-bs-sl">
        <h3 id="lc-bs-keys">Keys and logins</h3>
        <button type="button" className="lc-bs-act l-focus" aria-label="All keys and logins, in Vault" onClick={() => settings("vault")}>
          Vault
          <I.chevR size={12} />
        </button>
      </div>
      {rows.length ? (
        <ul className="lc-bs-card" aria-labelledby="lc-bs-keys">
          {rows.map((r) => (
            <li key={r.id} className="lc-bs-row">
              <span className="lc-bs-ic">{r.kind === "secret" ? <I.terminal size={16} /> : <I.password size={16} />}</span>
              <span className="lc-bs-tx">
                <span className={r.kind === "secret" ? "lc-bs-nm lc-bs-code" : "lc-bs-nm"}>{r.name}</span>
                <span className="lc-bs-ln">{r.line}</span>
              </span>
              <NamedSwitch name={`${r.name} for ${bot.name}'s work`} checked={r.on} onCheckedChange={(on) => flip(r, on)} />
            </li>
          ))}
        </ul>
      ) : (
        <section className={view || failed ? "lc-bs-card lc-bs-pad" : "lc-bs-card lc-bs-wait"} role="status" aria-label={view || failed ? undefined : "Reading your keys"}>
          {(view || failed) && <p className="lc-bs-ln">{failed ?? (view!.keeper === "off" ? (view!.why ?? "There is no Vault here.") : `None for its projects. A key you put in Vault for a project ${bot.name} works in shows here, and you choose whether its work gets it.`)}</p>}
        </section>
      )}
    </>
  );
}
