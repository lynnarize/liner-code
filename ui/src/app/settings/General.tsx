/*
  Settings › General: how Liner Code opens and a new session starts, when it tells you something, what most people never change
  (each fold says its value while shut), and at the foot the few shortcuts worth knowing with the way to all of them.
*/
import { LANGUAGES, languageOf, ROUTINES_ON, startOf, type Language } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { feedback } from "@liner/lib/feedback";
import { useEngine } from "../engine";
import { I } from "../icons";
import { setEnterMode, useEnterMode } from "../enter-mode.ts";
import { chooseLanguage } from "../language";
import { orList } from "../list-words";
import { accessOf, dollars, modelLabel, shortName } from "../model";
import * as os from "../os";
import { Select } from "../Select";
import { NamedSwitch } from "../ui";
import { FewKeys } from "./Keyboard";
import { Fold, Row as Field, RowMore, Section as Group, SubRow } from "./parts";
import { KEYBOARD_PAGE, type SettingsPage } from "./places";
import { fail, save } from "./shared";

export function General({ go, onSetup, sound }: { go: (p: SettingsPage, part?: string) => void; onSetup: () => void; sound: boolean }) {
  const enter = useEnterMode();
  const s = useEngine((x) => x.settings);
  const providers = useEngine((x) => x.providers);
  // What a new session really starts with (startOf, as Home reads it): Fusion, the one model, or nothing ready yet.
  const real = startOf(s, providers);
  const starts = !real ? "None ready" : real.sidekick ? "Fusion" : shortName(modelLabel(real.agent.slice(1), providers));
  const where = s.worktrees ? "A new worktree" : "This checkout";
  // What each fold under More holds now, said at its right end, so the page reads whole while they are shut.
  const writing = `${enter === "queue" ? "Enter queues it" : "Enter steers now"} · ${s.precheck !== false ? "checks on" : "checks off"}`;
  const spending = [(s.onLimit ?? "wait") === "carry" ? "Carries on at a limit" : "Waits at a limit", s.budgetUsd ? `$${s.budgetUsd} a month` : "", s.capUsd ? `stops at $${s.capUsd}` : ""].filter(Boolean).join(" · ");
  const idle = ({ 1: "after a day", 3: "after 3 days", 7: "after a week" } as Record<number, string>)[s.settleDays] ?? "";
  const settles = orList([s.settleOnMerge ? "when merged" : "", idle].filter(Boolean));
  const tidying = settles ? `Settles ${settles}` : "Never";
  const itself = s.usagePing !== false ? "Anonymous counts on" : "Anonymous counts off";
  return (
    <>
      {/* First, and each language in its own words: whoever can't read the one it is on finds it here. Every window loads again in the one picked (language.ts). */}
      <Group anchor="language">
        <Field title="Language" note="The app's words, and what your bots write to you in.">
          <Select name="Language" options={LANGUAGES.map((l) => ({ value: l.id, label: l.name }))} value={languageOf(s.language)} onValueChange={(v) => void chooseLanguage(v as Language, { at: "settings" }).catch(fail)} />
        </Field>
      </Group>
      <Group title="Starting">
        <Field title="Opens in" note="Code for sessions, Design for front ends, Security for looking after projects.">
          <Segmented
            size="sm"
            value={s.openIn ?? "code"}
            onValueChange={(v) => save({ openIn: v as "code" | "design" | "security" })}
            options={[
              { value: "code", label: "Code" },
              { value: "design", label: "Design" },
              { value: "security", label: "Security" },
            ]}
            aria-label="Liner opens in"
          />
        </Field>
        {/* One home per setting (board 5 topic 5): these two are changed on their own pages, beside what explains them, so
            General shows what's set and a › to that page, as its Permissions row does; two controls can never disagree. */}
        <Field title="New sessions start with" note="Who works on a new session, and whether a sidekick helps.">
          <button type="button" className="lc-st-link l-focus" aria-label={`New sessions start with ${starts}. Change it in Fusion and review`} onClick={() => go("agents", "fusion")}>
            {starts}
            <I.chevR size={14} />
          </button>
        </Field>
        <Field title="Where they work" note="A worktree is a branch and folder of its own, so sessions never edit the same files.">
          <button type="button" className="lc-st-link l-focus" aria-label={`New sessions work in ${where.toLowerCase()}. Change it in Worktrees`} onClick={() => go("projects", "worktrees")}>
            {where}
            <I.chevR size={14} />
          </button>
        </Field>
        {/* The level itself is picked under Permissions, where each one says what it lets through. */}
        <Field title="Permissions" note={accessOf(s.defaultAccess).note}>
          <button type="button" className="lc-st-link l-focus" onClick={() => go("permissions")}>
            {accessOf(s.defaultAccess).label}
            <I.chevR size={14} />
          </button>
        </Field>
      </Group>
      {/* Notifications had a place of their own; an old link to it lands here (settings/places.ts). */}
      <Group title="Notifications" anchor="notifications">
        <Field title="Tell me when a session needs me" note="A notification when an agent waits for you, finishes, or runs into a problem.">
          <NamedSwitch name="Tell me when a session needs me" checked={s.notify} onCheckedChange={(notify) => save({ notify })} />
        </Field>
        {/* The count and the ring are their own switches, and work whether notifications are on or off, so they aren't quieted with it. */}
        <RowMore lead={false}>
          <SubRow
            title={
              <>
                {os.windows ? "Mark them on the taskbar" : "Count them on the Dock"}
                <small className="lc-st-subnote">{os.windows ? "A red dot on the taskbar button while sessions need you." : "The Dock icon shows how many sessions need you."}</small>
              </>
            }
          >
            <NamedSwitch name={os.windows ? "Mark them on the taskbar" : "Count them on the Dock"} checked={s.badge} onCheckedChange={(badge) => save({ badge })} />
          </SubRow>
          <SubRow
            title={
              <>
                {os.windows ? "Show them in the notification area" : "Show them in the menu bar"}
                <small className="lc-st-subnote">A ring that counts what works and what waits; its menu opens a session or allows a request.</small>
              </>
            }
          >
            <NamedSwitch name={os.windows ? "Show them in the notification area" : "Show them in the menu bar"} checked={s.menuBar !== false} onCheckedChange={(menuBar) => save({ menuBar })} />
          </SubRow>
        </RowMore>
        <Field title="Sounds" note="Soft ticks when you pick, toggle and send.">
          <NamedSwitch name="Sounds" checked={sound} onCheckedChange={(on) => feedback.setEnabled(on)} />
        </Field>
      </Group>
      {/* What most people never change, in folds that each say their value while shut. */}
      <Group title="More" aside="Most people never change these">
        <Fold title="Writing a message" value={writing}>
          <Field title="Enter while an agent works" note={`What Enter does with a message you write while a turn runs. ${os.mod}Enter does the other.`}>
            <Segmented
              size="sm"
              value={enter}
              onValueChange={setEnterMode}
              options={[
                { value: "queue", label: "Queues it" },
                { value: "steer", label: "Steers now" },
              ]}
              aria-label="What Enter does"
            />
          </Field>
          {/* The prompt check (Precheck.tsx, engine/src/precheck.ts) and the note of your own changes (engine/src/edits.ts): both change what reaches the agent. */}
          <Field title="Check a message before it goes" note="A row over the box when a draft looks like several tasks. It reads only your words and never holds the message.">
            <NamedSwitch name="Check a message before it goes" checked={s.precheck !== false} onCheckedChange={(precheck) => save({ precheck })} />
          </Field>
          <Field title="Ask whether it belongs in this session" note="On a new subject, the tool's quick model asks one short question, on your plan or key. Off unless you turn it on." off={s.precheck === false}>
            <NamedSwitch name="Ask whether it belongs in this session" checked={s.precheckModel === true} disabled={s.precheck === false} onCheckedChange={(precheckModel) => save({ precheckModel })} />
          </Field>
          <Field title="Tell the agent which files changed" note="Names and line counts only, never what's in them, ahead of your message.">
            <NamedSwitch name="Tell the agent which files changed between turns" checked={s.shareEdits !== false} onCheckedChange={(shareEdits) => save({ shareEdits })} />
          </Field>
        </Fold>
        <Fold title="Usage and spending" value={spending}>
          <Field title="When a tool runs out of usage" note="Carry on: another account or a ready model takes over, with the conversation so far.">
            <Segmented
              size="sm"
              value={s.onLimit ?? "wait"}
              onValueChange={(v) => save({ onLimit: v as "wait" | "carry" })}
              options={[
                { value: "wait", label: "Wait for it" },
                { value: "carry", label: "Carry on" },
              ]}
              aria-label="When a tool runs out of usage"
            />
          </Field>
          <Field title="Carry on when the limit resets" note="A session waiting on its tool's limit goes on a minute after it resets. Off unless you turn it on.">
            <NamedSwitch name="Carry on when the limit resets" checked={s.resumeAtReset ?? false} onCheckedChange={(resumeAtReset) => save({ resumeAtReset })} />
          </Field>
          <Field title="Monthly budget" note="Usage shows how much is gone. Nothing stops at it.">
            <span className="lc-st-budget">
              <span className="lc-quiet">$</span>
              <input
                className="lc-input"
                key={s.budgetUsd ?? 0}
                defaultValue={s.budgetUsd || ""}
                placeholder="None"
                inputMode="decimal"
                aria-label="Monthly budget in dollars"
                onBlur={(e) => {
                  const n = Math.round(dollars(e.target.value));
                  // The field says what's kept, whatever was typed.
                  e.target.value = n ? String(n) : "";
                  if (n !== (s.budgetUsd ?? 0)) save({ budgetUsd: n });
                }}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              />
            </span>
          </Field>
          <Field title="Spend limit" note={`A session${ROUTINES_ON ? " or routine run" : ""} that spends this much stops and tells you; only Claude Code reports cost.`}>
            <span className="lc-st-budget">
              <span className="lc-quiet">$</span>
              <input
                className="lc-input"
                key={s.capUsd ?? 0}
                defaultValue={s.capUsd || ""}
                placeholder="None"
                inputMode="decimal"
                aria-label="Spend limit per session in dollars"
                onBlur={(e) => {
                  const n = Math.round(dollars(e.target.value) * 100) / 100;
                  e.target.value = n ? String(n) : "";
                  if (n !== (s.capUsd ?? 0)) save({ capUsd: n });
                }}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              />
            </span>
          </Field>
        </Fold>
        <Fold title="Tidying up sessions" value={tidying}>
          <Field title="Settle when its pull request merges" note="Settled sessions fold away under Settled, still searchable. Off unless you turn it on.">
            <NamedSwitch name="When its pull request merges" checked={s.settleOnMerge ?? false} onCheckedChange={(settleOnMerge) => save({ settleOnMerge })} />
          </Field>
          {/* Only about routine runs, so it goes while routines are switched off (contracts, ROUTINES_ON). */}
          {ROUTINES_ON && (
            <Field title="When a routine run handled everything itself" note="A run that waits for you stays in its project.">
              <NamedSwitch name="When a routine run handled everything itself" checked={s.settleOnRoutine ?? false} onCheckedChange={(settleOnRoutine) => save({ settleOnRoutine })} />
            </Field>
          )}
          <Field title="Settle when nothing happens for a while" note="Only sessions that wait on nothing from you.">
            <Segmented
              size="sm"
              value={String(s.settleDays)}
              onValueChange={(v) => save({ settleDays: Number(v) })}
              options={[
                { value: "0", label: "Never" },
                { value: "1", label: "1 day" },
                { value: "3", label: "3 days" },
                { value: "7", label: "A week" },
              ]}
              aria-label="Settle after"
            />
          </Field>
        </Fold>
        {/* Anonymous usage counts (engine/src/usage-ping.ts): on unless turned off, and off drops what was counted. */}
        <Fold title="Liner Code itself" value={itself}>
          <Field title="Share anonymous usage counts" note="Once a day: an install id, the version, your OS and chip, and token counts. Never your code, words, projects or models.">
            <NamedSwitch name="Share anonymous usage counts" checked={s.usagePing !== false} onCheckedChange={(usagePing) => save({ usagePing })} />
          </Field>
          {/* Another tool's sign-in is read only with this on (engine/src/providers/opencode-go.ts). */}
          <Field title="Read OpenCode Go's key for its limits" note="Sends the Go key OpenCode or Hermes saved to opencode.ai only, to show what your plan has left. Off unless you turn it on.">
            <NamedSwitch name="Read OpenCode Go's key for its limits" checked={s.readGoKey === true} onCheckedChange={(readGoKey) => save({ readGoKey })} />
          </Field>
          <Field title="Show the Demo" note="A scripted agent and sample project, for trying Liner Code without a model or account.">
            <NamedSwitch name="Show the Demo" checked={s.showDemo === true} onCheckedChange={(showDemo) => save({ showDemo })} />
          </Field>
          <Field title="Run the setup again" note={`Find the agent tools on ${os.here}, add projects, and choose how you work.`}>
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => (save({ onboarded: false }), onSetup())}>
              Start setup
            </button>
          </Field>
        </Fold>
      </Group>
      <FewKeys onAll={() => go("general", KEYBOARD_PAGE)} />
    </>
  );
}
