# Reddit: "Here's how I made it"

**Title**

> I built a Mac app around Claude Code and Codex with Claude Code. Here's how I made it, and how it spends less on models

**Body**

Liner Code is a free, open-source Mac app (alpha, Apple Silicon) that runs the coding agents you
already have installed (Claude Code, Codex CLI, OpenCode, Hermes) with your own sign-ins, and
shows their work as an app instead of a terminal log: plans you approve, questions as cards,
commands that wait for your OK, and a diff for every turn that you can undo or commit.

Repo: https://github.com/lynnarize/liner-code

## How I made it

- **Claude Code wrote most of it, I directed.** 34 of the 36 commits are co-authored with Claude
  Opus 5.5. My job was deciding what to build, reviewing every diff, and saying no a lot.
- **I studied before building.** Before a fix I looked at how other open harnesses solved the same
  problem.
- **One contract file.** Everything that crosses between the engine and the app lives in
  `contracts/src/index.ts`. When an agent changes one side, the type checker tells it the other
  side broke. That alone kept a fast-moving codebase from drifting.
- **A small engine.** The backend is Node + TypeScript with one dependency. It talks to Claude
  Code through the Agent SDK, to Codex through `codex app-server`, and to the rest over the
  Agent Client Protocol. The UI is React 19 on my own component library, and the Electron shell
  has a tiny native addon for the Mac glass and traffic lights.
- **Git snapshots for every turn.** Before and after each agent turn the engine writes a git ref,
  so Undo turn is real, not a prompt asking the model to revert.
- **A roadmap the agent reads.** `docs/ROADMAP.md` lists what's built, what's not checked live, and
  what not to do. A fresh Claude Code session reads it and picks up where the last one stopped.

About 32k lines of TypeScript; 0.1.0 shipped on Oct 28 and it's at 0.1.6 now.

## The agentic part

A session isn't one chatbot. You can set up a small team:

1. **A lead plans.** It reads the code, asks you questions as cards when something is unclear, and
   writes a plan: each step with who does it, on which model, the files, and a cost estimate from
   your last 30 days. Nothing runs until you press Approve (or edit the steps first).
2. **A coder builds.** It asks before running commands. Approvals, questions and requests show up
   as cards, and sessions sort themselves into Needs you / Working / Done.
3. **A Reviewer from another model family reads the diff.** Claude's work gets read by Codex, and
   the other way round, up to two rounds, with findings pinned to the lines they're about. Then it
   comes to you.
4. **The Desk** puts every session across projects on one line, so you can hand a task to an
   agent, walk away, and come back to what needs a decision.

Agents also keep a memory per project, can search earlier sessions, run a browser and terminal
beside the session, open and merge PRs, and run routines on a schedule or webhook. The routines'
gate is plain code, not the model, so "merge at most 3 PRs a day" is a rule it can't talk its way
past.

## How it cuts cost

This was the part I cared most about. Running Opus on everything is expensive, and most messages
don't need it.

- **Routing is free.** In a routed session each message is scored on reasoning, writing code,
  debugging, tool use and how far it reaches, from its own words, locally. No model call to
  decide which model to call. The idea comes from GitHub Copilot's Fusion router.
- **The cheap model goes first, the strong one checks.** A typo or a question goes to a quick
  model alone. A medium job is a cascade: the everyday model writes it, a judge reads the change,
  and only if it fails does the strong model repair it. Hard jobs get the strong model plus a
  critic from another family. Every routed message says on the timeline which rule it hit and why.
- **Don't throw away a warm cache.** A follow-up within 5 minutes stays with the model that's
  already working, because switching models throws away the prompt cache you just paid for.
- **Run modes on each Claude agent.** Opus with Haiku helpers (an Explorer and a Test runner that
  only read and run tests), or Sonnet that asks Opus to plan only when a change is hard, or the
  model alone.
- **Measure it instead of guessing.** A cost test runs one small task in each setup, each in its own
  worktree from the same commit, and shows cost, tokens, time and the Reviewer's verdict side by
  side. Usage shows tokens and cost per turn, cache share, the priciest turn, and a monthly budget
  with your pace.
- **Hitting a usage limit doesn't stop the work.** It carries on with another account of the same
  tool first, then another family's everyday model.

## Privacy

No server, no telemetry, no analytics. Model traffic goes from each tool straight to its provider
and bills your account. API keys sit in the Mac keychain.

It's alpha, so expect rough edges. Help › Report a Problem makes a zip with the log and opens an
issue. I'd love to hear what breaks, and which parts you'd actually use.
