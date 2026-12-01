# Liner Code ad: "Give them one app"

The whole app, to someone who has never seen it. Not a release: no version, no "new in".

It is in the same look as `ads/power-trip-0.3.2` (a card, big type, a band of square dots that is
the song's spectrum, words that come into focus and leave in squares) and cut to the same song,
but told another way. The first ad lists what 0.3.2 added beside a drawn sidebar. This one starts
with the trouble, in words, and answers it with the app itself, filmed live:

1. **You already have the agents.** Seven tools arrive, one a beat.
2. **Each in a terminal of its own.** Seven terminals pile up.
3. **Give them one app.**
4. On the drop, one word every eight beats, the word alone for a beat and a half and then the
   whole window doing it: **Ask. Team up. Review. Watch. Design. Secure.**
5. **Yours.** The looks, one a beat, and Home's whale.
6. **Free. Open source. Mac. Windows.** Then the name, the one line and the address.

## Video

`video/liner-code-one-app-power-trip-16x9.mp4`: 49.7 s, 1920×1080, H.264, 60 fps, AAC 256 kb/s at
−14 LUFS. It is cut from a later part of the song than the first ad: it starts one beat before the
song's bar 56 (100.021 s in), so beats 0 to 32 are the eight quiet bars, the long drop starts on
beat 32, its last bar (beats 92 to 96) has no kick, and the name comes as the drop falls away.

| Beats | Time | Song | What's on screen |
| --- | --- | --- | --- |
| 0–16 | 0.4–7.6 s | Quiet | "You already have the agents." Then Claude Code, Codex, OpenCode, Hermes, Antigravity, Cursor, Grok Build, one a beat |
| 16–24 | 7.6–11.2 s | Quiet | "Each in a terminal of its own." Seven terminals, two a beat |
| 24–32 | 11.2–14.8 s | Quiet | "Give them one app." |
| 32–40 | 14.8–18.4 s | **Drop** | "Ask." An ask typed on Home under the whale, sent on beat 36; a lead hands it to its sidekick |
| 40–48 | 18.4–21.9 s | | "Team up." A Teamwork session: a coordinator, a writer, a reader, an auditor |
| 48–56 | 21.9–25.5 s | | "Review." The Changes panel opens on the diff; the cursor goes to Commit |
| 56–64 | 25.5–29.1 s | | "Watch." The Wall; "Run it" is pressed on beat 59 and the tile works |
| 64–72 | 29.1–32.7 s | | "Design." Liner Design; the agent draws seven frames |
| 72–80 | 32.7–36.3 s | | "Secure." Liner Security; Findings, then a finding and its second look |
| 80–88 | 36.3–39.9 s | | "Yours." Light, a VS Code theme, one of your own, the whale |
| 88–96 | 39.9–43.4 s | Last bar has no kick | "Free." "Open source." "Mac. Windows." |
| 96–110 | 43.4–49.7 s | The drop falls away | The `//` mark, "Liner Code", "One desktop app for the coding agents you already have.", linercode.dev |

## What to know about the pictures

- Every window is the real 0.3.2 app on an isolated build that has only the Demo, the app's
  scripted agent, on its sample project.
- **The model's name and mark are a mockup, at the owner's ask.** Wherever the app showed "Demo" or
  the Demo's mark (the model chip, the session header, the sidebar's rows, the Wall's tiles, the
  Teamwork card), the footage shows "Opus 5.5" with Claude's mark. The filming script rewrote the
  page as it was filmed; the app and its data were not changed, and every run is still the Demo's
  script, not Opus. The line the app prints about the Demo's effort is left out for the same reason.
- In Security the tick box that shows in a finding's margin when you point at its row is hidden.
  With a finding open the list is narrow and the box lands on the severity dot; that is the real
  app, and it is not fixed there.
- The takes play faster than they were filmed: the ask 2.2 times, the team 2, the changes 2, the
  Wall 2.4, the drawing 5.5, the scan 2.6. Typing and clicks are real; the cursor is drawn into the
  page while filming, since a headless browser has none.
- The seven terminals are drawn. The commands in them are the tools' own (`claude`, `codex`,
  `opencode`, `hermes`, `cursor-agent`, `grok`, `agy`).
- The theme colourings after Light are examples of a brought-in VS Code theme and one of your
  own; they are not themes that ship.
- Cursor, Grok Build and Antigravity are in beta in the app; the ad does not say so.

## The song

The owner's file, `ads/power-trip-0.3.2/source/song.mp3`, used as it is from 100.021 s for
49.7 s, with a fade over the last 2.7 s and one fixed gain (−6.1 dB, to reach −14 LUFS). It is
somebody else's recording: X can mute or take down a post with music it recognises, and a paid
promotion needs the right to use it.

## Post copy

**X** (under 280 characters, the link counted as 23):

> You already have the agents. Each in a terminal of its own.
>
> Give them one app: ask, team up, review, watch, design, secure. Claude Code, Codex, OpenCode, Hermes and more, on your own accounts.
>
> Free and open source, for Mac and Windows.
>
> linercode.dev

Fine print, if the platform wants it: "Tool and model names belong to their owners; Liner Code
isn't made or endorsed by any of them. The screens show the app's built-in demo; the model named in them is a mockup."

## Making it again

`source/ad.js` is this ad: what happens on which beat. The engine, the styles, the icons and marks,
the whale and the song are the first ad's and are read from `../power-trip-0.3.2/source`, so keep
the two folders side by side. Two things are this ad's own. The takes (`source/takes`,
`source/takes.js`) are the same six filmed again with the Demo shown as Opus 5.5: in the first ad's
`source/rig`, run each take with `MOCK=1` (`MOCK=1 node takes.mjs ask`, and so on), then
`OUT=<this ad's source folder> python3 export.py`. And `source/spec.js`, the band for this part of
the song:

    python3 ../power-trip-0.3.2/source/tools/spectrum.py ../power-trip-0.3.2/source/song.mp3 100.0212 49.7015 source/spec.js

Open `source/ad.html` in Chrome and click to play it against the song, or add `?b=52` to hold one
beat. To film it:

    node source/render.mjs video silent.mp4 60
    ffmpeg -i ../power-trip-0.3.2/source/song.mp3 -af "atrim=start=100.0212:duration=49.7015,asetpts=PTS-STARTPTS,afade=t=in:d=0.04,afade=t=out:st=47.0:d=2.7,volume=-6.1dB" -ar 48000 song.wav
    ffmpeg -i silent.mp4 -i song.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -shortest -movflags +faststart video/liner-code-one-app-power-trip-16x9.mp4

The first ad's README says how the takes were filmed and how to film them again.
