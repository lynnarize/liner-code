/*
  Settings › General: the language, your name and the first page, what a new session starts with, when it tells you, what it may spend, writing to an
  agent, when finished sessions fold away, and the few shortcuts worth knowing with the way to all of them.
*/
import { useRef } from "react";
import { LANGUAGES, languageOf, ROUTINES_ON, startOf, type Access, type Language } from "@contracts";
import { feedback } from "@liner/lib/feedback";
import { serverName } from "../bots/server-words";
import { useEngine } from "../engine";
import { setEnterMode, useEnterMode, type EnterMode } from "../enter-mode.ts";
import { chooseLanguage } from "../language";
import { ACCESS_LEVELS, modelLabel, shortName } from "../model";
import { StartPick } from "../Models";
import * as os from "../os";
import { startSaid } from "../start-words.ts";
import { AmountRow } from "./Amount";
import { useSetting } from "./defaults";
import { FewKeys, Keyboard } from "./Keyboard";
import { ChoiceRow, Row, Section, SettingChoice, SettingSwitch, SwitchRow } from "./parts";
import { KEYBOARD_PAGE } from "./places";
import { fail, save } from "./shared";
import { VoiceGroup } from "./Voice";

export function General({ open, onOpen, sound }: { open: string | null; onOpen: (id: string | null) => void; onSetup: () => void; sound: boolean }) {
  const enter = useEnterMode();
  const language = useEngine((x) => x.settings.language);
  const checks = useEngine((x) => x.settings.precheck !== false);
  // With Always ask before anything permanent off (Permissions), Full access asks nothing at all, so its line says that.
  const guard = useEngine((x) => x.settings.guardDestructive);
  const budget = useSetting("budgetUsd", (s) => s.budgetUsd ?? 0);
  const cap = useSetting("capUsd", (s) => s.capUsd ?? 0);
  if (open === KEYBOARD_PAGE) return <Keyboard />;
  return (
    <>
      <Section title="Basics" anchor="basics">
        {/* First, and each language in its own words: whoever can't read the one it is on finds it here. Every window loads again in the one picked (language.ts). */}
        <ChoiceRow title="Language" note="For the app and your bots." words="bahasa indonesia english inggris translate" value={languageOf(language)} options={LANGUAGES.map((l) => ({ value: l.id, label: l.name }))} onPick={(v) => void chooseLanguage(v as Language, { at: "settings" }).catch(fail)} />
        <NameRow />
        <SettingChoice title="Liner opens in" note="The first page you see." words="open launch start design front end" keys="openIn" read={(s) => s.openIn ?? "code"} options={[{ value: "code", label: "Code" }, { value: "design", label: "Design" }, { value: "security", label: "Security" }]} />
      </Section>
      <Section title="New sessions" anchor="sessions">
        <StartRow />
        <SettingChoice title="Works in" note="Your folder, or a copy of its own." words="worktree checkout branch where they work" keys="worktrees" read={(s) => (s.worktrees ? "copy" : "folder")} write={(v) => ({ worktrees: v === "copy" })} options={[{ value: "folder", label: "Your folder" }, { value: "copy", label: "A copy each" }]} />
        <SettingChoice<Access> title="Permissions" note="What it may do without asking." words="access auto manual reviewer full" keys="defaultAccess" read={(s) => s.defaultAccess} options={ACCESS_LEVELS.map((l) => ({ value: l.id, label: l.label, hint: l.id === "full" && !guard ? "Never asks" : l.brief }))} />
      </Section>
      {/* Notifications had a place of their own; an old link to it lands here (settings/places.ts). */}
      <Section title="Notifications" anchor="notifications">
        <SettingSwitch title="When a session needs you" note="Questions, problems and finished work." words="notify notification alert tell me" keys="notify" read={(s) => s.notify} />
        {/* The count and the ring are their own switches, and work whether notifications are on or off. */}
        <SettingSwitch title={os.windows ? "Taskbar mark" : "Dock count"} note={os.windows ? "A red dot while sessions wait for you." : "How many wait for you."} words="dock badge taskbar" keys="badge" read={(s) => s.badge} />
        <SettingSwitch title={os.windows ? "Notification area ring" : "Menu bar ring"} note={os.windows ? "Answer from the notification area." : "Answer from the menu bar."} words="tray menu bar notification area" keys="menuBar" read={(s) => s.menuBar !== false} />
        <SwitchRow title="Sounds" note="Soft ticks as you work." words="sound feedback" checked={sound} onChange={(on) => feedback.setEnabled(on)} back={sound ? () => feedback.setEnabled(false) : undefined} />
      </Section>
      <Section title="Limits" anchor="limits">
        <SettingChoice title="When a plan runs out" note="Wait, or go on with another model." words="usage limit carry on" keys="onLimit" read={(s) => s.onLimit ?? "wait"} options={[{ value: "wait", label: "Wait" }, { value: "carry", label: "Use another model" }]} />
        <SettingSwitch title="Go on after the reset" note="Waiting sessions start again." words="carry on limit resets" keys="resumeAtReset" read={(s) => s.resumeAtReset === true} />
        {/* Off unless turned on (engine/src/compact-ahead.ts): it uses the plan with nobody there, and the line says so. Only Claude Code tells when its cache runs out. */}
        <SettingSwitch title="Compact before the cache expires" note={<span className="lc-st-whole">Long, quiet Claude sessions only. A summary loses some detail, and it uses your plan even if you never come back.</span>} words="compact summary context long session tokens idle cache expired" keys="compactAhead" read={(s) => s.compactAhead === true} />
        <AmountRow title="Monthly budget" note="Shows what is left. Nothing stops." words="spend spending dollars" amounts={[20, 50, 100]} whole value={budget.value} onPick={budget.set} back={budget.back} />
        {/* Only a tool that reports its cost can be held to it: Claude Code, and OpenCode and Liner Code Cli for a model whose price they know. */}
        <AmountRow title="Session limit" note={ROUTINES_ON ? "Stops a session or a routine at this cost." : "Stops a session at this cost, if its tool reports it."} words="spend limit spending dollars cap" amounts={[5, 10, 25]} value={cap.value} onPick={cap.set} back={cap.back} />
        {/* Another tool's sign-in is read only with this on (engine/src/providers/opencode-go.ts). */}
        <SettingSwitch title="OpenCode Go limits" note="Asks opencode.ai with the key OpenCode or Hermes saved." words="read opencode go's key hermes usage plan" keys="readGoKey" read={(s) => s.readGoKey === true} />
      </Section>
      <Section title="Writing" anchor="writing">
        <ChoiceRow<EnterMode> title="Enter while an agent works" note="Wait your turn, or steer it now." words="queue steer send" value={enter} options={[{ value: "queue", label: "Queue", hint: `${os.mod}Enter steers it now` }, { value: "steer", label: "Steer", hint: `${os.mod}Enter queues it` }]} onPick={setEnterMode} back={enter === "queue" ? undefined : () => setEnterMode("queue")} />
        {/* The prompt check (Precheck.tsx, engine/src/precheck.ts) and the note of your own changes (engine/src/edits.ts): both change what reaches the agent. */}
        <SettingSwitch title="Spot several tasks" note="Offers to split a long message." words="check a message before it goes precheck prompt draft" keys="precheck" read={(s) => s.precheck !== false} />
        <SettingSwitch title="Check it fits the session" note={checks ? "Asks when the subject changes. Uses your plan." : "Needs Spot several tasks on."} words="belongs subject unrelated quick haiku" keys="precheckModel" read={(s) => s.precheckModel === true} off={!checks} disabled={!checks} />
        <SettingSwitch title="Send changed file names" note="Names and line counts, never what is in them." words="tell the agent which files changed share edits between turns" keys="shareEdits" read={(s) => s.shareEdits !== false} />
      </Section>
      <VoiceGroup />
      <Section title="Finished sessions" anchor="finished">
        <SettingSwitch title="Settle once merged" note="Folds it away. Search still finds it." words="pull request merges done tidy" keys="settleOnMerge" read={(s) => s.settleOnMerge === true} />
        {/* Only about routine runs, so it goes while routines are switched off (contracts, ROUTINES_ON). */}
        {ROUTINES_ON && <SettingSwitch title="Settle a routine's run" note="When it handled everything itself." keys="settleOnRoutine" read={(s) => s.settleOnRoutine === true} />}
        <SettingChoice title="Settle when quiet" note="After this long with no news." words="nothing happens idle days done tidy" keys="settleDays" read={(s) => String(s.settleDays)} write={(v) => ({ settleDays: Number(v) })} options={[{ value: "0", label: "Never" }, { value: "1", label: "1 day" }, { value: "3", label: "3 days" }, { value: "7", label: "A week" }]} />
      </Section>
      <FewKeys onAll={() => onOpen(KEYBOARD_PAGE)} />
    </>
  );
}

