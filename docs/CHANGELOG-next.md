## Next (not released)

Notes for the next release are collected here, then moved into `CHANGELOG.md` when it ships
(the website is built from `CHANGELOG.md`).

- Keys are no longer hinted all over the app: the session card, menu rows, the ask's buttons and plain tooltips leave
  them out. The panel toggles still name theirs, and holding ⌘ for a moment shows ⌘1 to ⌘9 on the sidebar's rows, as
  T3 Code does. Settings, Keyboard lists every key.
- The sidebar is wider (256) and you can drag its edge from 224 to 420; Liner Code keeps the width, and a double-click
  puts it back. Pointing at a session no longer cuts its title short: the buttons lie over its end and the title fades
  under them. Session rows no longer show "+N −N": the files to review say what's left, and Changes has the lines.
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
