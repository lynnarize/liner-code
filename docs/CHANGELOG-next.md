## Next (not released)

Notes for the next release are collected here, then moved into `CHANGELOG.md` when it ships
(the website is built from `CHANGELOG.md`).

### Changed

- Liner Security speaks plainly: findings are Problems, a second look is a Double-check, the threat
  model is What to protect, Dismiss is Not a problem, free checks are Quick checks, and no screen in
  Security says CLI, worktree or SARIF.
- The Overview answers first: one sentence and one next step ("1 serious problem needs a fix", Fix it),
  four counts that agree with the To do list under them (Needs a fix, Not sure, Fixing), and a small
  30-day line. A project never scanned opens on a first visit that says what Security does and offers
  quick checks or a full scan.
- Every problem can say how to fix it, with the change when the scan gives one. Fix it asks first,
  inside the problem: who will fix it, in a separate copy, and that nothing in your project changes
  until you merge.
- Problems are grouped by how bad they are, with tabs Open, Fixing, Fixed and Not a problem and one
  Filter button.
- Start a scan asks two questions, what to look at and who scans it; the rest is under More options,
  and one sentence says what will happen, how long it takes and on whose plan.
- A finished scan shows its result first; how it worked folds into one line. A fix shows its problem
  pinned on top, Found, Fixing, Review and Fixed, and one card when it is ready.
- Security's sidebar names scans and fixes by what they are (Full scan, Branch scan, Quick checks,
  Fix: admin role check), never the project twice and never cut off with "…".
- Liner Design's sidebar lists only your designs, as Code lists sessions: Home, The Wall and Add-ons on
  top, designs on their folder's line, a design being drawn or asking as a card you can answer in
  place, and the rest with a small picture of their first frame.
- A design's pages, layers and lean are a column on the sheet beside its canvas. Build is one button in
  the top row, the inspector comes in when something is picked, and the canvas has the room otherwise.
- The checks run on this Mac are optional: one chip in the top row says how they stand, their numbered
  marks show only when you ask, and Turn checks off hides them at any time, fixed or not.
- ⌘W, or Close in the design's title menu, closes a design's tab.
- A session in Code's sidebar that has files left to review or a pull request says who runs it, where
  (Local, its worktree's branch, or the app that started it, such as Grok Bot) and its pull request's
  number, instead of "5 files to review".
- On Windows the interface is set in Segoe UI Variable and code in Cascadia Mono, so text is as sharp
  as the system's own; every system smooths text from the page's root.

### Fixed

- The Effort slider no longer slides back to the old level and forward again after you pick one: the
  knob stays where you let go while the pick is saved, and a press slides it there instead of jumping.
- The open session's mark in the sidebar keeps moving while it works; it was held still and read as
  paused.
- The Overview no longer says Being fixed 0 while a fix is working or ready, and a day's count of new
  problems matches the scan's.
- A project that was never scanned has a Scan button on Projects.
- The Demo's whole-project scan no longer talks about "this branch", and its sample fix opens with its
  work instead of empty.
- A scan's message box no longer lets the chat show through when scrolled, and a question that waits
  on you says so instead of showing a time stuck on its first number.
