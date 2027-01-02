## Next (not released)

Notes for the next release are collected here, then moved into `CHANGELOG.md` when it ships
(the website is built from `CHANGELOG.md`).

### Added

- Install Liner Code Cli from Settings › Agent tools with one press and no terminal. It runs the models of the API endpoints you already added, and
  newer versions go in by themselves while no session uses it, unless you turned Liner Code's updates off. For Macs with Apple Silicon on macOS 15 or later.
- Fireworks and every other API endpoint run on Liner Code Cli once it is installed, so they no longer need OpenCode. Your sessions, bots and
  picks stay as they are. With OpenCode here too, it still runs the sessions it began, Liner Security scans and sessions with a
  connection at a web address.
- OpenCode Go is in the list of services for a model from an API key, and runs on Liner Code Cli with your Go key.
- Put Liner Code Cli on your server or another computer the same way: open its page in Settings › Computers and devices and press Install. Your sessions
  and bots there can then use it. Linux on an Intel or AMD processor, once Liner Code there is updated.
- This Mac backs up the bots that live on your server. About once a day it copies each one that changed, with its chat, memory,
  routines, skills, files and what customers wrote on Telegram, while the bot goes on working there. After your Mac was asleep it
  catches up as soon as the server answers. Where bots live shows when each was last backed up, why one wasn't, and Back up now. The last
  three are kept, on this Mac only.
- If you lose a server, Forget it anyway now brings each bot back from its last backup, not from before it moved. A routine that was
  due since then isn't run, and nobody is written to by itself. A customer's card says that they may have had an answer already. The bot
  asks for its Telegram token again, and is connected the way it was.
- A bot you made on a server that is gone from there, after the server was set up afresh say, can be woken on this Mac from its backup, or
  deleted with it. Forgetting that server asks you first.
- Update Liner Code on your server once before the first backup. Until then the app says so.
- Add a server of your own with its address, username and password, and no terminal. Liner Code uses the password to set the server up and never
  saves it: a key of its own takes over, an account just for Liner Code is made there, sessions and bots are both set up, and the server says hello
  with a real answer. Without a password, one line pasted in your provider's console does the same.
- Make it safer, on a server you added that way: password sign-in goes off, with an undo that runs by itself if the key doesn't work, and the
  waiting updates go in.
- A bot's question you haven't answered is notified again after 15 minutes, and once more after 4 hours.
- A routine can have a last day. Tell the bot "every morning for five days", and its card says until when. After that day it turns itself off.
- When Claude Code blocks a step and stops there, the session says what was blocked and shows as needing you, instead of looking done.
- Set up a bot's routine by talking to it. Create a routine puts the ask in the chat, and the bot asks what it should do and when, with a few
  ideas to start from. Edit works the same way: say what should differ, and the bot shows the change as a card. The long form is gone.
- A routine opens as a small card: whether it is on, when it runs and when next, and its instructions, with Run now, Edit and Delete.
- What a bot asks you in its chat (a routine, a skill, something in an app, a reply on Telegram) is a smaller card with bigger buttons. Long
  words are cut to their first lines, with the rest one press or a scroll away, and an answered routine is one line.
- Help with meetings, in a bot's profile, asks it what it can do before and after your meetings with the apps you connected.
- A session on your server or another computer shows how fast its model writes and how full its context is, with the same pop-ups as one on this
  Mac, Compact now too. You can also pick how hard the model thinks, there and on Home, once Liner Code on that computer is updated.
- With that update, a session on your server or another computer works like one on this Mac. See its changed files and diffs, undo a turn, commit,
  push and open a pull request. Browse its files, attach files and pictures, use that computer's own commands and skills from the / menu, rename it, and
  change what it may do. Merging a pull request is done on GitHub.
- For a server you reach over SSH, a session there also has a Terminal on that server, and the Browser shows the sites running on it.
- Your bots can have computers of their own. On your server each gets a desktop with Chrome that it uses by itself: it opens pages, reads them,
  clicks, types and opens programs, for looking things up or working on a site that has no app to connect. Press Set up once on a bot's page there.
  Ubuntu and Debian for now, about 1 GB of disk; 4 GB of memory is best.
- Watch a bot's computer from its page, take control with one press, and hand it back. A bot that needs you to sign in or type a code asks with a
  card in its chat, and goes on once you hand it back. You can sign in with a login from Vault, and the bot never sees the password.
