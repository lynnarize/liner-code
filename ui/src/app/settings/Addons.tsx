/*
  Settings › MCP and add-ons, its first two parts: the MCP servers every agent tool gets (added by hand or offered by an agent),
  and the panels and apps that show inside Liner Code, with who may offer one, a start without any, and where they're kept.
  Phase 1 of add-ons is engine/src/addons.ts. AddByHand is also the Add-ons page's Connect a service.
*/
import { useMemo, useState } from "react";
import type { AddonInfo } from "@contracts";
import { addonKey } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { appIcon, dayOf } from "../Addon";
import { bridge, isNative } from "../bridge";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { jsonFault } from "../json-words";
import { listedProjects, plural, since } from "../model";
import * as os from "../os";
import { Select } from "../Select";
import { Dialog, Empty } from "../system";
import { NamedSwitch, Pop, Row, takeFocus, Unfold, UnfoldRows } from "../ui";
import { Row as Field, Section as Group } from "./parts";
import { fail, save } from "./shared";
import { ALL_TOOLS } from "./tools";

/**
  Add-ons, phase 1: connections, the MCP servers agents asked to add (engine/src/addons.ts). A row
  each, with its versions and a switch; a removed one waits under them to come back. Then who may
  offer one, a start without any, and where they're kept.
*/
export function AddonsPlace() {
  const addons = useEngine((x) => x.addons);
  const off = useEngine((x) => x.addonsOff);
  const offers = useEngine((x) => x.settings.addonOffers ?? "ask");
  const network = useEngine((x) => x.settings.addonNetwork ?? "ask");
  const projects = useEngine((x) => x.projects);
  const keys = useEngine((x) => x.keys);
  const home = useEngine((x) => x.home);
  // A restart stops turns where they are, so it waits for the sessions at work, and for a bot that answers in its chat.
  const working = useEngine((x) => [...x.threads, ...x.chats].filter((t) => t.status === "running").length);
  const [adding, setAdding] = useState(false);
  const update = (id: string, p: { enabled?: boolean; version?: number; removed?: boolean }) => void rpc("addons.update", { id, ...p }).catch(fail);
  const shown = addons.filter((a) => !a.removed && !a.panel);
  const removed = addons.filter((a) => a.removed && !a.panel);
  const panels = addons.filter((a) => !a.removed && a.panel);
  const gone = addons.filter((a) => a.removed && a.panel);
  const versions = (a: AddonInfo) => (
    <Pop label={`Versions of ${a.name}`} align="end" width={220} triggerClass="lc-st-ver lc-mono" disabled={a.versions.length < 2} trigger={<>v{a.version}{a.versions.length > 1 && <I.chevD size={12} />}</>}>
      {(close) => [...a.versions].reverse().map((v) => <Row key={v} title={`v${v}`} note={v === a.version ? "In use" : undefined} end={a.dates?.[v] ? dayOf(a.dates[v]) : undefined} on={v === a.version} onPick={() => (update(a.id, { version: v }), close())} />)}
    </Pop>
  );
  const projectOf = (a: AddonInfo) => projects.find((p) => p.id === a.project)?.name ?? "One project";
  const where = (a: AddonInfo) => (a.project ? `${projectOf(a)} only` : "Every project");
  const keyed = (a: AddonInfo) => (!a.secrets.length ? null : a.secrets.every((k) => keys.includes(addonKey(a.id, k.name))) ? `${a.secrets.length === 1 ? "key" : "keys"} in the keychain` : "a key is missing");
  // The app opens again without them; a window that can't (the browser preview) turns them off until the engine next starts.
  const restart = async () => {
    try {
      await rpc("addons.off", { next: isNative() });
      if (!(await bridge.relaunch())) toast("Add-ons are off", { description: "No tool gets them until Liner Code next starts." });
    } catch (e) {
      fail(e);
    }
  };
  return (
    <>
      {off && <p className="lc-st-banner">Add-ons are off until Liner Code starts again: none reach any tool.</p>}
      <Group
        title="MCP servers"
        anchor="servers"
        note={`Every agent tool gets them: ${ALL_TOOLS}.`}
        end={
          <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
            <I.plus size={14} />
            Connect a service
          </button>
        }
      >
        <Unfold open={adding}><AddByHand onDone={() => setAdding(false)} /></Unfold>
        <UnfoldRows className="lc-st-unrows">{shown.map((a) => (
          <Field
            key={a.id}
            lead={
              <span className="lc-st-mark">
                <I.plug size={16} />
              </span>
            }
            title={a.name}
            note={[where(a), keyed(a), `added by ${a.by.agent}${a.by.title ? ` in “${a.by.title}”` : ""}, ${since(a.by.at)}`].filter(Boolean).join(" · ")}
          >
            {a.secrets.length > 0 && <AddonKeys a={a} />}
            {versions(a)}
            <NamedSwitch name={`${a.name} for every agent tool`} checked={a.enabled} onCheckedChange={(enabled) => update(a.id, { enabled })} />
          </Field>
        ))}</UnfoldRows>
        {!shown.length && !adding && <Empty align="left" title="No connections yet" line="Ask an agent to connect a service (“Connect Linear's MCP server”), and it asks you on a card in the session first." />}
        <UnfoldRows className="lc-st-unrows">{removed.map((a) => (
          <div key={a.id} className="lc-st-removed">
            <I.box size={14} />
            <span>
              Removed: {a.name}, {since(a.removed!)}. Its files are kept.
            </span>
            <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => update(a.id, { removed: false })}>
              Bring it back
            </button>
          </div>
        ))}</UnfoldRows>
      </Group>
      <Group title="Panels and apps" anchor="panels" note="Beside your sessions or on pages of their own, each in a sealed frame with only what it asked for.">
        <UnfoldRows className="lc-st-unrows">{panels.map((a) => {
          const Icon = appIcon(a.panel?.icon);
          return (
            <Field
              key={a.id}
              lead={
                <span className="lc-st-mark">
                  <Icon size={16} />
                </span>
              }
              title={a.name}
              note={[a.panel?.place === "page" ? "A page of its own" : a.project ? projectOf(a) : "Every project", a.reaches, `made by ${a.by.agent}${a.by.title ? ` in “${a.by.title}”` : ""}`].filter(Boolean).join(" · ")}
            >
              {versions(a)}
              <NamedSwitch name={a.name} checked={a.enabled} onCheckedChange={(enabled) => update(a.id, { enabled })} />
            </Field>
          );
        })}</UnfoldRows>
        {!panels.length && <Empty align="left" title="No panels yet" line="Ask an agent for one (“Make me a panel that lists the TODOs”), and it shows it to you, live, before you add it." />}
        <UnfoldRows className="lc-st-unrows">{gone.map((a) => (
          <div key={a.id} className="lc-st-removed">
            <I.box size={14} />
            <span>
              Removed: {a.name}, {since(a.removed!)}. Its files are kept.
            </span>
            <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => update(a.id, { removed: false })}>
              Bring it back
            </button>
          </div>
        ))}</UnfoldRows>
      </Group>
      <Group title="Who may add one" note="An agent never adds one on its own: it asks in the session, with what it can touch.">
        <Field title="Agents may offer add-ons" note="In a read-only session they can't, whatever this says.">
          <Segmented size="sm" value={offers} onValueChange={(v) => save({ addonOffers: v })} options={[{ value: "ask" as const, label: "They ask" }, { value: "never" as const, label: "Never" }]} aria-label="Agents may offer add-ons" />
        </Field>
        <Field title="Panels that reach the internet" note="Held like a push: you hold the button, and each names its one address.">
          <Segmented size="sm" value={network} onValueChange={(v) => save({ addonNetwork: v })} options={[{ value: "ask" as const, label: "They ask" }, { value: "never" as const, label: "Never" }]} aria-label="Panels that reach the internet" />
        </Field>
        <Field title="Start without add-ons" note={working ? `Waits for ${plural(working, "working session")} to finish: a restart would stop them.` : "If one gets in the way, open Liner Code once with all of them off."}>
          <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={working > 0} onClick={() => void restart()}>
            Restart without them
          </button>
        </Field>
        <Field title="Where they live" note={<span className="lc-mono">{os.tilde(`${home}/addons`)}, version by version</span>}>
          {isNative() && (
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => bridge.reveal(`${home}/addons`)}>
              Show in {os.fileManager}
            </button>
          )}
        </Field>
      </Group>
    </>
  );
}

