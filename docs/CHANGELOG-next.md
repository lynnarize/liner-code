## Next (not released)

Notes for the next release are collected here, then moved into `CHANGELOG.md` when it ships
(the website is built from `CHANGELOG.md`).

### Added

- A session can follow its own pull request. Turn on Follow in its ··· menu or its Pull request tab, and
  its agent gets a turn when a check fails, when someone who works on the repository comments, or when it
  stops merging cleanly. It pushes the fix and never merges. You hear when the checks pass, and when it
  has tried five times in a row and needs you.

### Changed

- In the lists at the left, how a session stands (at work, asks you, a pull request, a problem) is a sign on
  its second line, right before the words. The place before its name is for the dot, blue for a new answer,
  or the icon you gave it.
- A bot's panel beside its chat is much shorter. Computer, with Always on, stands right under About, its
  models are one row that opens, and a long About shows five lines first. It no longer lists your other
  bots, which are in the list beside it. Sessions shows once there is one, and when routines pause
  themselves is set in the bot's settings.
- A bot that asks you something, or whose work came back, keeps its usual face: it blinks and its eyes
  follow the pointer. The uneven eyes and the smile it had for those never moved and looked stuck. Its
  row still says what it asks.
- Bots no longer wear a blue dot, in their list or on the Bots icon. One that wrote to you has its name
  in bold until you look, and its row in Inbox.
- The menu bar icon opens a small panel in place of a plain menu. Each session or bot that needs you is a
  name and a line on what it wants. Press one and it opens to its answers: Allow once and Deny for a command,
  shown whole, or the choices of a question. Under them is what works now, with Stop as you point at it. A
  right-click still opens the menu, which no longer says "needs you" twice.
- What a bot reads or does in your apps is one row that looks the same for every app: its logo, what
  happened, and what it was about. Reads one after the other stand on one row, also across apps, and it
  opens to what the bot looked for and what it opened each time, in place of "Read message in Gmail" over
  and over. Google Calendar has its own logo there.
- The Library shows pages and designs as still pictures. Nothing moves or runs there any more, so a three.js
  scene costs nothing while the Library is open. Open runs the page.

### Fixed

- A page that loads three.js, or any script beside it, showed only its background in the Library, and a
  design that draws itself by script came out half empty. Both show as they look now, in the list, in the
  rows and opened.

