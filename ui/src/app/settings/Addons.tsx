/*
  Settings › MCP and add-ons, its groups MCP servers and Panels: the MCP servers every agent tool gets (added by hand or offered by an agent),
  and the panels and apps that show inside Liner Code, with who may offer one, a start without any, and where they're kept. Each has a page inside: where
  it is, what it reaches, who made it, its version, its keys and Remove; a removed one waits in its group to come back.
  Phase 1 of add-ons is engine/src/addons.ts. AddByHand is also the Add-ons page's Connect a service.
*/
import { useMemo, useState } from "react";
import type { AddonInfo } from "@contracts";
import { addonKey, ALL_BOTS } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { appIcon, dayOf } from "../Addon";
import { bridge, isNative } from "../bridge";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { jsonFault } from "../json-words";
import { listedProjects, plural, since } from "../model";
import * as os from "../os";
import { ScmIcon } from "../scm-icons";
import { Select } from "../Select";
import { Dialog } from "../system";
import { NamedSwitch, takeFocus, UnfoldRows } from "../ui";
import { ActionRow, ChoiceRow, FactRow, HostTile, Mono, OpenRow, Row, Section, SettingChoice, SmallButton, SwitchRow, useInsideName } from "./parts";
import { fail } from "./shared";
import { ALL_TOOLS, andList } from "./tools";

const update = (id: string, p: { enabled?: boolean; version?: number; removed?: boolean }) => void rpc("addons.update", { id, ...p }).catch(fail);
/** A key it names that isn't kept here yet, so its server can't be signed in to. */
const lacks = (a: AddonInfo, keys: string[]) => a.secrets.some((k) => !keys.includes(addonKey(a.id, k.name)));

/** An add-on's mark: a panel's own icon, a connection's service where there is a drawing of it, else a plug. */
function AddonMark({ a }: { a: AddonInfo }) {
  if (a.panel) return ((Icon) => <Icon size={18} />)(appIcon(a.panel.icon));
  if (a.id === "linear" || a.id === "github" || a.id === "gitlab") return <HostTile mono><ScmIcon id={a.id} /></HostTile>;
  return <I.plug size={18} />;
}
/** Those you removed, each to bring back: their files are kept. */
const Removed = ({ list }: { list: AddonInfo[] }) => (
  <UnfoldRows className="lc-st-unrows">
    {list.map((a) => (
      <ActionRow key={a.id} off lead={<AddonMark a={a} />} title={a.name} note={`Removed ${since(a.removed!)}. Its files are kept.`} words="removed restore" action="Bring it back" onAct={() => update(a.id, { removed: false })} />
    ))}
  </UnfoldRows>
);

/** Whose work alone gets one that isn't for every session: bots by name, or all of them (contracts ALL_BOTS). */
const botsOf = (a: AddonInfo, bots: readonly { id: string; name: string }[]) => {
  const names = (a.bots ?? []).flatMap((id) => bots.find((b) => b.id === id)?.name ?? []);
  return a.bots?.includes(ALL_BOTS) ? "For all your bots." : names.length ? `For ${andList(names)}.` : "For no bot any more.";
};

