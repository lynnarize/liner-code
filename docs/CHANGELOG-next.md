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
- On a bot's computer every ask an agent stops on can be answered with `liner answer`, OpenCode's "Allow OpenCode to search
  the web?" question and MCP servers' choices included, and `liner sessions` says what each one waits on. With the bot let
  answer asks, the agent tool's own web search or fetch goes ahead by itself and the timeline says so; an MCP server's
  tool never does, whatever it's called.
- A web search ask reads as the search it is ("Search the web for tide tables?"), not as a file to edit.
- A turn that comes back empty (0 tokens, nothing said or done, as a throttled free model's do) says so on the timeline,
  and on a bot's computer `liner sessions` shows it as `empty` and `liner follow` exits 5.
- A session that failed keeps why: a key refused, a rate limit, the network, a timeout, the model, or the agent tool dying
  with its exit code and the end of what it wrote. It is on the timeline, in `liner sessions`, in the handback file, and
  on the Mac for a bot's computer's sessions.
- `liner status ID` shows one session on a bot's computer: its state, tokens in all and in the last turn, context, model,
  last activity, what it waits on and why it last failed. A running session silent for five minutes shows as `quiet`.
- On a bot's computer a rate-limited session tries again by itself, at the limit's reset or after a growing wait, six
  times at most, and `liner stop` ends the tries.
- `liner run` tells a turn that has worked three hours to wrap up and write what it was asked for (`--wrap-after`,
  `--stop-after`, `liner wrap ID`).
- "No word from … it may be stuck" no longer counts the time the computer spent asleep.
- Settings › Archive finds a session by its title, its project or words said in it, narrows to the ones that finished,
  ran into a problem, hit a limit or were stopped, and shows the one you pick beside the list: how it ended and why, its
  turns, tokens and changes, and the agent's last words. Tick several to bring them back or delete them at once.
- Pull requests and Issues are one Inbox. What needs you (a review asked of you, an issue assigned to you) comes first,
  a blue dot marks what you haven't opened, and a picked one opens beside the list with its checks, its Liner Security
  check, its latest comments and a box to answer it: Comment, or Approve and Request changes on a pull request, posted
  as you through `gh` (or your Linear key) only when you press it.
- A failing check has Fix in a session: a session on the pull request's branch that starts with the check's name and
  the end of its log.
- Inbox sits at the sidebar's foot beside Settings, with a blue dot when something needs you, and the plan ring moved
  there too: the busiest limit of any of your tools, amber from 80%, and pressed, today's and this month's spend and
  each tool's limits.
- The line under the message box is quieter: where the session runs, agents at work, its pull request and a nearly full
  context. What the session changed lives in Changes.
- A session's row says why it stopped ("Stopped: the sign-in was refused"), which try a rate-limited one on a bot's
  computer is on and when ("Limit hit, try 2 of 6 at 14:05") or that it gave up, and when its turns came back empty; the
  failed turn adds the exit code and, folded, the last lines the agent tool wrote.
- A calmer, rounder look. Buttons are round pills and the small facts beside them (Read 1, Ran 1) are round chips,
  so what you press and what you read no longer look alike. What you read in the chat is a size larger (15 on 24),
  with the sheet left flat.
- One mark for every state. A finished session shows the 3x3 box at rest in place of a green tick, and every
  state keeps all nine pixels, so the mark never loses its shape.
- Settled sessions stay under their project: a quiet last line ("4 settled") unfolds them in place, and a project
  whose sessions are all settled keeps its folder. A thin line ties a project's sessions to it.
- The panel's Pull request tab opens with an Overview: the title, the branch, each fact under its name (status,
  checks, the Reviewer, the branch, the changes), the pull request's summary, the checks, and the Reviewer's
  findings, each of which opens to the lines of code it is about.
- Stop shows how long the turn has run, and menus name their groups, with the pick marked by a check at the right.
- The Inbox shows a pull request and an issue the way the panel's Overview does: the title, its line, each fact
  under its name, and Checks, Liner Security and Comments as cards.
- The sidebar is drawn closer: projects sit nearer each other, the current row is a soft filled shape, and the
  state mark sits beside the line down a project. Sessions ··· › State mark puts it back on the line.
- The Sidekick row in the model picker opens the whole chooser, every tool and model, in a pop-up of its own.
- Session details stays open while you work elsewhere and lies over the panel when the chat is narrow, and
  Reviewer settings closes its pop-up as Settings opens.
- Liner Security's Problems page gives the answer first: the worst open problem, how many held up to a
  double-check, who found them and when, then a card for each severity. An open problem shows its facts under
  their names and its parts as cards.
- The usage ring at the sidebar's foot is drawn like the icons beside it, and its pop-up groups the limits by
  tool, each with its icon and plan, on solid bars.
