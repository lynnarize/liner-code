# Third-party notices

Liner Code is MIT-licensed (see `LICENSE`), including its copy of Liner UI in `ui/src/liner`.
The app as built also contains the software below, each under its own terms.

| What | Version | Licence | Where it comes in |
| --- | --- | --- | --- |
| [Electron](https://github.com/electron/electron) | 44.9.3 | MIT | The app's shell. It bundles Chromium and Node.js, whose licences ship inside the app as `Contents/Resources/LICENSES.chromium.html` (Electron's own as `LICENSE.electron`) |
| [Claude Agent SDK](https://github.com/anthropics/claude-agent-sdk-typescript) | 0.3.x | © Anthropic PBC, all rights reserved; use is governed by [Anthropic's Commercial Terms](https://www.anthropic.com/legal/commercial-terms) | The engine drives Claude Code through it. **Not** covered by Liner Code's MIT licence. Its own Claude Code binary is left out: the engine runs the `claude` you installed |
| [React](https://github.com/facebook/react), React DOM | 19.x | MIT, © Meta Platforms, Inc. and affiliates | The app's pages |
| [xterm.js](https://github.com/xtermjs/xterm.js), @xterm/addon-fit | 6.x, 0.11.x | MIT, © The xterm.js authors | The Terminal surface |
| [noVNC](https://github.com/novnc/noVNC) (@novnc/novnc) | 1.7.0 | MPL 2.0, © The noVNC authors; it holds [pako](https://github.com/nodeca/pako), MIT, © Vitaly Puzrin and Andrei Tuputcyn | Shows a bot's desktop on a server. Used as it is published, unchanged: its source is at the address on the left |
| [Instrument Sans](https://github.com/Instrument/instrument-sans) (via Fontsource) | 5.x | SIL Open Font License 1.1 | The app's text face |
| [Geist Mono](https://github.com/vercel/geist-font) (via Fontsource) | 5.x | SIL Open Font License 1.1, © Vercel | Code and numbers |
| [Inter](https://github.com/rsms/inter) (via Fontsource) | 5.x | SIL Open Font License 1.1 | Text in the app |
| [Phosphor Icons](https://github.com/phosphor-icons/react) (@phosphor-icons/react) | 2.1.10 | MIT, © 2023 Phosphor Icons | The few icons the app's own set (`docs/brand/icons`) has no drawing for: Liner Design's alignment, spacing, frame, text, picture, crop and sharpen tools, and a planet and a crosshair on an agent's disc (`ph` in `ui/src/app/icons.tsx`) |
| [Lobe Icons](https://github.com/lobehub/lobe-icons) (@lobehub/icons-static-svg) | 1.101.0 | MIT, © LobeHub | The drawings of the makers' and tools' logos, one colour, in `ui/src/app/brands.ts`, and their colours in `ui/src/app/colour-logos.tsx` |
| [gilbarbara/logos](https://github.com/gilbarbara/logos), [Simple Icons](https://github.com/simple-icons/simple-icons) | – | CC0 1.0 | The logos of apps a bot may use, in `ui/src/app/bots/apps/AppLogo.tsx`: Gmail, Google Calendar, Slack, Figma and Trello from the first, HubSpot, Linear and Stripe from the second. Notion's there is Lobe Icons', and Google Drive's, Outlook's, Excel's, Teams', Discord's, Dropbox's, LinkedIn's, Instagram's and YouTube's are Phosphor's |
| [Bloub](https://github.com/meowsora/bloub) (packages/core) | 1b73d065 | MIT, © 2026 Jérémy Perret, © 2026 MeowSora | Bots' faces: their outlines, eyes, movements and the Matrix, Sticker and Flat looks, in `ui/src/app/bots/bloub`. Its licence is below |
| [OpenCode](https://github.com/anomalyco/opencode) | – | MIT, © 2025 opencode | The OpenCode Zen and OpenCode Go marks in `ui/src/app/brands.ts`, drawn from OpenCode's own. Its licence is below |

DeepSeek Harness plugins run under a loader, a set of design tokens and a host shaped after
[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (MIT, © 2026 DeepSeek): the
token names and DSH's radius and type values in `contracts/src/dsh.ts` come from its
`packages/client/ui-theme/src/styles/design-platform.css`, and the module loader, slots and host
services follow its `packages/client/modules`, `packages/host/webserver` and `packages/llm` contracts.
The tools service, `defineTool` and its schema rules in `engine/src/dsh-host.ts` and
`engine/src/dsh-shims.ts`, with some of their error messages, and the web_search and web_fetch
descriptions, follow its `packages/core/tools` and `packages/web` packages.
Its licence is below.

The source-control and tracker marks in `ui/src/app/scm-icons.tsx` (except Azure DevOps's, from
[selfhst/icons](https://github.com/selfhst/icons), CC BY 4.0), Jira's mark in `ui/src/app/bots/apps/AppLogo.tsx` and the app pictures in `ui/src/app/assets/apps` come from
[T3 Code](https://github.com/pingdotgg/t3code) (MIT, © 2026 T3 Tools Inc.). So does the guard in `desktop/src/gpu.ts` that keeps the app
up when the graphics process keeps falling (its `apps/desktop/src/app/DesktopPreReadyPlatform.ts`). Its licence is below.
How `engine/src/net-address.ts` reads the address this computer reaches the internet from, and tells a connection that went with
its network, comes from its `packages/shared/src/HostProcess.ts` and `apps/server/src/orchestration-v2/ProviderSessionManager.ts`.
How many ticks a long session's prompts share (`ui/src/app/prompt-at.ts`) and how a kept date formatter follows the computer's time
zone (`ui/src/app/when.ts`) are adapted from its `apps/web/src/components/chat/MessagesTimeline.logic.ts` and `apps/web/src/timestampFormat.ts`.
The list of characters that show as nothing (`engine/src/plain-words.ts`, `ui/src/app/bots/telegram/customer-words.ts`) follows its
`packages/shared/src/promptLinks.ts`.
How Claude Code is told where to compact and how late Codex starts the summary it writes beside a turn (`engine/src/providers/claude.ts`,
`engine/src/providers/codex-server.ts`) follow its `apps/server/src/orchestration-v2/Adapters/ClaudeAdapter.ts` and `CodexAdapter.ts`.
How news of a pull request a session follows is told apart from what was told before, and when it stops (`engine/src/pr-follow.ts`), is
adapted from its `apps/server/src/orchestration-v2/pullRequestWatch.ts`.

## Names of other products

Claude, Claude Code, Codex, OpenAI, Gemini, Grok, DeepSeek, Qwen, Kimi, GLM, MiniMax, Cursor,
OpenCode, Hermes, T3 Code and the other tool and model names and logos in the app are trademarks of their
owners. Liner Code shows them only to say which tool or model does the work, and it isn't made,
endorsed or supported by any of them.
T3 Code's name is written in the app's own type where its sessions are brought in from, and no T3 artwork is in the app: the MIT
licence below covers its source code and not its names or logos ([its trademark policy](https://github.com/pingdotgg/t3code/blob/main/TRADEMARK.md)).
Liner Code is unofficial, and not affiliated with T3 Tools Inc.
The names and logos of the apps a bot may use (Gmail, Slack, Notion and others) are trademarks of their owners too, shown
only to say which app is meant.

## DeepSeek Harness's licence

```
MIT License

Copyright (c) 2026 DeepSeek

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## OpenCode's licence

```
MIT License

Copyright (c) 2025 opencode

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## T3 Code's licence

```
MIT License

Copyright (c) 2026 T3 Tools Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Bloub's licence

```
MIT License

Copyright (c) 2026 Jérémy Perret
Copyright (c) 2026 MeowSora

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
