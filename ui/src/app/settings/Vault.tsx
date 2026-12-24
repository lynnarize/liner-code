/*
  Settings › Vault (boards SVault, SVaultItem): the person's secrets by name, who may use each, the logins the Browser can be filled
  with, and beside them the API and service keys kept in their own places, each a row that opens its place. A value goes in and never comes back: the page has only what the
  engine tells it, names and facts (contracts/src/vault.ts), and a typed value leaves its field as it is saved.
  `open` names one secret's or login's page. Without it and `onOpen` the page keeps its own.
*/
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { liveBots } from "../bots/words";
import { BotFace } from "../bots/Face";
import type { VaultAskFirst, VaultEntry, VaultLogin, VaultUse, VaultView } from "@contracts";
import { loginOrigin, madeUpPassword, passwordProblem, siteOf, toVaultName, VAULT_NOTE_MAX, vaultNameProblem } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { keyRefused } from "../bridge";
import { onStream, rpc, useEngine } from "../engine";
import { I } from "../icons";
import { ago } from "../model";
import * as os from "../os";
import { projectTint } from "../project-tint";
import { ConfirmDialog, Dialog, Empty, type Done } from "../system";
import { MOTION } from "../motion";
import { NamedSwitch, Pop, Row as MenuRow } from "../ui";
import { HOW, keeperLine, keyNameSaid, keyUsed, READS, rowsOf, siteNote, TAB_NAMES, usedBy, valueWarning, whoLine, type VaultTab } from "./vault-words";
import { Row, Section } from "./parts";
import { LOCALE, locale } from "../lang.ts";
import "../vault.css";

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
const fail = (e: unknown) => toast.error(said(e));

/** The last view heard, so the page and the crumbs over it have a name to say before the engine answers again. */
let last: VaultView | null = null;
/** A secret's name or a login's site by its id, for the crumbs of its page. */
export const vaultName = (id: string) => {
  const login = last?.logins.find((l) => l.id === id);
  return login ? siteOf(login.origin) : (last?.entries.find((e) => e.id === id)?.name ?? "");
};

/** Vault as the engine tells it, asked again as it changes. */
export function useVault(): { view: VaultView | null; failed?: string } {
  const [view, setView] = useState(last);
  const [failed, setFailed] = useState<string>();
  useEffect(() => {
    let live = true;
    const read = () => void rpc("vault.list", {}).then((v) => live && (setView((last = v)), setFailed(undefined)), (e) => live && setFailed(said(e)));
    read();
    const off = onStream((e) => e.type === "vault" && read());
    return () => ((live = false), off());
  }, []);
  return { view, failed };
}

/** Your own projects, where a session can run: not a bot's home, a design on its own or another computer's. */
const useProjects = () => {
  const projects = useEngine((s) => s.projects);
  return projects.filter((p) => !p.kind);
};

/**
  A value being typed: dots, never offered to a password manager or a spelling checker, and a value of several lines (a private key)
  keeps its lines. Enter saves, as the button beside it does; the field empties the moment it is sent.
*/
export function SecretField({ label, placeholder = "Type or paste the value", value, onChange, onEnter, autoFocus, invalid }: { label: string; placeholder?: string; value: string; onChange: (v: string) => void; onEnter?: () => void; autoFocus?: boolean; invalid?: boolean }) {
  return (
    <span className="lc-vlt-field" data-invalid={invalid || undefined}>
      <I.lock size={14} />
      <textarea
        rows={1}
        value={value}
        aria-label={label}
        aria-invalid={invalid || undefined}
        autoFocus={autoFocus}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        data-1p-ignore
        data-lpignore="true"
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          if (!e.repeat) onEnter?.();
        }}
      />
    </span>
  );
}

