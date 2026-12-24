/* Settings › Permissions: what an agent may do without asking, what always asks, and rules of your own. */
import { useEffect, useState } from "react";
import type { Access } from "@contracts";
import { RadioGroup } from "@liner/components/radio-group/radio-group";
import { CONFIRM_LAPSE, confirmPress } from "../confirm";
import { useEngine } from "../engine";
import { I } from "../icons";
import { ACCESS_LEVELS } from "../model";
import { Select } from "../Select";
import { NamedSwitch, UnfoldRows } from "../ui";
import { Row as Field, Section as Group } from "./parts";
import { save } from "./shared";

/** Last-match-wins glob permission matrix (allow / ask / deny) evaluated before Auto allowlists. */
function PermissionMatrix({ rules, onSave }: { rules: { kind: "command" | "path"; pattern: string; action: "allow" | "ask" | "deny" }[]; onSave: (next: { kind: "command" | "path"; pattern: string; action: "allow" | "ask" | "deny" }[]) => void }) {
  const [kind, setKind] = useState<"command" | "path">("command");
  const [pattern, setPattern] = useState("");
  const [action, setAction] = useState<"allow" | "ask" | "deny">("deny");
  // The rule whose × was pressed once, and when (confirm.ts): a deny dropped by a stray click would quietly let a step through.
  const [sure, setSure] = useState<{ key: string; at: number } | null>(null);
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(null), CONFIRM_LAPSE);
    return () => clearTimeout(t);
  }, [sure]);
  const add = () => {
    const p = pattern.trim();
    if (!p) return;
    onSave([...rules, { kind, pattern: p, action }]);
    setPattern("");
  };
  return (
    <Group title="Permission rules" note="The last match wins, and Deny beats Auto. At Full access, or where a tool's own Auto lets a step through, nothing is asked, so no rule is read.">
      <Field title="Command and path globs" below>
        <div className="lc-mem">
          <UnfoldRows className="lc-mem-un">{rules.map((r, i) => {
            // Told apart by what it says, not by its place: one taken out leaves the others who they were.
            const same = (x: (typeof rules)[number]) => x.kind === r.kind && x.pattern === r.pattern && x.action === r.action;
            const key = `${r.kind}:${r.action}:${r.pattern}:${rules.slice(0, i).filter(same).length}`;
            const asked = sure?.key === key;
            return (
              <div key={key} className="lc-mem-row">
                <span className="lc-mono">
                  <b>{r.action === "deny" ? "DENY" : r.action === "ask" ? "ASK" : "ALLOW"}</b> · {r.kind === "path" ? "path" : "command"}: {r.pattern}
                </span>
                {/* The first press asks, as a project's Remove does; the second click of a double-click is held back. */}
                <button
                  type="button"
                  className={asked ? "lc-btn" : "lc-ib l-focus"}
                  data-kind={asked ? "danger" : undefined}
                  data-size={asked ? "sm" : undefined}
                  aria-label={asked ? `Remove rule ${r.pattern}: press again to remove it` : `Remove rule ${r.pattern}`}
                  onBlur={() => setSure(null)}
                  onClick={() => {
                    const now = performance.now();
                    const step = confirmPress(sure?.key === key ? sure.at : null, now);
                    if (step === "ask") return setSure({ key, at: now });
                    if (step === "wait") return;
                    setSure(null);
                    onSave(rules.filter((_, j) => j !== i));
                  }}
                >
                  {asked ? "Remove it" : <I.close size={16} />}
                </button>
              </div>
            );
          })}</UnfoldRows>
          <form
            className="lc-mem-add"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            {/* The app's own pickers, not the system's: the group names each for a screen reader, as aria-label did. */}
            <span role="group" aria-label="Rule kind" className="lc-st-rulesel" data-w="kind">
              <Select name="Rule kind" className="lc-st-sel" options={[{ value: "command", label: "Command" }, { value: "path", label: "Path" }]} value={kind} onValueChange={(v) => setKind(v as "command" | "path")} />
            </span>
            <input className="lc-input lc-mono" value={pattern} onChange={(e) => setPattern(e.target.value)} placeholder={kind === "command" ? "git push* or npm publish*" : "**/.env* or secrets/**"} aria-label="Glob pattern" />
            <span role="group" aria-label="Rule action" className="lc-st-rulesel" data-w="action">
              <Select name="Rule action" className="lc-st-sel" options={[{ value: "deny", label: "Deny" }, { value: "ask", label: "Ask" }, { value: "allow", label: "Allow" }]} value={action} onValueChange={(v) => setAction(v as "allow" | "ask" | "deny")} />
            </span>
            <button type="submit" className="lc-btn" data-kind="plain" data-size="sm" disabled={!pattern.trim()}>
              Add
            </button>
          </form>
        </div>
      </Field>
    </Group>
  );
}

export function Safety() {
  const s = useEngine((x) => x.settings);
  return (
    <>
      {/* Named for what it holds, not the page's own name again: the level a new session starts at. */}
      <Group title="New sessions" note="What a new session may do without asking; a session can change it from its message box.">
        <div className="lc-st-radios">
          <RadioGroup label="Permissions" showLabel={false} value={s.defaultAccess} onValueChange={(v) => save({ defaultAccess: v as Access })} options={ACCESS_LEVELS.map((l) => ({ value: l.id, label: l.label, description: l.note }))} />
        </div>
      </Group>
      {/* What holds whatever you set is said in the group's note, so a row in the card is always something you can change. */}
      <Group title="Always asks" note="Agents never commit, push or merge on their own: Commit stays a press in the Changes panel.">
        <Field title="Commands that can't be undone" note="Even in Full access: force pushes, rm -rf, sudo, publishing. They come back to you as a request.">
          <NamedSwitch name="Always ask before commands that can't be undone" checked={s.guardDestructive} onCheckedChange={(guardDestructive) => save({ guardDestructive })} />
        </Field>
      </Group>
      <PermissionMatrix rules={s.permissionRules ?? []} onSave={(permissionRules) => save({ permissionRules })} />
    </>
  );
}
