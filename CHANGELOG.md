# Changelog

## 0.5.0 (beta), 2027-01-02

Update from 0.4.1: on a Mac Liner Code does it by itself (Restart to update), or download the new
DMG; on Windows, run the new setup. **New session greets you**, with a Plan button that has the agent ask
before it builds. **Talk instead of typing**, in Indonesian, English and over seventy more languages, offline.
**Your bots can have computers of their own**, and you can **ask a bot to install a tool** in its chat. Add a server with
its address and password, and this Mac backs up the bots that live there. **Liner Code Cli** installs from
Settings and runs the models of your API endpoints.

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
- Your bots can run on Liner Code Cli, once it is installed from Settings or added there with the command `liner-code acp`. A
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

## 0.4.1 (beta), 2026-12-29

Update from 0.4.0: on a Mac Liner Code does it by itself (Restart to update), or download the new
DMG; on Windows, run the new setup. **Bring your bots**: Liner Code finds the ones in OpenBot, Hermes,
OpenClaw and Claude Code, and each comes with its chat, skills and memory. **A session can follow its
pull request** and fix what fails. **The menu bar icon opens a panel** where you answer what needs you.
And the Library shows pages that came out empty before.

### Added

- A session can follow its own pull request. Turn on Follow in its ··· menu or its Pull request tab, and
  its agent gets a turn when a check fails, when someone who works on the repository comments, or when it
  stops merging cleanly. It pushes the fix and is told never to merge. You hear when the checks pass, and when it
  has tried five times in a row, or only answered comments for ten turns, and needs you.
- Import bots finds the bots in your other apps by itself: OpenBot, Hermes, OpenClaw and Claude Code's agents,
  all in one list. A bot can now bring its last chat and its connections too, and each part has a tick, so you
  choose what comes along. Press a part to read it, a connection's whole address or command too. Only that bot gets
  the connection, and you type its keys in again. A connection that runs a file from a folder
  of its own stays behind, and the review says so.
- The first time you open Bots with no bot here and some in your other apps, Liner Code offers to bring them in the
  whole window: your apps light up, you pick what comes along, and each bot flies across with its chat, skills and
  memories behind it. It comes up by itself once. Settings › Bots › Set up has it again, and so does Import bots,
  which now opens right on the bots it found.
- Import bots also takes what ChatGPT or Claude remembers about you: paste its answer, tick the lines you
  want and pick the bot that should know them.

### Changed

- In the lists at the left, how a session stands (at work, asks you, a pull request, a problem) is a sign on
  its second line, right before the words. The place before its name is for the dot, blue for a new answer,
  or the icon you gave it.
- A bot's panel beside its chat is much shorter. Computer, with Always on, stands right under About, its
  models are one row that opens, and a long About shows five lines first. It no longer lists your other
  bots, which are in the list beside it. Sessions shows once there is one, and when routines pause
  themselves is set in the bot's settings.
- A bot that asks you something, or whose work came back, keeps its usual face: it blinks and its eyes
  follow the pointer. The uneven eyes and the smile it had for those never moved and looked stuck. Its
  row still says what it asks.
- Bots no longer wear a blue dot, in their list or on the Bots icon. One that wrote to you has its name
  in bold until you look, and its row in Inbox.
- The icons at the left edge no longer wear dots: not Home, the Library or Inbox, nor your circle with the
  left bar hidden. Point at Inbox or the Library to see how many need you or are new.
- The menu bar icon opens a small panel in place of a plain menu. Each session or bot that needs you is a
  name and a line on what it wants. Press one and it opens to its answers: Allow once and Deny for a command,
  shown whole, or the choices of a question. Under them is what works now, with Stop as you point at it. A
  right-click still opens the menu, which no longer says "needs you" twice.
- What a bot reads or does in your apps is one row that looks the same for every app: its logo, what
  happened, and what it was about. Reads one after the other stand on one row, also across apps, and it
  opens to what the bot looked for and what it opened each time, in place of "Read message in Gmail" over
  and over. What it sent or changed after asking you still opens as a card. Google Calendar has its own logo there.
- The Library shows pages and designs as still pictures. Nothing moves or runs there any more, so a three.js
  scene costs nothing while the Library is open. Open runs the page.

### Fixed

- A pull request's or an issue's description and its latest comment read as they do on GitHub: headings, lists,
  links and tables in place of their marks. Hidden comments and the data bots leave for themselves no longer show,
  and a part GitHub folds opens when you press it. A picture is a link to it.
- A page that loads three.js, or any script beside it, showed only its background in the Library, and a
  design that draws itself by script came out half empty. Both show as they look now, in the list, in the
  rows and opened.

## 0.4.0 (beta), 2026-12-29

Update from 0.3.9: on a Mac Liner Code does it by itself (Restart to update), or download the new
DMG; on Windows, run the new setup. The biggest release so far. **Bots**: helpers with a name, a job
and a memory, that work in your projects and wake up by themselves. **They stay on with your Mac
off**, and open on your phone. **A new window**: a rail with Home, Bots, Design and Security, one list
beside each chat, and new icons. **The Library** of what your agents made. **Vault** for keys and
logins. **Indonesian.** And your access level holds in many more places, on every agent tool.

### Added

**Bots**

- Make a bot with a name, a face, a model and one job, and talk to it in a chat of its own that never
  ends. Ask it for work and it starts a session in your project, in a copy of its own; nothing reaches
  your folder until you press Land. Your first one, your main bot, wakes up with one press.
- Bots think with your own Claude Code, Codex, OpenCode or Antigravity CLI, or with an API endpoint of
  yours. A backup model on another plan takes over at 90% of the first.
- Ask your main bot for another bot and it makes one, or start from one of 19 roles, such as Bug fixer,
  Reviewer or Docs writer.
- Bots wake up by themselves: for a routine on a schedule, a failed build, a new pull request, or
  something you run. A routine runs only once you add it, has a weekly cap, stops after three failures
  of the same kind, and leaves the last tenth of your plan to you.
- Your bots can work together. Ask for something that takes several and you see a plan, who does what
  and who waits for whom; nothing starts until you press Start. They can also write to each other, with
  a stop after a number of messages you choose.
- Always on: add a server of your own over SSH, or a computer at Instabox on a paid plan, and your bots
  go to live there with their chats, memory, routines and the keys they use, so they carry on with your
  Mac off. You are told what goes along before the first one does, and can say no. Their chats stay
  where they were in the app, and one switch brings a bot back. This needs a Mac for now: Liner Code on
  Windows can't reach a computer for bots yet, and says so before anything is made.
- Your bots on your phone: in Where bots live press Add beside Your phone and point its camera at the
  picture. Your always-on bots open in the phone's browser, with nothing to install, to write to and to
  answer.
- A bot can answer your customers on Telegram, from your own account or as your shop's bot. It writes
  each reply from the files and answers you gave it, and nothing goes out until you press Send. Later you
  can let it answer easy ones by itself; refunds, complaints and anything it isn't sure of still come to
  you. It reads private chats only.
- A bot can use your apps, such as Gmail, Google Calendar, Drive, Slack and Notion, through your own
  Composio account. It reads by itself; sending, sharing and deleting always asks, on a card that shows
  all it would send.
