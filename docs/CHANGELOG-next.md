## Next (not released)

Notes for the next release are collected here, then moved into `CHANGELOG.md` when it ships
(the website is built from `CHANGELOG.md`).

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
- Tool versions no longer show stray terminal colour codes (OpenCode's, when FORCE_COLOR is set).
- A session that needs you, works or ran into a problem is a plain two-line row in the sidebar like every
  other, with no card or border, and a row's model mark sits at its right end.
- Liner Security's sidebar looks like Code's and Design's: the same place rows, a "Scans and fixes" header with
  its filter and Archived, Code's rows and folder lines, and one list per session by default (Group by Folder
  or Kind in its ··· menu). Importing GitHub alerts or a report file is at its foot.

- Settings › Maintenance (new) keeps your tools up to date and clears what sessions leave behind. Your tools
  says which have an update and offers Update all; "Carry on after a restart" and "Keep the Mac awake while
  agents work" moved here from General. Background checks (pull requests, tool checks and Security's watch)
  pause while the Mac is locked, or also on battery with Battery saver, or never with Always.
- Clean up deletes worktrees by rules you turn on: its pull request merged, its session is deleted, nobody used
  it for some days, its session settled some days ago, or it has no commits of its own. It runs every hour,
  right after a session is deleted and when you press Clean up now, and says what it freed. A worktree a
  session is working in, or with commits not pushed, is always kept, and so is one with uncommitted changes
  unless you choose otherwise; its branch and its session stay. It can also delete undo points of deleted
  sessions, pictures sent in sessions after some days, and old engine logs. A project can follow these rules,
  never be cleaned, or have rules of its own.
- What's running in Maintenance lists the tools Liner started, with their CPU and memory and a Stop for each,
  and the week's failures (a tool that didn't start or stopped answering).
- Settings › Projects is a short list now: each project on one line with its branch and sessions, Find a
  project, and Add a project. A project opens as a page of its own: who starts its sessions, how its worktrees
  are cleaned up, its scripts, the rules and memory every agent there reads, what each new worktree runs, and
  Remove at the foot.
- Who checks a pull request or an issue can be any model of any tool you have ready, picked in the same card as
  the session's model, with its effort; Specialist scan and Double-check sit under it.
- Every model picker ends its tools with a +, Add a tool, which opens Agent tools at Add more.
- A session can move to another project from its ··· menu or its title menu, and comes with its side chats.
- A project whose folder moved or is gone says "Folder not found" with Find it… to point it at the folder again;
  its sessions and worktrees come along.
- Snooze has "Until I bring it back".
- When the Mac runs short of memory or disk, Liner says so once a day, and agents can ask how loaded the Mac is
  before a heavy build.
- The Permissions menu no longer runs down over the message box after you come back from its list of what the
  session no longer asks about.
- A message sent while Claude Code compacts its context waits for the compaction and joins the same turn,
  instead of cutting it short with the context still full.
- An ACP agent that cancels a turn by itself, or quits, no longer leaves its tools showing as running.
- An OpenCode subagent whose session won't take the lead's access rules is stopped and refused, instead of
  running under OpenCode's own.
- Approvals you saved as "always" in OpenCode's own app no longer let OpenCode skip Read only or Asks first in
  Liner Code: they are turned off for Liner's sessions, and your OpenCode files are left as they are. If your
  OpenCode config turns them back on, a session below Full stops and says which setting to remove.
- When Codex can't start after an update, the session says why in plain words, with Codex's own reinstall
  command when it gives one.

### Other computers

- A computer that runs Liner Code headless, such as a bot's own computer, can report to this Mac: pair it once in Settings › Computers with a code, and its sessions show here as a project of their own. What you send, stop or answer there goes to that computer, and nothing of it runs on this Mac.

### Liner Design

- A frame the agent draws without a height fits its page, so the canvas no longer cuts a tall board or long page off at 800 px. The agent picks each frame's size for what it holds, and can resize a cut-off frame to fit without drawing it again.
