/*
  Settings › Agent tools: a row for each tool with how it stands, which opens the tool's own page, a button for one that waits (Sign in, Install),
  the accounts, endpoints and agents you added, and the two looks at them all; under them the ways to add more, each a page inside, and what is paid
  with which key. A tool's page: its sign-in (an API service's key) and test message, its models (with the pictures switch each), whether it works (Check my tools,
  this tool's part of it), and what only a technical reader wants: its version, path, commands and ids.
*/
import { Suspense, lazy, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import type { BuiltinProvider, CheckTier, CustomModel, EffortInfo, Endpoint, EndpointProtocol, ProviderInfo, RegistryAgent, Settings as EngineSettings, ToolAccount, ToolCheck, ToolCheckRow, ToolLimits } from "@contracts";
import { ACCOUNT_HOME, accountId, ENDPOINT_TOOL, endpointKey, hostedName, hostedNames, isEndpoint, LINER_CLI_ID, LINER_CLI_PROVIDER, picturesGuess, toolPicturesKey, VOUCHER } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "../bridge";
import { getState, rpc, useEngine } from "../engine";
import { tr } from "../lang.ts";
import { I, ModelMark, StepMark } from "../icons";
import { accessOf, makerName, markOf, plural, since } from "../model";
import * as os from "../os";
import { Select } from "../Select";
import { SERVICES } from "../services";
import { LookAgain, NamedSwitch, takeFocus, Unfold, UnfoldRows, useConfirm } from "../ui";
import { ActionRow, FactRow, HostTile, Mono, OpenRow, Row, SearchIn, Section, SettingChoice, SettingSwitch, SmallButton, Tag } from "./parts";
import { endpointSaver } from "./endpoint-saves.ts";
import { FindField } from "./FindField";
import { checkedSince, sinceKey } from "./key-checks.ts";
import { FINDS_FROM, levelsLine, ModelScan, useScan, type Scan } from "./ModelScan";
import { stillAsked, withAsked } from "./model-picks.ts";
import { ACCOUNT_PAGE, AGENT_PAGE, LOOSE_PAGE, MODEL_PAGE } from "./places";
import { andList, inToolOrder, toolName } from "./tools";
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

/** Changes the endpoints you have, or one of them, as they are when its turn to be saved comes (endpoint-saves.ts). */
const changeEndpoints = endpointSaver(() => getState().settings, (endpoints) => rpc("settings.save", { endpoints }));
const changeEndpoint = (id: string, to: (e: Endpoint) => Partial<Endpoint>) => changeEndpoints((all) => all.map((x) => (x.id === id ? { ...x, ...to(x) } : x)));
/** An endpoint's key: kept in the keychain, and told to the engine, which asks with it from then on. */
const keepKey = async (id: string, key: string) => {
  await bridge.keychainSet(`key:${endpointKey(id)}`, key);
  await rpc("keys.set", { provider: endpointKey(id), key });
};
const NO_PICS: Record<string, boolean> = {};
/** Tools with a driver that hasn't been run against the real tool yet. */
const UNTRIED = new Set(["cursor", "grok", "antigravity"]);
/** Where Google says how Antigravity may be used, which the tool's page points to. */
const ANTIGRAVITY_TERMS = "https://antigravity.google/terms";
/** The models a tool listed, as its list shows them: its "default" stands for one of them, so it isn't counted. */
const listed = (p: ProviderInfo) => p.models.filter((m) => !m.legacy && m.id !== "default");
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

/** A tool that isn't on this computer: the engine didn't find it, or it has gone since, as the check of it says. */
const isMissing = (p: ProviderInfo | undefined, row: ToolCheckRow | undefined) => Boolean(p && (!p.available || row?.checks.some((c) => c.id === "found" && c.state === "failed")));
/** How a tool stands, said once for its row and its page: one plain line, in full when it says what is wrong. */
type Said = { line: string; bad?: boolean };
function sayOf(p: ProviderInfo | undefined, row: ToolCheckRow | undefined, plan?: string, keyed?: boolean): Said {
  if (!p) return { line: "Looking for it." };
  // An API service isn't on this computer or off it: what may be missing is the tool its models run through, or its key.
  if (isEndpoint(p.id) && isMissing(p, row)) return { line: p.through === "liner-cli" ? "Needs Liner Code Cli." : "Needs OpenCode." };
  // A new key is being tried: what was said of the old one no longer holds, and nothing is known of this one yet.
  if (keyed) return { line: "Checking its key." };
  if (isEndpoint(p.id) && p.signedIn === false) return { line: "Waiting for its key." };
  if (isMissing(p, row)) return { line: `Not on ${os.here}.` };
  if (!p.adapter) return { line: "Liner Code can’t drive it yet." };
  if (p.id === LINER_CLI_PROVIDER && !p.added && !p.models.length) return { line: getState().settings.endpoints?.length ? "Ready. Runs your API models." : "Installed. Add a model from an API key next." };
  if (p.signedIn === false) return { line: "Signed out." };
  // A check that failed last time it ran: its own plain sentence says what to do.
  const bad = row?.checks.find((c) => c.state === "failed");
  if (bad) return { line: bad.detail ?? bad.label, bad: true };
  if (p.id === "demo") return { line: "Ready. Scripted, no account." };
  return { line: plan ? `Ready, on your ${plan} plan.` : `Ready. ${modelsLine(p)}.` };
}
/** A tool's plan by its own name for it, as its limits say ("Max"). */
const planOf = (id: string, limits: ToolLimits[]) => limits.find((l) => l.provider === id && l.plan && !l.models)?.plan?.replace(/^./, (c) => c.toUpperCase());

/*
  Check my tools (engine/src/doctor.ts): is each tool there, does it work, and does it still do what Liner Code tells it.
  Tier 1 runs when Agent tools opens and on Look again; tier 2 (does it obey Read only and Manual) on its button, a few
  seconds a tool, free; tier 3 only from a tool's own button, which says what it spends. Results live in the engine's
  memory, so they're still here when you come back to the page in this run. Held by the place, so a tool's page and the
  list read the same results and the same running state.
*/
type Checks = { rows: ToolCheckRow[]; busy: Record<string, CheckTier>; run: (tier: CheckTier, tools: string[]) => Promise<void>; /** Checks a service again, whose key was just saved. */ keyed: (id: string) => Promise<void>; /** The services whose new key is being tried. */ trying: string[]; ids: string[] };
/** When each service's key was last saved in this window, by its tool's id: an answer from before that is of another key, whenever it comes. */
const keyedAt = new Map<string, number>();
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
      for (const r of got) by.set(r.tool, sinceKey(r, keyedAt.get(r.tool)));
      return [...by.values()];
    });
  const [trying, setTrying] = useState<string[]>([]);
  const here = useRef(true);
  useEffect(() => ((here.current = true), () => void (here.current = false)), []);
  const keyed = async (id: string) => {
    const at = Date.now();
    keyedAt.set(id, at);
    // What the old key was told goes at once; the rest of the row stays.
    setRows((had) => had.map((r) => (r.tool === id ? sinceKey(r, at) : r)));
    setTrying((was) => [...new Set([...was, id])]);
    setBusy((b) => ({ ...b, [id]: 1 }));
    // Another key saved meanwhile is the one that counts: the end of this is then its own to say.
    const still = () => here.current && keyedAt.get(id) === at;
    try {
      const got = await checkedSince(at, () => rpc("tools.check", { tool: id as ProviderInfo["id"], tier: 1 }), still);
      if (got) merge(got);
    } catch (e) {
      if (still()) fail(e);
    }
    if (!still()) return;
    setTrying((was) => was.filter((x) => x !== id));
    setBusy(({ [id]: _was, ...rest }) => rest);
  };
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
  // Drawn for a search, not opened: it says what was checked before and starts nothing.
  const search = Boolean(useContext(SearchIn));
  useEffect(() => {
    void rpc("tools.checked", {})
      .then(merge)
      .catch(() => {});
    if (ids.length && !search) void run(1, ids);
    // Once the place opens, and again when the tools found change (one added or removed).
  }, [key]);
  // Liner Code Cli installed or removed: its tool was listed all along, so the change above doesn't see it. The engine has checked it by then.
  const cli = useSyncExternalStore(cliBusy.hear, cliBusy.get);
  useEffect(() => {
    if (!cli) void rpc("tools.checked", {}).then(merge, () => {});
  }, [cli]);
  return { rows, busy, run, keyed, trying, ids };
}

