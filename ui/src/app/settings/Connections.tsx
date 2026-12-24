/*
  Settings › MCP and add-ons: the MCP servers your agents use and the panels and apps added to Liner Code (Addons.tsx), the account
  your bots use your own apps through (bots/apps/ComposioRow.tsx), then the other direction, apps outside that Liner Code lets in
  (LinerMcp.tsx). They were two places, Add-ons and Liner MCP.
*/
import { ComposioRow } from "../bots/apps/ComposioRow";
import { AddonsPlace } from "./Addons";
import { LinerMcpPlace } from "./LinerMcp";
import { Part } from "./parts";

export function ConnectionsPlace() {
  return (
    <>
      <AddonsPlace />
      <Part title="Apps your bots use" anchor="bot-apps" note="Mail, calendars, documents and about 1,500 other apps, through your own account at Composio.">
        <ComposioRow />
      </Part>
      <Part title="Let other apps in" anchor="apps" end={<span className="lc-st-aside">Liner MCP</span>} note="Other apps and agents can list and read your sessions, start one, message it and wait for its answer, and read pull requests, issues and scans. What a session asks still comes to you.">
        <LinerMcpPlace />
      </Part>
    </>
  );
}
