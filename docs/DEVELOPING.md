# Developing

Running Liner Code from its source, what is in the repository, and publishing a release. Tests and pull requests are in
[CONTRIBUTING.md](../CONTRIBUTING.md).

## Run it from source

```bash
npm install
npm run dev          # the engine on :7317 and the app on http://localhost:5179
npm run app:dev      # the Electron window against npm run dev (run both)
npm run app          # the Electron window from the repo, with its own engine
npm run mac          # builds build/Liner Code.app (Electron, about 300 MB)
npm run mac -- --open
npm run release      # the app zipped for GitHub Releases, with its SHA-256 (see Publish a release below)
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
  src/agent-tools.ts       what agents reach of the app through mcp.ts (or mcp-server.ts in the engine): the Browser, the simulator, pages, designs, memory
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

## Publish a release

To publish a release: the repository is package.json's `"repository"`, or else this checkout's
GitHub origin (`npm run mac` writes it into the app, so build after adding it). Then:

```bash
npm run release -- 0.2.0             # sets the version, builds, zips, writes the .sha256
npm run release -- 0.2.0 --publish   # …and creates the release v0.2.0 with gh
LINER_WHATS_NEW=notes/0.2.0 npm run release -- 0.2.0 --publish   # …with whats-new.json and whats-new.png from that folder
```

The top of `scripts/release.sh` says how those two are made. It checks them with the app's own code
before anything is built, and without them it says so and goes on.
