/*
  Settings › Agent tools, made plain: the list says first how the tools stand (a line of pills, and Look again), then one
  row per tool with its mark, its name, one line on its models, one state and at most one button, and each row opens the
  tool as a page of its own. There the tool's models (with the pictures switch each), whether it works (Check my tools,
  this tool's part of it), and, folded, what only a technical reader wants: its version, path, commands and ids.
  What this page did before stays: the forms to add an account, an endpoint or an agent, AI pictures, the models you add
  by id, billing and keys, and every check tier.
*/
import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import type { BuiltinProvider, CheckTier, CustomModel, Endpoint, EndpointProtocol, ProviderInfo, RegistryAgent, Settings as EngineSettings, ToolAccount, ToolCheck, ToolCheckRow } from "@contracts";
import { ACCOUNT_HOME, ENDPOINT_TOOL, endpointKey, picturesGuess, toolPicturesKey, VOUCHER } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "../bridge";
import { rpc, useEngine } from "../engine";
import { I, ModelMark, StepMark } from "../icons";
import { accessOf, makerName, markOf, since } from "../model";
import * as os from "../os";
import { Select } from "../Select";
import { groupOf, SERVICES } from "../services";
import { LookAgain, NamedSwitch, Pop, Row as MenuRow, takeFocus, Unfold, UnfoldRows } from "../ui";
import { Empty } from "../system";
import { Fold, HostTile, Mono, Pill, Row, Section, Status, Tag, type Tone } from "./parts";
import { inToolOrder, toolName } from "./tools";
import "./agent-tools.css";

// Liner Design's picture model settings load when their page is shown.
const PicturesSettings = lazy(() => import("../design/Pictures").then((m) => ({ default: m.PicturesSettings })));

/** The AI pictures page's place among the tools' pages: no tool has an id that starts with @. */
export const PICTURES_PAGE = "@pictures";
/** A page's name for the crumbs: the tool's, or what you called the account, endpoint or agent while it isn't found. */
export function toolPageLabel(id: string, providers: ProviderInfo[], s: EngineSettings) {
  if (id === PICTURES_PAGE) return "AI pictures";
  return providers.find((p) => p.id === id)?.label ?? s.accounts?.find((a) => `${a.provider}.${a.id}` === id)?.label ?? s.endpoints?.find((e) => `${ENDPOINT_TOOL[e.protocol]}.${e.id}` === id)?.label ?? s.addedAgents?.find((a) => `acp.${a.id}` === id)?.label ?? id;
}

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const save = (patch: Partial<EngineSettings>) => void rpc("settings.save", patch).catch(fail);
/** One empty list, so a store read of a missing one doesn't change every time. */
const NONE: never[] = [];
const NO_PICS: Record<string, boolean> = {};
/** Tools with a driver that hasn't been run against the real tool yet. */
const UNTRIED = new Set(["cursor", "grok", "antigravity"]);
/** Where Google says how Antigravity may be used, which the tool's page points to. */
const ANTIGRAVITY_TERMS = "https://antigravity.google/terms";
/** The models a tool listed, as its list shows them: its "default" stands for one of them, so it isn't counted. */
const listed = (p: ProviderInfo) => p.models.filter((m) => !m.legacy && m.id !== "default");
/** "A", "A and B", "A, B and C". */
const andList = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
/** The first `k` names, then how many more. */
const some = (xs: string[], k: number) => (xs.length <= k ? andList(xs) : `${xs.slice(0, k).join(", ")} and ${xs.length - k} more`);
/** A version as a person reads it: "Hermes Agent v0.23.6 (2026.9.24) · stable" is 0.23.6. The whole string is in Technical details. */
const plainVersion = (v?: string) => /\bv?(\d+\.\d+(?:\.\d+)?)\b/.exec(v ?? "")?.[1];
const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** A tool's models in one line: up to three names, or for a tool of many, how many and whose. */
function modelsLine(p: ProviderInfo) {
  const ms = listed(p);
  if (!ms.length) return p.modelsFrom ? "It lists no models" : `Asking ${p.label} for its models`;
  if (ms.length <= 12) return some(ms.map((m) => m.label), 3);
  // Whose they are, most first, from each model's maker mark (model.ts makerName). The tool itself isn't one of them: a model only
  // its own mark stands for (Hermes' own) names no maker.
  const own = new Set([makerName(`${p.id}:`), p.label]);
  const count = new Map<string, number>();
  for (const m of ms) {
    const who = makerName(`${p.id}:${m.id}`);
    if (who && !own.has(who)) count.set(who, (count.get(who) ?? 0) + 1);
  }
  const makers = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([w]) => w);
  if (!makers.length) return `${ms.length} models`;
  return makers.length > 3 ? `${ms.length} models, from ${makers.slice(0, 3).join(", ")} and more` : `${ms.length} models, from ${andList(makers)}`;
}

/** How a tool stands, said once for its row, its page and the line of pills: a pill and one plain line. */
type Said = { tone: Tone; pill: string; line: string; needs?: boolean; ready?: boolean };
function sayOf(p: ProviderInfo | undefined, row: ToolCheckRow | undefined): Said {
  if (!p) return { tone: "off", pill: "Looking", line: "Looking for it" };
  if (!p.available) return { tone: "warn", pill: "Not found", line: p.detail ?? `Liner Code can't find it on ${os.here}`, needs: true };
  if (!p.adapter) return { tone: "off", pill: "Not supported yet", line: "Liner Code can't drive it yet" };
  const names = listed(p).map((m) => m.label);
  if (p.signedIn === false) return { tone: "warn", pill: "Needs sign-in", line: names.length ? `Sign in to use ${some(names, 2)}` : `Sign in to use ${p.label}`, needs: true };
  // A check that failed last time it ran: its own plain sentence says what to do.
  const bad = row?.checks.find((c) => c.state === "failed");
  if (bad) return { tone: "warn", pill: "Needs a look", line: bad.detail ?? bad.label, needs: true };
  // The Demo's one model is called Demo too, so its models line would only say its name again: it says what it is.
  if (p.id === "demo") return { tone: "ok", pill: "Ready", line: "Scripted, no account", ready: true };
  return { tone: "ok", pill: "Ready", line: modelsLine(p), ready: true };
}

/*
  Check my tools (engine/src/doctor.ts): is each tool there, does it work, and does it still do what Liner Code tells it.
  Tier 1 runs when Agent tools opens and on Look again; tier 2 (does it obey Read only and Manual) on its button, a few
  seconds a tool, free; tier 3 only from a tool's own button, which says what it spends. Results live in the engine's
  memory, so they're still here when you come back to the page in this run. Held by the place, so a tool's page and the
  list read the same results and the same running state.
*/
type Checks = { rows: ToolCheckRow[]; busy: Record<string, CheckTier>; run: (tier: CheckTier, tools: string[]) => Promise<void>; ids: string[] };
function useChecks(): Checks {
  // The Demo only once you've turned it on, as the model picker has it.
  const showDemo = useEngine((x) => x.settings.showDemo === true);
  const all = useEngine((x) => x.providers);
  const ids = useMemo(() => all.filter((p) => showDemo || p.id !== "demo").map((p) => p.id), [all, showDemo]);
  const [rows, setRows] = useState<ToolCheckRow[]>([]);
  // What runs now, by tool: the tier it's on.
  const [busy, setBusy] = useState<Record<string, CheckTier>>({});
  const merge = (got: ToolCheckRow[]) =>
    setRows((had) => {
      const by = new Map(had.map((r) => [r.tool, r]));
      for (const r of got) by.set(r.tool, r);
      return [...by.values()];
    });
  const run = async (tier: CheckTier, tools: string[]) => {
    setBusy((b) => ({ ...b, ...Object.fromEntries(tools.map((t) => [t, tier])) }));
    // Every tool in one call: the engine looks at the tools once and starts what each check needs once, which one call a tool
    // at the same time would do over for each of them.
    await rpc("tools.check", tools.length === 1 ? { tool: tools[0] as ProviderInfo["id"], tier } : { tier })
      .then(merge)
      .catch(fail)
      .finally(() =>
        setBusy((b) => {
          const rest = { ...b };
          for (const t of tools) delete rest[t];
          return rest;
        }),
      );
  };
  const key = ids.join(",");
  useEffect(() => {
    void rpc("tools.checked", {})
      .then(merge)
      .catch(() => {});
    if (ids.length) void run(1, ids);
    // Once the place opens, and again when the tools found change (one added or removed).
  }, [key]);
  return { rows, busy, run, ids };
}

