# Liner Code 0.3.2 ad: "puts your agents on one team"

An ad in the shape of the reference video the owner gave (a sidebar drawn large on the left, a
rounded card on the right with big type, a band of square dots along the card's foot, words that
come into focus and leave in squares), cut to the song the owner gave, "Power Trip", from 0:14.

Two things are the owner's second round on it:

- **The band of dots is the song.** It is the song's spectrum across the card, bass at the left:
  each column stands as tall as its band is loud at that frame, and the whole ground lifts on each
  kick. `source/tools/spectrum.py` works it out from the song; `source/spec.js` is what it wrote.
- **Code, Design and Security show the whole app, filmed live.** Each is the real 0.3.2 window on
  an isolated build that has only the Demo: a Teamwork session starting, the agent drawing seven
  frames on the canvas, a finding opened from Findings. The takes play faster than they were filmed
  (about 2.2, 5.8 and 2.8 times). The words under the window sit straight on the dots, which go on
  moving behind them.

The rest of the left side is Liner Code 0.3.2 drawn again in HTML at about two and a half times
its size, with the app's own icons (`ui/src/app/icons.tsx`), tool marks (`ui/src/app/brands.ts`),
nine-dot state mark and whale (`ui/src/app/Sea.tsx`, `buildWhale`).

A second ad, the whole app to someone new, is in `ads/power-trip-one-app`. It shares this folder's
engine, drawings and song; its takes are its own, filmed with this folder's rig.

## Video

`video/liner-code-0.3.2-power-trip-16x9.mp4`: 49.7 s, 1920×1080, H.264, 60 fps, AAC 256 kb/s at
−14 LUFS. The song sets the clock: 134 beats a minute, a beat is 0.4478 s. The ad starts one beat
before the song's bar 8 (14.051 s in), so beat 0 is that bar, the drums come in on beat 32 and the
drop is beat 64. Every cut is on a beat; a kick's attack sounds about 9 ms after its beat, so the
cut's frame is already up.

| Beats | Time | Song | What's on screen |
| --- | --- | --- | --- |
| 0–8 | 0.4–4.0 s | Quiet | "Liner Code 0.3.2 / puts your agents on one team" |
| 8–22 | 4.0–10.3 s | Quiet | The tools, one every two beats, each a session arriving in the sidebar: Claude Code, Codex, OpenCode, Hermes, Antigravity, Cursor, Grok Build |
| 24–32 | 11.2–14.8 s | Quiet | "Start a team": a Teamwork card fills, a coordinator and three agents, each on its own tool |
| 32–40 | 14.8–18.4 s | Drums | "Open any agent": the writer's row opens on its steps, one a beat |
| 40–48 | 18.4–21.9 s | | "Only you land it": the auditor reads the writer's worktree, Land into checkout is pressed on beat 44 |
| 48–60 | 21.9–27.3 s | | "Every session, every detail": the list a size up and moving; status, what it needs, tool, worktree, time light up one every two beats, and each lights its part of the rows |
| 60–64 | 27.3–29.1 s | Riser | "Run it your way", the four names going by in grey, two a beat |
| 64–72 | 29.1–32.7 s | **Drop** | Pair, Teamwork, Swarm, Reviewer, one every two beats |
| 72–90 | 32.7–40.7 s | | The whole app, live, six beats each: Code (a team at work), Design (the canvas being drawn), Security (a finding and its second look) |
| 90–96 | 40.7–43.4 s | | "In your look": light, a VS Code theme, one of your own, then Home's whale in dots |
| 96–110 | 43.4–49.7 s | The drop falls away | The `//` mark, "Liner Code", linercode.dev |

## What is made up

- The drawn sessions, the drawn team and their words are the Demo's sample project ("tide
  tables"), written out by hand. The numbers in them (4.2s, +42 −3, 14 passed) are for show.
- The theme colourings after Light are examples of what a brought-in VS Code theme or one of your
  own can look like; they are not themes that ship.
- The lines under each tool are from the 0.3.2 changelog and the README: Claude Code, Codex,
  Hermes and Antigravity keep their own subagents; OpenCode, Cursor and Grok Build get them from
  Liner Code; OpenCode runs as a local server; Cursor, Grok Build and Antigravity are in beta.