/** The MCP servers every agent tool gets, a row each, and the way to connect one. */
export function ServersGroup({ onOpen }: { onOpen: (id: string) => void }) {
  const addons = useEngine((x) => x.addons).filter((a) => !a.panel);
  const off = useEngine((x) => x.addonsOff);
  const keys = useEngine((x) => x.keys);
  const projects = useEngine((x) => x.projects);
  const bots = useEngine((x) => x.bots);
  const [adding, setAdding] = useState(false);
  const shown = addons.filter((a) => !a.removed);
  const line = (a: AddonInfo) => (!a.enabled ? "Off." : a.project ? `In ${projects.find((p) => p.id === a.project)?.name ?? "one project"} only.` : a.bots ? botsOf(a, bots) : "For every agent.");
  return (
    <Section title="MCP servers" anchor="servers">
      {off && <FactRow title="Add-ons are off" note={<span className="lc-st-whole" data-tone="warn">Until Liner Code starts again, none reach any tool.</span>} />}
      <UnfoldRows className="lc-st-unrows">
        {shown.map((a) => (
          <OpenRow key={a.id} lead={<AddonMark a={a} />} title={a.name} note={a.enabled && lacks(a, keys) ? <span className="lc-st-whole" data-tone="warn">A key is missing.</span> : line(a)} words={`connection mcp server ${a.reaches}`} onOpen={() => onOpen(a.id)} />
        ))}
      </UnfoldRows>
      <Removed list={addons.filter((a) => a.removed)} />
      <ActionRow lead={<I.plus size={18} />} title="Connect a service" note={shown.length ? "Any MCP server." : "Any MCP server. Or ask an agent to connect one."} words="add by hand manifest" action="Connect" onAct={() => setAdding(true)} />
      {adding && <AddByHand onDone={() => setAdding(false)} />}
    </Section>
  );
}

/** The panels and apps inside Liner Code: each with its switch and the way to its page, then who may add one and what they may reach. */
export function PanelsGroup({ onOpen }: { onOpen: (id: string) => void }) {
  const addons = useEngine((x) => x.addons).filter((a) => a.panel);
  const home = useEngine((x) => x.home);
  // A restart stops turns where they are, so it waits for the sessions at work, and for a bot that answers in its chat.
  const working = useEngine((x) => [...x.threads, ...x.chats].filter((t) => t.status === "running").length);
  // The app opens again without them; a window that can't (the browser preview) turns them off until the engine next starts.
  const restart = async () => {
    try {
      await rpc("addons.off", { next: isNative() });
      if (!(await bridge.relaunch())) toast("Add-ons are off", { description: "No tool gets them until Liner Code next starts." });
    } catch (e) {
      fail(e);
    }
  };
  const shown = addons.filter((a) => !a.removed);
  return (
    <Section title="Panels" anchor="panels">
      <UnfoldRows className="lc-st-unrows">
        {shown.map((a) => (
          <Row key={a.id} lead={<AddonMark a={a} />} title={a.name} note={placeOf(a)} words={`panel app ${a.reaches}`}>
            <button type="button" className="lc-ib l-focus" aria-label={`About ${a.name}`} title="What it reaches, its versions, Remove" onClick={() => onOpen(a.id)}>
              <I.info size={16} />
            </button>
            <NamedSwitch name={a.name} checked={a.enabled} onCheckedChange={(enabled) => update(a.id, { enabled })} />
          </Row>
        ))}
      </UnfoldRows>
      <Removed list={addons.filter((a) => a.removed)} />
      {!shown.length && <FactRow title="No panels yet" note="Ask an agent to make you one." />}
      {/* In a read-only session they can't, whatever this says. */}
      <SettingChoice<"ask" | "never"> title="Agents may offer panels" note="In the session, with what it touches." words="who may add one add-ons offer" keys="addonOffers" read={(s) => s.addonOffers ?? "ask"} options={[{ value: "ask", label: "They ask" }, { value: "never", label: "Never" }]} />
      <SettingChoice<"ask" | "never"> title="Panels may go online" note="One address each. You hold the button." words="panels that reach the internet network" keys="addonNetwork" read={(s) => s.addonNetwork ?? "ask"} options={[{ value: "ask", label: "They ask" }, { value: "never", label: "Never" }]} />
      <ActionRow title="Open once without panels" note={working ? `Waits for ${plural(working, "working session")} to finish.` : "If one gets in the way. MCP servers too."} words="start without add-ons safe mode" action="Restart" disabled={working > 0} onAct={() => void restart()} />
      {isNative() ? <ActionRow title="Where they are kept" note={os.tilde(`${home}/addons`)} words="where they live folder" action="Show" onAct={() => bridge.reveal(`${home}/addons`)} /> : <FactRow title="Where they are kept" note={os.tilde(`${home}/addons`)} />}
    </Section>
  );
}