/**
  Settings › Agent tools: the list, or one tool's page when `open` names it (a provider's id, or PICTURES_PAGE). The
  shell holds which is open, so the crumbs can go back and a change of place shuts it; `heading` is the page's title,
  which a tool's page draws itself.
*/
export function AgentToolsPlace({ open, onOpen, heading }: { open: string | null; onOpen: (id: string | null) => void; heading: RefObject<HTMLHeadingElement | null> }) {
  const checks = useChecks();
  if (open === PICTURES_PAGE) return <PicturesPage heading={heading} />;
  if (open === MODEL_PAGE) return <ModelPage onDone={() => onOpen(null)} />;
  if (open === ACCOUNT_PAGE) return <AccountPage onDone={() => onOpen(null)} />;
  if (open === AGENT_PAGE) return <AgentPage onDone={() => onOpen(null)} />;
  if (open === LOOSE_PAGE) return <LoosePage />;
  if (open) return <ToolPage key={open} id={open} checks={checks} heading={heading} onBack={() => onOpen(null)} />;
  return <ToolList checks={checks} onOpen={onOpen} />;
}

/* ---------------------------------- The list ---------------------------------- */

/** Models you added for a tool that isn't here any more, or can't be driven: they still have to be removable. */
const looseOf = (custom: CustomModel[], providers: ProviderInfo[]) => custom.filter((c) => !providers.some((p) => p.id === c.provider && p.available && p.adapter));

function ToolList({ checks, onOpen }: { checks: Checks; onOpen: (id: string) => void }) {
  const providers = useEngine((x) => x.providers);
  const limits = useEngine((x) => x.limits);
  const showDemo = useEngine((x) => x.settings.showDemo === true);
  const accounts = useEngine((x) => x.settings.accounts) ?? NONE;
  const endpoints = useEngine((x) => x.settings.endpoints) ?? NONE;
  const added = useEngine((x) => x.settings.addedAgents) ?? NONE;
  const pictures = useEngine((x) => x.settings.pictures) ?? NONE;
  const custom = useEngine((x) => x.settings.customModels) ?? NONE;
  const [looking, setLooking] = useState(false);
  const rowOf = (id: string) => checks.rows.find((r) => r.tool === id);
  // The tools Liner Code knows of itself, the Demo too once you've turned it on; accounts, endpoints and added agents (ids with a dot) are yours.
  const builtins = providers.filter((p) => (!p.id.includes(".") || isOwnCli(p.id, added)) && (p.id !== "demo" || showDemo));
  const here = builtins.filter((p) => !isMissing(p, rowOf(p.id)));
  const missing = inToolOrder(builtins.filter((p) => isMissing(p, rowOf(p.id))));
  const yours = [
    ...accounts.map((a) => ({ id: `${a.provider}.${a.id}`, label: a.label, what: "account", signs: true })),
    ...endpoints.map((e) => ({ id: `${ENDPOINT_TOOL[e.protocol]}.${e.id}`, label: e.label, what: "endpoint", signs: false })),
    ...added.map((a) => ({ id: `acp.${a.id}`, label: a.label, what: "agent", signs: false })),
  ];
  const busyOn = (t: CheckTier) => Object.values(checks.busy).includes(t);
  // Look again: look for the tools again (a new install, a sign-in made in the Terminal), then check every one of them. It is
  // named as every other place's look is (Code hosts, Maintenance, Setup); "Check" is a test of the levels.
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
  const loose = looseOf(custom, providers).length;
  return (
    <>
      <Section title={`On ${os.here}`} anchor="here">
        {here.map((p) => (
          <ToolRow key={p.id} p={p} label={p.label} beta={UNTRIED.has(p.id) && p.adapter} said={sayOf(p, rowOf(p.id), planOf(p.id, limits))} onOpen={() => onOpen(p.id)} />
        ))}
        {yours.map((y) => {
          const p = providers.find((x) => x.id === y.id);
          return <ToolRow key={y.id} p={p} id={y.id} label={p?.label ?? y.label} words={`added by you ${y.what}`} said={sayOf(p, rowOf(y.id), planOf(y.id, limits), checks.trying.includes(y.id))} noSignIn={!y.signs} onOpen={() => onOpen(y.id)} />;
        })}
        {missing.map((p) => (
          <ToolRow key={p.id} p={p} label={toolName(p.id, p.label)} words="not installed install a tool" said={{ line: isOwnCli(p.id, added) ? "Runs on your API endpoints." : `Not on ${os.here}.` }} own={isOwnCli(p.id, added)} install={p.install} onOpen={() => onOpen(p.id)} />
        ))}
        {loose > 0 && <OpenRow title="Models without their tool" note="They come back if it does." to={LOOSE_PAGE} value={loose} onOpen={() => onOpen(LOOSE_PAGE)} />}
        <ActionRow title="Look again" note="Finds new tools and checks them." words="refresh status" action={looking || busyOn(1) ? "Looking" : "Look"} disabled={looking || busyOn(1)} onAct={() => void again()} />
        <ActionRow title="Check the levels" note={`Do they keep to Read only and ${accessOf("ask").label}? Free.`} words="obey doctor test" action={busyOn(2) ? "Checking" : "Check"} disabled={busyOn(2) || !checks.ids.length} onAct={() => void checks.run(2, checks.ids)} />
      </Section>
      <Section title="Add more" anchor="add">
        <ActionRow lead={<I.globe size={18} />} title="Model from an API key" note={`DeepSeek, OpenRouter, or Ollama ${os.windows ? "on this PC" : "on this Mac"}.`} words="endpoint kimi glm minimax lm studio" action="Add" onAct={() => onOpen(MODEL_PAGE)} />
        <ActionRow lead={<I.agents size={18} />} title="Another account" note="Work and personal, side by side." words="second sign-in router" action="Add" onAct={() => onOpen(ACCOUNT_PAGE)} />
        <ActionRow lead={<I.blocks size={18} />} title="Another agent" note="Gemini CLI, Goose, or your own." words="acp registry amp command" action="Add" onAct={() => onOpen(AGENT_PAGE)} />
        <OpenRow lead={<I.sparkle size={18} />} title="AI pictures" note="Draws for Liner Design." to={PICTURES_PAGE} value={pictures.length ? some(pictures.map((x) => x.label || x.model), 1) : providers.some((p) => p.id === "codex" && p.available && p.signedIn) ? "ChatGPT" : "Off"} onOpen={() => onOpen(PICTURES_PAGE)} />
      </Section>
      <Keys />
    </>
  );
}

