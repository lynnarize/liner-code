/*
  Settings › Bots: whether bots show in the app, then the defaults for every bot (bots/BotDefaults.tsx, and its backup,
  bots/ThinksWith.tsx). How their faces look is in Appearance.
*/
import { botsShown } from "@contracts";
import { BotDefaults } from "../bots/BotDefaults";
import { useBotsPause } from "../bots/pause-all";
import { shownWords } from "../bots/safety-words";
import { BackupDefault } from "../bots/ThinksWith";
import { liveBots } from "../bots/words";
import { useEngine } from "../engine";
import { useSetting } from "./defaults";
import { Row, Section, SettingSwitch } from "./parts";

export function BotsPlace() {
  const shown = useEngine((s) => botsShown(s.settings));
  const bots = useEngine((s) => liveBots(s.bots).length);
  const paused = Boolean(useBotsPause());
  const backup = useSetting("botBackup", (s) => s.botBackup ?? "none");
  const said = shownWords({ shown, bots, paused });
  return (
    <>
      <Section title="In the app" anchor="app">
        {/* Hidden, bots go on working: said whole, with the way to pause them. */}
        <SettingSwitch title="Show bots" note={shown || !bots ? said : <span className="lc-st-whole">{said}</span>} words="show bots in the sidebar hide icon" keys="showBots" read={botsShown} />
      </Section>
      <BotDefaults />
      <Section title="Plans" anchor="plans">
        <Row title="Backup model" note="At 90% of a bot’s plan, until it resets." words="when a plan runs low limit" back={backup.back}>
          <BackupDefault />
        </Row>
      </Section>
    </>
  );
}