const placeOf = (a: AddonInfo) => (a.panel?.place === "page" ? "A page of its own." : a.panel?.place === "tab" ? "A tab beside Chat." : "Beside a session.");

/** One add-on's page: on or off, where it is, what it reaches, who made it, its version and its keys, and Remove. */
export function AddonPage({ a }: { a: AddonInfo }) {
  useInsideName(a.name);
  const projects = useEngine((x) => x.projects);
  const bots = useEngine((x) => x.bots);
  const keys = useEngine((x) => x.keys);
  return (
    <>
      <Section>
        <SwitchRow lead={<AddonMark a={a} />} title={a.panel ? "Show it" : "Use it"} note={a.panel ? placeOf(a) : a.bots ? "Only the work of its bots gets it." : "Every agent tool gets it."} words={a.name} checked={a.enabled} onChange={(enabled) => update(a.id, { enabled })} />
        <FactRow title="For" note={a.project ? "One project only." : a.bots ? botsOf(a, bots) : a.panel ? "Every project." : <span className="lc-st-whole">{ALL_TOOLS}, in every project.</span>} fact={a.project ? (projects.find((p) => p.id === a.project)?.name ?? "One project") : undefined} />
        <FactRow title="Reaches" note={<span className="lc-st-whole">{a.panel ? a.reaches : <Mono>{a.reaches}</Mono>}</span>} />
        <FactRow title="Added by" note={`${a.by.agent}${a.by.title ? `, in “${a.by.title}”` : ""}.`} fact={since(a.by.at)} />
        {a.versions.length > 1 ? (
          <ChoiceRow title="Version" note="An older one can come back." value={String(a.version)} options={[...a.versions].reverse().map((v) => ({ value: String(v), label: `v${v}`, end: a.dates?.[v] ? dayOf(a.dates[v]) : undefined }))} onPick={(v) => update(a.id, { version: Number(v) })} />
        ) : (
          <FactRow title="Version" note="The only one so far." fact={`v${a.version}`} />
        )}
      </Section>
      {a.secrets.length > 0 && (
        <Section title={a.secrets.length === 1 ? "Its key" : "Its keys"}>
          {a.secrets.map((k) => (
            <KeyRow key={k.name} id={addonKey(a.id, k.name)} label={k.label} name={k.name} saved={keys.includes(addonKey(a.id, k.name))} />
          ))}
        </Section>
      )}
      <Section>
        <ActionRow title={`Remove ${a.name}`} note="Its files are kept, so it can come back." action="Remove" onAct={() => update(a.id, { removed: true })} />
      </Section>
    </>
  );
}

/** One key of a connection's, typed again (one missing, or a new one): sealed in the keychain and handed to the engine, as on its card. */
function KeyRow({ id, label, name, saved }: { id: string; label: string; name: string; saved: boolean }) {
  const [value, setValue] = useState("");
  const keep = async () => {
    if (!value.trim()) return;
    try {
      await bridge.keychainSet(`key:${id}`, value.trim());
      await rpc("keys.set", { provider: id, key: value.trim() });
      setValue("");
      toast.success(`Saved in ${os.keyStore()}`);
    } catch (e) {
      fail(e);
    }
  };
  return (
    <Row title={label} note={saved ? `In ${os.keyStore()}. Type a new one to change it.` : <span className="lc-st-whole" data-tone="warn">Missing.</span>}>
      <span className="lc-at-typed">
        <input className="lc-input lc-mono" type="password" autoComplete="off" placeholder={name} aria-label={label} value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void keep()} />
        <SmallButton disabled={!value.trim()} onClick={() => void keep()}>
          Save
        </SmallButton>
      </span>
    </Row>
  );
}