/** Offered under a login's empty password: one made up at random, shown until it is saved, since the account has to be given it too. */
export function MadeUp({ value, onMake }: { value: string; onMake: (v: string) => void }) {
  const [made, setMade] = useState("");
  if (made && made === value)
    return (
      <small>
        Set this for the account as well: <code className="lc-vlt-made">{made}</code> It isn't shown again after you save it.
      </small>
    );
  return (
    <small>
      A long made-up one is safest: agents can try the ones people pick.{" "}
      <button
        type="button"
        className="lc-vlt-make l-focus"
        onClick={() => {
          const v = madeUpPassword();
          setMade(v);
          onMake(v);
        }}
      >
        Make one up
      </button>
    </small>
  );
}

export function VaultPlace({ open: openAt, onOpen, heading }: { open?: string | null; onOpen?: (id: string | null) => void; heading?: RefObject<HTMLHeadingElement | null> }) {
  const [own, setOwn] = useState<string | null>(null);
  const open = onOpen ? (openAt ?? null) : own;
  const go = onOpen ?? setOwn;
  const { view, failed } = useVault();
  const away = keyRefused();
  // What is open stays drawn once it is removed, until its dialog has faded and the way back is taken: the list came up under the
  // dialog, under the removed one's own name, and moved again when the page went back.
  const held = useRef<{ entry?: VaultEntry; login?: VaultLogin }>({});
  const entry = open ? view?.entries.find((e) => e.id === open) : undefined;
  const login = open ? view?.logins.find((l) => l.id === open) : undefined;
  if (entry || login || !open) held.current = { entry, login };
  const kept = held.current;
  const gone = Boolean(open && view && !entry && !login && (kept.entry ?? kept.login)?.id === open);
  // Removed in another window there is no dialog to wait for: back to the list all the same.
  useEffect(() => {
    if (!gone) return;
    const t = window.setTimeout(() => go(null), 2 * MOTION.sheetOut);
    return () => window.clearTimeout(t);
  }, [gone]);
  if (away) return <Empty title="Vault is on your own computer" line="A server keeps none of your secrets: go back to your computer to see or change them." />;
  if (failed && !view) return <Empty title="Vault can't be read" line={failed} />;
  if (!view) return null;
  if (kept.entry && kept.entry.id === open) return <SecretPage key={kept.entry.id} e={kept.entry} heading={heading} onBack={() => go(null)} />;
  if (kept.login && kept.login.id === open) return <LoginPage key={kept.login.id} l={kept.login} heading={heading} onBack={() => go(null)} />;
  return <SecretList view={view} onOpen={go} />;
}

const openPlace = (place: string) => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: place }));