/**
  Settings › Agent tools: the list, or one tool's page when `open` names it (a provider's id, or PICTURES_PAGE). The
  shell holds which is open, so the crumbs can go back and a change of place shuts it; `heading` is the page's title,
  which a tool's page draws itself.
*/
export function AgentToolsPlace({ open, onOpen, heading }: { open: string | null; onOpen: (id: string | null) => void; heading: RefObject<HTMLHeadingElement | null> }) {
  const checks = useChecks();
  if (open === PICTURES_PAGE) return <PicturesPage heading={heading} />;
  if (open) return <ToolPage id={open} checks={checks} heading={heading} onBack={() => onOpen(null)} />;
  return <ToolList checks={checks} onOpen={onOpen} />;
}

/* ---------------------------------- The list ---------------------------------- */

function ToolList({ checks, onOpen }: { checks: Checks; onOpen: (id: string) => void }) {
  const providers = useEngine((x) => x.providers);
  const showDemo = useEngine((x) => x.settings.showDemo === true);
  const accounts = useEngine((x) => x.settings.accounts) ?? NONE;
  const endpoints = useEngine((x) => x.settings.endpoints) ?? NONE;
  const added = useEngine((x) => x.settings.addedAgents) ?? NONE;
  const pictures = useEngine((x) => x.settings.pictures) ?? NONE;
  const custom = useEngine((x) => x.settings.customModels) ?? NONE;
  const [looking, setLooking] = useState(false);
  const [adding, setAdding] = useState<"endpoint" | "account" | null>(null);
  const rowOf = (id: string) => checks.rows.find((r) => r.tool === id);
  // The tools Liner Code knows of itself, the Demo too once you've turned it on; accounts, endpoints and added agents (ids with a dot) are yours.
  const builtins = providers.filter((p) => !p.id.includes(".") && (p.id !== "demo" || showDemo));
  const here = builtins.filter((p) => p.available);
  const missing = builtins.filter((p) => !p.available);
  const yours = [
    ...accounts.map((a) => ({ id: `${a.provider}.${a.id}`, label: a.label, signs: true })),
    ...endpoints.map((e) => ({ id: `${ENDPOINT_TOOL[e.protocol]}.${e.id}`, label: e.label, signs: false })),
    ...added.map((a) => ({ id: `acp.${a.id}`, label: a.label, signs: false })),
  ];
  const said = [...here.map((p) => sayOf(p, rowOf(p.id))), ...yours.map((y) => sayOf(providers.find((p) => p.id === y.id), rowOf(y.id)))];
  const ready = said.filter((s) => s.ready).length;
  const needs = said.filter((s) => s.needs).length;
  const unsupported = here.filter((p) => !p.adapter).length;
  const busyOn = (t: CheckTier) => Object.values(checks.busy).includes(t);
  // Look again: look for the tools again (a new install, a sign-in made in the Terminal), then check every one of them. It is
  // named as every other place's look is (Source control, About, Setup); "Check" is a tool page's test of its levels.
  const again = async () => {
    setLooking(true);
    try {
      await rpc("providers.refresh", {});
    } catch (e) {
      fail(e);
    }
    setLooking(false);
    if (checks.ids.length) await checks.run(1, checks.ids);
  };
  // A model you added for a tool that isn't here any more, or can't be driven, still has to be removable.
  const orphans = custom.filter((c) => !providers.some((p) => p.id === c.provider && p.available && p.adapter));
  return (
    <>
      <Status
        pills={[
          { tone: "ok", label: ready ? `${ready} ready` : "" },
          { tone: "warn", label: needs ? `${needs} ${needs === 1 ? "needs" : "need"} you` : "" },
          { tone: "off", label: missing.length ? `${missing.length} not installed` : "" },
          { tone: "off", label: unsupported ? `${unsupported} not supported yet` : "" },
          { label: busyOn(2) ? "Checking Read only and Manual" : "" },
        ]}
        end={
          <>
            <LookAgain looking={looking || busyOn(1)} onLook={() => void again()} title="Look for the tools again and check each one, for free" />
            <Pop label="More checks" menu align="end" width={300} triggerClass="lc-ib" triggerAttrs={{ title: "More checks" }} trigger={<I.more size={16} />}>
              {(close) => (
                <MenuRow
                  title={`Check that every tool keeps to Read only and ${accessOf("ask").label}`}
                  note={`Free: each tool is pointed at a test model on ${os.here} with a dummy key, and your sign-ins, settings and sessions aren't touched.`}
                  keepNote
                  icon={<I.shield size={16} />}
                  disabled={busyOn(2) || !checks.ids.length}
                  onPick={() => (close(), void checks.run(2, checks.ids))}
                />
              )}
            </Pop>
          </>
        }
      />
      <Section title={`On ${os.here}`}>
        {here.map((p) => (
          <ToolRow key={p.id} p={p} label={p.label} tag={UNTRIED.has(p.id) && p.adapter ? <Tag>Beta</Tag> : undefined} said={sayOf(p, rowOf(p.id))} onOpen={() => onOpen(p.id)} />
        ))}
        {!here.length && <Empty align="left" title={`No agent tool on ${os.here} yet`} line="Install one below, then press Look again." />}
        {missing.length > 0 && <NotInstalled tools={missing} />}
      </Section>
      {yours.length > 0 && (
        <Section title="Added by you">
          {yours.map((y) => {
            const p = providers.find((x) => x.id === y.id);
            return <ToolRow key={y.id} p={p} id={y.id} label={p?.label ?? y.label} said={sayOf(p, rowOf(y.id))} noSignIn={!y.signs} onOpen={() => onOpen(y.id)} />;
          })}
        </Section>
      )}
      <Section title="Add more" aside="All optional" anchor="add">
        <Row lead={<HostTile><I.globe size={16} /></HostTile>} title="A model from an API key" note={`DeepSeek, Kimi, OpenRouter, or a model running on ${os.here} in LM Studio or Ollama`}>
          {adding !== "endpoint" && (
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => setAdding("endpoint")}>
              Add
            </button>
          )}
        </Row>
        <Unfold open={adding === "endpoint"}><EndpointForm taken={endpoints} onDone={() => setAdding(null)} /></Unfold>
        <Row lead={<HostTile><I.agents size={16} /></HostTile>} title="Another account" note="A second sign-in for a tool you have, such as work and personal, or a router">
          {adding !== "account" && (
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => setAdding("account")}>
              Add
            </button>
          )}
        </Row>
        <Unfold open={adding === "account"}><AccountForm tools={providers.filter((p) => !p.id.includes(".") && p.id !== "demo" && p.adapter)} taken={accounts} onDone={() => setAdding(null)} /></Unfold>
        <Row lead={<HostTile><I.blocks size={16} /></HostTile>} title="Another agent" note="Gemini CLI, Goose, Amp and more from the ACP registry, or a command of your own">
          <Pop label="Add an agent" align="end" width={440} triggerClass="lc-btn" triggerAttrs={{ "data-kind": "plain", "data-size": "sm" }} trigger="Add">
            {(close) => <Registry onDone={close} />}
          </Pop>
        </Row>
        <OpenRow
          lead={<HostTile><I.sparkle size={16} /></HostTile>}
          label="AI pictures"
          line={pictures.length ? `${some(pictures.map((x) => x.label || x.model), 1)}, for Liner Design` : "A model that draws pictures for Liner Design"}
          onOpen={() => onOpen(PICTURES_PAGE)}
        />
      </Section>
      <BillingAndKeys />
      {orphans.length > 0 && (
        <Section title="Models you added for tools that aren't here" note={`Their tool isn't on ${os.here}, or can't be driven: they come back if it does.`}>
          {orphans.map((c) => (
            <CustomModelRow key={`${c.provider}:${c.id}`} c={c} note={`For ${providers.find((p) => p.id === c.provider)?.label ?? c.provider}`} />
          ))}
        </Section>
      )}
    </>
  );
}