/**
  A connection you add yourself: its manifest, checked as an agent's would be, and a field for each
  key it names. The keys go to the keychain and the engine first, as on the install card. On the one dialog, its Where and
  Add it in the foot, from Settings and from the Add-ons page alike.
*/
export function AddByHand({ onDone }: { onDone: () => void }) {
  // Designs on their own are Liner Design's: listed there, not here.
  const projects = listedProjects(useEngine((x) => x.projects));
  const [text, setText] = useState("");
  const [project, setProject] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  // The parse's own words, kept beside the manifest: a grey Add it with no reason reads as a broken form.
  const [parsed, why] = useMemo(() => {
    try {
      const m = JSON.parse(text) as { id?: unknown; secrets?: { name?: unknown; label?: unknown }[] } | null;
      // null, a number or a list is JSON too, but no manifest: say that, not a parse error or a TypeError from reading its id.
      if (typeof m !== "object" || m === null || Array.isArray(m)) return [null, "A manifest is a JSON object, between { and }."] as const;
      return [{ id: String(m.id ?? ""), secrets: Array.isArray(m.secrets) ? m.secrets.map((k) => ({ name: String(k.name ?? ""), label: String(k.label ?? k.name ?? "") })).filter((k) => k.name) : [] }, ""] as const;
    } catch (e) {
      // What is wrong and where, without the offset or the manifest echoed back.
      return [null, `That isn't JSON yet: ${jsonFault(e instanceof Error ? e.message : String(e))}`] as const;
    }
  }, [text]);
  const add = async () => {
    if (!parsed) return;
    setBusy(true);
    try {
      for (const k of parsed.secrets) {
        const v = values[k.name]?.trim();
        if (!v) continue;
        await bridge.keychainSet(`key:${addonKey(parsed.id, k.name)}`, v);
        await rpc("keys.set", { provider: addonKey(parsed.id, k.name), key: v });
      }
      await rpc("addons.add", { manifest: text, project: project || undefined });
      toast.success("Added for every agent tool");
      onDone();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const where = <Select name="Where it runs" options={[{ value: "", label: "Every project" }, ...projects.map((p) => ({ value: p.id, label: `${p.name} only` }))]} value={project} onValueChange={setProject} placeholder="Where" />;
  const body = (
    <>
      <textarea
        className="lc-input lc-mono lc-rules-t"
        value={text}
        onChange={(e) => setText(e.target.value)}
        spellCheck={false}
        aria-label="The connection's manifest"
        aria-invalid={(Boolean(text.trim()) && !parsed) || undefined}
        aria-describedby={Boolean(text.trim()) && !parsed ? "lc-st-addhand-why" : undefined}
        ref={takeFocus}
        data-autofocus
        placeholder={'{\n  "apiVersion": 1,\n  "id": "linear",\n  "kind": "connection",\n  "name": "Linear",\n  "server": { "http": { "url": "https://mcp.linear.app/mcp", "headers": { "Authorization": "Bearer ${LINEAR_API_KEY}" } } },\n  "secrets": [{ "name": "LINEAR_API_KEY", "label": "Linear key" }]\n}'}
      />
      {text.trim() && !parsed && (
        <p id="lc-st-addhand-why" className="lc-sinfo-note" role="alert">
          {why}
        </p>
      )}
      {Boolean(parsed?.secrets.length) && (
        <div className="lc-st-form-g">
          {parsed!.secrets.map((k) => (
            <label key={k.name}>
              <span>{k.label}</span>
              <input className="lc-input lc-mono" type="password" autoComplete="off" value={values[k.name] ?? ""} placeholder={k.name} onChange={(e) => setValues((v) => ({ ...v, [k.name]: e.target.value }))} />
            </label>
          ))}
        </div>
      )}
    </>
  );
  return (
    <Dialog
      onClose={onDone}
      locked={busy}
      width={560}
      title="Connect a service"
      description={`Paste the connection's settings, as its maker gives them, and type its key. The key goes to ${os.keyStore(`${os.here}'s keychain`)}, never into a chat.`}
      aside={<span className="lc-st-push">{where}</span>}
      primary={{ label: busy ? "Adding" : "Add it", disabled: busy || !parsed, onClick: () => void add() }}
    >
      <div className="lc-st-form lc-st-addhand">{body}</div>
    </Dialog>
  );
}