- Show a task: do it once on the bot's computer, and the bot offers it back as a skill. It learns what you pressed and where you wrote, never what.
- Ask a bot in its chat to install a tool, like "Can you install @playwright/mcp?". It shows a card with the exact command, and nothing runs
  before you press. An MCP server goes to that bot alone or to all your bots, and a key it needs is typed on the card, where the bot never sees it.
  An ordinary npm or Python program is installed on your computer.
- Tools, a new tab beside Library in a bot's panel: every tool its sessions have, with who else has it. Press one to change that or to remove it.
- Pick where your main bot lives as you wake it: this Mac, your server, or a computer you add right there. It says hello on this Mac and then goes
  there with its chat. One you have already moves like any bot, with Always on beside its chat.
- Bots on your own Mac get a browser instead, on the Chrome you have, with sign-ins apart from yours.
- Talk instead of typing. Press the mic beside Send, in any message box, and your words appear as you speak; nothing is sent until you press Send.
  The first press asks which language you speak and downloads it once (about 35 MB), and after that it works offline. Indonesian, English and
  over seventy more. Your voice is turned into text on your own computer and is never saved or sent. Settings › General › Voice has the rest.
- Run a private project's GitHub checks on Instabox, so they stop using your GitHub minutes. With Instabox connected, press Run on Instabox
  beside a pull request's checks in Inbox, pick which ones move, and Liner Code opens the pull request. If your free plan's one computer is
  taken, it says so first, and a check that stays queued there gets See why.
- Your bots can run on Liner Code Cli, once you add it in Settings with the command `liner-code acp`. It needs version 0.4.0 or later. A
  bot's chat there only talks, with nothing but the bot's own tools, and its work asks you as any session does. It can't write to customers yet.
- Liner Code Cli's subagents show what they do. Each has its steps as a list, the tools and tokens it used, and a Stop of its own that leaves
  the others at work. It needs a Liner Code Cli that says them; with an older one the rows stay as they were.
  Agents briefed in the same first words go by their names in the list, so you can tell which one you stop.
- Press one of Liner Code Cli's subagents to read its whole chat: what it was told, what it said, and each step, which opens to what it ran or
  changed and what came back. You can read along while it works, and go back to it after a restart. Each goes by its job, such as
  "Fix login tests", instead of a number. It needs a Liner Code Cli newer than 0.9.1; an older one shows the steps as before.
- A session on Liner Code Cli whose program ended in the middle of a job goes on with it at your next message, its agents included.
- Liner Code Cli splits large jobs among agents by itself, and an agent that needs another's work says what it waits for. In a Teamwork or Swarm
  session it leaves that to Liner Code's team.
- On DeepSeek's fast models Liner Code Cli checks what it changed before it finishes. It takes about twice as long. Turn off Second look on its page in
  Settings › Agent tools if you'd rather have it fast.
- Steer a session on Liner Code Cli while it works: your message reaches it at its next step, where it used to wait for the turn to end.
- A session on Liner Code Cli says what it costs, its subagents included, so Usage counts it and your session limit stops it. That holds for
  models whose price it knows. Both need Liner Code Cli 0.9.0.

### Faster

- Liner Code opens sooner. It no longer waits for your shell's start-up files to finish before it shows your sessions. It starts with
  what your shell said last time and takes over what it says now a moment later. The first launch after this update still waits once.
- The app's code is no longer read afresh at every launch, and your sessions are asked for while the window is still loading.
- Design's and Security's lists are there as you press their icons, where they stayed empty for a moment the first time.
- A Teamwork or Swarm team on Liner Code Cli runs far more agents at once with Workers at once on Auto: about 60 on a computer with 16 GB,
  or 100 from version 0.7.0 of it, where it was 12. Their builds and tests take turns, as many at once as the memory holds, so a big team no longer fills it.
- With Liner Code Cli 0.7.0 no helper process runs beside each of its sessions and agents, which was most of the memory they took.
- Many more bots on Liner Code Cli run their routines at once, as many as the memory holds. Bots on other tools still go four at a time,
  and Settings › Bots says so.

### Changed

- When an agent asks to run a command, the answers stand in one row: Allow, Allow for this session, Don't allow. The button for the session
  no longer says a long command over again. It still names what it covers when that is more than this one command, such as npm install.
- Queue or Steer is chosen after you press Enter. The two buttons beside the message box are gone: a message you send while an agent works
  waits in the box as before, and the small arrow on it steers the running turn with it. ⌘Enter still steers straight away.
  Settings › General › Writing can still make Enter steer, and ⌘Enter then queues, as it said there.
- Bringing your bots in from other apps, the first time you open Bots, is a pop-up in the middle of the window and no longer fills it.
- A reply's words come in evenly, one or two at a time on every frame, and no longer in small clumps.
- Opening or closing the side panel, a bot's profile or what a scan found moves the chat smoothly: its lines take their new width once,
  and no longer jump about on the way.
