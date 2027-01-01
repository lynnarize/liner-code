# Liner headless

Liner Code without a screen, on another computer: a bot's own computer, a spare Linux box. Its agents work there and the
work shows up in Liner Code on your Mac, as a project named after that computer. That computer calls your Mac; your Mac
never calls it, so it needs no open port.

It needs Node 24 or later, git and npm. No agent tool has to be installed first: when you let it use an endpoint, it fetches
OpenCode, which runs them all, into its own folder. Claude Code and Codex can run sessions too, each on its own sign-in on that
computer: once one is installed there and you signed in to it (`claude auth login`, `codex login --device-auth`), it is offered
within seconds, by its sign-in file being there, which is never read. A session runs on them only when you pick them, or with
`liner run --provider claude` or `codex`; when nothing is picked they run only where nothing on a key works or is on its way. No other agent tool
installed there is looked at or started.

OpenCode is OpenCode 2 only. One already there (`LINER_BIN_OPENCODE`, or on PATH) is used when it is 2 or later; one
below 2 is refused (set by hand) or passed over (on PATH). Otherwise OpenCode 2.4.3 is fetched from OpenCode's own GitHub
releases, the archive for that computer's system, checked against the SHA-256 Liner has pinned for it (from the release's
SHA256SUMS), and unpacked into `runners/opencode-2.4.3/`: no install script runs. OpenCode keeps its database, sign-ins
and caches under `runners/opencode-home` (the daemon sets XDG_DATA_HOME, XDG_STATE_HOME and XDG_CACHE_HOME there for
everything it starts but Claude Code and Codex; XDG_CONFIG_HOME stays the computer's own, since git and gh keep their settings there).

Liner Code Cli is fetched only once it is switched on for that computer (Install, under Tools on it), from its own GitHub releases, checked
the same way and unpacked into `runners/liner-cli-<version>/`. It runs the endpoints that computer may use, through the same relay, and keeps its
conversations under the daemon's own folder. It has a build for x86-64 Linux with glibc 2.34 or later; on another system the page says that it can't run there.

OpenCode Go works too, through OpenCode's own sign-in rather than as an endpoint: once you turn it on for that computer,
its key is written as OpenCode's sign-in (`runners/opencode-home/data/opencode/auth.json`, 0600), deleted again when you
turn Go off or Forget the computer, and kept in `keys.json` like the endpoints' keys. The bot runs
`liner run --provider opencode-go --model <id> "…"`. If the OpenCode in use lists none of Go's models, `liner status` says so.

A key its service turns away (an expired one, say) is noticed from the answers to the agents' own calls: `liner status` and your Mac
say so, and sessions that name no model start on something else that works, until a new key comes or the service takes it again. Which
keys were turned away is kept in `refused.json`, as hashes.

`liner run` refuses a model the tool doesn't list (exit 3, naming the nearest ones it does), rather than let OpenCode run
on its own default; a turn OpenCode starts on another model anyway is stopped at once. A turn that shows nothing for ten
minutes is stopped too (`liner start --stall-minutes N`, 0 for never), and `liner follow` exits 1. Time the computer spent
paused doesn't count as silence: a bot's computer is paused whole while its bot is idle, and the clock jumps on waking.

## Install

Anyone's own Liner Code (Mac or Windows) hands out the headless package it carries, the very version it runs, from its own
door: nobody needs a file from anyone, and nothing is published. The pairing message from Settings › Computers and devices ›
Add a computer › With a code is one line for the bot:

    npm install -g --omit=optional "<address>/computers/v1/package/<CODE>/liner-code-headless.tgz" && liner start --pair <CODE> --to <address>/computers/v1

The download works with a live pairing code (it doesn't use the code up), and later with the paired computer's own key, for
`liner update`. The answer carries the file's SHA-256 (`x-liner-sha256`), and each config the computer fetches says the
version and SHA-256 of the package that Liner Code hands out. A Liner Code built from source without `npm run headless:pack`
has none to hand out: its pairing message then asks you to send the file yourself.

## For the person

1. In Liner Code on your Mac, turn on Settings › MCP and add-ons › Let other apps in, with a public address (Tailscale Funnel, Cloudflare or
   your own). The other computer reaches your Mac through it. Pair with an address that stays the same: Tailscale Funnel or
   your own. A Cloudflare quick tunnel's address is new each time Liner Code starts it, and the Mac's local address
   (`http://127.0.0.1:<port>`) only works for a computer on the Mac itself; if port 7318 is taken, Liner Code keeps to the
   port it fell back to last time, but pair again after the address changes.
2. Settings › Computers and devices › Add a computer › With a code. Send the message it shows to the bot. It installs the package your Liner Code
   carries, straight from your Mac's address with the pairing code (nothing is published anywhere), then pairs.
3. Once it pairs, pick which of your endpoints it may use, the access its sessions start at, whether the bot may answer its
   agents' asks, and whether it keeps the keys on its disk (on by default, so it works while your Mac is off).

Forget, on that page, revokes its key at once and tells it to delete its pairing and keys.

### Your own server, over SSH

For a server you can already reach with `ssh` from your Mac, there is a shorter way with no code to type, no port opened on
the server and no public address on your Mac: Add an environment › Over SSH, and pick the server from the hosts your
`~/.ssh/config` names. Liner Code does the rest with your own `ssh`, signing in as it already does (it never asks for a
password and never accepts a host key for you: a server your Mac hasn't connected to yet stops with the `ssh` line to run
once yourself, and one that refuses your keys with the `ssh-copy-id` line):

1. It reads what the server is (Linux or macOS, on x64 or arm64), its cores and free memory.
2. It looks for Node 24 or newer, in `~/.liner-headless/node` first, then on the PATH. With none, it stops and offers to
   fetch one: only then does the server download the official Node 24 build from nodejs.org into `~/.liner-headless/node`
   (with curl or wget, no sudo), checked against a SHA-256 Liner Code pins before it is unpacked.
3. It copies the headless package your Liner Code carries over SSH, checks its SHA-256 there, and installs it with
   `npm install --prefix ~/.liner-headless/app` (not globally, no sudo). `liner` is then
   `~/.liner-headless/app/node_modules/.bin/liner`, and `liner update` updates it there.
4. It makes `~/.liner-headless` yours alone (0700; it stops if that folder is another account's, or if your home there can
   be written by other accounts), opens a tunnel from your Mac to a Unix socket in it (`ssh -R
   ~/.liner-headless/mac.sock:127.0.0.1:<port>`, never a TCP port on the server), and starts Liner there through it,
   paired with a one-time code: `liner start --to unix:$HOME/.liner-headless/mac.sock`, the code in `LINER_PAIR_CODE`
   (not on the command line, which other accounts can read). Only once that worked does it run `liner service install`,
   so Liner comes back after the server restarts (below).
5. It waits until the server has called your Mac through the tunnel: that, not ssh being up, is what says it works.
6. It lets it use every API endpoint you have (it is your own server, added by hand), with OpenCode Go off and sessions
   starting at Ask first; change any of it on its page.

Another account on a shared server can't pose as your Mac: the tunnel's end is a socket in a folder only your account can
enter (sshd makes it 0600 too), so it can't connect to it, and it can't take its place while the tunnel is down, as it
could a free port on 127.0.0.1. What it can still see is what any account sees: that your processes run (not the pairing
code, which goes in the environment) and how much the tunnel carries. root on that server can do anything your account
can, there as anywhere.

`--to unix:<path>` is taken only for a socket inside Liner's own folder (`LINER_HOME`); a bot's computer pairs with an
https address as before, and `--pair CODE` works as it did.

A session there shows on your Mac much as one of its own: its changes, commit, push and pull request, its files, commands and skills, its title and
access, all answered by the server. Pull requests need `gh` installed and signed in there. Its Terminal and the sites it serves
open over the same `ssh`, so a computer paired with a code has neither.

From then on your Mac keeps that tunnel open while Liner Code runs, and opens it again when it drops (checking the folder
and removing the socket the last tunnel left each time, as sshd doesn't replace one by default). It reads Connected only
once the server has called in since that tunnel opened. While your Mac is off or asleep the server works on, from the keys
it keeps, and catches your Mac up once the tunnel is back. Adding a server that is already paired this way doesn't pair it
twice.

Forgetting it on your Mac, or stopping a run (or one failing) after it paired there, removes the service there, its
pairing and keys, and stops the daemon, over the same `ssh`, best effort: a server that doesn't answer then keeps them, and
`liner service remove` and `liner quit` there do the same by hand.

### Coming back after a restart

`liner service install` makes Liner headless start again after the computer restarts, without sudo and without root:

- On Linux with systemd, a user service, `~/.config/systemd/user/liner-headless.service`, enabled (it runs `liner __daemon`
  with this Node and `LINER_HOME`, its output appended to `daemon.log`; it is started again after a crash, but not after it
  exits because it isn't paired, exit 3). A user service starts at boot only with lingering on
  for your user; `liner service install` tries `loginctl enable-linger`, which many systems allow without sudo. Where it
  isn't allowed, Liner starts when you sign in there, and says so.
- On macOS, a LaunchAgent, `~/Library/LaunchAgents/dev.linercode.headless.plist`, run when you sign in (and not started
  again when it exits).
- Anywhere else, nothing: run `liner start` after a restart.

It doesn't start a second daemon now: the one `liner start` started keeps running. `liner service remove` takes away only
what `liner service install` wrote.

## For the bot

Run the one line the person's Settings › Computers and devices gave: it fetches the package from their Mac with the pairing code,
installs it with `npm install -g --omit=optional`, and pairs. By hand, with the package in a file, that is:

```sh
npm install -g --omit=optional ./liner-code-headless-<version>.tgz
liner start --pair ABCD-EFGH --to https://<your Mac's address>/computers/v1
liner help --bot
```

When the person's Liner Code moves to another version, `liner status` says so: run `liner update`. It fetches the package
their Mac carries with this computer's key, checks its SHA-256 against what the Mac names, installs it over this one with
npm, and starts Liner again, keeping the pairing. A package that doesn't match is refused (exit 3). The same version packed
differently is noticed only once `liner update` has installed one here (it keeps that package's SHA-256).

`liner help --bot` teaches every command and its exit codes: 0 done, 2 waiting for an answer, 3 refused, 4 still running
(`liner job wait --for`), 5 the turn came back empty, 1 failed. Every command takes `--json`: one JSON object per line on
stdout, nothing else. `liner help run` has the details of a long run, and `liner job help` those of jobs.

### What a session is doing, and why it stopped

`liner sessions` lists each session with one word for its state and, beside it, why:

- `running`, or `quiet 6m` when nothing has come from it for five minutes, with the step at work (`at Run npm test`). It is
  a flag only: the stall guard (`--stall-minutes`, ten by default) is what stops a turn.
- `waiting`, with what it asks: a step to allow, a plan to approve, or a question (OpenCode's "Allow OpenCode to search the
  web?" is one, and so is a choice an MCP server asks for through elicitation). `liner answer ID allow|deny` answers any of them when the Mac lets the bot: for a question, allow takes
  the option that allows (one that begins Allow, Yes, Approve, Continue, OK or Accept, else the first), `--text "…"` gives
  words of its own, and deny declines it.
- `done`, `stopped`, or `empty`: the turn ended well with 0 tokens written and nothing said or done, as a throttled free
  model's turns do. The timeline says "The last turn came back empty: 0 tokens. The model may be throttled.", and the
  session keeps a count of them in a row (`emptyTurns`) until a turn with something in it. `liner run --wait` and
  `liner follow` exit 5 on one.
- `error`, with its kind and the tool's own words: `auth` (a key refused), `rate-limit`, `network` (a closed socket, a
  refused connection), `timeout` (the stall guard, `--stop-after`), `model` (a model not there), `runner` (the agent tool
  died, with its exit code and the end of its stderr) or `unknown`. It is kept on the session as `problem`, so the
  handback file and the Mac have it too, through the same redaction as everything else.
- `limited`, with when it tries again: "rate-limited, retries at 14:05 (try 2 of 6)". A rate-limited session on this
  computer tries again by itself: at the limit's reset when the tool said one, else after 2, 4, 8, 16, 30 and 30 minutes.
  After the sixth it stops trying and says so. A computer that wakes long after tries were due spends one, not all it
  slept through. `liner stop ID` stops the retries. (On the Mac nothing changes.)

`liner status ID` shows one session: its state, turns, tokens in and out (in all and in the last turn), how full its
context is when the tool says, its model and runner, its last activity ("2m ago", and the time in ISO in `--json` as
`lastActivity`), what it waits on, its last problem, its limit and retry, and whether it is quiet (`quietSince`). It takes
`--json` and `--watch`. `liner status` with no id is the computer's, as before.

### A long run that lands

A turn that has worked three hours is told to wrap up: "Time to wrap up: stop exploring and write the deliverable you were
asked for now, then end your turn." With a tool that takes a message mid-turn it goes into the turn; with one that can't,
Liner ends the turn and sends it as the next. `liner run --wrap-after 90m` sets that time (`0` for never),
`--stop-after 4h` stops it for good after that long (never, unless given), and `liner wrap ID` sends the wrap-up
now. `--stop-after` counts the turn the wrap-up starts in place of the one it ended as the same run, so
`--wrap-after 3h --stop-after 4h` stops at four hours whichever kind of tool it is. A message that starts a turn counts
against the agents this computer allows at once, the wrap-up's and a retry's too: a retry with no room waits for room and
isn't spent. Durations read `90s`, `45m`, `3h` or `1h30m`; a bare number is minutes. Time the computer spent paused, or a session
spent waiting on an answer, doesn't count.

Exit codes of `liner run --wait` and `liner follow`: 0 the turn ended (or `liner stop` stopped it), 2 an ask waits, 5 it
came back empty, 1 it failed (the stall guard and `--stop-after` count as failing) or was rate-limited. The `end` line
says why.

After the first time, `liner start` starts it again with the same pairing. It works while the Mac is off or unreachable,
from the last config it kept, and catches the Mac up when it's back: events wait on disk (up to 200 MB, then the oldest go).

### liner: command not found

npm's global folder isn't always on the PATH a desktop's terminal starts with. `liner start` and `liner status` say where
`liner` is; when the shell can't reach it they print the line that fixes it, for example:

```sh
export PATH="$(npm prefix -g)/bin:$PATH"
```

Add that line to `~/.bashrc` to keep it for every new terminal.

### Watching it, and a launcher

`liner status --watch` redraws every two seconds: whether Liner runs (green) or not (red; press s to start it), the Mac,
the agents at work and for how long, the last push and the tools. q leaves the view (Liner keeps running), f follows the
newest session. Without a terminal it prints once.

`liner desktop` puts a Liner launcher in the applications menu (`~/.local/share/applications/liner.desktop`, with the
Liner mark beside it) that opens that view in a terminal, and a copy on `~/Desktop` when there is one (marked trusted
with `gio` where it's there). It doesn't pin anything to a panel: drag Liner from the menu to your panel.
`liner desktop --remove` takes away only what it wrote.

## Improve a repo

```sh
liner run --repo https://github.com/someone/app.git --branch liner/fix-login --wait "Fix the login redirect and add a test"
```

The repository is cloned into `~/.liner-headless/work/<name>` the first time and fetched after. git uses that computer's own
credentials (a credential helper, a token, an SSH key): Liner never asks for them or keeps them. Only https, ssh, git and
file addresses are used (no other git transport). When the work is done the
bot pushes the branch itself (`git push origin liner/fix-login`), and you review it as a pull request from your Mac. Give
that computer a fine-grained token for that one repository, allowed to push branches, not your own.

## Bug hunting

For CVE reproductions and attack simulators that should never run on your Mac: let the computer use an endpoint, set the
access to what the work needs, and run `liner run --folder <lab> "<task>"`. Use a computer that holds nothing else of yours.

## Long scripts: jobs

A bot's computer is paused while its bot is idle, and may be stopped: a script started in the background with `&` freezes
then, or dies. `liner job` runs a script step by step and writes down each step's end, so the job carries on from where it
was: by itself when the computer wakes from a pause, and from the step that was cut off once `liner start` runs after the
computer was stopped. That step runs again from its start, so make each step safe to run twice (write results to a file,
skip what is already there).

```sh
liner job start steps.sh --name "lab setup"                     # each line of steps.sh is one step
liner job start --each targets.txt --keep-going -- ./scan.sh {}  # one step for each line of targets.txt
liner job wait ID --for 5                                         # 0 done, 1 failed, 4 still running after 5 minutes
liner job status ID   ·   liner job log ID 3   ·   liner job stop ID   ·   liner job resume ID   ·   liner job remove ID
```

Steps run one at a time, in the job's folder (`--folder`, else the one `liner job start` ran in), with that shell's
environment, kept for the job's life so a step run again later sees the same. Each step also gets `LINER_JOB`,
`LINER_STEP` and, with `--each`, `LINER_ITEM`: the line it runs for. `{}` stands for that line wherever it is in the
command (bare, in double or single quotes), always as one word: a line from the list is never read as shell. A failed step
stops the job unless `--keep-going`; `--retries N` runs it again up to N times first; `liner job resume` runs the failed
steps again and goes on. Each step's output is in `jobs/<id>/<n>.log`, its first 5 MB.

The computer stays awake only while the bot works, so a bot keeps it awake for a job by waiting on it: `liner job wait ID
--for MIN`, with MIN under its command time limit, again and again until it exits 0 or 1. `liner job help` teaches the bot
all of it. Jobs are that computer's own:
they don't show on your Mac, and they use no endpoint or key.

## Keys and the agents

The agents never hold a real key. Each endpoint, and OpenCode Go, goes through a relay in the daemon on 127.0.0.1: the
agents' tools are given a token made for this run of the daemon (in their environment), which works only on that computer
and only while Liner runs. Go's token is the one exception to "this run": OpenCode 2 copies `auth.json` into its own
database (`opencode.db` beside it) the first time it runs and never reads the file again, so the daemon keeps the token
OpenCode already holds from one start to the next, and also puts it in OpenCode's settings for the run (`options.apiKey`
in OPENCODE_CONFIG_CONTENT) for an OpenCode whose database came before Go was turned on. It is still not the key, and still
answers only at the relay while Liner runs. The relay sends each call on with the real key, over
https only, and follows no redirect. A key an agent prints anyway is replaced with `[key]` before it reaches the session's
timeline, the outbox, your Mac, a handback (written 0600) or `daemon.log`.

What that doesn't stop: anything running as the same user can use the relay while it runs, and read `keys.json` when keys
are kept there. Running the agents as a separate user, or in a sandbox, is the stronger step; Liner doesn't do that yet.

Pair over Tailscale Funnel or your own https address. A Cloudflare quick tunnel sees what goes through it, `/config` with
the keys included, in plain text.

## What that computer holds, and who can read it

Everything is in `~/.liner-headless` (`LINER_HOME` moves it). The folder is 0700, so nothing in it can be read by other
users of that computer; the files that hold a key or a token are also written 0600 themselves: `pairing.json` (your Mac's
address and this computer's key), `config.json`, `keys.json` (the endpoints' keys, plain, not encrypted) and
`headless.json` (the daemon's local port and token), as are `outbox.jsonl`, `reporter.json` and `daemon.log`. The folders
Liner makes there (`runners/`, `runners/opencode-home/`, `work/`, `jobs/<id>/`) are 0700, and a job's `env.json` and step
logs are 0600. The sessions (`state.json`, `threads/`) and
the copies in `work/` keep the usual modes, inside the 0700 folder: the daemon doesn't change the umask, so the files
your agents make in a project are made as on any checkout.

The agents there run as the same user as the daemon, and at a high access level they run code you didn't write: anything
run on that computer can read those files. So:

- Give it capped keys, made for it, with a spending limit, never your main ones.
- If you think a key was read, revoke it at its provider and Forget the computer on your Mac (its key stops working at once).
- "Let the bot answer asks" is a convenience, not a security boundary: the bot owns that computer and could answer anyway.
  With it on, the agent tool's own web search or web fetch (Claude Code's WebSearch and WebFetch, OpenCode's websearch and
  webfetch) goes ahead without stopping, and the timeline says so ("Allowed a web search: the bot may answer asks here."):
  what the agent looks up, and the addresses it fetches, leave that computer without anyone answering first. In a Read
  only session they still wait. A tool from
  an MCP server is never one of them, whatever it is called. Every other ask still waits for the bot's `liner answer` or
  for you, and `liner answer` reaches questions too, an MCP server's elicitation choices included.
  With it off, an ask waits for you on your Mac (and `liner follow` exits 2 saying so).
- The daemon's local server, on 127.0.0.1 with the token in `headless.json`, answers only what the `liner` commands use;
  the checks (the Mac's access level, no Teamwork or Swarm, the agent limit) are made there. That keeps an agent with the
  token from starting a session above your level through it, but not from more: anything running as that user can edit
  the daemon's files, the sessions and the work folder, or run the tools itself with the keys it can read.

Teamwork, Swarm and sidekicks are off on headless, and so are Liner Design, Liner Security and add-ons. How many agents
work at once is set from free memory when it starts (a GiB kept back, a GiB each, one to three).
