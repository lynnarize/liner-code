# Liner Code ad for 0.2.1: agents at a small cost, Design, and Workshop (X and Reddit)

One video in three parts, fast and loud: hard cuts on the beat and a 124 BPM track.

1. **The harness, briefly:** Liner Code runs the coding agents you already use, and gives each part
   of the work to the model it needs. Opus 5.5 plans, DeepSeek V4.1 Flash builds, another maker
   checks: agents, at a small cost.
2. **Design:** ask for a screen and it's drawn beside the session. Point at a part to change it,
   see it on a phone, a tablet and a desktop, then Build it.
3. **Workshop**, the fun part: ask for what Liner Code doesn't have. Workshop builds **Commit
   beats**, a beat machine made from Liner Code's own commits. When you press Play the track drops,
   and its drums are the grid you see: every lit cell is a hit you hear.

**These are drawings, not captures.** The app is drawn in HTML in its own look, Liner 2.0 (flat
surfaces stepped in tone, one blue accent, the red main button, Instrument Sans), matched against
the dev build's Home strip, Workshop's blocks icon and purple tint, and the Design surface's
controls (the version pill, Desktop, Tablet and Phone, the comment tool, Build it). **The tide app's
design and the four add-ons are ideas drawn for the ad**, not things that ship: Commit beats, a
codebase galaxy, a play-by-play of your agents, and Pip, a pet that grows when tests pass.

**What's real in it:**

- The split of the work is 0.2.1's tier list: Opus plans and takes the hard jobs, DeepSeek V4.1
  Flash builds, and critics come from a different maker. "Auto gives each message the least work it
  needs" is Auto's own description. No costs or savings are claimed in numbers.
- Design draws with every agent (Claude Code, Codex, OpenCode, Hermes), and "What should change
  here?" and "Sends the part with your comment" are the comment tool's own words.
- Workshop's name, icon, tint, menu wording, its description ("Customize Liner Code through
  conversation") and the add-on steps ("Checked it in a sealed frame").
- Commit beats' "Now playing" shows this repository's own commits, from the first one to "A model
  in an app", and its count (73). The galaxy's numbers are this repository's: 538 files, 412 in
  `ui`, 82 in `engine`, 13 in `desktop`, and `runtime.ts` at 1,931 lines.
- "An add-on can ask one of your models" is new in 0.2.1.

The add-on card is simplified: it says "Your files, to read" for the files permission.

## Video

`video/liner-code-0.2.1-16x9.mp4`: 47.4 s, 1920×1080, H.264, 30 fps, with sound (AAC 192 kb/s,
−14 LUFS). Everything is timed in beats at 124 BPM (a beat is 0.48 s):

| Beats | Time | What's on screen |
| --- | --- | --- |
| 0–4 | 0–1.9 s | Black: Liner Code, "A home for the coding agents you already use", Claude Code, Codex, OpenCode, Hermes |
| 4–8 | 1.9–3.9 s | "Opus 5.5 plans. DeepSeek V4.1 Flash builds. Another maker checks." a line on each beat |
| 8–12 | 3.9–5.8 s | "Agents, at a small cost." "Auto gives each message the least work it needs." |
| 12–32 | 5.8–15.5 s | Design: "Design a home screen for the tide app"; the screen drawn part by part; the tide curve picked and "Make the tide curve the hero"; version 2; tablet, desktop, phone; Build it, which DeepSeek V4.1 Flash builds with the project's components |
| 32–40 | 15.5–19.4 s | "Missing a feature?" "Build it." |
| 40–44 | 19.4–21.3 s | "Workshop." "Customize Liner Code through conversation." |
| 44–58 | 21.3–28.1 s | Home: Workshop picked under the box, "Turn my commits into a beat machine"; the steps, the card, Add |
| 58–76 | 28.1–36.8 s | Commit beats opens. Play, and the track drops: the camera pushes into the grid |
| 76–92 | 36.8–44.5 s | A bar each: the codebase galaxy, the play-by-play (asking DeepSeek V4.1 Flash), Pip; then all four |
| 92–98 | 44.5–47.4 s | End card: Liner Code, "Agents at a small cost", "Designs", "Workshop", the GitHub link |

