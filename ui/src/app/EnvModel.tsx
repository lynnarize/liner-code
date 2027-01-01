/*
  The model a session on another computer runs on, in the message box: the box's own chip for who works, opening the app's one model picker
  (Models.tsx) on what that computer can run instead of what this Mac can (PickFrom). A tool of it that can't run now is there too, its models
  grey under why and the way on. Home has it while a computer is picked, and so does a session that runs there (mirror.tsx MirrorChip). How hard
  the model thinks is there too, in the levels that computer says it takes. It has no Fast or Fusion.
  The rules and the words are cloud-models.ts's, so a test can read them.
*/
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Computer, ComputerTool, EnvTools, Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { asProviders, effortNext, envEffortKeep, envEffortRead, envPick, envPickKeep, envPickRead, labelHere, labelThere, levelThere, modelNext, modelThere, nextEffort, nextModel, noneTip, pickEffort, pickTip, providerOf, readying, readyingTip, soon, toolFor, toolOf, waitsFor, watchNext, wayTo, whyWords, type PagePart } from "./cloud-models.ts";
import { rpc, useEngine } from "./engine";
import { I, ModelMark, type MarkKind } from "./icons";
import { sourceMarkOf, toolMarkOf } from "./model";
import { CardRow, ModelPicker, PickFrom, type PickPlace } from "./Models";
import { effortIn, levelName, pickCloses, pickSends, stepEffort } from "./picker";
import { ENV_PART_KEY, envWho } from "./settings/environments.ts";
import { Pop } from "./ui";

/** What every computer said last, kept past the box that asked, so a session opened next has its chip at once. */
let said: Record<string, EnvTools> = {};
const heard = new Set<() => void>();
const listen = (f: () => void) => (heard.add(f), () => void heard.delete(f));
/** What it was last asked for, so a chat of many turns that all look asks once, and which ask is the newest. */
let asked: readonly unknown[] = [];
let asks = 0;
function askAgain() {
  const n = ++asks;
  void rpc("environments.agents", {}).then((all) => n === asks && ((said = all), heard.forEach((f) => f())), () => n === asks && (asked = []));
}
/** What a computer can run a session with. Asked again whenever the computers, the keys, your endpoints or this Mac's own models change, as each can turn a tool on or off there. */
export function useEnvTools(id: string | undefined): EnvTools | undefined {
  const computers = useEngine((s) => s.computers);
  const keys = useEngine((s) => s.keys);
  const endpoints = useEngine((s) => s.settings.endpoints);
  const providers = useEngine((s) => s.providers);
  useEffect(() => {
    const now = [computers, keys, endpoints, providers];
    if (!id || now.every((x, i) => x === asked[i])) return;
    asked = now;
    askAgain();
  }, [id, computers, keys, endpoints, providers]);
  return useSyncExternalStore(listen, () => (id ? said[id] : undefined));
}

/** A tool's own mark, as the rail and the page show it: Go's and an endpoint's service, or the tool itself. */
export const markThere = (t: Pick<ComputerTool, "id" | "kind">): MarkKind => (t.kind === "signin" || t.kind === "cli" ? toolMarkOf(t.id) : sourceMarkOf(t.id));

/** Settings opens where a tool that can't run is helped: at a part of that computer's page (it takes the word as it opens), or on an endpoint's own page, where its key is. */
export function openWay(to: { place: string; part?: PagePart }) {
  if (to.part) sessionStorage.setItem(ENV_PART_KEY, to.part);
  window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: to.place }));
}
export const openEnvPage = (computerId: string, part: PagePart) => openWay({ place: `computer:${computerId}`, part });

type At = { computer: Pick<Computer, "id" | "name">; tools: EnvTools; value?: string; /** The level it thinks at, "" for the model's own default. */ effort: string; onPick: (ref: string) => void; /** A level picked, on the model it runs or on another, which is then picked with it. */ onEffort: (ref: string, id: string) => void };
/** The picker itself, on that computer's tools. */
function EnvModels({ computer, tools: t, value, effort, onPick, onEffort, close }: At & { close: () => void }) {
  const from = useMemo((): PickPlace => {
    const at = new Map(t.tools.map((x) => [providerOf(x), x] as const));
    return {
      providers: asProviders(t.tools),
      off: (id) => {
        const w = at.get(id) && whyWords(at.get(id)!, computer.name);
        return w && { short: w.short, line: w.line, picks: at.get(id)!.why === "fetching" && t.switches === true };
      },
      markOf: (id) => (at.get(id) ? markThere(at.get(id)!) : undefined),
      add: { label: `Keys ${computer.name} may use`, go: () => openEnvPage(computer.id, "keys") },
    };
  }, [t, computer.id, computer.name]);
  /** Over a tool's models while it runs none of them: why, and a press that goes to where it is helped. */
  const why = (id: string) => {
    const tool = t.tools.find((x) => providerOf(x) === id);
    const w = tool && whyWords(tool, computer.name);
    if (!tool || !w) return null;
    if (w.way) return <CardRow icon={tool.kind === "signin" ? <I.person size={16} /> : <I.key size={16} />} title={w.line} note={w.way} opens onClick={() => (close(), openWay(wayTo(tool, computer.id)))} />;
    return (
      <div className="lc-row" data-still data-whole>
        <span className="lc-row-tick">
          <I.clock size={16} />
        </span>
        <span className="lc-row-t">
          <b>{w.line}</b>
          {w.note && <small>{w.note}</small>}
        </span>
      </div>
    );
  };
  // It opens on what is picked; with nothing picked, on the first tool that can run, never on one that can't.
  const start = toolFor(t.tools, value) ?? readying(t) ?? t.tools.find((x) => !x.why) ?? t.tools[0];
  return (
    <PickFrom.Provider value={from}>
      <ModelPicker
        value={value}
        startTool={start && providerOf(start)}
        autoFocus
        side="foot"
        first={why}
        effort={{ of: () => effort, held: (ref) => ref === value, pick: onEffort }}
        onClose={close}
        onPick={(ref, how) => {
          const w = waitsFor(t, ref) ? undefined : whyWords(toolOf(t.tools, ref) ?? ({} as ComputerTool), computer.name);
          // A key goes on over a grey row, as everywhere in the picker, so it is told why.
          if (w) return void toast(w.line, { description: w.note });
          if (pickSends(how)) onPick(ref);
          if (pickCloses(how)) close();
        }}
      />
    </PickFrom.Provider>
  );
}

