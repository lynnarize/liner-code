## Next (not released)

Notes for the next release are collected here, then moved into `CHANGELOG.md` when it ships
(the website is built from `CHANGELOG.md`).

- The model picker is one smaller card, its rows and words the same size as every other menu's: the tools, the models
  and the model you picked, with its sources, its star and its effort, under the list. A click picks a model and leaves the card open on it; Enter or a second click closes it.
  The card no longer turns to the model you point at, and no price shows anywhere in it. Fusion is a switch at the
  card's foot, and while it is on the foot holds the lead, its effort, the sidekick and how the pair works.
  Switching from a long list scrolled down to a shorter one starts it at its top, instead of showing it blank.
- The Effort track glides from level to level: the fill and the knob move as one, and the level's name no longer
  nudges the track.
- Keys are no longer hinted all over the app: the session card, menu rows, the ask's buttons and plain tooltips leave
  them out. The panel toggles still name theirs, and holding ⌘ for a moment shows ⌘1 to ⌘9 on the sidebar's rows.
  Settings, Keyboard lists every key.
- The sidebar is wider (256) and you can drag its edge from 224 to 420; Liner Code keeps the width, and a double-click
  puts it back. Pointing at a session no longer cuts its title short: the buttons lie over its end and the title fades
  under them. Session rows no longer show "+N −N": the files to review say what's left, and Changes has the lines.