- Skills, files and a memory you can read, edit and undo, a page of settings for each bot, faces that
  blink and follow your mouse (drawn by [bloub](https://github.com/meowsora/bloub)), folders and an order
  for your list, Pause all bots (⌥⌘P), and While you were away.
- Import bots from Hermes, Grok Bot, Claude Code's agents, a file or another computer of yours, and share
  a copy of one as a file, without its memory, chats or keys.

**Sessions and agents**

- Bring in your sessions from Claude Code, Codex, OpenCode, T3 Code and Hermes. They wait in one row,
  Imported, until you send a message to carry one on.
- Teams of up to 100 agents. Workers at once has Auto, which goes by the job and your free memory. In
  Swarm and Teamwork the agents' work comes together in your folder by itself, uncommitted, and never
  over an edit of yours.
- Fusion has a slider for how much the sidekick does, from only when you ask to all the code, and the
  sidekick has an effort of its own.
- Fast: where Codex or Claude Code can run a model faster, its card has a switch, off in every new
  session, that says what it costs.
- You choose when a long conversation is summed up by itself, for each model, and the context pop-up says
  what fills the context on every tool.
- The speed under the message box opens as a dial, with the lead and its sidekick apart.
- Split a session's page in two, right (⌘D) or down. Give a session an icon and a colour. Copy a link to
  it.
- Regenerate title names a session anew from what was said in it, and Regenerate titles does the older
  ones. A name you typed stays.
- @ in the message box finds folders and your bots, not only files.
- With no internet a session says so, keeps what you write, and goes on by itself when it is back. A
  tool that is signed out says so on one card with Sign in, and goes on from where it stopped.

**Models, keys and computers**

- Vault, in Settings, holds the keys and secrets your commands need. Agents get them by name, in the
  projects, bots and sessions you pick, and Liner Code hides them in chats and logs. It keeps logins for
  your own test pages too, and types one in only when you press Fill.
- A key pasted into a message, a commit or a comment is caught before it is sent.
- API endpoints run through OpenCode, list their models with a Scan, and have the effort levels each
  model takes. Fireworks is new among them.
- A computer of yours lets you pick the model for its sessions. You can also make a Linux computer in the
  cloud on your own Instabox account.

**The app**

- The Library shows what your agents made, apps, pages, designs, documents and pictures, with a preview
  of each. Add-ons live there too. It opens with ⌘⇧O.
- Liner Design draws matching sets of icons with your own models.
- Liner Code speaks Indonesian: pick Bahasa Indonesia in Settings › General. Bots answer in the language
  you write in.
- What's new is a page of its own, and updates have one button beside your circle, for Liner Code and
  your agent tools together.
- A new first-time setup in three steps, a new mark, and app icons in White, Sky, Cobalt or Dark.

### Changed

- The sidebar is a rail: Home, Bots, Design and Security, each with a list of its own, a title and one
  View menu for how it is sorted, grouped and shown. Hide it and its icons stay, with the page under them.
- What a session has is in one list at the right of its chat, On this session: files, changes, its pull
  request, terminal, browser, the Reviewer and its agents. It takes the place of the session details card.
- The folder menu lists only where you work, one row for each folder, however many tools worked in it. A
  folder joins your lists once you send a message in it.
- The Wall is gone: the sessions list and Inbox say what works and what needs you. Inbox is one list of
  all that waits for you, where you can allow a command, pick an answer or land a bot's work.
- Settings is thirteen places in roomy rows, with a search that shows the settings themselves, an arrow
  that puts a changed one back, and Restore defaults with Undo.
- Search (⌘K) also finds what was said in your bots' chats and files in all your projects.
- An agent's question is a card over the message box, with the whole command and letters to answer it.
  What a turn changed stands in a card under its answer.
- The model picker is one roomy card, with each maker's logo in its own colour and a dot at every effort
  level. Permissions are on the line under the message box, which starts as one line and grows.
- Usage fits on one page.
- Every icon is new, drawn for Liner by one hand, and one look runs through every page, with colours of
  the canvas to choose from in light and dark.
- Lists, panels, menus and dialogs open and close smoothly, and everything you press answers at once.
- You are asked less often: Auto lets everyday commands and your project's tests go, and OpenCode asks
  once where it asked twice.
- Until you trust a project, Claude Code, Codex and OpenCode work there without the project's own hooks,
  servers, plugins, skills and agents, unless the session has Full access.
- On a Mac, a command you allow on Codex can reach the network at Edits, Manual, Auto and Reviewer, so an
  install works after one yes. Your keys stay closed.

### Fixed

- At Read only, Claude Code could still change files, commit or push with a shell command. Every step
  there that isn't known to only read is refused now, and on a Mac the system itself refuses the write.
- With Auto, a key or a `.env` file outside the project could be read without asking on Claude Code, and
  a command could leave the project through a link. Both ask now.
- With Full access, a force push, sudo and other steps that can't be undone ask on Codex too, however the
  command is written.
- Nothing an agent asks for or writes after Stop goes through, and lowering a session's level reaches the
  agents still working in the background.
- Codex started new sessions on its oldest model. It starts on its best one, or the one your settings name.
- Quitting while a session worked was taken for your Stop. The work goes on when Liner Code opens again,
  and a message that waited its turn goes by itself.
- Stop works while a turn is being prepared or a tool has frozen, and a steer you stopped no longer starts
  the agent again.
- OpenCode Go as an API endpoint answers, and a message sent just as a turn ends is always answered.
- After a VPN or the Wi-Fi changed, the next message no longer waits for minutes.
- Fast switched off in an open Claude Code session stays off, and is no longer billed.
- An agent can read and use the page in the Browser from its first try.
- Undo never removes a file whose name differs only in upper or lower case, and changes nothing behind a
  link to another folder.
- A double-click on Merge no longer merges a pull request.
- Long replies and long sessions stay smooth, a very long history opens at once, and pages that move keep
  the Mac cooler.
- A message that failed to send, or an answer cut off as Liner Code stopped, is no longer lost.
- The first start of this version keeps a copy of your sessions list and settings as 0.3.9 left them.

## 0.3.9 (beta), 2026-12-15

Update from 0.3.8: on a Mac Liner Code does it by itself (Restart to update), or download the new
DMG; on Windows, run the new setup. **Your own server as an environment over SSH**, in one press with
no code and no open port. **Liner Design, redrawn**, and it makes pictures. **One rounded card** for
the message box, menus, pop-ups and the chat's cards. **The Wall as a board.** **A project's own
Claude settings wait for your trust** below Full access.

### Added

- Add your own server as an environment over SSH, in Settings › Environments: pick it from your SSH
  config (or type user@host) and watch Liner Code reach it, look for Node 24, copy itself across,
  start, pair and hand over the keys it may use. There is no code to type, no port opened on the
  server and no public address needed on your Mac. It reaches your Mac through a socket only your
  account there can open, and a step that fails says what to do in plain words. Forgetting it, or
  stopping its setup, removes what Liner Code started there.
- Home's place chip lists your environments under Run on: pick one and your words start a session
  there, on that computer's own model.
- `liner service install` brings Liner headless back after the server restarts, as a user service or
  a launch agent, never with sudo.
- Liner Design makes pictures: pick a picture box, say what it shows, choose Photo, Illustration,
  Icon, Texture or Cut-out, and press one of four takes to put it in the frame. A Pictures tab keeps
  every picture made. They come from an endpoint of yours (Settings › AI pictures) or from ChatGPT
  through the Codex CLI you are signed in to.
- The Library: every design is a card with its own cover, under a message box that starts a new one.
- A Build tab in Liner Design lists every frame against its file and builds the frames you tick.
- A suggested next message shows in the empty message box after a turn, from Claude Code and from
  ACP agents that offer one; Tab or → takes it, and typing replaces it.
- ⌃⇧, and ⌃⇧. step the thinking level down and up from the message box.
- The Agents panel opens each agent's model row to a timeline of its messages.

### Changed

- Liner Design is redrawn on Liner Code's own sheet: the tools in a short rail at the canvas's side
  and one right panel whose tabs are Design, Chat and Pictures.
- The message box is one rounded card everywhere: what is queued, a prompt check and an agent's
  question sit inside it, and the whole card turns amber while it waits for you. Menus, pop-ups,
  dialogs and the chat's cards share its shape, with a titled head over ruled rows.
- Home: the project, the place and the branch stand under the message box, and pressing Enter
  carries the box down into the new session.
- The Wall is a board of three columns, Needs you, Working and Finished, with a project filter in
  place of the tabs.
- Settings › Computers is now Environments, and pairing a bot's computer with a code is in the Add
  environment dialog.
- The sidebar's ··· menu is five rows, and settled sessions are in Settled, from the Sessions menu.
- A session's title menu holds only Rename, Pin, Move to project and Open beside; the session card
  says each thing once.
- The session details card steps aside while the right panel is open.
- A model its tool names by a bare id reads in its maker's spelling: glm-5.4 is GLM 5.4.

### Fixed

- Codex answers again instead of ending every turn with "failed to load workspace requirements", with
  your keys still closed to it below Full access, and it thinks at the level you picked.
- Below Full access, a project's own Claude Code hooks, `.mcp.json` servers, plugins, sign-in helper,
  environment variables and allow rules wait until you trust the folder, once, from the ask; you're
  asked again when a pull changes what its settings run.
- Steering Claude while a build or test runs lets the command finish.
- Programs a Codex or Claude Code session sent to the background end when the session closes.
- Edit from here also takes back the memory notes Claude wrote in the turns it removes.
- A plain rate limit on Codex no longer marks your plan as used up for an hour.
- ACP agents: a question with several choices sends each one, an error says its reason, and an agent
  that crashes loading its last session starts fresh. Text handed to Antigravity can't run its slash
  commands.
- OpenCode: a message sent during a stopped turn goes with your next one, and one very large event no
  longer stalls the engine.
- Typing `$PATH` or `$5` no longer opens the skill list; PageUp and PageDown scroll the chat; text
  copied from Word, Excel or Keynote pastes as text, and ⇧⌘V pastes as plain text.
- A long session opens faster, big files open in Files at once, and a streaming reply redraws only
  itself.
- On a computer that runs Liner Code headless, Codex below Full access can't read the endpoints' keys
  or the pairing with your Mac, and `liner update` updates a copy installed in a folder of its own.
- Liner Design's message box can't send while an old copy of the design is shown, and closing Add an
  environment mid-setup stops the setup on the server.

## 0.3.8 (beta), 2026-12-12

Update from 0.3.7: on a Mac Liner Code does it by itself (Restart to update), or download the new
DMG; on Windows, run the new setup. **One Inbox** for pull requests and issues you can answer from.
**A rounder, lit look**, with one mark for every state. **Archive** you can search and bring back
from. **Every failed session says why.** **`liner job`** runs long scripts on a bot's computer that
carry on after it sleeps. **Changes opens a heavy turn at once.**

### Added

- Pull requests and Issues are one Inbox, at the sidebar's foot with a blue dot when something needs
  you. What needs you comes first, and a picked one opens beside the list the way the panel's Overview
  does, with its checks, its Liner Security check, its latest comments and a box to answer it: Comment,
  or Approve and Request changes on a pull request, posted as you only when you press it. A failing
  check has Fix in a session.
- The panel's Pull request tab opens with an Overview: each fact under its name, the summary, the
  checks, and the Reviewer's findings, each opening to the lines of code it is about.
- Settings › Archive finds a session by its title, its project or words said in it, narrows to how it
  ended, and shows the one you pick beside the list: how it ended and why, its turns, tokens and changes,
  and the agent's last words. Tick several to bring them back or delete them at once.
- A session that failed keeps why: a key refused, a rate limit, the network, a timeout, the model, or the
  agent tool ending with its exit code and the last lines it wrote. Its row says it ("Stopped: the
  sign-in was refused"), and a turn that came back empty says so.
- The plan ring sits at the sidebar's foot: the busiest limit of any of your tools, amber from 80%, and
  pressed, today's and this month's spend and each tool's limits on solid bars.
- On a bot's computer, `liner job` runs long scripts step by step and carries on from where it was after
  the computer is paused or stopped (a steps file, or `--each list -- command {}`, with retries, wait,
  stop, resume and logs). `liner status ID` shows one session; a rate-limited session tries again by
  itself, six times at most; `liner run` tells a turn that has worked three hours to wrap up; and every
  ask, OpenCode's web search question included, can be answered with `liner answer`.
- Stop shows how long the turn has run.

### Changed

- A calmer, rounder look: buttons are pills and small facts are chips, the chat reads a size larger
  (15 on 24), and menus name their groups with the pick checked at the right.
- One mark for every state: a finished session shows the 3x3 box at rest in place of a green tick.
- The sidebar is drawn closer, the current row is a soft filled shape, and settled sessions fold under
  their project behind a quiet "4 settled" line.
- The Sidekick row in the model picker opens the whole chooser in a pop-up of its own.
- Session details stays open while you work elsewhere and lies over the panel when the chat is narrow.
- Liner Security's Problems page gives the answer first, then a card for each severity.
- The line under the message box is quieter; what the session changed lives in Changes.
- A web search ask reads as the search it is ("Search the web for tide tables?"), with its query or
  address, not as a file.

### Fixed

- Changes opens a heavy turn at once and scrolls without lag: a file draws its lines only near where you
  look, and a long one shows its first 400 lines with a button for the rest. It keeps your place when you
  come back from another tab.
- On a bot's computer let answer asks, a Read only session's web search or fetch still waits for someone.
- What Claude Code wrote on stderr when it crashed is saved without your keys or your home folder.
- A session on a bot's computer is no longer stopped as stalled the moment the computer wakes.
- On a bot's computer, a job step that leaves something running in the background no longer holds the job,
  and a damaged job file no longer stops Liner headless from starting.

## 0.3.7 (beta), 2026-12-09

Update from 0.3.6: on a Mac Liner Code does it by itself (Restart to update), or download the new
DMG; on Windows, run the new setup. **Settings › Maintenance** keeps your tools up to date and
cleans up old worktrees by rules you choose. **Projects** get a page each. **Who checks a pull
request can be any model.** **How fast the model writes** shows under the message box.
**OpenCode's saved approvals no longer get past Read only or Manual.**

### Added

- Settings › Maintenance keeps your tools up to date and clears what sessions leave behind. Your tools
  says which have an update and offers Update all. Background checks (pull requests, tool checks and
  Security's watch) pause while the Mac is locked, or also on battery with Battery saver, or never with
  Always. "Carry on after a restart" and "Keep the Mac awake while agents work" moved here from General.
- Clean up deletes worktrees by rules you turn on: its pull request merged, its session deleted, nobody
  used it for some days, its session settled some days ago, or it has no commits of its own. It runs every
  hour, right after a session is deleted and when you press Clean up now, and says what it freed. A
  worktree a session is working in, one with commits not pushed, and one that is a project's folder are
  always kept, and so is one with uncommitted changes unless you choose otherwise; each is looked at again
  just before it goes. Its branch and its session stay. It can also delete undo points of deleted
  sessions, pictures sent in sessions after some days, and old engine logs. A project can follow these
  rules, never be cleaned, or have rules of its own.
- What's running in Maintenance lists the tools Liner started, with their CPU and memory and a Stop for
  each, and the week's failures.
- Settings › Projects is a short list, and a project opens as a page of its own: who starts its sessions,
  how its worktrees are cleaned up, its scripts, the rules and memory every agent there reads, what each
  new worktree runs, and Remove at the foot.
- Who checks a pull request or an issue can be any model of any tool you have ready, picked in the same
  card as the session's model, with its effort.
- The line under the message box says how fast the model writes, in tokens a second. Pressed, it says
  whether that was faster or slower than the model's usual on your Mac, how soon the first word came, the
  session's average, and your models side by side over the last 7 days.
- A session can move to another project from its ··· menu or its title menu, with its side chats.
- A project whose folder moved or is gone says "Folder not found", with Find it… to point it at the folder
  again; its sessions and worktrees come along.
- Every model picker ends its tools with Add a tool.
- Snooze has "Until I bring it back".
- When the Mac runs short of memory or disk, Liner says so once a day, and agents can ask how loaded the
  Mac is before a heavy build.

### Changed

- The plan's usage ring is a bare ring, amber from 80%. Pressed, it opens a small pop-up with each of the
  plan's windows (when it resets, a bar and its share) and Usage and cost for the whole page.

### Fixed

- Approvals you saved as "always" in OpenCode's own app no longer let OpenCode skip Read only or Manual in
  Liner Code. They are turned off for Liner's sessions and your OpenCode files are left as they are; if
  your OpenCode config turns them back on, a session below Full access stops and says which setting to
  remove. Checked on the real OpenCode 2.4.6.
- An OpenCode subagent whose session won't take the lead's access rules is stopped, instead of running
  under OpenCode's own.
- A message sent while Claude Code compacts its context waits for the compaction and joins the same turn,
  instead of cutting it short with the context still full.
- An ACP agent that cancels a turn by itself, or quits, no longer leaves its tools showing as running.
- When Codex can't start after an update, the session says why in plain words, with the reinstall command.
- OpenCode Go on another computer running Liner headless keeps working after Liner headless starts again
  there, instead of every session ending with "Unauthorized".
- The Permissions menu no longer runs down over the message box.

## 0.3.6 (beta), 2026-12-06

Update from 0.3.5: on a Mac Liner Code does it by itself (Restart to update), or download the new
DMG; on Windows, run the new setup. **Other computers**: a bot's own computer can run Liner Code
headless and its sessions show on yours. **Add-ons reads like a magazine.** **A new mark**, the
slanted ribbon. **A calmer app**: one design system, Phosphor icons, softer text and plain two-line
rows. **Keys stay asked about**: OpenCode and Claude Code at Auto ask before reading Liner's own keys.

### Added

- **Other computers.** A computer that runs Liner Code headless, such as a bot's own computer, can
  report to this Mac: pair it once in Settings › Computers with a code, and its sessions show here as a
  project of their own, named after that computer. What you send, stop or answer there goes to that
  computer, and nothing of it runs on this Mac. Your Liner Code hands the bot its headless package in
  the one line you paste to it, and `liner update` keeps that computer on the same version as yours.
- Sessions an app starts through Liner MCP run where you choose: this Mac, a paired computer, or ask
  each time. Settings › Computers shows where sessions run as a map or a list.
- Add-ons reads like a magazine. Your newest add-on is the cover story, and everything you've added
  sits on a shelf of cards, each with a cover in its own colour and a switch to turn it on or off.
  Ideas an agent can make start Workshop with one press, and an add-on opens as a page of its own:
  what it does, what it can touch, its versions and who made it. Nothing new is downloaded.
- A line under a session's message box says what the session changed and its pull request, each a
  press away. The context shows there only once it is three quarters full, in amber, with Compact in
  its pop-up. A switch in Settings › Appearance takes the line off.
- Home offers to import sessions from Claude Code, Codex, OpenCode and Hermes in one quiet banner,
  instead of Carry on's three cards. It opens a pop-up where you tick the ones to bring in.
- A plan waiting on you can be approved from its sidebar row and its Wall tile.
- Settings › Appearance has a Text contrast slider, from 60% to 150%, with Reset.
- Experiential Labs is a service you can pick when you add an API endpoint. It runs through Claude
  Code, and its unrestricted models fill in as you pick it.

### Changed

- Liner Code has a new mark, a slanted ribbon, on its app icon, and it breathes while the engine starts.
- Every screen is built from one system: one type scale, corners, tags, chips, empty states, page
  headers and dialogs, picks in ink and the main action in red, and a mark for every state.
- Every icon is a Phosphor icon at one regular weight; Liner's own marks and logos are kept.
- Text is softer on the eyes in both looks, and the open session in the sidebar is a flat tint, not a
  raised card.
- Every session row has two lines, the second naming where it runs (this Mac, the computer that
  started it, or its branch), with the model's mark at the row's end. A session that needs you, works
  or ran into a problem is a plain row too, with no card or border.
- The sidebar's top row holds Search beside Hide, with Back and Forward at its end, and New chat is a
  row of its own. Code's list no longer shows a Designs folder or a Settled row.
- Liner Security's sidebar looks like Code's and Design's, one list per session by default.
- Settings reads more plainly: each agent tool is one line that opens a page of its own, Fusion shows
  the lead, sidekick and Reviewer side by side, and what most people never change sits in folds. The
  Liner MCP switch is now "Let other apps in".
- Home shows nothing behind it until you choose the sea or your dots; a look that chose keeps its choice.
- The session card's lists open inside the card, and the details card moves the chat aside instead of
  covering it. The always-on commit card is gone.
- The right panel keeps one width whatever it shows and glides open; panel tabs always keep their names.
- The model picker keeps one height whatever the tool.
- A model you reach through OpenCode Go is briefed as a sidekick the way it is through any other tool.

### Fixed

- At Auto, OpenCode (both ways Liner runs it) and Claude Code now ask before a command reads Liner
  Code's own keys, a headless home or a process's environment. 0.3.5 let `cat ~/.liner-code/keys.json` run
  unasked. Checked on the real OpenCode 2.4.3 and Claude Code.
- When OpenCode asks to run a command that names a .env file or a key, its card says why.
- A page an agent shows in the chat can't reach the network however its HTML starts, and a link in it
  opens your browser only when you press it.
- In a session from another computer, the Terminal, panel and details keys do nothing; they would have
  opened a terminal on this Mac. A session from a computer that's asleep rests with no moving mark.
- A paired computer hears at once when you change an endpoint's key or remove the endpoint, a project's
  ssh address goes to it without a password written in it, and a long clone there no longer holds up
  its other sessions.
- Escape with the details card open puts the card away and no longer stops the turn as well.
- Under Archived in Liner Security's sidebar, a fix or a question offers Bring it back.
- Add-ons in the sidebar takes you back to the shelf from an add-on's own page.
- A rename right after leaving one with Escape keeps the new name (computers and Liner MCP apps).
- A frame the agent draws without a height fits its page, so Liner Design no longer cuts a tall board
  off at 800 px.
- Tool versions no longer show stray terminal colour codes.
- A tool with many models keeps the picked model's Effort line whole.

## 0.3.5 (beta), 2026-12-02

Update from 0.3.4: on a Mac Liner Code does it by itself (Restart to update), or download the new
DMG; on Windows, run the new setup. **Liner Security in plain words**: the Overview answers first,
problems say how to fix them, and Fix asks before it starts. **Liner Design on the sheet**, its
pages and layers beside the canvas. **Codex keeps out of your keys** on a Mac. **Sidebar rows name
the model.** **Home's plain paper**, without the corner dots.

### Changed

- Liner Security speaks plainly: findings are Problems, a second look is a Double-check, the threat
  model is What to protect, Dismiss is Not a problem, free checks are Quick checks, and no screen in
  Security says CLI, worktree or SARIF.
- The Overview answers first: one sentence and one next step ("1 serious problem needs a fix", Fix
  it), four counts that agree with the To do list under them (Needs a fix, Not sure, Fixing), and a
  small 30-day line. A project never scanned opens on a first visit that says what Security does and
  offers quick checks or a full scan.
- Every problem can say how to fix it, with the change when the scan gives one. Fix it asks first,
  inside the problem: who will fix it, in a separate copy, and that nothing in your project changes
  until you merge.
- Problems are grouped by how bad they are, with tabs Open, Fixing, Fixed and Not a problem and one
  Filter button.
- Start a scan asks two questions, what to look at and who scans it; the rest is under More options,
  and one sentence says what will happen, how long it takes and on whose plan.
- A finished scan shows its result first; how it worked folds into one line. A fix shows its problem
  pinned on top, Found, Fixing, Review and Fixed, and one card when it is ready.
- Security's sidebar names scans and fixes by what they are (Full scan, Branch scan, Quick checks,
  Fix: admin role check), never the project twice and never cut off with "…".
- Liner Design's sidebar lists only your designs, as Code lists sessions: Home, The Wall and Add-ons
  on top, designs on their folder's line, a design being drawn or asking as a card you can answer in
  place, and the rest with a small picture of their first frame.
- A design's pages, layers and lean are a column on the sheet beside its canvas. Build is one button
  in the top row, the inspector comes in when something is picked, and the canvas has the room
  otherwise.
- The checks run on this Mac are optional: one chip in the top row says how they stand, their
  numbered marks show only when you ask, and Turn checks off hides them at any time, fixed or not.
- ⌘W, or Close in the design's title menu, closes a design's tab.
- A session in Code's sidebar that has files left to review or a pull request says the model it runs
  on, where (Local, its worktree's branch, or the app that started it, such as Grok Bot) and its
  pull request's number, instead of "5 files to review".
- On Windows the interface is set in Segoe UI Variable and code in Cascadia Mono, so text is as
  sharp as the system's own; every system smooths text from the page's root.
- Home with nothing chosen behind it is the plain paper: the dots in its top right corner are gone.

### Fixed

- On a Mac, Codex can no longer read your keys and sign-ins (~/.ssh, ~/.aws, gh's and the agent
  tools' sign-ins, browser cookies, a .env outside the project and the like) without asking: below
  Full access it works under a profile of Liner Code's that closes them, and a read it wants anyway
  comes to you as a card. Before, its own sandbox let it read them unseen at Read only, Ask first
  and Auto. On Windows and Linux Codex's sandbox is as before.
- At Auto, a read of a key or a sign-in asks by its name on every tool, also on a Mac where that
  file isn't there yet, and a search inside the project whose words only look like a key's place no
  longer asks.
- An ask's card names the place a command would really read after a cd, and a pattern that matches
  nothing yet is named as written.
- Fix them on a pull request's or an issue's scan asks before it starts, as every other Fix in Liner
  Security does.
- Fix from a scan's result opens its problem even when another project is picked.
- The first full scan from the Overview stops after 30 minutes, as Start a scan does.
- ⌘W closes the design only while it is on screen, and with two windows it follows the window in
  front.
- The Effort slider no longer slides back to the old level and forward again after you pick one: the
  knob stays where you let go while the pick is saved, and a press slides it there instead of
  jumping.
- The open session's mark in the sidebar keeps moving while it works; it was held still and read as
  paused.
- The Overview no longer says Being fixed 0 while a fix is working or ready, and a day's count of
  new problems matches the scan's.
- A project that was never scanned has a Scan button on Projects.
- The Demo's whole-project scan no longer talks about "this branch", and its sample fix opens with
  its work instead of empty.
- A scan's message box no longer lets the chat show through when scrolled, and a question that waits
  on you says so instead of showing a time stuck on its first number.

## 0.3.4 (beta), 2026-11-30

Update from 0.3.3: on a Mac Liner Code does it by itself (Restart to update), or download the new
DMG; on Windows, run the new setup. **A smaller model picker**, one card the size of the app's
menus. **A sidebar of live sessions** on their folders, wider and draggable. **Access levels that
hold** against globs, braces, links and other folders, on every tool, with Auto asking less for
plain reads. **Over a hundred fixes** from a whole-app audit before this release.

### Changed

- Icon buttons across the app draw their icons at 16px.
- At Edits, Auto and Reviewer, an ACP agent's edit goes ahead by itself only when every file it
  changes is in the project: its diff and its input count, not only the places it names, and a later
  update can't take back a file named earlier.
- OpenCode's own slash commands (the ones in the "/" list) run as commands, not as words sent to the
  model.
- Claude Code's context meter reads the last pass of the main model, not every pass added up, and
  reads empty after /clear.
- Where Claude's settings turn auto mode off, the permission picker shows Auto as unavailable with
  the reason, and the session says which settings did it. Where your organization's settings turn it
  off, Liner Code doesn't stand in for it.
- At Auto, a command that only reads the files it names goes ahead when an ACP agent or OpenCode
  runs it from a folder outside the project, as the same read named from the project does; keys,
  .env files and recursive reads there still ask.
- An ask's card names the place a command really reaches: a path up from the folder it runs in, a
  link it goes up through, and a word the shell fills in, which it says is one. Claude Code's cards
  for a file under your home say ~/….
- The setup page is one page that doesn't scroll: Agents sits beside Projects and Who works, and the
  Start button is always in view. A long list of repositories scrolls inside its own column.
- The setup page adds nothing you didn't pick: the repositories it finds and the sample project are
  offered unticked, where before the newest three were ticked for you.
- The sidebar lists only projects with a session to show, all of them, with no "N more folders" row;
  a project you never started a session in stays on Home and in Settings.
- The folder for sessions with no project is named "No project". It was "Scratch"; your sessions in
  it stay where they are, and a folder kept from 0.3.3 shows the new name as soon as the app opens.
- A command that only reads is now read the way the shell reads it, so a key, a sign-in or a .env
  file it reaches asks as the plain path does, at every level, and Read only refuses it: through a
  pattern or a brace (`cat ~/.s?h/id_*`, `cat .e?v`, `cat .en{v..v}`), zsh's `**/`, a POSIX class
  (`.e[[:alpha:]]v`) or a bracket such as `[!]a]`; through a link in the project that leads outside
  it, a pattern that goes up through one (`cat x/u?/../../.ssh/id_rsa`) or one whose name starts
  with -; in a flag's own value (`file -f/path/to/key`), after `--` or behind a quoted `\"`; through
  zsh's `$=HOME`, `$~HOME` or `$^HOME`; after a `cd`, or after `cd -P`, `cd --` or `cd -`, which
  take the shell home or back; and as a place written with ~ or as a URL.
- At Auto, a command that writes or reads through a link in the project that leads out of it (`echo
  … >> keys/authorized_keys`, with keys a link to ~/.ssh) asks first, on every tool.
- At Auto, when Claude Code runs on another service, or its auto mode is off by your own or the
  project's settings, an edit it hands over outside the project or a temporary folder asks, such as
  ~/.zshrc or a LaunchAgent. Edits in the project still go ahead, and Claude Code's own auto mode is
  unchanged.
- With Codex, every ask comes to you at the level you picked, even with Codex's own auto-review
  turned on in your Codex settings. At Auto, Codex asking for write access to the project's .git,
  .codex or .agents folder, to the whole project or to the temporary folder the project is in is a
  high-risk ask, and an edit that moves a file into git's own folder or out of the project always
  asks as high risk, at Edits on its own and Reviewer decides too. Codex's card shows a login
  shell's script as the script.
- With Codex at Edits on its own or Reviewer decides, edits inside the project go ahead without a
  card or a Reviewer call, as with Claude Code. Commands still ask.
- The card for a connection added from GitHub, npm or a folder names Antigravity CLI among the tools
  that can get it.
- A session you left open in Liner Code sends its notification and error toast while you are in
  Liner Security or on Design Home.
- An answered ask, a plan's steps, the pull request card and the other cards and rows that still
  came in from a blur fade in quickly, as every other block does.

### Fixed

- The model picker is one smaller card, its rows and words the same size as every other menu's: the
  tools, the models and the model you picked, with its sources, its star and its effort, under the
  list. A click picks a model and leaves the card open on it; Enter or a second click closes it. The
  card no longer turns to the model you point at, and no price shows anywhere in it. Fusion is a
  switch at the card's foot, and while it is on the foot holds the lead, its effort, the sidekick
  and how the pair works. Switching from a long list scrolled down to a shorter one starts it at its
  top, instead of showing it blank.
- The Effort track glides from level to level: the fill and the knob move as one, and the level's
  name no longer nudges the track.
- Keys are no longer hinted all over the app: the session card, menu rows, the ask's buttons and
  plain tooltips leave them out. The panel toggles still name theirs, and holding ⌘ for a moment
  shows ⌘1 to ⌘9 on the sidebar's rows. Settings, Keyboard lists every key.
- The sidebar is wider (256) and you can drag its edge from 224 to 420; Liner Code keeps the width,
  and a double-click puts it back. Pointing at a session no longer cuts its title short: the buttons
  lie over its end and the title fades under them. Session rows no longer show "+N −N": the files to
  review say what's left, and Changes has the lines.
- The sidebar shows each session once, on its folder's line: a folder's label is its tile and name,
  and open, its sessions follow on a thin line, each with its mark on it. A session that needs you
  or works is a card where it stands: it answers a simple ask (Allow, Deny, or a question's options)
  in place and counts a working plan's steps; any other session is a quiet row with a dot, a ring or
  its pull request's mark. The open session is a raised card where it stands. A folder you never
  touched is open while it holds a live session or the open one, and once you open or fold it, it
  stays as you left it; folded, it shows one mark for what waits inside. Live folders come first,
  then the ones you used last. Search has New at its end and The Wall beside it, one "Folders" menu
  over the list holds Snoozed, Archive, the Filter, grouping by status (one flat list, live first,
  each row naming its project), the sort, the folder icon, the session line and Add a project, and
  Add-ons and Settled are rows at the list's foot. No counts or times on rows or folders, and a
  working session moves one mark on the screen.
- The "files to commit" row over the message box shows only what this session's agent changed. Files
  you keep uncommitted on purpose, or that you or another session changed, no longer put it in every
  session; Changes still counts them.
- Read only holds on ACP agents that leave their plan mode by themselves: Liner Code puts them back
  at once and says so.
- An ACP agent that never answers as it starts is stopped after 90 seconds with a plain reason,
  instead of leaving the turn on Starting.
- A message stopped before Codex or OpenCode received it goes with your next message, so it isn't
  lost.
- On Claude 5.1 and later, short updates the model writes just before a tool call, and its replies
  to a steer, show as text instead of being folded into thinking.
- /compact on an ACP agent just started (after the idle close or a restart) uses the agent's own
  compaction.
- An ACP agent's context said after its answer reaches the meter.
- Antigravity's step checklist fills the Plan card instead of showing raw rows, and Antigravity CLI
  1.5.0 asks to be updated.
- Auto asks less: anything in a temporary folder (`ls $TMPDIR` too), reading a file outside the
  project that holds no key, searching a folder outside your home (`ls /tmp/*.log`, `cat
  /etc/*.conf`, /usr/include), and listing a folder outside the project by its names (`ls ../other`,
  `ls ~/Projects`, `stat`, `file`, `find` one level deep, `tree -L 1`) go ahead by themselves.
  Searching, recursively listing or reading what's in a folder under your home outside the project
  (another project, another tool's home) still asks, since those keep .env files of their own;
  reading one file there goes ahead. A command that reads through a pattern goes ahead when every
  place it matches would, so one inside the project (`ls src/*.ts`, `grep -rn "/api/.*" src`, `ls
  node_modules/*/package.json`) goes as before. Keys, home, ~/.config or / as a whole, git's own
  folder and commands that write elsewhere outside the project still ask, and the keys now include
  the sign-ins of Hermes, Gemini and Antigravity, Copilot, Grok and Cursor, a shell's history, a
  browser's cookies and saved logins, and Liner Code's own keys. An ask that can't be undone is
  answered with a plain press instead of a hold.
- Searches for relative imports (`grep -rn '\.\./' src`) or for the end of a line (`grep -rn "TODO$"
  src`) no longer ask as if they reached outside the project, and a broken link in a folder, such as
  an old virtualenv's python, no longer makes every pattern over that folder ask, or get refused at
  Read only.
- With the session details card showing in a wide window, the chat's scrollbar runs beside the card
  instead of coming out from under it.
- A search told to follow links (`grep -rS`, `grep -R`, `rg -L`, and at Auto `diff -r`) asks when a
  link in the folders it searches leads out of the project, and one over folders with no such link
  still goes by itself.
- A command an agent sends as a list of arguments keeps each argument whole, so reading a browser's
  cookies under Application Support asks first, and a command an agent such as Antigravity runs in a
  folder of its own choosing is judged from that folder.
- With Reviewer decides, a read that reaches a sign-in through a pattern or a cd home is no longer
  run unseen: the Reviewer or you decide it.
- A "don't ask again" rule for a reader (`cat`, `head`, the Read tool) no longer reads a key such as
  ~/.ssh/id_rsa or ~/.aws/credentials: it asks, and that card offers no rule. "Don't ask again this
  turn" and a Teamwork worker's own worktree no longer let a write through a link that leads out of
  the folder.
- Approving a plan Claude Code made on its own at Manual, Edits or Full keeps the session at that
  level: only a plan from Read only goes on at Auto. A Claude Code session at Auto that started
  without Claude Code's auto mode, or whose plan you approved, is closed when idle like any other
  instead of keeping its process until you quit.
- When Claude Code's Auto refuses a call on Anthropic's own API, Liner Code no longer says the
  session goes through another service. A short run of missing safety verdicts, or a safety check
  that gives no result for a while, leaves Claude Code's own Auto on instead of switching to Liner
  Code's stand-in for the rest of the session.
- Codex no longer keeps working on a goal of its own after your turn ends, where nothing showed it
  and Stop couldn't reach it. Liner Code's /goal still works.
- Codex turns use the reasoning-summary setting from your Codex config, or auto, instead of always
  asking for detailed summaries, which some providers refuse. Codex's usage windows update from the
  running session, so no second Codex process starts after each turn to read them, and a usage limit
  says when it reopens.
- A model set in a Codex profile or agent table in config.toml no longer becomes Liner Code's
  default Codex model or raises a wrong "config.toml picks" warning.
- In OpenCode, a command that only reads is judged from the folder it runs in, so a key reached
  through `..` or after a `cd` (or a run of cds that go nowhere) asks at Auto and Edits and is
  refused at Read only. A search for text that starts with a slash (/api/v1, // TODO) is no longer a
  place outside the project, and a read-only command in a project whose folder name has [ ], { }, ?
  or * goes ahead again at every level.
- At Auto, an OpenCode subagent reading a file outside the project that holds no secret goes ahead,
  as the lead's own read does.
- When OpenCode asks you a question, your answer reaches it: the card shows the question's own
  title, offers several picks when OpenCode allows them, and Skip lets OpenCode carry on without an
  answer.
- After OpenCode compacts the conversation, the message box no longer shows the old context size
  beside Compact, and a compaction that fails says so instead of showing "Compacting the
  conversation…" for good.
- After OpenCode has used a subagent, later quick answers no longer show as working for an extra
  second and a half, and starting an OpenCode session about a minute after closing your last one no
  longer fails its first message with "OpenCode server closed."
- A Hermes thread whose Hermes session is gone carries on in a new session with the conversation so
  far, instead of every message being declined. After you stop a turn Hermes began by itself, Liner
  Code refuses that turn's asks to edit or run things instead of approving them unseen.
- At Auto, an ACP agent working in a worktree asks before it writes into your own checkout, even
  when that checkout lives in a temporary folder. An agent's own file read refuses a device, a pipe,
  a folder or a file over 8 MB at once instead of hanging or filling the engine's memory, and line 0
  reads from the first line.
- An add-on's sandbox can no longer read ~/.zshenv, ~/.bash_profile, ~/.zlogin and the other startup
  and credential files where people export their API keys.
- A message you queued while an add-on's card or the pull request's test run was waiting on you goes
  once you answer it (after the tests have run), instead of sitting in the queue. Pressing Stop
  while the test run is asking keeps that message until you send again, as Stop does everywhere
  else.
- Sending a message in a folder with many sessions no longer reads and keeps every other session's
  whole history in memory.
- Stopping, ending or hibernating a Teamwork worker while its turn is starting no longer leaves a
  Codex or ACP process running that nothing closes, and Stop ends a turn that was left to finish
  after a Hibernate.
- When you stop one Teamwork worker from its row, the coordinator hears about it with the team's
  next report, so it no longer asks that worker to finish the work you stopped. A coordinator can no
  longer "skip" a worker already on the team, which cost that worker's worktree its Land and kept
  its process open.
- With "Where worktrees live" set to a ~ path, a Teamwork writer's worktree goes in your home folder
  as a session's does, instead of inside the project with the writer editing your checkout. With
  worktrees inside the repository, a session in its own worktree no longer shows .worktrees/ as
  untracked.
- Deleting a Teamwork session removes its workers' worktrees when nothing in them would be lost
  (their branches stay), tells you which ones it kept, and drops the snapshots their turns left in
  the repository, so git can reclaim the space. A session whose worktree holds a writer's worktree
  with uncommitted work keeps both, instead of deleting that work.
- A Teamwork worker running a long command no longer grows the session's log by megabytes or sends
  the whole team to the window several times a second. A pair's usage card no longer counts Teamwork
  workers' or subagents' tokens as the lead's.
- Undo of a turn that cloned or created a git repository inside the project works: the turn's other
  new files go, and that repository stays as it is.
- A secret a pull request adds stays open on that pull request when you run the free checks or scan
  the project, instead of being marked fixed; once it has reached your working copy and you take it
  out, the free checks close it.
- A background scan of a pull request or an issue can no longer stop to ask a question nobody sees,
  so it keeps to its time limit and the next new pull request gets scanned.
- A panel that reads your changes no longer runs a diff tool, text converter or file monitor named
  in the project's git settings, and always gets a plain patch.
- Saving SECURITY.md from the Projects page no longer overwrites changes made since you opened it
  (in your own editor, a scan's saved answers, a first scan's model): you choose to load the new
  text or keep yours.
- A change you make on the canvas between two turns is kept in Versions before the next turn starts,
  so an agent that redraws the frame can no longer lose it for good, and a turn that leaves the
  design as you left it no longer adds a second copy of your changes to Versions.
- A design's lean can only be a Markdown file in the project, so Add to the lean can never write
  into git's own files or over package.json. design_show and a turn's design note no longer follow a
  link out of the project.
- An AI picture an agent puts into an element shows even when that element had a data: URL
  background, keeps the element's other styles, and lands whole on an element with a single-quoted
  style or an unquoted id; a picture for an element the frame hasn't got is refused before anything
  is made or charged. Asking for several counts them as they arrive (2 of 3) instead of sitting at 0
  until the last one.
- A design's list of what changed since it was built names the right place for an item added to a
  list whose items have no closing tags.
- A take by another tool is checked and taken away in the design it was drawn in, and opening
  another design while takes are drawn says which tools weren't asked. A frame moved or renamed just
  before you switch designs or close the last design tab is saved to its own design, never to the
  one you switched to. Asking for one take per tool no longer leaves an empty take session in the
  sidebar when another design was opened meanwhile, or a take couldn't be made or asked.
- Open in Liner Design from Code keeps the design tab you had open as it was, with its undo steps,
  and pictures still uploading when you switch tabs no longer pull the other design back.
- Layers works from the keyboard: Tab into it, arrows move, open and fold, and Enter picks a frame
  or layer. Picking a layer with the mouse still lets Space pan the canvas and Enter edit the picked
  text.
- Take labels, the dock's row of takes, the model picker and other popovers no longer redraw or
  stutter on every streamed word, and a busy session's sidebar card counts its plan's steps without
  loading the whole session, so sessions working in the background no longer slow the app.
- Holding Enter, or pressing it twice, on a card's Allow, the message box's Run it, or the
  registry's own-command field while the agent is being checked no longer answers the next ask the
  moment it appears or adds the agent twice.
- After the engine restarts, a sidebar row no longer stays amber for an outside app's ask that ended
  with the old engine, and its session's own Allow and Deny show again.
- Open beside from ⌘K puts the session you pick on the right, as the title menu does, and never
  replaces the session you are typing in. ⌘⇧Enter pressed inside ⌘K or another dialog no longer also
  sends the session's queued message.
- Double-clicking a Carry on card on Home brings the Claude Code or Codex session in once, not
  twice.
- Settings › Modes no longer tells you to pick Solo, Plan or Auto in the composer, and the Carry on
  switch names the sidebar's Folders menu instead of a More menu that's gone.
- With Changes on the full canvas, keys pressed in Settings stay in Settings: j and k no longer step
  the diff behind it, Esc no longer drops your line selection, and ⌘F no longer opens Changes' find
  bar.
- Opening Settings › Projects no longer starts several git processes per project just to suggest npm
  scripts: only package.json is read.
- Search finds every open session that matches, one row each, instead of filling up with an archived
  session or one long session that says the word many times.
- A project inside a home folder that is a Git repository ignoring everything shows its files in
  Files and in @ mentions again. In a folder that isn't a Git project, typing @ no longer stalls the
  app on big folders, and files behind a link to another folder no longer fill the list.
- A pull request template that is a link to a file outside the repository is no longer read into a
  drafted description.
- Liner Code no longer writes the scripts it runs (an update's swap, a sign-in in Terminal) or a
  problem report into the shared temporary folder, so an agent working there can't swap in its own
  commands or have one of your files overwritten.
- A web page can no longer make the engine read and parse huge posts sent to a panel check that
  isn't open. While npm run dev runs, a web page can no longer drive the engine through the dev
  server: /rpc takes only JSON calls, and the dev server takes /rpc and /events calls only from its
  own page, on whatever port it was started on.
- Only one engine works on a Liner Code folder at a time: a second one (npm run dev beside the app
  on the same folder) waits a moment, then stops and says so, instead of writing the first one's
  sessions and projects away. On Windows, Liner Code no longer refuses to start, saying another
  engine is using its folder, after the engine was killed and Windows gave its process number to
  another program.
- On Windows, a liner-code link refused for a ".." in it no longer adds a folder as a project
  without asking. Only the installed Liner Code takes liner-code links: a dev run or a test copy no
  longer leaves them pointing at itself after it quits.
- Help › Liner Code on GitHub and Report a Problem's issue page also work when the releases
  repository is written as github:owner/name.
- npm run attach works from a folder whose path has a space in it, and says when the engine refuses
  a call instead of crashing.
- With one of Fusion's lists open in the model picker, a press on a tool in the rail closes that
  list instead of stepping back one level, and keeps focus on the rail.

## 0.3.3 (beta), 2026-11-28

Update from 0.3.2: on a Mac Liner Code does it by itself (Restart to update), or download the new
DMG; on Windows, run the new setup. **A new look, line and dot**: a flush sidebar beside one sheet,
a lean message box and Session details in one card. **Compact** under the message box and
**/compact** on every tool. **Liner MCP**, so apps outside Liner Code can reach your sessions.
**Pull requests and Issues pages** with scans in the background. **Settings as a pop-up.**

### Added

- **Pull requests and Issues pages,** from the sidebar's foot or ⌘K: every open pull request in your
  projects in Needs your review, Yours and Others, and the issues from GitHub and Linear in Assigned
  to you and Everyone else. Pick one to read it beside the list, open a session on it, or merge it
  after a confirm. Once you've opened Pull requests, a dot on its icon says when one waits on your
  review.
- **Scan a pull request or an issue** with Liner Security from its row: a read-only scan on your own
  tool, with a second look by another maker's model. A GitHub issue's check says whether what it
  describes is real in the code, where and how bad. Comment posts the summary on GitHub after a
  second press, and Fix them starts a session in a worktree of its own. **Scan new pull requests**
  (off until you turn it on) scans one as it opens or gets new commits: one at a time, never a
  draft, at most ten a day, while Liner Code is open.
- **Settings › Source control & issues:** each tool that knows your code on this Mac (git, gh, glab,
  az, fj or tea, Cursor's origin) and whether it's signed in, a Linear key for its issues, the
  default merge method, how commit messages are written, and, if you turn it on, pull requests that
  follow the repository's template.
- **Liner MCP:** apps outside Liner Code (Claude Code or Codex in a terminal, Claude, ChatGPT, Grok
  Bot, Muse) can read your sessions, pull requests, issues and findings, and start, message, scan
  and stop, each at the level you give it: Read only, Asks first (you allow each start, message,
  answer, scan or stop on a card) or Trusted (never Full access). An app gets a key shown once, or
  signs in itself after you start it from Add an app and allow it on a card, and can be revoked in
  one press; a terminal agent you revoke is turned away by name until you let it in again. From the
  internet is off until you pick Tailscale Funnel, a Cloudflare quick tunnel or an address of your
  own.
- **Tell an app:** an https webhook of yours hears when a session needs you, with its title and
  nothing else, so an app on your phone can say so. It never goes to this computer or a private
  network.
- **Tunnel checks** under Settings › Liner MCP › From the internet: each step of bringing a tunnel
  up, passed, failed or at work, with the step it's on while it starts and Stop when one takes too
  long. A step that fails says why and the way out (Tailscale's page, a command, Try again). Once
  up, Liner checks that the address really reaches this computer, then every 5 minutes, and says
  when an app last called in, or that it still has a quick tunnel's old address. Copy details puts
  it all in words.
- **Compact** sits under a session's message box, beside how full the context is: one press sums up
  the conversation so far, so the context has room again, and it waits while a turn runs. It works
  on every tool, as do Compact in Session details and Compact now when the cache has run out, which
  were only on Claude Code and Codex before.
- **/compact** is in the "/" list on every tool, in a side chat too. Where the tool has a /compact
  of its own, the list shows the tool's. OpenCode compacts with its own summary now, and every tool
  says when it compacted, or that there was nothing to compact yet.

### Changed

- Liner Code has a new look, "line and dot": the sidebar sits flush on a near-black ground and
  everything else is one sheet inset 8px with a 12px corner, every rule is half a pixel, and menus,
  cards and buttons share one set of corners.
- The dots in Home's top right corner drift: their edge moves like a cloud, a slow swell runs out
  from the corner, and they swell a little round the pointer. The GPU draws it, 20 frames a second,
  none while the window isn't the one in use, and Reduce motion holds it still.
- Settings opens as a pop-up over the window, with its places regrouped: General (Notifications are
  in it now), Appearance and Keyboard; Agent tools, Agents and modes, Fusion and review and
  Permissions; Projects, Source control & issues and Worktrees; Liner MCP and Add-ons; then Archive
  and About and updates. A link to an old place opens the new one.
- The model picker draws each model's and tool's logo in its maker's colour, and the Effort pill
  fills in that colour with a halftone of dots that grow toward the high end. The Effort head is one
  line, the card beside the list follows the row you point at (at the list's top, or its foot for a
  row in its lower half), and a hover plate slides from row to row.
- Your agents moved from the picker's foot to its rail of tools, so the models have the list's whole
  height.
- A project's folder in the sidebar has a + beside its ··· that starts a new session in that
  project.
- The sidebar is narrower and quieter: Search, Hide and the arrows sit beside the lights, your
  places are short rows with your apps and Carry on under More, Sessions has a Filter, groups
  (Pinned too) fold under one small grey line, and every session is a two-line row with its state at
  the right and its live step, facts and time under it. The plan-limits ring left the foot (Usage
  and cost is in ⌘K).
- Liner's own mark inside the app (Workshop, the sample project, a pull request's draft, an agent
  with no logo) is the line comment, as the app icon and the website have it, not the two turns.
- What moves while something works is in colour: the working mark and running checks are a warm
  yellow everywhere, and there are fewer of them at once. The header's team and agents chips no
  longer carry their own working mark (the live line and the session's row already move for it).
- The app is calmer while it works. In a working session, only the live line and the session's row
  move. A step in progress in a list (the plan, agents, tasks) shows a still yellow ring, and a Code
  chat keeps no agents card at its end (the Agents panel lists them). The live line's clock counts
  whole seconds. New answers, cards and the panel fade in quickly without a blur, and Send no longer
  hops when you type. Nothing flows under a pull request or a push. Look again's arrow turns only
  when you press it, and lane bars and the Queued tag are grey, not the accent.
- In the sidebar, a session that is finished and read, or not started, shows no mark: its title has
  the room and the time says when. A session that works, needs you, finished while you were away,
  ran into a problem or has a pull request keeps its mark.
- Teamwork and a Swarm are no longer pinned over the chat or kept as a card at its end: their chip,
  and turning a team on, open the team in the Agents panel on the right. Liner Design's chat and a
  Liner Security scan, which have no Agents panel, keep the team's card.
- The sidebar is a little wider (240) so titles say more, and it reads the same in
  Code, Design and Security: every session or design is a one-line title with its state at the right
  end and the time on the second line, and each list's heading has the same Filter and ··· at its
  right end.
- Promo in the model picker reads as Liner Code's own: DeepSeek's mark instead of OpenCode's, "Liner
  Code's promo, with your voucher", and Free within the voucher's 5-hour and weekly limits.
- Every state mark is a small box of nine square pixels: Working lights three of them in yellow and
  travels round the box, Needs you and every warning light all nine in amber, a failure all nine in
  red, and something new to you is a blue cross.
- In a plan the step in work is a still ring with its middle lit: nothing in the plan moves.
- Buttons are 28px high with the row's corner, key hints are plain grey words, and switches are the
  small red ones.
- The message box is solid by default; glass stays in Appearance for anyone who picked it.
- Search and New session share one field at the top of the sidebar; The Wall says how many of its
  sessions are live, and Settled sits at the foot of the list with its count.
- A session's row says what it is doing in blue while it works and what it wants in amber, and on
  the right the tool that runs it, whether it runs on this Mac or in a worktree, and its pull
  request's number in green or purple.
- The traffic lights sit on the same line as the sidebar's top row and the sheet's top row.
- In the chat your message is a bubble on the right with a hairline edge, inline code is a small
  mono chip, and a file's name that opens in the app is a blue chip with the file icon.
- A finished stretch of work folds to one line with a hairline under it, "Worked for 1m 12s", and
  what was done as small tags at its end ("Read 6 files", "Edited 2").
- The files a turn changed are one card: the count, the lines and Review at its head, then a row a
  file with its letter, its folder in grey and five small bars.
- The Plan card is a bordered card with the halftone in its corner while a step is in work;
  hand-overs and switches to another tool are one centred grey line between two hairlines.
- An ask reads as a card with an amber edge and amber dots in its corner, Run it first, and "Say
  something else" at its end, at the message box and in the chat alike.
- Home asks "What are we making?" over a row of chips for the project, where it works and the
  branch, and Carry on is three cards under the box, with "All" for the whole list.
- Carry on can be switched off in Settings › Appearance ("Show Carry on on Home"), which takes its
  cards off Home and its rows out of the sidebar; it is on unless you turn it off.
- Settings is a smaller pop-up in the middle of the window: each page has its title and one line,
  and its settings are rows split by hairlines, with the app's version at the foot of the places.
- First-time setup is one page on the sheet: a row per agent tool with Ready, Sign in or Install,
  the projects to bring in as ticked rows, who works, and one button to start.
- The Wall's tiles are cards with the state's colour in dots in their corner, and the picked tile
  has a stronger ring.
- The message box is one rounded card with its controls in a row 28 high; Send is a square in the
  accent, and while a turn runs it is Stop, a white square on the same accent.
- With a sidekick on, the message box shows one chip, "Fusion", never two models.
- In the model picker, Fusion is a small card under the model's card, "Enable Fusion" with a switch;
  while it is on, the sidekick shows as one row there, which opens the lead, the sidekick and how
  the pair works.
- The Effort track is round, its accent fill breaking into light dots that end as a checkerboard at
  the round knob.
- Under a session's message box one grey line says where it runs, how many agents are at work, and
  how full the context is.
- The permissions menu shows each level with a small icon, and Search and commands (⌘K) is the app's
  menu shape with no blur.
- A session's top row shows its project's tile and name, a slash and its title, and ends in three
  toggles: session details, the terminal and the panel.
- The right panel names its open surfaces as tabs in its own head row, with + listing every surface
  and its key, the shells and New terminal; it opens 500 wide.
- Session details is a card under the top row's right end: where it runs, your editor, scripts,
  branch, Commit, Changes, Context and Fusion; the chat keeps clear of it, and it stays shown or
  hidden across sessions and restarts.
- Session details is the one place for a session: the card shows with the panel open too, and adds
  the pull request, a Compact button and a bar of dots on its Context row (pressed, it unfolds what
  fills the context), and a Setup menu with the tool preset, connections, spend limit, memory and
  keep awake. The panel no longer has a Session tab.
- Changes shows one column or side by side as a switch on its bar, with Wrap beside it, and its
  lines at 12px with a thin bar at the edge of each added or removed line.
- While a session works with agents (Fusion, its tool's subagents, a Swarm or Teamwork), Session
  details shows them as a small tree with each one's state, folding, and a way into the Agents
  panel; a session that works alone shows none.
- What is ready to commit is a tab on the message box's top edge, with the commit's first line
  beside it when one is already written.
- New design and Start a scan sit in the sidebar's search field, as New session does.
- The Agents surface no longer shows cost or cache rows.
- An ask's card has no state mark in its head.
- Words are set in the Mac's own face (SF Pro, with Inter where there is none) and code in its own
  mono, in three weights only; in the light look the sidebar and the sheet are nearly one tone,
  cards and menus are white, and the inks are softer.
- The session details card is flat: its own fill and a thin edge, with no shadow under it.
- Menus, pop-ups, ⌘K and the session details card are leaner: smaller corners, a lighter shadow,
  regular words and lighter grey icons.
- The panel's + lists the surfaces that hold something for this session and the ones you have open;
  the rest are under More, with your apps. New side chat and New terminal have rows of their own,
  and Show the terminal is the top row's toggle.
- Menus, side menus and right-click menus grow out of the button or point that opened them and close
  with a short fade instead of vanishing; dialogs and Settings fade in and out with their dimmed
  backdrop, and give the keyboard back to what had it.
- Icon buttons show Liner Code's own tip, with the button's key in grey, after half a second and
  then at once as you move along a row; hover cards come sooner and linger a moment before they
  fade, and folds such as "Worked for" open quicker with their steps fading in.
- With Motion set to Full the sidebar and panel open in 300ms and shut in 240ms, and with Reduce
  motion on, pop-ups, menus, tips and dialogs still fade in and out briefly while nothing slides or
  grows.
- The right panel opened with nothing in it shows a start page rather than opening Changes by
  itself: Changes, Files, the Browser, a side chat and a terminal with what each holds now, what
  this session has, and your apps.

### Fixed

- Liner MCP's listener lets go of a request whose body never finishes coming within 30 seconds, so
  nobody who reaches the tunnel can hold its connections open for good.
- A Cloudflare quick tunnel left running by a Liner Code that crashed is ended when Liner Code
  starts again.
- A choice an MCP server asks through Claude Code (a yes or no, or one of a list) is yours alone to
  answer: an app outside Liner Code can't answer it through Liner MCP. The agent's own questions it
  still can.
- A worktree setup hook you trusted runs only as it is in the project's folder: a branch that
  rewrote it, such as a pull request's, doesn't get its own version run. Fix them on a pull
  request's findings sets nothing of the pull request up, since its setup command would run someone
  else's code as you.
- A voucher's code no longer reaches the agent. OpenCode used to hold it in its environment, where a
  command the agent ran could print it; now OpenCode gets a key that works only on this Mac while
  Liner Code runs, and Liner Code adds the voucher as it sends each call on to linercode.dev.
- A Teamwork or Swarm session whose team has finished no longer says "Working · 1 agent" in the
  sidebar and on The Wall for good: the count follows the team's agents as each starts and finishes,
  on every tool.
- In the dark look a card's main button (a plan's Approve and start, a question's Next, Try again)
  is a light pill again, not near-black on the near-black card.
- In Liner Security's Findings, a row's tick box no longer lies on the row: it stands in the margin
  clear of it, and with a finding open, where the margin is too narrow, it takes the severity
  square's place while you point at the row. A row you clicked no longer keeps its box showing after
  the pointer has left.
- A window from File › New Window works while another window has focus: its status, badge and
  buttons answer, it takes the window material and its own traffic lights, and Quit When They Finish
  hides it too.
- In Antigravity sessions the agent has every Liner tool again: Teamwork, Liner Design's frames and
  pictures, server start, add-on offers and Liner Security's findings had been left out because
  their descriptions ran over a kilobyte.
- Liner MCP through Tailscale Funnel no longer sits on Starting when Funnel isn't turned on for your
  tailnet: it says so at once, with Open Tailscale for the page that turns it on. A Tailscale
  command that hangs now ends when its time is up, also when `tailscale` is the Mac app's wrapper
  script.
- The Code, Design and Security menu at the sidebar's foot no longer scrolls sideways with a bar
  over its last row.
- A panel's heading (an agent's "Gemini 4 Neon, sent by Teamwork") no longer runs under Full canvas
  and Close in a narrow panel: its words end in "…" and say the rest when you point at them.
- Files stays light on a project with a folder of thousands of new files (video frames, an export):
  the tree puts a folder's files on the page only once you open it, so the panel opens without a
  stutter and the window no longer runs hot while Files is up. Files and @ mentions also list the
  project's own files before new ones, so such a folder can't crowd the project out of the tree.
- Turning Liner MCP off while Tailscale Funnel is still starting takes Funnel down once it comes up,
  instead of leaving your address public on port 443.
- A Liner Security scan card left open no longer turns off ⌘N, ⌘B, ⌘1 to 9 and the app's other
  shortcuts.
- With Settings open over Liner Design or the Wall, Esc closes Settings, and Delete, the tool
  letters and the number keys no longer reach the layers or sessions under it.
- Selecting a text layer in a project whose DESIGN.md names fonts without sizes no longer breaks the
  inspector.
- In a project where one OpenCode session uses an add-on, another session there with that add-on
  switched off (or a Lean or sealed one) can't call its tools, and the add-on leaves OpenCode when
  the last session using it closes.
- Switching an OpenCode session back to Default puts it on OpenCode's default model rather than the
  one it was on.
- Fix them on a scan that covers several findings moves every one of them along (working, ready,
  fixed once merged), not only the first, and pressing it again after a rescan briefs a new session
  with only what nothing is fixing yet.
- Liner Security's free checks in a folder that isn't a git repository no longer say a .env file is
  tracked in git.
- A long Swarm board post still notifies the members named at its end, and says it was clipped; a
  model swap on a team that has finished says it takes effect when the team runs again instead of
  "Waking".
- A queued message on a worktree session that waited out a usage limit brings the worktree back
  before it runs.
- A second Claude Code account's session offers Compact in Session details, as the first account's
  does.
- A broken liner-code:// link is ignored instead of showing an error from the app, and on Windows no
  longer stops Liner Code starting when it opens from one.
- The Files tree keeps a row you can reach with Tab after a refresh takes away the one you were on,
  and Refresh in Session details stops spinning once its check is done.
- A project picture whose file name has a space in it shows as a background in Liner Design.
- OpenCode's models show their effort levels and prices again. OpenCode 2.4 answers with an empty
  model list in its first moment, and Liner Code asked exactly then, so every model read "OpenCode
  hasn't said which effort levels this model takes". The list is now read once OpenCode says its
  models are loaded, and again while the app runs whenever OpenCode says they changed (a new
  sign-in, a provider or plugin added), so a new model's levels arrive without Look again.
- A row or button you clicked no longer gets a blue ring when you then press Shift, ⌘ or another key
  (a screenshot shortcut did it), and the model picker's Find a sidekick and Find a lead fields take
  the focus without one. Tab and the arrow keys still show where the focus is.
- Home's drifting corner kept drawing after Home was gone.
- Turning Enable Fusion on and off again in the picker left the lead's effort lowered.
- With Settings open over a session, ⌘F and the panel keys reached the session behind it, and a
  project script's key ran while you recorded it in Settings › Keyboard.
- A scan's chip could stay on Scanning after the scan ended while its page was away.
- A merged or closed pull request opened from an issue's Linked line showed nothing.
- Push and Open a pull request from Session details, Restore defaults, the Bitbucket and Linear key
  Removes and Remove your picture each ask before they act.
- First-time setup can't start a second clone while one runs, and keeps no key the engine turned
  down.
- Escape while renaming a Liner MCP app no longer saves the name.
- A Claude Code session left running by a Liner Code that crashed, and the command it was running,
  are ended when Liner Code starts again.
- OpenCode sessions on its server show how full their context is.

## 0.3.2 (beta), 2026-11-25

Update from 0.3.1: on a Mac Liner Code does it by itself (Restart to update), or download the new
DMG; on Windows, run the new setup. **Teamwork and Swarm**, a team of agents on every tool, with
only you landing their work. **Subagents for every tool.** **A new right panel**, its icons in the
session header and a pinned Session card. **Switch tools mid-session** with a handoff note. **A
whale on Home.**

### Added

- **Teamwork and Swarm,** on every tool: a team of agents in one session, each in its own worktree
  when it writes, posting to a shared board and woken when someone names it. Teamwork picks how big
  the job is (one change, software, a review) and ends with an auditor that reads the writer's
  worktree; Swarm lets the agents run among themselves. Two run at once unless you say more, the
  rest wait with no process; a team pauses for you after 40 turns it started by itself, on Stop and after a
  restart. Only you land a worker's branch, from the Agents panel, and when a team rests with work
  still on a branch the session says which.
- **Subagents for every tool:** OpenCode, Cursor, Grok and the ACP agents you add can send subagents
  too; ones that read run side by side, ones that write take turns. Claude Code, Codex, Hermes and
  Antigravity keep their own.
- **OpenCode runs as a local server:** Liner Code starts `opencode serve` on 127.0.0.1 and talks to
  it over HTTP, one process for all its sessions, stopped a minute after the last one closes.
- **Links into the app:** a `liner-code://` link that names a session opens it, and one that names a
  folder asks you before it adds it as a project.
- **More than one window:** File › New Window (Shift-Command-N on a Mac, Ctrl+Shift+N on Windows).
- **A whale on Home:** drawn in fine dots, it swims behind the message box; a small card turns it
  off, and so does Settings › Appearance. In the dark the paper is near black beside a grey sidebar.
- Moving a session to another tool's model hands it a note with everything so far: who answered
  what, the first ask, the plan left open, the files changed and how a failed command or a stopped
  turn ended. The chat shows "Switched" with both models and the effort, and opens on the note it
  was sent; before you send, a line says your next message hands off.
- Typing / lists every command as one full-width list, each with its icon, its name and what it
  does, and now includes /teamwork and /swarm. A tool command named like one of Liner Code's is
  listed once, not twice the second time you type /.

### Changed

- Every Hermes model offers Hermes's effort levels, not only the one a session last ran on: Liner
  Code checks whether an agent's levels are the same whatever the model, and a model id you add to
  such an agent takes them too. A model without levels now says whether its tool lists none for it
  or hasn't said yet.
- OpenCode Go's limits no longer read the Go key OpenCode or Hermes saved until you agree: Read the
  Go key in Usage, or Settings › General.
- The Effort pill is empty at a model's lowest level and full only at its highest: the lower of two
  levels (OpenCode's None) no longer draws as half. Its fill ends round about the knob.
- Claude Code's and Codex's model lists show the models alone, without a line over each saying what
  it is for.
- The model picker opens with its list over the chip you clicked and the card about a model beside
  it, to the right. Before, the list stood a card's width away to the left and only the small card
  was over the chip.
- The session's surfaces are a row of icons at the right end of its header (Session, Terminal,
  Changes, Browser, Files, ···); the rail down the paper's right edge and the panel's tabs are gone.
- The right panel is a flush column of the paper with one hairline at its left, every surface has
  one head with its name, Full canvas and Close, and in the full canvas or a narrow window the
  session header stays in view above it.
- Every menu has one shape: 28px rows, a 14px grey icon, the value or tick at the right end, grey
  labels and foot lines, and rows that open a menu to the side.
- A working mark is three dots travelling round in grey whoever's model it is; in lists of steps a
  finished step is a tick, one not started an empty ring, a failed one a red cross.
- In Liner Security a finding and a scan's Found panel have the right panel's frame: a head with the
  name, how bad and Close; Summary, Code and Activity as sections of one column; a foot with Fix in
  ink last.
- Liner Security's find fields are always there and say "Find a finding", "Find a project", "Find a
  session"; Findings' order and exports share one options menu.
- Liner Security's empty states, menus and step marks are the app's own, and each page's one action
  (Add a project, Start a scan, Dismiss them) is ink.
- Pull request, Design, Side chat and add-on panels sit in the panel's one frame, each with one
  action in ink in its foot.
- Linked pull requests is now Pull request's "#N" picker, which its key opens; an add-on's ··· can
  pin it to Your apps.
- Pointing at a session in the sidebar shows Pin, Settle and ···, whose menu adds Mark unread and
  Stop it, with Snooze until and Group opening to the side.
- The Session card says where a session runs, what fills its context and its setup as rows, with
  Multi-agent, Tool preset, Connections, Spend limit and Workspace memory each a menu to the side.
- The crew chip and the Swarm or Teamwork chip open one agents popup: who works as a tree, the board
  and the worktrees, then Pause, Hibernate all and Turn it off.
- The Plan and the team at work are cards at the end of the chat, over the live line, each folding
  to one line; the strips over the message box are gone.
- The live line is one line: the newest step, its time and ›.
- A team's report to its coordinator reads as one folded row, who to whom and its first sentence,
  that opens in place.
- One agent in the panel has a head with a way back, who sent it and Stop, and its message box as
  the foot.
- Changes keeps its turn, its files as "N files ⌄", its totals and Previous and Next in its head;
  how the diff is drawn is one options menu, each file's row has a bare Viewed tick and your editor,
  and the foot says what you've viewed beside Undo and Commit in ink.
- Asking about lines in Changes' split view is the same box as in the unified view.
- Files has its find field, Only changed files and one Look again in its head, a file's Copy path,
  Copy text and Open in Browser under its ···, and Show changes and Open in editor in its foot.
- The Browser's address field holds Back, Forward and Reload, and pressing the address lists the
  folder's dev servers (Run, Restart, Stop), its pages and the other servers on this Mac; Width,
  Theme and Zoom are rows of its ··· that open to the side, and the page fills the panel edge to
  edge.
- Device's simulator picker and tools are in its head, the Device log is its foot as the Browser's
  Console is, and its ask is the Browser's.
- The terminal's tools are the panel's size, and its find is the app's one find bar, counting
  matches in the whole scrollback.
- Liner Design's inspector is drawn as the panel is: its tabs in a head with Hide, sections ruled as
  the panel's, and one foot whose ink button is Build, or Fix all while Checks has something to fix.
- Checks lists To fix and Passed as sections; the HTML tab names its layer on a file's strip with
  how it is said as a picker; Build marks a frame a screen or not for code from a row.
- Liner Design's top row has the session header's buttons, Build in a project and Another folder
  open to the side, and the running app's picker lists dev servers as the Browser does.
- A design's row menu has Stop it while it draws, Rename with F2 and its deletes in red; deleting a
  page asks once more.
- The pinned Design chat has the panel's head, and the small chat row is one line ending in ›.
- Settings, Usage, Setup and the Add-ons page take the panel's look: each form's one action is in
  ink, a picture switch list and Add one's other ways are menus, an add-on's details read as a panel
  with Remove in its ···, and Setup's list wears the step marks.
- One word for one thing in Settings and Usage: Spend limit, From cache, Workspace memory, the
  message box, and Changes.
- Home's, the Wall's and the message box's menus, lists and Permissions are the app's one menu
  shape, with a grey label and an ink tick.
- The Wall's tiles wear the panel's look: bordered cards with one action in ink, files by their
  coloured letter, and the Plan and the team at work folded to a line under the live line.
- Liner Design's small chat shows the Plan and the team at work as a line each over its live line.
- The session title's menu says where it runs in the Session card's words, opens its lists in place,
  and its Commit opens Changes with the commit form open.
- Home's project picker opens From GitHub and Find on this Mac each as a list of its own, and its
  GitHub notes are the app's one empty state.
- The Commit and push card and the pull request card in the chat are bordered as the Plan card is,
  with their one action in ink, a branch in plain words and the checks as ticks, green when they
  passed.
- Compare's columns are the panel's frame side by side, with Keep this one in ink and Show the
  changes as a lit icon.
- ⌘K's session rows say what the sidebar's row menu says (Pin, Mark unread, Settle, Open beside,
  Export as Markdown, Stop it, Archive), and Stop it and Delete are red.
- Notices hang at the chat's right edge while the panel is open, clear of its head.
- A panel surface that breaks shows the panel's one empty state with Try again.
- The Browser shows Back and Forward only when there is somewhere to go, so a narrow panel keeps
  room for the address.
- An ask's buttons are the panel's size, "Don't ask again" is quiet beside the ink Run it, and what
  a session no longer asks about is a plain menu with a way back.
- A Working mark is never tinted by a model or an agent.
- The keyboard settings say Show or hide the Session card, settle and Changes.
- The model picker is denser: 28px rows that touch, shorter labels and head rows, and a
  side card whose facts, Effort, Ultracode and Star all fit without scrolling. More models show at
  once in the same size.
- The Session card pins at the chat's top right and stays there as you move
  between sessions until you press its icon again; the chat and the message box make room for it in
  a wide window. With Teamwork or a Swarm on, the team's card pins under it on its own (turning a
  team on no longer opens the Agents panel), and the team's chip shows or hides it until you next
  open the session.

### Fixed

- Quitting Liner Code ends OpenCode's shared server and every command its sessions started, a server
  that won't stop included, and the next launch ends them if Liner Code ever quit hard. Quitting
  also waits for a team's open workers to close.
- A team's worker that only reads can't change your checkout through an ask, whatever the session's
  level, and landing a worker's worktree runs no git hook it could have written there.
- A repository's `.liner/patch.json` that says ask can't turn a command you set to deny into a card:
  the stricter of your rules and the repository's holds.
- Closing the first window beside a New Window and then the other leaves the app with a window to
  bring back, and elsewhere than a Mac asks before it quits while sessions work.
- Picking a frame in Liner Design could freeze its inspector.
- Multi-agent › Off, End worker and the × on a permission rule each ask before they act, so one
  stray press can't stop a team or drop a deny.
- Dismiss them in Liner Security acted on picked findings you could no longer see. It now acts only
  on those shown.
- The Wall's Review queue never counted an open pull request.
- In Changes' split view, Previous, Next and asking about a line did nothing.
- An ask card in the Browser, a device or a design turned off most of the app's shortcuts.
- A question you answered in your own words picked them twice once you came back to it.
- Mark unread on the open session was undone at once.
- Files attached to a draft could be lost on a reload.
- A key typed while the engine reconnected hid a running terminal behind "The shell couldn't start".
- Liner Design's page rows couldn't be reached from the keyboard, and renaming or removing a page
  could overwrite a design you had opened since.
- A queued message dropped on the message box put its id in as text.
- The / list kept an agent's old commands for five minutes after it sent new ones.

## 0.3.1 (beta), 2026-11-22

Update from 0.3.0: on a Mac Liner Code does it by itself (Restart to update), or download the new
DMG; on Windows, run the new setup. **Fewer buttons.** Where two controls did the same job there is
now one, in Code, Liner Design and Liner Security alike. **One look everywhere:** one mark for how a
thing stands, one row for a session, one line for a working turn, one message box and one model
picker, in every face. **Changes for an engineer**, wider and with the tools of a diff viewer. **A
model picker by tool**, with each model's own effort levels.

### Added

- **Each agent's progress, as Claude Code shows it.** Press an agent's row to open its newest
  steps in place (a thought in quiet italics, the one at work with its mark, how many came before),
  and Open in Agents for its whole trail: each step with its time, a Follows the newest switch, and
  a word for it even once its turn is over. The same for every tool: Claude Code's thinking and
  Codex's reasoning show as its thoughts, and Hermes's agents in the background show their live
  log as they work.

- **Tools in Changes:** show spaces and tabs, fold every file, copy the diff as a patch that
  `git apply` takes, and a file's row with a letter for what happened to it (M, A, D, R), a Viewed
  tick and Open in your editor (in the desktop app).
- **Older versions of a model** sit under their own label in All models, with the newest of each
  first. A tool with more than one source (OpenCode Zen and OpenCode Go) lists its sources first,
  and each model says which one it comes from.
- **Session details** is a row in a session's title menu.
- **The state mark:** nine dots that say how a session, a turn, an agent, a step, a scan or a pull
  request stands, by shape and colour: working (a light running round, in the model's colour),
  needs you, finished and not opened yet, finished, not started, pull request open, checks running,
  ready to merge, merged, ran into a problem, hit its plan's limit. One state turns into the next
  dot by dot. It replaces every spinner and state dot, and it keeps moving with Reduce motion on.
- **A session's row says everything:** the time since it last did something at the title's end; a
  second line with what it does, how it ended, or the question it asks in its own words; and at
  the line's end its worktree, its model and its pull request's number in the colour of its state.
  The same row is in Liner Design, Liner Security, The Wall's tiles, the command menu and
  Settings › Archive.
- **A pull request's checks on the row:** Checks running, 2 checks failed, Ready to merge, Merged.
  While checks run, Liner asks `gh` for them once a minute, for two hours at most.
- **A working turn is one live line** right over the message box: how many steps, the kinds of
  step, only the newest step sliding in, and a clock. When the turn ends it folds into the chat
  as "Worked for 11.4s · 12 steps · 1 didn't work", which opens to every step. The same line is
  in a side chat, Liner Design's chat, a scan, and a working tile on The Wall.

### Changed

- **The message box:** one **+** holds Attach files, Commands, Skills and A file in the project, and
  on Home the mode. The model, its tool and its effort are one chip on the right, beside
  Permissions and Send, opening one panel: Find, Fusion, five models at most, All models, then Tool
  and Effort as lists. Best and Fast are gone from it.
- **Home:** where a session works is one chip at the end of the project's line (This checkout, A
  new worktree, From a branch). Nothing sits under the box. A mode other than Standard shows as a
  chip you can cross off.
- **Liner Design's Home and dock:** the lean, design skills, what it's drawn for and AI pictures are
  rows of the same +, and show as a chip only when they differ from the usual.
- **The session list:** a folder counts its sessions only while it is folded. A row no longer ends
  in a mark that repeats its second line. Pointing at a row shows one ··· with Pin, Settle, every
  snooze time, groups, Rename, Export and Archive.
- **A question clears like a notification:** the amber mark and amber words show until you open the
  session, then go grey, in every face. A second question marks it again.
- **A session's header** shows who works only while two or more agents are at work.
- **The right edge** has four larger icons and a +: Changes, Files, Browser, Terminal. The lit one
  is showing, and pressing it hides the panel. Session, Design, Agents, your apps and the full
  canvas are under +.
- **An answer ends with Copy alone.** A turn's cost moved to its "Worked for" line.
- **One model picker:** the Reviewer's menu, Settings, a new agent and a scan's start pick a model
  through the same panel as the message box. How a new session starts is Fusion or a model
  (a saved Best or Fast still works). The words are Permissions and Effort everywhere.
- **The model picker, by tool:** a rail of your tools at the left (Claude Code, Codex, OpenCode…),
  that tool's models in a list that keeps one size, and a card at the side for the model you point
  at: what it is for, which tool runs it, what it costs, its effort levels and a star. Fusion is the
  first row and its Lead, Sidekick and how it works take the card. Find still looks in every tool,
  and picking a model from another tool moves the session to that tool. In a narrow window the
  card is one line at the list's foot.
- **A tool with several sources is one tool:** OpenCode's Zen and Go are a switch over its models,
  a model both offer is one row that says which runs it, and its card switches the source.
- **A tool that runs only its own maker's models** (Claude Code, Codex) shows each model under what
  it is for, in the tool's words; a tool with many makers groups its models by maker.
- **Claude Code's models say their version** (Opus 5.5, not Opus), and its older models are offered
  under Older versions.
- **Menus are compact:** one line a row, grey icons, a key or a › at the end; a set of choices
  inside a menu opens in place (Snooze until, Move to a group). A menu hangs under its ··· and stays
  clear of the window's own buttons.
- **A session's row:** pointing at it shows Settle, Archive and ··· at the title's end, and the open
  session is drawn as a small card.
- **One message box:** a question on a line in Changes, steering an agent, a comment on the canvas,
  an element in the Browser and a reply on The Wall are the same field with the same Send. A
  picture prompt in Liner Design sends on ⌘Enter, since each one is paid for.
- **One sidekick at work** is said once: the live line names its step and holds Stop the sidekick.
  The strip over the box shows only while two or more agents work.
- **Top rows keep the everyday tools** and put the rest under one ···: the Browser (zoom, page
  theme, width, offline), Changes (Unified or Split, wrap, spaces), the Terminal (clear, restart
  the shell), Liner Design's canvas (the running app, Show in Finder, Build in a project; kept
  copies are one menu) and an add-on's sheet.
- **The Terminal** is hidden from the right edge like every panel; its own Hide button is gone.
- **Needs you means one thing:** The Wall counts by the sidebar's rule (a question, a problem, a
  limit, or finished and not opened yet).
- **The same words for the same thing:** Finished, Needs you, Ran into a problem, Bring it back,
  Look again, Open in your editor, Show in Finder, Add a project, Remove then Remove it.
- **The same sizes:** header buttons 30px, buttons in content 28px, one look for a pressed button,
  one close icon, a model's or tool's mark with no tile round it, and code at 13px in Files,
  Changes, Compare and a finding's excerpt, with a changed line the same green or red in each.
- **Changes opens at half the window**, with its own width that you can drag, code at 13px, and
  long lines wrapped unless you turn that off. It is the same in the side panel and the full
  canvas, so the side panel also takes questions on a line and the Reviewer's notes. While it is
  open its foot holds the only Commit.
- **Effort is a slider** with the model's own levels: press the level you're on again for the
  tool's own default. Ultracode and Ultrathink are switches under it.
- **The model picker opens under the message box** when there is room, and above it only when
  there isn't.
- **The project chooser on Home** is a small card: Find, your recent projects, Add a project and
  Manage projects.
- **One set of corners and edges:** corners come in four sizes, every panel beside the thread starts
  8px inside its card, the conversation and the message box share their left edge, and the top
  row's first word starts at the same place in Code, Design, Security and Settings.
- **A push** says every commit it carries and when it publishes a branch, and one that carries
  nothing says up to date.

### Fixed

- A double-click on Remove could remove a design, or a project in Settings with every session in
  it. Remove now always asks first.
- A Hermes agent still at work when its session closed kept saying it worked, and its session never
  settled.
- A changed submodule read as added or deleted in Changes, without Open in your editor.
- A failed read said nothing and looked empty. It now says so, and a notice you dismissed stays
  away.
- A window whose storage was blocked broke at start. It now starts.
- Compact and Send now took two presses.
- Switching to Design or Security could leave another page showing.
- **A stopped scan carries on when you say so.** A message in the chat of a scan that was stopped
  (by you or at its time) or ran into a problem puts the scan back to work: its row, its status line
  and the found panel say it is working, it reports findings again, its clock starts again with
  the same Stops after, and its second look reads only what it found since.
- **Hermes's agents come back.** Hermes now always sends its agents off past the turn and answers
  with what they found in a turn of its own. Liner used to drop that turn, so the agents sat at
  "Working in the background" for good. It now shows as "Hermes carries on by itself", in a scan
  too, where what it finds is taken as the scan's. Stop can't end a turn Hermes began itself:
  it stops showing it and says so.
- **Open in editor never runs what it opens:** a file an agent wrote opens as text or is shown in
  its folder, and on a Mac a folder that is really a program is shown in Finder.
- **Liner Security's Open in editor** only opens a file inside the project it belongs to.
- **Start a scan lets you set how hard the reader works** (Effort, the model's own levels) and
  run with **no time limit** (Stops after › No limit). With Claude Code signed out, the Specialist
  scan says so, rather than that Claude Code has no security model (Mythos is listed only once you
  sign in), and its Sign in runs `claude auth login` in Terminal and looks again when you're back.
- **Effort levels are each model's own,** as its tool lists them, never a shared Low to Max: GLM
  5.3 has no Medium, a model with none shows none, and a new session leaves the level to the tool
  until you pick one. OpenCode's models now have their levels and prices at all, read from
  OpenCode's own server (version 2 or later).
- **A link to a program is not launched:** Show in Finder and Open in your editor judge a link by
  what it points at.
- **After a restart a waiting session says the question that is still open**, not an approval that
  expired with the restart.
- **Making Liner Design's chat small from the keyboard** keeps focus on its small row.

## 0.3.0 (beta), 2026-11-19

Update from 0.2.9: on a Mac Liner Code does it by itself (Restart to update), or download the new DMG;
on Windows, run the new setup. **A new icon**, the `//` mark from the website. **Send and Stop as one
button**, and a working turn as one live line. **A compact model picker.** **Safer by default**, with
your session keys out of sight and an engine that answers only to its own address.

### Added

- **A blue dot for what finished:** a session that finished while you were away ends its row in a
  blue dot, gone once you open it.
- **Show the Demo:** a switch in Settings › General, beside the six taps.

### Changed

- **The icon:** the app's icon is the `//` mark, as on the website: two slanted strokes, ink then
  blue, in light and dark on the Mac.
- **Send and Stop are one button**, and a working turn is one live line over "Working for", on The
  Wall too.
- **A compact model picker:** Fusion, Best and Fast are one strip, All models lists every ready tool
  with the session's own first, and the Fusion column holds only its choices, with what each means
  when you rest on it. A model a tool names by its id alone reads as a name.
- **Rows that never touch:** rows that light up together keep apart in the sidebar, the model list,
  menus and the face switch, and focus rings show whole where they used to be cut.
- **A Reviewer block reads as one:** the row says "Reviewer blocked it" with a grey dot, not a
  question's amber, and still counts in Needs you. It also outlives a restart of the engine.
- **The Browser's Desktop** shows the page zoomed out in a narrow panel, as Tablet and Phone do,
  rather than squeezing it.
- **A session's key to Liner Code's tools** is kept in a file of your own, not in any environment or
  command line.
- **The engine answers only to its own address,** and a tool call without its key is turned away
  before it is read.
- **Text an agent wrote** can no longer steer later sessions or the Reviewer.
- **Updates:** the app checks a waiting update's signature again before it installs it.
- **Lighter in the background:** the other faces no longer redraw on every session event, hidden
  windows stop asking for news, and a fork takes its snapshots in one git call.

### Fixed

- An animation in a narrow Browser panel slowed the whole app. The page now draws only the pixels it
  is shown at.
- Fix pressed twice at once started two sessions for one finding.
- An outside tool waiting on a session couldn't cancel its wait.
- An export failed when its folder didn't exist yet. It now makes it.
- A sidekick that ignored Stop kept its lead waiting. It is now given up.
- A "Make it an app" you stopped could still be installed.
- Quitting could wait on a question whose turn was already over.
- A draft, a hand edit or a half-written line comment could be lost.

## 0.2.9 (beta), 2026-11-19

Update from 0.2.8: on a Mac Liner Code does it by itself (Restart to update), or download the new DMG;
on Windows, run the new setup. **Liner Security**, a third face that scans your code, keeps what it
finds and fixes it. **A new left panel**, with sessions by folder, each saying what it is doing now.
**Check my tools** and **a prompt check** before you send. **A smoother app while an agent answers**,
and Stop that always stops.

### Added

- **Liner Security:** the name at the sidebar's foot now switches Code, Design and Security. Security
  has an Overview, Findings, Projects and Start a scan. A scan reads this branch's changes or the
  whole project, as a Read only session of your own tool that is offered only Security's tools: it
  never leaves Read only, never runs the project or tries an exploit, and takes no checkpoints.
- **Questions before it reads on:** a scan may ask up to three things the threat model doesn't
  answer, each with its own guess first. It waits until you answer or skip, and stops rather than read
  on if no answer comes in time. Your answers are saved to SECURITY.md, so the next scan doesn't ask.
- **A second look:** another maker's model can read each finding again and say Confirmed or Couldn't
  confirm.
- **Free checks, no agent:** secrets in tracked files (by file and line, with a masked preview; never
  stored unmasked), npm audit where there is a package-lock.json, and files that shouldn't be in git,
  such as .env files and private keys. GitHub's Dependabot and code scanning alerts can be brought in
  through gh, and a SARIF file from another tool.
- **Fix** opens a session in a worktree of its own with the finding as its brief, and the finding
  closes as fixed when its pull request is merged. Dismiss keeps the reason.
- **Specialist scan:** a security model leads, sealed, so none of your skills, plugins, hooks or
  add-ons load. It is offered only when a CLI you're signed in to lists one (Claude Mythos in Claude
  Code), or for an API endpoint you mark as one. Only Claude Code can run sealed today, so a security
  model in Codex isn't offered yet. There are no scheduled scans, and nothing tries your running app.
- **Check my tools:** Settings › Models shows each tool found, signed in and its models loading, then
  points the real tool at a test model on this Mac to see that Read only and Manual still hold. It
  sends one real test message only when you press for it.
- **A prompt check before send:** a row over the box offers to split a list of tasks into sessions,
  or to use the fast model for a small ask, from your words alone. The rule that asks the quick model
  whether a message belongs in a long session is off until you turn it on (Settings › General).
- **Quit when they finish:** quit while sessions work and the app can go out of sight, with only the
  menu bar item (the tray on Windows) showing, then quit by itself once they're done.
- **Time left:** a working session says about how long it has to go, from how long its own turns took.
- **Try again or Carry on:** an overloaded provider offers Try again, and Carry on with another tool.
  A refusal says who refused and is never sent on to another provider.

### Changed

- **The left panel:** sessions are listed by folder, each row with a second line saying what the
  session is doing now or how it ended, and a mark for its pull request. By status is the second view.
  Views, Carry on, sort, groups and Add a project are in the one Sessions menu. The top row has Hide,
  Back and Forward on the left, and the working and waiting counts as a pill on the right that opens
  The Wall. Liner Design lists places on top and open designs in folders, and Liner Security lists
  scans, fixes and questions under their project, in the same style.
- **The agent hears what changed between its turns:** the names of the files changed and their line
  counts, never their contents. It can be turned off in Settings › General.
- **Smoother while an agent answers:** a session you had open shows at once and keeps streaming, and a
  reply in one session no longer redraws the dock's panels or another session and its composer. In
  Liner Design a frame drags smoothly, and a scrub or an edge pull is written once, when you let go.
- **Stop always stops:** a tool that hasn't ended its turn after Stop (4 seconds for Claude Code, 15
  for the others) is closed, with nothing of it left running, and the session says so. It picks up
  where it was on your next message, and what you'd stopped never runs later.
- **Needs you means one thing everywhere:** a session asking you something, or finished and not read.
  The sidebar, the top pill, the Dock and the menu bar count the same sessions.
- **Handed files:** ACP tools can read the files they were handed at every access level.
- **Design versions:** only sessions that draw keep copies of a design, the newest 20 turns each.
  Older turns can no longer be restored.
- **A commit message or pull request draft** stops being written when you close its card.
- **ACP command output:** tools that send a command's output while it runs now show it.
- **OpenCode at Read only** refuses anything that isn't reading, with no card to ask.
- **Window materials:** Glass and Vibrancy are gone; a window saved with one of them is solid.
- **Updates** are looked for at most every six hours, not on every launch.
- **The sidebar** opens and closes in 180 ms when Motion is set to Quick.
- **The full-screen design view** no longer blurs the app behind it.
- **Device:** Light and Dark is now a menu of two.

### Fixed

- When a sidekick's brief ended, the lead's line in the sidebar went blank while the lead still
  worked.
- In Liner Design's rows, a session that failed or hit its limit showed as at rest. It now says so.
- With two layers selected in Liner Design, their selection boxes sat off the layers.
- Quitting while sessions worked could wait forever on an engine that had stopped answering.
- A plugin program that crashed was started again at once, over and over. It now waits first.
- OpenCode held a stopped turn open while it counted its tokens, and back-to-back turns counted the
  turn before them too.
- The Browser showed compressed pages and pages not in UTF-8 as garbled text.
- A large design frame could stall every session for a moment while the agent drew it.
- A design kept being watched after you left it; it is let go when its last tab closes.
- A menu button's icon sat at its left edge instead of its centre.

## 0.2.8 (beta), 2026-11-17

Update from 0.2.7: on a Mac Liner Code does it by itself (Restart to update), or download the new DMG;
on Windows, run the new setup. **A see-through window** on a Mac, with your desktop behind the app.
**A compact Home and a one-page first launch.** **The sidebar on one grid**, its name at the foot and
**Carry on** in a panel of its own. **Icons at one line weight.**

### Added

- **A see-through window (Mac only):** Settings › Appearance › Background has Desktop beside None and
  the pictures: the window turns clear, and your wallpaper and windows show behind the app. Shows
  through sets how much comes through, kept low enough that text stays readable over any wallpaper;
  Blur the desktop softens it, and is off by default since it costs the graphics card more. Menus,
  popovers and dialogs stay solid, full screen goes solid, and with the Mac's Reduce transparency on
  the window stays solid.
- **Carry on:** one row at the top of the sidebar's list, with a count, opens a panel beside it with
  work to pick up here: changes not committed, and Claude Code and Codex sessions not brought in yet.
- **Open designs in the sidebar:** Liner Design lists the designs you have open at the top of the
  sidebar, under Home, the rest folded into "N more" past five. The top row's name opens a menu of
  them, and ⌃Tab and ⇧⌃Tab go round them. They replace the tab strip, which scrolled.

### Changed

- **Home:** the project's name opens a small picker, one project to a line, the last used first with
  its folder after the name, and Add folder, From GitHub and Find on this Mac under them. Pick up and
  the Desk are gone from Home; Liner Design keeps its Pick up.
- **First launch is one page:** agents, projects and who works, then Start. The API keys still to
  come are in Settings only.
- **OpenCode Go's models are listed once:** when OpenCode itself has OpenCode Go, the same models
  through Hermes are left out of every list and never picked for you. Saved picks still stand.
- **The sidebar:** the top row holds only Hide, Back and Forward; the name, "Liner" and the face, sits
  at the foot and opens the Code and Design switch. The list is on one grid with the nav, rows are two
  lines, and Sort and + show while you're in the sidebar.
- **Icons** are drawn at one line weight for their size, the spinner is a ring, and Liner's own two
  turns stand where the AI sparkle meant an agent.
- **The Plan list** reads as a sequence: one mark per step with a rail between them, the step at work
  brightest, and "Stopped at N of M" for a run you stopped or that failed.
- **Stop** is no longer a second red button beside Send.

### Fixed

- In Liner Design, selecting a layer of a design built on Liner UI crashed the inspector: it couldn't
  read oklch() and lab() colours.
- Words blinked while an agent drew a frame in pieces, as the page's own entrance played again on
  each piece.
- The Background card left a tall empty space under its tiles.
- Menus such as the one at the sidebar's foot opened a line off.
- A design's Close button in the sidebar opened the design when pressed from the keyboard.
- Home's project picker now moves with the arrow keys, and Enter picks the first match.

## 0.2.7 (beta), 2026-11-16

Update from 0.2.6: on a Mac Liner Code does it by itself (Restart to update), or download the new DMG;
on Windows, run the new setup. **A faster start:** your sessions are on screen in about 0.6 s, and the
first answer comes sooner. **A new Home, sidebar and session**, set in Inter. **Fusion**, the new name
for the lead and its sidekick, now works to its sidekick's class. **Idle tools close** after 30
minutes and pick up where they were.

### Added

- **Fusion tuned to its sidekick:** each model sits in a class as a sidekick (small, mid or
  frontier-class), and the lead briefs it, lets it look around, reviews its work and takes work back
  by that class. A small one is told exactly which files and functions to change and has every file it
  changed read; a frontier-class one is told what and why and left the how. The picker says how Fusion
  works here in one sentence, with Change for this session behind it.
- **Classes in Settings:** Settings › Agentic features shows your models in their classes, and you can
  move one to another class, or back to automatic; a model no list knows is "Not placed yet" and
  treated as small. It also sets how readily the lead hands work over, and the lead's effort in Fusion
  (Medium unless you change it).
- **Each model's share** in the crew list of a Fusion session: its tokens and its share of the cost
  (an estimate from list prices), and how many briefs were sent, kept and taken back.
- **Fusion in Liner Design:** the lead hands its sidekick the follow-on frames (another size, dark,
  the empty, loading and error states) and the same change across frames, and keeps the look, each
  screen's first frame and small changes itself. The frames the sidekick drew are counted, in its
  colour.
- **The Session card:** the Session surface beside the thread is a card only as tall as what it holds:
  Context (what fills it, and Compact), the session's cost and cache hit; the project's branch, files
  changed, pull request and its checks; This turn, its time and cost, live while it runs; Who works
  (tool, lead, sidekick, Reviewer); and Connections, where a connection can be switched off for this
  session alone.
- **Back and Forward** at the top of the sidebar walk where you have been in the window.
- **The Design panel shows the session's canvas:** in the Code face, a session made from a Liner
  Design file shows its frames small, redrawn as the agent or you change them, with the frame an agent
  is on ringed in its colour. Press a frame, or Open in Liner Design, to go there. The small view only
  looks: it never changes the design or steers the agent.
- **Full canvas from the rail:** while the panel is up, Open in the full canvas sits on the rail right
  under Show/Hide the panel.

### Changed

- **Fusion** is the name for the lead and its sidekick, the pair from 0.2.5, everywhere the app names
  it: the picker, the composer, Settings, the cost bar and the crew list.
- **A faster launch:** from the second launch your sessions are on screen about 0.6 s after Liner Code
  starts, against about 2.3 s before. The last look at your tools is kept (readable only by you) and
  shown at once while a fresh look runs, and anything that starts a tool waits for that fresh look.
  The app's engine is bundled, so it starts quicker and uses less memory.
- **A sooner first answer:** Claude Code, and Codex through its app server, open as you start writing,
  in a session or a new one from Home, before you send. On Claude Code the first text came about 60 ms
  after Send, against about 260 ms. This means Claude Code's SessionStart hooks and a project's MCP
  servers now run when you start writing, before you send. At most two opened ahead wait unused,
  closed after ten minutes. Other tools open when you send, since opening ahead would leave an empty
  session in their own history.
- **Idle tools close:** a session's Claude Code, Codex or Antigravity that has sat idle for 30 minutes
  is closed, and picks up where it was on your next turn or as you start writing: about 160 MB less
  for each idle Claude Code session. It stays open while it has something going, such as a background
  task, a wakeup, a schedule or a monitor. Coming back runs Claude Code's SessionStart hooks and a
  project's MCP servers again.
- **Home:** the project's name over the box, with This checkout or Worktree; the box mid-page, with
  the branch, the tool and Standard or Workshop under it; and Pick up below, with sessions that wait
  on you, work not committed and sessions to carry on. Liner Design's start page follows the same
  layout, and the panel's Design surface starts a design instead of asking for one.
- **The sidebar:** Hide, the name, Back and Forward at the top; New session (lit on Home), Search, The
  Wall and Add-ons as one group; session rows without project tiles; and Code or Design as one option
  at its foot.
- **Inter:** the interface is set in Inter at whole-pixel sizes, for sharper text. Only the app's name
  keeps its own type.
- **The rail and the panel:** a session's surfaces sit on a rail at the paper's edge, and every
  surface beside the thread is a floating card.
- **The composer:** a commands button lists the tool's commands with a line on each; the tool is
  picked on its own, apart from the model picker, which lists only that tool's models; Fusion reads
  with one mark; the access level and Auto have new icons; and the context ring is gone, since Context
  is in the Session card.
- **Turns:** a finished group of steps reads "Worked for…", a turn closes on one line with the model,
  mode, time and cost, and what changed is a ruled list with Review.
- **Run** moved from the top row to the start of the Terminal's row.
- The Promo endpoint now goes through linercode.dev.

### Fixed

- The bottom panel's buttons squeezed Run into the Shell tab.
- With the bottom panel up, a line showed between the composer and the panel's top.
- An empty folder in Files showed a tree over an empty file view; it's one note now.
- Commands in the / list read their slash twice.
- A session reopened just after its Claude Code or Codex closed could meet the old process: closing
  now waits for it to be gone. A Claude Code session that was closed could start a process again.
- Liner Design's top row ran under the window buttons with the sidebar hidden.
- The thread's top and bottom fades cost 25 to 50 MB of graphics memory; they look the same and no
  longer do.

## 0.2.6 (beta), 2026-11-13

Update from 0.2.5: on a Mac Liner Code does it by itself (Restart to update), or download the new DMG;
on Windows, run the new setup. **Liner Design:** the same session as a canvas of frames in real HTML,
drawn by any tool, with checks and a way into your code. **The Antigravity CLI**, Google's agy, as a
built-in tool in Beta. **Asks answered at the composer**, with Enter, and a lighter live turn. **Auto
asks less** on tools with no safety check of their own.

### Added

- **Liner Design** (⌥⌘E, or Code | Design under the name in the sidebar) is a second face for the same
  session: the conversation goes on, and what you see is a canvas. Its frames are real HTML and CSS,
  drawn through Liner Code's design tools, so Claude Code, Codex, OpenCode, Hermes and Antigravity can
  all draw. Layers are in the sidebar and the inspector on the right (Style, Code, Checks, Build); you
  can change a frame yourself, and what you pick goes with your next ask. The canvas keeps a copy at
  the end of each turn that changed it, to step back through and bring back.
- **The lean**, if you want one: a DESIGN.md the agent reads first, whose colours, type and spacing
  the inspector offers first, with a quiet note on what's off it. Design skills (/awwwards, /brandkit
  and the like) switch on per design and stay in sight in the sidebar and the composer, and one that
  fits what you type is offered. A design needs neither.
- **Checks** run on the frames themselves, with no agent and nothing spent: what doesn't fit at phone
  width, low contrast, small touch targets, a control with no name. Each is a numbered mark on the
  frame and a plain sentence, with Fix, or Fix all, for the agent.
- **Build** turns frames into your project's code and keeps each linked to its file (in step, design
  ahead, code ahead, not built), with Update code or Bring it into the frame either way. Compare lays
  the running app over a built frame. A live frame puts the running app itself on the canvas: a change
  you make there is held until Send to code.
- **Three ways:** "3 more like this" draws three takes of a frame side by side, each saying who drew
  it, whether it keeps to the lean and how many checks it fails. Keep one, mix two, or drop the
  others.
- **AI pictures**, if you set them up: a picture model (an endpoint that speaks OpenAI's Images API)
  beside the lead and its sidekick, asked when a frame needs a picture, before the first, before each,
  or never. Each says who made it and from what words. You can always drop your own picture files on
  the canvas. Settings › Models says for each model whether it "Takes pictures" (can be shown one),
  guessed from its name; one that can't is told what a frame shows in words instead.
- **Starting a design:** New design in the Design tab (⌘N there) starts one with no session until your
  first ask, and never in Scratch. A design on its own lives in ~/Liner Designs, and Build in a
  project moves it into one later. Each open design has a tab, kept across restarts. "Liner opens in:
  Code | Design" in Settings › General is for someone who only builds front ends.
- **A real chat in Liner Design:** the session's own conversation at three sizes, a row on the
  composer, open in the composer's frame, or pinned as a column. An ask Liner Code writes for you (a
  fix from Checks, a build, a compare) shows as a short line with chips that unfolds to what the agent
  was told; the agent still gets it whole. Steps have plain names.
- **Frames draw live:** the frame an agent is on breathes in its colour, new pieces settle in as each
  write lands, and a small change is pointed out. None of it reaches the saved design, and Quick
  motion and Reduce motion still it.
- **The first time Liner Design opens**, a sheet says what it's for in four points, each with a short
  moving picture.
- **The Antigravity CLI** (Google's agy, 1.5.0 or later) is a built-in tool, in Beta: signing in from
  Liner Code, older versions of agy and business accounts are untried. Liner Code drives it over ACP
  and holds it to your access level, answering its asks itself rather than using agy's own auto mode;
  at Read only an edit or a command that changes things is refused outright. agy leaves commands and
  its own agents running after a turn; Liner Code ends them, and anything else it started, at Stop and
  when the turn ends. Your own connections reach it only at Full access, since it runs their tools
  without asking. Google's terms for Antigravity restrict third-party tools; its row in Settings links
  them.
- **Motion** in Settings › Appearance: Full plays each view's way in as before; Quick, the default,
  shows a view you open as it is. Your system's Reduce motion still turns it all off.

### Changed

- **Asks come to the composer:** an agent's ask sits in the composer's tray, with the agent's own
  words for what the command does, the command a row a step, and why it came to you in place of the
  risk pill. Enter allows it; Esc says no and lets you say why, and Enter sends that back. ⌘Enter
  allows it and doesn't ask again for that one command, or for an installed skill's scripts. Below
  Auto, "Don't ask again this turn" runs the rest of the turn as Auto would. A high-risk ask still
  wants a hold.
- **A lighter live turn:** while it runs, its last three steps show a line each, thinking and output
  share one place, one status line sits at its end, and its clock stops while it waits on you. Only a
  small dot moves.
- **Auto asks less on tools with no safety check of their own** (OpenCode and the other ACP tools, and
  Claude Code through another maker's API): a command Liner Code fully recognises goes ahead, such as
  reading files, a build or a test run, an install from the project's own lists, and git's everyday
  commands (status, diff, add, commit, branch). Anything it doesn't recognise still asks, as does
  any other command that reaches the network, code given on its own line, or a write outside the
  folder or into .git.
  Before, every command but a read-only one drew a card. An edit into a project's .git, whose hooks
  and settings run code, now asks below Full on every tool, and "Don't ask again" never covers it.
- **A command that names a .env file** is no longer a plain read at Auto on the tools that hand every
  command to Liner Code: it asks you, and at Reviewer decides it goes to the Reviewer. Claude Code
  and Codex let plain reads through themselves, so there it isn't asked.
- **Claude Code through another maker's API runs as Edits at Auto**, since Claude Code's own Auto
  check only runs on Anthropic's models; the Auto row says so, and the session keeps its level for
  another model.
- **A shorter model picker:** its first view fits without scrolling, with Pair, Best and Fast a line
  each and the tools two to a row. A pair's Lead and Sidekick open with the best few that are ready
  first. A pair's cost is a dot on a green-to-red bar beside Fast and Best, an estimate and never a
  number; a model with no figure shows none.
- **First-time setup** shows each tool's and maker's mark in place of letter tiles.

### Fixed

- **OpenCode 2 didn't hold to your access level:** from OpenCode 2.0 every command ran with no ask
  at every level, Read only included, because it no longer reads its rules where Liner Code put
  them. Liner Code now gives them the way OpenCode 2 reads them (and 1.x still), knows its renamed
  tools, keeps its subagents and Code Mode off, and reads its token counts again. With OpenCode 2, a
  step you refuse ends its turn; OpenCode 1 went on.
- **Claude Code deleted files without asking** at Edits, and at Auto through another maker's API: rm
  and rmdir now come to Liner Code, so they ask below Full.
- **A link in a session's folder could reach outside it:** a page from that folder in the Browser (a
  cloned repository's, say) could read any file a link in it pointed to, your SSH keys among them,
  and send it on. Where a link really leads is now checked, so only the folder's own files are
  served, never hidden ones. A plugin's pictures are checked the same way.
- Settings, Usage and the Wall open without a pause the first time: they're fetched while Liner Code
  is idle.
- Scrolling a session and moving the sidebar's highlight do less layout work.

## 0.2.5 (beta), 2026-11-11

Update from 0.2.4: on a Mac Liner Code does it by itself (Restart to update), or download the new
DMG; on Windows, run the new setup. **Lead + sidekick.** A session is one model or a pair: the lead
talks to you, plans, and hands bounded work to a quicker model beside it, then reads what it did. It
takes the place of Plan, then build and Auto, and your sessions from before move over by themselves.
**The picker is about models only**, and the Reviewer has a switch of its own in the session's bar.
**One top row** for the window, with the panel as a full column.

### Added

- **A pair:** the lead hands its sidekick one piece of work at a time (an edit it can spell out, the
  same change in many files, a slow test or build run) and waits for it. The sidekick works in the
  same folder under the session's access level, and its work shows as a row under the lead's turn:
  its steps, its tokens, its report and the files it changed, as Liner Code measured them, not as it
  said. Stop on its row stops it alone; the session's Stop stops both. Its use counts toward the
  session's spending cap. It remembers earlier briefs, so the lead can correct it rather than start
  over. It can't ask you anything, and it may not send agents of its own: one that tries is stopped,
  and the lead is told why. It works with Claude Code, Codex, OpenCode and Hermes, in any mix.
- **The Demo plays a pair**, so you can watch a lead hand work over with no account.

### Changed

- **Plan, then build and Auto are gone**, replaced by the pair. A Plan session's planner is now its
  lead and its builder the sidekick; an Auto session is led by its strongest model with its everyday
  one beside it. Each picks up from the conversation so far.
- **The model picker:** Pair, Best (the lead alone) and Fast (the sidekick alone), filled in from what's
  ready, then every model by tool, then your agents. Picking Pair shows who leads and who works, and
  each model has its maker's mark.
- **One top row:** the sidebar's head, the session's header and the panel's tabs share one row. The
  panel is a full-height column beside the thread; its tabs say their names while they fit, a + holds
  what isn't open, and an empty panel opens with Changes, Files and the Browser. Inside it are rows
  and lists rather than cards. The Wall's button moved to the sidebar; its key still opens it.
- **The composer sits in a tray:** in a session it says what waits to commit and who the work waits
  on; on Home it says where the work will run.
- **The Reviewer leaves the picker:** its word in the session's bar opens a menu to read each change
  or not, and who reads. Settings › Agentic features is down to two parts: your pair and the Reviewer.
- **The Reviewer is never one of the models that wrote the change**, the sidekick included. A change
  whose check was skipped because you'd queued a message is read afterwards, from where it started.
  A fix that changed nothing isn't read a second time: it's yours, and it says so.
- **Routines are switched off for now.** What you saved stays as it is, and comes back with them.

### Fixed

- A model whose tool is gone says so, instead of answering as the Demo.
- Picking another model after a usage limit really switches to it; before, the session kept running
  on the model it had fallen back to, while the picker showed your pick.
- ⌘K no longer drops what you type while it opens.
- The panel's tabs keep their names wherever they fit.
- Long tool calls no longer time out on OpenCode.
- A Codex session on Read only can use Liner Code's own tools.
- OpenCode's token counts were far too low on turns of several steps; they're right now.

## 0.2.4 (beta), 2026-11-09

**The first beta.** Update from 0.2.3 if you have it: on a Mac Liner Code does it by itself (Restart
to update), or download the new DMG; on Windows, run the new setup. **The Wall:** every live session
at once, as tiles you can answer from. **Who sent whom:** a model's agents fan out under its work.
**DeepSeek Harness plugins from npm**, and dev servers from `.claude/launch.json` that agents start
too. A live page in the Browser now costs about what it costs on its own.

### Added

- **The Wall** (⌘⇧O, "The Wall" in the sidebar, or the grid icon in a session's header) shows each
  live session as a tile (not one snoozed, settled or not yet started): its title, project and model, how it stands, and its latest
  steps, or once it's done, its answer in brief: the first sentence, its main points and the files it
  changed. What waits on you comes first, then what's working, then what's done, and All, Needs you,
  Working and Done filter them. From a tile you can allow a request or say no, pick an answer, retry
  a turn that stopped, settle what's done, or write to it: while it works your words steer it, and
  while it asks one thing they're your reason or your answer. High-risk requests, plans and a card
  of several questions open the session. 1–9 open a tile, the arrows pick one, typing writes to the
  one you picked (with an input method too), your words stay with that session however the tiles
  move, and Esc goes back; in the composer Esc first stops a running turn. A session you open
  from the Wall says where it sits ("3 of 7"), steps to the next tile, and Esc takes you back.
- **Dev servers from `.claude/launch.json`**, the file Claude Code reads, are listed in the Browser,
  each a press from running, and the server icon in its bar restarts or stops them. As Claude Code's
  do, they stop by themselves: after half an hour with no session in their folder on screen and
  none working, when the session that started one is archived, when another needs the port, and
  when Liner Code quits. One stopped while you were away, or by the quit, starts again when you
  open a session in its folder, unless its entry in launch.json changed since you ran it.
- **Agents start those servers too**, with `server_start`, as Claude Code's do with `preview_start`,
  instead of from their shell: the page opens in the Browser beside the session, and the server
  stops and starts again on the same rules. `server_logs` reads what it printed, `server_list` and
  `server_stop` do what they say. An entry you ran, or allowed once, runs again without asking;
  a command nobody has run from the file asks you first (in Full access, only one that can't be
  undone, or one whose environment changes what runs), and never runs in a routine. The card shows
  the command, its folder, its environment and its port, and any change to them asks again. Run in
  the Browser does the same for an entry Liner Code hasn't run as it is now: it shows what it runs,
  and only your yes trusts it. An entry an agent ran unasked in Full access isn't trusted for later.
- **DeepSeek Harness plugins from npm.** In Add add-on, type a DSH plugin's name (`dsh-media-desk`,
  or `npm i dsh-media-desk`) and it comes in as an add-on. A plugin with a sidebar page, a
  right-pane tab or a conversation view becomes a page, a dock panel or a tab. Its page runs in a
  sealed frame under a loader shaped like DSH's, with React and DSH's design tokens drawn in Liner
  Code's colours. If it has a program of its own, that runs in a separate process, never in the
  engine. On a Mac it runs under a sandbox: it can't read your keys, your agents' sign-ins or Liner
  Code's state, start other apps, or connect to another program's socket (ssh-agent's, Docker's),
  and it writes as it likes only in a folder of its own. A plugin with a page also gets a folder
  Liner Code makes for it in your Documents (Media Desk saves to ~/Documents/Media Desk), where it can
  save and save again pictures, sound, video, PDFs and plain text, but never code, settings, a file
  whose name starts with a dot, or a file that steers an agent like CLAUDE.md or AGENTS.md; Liner
  Code makes the folders inside it, never a bundle or a package's folder. If a folder of that name is
  already yours, it doesn't get it, and says so. Everywhere else in your Documents, Downloads,
  Desktop, Pictures, Movies and Music it may only add new pictures, sound, video and PDFs: no
  folders, nothing moved or cloned in, and never a change to a file that's already there, so nothing
  it leaves behind runs the next time you run tests, a build or a dev server. It still reaches the
  internet and every port on this Mac, and runs as you, so the card asks you to trust where it's from.
  On Windows and Linux there's no sandbox: a plugin's program runs as you, with your files and the
  internet, and its card and the Add-ons page say so. Its model calls go to a model you pick for it,
  as an app's do. A bundle that only connects an MCP server becomes a connection, and a key DSH would
  read from your environment is a key you type on its card. The card says what the plugin's program
  may do, holds to allow, and lists anything of DSH's that Liner Code doesn't have. A plugin with
  nothing Liner Code can show or give your agents is refused, with the reason.
- **A plugin's tools reach your agents.** The tools a DSH plugin gives DeepSeek Harness's agent come
  to Claude Code, Codex, OpenCode and Hermes as an MCP server run from the plugin's own process. The
  card lists them under "Gives your agents", read from the plugin's code, and they're the only ones
  offered; what it tells your agents is on the card too.
- **Who sent whom.** When a model sends agents off (Claude Code's Explore, Test runner and
  Subagent), they fan out under its work, each on a branch under the one that sent it: what it was
  sent to do, what it's doing now, its model, its tools, tokens and time, and once it's done, what it
  sent back. The session's header says who leads and how many work for it ("Sonnet 5.5 + 3 agents")
  and opens the whole crew as a list; the composer says who waits on how many ("Sonnet 5.5 is
  waiting on 2 agents"); the sidebar row says it too. The Agents surface (⌘⇧A) shows the crew as a
  tree (you, the mode, each model's part, the agents each sent, the Reviewer), a timeline of who
  worked when, with a model's wait on its agents hatched, the tasks with who took each, and what
  runs in the background. Open an agent to read its brief, its steps and its report; Stop it stops
  that agent alone, the model that sent it is told, and the turn goes on. The same goes for each
  tool's agents:
  - Claude Code's agents show their steps, model, tokens and report as they work. Claude Code 2.1.319
    runs them in the background by default: they carry on after the turn, still on show with a Stop,
    and end on their own row, even turns later. A word for one goes to the model that sent it, since
    Claude Code's agents can't take one mid-run. A session whose turn is over while its agents
    still work counts as working: on the Wall ("2 agents at work"), in the sidebar ("+ 2 agents"),
    for auto-settling, and when you quit, which asks first.
  - Codex's agents (spawnAgent) go by their Codex names and show their thread's own steps, model,
    tokens and last words, also after the turn that sent them; a word for one goes straight to it,
    read at its next step.
  - Hermes's delegations become a row per task, with its goal, role, model, report and the tools it
    used, from what Hermes says over ACP; ACP can't show their steps live, or stop one alone.
  - OpenCode's subagents stay off, as before: its ACP drops their permission requests, so they'd
    get past your access level.
  The Demo agent sends three when you mention agents, and they take a word as Codex's do.

### Changed

- **The sidebar shows sessions by how they stand**, in grey: what needs you, what's working and
  the rest, with a view menu (All, By folder, Snoozed, Settled, Archive) in place of the shelves, and
  Add-ons a group of its own. A pinned session that waits on you is marked as such.
- Home's composer matches the session's: attach first, then the choices, then Send. Standard, Auto
  and Solo each have an icon of their own.

### Fixed

- A live page in the Browser, such as a canvas game, took about half as much again of the CPU and
  three times the GPU as the same page alone. The composer's glass, the stage's round corners and
  the page running on the app's own thread were each to blame; now it costs about what it costs
  alone.

## 0.2.3 (alpha), 2026-11-06

**Update from 0.2.2 if you have it.** On a Mac Liner Code does it by itself (Restart to update), or
download the new DMG; on Windows, run the new setup. **A session header in the manner of Claude
Code**, and **a full audit** of the layout and the engine: about 200 fixes, most of all to what asks
before it writes, tried this time on the real Claude Code, Codex and OpenCode. **On OpenCode, access
levels now hold**, and its subagents are off for now (below).

### Changed

- **The session's header follows Claude Code:** the title, grey with a chevron, opens the session's
  menu: Rename, Pin, where it works and the branch. The Reviewer's word is quiet text with a ticked
  circle. On the right are Run, then Session, Terminal, Changes (with its count on the icon's
  corner), Browser, Files and a ··· for the other panels, your apps and hiding the panel. Each opens
  its tab, and pressing it again closes the panel. The icons are redrawn to be sharp at 2x. In a
  narrow window they step into the ··· one by one, and the title cuts short rather than running
  under them.
- **A surface's key hides it too:** ⌘⇧ and its letter shows a surface, and on the one showing it closes
  the panel, as its icon does.
- **OpenCode always asks Liner Code now,** and your access level decides. In your `opencode.json`,
  allows give way to the level and denies stay denies, at every level; an agent's own `permission`
  there still goes around it. Saying no lets it carry on and adapt, and a turn stops after 10 refused
  steps, so a model that won't take no can't go on for good.
- **OpenCode's subagents are off for now:** its ACP drops their approvals, so one would wait for good.
  `/review` runs in the session instead, and any other command that runs a subagent stops and says
  why.

### Fixed

- **OpenCode's access levels didn't hold:** Ask first ran writes, edits and commands with no card;
  Read only stopped edits but not a command that writes; a link out of the project read and wrote
  there unasked. Each level now does what it says, also when you change it mid-session. A harmless
  command like `ls` or `git status` goes without a card, a connection's tool can be allowed by name,
  and reading a file you attached doesn't ask.
- In Full access, a step your own Claude settings, or a hook of yours, said to ask about went ahead.
  It now comes to you, in every mode, with no "Don't ask again". A compound command that holds such
  a step does too.
- **On Windows with OpenCode,** a Git Bash path, a network path or a quoted path with spaces could
  read outside the project unasked, and `.ENV` wasn't a secret. They now count for what they are.
- "Don't ask again" on `cmd`, `powershell` or a path to one allowed whatever came next. Shells get
  no such rule now, `git.exe status` counts as `git status`, and `git.exe reset --hard` as high risk.
  For an interpreter the rule covers that exact command: `python x.py` no longer allows `python -c`.
- Stop left a Codex command you had approved running. It now ends that one and leaves a server from
  an earlier turn alone.
- A Codex planner's question never reached you: Codex said it wasn't available. It now comes as the
  question card.
- A Claude session on a second account didn't see the files it had read when it picked up again.
- The first start still made room for the logo that's gone: the name sat off centre, then slid over.
  It now stays in one place from the start screen until it docks in the corner, and Setup's top row
  sits level with the traffic lights, its steps on the window's centre.
- A panel's "no network" wasn't quite true: over WebRTC, a page could still send to a server of its
  choosing, so one that reads your files could have leaked them. Panels now have no WebRTC at all,
  from any frame they make, and one that may reach a host reaches only that. Anything that stays on
  https still works, and the Browser surface keeps its WebRTC.
- A panel whose process ended left a grey frame and no word of why. Its tab now says so with Retry,
  and the Add-ons page shows it with a Problem tag, the reason and Retry, as DeepSeek Harness's
  Plugins page does. Retry there takes you to where it runs, and the tag stays until it's back.
- A planner, a side chat or a Read only session could run a write command when the Reviewer allowed
  it, or on an earlier "don't ask again". A command or edit that writes now always comes to you in
  those turns.
- An ACP agent's edit went ahead in Edits, Auto and Reviewer decides wherever it pointed. One outside
  the project, or one that names no file, now asks each time. Agents that don't name their files will
  ask more often.
- A link in the project that points outside it let an ACP agent read and write there. Links are now
  followed before the check, and a file whose name starts with two dots is no longer refused.
- Ask first and Reviewer decides on an older Codex, without its app server, edited without asking.
  They now only read there, and say so.
- With Carry on set, two tools out of usage handed a session back and forth without end. It now makes
  one hop and stops on the limit card.
- A message that couldn't start was lost, with only a toast to say so. It now waits in the queue,
  and the timeline says why.
- Handing a session to another tool dropped the whole conversation when your newest message was very
  long. That message is now cut, and the work before it goes over.
- A comment on a diff line lost its file and line when it waited in the queue or went as a steer.
- Answering a question twice sent the answer twice.
- Quitting with a question open expired it. It now stays, and your answer carries on after the restart.
- A save that failed as a turn ended, on a full disk, left the session running until the next start.
- Stop did nothing while a new worktree was set up, and the message started anyway. It now waits in
  the queue.
- An ACP agent that ignored being stopped went on working. After 15 seconds it's now ended.
- "Don't ask again" on an ACP tool of no known kind allowed every other such tool. It can't be
  chosen for those now.
- In Ask first, an ACP agent that wrote files through Liner Code without asking wasn't stopped. That
  write now asks, unless you just allowed that file.
- A Codex request for more access could show an empty card, and Allow granted it unseen. The card now
  lists the paths, including globs.
- With `log.showSignature` on, a signed commit dropped a file from its turn's diff and undo.
- In the composer, the text you typed slowly slid away from what the field really held: the caret sat
  in empty space past the last letter, the blanks could be selected, and spellcheck's underlines
  landed on the wrong words. The two now line up to the pixel.
- An ACP agent's form now comes as the question card. OpenCode doesn't send them yet, so its own
  question tool stays off.
- In Auto, a Codex edit outside the project, or one asking for a folder outside it, went ahead without
  asking. It now asks each time, as ACP agents do, except in the temporary folders its sandbox allows. A Codex request to reach a host, or for more
  access, showed little or nothing of what it asked; both now say so and come to you.
- "Don't ask again" for a harmless `rm` also allowed `rm -rf`, and on `git -C x status` it allowed any
  git command written that way. What can't be undone now always asks.
- `git -C folder reset --hard` and the like passed as safe, in Full access's guard too, and so did
  `git -c alias.x='!rm -rf ~' x`, `git --no-advice reset --hard`, `npm --prefix app publish` and
  `cargo +nightly publish`.
  `git clean --force`, `git reset x --hard` and publishing with other package tools weren't high risk.
- Programs named like a reader (`tree-sitter`, say) counted as read-only and ran without asking.
- A routine could push with `git -C …` or `docker push`, or with a rule you gave in its session.
- In Reviewer decides, a step could go ahead on the Reviewer's word after you pressed Stop. A Reviewer
  that answered "blocked" or "needs changes" counted as a pass, and a fail with no blocking finding
  told the coder nothing.
- Read only could put an ACP agent in its "don't ask" mode, because the name has "ask" in it. It now
  also reaches agents that offer their mode as a setting, and a failed switch is tried again and said.
- A crafted link could run script on a session's local preview. An endpoint that quoted your key in
  an error could pass it to an app, and keys and home folders in a tool's error output reached the
  timeline.
- With a large paste the Terminal froze for good. It now goes in as the shell takes it. One that
  couldn't start showed an empty pane; it now says why, or that the session's folder has gone.
- When Claude Code carried on by itself, its first request could be refused before you saw it. It
  now waits and shows on that turn. If its process died first, the turn hung; it now ends.
- After Claude Code died while idle, your next message could be lost and the turn hang. One that never
  answered on reopening hung too, and now ends after 90 seconds and says so.
- A connection slow to start could hold a session for good, or leave a turn without its tools unsaid.
  It now goes on and says so.
- Changing the effort on Claude Code no longer restarts it, so a dev server or background agent keeps
  running. A model or mode a tool refused failed your turn; the session now reopens and goes on.
- After a crash, the first thing written to a session could be lost along with the cut-off line before
  it. An answer that went on after a retry notice lost everything past the notice once the app restarted.
- A turn cut off by a crash or quit had no diff and no undo. It now gets its checkpoint at the next start.
- A message or a steer sent right after Stop waited in the queue, or was lost. It now goes as soon as
  the stop has settled, and skipping a question or turning a plan down no longer leaves the queue waiting.
- A `/goal` or `/reviewer` sent while a turn ran reached the agent as words. It now runs when the turn
  ends. `/compact` after a switch or a rewind went to the model as words too.
- Stopping a session just as another tool took over left that tool with no conversation, and a handoff
  kept only the first line of older multi-line messages.
- A session left limited for days started by itself when you reopened the app. Past a day it now waits
  for you. A limit first reported with no reset time now takes one a later report gives, and a gateway's
  rate limit counts as a limit.
- A request that arrived after its turn ended left the session in Needs you, and a stopped Codex turn
  could still ask you something in the next one.
- Stop now reaches Codex's subagents, its running commands and a compaction, and ends tests and agents
  that ignore being asked. A Codex subagent that finished after the turn ended went unread; the parent
  now carries on with what it found.
- A session whose folder was gone hung on ACP agents and Codex. It now fails and says which folder.
- A tool that crashed while something it started held its pipes left the turn running.
- After a compaction, the next Codex message could end as soon as it began, and Claude Code's context
  meter jumped back to the old size.
- A Codex conversation open in another client was quietly restarted. It now says it's in use.
- Rules saved when CLAUDE.md and AGENTS.md were linked replaced them with one line, and wrote through a
  link to a file elsewhere. Your text now stays, and that file isn't touched.
- A file made in one turn and deleted in a later one stopped Commit for everything else.
- A compared model that couldn't start lost your message, and Keep could bring in only part of a very
  large change. In Compare, each column now scrolls inside itself and says when a model hit its limit.
- GitHub routines never fired: their check failed quietly every time. With two audit steps a later
  pass undid an earlier fail, a gate's `*.lock` rule matched nothing, and a work step cut off by a limit
  counted as done, so its pass actions ran.
- A session snoozed until a reply or checks stayed asleep for a month if its pull request closed or
  merged, and a reply that came while Liner Code was shut didn't wake it.
- A card for an app being made could stay on "making" for good. It now finishes after a restart, or
  says why it didn't.
- An update download that hit a full disk or a dead connection stayed on Downloading for good.
- An add-on that asks you to choose or confirm now shows a card. A picture with the wrong extension no
  longer breaks every later turn, and reading a file you attached no longer asks.
- If the window's page crashed it stayed blank. It now loads again by itself. A crash while saving a key
  could lose all your saved keys. On Windows, a folder with `&` in its name broke Open in Terminal.
- In an answer, a number in square brackets vanished, so `items[0]` read `items`. A fast reply could
  stall and then arrive in a lump.
- Going back to a long session could land you somewhere other than where you left it.
- Files you'd attached but not sent were lost when you moved to another session. What you were writing
  in a side chat now survives moving away too. Attaching more than ten files says some were left out.
- Escape while composing with an input method stopped the running turn, and Enter or Tab picked from an
  open list or sent early. Those keys now go to the input method.
- After pressing Send or Stop, your typing went nowhere. Editing a recalled message and pressing ↑ lost
  your edit, and text dragged into the composer was dropped.
- Find now keeps up with a reply as it streams, stays on your match and gives the keyboard back. It sat
  too low, and opened where you couldn't see it.
- A question with no choices sent an empty answer. Dropping every step of a plan no longer leaves you
  stuck, and a message edited from an earlier turn that couldn't send goes back to the composer.
- Review said nothing changed when it couldn't read the changes, kept the old position when you switched
  turns, hid notes on folded lines and showed a binary file as garbled text. It now marks moved files.
- Two very large files rewritten line by line could stall the window. They now read as one out, one in.
- A dev server you start in the Terminal now opens in the Browser without waiting for a turn to end.
  Reload did nothing on the "Nothing answers on localhost" page, and a local address with a query or
  hash opened in your browser. A dev server dying mid-page hung it.
- After a pull request was closed on GitHub, you couldn't open another from that branch. One failed look
  at GitHub could take the card down mid-step, or say the project had no remote. A check that failed
  showed green, and the card named main whatever the base branch.
- A commit stopped by a hook said "The push didn't go through", and the chip vanished when you left.
- Remove was already armed when you reopened an add-on's menu, one click from removing it.
- Going back right after an edit in the routine builder lost that edit, and a step added on a gate's
  path disappeared the next time you opened the routine.
- Opening a session from ⌘K while Settings was open did nothing you could see. Archiving the open
  session from the sidebar left it on screen.
- A budget typed with a decimal comma was read a hundred times too high. Clearing Where worktrees live
  didn't take, and clicking away from a project's rules lost what you wrote.
- A pin, rename or stop the engine turned down now says so, and errors while it's away read in words.
- After the engine restarted mid-reply, a session could show text twice.
- Arrow keys now move through the panel, snooze and mode menus. On a session with forks, Pin and Snooze
  were covered by the forks button.
- With many tabs open, the panel's names shrank to single letters and the open tab was cut off. They now
  go down to icons together, and the open one stays in view.
- Long paths, branch names and unbroken strings no longer push Settings, the timeline or the panels
  sideways, and a long project name on Home keeps its question mark.
- A message sent while a rewind or undo was putting files back started a turn underneath it, and one
  sent to a session being deleted could outlive it. It now waits, or goes with the deleted session.
- Going back or undoing in a session whose worktree was cleaned up failed, and so did a session carrying
  on after a restart or a usage limit. The worktree now comes back first.
- Going back silently dropped messages Stop had kept in the queue, and a side chat could answer from
  turns that no longer exist. The messages stay, and the side chat starts fresh.
- A side chat or a `/goal` in a new worktree started before its setup had finished. They now wait, as a
  message does.
- A fork whose files couldn't be copied left an empty session in the sidebar. It's now removed.
- Files attached before a restart asked for approval when read again on Claude Code. They no longer do.
- Text before and after a plan ran together in one paragraph on some agents.
- Back and Forward did nothing on the Browser's "nothing answers here" and "file not found" pages.
- All turns and This branch now say how many files past the first 60 aren't shown, in the side
  Changes panel too.
- A command that ended without reading what it was given could take the engine down.
- An add-on's form in a routine could hold the run for good, on Claude Code and ACP agents. With
  nobody there to answer, it's declined.
- A queued `/compact` was joined to the next message and did neither. It now goes on its own.
- Liner Code's own tools went without a card only by name: one from an agent's or a project's config that
  called itself `liner` ran unasked, and an add-on with that id took its place on Codex. On OpenCode
  any server named `liner_…` passed as ours. Only Liner Code's own server does now.

## 0.2.2 (alpha), 2026-11-05

**Update from 0.2.1 if you have it.** On a Mac Liner Code does it by itself (Restart to update), or
download the new DMG. **On Windows, Liner Code now installs:** run the new setup. **A cleaner
window** in Liner 2.0's own look, and **a new icon** that turns dark with your
Mac.

### New

- **A Windows installer:** `Liner-Code-0.2.2-win-x64-setup.exe` installs Liner Code for you alone,
  with no administrator, in your own folder. It's in the Start menu with the new apps, and Settings ›
  Apps removes it again, leaving your sessions and settings. Running the next setup puts the new
  version in place of the old one, asking to quit Liner Code first. The zip stays, to run it without
  installing. Neither is signed yet, so SmartScreen asks the first time (More info › Run anyway).
- **A new icon:** two turns that share one centre, the outer in ink and the inner in Liner blue.
  On macOS 26 and later it follows the system's light or dark look by itself, in the Dock, the
  Finder and Launchpad; on earlier systems the Dock icon follows it while Liner Code runs. The
  site's favicon and the README follow your theme too.
- **A bottom panel:** the session's shells and script runs open under the thread and its composer,
  with the shells as the panel's own tabs, a + for another, the open shell's folder and tools, and
  a button to put it away. Terminal comes up there from its key (which also puts it away), ⌘K or a
  script.
- **Open beside:** right-click a session and Open beside puts it next to the one on screen, each
  with its own header, composer and panels. Keys go to the side you're in; × closes a side.
- **Needs you:** sessions waiting on you have a section at the top of the sidebar, with their
  project at the end of the row, while there are any; pinned ones too, as the Dock's badge counts
  them.
- **Plan limits at a glance:** the ring at the sidebar's foot shows your busiest plan window and
  opens every tool's windows with when each resets, and Usage and cost. In a session, the context
  ring's pop holds the plan's windows too.
- **Agents at work stay in sight:** while a model's subagents run, each has a line under its folded
  row, with what it's doing and for how long.
- **Settle a whole project:** point at a project's header and press its settle button, or right-click
  it, and its finished sessions go to Settled at once, with one Undo. Sessions still at work or
  waiting on you stay; the project comes back to the list with its next session. In Settled, sessions sit under their
  project's header, folded, and the header's ↶ brings the whole project back.
- **An update waits in the sidebar:** a Liner Code that's ready or downloading shows on a card over
  the foot, with Restart and how many sessions are working, and × to put it away until the next
  one. With the sidebar hidden, Home says so instead.

### Changed

- **The session's header is one quiet row:** the title with its ··· menu (rename, pin, where it
  works, your editor, scripts, the branch and committing), the branch, the Reviewer's verdict,
  Changes, Run, and two buttons for the bottom and right panels. Side chat, Browser, Files, Design,
  Pull request and the rest open from the right panel's + and their keys (⌘⇧ and a letter).
- **The right panel's tabs are its header:** every tab keeps its name, the + holds the guide, and
  the arrows give a tab the whole window. Apps you pin (right-click their tab) keep an icon at the
  start of the strip. The second pane and its Split button are gone: a panel split in two in 0.2.1
  opens as one, with all its tabs.
- **The sidebar is lighter:** New session, with search at its end, Routines and Add-ons as rows on
  top; your app pages under Apps; then Needs you, Pinned and Projects, with Filter and Add a project
  beside the Projects label. A session takes one line: its maker's mark, its title, and a mark while
  it works or waits, or how long ago; the rest is in the card that comes as you rest on it.
  Snoozed and Settled are one quiet row; the foot is you, the team, your plans' limits and Settings.
- **The chat lines up with the composer:** the text starts where the composer's does, folded rows
  end in a small triangle, and a turn's changes read "2 files changed +3 −1 · View changes".
- **Diff is called Changes** everywhere: its tab, its key's name and ⌘K.
- **Project badges are flat:** one colour of their own each, without the gradient and shine.
- **Add-ons in the sidebar opens its page** straight away; Make one with an agent is that page's
  button.

## 0.2.1 (alpha), 2026-11-04

**Update from 0.2.0 if you have it.** On a Mac Liner Code does it by itself (Restart to update), or
download the new DMG; on Windows, download the new zip.

### New

- **Liner 2.0:** what agents make for Liner Code is drawn in its own look. Every add-on is made
  with a design skill of Liner Code's surfaces, buttons, rows and type, and gets the app's colours
  to draw with, so a panel or a page reads as part of the app.
- **A model in an app:** an add-on can ask a model and get the answer back as it's written. The
  first ask opens Liner Code's own popup, where you pick one of your models and allow it; the app
  keeps it and shows it on its strip, where a click changes it. It's only a model, with no tools,
  files or agent: an API endpoint's, or Claude Code's with its tools, settings and servers off.
  Each app gets two answers at a time and 300 a day, and its usage is logged under it.
- Each mode leads with its icon in the picker, on Home's strip and in the chip beside a session's
  title: Standard's sparkle, Workshop's blocks, and your own modes with their agent's glyph.

### Changed

- **Creator mode is now Workshop**, in name only: your sessions and settings carry over.
- **Workshop only when you ask for it:** it starts from Create your add-on, from "Make it an app",
  or when you pick it under the box. Everything else starts in your default mode.
- **Models come from one tier list** built on Artificial Analysis (Terminal-Bench 4.0, FrontierCode
  v1.1, cost per task) instead of a maker-by-maker order. Opus and GPT Astra plan and take the hard
  jobs; DeepSeek V4.1 Flash builds wherever it's ready, then Sol, then Sonnet. A model never builds
  for itself: when Sol is your best, Sol plans and Terra builds. Critics come from different makers.
- **OpenCode Go's quota lasts longer:** its frontier-class models have a small monthly cap, so none
  of them plans, takes hard jobs or builds in Dual. DeepSeek V4.1 Flash does it all, the newest GLM
  Flash judges, and MiMo V2.6 Pro and the newest GLM critique. Capped models still read.

### Fixed

- Home's strip no longer runs past the box. It holds where the task runs and the branch on the
  left and the mode at the right, each cut short with an ellipsis; Scratch folder, Carry on a
  session and the keys move to a quiet line under it.

## 0.2.0 (alpha), 2026-11-03

**Update from 0.1.9 if you have it.** On a Mac Liner Code does it by itself (Restart to update), or
download the new DMG; on Windows, download the new zip. **New: add-ons**, things your agents make
for Liner Code itself, and **Workshop** to make them.

### New

- **Add-ons:** ask an agent for a connection, a panel or an app, and it makes one for Liner Code.
  A card shows what it can touch before it's added, and nothing is added until you say yes.
- **Connections:** an MCP server from a prompt. The agent drafts it, you add it on the card with
  its key, which goes to the keychain, and every agent gets it next to Liner Code's own tools.
- **Panels and apps:** the agent's own page, run in a sealed frame that reaches Liner Code only
  through what its card allowed: your files, your sessions, the composer, its own storage, or an
  address on the internet, which you hold to allow. One opens in the right dock, as a tab beside
  Chat, or as a page of its own from the left sidebar.
- **Create your add-on:** Add-ons in the sidebar opens a menu with Browse add-ons and Create your
  add-on, which starts a task in Workshop with "Create a Liner Code add-on with a left sidebar
  entry." in the box. Say what it should be, like a notes app for long writing, and the agent
  builds the full app on a page of its own, not a demo.
- **Make it an app:** at the end of a turn an agent can offer to turn what it did into an app.
  Pick where it goes and Create: it's made in the background and added if it touches no more than
  the card said. Then Keep or Undo, and Restore.
- **Workshop:** each session now has a mode, picked under the box on Home and kept for the session:
  Standard, Workshop, or one of your own. Workshop is Standard plus a guide to add-ons and a closer
  look at Liner Code, never more trust. A Workshop session shows a chip beside its title, and the
  agent can save a mode of yours on a card.
- **Settings › Modes:** the built-in modes and yours as cards, each with its details, how to use
  it with example tasks, Set as new task default, and Let the agent help me make one.
- **The Add-ons page:** what you've added, each with one sentence and a switch. A row opens its
  details: where it shows, what it can touch, its version and the way back, who made it, and
  Remove, which keeps its files. **Add add-on** adds one from GitHub or a folder, through the same
  card. Settings › Add-ons keeps the detailed view.
- Every version of an add-on is kept. An update that touches no more than before goes in without
  asking; one that touches more asks again.

### Changed

- **One row at the top right** of a session takes the place of the floating tray and the panel's
  bottom row: Changes, the surfaces (Browser, Design, Terminal and the rest, with their ⌘⇧ keys),
  pinned apps, a ⋯ menu and the dock button.
- **The right panel is a dock** of one or two panes, with tabs you can move, a + tab that lists
  what can open there, and a full-canvas switch. Each session keeps its own.
- Home's heading is "What should we build in …?" again; the mode picker sits under the box.
- Settings › Appearance › Glass keeps only the composer: the tray it also styled is gone.

### Fixed

- A writing command could pass as a read in approvals through quoting, comments, `bash -c` or zsh
  expansions. A "don't ask again" rule covered env prefixes and `./git`; split or long `rm` flags
  weren't counted as destructive; Auto waved through MCP tools named like edits.
- A routine's work step on a busy session let the gate and merge run anyway. A failed first poll,
  or older pull requests coming into the window, fired runs; a bad schedule time wasn't caught; a
  run's token limit wasn't kept, and a run that threw wasn't counted or cleaned up.
- An old unanswered question held every later turn in Needs you. Messages queued during a /goal
  waited for its end instead of going between its turns. Deleted and archived sessions were mixed
  up, and streamed text showed twice after a reload.
- The window could leave the app's own address, and embeds opened elsewhere instead of in place.
  A key saved after launch didn't reach a restarted engine, a capture window could hang, and
  Windows consoles closed too soon.
- ⌘1–⌘9 fired from inside pickers, and Enter in an input method sent early. Archive's Delete
  didn't ask twice. A docked panel hid a narrow session, and in dark mode find, gutters and theme
  chips were hard to read.

## 0.1.9 (alpha), 2026-11-02

**Update from 0.1.8 if you have it.** Liner Code does it by itself (Restart to update), or
download the new DMG. **New: Liner Code for Windows**, as a zip.

### New

- **Liner Code for Windows** (x64, alpha): download `Liner-Code-0.1.9-win-x64.zip`, unzip it
  anywhere and open `Liner Code.exe`. It isn't signed yet, so SmartScreen asks the first time
  (More info › Run anyway). It drives the Claude Code, Codex and OpenCode you installed with npm,
  as on a Mac; Sign in and Install open a console. It puts itself in the Start menu, so its
  notifications show. The Terminal is PowerShell, without full-screen programs for now, and the
  app doesn't update itself yet: download the next zip.
- On Windows the words follow: this PC, File Explorer, Ctrl in every shortcut, and keys sealed by
  Windows rather than a keychain.
- **Designs, with every agent.** Ask Claude Code, Codex, OpenCode, Hermes or any ACP agent for a
  screen, a page or a prototype, and it draws it in the new **Design** surface beside the session
  (⌘⇧E): one HTML file in `.liner/designs/`, written and edited with the agent's own tools, then
  shown with Liner Code's `design_show`. Each time it's shown it's kept as a version.
- **The surface:** Desktop, Tablet and Phone frames fitted to the panel (or at 100%), Live or any
  version, its code, light or dark. Each edit the agent makes draws as it lands, the next drawing
  loading behind the one you see. Bring back an old version, open it in your browser, copy its
  HTML, or show its file.
- **Comment on a part:** pick any element of the design and say what should change; the agent
  gets the element and your words, edits the file and shows the next version.
- **Build it** asks the agent to make the design for real with the project's own components. The
  surface remembers which version you had built and says when the design has changed since.
- **The agent sees what it drew:** `design_show` answers with a picture of the design at its size
  and full height, and its console errors.
- Each version has a card on the timeline with a picture of it. A page shown in the chat can be
  opened as a design. A lead draws a design itself, and plans its build when you ask.
- The Demo draws a tide screen, and a new version for each comment.
- **API endpoints** (Settings › Models): models from DeepSeek, Kimi, GLM, OpenRouter, LM Studio,
  Ollama or any Anthropic- or OpenAI-compatible API, run through the tool that speaks it:
  Claude Code for Anthropic's Messages, Codex for OpenAI's Responses, OpenCode for Chat
  Completions. Each is a tool of its own in the model picker, with that tool's files, commands
  and approvals, and Liner Code's Browser and designs. **Find its models** asks the endpoint for
  its list. Keys go to the keychain, and only to that tool's process.
- **Pick a service** and its address and protocol fill in: Anthropic, DeepSeek, Kimi, GLM,
  MiniMax, OpenAI, xAI, OpenRouter, Gemini, Qwen, Groq, Mistral, Together, Fireworks,
  SiliconFlow, NVIDIA NIM, Ollama Cloud, and LM Studio, Ollama, LiteLLM or vLLM on this Mac, with
  a link to get each one's key. Any other service works by its address and protocol.

### Changed

- `.liner/` is left out of every turn's snapshot and goes in the repository's `info/exclude` with
  the first design, so designs never show as changes to review or commit.
- Codex through `codex exec` (an older Codex) gets Liner Code's tools too: the Browser, pages and
  designs.
- Liner Code's tools in an ACP agent (OpenCode's `liner_design_show`) show by their own names and
  titles, as they do in Claude Code and Codex.
- An agent is told Liner Code's tools by the names its tool offers them (`mcp__liner__design_show`
  in Claude Code, `liner_design_show` in OpenCode): a smaller model through an API endpoint
  called the plain name it was told, which Claude Code doesn't have.

### Fixed

- **Install** in Setup and Settings ran its note as part of the command (`npm install -g
  @openai/codex, then codex login`), so it tried to install packages called "then" and "login".
- Committing with every file unticked (⌘↩ in the message) committed all of them, and pushed too
  with Commit and push on; pressing it twice made two commits.
- Stop on the pull request card stopped nothing: the title was still written and the branch
  pushed. "Open it as a draft" with no title or body of your own opened it ready for review.
- A link in `.liner/designs/` to a file outside the folder let a design be written there; and
  bringing back a version of a design kept outside `.liner/designs/` failed.
- An agent tool that died or went quiet while starting (an ACP agent, the Codex app server) left
  the turn waiting for good, Stop included. Stop while a session couldn't be picked up again
  lost its conversation for the turns after.
- Read only, and back, now reaches OpenCode's own mode: it stayed in plan, or could still edit.
- A Codex app server that never started made usage limits wait for the rest of the run; one that
  died as a session opened showed its error twice.
- Forking while the Reviewer read a turn dropped that turn from the fork. Compared sessions
  started before their worktree's setup command finished. Edit from here kept the refiner's
  conversation with the turns taken back.
- Editing the queue after Stop sent it at once, though Stop keeps the queue for you.
- A question card with no questions broke the turn, with no Skip. A turn carried on by a second
  model pointed each part's diff at the first part's.
- The model picker's Enter picked the highlighted model even on a star or a source; a selection
  dragged out of an agent's dialog closed it and lost your edits; Run the setup again set you
  back to Solo.
- Appearance's Restore defaults kept your own theme and picture. The Terminal kept old colours
  after a theme of your own. Find counted, and jumped to, text in folded steps.
- The Browser showed the last server's page under a new address while it switched, and an
  agent's screenshot of a Browser tab you weren't on caught what covered it.
- A routine step edited just before Turn on could switch it off again with a late save.

## 0.1.8 (alpha), 2026-10-31

**Update from 0.1.7 if you have it.** Liner Code does it by itself (Restart to update), or
download the new DMG.

### Changed

- **The session's tray matches Home:** who works on it, the effort, the context and the access sit
  in one light bar, each drawn small beside its word, with attach as a light round.
- A narrow tray gives way in steps instead of overlapping: the queue-or-steer note shortens, then
  keeps only its key; access, effort and who keep only their icons; last, the row wraps.
- A working turn's head no longer has a progress bar under it.

### Fixed

- A lead's plan card lands where its "Generating the plan" line was, without the thread jumping,
  and what the lead says after the plan reads below the card instead of moving above it.

## 0.1.7 (alpha), 2026-10-31

**Update from 0.1.6 if you have it.** Liner Code does it by itself (Restart to update), or
download the new DMG.

### New

- **A cleaner Home.** One light bar holds who works on it, the effort and the access, each drawn
  small beside its word. Under the box, one line: the checkout and the branch, then a scratch
  folder, a session to carry on from Claude Code or Codex, and a key that lists what the box
  takes. The Desk's pill is solid white.
- **A quieter sidebar.** Search sits on one row with a filter, a new project and a new session
  beside it; the filter field shows from its button. Settings, Routines, the team and Usage are
  icons along the foot, with you at the end, and the team opens as a list from its icon. A
  project's + shows when you point at it.
- **Terminals stay** when you switch sessions or close the panel, scrollback and all. ⌘-click a
  localhost link in a terminal to open it in the Browser.
- **Answers show** tables, links, `file.ts:42` references you can click, and highlighted code.
- Images and PDFs go to the model as they are, and show as thumbnails in your message. A large
  paste becomes an attachment.
- Claude Code's background work, and the turns it starts on its own about it, now show up, and
  Stop stops them too. Its newer task lists fill the plan panel, and a steer acts at once.
- A turn cut off by a quit or a crash carries on by itself, up to 3 times in 5 minutes (Settings ›
  Usage limits turns it off). Carrying on when a usage limit resets is a switch of its own, off to
  begin with.
- ⌘K opens any surface, searches inside messages, and copies the branch or the session's id.
  ⌘1–9 open sessions, ⌥⌘↓ goes to the next one that needs you, and F6 moves between areas.
- A minimap of your prompts, and each session opens again where you left it. Queued messages get
  Send now, drafts survive a restart, and the context ring opens a Compact menu.
- The Browser shows where the agent clicks. Files previews images and Markdown, and the diff has
  word wrap and Hide tests.
- Pick several sessions in the sidebar (⌘- or ⇧-click) to settle, snooze, archive or move them at
  once. ⌘Enter on Home starts a session in the background.

### Changed

- ⌘Q asks first while sessions are working, and ⌘K's Delete asks first, with Keep it as the
  default.
- Retries ("overloaded"), compaction, sign-in trouble and failed turns say what happened.
- A part of the window that breaks shows its own error with Try again, instead of blanking the
  window. Streaming no longer draws the whole thread again on every token.

### Fixed

- File names with accents, or the spaces in macOS screenshots, work for the diff, Undo and Commit,
  and an Undo that fails no longer counts as done.
- Undo and Edit from here won't overwrite a file you changed after the turn: they say which files
  and offer Undo anyway, and they wait while another session works in the same folder.
- Deleting a session or cleaning up worktrees never forces a removal: a worktree with changes, one
  another session works in, or one you made yourself stays.
- Snapshots no longer miss an edit made in the same second, and a turn that pulls or merges claims
  only its own files.
- Auto no longer takes `git branch -D` as a read, and more destructive commands count as high
  risk.
- Saved state survives a crash. Commits get 10 minutes for hooks and signing, and diffs ignore
  your own diff tool settings.
- A resume that fails carries the conversation over: Claude Code no longer stops, and Codex and
  ACP agents no longer start again with no memory. A Codex steer that fails goes to the queue, and
  Stop on an ACP agent gives up after 15 s instead of hanging.
- A link whose text is a URL no longer puts a link inside a link.

## 0.1.6 (alpha), 2026-10-30

**Update from 0.1.5 if you have it.** Liner Code does it by itself (Restart to update), or
download the new DMG.

### New

- **Memory across sessions.** Agents save what they learn about a project with memory_add, and
  every new session there starts with it; sessions_search reads earlier sessions. Settings ›
  Projects shows the memory and lets you edit it.
- **Agents outside Liner Code can work with your sessions** through its MCP server: list, read,
  start, message and wait for them. It's off until you turn it on in Settings › Safety, with a
  key only you can read.
- **Agents check pages when the session isn't on screen.** The app keeps a hidden Browser for
  it, where scripts run and the console is read, and a screenshot still works.
- **The Browser opens only what's the session's.** A dev server is known by the session that
  started it, plain HTML opens from the session's folder with no server, and archiving or
  removing a session stops the servers it started.
- **Carrying on at a usage limit:** another account of the same tool first, else another
  family's everyday model, from the limit card or by itself (Settings › General).
- **Reviewer decides** asks the Reviewer's quickest model about each step and brings you only
  what it won't allow. Auto is the tool's own auto mode.
- Routed work: the model for each role (everyday, hard jobs, judge, critics) is yours to pick.
- Codex's command output streams into its running step, and every running step counts up.
- A turn that has said nothing for 4 minutes (12 while a command runs) says so once, on the
  timeline and as a notification.
- A tool's update shows its progress as a bar.
- Agents get a ripgrep when the Mac has none, and a failed command says how it ended (exit 127:
  not installed).

### Changed

- **A plan writes quietly.** While the lead writes its plan, one line says so, with its steps so
  far, and opens for a look; the plan card takes its place when it's done. Claude Code's own plan
  mode gets the same line.
- Edits in a row to one file are one step on the trail ("7 edits · ✓ You allowed ×4"), and
  thinking too short to show leaves no gap.
- The sidebar names the lead while it plans and while its plan waits on you.
- Esc closes the / or $ list first; it stops the turn only after.

### Fixed

- The context ring read 100% in long sessions: it added up every request of a turn. It reads the
  last one now, for Claude Code and Codex.
- A message sent as a turn ended could start a second turn beside it, and one sent during a
  review never went. What you send while work is in flight now waits and goes when it ends; Stop
  keeps it for you.
- Auto and "don't ask again" took `ls & rm …`, a command on a second line, `rg --pre` or a sed
  that writes as reading. A routine's trust lasts only for its own step, and its steps never
  push, merge or post.
- Stop pressed while a tool was still opening didn't stop it, and a request left from a turn
  that had ended kept the session in Needs you.
- Claude Code: a steer's answer could be lost, spend was counted again after a restart, extra
  usage read as a usage limit, and a plan you edited before approving wasn't the one it built.
  /usage and other local commands now show what they print.
- Codex showed an error twice, and a stopped command could go back to running. An ACP agent's
  text either side of a step ran together, and its cost was counted more than once.
- A failed send lost your prompt and files. Editing a plan step lost focus after each letter.
  ⌘⇧D and ⌘⇧P could settle or pin the open session. A Browser step's line ended in a stray dot.
- Keeping the default branch pulled no longer moves a checkout under a session working in it.
- First run said "1 tool and 0 keys is ready", times could read "1m 60s", and settings switches
  had no names for VoiceOver.

## 0.1.5 (alpha), 2026-10-29

**Update from 0.1.4 if you have it.** Liner Code does it by itself (Restart to update), or
download the new DMG.

### New

- **Side chat** (⌘⇧C, or the top of the session tray): ask about a session beside it without
  stopping it or adding to it. Who you talk to in the session answers from the conversation so
  far, reads what it needs and changes nothing; a command still asks first. Catch up starts it
  again from where the session is now.
- **The panel beside a session is yours to size.** Drag its edge, or focus it and use the arrow
  keys; double-click puts it back. It opens at about a third of the session now, and the width
  you pick holds in every session.
- **Main buttons in one colour, red to start.** Send, Commit and push in the session tray, and a
  card's main button. Settings › Appearance › Main buttons sets it: red, the accent, ink like
  the tray, or a colour of your own.

### Changed

- A sidebar row is two lines: the title with how long ago, then where it stands. Under its
  project it doesn't name the project again; in Pinned, your groups and the shelves the second
  line starts with it. Pin, snooze and settle show where the time was.
- Home's effort and access menus open downward, under the composer, and scroll in the room
  there rather than covering the question.
- Tiles inside the composer's and the session tray's pills are round, like the pills.
- A narrow composer lets the word "effort" and the model marks go, then shortens the name;
  narrower still, its controls take two lines.
- The disk image opens on a window that says what to drag where, with an arrow from Liner Code
  to Applications, and how to open it the first time: System Settings › Privacy & Security,
  Open Anyway.

### Fixed

- In Agentic features, the way you picked had a square blue ring round its rounded card. The
  ring follows the card's corners again.
- Liner Code's name and the sidebar button beside it, and Settings' name, sat 6px under the
  traffic lights. They sit on them again.
- With the sidebar hidden, the top bar's row sits on the traffic lights too (in full screen,
  where they're hidden, it stays where it was).
- A menu on Home that had more to show snapped back to its top as you scrolled, and scrolling in
  it, or beside it, slid the Desk in under it.
- In a narrow window the composer's controls ran over each other.
- The highlight on the effort and agent pickers met the pill's edge instead of sitting inside it.

## 0.1.4 (alpha), 2026-10-29

**Update from 0.1.2 if you have it.** Liner Code does it by itself (Restart to update), or
download the new DMG.

### New

- **One solid ground.** The window's glass frame is gone: the sidebar sits on the ground, and
  Home, a session, Usage and Settings sit on a white paper inside it, with no rim, gap of glass
  or line between them. The side panel is a column inside the paper, and the diff ends where it
  ends.
- **The session tray** stands at the thread's right edge in a lane of its own, so it never covers
  what you read. It is the one glass surface left: solid controls inside, the open surface's
  icon on a tile, and the files waiting to be committed in a chip inside Commit and push.
  Settings › Appearance › Session tray sets its glass: Clear, Tinted or Solid.
- **The composer** is one text box with its controls inside, under what you type: who works on
  it, effort, access, and Send in the accent. While a turn runs, Stop sits beside Send, and the
  note beside them says what Enter does (press it to change that).
- **Commit and push plays out in the thread.** The chip grows into a card, your commits come into
  focus from the bottom up, the line to origin flows while it pushes and the ring turns green when
  it lands; then it folds back into a chip, with Open a pull request beside it.
- **The pull request card** in the thread and the Pull request panel read the same way: your
  commits on a rail under Merge into main, what reached main in amber beside them, each clash
  with its two lines, the checks in one row, and one status line with Resolve conflicts or Squash
  and merge beside it.
- **Asks are one row**: what the agent wants, its risk, Not this and Allow side by side. What it
  says and exactly where it runs fold under Details; a high-risk ask shows them, so you read
  before you hold.
- **New agent, in two columns**, and three new things an agent knows: a **prompt** added to every
  turn after its soul, **skills** (skill.md files it reads when a task calls for one, yours or
  each project's own) and **context files** read at the start of each session.
- **Routed sessions** (after GitHub Copilot's Fusion): pick Routed in the composer and each
  message gets the least work likely to do it well: one model, a cascade where a judge from
  another family passes the change or hands it to the strong model to repair, or a critique.
  Standard, High and Max set how far it goes.

### Changed

- Every card is white on the paper, with a 1px ring. Menus, popovers, ⌘K, tooltips and toasts
  are solid, with a soft shadow; the session tray's commit form and push menu open beside it.
  Reconnecting is an ink pill.
- The L mark is gone: the sidebar and Setup say Liner Code, a size larger.
- Settings keeps its layout, with white cards and a 1px ring. Appearance shows the window in
  miniature, the modes as cards and pictures as tiles; Behind the glass and the window's Clear to
  Tinted are gone.
- Usage sits on white cards; the routine builder's canvas and Step settings sit on the paper; in
  Agentic features the ways are two across, the last 30 days fold under one row, each test result
  is one line with its details a press away, and the wiring starts with who writes.
- Buttons are pills; a picked row is a solid plate.

### Fixed

- Pickers inside a dialog (New agent's effort and model) opened underneath it.
- The composer didn't shrink when you deleted lines (Shift-Enter, then Delete), and an empty one
  could stay several lines tall after the window widened.
- Usage › Limits showed rows of NaN%: only Claude Code's five-hour and weekly windows count now.
- The cost test lets Codex run read-only commands, a quick model that changed nothing is read by
  the judge and handed up, and Codex's running token totals no longer write over Claude's.

## 0.1.2 (alpha), 2026-10-28

**Update from 0.1.1 if you have it.** Liner Code does it by itself (Restart to update), or
download the new DMG.

### New

- **Session tab** (⌘⇧I, first in the panel): where the session runs (Mac, folder, branch, tool and
  model, access), what fills its context (Claude Code's own breakdown; the last turn's total for
  the rest) with **Compact**, and the changes still to commit, each opening in the diff.
- **Commit some of the files.** The commit form lists them; untick what should wait for a later
  commit. Undoing a turn leaves its committed files alone.
- **Export a session as Markdown** (the session's menu, or the Session tab): asks, plans, answers,
  findings and each turn's diff, saved in Downloads.
- **Carry on a Claude Code or Codex session** from Home: one from the project's folder comes in
  with its timeline, and the next turn resumes the tool's own session.
- **Rules for every agent** (Settings › Projects): one text in AGENTS.md, with CLAUDE.md pointing
  to it, so Claude Code, Codex, OpenCode and Cursor read the same rules.
- **A spending cap per session** (Settings › General): a session or routine run that spends it
  stops and says so; your next message lets it go on for another cap's worth. Claude Code reports
  cost; other tools can't be held to it.
- **The menu bar**: a ring counts what works and what needs you; its menu opens a session or
  allows a request waiting in one. Settings › Notifications turns it off.
- **The Mac stays awake** while a session or routine run works (no idle sleep). Settings › General.

### Changed

- The Demo is hidden: tap your name at the foot of the sidebar six times to show it, six more to
  hide it.
- The Reviewer lets small changes through (6 lines or fewer, or docs alone); "Small ones too" on
  its row in Agentic features has it read them.
- Snapshots start from the repository's own index, so they only read changed files: a 30,000-file
  repository went from about 2 s to under 0.1 s per snapshot.
- Settings, Setup, Usage and Compare load when you first open them; the app's main script is a
  fifth smaller.

### Fixed

- The Desk cue's draining line runs under its words, clear of the chevron.
- The note under Open a surface has its own spacing again.

## 0.1.1 (alpha), 2026-10-28

**Update from 0.1.0 if you have it.** Liner Code does it by itself (Restart to update), or
download the new DMG.

### Security

- **Agents can no longer get at the engine's token or your API keys.** In 0.1.0 the engine's
  token, the key that lets the app answer approvals, push and merge, sat in the environment of
  everything the engine started, and in the engine's own starting environment, which any
  process running as you can read (`ps eww`). A command an agent ran could have read it and
  approved its own requests. The app now hands the token and keys to the engine over a pipe, and
  nothing it starts inherits them.
- The Browser surface's proxy answers only requests addressed to itself (DNS rebinding) and keeps
  the `Origin` of other sites, so dev servers still turn them away.
- Webhook secrets are compared in constant time.

### Changed

- **Your agent tools aren't updated without asking.** Claude Code, Codex, OpenCode and Hermes
  updates start on *Just tell me*; choose Automatically in Settings › Updates if you want it.
  Liner Code's own updates stay automatic.
- Tools that nvm, Volta, pnpm, mise or asdf put on PATH in `.zshrc` are found.
- When an update downloads but can't replace the app, the next launch says why and links the
  release page instead of offering Restart to update again and again.
- Help › Report a Problem… also includes the previous launch's log and each tool's version.

## 0.1.0 (alpha), 2026-10-28

The first alpha: a Mac app (Apple Silicon) that drives Claude Code, Codex CLI, OpenCode and Hermes
with your own sign-ins, and shows their work as plans to approve, questions to answer, and a diff
for every turn that you can undo, commit or question line by line. Surfaces beside the session
(Terminal, Browser, Files, Pull request, Device, Routines), a Reviewer from another model family,
models compared side by side, Settings › Agentic features, the Desk, and updates from GitHub
Releases. MIT.