/** A connection's keys, typed again (one missing, or a new one): sealed in the keychain and handed to the engine, as on its card. */
function AddonKeys({ a }: { a: AddonInfo }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const keep = async (close: () => void) => {
    try {
      for (const k of a.secrets) {
        const v = values[k.name]?.trim();
        if (!v) continue;
        await bridge.keychainSet(`key:${addonKey(a.id, k.name)}`, v);
        await rpc("keys.set", { provider: addonKey(a.id, k.name), key: v });
      }
      setValues({});
      toast.success(`Saved in ${os.keyStore()}`);
      close();
    } catch (e) {
      fail(e);
    }
  };
  return (
    <Pop label={`Keys for ${a.name}`} align="end" width={320} triggerClass="lc-st-ver" trigger={a.secrets.length === 1 ? "Key" : "Keys"}>
      {(close) => (
        <div className="lc-st-form lc-st-keys">
          <div className="lc-st-form-g">
            {a.secrets.map((k) => (
              <label key={k.name} className="lc-st-form-w">
                <span>{k.label}</span>
                <input className="lc-input lc-mono" type="password" autoComplete="off" placeholder={k.name} value={values[k.name] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [k.name]: e.target.value }))} />
              </label>
            ))}
          </div>
          <div className="lc-st-form-f">
            <button type="button" className="lc-btn" data-kind="accent" data-size="sm" disabled={!Object.values(values).some((v) => v.trim())} onClick={() => void keep(close)}>
              Save
            </button>
          </div>
        </div>
      )}
    </Pop>
  );
}

/**
  A connection you add yourself: its manifest, checked as an agent's would be, and a field for each
  key it names. The keys go to the keychain and the engine first, as on the install card. In Settings it sits in the
  page; from the Add-ons page (`dialog`) it is on the one dialog, its Where and Add it in the foot.
*/
export function AddByHand({ onDone, dialog }: { onDone: () => void; dialog?: boolean }) {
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
  if (dialog)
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
  return (
    <div className="lc-st-form lc-st-addhand">
      {body}
      <div className="lc-st-form-f">
        <span className="lc-st-push">{where}</span>
        <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" onClick={onDone}>
          Cancel
        </button>
        <button type="button" className="lc-btn" data-kind="accent" data-size="lg" disabled={busy || !parsed} onClick={() => void add()}>
          {busy ? "Adding" : "Add it"}
        </button>
      </div>
    </div>
  );
}
