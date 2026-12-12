## Next (not released)

Notes for the next release are collected here, then moved into `CHANGELOG.md` when it ships
(the website is built from `CHANGELOG.md`).

- A calmer, rounder look. Buttons are round pills and the small facts beside them (Read 1, Ran 1) are round chips,
  so what you press and what you read no longer look alike. What you read in the chat is a size larger (15 on 24),
  and the sheet catches a little light at its top-left corner.
- One mark for every state. A finished session shows the 3x3 box at rest in place of a green tick, and every
  state keeps all nine pixels, so the mark never loses its shape.
- Settled sessions stay under their project: a quiet last line ("4 settled") unfolds them in place, and a project
  whose sessions are all settled keeps its folder. A thin line ties a project's sessions to it.
- The panel's Pull request tab opens with an Overview: the title, the branch, each fact under its name (status,
  checks, the Reviewer, the branch, the changes), the pull request's summary, the checks, and the Reviewer's
  findings, each of which opens to the lines of code it is about.
- Stop shows how long the turn has run, and menus name their groups, with the pick marked by a check at the right.
- Add-ons reads like a magazine. Your newest add-on is the cover story, and everything you've added sits on a
  shelf of cards, each with a cover in its own colour showing where it opens and a switch to turn it on or off.
  Removed ones fold under the shelf. Ideas an agent can make, in three tabs, start Workshop with one press, and
  the other ways to add one are at the foot. An add-on opens as a page of its own: what it does, what it can
  touch, its versions and who made it. Nothing new is downloaded: the covers are drawn by the app.
- Text is softer on the eyes in both looks: the darkest ink in the light look and the brightest in the dark one
  are toned down, and the greys with them, while small words still read clearly. The open session in the sidebar
  is a flat tint now, not a raised card with a ring.
- Settings › Appearance has a Text contrast slider, from 60% to 150%, for softer or firmer words in both looks,
  with Reset to go back to Liner's own.
- Home no longer shows Carry on's three cards. While Claude Code, Codex, OpenCode or Hermes has sessions not
  brought in yet, one quiet banner at the foot of Home offers to import them. It opens a pop-up listing them
  newest first, with a chip for each tool when there are several, so you can bring in one or many at once. Closing it keeps it away until a new session turns up. Work
  not committed is still in the sidebar's Carry on panel.
- Experiential Labs is a service you can pick when you add an API endpoint. It runs through Claude Code,
  and its unrestricted models (DeepSeek V4.1 Flash and GLM 5.3 Flash, uncensored) fill in as you pick it.
- Settings reads more plainly. Agent tools says at the top how many tools are ready and how many need you,
  lists each tool on one line, and opens each one as a page of its own with its models, a picture switch for
  each, "Is it working?" and its technical details folded away. Fusion and review shows the lead, the
  sidekick and the Reviewer side by side, Liner MCP shows how apps reach it as two cards, and on General and
  Fusion what most people never change sits in folds that show their value.
- The Liner MCP switch is now called "Let other apps in", and "Tell an app" is now "Ping an app when a session
  needs you".
- A model you reach through OpenCode Go is briefed as a sidekick the way the same model is through any other
  tool, so Fusion's lists show it once, in one class. It still never leads.
- Changes opens a heavy turn at once and scrolls without lag. A file draws its lines only when it is near the
  part you're looking at, and a long one shows its first 400 lines with a button for the rest. A turn of 60
  long files used to freeze the window for seconds as it opened.
- Tool versions no longer show stray terminal colour codes (OpenCode's, when FORCE_COLOR is set).
- A session that needs you, works or ran into a problem is a plain two-line row in the sidebar like every
  other, with no card or border, and a row's model mark sits at its right end.
- Liner Security's sidebar looks like Code's and Design's: the same place rows, a "Scans and fixes" header with
  its filter and Archived, Code's rows and folder lines, and one list per session by default (Group by Folder
  or Kind in its ··· menu). Importing GitHub alerts or a report file is at its foot.

### Other computers

- A computer that runs Liner Code headless, such as a bot's own computer, can report to this Mac: pair it once in Settings › Computers with a code, and its sessions show here as a project of their own. What you send, stop or answer there goes to that computer, and nothing of it runs on this Mac.

### Liner Design

- A frame the agent draws without a height fits its page, so the canvas no longer cuts a tall board or long page off at 800 px. The agent picks each frame's size for what it holds, and can resize a cut-off frame to fit without drawing it again.
