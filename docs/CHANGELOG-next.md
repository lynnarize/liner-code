## Next (not released)

Notes for the next release are collected here, then moved into `CHANGELOG.md` when it ships
(the website is built from `CHANGELOG.md`).

### Added

- Add your own server as an environment over SSH, in Settings › Environments: pick it from your SSH config
  (or type user@host) and watch Liner Code reach it, look for Node 24, copy itself across, start, pair
  and hand over the keys it may use. There is no code to type, no port opened on the server and no
  public address needed on your Mac. A step that fails says what to do in plain words, such as
  fetching Node into Liner Code's own folder there.
- A server you add over SSH reaches your Mac through a socket only your account there can open, so
  another account on a shared server can't pose as your Mac. Forgetting it, or stopping its setup,
  removes what Liner Code started there.
- Home's place chip lists your environments under Run on: pick one and your words start a session
  there, on that computer's own model. Files you attached are said plainly under the box instead of
  being dropped.
- `liner service install` brings Liner headless back after the server restarts, as a user service or a
  launch agent, never with sudo.

- A suggested next message shows in the empty message box after a turn, from Claude Code and from
  ACP agents that offer one; Tab or → takes it, and typing replaces it. Claude Code makes it from
  the turn's cached prompt, and its own setting can turn it off.
- ⌃⇧, and ⌃⇧. step the thinking level down and up from the message box.
- Antigravity 1.5.22 and later gets your connections by address at Full access.
- Liner Design can make pictures. Pick a picture box and the message box becomes the picture's own:
  say what it shows, choose Photo, Illustration, Icon, Texture or Cut-out, and four takes land above
  the box; press one to put it in the frame, and ⌘Z takes it back. A Pictures tab keeps every picture
  made and can cut one out, extend it, sharpen it, recolour it to the lean, or make a matching set.
  Pictures are made by an endpoint of yours (Settings › AI pictures) or by ChatGPT through the Codex
  CLI you are signed in to, which uses your ChatGPT plan.
- The Library: every design is a card with its own cover, under a message box that starts a new one.
  It replaces the row of design tabs' Home, and scrolls to a full page of all your designs.
- A Build tab lists every frame against its file (ahead of the code, new, in step), shows what a
  build would change in plain words, and builds the frames you tick.

### Changed

- The sidebar's ··· menu is five rows: Group by, Sort by and Look each open their choices beside them,
  and you can change several before it closes.
- A folder no longer has a settled line: settled sessions are in Settled, from the Sessions menu.
- The Wall is a board of three columns, Needs you, Working and Finished, with cards only as tall as
  what they say. A project filter takes the place of the tabs, and a narrow window stacks the columns.
- Settings › Computers is now Environments: This Mac, then each environment with how it is reached,
  the Liner Code it runs and whether it is connected. Pairing a bot's computer with a code moved into
  the Add environment dialog.

- The session details card steps aside while the right panel is open and comes back when the panel
  closes. Its button, or Show session details in ⌘K, brings it back beside an open panel.
- Home: the project, the place and the branch stand under the message box, on the edge of the words
  in it, and the headline sits right over the box. Pressing Enter carries the box down into the new
  session, with your words coming in after it; Motion set to Quick halves the way, and the system's
  Reduce motion skips it.
- Liner Design is redrawn on Liner Code's own sheet: the tools in a short rail at the canvas's side, no left
  column, a flat ground, and one right panel whose tabs are Design (layers over style), Chat and
  Pictures, with Build, Checks, HTML, Lean and Versions under +. The chat is a tab of that panel, and
  the box on the canvas keeps one quiet line that says what the agent is doing.
- The sidebar's design rows are two lines beside a bigger picture, under New design, Library, The Wall
  and Add-ons.
- The message box is one rounded card everywhere: what is queued, a prompt check and an agent's
  question sit inside it over where you type, and the whole card turns amber while it waits for you.
- Menus, pickers, pop-ups and toasts share one rounder shape whose lit rows sit evenly inside its
  corners, and ⌘K, dialogs and Settings take the message box's corner; the limits and speed pop-ups
  read as a titled head over ruled rows, and a toast is one row with its cross at the end.
- The cards in a chat (the Plan, Teamwork and Swarm, the changed files, a question, a plan to approve,
  an error, a pull request) take the message box's round corner, a titled head over ruled rows, and
  their buttons at the bottom right; a question or plan is amber only while it waits for you.
- A session's title menu holds only what acts on the session (Rename, Pin, Move to project, Open
  beside); where it works, its branch and its changes are in the session card alone, where every row
  now reads its name, then one fact at the right, and Open in shows the editor's own mark. The card
  calls a session's agents Agents, says how many work, finished or wait for you, and lists only the
  ones at work.

### Fixed

- `liner update` updates a Liner headless installed into a folder of its own in that folder, not
  globally.

- Steering Claude while a build or test runs moves the command to the background so it finishes,
  and Claude reads your message at once; a steer behind anything else still cuts in.
- Below Full access, a project's own Claude Code hooks, `.mcp.json` servers and plugins don't run
  until you trust the folder, once, from the ask; CLAUDE.md and the project's rules still load.
- Edit from here also takes back the memory notes Claude wrote in the turns it removes.
- Programs a Codex or Claude Code session sent to the background end when the session closes, and
  an idle close or a higher thinking level waits while they run.
- A long session opens faster: long read and edit outputs come trimmed and load whole when you
  open their row.
- Codex thinks at the level you picked after it reopens, not at the one in its config.toml; a
  higher level reopens it, and waits while one of its agents is still working.
- A plain rate limit on Codex is said as an error and no longer marks your plan as used up for an
  hour. A Codex hook's warning or stop reason shows, a half-written answer Codex retried is taken
  back, and a step you declined reads as stopped, not failed.
- ACP agents: a question with several choices sends each one, Antigravity's "Other" answers fold
  into their question in order, an error says its reason instead of "Internal error", a turn cut
  at its step limit says so, a command Antigravity ran that failed shows as failed, and connections
  an agent can't reach are named. An agent that crashes loading its last session starts fresh.
- Text Liner Code hands to Antigravity can no longer run its slash commands.
- OpenCode: a message sent during a turn that Stop took back goes with your next one, the context
  meter uses the model's input limit, and one very large event no longer stalls the engine.
- Imported Claude Code sessions keep messages sent from your editor or while Claude was working.
- Replies from agents without message ids no longer split in the middle of a code block.
- Typing `$PATH` or `$5` no longer opens the skill list, and Enter sends unless you moved into it.
- PageUp and PageDown in the message box scroll the chat, and Home and End do from the box's ends.
- Text copied from Word, Excel or Keynote pastes as text; ⇧⌘V pastes any copy as plain text.
- Big files open in Files at once and scroll smoothly, and ⌘F finds in them. A streaming reply
  redraws only itself, not the whole turn.

- Codex answers again: every turn ended with "failed to load workspace requirements" after five
  Reconnecting lines, since Codex now wants a default named beside the sandbox profiles that keep your
  keys closed. Sessions that failed this way carry on where they were.
- A model its tool names by a bare id reads in its maker's spelling everywhere: glm-5.4 is GLM 5.4,
  gpt-6.1-codex is GPT-6.1 Codex.
