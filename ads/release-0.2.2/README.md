# Liner Code 0.2.2 release video (X and Reddit)

A release video: black
title cards whose words come into focus, then close-ups of the window with a cursor, a hard stop,
and the mark. The words, the mark, the backdrop and the music are Liner Code's own.

**The window is the 0.2.2 layout study, not a capture.** `source/build.py` takes it from
`docs/research/harness-layout.html` as it is (its Liner 2.0 tokens in dark, its CSS, its icons, its
window and the right panel's tabs) and the video drives it beat by beat: the view, the panels, the
right-click menu, the camera. 0.2.2 was built from that study, so it's the same sidebar, header,
bottom panel, right panel and Open beside. Two things are added in the same style: the plan-limits
pop, worded as `Sidebar.tsx` words it, and the update card's Restart. The sessions (tidewater,
ledger-api) are the study's demo content, and the limits' numbers are made up.

## Video

`video/liner-code-0.2.2-16x9.mp4`: 58.1 s, 1920×1080, H.264, **60 fps**, with sound (AAC 192 kb/s,
−14 LUFS). Timed in beats at 128 BPM (a beat is 0.47 s):

| Beats | Time | What's on screen |
| --- | --- | --- |
| 0–16 | 0–7.5 s | The new mark draws itself, two turns round one centre; the agents come round it on an orbit: Claude Code, Codex, OpenCode, Hermes, DeepSeek, Kimi, GLM, Qwen. "The agents you already use, in one quiet window." |
| 16–20 | 7.5–9.4 s | The beat drops: "Liner Code 0.2.2" |
| 20–24 | 9.4–11.3 s | The new icon on white turns dark as the ground does: "A new icon. Light or dark, with your Mac." |
| 24–36 | 11.3–16.9 s | "A cleaner window." The 0.2.2 window rises over the mark's turns |
| 36–44 | 16.9–20.6 s | Close on the sidebar: "See what needs you." |
| 44–60 | 20.6–28.1 s | The breakdown. The one quiet header; the bottom panel opens with the shells; "Watch every helper work" on the agents a model started |
| 60–72 | 28.1–33.8 s | The second drop: "Open two sessions side by side." Right-click, Open beside |
| 72–80 | 33.8–37.5 s | The ring at the sidebar's foot opens every plan's windows: "Every plan limit, at a glance." |
| 80–88 | 37.5–41.3 s | View changes opens the right panel: "Changes, one click away." Then its +: "The rest, from one +." |
| 88–96 | 41.3–45 s | The update card counts the sessions down to Restart: "Updates wait for your sessions." |
| 96–111 | 45–52 s | "And everything from 0.2.": a wall of the last two ads (Design, Workshop's beat machine, the galaxy, Auto, the cost test). "Agents at a small cost. Designs. Workshop. Add-ons." |
| 111–112 | 52–52.5 s | A beat of silence and black |
| 112–124 | 52.5–58.1 s | The mark draws again: Liner Code, "0.2.2 is out now for macOS and Windows.", the GitHub link |

**The sound is ours.** `source/sound.py` composes it, so there's nothing to license: a 128 BPM
electronic track in A minor (Am, F, C, G). It opens slow (a pad that swells, a heartbeat on the
sub, an arp that opens up, bells as the mark draws), drops on the title with a four-on-the-floor
kick, a bass that pumps against it, supersaw stabs and a plucked arp, breaks down without the kick
under the header and helpers, drops again for Open beside, stops dead for a beat before the end
card and lands one last hit, with bells on the last line. The clicks, menus, panels, the limits
filling in and the update's chime sit on the picture's beats.

## Screenshots

Stills at 3840×2160 in `screenshots/`: `title`, `icon`, `window`, `needs-you`, `header`,
`bottom-panel`, `helpers`, `beside`, `limits`, `changes`, `update`, `recap`, `end`.

## Post copy

Post it once 0.2.2 is published: the end card says it's out now.

**X** (263 characters, the link counted as 23):

> Liner Code 0.2.2 is out.
>
> A cleaner window: one quiet header, a bottom panel for your shells, two sessions side by side, every plan limit at a glance, and updates that wait for your sessions. Plus a new icon that turns dark with your Mac.
>
> github.com/lynnarize/liner-code

**Reddit** (headline, then body):

> Liner Code 0.2.2: a cleaner window for Claude Code, Codex, OpenCode and Hermes

> The session's header is one quiet row now: the title, the branch, the Reviewer's verdict,
> Changes, Run, and two buttons for the bottom and right panels. Shells and script runs open in the
> bottom panel; everything else opens as a tab in the right panel. Sessions that need you sit at
> the top of the sidebar, Open beside puts two sessions side by side, the ring at the sidebar's foot
> shows every plan's limits and when they reset, the agents a model starts stay in sight while they
> work, and an update waits for your sessions before it restarts. There's a new icon too, two turns
> round one centre, that turns dark with your Mac. Free and open source, alpha, for Mac and Windows.

Call to action: Download (or Learn more), linking to https://github.com/lynnarize/liner-code.

Fine print, if the platform wants it: "Tool and model names belong to their owners; Liner Code
isn't made or endorsed by any of them. Sessions and numbers shown are examples."

## Making it again

The parts are `source/ad-body.html` (the page), `ad.css` and `ad.js` (the scenes and their
timing), and the layout study the window comes from. Build the page, then film it and make the
sound (needs `playwright-core`, Google Chrome, ffmpeg, numpy and scipy):

    python3 source/build.py
    node source/render.mjs video silent.mp4 60
    python3 source/sound.py soundtrack.wav
    ffmpeg -i silent.mp4 -i soundtrack.wav -map 0:v -map 1:a -c:v copy \
      -af "loudnorm=I=-14:TP=-2:LRA=11,alimiter=limit=0.8:level=false" -c:a aac -b:a 192k \
      -shortest -movflags +faststart video/liner-code-0.2.2-16x9.mp4

Open `source/ad.html` in Chrome to watch it loop, or add `?b=40` to hold one beat. If the layout
study changes, build again: the window follows it.