/** What you are called: kept as you leave the field or press Enter, dropped by Escape, and none once it is emptied. The foot of Settings' list goes to it (Settings.tsx). */
function NameRow() {
  const name = useEngine((x) => x.settings.name ?? "");
  // A server's page has that server's settings, and a name stays on the computer it was typed on.
  const away = useEngine((x) => serverName(x) !== undefined);
  const dropped = useRef(false);
  const keep = (el: HTMLInputElement) => {
    const said = el.value.trim();
    if (dropped.current || said === name) el.value = name;
    else save({ name: said });
    dropped.current = false;
  };
  if (away) return null;
  return (
    <Row title="Your name" note={`Stays on ${os.here}.`} words="user name profile called account who i am workspace">
      <input className="lc-input lc-st-name" data-your-name key={name} defaultValue={name} maxLength={60} placeholder="Add your name" aria-label="Your name" autoComplete="off" spellCheck={false} onBlur={(e) => keep(e.currentTarget)} onKeyDown={(e) => (e.key === "Enter" && !e.nativeEvent.isComposing ? e.currentTarget.blur() : e.key === "Escape" ? (e.preventDefault(), (dropped.current = true), e.currentTarget.blur()) : undefined)} />
    </Row>
  );
}

/** What a new session starts with: Fusion, or one of the ready models (Models.tsx). Unset, it is what is ready (contracts startOf). */
function StartRow() {
  const start = useSetting("start", (s) => s.start);
  const settings = useEngine((x) => x.settings);
  const providers = useEngine((x) => x.providers);
  const real = startOf(settings, providers);
  // A model saved whose tool isn't ready starts nothing: then the line says what does, and that yours waits (start-words.ts).
  const waits = Boolean(settings.start?.startsWith("@") && settings.start !== real?.agent);
  const note = !real && !waits ? "No model is ready yet." : waits ? <span className="lc-st-whole">{startSaid(settings, providers, (ref) => shortName(modelLabel(ref, providers)))}</span> : "Who works on it.";
  return (
    <Row title="Model" note={note} words="start with fusion pair sidekick lead" back={start.back}>
      <span className="lc-st-modelpick">
        <StartPick value={start.value ?? (real?.sidekick ? "pair" : "best")} onPick={(v) => start.set(v)} />
      </span>
    </Row>
  );
}