/**
  A row that opens a page of its own: the name is the button, and it stretches over the whole row (agent-tools.css), so
  the row is pressed anywhere, while a button of its own (Sign in) stays a control apart, over it.
*/
function OpenRow({ lead, label, tag, line, pill, action, onOpen }: { lead: ReactNode; label: string; tag?: ReactNode; line: ReactNode; pill?: ReactNode; action?: ReactNode; onOpen: () => void }) {
  return (
    <Row
      lead={lead}
      title={
        <>
          <button type="button" className="lc-at-open" onClick={onOpen}>
            {label}
          </button>
          {tag}
        </>
      }
      note={line}
    >
      {pill}
      {action}
      <I.chevR size={14} className="lc-at-chev" />
    </Row>
  );
}

/** A tool's row: its mark, its name, its models in one line, one state, and Sign in only while it needs it. */
function ToolRow({ p, id, label, tag, said, noSignIn, onOpen }: { p?: ProviderInfo; id?: string; label: string; tag?: ReactNode; said: Said; noSignIn?: boolean; onOpen: () => void }) {
  // An added agent's or an endpoint's `login` is no sign-in (an agent's is its run command), so only a tool's own, or an account's, shows here, as on its page.
  const signIn = !noSignIn && p?.available && p.adapter && p.signedIn === false && p.login;
  return (
    <OpenRow
      lead={
        <HostTile>
          <ModelMark kind={markOf(`${p?.id ?? id ?? "other"}:`)} size={18} />
        </HostTile>
      }
      label={label}
      tag={tag}
      line={said.line}
      pill={<Pill tone={said.tone}>{said.pill}</Pill>}
      action={
        signIn ? (
          <button type="button" className="lc-btn lc-at-over" data-kind="accent" data-size="sm" title="In the Terminal" onClick={() => bridge.runInTerminal(signIn)}>
            Sign in
          </button>
        ) : undefined
      }
      onOpen={onOpen}
    />
  );
}

/** The tools that aren't installed, in one quiet line at the card's foot, and Install… with one item a tool: in the order and by the names every list of them uses (tools.ts). */
function NotInstalled({ tools: found }: { tools: ProviderInfo[] }) {
  const tools = inToolOrder(found);
  return (
    <div className="lc-at-foot">
      <span className="lc-at-marks" aria-hidden>
        {tools.map((p) => (
          <ModelMark key={p.id} kind={markOf(`${p.id}:`)} size={14} />
        ))}
      </span>
      <span className="lc-at-foot-t">
        {andList(tools.map((p) => toolName(p.id, p.label)))} {tools.length === 1 ? "isn't" : "aren't"} installed
      </span>
      <Pop label="Install a tool" menu align="end" width={260} triggerClass="lc-btn" triggerAttrs={{ "data-kind": "plain", "data-size": "sm" }} trigger="Install…">
        {(close) => (
          <>
            {tools.map((p) => (
              <MenuRow key={p.id} title={toolName(p.id, p.label)} note={p.install ? "In the Terminal" : (p.detail ?? "Install it yourself")} keepNote icon={<ModelMark kind={markOf(`${p.id}:`)} size={16} />} disabled={!p.install} onPick={() => (close(), p.install && bridge.runInTerminal(p.install))} />
            ))}
          </>
        )}
      </Pop>
    </div>
  );
}

/* ---------------------------------- A tool's page ---------------------------------- */

function ToolPage({ id, checks, heading, onBack }: { id: string; checks: Checks; heading: RefObject<HTMLHeadingElement | null>; onBack: () => void }) {
  const providers = useEngine((x) => x.providers);
  const settings = useEngine((x) => x.settings);
  const accounts = useEngine((x) => x.settings.accounts) ?? NONE;
  const endpoints = useEngine((x) => x.settings.endpoints) ?? NONE;
  const added = useEngine((x) => x.settings.addedAgents) ?? NONE;
  const favs = useEngine((x) => x.settings.favoriteModels) ?? NONE;
  const p = providers.find((x) => x.id === id);
  const account = accounts.find((a) => `${a.provider}.${a.id}` === id);
  const endpoint = endpoints.find((e) => `${ENDPOINT_TOOL[e.protocol]}.${e.id}` === id);
  const agent = added.find((a) => `acp.${a.id}` === id);
  const row = checks.rows.find((r) => r.tool === id);
  const busy = checks.busy[id];
  const label = toolPageLabel(id, providers, settings);
  const said = sayOf(p, row);
  const ready = Boolean(p?.available && p.signedIn !== false);
  const via = (tool: string) => providers.find((x) => x.id === tool)?.label ?? tool;
  // The same clean-up as each list's Remove had: an account's and an endpoint's favourites go with them, an endpoint's key too.
  const remove = account
    ? () => save({ accounts: accounts.filter((x) => x !== account), favoriteModels: favs.filter((r) => !r.startsWith(`${id}:`)) })
    : endpoint
      ? () => {
          save({ endpoints: endpoints.filter((x) => x !== endpoint), favoriteModels: favs.filter((r) => !r.startsWith(`${id}:`)) });
          // The endpoint goes either way; a key left behind is said, as one re-added with the same name would pick it up.
          const kept = (err: unknown) => toast.error("The endpoint is gone, but its key couldn't be removed", { description: err instanceof Error ? err.message : String(err) });
          void bridge.keychainSet(`key:${endpointKey(endpoint.id)}`, null).catch(kept);
          void rpc("keys.set", { provider: endpointKey(endpoint.id), key: null }).catch(kept);
        }
      : agent
        ? () =>
            void rpc("acp.remove", { id: agent.id })
              .then(() => toast.success(`Removed ${agent.label}`))
              .catch(fail)
        : undefined;
  // Sign in runs the tool's own sign-in in the Terminal: a tool of Liner Code's own, or another account of one, once it's found.
  const login = p?.available && p.adapter && !endpoint && !agent ? p.login : undefined;
  const v = plainVersion(p?.version);
  const line = !p
    ? "Liner Code is looking for it."
    : !p.available
      ? (p.detail ?? `Liner Code can't find it on ${os.here}.`)
      : account
        ? `Another sign-in of ${via(account.provider)}, kept apart from your own.`
        : endpoint
          ? `Models from ${hostOf(endpoint.url)}, run through ${via(ENDPOINT_TOOL[endpoint.protocol])}.`
          : agent
            ? `An agent you added${agent.from === "registry" ? " from the ACP registry" : ""}${v ? `, version ${v}` : ""}.`
            : p.id === "demo"
              ? `A scripted agent on ${os.here}, for trying Liner Code without a model or account.`
              : `${v ? `Version ${v}.` : "Installed."}${p.signedIn === false ? " Not signed in yet." : ""}${!p.adapter ? " Liner Code can't drive it yet." : ""}`;
  // Gone while its page was open (removed here or in another window): back to the list.
  const gone = !p && !account && !endpoint && !agent;
  useEffect(() => {
    if (gone) onBack();
  }, [gone]);
  return (
    <>
      <header className="lc-st-head lc-at-head">
        <HostTile>
          <ModelMark kind={markOf(`${id}:`)} size={26} />
        </HostTile>
        <span className="lc-at-head-t">
          <span className="lc-at-head-n">
            <h1 ref={heading} tabIndex={-1}>
              {label}
            </h1>
            {UNTRIED.has(id) && p?.adapter && <Tag>Beta</Tag>}
            <Pill tone={said.tone}>{said.pill}</Pill>
          </span>
          <p>{line}</p>
        </span>
        <span className="lc-at-head-c">
          {/* Signed out, its sign-in is the page's first action, as it is on its row. */}
          {login && p?.signedIn === false && (
            <button type="button" className="lc-btn" data-kind="accent" data-size="sm" title="In the Terminal" onClick={() => bridge.runInTerminal(login)}>
              Sign in
            </button>
          )}
          {p && (
            <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" disabled={Boolean(busy) || !ready} title={endpoint ? "Costs two short messages on this endpoint's key" : p.id === "demo" ? `The Demo answers on ${os.here}, for nothing` : "Costs one short message on this tool's plan or key"} onClick={() => void checks.run(3, [id])}>
              {endpoint ? "Send 2 test messages" : "Send a test message"}
            </button>
          )}
          {(login || remove) && (
            <Pop label={`More for ${label}`} menu align="end" width={220} triggerClass="lc-ib" triggerAttrs={{ title: "More" }} trigger={<I.more size={16} />}>
              {(close) => (
                <>
                  {login && <MenuRow title={p?.signedIn === false ? "Sign in" : "Sign in again"} note="In the Terminal" icon={<I.terminal size={16} />} onPick={() => (close(), bridge.runInTerminal(login))} />}
                  {remove && <MenuRow title="Remove" icon={<I.trash size={16} />} onPick={() => (close(), remove())} />}
                </>
              )}
            </Pop>
          )}
        </span>
      </header>
      {id === "antigravity" && (
        <div className="lc-st-card lc-at-note">
          <p>
            Liner Code runs Google's own <code>agy</code>, and Google's terms for Antigravity restrict third-party tools.{" "}
            <a
              href={ANTIGRAVITY_TERMS}
              onClick={(e) => {
                e.preventDefault();
                bridge.openExternal(ANTIGRAVITY_TERMS);
              }}
            >
              Google's terms
            </a>
          </p>
          <p>Your own connections reach it only at Full access, never in a side chat: it runs their tools without asking. Only connections that run as a command on {os.here} reach it at all; one at an address never does.</p>
        </div>
      )}
      {endpoint ? <EndpointModels e={endpoint} all={endpoints} p={p} /> : p && <ToolModels p={p} />}
      <Working p={p} id={id} row={row} busy={busy} onCheck={() => void checks.run(2, [id])} />
      <Technical p={p} row={row} account={account} endpoint={endpoint} agent={agent} />
    </>
  );
}

