# Liner Code ad: "Introducing Liner Code"

A slow launch film, told as if the app were new to everyone: no version number, no "new in". It
opens on "Introducing" and "Liner Code", then shows the app being used, **each part after its word
and a line saying what it is** ("Code.", "Design.", "Secure.", and "You can do it in Grok Bot"),
and ends on the name, "Now available." and the address. Code is shown close, the window moving in
slowly on what is happening. Design and Security are one unbroken take of the whole window being
operated (the pointer, the typing, the clicks), held still.

How it got here: `ads/room-0.3.6` (a laptop in a dark room) was judged not good enough, and the
owner asked for the look of the two ads cut to "Power Trip" (a card, a band of square dots that is
the song's spectrum, the whole app's window filmed live). The first cut in that look was fast, on
"Power Trip", with a word and a caption for each part; the owner then asked for it "a little slow",
on the slow song at a lower volume, showing how the UI looks "without text explaining", with live
sessions in it ("for example a Run permission on a session"), the model shown as Opus or Sonnet
rather than the Demo, and an "Introducing Liner Code" opening. Of that cut the owner said the Code
parts were good, but Design and Security looked "more like ppt instead of application demo", and
asked for fewer moves in and out "unless necessary"; so Design and Security were filmed again as
the app being used, and the ad no longer moves or mixes inside them. That was "good", with two
asks, which this cut answers: the Grok Bot part was ambiguous as a chat alone (say "you can do in
grok bot" and open the app first), and Liner Code's icon had changed (use the latest). Then the
owner pointed at the room ad's "Code." with its line and asked that such text not be removed, and
for the song at 40% of its level; so each part has its word and line again, on the card before its
window, and the song is 8 dB quieter.
**There is no whale**: the owner is drawing it anew and the app has it off by default.

## Video

`video/introducing-liner-code-16x9.mp4`: 79.8 s, 1920×1080, H.264, 60 fps, AAC 256 kb/s at
**−29 LUFS**, which is quiet on purpose: the owner asked for 40% of the level of the cut before
(−21 LUFS), and 40% is −8 dB (one argument in the command below). Stills from it are in `screenshots/`.
Two earlier cuts are kept as files only, their timelines written over by this one:
`video/introducing-liner-code-before-recut-16x9.mp4` (60.7 s; the slow cut whose Design and
Security parts were judged to look like slides) and `video/liner-code-now-available-fast-16x9.mp4`
(the fast cut on "Power Trip"). Both still show the old `//` mark.

The song sets the clock: a beat is 0.68212 s (87.96 a minute). The cut is one piece of the song:
a bar before the count for the opening, four bars of its build, the whole second drop, four quiet
bars and its four last, fuller ones, to the song's own end. Beat 0 is the build's first beat, so
the opening has beats below 0.

| Beats | Time | Song | What's on screen |
| --- | --- | --- | --- |
| −4–3 | 0.7–5.5 s | Build | "Introducing", then the ribbon mark and "Liner Code" come into focus, and go |
| 3–9 | 5.5–9.5 s | Build | **"Code."** "Every coding agent you already have, in pairs and in teams." |
| 9–16 | 9.5–14.3 s | Build | The window rises on Home as an ask is typed, and moves in on the message box |
| 16–28 | 14.3–22.5 s | **Drop** | Sent on the first kick. The session: the lead hands a brief to its sidekick, reads the diff back, one file changed |
| 28–44 | 22.5–33.4 s | | The sidebar, close: three sessions start and their rows say what each is doing; one asks "Run npm test?" in its row; **Run it** is pressed there on beat 38; it goes on and finishes |
| 44–48 | 33.4–36.4 s | | **"Design."** "A canvas your agents draw on." |
| 48–70 | 36.4–50.9 s | | **The whole window, held still.** From Home the name at the sidebar's foot opens the three faces; Design is chosen. "Design a home screen for the tide tables" is typed and sent; the agent draws the first frame, the canvas is drawn back and six more arrive; in on the desktop frame, and its big time is picked, which opens the inspector |
| 70–74 | 50.9–54.0 s | | **"Secure."** "They hunt the bugs. A second model double-checks." |
| 74–88 | 54.0–63.3 s | Quiet from 80 | The same take goes on: the name again, Security. The Overview's answer, **See the problem**, the problem's panel, **Fix it**, **Start the fix**, and the fix's own session gets to work |
| 88–93 | 63.3–67.0 s | Quiet | Set as the opening was: "You can do it in", the Grok Bot app's icon and "Grok Bot", and under them "Its own computer does the work. You watch and answer from your Mac." |
| 93–96 | 67.0–69.2 s | | The Grok Bot app opens: its whole window, a bot's chat on the left and the bot's card on the right. The ask goes into the message box |
| 96–104 | 69.2–74.4 s | Fuller | The bot's own computer running `liner run` until its ask waits for the Mac |
| 104–112 | 74.4–79.8 s | | The mark, "Liner Code", "Now available.", linercode.dev, "Free and open source, for Mac and Windows" |

## What to know about the pictures

- Every screen of Liner Code is the real 0.3.6 app (the `v0.3.6` tag, unpacked on its own, not the
  working tree, so nothing unreleased shows) on an isolated build that has only the Demo, the app's
  scripted agent.
- **The model's name and mark are a mockup.** The owner asked that the Demo not show and an actual
  model be named, so wherever the app showed "Demo" the footage shows "Opus 5.5" with Claude's
  mark. The filming script rewrote the page as it was filmed; every run is still the Demo's script,
  not a run of Opus. The sample project was renamed from "Sample project" to "tidewater" in that
  build for the same reason.
- **The mark is the slanted ribbon**, Liner Code's mark since 3 December 2026 (`site/public/brand`),
  with the L in the card's ink and the lane in the favicon's blue. The app in the footage is
  0.3.6 and shows only the name at the sidebar's foot, so the old `//` appears nowhere.
- **The Grok Bot icon is that app's own**, taken from the installed app's icon file
  (`source/grok-bot-icon.png`), and "Grok Bot" beside it is set in the ad's own type. The window
  that follows is a recording; **its arrival is the ad's**, the same rise every window here has.
  The app was not quit and opened again for the film: its main window lists the owner's other
  bots and account name, which stay out of the picture.
- **The Mac's three window buttons are drawn by the ad.** The takes are filmed in a browser, which
  has none; the app leaves room for them, and the ad draws them there.
- **Where the ad moves the window, and where it does not.** In the Code parts the window moves in,
  slowly, three times (on the message box, down the session, on the sidebar's rows); the sidebar
  take was filmed at three pixels to the point so it stays sharp at that size. From beat 44 the ad
  holds still: Design and Security show the whole window in one framing, and the two Grok Bot
  shots are each one framing (the chat window whole; the terminal whole). The moves in and out on the
  design canvas are the app's own zoom, made with the wheel while filming. Two parts mix into the
  next over 0.7 s: the session into the sidebar, and the chat into the terminal. Elsewhere a
  window leaves, the next part's word and line take the card, and its window rises after them;
  the words are gone before the window shows.
- **Design and Security are one take** (`faces`), 47 s as filmed, in a 1160 by 725 window, parted
  once in the film for Security's word (1 s of it, the pointer resting, is passed over there). Every
  step in it is the app's own: the face switch, the ask, the wheel zoom, the pick and its
  inspector, See the problem, Fix it, Start the fix. The fix is the Demo's: its session really
  starts and works, and the film leaves it while it is working (the Demo ends by saying it changed
  nothing, since its sample project has no such file). The line on the sheet before the fix that
  says the model is scripted is hidden while filming, as the other Demo wording is.
- **The asking row is real.** Three Demo sessions are started through the app's own calls while
  the take runs, one of them at "Asks first"; its row in the sidebar asks to run the tests, and the
  pointer presses Run it in the row.
- **The Grok Bot part is the real Grok Bot app**, recorded on the owner's Mac on 8 and 9 December
  2026, window by window with no pointer. Nothing in it is redrawn.
  - *The chat* is with a bot of the owner's, in the app's popped-out chat window, shown whole: the
    chat, and the bot's card beside it (its name, "Bot's computer", its voice). It shows no other
    bot and no account name. The bot's words above the message box are its own answer to a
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
  - The bot's computer's name (`grok-bot-vm-…`) can be read in the terminal.
  - Kept out of the picture on purpose: `liner start` and `liner status` (they print the Mac's
    Tailscale address), and the main window's list of bots and account name.
- Speeds, against how the takes were filmed: in Code the typing 1.1 times, the pair's run
  1.2 times, the sidebar 1.1 to 1.2. **The Design and Security take is played faster than filmed**,
  since the pointer was moved slowly on purpose and the agent's drawing takes 15 s: in Design the
  typing 1.25 times, the pointer's moves 1.4 to 2, the two wheel zooms 2.4 and 2.7, and the wait
  while six frames are drawn 3.9; Security 1.05 to 1.7. In the Grok Bot part the chat is 1 to 1.4
  times, with the 9 s between the ask's two halves passed over in a third of a second (each half
  arrives at once, as it was put in), and the bot's run is 1.1 to 2.1 times, with the 4 s wait
  before its verdict passed over in half a second. Clicks are real; the cursor is drawn
  into the page while filming, since a headless browser has none.
- Grok Bot is xAI's; Liner Code is not made or endorsed by them. Other computers is in
  beta in the app; the ad does not say so.

## The song

The owner's slow song (`ads/worry-0.2.9/source/song.mp3`), cut in one piece by
`source/tools/cut.py`: from 116.63 s for 79.8 s, which is five beats (a bar and one), then four
bars of the build, the second drop's sixteen bars, the four quiet bars after it and the song's
four last. A fade over the last 3.4 s and one fixed gain (−22.96 dB, to reach −29 LUFS). `source/song.wav` is that cut. It is somebody else's recording: X
can mute or take down a post with music it recognises, and a paid promotion needs the right to use
it.

## Post copy

**X** (under 280 characters, the link counted as 23):

> Introducing Liner Code.
>
> One desktop app for the coding agents you already have. They code in pairs, draw on a design canvas, hunt security bugs, and run on your Grok Bot's own computer while you answer from yours.
>
> Free and open source, for Mac and Windows.
>
> linercode.dev

Fine print, if the platform wants it: "Tool, model and bot names belong to their owners; Liner Code
isn't made or endorsed by any of them. Liner Code's screens show the app's built-in demo; the model
named in them is a mockup. The Grok Bot screens are a recording of that app."

## Making it again

`source/ad.js` is this ad: what happens on which beat. `source/engine.js` is the earlier ads'
engine with these changes: no whale, a window of 16 by 10, a take that can change pace on the way
(`pts`) and be shown closer (`view`), a window that arrives and leaves slowly (`fin`, `fout`), a
shot that mixes in over the one before (`mix`), the Mac's window buttons (`lights`), and beats
before the count for an opening (`lead` in `ad.html`).

The takes: `ask`, `live` (the sidebar) and `faces` (Design and Security) are this ad's own, filmed
by `source/rig` on the isolated 0.3.6 build (the `liner-ad-036` entry in `.claude/launch.json`; the
build and its data live in a scratch folder, so that entry needs setting up again before a
refilm). `bot-chat` and `bot-box` are the room ad's (`ads/room-0.3.6/source/rig/takes`; that README
says how they were filmed). `source/takes` keeps only the frames the film shows.

