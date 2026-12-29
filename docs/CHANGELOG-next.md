## Next (not released)

Notes for the next release are collected here, then moved into `CHANGELOG.md` when it ships
(the website is built from `CHANGELOG.md`).

### Added

- A session can follow its own pull request. Turn on Follow in its ··· menu or its Pull request tab, and
  its agent gets a turn when a check fails, when someone who works on the repository comments, or when it
  stops merging cleanly. It pushes the fix and never merges. You hear when the checks pass, and when it
  has tried five times in a row and needs you.

