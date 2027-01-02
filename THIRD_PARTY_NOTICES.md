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
| [Devicon](https://github.com/devicons/devicon) | 2.18.0 | MIT, © 2015 konpa | The logos of tools a bot may install, in `ui/src/app/bots/apps/AppLogo.tsx`: Playwright, Sentry and Supabase |
| [Bloub](https://github.com/meowsora/bloub) (packages/core) | 1b73d065 | MIT, © 2026 Jérémy Perret, © 2026 MeowSora | Bots' faces: their outlines, eyes, movements and the Matrix, Sticker and Flat looks, in `ui/src/app/bots/bloub`. Its licence is below |
| [TinyASR](https://github.com/dkaraush/tinyasr) | c2e03f26 | Apache 2.0, © dkaraush | Turns speech into text: its WebAssembly build as it is, `ui/src/app/voice/tinyasr.wasm`, and `mic.js` beside it after its web page. The languages it reads are downloaded from its repository when you pick them, under the same licence; they were trained mostly on [YODAS v3](https://huggingface.co/datasets/espnet/yodas3), CC BY 3.0. Its licence is below |
| [Silero VAD](https://github.com/snakers4/silero-vad) | – | MIT, © 2020-present Silero Team | Tells speech from silence; downloaded with the first language |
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

## TinyASR's licence

```
Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright [yyyy] [name of copyright owner]

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
```
