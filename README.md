<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/icon-dark.png">
  <img src=".github/readme/icon.png" width="112" alt="Liner Code icon">
</picture>

# Liner Code

**Your coding agents, with a real app around them.**

Claude Code, Codex, OpenCode and Hermes on your desktop, with your own sign-ins:
plans you approve, a diff for every turn, a check from another maker, and a quicker model
beside the lead for the work it can hand over.

[![Release](https://img.shields.io/github/v/release/lynnarize/liner-code?include_prereleases&label=release&color=2f6fe4&style=flat-square)](https://github.com/lynnarize/liner-code/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/lynnarize/liner-code/total?color=1f9d55&style=flat-square)](https://github.com/lynnarize/liner-code/releases)
[![Status](https://img.shields.io/badge/status-beta-2f6fe4?style=flat-square)](CHANGELOG.md)
[![License](https://img.shields.io/github/license/lynnarize/liner-code?color=4a4f59&style=flat-square)](LICENSE)
<br>
[![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon-1b1d22?logo=apple&logoColor=white&style=flat-square)](#install-the-beta)
[![Windows](https://img.shields.io/badge/Windows-x64-1b1d22?logo=windows&logoColor=white&style=flat-square)](#install-the-beta)
[![Electron](https://img.shields.io/badge/Electron-47848f?logo=electron&logoColor=white&style=flat-square)](desktop/)
[![React 19](https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white&style=flat-square)](ui/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white&style=flat-square)](engine/)
[![Stars](https://img.shields.io/github/stars/lynnarize/liner-code?color=e2412f&style=flat-square)](https://github.com/lynnarize/liner-code/stargazers)

[![Download for macOS](https://img.shields.io/badge/Download_for_macOS-.dmg-e2412f?logo=apple&logoColor=white&style=for-the-badge)](https://github.com/lynnarize/liner-code/releases/latest)
&nbsp;
[![Download for Windows](https://img.shields.io/badge/Download_for_Windows-.exe-1b1d22?logo=windows&logoColor=white&style=for-the-badge)](https://github.com/lynnarize/liner-code/releases/latest)

[Install](#install-the-beta) · [Features](#features) · [How agents share the work](#how-agents-share-the-work) · [Designs](#designs) · [API endpoints](#api-endpoints) · [Run from source](#run-it-from-source) · [Changelog](CHANGELOG.md)

<br>

<img src=".github/readme/hero.webp" width="100%" alt="Liner Code 0.4.0: Run the coding agents you already pay for, above a light-mode window with its rail, the sessions list, a plan and agents at work">

<p align="center"><sub>Liner Code 0.4.0 · the coding agents you already pay for</sub></p>

</div>

## What it is

A desktop agent harness for macOS and Windows, on Electron. It drives the coding agents already on your
machine (Claude Code, Codex CLI, OpenCode, Hermes) with your own sign-ins, and shows their work
as GUI instead of a log: plans you approve, questions you answer, requests that wait as cards,
a diff for every turn that you can undo or commit or question line by line, a lead that can hand
bounded work to a quicker model beside it, a Reviewer from another model family, surfaces in a
panel beside the session (Changes, Files, Browser, Terminal, Design, Pull request, Device), models
compared side by side, and sessions that sort themselves by what they need from you. It's built from [Liner UI](https://linerui.sorafel.com), so it has Liner's look and motion:
a lit sheet on one soft ground, one accent, text that comes into
focus, springs that never overshoot.

<table>
  <tr>
    <td align="center"><b>Claude Code</b><br><sub>Agent SDK</sub></td>
    <td align="center"><b>Codex CLI</b><br><sub>app server</sub></td>
    <td align="center"><b>OpenCode</b><br><sub>local server</sub></td>
    <td align="center"><b>Hermes</b><br><sub>ACP</sub></td>
    <td align="center"><b>Cursor · Grok Build · Antigravity</b><br><sub>ACP, beta</sub></td>
    <td align="center"><b>API endpoints</b><br><sub>DeepSeek, Kimi, GLM, OpenRouter, Ollama…</sub></td>
  </tr>
</table>

## Install the beta

Liner Code is in **beta** (since 0.2.4): macOS 13 or later on Apple silicon, tried on macOS 27, and
Windows x64, still with rough edges. Download the latest release from
[GitHub Releases](https://github.com/lynnarize/liner-code/releases/latest). The Download buttons on
[linercode.dev](https://linercode.dev) open that same page. Pick the file whose name carries the
version:

- **macOS (Apple silicon):** `Liner-Code-<version>-mac-arm64.dmg`. Open it and drag Liner Code to
  Applications. `Liner-Code-<version>-mac-arm64.zip` is the same `Liner Code.app`, and it is the
  file a Mac downloads when it updates itself. Unzipping that and moving the app works too.
- **Windows (x64):** `Liner-Code-<version>-win-x64-setup.exe`. It installs for you alone, with no
  administrator, into your own folder, and puts Liner Code in the Start menu. Settings › Apps
  removes it, and leaves your sessions and settings. To run it without installing, unzip
  `Liner-Code-<version>-win-x64.zip` anywhere and open `Liner Code.exe` in the `Liner Code` folder.

A `.sha256` file sits beside each of those on the release.

**The builds aren't notarized or code-signed yet.** The Mac app is signed ad hoc, so macOS blocks
the first open. The Windows setup and the zip have no signature.

- **macOS:** open System Settings › Privacy & Security, press **Open Anyway** beside Liner Code,
  and confirm. Or, in Terminal: `xattr -dr com.apple.quarantine "/Applications/Liner Code.app"`.
- **Windows:** SmartScreen asks the first time: **More info › Run anyway**.

You need Git, and at least one of [Claude Code](https://code.claude.com),
[Codex CLI](https://github.com/openai/codex), [OpenCode](https://opencode.ai) or
[Hermes](https://github.com/nousresearch/hermes-agent) installed and signed in. Liner Code runs the
tool you already have and only asks it whether you're signed in. On a Mac, Git and Python come
with Apple's command line tools (the Terminal uses Python), and the first run says so if they're
missing: `xcode-select --install`. On Windows, `git` needs to be on your PATH. The first run also
asks for [ripgrep](https://github.com/BurntSushi/ripgrep) when an agent's search would have nothing
to run. You can press Start before a tool is ready. A session needs one of those four, signed in,
or an API key for Claude or Codex under Settings › Agent tools.

Liner Code starts in English and speaks Indonesian too: pick **Bahasa Indonesia** in the corner of the
first-time setup, or later in Settings › General › Language. Your bots then write to you in it as well,
until you write to them in another language.

**On a Mac it updates itself**, after you move it to Applications or another folder you can write.
Opened from the disk image, macOS keeps it in a temporary folder and the app asks you to move it
before it can replace itself. A few seconds after it opens, and every six hours, it reads this
repository's latest release, downloads `Liner-Code-<version>-mac-arm64.zip`, and checks the
SHA-256 the release gives for that zip (GitHub's own digest, or the `.sha256` file beside it). It
then checks the app inside: the bundle id, the version, and that the signature still holds.
**Restart to update** puts it in place, and so does quitting. The swap clears the quarantine
attribute on the app it installs. The published betas are signed ad hoc and carry no Apple Team
ID, so an update is checked for a signature that still holds and is not pinned to a developer. A
copy a developer has signed takes an update only from that same Team ID. Windows doesn't update
itself yet: run the next setup, which puts the new version in place of the old one. Settings ›
Maintenance has it on Automatic, and it can be Ask me or Never. The checks are written out under
[Updates](#updates).

On Windows the Terminal is PowerShell, without full-screen programs for now, and a computer for your
bots to live on, which Always on and your phone need, can only be added from a Mac. Building it from a
Mac: `npm run win` (it needs NSIS: `brew install makensis`).

Stuck? Open a [Discussion](https://github.com/lynnarize/liner-code/discussions). Q&A is for
something that won't start, Ideas for what it should do, and Early testers for how the beta feels.
**Help › Report a Problem…** makes a zip with the log and versions and opens an
[issue](https://github.com/lynnarize/liner-code/issues/new/choose).
To change the code, start at [CONTRIBUTING.md](CONTRIBUTING.md).

## Features

<table>
  <tr>
    <td width="33%" valign="top">
      <b>Lead + sidekick</b><br>
      <sub>The lead plans and hands bounded work to a quicker model beside it, then reads what it did.</sub>
    </td>
    <td width="33%" valign="top">
      <b>Every turn is a diff</b><br>
      <sub>A git snapshot before and after each turn: undo it, commit it, or ask about a line.</sub>
    </td>
    <td width="33%" valign="top">
      <b>Checked by another maker</b><br>
      <sub>A model of another maker reads each change against five fixed criteria. It never wrote it.</sub>
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <b>Designs beside the session</b><br>
      <sub>Any agent draws a screen; point at a part to change it, then Build it.</sub>
    </td>
    <td width="33%" valign="top">
      <b>Surfaces</b><br>
      <sub>Changes, Files, Browser, Terminal, Design, Pull request and Device, in the panel beside the session.</sub>
    </td>
    <td width="33%" valign="top">
      <b>Models side by side</b><br>
      <sub>One prompt to the models you have, with what each cost, and keep the best.</sub>
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <b>Workshop</b><br>
      <sub>Ask for what Liner Code doesn't have; an agent makes it as an add-on.</sub>
    </td>
    <td width="33%" valign="top">
      <b>Bots</b><br>
      <sub>A name, one job, a memory and a chat that never ends. Ask it for work; it starts the session and tells you how it went.</sub>
    </td>
    <td width="33%" valign="top"></td>
  </tr>
</table>

## Screenshots

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/diff-dark.webp">
        <img src=".github/readme/diff-light.webp" width="100%" alt="Liner Code 0.4.0: the Changes panel beside a session, with a turn's diff, Undo and Commit">
      </picture>
      <p align="center"><sub><b>Diffs</b>: every turn, undoable</sub></p>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/design-dark.webp">
        <img src=".github/readme/design-light.webp" width="100%" alt="Liner Code 0.4.0: a phone design of the tide screen beside the session">
      </picture>
      <p align="center"><sub><b>Designs</b>: a screen beside the session</sub></p>
    </td>
  </tr>
  <tr>
    <td colspan="2">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/bots-dark.webp">
        <img src=".github/readme/bots-light.webp" width="100%" alt="Liner Code 0.4.0: a chat with the Bug fixer bot, the session it started and what it changed, with its job and routines beside it">
      </picture>
      <p align="center"><sub><b>Bots</b>: ask for work, and land what comes back</sub></p>
    </td>
  </tr>
</table>

<sub>Screenshots are Liner Code 0.4.0 on the sample project, with the scripted Demo; the bot's replies are scripted too. They follow your system's light or dark theme.</sub>

## Your accounts and your data

- **Icon sets** in Liner Design use the model you select in the Icons tab. Draw icons and Redraw send
  the names, guidance, palette, stroke settings and paths of up to three pinned examples, plus the
  current drawing for a redraw. Normal model usage applies. Liner leaves the frame and chat out of
  that prompt. Reviewing, changing style, exporting and placing an icon need no model call.
- **Sign-ins stay with each tool.** Liner Code runs the tools you installed, unmodified, and asks
  them only whether they're signed in (`claude auth status`, `codex login status`); "Sign in"
  opens the tool's own login in Terminal, and "Install" runs its maker's own installer there (from
  claude.ai, chatgpt.com, cursor.com and the like, or npm). It never sees, stores or forwards a sign-in,
  but for OpenCode Go's key once you agree to that (below).
- **API keys** you add (an endpoint's too) are sealed in this Mac's keychain and handed to the
  tool's process in memory. For Claude, Anthropic asks apps built on its Agent SDK to use an API key (see its
  [terms](https://code.claude.com/docs/en/legal-and-compliance)), so Settings › Agent tools lets Claude
  Code bill to your Anthropic key.
- **Secrets in Vault** (Settings › Vault) stay on this Mac: Liner Code sends them nowhere, and a bot you move to
  your server, or a session that goes on there, goes without them. A session you allow gets one by name, in the environment of the commands it runs
  (Claude Code, Codex, OpenCode and Hermes). Liner Code hides the value in chats, saved chats, exports and its log,
  but a command an agent runs can read it, and what a command prints goes to that tool's model.
  A login kept there is typed into its own site's page in the Browser, each time after you press Fill, and into its own site's
  page on a bot's computer (below) when you pick it there while you have control: for a bot on your server it goes there over your own SSH, straight
  into that page. It goes nowhere else from Liner Code.
- **Sessions from your other tools** are read where those tools keep them on this Mac, and nothing is written there:
  Claude Code (`~/.claude/projects`), OpenCode (`~/.local/share/opencode`), Codex (`~/.codex/sessions`), T3 Code
  (`~/.t3/userdata`) and Hermes (`~/.hermes`), or wherever you had a tool put its own. A moment after it comes up, and when you
  come back to its window (once a minute at most), Liner Code looks there by itself for what you could bring in or carry on; Import offer on
  Home (Settings › Appearance) turns that off. After an import it goes on looking in the tools you picked, until you take them off the list. It keeps the list in `~/.liner-code/imports.json`: each session's title,
  time, folder and the tool's own id. What was said in one is copied into Liner Code only once you open it. None of this
  sends a request anywhere. A message you send in one carries it on in its tool, and what was said goes to that tool's model as it did there.
- **Regenerate title** (a session's ···) and **Regenerate titles** (View, over the sessions list) send what was
  said in a session, cut to about 8,000 characters and with Vault's values hidden, to Claude's Haiku on your own
  account, or without it to the session's own model, which names it. Titles does so for each session you
  pick it for, one after another. Neither runs until you press it. The names it replaced stay in
  `~/.liner-code/titles-run.json` until the next run, for Undo.
- **A voucher** (Settings › Agent tools › Voucher) is the one model that runs through Liner Code's
  site: DeepSeek V4.1 Flash, on the site's OpenCode Go plan, under Promo in the model picker.
  Redeeming it sends only the code to linercode.dev, which says whether it's good; the code is then
  sealed in the keychain like a key and stays in Liner Code's engine. OpenCode sends the model's
  calls to the engine on this Mac with a key made for that run, never the voucher, and the engine
  sends them on to linercode.dev with the voucher; its limits are read from there with it too.
- **Nothing in between.** Model traffic goes from each tool to its own provider and is billed to
  your account. Apart from a voucher's model, Liner Code has no server in between and never sends your work anywhere by itself, except a project's list of packages to the package registry for Liner Security's free checks (below), what a bot you connected to Telegram (next) or let use your apps (after it) sends there, what a bot opens on its own computer (after that), what a computer you made at Instabox (after them) needs, your bots, once you were told that they go to live on a computer of yours (Always on, below), and, where you started the app with `LINER_TRIPS=1`, a project's sessions to a server of your own once you said yes to it (Sessions that go on on your server, below). What goes out because you pressed or set it up (a push, a comment, a picture, another computer) is below too. Once a day
  it sends an anonymous count to linercode.dev: a random install id, the app's version, your OS and
  chip, the day, and how many tokens your agents read and wrote. Never prompts, files, folders,
  projects, models, tools, sessions or errors. Like any request it reaches the site's host
  (Cloudflare) from your IP address, which the site doesn't keep. It is on until you turn it off in
  Settings › About › Anonymous counts, and LINER_NO_USAGE=1 turns it off too. Liner
  Code doesn't read the Claude Code or Codex sign-ins. It reads the OpenCode Go key OpenCode or
  Hermes saved, and sends it to opencode.ai only to show Go's limits, once you agree to that in
  Usage or in Settings › General (OpenCode Go limits), and to ask whether it still takes the Go key your
  other computers get (that one, or the one you pasted): while the page of one of them is open in
  Settings, which has the switch for Go, and, once Go is on for any of them, while one is picked on
  Home or a session of one is open, and as a session starts there; at most every five minutes. Besides its own releases from GitHub (with
  what the latest one brings: two small files on that release, words and a picture, and the earlier releases
  when you go back to them in What's new; with Liner Code's updates on Never, none of that by itself or from What's new) and the tools'
  versions on npm, it fetches the Agent Client Protocol registry when you look for agents to add;
  adding one from it downloads the archive its entry names, or runs `npx -y` or `uvx` on its
  package each time it starts. An add-on from a GitHub address is shallow-cloned from github.com,
  and one from npm is fetched from registry.npmjs.org (with its packages, whose install scripts
  never run). What an add-on reaches once it is here is on its card before you add it: the service a connection is for,
  the one host a panel asks for, or the whole internet where it runs a program of its own. A page or a design drawn in the app loads what it
  names from the web, a font or a picture, as in any browser; one shown in a chat loads nothing. The Library shows a page in a file, and
  a design that draws itself by script, as a still picture the app takes of it out of sight when it comes into view there. While that is taken, a page
  loads only from its own folder and from the public hosts of libraries and fonts (unpkg, jsDelivr, cdnjs, esm.sh, Google Fonts and the like; the list
  is in `desktop/src/still.ts`), and a design what it names from the web. The pictures stay on this computer. On Windows the check of your spelling, Electron's own, fetches the dictionary of
  a language from Chromium's servers (Google's), never what you type; a Mac has its own. It reaches GitHub through your `gh` sign-in for pull requests: when you open one, and once a
  minute in the background for a session's open pull request while its checks run (two hours at
  most), while Settings has sessions settle when it merges, while a snoozed session waits on it, or
  for as long as a session follows it. Follow is off until you turn it on in a session's ··· menu or
  its Pull request tab. A session that follows its pull request asks `gh` once an hour who is signed in
  (`gh api user`), and starts a turn of its own tool when a check fails, when someone who works
  on the repository comments, or when it stops merging cleanly. What failed and what was said then go
  to that tool's model.
  It also lists a project's open pull requests through `gh` when you type `#` in the message box
  (at most once every 30 seconds), and runs `git fetch` and `git pull` against your remote when you
  press Fetch and pull. A session's pull request tab fetches the branch it would go into
  (`git fetch origin <branch>`) by itself, at most once a minute for a project. Keep the default branch
  pulled, off until you turn it on in Settings › Projects and git, runs `git pull --ff-only` every 15
  minutes in each project whose folder is on that branch with nothing changed in it. The GitHub list in
  Add project, and the folder menu as you search in it or open its GitHub list, asks `gh` whether you're signed in, your name and the repositories you can reach
  (`gh auth status`, `gh api user`, `gh api user/repos`), and `git clone` brings the one you pick.
  Push, and opening a pull request, send your branch with `git push`. Hermes's own update check runs a
  `git fetch`.
- **Sessions that go on on your server, switched off in this version.** Nothing of it shows and nothing of it is sent unless the app is
  started with `LINER_TRIPS=1`, for trying it out; the server has to be added by an app that has it on. With it on, Go on on NAME in a session's ···
  menu has a Claude Code or Codex session go on on a server you added in Settings › Computers and devices, and Bring it back takes it home. Before the
  first one of a project it asks you, for that project and that server, once; that project's page in Settings › Projects and git takes the yes back.
  After your yes these are copied there, over your own SSH connection and nowhere else: the project's code as it is in the folder, with changes and
  commits you haven't pushed, the session's chat, its rules for what an agent may do, and your project's address, from which the server makes its own
  clone in `~/Liner Projects` and brings it up to date before a session goes there (`git fetch origin`). Of the chat, what a tool read or wrote of a file with a secret's name stays here, and what looks like a key is masked; a
  password that looks like any other word can't be told and goes along. What git ignores is not copied, nor a changed or new file named like a secret
  (`.env` and its kin, keys, sign-ins); one that is committed, or that git was told to overlook, goes as it was last committed if you have pushed that, and if
  you haven't, the session stays here. Nor does Liner Code copy keys, Vault or sign-ins: the tool there runs on your sign-in on that server, and its
  model's provider hears from it there. Full access here is Auto there, and stays Auto once it is back until you write to it. A session is at work in one
  place at a time; only Go on here without it, pressed twice while that server can't give it back, can have both run until it hears of it. What comes back goes
  into your folder only where every file it changes is as it was when it left; anything else, and any file that steers an agent or runs by itself
  (`CLAUDE.md`, `.claude/`, git hooks), waits beside for you to pick. When it is back, the session is taken off the server; the folder it worked in and what
  was packed for the way back, its chat there included, stay seven days in case something went wrong, and so does a copy that was never used. Longer stays
  only what is nowhere else: files that didn't come back, which the chat says with their place, and secret files it made there, until you have seen that said.
  Taking your yes back removes the rest sooner, but for a session at work there. The clone stays until you delete it. As the Mac falls asleep a session at
  work goes by itself and comes back as it wakes; for that, a project you said yes to has a copy kept up to date on the server while its sessions work,
  before the Mac sleeps. Settings › Computers and devices has the switch for it, and whether to ask first.
- **Customers on Telegram, once you connect a bot to it.** You make a Telegram bot with @BotFather and give your bot
  here its token, which is sealed in Vault and goes to api.telegram.org, in every call Liner Code makes
  there, and else only to a server of yours that the bot goes to live on. While that bot is connected and Liner Code runs, it asks Telegram for new messages all the time (one call held
  open, nothing listens on your Mac). Telegram keeps what customers write for one day: after more than that without
  Liner Code, your bot's chat says so once. It reads what is written to the Telegram bot and, if you added that bot to your own
  Telegram account, the chats you let it see there: only your account's, and only from people who write to you. What people
  write before you have pressed Start in it stays at Telegram until then (the oldest of very many wait in Liner Code's memory). Each customer's messages are kept in a file of
  their own on this Mac, and those that wait for an answer also on the card in your bot's chat, whose file is then readable
  by your account alone too. They go to the model
  your bot runs on, with your answers and the files you marked for customers, one customer at a time, to write a reply. Telegram gets the replies you send,
  those it sends by itself once you let it, and, with Ask me on my phone too, each reply that waits, in your own chat
  with the Telegram bot. What a customer sends a separate bot that isn't words (a photo, a voice message) is forwarded there
  too, by Telegram itself: Liner Code never downloads it. A bot that goes to live on your server takes its customers along over the
  SSH connection that moves it: the token, their chats, the replies that wait for you and its settings, kept there in files only your account
  reads. Once it is awake there the token is deleted here, so one computer at a time reads its messages. This Mac keeps the customers'
  chats as they were when the bot left, as it keeps the bot's own, with newer ones in its backups (next), and the newer ones take their place when it comes back; your server
  keeps none of them then. Those you deleted there go here too as the bot comes home. A server whose Liner Code is too old for this
  leaves all of it here, and the app says so before the move. Disconnect takes
  the token out, and if you say so the customers' chats too, with every card that shows their words. With the chats kept, the
  number of your Telegram account and of the bot's place in it stay beside them, so that the same bot connected again finds them.
- **Backups of the bots that live on your server** come to this Mac and go nowhere else. While Liner Code runs and that server answers, it
  asks about once a day for each bot that lives there, over the same SSH connection, and copies it if something of it changed. A backup holds
  all of the bot: its chat, memory, routines, skills and files, and, where it answers customers on Telegram, their names and everything they
  wrote with it. The Telegram token, your API keys and your sign-ins are never in one. Three are kept of each bot in `~/.liner-code/backups/`, in files
  only your account can read. They aren't encrypted, so whoever can read your account's files, or a backup you make of this Mac, reads them
  too. A chat, a file or a memory you delete on the server is still in up to three backups here until newer ones have taken their place, which
  takes three days on which something of the bot changed. All of a bot's go as it comes home to this Mac or you delete it here. Those of a bot
  you made on a server stay when it is deleted or lost there, until you wake it here, delete it, or say what becomes of it as you forget that
  server, or until that server has answered without it on 30 days. If a server is lost, Forget it anyway wakes each bot you pick from its newest
  backup; it then asks for its Telegram token again and writes to no customer by itself. How it was connected (who customers write to, what it
  always asks you about, its welcome) is in the backup too, for you to connect it as it was.
- **A computer for each bot.** A bot in its chat can open web pages by itself, and signs in nowhere by itself: it asks you, and you take control. On this
  Mac that is a browser: the Google Chrome you have (or Chromium, Brave or Edge), started with a folder of that bot's own in `~/.liner-code/desks/`,
  so it has none of your sign-ins and you have none of its. It opens nothing on this Mac or on your own network. On a server of yours it is a whole
  desktop, once you press Set up on the bot's page. That puts a small desktop from the server's own package source (Ubuntu's or Debian's) and Google Chrome from dl.google.com on it, about 1 GB, and makes
  nine accounts there, one for each bot that wakes its computer, which can't reach the server's own network. The sites a bot opens see that computer's internet address and
  what is done there, as in any browser, and Chrome talks to Google as it does for anyone. What a page says, and a picture of the screen when the bot looks, go to the model your bot runs on. While you
  have control nothing of it does, but what you press and where you write, never what, if you press Show a task. What you see and press goes between
  this Mac and that server over your own SSH, and nothing there listens on a port. Its sign-ins and files stay on the computer they were made on: they don't move or get backed up with
  the bot, wait there for a bot that moved away, and go when you press Clear it or delete the bot there. Get Chrome opens Google's page for it in your browser. A bot's ··· beside its computer turns it off.
- **Your apps, once you connect Composio.** A bot can use Gmail, a calendar, documents and other apps through your own
  account at Composio, a service that holds your sign-ins to them. You sign in there on its own page, which the app shows in its
  window, or paste its key: what
  opens the account is sealed in Vault (on your server, in a file only your account reads) and goes to composio.dev and,
  if it is a key, to a server of yours that a bot goes to live on, and nowhere else. Liner Code registers itself there when you press Sign in, and not before. Then what a bot looks for, what it
  reads in an app and what it sends there passes through Composio, and what it read goes on to the model your bot runs on.
  Reading happens at once. What adds or changes something asks you first; you can let a bot do everyday changes in an app by
  itself, like a label, a task or a row. What sends, shares or deletes always asks, on a card with all it would send. With no app connected, or none your bots may use,
  no bot asks anything of Composio. A key you paste is tried there once before it is kept, and where
  apps are connected here already, Composio is asked once more whether it is the same account's: another's takes the first one's apps with it. The same is asked as you sign in where Composio doesn't say whose sign-in it is. As you look for an app to connect the words
  you type go there. Connecting an app opens Composio's page and then the app's own, in the app's window too, and asks Composio for up to five minutes
  whether you have finished. Those pages are the web's, as in any browser: they and what they load see your internet address, and what you type in them goes
  to them alone. Liner Code doesn't see it, reads only the name of the site you are at, and deletes the cookies and all else they kept when the page closes.
  An app that signs in through Google opens in your browser, as Google signs nobody in elsewhere; Open in your browser does the same for any other. What waits on a card, and what an app answered it, are kept beside your bot's memory, in a file only
  your account reads. If you connected Composio with a key, a bot that uses your apps takes that key along to a server that has no
  Composio account of its own, with the apps it may use, their rules and the cards that wait for you; the key is taken off that server when
  the last bot there that uses your apps leaves, is deleted there, or may use none any more. If you signed in instead, the account stays on this Mac and the bot takes only the
  names of its apps, as a sign-in works on one computer at a time. Sign out
  forgets the account on this Mac; your apps stay connected at Composio, where its own page takes them out.
- **Your computers at Instabox, once you connect it.** Instabox is a service that rents Linux computers by the hour, on your own account
  there and on its bill; Liner Code buys nothing and changes no plan. You paste a key you made there, which is tried
  once before it is kept in your keychain with the others, or sign in on its page in your browser, where that is offered (what that opens
  is sealed in Vault). It goes to `api.instabox.sh` and nowhere else: not to the computer, an agent or a bot. Make it is the one press that
  makes a computer, and one whose answer is lost is never made twice. A computer you made there yourself is listed here too, by its name, its
  size and how it stands, and nothing touches it until you press Use it, which wakes it. Liner Code then copies itself onto it, as onto a server of yours, and
  your sessions and bots there go over SSH through Instabox's gateway, with an SSH key of Liner Code's own (yours in `~/.ssh` is never read
  or used) and a certificate Instabox signs for an hour at most. While you have one, Instabox is asked every minute or so whether it is awake,
  and, as you open its settings here, what your plan allows, what the month cost and which computers you have there. A computer that sleeps is woken only by what you press or
  write, by a bot's routine that is due there while this Mac is awake, by a bot that goes there or comes back by itself (on a paid plan only,
  a few times a day at most for one bot, and never one you let sleep), and by a bot's move that stopped halfway, on any plan and also one you
  let sleep, so that the bot isn't left asleep on both computers; nothing else Liner Code does wakes one or keeps one awake. What a bot's chat there
  last showed is kept on this Mac, in a folder only your account reads, so you can read it while it sleeps. Instabox holds the computer, and so
  what your agents and bots keep on it: your project's files there, their chats, and the sign-ins you make there. Forget leaves it in your
  account, where it goes on being billed, and takes the keys you gave it off it if it is awake (one that sleeps keeps them, and Liner Code
  says which); Delete removes it and its files for good. Disconnect takes the account off this Mac.
- **A server you add with its address and password** (Add a computer › I have a VPS). Liner Code first asks that address only for its
  fingerprint, and nothing else goes there until you say it is yours. The password then goes to that server and nowhere else: once
  to sign in, over your own `ssh`, and, where your account there needs it to change the system, to its `sudo` in the step after. It is
  never saved, logged or put on a command line, and is forgotten once the server is ready, or the try ends. What signs in from then on is an SSH key of Liner Code's own;
  your `~/.ssh` isn't used for it, but for the names in its config, read to see whether the server is in your list. There, Liner Code installs Git, curl
  and what it needs if they are missing, makes an account called `liner` with no password and no rights over the system for your
  agents and bots, and puts itself in it, as onto any server of yours; where it may not make one, your own account is used, never root. The server
  downloads Node from nodejs.org and packages from npm and its own system's sources. At the end one short question goes to the cheapest model it can use there, on your
  key for it, so you see a real answer: a few tokens. Make it safer, if you press it, turns password sign-in off
  there, with an undo on the server that runs by itself in five minutes, after a restart of it too, unless the key was seen to work, puts the waiting
  updates in, and restarts it if they need that. Forget takes this Mac's way in to it away and, where the server
  answers, takes the API keys you let it use off it and ends the part that runs your sessions. The part your bots lived in goes on running there,
  with nobody to reach it, as on every server you forget, and so stay the account, its files and the line of Liner Code's key: delete the
  account there to be rid of all of it. A server that doesn't answer as you forget it keeps the keys it was given, so take those back where you got them.
- **OpenCode runs as a local server.** Liner Code starts `opencode serve` on 127.0.0.1 and talks
  to it over HTTP; the sessions in Liner Code share that one process, which stops a minute after the
  last one closes. Its model traffic goes to its providers as before.
- **Pull requests and issues come through your own sign-ins.** Inbox reads each GitHub project's
  through `gh` in its folder (`gh pr list`, `gh pr view`, `gh issue list`, `gh issue view`, and
  `gh api user` to tell which are yours), each list kept for the refresh Settings › Projects and
  git sets (two minutes unless you change it). Opening a pull request also reads its checks
  (`gh pr checks`) and its comments (`gh pr view --json comments`, `gh issue view --json comments`,
  or Linear's), and a failing check's log (`gh run view --log-failed`) only when you press Fix in a
  session. Once you've opened Inbox on this Mac (or the Pull requests page of an earlier version: it
  counts the same, so from this version issues, Linear's included when it's on, are read too), the
  sidebar reads the open pull requests and issues by itself to show when one waits on your review or
  is assigned to you: five seconds after the
  window comes up, then at that refresh (a minute at the least) while the window shows; a refresh of
  0 turns that off. **Liner posts for you only when you press it:** Comment posts your words with
  `gh pr comment` or `gh issue comment` (or Linear's `commentCreate` with your key), Approve,
  Request changes and a review's Comment use `gh pr review`, each as you, with the words sent on
  stdin. Open on GitHub and Open on Linear open the page in your browser, and Merge asks you first.
  Settings › Projects and
  git asks each tool it finds (git, gh, glab, az, fj or tea, Cursor's `origin`) for its version
  and whether it's signed in; only names come back, never a token.
- **Linear, once you add its key.** A Linear key you add in Settings › Projects and git is
  sealed in the keychain with the others and goes to api.linear.app and nowhere else: once when you
  add it, to check it, then whenever Linear's issues are listed or opened while its switch is on,
  and when you post a comment on one.
  A Bitbucket app password can be kept there too; this version sends it nowhere yet.
- **Scans of pull requests and issues run on your own tool.** A scan is a read-only Liner Security
  session of your own agent tool, on your plan, and a model of another maker, when one is ready,
  gives what it found a second look. It reads a pull request through `gh` (`gh pr view`,
  `gh pr diff`), or a GitHub issue (`gh issue view`; Linear's can't be scanned yet), and when the pull request's head commit isn't on
  this Mac it fetches it from your `origin` (`git fetch origin pull/<n>/head`: objects only, no
  branch, no checkout). Its summary goes on the pull request or issue (`gh pr comment`, `gh issue
  comment`) only when you press Comment and then press it again. Scan new pull requests is off
  until you turn it on in Settings › Projects and git; then, while a window is open and no
  more often than every five minutes, it lists your projects' open pull requests, asks `gh pr view`
  for the head commit of those that changed (fifty at most a look), and scans one that's new or has
  new commits: one at a time, never a draft, at most ten a day.
- **Liner Security's free checks ask the package registry.** Every scan, and Run the free checks,
  looks at a project's packages with `npm audit --package-lock-only` against registry.npmjs.org
  (or pnpm, yarn or bun audit, against their registry), run on a copy of its package.json files and the
  lockfile alone. That sends the registry the names and versions of the project's dependencies,
  private ones included, and nothing else of the project; offline, the check says it couldn't
  reach the registry. Bring in from GitHub reads the repository's open Dependabot and code-scanning
  alerts through your `gh` sign-in (`gh api repos/<repo>/dependabot/alerts` and
  `/code-scanning/alerts`), only when you press it.
- **Liner MCP lets apps outside Liner Code in, when you say so.** Nothing is let in until you turn
  on Let other apps in (Settings › MCP and add-ons). Then a terminal agent reaches it on
  stdio through `~/.liner-code/outside.json`, and other apps through a listener of its own on
  127.0.0.1 (port 7318, or a free one), which takes only a key you made for that app (shown once,
  kept only as a hash, good for 30 days, revoked in one press) or a sign-in you allowed on a card in
  the app, which only comes within 15 minutes of starting it from Add an app. Each app has a level:
  Read only; Asks first, where each start, message, answer, scan or stop waits for your Allow and
  the sessions it starts run at Manual; or Trusted, whose sessions run at your default access but
  never Full access. A message or an answer to a session at Full access always asks. No app answers
  a permission ask or changes a setting, and each gets 60 calls a minute. A terminal agent you
  revoke is turned away by the name it gives until you let it in again, and none gets in while the
  switch is off. None of it is on the internet unless you pick a way under From
  the internet: Tailscale Funnel (Liner Code runs `tailscale funnel --bg <port>`, reads the address
  from `tailscale status --json`, and takes it down with `tailscale funnel --https=443 off`), a
  Cloudflare quick tunnel (`cloudflared tunnel --url http://127.0.0.1:<port>`, through Cloudflare,
  with a new trycloudflare.com address each time it starts), or an https address of your own that
  already forwards there. Either way only that listener is reachable, never the rest of the app.
  While a way is up, Liner Code checks that it reaches this computer by asking its own address for
  Liner MCP's sign-in details (`/.well-known/oauth-protected-resource/mcp`), once when it comes up,
  every 5 minutes after, and when you press Check again. That request goes through your tunnel to
  your own listener and nowhere else.
- **Your Liner Code hands out the headless package it carries.** Anyone holding a live pairing code
  you made, or a computer you paired (with its key), can download it from your Liner MCP listener
  under `/computers/v1/package/`: the app's own code, the same version as yours, and nothing else.
- **Another computer reports here only if you pair it.** A computer that runs Liner Code headless
  (a bot's own computer, Settings › Computers and devices) pairs once with a code made here, which works once
  for 10 minutes, through Liner MCP's listener and the way in you picked (under `/computers/v1`).
  From then on it starts every call; this Mac never connects to it. It sends here its sessions as
  they stand, their timelines (its agents' words, steps, asks and changes), what it says of itself
  (system, cores, memory, Node, git, Liner Code's version, the models it can run and, for one it
  can't, why: a key that was refused, a tool you aren't signed in to there) and when it was last heard from; they
  show as a project of its own. This Mac sends it what you do to those sessions (a message, a stop,
  an answer to an ask), the model you pick for one, its name, the access level its sessions start at, and the API endpoints you
  let it use with their keys, only those, and, if you turn on OpenCode Go for it, your Go key (the
  one you pasted into Liner Code, else, with your OK, the one OpenCode signed in with here): that's
  your plan's key on that computer, and what it runs there counts on your plan. Unless you switch Keep keys on that computer off, it keeps
  those keys on its own disk (readable only by its user, not encrypted), so it works while this Mac
  is off. Where it lacks OpenCode, which runs your endpoints, it fetches that by itself from
  OpenCode's releases on GitHub, checked against a SHA-256 Liner Code pins. Claude Code and Codex
  run sessions there only on a sign-in you made on that computer, only once you pick them or
  nothing else works there; Liner Code sees that the sign-in's file is there and never reads it. Forget takes its key back at once and removes what it sent. Apps you let in through Liner
  MCP don't see that computer's sessions, except one you let them start there: with Settings ›
  Computers and devices set to run apps' sessions on that computer (or to ask you each time, in the app's own
  chat, and you say that computer), an app's new session is sent there, never
  run on this Mac, as a start that carries its message, the project's repository address (an https
  or ssh origin, with any password in it taken out; never a folder on this Mac), the project
  folder's name and the model the app named.
- **Liner Code runs `ssh` to a server only when you add it as a computer.** Add a computer ›
  Over SSH lists the `Host` names in your `~/.ssh/config` (it reads that file and the files it
  Includes, never a key or `known_hosts`) and runs your own `ssh` to the one you pick, signing in
  with what your SSH already uses: never a password, and never a host key accepted for you (an
  unknown one stops it with the line to run yourself). Over it go: a few commands that read the
  server's system, cores, free memory and Node; the headless package this Liner Code carries,
  checked there by its SHA-256; a one-time pairing code; and later, through a tunnel that this Mac
  keeps open to that server (`ssh -R`, from a socket in a folder only your account there can open,
  to a listener of its own on this Mac's 127.0.0.1), everything
  a paired computer sends and gets, as above, with the keys of the API endpoints it may use (all of
  yours by default, for a server you add by hand; change it on its page). Only if you press Fetch
  Node does that server download Node from nodejs.org, checked against a SHA-256 Liner Code pins.
  A session you start there from Home sends its words, the files you attach, the project's repository address (passwords
  taken out) and its folder's name, never the project's files. In a session there, your messages and what you attach go to that
  computer, and what you open of it (its changes, files, commands and pull request) is asked of it; a commit, a push or a pull
  request you press for is made there, with its own git and GitHub sign-in. Its Terminal and its sites in the Browser open over your
  own `ssh` to it, only when you open them. That computer clones the repository, or fetches it
  again, with the git sign-in it has there. Update on its page copies this Liner Code there again the
  same way and starts it anew. Forgetting that server runs one more `ssh`
  there, which removes what Liner Code set up to start it and stops it.
- **Ping an app, if you set it up.** Give an https address under Settings › MCP and add-ons › Ping an
  app when a session needs you, and whenever a session starts waiting on you Liner Code posts one line there: that a session
  needs you, its title, and "Liner Code", with your secret as a bearer token if you gave one (kept in
  the keychain). Nothing of the session's code or words goes with it. It goes whether or not apps
  are let in, to https only, never to this computer or a private network, with no redirects, tried
  three times at most.
- **AI pictures go to the endpoint you add, or to ChatGPT through your Codex.** When an agent or you
  ask for an AI picture in Liner Design (or to change one), or you press Draw it for the dots behind
  Home, the words go to the AI pictures endpoint set up in Settings › Agent tools, with its key,
  billed to that account; to change a picture, the picture goes too. If Codex is installed and signed
  in, Liner Design can also ask ChatGPT for pictures through it: the words, the lean's colours and,
  to change one, that one picture go to OpenAI through Codex, counted against your ChatGPT plan, from
  a temporary folder that holds nothing of your project, with your own Codex settings, plugins and
  MCP servers left out. Codex keeps each picture under ~/.codex/generated_images until Liner Code
  takes it into the design, then that folder is removed. Nothing goes anywhere until you or an agent
  asks for a picture. A picture of your own for the dots stays on this Mac.
- **Links into the app.** Liner Code opens `liner-code://` links: one that names a session opens
  it (Copy, Link to this session makes one: it holds the session's id and nothing else), and one that
  names a folder asks you before adding it as a project.
- **Changes are checked by another maker.** By default the Reviewer reads each change, and it's a
  model of another maker than the ones that wrote it whenever one is ready. So with Claude Code and
  Codex both here, diffs Claude writes also go to OpenAI through Codex, billed to that account. A
  pair's sidekick can be another maker's model too, and then its briefs and what it reads go to
  that maker. Turn the Reviewer off in Settings › Agents and modes, or for one session under ···
  at its top.
- **Bots run on your own Claude Code, Codex, OpenCode, Antigravity CLI or API endpoint, on your plan or key.** A bot's chat and
  the work it starts are ordinary turns of the tool or endpoint you picked for it, billed as any session is, and
  no new request goes anywhere. A bot starts sessions by itself when you ask it for work: one at a time, each in a copy of
  the project of its own (a git worktree). A project with no commits can't have a copy: a bot set to
  Only reads works in the folder as it is, as it changes nothing, and one that may change files asks
  you first and waits while another session works there. Its job and its memory are kept by Liner
  Code, outside the folders it works in, and nothing writes there without your yes (a work session you
  set to Auto can write outside its copy once you allow it); its model is told them on every turn. Its
  chat only talks: it is held at Read only, offered only the bot's own tools, reads only the files you
  attach or gave it, and can't search your disk or the web. With Only reads its sessions are held at Read only
  too. Nothing it does reaches your folder until you press Land, which commits its copy on its own
  branch and merges it into your checkout, with no hooks and never forced. Land refuses rather than
  replace a file of yours that git doesn't track (an ignored `.env`, say), and refuses work that
  changed a submodule. A bot can't change its own job or forget a line unless you asked in its chat,
  it never keeps a line that looks like a key or a password, and apps outside Liner Code can't see or
  reach its chat; they can read and stop its work, but not write to it or answer it.
  A bot you make says hello by itself, which is one short turn on your plan or key: at once, or once its tool
  is signed in or the internet is back. A bot you bring in from elsewhere waits until you wake it or write
  to it. A bot asks you before it uses a stronger model than its usual one, unless you said it
  needn't. Your main bot, or another you switch that on for, makes a new bot only when you ask it to, and
  only once you said which model it thinks with, on a card or in your own words. What it tells the new bot of
  its job, from your words and what it remembers of you, is on the card before you pick and on the new
  bot's page after. The new bot may begin one piece of work as it says hello, and no more until you write
  to it, nor does it write to another bot before that; it only reads where the bot that made it only reads.
  A bot can look up older words of its own chat and notes, never another bot's chat, and only when you write
  to it or a routine of it runs; a turn that looked something up writes to no other bot.
  What it finds goes to its model's service as the rest of its chat does; you can switch that off.
- **A bot's skills and files are yours, on this Mac.** A skill is a way of working you wrote, or one the bot
  offered whose whole text you read and saved: a bot can never save one itself. Files you give a bot are
  copied into Liner Code's folder, and its work gets copies of those it needs. Like its job, what a bot reads
  of them goes to its model's service. A project's own skills are listed for a bot only once you trusted that
  folder, each off, and one you switch on is a copy of the words you were shown. Share a copy writes a bot's
  face, name, job, skills and routines to a file, with those of its files you tick and no others, and never its
  memory, chats or keys; folders of this Mac and your name are taken out of its words. A ticked file goes as it
  is, and one that holds a key stops the copy. Import bots reads the bots in OpenBot, Hermes, OpenClaw and Claude Code, or a file you choose, only when you ask
  (the first time you open Bots with none here, it looks whether those apps have any, by the names of files and folders alone, to offer it),
  shows you all of it first, leaves out lines and text files that hold a key, and brings every routine in
  switched off. It can bring a bot's last chat, and its connections (MCP servers): press them to read each one's
  whole address or command first, only that bot's work gets it, and any key it needs you type in again. What ChatGPT or Claude remembers
  about you comes from what you paste or a file you choose; Liner Code signs in to neither. A PDF or a picture can't be looked into for keys, and the review says so.
  None of this sends a request anywhere. Import bots › Another computer of yours moves bots here from your own
  server, over the same ssh as the point on your own server says, and only once you open it.
- **Your bots can work together, and you see all of it.** A bot can write to another of your bots, at
  most four hand-ons in a row: the other answers in its own chat, and both chats show what was said. A
  message is one bot's words, never yours: it can't change the other's job, limit or memory, and the
  most it can lead to is one piece of work a message, at the asked bot's own limit. For a bigger job a
  bot shows a plan in its own chat, who does what, and nothing starts until you press Start. Each part
  is an ordinary session in a copy of its own, and you press Land. In a project with no commits the
  card says the work goes in the folder itself before you press. Stop holds it all; after 20 messages (10 or 40, as you set it)
  between bots it stops by itself until you press Go on. A run of your routine counts from none, once the
  talk before it is over. No new request goes anywhere.
- **A bot wakes by itself only for a routine you added, or a wait it set.** A bot can only offer a
  routine, as a card; it runs only once you press Add, as one ordinary turn of its tool in its own chat,
  on your plan. A check is the command the card showed, run by Liner Code every few minutes with no
  shell and no model, so watching costs nothing; it wakes the bot only when the command prints
  something new. A change to a routine is a card too, and nothing of it is so until you press Change.
  Routines have weekly token caps, and leave the last tenth of each plan window for you.
  A wait is woken by a small script in `~/.liner-code/wakes` that posts to the engine on 127.0.0.1
  with that wait's own key, kept in a file only you can read; it wakes that one wait once. If Liner Code
  is closed then, the script keeps its words in that folder and the bot wakes when you open it. Nothing
  new goes over the network.
- **A bot's backup model sends its chat to that model's maker while it is in use.** You pick one on the
  bot's page, or for every bot; none is set until you do. When the bot's own plan is at 90%, or its tool
  says it is used up, its chat and new work go on with the backup, with the conversation so far and what
  you attached to the message it couldn't finish, and the chat says so. It goes back when the plan resets. It never gets more access than before, and never
  switches because a sign-in was lost: that still asks you. Pause all bots (⌥⌘P) stops every bot until you
  resume, also after a restart, and asks your servers' bots to pause too; one it can't reach is named.
- **Bots can live on your own server, over your own SSH.** Where bots live › Add a computer › Use my own server (or
  Settings › Computers and devices › Add a computer, for bots or for both) runs your own `ssh` to a `Host` in your `~/.ssh/config`, as Add a computer does (never a password, never a
  host key accepted for you). It sends this Liner Code's server package there, installs it with npm
  there (which fetches its packages from registry.npmjs.org), and starts the same engine as a service
  of your user, listening on 127.0.0.1 and on a socket in a folder only your account there can open.
  For this no port is opened on the server and no address of this Mac is given out: this Mac reaches that socket
  through `ssh -N -L`, socket to socket, and the window sees the server through this Mac's engine. The
  server's token stays in a file only you can read, there and here. Moving a bot there sends all of the
  bot over that ssh: its name, face, job and settings, its chats, its memory with its history, its
  skills, the files you gave it and the answers it keeps for customers, the names of its apps, its plans, its routines, the last 30 days of its wakes, what it
  asked other bots and was asked, its ended work (as history) and its hidden home's record, and nothing else but its customers on
  Telegram and a Composio key, as their points above say; a check
  routine arrives switched off until you turn it on on the other side; the server clones the projects it works in from their remotes (what's pushed; changes
  not pushed stay here). On the server its tools are the ones installed there, signed in there by you,
  and call their own makers on that server's plan; Liner Code never copies a sign-in from this Mac.
  Sign in and Install there open your Terminal here on that tool's own command, run on the server by your
  `ssh`. An API key you type for a server goes to that server alone, over the same tunnel, and stays there
  in a file only you can read. Its bots can use your API endpoints and OpenCode Go too, each only once you
  switch it on for that server (or for the computer, where your sessions run on it as well), or press Move for a bot
  that thinks with one, or make one there, where the pop-up names the keys that go along, or let your bots go there by themselves (Always on, next); one whose models run on this Mac itself (localhost) never goes. This Mac then sends that endpoint and its key
  through the tunnel, again when you change one, and takes them back when you switch them off or forget the server
  while it answers. There they are held by the engine, not by the bots or their tools, which call your endpoints and
  opencode.ai through it; with “keep keys” on they also stay in a file only your account there can read, so the bots
  go on after a restart with this Mac closed. OpenCode, which runs these models, is downloaded there from its GitHub
  releases the first time one is switched on, unless it is there already, and Go's limits are read from opencode.ai with
  your Go key, as here. This Mac asks each server now and then what its bots are doing, for your
  Bots list and Inbox. What a server sends stays in its own page: it can't open an address, a file or
  a page on this Mac, and web pages from there aren't shown yet. Forget takes away this Mac's key to it and
  removes nothing else there: Liner Code goes on running, and your sign-ins and any API key you typed for it stay.
  One that can't be reached then keeps the endpoints' keys it was told to keep.
  For a server that can't be reached any more you pick, for each bot that lived there, whether it wakes on this
  Mac, from its last backup (above) or else as it was before it moved, or is deleted. The same server added under a new address stays one entry, known by its key.
  The server pushes only when you press Land there: the work's own branch to the project's remote,
  never forced and never its default branch, which needs push rights there (`gh auth login`, or a
  deploy key). Land here then fetches that branch into your folder on this Mac.
- **Always on: your bots go to live on a computer that stays on, once you were told that they do.** That is a server you reach over
  SSH, or a computer at Instabox on a paid plan. You are told as you add one, where “My bots go to live there” can be left off, or, for a
  computer you had before, where you press Keep on (a bot's settings, Where bots live, the one card that asks) or pick it under Bots live on
  in Settings; without that no bot goes by itself. The words name what leaves this Mac: their chats, their customers on Telegram and the
  keys they use. Then they move there as the point above says, one at a time and each at a quiet moment, and go on there with this Mac
  off. The keys they think with are kept on that computer, in a file only your account there can read, so they go on after it
  restarts; Keep keys there, on that computer's page, takes that back, and a no of yours stays a no. A bot that would lose something
  there stays on this Mac, says why, and goes once that is mended: a model or a project that can't be used there, a tool that isn't signed
  in, an app it uses that can't go along, an add-on it used in the last 30 days. One you switch off or bring back stays here, and Settings › Bots turns their
  going by themselves off for all. What you write to a bot while it moves is kept on this Mac, in a file only you can read, until the bot is
  there, and is sent once; where the answer was lost it shows as not sent, and only your press sends it again. A move cut off halfway
  goes on once that computer answers, or is undone once it says that it doesn't have the bot, which then wakes on this Mac again. Liner Code
  never changes your plan at Instabox, nor sets a computer there to stay on by itself.
- **Your bots on your phone, if you add one.** Point its camera at the picture in Where bots live, which works once, for ten minutes: it
  opens a page in the phone's browser that the computer your bots live on answers itself. No server of ours is in between, and the
  page loads nothing from anywhere else. The phone gets your bots' names, faces and chats from there, with what looks like a key masked.
  From it you can read, write, stop a bot and answer what it asks, where the whole of the question can be shown. You can't change a bot, open
  a session or a file, see a key or allow something for always. At Instabox the way in is a private https address that Liner Code asks Instabox
  for, and only its link opens it; Instabox passes the traffic on, so it can see it, as it can see that computer. On your own server it is
  your Tailscale (Funnel), which passes the traffic on without being able to read it, under a name that is public, or an https address you
  forward there yourself. Before the picture is shown this Mac asks that address whether it leads to that computer. The names and faces of your
  other bots, your name for that computer and the app's language are sent there too, so the phone can say which bots stay on this Mac. The
  phone keeps the cookie it was added with, that it was added, the language and, until you close the tab, what you typed and haven't sent; it
  keeps no chat. Take a phone away here and it is out at once or, where that computer doesn't answer, as soon as it does; at Instabox your
  other phones need a new picture then. If you forget a server while it is away, phones you added can still get in there until you add it
  here again, so turn it off if one of them is lost: a computer that comes to the list is asked once which phones it lets in, and lets go of them all.
- **Everything else is on this Mac**: sessions, snapshots and settings in `~/.liner-code` (see
  Where things live).

## Run it from source

```bash
npm install
npm run dev          # the engine on :7317 and the app on http://localhost:5179
npm run app:dev      # the Electron window against npm run dev (run both)
npm run app          # the Electron window from the repo, with its own engine
npm run mac          # builds build/Liner Code.app (Electron, about 300 MB)
npm run mac -- --open
npm run release      # the app zipped for GitHub Releases, with its SHA-256 (see Updates below)
npm run typecheck
npm test             # the engine's and the desktop shell's tests (node:test)
npm run test:steady -w engine   # the same, one file at a time: slower, for a busy machine where timing tests flake
```

`npm run dev` keeps sessions in `~/.liner-code`; set `LINER_HOME` to use another folder (the
window then keeps its own data under `$LINER_HOME/shell` too, so it runs beside your app). One
engine works on a folder at a time (`engine.lock` in it): beside the installed app on the same
folder, the dev engine waits 15 seconds, then stops and says to set `LINER_HOME`. While it runs,
the dev server takes `/rpc` and `/events` calls only from its own page.
`LINER_INSPECT=1` turns on the Web Inspector, Reload and Inspect Element. The app runs its engine
on Electron's own Node, so it needs no Node installed; building it needs Node 24 and Xcode's
command line tools (for the Mac addon and the icon).

The first launch plays the opening, then a setup in three steps: Look (light or dark, the accent and
the canvas), Agents (it finds the CLIs you have, and says how to get the rest) and Projects (the Git
repositories it finds, brought in only if you tick them). The **Demo**, a scripted agent with
its own **Sample project**, runs every flow with no account at all, a pair included. It's hidden:
Settings › About › Demo brings it out, and so do six taps on your button at the foot of the rail
(six more hide it again).

## How agents share the work

A session is one model or a pair (Fusion, in the app), and in both one model writes at a time (`engine/src/runtime.ts`,
`sidekick.ts`, `review.ts`; who is picked, `contracts/src/cast.ts`). Agents are optional: every
part is a bare model unless you pick one of your agents, which you make when a model should carry
instructions of its own (a soul.md, a prompt, skills, context files).

```
 One model   You ──► the model, or one of your agents ──────────────► Reviewer ──► yours

 A pair      You ──► Lead: talks to you, plans, decides ────────────► Reviewer ──► yours
                      │                  ▲                               │
                      │ one brief        │ its report, and the files     │ blocking findings go back
                      ▼ at a time        │ it changed, measured          │ to the lead, up to 2 rounds
                     Sidekick ───────────┘                               ▼
                     same folder, same access level             the lead fixes them
```

**The lead and the sidekick.** In a pair the lead owns the session: it talks to you, does the
reading that decides the plan, takes the judgment calls, and hands bounded work to a quicker model
beside it through Liner Code's own `sidekick` tool: an edit it can spell out, the same change in
many files, a test or build run it would otherwise wait on. It hands over one brief at a time and
waits for it. The sidekick works in the same folder under the session's access level, and runs
each brief as a turn of a session of its own, which it keeps between briefs, so the lead can
correct it rather than start over. A brief runs ten minutes at most, less when the lead's tool
gives up on a call sooner. The sidekick's report is a claim: the lead gets it with the files it
changed as Liner Code measured them, and reads them before it builds on them or tells you it's
done. A frontier-class sidekick gets lighter briefs and may push back; a quicker one gets
prescriptive ones.

How much goes over is yours to set, for a session in the model picker (**Sidekick does**) or for all of them in Settings: only
when you ask, tests and builds, most edits (what a pair does of itself) or all the code, where the sidekick writes every change
and the lead plans, hands over and reviews. How it works, under it, gives the same choice job by job. It is an instruction to the
lead and no lock: it still takes back what the sidekick failed at. The sidekick has an effort of its own beside the lead's.

**What you see.** A brief shows as a row under the lead's turn: its steps, its tokens, its report
and the files it changed. Stop on its row stops the sidekick alone; the session's Stop stops both.
Its approvals use the same cards as the lead's. It can't ask you anything, and it may not send
agents of its own: one that tries is stopped, and the lead is told why. A pair works with Claude
Code, Codex, OpenCode and Hermes, in any mix. A fix the Reviewer sends back carries your turn on
rather than starting one of its own, so the timeline shows one turn with one footer for all its
changes, and "done" is said once, when everything your message set off is done.

**Picking who works.** The model picker lists every model by tool, then your agents. Its
**Fusion** switch puts a sidekick beside the model you picked, filled in from what's ready, and with it on the picker
opens on who leads, who works beside it and how hard. Settings › Agents and modes › Fusion
has your pair (the lead and the sidekick) and the Reviewer, and Settings › General what new sessions start with.

| | Lead | Sidekick | Reviewer |
| --- | --- | --- | --- |
| Does | talks to you, plans, decides, reads the sidekick's work, fixes what the Reviewer sends back | the briefs the lead hands it | reads each change against five fixed criteria |
| Automatic | the best frontier model ready: Opus, else GPT Astra, Fable, Gemini, Sol, GLM… | the best quicker model that isn't the lead: DeepSeek Flash, else Sol, Sonnet, Terra, Luna… | the best model of another maker than the writers' |

Each starts on Automatic, which says what it lands on. Models are told apart by who made them,
from their names, so GPT Astra counts as OpenAI's whether it runs in Codex, Hermes or an API
endpoint, and each maker's models come from its own tool first (Claude Code for Claude, Codex for
GPT). Any model a tool here runs can be picked for any part, Chinese ones through OpenCode, Hermes
or an endpoint included, and none of it needs a Claude or ChatGPT subscription. With only OpenCode
Go there's no pair: DeepSeek Flash does it all (Go's frontier-class models never lead, as they draw
down the plan's capped allowance at many times the price) and GLM Flash reads its changes. The
picker goes tool, then source (Hermes's Nous Portal or OpenCode Go), then model, so a tool with a
hundred models is two short lists.

**The Reviewer.** When a turn changed files, the Reviewer reads the change against five fixed
criteria before it's yours; blocking findings go back to the lead, up to 2 rounds by default (3 at
most), then it's yours. It's a model of another maker than the ones that wrote the change whenever
one is ready, so they don't share blind spots, and it's never one of the writers, the sidekick
included. It's on by default. Its row under ··· at the session's top says how it stands (On, Reading,
Passed, Blocked or Off) and opens a menu: read each change or not, and who reads. A change whose check was
skipped because you'd queued a message is read afterwards, from where it started. A fix that
changed nothing isn't read a second time: it's yours, and it says so. A read is given up after ten
minutes. A few lines, or docs alone, go through as they are unless you turn on Small changes too.

**Inside Claude Code**, a lead (an agent or a bare model) brings two helpers on Haiku: an Explorer
that reads, greps and maps the code, and a Test runner that runs the tests and reports the first
useful line. One of your agents can run alone instead.

### What keeps the cost down

- **The lead hands over what it can spell out.** Edits it can specify, the same change in many
  files, and slow test or build runs go to the quicker sidekick; the lead keeps the reading that
  decides the plan, and the judgment calls.
- **Checks aren't run twice.** The lead is told not to run a check again that the sidekick ran and
  reported, unless the report or the diff gives it a reason to doubt it.
- **Haiku does the reading.** Explorer and Test runner keep long file reads and test output out
  of the lead's context, so the lead's model never pays for them.
- **You see when the cache runs out.** The composer shows when Claude's prompt cache for the
  session is likely to run out (an hour after the last turn on a plan, five minutes with an API
  key); past it a long thread is read again at full price. **Compact now** there sums it up beside
  the chat while you go on writing. Settings › General › Compact before the cache expires does that
  by itself for a long session you left, just before its cache runs out. It is off until you turn it
  on: a summary loses some detail, and it uses your plan even if you never come back.
- **Small things go to the quickest model.** Commit messages, pull request text, a
  session's new title (··· › Regenerate title, or many at once under View › Regenerate titles) and
  Reviewer decides (ALLOW or ASK for one step) run on Haiku or a mini model, not the session's own.
- **Checks have a limit.** At most 2 fix rounds by default (3 at most); after that it's yours.
- **A spending cap.** Settings › General › Session limit can stop a session at a dollar amount; your
  next message is the go-ahead for another cap's worth. A sidekick's use counts toward it. (Claude
  Code reports cost; other tools can't be held to it.)
- **You can see it all.** Every turn's tokens, cache reads and cost, by agent and model, go to
  `~/.liner-code/usage.jsonl`, and the Usage page adds them up.

## Designs

On Design Home choose **Start from an idea → Icon set**, then describe the set and press Send.
For example, try “12 weather icons, 2px stroke, rounded corners”. The selected lead model draws
the set for review. To give explicit names, open **Icon sets** on the canvas toolbar or choose
**+ → Icons** in the panel. Enter up to twelve names separated by commas and press **Draw icons**. Check the
16 px previews and keep the ones you like. Liner pins up to three drawings from your first batch
as examples. Redraw adds a version without changing pinned references. To place an icon, pick a
drawn frame, container or SVG on the canvas, open Icons and choose **Preview in frame**. Placed
icons are independent copies. You can also copy SVG or JSX and export selected SVGs as a ZIP.

Ask any agent for a screen, a page or a prototype and it draws it in the **Design** surface
beside the session (⌘⇧E), the same with Claude Code, Codex, OpenCode, Hermes, any ACP agent or a
model from an API endpoint (see API endpoints below):

```
 You: "Design the settings screen"
   │
   ▼
 Agent writes .liner/designs/settings.html          (its own Write/Edit tools; or hands the page over whole)
   │  design_show { title, path, size }            (Liner Code's MCP server, which every agent tool gets)
   ▼
 Liner Code keeps it as version n ───────────────► timeline card with a picture of it
   │  draws it out of sight at its size ─────────► the agent gets the picture, its height and its console errors back
   ▼
 Design surface: Desktop / Tablet / Phone, Live or any version, the code, light or dark
   │  pick a part and comment ─────────────────────► the agent gets the element and your words, edits, shows v(n+1)
   │  Build it ────────────────────────────────────► the agent builds it with the project's own components
   ▼  Bring back version 2 ────────────────────────► v2 goes back in the file, as v(n+1)
```

- **One file, edited in place.** A design is one self-contained HTML file in the session's folder
  (`.liner/designs/` by default). The agent changes it with its own edit tools, so a change costs
  an edit, not the whole page again; the surface draws each edit as it lands, the next drawing
  loading behind the one you see.
- **Not your project's changes.** `.liner/` goes in the repository's `info/exclude` with the first
  design and is left out of every turn's snapshot, so designs never show in the diff or a commit.
- **The agent sees what it drew.** `design_show` answers with a picture of the design at its size
  and as tall as it is (up to 2400 px), at its own pixels, with the errors it logged, so the agent
  can fix what's off before it says it's done.
- **No way into the app.** A version is drawn on its own with no origin; the live file comes from
  the session folder's own address on 127.0.0.1. An agent that can't write files (on Read only,
  say) draws a design by handing over the page; asking for it to be built is a change like any other.

## What's in it

<details>
<summary>The repository, folder by folder</summary>

```
contracts/src/index.ts     everything that crosses the wire: items, threads, events, RPC methods
contracts/src/cast.ts      who leads, who is the sidekick and who reviews, from your picks and what's ready
contracts/src/tiers.ts     the model lists casting reads: who made a model, and the frontier and quicker tiers
engine/                    the local backend (Node, TypeScript run directly, one dependency)
  src/main.ts              starts the server; prints LINER_READY {"port":…} for the shell
  src/server.ts            127.0.0.1 only: GET /events (NDJSON stream), POST /rpc, the built app
  src/api.ts               one handler per command
  src/runtime.ts           runs turns: the lead's turn, a pair's briefs to its sidekick, approvals, questions, queue and steer, the Reviewer's rounds
  src/sidekick.ts          lead + sidekick: what each is told, a brief's time cap, what the lead reads back
  src/review.ts            the Reviewer's prompt and findings, the fix the lead is sent, Reviewer decides, Claude run modes and subagents
  src/routines.ts          routines (switched off for now: ROUTINES_ON in contracts): triggers, AI steps, the code gate, actions, test runs
  src/watch.ts             auto-settle, snooze until checks finish or someone replies, running checks kept current
  src/updates.ts           Liner Code's releases on GitHub (download, check, stage) and the agent tools' own updaters
  src/release-notes.ts     what a release brings: its two files checked, or its text made into a line and points, and where they are kept
  src/surfaces.ts          files, the terminal (a Python pty bridge), gh pull requests, ports, the iOS Simulator
  src/proxy.ts             the Browser surface's proxy: console, element picking, offline
  src/designs.ts           designs: versions, the file each lives in, watching it, keeping .liner/ out of git
  src/agent-tools.ts       what agents reach of the app through mcp.ts: the Browser, the simulator, pages, designs, memory
  src/liner-tools.ts       Liner Code's own tools as agents are told of them, `sidekick` offered to a pair's lead only
  src/checkpoints.ts       a git snapshot before and after every turn (undo, diff, commit)
  src/own-git.ts           what the app's own git leaves out of a repository: its hooks, its pager, and its filters until you trust it
  src/store.ts             state.json plus an append-only log per thread
  src/bots.ts, bot-*.ts    bots: their chats, their work, memory, skills, routines and plans; servers.ts and server-mode.ts for a server of yours
  src/desk/                a bot's own computer: a desktop on a server, a browser on yours, and how you watch it and take control
  src/always-on.ts         bots that go to a computer that stays on by themselves; bot-move.ts and move-along.ts are the move
  src/phones.ts, phone/    bots on the person's phone: this Mac's half, and the door on the computer the bots live on
  src/telegram/            a bot's customers on Telegram
  src/apps-composio/       your apps for bots, through your own Composio account
  src/vault*.ts            your secrets and logins, sealed, and what keeps them out of chats and logs
  src/providers/claude.ts  Claude Code through the Claude Agent SDK (canUseTool, resume, fork)
  src/providers/codex.ts   Codex through `codex app-server` (`codex exec --json` for an older Codex), models from its own catalog
  src/providers/codex-keys.ts  the permission profiles that close Codex's sandbox to your keys and sign-ins on a Mac
  src/providers/acp.ts     any Agent Client Protocol agent: Hermes, Cursor, Grok Build and Antigravity (those three in beta), the ACP registry
  src/providers/opencode-server.ts  OpenCode through one shared `opencode serve` on 127.0.0.1 (HTTP + SSE); acp.ts for an older OpenCode
  src/providers/demo.ts    a scripted agent that leads a pair or works a brief, and the sample project it edits
  src/providers/endpoint.ts  an API endpoint as a tool: OpenCode pointed at it, whatever its protocol
ui/                        the app (React 19 + Vite), built from Liner UI
  src/liner/               the Liner UI library, copied in (npm run sync-liner refreshes it)
  src/app/                 Setup, Sidebar, Home, Session, Timeline cards, Composer, Panel and its surfaces
                           (Review, Files, Terminal, Browser, Design, Pr, Device; Routines and RoutineBuilder, off for now),
                           Compare, Usage, Settings, Agentic (your pair and the Reviewer), and the bots in bots/
  src/phone/               the page a phone opens, a build of its own (phone.html, dist-phone)
  lang/                    the app's words in Indonesian, laid over the English as it is built (npm run words)
desktop/                   the Electron shell
  src/main.ts              the window, the bridge the page calls, menus with your keys, notifications, the Dock badge
  src/engine.ts            the engine as a child process on Electron's own Node (ELECTRON_RUN_AS_NODE), restarts, your login PATH (it starts on the last launch's)
  src/code-cache.ts        the page's compiled code, kept from the last launch and used at this one
  src/keys.ts              API keys sealed with safeStorage; the Swift shell's keychain items come over once
  src/update.ts            puts a downloaded release in the app's place when you restart or quit
  src/preload.ts           window.__LINER__ and window.linerShell for the page, the traffic lights' place as CSS variables
  native/mac.mm            a Node-API addon: the window see-through to the desktop (clear or frosted), the traffic lights' frames,
                           the trackpad's tap, and Apple Intelligence's badge kept off text fields
  build.ts, package.ts     bundles the shell and compiles the addon; wraps the app with @electron/packager
mac/                       the older Swift shell (npm run mac:swift builds it into build/swift/)
scripts/                   dev runner, Mac and Windows builds (windows/: the setup), release, icon, Liner sync
engine/test/               node:test tests for the engine's pure parts and the proxy
docs/BACKEND.md            what the backend needs, now and later
```

</details>

## Where things live

<details>
<summary>Every file Liner Code keeps, and where</summary>

| What | Where |
| --- | --- |
| Projects, threads, agents, settings, groups | `~/.liner-code/state.json` |
| That state as it was before sessions moved over to pairs (0.2.5), copied once | `~/.liner-code/state.before-pairs.json` |
| That state as the last version before bots (0.3.9) left it, copied once | `~/.liner-code/state.before-bots.json` (only you can read it) |
| Routines and their runs (kept while routines are off) | `~/.liner-code/routines.json` |
| Sessions with no project ("No project") | `~/.liner-code/Scratch` (a Git repo) |
| Each thread's timeline | `~/.liner-code/threads/<id>.jsonl` |
| Sessions you imported and didn't carry on yet: their titles, folders and times, and which you had already | `~/.liner-code/imports.json` (only you can read it) |
| The names Regenerate titles took in its last run, for Undo | `~/.liner-code/titles-run.json` (only you can read it) |
| Bots and the work they were asked for (a bot's job is here), and a copy of that alone, for when an older version of Liner Code saved without it | `~/.liner-code/state.json`, `~/.liner-code/bots-state.json` |
| The save before the last of that state, and of a bot's memory, skills and answers, and one of them that was damaged | beside each, with `.bak` and `.broken` at the end of its name |
| That all bots are paused, and what to go on with when you resume | `~/.liner-code/bots-paused.json` |
| A bot's memory, and the empty folder its chat runs in | `~/.liner-code/bots/<id>/memory.json`, `~/.liner-code/bots/<id>/home/` |
| On Antigravity CLI: the settings your own sessions run agy on, with a copy of your list of MCP servers and of the settings that say who answers the model (`customModelsConfig` and `sandboxProxy` among them), so any key you wrote in those is there too. Removed when agy ends; after a crash, when Liner Code next starts (the conversations stay in agy's own folder) | `~/.liner-code/agy/own/`, readable only by you |
| On Antigravity CLI: the folders a bot's chat and its work run agy on, with agy's own record of those conversations | `~/.liner-code/bots/<id>/agy/`, readable only by you |
| A bot's skills, and the files you gave it, with when each was last read | `~/.liner-code/bots/<id>/skills.json`, `~/.liner-code/bots/<id>/files/`, `~/.liner-code/bots/<id>/files-read.json` |
| A bot's customers on Telegram: each one's messages, and how the bot is connected; of a bot that lives on a server of yours, as they were when it left | `~/.liner-code/bots/<id>/telegram/`, readable only by you |
| What a bot may tell its customers: the answers you kept, and which of its files are for them | `~/.liner-code/bots/<id>/answers.json`, `~/.liner-code/bots/<id>/files-customers.json` |
| What a bot would send in your apps and waits for you, and what came back until the bot heard it | `~/.liner-code/bots/<id>/apps.json`, readable only by you |
| Bots' own computers: each bot's browser with its sign-ins on this computer, which account of a server is whose, and what a bot is still to hear of yours there | `~/.liner-code/desks/`, a folder for each bot, and `~/.liner-code/desks.json`, readable only by you (a desktop's own files are in its account on the server, `/home/liner-desk1` and on) |
| The keys and scripts a bot's waits are woken with | `~/.liner-code/wakes/`, readable only by you |
| What agents saved to remember of a project | `~/.liner-code/memory/` |
| Tokens and cost per turn | `~/.liner-code/usage.jsonl` |
| The anonymous usage count's install id, last ping day and what was counted since | `~/.liner-code/usage.json` |
| Which engine holds the folder (one at a time) | `~/.liner-code/engine.lock` |
| Worktrees, attachments | `~/.liner-code/worktrees/`, `~/.liner-code/attachments/` |
| A team's board, its plan and its members | `~/.liner-code/swarms/` |
| Copies of the files a team's work is about to change in your folder, and a note of which, so a crash halfway is put back at the next start: there only while the work goes in. If a file you changed meanwhile couldn't be put back, its copy stays under `kept-…` until you delete it | `~/.liner-code/gather/`, readable only by you |
| Turn snapshots | `refs/liner/<thread>/<turn>-before|after` in each repo |
| A design's file, and its versions | `.liner/designs/` in the session's folder; `~/.liner-code/designs/<thread>/<design>/v<n>.html` |
| What you took out of a design, so it can come back, and a design's move to a project while it is under way | `~/.liner-code/canvas-trash/`, `~/.liner-code/attach/` |
| Which designs may have AI pictures, which pictures were made and how, and which designs you haven't touched yet | `~/.liner-code/design-pictures.json`, `~/.liner-code/design-pictures-made.json`, `~/.liner-code/design-fresh.json` |
| The Library's list and its pictures | `~/.liner-code/library.json`, `~/.liner-code/library-shots/` |
| Pictures you set behind the window and Home | `~/.liner-code/backgrounds/` |
| Add-ons with what they saved, those from npm with a folder of their own, and one being made now | `~/.liner-code/addons/`, `~/.liner-code/dsh/`, `~/.liner-code/making.json` |
| Agents you added from the registry | `~/.liner-code/agents/` |
| Folders you trusted, each with a print of what its files said then | `~/.liner-code/claude-trust.json`, readable only by you |
| Rules of your own for what agents may do, if you write that file | `~/.liner-code/patch.json` |
| API keys | `~/Library/Application Support/Liner Code/keys.json`, sealed with a key macOS keeps in the login keychain as "Liner Code Safe Storage" (the engine gets them in memory only) |
| When each of your keys was last used, for Vault: a time and which bot, never a key | `~/.liner-code/key-uses.json` |
| Secrets and logins you keep in Vault, the tokens of your Telegram bots and what opens your Composio account | `~/.liner-code/vault/vault.json`, sealed with a key of its own that sits in `keys.json` beside the API keys (run from source: in a file next to it, readable only by you) |
| The window's frame and material, and the PATH, locale and certificate files your shell gave at the last launch, to start on | `~/Library/Application Support/Liner Code/shell.json` |
| Engine log | `~/Library/Logs/Liner Code/engine.log`, and `engine.previous.log` from the launch before (a test home's own: `$LINER_HOME/logs`) |
| A downloaded update, waiting to go in, and which release's notes you have read | `~/.liner-code/updates/` |
| What the last few releases brought: their words and pictures, for What's new with no connection | `~/.liner-code/updates/notes/` |
| Apps let in through Liner MCP: their levels, last call, and only the hashes of their keys and sign-ins | `~/.liner-code/mcp-apps.json`, readable only by you |
| Where a terminal agent finds the engine, and its key and level (only while apps are let in) | `~/.liner-code/outside.json`, readable only by you |
| What Liner Security found in each project, and what Scan new pull requests has seen: each pull request's head commit and the day's count | `~/.liner-code/security/`, `~/.liner-code/security/watch.json` |
| Computers you paired, with only the hashes of their keys, and an empty folder for each | `~/.liner-code/computers.json`, readable only by you; `~/.liner-code/computers/` |
| Your servers and the moves of bots to them; the servers' tokens, and what is on its way there | `~/.liner-code/servers.json`; `~/.liner-code/servers/`, readable only by you |
| The last three backups of each bot that lives on a server of yours, with its chat, memory, routines, skills, files and its customers' chats, and when each was last tried | `~/.liner-code/backups/`, readable only by you, not encrypted |
| Always on: the computer your bots go to, which of them stay or wait and why, and what you wrote to a bot while it moves, with its files, until it was sent | `~/.liner-code/always-on.json`, `~/.liner-code/always-on/`, readable only by you |
| Your phones, by the computer they come in to: its addresses for them, Instabox's token for its own, and the phones as last heard; which computers were asked about phones, and addresses at Instabox still to be taken away | `~/.liner-code/servers/<id>.phone.json`, `~/.liner-code/servers/phones.json`, readable only by you |
| On the computer a phone comes in to: who may (each phone's name and only a hash of its cookie), the addresses it answers to, the names and faces of your other bots, and which messages came from a phone in the last 24 hours | `~/.liner-server/phone/`, readable only by your account there |
| Servers you added with their password: Liner Code's SSH key for them, the fingerprints you said yes to and how each is reached; never a password | `~/.liner-code/vps/`, readable only by you |
| Your computers at Instabox: the list of them and what was last read of each, and the key and certificates Liner Code reaches them with (your Instabox key itself is in the keychain) | `~/.liner-code/instabox/`, readable only by you |
| With `LINER_TRIPS=1`: sessions on their way back from a server of yours, until they are in, and under `kept/` what couldn't go into a project's folder, until you delete it; which are away is in `state.json`, with a print of this Mac's hardware id | `~/.liner-code/trips/`, readable only by you |
| With it, on a server of yours: sessions that go on there, their copies and what goes back, for seven days after, and longer what is nowhere else | `~/.liner-server/trips/`, readable only by your account there; the code in `~/Liner Projects` |
| On a server of yours: what its engine keeps as here, with its token, the socket it is reached by, and the keys you gave it or a bot brought along (tools, a Telegram bot, Composio) | `~/.liner-server/token`, `~/.liner-server/run/`, `~/.liner-server/server-keys.json`, `~/.liner-server/telegram-keys.json`, `~/.liner-server/composio-keys.json`, readable only by your account there |
| On a server whose bots may use your API endpoints or OpenCode Go: which ones, and their keys where you had them kept there; OpenCode, with what it keeps of their chats, for them | `~/.liner-server/server-models/`, `~/.liner-server/runners/`, readable only by your account there |
| A Linear key, a Bitbucket app password, Ping an app's secret | with the API keys, in `keys.json` |
| What it can make again: the tools, models and agents it last found, this week's failures, the last clean-up, servers it put to sleep, the port of Liner MCP | `~/.liner-code/tools.json`, `~/.liner-code/models.json`, `~/.liner-code/acp-registry.json`, `~/.liner-code/failures.json`, `~/.liner-code/maintenance.json`, `~/.liner-code/servers-asleep.json`, `~/.liner-code/mcp-port.json` |
| Folders it works in while it runs: helper programs, tools started apart from your settings or only looked at, the shell held at Read only, a running session's own key | `~/.liner-code/bin/`, `~/.liner-code/apart/`, `~/.liner-code/probe/`, `~/.liner-code/check/`, `~/.liner-code/wall/`, `~/.liner-code/surface-keys/` |
| The sample projects, once you open one | `~/.liner-code/Sample project/`, `~/.liner-code/Demo projects/` |

</details>

## Updates

Liner Code keeps itself and the agent tools current; both show in one button beside your circle at
the window's foot, and in Settings › Maintenance, each set to Automatic, Ask me, or Never. Liner Code itself starts on
Automatic. The tools are yours, so they start on Ask me.

- **Liner Code** looks at the latest release of its GitHub repository (a draft or a release marked
  pre-release is skipped) a few seconds after it opens and every six hours, or again after five
  minutes when nothing answered (no network yet). It downloads the zip
  for this Mac (`Liner-Code-<version>-mac-<arch>.zip`), checks it against the release's SHA-256
  (GitHub's own digest, or the `.sha256` file beside the zip), unpacks it and checks it again
  (bundle id `app.liner.code`, the version, and that the signature still holds), then puts it in
  place when you press Restart to update, or when you quit. When this copy was signed by a
  developer, the update has to carry the same Team ID. The beta releases are signed ad hoc and
  have no Team ID, so only the signature-still-holds check runs. A waiting copy that no longer
  checks out when it's about to go in (or when the app opens) is deleted, and Liner Code says so
  once and downloads it again. If it can't take the old copy's place, it says why next time it
  opens and links the release page instead of trying again at every quit. A copy run from source,
  from a folder you can't write to, or from the temporary folder macOS gives a downloaded app that
  hasn't been moved to Applications says so and links the release page instead. Windows is
  packaged and doesn't swap itself in: the new setup comes from the release page. When GitHub
  answers an unsigned request with 401, 403 or 404 (a private repository, or running out of
  unsigned requests), it asks again once with the GitHub CLI's sign-in (`gh auth token`), sent
  to api.github.com only.
- **What's new** stands on a card over the foot of the list while a new version is out, and once
  after an update went in, until you open it or put it away. A release may carry two files for it,
  `whats-new.json` (one line and up to four points) and `whats-new.png` (its picture, 2 MB at most).
  The look above reads them from that same release and checks them: plain words of a set length, no
  HTML or link, a whole PNG. They are kept in `~/.liner-code/updates/notes`, so they are there with no
  connection. A release without them has its notes made from its text on GitHub. Earlier releases are
  asked for only when you press ‹ in What's new: one page of the releases list, once a run, and the
  files of the one you open. So is this version's own release when you open What's new and it isn't
  here yet. With updates on Never, What's new asks GitHub for nothing and shows what is already here;
  Look again in Settings › About still looks, as you press it.
- **The agent tools** (Claude Code, Codex, OpenCode, Hermes, Grok Build) are compared with where
  each is published (npm; Hermes asks itself). When you press Update (or by themselves, set to
  Automatically), they're updated with their own updaters (`claude update`, `codex update`,
  `opencode upgrade`, `hermes update --yes`), one at a time and only while no session is working
  on that tool. Its idle sessions restart after, and resume where they were.

To publish a release: the repository is package.json's `"repository"`, or else this checkout's
GitHub origin (`npm run mac` writes it into the app, so build after adding it). Then:

```bash
npm run release -- 0.2.0             # sets the version, builds, zips, writes the .sha256
npm run release -- 0.2.0 --publish   # …and creates the release v0.2.0 with gh
LINER_WHATS_NEW=notes/0.2.0 npm run release -- 0.2.0 --publish   # …with whats-new.json and whats-new.png from that folder
```

The top of `scripts/release.sh` says how those two are made. It checks them with the app's own code
before anything is built, and without them it says so and goes on.

## Agents and models

| Provider | How | Approvals | Resume | Notes |
| --- | --- | --- | --- | --- |
| Claude Code | Claude Agent SDK, your installed `claude` | yes, every access level | yes, and real forks | plans with ExitPlanMode, asks with AskUserQuestion |
| Codex CLI | `codex app-server` | yes: commands, edits and MCP tools (an older Codex's `exec` maps access to its sandbox); on a Mac, below Full access, its sandbox can't read your keys and sign-ins (see `SECURITY_MODEL.md`) | yes | models come from `codex debug models` |
| OpenCode | `opencode serve` on 127.0.0.1 (HTTP + SSE), one process shared; ACP for an OpenCode before 2 or with `LINER_OPENCODE_ACP=1` | yes | when the agent can | any model OpenCode is set up with; each model's effort levels and price from its own list (its local server's `GET /api/model`, read once the models are loaded and again when OpenCode says they changed; asked only of OpenCode 2 or later, which has it), else its ACP session's |
| Hermes | ACP over stdio | yes | yes | depends on Hermes's own provider being up |
| Cursor, Grok Build | ACP (`cursor-agent acp`, `grok agent stdio`) | yes | when the agent can | Beta: the drivers haven't been run against the real tools yet |
| Antigravity | ACP (`agy acp`) | yes | when the agent can | Beta; models from `agy models` |
| Demo | scripted | yes | – | edits only its sample project |
| API endpoints | through OpenCode, whatever their protocol | as OpenCode | as OpenCode | Settings › Agent tools › Add more › A model from an API key |

### API endpoints

Models from an API (DeepSeek, Kimi, GLM, OpenRouter, a model in LM Studio or Ollama) run through
OpenCode, pointed at the endpoint, so they get everything it does (files, commands, approvals,
resume) and Liner Code's own tools (the Browser, designs), with no agent loop of Liner Code's own
(`engine/src/providers/endpoint.ts`). So an API model needs OpenCode installed, and never touches
your Claude Code or Codex sign-in. A session on an endpoint stays on it: other providers you set up in OpenCode, and
OpenCode's own picture and video tools, aren't there, and an agent of yours that names another provider's
model runs on the session's. The endpoint is a provider of its own in
`OPENCODE_CONFIG_CONTENT`, by the protocol it speaks:

| The endpoint speaks | OpenCode calls it with | At |
| --- | --- | --- |
| Anthropic Messages | `@ai-sdk/anthropic` | its address and `/v1`, unless it ends in that; the key as `x-api-key` and, but for Anthropic itself, as a bearer too |
| OpenAI Responses | `@ai-sdk/openai` | its address |
| OpenAI Chat Completions | `@ai-sdk/openai-compatible` | its address |

OpenCode is also told how much each model holds: what the service's own `/models` says when you
look for its models, else a size by the model's name (`contracts/src/model-limits.ts`). And which
effort levels it takes: services don't list those, so Liner Code reads them from OpenCode's own catalogue, service by service,
at a Scan, at Look again and once for a model whose levels it doesn't know, with no key and no word of yours
(`engine/src/providers/endpoint-levels.ts`). A model or a service the catalogue doesn't have shows no effort. An endpoint
added when they ran through Claude Code or Codex is the same endpoint: its sessions, bots and picks
are moved once, and a session goes on with the conversation so far.

Add one in Settings › Agent tools › Add more › A model from an API key. Pick its service and the address and protocol fill
in (`ui/src/app/services.ts`, each address checked against the service): Anthropic, DeepSeek,
Kimi, GLM (Z.ai and Zhipu), MiniMax, Fireworks and Experiential Labs (its unrestricted models filled in), OpenAI, xAI,
OpenRouter, Gemini, Qwen, Groq, Mistral, Together, SiliconFlow, NVIDIA NIM and Ollama
Cloud; LM Studio, Ollama, LiteLLM or vLLM on this Mac. Or give any other
service's address and protocol. Then its key and its models (**Scan** asks its
`/models`, and leaves out what the service says can't chat). It shows in the model picker as a tool
of its own. Fireworks' long ids read as the models people know ("accounts/fireworks/models/glm-5p3" is GLM 5.3). A PDF isn't sent to an endpoint's model: OpenCode tells it that it can't read one. An endpoint's key is sealed in the keychain with the others and goes to OpenCode's process,
under a variable of its own that the commands an agent runs don't get (local MCP servers in your own OpenCode settings do), and from the engine to the endpoint itself (never on a redirect) for
a scan, a tool's checks (Is it working?) and an add-on app's asks of its model, and nowhere else; your own Anthropic and OpenAI keys never go to another maker's endpoint,
and neither does Claude Code's or Codex's sign-in. A key a service refuses is said as that service's, with the way to its page in Settings. One on this Mac needs no key.
OpenCode sends the service an id it made for each chat (`x-opencode-session`), which OpenCode Go asks for and which says nothing of you.

## Licence

MIT, see [LICENSE](LICENSE). The app also contains other people's software under their own terms,
listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md); the Claude Agent SDK inside it is
Anthropic's and isn't covered by the MIT licence. Tool and model names belong to their owners, and
Liner Code isn't made or endorsed by any of them.
