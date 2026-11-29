## Next (not released)

Notes for the next release are collected here, then moved into `CHANGELOG.md` when it ships
(the website is built from `CHANGELOG.md`).

- Keys are no longer hinted all over the app: the session card, menu rows, the ask's buttons and plain tooltips leave
  them out. The panel toggles still name theirs, and holding ⌘ for a moment shows ⌘1 to ⌘9 on the sidebar's rows, as
  T3 Code does. Settings, Keyboard lists every key.
- The sidebar is wider (256) and you can drag its edge from 224 to 420; Liner Code keeps the width, and a double-click
  puts it back. Pointing at a session no longer cuts its title short: the buttons lie over its end and the title fades
  under them. Session rows no longer show "+N −N": the files to review say what's left, and Changes has the lines.
- The sidebar shows each session once, on its folder's line: a folder's label is its tile and name, and open, its
  sessions follow on a thin line, each with its mark on it. A session that needs you or works is a card where it stands:
  it answers a simple ask (Allow, Deny, or a question's options) in place and counts a working plan's steps; any other
  session is a quiet row with a dot, a ring or its pull request's mark. The open session is a raised card where it
  stands. A folder you never touched is open while it holds a live session or the open one, and once you open or fold
  it, it stays as you left it; folded, it shows one mark for what waits inside. Live folders come first, then the ones
  you used last. Search has New at its end and The Wall beside it,
  one "Folders" menu over the list holds Snoozed, Archive, the Filter, grouping by status (one flat list, live first,
  each row naming its project), the sort, the folder icon, the session line and Add a project, and Add-ons and Settled
  are rows at the list's foot. No counts or times on rows or folders, and a working session moves one mark on the screen.
- Icon buttons across the app draw their icons at 16px, as T3 Code's do.
- The "files to commit" row over the message box shows only what this session's agent changed. Files you keep
  uncommitted on purpose, or that you or another session changed, no longer put it in every session; Changes still
  counts them.
- At Edits, Auto and Reviewer, an ACP agent's edit goes ahead by itself only when every file it changes is in the
  project: its diff and its input count, not only the places it names, and a later update can't take back a file named
  earlier.
- Read only holds on ACP agents that leave their plan mode by themselves: Liner Code puts them back at once and says so.
- An ACP agent that never answers as it starts is stopped after 90 seconds with a plain reason, instead of leaving the
  turn on Starting.
- OpenCode's own slash commands (the ones in the "/" list) run as commands, not as words sent to the model.
- A message stopped before Codex or OpenCode received it goes with your next message, so it isn't lost.
- Claude Code's context meter reads the last pass of the main model, not every pass added up, and reads empty after
  /clear.
- On Claude 5.1 and later, short updates the model writes just before a tool call, and its replies to a steer, show as
  text instead of being folded into thinking.
- Where Claude's settings turn auto mode off, the permission picker shows Auto as unavailable with the reason, and the
  session says which settings did it. Where your organization's settings turn it off, Liner Code doesn't stand in for it.
- /compact on an ACP agent just started (after the idle close or a restart) uses the agent's own compaction.
- An ACP agent's context said after its answer reaches the meter.
- Antigravity's step checklist fills the Plan card instead of showing raw rows, and Antigravity CLI 1.5.0 asks to be
  updated.
- Auto asks less: anything in a temporary folder, and reading or searching places outside the project that hold no
  keys, goes ahead by itself. Keys, git's own folder and commands that write elsewhere outside the project still ask.
  An ask that can't be undone is answered with a plain press instead of a hold.
- The setup page is one page that doesn't scroll: Agents sits beside Projects and Who works, and the Start button is
  always in view. A long list of repositories scrolls inside its own column.
- The setup page adds nothing you didn't pick: the repositories it finds and the sample project are offered unticked,
  where before the newest three were ticked for you.
- The sidebar lists only projects with a session to show, all of them, with no "N more folders" row; a project you
  never started a session in stays on Home and in Settings.
- The folder for sessions with no project is named "No project", as in T3 Code. It was "Scratch"; your sessions in it
  stay where they are.
- With the session details card showing in a wide window, the chat's scrollbar runs beside the card instead of coming
  out from under it.
