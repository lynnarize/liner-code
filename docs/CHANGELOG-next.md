## Next (not released)

Notes for the next release are collected here, then moved into `CHANGELOG.md` when it ships
(the website is built from `CHANGELOG.md`).

### Added

- A session can follow its own pull request. Turn on Follow in its ··· menu or its Pull request tab, and
  its agent gets a turn when a check fails, when someone who works on the repository comments, or when it
  stops merging cleanly. It pushes the fix and never merges. You hear when the checks pass, and when it
  has tried five times in a row and needs you.

### Changed

- A bot's panel beside its chat is much shorter. Computer, with Always on, stands right under About, its
  models are one row that opens, and a long About shows five lines first. It no longer lists your other
  bots, which are in the list beside it. Sessions shows once there is one, and when routines pause
  themselves is set in the bot's settings.