const ToolMark = ({ id }: { id: string }) => <ModelMark kind={markOf(`${id}:`)} size={18} />;

/** A tool's row: its mark, its name and how it stands in one line (its page says all of it), and a button only while it waits for one: Sign in, or Install. A press on the row opens its page. */
function ToolRow({ p, id, label, beta, words, said, install, own, noSignIn, onOpen }: { p?: ProviderInfo; id?: string; label: string; beta?: boolean; words?: string; said: Said; install?: string; /** Liner Code installs it itself. */ own?: boolean; noSignIn?: boolean; onOpen: () => void }) {
  // An added agent's or an endpoint's `login` is no sign-in (an agent's is its run command), so only a tool's own, or an account's, shows here, as on its page.
  const signIn = !noSignIn && !install && p?.available && p.adapter && p.signedIn === false && p.login;
  return (
    <Row lead={<ToolMark id={p?.id ?? id ?? "other"} />} title={<>{label}{beta && <> <Tag>Beta</Tag></>}</>} note={said.bad ? <span className="lc-at-bad" title={said.line}>{said.line}</span> : said.line} words={words}>
      {signIn && (
        <SmallButton label={`Sign in to ${label}, in the Terminal`} onClick={() => bridge.runInTerminal(signIn)}>
          Sign in
        </SmallButton>
      )}
      {own && <InstallCli />}
      {install && (
        <SmallButton label={`Install ${label}, in the Terminal`} onClick={() => bridge.runInTerminal(install)}>
          Install
        </SmallButton>
      )}
      <button type="button" className="lc-st-link l-focus" data-row aria-label={label} onClick={onOpen}>
        <I.chevR size={14} />
      </button>
    </Row>
  );
}

/** Whether a tool is the Liner Code Cli that Liner Code installs itself, and not an agent of that name the person added. */
const isOwnCli = (id: string, added: readonly { id: string }[]) => id === LINER_CLI_PROVIDER && !added.some((a) => a.id === LINER_CLI_ID);
/** Gets Liner Code Cli with no terminal: its list row's button, and its page's main one. Going on while another page is open. */
function InstallCli({ main }: { main?: boolean }) {
  const busy = useSyncExternalStore(cliBusy.hear, cliBusy.get);
  return (
    <SmallButton label="Install Liner Code Cli" main={main} busy={busy} disabled={busy} onClick={() => void installCli()}>
      {busy ? "Installing" : "Install"}
    </SmallButton>
  );
}
const cliBusy = (() => {
  let on = false;
  const heard = new Set<() => void>();
  return { get: () => on, set: (v: boolean) => ((on = v), heard.forEach((f) => f())), hear: (f: () => void) => (heard.add(f), () => void heard.delete(f)) };
})();
async function installCli() {
  if (cliBusy.get()) return;
  cliBusy.set(true);
  try {
    await rpc("linerCli.install", {});
    const some = getState().settings.endpoints?.length;
    toast.success("Liner Code Cli is installed", some ? undefined : { description: "Add a model from an API key, and it runs on it." });
  } catch (e) {
    fail(e);
  }
  cliBusy.set(false);
}
async function removeCli() {
  if (cliBusy.get()) return;
  cliBusy.set(true);
  await rpc("linerCli.remove", {}).then(() => toast.success("Removed Liner Code Cli"), fail);
  cliBusy.set(false);
}

