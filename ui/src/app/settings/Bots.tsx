/*
  Settings › Bots: whether bots show in the app, then the defaults for every bot (bots/BotDefaults.tsx, and its backup,
  bots/ThinksWith.tsx). How their faces look is in Appearance.
*/
import { botsShown } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { BotDefaults } from "../bots/BotDefaults";
import { useBotsPause } from "../bots/pause-all";
import { shownWords } from "../bots/safety-words";
import { BackupDefault } from "../bots/ThinksWith";
import { liveBots } from "../bots/words";
import { rpc, useEngine } from "../engine";
import { NamedSwitch } from "../ui";
import { Row, Section } from "./parts";

export function BotsPlace() {
  const shown = useEngine((s) => botsShown(s.settings));
  const bots = useEngine((s) => liveBots(s.bots).length);
  const paused = Boolean(useBotsPause());
  return (
    <>
      <Section title="In the app">
        <Row title="Show bots in the sidebar" note={shownWords({ shown, bots, paused })}>
          <NamedSwitch name="Show bots in the sidebar" checked={shown} onCheckedChange={(showBots) => void rpc("settings.save", { showBots }).catch((e: Error) => toast.error(e.message))} />
        </Row>
      </Section>
      <BotDefaults />
      <Section title="When a plan runs low">
        <Row title="Backup model" note="What a bot goes on with at 90% of its plan until that resets, or while a model with no plan is at its limit. A bot's own pick, in its profile, comes first.">
          <BackupDefault />
        </Row>
      </Section>
    </>
  );
}