function SecretList({ view, onOpen }: { view: VaultView; onOpen: (id: string) => void }) {
  const [tab, setTab] = useState<VaultTab>("all");
  const [query, setQuery] = useState<string | null>(null);
  const [adding, setAdding] = useState<"secret" | "login" | null>(null);
  const [starting, setStarting] = useState(false);
  const projects = useEngine((s) => s.projects);
  const bots = useEngine((s) => s.bots);
  const projectName = (id: string) => projects.find((p) => p.id === id)?.name;
  const botName = (id: string) => bots.find((b) => b.id === id)?.name;
  const rows = rowsOf(view.entries, view.keys, tab, query ?? "", view.logins);
  const count = (t: VaultTab) => rowsOf(view.entries, view.keys, t, "", view.logins).length;
  const tabs = (["all", "env", "api", "service", "login"] as const).filter((t) => t === "all" || count(t) > 0);
  const off = view.keeper === "off" || view.locked;
  return (
    <div className="lc-vlt">
      {off && (
        <div className="lc-vlt-off" role="alert">
          <I.alert size={14} />
          <p>{view.why ?? "Nothing can be saved in Vault now."}</p>
          {view.locked && (
            <button type="button" className="lc-btn l-focus" onClick={() => setStarting(true)}>
              Start over
            </button>
          )}
        </div>
      )}
      <div className="lc-vlt-bar">
        {tabs.length > 2 && (
          <span className="lc-vlt-tabs" role="group" aria-label="Show">
            {tabs.map((t) => (
              <button key={t} type="button" className="l-focus" aria-pressed={tab === t} onClick={() => setTab(t)}>
                {TAB_NAMES[t]} <span className="l-num">{count(t)}</span>
              </button>
            ))}
          </span>
        )}
        <span className="lc-grow" />
        {query !== null ? (
          <input className="lc-input lc-vlt-find" autoFocus value={query} placeholder="Find a secret" aria-label="Find a secret" onChange={(e) => setQuery(e.target.value)} onBlur={() => !query && setQuery(null)} onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), setQuery(null))} />
        ) : (
          view.entries.length + view.keys.length + view.logins.length > 6 && (
            <button type="button" className="lc-ib l-focus" aria-label="Find a secret" title="Find a secret" onClick={() => setQuery("")}>
              <I.search size={16} />
            </button>
          )
        )}
        <Pop
          label="Add to Vault"
          menu
          align="end"
          width={260}
          disabled={off}
          triggerClass="lc-btn"
          triggerAttrs={{ "data-kind": "accent" }}
          trigger={
            <>
              Add
              <I.chevD size={12} />
            </>
          }
        >
          {(close) => (
            <>
              <MenuRow title="A secret" note="A key or token for commands, by its variable's name" icon={<I.terminal size={14} />} onPick={() => (close(), setAdding("secret"))} />
              <MenuRow title="A login" note="A user name and password, filled in the Browser after your yes" icon={<I.password size={14} />} onPick={() => (close(), setAdding("login"))} />
            </>
          )}
        </Pop>
      </div>
      {rows.length ? (
        <ul className="lc-st-card lc-vlt-list" data-flush>
          {rows.map((r) =>
            r.kind === "env" ? (
              <VaultLine key={r.entry.id} icon={<I.terminal size={16} />} name={<code>{r.entry.name}</code>} line={r.entry.unusable ? "Env secret · not used: its name isn't allowed any more" : `Env secret · ${whoLine(r.entry, projectName, botName)}`} end={r.entry.uses[0] ? `${usedBy(r.entry.uses[0], botName)} · ${ago(r.entry.uses[0].at)}` : "Never used"} onOpen={() => onOpen(r.entry.id)} />
            ) : r.kind === "login" ? (
              <VaultLine key={r.login.id} icon={<I.password size={16} />} name={siteOf(r.login.origin)} line={`Login · ${r.login.user} · ${whoLine(r.login, projectName, botName)} · asks every time`} end={r.login.uses[0] ? `${usedBy(r.login.uses[0], botName)} · ${ago(r.login.uses[0].at)}` : "Never used"} onOpen={() => onOpen(r.login.id)} />
            ) : (
              <VaultLine key={r.key.id} icon={r.kind === "api" ? <I.key size={16} /> : <I.plug size={16} />} name={keyNameSaid(r.key.label)} line={`${r.kind === "api" ? "API key" : "Service key"} · ${r.key.what}`} end={keyUsed(r.key, botName, ago)} onOpen={() => openPlace(r.key.place)} />
            ),
          )}
        </ul>
      ) : (
        <p className="lc-vlt-none">{query || tab !== "all" ? "Nothing here by that name." : "Nothing here yet. Add a key your commands need, like a test key for payments, and pick where it may be used."}</p>
      )}
      <p className="lc-vlt-foot">
        <I.lock size={14} />
        <span>
          {keeperLine(view.keeper, os.keyStore(`${os.here}'s keychain`))} {READS} Vault is a choice: a project with its own .env or password manager works as before.
        </span>
      </p>
      {adding === "secret" && <AddSecret onClose={() => setAdding(null)} onAdded={(id) => id && onOpen(id)} />}
      {adding === "login" && <AddLogin onClose={() => setAdding(null)} onAdded={(id) => id && onOpen(id)} />}
      {starting && (
        <ConfirmDialog
          title="Start Vault over?"
          description="Vault begins empty. The file that can't be opened is kept beside it, not deleted, in case its key comes back."
          confirm="Start over"
          keep="Leave it"
          onConfirm={(done) => void rpc("vault.startOver", {}).then(() => done(), fail)}
          onClose={() => setStarting(false)}
        />
      )}
    </div>
  );
}