- Dragging the edge of the session list, or the one between two sessions, keeps up with the pointer beside a long chat.
- The message box grows by a line smoothly in a long chat.
- Your first bot starts as a circle. Every other new bot, and one you bring in from another app, gets a shape and a colour none of your bots has. Bots you have keep theirs.
- A bot that sleeps keeps its shape. A ghost no longer looks squeezed, and a circle stays round.
- New session greets you by name, with the box in the middle and the project, the branch and the computer in one line under it. Quick starts
  under that begin your words: Fix a bug, Add a feature, Explain this project. When you send, the box glides down to where the session has it.
- A Plan button stands beside the + on New session. With it on, the agent asks what it needs to know and writes a plan before it changes
  anything. Claude Code on Auto can change nothing until you approve the plan. What it may do otherwise is under + › Permissions, and the box
  says it only when it isn't your usual one, or is Full access. Liner Design's box has the same order.
- Telegram is only in the settings of a bot made as Telegram support. For any other bot, ask it in its chat to connect Telegram, and it shows the
  card that does. A bot you connected already keeps Telegram in its settings.
- New session has a plus, in the sidebar, the search and a split page. An empty list of sessions, designs or scans is a small drawn row
  in the middle of the sidebar, with what is missing under it.
- In the light look the sidebar is nearly white, and the page beside it is a full white. Settings › Appearance › Canvas calls it Light grey, in the
  place of Grey tab.
- While a session works, one small pill over the message box says what it is at and for how long, in Code, Liner Design, Liner Security and the side
  chat. Press it for the steps so far. Once it's done, the chat says "Worked for" with the steps, as before.
- With a very fast model the pill's words stay long enough to read, instead of flickering by.
- The list of steps is easier to read: short commands in place of long ones, one line a step, with the whole command a press away.

### Fixed

- In Bots, your circle and the Apps button stand on one line with the message box, and the button is as high as the box. Your circle and
  the sidebar's icons are bigger.
- Pop-ups of a bot that lives on your server open in the middle of the window, not off to the right.
- A session on another computer names that computer once, under the message box, and no longer in four places. A line above the box shows only
  while the computer sleeps.
- A routine that waits for your plan's week to start afresh no longer runs right after its bot moved to or from a server, days too early.
- Adding or updating a server again after its connection dropped in the middle of an install no longer fails because the first install still runs there.
- Undo no longer deletes a file that git ignored, such as `.env`, when the turn took it out of `.gitignore` or added it to git.
- A snapshot before or after a turn no longer fills your disk: one that would add more than 256 MB is skipped, and the session says which
  file is too large.
- A damaged picture no longer fails an OpenCode message. It is sent again without that picture, and the session says so.
- When Liner Code restarts while a session's background work was still running, the session says what ended, and the agent hears it with your
  next message, instead of waiting for a report that never comes.
- A routine that stopped because its tool was signed out turns on again by itself once you've signed in.
- Liner Code is lighter while an agent works: the window wakes about half as often for the marks that move, and several sessions running commands
  share one look at your computer's processes.
- Pictures in messages, old versions of a design and the previews of archived sessions no longer stay in memory for as long as the window is open.
- When your computer is short of memory, the agent tools of sessions you haven't used for 5 minutes close, not only after 30. Your next message
  goes on where the session was.
- A bot's browser you left open to watch isn't drawn while the window is hidden.
- A model's name too long for its button in Settings ends in “…” again, rather than in the middle of a letter.
- A Mac that falls asleep while Liner Code is checking on your Instabox computers no longer leaves a bot half way to one of them. It goes on once
  the Mac wakes.
- A command rule set to Always asks or Never now meets the command however it is spaced: `git push*` also holds back `git  push`,
  `git --no-pager push`, `git -C app push`, and the push in `cd app && git push`. A rule set to Goes ahead lets nothing more by than it did.
- A rule also meets a command that another one starts: `sudo git push`, `env CI=1 git push`, `timeout 60 git push`, and a push inside `$(…)` or
  backticks in quotes.
- While a password field is open on a bot's computer, the bot gets no picture of it and can't type into it, also where the page put the password
  back in sight.
- A bot's computer that is put to sleep, emptied or taken away while it is still waking stays that way, and one that failed to start is stopped
  instead of left running.
- A bot's browser you are watching is no longer handed back after 15 minutes as if you had left.
- Liner Code Cli you remove while it is being installed or updated stays removed.