- The sidebar shows each session once, on its folder's line: a folder's label is its tile and name, and open, its
  sessions follow on a thin line, each with its mark on it. A session that needs you or works is a card where it stands:
  it answers a simple ask (Allow, Deny, or a question's options) in place and counts a working plan's steps; any other
  session is a quiet row with a dot, a ring or its pull request's mark. The open session is a raised card where it
  stands. A folder you never touched is open while it holds a live session or the open one, and once you open or fold
  it, it stays as you left it; folded, it shows one mark for what waits inside. Live folders come first, then the ones
  you used last. Search has New at its end and The Wall beside it,
  one "Folders" menu over the list holds Snoozed, Archive, the Filter, grouping by status (one flat list, live first,
  each row naming its project), the sort, the folder icon, the session line and Add a project, and Add-ons and Settled
  are rows at the list's foot. No counts or times on rows or folders, and a working session moves one mark on the screen.
- Icon buttons across the app draw their icons at 16px.
- The "files to commit" row over the message box shows only what this session's agent changed. Files you keep
  uncommitted on purpose, or that you or another session changed, no longer put it in every session; Changes still
  counts them.
- At Edits, Auto and Reviewer, an ACP agent's edit goes ahead by itself only when every file it changes is in the
  project: its diff and its input count, not only the places it names, and a later update can't take back a file named
  earlier.
- Read only holds on ACP agents that leave their plan mode by themselves: Liner Code puts them back at once and says so.
- An ACP agent that never answers as it starts is stopped after 90 seconds with a plain reason, instead of leaving the
  turn on Starting.
- OpenCode's own slash commands (the ones in the "/" list) run as commands, not as words sent to the model.
- A message stopped before Codex or OpenCode received it goes with your next message, so it isn't lost.
- Claude Code's context meter reads the last pass of the main model, not every pass added up, and reads empty after
  /clear.
- On Claude 5.1 and later, short updates the model writes just before a tool call, and its replies to a steer, show as
  text instead of being folded into thinking.
- Where Claude's settings turn auto mode off, the permission picker shows Auto as unavailable with the reason, and the
  session says which settings did it. Where your organization's settings turn it off, Liner Code doesn't stand in for it.
- /compact on an ACP agent just started (after the idle close or a restart) uses the agent's own compaction.
- An ACP agent's context said after its answer reaches the meter.
- Antigravity's step checklist fills the Plan card instead of showing raw rows, and Antigravity CLI 1.5.0 asks to be
  updated.
- Auto asks less: anything in a temporary folder (`ls $TMPDIR` too), reading a file outside the project that holds no
  key, searching a folder outside your home (`ls /tmp/*.log`, `cat /etc/*.conf`, /usr/include), and listing a folder
  outside the project by its names (`ls ../other`, `ls ~/Projects`, `stat`, `file`, `find` one level deep, `tree -L 1`)
  go ahead by themselves. Searching, recursively listing or reading what's in a folder under
  your home outside the project (another project, another tool's home) still asks, since those keep .env files of their
  own; reading one file there goes ahead. A command that reads through a pattern goes ahead when every place it matches
  would, so one inside the project (`ls src/*.ts`, `grep -rn "/api/.*" src`, `ls node_modules/*/package.json`) goes as
  before. Keys, home, ~/.config or / as a whole, git's own folder and commands that write elsewhere outside the project
  still ask, and the keys now include the sign-ins of Hermes, Gemini and Antigravity, Copilot, Grok and Cursor, a
  shell's history, a browser's cookies and saved logins, and Liner Code's own keys. An ask that can't be undone is
  answered with a plain press instead of a hold.
- At Auto, a command that only reads the files it names goes ahead when an ACP agent or OpenCode runs it from a folder
  outside the project, as the same read named from the project does; keys, .env files and recursive reads there still
  ask.
- An ask's card names the place a command really reaches: a path up from the folder it runs in, a link it goes up
  through, and a word the shell fills in, which it says is one. Claude Code's cards for a file under your home say ~/….
- Searches for relative imports (`grep -rn '\.\./' src`) or for the end of a line (`grep -rn "TODO$" src`) no longer
  ask as if they reached outside the project, and a broken link in a folder, such as an old virtualenv's python, no
  longer makes every pattern over that folder ask, or get refused at Read only.
- The setup page is one page that doesn't scroll: Agents sits beside Projects and Who works, and the Start button is
  always in view. A long list of repositories scrolls inside its own column.
- The setup page adds nothing you didn't pick: the repositories it finds and the sample project are offered unticked,
  where before the newest three were ticked for you.
- The sidebar lists only projects with a session to show, all of them, with no "N more folders" row; a project you
  never started a session in stays on Home and in Settings.
- The folder for sessions with no project is named "No project". It was "Scratch"; your sessions in it
  stay where they are, and a folder kept from 0.3.3 shows the new name as soon as the app opens.
- With the session details card showing in a wide window, the chat's scrollbar runs beside the card instead of coming
  out from under it.
- A command that only reads is now read the way the shell reads it, so a key, a sign-in or a .env file it reaches asks
  as the plain path does, at every level, and Read only refuses it: through a pattern or a brace (`cat ~/.s?h/id_*`,
  `cat .e?v`, `cat .en{v..v}`), zsh's `**/`, a POSIX class (`.e[[:alpha:]]v`) or a bracket such as `[!]a]`; through a
  link in the project that leads outside it, a pattern that goes up through one (`cat x/u?/../../.ssh/id_rsa`) or one
  whose name starts with -; in a flag's own value (`file -f/path/to/key`), after `--` or behind a quoted `\"`; through
  zsh's `$=HOME`, `$~HOME` or `$^HOME`; after a `cd`, or after `cd -P`, `cd --` or `cd -`, which take the shell home or
  back; and as a place written with ~ or as a URL.
- A search told to follow links (`grep -rS`, `grep -R`, `rg -L`, and at Auto `diff -r`) asks when a link in the
  folders it searches leads out of the project, and one over folders with no such link still goes by itself.
- At Auto, a command that writes or reads through a link in the project that leads out of it
  (`echo … >> keys/authorized_keys`, with keys a link to ~/.ssh) asks first, on every tool.
- A command an agent sends as a list of arguments keeps each argument whole, so reading a browser's cookies under
  Application Support asks first, and a command an agent such as Antigravity runs in a folder of its own choosing is
  judged from that folder.
- With Reviewer decides, a read that reaches a sign-in through a pattern or a cd home is no longer run unseen: the
  Reviewer or you decide it.
- A "don't ask again" rule for a reader (`cat`, `head`, the Read tool) no longer reads a key such as ~/.ssh/id_rsa or
  ~/.aws/credentials: it asks, and that card offers no rule. "Don't ask again this turn" and a Teamwork worker's own
  worktree no longer let a write through a link that leads out of the folder.
- At Auto, when Claude Code runs on another service, or its auto mode is off by your own or the project's settings, an
  edit it hands over outside the project or a temporary folder asks, such as ~/.zshrc or a LaunchAgent. Edits in the
  project still go ahead, and Claude Code's own auto mode is unchanged.
- Approving a plan Claude Code made on its own at Manual, Edits or Full keeps the session at that level: only a plan from
  Read only goes on at Auto. A Claude Code session at Auto that started without Claude Code's auto mode, or whose plan
  you approved, is closed when idle like any other instead of keeping its process until you quit.
- When Claude Code's Auto refuses a call on Anthropic's own API, Liner Code no longer says the session goes through
  another service. A short run of missing safety verdicts, or a safety check that gives no result for a while, leaves
  Claude Code's own Auto on instead of switching to Liner Code's stand-in for the rest of the session.
- With Codex, every ask comes to you at the level you picked, even with Codex's own auto-review turned on in your Codex
  settings. At Auto, Codex asking for write access to the project's .git, .codex or .agents folder, to the whole
  project or to the temporary folder the project is in is a high-risk ask, and an edit that moves a file into git's own
  folder or out of the project always asks as high risk, at Edits on its own and Reviewer decides too. Codex's card
  shows a login shell's script as the script.
- With Codex at Edits on its own or Reviewer decides, edits inside the project go ahead without a card or a Reviewer
  call, as with Claude Code. Commands still ask.
- Codex no longer keeps working on a goal of its own after your turn ends, where nothing showed it and Stop couldn't
  reach it. Liner Code's /goal still works.
- Codex turns use the reasoning-summary setting from your Codex config, or auto, instead of always asking for detailed
  summaries, which some providers refuse. Codex's usage windows update from the running session, so no second Codex
  process starts after each turn to read them, and a usage limit says when it reopens.
- A model set in a Codex profile or agent table in config.toml no longer becomes Liner Code's default Codex model or
  raises a wrong "config.toml picks" warning.
- In OpenCode, a command that only reads is judged from the folder it runs in, so a key reached through `..` or after a
  `cd` (or a run of cds that go nowhere) asks at Auto and Edits and is refused at Read only. A search for text that
  starts with a slash (/api/v1, // TODO) is no longer a place outside the project, and a read-only command in a project
  whose folder name has [ ], { }, ? or * goes ahead again at every level.
- At Auto, an OpenCode subagent reading a file outside the project that holds no secret goes ahead, as the lead's own
  read does.
- When OpenCode asks you a question, your answer reaches it: the card shows the question's own title, offers several
  picks when OpenCode allows them, and Skip lets OpenCode carry on without an answer.
- After OpenCode compacts the conversation, the message box no longer shows the old context size beside Compact, and a
  compaction that fails says so instead of showing "Compacting the conversation…" for good.
- After OpenCode has used a subagent, later quick answers no longer show as working for an extra second and a half, and
  starting an OpenCode session about a minute after closing your last one no longer fails its first message with
  "OpenCode server closed."
- A Hermes thread whose Hermes session is gone carries on in a new session with the conversation so far, instead of
  every message being declined. After you stop a turn Hermes began by itself, Liner Code refuses that turn's asks to
  edit or run things instead of approving them unseen.
- At Auto, an ACP agent working in a worktree asks before it writes into your own checkout, even when that checkout
  lives in a temporary folder. An agent's own file read refuses a device, a pipe, a folder or a file over 8 MB at once
  instead of hanging or filling the engine's memory, and line 0 reads from the first line.
- An add-on's sandbox can no longer read ~/.zshenv, ~/.bash_profile, ~/.zlogin and the other startup and credential
  files where people export their API keys.
- A message you queued while an add-on's card or the pull request's test run was waiting on you goes once you answer it
  (after the tests have run), instead of sitting in the queue. Pressing Stop while the test run is asking keeps that
  message until you send again, as Stop does everywhere else.
- Sending a message in a folder with many sessions no longer reads and keeps every other session's whole history in
  memory.
- Stopping, ending or hibernating a Teamwork worker while its turn is starting no longer leaves a Codex or ACP process
  running that nothing closes, and Stop ends a turn that was left to finish after a Hibernate.
- When you stop one Teamwork worker from its row, the coordinator hears about it with the team's next report, so it no
  longer asks that worker to finish the work you stopped. A coordinator can no longer "skip" a worker already on the
  team, which cost that worker's worktree its Land and kept its process open.
- With "Where worktrees live" set to a ~ path, a Teamwork writer's worktree goes in your home folder as a session's
  does, instead of inside the project with the writer editing your checkout. With worktrees inside the repository, a
  session in its own worktree no longer shows .worktrees/ as untracked.
- Deleting a Teamwork session removes its workers' worktrees when nothing in them would be lost (their branches stay),
  tells you which ones it kept, and drops the snapshots their turns left in the repository, so git can reclaim the space.
  A session whose worktree holds a writer's worktree with uncommitted work keeps both, instead of deleting that work.
- A Teamwork worker running a long command no longer grows the session's log by megabytes or sends the whole team to
  the window several times a second. A pair's usage card no longer counts Teamwork workers' or subagents' tokens as the
  lead's.
- Undo of a turn that cloned or created a git repository inside the project works: the turn's other new files go, and
  that repository stays as it is.
- A secret a pull request adds stays open on that pull request when you run the free checks or scan the project,
  instead of being marked fixed; once it has reached your working copy and you take it out, the free checks close it.
- A background scan of a pull request or an issue can no longer stop to ask a question nobody sees, so it keeps to its
  time limit and the next new pull request gets scanned.
- A panel that reads your changes no longer runs a diff tool, text converter or file monitor named in the project's git
  settings, and always gets a plain patch.
- The card for a connection added from GitHub, npm or a folder names Antigravity CLI among the tools that can get it.
- Saving SECURITY.md from the Projects page no longer overwrites changes made since you opened it (in your own editor,
  a scan's saved answers, a first scan's model): you choose to load the new text or keep yours.
- A change you make on the canvas between two turns is kept in Versions before the next turn starts, so an agent that
  redraws the frame can no longer lose it for good, and a turn that leaves the design as you left it no longer adds a
  second copy of your changes to Versions.
- A design's lean can only be a Markdown file in the project, so Add to the lean can never write into git's own files or
  over package.json. design_show and a turn's design note no longer follow a link out of the project.
- An AI picture an agent puts into an element shows even when that element had a data: URL background, keeps the
  element's other styles, and lands whole on an element with a single-quoted style or an unquoted id; a picture for an
  element the frame hasn't got is refused before anything is made or charged. Asking for several counts them as they
  arrive (2 of 3) instead of sitting at 0 until the last one.
- A design's list of what changed since it was built names the right place for an item added to a list whose items have
  no closing tags.
- A take by another tool is checked and taken away in the design it was drawn in, and opening another design while
  takes are drawn says which tools weren't asked. A frame moved or renamed just before you switch designs or close the
  last design tab is saved to its own design, never to the one you switched to. Asking for one take per tool no longer
  leaves an empty take session in the sidebar when another design was opened meanwhile, or a take couldn't be made or
  asked.
- Open in Liner Design from Code keeps the design tab you had open as it was, with its undo steps, and pictures still
  uploading when you switch tabs no longer pull the other design back.
- Layers works from the keyboard: Tab into it, arrows move, open and fold, and Enter picks a frame or layer. Picking a
  layer with the mouse still lets Space pan the canvas and Enter edit the picked text.
- Take labels, the dock's row of takes, the model picker and other popovers no longer redraw or stutter on every
  streamed word, and a busy session's sidebar card counts its plan's steps without loading the whole session, so
  sessions working in the background no longer slow the app.
- Holding Enter, or pressing it twice, on a card's Allow, the message box's Run it, or the registry's own-command field
  while the agent is being checked no longer answers the next ask the moment it appears or adds the agent twice.
- A session you left open in Liner Code sends its notification and error toast while you are in Liner Security or on
  Design Home.
- After the engine restarts, a sidebar row no longer stays amber for an outside app's ask that ended with the old
  engine, and its session's own Allow and Deny show again.
- Open beside from ⌘K puts the session you pick on the right, as the title menu does, and never replaces the session
  you are typing in. ⌘⇧Enter pressed inside ⌘K or another dialog no longer also sends the session's queued message.
- Double-clicking a Carry on card on Home brings the Claude Code or Codex session in once, not twice.
- An answered ask, a plan's steps, the pull request card and the other cards and rows that still came in from a blur
  fade in quickly, as every other block does.
- Settings › Modes no longer tells you to pick Solo, Plan or Auto in the composer, and the Carry on switch names the
  sidebar's Folders menu instead of a More menu that's gone.
- With Changes on the full canvas, keys pressed in Settings stay in Settings: j and k no longer step the diff behind
  it, Esc no longer drops your line selection, and ⌘F no longer opens Changes' find bar.
- Opening Settings › Projects no longer starts several git processes per project just to suggest npm scripts: only
  package.json is read.
- Search finds every open session that matches, one row each, instead of filling up with an archived session or one
  long session that says the word many times.
- A project inside a home folder that is a Git repository ignoring everything shows its files in Files and in @
  mentions again. In a folder that isn't a Git project, typing @ no longer stalls the app on big folders, and files
  behind a link to another folder no longer fill the list.
- A pull request template that is a link to a file outside the repository is no longer read into a drafted description.
- Liner Code no longer writes the scripts it runs (an update's swap, a sign-in in Terminal) or a problem report into the
  shared temporary folder, so an agent working there can't swap in its own commands or have one of your files
  overwritten.
- A web page can no longer make the engine read and parse huge posts sent to a panel check that isn't open. While npm
  run dev runs, a web page can no longer drive the engine through the dev server: /rpc takes only JSON calls, and the
  dev server takes /rpc and /events calls only from its own page, on whatever port it was started on.
- Only one engine works on a Liner Code folder at a time: a second one (npm run dev beside the app on the same folder)
  waits a moment, then stops and says so, instead of writing the first one's sessions and projects away. On Windows,
  Liner Code no longer refuses to start, saying another engine is using its folder, after the engine was killed and
  Windows gave its process number to another program.
- On Windows, a liner-code link refused for a ".." in it no longer adds a folder as a project without asking. Only the
  installed Liner Code takes liner-code links: a dev run or a test copy no longer leaves them pointing at itself after
  it quits.
- Help › Liner Code on GitHub and Report a Problem's issue page also work when the releases repository is written as
  github:owner/name.
- npm run attach works from a folder whose path has a space in it, and says when the engine refuses a call instead of
  crashing.