/** Models without their tool, a page inside. */
function LoosePage() {
  const providers = useEngine((x) => x.providers);
  const custom = useEngine((x) => x.settings.customModels) ?? NONE;
  const loose = looseOf(custom, providers);
  return (
    <Section title="Added by you" note={`Their tool isn’t on ${os.here}, or can’t be driven.`}>
      {loose.map((c) => (
        <CustomModelRow key={`${c.provider}:${c.id}`} c={c} note={`For ${providers.find((p) => p.id === c.provider)?.label ?? c.provider}`} />
      ))}
      {!loose.length && <FactRow title="None left" />}
    </Section>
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
  const own = isOwnCli(id, added);
  const row = checks.rows.find((r) => r.tool === id);
  const busy = checks.busy[id];
  const label = toolPageLabel(id, providers, settings);
  const limits = useEngine((x) => x.limits);
  const trying = checks.trying.includes(id);
  const said = sayOf(p, row, planOf(id, limits), trying);
  // A service's models as it lists them, asked for from its Models card, and again when a new key may change the answer.
  const { scan, ...found } = useScan();
  const look = (e: Endpoint) => void scan(() => rpc("endpoint.models", { id: e.id }));
  // Remove asks first: the row says what goes, and only a later press does it, never the second click of a double-click.
  const sure = useConfirm();
  const missing = isMissing(p, row);
  const ready = Boolean(p && !missing && p.signedIn !== false);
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
        : own && p?.available
          ? () => void removeCli()
          : undefined;
  // Sign in runs the tool's own sign-in in the Terminal: a tool of Liner Code's own, or another account of one, once it's found.
  const login = p && !missing && p.adapter && !endpoint && !agent ? p.login : undefined;
  const v = plainVersion(p?.version);
  const line = !p
    ? "Liner Code is looking for it."
    : missing && !endpoint
      ? `Not on ${os.here}.`
      : account
        ? `Another sign-in of ${via(account.provider)}, kept apart from your own.`
        : endpoint
          ? `Models from ${hostOf(endpoint.url)}.`
          : agent
            ? `An agent you added${agent.from === "registry" ? " from the ACP registry" : ""}${v ? `, version ${v}` : ""}.`
            : p.id === "demo"
              ? `A scripted agent on ${os.here}, for trying Liner Code without a model or account.`
              : `${v ? `Version ${v}.` : "Installed."}${p.signedIn === false ? " Not signed in yet." : ""}${!p.adapter ? " Liner Code can't drive it yet." : ""}`;
  // Gone while its page was open (removed here or in another window), or asked for by a link after it went: back to the list, before a page of nothing is seen.
  const gone = !p && !account && !endpoint && !agent;
  useLayoutEffect(() => {
    if (gone) onBack();
  }, [gone]);
  const signedOut = p?.signedIn === false;
  const goes = own ? `It is deleted from ${os.here}. Its sessions stay here.` : account ? "It leaves the picker. Its folder and sign-in stay." : endpoint ? "It leaves the picker, and its key is deleted." : "It leaves the picker.";
  return (
    <>
      <header className="lc-st-head lc-at-head">
        <HostTile>
          <ModelMark kind={markOf(`${id}:`)} size={26} />
        </HostTile>
        <span className="lc-at-head-t">
          <h1 ref={heading} tabIndex={-1}>
            {label}
            {UNTRIED.has(id) && p?.adapter && <Tag>Beta</Tag>}
          </h1>
          <p>{line}</p>
        </span>
      </header>
      <Section>
        {/* Not here: how to get it, whole, with the command, and the one button that runs it. */}
        {p && missing ? (
          endpoint && p.through === "liner-cli" ? (
            <NeedsCli main />
          ) : endpoint && p.install ? (
            <NeedsOpenCode install={p.install} main />
          ) : own ? (
            <Row title="Install it" note="About 4 MB, from its page on GitHub.">
              <InstallCli main />
            </Row>
          ) : p.install ? (
            <ActionRow title="Install it" note={<span className="lc-st-whole">In the Terminal, with <Mono>{p.install}</Mono></span>} action="Install" main onAct={() => bridge.runInTerminal(p.install!)} />
          ) : (
            <FactRow title="Install it" note={<span className="lc-st-whole">{tr((p.available ? undefined : p.detail) ?? row?.checks.find((c) => c.id === "found")?.detail) ?? "Install it yourself, then press Look again."}</span>} />
          )
        ) : (
          p && <FactRow title="How it stands" note={said.bad ? <span className="lc-st-whole" data-tone="warn">{said.line}</span> : said.line} />
        )}
        {endpoint && <EndpointKey e={endpoint} p={p} trying={trying} onKept={() => (void checks.keyed(id), (found.bad || found.busy) && look(endpoint))} />}
        {/* Signed out, its sign-in is the page's one main action. */}
        {login && <ActionRow title={signedOut ? "Sign in" : "Sign in again"} note="In the Terminal." action="Sign in" main={signedOut} onAct={() => bridge.runInTerminal(login)} />}
        {p && <ActionRow title={endpoint ? "Test messages" : "Test message"} note={endpoint ? "Two short ones, paid with its key." : p.id === "demo" ? "The Demo answers here, for nothing." : "A short one, on its plan or key."} action={busy === 3 ? "Sending" : "Send"} disabled={Boolean(busy) || !ready} onAct={() => void checks.run(3, [id])} />}
        <Results row={row} tier={3} busy={busy} />
      </Section>
      {id === "antigravity" && (
        <Section title="Google’s terms" end={<SmallButton onClick={() => bridge.openExternal(ANTIGRAVITY_TERMS)}>Read them</SmallButton>}>
          <FactRow title="Other apps are restricted" note={<span className="lc-st-whole">Liner Code runs Google’s own agy, and its terms restrict third-party tools.</span>} />
          <FactRow title="Your connections" note={<span className="lc-st-whole">They reach it only at Full access, never in a side chat: it runs their tools without asking. Only ones that run as a command on {os.here} reach it, never one at an address.</span>} />
        </Section>
      )}
      {own && p?.available && (
        <Section>
          <SettingSwitch title="Second look" note={<span className="lc-st-whole">DeepSeek’s fast models check what they changed before they finish. It takes about twice as long.</span>} words="review check again faster" keys="cliSecondLook" read={(s) => s.cliSecondLook !== false} />
        </Section>
      )}
      {endpoint ? <EndpointModels e={endpoint} p={p} scan={found} onScan={() => look(endpoint)} /> : p && !(own && !p.models.length) && <ToolModels p={p} />}
      <Working p={p} id={id} row={row} busy={busy} onCheck={() => void checks.run(2, [id])} />
      <Technical p={p} row={row} account={account} endpoint={endpoint} agent={agent} />
      {remove && (
        <Section>
          <ActionRow title={`Remove ${label}`} note={sure.asked ? <span className="lc-st-whole">{goes}</span> : "From Liner Code only."} action={sure.asked ? "Remove it" : "Remove…"} danger={sure.asked} onAct={() => sure.press(remove)} />
        </Section>
      )}
    </>
  );
}

/** What an API service's page says while nothing that runs its models is on this computer: Liner Code Cli, which Liner Code gets by itself. */
function NeedsCli({ main }: { main?: boolean }) {
  return (
    <Row title="API models need Liner Code Cli" note="About 4 MB, from its page on GitHub.">
      <InstallCli main={main} />
    </Row>
  );
}
/** The same where Liner Code Cli has no build for this computer, or can't reach the service: OpenCode runs them. */
function NeedsOpenCode({ install, main }: { install: string; main?: boolean }) {
  return <ActionRow title="API models need OpenCode" note={<span className="lc-st-whole">In the Terminal, with <Mono>{install}</Mono></span>} action="Install" main={main} onAct={() => bridge.runInTerminal(install)} />;
}

/** An API service's key: whether there is one, or what is wrong with it, and a new one in its place, which is tried at once (`onKept`). */
function EndpointKey({ e, p, trying, onKept }: { e: Endpoint; p?: ProviderInfo; trying?: boolean; onKept: () => void }) {
  const kept = useEngine((x) => x.keys.includes(endpointKey(e.id)));
  const [typing, setTyping] = useState(false);
  // While a new one is tried, what was wrong with the last is not said of it.
  const wrong = p?.signedIn === false && !trying ? tr(p.detail) : undefined;
  const keep = async (key: string) => {
    try {
      await keepKey(e.id, key);
      setTyping(false);
      onKept();
      toast.success(`Key saved in ${os.keyStore()}`);
    } catch (err) {
      fail(err);
    }
  };
  return (
    <Row title="Key" note={wrong ? <span className="lc-st-whole" data-tone="warn">{wrong}</span> : kept ? "Saved." : "None."}>
      {typing ? (
        <Typed secret label={`Key for ${e.label}`} placeholder="Paste the key" action="Save" onSave={(key) => void keep(key)} onCancel={() => setTyping(false)} />
      ) : (
        <SmallButton label={kept ? `Replace the key for ${e.label}` : `Add a key for ${e.label}`} onClick={() => setTyping(true)}>
          {kept ? "Replace" : "Add"}
        </SmallButton>
      )}
    </Row>
  );
}

/** A model's row on a tool's page: its mark and name, whether it takes pictures and who said so, the effort levels it takes where they are given, and the switch for pictures. */
function ModelLine({ mark, label, title, pics, which, efforts, onPics, back, children }: { mark: string; label: string; title?: string; pics?: boolean; which?: string; efforts?: EffortInfo[]; onPics?: (on: boolean) => void; back?: () => void; children?: ReactNode }) {
  return (
    <Row lead={<ModelMark kind={markOf(mark)} size={18} />} title={<span title={title}>{label}</span>} note={[pics === undefined ? "" : pics ? "Sees pictures." : "Text only.", which ?? "", efforts?.length ? `Effort: ${levelsLine(efforts)}.` : ""].filter(Boolean).join(" ") || undefined} back={back}>
      {children}
      {pics !== undefined && onPics && <NamedSwitch name={`${label} sees pictures`} checked={pics} onCheckedChange={onPics} />}
    </Row>
  );
}

/** How many a list shows before Show all. */
const FIRST = 5;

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
  // Its form put away, the keyboard goes back to the Add that opened it.
  const [back, setBack] = useState(false);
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
  // The endpoints' models are Liner Code Cli's: one is added on its endpoint's own page.
  const canAdd = p.available && p.adapter && p.id !== "demo" && (p.id !== LINER_CLI_PROVIDER || Boolean(p.added));
  const line = (m: ProviderInfo["models"][number]) => {
    const set_ = mine[toolPicturesKey(p.id, m.id)];
    const yours = m.custom ? custom.find((c) => c.provider === p.id && c.id === m.id) : undefined;
    return (
      // Switching a model on is going back to the default (null), so the switch alone sets it either way.
      <ModelLine key={m.id} mark={`${p.id}:${m.id}`} label={m.label} title={m.id} pics={pics ? (set_ ?? true) : undefined} which={yours ? "You added it." : undefined} back={set_ === undefined ? undefined : () => set(m.id, null)} onPics={(on) => set(m.id, on ? null : false)}>
        {yours && <SmallButton label={`Remove ${m.label}`} onClick={() => save({ customModels: custom.filter((x) => x !== yours) })}>Remove</SmallButton>}
      </ModelLine>
    );
  };
  return (
    <Section title="Models" aside={n || undefined}>
      {live.length >= FINDS_FROM && (
        <FindField value={query} onChange={setQuery} placeholder="Find a model" label={`Find a model of ${p.label}`} />
      )}
      <UnfoldRows className="lc-st-unrows" view={q}>{shown.map(line)}</UnfoldRows>
      <Unfold open={all && rest.length > 0} className="lc-st-unrows"><UnfoldRows className="lc-st-unrows">{rest.map(line)}</UnfoldRows></Unfold>
      {q && !found.length && <FactRow title="No model by that name" />}
      {!live.length && <FactRow title={p.modelsFrom ? "It lists no models" : `Asking ${p.label} for its models`} />}
      <Unfold open={older} className="lc-st-unrows">{legacy.map((m) => <ModelLine key={m.id} mark={`${p.id}:${m.id}`} label={m.label} title={m.id} />)}</Unfold>
      {/* A model id you added that the tool now lists itself isn't in its models any more (api.ts withCustom), so it stays here to remove. */}
      <UnfoldRows className="lc-st-unrows">{custom
        .filter((c) => c.provider === p.id && !p.models.some((m) => m.custom && m.id === c.id))
        .map((c) => (
          <CustomModelRow key={`c:${c.id}`} c={c} note="You added it, and it is listed now too." />
        ))}</UnfoldRows>
      {rest.length > 0 && <ActionRow title={all ? "All of them" : plural(rest.length, "more model")} note="The picker shows the ones you use." action={all ? "Show fewer" : "Show all"} onAct={() => setAll(!all)} />}
      {legacy.length > 0 && <ActionRow title="Older models" note={`${legacy.length} it still takes.`} action={older ? "Hide" : "Show"} onAct={() => setOlder(!older)} />}
      {canAdd && (
        <Row title="A model it doesn’t list" note="By its id, for this tool only.">
          {/* While its form is open the form's Add is the one there is. */}
          {!adding && <SmallButton label="Add: A model it doesn’t list" asked={back} onBlur={() => setBack(false)} onClick={() => setAdding(true)}>Add</SmallButton>}
        </Row>
      )}
      <Unfold open={adding} className="lc-st-unfold"><CustomModelForm p={p} onDone={() => (setAdding(false), setBack(true))} /></Unfold>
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
    onDone();
  };
  // Enter is spent here: the row's Add takes the keyboard as the form goes, and the same press would press it and open the form again.
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) (e.preventDefault(), add());
    else if (e.key === "Escape") (e.preventDefault(), onDone());
  };
  return (
    <div className="lc-st-form lc-at-cm">
      <input className="lc-input lc-mono" ref={takeFocus} value={id} onChange={(e) => setId(e.target.value)} onKeyDown={keys} placeholder="Model id" aria-label="Model id" aria-invalid={clash || undefined} spellCheck={false} />
      <input className="lc-input" value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={keys} placeholder="Name (optional)" aria-label="Name" />
      <SmallButton onClick={onDone}>Cancel</SmallButton>
      <SmallButton main disabled={!id.trim() || clash} onClick={add}>
        {clash ? "Listed" : "Add"}
      </SmallButton>
    </div>
  );
}

