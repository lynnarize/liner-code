## Next (not released)

Notes for the next release are collected here, then moved into `CHANGELOG.md` when it ships
(the website is built from `CHANGELOG.md`).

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