`faces` starts a real fix in the build, which changes what Security's Overview says the next time.
So copy the build's data folder first (with the build stopped) and put the copy back before each
refilm. The take checks one thing itself: now and then the build leaves the desktop frame half
drawn; it then prints RETRY and stops before Security is touched, and can simply be run again.

    cd source/rig
    MOCK=1 node takes.mjs ask            # Home, the ask, the pair's session (1040×650 at 2x)
    DPR=3 MOCK=1 node takes.mjs live     # the sidebar with three sessions and the ask in a row (at 3x)
    MOCK=1 node takes.mjs faces          # Design, then Security, in one go (1160×725 at 2x)
    cd ../..
    python3 source/tools/export.py       # the takes at 30 a second, and takes.js
    python3 source/tools/cut.py ../worry-0.2.9/source/song.mp3 source/song.wav -22.96
    python3 source/tools/spectrum.py ../worry-0.2.9/source/song.mp3 116.62728 79.80804 source/spec.js

Open `source/ad.html` in Chrome and click to play it against the song, or add `?b=38` to hold one
beat. To film it:

    node source/render.mjs video silent.mp4 60               # the whole film (or `60 0 1197` for a part)
    ffmpeg -i silent.mp4 -i source/song.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -movflags +faststart video/introducing-liner-code-16x9.mp4

Needs Google Chrome, ffmpeg and `site/node_modules/playwright-core`. Four parts filmed side by side
take about five minutes.