function CustomModelRow({ c, note }: { c: CustomModel; note: string }) {
  const mine = useEngine((x) => x.settings.customModels) ?? NONE;
  return (
    <Row lead={<ModelMark kind={markOf(`${c.provider}:${c.id}`)} size={18} />} title={c.label || c.id} note={<>{note} <Mono>{c.id}</Mono></>}>
      <SmallButton label={`Remove ${c.label || c.id}`} onClick={() => save({ customModels: mine.filter((x) => x !== c) })}>
        Remove
      </SmallButton>
    </Row>
  );
}

/**
  An endpoint's models, and whether each takes pictures: what you set, or the guess from its name (PICTURE_GUESS), said
  apart, with a way back to the guesses. A model that takes none gets a frame's outline and console errors in words
  instead of its picture (agent-tools.ts wordsOnly); OpenCode is told which kind it is. The last row asks the service for
  its models, each with a tick that adds it here or takes it away at once.
*/
function EndpointModels({ e, p, scan, onScan }: { e: Endpoint; p?: ProviderInfo; scan: Scan; onScan: () => void }) {
  const custom = useEngine((x) => x.settings.customModels) ?? NONE;
  const [query, setQuery] = useState("");
  const [more, setMore] = useState(false);
  const pid = p?.id ?? `${ENDPOINT_TOOL[e.protocol]}.${e.id}`;
  // A tick shows at once and is saved behind it: what is asked for and not saved yet stands over what is.
  const [asked, setAsked] = useState<Record<string, boolean>>({});
  const models = withAsked(e.models, asked);
  useEffect(() => setAsked((was) => stillAsked(e.models, was)), [e.models]);
  // Model ids added for it by hand before its models had a list of their own: they stay, each with its Remove.
  const yours = custom.filter((c) => c.provider === pid);
  const has = [...models, ...yours.map((c) => c.id).filter((m) => !models.includes(m))];
  const tick = (ids: string[], on: boolean) => {
    const mine = yours.filter((c) => ids.includes(c.id));
    if (!on && mine.length) save({ customModels: custom.filter((x) => !mine.includes(x)) });
    const of = ids.filter((m) => on !== models.includes(m));
    if (!of.length) return;
    setAsked((was) => ({ ...was, ...Object.fromEntries(of.map((m) => [m, on])) }));
    void changeEndpoint(e.id, (now) => {
      const next = on ? [...new Set([...now.models, ...of])] : now.models.filter((m) => !of.includes(m));
      // A service needs a model: its last is never taken away, whatever was pressed while another window took the rest.
      return next.length ? { models: next } : {};
    }).catch((err) => {
      setAsked((was) => Object.fromEntries(Object.entries(was).filter(([m]) => !of.includes(m))));
      fail(err);
    });
  };
  const set = (m: string, v: boolean | null) =>
    void changeEndpoint(e.id, (now) => {
      const { [m]: _was, ...rest } = now.pictures ?? {};
      const pictures = v === null ? rest : { ...rest, [m]: v };
      return { pictures: Object.keys(pictures).length ? pictures : undefined };
    }).catch(fail);
  // Back to the guess for every model you set: each switch sets a model, so a way back to the guesses sits under them.
  const guessAgain = () => void changeEndpoint(e.id, () => ({ pictures: undefined })).catch(fail);
  const q = query.trim().toLowerCase();
  // A hosted model by the name people know it by, its long id in the tooltip; any other by its id.
  const names = new Map(hostedNames(models).map((name, i) => [models[i], name]));
  const found = q ? models.filter((m) => `${names.get(m)} ${m}`.toLowerCase().includes(q)) : models;
  const shown = q ? found : found.slice(0, FIRST);
  const rest = q ? [] : found.slice(FIRST);
  const line = (m: string) => {
    const mine = e.pictures?.[m];
    const guess = picturesGuess(e.protocol, m);
    return <ModelLine key={m} mark={`${pid}:${m}`} label={names.get(m) ?? m} title={names.get(m) === m ? undefined : m} pics={mine ?? guess} which={mine === undefined ? "A guess from its name." : undefined} efforts={p?.models.find((x) => x.id === m)?.efforts} back={mine === undefined ? undefined : () => set(m, null)} onPics={(on) => set(m, on)} />;
  };
  const differs = models.some((m) => e.pictures?.[m] !== undefined && e.pictures[m] !== picturesGuess(e.protocol, m));
  return (
    <Section title="Models" aside={models.length}>
      {models.length >= FINDS_FROM && (
        <FindField value={query} onChange={setQuery} placeholder="Find a model" label={`Find a model of ${e.label}`} />
      )}
      {shown.map(line)}
      <Unfold open={more && rest.length > 0} className="lc-st-unrows">{rest.map(line)}</Unfold>
      <UnfoldRows className="lc-st-unrows">{yours.map((c) => (
        <ModelLine key={`c:${c.id}`} mark={`${pid}:${c.id}`} label={c.label || hostedName(c.id) || c.id} title={c.id} which="You added it.">
          <SmallButton label={`Remove ${c.label || hostedName(c.id) || c.id}`} onClick={() => save({ customModels: custom.filter((x) => x !== c) })}>
            Remove
          </SmallButton>
        </ModelLine>
      ))}</UnfoldRows>
      {rest.length > 0 && <ActionRow title={more ? "All of them" : plural(rest.length, "more model")} note="The ones you gave it." action={more ? "Show fewer" : "Show all"} onAct={() => setMore(!more)} />}
      {differs && <ActionRow title="Pictures you set yourself" note="Back to a guess from each name." action="Use the guesses" onAct={guessAgain} />}
      <ModelScan title="Find more models" whose={e.label} scan={scan} onScan={onScan} have={has} only={models.length === 1 ? models[0] : undefined} mark={pid} onTick={(m, on) => tick([m], on)} onType={(ids) => tick(ids, true)} />
    </Section>
  );
}

