/*
  Settings › About and upkeep: the version you have and what keeps it current, what clears up after sessions (Maintenance.tsx),
  the sessions you put away (Archive.tsx, a page of its own inside this one), and where your data lives.
*/
import { useEffect, useState } from "react";
import { bridge, isNative } from "../bridge";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { plural } from "../model";
import * as os from "../os";
import { UpdatesPlace } from "./AppUpdates";
import { MaintenancePlace } from "./Maintenance";
import { Part, Row as Field, Section as Group } from "./parts";
import { ARCHIVE_PAGE } from "./places";

const isMac = /Mac/.test(navigator.platform);

export function AboutPlace({ onProject, onArchive }: { onProject: (id: string | null) => void; onArchive: () => void }) {
  const archived = useEngine((x) => x.threads.filter((t) => t.archived).length);
  return (
    <>
      <UpdatesPlace />
      <Part title="Tidy up" anchor="tidy">
        <MaintenancePlace onProject={onProject} />
      </Part>
      <Group title="Archive" anchor={ARCHIVE_PAGE}>
        <Field title="Archived sessions" note="Put away, not deleted. Bring one back any time.">
          <button type="button" className="lc-st-link l-focus" aria-label={`Archived sessions, ${archived}. Open Archive`} onClick={onArchive}>
            {archived}
            <I.chevR size={14} />
          </button>
        </Field>
      </Group>
      <Data />
    </>
  );
}

function Data() {
  const home = useEngine((x) => x.home);
  const threads = useEngine((x) => x.threads.length);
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
  return (
    <>
      <Group title="Your data" anchor="data" note={`On ${os.here}.`}>
        <Field
          title="Sessions, projects and settings"
          note={
            // The count and the folder each on a line of their own: run on, the path wrapped under a "14 sessions ·" left hanging.
            <>
              <span>{plural(threads, "session")}</span>
              <span className="lc-st-path lc-mono" title={home}>
                {os.tilde(home)}
              </span>
            </>
          }
        >
          {isNative() && (
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => bridge.reveal(home)}>
              Show in {os.fileManager}
            </button>
          )}
        </Field>
        <Field title="Engine log" note={log ? <span className="lc-mono">{os.tilde(log)}</span> : "What the engine did, for when something goes wrong"}>
          {isNative() && log && (
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => bridge.reveal(log)}>
              Show in {os.fileManager}
            </button>
          )}
        </Field>
        <Field title="API keys" note={os.windows ? "In Windows' encrypted storage, sealed to your Windows sign-in. Never written to the data folder." : "In the login keychain, under “Liner Code”. Never written to the data folder."} />
      </Group>
    </>
  );
}
