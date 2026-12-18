# Backend requirements

## Short version

**Version 0.1 needs no server of yours.** The backend is the *engine*, a local Node process the
app starts and stops. It talks to the agent CLIs on the Mac, and they talk to their own
providers with your own sign-ins. Nothing about your code or sessions leaves the machine except
what the agents themselves send to their model providers. The one exception is an anonymous usage
count the app sends once a day (see README, "Your accounts and your data"); Settings can turn it off.
If you set up an AI pictures model, the words of a picture you ask for go to that endpoint of yours; with Codex
installed and signed in, they can go to ChatGPT through Codex instead (see AI pictures below).
Liner Security's free checks send the names and versions of a project's dependencies (its lockfile) to the
package registry, through `npm audit` or pnpm, yarn or bun audit (see README, "Your accounts and your data").
If you add a Linear key, Linear's issues come from api.linear.app with it. If you set up Ping an app,
one line goes to your webhook when a session needs you. Apps outside Liner Code reach it only once you
let them in, and from the internet only through a way in you pick (see Liner MCP below).

A cloud backend becomes necessary only for features on the roadmap: the phone app and remote
access, routines triggered by webhooks, sharing with a team, licences and updates. The last part
of this document says what each of those needs.

## What a Mac needs to run it

| Needed | Version | Why |
| --- | --- | --- |
| macOS | 13 or newer | the shell (Electron's own floor, `LSMinimumSystemVersion` 13.0) |
| Node.js | 24 or newer | runs the engine's TypeScript directly (type stripping) |
| git | 2.30 or newer | turn snapshots, diffs, undo, commit, worktrees |
| At least one agent | signed in | Claude Code `claude auth login`, Codex `codex login`, OpenCode `opencode auth login`, Hermes `hermes model` |

The app needs no Node of its own: the Electron shell runs the engine on Electron's Node (24).
The Sample project with the Demo agent works with none of the agents installed.

## The engine

```
Electron shell ──spawns──▶ <the app's own binary, ELECTRON_RUN_AS_NODE=1> engine/src/main.ts --port 0 --ui <built app>
        │                         │  prints: LINER_READY {"port":51830}
        ▼                         ▼
 BrowserWindow ── http://127.0.0.1:port ──▶ GET  /          the built app
                                        GET  /events     NDJSON stream: hello snapshot, then events
                                        POST /rpc        { method, params } → { ok, result | error }
                                          │
                                          ├─ Claude Code   (Claude Agent SDK → your `claude`)
                                          ├─ Codex CLI     (`codex app-server`, one process a session; `codex exec --json` a turn for an older Codex)
                                          ├─ Hermes        (ACP: JSON-RPC over stdio)
                                          ├─ OpenCode      (`opencode serve` on 127.0.0.1, HTTP + SSE, one process shared; ACP on older versions)
                                          ├─ git           (snapshots under refs/liner/, worktrees)
                                          ├─ gh            (pull requests, checks; the watch reads a session's open one each minute while its checks run, for two hours at most, or it waits on it; routines poll it; `#` in the message box lists open ones)
                                          │                (Inbox, the sidebar's Inbox dot, scans of a pull request or an issue, Scan new PRs)
                                          ├─ Linear        (POST api.linear.app/graphql with the key you added, for Inbox)
                                          ├─ tailscale, cloudflared  (a way in from the internet to Liner MCP's listener, only the one you pick)
                                          ├─ python3 pty   (the Terminal surface)
                                          ├─ xcrun simctl  (the Device surface)
                                        POST /hooks/r/<id>?key=…  a routine's webhook (its own secret)
                                        POST /wake/<id>  a bot's wait ended by its command on this computer, with the wait's own key from its 0600 file (bot-wakes.ts); a server engine answers it on its socket too, so through /remote/<id>/wake/<id> as well, still only with that key
                                        ANY  /remote/<server id>/…  the window reaching one of the Mac's servers, with the app's token, passed on through its tunnel with the server's token (servers.ts)
                                        POST /outside    the stdio MCP server's calls (outside.ts), with the key in outside.json
                                        POST /promo/v1/chat/completions  a voucher's model, from OpenCode with a key of this run's, sent on to linercode.dev with the voucher (promo.ts)
                                        127.0.0.1:7318   Liner MCP's own listener, while apps are let in: /mcp and OAuth, and /computers/v1 for computers that report here
                                        127.0.0.1:<n>    one proxy per dev-server port, for the Browser surface
```

- **One contract.** `contracts/src/index.ts` types every item, event and method. The engine and
  the app both import it; change a shape there and both sides follow.
- **Events, not polling.** The engine pushes `thread`, `item`, `delta` (streamed text),
  `providers`, `settings`, `keys`, `notify`, `groups`, `routine`, `run`, `settled`, `mcp`, and the
  surfaces' streams (`term`, `devlog`). The app applies them to one store and re-renders at most
  once a frame (a timer stands in when the window paints no frames, so the Dock badge keeps up).
- **The Reviewer.** After a coder turn that edited files, a model from another family reads the
  diff against fixed criteria and answers with findings as data (`<findings>{…}</findings>`). A
  blocker goes back to the coder; after two rounds it comes to you.
- **Routines.** A trigger (schedule, a pull request or issue through `gh`, a webhook, by hand)
  starts a run; AI steps read, audit or work in a session; then the gate, in code, checks its
  rules and only it acts (merge within a daily limit, comment, label, close, hand it to you).
  `routine.test` does everything but act.
- **Maintenance** (`maintenance.ts`, Settings › Maintenance). Every rule is off until you turn it on. While one is, the
  engine cleans up every hour, a few seconds after a session is deleted, a little after the rules change, and on
  `maintenance.clean` (`dry` only says what it would take). Only worktrees in Liner's places that Liner made go, with `git
  worktree remove` (their branches and the sessions' history stay; nothing is pruned): never one a session works in, one
  with commits not pushed (with no upstream, detached included: commits no remote has and the default branch hasn't by hash
  or patch; with no default branch, no other local branch), one git can't read, one `keep` holds, or the project's own
  checkout. Projects sharing a repository each clean only their own sessions' worktrees; one with no session left is the
  top project's to decide. "Merged" is a pull request Liner saw merge, or the branch's commits on the default branch as they
  are, by patch (`git cherry`), or as one squash. Undo points of deleted sessions (`refs/liner/<id>/…`), pictures attached
  to messages and the shell's old engine logs go by their own rules. The last run is kept in `maintenance.json`, failures to
  start a tool (seven days, fifty) in `failures.json`. `maintenance.get` also lists the agent tools' processes and the Mac's
  load (`machine.ts`; `machine.load` is the load alone, no `ps`, which the app asks every couple of minutes to say when
  something runs short); `maintenance.stop` ends only one of those, its process group or its whole tree (SIGTERM, SIGKILL
  after 3 s). `thread.move` moves a session to another project (its history comes along, a worktree of its own stays
  where it is); `project.relocate` points a project whose folder moved or went at its folder again. The shell says when the Mac locks or goes on
  battery (`maintenance.power`, from Electron's powerMonitor); tool update looks, the watch's pull request looks and pulls,
  and Security's Scan new PRs then wait as Settings.background says (Balanced: while locked; Battery saver: also on
  battery; Always: never). Headless, nothing ever waits.
- **The Library** (`library.ts`, types in `contracts/src/library.ts`). What agents made that you can open, across projects:
  a page a chat showed, an .html file, a design, a document or a picture a turn added, and an app of a folder's
  `.claude/launch.json` once it has run. The list is kept in `library.json` (never a page's HTML, at most 2,000 things), from
  the store's events a few hundred milliseconds after they settle, and once from older sessions a few at a time
  (`Store.peek`), each kept as done so a restart goes on; while a turn of this computer's runs it waits, but reads a few every
  30 seconds so it ends. A start also reads again the sessions that changed after the list was last saved, so a quit in the
  middle of a change loses nothing. A change looks on disk only at that session's files and, for a canvas change, at that
  folder's designs; a slow look goes over the rest about once a minute. The event `{type: "library"}` goes out only when the
  list changed. An app's `own` says it answers on the port its entry names or the one the launcher gave it, never the
  engine's: only then does the app take its picture by itself. Headless builds no Library. `library.read` and `library.open` take a file only through `files.ts insideReal` (links followed, the real file
  inside the session's or project's folder); open hands only the listed extensions, never one marked as a program and never a
  .key that isn't a zip, looked at again just before, to `open`, `explorer.exe` (never a name with a comma, which it would
  split) or `xdg-open` with no shell. `library.change` goes through `thread.send` (or `thread.create` when the
  session is gone), and `library.start` through the launcher's Run, which keeps its ask. An app's picture is a PNG of at most
  4 MB in `library-shots/`. Nothing of it goes over the network, and none of it is reachable from Liner MCP, panels or headless.
- **Liner MCP** (`mcp-http.ts`, `mcp-apps.ts`, `mcp-oauth.ts`, `tunnel.ts`, `mcp-webhook.ts`). Apps outside Liner Code
  (Claude Code or Codex in a terminal, Claude, ChatGPT, Grok Bot, Muse) list and read sessions, pull requests, issues and
  findings, start a session, message it, wait for it, scan a pull request or an issue, and stop one. Nothing is let in until
  Settings › Liner MCP's Let other apps in is on. A terminal agent comes in on stdio (`outside.ts`, through
  `/outside`); any other app through a listener of its own on 127.0.0.1:7318 (or a free port), which answers only POST/DELETE
  `/mcp` with a Bearer key or OAuth access token, and the OAuth routes (`/.well-known/…`, `/register`, `/authorize`,
  `/token`). An app added by hand gets an `lc_…` key, shown once and kept only as its SHA-256 in `mcp-apps.json` (0600),
  for 30 days; an app that signs in itself gets a card in the app only within 15 minutes of your picking it in Add an app
  (`mcp.expectSignIn`), and is let in only once you allow it there (at most 10 cards a minute; allowing one closes the
  window; `/register`: 300 registrations a minute). Each
  call goes through one gate at the app's level: Read only; Asks first, where a start, send, answer, scan or stop waits up
  to ten minutes for your Allow; Trusted, whose sessions run at your default access but never Full access. A message or an
  answer to a session at Full access always asks. A revoked terminal agent is turned away by its name until let in again. No app answers a permission ask or changes a
  setting, and each gets 60 calls a minute. From the internet (off unless picked): Tailscale Funnel (`tailscale funnel --bg
  <port>`, taken down with `tailscale funnel --https=443 off`), a Cloudflare quick tunnel (`cloudflared tunnel --url
  http://127.0.0.1:<port>`, a new trycloudflare.com address each start), or your own https address. Each start lists its
  steps for Settings (`Tunnel.checks`: tool, signed in, Funnel on, :443 free, started), and once up the engine GETs its own
  public `/.well-known/oauth-protected-resource/mcp` and expects its own address back, then every 5 minutes and on
  `mcp.checkAgain`; `mcp.halt` stops a start that hangs. The engine's own
  server still takes no host but its own. Ping an app posts `{event, session title, app}` with your secret to your https
  webhook when a session starts waiting on you: never to this computer or a private network, no redirects, 10 seconds, two
  retries.
- **Other computers** (`computers.ts`, types in `contracts/src/computers.ts`). A computer that runs Liner Code headless
  reports here through Liner MCP's listener (so only while apps are let in, and from outside only through the way in you
  picked), under `/computers/v1`. It starts every call; this Mac never connects to it. Every route takes JSON only (415
  otherwise) and answers JSON:
  - `GET /package/<code>/liner-code-headless.tgz` (a live pairing code, not used up, tries counted with `/pair`'s; 403 for a
    wrong one) and `GET /package/liner-code-headless.tgz` (a paired computer's key): the headless package this Liner Code
    carries (`headless/liner-code-headless.tgz` beside the bundled engine, put there by scripts/build-mac.sh and
    build-win.sh; from source dist/liner-code-headless-<version>.tgz; or LINER_HEADLESS_PACK), read once at start and sent
    from memory as `application/gzip` with content-length, `x-liner-sha256` and no-store. 404 with a plain word when there
    is none. `/config` also carries `version` and `packageSha256`.
  - `POST /pair` (no key) `{code, name, facts}` → `{computerId, key}`. The code comes from `computers.pair`: 8 letters from
    an alphabet with no look-alikes, shown `XXXX-XXXX`, one use, 10 minutes, in memory only. 10 tries a minute from anyone
    (429 past it); a wrong or run-out code is 403. The key is `lcc_` and 32 random bytes, kept only as its SHA-256 in
    `computers.json` (0600). The computer gets a project of its own whose folder is an empty one, `<home>/computers/<id>/`.
  - Every other route needs `Authorization: Bearer lcc_…` (401 without a good one), 120 calls a minute (429 past it).
  - `GET /config` → `{name, endpoints, keys, botAnswers, keepKeys, access, opencodeGo}`: only the endpoints you let it use, and
    only their keys (`endpoint.<id>`); with OpenCode Go on and a key found (pasted into Liner Code first, else OpenCode's own
    with `readGoKey`, `computers.goSource` says which), also `keys["opencode-go"]`, else `opencodeGo: false` and no key. Any
    change to what a computer's config gives it (an endpoint's key, an endpoint taken out of Settings, the Go key) queues a
    config command for that computer alone.
  - `POST /events` `{epoch, facts?, threads?, events: [{seq, event}]}` → `{ack}`. At most 500 events, 500 sessions and 4 MiB
    (413 past any), one push in flight per computer (429 before the body is read), 507 while its mirrors are over their
    budget, 400 without an `epoch`. Each
    of its sessions is mirrored as a Thread with `remote: {computerId, threadId}` and the id `r-<computerId>-<threadId>`
    (an id must be `[\w-]{1,64}`), carrying only what the sidebar and chat show (never a worktree, tool session, queue or
    grants); `thread`, `thread.removed`, `item`, `timeline` and `notify` events are written through the store as if they
    happened here (items made again field by field, `itemOf`), the rest ignored, `delta` included: the computer sends whole
    items. `epoch` names the computer's numbering: a new one starts the ack from 0, and within one an event at or below the
    ack is a repeat and is dropped; `ack` is the highest seq kept. A notification is titled with the computer's name first.
  - `GET /inbox?wait=1` → `{commands}`: at once when something waits, else after 50 seconds with none; one long-poll per
    computer (a newer one ends the older). Commands: `send`, `stop`, `approval` (with `grant` and `scope` as given),
    `proposal`, `question` (what you did to a mirror),
    `config` (after `computers.update`), `forget`. `POST /inbox/ack` `{ids}` drops them; one handed out and not acked is
    handed out again after a minute.
  On a mirror `thread.send`, `thread.stop`, `approval.answer`, `proposal.answer` and `question.answer` queue a command and never run here (the ask
  shows as answered once the computer's push says so); reads of its timeline and your own sorting (pin, snooze, settle, group,
  archive, read) work; `thread.remove` removes only the mirror (later pushes don't bring it back); anything else is refused
  (`api.ts`, and `Runtime.mirror` as the last line). Neither the restart's carrying on, a limit's reopening, warm-ups, prompt
  checks nor the Reviewer touch a mirror, and the store keeps a mirror's asks and status as the computer last said across
  this engine's restarts; one not heard from for 10 minutes has its working mirrors shown idle with a notice
  (`Computers.sweep`, every minute), and neither ⌘Q nor Quit when they finish counts mirrors. Liner MCP's tools leave
  mirrors and their project out, except a mirror an app started itself (`startedBy`): with `Settings.appSessionsOn` a
  paired computer's id (settings.save takes "mac", "ask" or a paired id; forget sets it back to "mac", and "ask" too once no computer is left), `liner_start` picks the id
  there (`th_` + 16 hex), puts the mirror at once (running, "Starting on <name>…" or "Waiting for <name> to wake" when it
  wasn't heard from for 2 minutes), asks first as before, and queues `{kind: "start", threadId, text, title, folder, repo?,
  agent?}` (repo: the origin when it's https, user and password taken out, or ssh; agent: only a `provider:model`), and
  says where it started. With "ask", `liner_start` without `where` starts nothing and answers (not as an error) that the app
  should ask the person, naming the places; `where` ("mac", or a computer's name or id, any case) then picks one. Under a
  fixed rule a `where` naming another place is refused. Caps per computer: 500 events and 4 MiB a push, 500 inbox commands, 200 mirrors and 500 MB
  of mirror logs, read from the files (its oldest mirrors go past either; its newest alone keeps its latest items up to half;
  a notice says so), items only of the kinds a chat shows and at most 512 KB each, with every field that names a file taken
  out. When port 7318 is taken, the listener falls back to the port it fell back to last time (`<home>/mcp-port.json`)
  before any free one, so a local address given out keeps working. A pushed session or event never lands on one of this
  Mac's sessions, another computer's mirror or another project (`Computers.own`). The computer is treated as hostile: see
  `SECURITY_MODEL.md`, "A computer you pair may be compromised". Its key used from two places sets `twoCopiesAt`; the keys this Mac sends it are written over as "[key]" in what comes back
  (`redact`). Pair through Tailscale Funnel or your own address: a Cloudflare quick tunnel ends TLS at Cloudflare, which then
  sees `/config`'s keys. Forget can't take back keys a compromised computer copied: revoke them at the provider.
  `computers.forget` takes the key back at once (from then on it may only fetch its `forget` command
  and ack it, for 7 days), and removes the mirrors, the project and its folder. The app hears `computers` events.
- **Environments over SSH** (`ssh-env.ts`, types `SshHost`, `SshRun`, `SshLink`, `SshVia` in `contracts/src/computers.ts`).
  A paired computer that this Mac set up itself over the person's own `ssh`, and reaches through a reverse tunnel it keeps
  open, so neither a public address here nor an open port there is needed. The pairing and the routes are the ones above.
  - The SSH door: a listener of its own on 127.0.0.1 (port 0), separate from Liner MCP's and never turning it on, that
    serves only `/computers/v1` through `Computers.serve`. It answers only `Host: 127.0.0.1` or `localhost`, with any
    port or none (a call over the tunnel's socket sends `localhost`), refuses any request with an `Origin` (403), and runs only while an SSH environment exists or a
    run is going. `Computers.pairCode` makes its codes, in the same code book as `computers.pair` (10 minutes, once).
  - `environments.hosts` → `SshHost[]`: the plain `Host` names in `~/.ssh/config` (Includes followed relative to `~/.ssh`,
    globs in the last part; patterns with `*`, `?` or `!` left out; keys and `known_hosts` never read), with `User`,
    `HostName` and `Port`.
  - `environments.add` `{target, fetchNode?}` → `{runId}` at once; `environments.run` `{runId}` → `SshRun`; `environments.cancel`
    `{runId}` kills what runs and forgets a computer the run half paired. A run for a target already going answers its id;
    `fetchNode` carries on a run that stopped with the problem `node`, under the same id. Runs are kept 5 minutes after they
    end. The steps: `reach` (a probe over `sh -s`: `$HOME`, system, cores, free memory, Node, what of Liner is there; Linux
    and macOS on x64 or arm64 only; a `$HOME` that isn't a plain absolute path short enough for a socket stops it), `node` (24 or newer, `~/.liner-headless/node` first; with `fetchNode` the official 24.x build
    from nodejs.org, checked against the SHA-256 pinned in `ssh-env.ts`), `copy` (the package over ssh's stdin, its SHA-256
    checked there after the same folder check as `PREPARE`'s, which Fetch Node makes too, `npm install --prefix ~/.liner-headless/app --omit=optional`; skipped when that version is there), `start`
    (`PREPARE` there: `~/.liner-headless` made 0700 and checked to be the account's own, the home not writable by others, a
    stale socket removed; then the tunnel, with `ControlPath=none` so it never rides on a shared master, to the socket `<home>/.liner-headless/mac.sock`, kept in `Computer.ssh.socket`;
    then `liner start --to unix:<socket>` with the code in `LINER_PAIR_CODE`, its script waiting for the socket to answer;
    then, only after it paired, `liner service install`, whose result is the fact), `pair` (waits up to 30 s for the
    computer to call in through that tunnel since it opened; "Already paired with this Mac" for one already paired to this
    socket, which gets a fresh kept tunnel), `keys` (`computers.update` with every endpoint, Go off, `ask`, keep keys
    on, and `Computer.ssh` set). Problems: `host-key` and `key` (with the line for the person to run), `unreachable`,
    `node`, `platform`, `package`, `other`.
  - `environments.links` → `{[computerId]: SshLink}`: each tunnel `connected` (ssh up, and the computer heard from since
    this ssh started and in the last 2 minutes), `connecting` (ssh starting or up and not heard from yet, under 2 minutes),
    or `offline` with a sentence. Tunnels start with the engine, come back after ssh ends (2 s, doubling to 60 s; each
    start runs `PREPARE` first) and stop with it; `computers.forget` on one keeps its tunnel 20 seconds so it hears, then
    runs `cleanupScript` there (only if the pairing there is still that computer's: `liner service remove`, pairing and
    keys removed, `liner quit`), then stops the tunnel, and the door once nothing needs it. A run that fails or is
    cancelled after the computer paired runs the same script.
  - `environments.agents` → `{[computerId]: EnvAgent}`: what a session started there with no agent named runs on, worked
    out here as the headless picks its first (`Computers.agents`): OpenCode Go when it is on and OpenCode is fetched there,
    else the first endpoint it may use whose tool is fetched there (`ready: true`), else Go or its first usable endpoint
    with `ready: false`; absent when it may use nothing. Go's model isn't known here.
  - `environments.start` `{computerId, projectId, text}` → the mirror `Thread`: a session of the person's own started there
    from Home, queued as `liner_start` does on a computer (`repo` the project's origin with credentials out, `folder` its
    folder's name, the title from the text, the computer's first agent). A computer's own project, or a computer not paired,
    is refused.
- **Pull requests and issues** (`worklists.ts`, `sourcecontrol.ts`). GitHub's come from `gh` in each project's folder
  (`gh pr list`, `gh pr view`, `gh issue list`, `gh issue view`, `gh api user`), Linear's from its API with your key; each
  list is kept for Settings › Source control & issues' refresh (`worklistRefresh`, 120 seconds), and a project that can't be
  read is named with why. Inbox shows both. Once it has been opened on this Mac, the sidebar reads the open pull requests
  and issues every refresh (60 seconds at the least, 0 for never) while the window shows, for its dot. An opened pull
  request reads `worklists.checks` (`gh pr checks --json`, whose exit 1 or 8 for failing or pending checks still carries
  the list) and `worklists.comments` (`gh pr|issue view --json comments`, or Linear's `issue.comments`); Fix in a session
  reads `worklists.checkLog` (`gh run view --job N --log-failed`, its last 40 lines). Only a press posts:
  `worklists.comment` (`gh pr|issue comment N --body-file -`, or Linear's `commentCreate`) and `worklists.review`
  (`gh pr review N --approve|--request-changes|--comment --body-file -`), the words on stdin, never in an argument; the
  Demo's are kept in memory and posted nowhere. Open a session on it and Start a
  session from it use `thread.create`, Merge uses `pr.merge` after a confirm. The Source control scan asks each tool it
  finds for its version and its sign-in, never a token; a Linear key or a Bitbucket app password sits in the keychain as
  `scm.linear` or `scm.bitbucket` (the Bitbucket one is used for nothing yet).
- **Scans of pull requests and issues** (`security-targets.ts`, `security-watch.ts`). A read-only Liner Security session of
  your own tool (sealed when a Specialist runs it), reading through `gh pr view`, `gh pr diff` or `gh issue view` (a Linear
  issue can't be scanned yet); a head
  commit that isn't here is fetched with `git fetch --no-tags --no-write-fetch-head origin pull/<n>/head` (objects only).
  Comment posts its summary with `gh pr|issue comment --body-file -` on a second press. Scan new PRs, off by default, is a
  60-second timer that looks every five minutes at the least while a window is open, and scans a pull request that opens or
  gets new commits: one at a time, never a draft, at most ten a day, resting one whose scan keeps failing to start
  (`security/watch.json`).
- **Bots** (`bots.ts`, `bot-tools.ts`, `bot-memory.ts`, `bot-words.ts`, types in `contracts/src/bots.ts`). A bot is a
  name, a face, one job with a version, a model of Claude Code or Codex, a limit and a pause, kept in `state.json` with
  the work it was asked for (`botTasks`). Its chat is a session of its own (`Thread.bot`) in a hidden project
  (`Project.kind "bot"`, an empty folder at `<home>/bots/<id>/home`) that no list, picker, search or clean-up holds; it only
  talks, at Read only, with the bot's own tools (`bot_work`, `bot_status`, `bot_job`, `bot_remember`, `bot_forget`,
  `bot_ask`). Its memory is `<home>/bots/<id>/memory.json`. `bot_work` makes a task (the same short name is the same task,
  never a second), and the engine starts one at a time a bot: an ordinary session (`Thread.work`) in the project, in a
  worktree of its own made through `thread.create`, sent the brief as the bot's message once the worktree is set up. When
  that session's turn ends (done, failed or stopped; waiting on you isn't an end) its last words go into the chat once as a
  `result` (id `res_<task>`), and the bot's model hears them in one turn when its chat is free (`Runtime.wakeBot`; `heard`
  is put as that turn begins). The task is marked working with its session's id before the session is made, and a result
  is logged before its task ends, so as the engine starts (`Bots.start`, after sessions cut off have carried on) work is
  briefed, ended or said gone exactly once. Deleting a work session before it ended says gone; deleting a bot keeps its
  name and face while its work is there, and stops what it has going. Archiving a work session before it ended ends the work
  as stopped. A wake turn that fails or runs out of plan before the bot says a word gives back what it carried (no longer
  `heard`); it goes after the chat's next turn that ends well, as the engine starts, or as the bot is turned on again.
  `bots.land` is the person's: it commits what the worktree has on its branch with the work's title and merges it into the
  project's checkout with no hooks, and takes a conflict back. It counts and lands all the copy changed, also for a project
  in a folder of a bigger repository, and refuses to write over a path git doesn't track in the person's folder, or to land
  a changed submodule. `bots.*` are refused headless. Nothing of it goes over the network.
- **Bots waking by themselves** (`bot-wakes.ts`, `bot-wake-words.ts`, `bot-wake-tools.ts`, types in `contracts/src/wakes.ts`,
  kept as `botRoutines`, `botWaits` and `wakeRuns` in `state.json`, the newest 500 runs). A routine is made only by the
  person (`bots.addRoutine`, or `bots.answerRoutine` yes on the bot's `routineoffer` card from `bot_routine`). A 30-second
  tick finds what is due: a routine's next time is saved (and written at once) before its run starts; a check runs its
  command with no shell for 60 seconds and makes a run only when it printed something new. Before a run: the routine's and
  the bot's weekly caps, then the tool's plan windows (read through `askLimits`, paced: one at a time, good for 4 minutes, a
  failed read waits 5 to 60): at 90% or out of usage the run waits for the reset (on proof, 3 waits or 8 days at most) or
  is skipped. A due run is given one turn in the bot's own chat by `bots.ts deliver`, after what came back there and before
  group work (`Runtime.wakeBot` with `woke`, which marks the turn's item `wake`). Its turn is cut past 20 minutes, 5 quiet
  minutes, or 3 times its routine's usual size; `wake_quiet` and `wake_failed` end it quiet or failed; a post notifies once;
  3 identical failures stop the routine. Runs missed while the engine was off are joined into one (under 12 hours late) or
  skipped; a run cut by a restart is marked from its chat's carry-on. `bot_wait` makes a wait with a key and a script in
  `<home>/wakes` (port read from `<home>/wakes/port`, written by `main.ts`); `POST /wake/<id>` ends it. `bots.away` gathers
  "While you were away". After a restart only one turn of a bot carries on at once: the rest wait in `Bots.deferred` and
  carry on through `deliver` (`Runtime.deferCarry`, `carryLater`).
  A daily time with `zone` (IANA, sent by the app with every daily routine it adds or changes, and with Add on an offer;
  this engine's own otherwise) is read on that zone's clock and days (`nextAt`, Intl offsets, right across a clock change).
  `bots.endWait` (End it now on a wait's row) ends a wait as its command would, through the same `woke` and hourly limit.
- **Your server** (`contracts/src/servers.ts`). A server runs this same engine in server mode: `LINER_SERVER=1` (`main.ts`,
  `server-mode.ts`), home `LINER_HOME` or `~/.liner-server`, token in `<home>/token` (0600, made once, never argv, env or
  stdin), listening on 127.0.0.1 and on `<home>/run/engine.sock` (folder 0700, socket 0600, a stale one removed) with the
  same handler (`server.ts` `socket`; Host only `127.0.0.1`/`localhost`, which the Mac's engine names); its stdin closing
  doesn't stop it; the usage ping, the update check, Liner MCP's listener and the Funnel are off; `Snapshot.server` is
  `{ name: hostname, zone }`. SIGTERM (and `server.restartWhenIdle`) stops new turns and wakes (`Runtime.draining`,
  `Bots.draining`), waits for the turns going (`SERVER_DRAIN_MS`, 25 minutes; `LINER_DRAIN_MS` for a test), then quits.
  `server.facts` (host, OS, arch, uptime, memory, version, zone, Claude Code and Codex installed and signed in, told by
  whether their sign-in file exists, bots and how many run), `server.bots` (each live bot and what it is doing). On a
  server, `bots.land` pushes instead of merging (`bots.ts` push): the copy committed on its own branch with no hooks, then
  `git push origin <b>:refs/heads/<b>`, never forced or to the remote's default branch; `BotTask.pushed` says so. Land here
  on the Mac (`servers.landHere`, `land-here.ts`) finds the folder whose `origin` is the same repository (`land.ts`
  `repoKey`), fetches into `refs/liner/landing/<b>`, refuses unless its tip is the commit the server pushed (`sha`, kept in
  `BotTask.pushed.sha`) and merges with Land's guards. A server engine clones no project whose remote is a folder unless
  `LINER_ALLOW_LOCAL_ORIGIN=1` is set on it (only the tests' stand-in server, which shares the test's disk).
- **Moves** (`bot-move.ts`, every engine's half; the Mac drives them in `servers.ts`, `servers.*` with `server.move`
  events). `move.plan` (the bot, each live group it is in and those groups' bots, 6 at most; the projects, each with its
  `origin`; refused while anything of them turns, works, asks or is due), `move.prepare` (find each project by its remote,
  else clone it into `~/Liner Projects` with no hooks), `move.out` (freeze the bots, `Bot.lives` leaving, saved first; the
  bundle; the same id again gives it again), `move.adopt` (once per id, refused for a bot live here or one here whose
  `Bot.epoch` is as high, a frozen one replaced; homes made in this engine's folder, timelines written whole, routines'
  projects mapped, tasks whose session stayed get `on`, each bot a version on so its next turn opens fresh and an epoch on;
  the bots arrive frozen, `Bot.lives` arriving), `move.gone`, `move.live` (the last step, once the source marked them gone:
  the arriving bots wake and their missed routines catch up; refused once disowned), `move.holds` (arriving counts as
  holding), `move.keep`, `move.disown` (freezes for good what this engine took in under the move, live or arriving, and
  what it froze as its source). Each half is kept in `botMoves` in `state.json`. A frozen bot starts nothing here: no turn,
  wake, check, carry-on or group work, and every change to it is refused with where it lives. Take it back anyway
  (`servers.takeBack`) works for a move from a server that can't be reached and for a move to one stuck at adopt, confirm or
  live (at live with a warning): the Mac's `BotMove.reclaim` makes its copy live with an epoch above both copies, the move is
  `forced`, and that server owes a `move.disown` (kept in `servers.json`): until it has heard it, the Mac asks it nothing
  else (`rpcVia`, the facts ping) and the proxy answers 503. `servers.bots` and a plan back leave out a bot the Mac holds
  live with an epoch as high (`ServerBot.epoch`). `move.adopt` vets the bundle first (`bot-move.ts` vet): ids new here or the
  incoming bots' own, chats rebuilt with Read access in their bots' homes, schedules through `checkWhen`, checks switched off
  (`stopped.by` "move"; `MovePlan.checks` lists their commands), only ended work; `move.plan` also refuses a limited or queued
  chat and chats over `MOVE_BUNDLE_MAX`.
- **Group chats** (`bot-groups.ts`, `BotGroup` in `contracts/src/bots.ts`, kept as `botGroups` in `state.json`, with asks
  between bots as `botAsks`; a save from before them loads with none). A group is 1 to 6 bots (`members`, the lead first,
  `leadId` its first) and maybe the helper (`helper`), in one project of the person's. A save from step two (a lead and the
  helper, no `members`, plan rows `who: "lead"`) is read as its lead alone and its lead's row as it loads (`groupAsSaved`), and
  its started plan's old task keys (`g-<plan>-lead`) count as the lead row's, so a restart never starts it again. Its chat is a
  session in the lead's hidden home with `Thread.bot` (the lead) and `Thread.room` (the group's id), so every list, search and
  clean-up that leaves a bot's chat out leaves it out too. The lead is told the group's words there (`groupSoul`: the members
  with their jobs and limits, its own job and memory read only) and offered only `group_plan`, `group_status`, `group_ask` and
  `bot_ask` (MCP server env `LINER_BOT=room`). `group_plan` takes one row per member by name (`rows: [{bot, part, title?,
  brief?}]`); a member given nothing is left out as "Not needed for this", and at the group's first Start a member whose row is
  out leaves the group. Only the person's `botGroups.start` makes one task per row with work (key `g-<plan>-<bot id or
  helper>`), each with `botId` the member that does it, in that member's own line, where its own work goes before group work
  (`after` says "After “…”, its own job"); the helper's (`BotTask.helper`, `botId` the lead) goes in the group's helper line,
  one session for the group (`helperThreadId`). Results go to the group's chat once (`res_<task>`) and are heard by the
  group's current lead (`groupResultPrompt`, each piece named by its bot). A member other than the lead speaks from a seat:
  `Thread.seat` (the group's id) with `Thread.bot` the member, in its own hidden home, made the first time it must speak, told
  `seatSoul` and the group's last 30 lines, offered `group_ask` and `group_status` (`LINER_BOT=seat`); its last words each turn
  are copied into the group chat as a `groupsay` item. `group_ask` makes a `BotAsk` (hand-on 1 from a turn the person or a
  result began, n+1 from one answering an ask of hand-on n, refused past 4); the asked bot is woken in its seat, or the lead in
  the chat (`Sender` wake `ask`), and its answer goes back to the asker once (`answer`, `BotAsk.heard`). An asked bot that
  asks others first leaves its ask `relaying` (the new asks name it as `parent`): its answer is its words in the turn that
  hears theirs. The turns that answered or heard an ask (`BotAsk.turns`) are never copied as a seat's own words, so one cut by
  Stop or a restart shows nothing. An ask cut by a restart is asked once more; a second cut drops it and the asker hears so;
  an answer whose hearing was cut (`BotAsk.hearing`) is heard again, never carried on. One turn at a time for each bot across its own
  chat, the groups it leads and its seats: the person first, then its own chat, then groups. Each brief, result, ask and
  answer adds one to `between`; at 20 the group holds (`heldBy: "count"`), and the person's own words set it back to 0.
  `botGroups.say` sends the person's words to one member's seat alone (a `groupsay` with `by: "you"`), not waking the lead. A
  group work session that runs out of plan puts one warning note naming its bot (`gl_<task>_…`). `botGroups.bringIn` and
  `botGroups.takeOut` change the members; taking out the lead moves the chat to the next member (its home, model and a fresh
  context) before the bot's work ends, closes a question the old lead left open (expired), and wakes the new lead for what
  waits; taken-out work ends stopped (`BotTask.stoppedBy: "out"`), never carries on by itself at a usage reset, and its asks
  drop. Each turn of a group chat names the lead it ran under (turn item `bot`). `botGroups.again` makes new work with
  the same brief for work that failed or stopped; `botGroups.toHelper` hands a bot's piece that hasn't started, or is out of
  plan, to the helper. `botGroups.stop` holds the group: its running turns stop and its work is marked `held` (not ended);
  `botGroups.goOn` tells a session cut off mid-turn to go on. `botGroups.end` stops unfinished work for good with no result in
  the closed chat; `botGroups.undoEnd` brings the chat back. Deleting a bot takes it out of its groups; a group ends when no
  bot is left, or when its project is removed. All `botGroups.*` (`create`, `update`, `row`, `bringIn`, `takeOut`, `again`,
  `toHelper`, `say`, `facts`, `start`, `stop`, `goOn`, `end`, `undoEnd`) are the app's, behind the token like every `/rpc`
  call; no agent tool reaches them. Events: `bot.group`, `bot.group.removed`, `bot.ask`. Nothing of it goes over the network.
  Only a turn that answers the person sends the end-of-turn notice: none for a seat, nor for a chat or work turn a bot or Liner
  started (a wake, a brief); a group sends one "the work is done" notice when a started plan's work has all ended
  (`GroupPlan.told`). Every bot session (`OpenOptions.chat` or `botWork`) runs Claude Code with its cron, wake-up and remote
  trigger tools denied, the schedule and loop skills off and auto-memory and turn reminders off (`claude.ts`).
- **Worktrees.** A session can run in a worktree of its own; a project's setup command (like
  `npm install`) runs there before the first turn.
- **Turns.** For each message: snapshot the tree, open or reuse the provider session, map its
  stream into items (text, thinking, tool calls, plan, approval, question, proposal), wait on
  you where it must, then snapshot again and write a checkpoint item with the files changed.
- **Lead + sidekick** (`sidekick.ts`). A pair's lead owns the session and hands bounded work to a quicker model through
  the `sidekick` tool on Liner Code's MCP server (`liner-tools.ts`, offered to a pair's lead only); the runtime runs each
  brief as one turn of the sidekick's own session in the same folder, ten minutes at most. Who works on a new session is
  picked as Pair, Best or Fast (`contracts/src/cast.ts`).
- **Queue and steer.** Messages written during a turn queue and go as one message when it ends;
  steering pushes into a running Claude Code turn at its next step.
- **Model lists.** Each tool is asked which models it has, with each model's effort levels, by a listing that runs no
  model turn: at launch when the saved list (`models.json`) is half a day old or the tool's version changed, on Check
  again in Agent tools, and in the checks behind each tool's Is it working? (30 seconds each). Claude Code: the Agent SDK's `supportedModels()` on a session
  with no prompt (`~/.liner-code/probe`, your user settings only, 30 seconds), and a second one with the older models in
  its picker (`modelPicker`) only when its answer isn't kept yet for that account and `claude --version`. Codex: `codex
  debug models` (20 seconds). Antigravity: `agy models` (30 seconds). OpenCode 2 and later: `GET /api/model` for the probe
  folder on its local server (the shared `opencode serve` when a session has one up, else one started for the ask and ended
  after it), read once the server says the folder's models are loaded (`model.updated`), its whole process group ended past
  30 seconds or on a stop, and asked again whenever a running server says its models changed; an older OpenCode, or one
  whose list fails, and every other ACP agent: `initialize` and `session/new` in the probe folder (45 seconds), then it is ended. All
  run with the engine's environment; only a model's id, name, description, group, levels, default and price are kept.
- **Design icons** use the existing authenticated RPC and model routes. `icons.draw` calls
  `Runtime.plain` for Claude and configured plain endpoints or `Runtime.quiet` for other selected tools
  with a temporary working directory. Usage is logged under `design-icons`. Four concurrent requests
  per handler, three minutes per request, cancelled by `icons.stop` or engine shutdown. The prompt
  and path grammar live in `contracts/src/icon-sets.ts`. The response holds drafts only.
  `icons.list/read/save` manage versioned sets in each design's `assets/icons-<id>.json` with an
  expected revision on update. `icons.preview` returns HTML and one operation against a drawn frame.
  Confirming uses `canvas.frame.apply` with that frame's base revision and the usual undo history.
- **AI pictures** (optional). An endpoint of yours that speaks OpenAI's Images API, set up in Settings › Agent tools
  (`settings.pictures`, its key in the keychain as `pictureKey(id)`). The engine posts to its `/images/generations`
  for Liner Design's pictures (your press in the Picture pane, `pictures.make`; an agent's `design_picture` after a card,
  unless the design file says not to ask), with the lean's colours, and for one landscape picture for the dots behind
  Home (`wallpaper.draw`, your press of Draw it: the words you typed and nothing else). Both go through one request in `engine/src/pictures.ts`: https only (http only on this Mac), no
  redirects, the answer capped at 40 MB, a linked picture fetched without the key and never from a private network, only
  picture bytes kept, the key only in the header and taken out of every error. Each picture is charged to that account.
  Change it (`pictures.change`: cut out, sharpen, recolour to the lean, a matching set) posts the picture to the endpoint's
  `/images/edits` as a form, for OpenAI's gpt-image models only; what an endpoint can't do is listed in `pictures.models`' `can`.
- **AI pictures through Codex** (optional, no setting). When the runtime's look found the Codex CLI installed and signed in,
  `pictures.models` lists "ChatGPT, via Codex" (id `codex`) after your endpoints. Each ask, or change, runs one
  `codex exec --json --ephemeral` (the command line is `codexPictureArgs` in `engine/src/pictures-codex.ts`) in a fresh
  temporary folder, its only writable root (on a Mac under a permission profile that reads only the system's folders and Codex's own program), with the person's own Codex config and rules left out (`--ignore-user-config --ignore-rules`), no MCP servers, no shell, no web search and no agents, the words fenced as a description, told to make up to four
  takes with Codex's own image tool; those land under `~/.codex/generated_images/<thread id>/`, which the engine reads after the run and removes; a picture to change is copied in and attached with `-i`. Only the
  words, the lean's colours and that one picture go, through Codex to OpenAI, counted against your ChatGPT plan. The
  pictures are checked by their bytes, moved into the design's `assets/`, and the folder removed; Stop ends Codex's
  process group (seven minutes at most). Every picture made or added is recorded in `~/.liner-code/design-pictures-made.json`
  (who made it, the words, when, the ask its takes share, its SHA-256), which `pictures.list` reads against the files.
  Checked on the real Codex 0.177.1 with one picture on a Mac: the profile is taken, the image tool works without the shell,
  your config is left out and the sign-in still works, pictures land in that thread folder. Not yet checked: several pictures
  in one run, `-i` for Change it, other platforms.
- **Pictures of your own.** The one behind a session (`background.*`) and the one drawn as dots behind Home
  (`wallpaper.*`) are kept apart under `~/.liner-code/backgrounds` (`own.jpg`, `dots.jpg`), made JPEGs with `sips`;
  neither is sent anywhere. The dots are drawn in the app from that picture, words or a built-in scene.
- **Storage.** `state.json` (written atomically, debounced) and one append-only JSONL log per
  thread; the newest line for an item wins and the log is rewritten when it grows. This is fine
  to tens of thousands of items per thread. Past that, move to `node:sqlite` (built into Node)
  with the same item model.

### Adding a provider

Implement `Provider` in `engine/src/providers/types.ts`: `detect(env)` says whether it's installed
and which models it has, `open(options)` returns a session whose `turn(text, sink, signal)` streams
into the `TurnSink`. Any agent that speaks the Agent Client Protocol is one line in `acp.ts`
(Gemini CLI, Goose, claude-code-acp, Cursor's ACP mode).

## Security model

- The server listens on **127.0.0.1 only**, and `/rpc` and `/events` must carry the random token the
  shell generates at launch (compared in constant time); `/rpc` takes only `application/json` (415 otherwise); the few
  other routes each have their own key or one-time token, listed in `SECURITY_MODEL.md`. Other apps and web pages on the
  Mac can't drive your agents. Under `npm run dev` the Vite server adds the token itself, so it refuses `/rpc` and
  `/events` from any Origin but localhost, 127.0.0.1 or [::1] on its own port.
- **One engine to a home.** `<home>/engine.lock` holds the pid and start time of the engine using it (`store.ts`
  `holdHome`). A second engine on the same home (`npm run dev` beside the app) waits 15 seconds for the first to let go,
  then exits with code 3, which the shell doesn't restart; a lock whose engine has gone is taken over.
- **Keys** are sealed with Electron's safeStorage (its key sits in the login keychain). The shell
  hands them to the engine once, over its standard input (never its environment, which other processes can read), and the engine passes them only to the tool that uses them (Anthropic → Claude Code
  when billing is set to the key; OpenAI → Codex). An API endpoint's key also goes from the engine to that endpoint
  itself, never on a redirect, for Find its models, a tool's checks (Is it working?) and an add-on app's asks (`endpoint.ts`, `plain.ts`).
  They are never written to disk or sent to the app.
  A voucher is the exception: no tool gets it. OpenCode runs its model against the engine's `/promo/v1` with a key made
  for that run, and the engine adds the voucher as it sends each call on to linercode.dev (`promo.ts`).
- **Approvals** come from the agent's own permission system (Claude Code's `canUseTool`, ACP's
  `session/request_permission`). In Full access the **guard** still asks before force pushes,
  `rm -rf`, `sudo`, publishing, `curl | sh` and similar.
- **Liner MCP's listener** is a second door on 127.0.0.1, open only while apps are let in. It serves `/mcp` and OAuth and
  nothing of the app (`/rpc`, `/events`, `/surface`, `/outside` and the UI are 404 there), answers only its own address or
  the tunnel's public host, and lets a call in only with an app's key or a sign-in you allowed, at that app's level.
- ACP agents read and write files **inside the project**, and read what they were handed (attachments, a long output
  saved for them), links followed; other paths are refused. At Auto they may also read a temporary folder or a place
  outside that holds no key (one file anywhere, a folder outside home) and write in a temporary folder (`acp.ts`
  `tempPlace`, `readableOutside`). Keys and git's own folder are never among those, and an ask to reach them, or to
  write elsewhere outside, still comes to you, as `SECURITY_MODEL.md` says. Liner's own key places count among them: a
  headless home whole, the desktop's key files in `~/.liner-code`, and `/proc/<pid>/{environ,cmdline,mem,maps}`.
- Codex runs a command it judges read-only inside its own sandbox without asking. On a Mac, below Full access, the engine
  hands each Codex thread two permission profiles (`codex-keys.ts`, in thread/start's `config`, with `default_permissions`
  naming the one it opens under, which Codex needs to run a turn) and picks one on every turn
  (`permissions`): they read and write as Codex's read-only and workspace-write sandboxes did, with the places that hold keys
  and sign-ins closed to reading, so such a read fails in Codex's sandbox, or comes to you when Codex asks to step out of
  it. Codex on Windows or Linux, or one that doesn't take profiles, keeps the old sandbox.
- Snapshots go through a **throwaway git index**: your staging area is never touched, and undo
  writes files back without changing what's staged.

## When a cloud backend is needed

| Feature (board) | What it needs | A fit with your other projects |
| --- | --- | --- |
| Phone app, remote control (Phone) | a relay that pairs a phone with this Mac's engine, end-to-end encrypted; push notifications | a small WebSocket relay on Railway or Fly.io; APNs; or Tailscale for a self-hosted path |
| Routines on webhooks (Routines, RoutineTrigger) | a public URL that forwards signed webhooks to the Mac, and a queue for when it's asleep | Vercel Functions + Upstash Redis (queue) + the relay |
| Team sharing (Share access, workspaces) | accounts, auth, shared agent definitions; transcripts only if encrypted | Vercel + Upstash + Resend sign-in links (as on the Liner UI site) |
| Licences and updates | licence check, a Sparkle appcast, notarized downloads | Ko-fi webhook → Upstash (as Liner UI Pro), appcast on Vercel |
| API-key models without a CLI | nothing server-side: the engine calls the provider directly, or via OpenCode | – |
| Crash reports | opt-in only | Sentry, or nothing |

None of these should ever proxy model traffic: calls go from the Mac to the provider, on your account.