const STEP_OF: Record<ToolCheck["state"], "done" | "failed" | "skipped"> = { passed: "done", failed: "failed", skipped: "skipped" };
/** Checks whose detail is a path or a version: in Technical details when they pass, not in the plain list. */
const RAW_DETAIL = new Set(["found", "version"]);

/** One check as a row: its mark (working while its tier runs), its name, and its plain sentence, whole when it failed. */
function CheckLine({ c, running }: { c: ToolCheck; running: boolean }) {
  const said = c.state === "passed" && RAW_DETAIL.has(c.id) ? undefined : c.detail;
  return <FactRow lead={<StepMark state={running ? "working" : STEP_OF[c.state]} live={running} size={14} label={c.state === "skipped" ? "Not checked" : undefined} tone={!running && c.state === "passed" ? "ok" : undefined} />} title={c.label} note={said && c.state !== "passed" ? <span className="lc-st-whole">{said}</span> : said} />;
}
/** A tier's results: each of its checks, or that it is being checked. Nothing until it has run. */
function Results({ row, tier, busy }: { row?: ToolCheckRow; tier: CheckTier; busy?: CheckTier }) {
  const of = (row?.checks ?? []).filter((c) => c.tier === tier);
  return (
    <UnfoldRows className="lc-st-unrows">
      {busy === tier && !of.length ? <FactRow key="busy" lead={<StepMark state="working" size={14} live />} title={tier === 3 ? "Sending it now" : "Checking"} /> : of.map((c) => <CheckLine key={c.id} c={c} running={busy === tier} />)}
    </UnfoldRows>
  );
}

/**
  Is it working? This tool's part of Check my tools: tier 1's checks (run as Agent tools opened), then whether it keeps to
  Read only and Manual, checked on its button (free). A test message and its result are in the page's first group.
*/
function Working({ p, id, row, busy, onCheck }: { p?: ProviderInfo; id: string; row?: ToolCheckRow; busy?: CheckTier; onCheck: () => void }) {
  const checks = row?.checks ?? [];
  const at = Math.max(0, ...checks.filter((c) => c.tier === 1).map((c) => c.at));
  return (
    <Section title="Is it working?" aside={busy === 1 ? "Checking now" : at ? `Checked ${since(at)}` : undefined}>
      <Results row={row} tier={1} busy={busy} />
      {!checks.length && busy !== 1 && <FactRow title="Not checked yet" note="Press Look again on Agent tools." />}
      <ActionRow lead={<I.shield size={18} />} title={`Keeps to Read only and ${accessOf("ask").label}`} note="Free. Tried on a test model, not yours." action={busy === 2 ? "Checking" : checks.some((c) => c.tier === 2) ? "Check again" : "Check"} disabled={Boolean(busy) || !p?.available || id === "demo"} onAct={onCheck} />
      <Results row={row} tier={2} busy={busy} />
    </Section>
  );
}

/** Words for how an endpoint is spoken to, and what such an address looks like. */
const PROTOCOLS: { value: EndpointProtocol; label: string; url: string }[] = [
  { value: "chat", label: "OpenAI Chat Completions", url: "https://api.example.com/v1" },
  { value: "responses", label: "OpenAI Responses", url: "https://api.example.com/v1" },
  { value: "anthropic", label: "Anthropic Messages", url: "https://api.example.com/anthropic" },
];

/** What only a technical reader wants, the page's last: the raw version, ids, paths, commands and where the models came from. */
function Technical({ p, row, account, endpoint, agent }: { p?: ProviderInfo; row?: ToolCheckRow; account?: ToolAccount; endpoint?: Endpoint; agent?: { id: string; command: string[]; from: string; registryId?: string; version?: string } }) {
  const found = row?.checks.find((c) => c.id === "found" && c.state === "passed")?.detail;
  const lines: [string, ReactNode][] = [];
  if (p?.version) lines.push(["Version", <Mono>{p.version}</Mono>]);
  if (p) lines.push(["Its id in Liner Code", <Mono>{p.id}</Mono>]);
  if (p?.detail) lines.push(["How Liner Code drives it", tr(p.detail)]);
  if (found) lines.push(["Found at", <Mono>{found}</Mono>]);
  // A tool's own sign-in command only: an account's carries its variables with their values (a router's token), so it is never drawn.
  if (p?.login && !account && !endpoint && !agent) lines.push(["Its sign-in, in a terminal", <Mono>{p.login}</Mono>]);
  if (p?.install && !endpoint) lines.push(["Its install command", <Mono>{p.install}</Mono>]);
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
    <Section title="Technical details">
      {lines.map(([k, v]) => (
        <FactRow key={k} title={k} note={<span className="lc-st-whole">{v}</span>} />
      ))}
    </Section>
  );
}

/* ---------------------------------- AI pictures ---------------------------------- */

function PicturesPage({ heading }: { heading: RefObject<HTMLHeadingElement | null> }) {
  return (
    <>
      <header className="lc-st-head lc-at-head">
        <HostTile>
          <I.sparkle size={24} />
        </HostTile>
        <span className="lc-at-head-t">
          <h1 ref={heading} tabIndex={-1}>
            AI pictures
          </h1>
          <p>Made from words, for Liner Design. Optional.</p>
        </span>
      </header>
      <Suspense fallback={null}>
        <PicturesSettings />
      </Suspense>
    </>
  );
}

/* ---------------------------------- Keys ---------------------------------- */

/** A field in a row's end for something you paste, with Cancel (Escape does the same) and its one action. */
function Typed({ label, placeholder, secret, busy, action, onSave, onCancel }: { label: string; placeholder: string; secret?: boolean; busy?: boolean; action: string; onSave: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState("");
  const keep = () => text.trim() && onSave(text.trim());
  return (
    <span className="lc-at-typed">
      <input className="lc-input" ref={takeFocus} type={secret ? "password" : "text"} value={text} disabled={busy} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => (e.key === "Enter" ? keep() : e.key === "Escape" && (e.preventDefault(), onCancel()))} placeholder={placeholder} aria-label={label} autoComplete="off" spellCheck={false} />
      <SmallButton disabled={busy} onClick={onCancel}>
        Cancel
      </SmallButton>
      <SmallButton main disabled={busy || !text.trim()} onClick={keep}>
        {action}
      </SmallButton>
    </span>
  );
}