/** A model's row on a tool's page: its mark and name, and at its end whether it takes pictures, with the switch. */
function ModelLine({ mark, label, title, pics, which, onPics, children }: { mark: string; label: string; title?: string; pics?: boolean; which?: string; onPics?: (on: boolean) => void; children?: ReactNode }) {
  return (
    <Row lead={<span className="lc-st-mark"><ModelMark kind={markOf(mark)} size={16} /></span>} title={<span title={title}>{label}</span>}>
      {pics !== undefined && onPics && (
        <>
          <span className="lc-at-pics">{[pics ? "Sees pictures" : "Text only", which].filter(Boolean).join(" · ")}</span>
          <NamedSwitch name={`${label} sees pictures`} checked={pics} onCheckedChange={onPics} />
        </>
      )}
      {children}
    </Row>
  );
}

/** How many a list shows before Show all, and from how many it gets a Find field. */
const FIRST = 5;
const FINDS_FROM = 8;

/**
  A tool's models, and whether each takes pictures: yes unless you say otherwise (Settings.toolPictures, read by
  picturesOf). A model that takes none gets a frame's outline and console errors in words instead of its picture
  (agent-tools.ts wordsOnly). The models you added by id are in the list with a Remove, and a model it doesn't list is
  added here.
*/
function ToolModels({ p }: { p: ProviderInfo }) {
  const mine = useEngine((x) => x.settings.toolPictures) ?? NO_PICS;
  const custom = useEngine((x) => x.settings.customModels) ?? NONE;
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const [older, setOlder] = useState(false);
  const [adding, setAdding] = useState(false);
  const live = p.models.filter((m) => !m.legacy);
  const legacy = p.models.filter((m) => m.legacy);
  const q = query.trim().toLowerCase();
  const found = q ? live.filter((m) => `${m.label} ${m.id}`.toLowerCase().includes(q)) : live;
  const shown = q ? found : found.slice(0, FIRST);
  const rest = q ? [] : found.slice(FIRST);
  const pics = p.available && p.adapter;
  const set = (m: string, v: boolean | null) => {
    const { [toolPicturesKey(p.id, m)]: _was, ...rest } = mine;
    save({ toolPictures: v === null ? rest : { ...rest, [toolPicturesKey(p.id, m)]: v } });
  };
  const n = live.length;
  const from = p.modelsFrom === "cli" ? `${p.label} listed ${n === 1 ? "this one" : `these ${n}`}${p.modelsAt ? `, ${since(p.modelsAt)}` : ""}.` : p.modelsFrom === "builtin" ? `${p.label} couldn't list its models, so these are the ones Liner Code knows it takes.` : `Asking ${p.label} for its models.`;
  const canAdd = p.available && p.adapter && p.id !== "demo";
  const line = (m: ProviderInfo["models"][number]) => {
    const set_ = mine[toolPicturesKey(p.id, m.id)];
    const yours = m.custom ? custom.find((c) => c.provider === p.id && c.id === m.id) : undefined;
    return (
      // Switching a model on is going back to the default (null), so the switch alone sets it either way.
      <ModelLine key={m.id} mark={`${p.id}:${m.id}`} label={m.label} title={m.id} pics={pics ? (set_ ?? true) : undefined} which={yours ? "you added it" : set_ === undefined ? undefined : "you set this"} onPics={(on) => set(m.id, on ? null : false)}>
        {yours && (
          <button type="button" className="lc-ib l-focus" aria-label={`Remove ${m.label}`} title="Remove" onClick={() => save({ customModels: custom.filter((x) => x !== yours) })}>
            <I.trash size={16} />
          </button>
        )}
      </ModelLine>
    );
  };
  return (
    <Section title="Models" aside={n ? `${n} · the picker shows the ones you use` : undefined} note={from}>
      {live.length >= FINDS_FROM && (
        <div className="lc-at-find">
          <span className="lc-sb-find lc-st-find" role="search">
            <I.search size={14} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Escape" && query && (e.preventDefault(), setQuery(""))} placeholder="Find a model" aria-label={`Find a model of ${p.label}`} spellCheck={false} />
          </span>
        </div>
      )}
      <UnfoldRows className="lc-st-unrows" view={q}>{shown.map(line)}</UnfoldRows>
      <Unfold open={all && rest.length > 0} className="lc-st-unrows"><UnfoldRows className="lc-st-unrows">{rest.map(line)}</UnfoldRows></Unfold>
      {q && !found.length && <p className="lc-st-none lc-quiet">No model of {p.label} matches that.</p>}
      {!live.length && <p className="lc-st-none lc-quiet">{p.modelsFrom ? `${p.label} lists no models.` : `Asking ${p.label} for its models.`}</p>}
      <Unfold open={older} className="lc-st-unrows">{legacy.map((m) => <ModelLine key={m.id} mark={`${p.id}:${m.id}`} label={m.label} title={m.id} />)}</Unfold>
      {/* A model id you added that the tool now lists itself isn't in its models any more (api.ts withCustom), so it stays here to remove. */}
      <UnfoldRows className="lc-st-unrows">{custom
        .filter((c) => c.provider === p.id && !p.models.some((m) => m.custom && m.id === c.id))
        .map((c) => (
          <CustomModelRow key={`c:${c.id}`} c={c} note={`You added it; ${p.label} lists it now too`} />
        ))}</UnfoldRows>
      {(found.length > FIRST && !q) || legacy.length || canAdd ? (
        <div className="lc-at-foot">
          {found.length > FIRST && !q && (
            <button type="button" className="lc-linkbtn l-focus" onClick={() => setAll(!all)}>
              {all ? "Show fewer" : `Show all ${found.length}`}
            </button>
          )}
          {legacy.length > 0 && (
            <button type="button" className="lc-linkbtn l-focus" aria-expanded={older} onClick={() => setOlder(!older)}>
              {older ? "Hide the older ones" : `${legacy.length} older ${legacy.length === 1 ? "model" : "models"}`}
            </button>
          )}
          <span className="lc-grow" />
          {canAdd && !adding && (
            <button type="button" className="lc-linkbtn l-focus" onClick={() => setAdding(true)}>
              <I.plus size={14} />A model it doesn't list
            </button>
          )}
        </div>
      ) : null}
      <Unfold open={adding}><CustomModelForm p={p} onDone={() => setAdding(false)} /></Unfold>
    </Section>
  );
}