/**
  The chip: the mark of what runs it there and the model's name, as the box has them for this Mac. While that computer gets its first tool ready
  it says so, and still opens the picker. With nothing to run, it says that and opens that computer's page. `named`: what a session is called by
  that has no model of that computer's list, one it hasn't got any more or none it has said yet.
*/
export function EnvWho({ computer, tools: t, value, effort, named, tip, side, align, onPick, onEffort }: At & { named?: { label: string; mark: MarkKind }; tip: string; side: "top" | "bottom"; align: "start" | "end" }) {
  const ready = !value && !named && readying(t);
  if (!value && !named && !ready)
    return (
      <span className="lc-seg">
        <button type="button" className="lc-seg-b lc-who l-focus" title={noneTip(t, computer.name)} onClick={() => openEnvPage(computer.id, "keys")}>
          <span className="lc-chip-name">No model yet</span>
        </button>
      </span>
    );
  const tool = toolFor(t.tools, value);
  const label = tool || !named ? (value ? labelThere(t.tools, value) : "Getting ready…") : named.label;
  const mark = tool ? markThere(tool) : named?.mark;
  const takes = modelThere(t.tools, value);
  const at = effortIn(takes?.efforts ?? [], effort, takes?.defaultEffort);
  const level = takes?.efforts?.find((e) => e.id === at);
  return (
    <span className="lc-seg">
      <Pop
        label={`Who works on this: ${label}${level ? `, ${levelName(level.label)}` : ""}, on ${computer.name}. Change it`}
        side={side}
        align={align}
        bare
        keep={side === "bottom"}
        triggerClass="lc-seg-b lc-who"
        triggerAttrs={{ title: ready ? readyingTip(computer.name) : tip }}
        trigger={
          <>
            {mark && <ModelMark kind={mark} size={14} />}
            <span className="lc-chip-name">{label}</span>
            {level && <span className="lc-who-eff">{levelName(level.label)}</span>}
          </>
        }
      >
        {(close) => <EnvModels computer={computer} tools={t} value={value} effort={effort} onPick={onPick} onEffort={onEffort} close={close} />}
      </Pop>
    </span>
  );
}

/** How long a message waits for what its computer can run, where that isn't known yet: the engine may ask opencode.ai about a Go key first. */
const TOOLS_WAIT_MS = 5000;

/**
  Home's model for the computer picked there: the one picked for it before, kept by computer. `here`: this Mac's own Home pick. `runs` is what a
  message sent now goes on, which waits for what that computer can run where that isn't known yet: a message sent at once would lose the pick.
  `still` is what the box says until then: the kept pick by its name, or that it is that computer's own.
*/
export function useHomeEnv(env: Computer | undefined, here: string | undefined) {
  const tools = useEnvTools(env?.id);
  const [, redraw] = useState(0);
  const providers = useEngine((s) => s.providers);
  const kept = env && envPickRead(localStorage, env.id);
  const pick = envPick(tools, { kept, here });
  const effort = (env && envEffortRead(localStorage, env.id)) ?? "";
  return {
    runs: async () => {
      const t = env && (tools ?? (await soon(() => said[env.id], listen, TOOLS_WAIT_MS)));
      const agent = t ? envPick(t, { kept, here }).ref : kept;
      const level = t && levelThere(t.tools, agent, effort);
      return { ...(agent ? { agent } : {}), ...(level ? { effort: level } : {}) };
    },
    still: env && (kept ? labelHere(providers, kept) : envWho(env.name)),
    chip: env && tools && <EnvWho computer={env} tools={tools} value={pick.ref} effort={effort} tip={pickTip(tools, pick, env.name)} side="bottom" align="start" onPick={(ref) => (envPickKeep(localStorage, env.id, ref), redraw((n) => n + 1))} onEffort={(ref, id) => (ref !== pick.ref && envPickKeep(localStorage, env.id, ref), envEffortKeep(localStorage, env.id, id), redraw((n) => n + 1))} />,
  };
}

/** The level a session on another computer shows, one picked for its next message included, drawn again as it changes. */
export function useEffortNext(t: Pick<Thread, "id" | "effort">) {
  useSyncExternalStore(watchNext, () => nextEffort(t.id));
  return effortNext(t);
}
/** One level up or down for a session there, by the keys that step this Mac's (Composer.tsx): among the levels its model takes there, and nothing where that isn't known. */
export function stepThere(t: Pick<Thread, "id" | "agent" | "model" | "effort" | "remote">, up: boolean) {
  const m = modelThere(said[t.remote?.computerId ?? ""]?.tools ?? [], modelNext(t));
  const id = stepEffort(m?.efforts ?? [], effortNext(t), m?.defaultEffort, up);
  if (id !== undefined) pickEffort(t, id);
}
/** The model a session on another computer shows, one picked for its next message included, drawn again as it changes. */
export function useModelNext(t: Pick<Thread, "id" | "agent" | "model">) {
  useSyncExternalStore(watchNext, () => nextModel(t.id));
  return modelNext(t);
}