function Keys() {
  const keys = useEngine((x) => x.keys);
  const s = useEngine((x) => x.settings);
  const [keyFor, setKeyFor] = useState<string | null>(null);
  const saveKey = async (id: string, key: string | null) => {
    try {
      await bridge.keychainSet(`key:${id}`, key);
      await rpc("keys.set", { provider: id, key });
      // With its key gone Claude Code bills to the plan anyway: the choice says so rather than sitting on one it can't take.
      if (id === "anthropic" && !key && s.claudeBilling === "key") save({ claudeBilling: "plan" });
      setKeyFor(null);
      toast.success(key ? `Key saved in ${os.keyStore()}` : "Key removed");
    } catch (e) {
      fail(e);
    }
  };
  const has = keys.includes("anthropic");
  return (
    <Section title="Keys" anchor="keys">
      <SettingChoice title="Claude Code pays with" note={<span className="lc-st-whole">{s.claudeBilling === "key" ? "With the Anthropic key." : has ? "Anthropic asks apps built on its Agent SDK to use an API key." : "Anthropic asks apps built on its Agent SDK to use an API key. Add one below."}</span>} words="billing bills to" keys="claudeBilling" read={(x) => x.claudeBilling} options={[{ value: "plan", label: "Your Claude plan" }, { value: "key", label: "An API key", hint: has ? "The Anthropic key" : "Add an Anthropic key first", disabled: !has }]} />
      {(["anthropic", "openai"] as const).map((id) => {
        const title = id === "anthropic" ? "Anthropic key" : "OpenAI key";
        return (
          <Row key={id} title={title} note={`${id === "anthropic" ? "For Claude Code." : "For Codex."}${keys.includes(id) ? " Saved." : ""}`} words="api key billing keychain">
            {keyFor === id ? (
              <Typed secret label={title} placeholder="Paste the key" action="Save" onSave={(key) => void saveKey(id, key)} onCancel={() => setKeyFor(null)} />
            ) : keys.includes(id) ? (
              <SmallButton label={`Remove the ${title}`} onClick={() => void saveKey(id, null)}>
                Remove
              </SmallButton>
            ) : (
              <SmallButton label={`Add an ${title}`} onClick={() => setKeyFor(id)}>
                Add
              </SmallButton>
            )}
          </Row>
        );
      })}
      <Voucher />
    </Section>
  );
}