/** A model id a tool takes but doesn't list, such as a preview or a fine-tune: for this tool only. */
function CustomModelForm({ p, onDone }: { p: ProviderInfo; onDone: () => void }) {
  const mine = useEngine((x) => x.settings.customModels) ?? NONE;
  const [id, setId] = useState("");
  const [label, setLabel] = useState("");
  const clash = p.models.some((m) => m.id === id.trim());
  const add = () => {
    if (!id.trim() || clash) return;
    save({ customModels: [...mine, { provider: p.id as CustomModel["provider"], id: id.trim(), label: label.trim() || undefined }] });
    setId("");
    setLabel("");
  };
  return (
    <div className="lc-st-form lc-at-cm">
      <input className="lc-input lc-mono" ref={takeFocus} value={id} onChange={(e) => setId(e.target.value)} onKeyDown={(e) => (e.key === "Enter" ? add() : e.key === "Escape" && (e.preventDefault(), onDone()))} placeholder="Model id" aria-label="Model id" aria-invalid={clash || undefined} spellCheck={false} />
      <input className="lc-input" value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} placeholder="Name (optional)" aria-label="Name" />
      <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={onDone}>
        Done
      </button>
      <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={!id.trim() || clash} title={clash ? `${p.label} lists it already` : undefined} onClick={add}>
        Add
      </button>
    </div>
  );
}

function CustomModelRow({ c, note }: { c: CustomModel; note: string }) {
  const mine = useEngine((x) => x.settings.customModels) ?? NONE;
  return (
    <Row lead={<span className="lc-st-mark"><ModelMark kind={markOf(`${c.provider}:${c.id}`)} size={16} /></span>} title={c.label || c.id} note={<>{note} · <Mono>{c.id}</Mono></>}>
      <button type="button" className="lc-ib l-focus" aria-label={`Remove ${c.label || c.id}`} title="Remove" onClick={() => save({ customModels: mine.filter((x) => x !== c) })}>
        <I.trash size={16} />
      </button>
    </Row>
  );
}

/**
  An endpoint's models, and whether each takes pictures: what you set, or the guess from its name (PICTURE_GUESS), said
  apart, with a way back to the guesses. A model that takes none gets a frame's outline and console errors in words
  instead of its picture (agent-tools.ts wordsOnly); OpenCode is told which kind it is.
*/
function EndpointModels({ e, all, p }: { e: Endpoint; all: Endpoint[]; p?: ProviderInfo }) {
  const custom = useEngine((x) => x.settings.customModels) ?? NONE;
  const [query, setQuery] = useState("");
  const [more, setMore] = useState(false);
  const [adding, setAdding] = useState(false);
  const pid = p?.id ?? `${ENDPOINT_TOOL[e.protocol]}.${e.id}`;
  // Model ids you added for it by hand, beside the ones you gave it when you added it.
  const yours = custom.filter((c) => c.provider === pid);
  const canAdd = Boolean(p?.available && p.adapter);
  const set = (m: string, v: boolean | null) => {
    const { [m]: _was, ...rest } = e.pictures ?? {};
    const pictures = v === null ? rest : { ...rest, [m]: v };
    save({ endpoints: all.map((x) => (x === e ? { ...e, pictures: Object.keys(pictures).length ? pictures : undefined } : x)) });
  };
  // Back to the guess for every model you set: each switch sets a model, so a way back to the guesses sits under them.
  const guessAgain = () => save({ endpoints: all.map((x) => (x === e ? { ...e, pictures: undefined } : x)) });
  const q = query.trim().toLowerCase();
  const found = q ? e.models.filter((m) => m.toLowerCase().includes(q)) : e.models;
  const shown = q ? found : found.slice(0, FIRST);
  const rest = q ? [] : found.slice(FIRST);
  const line = (m: string) => {
    const mine = e.pictures?.[m];
    const guess = picturesGuess(e.protocol, m);
    return <ModelLine key={m} mark={`${pid}:${m}`} label={m} pics={mine ?? guess} which={mine === undefined ? "a guess" : "you set this"} onPics={(on) => set(m, on)} />;
  };
  const differs = e.models.some((m) => e.pictures?.[m] !== undefined && e.pictures[m] !== picturesGuess(e.protocol, m));
  return (
    <Section title="Models" aside={`${e.models.length} · the ones you gave it`} note="A model that doesn't take pictures gets a frame's outline and console errors in words instead.">
      {e.models.length >= FINDS_FROM && (
        <div className="lc-at-find">
          <span className="lc-sb-find lc-st-find" role="search">
            <I.search size={14} />
            <input value={query} onChange={(ev) => setQuery(ev.target.value)} placeholder="Find a model" aria-label={`Find a model of ${e.label}`} spellCheck={false} />
          </span>
        </div>
      )}
      {shown.map(line)}
      <Unfold open={more && rest.length > 0} className="lc-st-unrows">{rest.map(line)}</Unfold>
      <UnfoldRows className="lc-st-unrows">{yours.map((c) => (
        <ModelLine key={`c:${c.id}`} mark={`${pid}:${c.id}`} label={c.label || c.id} title={c.id} which="you added it">
          <button type="button" className="lc-ib l-focus" aria-label={`Remove ${c.label || c.id}`} title="Remove" onClick={() => save({ customModels: custom.filter((x) => x !== c) })}>
            <I.trash size={16} />
          </button>
        </ModelLine>
      ))}</UnfoldRows>
      {(found.length > FIRST && !q) || differs || (canAdd && !adding) ? (
        <div className="lc-at-foot">
          {found.length > FIRST && !q && (
            <button type="button" className="lc-linkbtn l-focus" onClick={() => setMore(!more)}>
              {more ? "Show fewer" : `Show all ${found.length}`}
            </button>
          )}
          <span className="lc-grow" />
          {differs && (
            <button type="button" className="lc-linkbtn l-focus" onClick={guessAgain}>
              <I.undo size={14} />
              Use the guesses
            </button>
          )}
          {canAdd && !adding && (
            <button type="button" className="lc-linkbtn l-focus" onClick={() => setAdding(true)}>
              <I.plus size={14} />A model it doesn't list
            </button>
          )}
        </div>
      ) : null}
      <Unfold open={adding && Boolean(p)}>{p && <CustomModelForm p={p} onDone={() => setAdding(false)} />}</Unfold>
    </Section>
  );
}

const STEP_OF: Record<ToolCheck["state"], "done" | "failed" | "skipped"> = { passed: "done", failed: "failed", skipped: "skipped" };
/** Checks whose detail is a path or a version: in Technical details when they pass, not in the plain list. */
const RAW_DETAIL = new Set(["found", "version"]);

/** One check as a row: its mark (working while its tier runs), its name, and its plain sentence. */
function CheckLine({ c, running }: { c: ToolCheck; running: boolean }) {
  return (
    <Row lead={<span className="lc-st-mark"><StepMark state={running ? "working" : STEP_OF[c.state]} live={running} size={14} label={c.state === "skipped" ? "Not checked" : undefined} tone={!running && c.state === "passed" ? "ok" : undefined} /></span>} title={c.label} note={c.state === "passed" && RAW_DETAIL.has(c.id) ? undefined : c.detail} />
  );
}
function Checking() {
  return <Row lead={<span className="lc-st-mark"><StepMark state="working" size={14} live /></span>} title="Checking" />;
}