function VaultLine({ icon, name, line, end, onOpen }: { icon: ReactNode; name: ReactNode; line: string; end?: string; onOpen: () => void }) {
  return (
    <li>
      <button type="button" className="lc-vlt-row l-focus" onClick={onOpen}>
        <span className="lc-vlt-ic">{icon}</span>
        <span className="lc-vlt-t">
          <b>{name}</b>
          <small>{line}</small>
        </span>
        {end && <span className="lc-vlt-used">{end}</span>}
        <I.chevR size={12} />
      </button>
    </li>
  );
}

/** A choice among several, each on or off by itself: a project, a bot. */
function Pick({ on, onChange, icon, children }: { on: boolean; onChange: (on: boolean) => void; icon?: ReactNode; children: ReactNode }) {
  return (
    <button type="button" className="lc-vlt-pick l-focus" aria-pressed={on} onClick={() => onChange(!on)}>
      {icon}
      {children}
      {on && <I.check size={12} />}
    </button>
  );
}
function ProjectPicks({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const projects = useProjects();
  if (!projects.length) return <span className="lc-vlt-hint">No projects yet</span>;
  return (
    <span className="lc-vlt-picks" role="group" aria-label="Projects">
      {projects.map((p) => (
        <Pick key={p.id} on={value.includes(p.id)} onChange={(on) => onChange(on ? [...value, p.id] : value.filter((x) => x !== p.id))} icon={<span className="lc-vlt-tint" style={{ "--lc-tile": projectTint(p.id) } as CSSProperties}><I.folder size={14} /></span>}>
          {p.name}
        </Pick>
      ))}
    </span>
  );
}
function BotPicks({ value, onChange }: { value: string[] | "all"; onChange: (ids: string[] | "all") => void }) {
  const bots = liveBots(useEngine((s) => s.bots));
  const all = value === "all";
  return (
    <span className="lc-vlt-picks" role="group" aria-label="Bots">
      {bots.map((b) => (
        <Pick key={b.id} on={all || value.includes(b.id)} onChange={(on) => onChange(on ? [...(all ? [] : value), b.id] : (all ? bots.map((x) => x.id) : value).filter((x) => x !== b.id))} icon={<BotFace face={b.face} who={b.id} size={16} />}>
          {b.name}
        </Pick>
      ))}
      {bots.length > 1 && (
        <Pick on={all} onChange={(on) => onChange(on ? "all" : [])}>
          Every bot, new ones too
        </Pick>
      )}
    </span>
  );
}

function AddSecret({ onClose, onAdded }: { onClose: () => void; onAdded: (id?: string) => void }) {
  const projects = useProjects();
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [picked, setPicked] = useState<string[]>(projects.length === 1 ? [projects[0].id] : []);
  const [wrong, setWrong] = useState("");
  const [busy, setBusy] = useState(false);
  const problem = name ? vaultNameProblem(name) : undefined;
  const ready = Boolean(name && !problem && value.trim()) && !busy;
  const save = (done: Done) => {
    if (!ready) return;
    setBusy(true);
    const had = new Set(last?.entries.map((e) => e.id));
    void rpc("vault.add", { name, value, note, projects: picked, mine: true })
      .then((r) => (setValue(""), (last = r.view), done(() => onAdded(r.view.entries.find((e) => !had.has(e.id))?.id))), (e) => setWrong(said(e)))
      .finally(() => setBusy(false));
  };
  return (
    <Dialog onClose={onClose} title="Add a secret" description="A value your commands need, by the name of its variable." width={480} primary={{ label: "Save", onClick: save, disabled: !ready }}>
      {(done) => <div className="lc-vlt-form">
        <label>
          <span>Name</span>
          <input className="lc-input lc-mono" autoFocus data-autofocus value={name} placeholder="STRIPE_TEST_KEY" spellCheck={false} autoCapitalize="characters" aria-invalid={Boolean(problem) || undefined} aria-describedby="lc-vlt-name" onChange={(e) => (setName(/^[A-Z0-9_]*$/.test(e.target.value) ? e.target.value : /[_ -]$/.test(e.target.value) ? `${toVaultName(e.target.value.slice(0, -1))}_` : toVaultName(e.target.value)), setWrong(""))} />
          {problem && <small id="lc-vlt-name">{problem}</small>}
        </label>
        <label>
          <span>Value</span>
          <SecretField label="Value" value={value} onChange={(v) => (setValue(v), setWrong(""))} onEnter={() => save(done)} />
          {valueWarning(value) && <small>{valueWarning(value)}</small>}
        </label>
        <label>
          <span>What it is for</span>
          <input className="lc-input" value={note} maxLength={VAULT_NOTE_MAX} placeholder="Optional. Agents that may use it read this" onChange={(e) => setNote(e.target.value)} />
        </label>
        <div>
          <span>Projects where it may be used</span>
          <ProjectPicks value={picked} onChange={setPicked} />
        </div>
        <p className="lc-vlt-hint">Your sessions there ask you the first time. Bots and other rules are on its page.</p>
        {wrong && (
          <p className="lc-vlt-wrong" role="alert">
            {wrong}
          </p>
        )}
      </div>}
    </Dialog>
  );
}

const ASK_NAMES: { value: VaultAskFirst; label: string }[] = [
  { value: "never", label: "Never" },
  { value: "first", label: "First time" },
  { value: "each", label: "Every time" },
];

function SecretPage({ e, heading, onBack }: { e: VaultEntry; heading?: RefObject<HTMLHeadingElement | null>; onBack: () => void }) {
  const projects = useEngine((s) => s.projects);
  const allBots = useEngine((s) => s.bots);
  const servers = useEngine((s) => s.servers.length);
  const bots = liveBots(allBots);
  const [replacing, setReplacing] = useState(false);
  const [value, setValue] = useState("");
  const [removing, setRemoving] = useState(false);
  const replace = useRef<HTMLButtonElement>(null);
  const botName = (id: string) => allBots.find((b) => b.id === id)?.name;
  const set = (patch: { note?: string; projects?: string[]; bots?: string[] | "all"; mine?: boolean; ask?: VaultAskFirst }) => void rpc("vault.update", { id: e.id, ...patch }).catch(fail);
  const save = () => {
    if (!value.trim()) return;
    const typed = value;
    setValue("");
    void rpc("vault.replace", { id: e.id, value: typed }).then(() => (setReplacing(false), toast(`Replaced ${e.name}`), requestAnimationFrame(() => replace.current?.focus())), fail);
  };
  return (
    <div className="lc-vlt">
      <header className="lc-vlt-head">
        <h1 ref={heading} tabIndex={-1}>
          <button type="button" className="lc-ib l-focus" aria-label="Back to Vault" title="Back to Vault" onClick={onBack}>
            <I.chevL size={16} />
          </button>
          <code>{e.name}</code>
        </h1>
        <p>Env secret · {whoLine(e, (id) => projects.find((p) => p.id === id)?.name, botName)}</p>
      </header>
      <div className="lc-st-card">
        <Row title="Value" note={e.bare ? "Saved. Too short to be hidden in chats. You can replace it, not read it." : "Saved, hidden. You can replace it, not read it."} below={replacing}>
          {replacing ? (
            <span className="lc-vlt-re">
              <SecretField label={`New value for ${e.name}`} value={value} onChange={setValue} onEnter={save} autoFocus />
              <button type="button" className="lc-btn l-focus" data-kind="ghost" onClick={() => (setReplacing(false), setValue(""))}>
                Cancel
              </button>
              <button type="button" className="lc-btn l-focus" data-kind="accent" disabled={!value.trim()} onClick={save}>
                Replace
              </button>
            </span>
          ) : (
            <>
              <span className="lc-vlt-dots" aria-hidden>
                ••••••••••••
              </span>
              <button ref={replace} type="button" className="lc-btn l-focus" onClick={() => setReplacing(true)}>
                Replace
              </button>
            </>
          )}
        </Row>
        <Row title="How agents get it" note={<>As <code className="lc-vlt-m">${e.name}</code> {HOW} They are told the name, not the value, but a command they run can read it. Claude Code also passes it to the MCP servers it starts from your own Claude settings or the project's .mcp.json, not to Liner Code's add-ons.</>} />
        {e.unusable && <Row title="Nothing gets it now" note={`${e.unusable} Add it again under the new name, then remove this one. Its value stays hidden meanwhile.`} />}
        <Row title="What it is for" note="Agents that may use it read this beside the name." below>
          <input className="lc-input lc-vlt-note" key={e.note ?? ""} defaultValue={e.note ?? ""} maxLength={VAULT_NOTE_MAX} placeholder="For the payment tests" aria-label={`What ${e.name} is for`} onBlur={(x) => x.target.value.trim() !== (e.note ?? "") && set({ note: x.target.value })} onKeyDown={(x) => x.key === "Enter" && x.currentTarget.blur()} />
        </Row>
      </div>

      <Section title="Who may use it">
        <Row title="Projects" note={e.projects.length ? undefined : "None yet, so nothing gets it."} below>
          <ProjectPicks value={e.projects} onChange={(projects) => set({ projects })} />
        </Row>
        {bots.length > 0 && (
          <Row title="Bots" note="For their work in the projects above." below>
            <BotPicks value={e.bots} onChange={(bots) => set({ bots })} />
          </Row>
        )}
        <Row title="Sessions you start" note="In the projects above.">
          <NamedSwitch name="Sessions you start" checked={e.mine} onCheckedChange={(mine) => set({ mine })} />
        </Row>
        <Row title="Ask first" note="Before an agent gets it.">
          <Segmented size="sm" value={e.ask} onValueChange={(ask) => set({ ask: ask as VaultAskFirst })} options={ASK_NAMES} aria-label="Ask first" />
        </Row>
        {servers > 0 && <Row title="Kept on" note="It stays here: a bot that lives on your server works without it.">{os.Here}</Row>}
      </Section>
      <p className="lc-vlt-note-line">A change reaches a session that is working now when its turn ends.</p>

      {e.uses.length > 0 && <Uses title="Last given to" uses={e.uses} />}

      <div className="lc-st-card">
        <Row title="Remove it" note="Sessions and bots go without it from their next turn. The key itself still works until you revoke it where it came from.">
          <button type="button" className="lc-btn l-focus" data-kind="danger" onClick={() => setRemoving(true)}>
            Remove
          </button>
        </Row>
      </div>
      {removing && <ConfirmDialog title={`Remove ${e.name}?`} description="Its value is deleted from Vault and can't be brought back." confirm="Remove" onConfirm={(done) => void rpc("vault.remove", { id: e.id }).then(() => done(onBack), fail)} onClose={() => setRemoving(false)} />}
    </div>
  );
}

/** A site's login being added: its address, the user name and the password, and where it may be asked for. */
function AddLogin({ onClose, onAdded }: { onClose: () => void; onAdded: (id?: string) => void }) {
  const projects = useProjects();
  const [site, setSite] = useState("");
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [picked, setPicked] = useState<string[]>(projects.length === 1 ? [projects[0].id] : []);
  const [wrong, setWrong] = useState("");
  const [busy, setBusy] = useState(false);
  const at = loginOrigin(site);
  const origin = "origin" in at ? at.origin : undefined;
  const ready = Boolean(site.trim() && user.trim() && password) && !busy;
  const save = (done: Done) => {
    if (!ready) return;
    const problem = ("problem" in at ? at.problem : undefined) ?? passwordProblem(password);
    if (problem) return setWrong(problem);
    setBusy(true);
    const had = new Set(last?.logins.map((l) => l.id));
    void rpc("vault.login.add", { site, user, password, projects: picked, mine: true })
      .then((v) => (setPassword(""), (last = v), done(() => onAdded(v.logins.find((l) => !had.has(l.id))?.id))), (e) => setWrong(said(e)))
      .finally(() => setBusy(false));
  };
  const plain = { autoComplete: "off", autoCapitalize: "off", spellCheck: false, "data-1p-ignore": true, "data-lpignore": "true" } as const;
  return (
    <Dialog onClose={onClose} title="Add a login" description="An agent on its sign-in page asks you, and after your yes Liner Code types it in." width={480} primary={{ label: "Save", onClick: save, disabled: !ready }}>
      {(done) => <div className="lc-vlt-form">
        <label>
          <span>Site</span>
          <input className="lc-input" autoFocus data-autofocus value={site} placeholder="localhost:5173" {...plain} onChange={(e) => (setSite(e.target.value), setWrong(""))} />
          {origin && <small>{`Filled only on ${origin}. ${siteNote(origin, os.here)}`}</small>}
        </label>
        <label>
          <span>User name or email</span>
          <input className="lc-input" value={user} {...plain} onChange={(e) => (setUser(e.target.value), setWrong(""))} />
        </label>
        <label>
          <span>Password</span>
          <SecretField label="Password" placeholder="Type or paste the password" value={password} onChange={(v) => (setPassword(v), setWrong(""))} onEnter={() => save(done)} />
        </label>
        <MadeUp value={password} onMake={(v) => (setPassword(v), setWrong(""))} />
        <div>
          <span>Projects where it may be asked for</span>
          <ProjectPicks value={picked} onChange={setPicked} />
        </div>
        <p className="lc-vlt-hint">Every sign-in asks you, at every access level. Bots are on its page.</p>
        {wrong && (
          <p className="lc-vlt-wrong" role="alert">
            {wrong}
          </p>
        )}
      </div>}
    </Dialog>
  );
}

function LoginPage({ l, heading, onBack }: { l: VaultLogin; heading?: RefObject<HTMLHeadingElement | null>; onBack: () => void }) {
  const projects = useEngine((s) => s.projects);
  const allBots = useEngine((s) => s.bots);
  const bots = liveBots(allBots);
  const servers = useEngine((s) => s.servers.length);
  const [replacing, setReplacing] = useState(false);
  const [password, setPassword] = useState("");
  const [removing, setRemoving] = useState(false);
  const replace = useRef<HTMLButtonElement>(null);
  const site = siteOf(l.origin);
  const set = (patch: { user?: string; projects?: string[]; bots?: string[] | "all"; mine?: boolean }) => void rpc("vault.login.update", { id: l.id, ...patch }).catch(fail);
  const save = () => {
    const problem = passwordProblem(password);
    if (problem) return void toast.error(problem);
    const typed = password;
    setPassword("");
    void rpc("vault.login.update", { id: l.id, password: typed }).then(() => (setReplacing(false), toast(`Replaced the password for ${site}`), requestAnimationFrame(() => replace.current?.focus())), fail);
  };
  return (
    <div className="lc-vlt">
      <header className="lc-vlt-head">
        <h1 ref={heading} tabIndex={-1}>
          <button type="button" className="lc-ib l-focus" aria-label="Back to Vault" title="Back to Vault" onClick={onBack}>
            <I.chevL size={16} />
          </button>
          {site}
        </h1>
        <p>Login · {l.user} · {whoLine(l, (id) => projects.find((p) => p.id === id)?.name, (id) => allBots.find((b) => b.id === id)?.name)}</p>
      </header>
      <div className="lc-st-card">
        <Row title="Site" note={`Filled only on ${l.origin}, never on another address. ${siteNote(l.origin, os.here)}`} />
        <Row title="User name" note="Shown to you on the card, and typed with the password." below>
          <input className="lc-input lc-vlt-note" key={l.user} defaultValue={l.user} autoComplete="off" autoCapitalize="off" spellCheck={false} aria-label={`User name for ${site}`} onBlur={(x) => x.target.value.trim() !== l.user && set({ user: x.target.value })} onKeyDown={(x) => x.key === "Enter" && x.currentTarget.blur()} />
        </Row>
        <Row title="Password" note="Saved, hidden. You can replace it, not read it." below={replacing}>
          {replacing ? (
            <span className="lc-vlt-re">
              <SecretField label={`New password for ${site}`} placeholder="Type or paste the password" value={password} onChange={setPassword} onEnter={save} autoFocus />
              <button type="button" className="lc-btn l-focus" data-kind="ghost" onClick={() => (setReplacing(false), setPassword(""))}>
                Cancel
              </button>
              <button type="button" className="lc-btn l-focus" data-kind="accent" disabled={!password} onClick={save}>
                Replace
              </button>
            </span>
          ) : (
            <>
              <span className="lc-vlt-dots" aria-hidden>
                ••••••••••••
              </span>
              <button ref={replace} type="button" className="lc-btn l-focus" onClick={() => setReplacing(true)}>
                Replace
              </button>
            </>
          )}
        </Row>
        <Row title="How it is used" note="An agent on the site's sign-in page in the Browser asks, you press Fill, and Liner Code types it into the page itself. The agent isn't told the password, can't read or picture the page until it has moved on from the form, and presses the form's own button. Codes, captchas and passkeys are yours to do." />
      </div>

      <Section title="Who may ask for it">
        <Row title="Projects" note={l.projects.length ? undefined : "None yet, so nothing can ask for it."} below>
          <ProjectPicks value={l.projects} onChange={(projects) => set({ projects })} />
        </Row>
        {bots.length > 0 && (
          <Row title="Bots" note="For their work in the projects above." below>
            <BotPicks value={l.bots} onChange={(bots) => set({ bots })} />
          </Row>
        )}
        <Row title="Sessions you start" note="In the projects above. One an outside app started never asks.">
          <NamedSwitch name="Sessions you start" checked={l.mine} onCheckedChange={(mine) => set({ mine })} />
        </Row>
        <Row title="Ask first" note="Each fill needs your own yes, at every access level.">
          Every time
        </Row>
        {servers > 0 && <Row title="Kept on" note="It stays here: a bot that lives on your server works without it.">{os.Here}</Row>}
      </Section>

      {l.uses.length > 0 && <Uses title="Last filled for" uses={l.uses} />}

      <div className="lc-st-card">
        <Row title="Remove it" note="Nothing can ask for it any more. The account itself keeps its password until you change it on the site.">
          <button type="button" className="lc-btn l-focus" data-kind="danger" onClick={() => setRemoving(true)}>
            Remove
          </button>
        </Row>
      </div>
      {removing && <ConfirmDialog title={`Remove the login for ${site}?`} description="Its password is deleted from Vault and can't be brought back." confirm="Remove" onConfirm={(done) => void rpc("vault.login.remove", { id: l.id }).then(() => done(onBack), fail)} onClose={() => setRemoving(false)} />}
    </div>
  );
}

/** Who had one last, and when. */
function Uses({ title, uses }: { title: string; uses: VaultUse[] }) {
  const bots = useEngine((s) => s.bots);
  const face = (id?: string) => bots.find((b) => b.id === id);
  return (
    <Section title={title}>
      {uses.map((u) => (
        <Row key={u.threadId} lead={face(u.botId) ? <BotFace face={face(u.botId)!.face} who={u.botId!} size={20} /> : <I.clock size={16} />} title={`${usedBy(u, (id) => face(id)?.name)} · ${u.title}`} note={`${when(u.at)}${u.once ? " · allowed once by you" : ""}`} />
      ))}
    </Section>
  );
}

/** "Today 10:41", "Yesterday 18:20", "Dec 3, 9:15". */
function when(at: number) {
  const d = new Date(at);
  const time = d.toLocaleTimeString(LOCALE, { hour: "numeric", minute: "2-digit" });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ago = Math.round((day(new Date()) - day(d)) / 86_400_000);
  return ago === 0 ? `Today ${time}` : ago === 1 ? `Yesterday ${time}` : `${d.toLocaleDateString(locale("en-US"), { month: "short", day: "numeric" })}, ${time}`;
}
