/*
  Settings › Bots, Sessions they start: what the sessions every bot starts run on, what a bot asks for when a job is tricky,
  and when it asks you before it starts one (Settings.botDefaults). A bot's own pick, in its profile, comes first. Then how many
  run their routines at once, which only the tool they run on changes (engine/src/bot-wakes.ts hasPlace). Then Between
  bots: which may write to which, and after how many messages they stop and ask you; there is always a stop. They are
  all yours alone: no agent has a tool that reaches them.
*/
import type { BotAsks, BotDefaults as Defaults, BotPick, Settings } from "@contracts";
import { BETWEEN_CHOICES, betweenMax, mainBot, WAKES_AT_ONCE, yourPick } from "@contracts";
import { useEngine } from "../engine";
import { I } from "../icons";
import { useSetting } from "../settings/defaults";
import { Row, Section, SettingChoice, SettingSwitch } from "../settings/parts";
import { Row as MenuRow } from "../ui";
import { pickSaid, strongerWords } from "./page-words";
import { PickChip } from "./PickChip";
import { ASKS } from "./SessionModels";

export function BotDefaults() {
  const settings = useEngine((s) => s.settings);
  const providers = useEngine((s) => s.providers);
  const now = settings.botDefaults ?? {};
  const put = (p: Partial<Defaults>): Partial<Settings> => ({ botDefaults: { ...now, ...p } });
  const yours = yourPick(settings, providers);
  const main = mainBot(useEngine((s) => s.bots))?.name;
  // Whose order "stronger" goes by, said for the tools that are here.
  const strong = strongerWords(providers);
  const pick = useSetting("botDefaults", (s): BotPick | undefined => s.botDefaults?.strong, (strong) => put({ strong }));
  return (
    <>
      <Section title="Sessions they start" anchor="starts">
        <SettingChoice<"own" | "yours"> title="Model" note={now.model === "yours" && !yours ? "Yours can’t run a bot’s work, so each uses its own." : "What their work runs on."} words="defaults profile" keys="botDefaults" read={(s) => s.botDefaults?.model ?? "own"} write={(model) => put({ model })} options={[{ value: "own", label: "Each bot’s own", hint: "As its profile says" }, { value: "yours", label: "The same as yours", ...(yours ? { hint: pickSaid(yours, providers) } : {}) }]} />
        <Row title="Tricky jobs" note="When a job needs more." words="stronger model for tricky jobs" back={pick.back}>
          <PickChip boxed label="The model for tricky jobs" value={pick.value} empty={strong.none} first={(close) => <MenuRow title={strong.none} note={strong.note} rove on={!pick.value} icon={<I.settings size={16} />} onPick={() => (pick.value && pick.set(undefined), close())} />} onPick={pick.set} />
        </Row>
        {/* Never, it goes to its stronger model unasked: said, as it is what the choice opens up. */}
        <SettingChoice<BotAsks> title="Ask me first" note={now.asks === "never" ? "It uses its stronger model without asking." : "Before a bot starts one."} words="a bot asks before a session" keys="botDefaults" read={(s) => s.botDefaults?.asks ?? "stronger"} write={(asks) => put({ asks })} options={ASKS.map((a) => ({ value: a.id, label: a.label }))} />
        <SettingSwitch title="New bots ask which model" note="Once, before their first." words="a new bot asks once" keys="botDefaults" read={(s) => s.botDefaults?.askOnce !== false} write={(askOnce) => put({ askOnce })} />
      </Section>
      <Section title="Routines" anchor="at-once">
        <Row title="Bots at once" note={`On Liner Code Cli, as many as memory allows. On other tools, ${WAKES_AT_ONCE}.`} words="routines at the same time parallel limit memory liner code cli" />
      </Section>
      <Section title="Between bots" anchor="between">
        <SettingChoice<"any" | "main" | "none">
          title="Write to each other"
          note={now.message === "none" ? "A plan you start still gives each its part." : now.message === "main" ? (main ? `Only to and from ${main}.` : "You have no main bot, so none can.") : "Both chats show it."}
          words="talking to each other bots can message"
          keys="botDefaults"
          read={(s) => s.botDefaults?.message ?? "any"}
          write={(m) => put({ message: m === "any" ? undefined : m })}
          options={[{ value: "any", label: "Any bot" }, { value: "main", label: "Only your main bot" }, { value: "none", label: "No bot" }]}
        />
        <SettingChoice title="Stop after" note="Then they ask you." words="pause after messages" keys="botDefaults" read={(s) => String(betweenMax(s.botDefaults))} write={(n) => put({ pauseAfter: Number(n) as Defaults["pauseAfter"] })} options={BETWEEN_CHOICES.map((n) => ({ value: String(n), label: `${n} messages` }))} />
      </Section>
    </>
  );
}