/**
  Is it working? This tool's part of Check my tools: tier 1's checks (run as Agent tools opened), then whether it keeps to
  Read only and Manual, checked on its button (free), then a test message's result once one was sent from the page's head.
*/
function Working({ p, id, row, busy, onCheck }: { p?: ProviderInfo; id: string; row?: ToolCheckRow; busy?: CheckTier; onCheck: () => void }) {
  const checks = row?.checks ?? [];
  const of = (t: CheckTier) => checks.filter((c) => c.tier === t);
  const at = Math.max(0, ...checks.filter((c) => c.tier === 1).map((c) => c.at));
  const aside = busy === 1 ? "Checking now, for free" : at ? `Checked ${since(at)}, for free` : "Not checked yet";
  const tierRows = (t: CheckTier) => (busy === t && !of(t).length ? <Checking /> : of(t).map((c) => <CheckLine key={c.id} c={c} running={busy === t} />));
  return (
    <Section title="Is it working?" aside={aside}>
      {tierRows(1)}
      {!checks.length && busy !== 1 && <p className="lc-st-none lc-quiet">Not checked yet: press Look again on Agent tools.</p>}
      <Row lead={<span className="lc-st-mark"><I.shield size={16} /></span>} title={`Keeps to Read only and ${accessOf("ask").label}`} note={`Free: tried against a test model on ${os.here} with a dummy key. Your sign-ins, settings and sessions aren't touched.`}>
        <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={Boolean(busy) || !p?.available || id === "demo"} onClick={onCheck}>
          {busy === 2 ? "Checking" : of(2).length ? "Check again" : "Check"}
        </button>
      </Row>
      <Unfold open={of(2).length > 0 || busy === 2} className="lc-st-unfold"><div className="lc-at-sub">{tierRows(2)}</div></Unfold>
      <Unfold open={of(3).length > 0 || busy === 3} className="lc-st-unrows">
          <Row lead={<span className="lc-st-mark"><I.send size={16} /></span>} title="Test message" note={busy === 3 ? "Sending it now" : `Sent ${since(Math.max(...of(3).map((c) => c.at)))}`} />
          <div className="lc-at-sub">{tierRows(3)}</div>
      </Unfold>
    </Section>
  );
}

/** Words for how an endpoint is spoken to. */
const PROTOCOLS: { value: EndpointProtocol; label: string; note: string; url: string }[] = [
  { value: "anthropic", label: "Anthropic Messages", note: "Runs through Claude Code. DeepSeek, Kimi, GLM and MiniMax have Anthropic-compatible addresses.", url: "https://api.deepseek.com/anthropic" },
  { value: "responses", label: "OpenAI Responses", note: "Runs through Codex. OpenAI, OpenRouter, LM Studio and Ollama speak it.", url: "http://localhost:1234/v1" },
  { value: "chat", label: "OpenAI Chat Completions", note: "Runs through OpenCode: anything else OpenAI-compatible.", url: "https://api.example.com/v1" },
];

/** What only a technical reader wants, folded: the raw version, ids, paths, commands and where the models came from. */
function Technical({ p, row, account, endpoint, agent }: { p?: ProviderInfo; row?: ToolCheckRow; account?: ToolAccount; endpoint?: Endpoint; agent?: { id: string; command: string[]; from: string; registryId?: string; version?: string } }) {
  const found = row?.checks.find((c) => c.id === "found" && c.state === "passed")?.detail;
  const lines: [string, ReactNode][] = [];
  if (p?.version) lines.push(["Version", <Mono>{p.version}</Mono>]);
  if (p) lines.push(["Its id in Liner Code", <Mono>{p.id}</Mono>]);
  if (p?.detail) lines.push(["How Liner Code drives it", p.detail]);
  if (found) lines.push(["Found at", <Mono>{found}</Mono>]);
  // A tool's own sign-in command only: an account's carries its variables with their values (a router's token), so it is never drawn.
  if (p?.login && !account && !endpoint && !agent) lines.push(["Its sign-in, in a terminal", <Mono>{p.login}</Mono>]);
  if (p?.install) lines.push(["Its install command", <Mono>{p.install}</Mono>]);
  if (p && !endpoint) lines.push(["Its model list", p.modelsFrom === "cli" ? `Read from ${p.label}${p.modelsAt ? `, ${since(p.modelsAt)}` : ""}${p.models.some((m) => m.legacy) ? `; ${p.models.filter((m) => m.legacy).length} older` : ""}` : p.modelsFrom === "builtin" ? "Liner Code's own list: the tool couldn't give one" : "Not read yet"]);
  if (endpoint) {
    lines.push(["Address", <Mono>{endpoint.url}</Mono>]);
    lines.push(["Speaks", <>{PROTOCOLS.find((x) => x.value === endpoint.protocol)?.label} <Mono>{endpoint.protocol}</Mono></>]);
  }
  if (account) {
    if (account.home) lines.push([`Config folder (${ACCOUNT_HOME[account.provider] ?? "home"})`, <Mono>{account.home}</Mono>]);
    if (account.env) lines.push(["Variables", <Mono>{Object.keys(account.env).join(" ")}</Mono>]);
    if (account.binary) lines.push(["Its own copy", <Mono>{account.binary}</Mono>]);
  }
  if (agent) {
    lines.push(["Command", <Mono>{agent.command.join(" ")}</Mono>]);
    lines.push(["From", agent.from === "registry" ? <>The ACP registry <Mono>{[agent.registryId, agent.version].filter(Boolean).join(" ")}</Mono></> : "A command of your own"]);
  }
  if (!lines.length) return null;
  return (
    <div className="lc-st-card lc-at-tech">
      <Fold title="Technical details" value={p?.version ?? endpoint?.protocol}>
        {lines.map(([k, v]) => (
          <Row key={k} title={k} note={v} />
        ))}
      </Fold>
    </div>
  );
}

/* ---------------------------------- AI pictures ---------------------------------- */

/** PicturesSettings draws its own group: here under a name of its own, as the page's title already says AI pictures. */
const PicturesGroup = (props: { title: string; note?: ReactNode; end?: ReactNode; children: ReactNode }) => <Section {...props} title="Models that draw them" />;

function PicturesPage({ heading }: { heading: RefObject<HTMLHeadingElement | null> }) {
  return (
    <>
      <header className="lc-st-head lc-at-head">
        <HostTile>
          <I.sparkle size={22} />
        </HostTile>
        <span className="lc-at-head-t">
          <span className="lc-at-head-n">
            <h1 ref={heading} tabIndex={-1}>
              AI pictures
            </h1>
          </span>
        </span>
      </header>
      <Suspense fallback={null}>
        <PicturesSettings Group={PicturesGroup} Field={Row} />
      </Suspense>
    </>
  );
}

/* ---------------------------------- Billing and keys ---------------------------------- */

function BillingAndKeys() {
  const keys = useEngine((x) => x.keys);
  const s = useEngine((x) => x.settings);
  const [keyFor, setKeyFor] = useState<string | null>(null);
  const [keyVal, setKeyVal] = useState("");
  const saveKey = async (id: string, key: string | null) => {
    try {
      await bridge.keychainSet(`key:${id}`, key);
      await rpc("keys.set", { provider: id, key });
      // With its key gone Claude Code bills to the plan anyway: the switch says so rather than sitting on a choice it can't take.
      if (id === "anthropic" && !key && s.claudeBilling === "key") save({ claudeBilling: "plan" });
      setKeyFor(null);
      setKeyVal("");
      toast.success(key ? `Key saved in ${os.keyStore()}` : "Key removed");
    } catch (e) {
      fail(e);
    }
  };
  return (
    <Section title="Billing and keys" aside={`Keys stay in ${os.keyStore(`your ${os.machine}'s keychain`)}`} note="The engine only holds them in memory.">
      <Row title="Claude Code bills to" note={keys.includes("anthropic") ? "Your plan through Claude Code's own sign-in, or the Anthropic key you added" : "Anthropic asks apps built on its Agent SDK to use an API key: add one below"}>
        <Segmented
          size="sm"
          value={s.claudeBilling}
          onValueChange={(claudeBilling) => save({ claudeBilling })}
          options={[
            { value: "plan", label: "Your Claude plan" },
            { value: "key", label: "API key", disabled: !keys.includes("anthropic") },
          ]}
          aria-label="Claude billing"
        />
      </Row>
      {(["anthropic", "openai"] as const).map((id) => (
        <Row key={id} title={id === "anthropic" ? "Anthropic key" : "OpenAI key"} note={id === "anthropic" ? "Used by Claude Code when it bills to the key" : "Used by Codex"}>
          {keyFor !== id && <Pill>{keys.includes(id) ? "Saved" : "Not set"}</Pill>}
          {keyFor === id ? (
            <span className="lc-keyin">
              <span className="lc-keyin-f">
                <I.lock size={12} />
                <input autoFocus type="password" value={keyVal} onChange={(e) => setKeyVal(e.target.value)} onKeyDown={(e) => (e.key === "Enter" && keyVal.trim() ? void saveKey(id, keyVal.trim()) : e.key === "Escape" && setKeyFor(null))} placeholder="Paste the key" aria-label="Key" />
              </span>
              {/* A way out you can see, beside the Escape that does the same. */}
              <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => setKeyFor(null)}>
                Cancel
              </button>
              <button type="button" className="lc-btn" data-kind="accent" data-size="sm" disabled={!keyVal.trim()} onClick={() => keyVal.trim() && void saveKey(id, keyVal.trim())}>
                Save
              </button>
            </span>
          ) : keys.includes(id) ? (
            <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => void saveKey(id, null)}>
              Remove
            </button>
          ) : (
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => (setKeyFor(id), setKeyVal(""))}>
              Add key
            </button>
          )}
        </Row>
      ))}
      <Voucher />
    </Section>
  );
}

