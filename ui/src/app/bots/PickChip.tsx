/*
  A model with its effort as one small chip that opens the app's picker: what a bot thinks with, what its sessions run on, and
  the model a piece of work waits to be told. Only models of a tool a bot can run on (contracts runsBots): Claude Code's, Codex's,
  OpenCode's, Antigravity CLI's and your API endpoints'.
*/
import type { ReactNode } from "react";
import type { BotPick, ProviderInfo } from "@contracts";
import { runsBots } from "@contracts";
import { useEngine } from "../engine";
import { I } from "../icons";
import { effortsFor, levelName, levelWord, modelLabel, toolMarkOn } from "../model";
import { ColourMark } from "../colour-logos";
import { ModelPicker } from "../Models";
import { pickCloses, pickSends } from "../picker";
import { Pop } from "../ui";

const refOf = (p: BotPick) => p.agent.replace(/^@/, "");

/** The words of a pick in the app's own short names: the model, and its effort in grey when one was picked. */
export function PickWords({ pick, mark = true }: { pick: BotPick; mark?: boolean }) {
  const providers = useEngine((s) => s.providers);
  const ref = refOf(pick);
  const level = pick.effort ? effortsFor(ref, providers).list.find((e) => e.id === pick.effort) : undefined;
  return (
    <>
      {mark && <ColourMark kind={toolMarkOn(ref)} size={13} />}
      <span className="lc-pc-m">{modelLabel(ref, providers)}</span>
      {pick.effort && <span className="lc-pc-e">{level ? levelName(level.label) : levelWord(pick.effort)}</span>}
    </>
  );
}

export function PickChip({ label, value, empty = "Pick a model", mark = true, tail, lit, only, align = "end", first, boxed, onPick }: { /** What it is, for its spoken name: "Usual model". */ label: string; value?: BotPick; /** What it says with none. */ empty?: string; mark?: boolean; /** A grey word after the model ("Default"). */ tail?: string; /** The pick a card asks about: a ring of ink round it. */ lit?: boolean; only?: (p: ProviderInfo) => boolean; align?: "start" | "end"; /** Rows pinned over the models. */ first?: (close: () => void) => ReactNode; /** In a row of Settings: the box every choice there stands in. */ boxed?: boolean; onPick: (pick: BotPick) => void }) {
  const providers = useEngine((s) => s.providers);
  const ref = value ? refOf(value) : undefined;
  const words = value ? [modelLabel(ref!, providers), value.effort && levelWord(value.effort), tail].filter(Boolean).join(", ") : empty;
  const held = (r: string) => r === ref && Boolean(value?.effort);
  return (
    <Pop
      label={`${label}: ${words}. Change it`}
      bare
      align={align}
      triggerClass={boxed ? "lc-mpop" : "lc-pc"}
      // The whole of it as a tip: in a narrow row a long name is cut, and its grey word isn't drawn (bot-page.css .lc-pf-set).
      triggerAttrs={{ title: words, "data-lit": lit ? "" : undefined }}
      trigger={
        <>
          {boxed ? <span className="lc-model">{value ? <PickWords pick={value} mark={mark} /> : empty}</span> : value ? <PickWords pick={value} mark={mark} /> : <span className="lc-pc-e">{empty}</span>}
          {tail && <span className="lc-pc-e" data-tail>{tail}</span>}
          <I.chevD size={boxed ? 12 : 11} />
        </>
      }
    >
      {(close) => (
        <ModelPicker
          value={ref}
          only={only ?? runsBots}
          autoFocus
          side="foot"
          onClose={close}
          first={first?.(close)}
          effort={{ of: (r) => (held(r) ? value!.effort! : ""), held, pick: (r, id) => onPick({ agent: `@${r}`, ...(id ? { effort: id } : {}) }) }}
          onPick={(r, how) => (pickSends(how) && r !== ref && onPick({ agent: `@${r}` }), pickCloses(how) && close())}
        />
      )}
    </Pop>
  );
}
