/*
  Settings › Projects and git › Worktrees: whether a session gets a branch and folder of its own, where those live, and which are in
  use. Clearing up old ones is with the rest of the tidying, in About and upkeep (CleanWorktrees.tsx).
*/
import { Segmented } from "@liner/components/segmented/segmented";
import { bridge, isNative } from "../bridge";
import { useEngine } from "../engine";
import { I } from "../icons";
import * as os from "../os";
import { NamedSwitch } from "../ui";
import { Row as Field, Section as Group } from "./parts";
import { save } from "./shared";

export function Git() {
  const s = useEngine((x) => x.settings);
  const home = useEngine((x) => x.home);
  const threads = useEngine((x) => x.threads);
  const projects = useEngine((x) => x.projects);
  const trees = threads.filter((t) => t.worktree && !t.archived);
  return (
    <>
      <Group>
        <Field title="Start new sessions in a worktree" note="Each gets a branch and folder of its own.">
          <NamedSwitch name="Start new sessions in a worktree" checked={s.worktrees} onCheckedChange={(worktrees) => save({ worktrees })} />
        </Field>
        <Field title="Worktree layout" note="New worktrees go under Liner's worktrees folder, or inside the repo in .worktrees/ for direnv and monorepo tools.">
          <Segmented
            size="sm"
            value={s.worktreePlace ?? "sibling"}
            onValueChange={(v) => save({ worktreePlace: v as "sibling" | "inside" })}
            options={[
              { value: "sibling", label: "Liner's folder" },
              { value: "inside", label: "Inside the repo" },
            ]}
            aria-label="Worktree layout"
          />
        </Field>
        <Field title="Where worktrees live" note="Another drive or folder, for big projects; ones already made stay where they are.">
          <span className="lc-st-input lc-st-wide">
            <I.folder size={14} />
            <input
              key={s.worktreeRoot ?? ""}
              defaultValue={s.worktreeRoot ?? ""}
              placeholder={os.tilde(`${home}/worktrees`)}
              spellCheck={false}
              aria-label="Where worktrees live"
              // Emptied, it goes back to the default: an undefined wouldn't survive the trip to the engine, which would keep the old folder.
              onBlur={(e) => e.target.value.trim() !== (s.worktreeRoot ?? "") && save({ worktreeRoot: e.target.value.trim() })}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            />
          </span>
          {isNative() && (
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => bridge.reveal(s.worktreeRoot?.trim() || `${home}/worktrees`)}>
              Show
            </button>
          )}
        </Field>
      </Group>
      {trees.length > 0 && (
        <Group title={`In use · ${trees.length}`} note="Deleting a session removes its worktree; the branch stays.">
          {trees.map((t) => (
            <Field
              key={t.id}
              lead={
                <span className="lc-st-mark">
                  <I.branch size={14} />
                </span>
              }
              title={t.title}
              note={
                // One line: each part of a line set by itself goes on a line of its own (settings.css).
                <span>
                  <span className="lc-mono">{t.worktree!.branch}</span> · {projects.find((p) => p.id === t.projectId)?.name ?? "No project"}
                </span>
              }
            >
              {isNative() && (
                <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => bridge.reveal(t.worktree!.path)}>
                  Show
                </button>
              )}
            </Field>
          ))}
        </Group>
      )}
      {/* Nothing here to change, so it is a note and no card: a card row always holds something you can set. */}
      <Group title="Snapshots" bare note="Every turn is kept as a commit under refs/liner/, before and after it, for Undo turn and Changes; your staging area isn't touched. A folder that isn't a repository gets none, so no diff and no undo: git init gives it both.">
        {null}
      </Group>
    </>
  );
}
