## Next (not released)

Notes for the next release are collected here, then moved into `CHANGELOG.md` when it ships
(the website is built from `CHANGELOG.md`).

### Added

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

- Codex answers again: every turn ended with "failed to load workspace requirements" after five
  Reconnecting lines, since Codex now wants a default named beside the sandbox profiles that keep your
  keys closed. Sessions that failed this way carry on where they were.
- A model its tool names by a bare id reads in its maker's spelling everywhere: glm-5.4 is GLM 5.4,
  gpt-6.1-codex is GPT-6.1 Codex.