/* A voucher from Liner Code's site: while it's good, its one model is in the picker, under Promo. */
function Voucher() {
  const on = useEngine((x) => x.settings.voucher) ?? false;
  const tool = useEngine((x) => x.providers.find((p) => p.id === `${ENDPOINT_TOOL[VOUCHER.protocol]}.${VOUCHER.id}`));
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const redeem = async (c: string | null) => {
    setBusy(true);
    try {
      // The site checks the code first; only a good one is kept, like a key.
      await rpc("voucher.redeem", { code: c });
      await bridge.keychainSet(`key:${endpointKey(VOUCHER.id)}`, c);
      setOpen(false);
      setCode("");
      if (c) toast.success("Voucher redeemed", { description: "DeepSeek V4.1 Flash is in the model picker, under Promo." });
      else toast("Voucher removed");
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const note = !on ? "A code for a model on the house" : tool && !tool.available ? "DeepSeek V4.1 Flash runs through OpenCode: install it above to use it" : "DeepSeek V4.1 Flash, under Promo in the model picker. Its 5-hour and weekly limits show with your others.";
  return (
    <Row title="Voucher" note={note}>
      {open ? (
        <span className="lc-keyin">
          <span className="lc-keyin-f">
            <I.lock size={12} />
            <input autoFocus value={code} disabled={busy} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => (e.key === "Enter" && code.trim() ? void redeem(code.trim()) : e.key === "Escape" && setOpen(false))} placeholder="Type the code" aria-label="Voucher" autoComplete="off" spellCheck={false} />
          </span>
          <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" disabled={busy} onClick={() => setOpen(false)}>
            Cancel
          </button>
          <button type="button" className="lc-btn" data-kind="accent" data-size="sm" disabled={busy || !code.trim()} onClick={() => void redeem(code.trim())}>
            Redeem
          </button>
        </span>
      ) : on ? (
        <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" disabled={busy} onClick={() => void redeem(null)}>
          Remove
        </button>
      ) : (
        <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => setOpen(true)}>
          Redeem
        </button>
      )}
    </Row>
  );
}

/* ---------------------------------- Adding ---------------------------------- */

/* Other accounts of a tool: its own config folder, variables and copy of the binary. */
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24);
function envOf(text: string) {
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return out;
}

function AccountForm({ tools, taken, onDone }: { tools: ProviderInfo[]; taken: ToolAccount[]; onDone: () => void }) {
  const [tool, setTool] = useState<string>(tools.find((p) => p.available)?.id ?? "claude");
  const [label, setLabel] = useState("");
  const [home, setHome] = useState("");
  const [vars, setVars] = useState("");
  const [binary, setBinary] = useState("");
  const homeVar = ACCOUNT_HOME[tool as BuiltinProvider];
  const id = slug(label);
  const clash = taken.some((a) => a.provider === tool && a.id === id);
  const suggested = `~/.${tool}-${id || "work"}`;
  const add = () => {
    if (!id || clash) return;
    const account: ToolAccount = { id, provider: tool as BuiltinProvider, label: label.trim(), home: homeVar ? home.trim() || suggested : undefined, env: Object.keys(envOf(vars)).length ? envOf(vars) : undefined, binary: binary.trim() || undefined };
    save({ accounts: [...taken, account] });
    toast.success(`Added ${label.trim()}`, { description: "Sign in to it from its page, once Liner Code finds it." });
    onDone();
  };
  return (
    <div className="lc-st-form">
      <div className="lc-st-form-g">
        <label>
          <span>Tool</span>
          <Select name="Tool" options={tools.map((p) => ({ value: p.id, label: p.label }))} value={tool} onValueChange={setTool} placeholder="Tool" />
        </label>
        <label>
          <span>Name</span>
          <input className="lc-input" ref={takeFocus} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Work" aria-invalid={clash || undefined} />
        </label>
        {homeVar && (
          <label className="lc-st-form-w">
            <span>Config folder ({homeVar})</span>
            <input className="lc-input lc-mono" value={home} onChange={(e) => setHome(e.target.value)} placeholder={suggested} spellCheck={false} />
          </label>
        )}
        <label className="lc-st-form-w">
          <span>Variables, one a line</span>
          <textarea className="lc-input lc-mono" rows={2} value={vars} onChange={(e) => setVars(e.target.value)} placeholder={tool === "claude" ? "ANTHROPIC_BASE_URL=https://openrouter.ai/api" : "NAME=value"} spellCheck={false} />
        </label>
        <label className="lc-st-form-w">
          <span>Its own copy of the tool (optional)</span>
          <input className="lc-input lc-mono" value={binary} onChange={(e) => setBinary(e.target.value)} placeholder="The one on your PATH" spellCheck={false} />
        </label>
      </div>
      <p className="lc-quiet lc-st-form-n">{clash ? `There's already a ${label.trim()} account for this tool.` : "Variables are kept in Liner Code's settings file. For a secret, use the tool's own sign-in where it has one."}</p>
      <div className="lc-st-form-f">
        <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={onDone}>
          Cancel
        </button>
        <button type="button" className="lc-btn" data-kind="accent" data-size="sm" disabled={!id || clash} onClick={add}>
          Add account
        </button>
      </div>
    </div>
  );
}

