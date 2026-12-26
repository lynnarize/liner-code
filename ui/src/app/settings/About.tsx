/*
  Settings › About: the version you have and the one thing to do about it (AppUpdates.tsx), where your data lives and what is counted, and the ways to start
  again: the first-time setup and the Demo.
*/
import { useEffect, useState } from "react";
import { bridge, isNative } from "../bridge";
import { rpc, useEngine } from "../engine";
import * as os from "../os";
import { VersionSection } from "./AppUpdates";
import { ActionRow, FactRow, Section, SettingSwitch, SwitchRow } from "./parts";
import { save } from "./shared";

const isMac = /Mac/.test(navigator.platform);

export function AboutPlace({ onSetup }: { onSetup: () => void }) {
  const counts = useEngine((x) => x.settings.usagePing !== false);
  return (
    <>
      <VersionSection />
      <Section title="Your data" anchor="data">
        <Places />
        <FactRow title="Keys" note={os.windows ? "Sealed to your Windows sign-in. Never in that folder." : "In your Mac’s keychain. Never in that folder."} words="api keys keychain login" fact="Safe" />
        {/* Anonymous usage counts (engine/src/usage-ping.ts): on unless turned off, and off drops what was counted. Restore defaults never turns them on again. */}
        <SwitchRow title="Anonymous counts" note={counts ? <span className="lc-st-whole">Once a day: an install id, the version, your system and chip, and token counts. Never your code, words, projects or models.</span> : "Never your code or words."} words="share anonymous usage counts analytics telemetry tokens install id" checked={counts} onChange={(usagePing) => save({ usagePing })} />
      </Section>
      <Section title="Getting started" anchor="start">
        <ActionRow title="First-time setup" note="Go through it again." words="run the setup again first run find agent tools" action="Start" onAct={() => (save({ onboarded: false }), onSetup())} />
        <SettingSwitch title="Demo" note="A scripted agent to try things with." words="show the demo sample project" keys="showDemo" read={(s) => s.showDemo === true} />
      </Section>
    </>
  );
}

/** Where sessions and settings are kept, and the engine's log, each with the way to it in the Finder. */
function Places() {
  const home = useEngine((x) => x.home);
  const [userHome, setUserHome] = useState<string | null>(null);
  useEffect(
    () =>
      void rpc("machine.info", {})
        .then((m) => setUserHome(m.home))
        .catch(() => {}),
    [],
  );
  // Where the shell writes it (desktop/src/engine.ts): the Mac's Logs folder, else (Windows, or a test home) the data folder's logs.
  const sep = home.includes("\\") ? "\\" : "/";
  const log = !userHome ? null : isMac && home === `${userHome}/.liner-code` ? `${userHome}/Library/Logs/Liner Code/engine.log` : [home, "logs", "engine.log"].join(sep);
  // The app can show a file; a browser can only say where it is.
  const at = (path: string) => <span title={path}>In {os.tilde(path)}</span>;
  return (
    <>
      {isNative() ? <ActionRow title="Sessions and settings" note={at(home)} words="data folder storage projects" action="Show" onAct={() => bridge.reveal(home)} /> : <FactRow title="Sessions and settings" note={at(home)} words="data folder storage projects" />}
      {isNative() && log ? <ActionRow title="Engine log" note="For a bug report." words="log logs" action="Show" onAct={() => bridge.reveal(log)} /> : <FactRow title="Engine log" note={log ? at(log) : "For a bug report."} words="log logs" />}
    </>
  );
}
