## Next (not released)

Notes for the next release are collected here, then moved into `CHANGELOG.md` when it ships
(the website is built from `CHANGELOG.md`).

- Settings › Maintenance (new) keeps your tools up to date and clears what sessions leave behind. Your tools
  says which have an update and offers Update all; "Carry on after a restart" and "Keep the Mac awake while
  agents work" moved here from General. Background checks (pull requests, tool checks and Security's watch)
  pause while the Mac is locked, or also on battery with Battery saver, or never with Always.
- Clean up deletes worktrees by rules you turn on: its pull request merged, its session is deleted, nobody used
  it for some days, its session settled some days ago, or it has no commits of its own. It runs every hour,
  right after a session is deleted and when you press Clean up now, and says what it freed. A worktree a
  session is working in, or with commits not pushed, is always kept, and so is one with uncommitted changes
  unless you choose otherwise; its branch and its session stay. It can also delete undo points of deleted
  sessions, pictures sent in sessions after some days, and old engine logs. A project can follow these rules,
  never be cleaned, or have rules of its own.
- What's running in Maintenance lists the tools Liner started, with their CPU and memory and a Stop for each,
  and the week's failures (a tool that didn't start or stopped answering).
- Settings › Projects is a short list now: each project on one line with its branch and sessions, Find a
  project, and Add a project. A project opens as a page of its own: who starts its sessions, how its worktrees
  are cleaned up, its scripts, the rules and memory every agent there reads, what each new worktree runs, and
  Remove at the foot.
- Who checks a pull request or an issue can be any model of any tool you have ready, picked in the same card as
  the session's model, with its effort; Specialist scan and Double-check sit under it.
- Every model picker ends its tools with a +, Add a tool, which opens Agent tools at Add more.
- A session can move to another project from its ··· menu or its title menu, and comes with its side chats.
- A project whose folder moved or is gone says "Folder not found" with Find it… to point it at the folder again;
  its sessions and worktrees come along.
- Snooze has "Until I bring it back".
- When the Mac runs short of memory or disk, Liner says so once a day, and agents can ask how loaded the Mac is
  before a heavy build.
- The Permissions menu no longer runs down over the message box after you come back from its list of what the
  session no longer asks about.
- A message sent while Claude Code compacts its context waits for the compaction and joins the same turn,
  instead of cutting it short with the context still full.
- An ACP agent that cancels a turn by itself, or quits, no longer leaves its tools showing as running.
- An OpenCode subagent whose session won't take the lead's access rules is stopped and refused, instead of
  running under OpenCode's own.
- Approvals you saved as "always" in OpenCode's own app no longer let OpenCode skip Read only or Asks first in
  Liner Code: they are turned off for Liner's sessions, and your OpenCode files are left as they are. If your
  OpenCode config turns them back on, a session below Full stops and says which setting to remove.
- When Codex can't start after an update, the session says why in plain words, with Codex's own reinstall
  command when it gives one.
- OpenCode Go on another computer (a bot's own, running Liner headless) keeps working after Liner headless starts
  again there. Before, every session after the first restart ended with "Unauthorized", and so did Go turned on
  after OpenCode had already run once.
### Added

- A session's line under the message box says how fast the model writes, in tokens a second. While
  a turn runs the figure moves with what the tool streams; after it, it stays as the last turn's,
  counted only while the model was writing. Pressed, it says whether that was faster or slower than
  the model's usual on your Mac, how soon the first word came, the whole turn's speed with its
  steps counted, the session's average, and your models side by side over the last 7 days. A tool
  that sends its answer only at the end is counted over the whole turn, its steps and all, and says so.

### Changed

- The plan's usage ring is a bare ring: its fill is the figure, amber from 80%. Pressed, it opens a
  small pop-up with a line for each of the plan's windows (when it resets, a bar and its share) and
  Usage and cost for the whole page.
