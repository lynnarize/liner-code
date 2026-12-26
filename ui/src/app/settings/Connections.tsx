/*
  Settings › MCP and add-ons: the MCP servers your agents use and the panels and apps added to Liner Code (Addons.tsx), your own apps that
  your bots use (bots/apps/ComposioRow.tsx), then the other direction, apps outside that Liner Code lets in (LinerMcp.tsx). An add-on, the way in from the
  internet, the ping and what each level allows are pages inside.
*/
import { useEffect } from "react";
import { ComposioRow } from "../bots/apps/ComposioRow";
import { useEngine } from "../engine";
import { AddonPage, PanelsGroup, ServersGroup } from "./Addons";
import { LevelsPage, OtherAppsGroup, PingPage, ReachPage } from "./LinerMcp";
import { Section, useInsidePage } from "./parts";
import { isInside, LEVELS_PAGE, PING_PAGE, REACH_PAGE } from "./places";

export function ConnectionsPlace() {
  const { open, onOpen } = useInsidePage();
  const addon = useEngine((x) => x.addons.find((a) => a.id === open && !a.removed));
  // One removed while its page was open (its own Remove, or another window) is no page: back to the list, where it can be brought back.
  const gone = open !== null && !isInside(open) && !addon;
  useEffect(() => {
    if (gone) onOpen(null);
  }, [gone]);
  if (open === REACH_PAGE) return <ReachPage />;
  if (open === LEVELS_PAGE) return <LevelsPage />;
  if (open === PING_PAGE) return <PingPage onDone={() => onOpen(null)} />;
  if (addon) return <AddonPage a={addon} />;
  return (
    <>
      <ServersGroup onOpen={onOpen} />
      <Section title="Apps for bots" anchor="bot-apps">
        <ComposioRow />
      </Section>
      <PanelsGroup onOpen={onOpen} />
      <OtherAppsGroup onOpen={onOpen} />
    </>
  );
}
