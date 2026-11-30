# Liner Code 0.2.9 ad for X: "who checks it?"

An ad cut to a song the owner picked ("worry", the slowed version). It opens on three worries
written as line comments, since the site's mark is `//`: who checks it, what did it cost, is it
safe to ship. The drums bring in the name and the three faces, the drop answers each worry with a
part of the app, and the end ticks the three lines off.

**The app is filmed live, not shown as stills.** Each shot is the real 0.2.9 dev build in a headless
Chrome, running only the built-in Demo on the sample project: a cursor types the ask, presses Send,
opens the Agents panel, presses "Run it" on the Wall, selects a layer on the canvas, opens a finding.
Seven takes (`source/takes/`), filmed at 2x with the time of every frame, so the ad can put a click
on a beat and play a long run faster than it happened (the agents' runs play at about 1.3 to 3 times
their real speed; typing and clicks are close to real time). The cursor is drawn into the page while
filming, since a headless browser has none. The look is the site's dark look: its colours, its three
typefaces, its rails and rules. The tool marks come from `ui/src/app/brands.ts`.

## Video

`video/liner-code-0.2.9-worry-16x9.mp4`: 83.3 s, 1920×1080, H.264, 60 fps, AAC 256 kb/s at
−14 LUFS. The song sets the clock: 87.9 BPM, a beat is 0.6826 s, and the ad starts on the song's
bar 4 (10.879 s in), so every cut sits on one of its bars.

| Bars | Time | Song | What's on screen |
| --- | --- | --- | --- |
| 0–4 | 0–10.9 s | Quiet intro | Four comment lines typed one a bar: "your agents write the code now." / "who checks it?" / "what did it cost?" / "is it safe to ship?" |
| 4–6 | 10.9–16.4 s | Drums come in | The `//` mark draws, "Liner Code", "One desktop app for the coding agents you already have.", then the seven tools |
| 6–12 | 16.4–32.8 s | Verse | "Code it. Design it. Secure it.", the whole window live, one face every two bars: an ask typed and sent on the bar, "Design a home screen for the tide tables" typed and sent on the bar, the Overview and a click on Findings. The headline comes to the middle in the song's two silent beats |
| 12–14 | 32.8–38.2 s | **Drop** | One ask, several agents: the plan, three agents and the Agents panel's timeline while they run |
| 14–16 | 38.2–43.7 s | | `// who checks it?` Fusion: Send, the lead hands a brief to its sidekick, then reads the diff |
| 16–18 | 43.7–49.1 s | | The Wall: the cursor presses "Run it" on the beat, the tile works and comes back done |
| 18–20 | 49.1–54.6 s | | `// what did it cost?` A click opens the Session card |
| 20–22 | 54.6–60.1 s | | Liner Design: the frames arrive on the canvas as the agent draws them |
| 22–24 | 60.1–65.5 s | | A click selects the "14:32" layer, then the Checks tab |
| 24–27 | 65.5–73.7 s | | `// is it safe to ship?` A click opens a finding, then its second look from another maker |
| 27–28 | 73.7–76.4 s | Fill bar | Also only here: the Reviewer, Workshop, Models side by side, Carry on |
| 28–29 | 76.4–79.2 s | The drop falls away | The three worries again, each ticked |
| 29–30.5 | 79.2–83.3 s | Quiet, fading | The mark, "Liner Code", "Free and open source. For Mac and Windows.", linercode.dev |

## The song

`source/song.mp3` is the owner's file, used as it is from 10.879 s to 94.156 s with a fade over the
last 2.6 s and one fixed gain (−8.1 dB, to reach −14 LUFS). It is somebody else's recording, not
ours: X can mute or take down a post with music it recognises, and a paid promotion needs the
right to use it. The earlier ads' music was composed in `sound.py` for that reason.

## Post copy

**X** (under 280 characters, the link counted as 23):

> Your agents write the code now.
> Who checks it? What did it cost? Is it safe to ship?
>
> Liner Code 0.2.9: one desktop app for Claude Code, Codex, OpenCode and Hermes. Code it, design it, secure it. Free and open source.
>
> linercode.dev

Fine print, if the platform wants it: "Tool and model names belong to their owners; Liner Code
isn't made or endorsed by any of them. The screens show the built-in demo."

## Making it again

`source/ad.html`, `ad.css` and `ad.js` are the whole ad: `seek(t)` draws the frame at `t` seconds,
and the cuts are listed in beats at the top of each part of `ad.js`. Each live shot names its take,
a few `[beat, moment]` pairs (`"send+0.3"` is 0.3 s after Send was pressed) and what part of the
window the lens shows. Open `ad.html` in Chrome and click to play it against the song, or add
`?b=52` to hold one beat. To film it (needs Google Chrome, ffmpeg, and
`site/node_modules/playwright-core`; the fonts come from Google Fonts):

    node source/render.mjs video silent.mp4 60
    ffmpeg -i source/song.mp3 -af "atrim=start=10.879:duration=83.2772,asetpts=PTS-STARTPTS,afade=t=in:d=0.03,afade=t=out:st=80.6:d=2.6,volume=-8.1dB" -ar 48000 song.wav
    ffmpeg -i silent.mp4 -i song.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -shortest -movflags +faststart video/liner-code-0.2.9-worry-16x9.mp4

`render.mjs video out.mp4 60 0 1250` films only frames 0 to 1250, so four of them can run at once
and be joined with ffmpeg's concat.

**Filming the takes again** (`source/rig/`): start the isolated Demo build (the `liner-site-029`
preview entry: no real tool on its PATH, its own home folder), then `node takes.mjs fusion`, `wall`,
`session`, `point`, `sec`, `draw`, and `node code.mjs`; `node clean.mjs` between runs removes the
second design and puts the sample file back, or Fusion finds nothing left to change. The scripts
hold that rig's folder and ports, and write to `rig/takes/`: copy a take to `source/takes/` and
write `takes.js` again from the `meta.json` files. `rec.mjs` is the recorder: full Chrome with
`--force-device-scale-factor=2` (the bundled headless shell records at 1x only), CDP screencast,
the drawn cursor. `source/takes/` keeps only the frames the ad shows.
