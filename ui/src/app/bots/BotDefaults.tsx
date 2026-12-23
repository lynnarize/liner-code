/*
  Settings › Bots, "Sessions bots start": what the sessions every bot starts run on, what a bot asks for when a job is tricky,
  and when it asks you before it starts one (Settings.botDefaults). A bot's own pick, in its profile, comes first. Then "Talking to
  each other": which bots may write to which, and after how many messages they stop and ask you; there is always a stop. They are
  all yours alone: no agent has a tool that reaches them.
*/
import type { BotDefaults as Defaults } from "@contracts";
import { BETWEEN_CHOICES, betweenMax, mainBot, pickWords, yourPick } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { Row, Section } from "../settings/parts";
import { NamedSwitch, Row as MenuRow } from "../ui";
import { strongerWords } from "./page-words";
import { PickChip } from "./PickChip";
import { ASKS } from "./SessionModels";
import "./bot-page.css";

export function BotDefaults() {
  const settings = useEngine((s) => s.settings);
  const providers = useEngine((s) => s.providers);
  const now = settings.botDefaults ?? {};
  const save = (p: Partial<Defaults>) => void rpc("settings.save", { botDefaults: { ...now, ...p } }).catch((e: Error) => toast.error(e.message));
  const yours = yourPick(settings, providers);
  const main = mainBot(useEngine((s) => s.bots))?.name;
  const most = betweenMax(now);
  // Whose order "stronger" goes by, said for the tools that are here.
  const strong = strongerWords(providers);
  return (
    <div className="lc-botdefs">
      <Section title="Sessions bots start">
        <Row title="Model" note={now.model === "yours" ? (yours ? `${pickWords(yours, providers)} now. A bot's own pick, if it has one, is in its profile.` : "Your sessions start on a model bots can't use, so each bot uses its own.") : "The one each bot thinks with, unless its profile says another."}>
          <Segmented<"yours" | "own"> size="sm" aria-label="The model bots' sessions run on" value={now.model ?? "own"} onValueChange={(model) => save({ model })} options={[{ value: "yours", label: "Same as yours" }, { value: "own", label: "Each bot’s own" }]} />
        </Row>
        <Row title="For tricky jobs" note={`What a bot asks for when a job needs more. ${strong.note}`}>
          <PickChip label="The model for tricky jobs" value={now.strong} empty={strong.none} first={(close) => <MenuRow title={strong.none} rove on={!now.strong} icon={<I.settings size={14} />} onPick={() => (now.strong && save({ strong: undefined }), close())} />} onPick={(strong) => save({ strong })} />
        </Row>
        <Row title="A bot asks before a session" note={now.asks === "never" ? "A bot uses its model for tricky jobs without asking you." : now.asks === "every" ? "Asking every time slows big jobs down." : "Only when it wants a stronger model than its usual one."}>
          <Segmented size="sm" aria-label="A bot asks before a session" value={now.asks ?? "stronger"} onValueChange={(asks) => save({ asks })} options={ASKS.map((a) => ({ value: a.id, label: a.label }))} />
        </Row>
        <Row title="A new bot asks once" note="Before its first session, it asks which model to use.">
          <NamedSwitch name="A new bot asks once which model to use" checked={now.askOnce !== false} onCheckedChange={(askOnce) => save({ askOnce })} />
        </Row>
      </Section>
      <Section title="Talking to each other">
        <Row title="Bots can message" note={now.message === "none" ? "No bot writes to another by itself. A plan you start still gives each its part." : now.message === "main" ? `Only to and from ${main ?? "your main bot"}. ${main ? "The others don't write to each other." : "You have no main bot now, so none can."}` : "Any bot may write to another by itself. Both chats show it."}>
          <Segmented<"any" | "main" | "none"> size="sm" aria-label="Which bots a bot can message" value={now.message ?? "any"} onValueChange={(m) => save({ message: m === "any" ? undefined : m })} options={[{ value: "any", label: "Any bot" }, { value: "main", label: "Main bot only" }, { value: "none", label: "No bot" }]} />
        </Row>
        <Row title={`Pause after ${most} messages`} note="Bots stop and ask you when they talk this much without you.">
          <Segmented size="sm" aria-label="How many messages go between bots before they pause" value={String(most)} onValueChange={(n) => save({ pauseAfter: Number(n) })} options={BETWEEN_CHOICES.map((n) => ({ value: String(n), label: String(n) }))} />
        </Row>
      </Section>
    </div>
  );
}
