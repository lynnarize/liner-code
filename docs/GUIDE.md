# Guide

How Liner Code works, in full. The short version is the [README](../README.md); what the app sends out and keeps is in
[PRIVACY.md](PRIVACY.md).

[Install](#install-the-beta) · [How agents share the work](#how-agents-share-the-work) · [Designs](#designs) · [Updates](#updates) · [Agents and models](#agents-and-models) · [API endpoints](#api-endpoints)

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
To change the code, start at [CONTRIBUTING.md](../CONTRIBUTING.md).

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

**Plan first.** On New session, **Plan** beside the + asks the agent to find out what it needs and write a plan before it changes
anything. The chat shows your words alone, with the rest under "What the agent was told". Claude Code on Auto runs in its own plan mode then:
it can change nothing until you approve the plan, and goes on at Auto once you do. What a session may do is under + › **Permissions**.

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
  next message is the go-ahead for another cap's worth. A sidekick's use counts toward it. It
  holds where the tool reports what it costs: Claude Code, and OpenCode and Liner Code Cli (from
  0.9.0) for a model whose price they know. Other sessions show $0 and aren't stopped.
- **You can see it all.** Every turn's tokens, cache reads and cost, by agent and model, go to
  `~/.liner-code/usage.jsonl`, and the Usage page adds them up.

## Talk instead of typing

Press the mic beside Send in any message box. The first time, pick the language you speak: it is downloaded once (about 35 MB), macOS
asks for the microphone, and you can say something to see how well it hears you. From then on the mic listens straight away.

Your words appear where the caret was, the newest in grey until they settle. ✓ or Enter keeps them for you to read and change, ✕ or
Esc puts the draft back as it was, and nothing is sent until you press Send. The language's name in that row switches it while you speak. One
language is heard at a time, so a few English terms in an Indonesian sentence can come out misspelled.

Settings › General › Voice hides the button, picks the language and the microphone, and removes what was downloaded.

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
- **Liner Code Cli**, where Liner Code installed it, is a part of Liner Code and goes by its setting, so it updates by itself
  unless you chose otherwise. Its releases on GitHub are looked at with Liner Code's own. A newer one is downloaded, checked against
  the release's SHA-256, started once to see that it runs and that this Liner Code can drive it, and used once no session works on
  the older, which stays if any of that fails. A release that needs a newer Liner Code waits for it, and a new feature of Liner Code
  Cli that this Liner Code doesn't know stays off in the app. A server or another computer of yours keeps the version its Liner Code came with.

## Agents and models

| Provider | How | Approvals | Resume | Notes |
| --- | --- | --- | --- | --- |
| Claude Code | Claude Agent SDK, your installed `claude` | yes, every access level | yes, and real forks | plans with ExitPlanMode, asks with AskUserQuestion |
| Codex CLI | `codex app-server` | yes: commands, edits and MCP tools (an older Codex's `exec` maps access to its sandbox); on a Mac, below Full access, its sandbox can't read your keys and sign-ins (see `SECURITY_MODEL.md`) | yes | models come from `codex debug models` |
| OpenCode | `opencode serve` on 127.0.0.1 (HTTP + SSE), one process shared; ACP for an OpenCode before 2 or with `LINER_OPENCODE_ACP=1` | yes | when the agent can | any model OpenCode is set up with; each model's effort levels and price from its own list (its local server's `GET /api/model`, read once the models are loaded and again when OpenCode says they changed; asked only of OpenCode 2 or later, which has it), else its ACP session's |
| Hermes | ACP over stdio | yes | yes | depends on Hermes's own provider being up |
| Cursor, Grok Build | ACP (`cursor-agent acp`, `grok agent stdio`) | yes | when the agent can | Beta: the drivers haven't been run against the real tools yet |
| Antigravity | ACP (`agy acp`) | yes | when the agent can | Beta; models from `agy models` |
| Liner Code Cli | ACP (`liner-code acp`), installed with a press in Settings › Agent tools, or added there as an agent of yours | yes | yes | each of its subagents is a row with its steps and a Stop of its own, and opens to its whole chat, and a message can steer the turn under way, from the versions that say so (`engine/src/providers/liner-cli.ts`) |
| Demo | scripted | yes | – | edits only its sample project |
| API endpoints | on Liner Code Cli where it is installed, else through OpenCode, whatever their protocol | as the tool that runs them | as the tool that runs them | Settings › Agent tools › Add more › A model from an API key |

### Liner Code Cli

Press Install beside Liner Code Cli in Settings › Agent tools. It is about 4 MB and needs no terminal. It runs the models of your API endpoints
(next section), which stay in the model picker under their own names. It [updates by itself](#updates).

On a server or another computer, open its page in Settings › Computers and devices and press Install under Tools on it. That computer fetches it
itself and runs it on the endpoints you let it use. Sessions there can use it, and so can the bots that live there.

It splits a large job among agents of its own by itself. A Teamwork or Swarm session has Liner Code's team for that, so there it splits nothing
again. If it ends in the middle of a job, your next message goes on with that job and its agents.

On DeepSeek's fast models it takes a second look: it goes over what it changed and tries it before it ends, which takes about twice as long and
twice the requests. Turn off Second look on its page in Settings › Agent tools to have it end at its first answer. The switch is for sessions on
this Mac.

It runs on a Mac with Apple Silicon and macOS 15 or later, and on Linux with an Intel or AMD processor (Ubuntu 22.04, Debian 12 or later). It isn't
there for Intel Macs, Windows or ARM servers yet. The one you use in your own terminal is separate: it keeps its own settings and keys.

### API endpoints

Models from an API (DeepSeek, Kimi, GLM, OpenRouter, a model in LM Studio or Ollama) run on Liner Code Cli
once you installed it, and through OpenCode otherwise, pointed at the endpoint, so they get everything that tool does (files,
commands, approvals, resume) and Liner Code's own tools (the Browser, designs), with no agent loop of Liner Code's own
(`engine/src/providers/endpoint.ts`). So an API model needs one of the two installed, and never touches
your Claude Code or Codex sign-in. On a server or another computer they run through OpenCode, and on Liner Code Cli when you pick
its models there.

With both on this Mac, OpenCode still runs a few sessions: one it began, a Liner Security scan (it alone keeps a scan off the web and
from sending agents), one with a connection at a web address (Liner Code Cli takes only those that run as a command), an endpoint at a
plain `http` address on another machine, and the promo's model. Without OpenCode, the first three run on Liner Code Cli: a
session OpenCode began starts anew there with the conversation so far, and what is left out is said in the session. Liner Code Cli's own
web search is off, as it sends your words to a search service you didn't pick. Remove Liner Code Cli and they go on through OpenCode.

What follows is how OpenCode is set up. A session there on an endpoint stays on it: other providers you set up in OpenCode, and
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
OpenCode Go, OpenRouter, Gemini, Qwen, Groq, Mistral, Together, SiliconFlow, NVIDIA NIM and Ollama
Cloud; LM Studio, Ollama, LiteLLM or vLLM on this Mac. Or give any other
service's address and protocol. Then its key and its models (**Scan** asks its
`/models`, and leaves out what the service says can't chat). It shows in the model picker as a tool
of its own. Fireworks' long ids read as the models people know ("accounts/fireworks/models/glm-5p3" is GLM 5.3). A PDF isn't sent to an endpoint's model: OpenCode tells it that it can't read one. An endpoint's key is sealed in the keychain with the others and goes to OpenCode's process,
under a variable of its own that the commands an agent runs don't get (local MCP servers in your own OpenCode settings do); Liner Code Cli is given a token in its place that works only on this Mac while Liner Code runs (behind a proxy set by `HTTPS_PROXY` or `ALL_PROXY` it gets the key itself); and it goes from the engine to the endpoint itself (never on a redirect) for
a scan, a tool's checks (Is it working?) and an add-on app's asks of its model, and nowhere else; your own Anthropic and OpenAI keys never go to another maker's endpoint,
and neither does Claude Code's or Codex's sign-in. A key a service refuses is said as that service's, with the way to its page in Settings. One on this Mac needs no key.
OpenCode sends the service an id it made for each chat (`x-opencode-session`), which OpenCode Go asks for and which says nothing of you. For a
chat on Liner Code Cli Liner Code adds one to what goes to OpenCode Go, with its own name and version, which Go asks of every program.
