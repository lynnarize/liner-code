/*
  Settings › Projects and git, Worktrees: whether a session works in your folder or in a copy of its own (a branch and folder, a Git worktree), and
  where copies live, both as pictures; the disk they are kept on and the ones in use, each a page inside. Clearing up old ones is in Maintenance.
*/
import type { ReactNode } from "react";
import { bridge, isNative } from "../bridge";
import { useEngine } from "../engine";
import { I } from "../icons";
import * as os from "../os";
import { useSetting } from "./defaults";
import { ActionRow, FactRow, OpenRow, Picture, PictureName, PictureTile, PictureTiles, Row, Section, SmallButton } from "./parts";
import { COPIES_PAGE, IN_USE_PAGE } from "./places";
import { save } from "./shared";
import "./worktrees.css";

/** A folder drawn at a place in a picture; `full` one is where the work goes on. */
const Folder = ({ x, y, full }: { x: number; y: number; full?: boolean }) => (
  <path transform={`translate(${x} ${y})`} d="M2 8a4 4 0 0 1 4-4h10l5 5h19a4 4 0 0 1 4 4v17a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z" data-full={full || undefined} />
);
const Wire = ({ d }: { d: string }) => <path className="lc-tree-w" d={d} />;
const Session = ({ x, y }: { x: number; y: number }) => <circle cx={x} cy={y} r="7" />;
const Scene = ({ children }: { children: ReactNode }) => (
  <svg className="lc-tree" viewBox="0 0 240 110" fill="none" aria-hidden>
    {children}
  </svg>
);

export function WorktreesGroup({ onOpen }: { onOpen: (id: string) => void }) {
  const root = useEngine((x) => x.settings.worktreeRoot?.trim() ?? "");
  const used = useEngine((x) => x.threads.filter((t) => t.worktree && !t.archived).length);
  const copies = useSetting("worktrees", (s) => s.worktrees === true);
  const place = useSetting("worktreePlace", (s) => s.worktreePlace ?? "sibling");
  return (
    <Section title="Worktrees" anchor="worktrees">
      <Picture className="lc-trees">
        <div>
          <PictureName>New sessions work in</PictureName>
          <PictureTiles label="New sessions work in" columns={2}>
            <PictureTile label="Your folder" on={!copies.value} onPick={() => copies.set(false)} height={116}>
              <Scene>
                <Folder x={97} y={38} full />
                <Wire d="M52 24q30 4 48 18M52 86q30-4 48-14" />
                <Session x={44} y={22} />
                <Session x={44} y={88} />
              </Scene>
            </PictureTile>
            <PictureTile label="A copy each" on={copies.value} onPick={() => copies.set(true)} height={116}>
              <Scene>
                <Folder x={130} y={8} full />
                <Folder x={130} y={62} full />
                <Wire d="M62 28h66M62 82h66" />
                <Session x={52} y={28} />
                <Session x={52} y={82} />
              </Scene>
            </PictureTile>
          </PictureTiles>
        </div>
        <div>
          <PictureName>Copies live</PictureName>
          <PictureTiles label="Copies live" columns={2}>
            <PictureTile label="In Liner’s folder" on={place.value === "sibling"} onPick={() => place.set("sibling")} height={116}>
              <Scene>
                <Folder x={34} y={38} />
                <Folder x={150} y={38} full />
                <Wire d="M82 58h64" />
              </Scene>
            </PictureTile>
            <PictureTile label="Inside the project" title="In its .worktrees folder, for direnv and monorepo tools" on={place.value === "inside"} onPick={() => place.set("inside")} height={116}>
              <Scene>
                <path d="M60 26a5 5 0 0 1 5-5h26l8 8h76a5 5 0 0 1 5 5v52a5 5 0 0 1-5 5H65a5 5 0 0 1-5-5z" />
                <Folder x={97} y={42} full />
              </Scene>
            </PictureTile>
          </PictureTiles>
        </div>
      </Picture>
      <OpenRow title="Copies kept on" note="Another disk, for big projects." to={COPIES_PAGE} value={root ? os.tilde(root) : os.Here} onOpen={() => onOpen(COPIES_PAGE)} />
      {used > 0 && <OpenRow title="In use" note="A deleted session’s goes. Its branch stays." to={IN_USE_PAGE} value={used} onOpen={() => onOpen(IN_USE_PAGE)} />}
      <FactRow title="Undo points" note="In the project’s own Git. No Git, no undo." words="snapshots checkpoint refs/liner git init" />
    </Section>
  );
}

/** Where copies are kept, a page inside: the folder, typed or picked, and the way back to Liner's own. */
export function CopiesPage() {
  const home = useEngine((x) => x.home);
  const root = useEngine((x) => x.settings.worktreeRoot?.trim() ?? "");
  const own = `${home}/worktrees`;
  // Emptied, it goes back to the default: an undefined wouldn't survive the trip to the engine, which would keep the old folder.
  const keep = (to: string) => to.trim() !== root && save({ worktreeRoot: to.trim() });
  return (
    <Section>
      <Row title="Folder" note="New copies go here. Ones made already stay." back={root ? () => keep("") : undefined} below>
        <span className="lc-at-typed lc-copies">
          <input className="lc-input lc-mono" key={root} defaultValue={root} placeholder={os.tilde(own)} spellCheck={false} aria-label="Where worktrees live" onBlur={(e) => keep(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
          <SmallButton onClick={() => void bridge.pickFolder().then((p) => p && keep(p))}>Pick a folder…</SmallButton>
        </span>
      </Row>
      {isNative() && <ActionRow title={`Show in ${os.fileManager}`} note="The copies there now." action="Show" onAct={() => bridge.reveal(root || own)} />}
    </Section>
  );
}

/** The copies sessions work in now, a page inside: whose each is, its branch and its project. */
export function InUsePage() {
  const threads = useEngine((x) => x.threads);
  const projects = useEngine((x) => x.projects);
  const trees = threads.filter((t) => t.worktree && !t.archived);
  return (
    <Section>
      {trees.map((t) => {
        const row = { lead: <I.branch size={18} />, title: t.title, note: <span><span className="lc-mono">{t.worktree!.branch}</span>, {projects.find((p) => p.id === t.projectId)?.name ?? "no project"}</span> };
        return isNative() ? <ActionRow key={t.id} {...row} action="Show" onAct={() => bridge.reveal(t.worktree!.path)} /> : <FactRow key={t.id} {...row} />;
      })}
      {!trees.length && <FactRow title="None now" note="No session has a copy of its own." />}
    </Section>
  );
}
