# Liner Code ad: "In focus"

A short product film in the manner of a film the owner pointed to: the app lies on a tilted plane and is seen low and
close through a lens with a shallow depth of field, its sheets and pop-ups stand apart in depth with a thin lit edge,
the lens drifts slowly, and each shot holds one thing that happens in the app. Only the manner is taken. Every picture
is Liner Code itself.

Unlike the earlier ads there are **no titles, no captions and no pointer**, as in the film it follows, and the sound is
not the owner's song but a quiet piece written for this cut. Both are easy to change.

It shows the app as it is on the working tree after 0.3.7 (`73eba4d` on `sidebar-as-drawn`), and each shot is one of
the things that changed since the `v0.3.7` tag.

## Video

`video/in-focus-16x9.mp4`: 53.1 s, 1920×1080, H.264, 60 fps, AAC 256 kb/s at **−27 LUFS**. Nine stills from it are in
`screenshots/`.

The sound sets the clock: 70 BPM, a beat is 0.857 s, and every cut is on a beat.

| Beats | Time | What's on screen | What is new since 0.3.7 |
| --- | --- | --- | --- |
| 0–6 | 0–5.1 s | The sidebar, its rows arriving one at a time: New chat, The Wall, a project, a session that asks "Run npm test?" | The sidebar drawn closer, the state mark beside its line |
| 6–13 | 5.1–11.1 s | The Pull request tab's Overview. A finding of the Reviewer is pressed and the lines of code it is about lift out of the sheet. | The Overview, and findings that open to their code |
| 13–20 | 11.1–17.1 s | The Inbox. A pull request is picked and opens beside the list, then an issue. | The Inbox, which shows a pull request or an issue as the Overview does |
| 20–28 | 17.1–24.0 s | The whole window as three sheets, one above the other: the sidebar, the chat with a turn running, the pull request. | The rounder, lit look |
| 28–35 | 24.0–30.0 s | Liner Security's Problems: a card for each severity, the worst one pressed, and it opens beside the list. | The Problems page: the answer first, a card for each severity, a problem that reads like the Inbox's detail |
| 35–42 | 30.0–36.0 s | The usage ring at the sidebar's foot is pressed and "Usage and cost" lifts over the sidebar. | The ring, and its limits grouped by tool on solid bars |
| 42–52 | 36.0–44.6 s | An ask is typed in the message box and sent. Stop counts the turn's time, the plan is ticked off, the answer arrives. | Stop shows how long the turn has run; the chat reads a size larger |
| 52–62 | 44.6–53.1 s | The ribbon mark and "Liner Code" on black, then black. | |

## What to know about the pictures

- Every screen is the real app, filmed live on an isolated build of the working tree that has only the Demo, the app's
  scripted agent, on its sample project. The app and its code were not changed for the film.
- **The model's name and mark are a mockup**, as in the earlier ads: wherever the app showed "Demo" the footage shows
  "Opus 5.5" with Claude's mark. The filming script rewrote the page as it was filmed. Every run is the Demo's script.
- **Names are dressed in the same way**: "Sample project" reads "tidewater", the sample's repository owner reads
  "tidewater-labs", and the home folder reads `~/Code`.
- **Two projects are made up**, `harbour-api` and `lighthouse`, so the sidebar is not one project long. Their sessions
  are real Demo runs.
- **The Reviewer's read is made up.** The fix session is a copy of a real Demo run with one Reviewer read added to it
  (GPT-5.5, one blocker at `src/tides.js:7–8`, two notes). No second model read anything.
- **The pull request tab's state is staged.** The isolated build has no `gh`, so in the "finding" and "layers" takes
  the page answers the engine's `pr.status` itself: `gh` ready, the branch `liner/tide-after-midnight`, no pull request
  yet.
- **The usage figures are made up**, in the page only (`source/rig/fake-ring.json`): Claude Code Max 62% and 38%,
  Codex Plus 21% and 54%, OpenCode Go 47%, $3.20 today, $41.75 this month.
- **The Inbox's pull requests and issues** are the Demo's own sample data.
- **Two takes are sped up**: the Inbox by about 1.12 and the typed ask by about 1.28. The rest play at their own speed.
- **The depth is made in the cut, not in the app.** The app is flat. The film cuts each sheet, card and pop-up out of
  the filmed frame and lifts it; where a lifted piece left a hole, the hole shows the frame from before the piece
  appeared, or the sheet's own colour.

## How it is made

Nothing here is tracked by git. Lengths in the cut are the app's points (a 1280 by 800 window).

1. **The sound.** `python3 source/sound.py` writes `source/song.wav`: a drone, a pad over four chords and a two-tick
   pulse, set to −27 LUFS. Its `CUTS` are the beats the shots change on.
2. **The takes.** The build is the `liner-ad-038` entry in `.claude/launch.json` (the app on :5738, the engine on
   :7738, a throwaway home, a PATH with no agent tools on it). With it running:
   `MOCK=1 DPR=3 node source/rig/takes.mjs <name>` films one take (`rows`, `finding`, `inbox`, `layers`, `problems`,
   `ring`, `turn`) at three times the window's size, with the pointer hidden and its path, the marks (the moment of a
   press, of an opening) and the rectangles of the pieces written beside the frames.
3. **The export.** `RAW=<folder of raw takes> python3 source/tools/export.py` resamples each take to a steady 30
   pictures a second in `source/takes/<name>/` and writes `source/takes.js`.
4. **The cut.** `source/cut.js` is the whole film: for each shot, which take, which beats, which pieces are lifted and
   how far, and where the lens is and what it holds in focus. `source/film.js` draws it with three.js: sheets cut from
   the frame, a light, soft shadows, and a depth of field made from the picture's own depth.
5. **The render.** `cd source && ./render-all.sh in-focus-16x9` renders the page frame by frame in four parts, joins
   them and lays the sound under them. It takes under three minutes. `node still.mjs "ad.html" out.png 9.2,33.5` gives
   single frames while tuning.

## Not checked

The film was checked on stills from every shot and on contact sheets of the whole of it. It was not listened to (the
level and the shape of the sound were measured), and fine text was not watched at full size in motion for shimmer.

## Post

> Liner Code, in focus. A pull request whose findings open to their code, an Inbox for what needs you, problems in
> plain words, and what your plans have left. Free and open source, for the agent tools you already have.
> linercode.dev
