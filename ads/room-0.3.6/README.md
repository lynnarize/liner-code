# Liner Code ad: "The room"

A launch film, told as if the app were new to everyone: no version number, no "new in". It is
cut to the owner's song ("worry", the slowed version) at a lower level than the earlier ads.

The idea comes from a launch video the owner pointed to (a small 3D film: a laptop on a desk, a
character beside it, the lens going into the screen). Only the idea is taken. Everything in the
picture is Liner Code's own:

- **The room** is drawn in the app's dots: a black glass desk, a floor of dots that moves with the
  song (the bass by the laptop, the top of the song far out, a ring for every kick).
- **The laptop's screen** is the real 0.3.6 app, filmed live, and for the Grok Bot part the real
  Grok Bot app, recorded as it is.
- **The bot's own computer** is a box of dots, since it is not a thing on your desk.

There is no character in the room: the first cut had the whale from Home's sea, and the owner
asked for it to be taken out.

It tells the parts other agent apps don't have, not diffs and terminals: **Code** (a lead and its
sidekick on one ask), **Design** (a canvas the agents draw on), **Secure** (problems found, then
double-checked by a tool from another maker) and **Anywhere** (a Grok Bot's own computer runs the
sessions; you watch them and answer its asks from your Mac).

## Video

`video/liner-code-the-room-16x9.mp4`: 47.7 s, 1920×1080, H.264, 60 fps, AAC 256 kb/s at
**−20 LUFS** (the earlier ads were at −14; the owner asked for the song quieter).
Nine stills from it are in `screenshots/`.

The song sets the clock: 87.96 BPM, a beat is 0.68212 s, and the ad's drop is beat 16.

