# Liner Code ads: the Desk, delegation, pull requests and routing (Reddit and X)

The second set. Where the first (`ads/`) showed asking, plans and diffs, this one shows the UI at
its best (the Desk and its cases, the pull request card) and two agentic stories: handing work
to agents, and spending less by routing each message to the right model.

Everything is the real app at **0.1.5**, the build that's live (the `v0.1.5` tag): its one solid
ground, the session tray, the composer with its controls inside and the red main buttons. It was
captured at 2x from that tag's dev build in its Mac layout with the sidebar hidden, on a sample
repository (`tidewater`). The agents were scripted stand-ins for Claude Code and Codex that
replay fixed runs, so no model was called and nothing reached GitHub; the pull request is the
app's own demo PR story. Model names are the ones Claude Code and Codex list on this Mac. Costs on
screen ($0.14 for a session, the plan's $0.47 estimate) come from the stand-ins' token counts at
rough API prices: they look like a day's work but aren't measured. Routed sessions shipped in
0.1.4, so everything here is in the live build.

## Video

Four cuts of the same 45.5 s edit, H.264, 30 fps, no sound (both feeds autoplay muted, so the
captions carry it):

| File | Size | Use |
| --- | --- | --- |
| `video/liner-code-ad-16x9-light.mp4` | 1920×1080 | X, Reddit desktop |
| `video/liner-code-ad-16x9-dark.mp4` | 1920×1080 | the same, dark |
| `video/liner-code-ad-1x1-light.mp4` | 1080×1080 | Reddit feed, X on phones |
| `video/liner-code-ad-1x1-dark.mp4` | 1080×1080 | the same, dark |

| Time | What's on screen | Caption |
| --- | --- | --- |
| 0–2.5 s | Icon, "Your coding agents, delegated." | |
| 2.5–7 s | Home, then the Desk slides up: every session on one line | 01 Every agent's work, on one desk. |
| 7–15 s | A task typed on the Desk, given to Quill (GPT-6-Luna); it branches off, works, comes back | 02 Hand a task to an agent. Quill takes this one. |
| 15–22 s | Helm's plan opened as a case, the checks fill in, Approve and start; Forge takes it | 03 Press what waits. One press decides. |
| 22–35 s | The tide fix's PR: tests on this Mac, `main` clashes on two lines, Forge resolves them, checks pass, Squash and merge | 04 Pull requests that settle their own conflicts. |
| 35–42 s | A routed session: a typo to GPT-6-Luna alone, a test judged by Opus, a refactor for Opus and a critic; the Routed picker | 05 Routed: a quick model for easy jobs, Opus for hard ones. |
| 42–45.5 s | End card with the GitHub link | |

## Screenshots

Four ads, each in 16:9 (3200×1800) and 4:5 (2160×2700), light and dark: 16 PNGs in
`screenshots/png` (about 1 MB each) and lighter JPEGs in `screenshots/jpg`.

| Ad | Headline | What it shows |
| --- | --- | --- |
| `desk` | Every agent's work, on one desk. | The Desk with a commit case open: the checks, what it cost, Commit 2 files |
| `delegate` | Hand off the work. Keep the decisions. | Helm's plan with a step for Quill, the cost estimate, "Sonnet 5.5, with helpers"; a task waiting to be given to an agent |
| `pr` | Pull requests that settle their own conflicts. | The PR card with its commits on a rail and two clashes against `main`, and the same card after: resolved, checks passed, Squash and merge |
| `cost` | Opus for the hard parts. A quicker model for the rest. | One routed session, three messages marked Light, Medium and Hard, each routed differently |

On X, 16:9 for a single image and 4:5 for the tallest slot on phones; the four 16:9s also work as
a thread. On Reddit, 4:5 for the feed and 16:9 for desktop placements.

## Post copy

**X** (265 characters, the link counted as 23):

> Liner Code: a Mac app for the coding agents you already use.
>
> Give a task to an agent from your Desk, approve its plan in one press, and let PRs settle their own conflicts. Routed sessions keep Opus for the hard parts.
>
> Free and open source: github.com/lynnarize/liner-code

One line per image, for a thread or single posts:

- `desk`: Every session on one line: what's working, what's back with you, what's done. Press what waits and decide in one press.
- `delegate`: Helm plans, Forge builds with cheap helpers, Quill takes the docs. Nothing runs until you approve.
- `pr`: `main` moved on while Forge worked? It brings `main` in, keeps both sides, runs the checks, and waits for your Squash and merge.
- `cost`: A typo goes to a quick model alone. A refactor gets Opus and a critic from another family.

**Reddit** (headline, then body):

> Liner Code: a free Mac app for delegating to Claude Code, Codex, OpenCode and Hermes, with a desk for everything they're doing

> Every session sits on one Desk: working, waiting on you, or done. Give a task to an agent,
> approve a plan in one press, and let pull requests bring `main` in and settle their own
> conflicts before you merge. Routed sessions send easy messages to a quicker model and keep Opus
> for the hard ones. It runs the tools you already have with your own sign-ins: no server, no
> telemetry. Alpha, for Apple Silicon Macs.

Call to action: Download (or Learn more), linking to https://github.com/lynnarize/liner-code.

Fine print, if the platform wants it for the tool names: "Tool and model names belong to their
owners; Liner Code isn't made or endorsed by any of them."
