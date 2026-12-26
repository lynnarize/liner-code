/*
  Settings › Permissions: what a new session may do without asking, as four levels side by side with what each lets by (level-steps.ts, held to the engine by a
  test), what always asks, and rules of your own.
*/
import { Fragment, useEffect, useState } from "react";
import type { PermissionRule } from "@contracts";
import { CONFIRM_LAPSE } from "../confirm";
import { useEngine } from "../engine";
import { I } from "../icons";
import { ACCESS_LEVELS } from "../model";
import { Select } from "../Select";
import { Unfold, UnfoldRows } from "../ui";
import { useSetting } from "./defaults";
import { LEVELS, levelLets, STEPS, type Lets, type StepKind } from "./level-steps.ts";
import { ActionRow, ChoiceRow, FactRow, Picture, Section, SmallButton, SwitchRow } from "./parts";
import { save } from "./shared";
import "./permissions.css";

const STEP_ICONS: Record<StepKind, React.ReactNode> = { read: <I.eye size={18} />, edit: <I.edit size={18} />, test: <I.terminal size={18} />, unusual: <I.help size={18} />, permanent: <I.alert size={18} /> };
const LETS: Record<Lets, { label: string; icon: React.ReactNode }> = { go: { label: "Goes", icon: <I.check size={16} /> }, ask: { label: "Asks", icon: <I.hand size={16} /> }, review: { label: "Reviewer", icon: <I.shield size={16} /> } };

/** The four levels as columns to pick from, each with what it does with every kind of step. */
function Levels({ value, guard, onPick }: { value: string; guard: boolean; onPick: (level: (typeof LEVELS)[number]) => void }) {
  return (
    <div
      className="lc-lvt"
      role="radiogroup"
      aria-label="What a new session may do without asking"
      onKeyDown={(e) => {
        const by = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
        const at = LEVELS.findIndex((l) => l === value);
        if (!by) return;
        e.preventDefault();
        const next = LEVELS[(at + by + LEVELS.length) % LEVELS.length];
        onPick(next);
        e.currentTarget.querySelector<HTMLElement>(`[data-level="${next}"]`)?.focus();
      }}
    >
      <div className="lc-lvt-steps" aria-hidden>
        {STEPS.map((s) => (
          <span key={s.kind}>
            {STEP_ICONS[s.kind]}
            {s.label}
          </span>
        ))}
      </div>
      {LEVELS.map((l) => {
        const on = value === l;
        return (
          <button key={l} type="button" role="radio" aria-checked={on} tabIndex={on || (!LEVELS.some((x) => x === value) && l === "auto") ? 0 : -1} data-level={l} data-on={on || undefined} className="lc-lvt-l l-focus" onClick={() => onPick(l)}>
            <b>{ACCESS_LEVELS.find((x) => x.id === l)?.label}</b>
            {STEPS.map((s) => {
              const lets = levelLets(l, s.kind, guard);
              return (
                <span key={s.kind} className="lc-lvt-c" data-lets={lets}>
                  {LETS[lets].icon}
                  <span className="l-sr-only">{s.label}: </span>
                  {LETS[lets].label}
                </span>
              );
            })}
          </button>
        );
      })}
    </div>
  );
}

const ACTIONS: { value: PermissionRule["action"]; label: string }[] = [
  { value: "ask", label: "Always asks" },
  { value: "deny", label: "Never" },
  { value: "allow", label: "Goes ahead" },
];
/** In a rule's own list, under the three things it can do. */
const REMOVE = "remove";