| Beats | Time | Song | What's on screen |
| --- | --- | --- | --- |
| 0–8 | 0–5.5 s | Build, no kick | The dark room, a shut laptop under one lamp. The lid opens. "You already have the agents." |
| 8–12 | 5.5–8.2 s | | The mark breathes on the screen, as it does while the engine starts. "Give them somewhere to work." |
| 12–16 | 8.2–10.9 s | | The lens pushes in at the screen. |
| 16–20 | 10.9–13.6 s | **Drop** | The screen lights on Home, the floor answers the kick. "This is Liner Code." |
| 20–28 | 13.6–19.1 s | | **Code.** An ask is typed and sent on beat 22; the lead hands the work to its sidekick and reads what comes back. |
| 28–36 | 19.1–24.6 s | | **Design.** The ask is typed in Liner Design and sent on beat 30; seven frames arrive on the canvas. |
| 36–44 | 24.6–30.0 s | | **Secure.** Liner Security's Overview, Problems on beat 37, a problem opened, its fix, "Double-checked by Codex" on beat 42. |
| 44–48 | 30.0–32.7 s | Last beat has no kick | The lens pulls back; the laptop now shows the Grok Bot app, the chat with a bot. Out in the dark a box of dots wakes: the bot's computer. |
| 48–52 | 32.7–35.5 s | A layer comes in | **Anywhere.** The two computers, a line of light between them. |
| 52–54 | 35.5–36.8 s | | The ask to the bot, in the Grok Bot app's message box: "Hunt the bug with Liner Code, on your own computer." |
| 54–60 | 36.8–40.9 s | | The bot's own computer, seen in the Grok Bot app: `liner run` in its terminal, the agent reads the code, and on beat 58 it asks to run a command: "The ask waits for your Mac". |
| 60–64 | 40.9–43.7 s | Fill bar | Each face once more, one a beat (a team, the canvas, a problem, the bot's computer). |
| 64–70 | 43.7–47.7 s | Quiet, fading | The mark, "Liner Code", "Now available.", "Free and open source · macOS and Windows", linercode.dev. |

## What to know about the pictures

- Every screen of Liner Code is the real 0.3.6 app (the `v0.3.6` tag, unpacked on its own, not the working tree,
  so nothing unreleased shows) on an isolated build that has only the Demo, the app's scripted
  agent, on its sample project.
- **The model's name and mark are a mockup**, as in the last ad: wherever the app showed "Demo" the
  footage shows "Opus 5.5" with Claude's mark. The filming script rewrote the page as it was filmed;
  the app and its data were not changed, and every run is the Demo's script.
- **The Grok Bot part is the real Grok Bot app**, recorded on the owner's Mac on 8 and 9 December
  2026, window by window with no pointer (`source/rig/window-rec.sh`). Nothing in it is redrawn.
  - *The chat* is with a bot of the owner's, in the app's popped-out chat window, which shows no
    other bot and no account name. The bot's words above the message box are its own answer to a
    status question asked before filming. The ask was put into the box in two steps, not typed key
    by key, and the film leaves the chat before it is sent.
  - *The bot's own computer* (Debian) is the app's full view of it, under "Take control". The
    terminal runs `liner run --folder tides --model deepseek-v4.1-flash --wait "Hunt injection bugs
    here. Read only." --provider opencode-go`: a real run of Liner headless there, on OpenCode Go
    through the key relay to the Mac. Its session id, its steps and its ask ("Run node? The ask
    waits for your Mac") are what it printed. **The command was entered by the person filming, from
    the shell's history, not started by the bot**: the bot had used up its Grok credits by then and
    could not answer. The code it reads (`/workspace/tides`, a small server with a planted
    injection) was written by the bot for this film.
  - Kept out of the picture on purpose: `liner start` and `liner status` (they print the Mac's
    Tailscale address), and the main window's list of bots and account name.
  - The first cut staged this part with a script (`source/rig/bot.mjs`, and the `computers-map` and
    `computers-live` takes). They are still in the rig, and none of it is in the film now.
- The takes play faster than they were filmed: typing about 1.7 times, the pair's run 4, the
  drawing 6, Security 2 to 3.5. In the Grok Bot part the two steps of the ask, 9.6 s apart, are shown 0.4 s apart,
  and the bot's run, 10 s from Enter to its ask, takes 2.4 s (the stretches where nothing is
  printed are skipped). Clicks are real; the cursor is drawn into the page while filming, since a
  headless browser has none. The Mac's three window buttons are drawn onto Liner Code's footage,
  since a browser's picture of the app has none; the Grok Bot windows have their own.
- The laptop, the desk and the box of dots are drawn (three.js). "this Mac" and "Grok Bot's
  computer · awake · 1 session" are the film's labels, not the app's.
- Grok Bot is xAI's; Liner Code is not made or endorsed by them. Other computers is in beta with
  the rest of the app; the ad does not say so.

## The song

The owner's file, cut by `source/tools/cut.py`: the song's bars 44 to 56 (120.04 s to 152.78 s: four
bars of build, then the first eight of the second drop), then bars 60 to 65.5 (163.69 s to
178.70 s: the drop's last four bars and the quiet after it). Four bars of the drop are left out so
the ad is 47.7 s; the join is on the bar line, where the song starts a new layer either way. A fade
over the last 3 s, and one fixed gain (−14.4 dB, to reach −20 LUFS). It is somebody else's
recording: X can mute or take down a post with music it recognises, and a paid promotion needs the
right to use it.

## Post copy

**X** (under 280 characters, the link counted as 23):

> Liner Code is now available.
>
> One desktop app for the coding agents you already have. They code in pairs, draw on a design canvas, hunt security bugs, and run on your Grok Bot's own computer while you watch from yours.
>
> Free and open source, for Mac and Windows.
>
> linercode.dev

Fine print, if the platform wants it: "Tool, model and bot names belong to their owners; Liner Code
isn't made or endorsed by any of them. Liner Code's screens show the app's built-in demo; the model
named in them is a mockup. The Grok Bot screens are a recording of that app."

## Making it again

`source/scene.js` is the film: the room, the shots, the words, all as
functions of the time, so `seek(t)` draws any frame. `source/cut.js` says what the laptop shows on
which beat, as pairs of `[beat, moment of a take]`. `source/spec.js` is the song in 48 bands and
its kick for each frame.

    node source/render.mjs stills /tmp/stills 12.3 20.9     # PNGs at those seconds
    node source/render.mjs video silent.mp4 60               # the whole film (or `60 0 716` for a part)
    ffmpeg -i silent.mp4 -i source/song.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -shortest -movflags +faststart video/liner-code-the-room-16x9.mp4

Needs Google Chrome, ffmpeg and `site/node_modules/playwright-core`. Four parts filmed side by side
take about twelve minutes. To watch it against the song, serve `source/` from a local web server and
open `ad.html` (a page opened from a file may not use the takes as a texture), then click.

The sound: `python3 source/tools/cut.py <song.mp3> source/song.wav -14.4`, and the bands from the
same cut at no gain, padded by a second each side:
`python3 source/tools/spectrum.py padded.wav 1.0 47.7484 source/spec.js`.

**Filming the takes again** (`source/rig/`): start the isolated 0.3.6 build (the `liner-ad-036`
preview entry: the release tree unpacked in a scratch folder, no real tool on its PATH, its own
home folder), then `MOCK=1 node takes.mjs ask`, `design`, `sec`, `team`. The Grok Bot takes are
recordings of a real window: `source/rig/window-rec.sh FOLDER WINDOW_ID` records one until a file
named `stop` appears in the folder, and `python3 source/tools/window_take.py FOLDER NAME
from=… to=… mark=seconds… [crop=w:h:x:y]` makes a take of it (`bot-chat` and `bot-box` here; the
bot's computer view is a little wider than 16 by 10, so it is cropped to 2672×1670).
`python3 source/tools/export.py` turns them into the frames the film
plays (2560×1600, 30 a second) and writes `takes.js`. `source/takes/` keeps only the frames the
film shows. three.js is bundled in `source/vendor` (MIT, its licence beside it).