**The sound is ours.** `source/sound.py` composes it, so there's nothing to license: a 124 BPM
electronic track in F minor (Fm, D♭, A♭, E♭) with supersaw stabs, a bass that pumps against the
kick, a plucked arp, snare rolls and risers into each drop, and a hit on each big cut. The UI
sounds sit on the picture's beats: the keys, the sends, a blip as each part of the design lands,
the clicks, a chime on version 2, Built and Added, the click on Play. From the drop on, the kick,
clap, hat and stab are read from `source/pattern.js`, the same file that lights the grid.

## Screenshots

Stills from the video at 3840×2160, in `screenshots/`:

| File | What it shows |
| --- | --- |
| `cost` | "Opus 5.5 plans. DeepSeek V4.1 Flash builds. Another maker checks." |
| `small-cost` | "Agents, at a small cost." |
| `design-comment` | The tide curve picked, "Make the tide curve the hero" |
| `design-v2` | Version 2 on a desktop frame |
| `workshop` | "Workshop." |
| `card` | The Commit beats card: what it can and can't touch, and Add |
| `beats` | Commit beats playing, a commit under the playhead |
| `galaxy` | The codebase galaxy |
| `four-up` | All four add-ons |
| `end` | The end card |

## Post copy

**X** (270 characters, the link counted as 23):

> Liner Code 0.2.1: your coding agents, at a small cost.
>
> Opus plans, DeepSeek V4.1 Flash builds. Ask for a screen and it's drawn beside the session. And in Workshop, ask for what Liner Code doesn't have: we turned our commits into a beat machine.
>
> github.com/lynnarize/liner-code

**X, shorter** (174):

> Agents, at a small cost. Screens, drawn beside the session. And Workshop, for whatever Liner Code is missing.
>
> Liner Code 0.2.1, free and open source: github.com/lynnarize/liner-code

**Reddit** (headline, then body):

> Liner Code 0.2.1: cheaper agents, designs you can point at, and Workshop, where we turned our commits into a beat machine

> Liner Code runs the coding agents you already have (Claude Code, Codex, OpenCode, Hermes) and
> gives each part of the work to the model it needs: a frontier model plans, DeepSeek V4.1 Flash
> builds, and a model from another maker checks. Ask for a screen and it's drawn beside the
> session; point at any part to change it, then Build it with your own components. Workshop is a
> mode where the agent adds to Liner Code itself: a connection, a panel in the dock, or an app on a
> page of its own, each on a card that shows what it can touch, in a sealed frame. The video's
> add-ons are ideas we drew to show the range. Free and open source, alpha, for Mac and Windows.

Call to action: Download (or Learn more), linking to https://github.com/lynnarize/liner-code.

Fine print, if the platform wants it: "Tool and model names belong to their owners; Liner Code
isn't made or endorsed by any of them. The designs and add-ons shown are concepts."

## Making it again

`source/ad.html` is the whole video: every frame is a function of time, in beats. Open it in
Chrome to watch it loop, or add `?b=24` to hold one beat. Then (needs `playwright-core`, Google
Chrome, ffmpeg, numpy and scipy):

    node source/render.mjs video silent.mp4 30
    python3 source/sound.py soundtrack.wav
    ffmpeg -i silent.mp4 -i soundtrack.wav -map 0:v -map 1:a -c:v copy \
      -af "loudnorm=I=-14:TP=-2:LRA=11,alimiter=limit=0.8:level=false" -c:a aac -b:a 192k \
      -shortest -movflags +faststart video/liner-code-0.2.1-16x9.mp4

To change the beat, edit `source/pattern.js`: the grid and the drums both follow it. The Workshop
part is timed from its own beat 0 and plays from beat 28 on (`W` in both files).
