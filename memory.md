# Liner Code: project memory

Written 2026-12-29 from the saved memories of earlier sessions, with the points marked "checked" compared against the code
or GitHub that day. `CLAUDE.md` holds the commands, the repository's rules and the map of the code; this file holds what it
doesn't: where things stand, what was decided and why, and what was learned the hard way.

The repository is public, so security weaknesses still open, private services and names of products studied for ideas are
left out of this file on purpose. They stay in the saved memories.

## Where things stand (checked 2026-12-29)

- **0.4.0 (beta) is the latest release**, out on 2026-12-29 (PR 43). It brought bots, the Library, Inbox, Indonesian,
  always-on bots, the phone page, Liner's own icons and the one Update button.
- **Local `main` is 18 commits behind GitHub's.** PRs 44 to 49 and 51 were merged after the release. Pull before starting work.
- **Merged since 0.4.0, not released:** a session can follow its own pull request; a shorter bot panel; bots keep their usual
  face and wear no blue dot (a bold name says one wrote); the Library shows pages as still pictures; Mac releases with a
  Developer ID are notarized.
- **PR 50 is open** (a panel from the menu bar icon with what needs you) and conflicts with `main`.
- **Leftovers to look at before deleting:** the worktree `.claude/worktrees/ci-fix`, the folder
  `.claude/worktrees/dial-titles-bar` (no longer a registered worktree), and local branches whose pull requests are merged.
- **Before pushing every branch at once,** ask about `claude/amazing-volhard-df925f`. It was kept local on purpose.
- **Keep** the Nightly app in `/Applications` and its worktree. That experiment gave no real gain and is not to be shipped.

## Switched off on purpose (checked)

All in `contracts/src/index.ts`; nothing was deleted.

| Switch | What | Why |
| --- | --- | --- |
| `ROUTINES_ON` | The old Routines | Too buggy; to be rethought. Bots' routines are separate and live |
| `GROUPS_ON` | Group chats of bots | Replaced by direct messages and a plan in the lead's own chat |
| `TRIPS_ON` | Sessions that move to a server and back | Findings still open, some of which can lose work; needs those fixed, another attack by a reviewer and a real server |

## How to work here

- **Mockup first.** For a big redesign, a new panel state or a new motion, show an artifact to judge and wait for a clear
  "build it". Small corrections the owner dictates are built directly.
- **A mockup is a reference only for the parts asked about.** Never move the sidebar, Inbox, usage or top row because of it.
  Use the app's real tokens, its real icons, makers' marks from `ui/src/app/brands.ts`, and a realistic, heavy amount of data.
- **Big builds are orchestrated.** The latest Opus model builds from a shared spec and one brief per builder, each with its
  own files; the main session reviews. End with a fresh reviewer on the whole diff.
- **Every brief repeats:** no formatter, no commits, no real accounts, never name a product an idea came from, run single test
  files only, edit by hand and never with a script that rewrites whole files.
- **Look at open-source peers first** for hard engine faults and new agent tools. Copy code only from permissive licences,
  checked at the newest commit, with the notice in `THIRD_PARTY_NOTICES.md`. That file is the only place a source is named.
- **Ideas from other products** count only if they work through the agent tools and API endpoints Liner drives.
- **Commit, push and open pull requests only when asked.** `main` is protected: a pull request, a passing `check`, a review.
- **Only the app and its website live in this repository.** Ads and old studies go in `../Liner Code Extras`.

## Design rules the owner set

**Clean and quiet**
- One purpose gets one control. Before adding a button, look for one that already does it. Defaults stay out of sight.
- Anything whose count depends on what is installed is a list, never a row of buttons.
- No dot devices: no dither, halftone, dot tallies or dotted leaders. Kept by request: the 3x3 state mark (its working
  motion is "Twinkles"), a dot at each effort level, the small grey dot before a session's row, page dots on bot question cards.
- No corner glow or lit rim on the sheet. It is flat paper with its hairline edge.
- Text contrast stays soft in both looks; the open row is a flat tint, with no ring and no lift.
- Red is for the main button and a switch that is on. The accent stays the current blue; the brand's azure is for the mark and icons.

**Shapes and lists**
- Every pop-up shares one shape and size. The model card is the one with its own width, and its size never changes with its state.
- Panel tabs keep their names; the row scrolls. A close button never takes the place of what you press to open.
- The same folder is one row, however many tools worked in it.
- A design change to a part of Code goes to the same part of Liner Design and Liner Security in the same build.
- App, tool and model logos show in their makers' own colours.

**Bots**
- Bots are a choice, never a must. Never put offers of bots in the normal code path; code sessions keep their own page.
- No amber "needs you" border on anything a bot shows.
- Asked for a bot, a bot asks only which model, then makes it at once with a written About.
- No "Ask a bot to review" at the foot of Changes.
- A bot's settings fill the sheet beside the list, not the whole window.

**Words and motion**
- Settings: a name, one short grey line (about eight words) and one control per row. Less explanation, to the point.
- The mode is "Workshop", never "Creator mode"; lead and sidekick together are "Fusion".
- Indonesian uses "kamu", never "Anda". Bots' prompts and ready-made skills stay in English.
- The brand mark never bounces. New entry motion must be skippable at Motion Quick, which is the default (checked).
- On the website, pictures of the app blend into the page: no tiny crops, no white boxes.

