<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/icon-dark.png">
  <img src=".github/readme/icon.png" width="112" alt="Liner Code icon">
</picture>

# Liner Code

**Your coding agents, with a real app around them.**

[![Release](https://img.shields.io/github/v/release/lynnarize/liner-code?include_prereleases&label=release&color=2f6fe4&style=flat-square)](https://github.com/lynnarize/liner-code/releases/latest)
[![Status](https://img.shields.io/badge/status-beta-2f6fe4?style=flat-square)](CHANGELOG.md)
[![License](https://img.shields.io/github/license/lynnarize/liner-code?color=4a4f59&style=flat-square)](LICENSE)

[![Download for macOS](https://img.shields.io/badge/Download_for_macOS-.dmg-e2412f?logo=apple&logoColor=white&style=for-the-badge)](https://github.com/lynnarize/liner-code/releases/latest)
&nbsp;
[![Download for Windows](https://img.shields.io/badge/Download_for_Windows-.exe-1b1d22?logo=windows&logoColor=white&style=for-the-badge)](https://github.com/lynnarize/liner-code/releases/latest)

[Website](https://linercode.dev) · [Guide](docs/GUIDE.md) · [Privacy](docs/PRIVACY.md) · [Changelog](CHANGELOG.md)

<br>

<img src=".github/readme/hero.webp" width="100%" alt="Liner Code 0.4.0: Run the coding agents you already pay for, above a light-mode window with its rail, the sessions list, a plan and agents at work">

</div>

## What it is

Liner Code is a desktop app for the coding agents you already have. It runs Claude Code, Codex, OpenCode and Hermes on your
Mac or PC with your own sign-ins, so there is no new subscription. In place of a terminal log you get plans to approve,
questions to answer, and a diff to read after every turn.

It also works with models from an API key, such as DeepSeek, Kimi or OpenRouter, once OpenCode is installed. Cursor, Grok Build
and Antigravity are in beta.

## Features

**Coding**

- **Lead + sidekick.** A strong model plans and talks to you. It hands the simpler edits and test runs to a quicker model
  beside it, then reads what came back.
- **Every turn is a diff.** Liner Code takes a git snapshot before and after each turn, so you can undo it, commit it, or ask
  about a single line.
- **A second opinion.** A model from another maker reads any sizeable change before it's yours. What it finds goes back to be fixed.
- **Everything beside the session.** Changes, files, a browser, a terminal and the pull request open in one panel.
- **Models side by side.** Send one prompt to several models, see what each cost, and keep the best answer.

**Design and security**

- **Designs.** Ask any agent for a screen and it draws it in real HTML. Point at a part to change it, then press Build it.
- **Liner Security.** Your own agent looks for holes in a project without changing it, and a model from another
  maker can check each finding.

**Bots**

- **A teammate with one job.** A bot has a name, a memory and a chat that never ends. Ask it for work and it starts the session,
  then tells you how it went.
- **Routines.** It can wake up on a schedule, or when a build fails or a pull request opens. Its work stays in a copy until you
  press Land.

**Workshop:** ask for something Liner Code doesn't have, and an agent makes it as an add-on.

The [guide](docs/GUIDE.md) explains how the agents share the work.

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

<sub>Taken in 0.4.0 on the sample project, with scripted replies.</sub>

## Install

1. Have Git and one of [Claude Code](https://code.claude.com), [Codex CLI](https://github.com/openai/codex),
   [OpenCode](https://opencode.ai) or [Hermes](https://github.com/nousresearch/hermes-agent), signed in.
2. Download the [latest release](https://github.com/lynnarize/liner-code/releases/latest): the `.dmg` for a Mac with
   Apple silicon (macOS 13 or later), or the `setup.exe` for Windows x64.
3. The beta isn't notarized or code-signed yet, so your computer stops the first open. On a Mac, press **Open Anyway** in
   System Settings › Privacy & Security. On Windows, choose **More info › Run anyway**.

Stuck? See the [guide](docs/GUIDE.md#install-the-beta) or ask in [Discussions](https://github.com/lynnarize/liner-code/discussions).

## Your data

Your sign-ins stay with each tool, and your prompts go from it straight to its own provider. Only the optional voucher model
runs through Liner Code's site. An anonymous daily count is on until you turn it off in Settings › About.
[Everything the app sends and keeps](docs/PRIVACY.md).

## Run from source

Needs Node 24.

```bash
npm install
npm run dev        # the engine and the app on http://localhost:5179
npm run app:dev    # the desktop window, in a second terminal
```

More in [Developing](docs/DEVELOPING.md) and [Contributing](CONTRIBUTING.md).

## Licence

[MIT](LICENSE). Other people's software in the app is listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md); the Claude Agent SDK is Anthropic's and isn't covered by the MIT licence.
Tool and model names belong to their owners, and none of them made or endorse Liner Code.