/** Your rules for commands and files, read before a level's own (patches.ts permissionFor): the last one that fits wins. */
function Rules() {
  const rules = useEngine((x) => x.settings.permissionRules);
  const list = rules ?? [];
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<PermissionRule["kind"]>("command");
  const [pattern, setPattern] = useState("");
  const [action, setAction] = useState<PermissionRule["action"]>("ask");
  // The rule whose Remove was picked, which then asks (confirm.ts): one that keeps a step out, dropped by a stray press, would quietly let it through.
  // It lets go of the ask as every other does, a little later or when the focus leaves it.
  const [sure, setSure] = useState<string | null>(null);
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(null), CONFIRM_LAPSE);
    return () => clearTimeout(t);
  }, [sure]);
  const put = (permissionRules: PermissionRule[]) => save({ permissionRules });
  const add = () => {
    const p = pattern.trim();
    if (!p) return;
    put([...list, { kind, pattern: p, action }]);
    setPattern("");
    setAdding(false);
  };
  return (
    <Section title="Rules" anchor="rules">
      <UnfoldRows className="lc-st-unrows">
        {list.map((r, i) => {
          // Told apart by what it says, not by its place: one taken out leaves the others who they were.
          const same = (x: PermissionRule) => x.kind === r.kind && x.pattern === r.pattern;
          const key = `${r.kind}:${r.pattern}:${list.slice(0, i).filter(same).length}`;
          if (sure === key)
            return (
              <ActionRow
                key={key}
                title={<span className="lc-mono">{r.pattern}</span>}
                note={<span className="lc-st-whole">{r.action === "allow" ? "Without it, this asks again where the level asks." : "Without it, the level alone decides, and this may go ahead."}</span>}
                action="Remove it"
                danger
                asked
                onBlur={() => setSure(null)}
                onAct={() => (setSure(null), put(list.filter((_, j) => j !== i)))}
              />
            );
          return (
            <ChoiceRow
              key={key}
              title={<span className="lc-mono">{r.pattern}</span>}
              note={r.kind === "path" ? "File." : "Command."}
              words="rule glob pattern allow deny ask"
              value={r.action as string}
              options={[...ACTIONS, { value: REMOVE, label: "Remove…", group: "" }]}
              onPick={(v) => (v === REMOVE ? setSure(key) : put(list.map((x, j) => (j === i ? { ...x, action: v as PermissionRule["action"] } : x))))}
            />
          );
        })}
      </UnfoldRows>
      <ActionRow title="Add a rule" note="The last one that fits wins." words="rule glob pattern command path file" action="Add" onAct={() => setAdding(true)} disabled={adding} />
      <Unfold open={adding} className="lc-st-unfold">
        <form
          className="lc-st-form"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
          onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && (e.preventDefault(), e.stopPropagation(), setAdding(false))}
        >
          <div className="lc-rule-new">
            <Select name="What it is for" width={130} align="start" options={[{ value: "command", label: "Command" }, { value: "path", label: "File" }]} value={kind} onValueChange={(v) => setKind(v as PermissionRule["kind"])} />
            <input className="lc-input lc-mono" value={pattern} onChange={(e) => setPattern(e.target.value)} placeholder={kind === "command" ? "git push* or npm publish*" : "**/.env* or secrets/**"} aria-label={kind === "command" ? "The command, * for anything" : "The file, * for anything"} />
            <Select name="What happens" width={150} options={ACTIONS} value={action} onValueChange={(v) => setAction(v as PermissionRule["action"])} />
          </div>
          <div className="lc-st-form-f">
            <SmallButton onClick={() => (setAdding(false), setPattern(""))}>Cancel</SmallButton>
            <SmallButton main disabled={!pattern.trim()} onClick={add}>
              Add rule
            </SmallButton>
          </div>
        </form>
      </Unfold>
      {/* Said whole: a rule that keeps something out keeps nothing out where nobody is asked. */}
      <UnfoldRows className="lc-st-unrows">{list.length > 0 && <FactRow key="unread" title="When no rule is read" note={<span className="lc-st-whole">At Full access, and where a tool’s own Auto lets a step through, nothing is asked, so no rule is read.</span>} />}</UnfoldRows>
    </Section>
  );
}

export function Safety() {
  const level = useSetting("defaultAccess", (s) => s.defaultAccess);
  const guard = useSetting("guardDestructive", (s) => s.guardDestructive);
  return (
    <Fragment>
      <Section title="Level" anchor="level">
        <Picture>
          <Levels value={level.value} guard={guard.value} onPick={level.set} />
        </Picture>
        <SwitchRow
          title="Always ask before anything permanent"
          note={guard.value ? "Force push, deleting folders, publishing." : <span className="lc-st-whole" data-tone="warn">Off. At Full access, a force push, a deleted folder or a publish goes ahead with nobody asked.</span>}
          words="guard destructive rm force push sudo publish full access"
          checked={guard.value}
          onChange={guard.set}
          back={guard.back}
        />
        <FactRow title="Commit, push and merge" note="Liner never does these by itself." words="commit push merge on their own" fact="Your press" />
      </Section>
      <Rules />
    </Fragment>
  );
}
