## Next (not released)

Notes for the next release are collected here, then moved into `CHANGELOG.md` when it ships
(the website is built from `CHANGELOG.md`).

- Keys are no longer hinted all over the app: the session card, menu rows, the ask's buttons and plain tooltips leave
  them out. The panel toggles still name theirs, and holding ⌘ for a moment shows ⌘1 to ⌘9 on the sidebar's rows, as
  T3 Code does. Settings, Keyboard lists every key.
- The sidebar is wider (256) and you can drag its edge from 224 to 420; Liner Code keeps the width, and a double-click
  puts it back. Pointing at a session no longer cuts its title short: the buttons lie over its end and the title fades
  under them.
- The "files to commit" row over the message box shows only what this session's agent changed. Files you keep
  uncommitted on purpose, or that you or another session changed, no longer put it in every session; Changes still
  counts them.
