/*
  Settings › Bots: whether bots show in the app and go to the computer that keeps them on by themselves (contracts/src/always-on.ts), then the defaults for every bot (bots/BotDefaults.tsx, and its backup,
  bots/ThinksWith.tsx). How their faces look is in Appearance.
*/
import { botsShown } from "@contracts";
import { goesAlong, keepsThere } from "../bots/always-words";
import { BotDefaults } from "../bots/BotDefaults";
import { keepThere } from "../bots/keep-there";
import { useBotsPause } from "../bots/pause-all";
import { shownWords } from "../bots/safety-words";
import { openBringBots } from "../bots/import-nav";
import { BackupDefault } from "../bots/ThinksWith";
import { liveBots } from "../bots/words";
import { rpcMac, takeAlwaysOn, useEngine } from "../engine";
import * as os from "../os";
import { useSetting } from "./defaults";
import { computerOfServer } from "./environments.ts";
import { ActionRow, Row, Section, SettingSwitch, SwitchRow } from "./parts";
import { fail } from "./shared";

export function BotsPlace() {
  const shown = useEngine((s) => botsShown(s.settings));
  const bots = useEngine((s) => liveBots(s.bots).length);
  const paused = Boolean(useBotsPause());
  const backup = useSetting("botBackup", (s) => s.botBackup ?? "none");
  const said = shownWords({ shown, bots, paused });
  const always = useEngine((s) => s.alwaysOn);
  // A computer they may live on that nobody said yes to yet: off until then, and turning it on is that yes, so it says what goes along.
  const asks = always?.lacks === "told";
  const goes = useEngine((s) => s.settings.alwaysOn?.auto !== false) && !asks;
  const servers = useEngine((s) => s.servers);
  const customers = useEngine((s) => s.bots.some((b) => !b.retired && !b.lives && Boolean(b.telegram)));
  const kept = useEngine((s) => ((at) => keepsThere(at, at && computerOfServer(at, s.computers, s.instabox?.boxes)))(s.servers.find((x) => x.id === s.alwaysOn?.home?.serverId)));
  const flip = (on: boolean) => void (on && asks && always?.home ? keepThere(always.home.serverId) : rpcMac("alwaysOn.set", { auto: on }).then(takeAlwaysOn)).catch(fail);
  // A server's own page has the settings of that server, whose bots are there already.
  const there = useEngine((s) => Boolean(s.place));
  return (
    <>
      <Section title="In the app" anchor="app">
        {/* Hidden, bots go on working: said whole, with the way to pause them. */}
        <SettingSwitch title="Show bots" note={shown || !bots ? said : <span className="lc-st-whole">{said}</span>} words="show bots in the sidebar hide icon" keys="showBots" read={botsShown} />
      </Section>
      {shown && (
        <Section title="Set up" anchor="setup">
          <ActionRow title="Bring your bots" note="From OpenBot, Hermes, OpenClaw and others." words="import setup set up again first time transfer other apps welcome" action="Start" onAct={openBringBots} />
        </Section>
      )}
      {!there && servers.length > 0 && bots > 0 && (
        <Section title="Always on" anchor="always">
          <SwitchRow title="Go to your cloud computer by themselves" note={asks && always?.home ? <span className="lc-st-whole">{`To ${always.home.name}, with ${goesAlong(customers, kept)}.`}</span> : goes ? `So they go on with ${os.here} off.` : "Each stays till you turn on its own switch."} words="always on bots live server instabox cloud move" checked={goes} onChange={flip} />
        </Section>
      )}
      <BotDefaults />
      <Section title="Plans" anchor="plans">
        <Row title="Backup model" note="At 90% of a bot’s plan, until it resets." words="when a plan runs low limit" back={backup.back}>
          <BackupDefault />
        </Row>
      </Section>
    </>
  );
}
