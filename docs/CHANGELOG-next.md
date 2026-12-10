## Next (not released)

Notes for the next release are collected here, then moved into `CHANGELOG.md` when it ships
(the website is built from `CHANGELOG.md`).

- A session on a bot's computer is no longer stopped as stalled the moment that computer wakes: the time it spent paused
  doesn't count as the agent's silence.
- `liner job` runs long scripts on a bot's computer step by step and carries on from where it was after the computer is
  paused or stopped: a steps file, or one command for each line of a list (`--each targets.txt -- ./scan.sh {}`), with
  `--keep-going`, `--retries`, `liner job wait --for` to keep the bot's turn (and so the computer) awake, and stop, resume
  and logs.
- Changes opens a heavy turn at once and scrolls without lag. A file draws its lines only when it is near the
  part you're looking at, and a long one shows its first 400 lines with a button for the rest. A turn of 60
  long files used to freeze the window for seconds as it opened.