/*
  API endpoints: an Anthropic- or OpenAI-compatible service and the models you use from it, run through the tool that
  speaks its protocol (engine/src/providers/endpoint.ts). Its key goes to the keychain like the others.
*/
function EndpointForm({ taken, onDone }: { taken: Endpoint[]; onDone: () => void }) {
  const [service, setService] = useState<string>("other");
  const [label, setLabel] = useState("");
  const [protocol, setProtocol] = useState<EndpointProtocol>("anthropic");
  const [url, setUrl] = useState("");
  const known = SERVICES.find((x) => x.id === service);
  // A service fills in what it is; its name too, unless you've written your own.
  const pickService = (id: string) => {
    const s = SERVICES.find((x) => x.id === id);
    setService(id);
    setFound(null);
    if (!s) return;
    if (!label.trim() || SERVICES.some((x) => x.label === label.trim())) setLabel(s.label);
    setProtocol(s.protocol);
    setUrl(s.url);
    // A service that names its models fills them in, unless you've typed your own.
    if (!models.trim() || SERVICES.some((x) => x.models?.join("\n") === models.trim())) setModels(s.models?.join("\n") ?? "");
  };
  const [key, setKey] = useState("");
  const [models, setModels] = useState("");
  const [found, setFound] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<"find" | "add" | null>(null);
  const id = `api-${slug(label)}`;
  const clash = taken.some((e) => e.id === id);
  const list = [...new Set(models.split(/[\s,]+/).map((m) => m.trim()).filter(Boolean))];
  const proto = PROTOCOLS.find((p) => p.value === protocol)!;
  const find = async () => {
    setBusy("find");
    try {
      const ids = await rpc("endpoint.models", { url: url.trim(), protocol, key: key.trim() || undefined });
      setFound(ids);
      if (!ids.length) toast("It listed no models", { description: "Type the ones you use." });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };
  const pick = (m: string) => setModels((list.includes(m) ? list.filter((x) => x !== m) : [...list, m]).join("\n"));
  const add = async () => {
    if (!slug(label) || clash || !url.trim() || !list.length) return;
    setBusy("add");
    try {
      if (key.trim()) {
        await bridge.keychainSet(`key:${endpointKey(id)}`, key.trim());
        await rpc("keys.set", { provider: endpointKey(id), key: key.trim() });
      }
      await rpc("settings.save", { endpoints: [...taken, { id, label: label.trim(), url: url.trim(), protocol, models: list }] });
      toast.success(`Added ${label.trim()}`, { description: `Its models are in the model picker, through ${proto.note.split(".")[0].replace("Runs through ", "")}.` });
      onDone();
    } catch (e) {
      fail(e);
      setBusy(null);
    }
  };
  return (
    <div className="lc-st-form">
      <div className="lc-st-form-g">
        <label className="lc-st-form-w">
          <span>Service</span>
          <Select
            name="Service"
            options={[...SERVICES.map((s) => ({ value: s.id, label: s.label, hint: s.local ? "no key" : new URL(s.url).host, group: groupOf(s) })), { value: "other", label: "Another service", hint: "its address and protocol", group: "Anything else" }]}
            value={service}
            onValueChange={pickService}
            placeholder="Pick a service"
          />
        </label>
        <label>
          <span>Name</span>
          <input className="lc-input" ref={takeFocus} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="DeepSeek" aria-invalid={clash || undefined} />
        </label>
        <label>
          <span>Speaks</span>
          <Select name="Speaks" options={PROTOCOLS.map((p) => ({ value: p.value, label: p.label }))} value={protocol} onValueChange={(v) => setProtocol(v as EndpointProtocol)} placeholder="Protocol" />
        </label>
        <p className="lc-st-form-w lc-quiet" style={{ margin: 0, fontSize: 12 }}>
          {proto.note}
        </p>
        <label className="lc-st-form-w">
          <span>Address</span>
          <input className="lc-input lc-mono" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={proto.url} spellCheck={false} />
        </label>
        <label className="lc-st-form-w">
          <span>
            Key {known?.local ? "(none needed)" : `(none for one on ${os.here})`}
            {known?.keys && (
              <>
                {" · "}
                <a
                  href={known.keys}
                  onClick={(e) => {
                    e.preventDefault();
                    bridge.openExternal(known.keys!);
                  }}
                >
                  Get a key
                </a>
              </>
            )}
          </span>
          <input className="lc-input lc-mono" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={known?.local ? "None needed" : `Kept in ${os.keyStore()}`} autoComplete="off" />
        </label>
        <label className="lc-st-form-w">
          <span>Models, one a line</span>
          <textarea className="lc-input lc-mono" rows={2} value={models} onChange={(e) => setModels(e.target.value)} placeholder="Its model ids, as its docs give them" spellCheck={false} />
        </label>
        <Unfold open={Boolean(found?.length)} className="lc-st-form-w">
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }} role="group" aria-label="Models it lists">
            {found?.slice(0, 40).map((m) => (
              // Picked is the pressed plate, not ink: ink is the form's one action, Add endpoint.
              <button key={m} type="button" className="lc-btn lc-st-pick" data-kind="plain" data-size="sm" aria-pressed={list.includes(m)} onClick={() => pick(m)}>
                {m}
              </button>
            ))}
          </div>
        </Unfold>
      </div>
      <p className="lc-quiet lc-st-form-n">{clash ? `There's already an endpoint called ${label.trim()}.` : `Its key goes to ${os.keyStore()}, and only to the tool's process when a session runs on it.`}</p>
      <div className="lc-st-form-f">
        <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" disabled={!url.trim() || busy !== null} onClick={() => void find()}>
          {busy === "find" ? "Asking it" : "Find its models"}
        </button>
        <span className="lc-grow" />
        <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={onDone}>
          Cancel
        </button>
        <button type="button" className="lc-btn" data-kind="accent" data-size="sm" disabled={!slug(label) || clash || !url.trim() || !list.length || busy !== null} onClick={() => void add()}>
          Add endpoint
        </button>
      </div>
    </div>
  );
}

function Registry({ onDone }: { onDone: () => void }) {
  const [list, setList] = useState<RegistryAgent[] | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [own, setOwn] = useState(false);
  const [label, setLabel] = useState("");
  const [command, setCommand] = useState("");
  // One add at a time, whatever starts it: the engine checks the tools for seconds, and an Enter pressed again meanwhile
  // would save the same command a second time under a new id (gemini, gemini-2).
  const adding = useRef(false);
  const load = (force = false) =>
    void rpc("acp.registry", { force })
      .then((r) => (setList(r.agents), setError(r.error)))
      .catch((e) => (setList([]), setError(e instanceof Error ? e.message : String(e))));
  useEffect(() => load(), []);
  const add = async (params: { registryId: string } | { label: string; command: string }) => {
    if (adding.current) return;
    adding.current = true;
    setBusy("registryId" in params ? params.registryId : "own");
    try {
      const a = await rpc("acp.add", params);
      toast.success(`Added ${a.label}`, { description: "It's in the model picker now." });
      onDone();
    } catch (e) {
      fail(e);
      adding.current = false;
      setBusy(null);
    }
  };
  const q = query.trim().toLowerCase();
  const shown = (list ?? []).filter((a) => !q || `${a.name} ${a.description} ${a.id}`.toLowerCase().includes(q));
  if (own)
    return (
      <div className="lc-reg">
        <div className="lc-reg-h">
          <b>A command of your own</b>
          <span className="lc-quiet">It must speak ACP on stdio.</span>
        </div>
        <div className="lc-st-form-g lc-reg-own">
          <label>
            <span>Name</span>
            <input className="lc-input" autoFocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder="My agent" />
          </label>
          <label className="lc-st-form-w">
            <span>Command</span>
            <input className="lc-input lc-mono" value={command} onChange={(e) => setCommand(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.repeat && command.trim() && void add({ label, command })} placeholder="gemini --acp" spellCheck={false} />
          </label>
        </div>
        <div className="lc-st-form-f">
          <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => setOwn(false)}>
            Back to the registry
          </button>
          <button type="button" className="lc-btn" data-kind="accent" data-size="sm" disabled={!command.trim() || busy !== null} onClick={() => void add({ label, command })}>
            {busy ? "Adding" : "Add"}
          </button>
        </div>
      </div>
    );
  return (
    <div className="lc-reg">
      <div className="lc-mp-find lc-reg-find">
        <I.search size={14} />
        <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={list ? `Find among ${list.length} agents` : "Reading the ACP registry"} aria-label="Find an agent" spellCheck={false} />
      </div>
      <div className="lc-reg-list" role="list">
        {!list && <p className="l-shimmer lc-reg-none">Reading the ACP registry</p>}
        {list && !shown.length && <p className="lc-quiet lc-reg-none">{error ? `Couldn't read the registry: ${error}` : "No agent matches that."}</p>}
        {shown.map((a) => (
          <div key={a.id} className="lc-reg-row" role="listitem" data-off={!a.runnable || undefined}>
            <span className="lc-reg-t">
              <b>
                {a.name} <span className="lc-quiet l-num">{a.version}</span>
              </b>
              <small title={a.description}>{a.description}</small>
            </span>
            {a.added ? (
              <span className="lc-quiet lc-reg-tag">Added</span>
            ) : !a.runnable ? (
              <span className="lc-quiet lc-reg-tag" title={a.how === "uvx" ? `Install uv (${os.windows ? "winget install astral-sh.uv" : "brew install uv"}) to run it` : a.how === "npx" ? "Install Node.js to run it" : `There's no build for ${os.here}`}>
                {a.how === "binary" ? `Not for ${os.here}` : `Needs ${a.how}`}
              </span>
            ) : (
              <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={busy !== null} title={a.how === "binary" ? `Downloads it for ${os.here} and checks it` : `Runs through ${a.how}`} onClick={() => void add({ registryId: a.id })}>
                {busy === a.id ? (a.how === "binary" ? "Downloading" : "Adding") : "Add"}
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="lc-reg-f">
        <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => setOwn(true)}>
          <I.terminal size={12} />A command of your own
        </button>
        <span className="lc-grow" />
        <LookAgain looking={!list} title="Read the registry again" onLook={() => (setList(null), load(true))} />
      </div>
    </div>
  );
}