/* A voucher from Liner Code's site: while it's good, its one model is in the picker, under Promo. */
function Voucher() {
  const on = useEngine((x) => x.settings.voucher) ?? false;
  const tool = useEngine((x) => x.providers.find((p) => p.id === `${ENDPOINT_TOOL[VOUCHER.protocol]}.${VOUCHER.id}`));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const redeem = async (c: string | null) => {
    setBusy(true);
    try {
      // The site checks the code first; only a good one is kept, like a key.
      await rpc("voucher.redeem", { code: c });
      await bridge.keychainSet(`key:${endpointKey(VOUCHER.id)}`, c);
      setOpen(false);
      if (c) toast.success("Voucher redeemed", { description: "DeepSeek V4.1 Flash is in the model picker, under Promo." });
      else toast("Voucher removed");
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Row title="Voucher" note={!on ? "A code for a free model." : tool && !tool.available ? "DeepSeek V4.1 Flash. It needs OpenCode installed." : "DeepSeek V4.1 Flash, under Promo in the picker."} words="promo code redeem">
      {open ? (
        <Typed label="Voucher" placeholder="Type the code" busy={busy} action="Redeem" onSave={(c) => void redeem(c)} onCancel={() => setOpen(false)} />
      ) : (
        <SmallButton disabled={busy} label={on ? "Remove the voucher" : "Redeem a voucher"} onClick={() => (on ? void redeem(null) : setOpen(true))}>
          {on ? "Remove" : "Redeem"}
        </SmallButton>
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

function AccountPage({ onDone }: { onDone: () => void }) {
  const providers = useEngine((x) => x.providers);
  const taken = useEngine((x) => x.settings.accounts) ?? NONE;
  const tools = providers.filter((p) => !p.id.includes(".") && p.id !== "demo" && p.adapter);
  const [tool, setTool] = useState<string>(tools.find((p) => p.available)?.id ?? "claude");
  const [label, setLabel] = useState("");
  const [home, setHome] = useState("");
  const [vars, setVars] = useState("");
  const [binary, setBinary] = useState("");
  const homeVar = ACCOUNT_HOME[tool as BuiltinProvider];
  const id = accountId(slug(label));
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
    <Section>
    <div className="lc-st-form lc-at-form">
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
      <p className="lc-quiet lc-st-form-n">{clash ? `There's already a ${label.trim()} account for this tool.` : "Variables are kept in Liner Code’s settings file, not the keychain. For a secret, use the tool’s own sign-in."}</p>
      <div className="lc-st-form-f">
        <SmallButton onClick={onDone}>Cancel</SmallButton>
        <SmallButton main disabled={!id || clash} onClick={add}>
          Add account
        </SmallButton>
      </div>
    </div>
    </Section>
  );
}

/** A name no endpoint has yet and the id it gets: "DeepSeek", and "DeepSeek 2" for a second one. */
function freeName(name: string, taken: Endpoint[]) {
  for (let i = 1; ; i++) {
    const label = i === 1 ? name : `${name} ${i}`;
    const id = i === 1 ? `api-${slug(name)}` : `api-${slug(name).slice(0, 20)}-${i}`;
    if (!taken.some((e) => e.id === id || e.label === label)) return { label, id };
  }
}

/*
  API endpoints: an Anthropic- or OpenAI-compatible service and the models you use from it, run on Liner Code Cli or through OpenCode
  (engine/src/providers/endpoint.ts). Its key goes to the keychain like the others. For a service in the list only its key is asked: its
  address and how it is spoken to are known. It is asked for its models by itself once, as a key is pasted or a server on this computer is
  picked, and never while you type.
*/
function ModelPage({ onDone }: { onDone: () => void }) {
  const taken = useEngine((x) => x.settings.endpoints) ?? NONE;
  const opencode = useEngine((x) => x.providers.find((p) => p.id === "opencode"));
  const cli = useEngine((x) => x.providers.find((p) => isOwnCli(p.id, x.settings.addedAgents ?? NONE)));
  const [service, setService] = useState<string>();
  const known = SERVICES.find((x) => x.id === service);
  const [named, setNamed] = useState("");
  const [url, setUrl] = useState("");
  const [protocol, setProtocol] = useState<EndpointProtocol>("chat");
  const [key, setKey] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const { scan, forget, ...seen } = useScan();
  const look = (at: { url: string; protocol: EndpointProtocol }, withKey: string) => void scan(() => rpc("endpoint.models", { url: at.url.trim(), protocol: at.protocol, key: withKey.trim() || undefined }));
  const pick = (id: string) => {
    const s = SERVICES.find((x) => x.id === id);
    setService(id);
    forget();
    setNamed("");
    // A key is for the service it was pasted for: it isn't left in the field for the next one picked, which would be sent it.
    setKey("");
    setUrl(s?.url ?? "");
    setProtocol(s?.protocol ?? "chat");
    setModels(s?.models ?? []);
    if (s?.local) look(s, "");
  };
  // Picked, the keyboard goes to what it needs first: its address, or its key.
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (service && !known?.local) takeFocus(first.current);
  }, [service]);
  const pasted = useRef(false);
  const host = url.trim() ? hostOf(url.trim()) : "";
  const given = freeName(known?.label ?? host, taken);
  const name = named.trim();
  const { label, id } = !name ? given : { label: name, id: slug(name) ? `api-${slug(name)}` : given.id };
  const clash = Boolean(name) && taken.some((e) => e.id === id || e.label === label);
  // A server on this computer that didn't answer at its usual address may be at another: then that can be said.
  const asksAddress = service !== undefined && (!known || Boolean(known.local && seen.bad));
  const ready = Boolean(label) && !clash && Boolean(url.trim()) && models.length > 0 && !busy;
  const add = async () => {
    if (!ready) return;
    setBusy(true);
    try {
      if (key.trim()) await keepKey(id, key.trim());
      await changeEndpoints((all) => [...all, { id, label, url: url.trim(), protocol, models }]);
      toast.success(`Added ${label}`, { description: "Its models are in the model picker." });
      onDone();
    } catch (e) {
      fail(e);
      setBusy(false);
    }
  };
  return (
    <>
      {opencode && !opencode.available && !cli?.available && (cli || opencode.install) && (
        <Section>{cli ? <NeedsCli /> : <NeedsOpenCode install={opencode.install!} />}</Section>
      )}
      <Section>
        <Row title="Service" note="Where the models come from.">
          <Select
            name="Service"
            className="lc-at-wide"
            align="end"
            options={[...SERVICES.map((s) => ({ value: s.id, label: s.label, hint: s.local ? "no key" : hostOf(s.url), group: s.local ? `On ${os.here}` : "With a key" })), { value: "other", label: "Another service", hint: "by its address", group: "Anything else" }]}
            value={service}
            onValueChange={pick}
            placeholder="Pick a service"
          />
        </Row>
        <UnfoldRows className="lc-st-unrows">
          {asksAddress && (
            <Row key="address" title="Address" note="As its docs give it.">
              <input className="lc-input lc-mono lc-at-wide" ref={known ? undefined : first} value={url} onChange={(e) => setUrl(e.target.value)} placeholder={PROTOCOLS.find((p) => p.value === protocol)!.url} aria-label="Address" autoComplete="off" spellCheck={false} />
            </Row>
          )}
          {service !== undefined && !known && (
            <Row key="speaks" title="Speaks" note="Most speak the first.">
              <Select name="Speaks" className="lc-at-wide" align="end" options={PROTOCOLS.map((p) => ({ value: p.value, label: p.label }))} value={protocol} onValueChange={(v) => setProtocol(v as EndpointProtocol)} placeholder="Protocol" />
            </Row>
          )}
          {service !== undefined && (
            <Row
              key="key"
              title="Key"
              note={
                known?.local ? (
                  "Only if yours asks for one."
                ) : (
                  <span className="lc-st-whole">
                    {`Kept in ${os.keyStore()}.`}
                    {known?.keys && (
                      <>
                        {" "}
                        <a
                          className="lc-at-get"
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
                )
              }
            >
              <input
                className="lc-input lc-at-wide"
                ref={known ? first : undefined}
                type="password"
                value={key}
                onPaste={() => (pasted.current = true)}
                onChange={(e) => {
                  const now = e.target.value;
                  setKey(now);
                  if (pasted.current && known && now.trim()) look(known.local ? { url, protocol } : known, now);
                  pasted.current = false;
                }}
                placeholder={known?.local ? "None" : "Paste the key"}
                aria-label="Key"
                autoComplete="off"
              />
            </Row>
          )}
          {/* A known service has its own name; a second of the same, or one of your own, may want another. */}
          {service !== undefined && (!known || given.label !== known.label) && (
            <Row key="name" title="Name" note={clash ? <span className="lc-st-whole" data-tone="warn">You already have one called {label}.</span> : "How you will know it here."}>
              <input className="lc-input lc-at-wide" value={named} onChange={(e) => setNamed(e.target.value)} placeholder={given.label || "DeepSeek"} aria-label="Name" aria-invalid={clash || undefined} autoComplete="off" />
            </Row>
          )}
        </UnfoldRows>
      </Section>
      {service !== undefined && (
        <Section title="Models" aside={models.length || undefined}>
          <ModelScan key={service} title="Find its models" whose={known?.label ?? label} scan={seen} off={!url.trim()} early={Boolean(known?.models?.length)} onScan={() => look({ url, protocol }, key)} have={models} mark={`${ENDPOINT_TOOL[protocol]}.${id}`} onTick={(m, on) => setModels((was) => (on ? [...was.filter((x) => x !== m), m] : was.filter((x) => x !== m)))} onType={(ids) => setModels((was) => [...new Set([...was, ...ids])])} />
        </Section>
      )}
      <div className="lc-at-foot">
        <SmallButton onClick={onDone}>Cancel</SmallButton>
        <SmallButton main disabled={!ready} busy={busy} onClick={() => void add()}>
          Add
        </SmallButton>
      </div>
    </>
  );
}

/** Another agent, a page inside: a command of your own that speaks ACP, or one from the ACP registry. */
function AgentPage({ onDone }: { onDone: () => void }) {
  const [list, setList] = useState<RegistryAgent[] | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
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
  /** Why one of the registry's can't be added here, and what would let it. */
  const needs = (a: RegistryAgent) => (a.how === "uvx" ? `Needs uv: ${os.windows ? "winget install astral-sh.uv" : "brew install uv"}` : a.how === "npx" ? "Needs Node.js to run it" : `No build for ${os.here}`);
  return (
    <>
      <Section title="A command of your own" note="It must speak ACP on stdio.">
        <div className="lc-st-form lc-at-form">
          <div className="lc-st-form-g">
            <label>
              <span>Name</span>
              <input className="lc-input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="My agent" />
            </label>
            <label>
              <span>Command</span>
              <input className="lc-input lc-mono" value={command} onChange={(e) => setCommand(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.repeat && command.trim() && void add({ label, command })} placeholder="gemini --acp" spellCheck={false} />
            </label>
          </div>
          <div className="lc-st-form-f">
            <SmallButton onClick={onDone}>Cancel</SmallButton>
            <SmallButton main disabled={!command.trim() || busy !== null} onClick={() => void add({ label, command })}>
              {busy === "own" ? "Adding" : "Add agent"}
            </SmallButton>
          </div>
        </div>
      </Section>
      <Section title="From the ACP registry" end={<LookAgain looking={!list} title="Read the registry again" onLook={() => (setList(null), load(true))} />}>
        <FindField value={query} onChange={setQuery} placeholder={list ? `Find among ${list.length} agents` : "Find an agent"} label="Find an agent" />
        {!list && <FactRow title={<span className="l-shimmer">Reading the registry</span>} />}
        {list && !shown.length && <FactRow title={error ? "Couldn’t read the registry" : "No agent by that name"} note={error ? <span className="lc-st-whole">{tr(error)}</span> : undefined} />}
        {shown.map((a) =>
          a.added ? (
            <FactRow key={a.id} title={<>{a.name} <Mono>{a.version}</Mono></>} note={a.description} fact="Added" />
          ) : !a.runnable ? (
            <FactRow key={a.id} off title={<>{a.name} <Mono>{a.version}</Mono></>} note={a.description} fact={needs(a)} />
          ) : (
            <ActionRow key={a.id} title={<>{a.name} <Mono>{a.version}</Mono></>} note={a.description} action={busy === a.id ? (a.how === "binary" ? "Downloading" : "Adding") : "Add"} disabled={busy !== null} onAct={() => void add({ registryId: a.id })} />
          ),
        )}
      </Section>
    </>
  );
}
