# Backend requirements

## Short version

**It needs no server of yours.** The backend is the *engine*, a local Node process the
app starts and stops. It talks to the agent CLIs on the Mac, and they talk to their own
providers with your own sign-ins. What leaves the machine of your code and sessions is what the
agents themselves send to their model providers, and what you connect or press. README, "Your accounts and your
data", lists all of it. In short: an anonymous usage count goes once a day, which Settings can turn off.
If you set up an AI pictures model, the words of a picture you ask for go to that endpoint of yours; with Codex
installed and signed in, they can go to ChatGPT through Codex instead (see AI pictures below).
Liner Security's free checks send the names and versions of a project's dependencies (its lockfile) to the
package registry, through `npm audit` or pnpm, yarn or bun audit.
A bot you connect to Telegram talks to api.telegram.org, and one you let use your apps to composio.dev (see below).
A bot can open web pages in a computer of its own (Bots' own computers, below).
Your bots go to live on a computer of yours that stays on by themselves, once you were told that they do (Always on, below).
If you add a Linear key, Linear's issues come from api.linear.app with it. If you set up Ping an app,
one line goes to your webhook when a session needs you. Apps outside Liner Code reach it only once you
let them in, and from the internet only through a way in you pick (see Liner MCP below).

A cloud backend becomes necessary only for features on the roadmap: the phone app and remote
access, routines triggered by webhooks, sharing with a team, and licences. The last part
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
                                          ├─ OpenCode      (`opencode serve` on 127.0.0.1, HTTP + SSE, one process shared, bots' chats on one of their own; ACP on older versions)
                                          ├─ git           (snapshots under refs/liner/, worktrees)
                                          ├─ gh            (pull requests, checks; the watch reads a session's open one each minute while its checks run, for two hours at most, or it waits on it; routines poll it; `#` in the message box lists open ones)
                                          │                (Inbox, what Inbox's name on the rail says, scans of a pull request or an issue, Scan new PRs)
                                          ├─ Linear        (POST api.linear.app/graphql with the key you added, for Inbox)
                                          ├─ tailscale, cloudflared  (a way in from the internet to Liner MCP's listener, only the one you pick)
                                          ├─ python3 pty   (the Terminal surface)
                                          ├─ xcrun simctl  (the Device surface)
                                        POST /surface    an agent's MCP tools, with its session's own key (mcp.ts, mcp-server.ts)
                                        ANY  /addon-check/<token>/…, /dsh/<token>/…  an add-on's page looked at, and a DeepSeek Harness plugin's own program, each with a token of this run's
                                        GET  /health, the empty frame a panel is written into  nothing to read there, so no guard
                                        POST /hooks/r/<id>?key=…  a routine's webhook (its own secret; none is taken while routines are off)
                                        POST /wake/<id>  a bot's wait ended by its command on this computer, with the wait's own key from its 0600 file (bot-wakes.ts); a server engine answers it on its socket too, so through /remote/<id>/wake/<id> as well, still only with that key
                                        GET  /apps/signed-in  the person's browser, or the shell for a sign-in page inside the window, back from Composio's sign-in: no token, only while one waits, only its own state, once (apps-composio/account.ts)
                                        GET  /desk/<bot>/live, POST /desk/<bot>/hand  a bot's own computer as a window watches it, and the person's hand there, with the app's token and that window's view (desk/service.ts)
                                        GET  /voice/<file>  a downloaded language, for the window that turns speech into text, with the app's token (voice.ts)
                                        ANY  /remote/<server id>/…  the window reaching one of the Mac's servers, with the app's token, passed on through its tunnel with the server's token (servers.ts)
                                        POST /outside    the stdio MCP server's calls (outside.ts), with the key in outside.json
                                        POST /promo/v1/chat/completions  a voucher's model, from OpenCode with a key of this run's, sent on to linercode.dev with the voucher (promo.ts)
                                        127.0.0.1:7318   Liner MCP's own listener, while apps are let in: /mcp and OAuth, and /computers/v1 for computers that report here
                                        127.0.0.1:<n>    one proxy per dev-server port, for the Browser surface
                                        127.0.0.1:7328   on a server alone, while a phone is added there: the phone's door, /p/ and nothing else (phone/door.ts)
```

- **One contract.** `contracts/src/index.ts` types every item, event and method. The engine and
  the app both import it; change a shape there and both sides follow.
- **Events, not polling.** The engine pushes `thread`, `item`, `delta` (streamed text),
  `providers`, `settings`, `keys`, `notify`, `groups`, `routine`, `run`, `settled`, `mcp`, the
  surfaces' streams (`term`, `devlog`), and one or more for each feature below (`EngineEvent`). The app applies them to one store and re-renders at most
  once a frame (a timer stands in when the window paints no frames, so the Dock badge keeps up).
- **The Reviewer.** After a coder turn that edited files, a model from another family reads the
  diff against fixed criteria and answers with findings as data (`<findings>{…}</findings>`). A
  blocker goes back to the coder; after two rounds it comes to you.
- **Routines.** A trigger (schedule, a pull request or issue through `gh`, a webhook, by hand)
  starts a run; AI steps read, audit or work in a session; then the gate, in code, checks its
  rules and only it acts (merge within a daily limit, comment, label, close, hand it to you).
  `routine.test` does everything but act.
- **Settings' defaults** (`settings.defaults`, `settings.restore`; `contracts/src/restore.ts`). The app keeps no copy of a default: it asks for the
  settings as they are before anyone changes one (`store.ts` `defaultSettings`) and compares with those. `settings.restore` puts named settings back to them, one with no
  default word going unset, and answers what they were, which `was` hands back for Undo. It goes through `settings.save`, so each is checked and takes effect as a change by hand,
  and it refuses any name that isn't in `RESTORES` or `BY_ITSELF`: no list of things a person made (accounts, keys, rules, shortcuts, added models), and not the
  language or the anonymous counts. `BY_ITSELF` are put back only one at a time, by the arrow beside each, never with their place: what you may spend, who may come in and how far
  panels reach. Letting other apps in, put back by Undo, lets in no terminal agent you turned away; only switching it on by hand does.
- **Maintenance** (`maintenance.ts`, Settings › Maintenance). Every rule is off until you turn it on. While one is, the
  engine cleans up every hour, a few seconds after a session is deleted, a little after the rules change, and on
  `maintenance.clean` (`dry` only says what it would take; `maintenance.room` measures what worktrees, undo points, pictures and logs take now, and what one press would free, a
  worktree both the rules and `worktrees.clean` would take counted once and measured once, with the names of what is in them and in no branch). `worktrees.clean` takes the worktrees of sessions put away and keeps to the rules too: none of a project set to Never, none with a local file where `keep` holds any, none on a commit no branch has; `only` names the ones the person was asked about. Only worktrees in Liner's places that Liner made go, with `git
  worktree remove` (their branches and the sessions' history stay; nothing is pruned): never one a session works in, one
  with commits not pushed (with no upstream, detached included: commits no remote has and the default branch hasn't by hash
  or patch; with no default branch, no other local branch), one git can't read, one `keep` holds, or the project's own
  checkout. Projects sharing a repository each clean only their own sessions' worktrees; one with no session left is the
  top project's to decide. "Merged" is a pull request Liner saw merge, or the branch's commits on the default branch as they
  are, by patch (`git cherry`), or as one squash. Undo points of deleted sessions (`refs/liner/<id>/…`), pictures attached
  to messages and the shell's old engine logs go by their own rules. The last run is kept in `maintenance.json`, failures to
  start a tool (seven days, fifty) in `failures.json`. `maintenance.get` also lists the agent tools' processes and the Mac's
  load (`machine.ts`; `machine.load` is the load alone, no `ps`, with how much of the processors is in use now in percent (`cpuUse`), which
  the app asks every couple of minutes to say when something runs short, and every four seconds while the row over a team of 20 agents or
  more is in sight); `maintenance.stop` ends only one of those, its process group or its whole tree (SIGTERM, SIGKILL
  after 3 s). `thread.move` moves a session to another project (its history comes along, a worktree of its own stays
  where it is); `project.relocate` points a project whose folder moved or went at its folder again. The shell says when the Mac locks or goes on
  battery (`maintenance.power`, from Electron's powerMonitor); tool update looks, the watch's pull request looks and pulls,
  and Security's Scan new PRs then wait as Settings.background says (Balanced: while locked; Battery saver: also on
  battery; Always: never). Headless, nothing ever waits.
- **What a release brings** (`release-notes.ts`, held by `updates.ts`). `updates.check` reads the latest release's `whats-new.json` and
  `whats-new.png` beside the look, or makes the notes from its Markdown (`notesFromText`: the first sentence with bold in it, then four
  bullets under Added, else Changed), and keeps them in `<home>/updates/notes/<version>.json` and `.png`, the newest five, with a print of
  what they were made from so the same release is read once. `Updates.unread` is the one there is still to tell of: a newer version that is
  out and not put away, unless `updateApp` is `off`, else this version after it took an older one's place (`state.json` keeps `ran`, the
  version that ran last, and `arrived`). `updates.notes` `{version?, step?: "older"}` → `NotesView` (the notes, the versions beside them, or
  `missing`: `off`, `offline`, `none`), `updates.picture` `{version}` → `{mime, data}` or null, `updates.notesSeen` `{version}` as they are
  opened or put away. The list of releases is one page, asked for at the first `older` and held for the run. `scripts/release.sh` checks the
  two files with `folderProblems`, the same code. The card is `ui/src/app/NotesCard.tsx`, the dialog `PatchNotes.tsx`, what its button does
  `patch-notes.ts`.
- **A session's name** (`titles.ts`, what the model is asked in `session-title.ts`). The first message gives it (`memory.ts titleFrom`);
  `thread.retitle` has the quick model (`runtime.writerFor`) name one session from what was said, and `titles.regenerate` (`unclear` or
  `all`) goes over many through the same code, one after another, the newest first. It says how it goes in `titles` events and ends at
  `titles.stop` or after three failures in a row. `Thread.named` says whose a name is: `you` once you typed one, for good, so a run
  never takes it; `model`; or unset, when it counts as Liner's only if it is what the first message gives. `titles.look` counts them,
  reading each log only as far as its first message. A new name moves nothing in the list (`store.setTitle`). The old names are written to
  `titles-run.json` before each session takes its new one, and `titles.undo` puts back those you haven't renamed since, after a restart
  too; with an `id`, it undoes the last `thread.retitle` of that session.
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
  4 MB in `library-shots/`. So are the still pictures (JPEG) of a page in a file and of a design's frames that draw by script:
  `library.picture` gives the one kept, whether it is stale (the thing, its file or its session changed after it was taken) and where the
  page's file is served; the app takes a new one out of sight (`desktop/src/main.ts still`, one at a time, `ui/src/app/library-still.ts`)
  and `library.pictured` keeps it. What a page may load meanwhile is in `desktop/src/still.ts`. Nothing else of it goes over the network, and none of it is reachable from Liner MCP, panels or headless.
  `botId` names the bot whose work made a thing, kept in the index so it outlives the session.
- **Sessions from other tools** (`imports.ts`, a reader a tool in `imports/`, the list in `imported.ts`, types in `contracts/src/imports.ts`). The sources are Claude Code, OpenCode,
  Codex, T3 Code and Hermes, each read from its own store and never written to (`imports/db.ts` opens a database read-only). `imports.sources` counts what each has, `imports.bring` takes the
  sources that stand from now on and lets go of the rest, `imports.list` gives the rows, `imports.open` reads one transcript (its newest 4,000 items) and makes its session, and `imports.clear` takes
  them all off. The event `{type: "imports"}` goes out only when the list changed. Nothing runs on a timer: `imports.list` answers at once and then, at most once a minute, reads the stores of the sources
  that stand. The list is `<home>/imports.json`: the sources, the rows, and the tools' sessions that were here once, so one deleted here doesn't come back.
  A session opened and not carried on has `Thread.imported`, keeps its own time and lists no folder (`Project.imported` is one made only for it); its first message takes the mark
  off (`store.ts`), and it goes on by the tool's own id (an OpenCode or Claude Code one with no folder is told what was said instead). A session T3 Code ran carries on in the tool that ran it. Left out: folders that are gone, temporary ones and Liner Code's own, runs of a program or a
  sub-agent, archived sessions, and those already here. No request goes out for any of it.
- **One folder, one row** (`main-folder.ts`). A folder is known by its real path, and a git worktree by the folder it came from, read from git's own files without running it: `project.add`, `projects.scan`,
  `github.repos` (`path`, `projectId` of a copy that is here) and the imports all go by it. `project.update` with `offRecents` keeps when a folder was taken off Recents (`Project.offRecents`); it is back once a session there is newer.
- **Search** (`search.ts`, types in `contracts/src/search.ts`). The person's own ⌘K search, never an agent's (theirs is
  `sessions_search`, inside one project). `search.messages` looks through every session that isn't archived and every bot's chat (none
  while bots are hidden), one hit a session; what was said is kept in memory by each log's size and time, at most 40 million
  characters, and let go after 10 minutes unused. `search.files` matches paths in the person's own projects, listed with git and
  good for 15 seconds. Each answers within about a third of a second with what it has, and says `more` until it has read all.
  Nothing is written to disk or sent anywhere.
- **Liner MCP** (`mcp-http.ts`, `mcp-apps.ts`, `mcp-oauth.ts`, `tunnel.ts`, `mcp-webhook.ts`). Apps outside Liner Code
  (Claude Code or Codex in a terminal, Claude, ChatGPT, Grok Bot, Muse) list and read sessions, pull requests, issues and
  findings, start a session, message it, wait for it, scan a pull request or an issue, and stop one. Nothing is let in until
  Settings › MCP and add-ons › Let other apps in is on. A terminal agent comes in on stdio (`outside.ts`, through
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
    `proposal`, `question` (what you did to a mirror; `send` has `agent` when you picked another model and `effort` when you picked how
    hard it thinks, `""` for the model's own default, which the session goes on with as when it is changed in the app: `thread.update`, then the message. One it can't run is said in the session with the words
    you wrote, and the message isn't sent),
    `config` (after `computers.update`), `forget`. `POST /inbox/ack` `{ids}` drops them; one handed out and not acked is
    handed out again after a minute, and at once with any later one of its session, or when that Liner just started (`&fresh=1`), so a
    session's commands always go together and in order; the computer knows by its id one it works at already.
    `send` and `start` carry `files` (`{id, name, size, sha256}`, 25 MB each, 20 at most) for what was attached; the computer fetches each with
    `GET /file/<id>`, only while that message waits in its own inbox, and drops one whose SHA-256 is another.
  - `POST /answer/<id>` `{result}` or `{error}`: what an `ask` command was asked. An `ask` `{method, threadId, params}` is one of the calls in
    `ASKS` (`contracts/src/computers.ts`: the changes, commit, push and pull request of a session's folder, its files, its commands and
    skills, its ports, its title and access), handed out once, never kept and never acked. The computer runs it with its own engine for a session it has told this
    Mac of (`headless/asks.ts`), and both sides take the params field by field (`askParams`). Here the answer is waited for (30 seconds, 4 minutes
    where a model writes or the network is asked), taken once, from that computer alone, and made again field by field (`computer-asks.ts`). A
    computer says it can with `ComputerFacts.asks`; one that sleeps or runs an older Liner Code is refused at once with why.
  On a mirror `thread.send`, `thread.stop`, `approval.answer`, `proposal.answer` and `question.answer` queue a command and never run here (the ask
  shows as answered once the computer's push says so); reads of its timeline and your own sorting (pin, snooze, settle, group,
  archive, read) work; `thread.remove` removes only the mirror (later pushes don't bring it back); a call in `ASKS` is asked of its computer; `term.open` and `browser.proxy` go over the person's
  `ssh` to a computer reached that way (`env-reach.ts`, `Computer.shell`): a Terminal is `ssh` itself in the session's folder there, and a site is
  `ssh -L` from a free port of 127.0.0.1 to that computer's localhost, shown under `<computer id>.localhost` so it shares no cookies with this
  Mac's pages; anything else is refused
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
    checked there after the same folder check as `PREPARE`'s, which Fetch Node makes too, `npm install --prefix ~/.liner-headless/app --omit=optional`; skipped when that version is there, but for an update), `start`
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
  - `environments.agents` → `{[computerId]: EnvTools}`, for every paired computer (`Computers.agents`): what a session there can run
    on. The computer says it in its facts (`ComputerFacts.tools`: Go, each endpoint, and Claude Code and Codex where they are
    installed there, each with its models by the names a session's agent has and the efforts each takes, or `why` it runs nothing now), checked field by field
    (`toolsOf`) and held to what it may use now: an endpoint's name and models are Settings' own, and one switched on since is
    there at once. One on an older Liner Code says none: it is told by what 0.3.9 runs (chat endpoints through OpenCode, Anthropic's
    protocol through the Claude Code fetched for it, Responses not at all) and the Go models this Mac's OpenCode
    lists. `first` (`go.ts` `firstTool`) is one on a key that works; unset while another on a key is still "fetching", as a session waits for that rather
    than spend the person's own sign-in unasked; then Claude Code or Codex; never a refused key. `switches`: it takes `agent` with a message;
    `behind`: added over SSH or at Instabox, and older than this Mac's or silent on its tools.
  - On the computer (`headless/daemon.ts` `tools`, `headless/go.ts`): the relay notes a model call's 401, or a 403 that says the
    key, unless its body is about a model, a limit, money or a region (`relay.ts` `refuses`), keeps it hashed in `refused.json`, and
    clears it with a good answer or another key; after a day it may be picked again (`doubt`), and is no first until it was taken once. An endpoint at this Mac's own address (`onThisComputer`) is that computer's there: `doubt` too, and never first
    (`go.ts` `awayFrom`, `unasked`). With no model named a
    session starts by the same `firstTool`, and on a refused key where there is nothing else. A start or a message whose tool is still
    being got ready waits for it (`held`: a minute; 20 while OpenCode is really being downloaded, which the session says), beside the inbox and with the session's
    messages behind it in order (`reporter.ts` `runOnItsOwn`), and reads as at work meanwhile (`doing`); a stop ends every one that came before it for its session and still waits, also in the same
    answer (`stopWaits`), and says so in the session with the words you wrote; one that waits as Liner there stops isn't acked, so it comes again. Go's
    list is asked for again a minute after it failed, OpenCode's fetch after 15. Claude Code and Codex join the engine's tools only once their program is there (PATH, else `~/.local/bin`) and
    their sign-in file is (`sign-ins.ts`), looked at every 5 seconds by `stat` alone; they get neither the relay's tokens nor
    OpenCode's folders (`Runtime.envFor`), and no `ANTHROPIC_API_KEY` of a shell's. The facts go at once when any of it changes.
  - `environments.start` `{computerId, projectId, text, agent?, effort?, files?}` → the mirror `Thread`: a session of the person's own started there
    from Home, queued as `liner_start` does on a computer (`repo` the project's origin with credentials out, `folder` its
    folder's name, the title from the text, `agent` the model picked, checked against `environments.agents` first and refused with why). With none
    picked the computer chooses, but where this Mac knows better (an older Liner Code there, a key known here to be refused) it is
    named. A computer's own project, or a computer not paired, is refused.
  - `environments.update` `{computerId}` → `{runId}`, read with `environments.run`: this Mac's package copied over the one there, whatever its
    version, the Liner there stopped once it says itself that no session works (`quitScript`) and started again on the pairing it
    has, so its sessions, their numbering, keys and settings stay. Refused while a mirror of its works or waits for an answer. One at Instabox is
    woken for it and held awake to the end (`SshRoute.hold`, `Instabox.hold`), and nothing else is done to it meanwhile. One stopped halfway is
    started again.
  - `computers.goSource` → `{source, refused?}`: `refused` when opencode.ai turns away the key a computer would get, asked of its
    usage address (`go.ts` `goTaken`; only an answer that says the key is bad counts, so a filter's 403 doesn't). `environments.agents` (1.5 s at most) and
    a start there (3 s) ask too, where a computer has Go on (`Computers.goWord`). A no is asked again after five minutes and stands a day at most, a yes after
    five, or 30 where nobody looks at the key; no answer isn't a no, and a no ends when a computer says its service took the key since.
- **Pull requests and issues** (`worklists.ts`, `sourcecontrol.ts`). GitHub's come from `gh` in each project's folder
  (`gh pr list`, `gh pr view`, `gh issue list`, `gh issue view`, `gh api user`), Linear's from its API with your key; each
  list is kept for the refresh Settings › Projects and git sets (`worklistRefresh`, 120 seconds), and a project that can't be
  read is named with why. Inbox shows both. Once it has been opened on this Mac, the sidebar reads the open pull requests
  and issues every refresh (60 seconds at the least, 0 for never) while the window shows, for what Inbox's name says. An opened pull
  request reads `worklists.checks` (`gh pr checks --json`, whose exit 1 or 8 for failing or pending checks still carries
  the list) and `worklists.comments` (`gh pr|issue view --json comments`, or Linear's `issue.comments`); Fix in a session
  reads `worklists.checkLog` (`gh run view --job N --log-failed`, its last 40 lines). Only a press posts:
  `worklists.comment` (`gh pr|issue comment N --body-file -`, or Linear's `commentCreate`) and `worklists.review`
  (`gh pr review N --approve|--request-changes|--comment --body-file -`), the words on stdin, never in an argument; the
  Demo's are kept in memory and posted nowhere. Open a session on it and Start a
  session from it use `thread.create`, Merge uses `pr.merge` after a confirm. The Source control scan asks each tool it
  finds for its version and its sign-in, never a token; a Linear key or a Bitbucket app password sits in the keychain as
  `scm.linear` or `scm.bitbucket` (the Bitbucket one is used for nothing yet).
- **Run checks on Instabox** (`instabox-checks.ts`, `InstaboxChecks.tsx`). With an Instabox account connected, a pull request's Checks in Inbox
  offer to move a private project's GitHub Actions jobs to Instabox's machines. `worklists.runners` reads the workflow files on the default
  branch through `gh api` (kept ten minutes) and lists the jobs whose `runs-on` is one plain name Instabox has the same of: `ubuntu-latest` and
  `ubuntu-24.04` (`instabox-medium`), `macos-latest` and `macos-26` (`instabox-macos`, paid plans only). An expression, a group or a list of
  names is left out. `worklists.moveChecks` reads them again, changes that name alone in one commit on `liner/checks-on-instabox`, and opens
  the pull request; the checkout is never touched. `gh` needs the `workflow` scope for it, which is checked before anything is written.
  Instabox's API keys can't read its CI, so whether its GitHub app is connected isn't known here: the pop-up always says it is needed. A job
  GitHub has as queued is asked for its machine's name, and one waiting for Instabox for over two minutes gets See why, which opens Instabox.
- **Following a pull request** (`pr-follow.ts`, `watch.ts`). A session with `Thread.follow` (`thread.update` `follow: true`)
  has its open pull request read by the minute's watch. `lookAt` decides what is news since the last read, `Runtime.tellPr`
  sends it as a message from Liner Code (Sender `pr`) while the session is at rest, and what was told is kept on the session.
- **Scans of pull requests and issues** (`security-targets.ts`, `security-watch.ts`). A read-only Liner Security session of
  your own tool (sealed when a Specialist runs it), reading through `gh pr view`, `gh pr diff` or `gh issue view` (a Linear
  issue can't be scanned yet); a head
  commit that isn't here is fetched with `git fetch --no-tags --no-write-fetch-head origin pull/<n>/head` (objects only).
  Comment posts its summary with `gh pr|issue comment --body-file -` on a second press. Scan new PRs, off by default, is a
  60-second timer that looks every five minutes at the least while a window is open, and scans a pull request that opens or
  gets new commits: one at a time, never a draft, at most ten a day, resting one whose scan keeps failing to start
  (`security/watch.json`).
- **Bots** (`bots.ts`, `bot-tools.ts`, `bot-memory.ts`, `bot-words.ts`, types in `contracts/src/bots.ts`). A bot is a
  name, a face, one job with a version, a model of Claude Code, Codex, OpenCode, Antigravity CLI, Liner Code Cli or an API endpoint of yours (`botRuns`; a tool whose
  copy here can't hold a bot's chat has `supports.bots` false: OpenCode without its server, Antigravity CLI before 1.6.4 or anywhere but
  on a Mac, and one that gave a chat tools of its own when Liner Code looked, `providers/agy-chat.ts` and `agy-check.ts`; an ACP agent you added has it true only where it is Liner Code Cli 0.4.0 or later,
  whose chat is `liner-code acp --chat`, `providers/liner-cli.ts`), a limit and a pause, kept in `state.json` with
  the work it was asked for (`botTasks`; the snapshot leaves out the brief of what has ended, `bot-shown.ts`). Its chat is a session of its own (`Thread.bot`) in a hidden project
  (`Project.kind "bot"`, an empty folder at `<home>/bots/<id>/home`) that no list, picker, search or clean-up holds; it only
  talks, at Read only, with the bot's own tools (`bot_work`, `bot_status`, `bot_job`, `bot_remember`, `bot_forget`,
  `bot_ask`). Its memory is `<home>/bots/<id>/memory.json`; that file, `skills.json` and `answers.json`
  keep the save before beside them (`.bak`), and one that isn't whole is put aside as `.broken` and the `.bak` read, which its chat says once
  (`bot-memory.ts` `keptFile`); one that can't be opened is never saved over. `bot_work` makes a task (the same short name is the same task,
  never a second), and the engine starts one at a time a bot: an ordinary session (`Thread.work`) in the project, in a
  worktree of its own made through `thread.create`, sent the brief as the bot's message once the worktree is set up. When
  that session's turn ends (done, failed or stopped; waiting on you isn't an end) its last words go into the chat once as a
  `result` (id `res_<task>`), and the bot's model hears them in one turn when its chat is free (`Runtime.wakeBot`; `heard`
  is put as that turn begins). The task is marked working with its session's id before the session is made, and a result
  is logged before its task ends, so as the engine starts (`Bots.start`, after sessions cut off have carried on) work is
  briefed, ended or said gone exactly once. Deleting a work session before it ended says gone; deleting a bot keeps its
  name and face while its work is there, and stops what it has going. Archiving a work session before it ended ends the work
  as stopped, and ends the agents it left at work. A wake turn that fails or runs out of plan before the bot says a word gives back
  what it carried (no longer `heard`); it goes after the chat's next turn that ends well, as the engine starts, or as the bot is
  turned on again. So does one a quit or a crash cut before that (`heardIn` names its turn), as the engine starts.
  `bots.land` is the person's: it commits what the worktree has on its branch with the work's title and merges it into the
  project's checkout with no hooks, and takes a conflict back. It counts and lands all the copy changed, also for a project
  in a folder of a bigger repository, and refuses to write over a path git doesn't track in the person's folder, or to land
  a changed submodule. `bots.*` are refused headless. Nothing of it goes over the network but what a bot connected to Telegram sends there (below).
- **A team's work comes together** (`swarm-gather.ts`, called by `swarm.ts`). Each writer has a worktree on a branch of its own; once everyone's
  turn is over the app puts all of it in the session's folder, uncommitted: from the lead's `swarm_manage` `land`, at rest when the lead
  ended without it (one notice in the timeline), or from `swarm.gather` (Try again). The folder as it is, unsaved edits and all, is taken
  as a commit on no branch, each worktree's change since it began is merged onto that in a scratch repository, and only the files that
  differ are written, by a journal in `<home>/gather/` that a start takes back if it finds it half done (`recover`). Two agents in the same
  place: a member with the lead's model joins them in a worktree of its own, for one turn of the team's own count. What it joined is used as
  long as the parts are what they were, whoever took a turn meanwhile; by itself the same is never joined twice, nor a round more than twice.
  A report (an auditor's, the joiner's, a last answer the engine posts) wakes only whom it reports to: names in it are words. `SwarmSnapshot.gather`
  says where it is (`joining`, `sorting`, `ready`, `asks` with why), and never outlives a restart as `joining`; a worker that starts
  again clears it. The next round's worktrees begin from the folder as it stands, so only what is new comes in after. Between turns it is
  a checkpoint of its own, made of the two trees the landing went by, so Changes, "to review", commit and undo see what was written and
  nothing the person saved meanwhile; in the lead's turn that turn's own snapshots do. A session whose turn ends with work to come in
  isn't done yet: it goes on (`Thread.teamGoes`) from that moment, and its notification, `onIdle` and what waits on them come once the
  work is in or asks (`SwarmHost.gatherEnded`). While it asks, `Thread.teamAsks` says what, and the session is waiting on the person for the
  sidebar, a bot's work and settling. An auditor's first word, `[pass]` or `[fail]`, decides whether it comes in by itself.
- **How many workers a team runs at once** is `Settings.swarmMaxActive`: 1 to 4, 2 unless set, or `"auto"`. A session has a number of its own
  (`SwarmConfig.maxActive`) only where one was picked for it (`swarm.enable` or `swarm.config` with `maxActive`); every other goes by the setting,
  at once when it changes (`swarm.settingChanged`). Before, one was written on every session, so a start moves them once (`Settings.swarmVersion`):
  a number that is the default, or what the setting says then, goes. An older Liner Code reads "auto" as 2, and `state.json` keeps a number beside
  it (`maxActive`, `auto`). On Auto the lead is told to add one worker for each piece that can go on by itself, and `swarm.ts` `hasRoom` starts
  them by the free memory (`machine.ts` `machineLoad`, read again when it is 1.5 seconds old or a turn has ended; a look that takes over 5 seconds
  counts as no room). The arithmetic is `contracts/src/swarm-room.ts`, which Settings counts its figures with too: 2 GB or 15% is kept back, each
  worker is counted by its tool with room for what it runs, one started in the last minute at all it will take, OpenCode's servers once each
  (`SwarmHost.serverOf`), and those of every team on the computer count, 100 at most. Liner Code Cli (`ProviderInfo.supports.light`, `swarmFamily`)
  is counted at the little it takes, and none of its workers keeps room for a build of its own, since it asks about every command and so Liner
  Code can hold one: a command that was allowed and may be a build (`mayBuild`: whatever isn't known to only read or move files) waits for its
  turn (`turnToBuild`, handed to the driver as `OpenOptions.turnFor`, at Full too) until the memory holds one more beside those that run
  (`swarmBuilds`), as many as there are processors at most and always one. The worker says "Waiting for its turn to build", and its turn's time
  limit stands still. One place for a build is kept whenever one may be asked for. A worker that only reads is refused every command that isn't
  reading. Added with `--allow-commands` it asks about none, so it counts as any agent you added. As the lead of an ordinary session it
  runs agents of its own inside its process, so its note (`subagent.ts` `lightAgentsNote`) names no number, and Readers at once doesn't hold it. From 0.7.0
  it also takes Liner Code's own tools over the pipe it is driven by (`_liner-code/mcp` notifications, `providers/acp.ts` `piped`, answered in
  the engine by `mcp-server.ts`), so no `mcp.ts` process runs beside it and it is counted at less still (`supports.alone`). A session with work waiting always has one at it. Teams that
  wait at the same time get the places one each in turn (`share`). Where no more fit, workers of teams on Auto with nothing to do are put to sleep,
  the rest wait ("Waiting for free memory", `SwarmSnapshot.short`), and it is looked at every 4 seconds and as any turn ends; nothing that runs is
  ended for it. A team holds 12 workers on a number and 100 on Auto, one add makes 8 or as many as fit the team, and what an add left out is said
  in its answer. A team may start 40 turns by itself, on Auto 4 for each of the most workers it held at one time where that is more. On Auto no
  worktree is made while the disk has less than 5 GB free. `SwarmSnapshot.maxActive` is how many may run now, and never part of what a lead's
  session is opened with. A team bigger than 12 is told to the app four times a second at most. The board keeps 200 posts in memory and every one
  the lead or the member it is for has yet to read, up to 2,000, and the lead is told what went past that. `swarm_read` gives the oldest unread
  first, 40 posts or 40,000 characters, and takes only those for read.
- **Whose work an auditor's word counts for**: the writers it names, or with no name in it those the auditor was given (`of`, or the names in its
  brief; all there is where it is the only auditor). A bare `[pass]` doesn't lift another's `[fail]` of work that hasn't changed since. Where it can't
  be told whom it means it counts for nobody, and the lead is told.
- **A copy made from another session's work** (a plan's row that starts from another row's) is made with `thread.create` `asIs`: no
  setup command, setup hook or changed submodule list runs there, then or as the copy is put back (`Thread.worktree.asIs`), and the
  session is told (`BotTask.asIs`).
- **One message on its own** (`thread.send`). `once` (a model ref, or `{ model, effort }`; the app sends it for the prompt check's fast model) runs that message on another model or
  effort of the session's own tool; `Thread.onceFrom` keeps the way back, put back as the turn ends however it ends and as the
  engine starts; a fork or a side chat made meanwhile takes the session's own (`ownRun`). When that turn failed, or was cut by a quit
  or a crash, `Thread.onceTried` has Try again, or its going on after the restart (`carryCut`), use the same model once more. Sent behind a turn it waits with its `QueuedMessage.once` and goes alone. `about`, to a bot's chat, says which
  session or project the person wrote it from: the bot is told, and its chat shows the words alone. `fs.files` with `folders`
  finds folders too (`dir`, the path ending in "/").
- **Compacting beside the chat** (`Runtime.compact`, `compaction.ts`). `thread.compact` is the message box's Compact now once Claude's cache
  expired: the same `/compact` a turn hands its tool (or a fresh session told the conversation, for a tool with none), with no message, turn,
  notification, unread mark or snapshot. `Thread.compacting` says that it goes, `status` stays as it was, and the thread is held as for a
  turn (`isRunning`), so whatever waits for a turn, or is refused in one, does the same here. What is sent meanwhile waits in the
  queue and goes as it ends, by the rules of sending and not those of a queue (`drainAside`). It ends in one `notice` with `compact`
  (`CompactNote`), or in none when it was stopped (`thread.stop` ends it alone) or the engine quit: the next start clears the mark and the box
  offers it again. What it used is in the session's usage and on a `usage.jsonl` line marked `late` with no `turn`. A tool's own
  compactions come as the same notice, one key each. A written `/compact` and the context pop-up's Compact now are turns, as before.
- **How long the cache holds** (`Usage.cache`, `Thread.cacheUntil`). Claude's own answers say it (`usage.cache_creation`): an hour or five minutes, by
  how the tool is signed in, which nothing here can know for sure (a key in the environment, a Console sign-in). It counts from the last answer's
  beginning. An answer served whole from the cache says nothing, and the length said before stays. Where none said it, `cacheUntil` is a guess
  that only the message box's offer goes by.
- **Compact before the cache expires** (`Settings.compactAhead`, off unless turned on; `compact-ahead.ts`).
  A session over `COLD_TOKENS` that went quiet is compacted that way a little before `Thread.cacheUntil` (five minutes before the end of an hour's
  cache, two before five minutes'), once for each cache and three at a time at most. It never reads anew at full price: only a cache whose
  length an answer said counts, one with under 90 seconds left is left to the person's press, and one that isn't done as the cache ends, or
  whose tool says that it asks again, is ended with nothing said (`Compaction.before`; Claude Code 2.1.358 says nothing of a retry or of
  its answer while it compacts). `aheadFits` has the rules on the session (the person's own, last turn done, on the model that cache is of,
  nothing asked, queued, planned or put away, not just compacted), `Runtime.freeToCompact` what only the runtime and the tool know (`ProviderSession.settled`). One that isn't free is looked at again every
  15 seconds while there is time. One unref'd timer.
- **Answering and reacting to one message** (`bot-reply.ts`, `contracts/src/reactions.ts`), in a bot's own chat only. `thread.send`'s
  `reply` is the id of a message there (yours, the bot's words or a question of its): the engine reads the words from its own
  items, refuses an id that isn't one of them, and keeps them on the message (`reply`: id, whose, the words cut to 400
  characters; `before` when it was said before the chat was last started fresh). The model gets them ahead of the person's words,
  every line marked with `> ` under a line that says it is information and no request, since a quoted message can hold a
  customer's, a page's or another bot's words. Queued, a reply goes alone, and `thread.queue` can neither bring in a quote nor lose
  one. A card with one question that still asks takes the message as its answer, joined to what is ticked on it where it takes
  several; the app names the card this way for words in the box too. Any other message sent while a card asks settles it: with
  picks on it (the engine's own `partial`, never what the app sends) it is answered with them (`kept`) and the bot is told them
  ahead of the message, in its turn (the message's `answered`); with none it is skipped.
  `thread.react` puts an emoji of the shared list on a message or takes it off (`on`), kept as its `reactions`; it starts no turn. The bot is
  told of new ones with the person's next message, once (`reactionsTold`, set as that turn ends), and again with the one after when
  it can't be known that it heard them (out of usage, failed or stopped before a word, cut by a quit); never of one on a message
  from before a fresh start. Both are refused for a bot that is paused, deleted or lives elsewhere, and in a group's chat;
  `question.answer` and `question.partial` are refused in the chat of a bot that lives elsewhere.
- **The Bots list's order** (`bot-folders.ts`, `BotFolder` in `contracts/src/bots.ts`, kept as `botFolders` in `state.json`;
  a save from before it has every bot in no folder). The person's own folders, each with the ids of its bots, both in the
  person's order: a new one goes last, a bot is in one at most. `bots.folder.add` (with a bot in it, if one is named),
  `update` (name, folded), `order` (every folder's id once), `remove` (its bots stay, in none) and `put` (into a folder, at a
  place, or into none); a name is 1 to 60 characters with no control characters, and there are 50 folders at most. `bots.hide`
  puts `Bot.hidden` on or off: the bot works, wakes and asks as before, and keeps its folder and pin for when it is shown again.
  A bot's pin and unread mark are its chat's own (`thread.update` with `pinned` or `unread`; the rest of a session's sorting is
  refused there, and a group chat or a seat has no pin). Pinning takes a bot out of its folder, putting it in one unpins it, and a
  deleted bot leaves it. All of it is this computer's list: it holds for a bot that lives on a server too, and a move carries
  none of it either way. No agent tool reaches any of it. Event: `bot.folders`, the whole list.
  A bot whose card asks which model a new bot should think with (`bot_make`) has `Bot.makeAsk`, the names on it, until it is answered,
  as one that offers a skill has `skillAsk`: its row, Inbox and the Dock count both as a question it asks, without reading its chat.
  `Bot.teamAsk` says the same of a card of suggested bots from before (`botproposal`).
- **The main bot, and what bots' sessions run on** (`bot-main.ts`, `bot-main-tools.ts`, rules in
  `contracts/src/bot-models.ts`). One bot at most is `Bot.main`, made by the first-time page (`bots.create` with `main`) or
  by the person's press on another (`bots.makeMain`), and black and white while it is (`tintBefore` keeps its colour). Its
  chat's MCP server runs with `LINER_BOT=main` and has three tools more: `bot_name` (only in a turn with the person's own
  words), `bot_make` (makes a new bot the person asks for) and
  `bot_projects` (a card where the person ticks `Bot.folders`, the projects it may start work in).
  It may live on a server as any bot may, and is the main one there unless that server has one. The first-time page lets the person pick where:
  the bot is made and says hello on the Mac, and then goes by Always on.
  `bot_make` works only in a turn the person's own words began, four bots at most. It puts one `botmake` card, `asking`, with a draft
  for each: its name, face and limit, and its whole job, which the person reads as its About. Nothing is made before
  `bots.pickModel`: the pick checks all of it again and makes the bots on that model, all or none (`makeAll`), with no `askOnce`; with
  no pick it drops the card. A name taken meanwhile leaves it asking, a card from an earlier message goes on asking for the bots a newer one doesn't name, and the calls of one turn
  share a card. `rev` goes up as what an asking card says changes, and a pick with another `rev`, or with none where the card has one, is
  refused. A bot the person said not now to while the turn still goes isn't asked about again in it. As the engine starts, an asking card
  whose bots were all saved just before it stopped is put as `made`.
  Where the person's own words of that turn name the model (`theirWords`, without the bot's own question that they answer; `modelSaid`)
  and it can start now, the bots are made at once and the card is put as `made`; words that fit a model of another tool too are asked
  about, but for the maker's own tool. A draft with a `role` is made from that ready-made role as `bots.create` with `role` is, and one that
  looks like a role and names none is sent back to the bot with the role's id. A new bot may work where its maker may (`Bot.folders`),
  only reads where its maker only reads, and until the person has written to it has one piece of work and writes to no other bot
  (`BotMain.unmet`; its routines are left out).
  After the pick the maker has one short turn that says it is done, with no tool (`BotMain.tell`, given by `deliver`, also after a
  restart between the two). One that ended before a word goes again as that same turn (`saidNothing`): after a restart, Pause all, a
  limit's reset or the internet's return by itself, and after a failure with Try again. Where it can't start, the next turn hears of the
  pick (`noteFor`); on another computer none does, as the bots stayed (`BotMain.movable`). `bots.answerProposal` still answers the cards
  of suggested bots an older version put (`botproposal`). How an About is written is said in the maker's words (`bot-words.ts` `aboutLine`).
  A bot's first turn, its hello, has as its yes the press that makes the bot (`bots.create` from New bot or the first-bot page, the
  pick on a bot's card), or the words that asked for it and named its model: it
  goes at once, or stays owed (`Bot.owesHello`, kept over a restart) while its tool isn't here or signed in, there is no internet or
  bots are paused, and after it failed or met a usage limit. An owed one goes by itself, once, as that changes (`bots.ts` `owed`), one
  that failed only when something about its tool, key or model did, one that met a limit after the reset, where the tool named one, and
  never after the person wrote there. After three tries (`HELLO_TRIES`) only another model, key or sign-in starts it again. A bot
  brought in from elsewhere owes none. `bots.hello` is the person's Wake it up, while the chat holds only a hello that failed, was
  stopped or ran out of usage before a word (`neverSpoke`).
  A bot's sessions run on its own pick (`Bot.work`), else what Settings › Bots says
  (`Settings.botDefaults`), else what it thinks with. `bot_work` with `stronger` asks for the model for tricky jobs: the
  task stays in line with `BotTask.ask`, which `pump` never starts, until `bots.answerModel`. "Stronger" is Claude Code's or
  Codex's own order of its models, and any tool's order of a model's effort levels; OpenCode and an endpoint give no order, so there
  only a model you picked is asked for, and what can't be compared asks too. A new bot asks once which model its sessions
  use (`Bot.askOnce`); with every session asked about, that answer starts the one piece of work and the others ask for
  themselves. Work whose model can't run as it would start asks (`why: "gone"`) unless what would take its place is known to
  be no stronger; on the bot's backup only a model the same tool lists higher asks. With no model said, `bots.answerModel`
  takes the usual one as it is then. A task that waits so is written to `state.json` as state `asks`, read back as `line`: a
  build from before the question doesn't know the state and leaves it alone.
- **A bot's own settings** (`bot-kit.ts`, types and limits in `contracts/src/bot-kit.ts`, roles in `contracts/src/bot-roles.ts`).
  Skills are `<home>/bots/<id>/skills.json` (`bot-skills.ts`), files `<home>/bots/<id>/files` (`bot-files.ts`), both beside its
  memory and gone with the bot; `Bot.kitAt` says they changed. Its chat is told their names (`bot-kit-words.ts`) and has
  `bot_skill`, `bot_file` and `bot_suggest` (`bot-kit-tools.ts`), the last a `skilloffer` item that `bots.answerSkill` answers;
  `Bot.skillAsk` puts it on the bot's row. `bot_work` takes `skills` and `files` by name (`BotTask.skills`, `files`): the skills'
  text goes in the work's words, the files as copies in its session's attachments. `bots.freshChat` sets `Thread.freshAfter`:
  a new context is told nothing said up to that turn, and the messages stay. `bots.saveMemory` writes the whole memory from its
  lines as one change (`op: "save"`), refused when it changed since. What a bot isn't offered goes to its chat's MCP server by
  name (`LINER_BOT_LESS`, `bot-kit-tools.ts` `lessFor`), which only takes away: `Bot.looksUp` false drops `bot_recall`,
  `Bot.skillOffers` false `bot_suggest`, `Settings.botDefaults.message` "none" `bot_message`; a bot with `Bot.suggests` runs with
  `LINER_BOT=main` less the two that are the main bot's alone. `bot_recall` (`bot-recall.ts`, tried by the person with `bots.lookUp`)
  searches the bot's own chat after `Thread.freshAfter` and its memory, only in a turn the person or a routine began and never in one that writes to another bot (`BotAsks.looksUp`, `found`). `bot_remember` with `personal` leaves a question while
  `Bot.asksAboutYou` isn't false; `Bot.keepAsk` holds the fact, and Liner Code itself keeps it as the next turn opens on a yes.
  `bots.foundSkills` lists what it could have (`bot-found-skills.ts`: `.claude/skills` and `.codex/skills` of its projects, only where
  `claude-trust.ts` `trusted` holds now, and Liner 2.0), `bots.takeSkill` copies one if its `print` is still the one shown (`BotSkill.src`).
  When a file was last read is `<home>/bots/<id>/files-read.json` (`BotFile.read`).
  `Settings.botDefaults.message` and `pauseAfter` say who may write to whom and when bots stop (`mayMessage`, `betweenMax`). `bots.create` with `role` adds that role's skills (`roleSkills`: one, or a few with `more`), on, and its routine, off.
  `telegram-support` also sets `Bot.forCustomers`, which its settings show Telegram by for good (`offersTelegram`); `BotKit.knowsCustomers` finds it by its
  skill or job on a bot from before, as the engine starts, and on one imported or moved in. Any other bot shows Telegram only while it is connected or its
  chat offers to, which `bot_telegram` starts (`Bot.telegramAsk`), only in a turn the person's words began; `lessFor` leaves it out once either is so.
- **Tools a bot installs** (`bot-installs.ts`, `package-look.ts`). `bot_install` takes a package's name or an address, only in a turn the person's
  words began. The registry says its version and whether it is an MCP server, a program or a library, and the engine makes the command from a fixed
  form, for a `tooloffer` item (`ToolDraft`) that `bots.answerTool` answers. An MCP server is started once (`starts`), then kept as an add-on whose
  `bots` is that bot, or `ALL_BOTS`: every bot's work, and never a session of the person's own (`addonFor`). A program is installed with `npm install -g`
  or `uv tool install` and kept nowhere. The bot hears what came of it in a turn of its own (`give`), or with its next one (`noteFor`). `Bot.toolAsk`
  has its row say what it asks. The Tools tab beside its chat changes who has one with `addons.update` (`bots`).
- **Sharing and importing bots** (`bot-share.ts`, `bot-import.ts`, `bot-imports/`, `bot-zip.ts`). The bot file is JSON (`BotFileDoc`, `liner:
  "bots"`, `v: 1`), alone or as `liner-bots.json` in a .zip with `files/<n>/`, which is what `bots.share` gives (`data`) with `files` ticked. `bots.importFound` counts, `bots.importRead` reads
  a source into an `ImportReview` kept in memory (three, for an hour), `bots.importFile` gives the text of one of its files,
  `bots.importMake` makes the bots picked from it, `without` the parts switched off, with no
  first turn. `bot-imports/` has a reader an app (`openbot.ts`, `openclaw.ts`; Hermes and Claude Code are in `bot-import.ts`), and `here.ts` reads them all at once for the source `here`: an app
  that can't be read becomes a line under Won't come. A chat becomes the start of the bot's own (`chat.ts`), and an MCP server an add-on with
  `bots` (`connections.ts`, `addons.giveBot`), which only the work of those bots gets (`addonFor`); `addons.update` with `bots: null` gives it to every session.
  `bots.importMemory` reads what ChatGPT or Claude wrote down into lines, and `bots.addMemory` gives the ones picked to a bot. A job longer than a bot's comes whole as skills. A bot that moves takes its skills and files along
  (`MoveBundle.kit`), checked again on the other side; from an engine too old to know them (`ServerFacts.kit` unset) the ones held
  here stay, and the move's plan says so (`MovePlan.kitStays`).
- **Bots waking by themselves** (`bot-wakes.ts`, `bot-wake-words.ts`, `bot-wake-tools.ts`, types in `contracts/src/wakes.ts`,
  kept as `botRoutines`, `botWaits` and `wakeRuns` in `state.json`, the newest 500 runs and about 300 waits). A routine is made only by the
  person (`bots.addRoutine`, or `bots.answerRoutine` yes on the bot's `routineoffer` card from `bot_routine`), and the app has no form
  for one: Create a routine and Edit put words in the chat's box (`ui/src/app/bots/ask-bot.ts`) and the bot asks for the rest. With `change`
  `bot_routine` reads one of the bot's own, or offers a change (`RoutineDraft.changes`), of which yes takes over only what differs from
  how the routine read as the card was made. A 30-second
  tick finds what is due: a routine's next time is saved (and written at once) before its run starts; a check runs its
  command with no shell for 60 seconds and makes a run only when it printed something new. Before a run: the routine's and
  the bot's weekly caps, then the tool's plan windows (read through `askLimits`, paced: one at a time, good for 4 minutes, a
  failed read waits 5 to 60): at 90% or out of usage the run waits for the reset (on proof, 3 waits or 8 days at most) or
  is skipped. A due run is given one turn in the bot's own chat by `bots.ts deliver`, after what came back there and before
  group work (`Runtime.wakeBot` with `woke`, which marks the turn's item `wake`). Its turn is cut past 20 minutes, 7 quiet
  minutes, or 3 times its routine's usual size; `wake_quiet` and `wake_failed` end it quiet or failed; a post notifies once;
  3 identical failures stop the routine. Runs missed while the engine was off or the computer slept are joined into one (under
  12 hours late) or skipped; a run cut by a restart is marked from its chat's carry-on. A run whose model's service was busy or
  out of reach before it did anything goes again after 5, 15 and 30 minutes (`WakeRun.goAt`). What a check found is noted as told
  only once a run told it (`BotRoutine.untold`), so one that failed or was skipped leaves it for the next look. Four bots take a
  wake's turn at once; the rest stay due. Those on Liner Code Cli go past the four and take none of the others' places, as many as
  the free memory holds beside the workers of teams (`hasPlace` in `bot-wakes.ts`, `swarmFits`). A wake in a chat of 60,000 tokens or more, 55 minutes after its last turn, opens it
  afresh with the conversation so far (`Runtime.botFresh`), but not while the person wrote or answered there in the last 4 hours. `bot_wait` makes a wait with a key and a script in
  `<home>/wakes` (port read from `<home>/wakes/port`, written by `main.ts`); `POST /wake/<id>` ends it, and a script that finds
  no engine there leaves its words as `<id>.said`, which wakes the wait as the engine starts. `bots.away` gathers
  "While you were away". After a restart only one turn of a bot carries on at once: the rest wait in `Bots.deferred` and
  carry on through `deliver` (`Runtime.deferCarry`, `carryLater`). One that got nowhere before the cut (`Bots.wentNowhere`) isn't told to
  go on: what it was given is given again whole, once the bots start (results, what came of a card about an app, a run, which is due
  again by its routine's own rules, the hello, and a press on Look again). What the person said into such a turn goes with it
  (`again.ts leftUnheard`), or has a turn of its own where nothing is given again, and before a turn another bot reads (`Bots.answersLeft`).
  A daily time with `zone` (IANA, sent by the app with every daily routine it adds or changes, and with Add on an offer;
  this engine's own otherwise) is read on that zone's clock and days (`nextAt`, Intl offsets, right across a clock change).
  `bots.endWait` (End it now on a wait's row) ends a wait as its command would, through the same `woke` and hourly limit.
- **Customers on Telegram** (`telegram/`, types in `contracts/src/telegram.ts`, held by `Bots.telegram` and `Bots.writer`). Two
  halves that meet in `telegram/types.ts`: the line, and the writing, which knows nothing of tokens, ids or other customers.
  `telegram.connect` checks a token (`getMe`, `getWebhookInfo`; one with a webhook is refused), keeps it (`token.ts`: Vault's sealed
  piece, or `<home>/telegram-keys.json` on a server) and starts the bot's line; without `token` it changes `way` with the one kept.
  `link.ts` holds the long poll (its offset saved after what it brought), the backoff, `trouble` (told once it lasts 8 seconds) and
  the Start code; `<home>/bots/<id>/telegram/link.json` has the offset, the owner's id and the account's connection. After six days with
  nothing new it asks without the offset, as Telegram counts from a random number after a week. `Bot.telegram.needs`
  says what is left to do, and `telegram.look` asks Telegram again. The store's own `bot` event starts and ends a line, so a bot that is
  deleted, frozen for a move, paused or kept again needs no call of its own. All of it goes along as the bot moves (Moves, below): `packChats` and
  `packLine` give it, `takeChats` and `takeLine` take it in, `letGo` ends what is left behind, and `link.json` has `left` while the Mac's chats
  are the older copy.
  A customer's message goes into their file (`customers.ts`, `chats/<a|b><their id>.json`, the newest 300 lines), and 4 seconds after
  their last one (20 at most) one reply is written for all that waits (`Writer.draft`, two at once a bot, its tokens on `Bot.wakeWeek`).
  It becomes one ask, `ask` in that file, shown as a `customerask` item: the file is saved first and the card put from it. An ask knows
  which lines it stands for (`open`), in which words (`prints`), and which an answer to it covers (`lines`: shown on the card, or read by
  the writing). `covers`, `left` and `standsNow` (`customers.ts`) are the one place that says what an answer covers: a line that was
  changed since is none of it. The rest is begun again after it. What a chat still needs is said in one place too, `mendOne`, for a
  failed save, a stopped engine, a bot that goes on after a pause and a send that ended: `mend` asks it as the engine starts and every 30
  seconds; a disk that can't be written is `trouble` "disk". A reply is written once more when what it rests on changed meanwhile
  (`Writer.stamp`). More from the customer makes the ask `replaced` and a new one follows; where nothing was written (paused, a flood, the
  week used up) it joins the same card with a new `v`. `telegram.answer` with `send` saves `sending`, answers, and the outcome comes as
  the item: `sent`, back to `waiting` with `trouble`, or `unsure`. At a separate bot `mine` leaves a customer unanswered and `undo` brings
  the ask back; what they sent that isn't words is forwarded to the owner's chat with the bot (`passedOn`, a number when only the newest of them are there). Until the owner pressed
  Start, updates stay at Telegram (`Telegram.first`; past a hundred the older are held in memory), asked for every second and a half while their link is good and every 30 seconds
  otherwise. Our own message coming back on the account settles an `unsure` one.
  What passes by itself is taken up again: with nothing written because a plan, the bot's week or a customer's day was used up, `mendOne`
  writes once that is over (a try with the plan still out takes none of the day's replies); because the model's service was busy
  (`NoDraft.busy`), after 1, 5 and 15 minutes, afresh for each new message. The card stands from the
  start, and one that may go by itself then goes from it. A send that surely didn't go (`away`, or a 429) is tried again in `deliver`: one of
  its own for 5 minutes in all, the person's press once or twice. `link.json`'s `worked` is when a poll last worked: more than a day
  between two puts one line in the bot's chat and on the phone, as Telegram keeps messages for a day. A line of a customer's keeps what it
  replies to (`about`, 300 characters), for the writing, the card and the phone.
  What the person told a customer that is new to the bot (the answer to a `question`, or words `Writer.isNew` finds in no file and no answer;
  written in Telegram itself, only the latter) is offered as `learn` on that ask, once (`offer`). Nothing is kept before `telegram.learn`
  adds it, as offered or changed; the phone says beforehand that it remembers, and has Don't remember. Two things hold back what one
  customer can cost, both in plain code: after `pacing.n` replies in `pacing.ms` the next waits and answers all that came (`paced`), and a flood
  (`floods` in `customers.ts`: 15 messages with words in a minute, or the same one 5 times in 10) gets none for an hour (`flood` in their
  file, why "many"). Behind them stand the day's 30 a customer and 400 a bot, and the bot's week.
  With `mode: "self"` a clean one goes with no card and shows in a `customersdone` item. `phone.ts` has the words and buttons of the
  owner's chat with the Telegram bot; one message an ask, put right whenever the ask changes, and tried again until Telegram takes it; one it refuses three times is left,
  and `Bot.telegram.phoneTrouble` says so until a message gets there.
  `Bot.customersWait`, `customersWriting`, `customersOpen`, `customersLate` and `customersAt` are told at most every 300 ms, and never from
  inside a record's own event, so no window hears an older record after a newer one. `LINER_TELEGRAM_API=http://127.0.0.1:<port>`
  points the engine at `engine/test/telegram-fake.ts`, a stand-in with the people in it, which runs by hand too. `engine/test/telegram-line-random.test.ts` runs the line in random orders
  (`RUNS=200 FROM=5000` for more of them). The writing: `draft.ts`
  (the rules, one JSON object back, `Runtime.apart`), `checks.ts` and `numbers.ts` (what keeps a reply from going by itself),
  `knowledge.ts` (`bots.knowledge`, `fileFor`, `saveAnswer`, `removeAnswer`, `undoAnswer`), and `telegram.try`.
- **Bots' own computers** (`desk/`, types in `contracts/src/desk.ts`, held by `Bots.desks`). `service.ts` says which bot has one, wakes it as a tool
  or a window asks and lets it sleep after ten minutes, and answers the eight `computer_*` tools (`tools.ts`, offered through `lessFor` only where there is one)
  and the `desk.*` calls. Two kinds do the same things. `linux.ts` is a desktop on a server (TigerVNC, Openbox, Chrome) in an account of the bot's own, run through
  `helper.ts`, a small Python program that `setup-script.ts` puts there; `DESK_VERSION` says when a server has to be set up again. `local.ts` is the person's own Chrome
  without a window, with a folder in `<home>/desks`. `chrome.ts` drives either over pipes (`cdp.ts`), and `page-script.ts` reads a page and numbers what can be used on it. Which account is whose, and what a bot
  is still to hear, is in `<home>/desks.json`.
  A window opens a view (`desk.watch`), reads `GET /desk/<bot>/live` and sends what the hand does to `POST /desk/<bot>/hand`: the screen's own protocol for a desktop (noVNC in the
  window, `rfb.ts` `Gate` on the way in), one JPEG after another and a list of `DeskHand` for a browser. Both go through `/remote/<id>/` as the rest, so no WebSocket is needed.
  `desk.take` and `desk.back` give and return control; a `deskask` item is the card on which a bot asks for it, `deskuse` the quiet line of a turn that used it, `Bot.deskAsk` what its row says. What came of it goes to
  the bot in a turn of its own once it has its computer back (`Desks.give`), or with its next one (`noteFor`). Google signs nobody in where a program drives the browser, so there the same Chrome is
  started again with nothing driving it while the person has control (`undrive`).
  `setup.ts` runs on the person's own computer only: `desk.setUp` sends the script over the server's `ssh` as root, or gives the line for a Terminal, and `desk.logins` and
  `desk.signIn` fill a login of Vault. `LINER_CHROME` names another browser for `local.ts`, and `engine/test/desk-rig.ts` has a computer that is only written down.
- **The person's apps for bots** (`apps-composio/`, types in `contracts/src/apps.ts`, held by `Bots.apps`; `engine/src/apps.ts` is
  something else). `account.ts` holds the one Composio account: `apps.signIn` (OAuth from the live metadata, back through the
  engine's own `/apps/signed-in`), `apps.key` (another account's lets go of the first one's apps and cards: `sameAs`, `anotherAccount`), the renewal (one at a time, saved before it is used), kept in Vault
  (`keepApps`) or `<home>/composio-keys.json` on a server, where only a key is taken. `client.ts` is the MCP client: a session, one
  new one when it is lost, and how a call ended (`AppsError.end`). `levels.ts` is the gate, data and plain functions; `byItself` in it is the
  list of what "Does it" covers. `words.ts` has names, a card's fields (who gets it, and which may stand aside), a schema cut for a model,
  and what came back marked. `service.ts` answers the RPCs and the three tools
  (`bot-app-tools.ts`, offered through `lessFor` only while there is an account; coming or going of one counts every bot's `version` on).
  `state.json` has `apps` (`ConnectedApp[]`: who may use each, and what is done with a change); `Snapshot.apps` and the `apps`
  event carry `AppsStatus`. A card is an `appask` or `appoffer` item with a record of the same id in `<home>/bots/<id>/apps.json`, which has
  the input and what the bot is still to hear; the record is saved first and the item put from it. `apps.answer` on an `appask` answers once
  `running` is saved, and the outcome comes as the item. What came of it goes to the bot in a turn of its own (`Apps.give`, from
  `deliver`, after its work's results), a no or a closed card with its next one (`noteFor`). `appuse` is the quiet line of what ran by itself.
  `Bot.appAsk` says what the newest open card asks, for its row and Inbox. A wake's turn that leaves a card is `posted`, whatever
  `wake_quiet` said. `apps.connect` gives the page (the window shows it inside, `desktop/src/signin-page.ts`, or opens it in the browser: the engine knows no difference), then waits for five minutes by itself, asking again every 3 to 10
  seconds with what only looks (`COMPOSIO_MANAGE_CONNECTIONS` makes a new page each time it is asked), and tells by the event. A sign-in
  that is being renewed as the engine goes down is waited for (`Account.stop`). A move sends the names along (`Bot.appsHad`), and with an account opened by a key the apps as well (`along`, `packApps`,
  `takeApps`): to a server with no account the key goes with them, marked `given` until `left` forgets it with the last bot that uses an app there: as it leaves, is deleted, or has its last app taken from it. Otherwise the cards close.
  `LINER_COMPOSIO_URL=http://127.0.0.1:<port>/mcp` points the engine at `engine/test/composio-fake.ts`, a stand-in that runs by hand too.
- **No internet** (`offline.ts`, `again.ts`, `tool-address.ts`). The app tells the engine whether this computer has a line
  (`net.online`, from `navigator.onLine`): as it changes, each half minute while there is none, and as the engine comes back.
  Nobody is asked, so no request is made to find out; an app silent for 90 seconds counts as back. While there is none a message
  waits in its session's queue, marked `QueuedMessage.offline` (`Runtime.dispatch`, `waitQueued`), and a lead's turn that fails
  for the line is marked `Thread.problem.waits`, which no list counts as needing you and `bots.ts` doesn't take as ended. Both
  marks are saved, so an engine that starts takes them up again; an ordinary queue found then stays for the person, as before.
  Three seconds after the line is back they go: a message as it would have been sent with a line (`sendWaited`: it answers an
  open question, goes past a limit and wakes a session put away), a cut turn by the rules and the setting of carrying on after a
  restart (`mayCarry`, `continueAfterRestart`). One that stays where it stopped is told to the bots (`onIdle`), so its work ends.
  A bot is never woken with no line (`wakeBot`, the one place): its runs, results and hello wait, a run cut in the middle is due
  again with its own words and caps, and `Runtime.onLine` has them given. The Demo, an endpoint on localhost and a tool whose own
  settings send it to this computer (`ANTHROPIC_BASE_URL`, Codex's `model_provider`, an OpenCode provider's `baseURL`, Hermes's
  `model.base_url`; `ModelInfo.here`) need no line; what Liner Code can't read has Send anyway (`thread.sendAnyway`,
  `Thread.anyway`). One service that is down is that turn's own error. A turn that failed before it said or did anything, for the
  line or a refused sign-in (`problem.kind: "auth"`, with its `tool` and another tool's model as `fallback`), is given again as
  it was started, with its lines, files, design, goal and what was said into it, rather than "continue" (`thread.tryAgain`). So is
  one a quit or a crash cut before that (`carryCut`).
- **Idle tools** (`Runtime.idleCheck`). A session's tool is closed after 30 minutes with nothing happening in it (`IDLE_MS`), or 5 while this
  computer is short of memory (`IDLE_SHORT_MS`, `easeMemory`), a bot's work that ended with no message of the person's in it after 2
  (`IDLE_DONE_MS`, `Runtime.botsDone`), when nothing of its own still runs and it can resume. The next message opens it again where it was.
- **Another network** (`net-address.ts`). An idle tool keeps its connection to its model open, and a VPN or another Wi-Fi leaves
  that one dead: the next message sat on it for minutes. Before a session that sat idle is used again (`Runtime.openSession`,
  `cutOff`) the engine reads the address this computer would send from, by connecting a UDP socket to a documentation address,
  which sends nothing. When it changed, and the old and new ones aren't both on network cards here, the tool is closed and opened
  again, resuming, unless something of its own still runs (`ProviderSession.settled`). Not on Windows.
- **Bots kept in hand** (types in `contracts/src/bot-safety.ts`; one file each, held by `Bots`). `bot-pause.ts`: `bots.pauseAll`
  writes `<home>/bots-paused.json` (the turns it cuts, the work it holds), marks working tasks `held`, stops their turns as
  "other", and `Runtime.botsHeld` keeps anything from starting by itself; a turn waiting on the person stays, and a wake's run it
  cuts is `due` again (kept as `given`: what the person wrote there meanwhile goes first with Resume); agents a
  turn left at work are ended (`Runtime.endAgents`). Resume marks the file `resumed`, joins each
  routine's missed times into one run (`BotWakes.catchUp`), spreads the checks, then releases the bots `RESUME_GAP_MS` apart, each
  through `Runtime.goOn` and `deliver`, and takes each bot's part out of the file as it goes; the file goes with the last, and an
  engine that quit in between finishes at its start. A bot paused on its own keeps its part until it is turned on. Each server that
  holds bots, those made there too, and any that answers, is told the same and kept in the file (`told`), so each of them hears
  Resume; one that didn't hear is kept there too (`owed`) and told again every 30 seconds, and one that hadn't answered yet
  as the engine went (`asked`) is told once more a moment after the next start.
  `bot-stuck.ts` looks at bots' own turns from the runtime's watchdog beat (`onBeat`, after time asleep is credited; an answer
  starts a turn's quiet time afresh): past `quietLimit` with nothing from the tool (7 minutes, as Claude Code and Codex ask
  again by themselves after 5; 10 at a high effort, 12 in a step, 30 in a command or as long as it had been printing) the turn is stopped, a `botstuck` row says what it was
  at, and its work ends stopped with those words; `bots.tryAgain` goes on in the same session (`BotTask.again`, a result of its own).
  What such a turn was given counts as heard, by that row (`BotAsks.stopHeard`), so nothing gives it again by itself, and what the
  person wrote in the chat meanwhile goes (`Runtime.stop` with `queue: "goes"`). An agent work left running after its turn is stopped
  the same way once it has said nothing for as long as a command may.
  `bot-done.ts` works out what doesn't fit a "done" from the work's own steps and checkpoints (a step the level or the person
  refused is marked `refused` and is said not to have been allowed, never to have failed; `result.facts`, a `botfacts` row for
  "landed" said in a chat); the bot is given it with the result or its next turn, and `bots.lookAgain` gives it one now.
  `bot-holds.ts`: bots' work uses the Browser one at a time (`AgentTools.call` waits on it), as all its pages share one set of
  sign-ins and saved data; work waiting for a project's own folder is listed beside it (`bots.holds`, in memory only).
  `bot-backup.ts`: at `WAKE_PLAN_KEEP`% or a limit answer the bot's chat and new work take its backup (`Bot.backup`, else
  `Settings.botBackup`) through `retool` and the usual handoff note, with the files of the message a limit cut, said as a `botbackup` row; `Bot.agent` stays its own model
  (`agentNow` is what it runs on), and it goes back at the reset (before it, only on a new window or at 70% or less; with no plan
  to read, an hour on). A limit is kept by `limitKey`: the tool, and for OpenCode the provider it runs the model on
  (`opencode:opencode-go`), so Go running out leaves OpenCode's other models. OpenCode's own names say what ran out (`refusal` in
  `opencode-server.ts`: Go's windows, a 402 or an empty balance, the free allowance), and a busy maker ("Upstream request failed",
  a 429 too) is an overload; an endpoint out of credit is a limit through any tool (`outOfCredit`). A wake or a check that
  comes while there is no internet waits (`Runtime.net`). `bot-watch.ts` runs a check's command (on a Mac with no write to
  the project's folder or Liner's home) and `bots.testCheck`; a check with `once` looks after 15, 30, 60, 120, then every 240 minutes
  and ends at its first report or after 30 days; `reset` runs as the plan's longest window starts again. A routine stops itself
  after 3 failures the same way or, as it would run next, 5 posts of its own nobody opened (`BotRoutine.stopped`), unless `bots.selfPause` turned that off.
  `bot-plan-share.ts` shares the week's plan out by the tokens Liner counted (`bots.planShares`).
- **Your server** (`contracts/src/servers.ts`). A server runs this same engine in server mode: `LINER_SERVER=1` (`main.ts`,
  `server-mode.ts`), home `LINER_HOME` or `~/.liner-server`, token in `<home>/token` (0600, made once, never argv, env or
  stdin), listening on 127.0.0.1 and on `<home>/run/engine.sock` (folder 0700, socket 0600, a stale one removed) with the
  same handler (`server.ts` `socket`; Host only `127.0.0.1`/`localhost`, which the Mac's engine names); its stdin closing
  doesn't stop it; the usage ping, the update check, Liner MCP's listener and its Funnel are off; `Snapshot.server` is
  `{ name: hostname, zone }`. SIGTERM (and `server.restartWhenIdle`) stops new turns and wakes (`Runtime.draining`,
  `Bots.draining`), waits for the turns going (`SERVER_DRAIN_MS`, 25 minutes; `LINER_DRAIN_MS` for a test), then quits. What
  waits in a queue stays there, marked `offline`, and the next engine sends it (`main.ts` tells it that there is a line).
  `server.facts` (host, OS, arch, uptime, memory, version, zone, Claude Code and Codex installed and signed in, told by
  whether their sign-in file exists, or on a key of its own; bots and how many run; `room`, how many bots fit at work in the
  memory free now, unset where the system doesn't say; a tool installed or signed in there since the last look, told by its program
  and its sign-in file's time, is looked at again first), `server.bots` (each live bot, what it is doing, its chat and whether it wrote
  something unread), `server.setKey` (an API key for one tool there, kept in `<home>/server-keys.json`, 0600; null takes it away),
  `server.setModels` (`ServerModels`, whole each time: the API endpoints and Go its bots may use, with their keys). `server-models.ts` keeps
  that: endpoints go into the server's settings as they are, their calls by the key relay (`endpoint.ts` `relayEndpoints`), Go by an
  OpenCode of its own (`headless/go.ts`, `runners.ts`, with XDG folders under `<home>/runners` for that program alone); `ServerFacts.models` says what
  runs and why the rest can't, unset on an older engine. `keepKeys` puts the keys in `<home>/server-models/given.json` (0600); a move of Always on that brings a key turns it
  on (`mayKeep`), unless `servers.mayUse` ever said otherwise there (`BotServer.keepChosen`). On a server
  `settings.save` leaves `endpoints` alone and `keys.set` refuses theirs. The Mac's half is in `servers.ts`: `servers.mayUse` changes the
  switches (`BotServer.mayUse`, or the `Computer` at the same SSH target, `settleMay`), and `give` sends them when they differ from what that
  connection gave last or the server says it lacks a key; it wakes nothing and waits for no one. `MovePlan.gives` names the keys a bot's
  models need that aren't on there yet, `servers.move` switches them on and holds at `prepare` until the server can run them (`canThink`): the person may end that wait (`servers.keepHere`), and it ends
  by itself once a key is switched off or the server has it no more. It waits ahead of the line moves to one computer stand in, so one that needs nothing of
  it goes on. New bot asks `servers.mayUse` with `bot` first, which has the key there before `bots.create`; the server's engine takes what it
  was given also while OpenCode is being fetched (`Runtime.lent`), the bot saying hello once it can, and refuses it where that failed. An endpoint whose models run on the Mac itself (`offline.ts`
  `onThisComputer`) is never given to a server. What failed there (OpenCode's fetch, Go's list) is tried again on a timer, and as the
  same is given again, which a move that needs it does. The window
  shows a server's bot in a frame of its own page, which alone talks to that server (`ui/src/app/place.ts`). There is no Browser in
  it: a server's engine answers its agents so itself (`AgentTools.noBrowser`), and the proxy passes back only an answer's type and
  how long to keep it. On a
  server, `bots.land` pushes instead of merging (`bots.ts` push): the copy committed on its own branch with no hooks, then
  `git push origin <b>:refs/heads/<b>`, never forced or to the remote's default branch; `BotTask.pushed` says so. Where git has no
  name or email, a commit Liner Code makes of a bot's work fills in its own (`bots.ts` signer). Land here
  on the Mac (`servers.landHere`, `land-here.ts`) finds the folder whose `origin` is the same repository (`land.ts`
  `repoKey`), fetches into `refs/liner/landing/<b>`, refuses unless its tip is the commit the server pushed (`sha`, kept in
  `BotTask.pushed.sha`) and merges with Land's guards. A server engine clones no project whose remote is a folder unless
  `LINER_ALLOW_LOCAL_ORIGIN=1` is set on it (only the tests' stand-in server, which shares the test's disk).
- **A server added with its address and password** (`vps/`, types in `contracts/src/vps.ts`, `vps.*`; only on the Mac's own engine, and not on Windows, whose `servers.cant` it says).
  `own.ts` keeps `<home>/vps` (key, known hosts, a config for each account, `list.json`) and answers `OwnWay.args` for `ssh-env.ts` and `servers.ts`,
  which put it in front of such a target; unlike an `SshRoute` its line is kept and tried again as any. `ask.ts` hands ssh the password,
  `scripts.ts` is what runs there, `vps.ts` the runs.
  - `vps.look` scans, `vps.start` is the yes. Steps: `signin` and `key` are one connection with the password and one without; `ready` makes the account
    (root, `sudo -n`, or `sudo -S` with the same password); `install` and `stay` follow `servers.add` and `environments.add` on
    `liner@host`, `stay` from the moment headless starts; then linger and both units are looked at there. `hello` is `Computers.startFor` with
    `access: "read"` and `hush` (nothing is told of it as it ends), its mirror taken away after.
  - `vps.again` goes on from the step that stopped, after a new look at the server. `needsPassword`: before the key works, and in `ready` where sudo wanted it.
  - An install whose line dropped goes on there by itself: the next one ends it first (`ssh-env.ts` `ALONE`).
  - `vps.safer` (`scripts.ts`, above `keysOnlyScript`): each change has an `id`. `/var/lib/liner-code/undo.id` holds it while it isn't proven, `undo.sh` takes back what it put in, and a unit
    that also runs after a restart (`liner-undo-keys-only.timer`, or `/etc/cron.d`) runs that until it worked. `keepScript` takes `undo.id` away, which is what makes the change
    stay, and writes `kept`, so an answer that was lost can be asked for again. All hold one `flock`, run nothing without a limit, and an `undo.sh` past its time ends a script of ours that has held it for over a minute. Then `apt-get upgrade` in `liner-updates.service`, asked about every few seconds, and a
    restart where `/run/reboot-required` is there and nothing works there (`restartOwed` otherwise). `safer.problem` says only why it failed; `keysOnly`, `returning` and `unsure` say how passwords stand, and none of them that they are on.
  - `vps.done` with `bots` is `alwaysOn.on`, held while safer runs, and kept in `list.json` until it is done. A run is kept an hour from when it was last asked for, and one that is ready as long as its server is in the list; after a restart of the engine `done` finds the server by the run's id in `list.json`.
  - Tests: `vps.test.ts` with a stand-in for ssh, `vps-real-ssh.test.ts` with a real sshd (root on Linux), `vps-docker.test.ts` with real servers in
    containers (`LINER_VPS_DOCKER=1`; run it before a release that changed `scripts.ts`).
- **Computers at Instabox** (`instabox/`, types and `instabox.*` in `contracts/src/instabox.ts`; only on the Mac's own engine). `client.ts` is the
  API (`https://api.instabox.sh`; `LINER_INSTABOX_URL` for a stand-in on 127.0.0.1), `oauth.ts` the sign-in (off while `CLIENT_ID` is empty;
  `LINER_INSTABOX_CLIENT_ID` for a test; before it is filled in: does `GET /v1/me` name the workspace the person picked for a token, as it does for a workspace's key? The plan shown, `GET /v1/usage?org=` and a make's `orgId` go by it), `ssh.ts` the key, the certificate and ssh's config, `bridge.ts` connections over one ssh command,
  `boxes.ts` the computers, `last.ts` what a page of one shows while it sleeps. State: `<home>/instabox/boxes.json`, and an `instabox` event
  with each change. One that is set up is a `BotServer` and a `Computer` like any other, whose target is `instabox:<machine id>`: `servers.ts` and
  `ssh-env.ts` ask an `SshRoute` for such a target instead of giving it to ssh, and never try its line again by themselves.
  - Making one (`instabox.make`): the key of the request is on the disk (`making`) before the first try, and every try, a later press for the
    same one and the next start of the engine go by it (the machine carries it in its metadata), so a lost answer makes no second one. No answer, and any 5xx but `no_capacity`, `host_unavailable` and
    `queue_expired`, means it isn't known: the mark is looked for once a minute for an hour. One that turns up with no run to take it is `late` until the person has seen it. Then
    `servers.add` and `environments.add` run on it, with Node fetched there. A run that stops deletes nothing; `instabox.finish` goes on.
  - One the person has there already, made on Instabox's own page (`InstaboxState.others`): the account's list (`GET /v1/machines`, ten pages at most) is read each time the account is, which wakes none. Left out are
    those of another workspace, a Mac or Windows, a GitHub job's, ones on their way out, and one a run of ours asked for (its mark). `instabox.use` looks at one, refuses with why (a rest, a lock, an error) before anything changes, else puts it in the
    list (`yours`) and goes on as `instabox.finish` does. It makes nothing, so a full plan is no hindrance, and leaves its size and idle time alone: `spec` says what it really has, `size` only where that is one of `INSTABOX_SIZES`, never for one with a GPU. Forget puts it back among the others.
  - One Liner headless there serves one Mac. So a run on a computer that was there before asks first whom it is paired with (`SshEnv.pairing`), and stops as `taken`, with nothing changed, where that is another computer:
    `instabox.finish` with `take` pairs it with this one. The kept line of any SSH computer looks at the same before it touches the socket there (`prepareFor`), so two Macs never turn each other's key away. A run that pairs there says so first (`pairing-now` in Liner's folder there, three minutes at most): until
    the new pairing is written the old one still stands, and the line of the Mac that had it would take the socket's place. One that is another's by now, or knows this
    Mac no more, is `apart` until it is finished again, which pairs it as the computer it was (`Computers.pairCode` with `as`): its id, its sessions here and its settings stay.
  - Forget takes the headless, its pairing and the keys it was given off one that is awake (`SshEnv.letGo`) before its way goes. One that sleeps isn't woken for that but by the press that says so (`wake`): it is kept in `left` by the id
    it was paired as, so it is known as this Mac's own when it is added again, and shown with the names of the keys on it. The server engine there stays, as on a server of the person's own.
  - Asleep and awake. Its state is asked with a GET before anything that would wake it (a certificate, a lease). The line is up while something
    works there, for 5 minutes after it was used and 2 after work ended; then it goes, and the machine pauses by its own clock. A lease
    (5 minutes, renewed) is held only while a turn is known to run, from `server.facts` (`running`; `busy` also counts those that wait for the person, which hold nothing) or a session's mirror heard from over the line.
    A page is a use only as the person opens it (`/events?opened=1`, the page's first time), never as it connects again.
    `use` wakes it for the person: a press on it, a bot's page that sends one of `PRESSES`, something in a computer's inbox (`Computers.waits`),
    a move. `due` wakes it 75 seconds before `ServerFacts.nextWake`, once for each time, by `POST …/wake`, which Instabox refuses for one the
    person paused; a check isn't counted in `nextWake`, or it would never sleep. Woken without its engine or headless running (it started
    afresh), they are started again (`Servers.revive`, `SshEnv.revive`), and the engine is asked until it answers (`Servers.untilUp`), as it listens a while after it was started.
    For Always on `home` says how one stands and why it may not be woken, `rouse` wakes it for a bot with nobody's press (a paid plan only, never one the person let sleep) and `wakeFor` for
    their words or press. `seeThrough` wakes one for a move that stopped halfway (`Servers.halfway`), on any plan: five tries, each later after the one before, one more as the Mac wakes, none while Instabox itself makes it rest.
    A line that broke while something worked (the internet was away) is made once more at the first look that Instabox answers with a computer that runs, and kept
    only for work that is heard over it.
  - An answer is of the account it was asked of: `client.ts` weighs each against the account connected as it comes (`who`), and refuses it (`account_switched`) where another is by then, so nothing of one is read as the other's word.
  - Whose it is. Each one keeps the workspace it is in (`orgId`). Only that workspace's own word makes it `gone`: a 404 to another account's key reads `elsewhere`, every press on it
    is refused with the way out, and Forget waits while bots live there, since a copy woken here could be a second one.
  - `/remote/<id>/…` of one goes through `Instabox.remote`: passed on while its line is up; else `/events` answers the last snapshot and stays open until
    it is awake, `state.get` and `thread.load` (the bots' chats, and what waits for an answer) answer from what was last known, a press wakes it and goes on, and anything else is refused.
- **Sessions that go on on a server**, switched off whole (`TRIPS_ON`; `LINER_TRIPS=1` for trying it out, which `serverStartScript` passes on to a server) (rules both sides share in `contracts/src/trips.ts`; `trips.ts` on the Mac, `trip-guest.ts` on a server, `trip-copy.ts` the files,
  `trip-rules.ts` who goes and at what level, `trip-vet.ts` what may come back). The app calls the Mac: `trips.plan` (would it go, or why it stays), `trips.answer` (the yes
  or no for a project and a server), `trips.send`, `trips.back` (`now` ends the step it is in, `files: false` leaves the files on the server where it can't give them back), `trips.here` (go on without the server, once it doesn't answer or can't give it back), `trips.use` (whose files stay), `trips.stray` (a session a server holds that this Mac doesn't know, or that lives here too: `Snapshot.tripStrays`), and the shell
  `trips.sleep` (answers once all that can go have gone or time is up) and `trips.wake`. The Mac calls the server through its tunnel: `trip.can`, `trip.put` (a copy made ready), `trip.go`, `trip.recall`,
  `trip.out`, `trip.done`, `trip.disown`, `trip.held`, `trip.drop`. The order never changes: end the turn and its processes, copy, freeze with a higher number in one write (`Store.putTrip`), then `trip.go`. State: `trips`,
  `tripSeen` (the highest number seen of each session) and `tripMac` in `state.json`, `Thread.lives`, `epoch` and `guest`, `Project.trips`; what comes back is written whole to `~/.liner-code/trips/<id>.json` before anything of it is
  taken in, and taking it in can be started over from there after a crash at any point. Refs: `refs/liner/copy/<session>` and `refs/liner/trips/<trip>/{base,there,before,mine,used}`. A `trip` event tells the app of each step.
  A step that keeps failing is tried again ever less often (`later`, 30 seconds to an hour; a press at once), and each has a way out: what can't go into the folder stays beside (`aside`),
  what can't be there at all is written whole to `~/.liner-code/trips/kept/<session>/`, and what a server can't give back stays there while the chat comes home (`Trip.where`, `on`).
  As the Mac sleeps the shell (`desktop/src/sleep.ts`, `watchSleep` in `native/mac.mm`) holds the
  sleep until the engine has answered, 8 seconds at most, and lets it go once whatever happens; without the addon nothing is held.
- **Moves** (`bot-move.ts`, every engine's half; the Mac drives them in `servers.ts`, `servers.*` with `server.move`
  events). `move.plan` (the bot, each live group it is in and those groups' bots, 6 at most; the projects, each with its
  `origin`; refused while anything of them turns, works, asks or is due, or all bots are paused; with `parts`, each bot whole for
  Import bots › Another computer of yours, taken field by field by `cleanParts`; `stays`, what is in no bundle, by name: its Telegram,
  apps and add-ons, with `used` for the add-ons really called in the last 30 days (`addon-use.ts`, read from the ends of the bots' logs); `passes`, that what keeps them now ends by itself; for a move to a server `servers.planMove` also refuses a bot whose tool isn't there, and `signIn` names one that
  is and isn't signed in), `move.prepare` (find each project by its remote,
  else clone it into `~/Liner Projects` with no hooks; one only ticked for a bot, `ticked`, is looked for and never cloned or a
  reason not to move, and `Bot.folders` keeps the ids the other side doesn't know for the way back), `move.out` (freeze the bots, `Bot.lives` leaving, saved first; the
  bundle; the same id again gives it again), `move.adopt` (once per id, refused for a bot live here or one here whose
  `Bot.epoch` is as high, a frozen one replaced; homes made in this engine's folder, timelines written whole, routines'
  projects mapped, tasks whose session stayed get `on`, each bot a version on so its next turn opens fresh and an epoch on;
  the bots arrive frozen, `Bot.lives` arriving), `move.gone`, `move.live` (the last step, once the source marked them gone:
  the arriving bots wake and their missed routines catch up; refused once disowned), `move.holds` (arriving counts as
  holding), `move.keep`, `move.disown` (freezes for good what this engine took in under the move, live or arriving, and
  what it froze as its source), `move.freeze` (a bot live here with an epoch no higher than the one said is frozen as gone:
  a copy that came back from a backup), `move.taken` (the first name of the bots said that another bot here has, asked before a
  move there starts). `move.gone` is refused where nothing is held for the move. Each half is kept in `botMoves` in `state.json`. A frozen bot starts nothing here: no turn,
  wake, check, carry-on or group work, and every change to it is refused with where it lives. Take it back anyway
  (`servers.takeBack`) works for a move from a server that can't be reached and for a move to one stuck at adopt, confirm or
  live (at live with a warning): the Mac's `BotMove.reclaim` makes its copy live with an epoch above both copies, the move is
  `forced`, and that server owes a `move.disown` (kept in `servers.json`; `telegram` names those whose token it is to drop): until it has heard it, the Mac asks it nothing
  else (`rpcVia`, the facts ping) and the proxy answers 503. `servers.bots` leaves out a bot the Mac holds live, and
  asks the server to freeze one whose epoch isn't higher (`ServerBot.epoch`; `BotServer.twice` until it has, and for one with a
  higher epoch, which is only said). Every action on a move takes its claim (`servers.ts`), so two at once can't both settle it;
  `MoveState.unanswered` tells a stuck one that got no answer from one that was refused, and `MoveState.keeping` one whose source was told
  to keep the bots and hasn't answered, which Try again, a restart and the server's next answer finish. What becomes of a stuck one as its server answers, with nobody's
  press, is `settles`: one with no answer goes on, five times at most, at its last step always. After that it is undone (`undo`), and so is one the
  person pressed Keep it here on while nobody could be asked (`keepAsked`) and one that was refused in words, whoever began it, with that refusal as its `error`.
  Undone means kept where it was (`undoing` marks it as the engine's doing), only once the target said that it doesn't have the bots (`move.holds`), and on a server
  a copy that only arrived goes first (`move.letGo`); a copy that arrived on the Mac leaves it to the person. At the last step a server that has nothing of them at all has the Mac's copies
  wake (`wakeAgain`). Right before the freeze the plan is asked again (`asPlanned`), and what the bots use has to be as it was planned (`usesOf`, which `move.out` holds it to as well). `servers.forget` with `anyway` lets go of a server that can't be reached, once `bots` says for
  each bot tied to it whether its copy here wakes (`here`) or goes (`delete`); `servers.settle` picks which of two copies stays;
  `servers.wakeHere` wakes the copy here of a bot its server doesn't have any more. `servers.add` of a server this Mac has the key of
  changes that entry's address. `move.adopt` vets the bundle first (`bot-move.ts` vet): ids new here or the
  incoming bots' own, chats rebuilt with Read access in their bots' homes, schedules through `checkWhen`, checks switched off
  (`stopped.by` "move"; `MovePlan.checks` lists their commands), only ended work; `move.plan` also refuses a limited or queued
  chat and chats over `MOVE_BUNDLE_MAX`.
  Moves to one computer go one after another in the order they were started (`Servers.lines`), so two never clone the same
  project; one that sticks lets the next go on. A bot whose name another bot here has is refused in `servers.planMove`,
  before anything freezes. `ImportComputer.tsx` brings bots here by these moves alone.
  What a bot uses that is in no bundle goes beside it (`move-along.ts`): its Telegram, and its apps where a key opens the account. The plan says what could (`along`),
  `move.takes` asks the target what it takes of it (`MoveState.along`), and what it doesn't is left in `stays` with `staysWhy`; an engine without the call is too old, and all of it stays. Between `adopt` and `gone`
  `move.carry` gives it, the customers' chats some at a time, and `move.take` takes it in, the same again for the same move id. Both are answered only from engine to engine
  (`server.ts` `BETWEEN`). `move.gone {took, hold}` has the source let go: a server of all of it at once, the Mac of the Telegram token and the apps' cards once the bots are awake there (`handed`); what a stop
  left undone `tidy` finishes at the next start. A refusal in words undoes the move. As a bot wakes, its chat gets one line that says where it lives now (`move.live {name}`).
- **Backups of bots on servers** (`bot-backups.ts`, only on the Mac's own engine; `Servers.copies`). As a server answers its ping and has said which bots live
  there (`pingLink`, `met`), each bot this Mac doesn't hold live and that isn't in a move is copied when it has no backup or its newest was last known whole
  `BACKUP_EVERY_MS` ago: one at a time over all servers, waited for by no ping, move or list, and no computer at Instabox is woken or kept awake for it. One
  that failed is tried again after `BACKUP_RETRY_MS`, or at once by `servers.backUp {id}` or once Liner Code there is another version. `move.copy {botId, have?}` on the server gives a
  bundle of that bot alone, read in one go while it works on (`bot-copy.ts`: a turn that goes reads as ended, the queue stays out), with a `mark` over all a
  restore uses but what the clock alone changes; the same `mark` is answered with `same` and only the time is noted. `move.copyChats {botId, after?}` gives its customers' chats a page
  at a time and last their cards and `KeptLink`, never the token. Both only from engine to engine (`BETWEEN`). A backup is `<home>/backups/<bot>/<number>.backup`: a line that
  says whose and from when, the rest with gzip (a line for the bundle, one for each page), and its SHA-256 at the end; written beside, flushed, and renamed once
  all of it is here, looked through (`BotMove.sound`) and the bot is still one to back up. The newest is the highest number, whatever the clock said; `BACKUPS_KEPT` stay, and one made within an hour of the last takes that one's place and not the oldest's, so presses don't push the days before out. `state.json`
  beside them has when one was last known whole and the last error, and may be lost.
  `servers.backups` (and the event `server.backups`) lists every bot on a server with `at`, `error`, `copying` and `telegram`; `at` only of a backup above the frozen copy's epoch. `servers.forget` with `anyway` and `servers.wakeHere`
  wake a bot from its newest backup where there is one (`sure` first: a damaged one is set aside, nothing is forgotten and the error names the next one's date), else as before from the copy from before
  it moved; bots made on the server with a backup have to be picked for too, and a plain `servers.forget` is refused while there are any. With `anyway`, a server
  that answers is let go of only by its own word that no bot at all runs there. `servers.wakeHere` also takes a bot known by its backup alone (`madeOn`), and `bots.remove` deletes that backup, each once its server says it doesn't run it.
  One press at a time for a server (`letting`) and for a bot (`BotMove.settling`), and nothing but `restore` wakes a bot that is coming back (`waking`). `BotMove.restore` is an adopt and a take
  under an id of its own (`BotMoveRecord.backup`), undone by `letGo` if anything fails before the bot is awake and saved, or at the next start (`undoHalf`). Routines wait for their next time from now, a `once` whose time passed and
  one whose project has no folder here come back off with why (`comesBack`). A reset its tool named is kept while it is ahead. The copy has `Bot.telegramHad`, how the bot was connected; `telegram.connect` takes all of it but the mode, which
  stays `show` until `telegram.update` says one, as the person finishes. Until it is connected, another Telegram bot's token (by its number)
  is refused with `CONFLICT` before anything changes, and taken only with `other: true`. `sound` looks at every field an adopt reads (`copyShaped`), and `restoreError` puts what fails in words.
  Backups go once the bot is awake here or deleted here, and those of a bot made on a server by the presses above or once that server answered without it on `GONE_DAYS` different days; never by what the list of servers says as the engine starts, as that may be what was lost.
- **Always on** (`always-on.ts`, types in `contracts/src/always-on.ts`; only on the Mac's own engine). Keeps the person's bots on a computer that stays on, by the moves above asked for with `Servers.bySelf`:
  that wakes no server and takes none without `BotServer.told`, and `against` has the last word on the plan, asked again right before the freeze. The home (`where`) is the person's pick (`Settings.alwaysOn.serverId`), else the
  one bots went to by themselves before, else the first that suits, one with bots before the others: a server of their own, or one at Instabox on a paid plan. `AlwaysOn.lacks` says what is missing (`none`, `plan`, `told`, `off`).
  Each bot is `on`, `moving`, `waits` (`wait`: `quiet`, `away`, `signin`, `lose`, `cant`, with one sentence why) or `here`. One goes only where it loses nothing: its Telegram, apps, skills and files go
  along, it used no add-on in the last 30 days (none ever goes along), its tool is signed in there, no check of its is on, nothing it waits for runs here, and no customer waits for a computer that sleeps. Bots go one at a time, never beside another move, and not before their chat was still for 30 seconds. It looks again as something that bears on it is
  told (`HEARD`); by time alone once a minute for a quiet moment or a computer that doesn't answer, and once an hour for the rest. A move that failed is tried again after 1, 5, 15 and 60 minutes, then hourly, and a computer
  at Instabox is woken for one bot at most four times a day (`WAKES_DAY`), judged meanwhile by what it last said (`Servers.glance`). By hand wins (`Servers.byHand`): one kept, brought back or switched off has `Bot.staysHere`, which no bundle carries.
  Calls: `alwaysOn.state`, `plan` (what a press would take, waking nothing), `on` (for one or all; it counts as told, and for one of several on a computer nobody was told of the others then don't go by themselves), `off`, `set` (`auto`, `serverId`), `seen` (the card of what went is put away), `hold` (a message to a bot on its way) and
  `held` (take one out, or send one that failed). Event: `alwaysOn`, the whole state. `settings.save` leaves `Settings.alwaysOn` out. State: `<home>/always-on.json`, and in `<home>/always-on/` the files that go with held messages, each 0600.
  A held message is on the disk before it is answered and marked `going` before it leaves: one whose answer was lost, or that a stop caught, is `failed` and goes again only on a press. 20 wait for a bot at most. `servers.add`, `instabox.make`, `use` and `finish` take `told`, kept once the
  computer is up.
- **The person's phone** (`contracts/src/phone.ts`). The Mac's half is `phones.ts`, with `phones.state`, `add` (opens the way in where it isn't yet, and answers the picture's link with a new code), `remove` and `close`. The
  door is `phone/door.ts` on the server's engine, set up over its socket with `phone.state`, `open` (the public hosts it answers to), `code`, `remove`, `close`, `others` (names and faces of the bots elsewhere, the computer's name and the app's language) and
  `tailscale` (`tunnel.ts` with a path, a name and ports of its own). It listens on 7328 or the next free port, only while a phone is added or being added. Its paths, none of which takes the app's token: `GET /p/`, `/p/assets/*`, `/p/state`, `/p/chat`, `/p/events` (NDJSON, numbered, so
  a phone that was away gets what it missed or is told to read again), `/p/here/*` (the Mac's look, `look.ts`), `POST /p/pair` and `/p/do`. `items.ts` makes a chat's items for it, by kinds named there, so a new kind stays off the phone until it is let through;
  `feed.ts` has the list and the news, `deeds.ts` what it may do, `sent.ts` the messages by the phone's own id for 24 hours, so none goes twice. A way in is asked whether it leads to that very door before its picture shows. What a computer that doesn't answer
  couldn't be told is owed to it (`owes`), and one new to the list is asked once who comes in there and lets go of them (`meet`). Files: `phone/door.json` and `phone/sent.json` in the server's home, `servers/<id>.phone.json` and `servers/phones.json` in the Mac's, each 0600.
  The page is `ui/phone.html` and `ui/src/phone`, which `npm run build` makes into `ui/dist-phone` after the app's. It goes to a server in its package at the same place (`servers.ts` `stagePhonePage`; `server:pack` refuses one without it), and `phone/page.ts` answers it from memory.
- **Group chats are switched off** (`GROUPS_ON` in `contracts/src/index.ts`; the engine reads it once, as `Bots.groupsOn`, which a
  test may set). Every `botGroups.*` answers that they're off (`GROUPS_OFF`, `groups-off.ts`), and so does a message to a group's
  chat or a seat; no bot has a `group_` tool (MCP server env `LINER_BOT=off` in a group's chat or a seat: none at all); nothing of
  a group starts, wakes or carries on, after a restart or at a plan's reset. As the engine starts, a group's work that was
  going ends as its session stands, else as stopped, so nothing reads as working with nobody at it, and its work in line or held
  stays as it was and holds up nothing of a bot's own. Groups, chats, seats, asks and plans stay in `state.json`, no clean-up takes them, and a
  move takes the bot alone and leaves its groups here. The sessions of a group's work are the person's: they write there and
  land them as any. Deleting a bot still takes it out of its groups. On again, all of it goes on where it was. The next
  point is what holds while they are on.
- **Bots working together from their own chats** (`bot-plan.ts`, `bot-asks.ts`, tools in `bot-team-tools.ts`, the rules shared
  with group chats in `bot-rules.ts`; kept as `botPlans`, `botTalks` and the `botAsks` with no `groupId` in `state.json`; a save
  from before them loads with none). Nothing of it has a `groupId`, so it goes on with group chats off.
  A plan (`BotPlan`): `bot_plan` puts a `botplan` item and a record `asking`; a newer one makes it `replaced`. `bots.plan.start`
  makes one task a row (`BotTask.planIn` the lead's id, key `g-<plan>-<bot id or helper>`), in each bot's own line behind work of
  its own job; the helper's starts at once in a session of its own. A row's wait (`PlanRow.after`) is read each time, as a group's
  is; leaving a row out takes those that wait for it along (`outWith`). A copy made from the work it waited for starts from a commit
  of it (`BotTask.handed`, the same one for every copy while the work stands), which Land then keeps, so the change and its checks all
  land. `BotTask.madeFrom` names what a copy was made from: `bots.landing` answers `needs` (that piece must land first) and `note` (it
  changed after). `BotTask.making` marks a session being made: a restart in the middle puts the work back in line. Results go to the lead's chat
  (`res_<task>`) and are heard in one turn once nothing of the plan goes on without the person (all of it ended, or the rest waits for
  work that failed, is out of plan, asks which model it may use, or its bot is paused: `BotPlan.stood`, from when Ready to land shows what is done), or as soon as one
  didn't end well (`BotPlans.ready`).
  `bots.plan.facts`, `row`, `later`, `again` and `toHelper` are the rest of the person's presses. The lead hears of the plan's
  state with its next turn (`noteFor`).
  A message (`bot_message`, `BotAsk` with `origin`): the asked bot is woken in its own chat (`Sender` wake `ask`), its last words go
  back (`answer`), and both chats get `botline` items. One that asked others, or started work (`BotTask.askId`, one piece a
  message), is `relaying` until it heard them; `working` marks the turn that hears that work. `BotTalk` counts the messages between
  bots for the chat a chain began in: at 20 (said by one notification), or at `bots.talk.stop`, nothing of its chains or plans starts until
  `bots.talk.goOn`. The person's words there, their Start and a routine's run with nothing still going start it again.
  `deliver` gives a bot, one turn at a time: a cut turn, its own results, a routine's run, then messages, then group work. A chain
  a wake began (`woke`) meets `BotWakes.mayTake` first and its tokens go to the asked bot's week. Work started in a turn of a chain carries it (`BotTask.chain`; `hearing` while a
  turn hears how it ended). `deliver` gives a bot nothing between the end of a turn between bots and that end being seen to
  (`BotAsks.unsettled`). Work a Stop holds stands aside in its bot's line and goes on through it (`pump`). A failed hearing is tried
  once more, then the message that waits on it drops. `Bots.freeLimits` (the wakes' tick) frees a chat whose plan is back when
  something waits there, and such a turn is never carried on as the bot's own (`Runtime.betweenBots`), at a reset or on the backup
  (`Bots.comesAgain`: what it carried is given again; a routine's run goes again as that run, `BotWakes.goesAgain`). A restart asks a cut message once
  more (dropped at the second cut), hears again what was being heard, and makes a started plan's missing tasks. `move.plan` refuses
  while a chat is stopped, a plan's work isn't over, one waits for Start with a bot that stays, or a message is out. Events:
  `bot.plan`, `bot.talk`, `bot.ask`.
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
  brief as one turn of the sidekick's own session in the same folder, ten minutes at most, at the level picked for it alone
  (`Thread.sidekickEffort`), else its tool's own. What the lead hands over is `HandOver` in `contracts/src/tuning.ts`. A new session
  starts as a pair (Fusion, in the app) or on one model (`Settings.start`, read by `startOf` in `contracts/src/cast.ts`).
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
  30 seconds or on a stop, and asked again whenever a running server says its models changed. An API endpoint's models get their effort
  levels the same way (`opencodeCatalogue`, 12 seconds): a server of its own is told of the endpoints' services with the word "none"
  for a key, since it lists only those that have one, and what it says goes on the endpoint (`Endpoint.levels`) and to OpenCode as
  the model's `variants`; an older OpenCode, or one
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
- **Storage.** `state.json` (written atomically, debounced; a save that fails is tried again until one works) and one
  append-only JSONL log per thread; the newest line for an item wins and the log is rewritten when it grows. Text still being
  written is logged every 5 seconds once it grew by a quarter (`Store.saveStreaming`). The bots' part of the state is copied to
  `bots-state.json` with each save that changes it: a version from before bots saves `state.json` without it, and the bots come back
  from the copy (`store.ts` `botsBack`). Bots' work that ended is kept whole for the newest 500; older work goes with its session. This is fine
  to tens of thousands of items per thread. Past that, move to `node:sqlite` (built into Node)
  with the same item model.

### What fills a session's context

`thread.info` gives the context pop-up a total, a window and `sources`, each with the kind it belongs to (`ContextSource.group`), which the app sums into one row a kind, in the same order and colours
on every tool (`ui/src/app/context-use.ts`). Claude Code says the sources itself while a session of it is open (`claude.ts` `contextSources`). Every other tool says only a total and a window, so
`engine/src/context-parts.ts` works the parts out and marks them `worked`, which the app shows with a ~. The total and the window are always the tool's, and the parts add up to it to the token.

- **What the tool always carries** (its prompt, its tools, the instructions it reads, what Liner Code tells it as it opens) is the first size it says of a conversation, less the first message. It is looked at
  once, as it comes, and kept on the turn that began the conversation (`ContextOpened`), with the instruction files that tool reads and what they weigh. A session from before that has none: what the rest doesn't
  explain is "System and tools". Past some 60,000 that can't be (nor can a first size over 200,000, which is then taken for none), and one brought in from another app has its steps without their results: there it is what is usual, some 20,000 tokens as `model-limits.ts` goes by, and the
  rest is "Not shown in the chat", under Other tools.
- **What a compaction left** is the first size after it, less that and what was said since (`CompactNote.kept`). It is a request's size that tells it: the one Claude Code says with the compaction is of the summary
  alone, without its prompt and tools. A size that falls by half with no word of a compaction, as Antigravity's does over ACP, is taken for one (`Usage.contextCut`), and Claude Code's /clear is one that kept nothing. A conversation told again to a fresh session (another tool, a fork, a turn taken back) has the note it was told in the summary's place.
- **The rest** is shared over what came since, by what each weighs: a text by its kinds of signs (`tokensIn`), since a listing has two letters to a token where prose has four, and a result whose row holds only its end by its
  real length (`CallSize`, said by the drivers). A step's result counts once the model wrote something after it, as the tool's own total does. Thinking a tool doesn't show is what the model wrote past what is seen
  (`Usage.contextWrote`). Of an agent, a sidekick or a worker only its brief and what came back count.

Seen on OpenCode 2.6.7 and Codex 0.180 against a fake service that counted each part of what it was sent: over turns with big reads, a long command, a page, an edit, hidden thinking and a compaction, every part of more than a
thousand tokens was within an eighth of the truth, but for Codex's answers, about a sixth under at worst. Codex sends the person's messages on word for word past a compaction, so there they count as theirs and not in the summary. A picture is taken to weigh 1,300 tokens, whoever's model it is.

### Where a tool compacts a long conversation

"Auto-compact at" in the context pop-up is `thread.compactAt`. The pick is kept by model (`Settings.compactAt`, `"<provider>:<model>"`, in tokens) and
holds for every session on it: the lead's, a sidekick's, a Teamwork worker's. With nothing picked (Auto) nothing is told to the tool, so what the person set in
the tool's own settings stands. `contracts/src/model-limits.ts` has each tool's rule: what is offered, and where the tool really compacts when told that, which
decides what is grey ("Already past it"), where the mark on the pop-up's bar stands and where the amber by the message box begins. A tool is told only a pick that is still offered: one made while the model
held more is kept, stands in the menu as not fitting, and can be let go of (null is always taken). A session that runs on another computer is offered none here. A turn's usage says `compactAt`, and `modelWindow` where the model
holds more than the tool works to. All of this was seen on the installed versions against a fake service on 127.0.0.1, each with a home of its own.

| Tool | How it is told | By itself (Auto) | An open session | Its summary beside the work |
| --- | --- | --- | --- | --- |
| Claude Code 2.1.358, extra accounts too | `CLAUDE_CODE_AUTO_COMPACT_WINDOW` in the flag settings' `env`, 100,000 or more; it stands over `autoCompactWindow` | A model of 1M is kept to 400,000 and compacts at 367,000 (33,000 short of its window). It may raise that for a conversation that starts out large. One of 200,000 says 167,000, but went on past it until its service refuses. 1M picked: 967,000 | At once, mid-turn too. Its setting is read only as it starts, so it isn't used | Its own switch (`precomputeCompactionEnabled`), on unless the person or an Enterprise plan has it off, and left alone. Whether it writes one is decided at its service: against the fake one it never did, and the turn waited |
| Codex 0.180 | `model_auto_compact_token_limit` with the thread, and `-c` for `codex exec`. Past nine tenths of its own window also `model_context_window`, at most the catalogue's `max_context_window` | Nine tenths of the window it keeps to: 244,800 of 272,000, on models that take 872,000. Never past nine tenths, whatever it is told | Opens again for its next turn, resuming; not while something of it runs in the background | `features.async_compaction`, which it calls under development (its warning is silenced), started at 94.5 % of the limit instead of 65 % of the window. Only with OpenAI's own service. Not where config.toml says anything of it, nor before 0.164, nor through `codex exec` |
| OpenCode 2.6.7, and API endpoints through it | `compaction.buffer` (and `auto`) in the settings its server starts with. They are the server's, so sessions with a pick share one server for each amount kept free (below) | The window less 15 %, or less 16,000 where that is more: 850,000 of 1M. Endpoints with a window under 64,000: 15 % | Goes to such a server as its next turn begins, with its conversation; not while a command or a subagent of it runs in the background, and the pop-up says so | `compaction.background`, on by itself and left alone. It starts up to 60,000 tokens early |
| Antigravity 1.6.4 | `AGY_CLI_AUTO_COMPACT_OVERRIDE`, which its ACP hears from 1.5.32. Seen with an API key; not with a Google account | Its service's say, and it doesn't say it over ACP: at about 256,000 of 1M with an API key. At most 65,536 short of the window | Opens again for its next turn, resuming | No: the turn waits. It doesn't say over ACP that it compacted |
| Hermes | Not offered. `compression` in its config.yaml, which Liner Code never writes, and nothing for one run alone | Half the window, three quarters under 512,000 | | |
| API endpoints on Liner Code Cli 0.10.0 | The size it compacts at, `--compact-at` as it starts (`compactFor`, `liner-cli-own.ts`), in OpenCode's steps, so a pick means the same on either | As OpenCode's | Opens again for its next turn, resuming | No: the turn waits |
| Cursor, Grok Build, added ACP agents, OpenCode 1 | Not offered: none was here to look at, and ACP has no word for it | Theirs to know | | |

**OpenCode's servers.** What to keep free is one setting for all a server runs, with no way to say it for a session or a model, so each different amount is a server of its own beside the one
on Auto: 250 to 340 MB each (2.6.7), up a minute after the last session leaves it. Two picks share one where they keep the same amount free, on whatever models. A
session that moves off a server, for this or because its project's files are held now, leaves that server up until what it left running there has ended
(`OpenCodeDaemon.movedOff`, asked of `/api/experimental/job` and by the marker its commands carry): the end of a command there wakes nobody, and is in the conversation at the next turn. Closing the
session ends it with the server, as before.

**Codex's own settings.** On Auto a limit in config.toml counts, and one in the project's `.codex/config.toml` where Codex reads that (a folder it is told is trusted, `project-files.ts`): the meter and the summary
beside the turn go by it. With a pick the window is told along with the limit, or a smaller `model_context_window` of theirs would compact before it.

A summary written beside the work costs its tokens whether or not it is used, which is why Codex starts it late: it is wasted only where a session ends in the last
twentieth before its limit. OpenCode's may be started 60,000 tokens early, and no setting moves that. In the tries with steps, asks, a patch that waited for its yes, a steer, a Stop and turns that ended while
one was written, every step after the cut and every word of the person's was still there.

### Adding a provider

Implement `Provider` in `engine/src/providers/types.ts`: `detect(env)` says whether it's installed
and which models it has, `open(options)` returns a session whose `turn(text, sink, signal)` streams
into the `TurnSink`. Any agent that speaks the Agent Client Protocol is one line in `acp.ts`
(Gemini CLI, Goose, claude-code-acp, Cursor's ACP mode).

Liner Code Cli is one Liner Code can install itself (`own-cli.ts`): `linerCli.install` and `linerCli.remove` fetch and delete the version pinned in
`headless/runners.ts` (`LINER_CLI_VERSION`, with a SHA-256 for each system in `LINER_CLI_SYSTEMS`), and both answer with the tools as they are then.
On the person's own computer every endpoint it can reach runs on it: the endpoint's provider keeps its id (`opencode.api-x`, which sessions, bots and
picks are saved under) and `Provider.under` says which of the two runs a session (`endpoint.ts`, `Runtime.runsOn`; `ProviderInfo.through` for the app). Ask that,
not `familyOf`, where it matters what the tool itself can do. Its own provider is `acp.liner-cli` (`providers/liner-cli-own.ts`), which lists no models there; on a server or a
paired computer its models are the endpoints' (`<endpoint>/<model>`), and an agent the person added
under that id comes before it. On a paired computer or a server it is the `linerCli` switch of `computers.update` and `servers.mayUse`.
The pinned version is the one a first Install fetches and the least that runs. On the person's own computer a newer release goes in by itself:
`updates.ts` looks for it with Liner Code's own (`updateApp`), `Runners.updateCli` checks it against the digest of its release and starts it once, and
`OwnCli.start` uses the newest there is. Two things keep a release from reaching an app that isn't ready for it. One that an older Liner Code can't drive raises
`pipe` in what the CLI answers to `initialize`, and is left alone (`cliFits`) until a Liner Code that knows the new number is out. Something it only adds is said there under a name of
its own, as `steer` is, and the CLI leaves it off unless the app asks for it.
When a Liner Code needs something of a newer release, raise the version and every SHA-256 together.
A session can start it with words of its own (`liner-cli.ts` `sessionWords`):
`--team off` in Liner Code's own team, for a sidekick, a side chat and a scan, and `--review off` where `Settings.cliSecondLook` is off. An older
version ends at a word it doesn't know, so they go only to one from `LINER_CLI_TEAMS_FROM` on, read from its `--version` at each start.

A tool that runs things from a project by itself (servers, plugins, hooks) is started without them below Full access until the
person trusts the folder: `project-files.ts` for Codex, OpenCode and Hermes, `claude-trust.ts` for Claude Code, which keeps the
trust for all of them. That goes for every start in the folder, a list of commands included. Hold always and look only to ask.

Start git and gh through `run` (`exec.ts`), never by yourself: it leaves out what a repository names for git to start (`own-git.ts`).
Say `git: "pressed"` only where the person pressed commit, push, pull or land, and `"full"` where files are written for a session at Full.

## Security model

- The server listens on **127.0.0.1 only**, and `/rpc` and `/events` must carry the random token the
  shell generates at launch (compared in constant time); `/rpc` takes only `application/json` (415 otherwise); the few
  other routes each have their own key or one-time token, listed in `SECURITY_MODEL.md`. Other apps and web pages on the
  Mac can't drive your agents. Under `npm run dev` the Vite server adds the token itself, so it refuses `/rpc` and
  `/events` from any Origin but localhost, 127.0.0.1 or [::1] on its own port.
- **The app's language** (`Settings.language`, "en" unless "id" was chosen). The engine writes everything in English, in what it saves
  and in what it sends the window, and the window says it in its language as it shows it (`ui/src/app/lang.ts` `tr`, by the patterns of
  `contracts/src/saying.ts`). What no window shows, the owner's phone, goes through `say.ts`, which reads the same dictionary: `ui/lang/id`
  from source, and a copy beside the engine in the app and on a server (`lang-id`). Both look only among the sentences the engine itself
  says (`said.json` there, which `npm run words` writes): the app's own templates would fit what anybody writes. A field that an agent
  or a person may write as well (a question, a finding, a review) goes through `tw`, which changes only what is surely Liner's. Code
  that goes by an error reads its English (`saidBy`), and what is sent to the engine or to an agent is never looked up.
- **One engine to a home.** `<home>/engine.lock` holds the pid and start time of the engine using it (`store.ts`
  `holdHome`). A second engine on the same home (`npm run dev` beside the app) waits 15 seconds for the first to let go,
  then exits with code 3, which the shell doesn't restart; a lock whose engine has gone is taken over.
- **Keys** are sealed with Electron's safeStorage (its key sits in the login keychain). The shell
  hands them to the engine once, over its standard input (never its environment, which other processes can read), and the engine passes them only to the tool that uses them (Anthropic → Claude Code
  when billing is set to the key; OpenAI → Codex; an API endpoint's → OpenCode, whatever its
  protocol, `endpoint.ts`; Liner Code Cli gets a token for the engine's own relay in its place, `OwnCli.lend`, and the key only behind a proxy set in the environment). With them come the names of keys that are kept and didn't open (`stuck`), which an endpoint's
  `detect` says until the key is set again (`Runtime.stuckKeys`). An API endpoint's key also goes from the engine to that endpoint
  itself, never on a redirect, for Find its models, a tool's checks (Is it working?) and an add-on app's asks (`endpoint.ts`, `plain.ts`).
  They are never written to this Mac's disk unsealed, or sent to the app; a server of yours keeps its own in a 0600 file (Your server).
  A voucher is the exception: no tool gets it. OpenCode runs its model against the engine's `/promo/v1` with a key made
  for that run, and the engine adds the voucher as it sends each call on to linercode.dev (`promo.ts`).
- **When a key was last used** (`vault-key-uses.ts`): the API and service keys that show in Vault as rows say who had each last. Noted as
  a session's turn takes its tool (`runtime.ts` `keysGiven`), and as Liner Code sends one itself (an app's ask, a tool's check, Linear,
  a ping), in `<home>/key-uses.json` (0600): the key's place in Settings, a time and a bot's id, never a value. A use that can't be
  seen from here isn't claimed.
- **Logins** (`vault-login.ts`, kept with Vault's secrets): `vault.login.add`, `update` and `remove` take what was typed and answer
  the view, which has no password. An agent asks with `browser_login`. `AgentTools` asks the window which form the page has (the
  Browser op `form`), an approval item with `login` set waits, `vault.answer` (`once` with a login's id, or `save` with a new one) is the
  only yes, and the op `fill` carries a ticket: the page's probe fetches the login from its own proxy (`POST /__liner/fill`,
  `Proxies.hold`) and types it. `read` says `holds` while a field still has it, and the agent is then told only what can be pressed; from the fill
  on (`filled`) a target is only what was listed (`AgentTools.aimed`). The op `shown` is all the page shows, looked through by the window
  that takes a picture, right before and after it, once a login was ever filled. `by` names the window that answered last, so one of
  several stays the one asked. A Browser kept out of
  sight stays while its session waits on the person (`ui/src/app/hidden-browsers.ts`). What holds and what doesn't: `SECURITY_MODEL.md`.
- **Vault** (`vault.ts`, `vault-box.ts`, `vault-hide.ts`, types and rules in `contracts/src/vault.ts`; Settings › Vault). The
  person's secrets by name, for the commands of their sessions. `<home>/vault/vault.json` is one sealed piece (AES-256-GCM); its key
  comes from the shell on stdin (`{token, keys, vault: {key} | {why} | {fresh}}`, kept in keys.json by `desktop/src/keys.ts`; `fresh`: there is
  no file yet, so the keychain wasn't asked. The first save prints `LINER_VAULT_KEEP`, and the shell answers `{vault: {key} | {why}}` on
  the next line of stdin before anything is written: `vault-box.ts` `ready`, `vault.ts` `saving`),
  or is `vault.key` beside it when the engine runs with no shell. `vault.list`, `add`, `replace`, `update`, `remove`, `answer`,
  `spot` and `startOver` answer names and facts only, and the `vault` event says only that something changed.
  `runtime.ts` `shapeOf` asks `varsFor` what a session may have and hands it over as `OpenOptions.secrets`, apart from `env`; a print
  of it is in the session's kit, so a change opens the session again (resuming) for its next turn. By tool:

  | Tool | How a command gets it | Allowed mid-turn |
  |---|---|---|
  | Claude Code | its process's environment | at once (`applyFlagSettings` `env`, over stdin) |
  | Codex (its shell snapshot off) | its app server's environment (one per session) | from a turn Liner Code begins next |
  | OpenCode | the session's own environment on the shared server | at once (the same PUT) |
  | OpenCode over ACP, Hermes | its process's environment; Hermes keeps some names for itself | from the next turn |
  | Cursor, Grok, Antigravity, added agents | not given | |

  An agent asks with `secret_ask` (`liner-tools.ts`), which waits on an approval item with `secret` set; `vault.answer` is the only yes.
  Hiding sits in the store (`Store.hider`: putItem, appendText, titles, notifications, what goes to disk), in the agent tools' calls and
  answers, in RPC errors, exports and `quiet()`, and in the engine's log (`guardLog`). A driver that cuts an output short asks `OpenOptions.hide` first.
  It finds each form by a rolling hash of its first six letters (`vault-hide.ts` `Index`), never by a pattern made of the values:
  10 MB of text takes about 0.1 s against 100 keys and 0.2 s against 50 values of 8 KB (14 MB of memory), a streamed piece under a microsecond.
  In the app, `key-gate.ts` stands in `rpc` in front of every call in its `WAYS`: a new call that carries a person's words goes in that list.
- **Approvals** come from the agent's own permission system (Claude Code's `canUseTool`, ACP's
  `session/request_permission`). In Full access the **guard** still asks before force pushes,
  `rm -rf`, `sudo`, publishing, `curl | sh` and similar. Codex is put on its `untrusted` policy for it, and what it asks that can
  be undone is answered with no card (`codex-server.ts` `freeAtFull`).
- **Liner MCP's listener** is a second door on 127.0.0.1, open only while apps are let in. It serves `/mcp` and OAuth and
  nothing of the app (`/rpc`, `/events`, `/surface`, `/outside` and the UI are 404 there), answers only its own address or
  the tunnel's public host, and lets a call in only with an app's key or a sign-in you allowed, at that app's level.
- **The phone's door** is on a server alone (The person's phone, above), and may stand open to the internet: only its own few paths, only for a cookie
  that a code from the Mac was changed for. What holds it is in `SECURITY_MODEL.md`.
- ACP agents read and write files **inside the project**, and read what they were handed (attachments, a long output
  saved for them), links followed; other paths are refused. At Auto they may also read a temporary folder or a place
  outside that holds no key (one file anywhere, a folder outside home) and write in a temporary folder (`acp.ts`
  `tempPlace`, `readableOutside`). Keys and git's own folder are never among those, and an ask to reach them, or to
  write elsewhere outside, still comes to you, as `SECURITY_MODEL.md` says. Liner's own key places count among them: a
  headless home whole, the desktop's key files in `~/.liner-code`, and `/proc/<pid>/{environ,cmdline,mem,maps}`.
- Codex runs a command it judges read-only inside its own sandbox without asking. On a Mac, below Full access, the engine
  hands each Codex thread two permission profiles (`codex-keys.ts`, in thread/start's `config`, with `default_permissions`
  naming the one it opens under, which Codex needs to run a turn) and picks one on every turn
  (`permissions`): at Auto one that writes as Codex's workspace-write sandbox did, at the other levels one that only reads, where a
  command asks for what it does beyond that. Both close the places that hold keys and sign-ins to reading, so such a read fails in
  Codex's sandbox, or comes to you when Codex asks to step out of it. Codex on Windows or Linux, or one that doesn't take profiles,
  keeps the old sandbox, and at Edits and Reviewer decides asks about every command: there `runtime.ts` answers for one that only
  reads, by the rule Auto reads by.
- Snapshots go through a **throwaway git index**: your staging area is never touched, and undo
  writes files back without changing what's staged.

## When a cloud backend is needed

| Feature (board) | What it needs | A fit with your other projects |
| --- | --- | --- |
| Phone app, remote control (Phone) | a relay that pairs a phone with this Mac's engine, end-to-end encrypted; push notifications | a small WebSocket relay on Railway or Fly.io; APNs; or Tailscale for a self-hosted path |
| Routines on webhooks (Routines, RoutineTrigger) | a public URL that forwards signed webhooks to the Mac, and a queue for when it's asleep | Vercel Functions + Upstash Redis (queue) + the relay |
| Team sharing (Share access, workspaces) | accounts, auth, shared agent definitions; transcripts only if encrypted | Vercel + Upstash + Resend sign-in links (as on the Liner UI site) |
| Licences | licence check, notarized downloads (updates come from GitHub's releases already, `updates.ts`) | Ko-fi webhook → Upstash (as Liner UI Pro) |
| API-key models without a CLI | nothing server-side: the engine calls the provider directly, or via OpenCode | – |
| Crash reports | opt-in only | Sentry, or nothing |

None of these should ever proxy model traffic: calls go from the Mac to the provider, on your account.

Bots that live on a computer of yours need none of it for the phone: that computer answers the phone's browser itself (The person's phone, above).
What the first row is for is an app on the phone, notifications there, and the sessions and bots on the Mac.