- In the live takes every agent is the Demo, the app's scripted agent, so the tool named in them
  is "Demo". The cursor is drawn into the page while filming, since a headless browser has none.

## The song

`source/song.mp3` is the owner's file ("Power Trip (from GTAVI: The Album)" by its tag), used as it
is from 14.051 s for 49.7 s, with a fade over the last 2.7 s and one fixed gain (−6.2 dB, to reach
−14 LUFS). It is somebody else's recording: X can mute or take down a post with music it
recognises, and a paid promotion needs the right to use it.

## Post copy

**X** (under 280 characters, the link counted as 23):

> Liner Code 0.3.2 puts your agents on one team.
>
> Claude Code, Codex, OpenCode, Hermes and more in one session: each writer in its own worktree, an auditor at the end, and only you land the work.
>
> Free and open source, for Mac and Windows.
>
> linercode.dev

Fine print, if the platform wants it: "Tool and model names belong to their owners; Liner Code
isn't made or endorsed by any of them. The screens show the app's built-in demo."

## Making it again

`source/engine.js` is what both ads share (the clock, the band, the takes, the drawn sidebar);
`source/ad.js` is this ad: what happens on which beat (`tb(b)` turns a beat into seconds).
`seek(t)` draws the frame at `t` seconds. Open `source/ad.html` in Chrome and click to play it
against the song, or add `?b=52` to hold one beat. To film it (needs Google Chrome, ffmpeg and
`site/node_modules/playwright-core`; the fonts are in `source/fonts`, so it needs no network):

    node source/render.mjs video silent.mp4 60
    ffmpeg -i source/song.mp3 -af "atrim=start=14.0512:duration=49.7015,asetpts=PTS-STARTPTS,afade=t=in:d=0.04,afade=t=out:st=47.0:d=2.7,volume=-6.2dB" -ar 48000 song.wav
    ffmpeg -i silent.mp4 -i song.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -shortest -movflags +faststart video/liner-code-0.3.2-power-trip-16x9.mp4

`render.mjs video out.mp4 60 0 746` films only frames 0 to 746, so four can run at once and be
joined with ffmpeg's concat (a few minutes for the whole ad that way).

`source/icons.js` and `source/brands.js` are taken from the app by a few lines of node (the icons
by a pattern over `icons.tsx`, the marks by reading the `BRANDS` table); take them again if the
app's drawings change. `source/whale.js` is `buildWhale` from `Sea.tsx` with the types taken off,
and a drawing of its own.

**The band.** `python3 source/tools/spectrum.py source/song.mp3 14.0512 49.7015 source/spec.js`
(needs numpy). Another part of the song needs its own run, as the other ad has.

**The live takes** (`source/takes`, 1,685 frames at the ad's window size, and `source/takes.js`
with each take's named moments). To film them again, in `source/rig`:

1. Start an isolated build with no tool on its PATH and its own home folder. The entry
   `liner-ad-032` in `.claude/launch.json` is one (engine on 7723, the app on 5703); `rpc.mjs`
   and `rec.mjs` hold that folder and those ports.
2. `node rpc.mjs settings.save '{"showDemo":true}'`, open the app once and press "Start with 1
   project", then `node stage.mjs` to fill the sidebar.
3. `node takes.mjs ask` (and `team`, `changes`, `wall`, `design`, `sec`); `node clean.mjs` before
   `ask` and `wall` puts the sample file back so the agent has something to fix. The `design` take
   hides the inspector and zooms the canvas out to 17% once the first frame is on it, so all seven
   frames land above the chat's box and none under it. Each writes 2x
   frames with their times to `rig/takes/<name>`; `python3 sheet.py takes/ask out.jpg` shows six.
4. `python3 export.py` cuts them down to `source/takes` and writes `takes.js`; `python3 export.py
   design` cuts only that one again. The 2x frames are
   1.3 GB and are not kept here.

One thing the rig works round: on this headless build, sending from Home started the session but
sometimes left Home on screen, so the `ask` take opens the new session's row itself. I did not
check whether the real app does this.