## Decisions about the engine

- **One writer per session.** The lead writes; a sidekick is optional; the Reviewer stays visible and is never one of the
  writers. Models are picked bare; a named agent exists only to carry instructions.
- **Every API endpoint runs through OpenCode** (checked), never through Claude Code or Codex, so a refused key is never
  mistaken for a sign-in problem. Forking OpenCode was advised against; the owner has not answered.
- **Liner keeps its own engine.** Moving to another project's engine was researched and shelved.
- **Teams bring their own work together** (`engine/src/swarm-gather.ts`, checked), uncommitted, once everyone is done. There is
  no Land button. Where two changed the same lines, the lead sorts it out; the person commits once, and their edits are never overwritten.
- **Bots may run on the person's own plan** day and night, not only on API keys.
- **A bot lives in one place at a time.** With Always on it lives on the always-on computer; nothing hops at shutdown.
- **Telegram:** answers private chats only, "Show me first" by default, never says it is a person, and each reply is one
  model call with no tools. Its limits are in `engine/src/telegram/`.
- **Instabox's free plan** warns that bots can't stay on, and never blocks them.
- **A panel's "no network"** rests on a Chromium header that fails silently. Run `desktop/test/panel-network.test.ts` after every Electron bump.

## Lessons that cost time

**Permissions**
- Fakes are not enough. Run provider and access changes on the real Claude Code, Codex and OpenCode against a fake API on
  127.0.0.1, with scratch homes and a dummy key. An upgrade of a tool can silently void every access level.
- Judge commands by a short list of what is allowed, never by a list of what is dangerous. Lists of bans were broken each time.
- Have such a fix attacked by a fresh reviewer with a fuzzer that really runs commands, inside a sandbox with a file size limit.

**Tests**
- Review again after the suite is green. Serious faults have been found then more than once.
- Take temporary folders from `engine/test/temp.ts`, and use its `shortTmpdir` for sockets: GitHub's Mac refuses long socket paths.
- Try new timing tests under heavy load before pushing. GitHub's Mac is small and its run takes about 80 minutes.
- A running Liner Code with its Browser open asks every local port for a page. Suspect that first when a test with a local
  server fails only sometimes.
- `node --test` with an empty file list runs everything it finds. In zsh a glob with no match does exactly that.
- Stand-in agents in tests are too polite. Run a real team before calling team work done.
- Test presses with a real pointer, not a scripted click.

**Interface**
- No blur and no rounded clip around anything that animates. Draw a live page smaller with CSS `zoom`, not a scale transform.
  Measure frames or watts, not CPU.
- After changing words, run `npm run words` and then the `lang-words` and `lang-gaps` tests.

**Data on this Mac**
- New sessions default to the real, signed-in agents. For screenshots and trials use an isolated build with only the Demo,
  and hide the Mac's name and paths.
- A rebuilt app is a new app to the keychain: its first start waits for an answer only the owner can give, and saved keys may
  need pasting again.
- Two engines can't share one Liner home. `npm run dev` beside the installed app needs its own `LINER_HOME`.

## Releasing

`CLAUDE.md` has the checks. The order that worked for 0.4.0:

1. Review first: engine, app, security with packaging, and a run on the real tools.
2. Put the changelog and version in **before** the full test run, because tests read both.
3. Run the engine suite as five `--test-shard=i/5 --test-concurrency=1` parts at once, then desktop (about 25 minutes).
4. Make `whats-new.json` and `whats-new.png` (960 by 504) and pass their folder to `scripts/release.sh` as `LINER_WHATS_NEW`.
   Without them the app shows words only.
5. Create the GitHub release as a draft, upload, compare every digest, then publish it as latest.
6. Correct what the release makes false on the website (`site/src`). When 0.4.0 went out its pictures were still 0.3.9's.
7. Install the new app and remove older copies, but keep the Nightly app.

If a check fails after 15 minutes with no log, GitHub had no Mac free: `gh run rerun <id> --failed`.

## Never tried for real, as far as the memories say

- A real Instabox computer, and a real Linux server over SSH, for bots or sessions
- A real Composio account and the sign-in of the apps behind it
- The phone page on a real iPhone, and through Tailscale
- "What's new" from a real release, and a real restart into a new version from the new Update button
- Windows by hand. Always-on bots, a computer for bots and the phone page need a Mac; Windows says so

Telegram was used for real once, on 2026-12-26: a customer's message came in. Two accounts side by side were not tested.

## Open questions for the owner

- Should the phone page stay visible? It shipped without a clear answer.
- "Sign in with Instabox" needs the app registered with them and its id put in `engine/src/instabox/oauth.ts`.
- Link and Attach look nearly the same at small size in the new icon set.
- A phone-only app is planned (`.claude/bots-study/MOBILE-PLAN.md`, kept out of git) but not approved to build.
- `docs/EDGE-CASES.md` on GitHub's `main` lists 47 engine cases still open after a recheck on 0.4.0, 9 of them real gaps.
