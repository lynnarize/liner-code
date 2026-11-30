# Liner Code ads: Auto and Creator mode (X and Reddit)

The third set, for 0.2.0. It has two parts: spending less with **Auto**, and making Liner Code
into what you need with **Creator mode**. Its form: a light page, big type that comes into focus word by word, a stacked "Creator mode"
transition, then the product with captions beside it.

**These are drawings, not captures.** The earlier sets were filmed from the real app with
scripted agents. That rig is gone, so this one is drawn in HTML from the app's own fonts
(Instrument Sans, Geist Mono), colors and Creator tint, matched against the 0.2.0 dev build's
Home, mode picker and setup screens. The wording on screen comes from the app where it exists
(the three modes, "Each message gets the least work likely to do it well", the Creator mode
menu, the add-on steps "Read the add-on guide" and "Checked it in a sealed frame"). The add-on
card, the Notes app and the Add-ons rows are simplified to read at video size.

**What's measured and what isn't:**

- **70%** is real: in our own usage log, the frontier lead was 70% of all spend, including
  answering "hello".
- **The cost test numbers** ($0.84 for Solo on Opus 5.5, $0.19 for Auto, the times) are
  illustrative, not a run. The cost test itself is real (Settings › Agentic features › Test it
  for real). Swap in a real run's numbers before you put money behind the ad, or keep the
  caption as it is ("Run one task each way… on your own code"), which doesn't claim a number.
- Turn times ("fixed it in 4s", "refined it in 24s") are made up to look like a day's work.

## Video

`video/liner-code-ad-16x9.mp4`: 61.5 s, 1920×1080, H.264, 30 fps, with sound (AAC 192 kb/s,
−14 LUFS, the level X and Reddit play at). Both feeds autoplay muted, so the type still carries
it on its own.

**The sound is ours.** `source/sound.py` composes it, so there's nothing to license: a soft pad
in F major (Fmaj9, Am7, Dm9, B♭maj9) at 96 BPM, plucks, a quiet kick and hats under Auto, a snare
added under Creator mode, a riser and a low hit as "Creator mode" settles, and a bell chord on
the end card. UI sounds follow the picture: keys while a message is typed, a blip when it's
sent, a tick as 70% counts up, a chime on Verified, Cheapest and Added, mouse presses on the
cursor's clicks, and a soft whoosh at each scene change.

| Time | What's on screen |
| --- | --- |
| 0–4 s | "Spend less. Make more." |
| 4–10 s | "We read our own usage log." 70% "of the bill was the frontier model." "Even when we said hello." |
| 10–12.5 s | "Meet Auto." Each message gets the least work likely to do it well. |
| 12.5–27 s | A session on Auto: a typo to DeepSeek V4.1 Flash alone; a test written by GPT-6-Luna and checked by Opus 5.5; a refactor drafted by DeepSeek and refined by Opus 5.5 |
| 27–33 s | The cost test card: Solo on Opus 5.5 against Auto, Auto marked Cheapest. "Don't take our word for it." |
| 33–37 s | "Bring any model." Claude Code, Codex, OpenCode, Hermes, DeepSeek, Kimi, GLM, Qwen and the rest |
| 37–40.5 s | "Creator mode" stacked, settling on "Creator mode." |
| 40.5–53 s | Home: pick Creator mode, ask for a notes app. The agent makes it, the card shows what it can touch, Add, then Notes opens from the sidebar and the writing starts |
| 53–57 s | The Add-ons page: Notes, a Linear connection, a TODOs panel, a tide chart |
| 57–61.5 s | End card: "Spend less. Make more.", Auto and Creator mode, the GitHub link |

### The Creator mode cut

`video/liner-code-creator-16x9.mp4`: 24 s, the same size and sound, with Creator mode alone.
It opens on the stacked "Creator mode" rows already moving, so its first frame (the thumbnail on
X) isn't blank, and its sound opens on a low hit instead of the riser.

| Time | What's on screen |
| --- | --- |
| 0–1.6 s | "Creator mode" stacked, the middle row purple; the others leave and it grows into "Creator mode." |
| 1.6–3 s | "Liner Code, made into what you need." |
| 3–15.6 s | Home: pick Creator mode, ask for a notes app. The agent makes it, the card shows what it can touch, Add, then Notes opens from the sidebar and the writing starts |
| 15.6–19.6 s | The Add-ons page: Notes, a Linear connection, a TODOs panel, a tide chart |
| 19.6–24 s | End card: "What will you make?", Creator mode, the GitHub link |

## Screenshots

Seven stills from the video at 3840×2160, in `screenshots/png` and `screenshots/jpg`:

| File | Use |
| --- | --- |
| `usage-log` | The hook: 70%, "Even when we said hello." |
| `auto` | Auto's three messages, each to a different model |
| `cost-test` | Solo against Auto, Auto marked Cheapest |
| `creator-card` | The add-on card, with what it can and can't touch, and Add |
| `creator-app` | The Notes app, made in Creator mode, open from the sidebar |
| `addons` | The Add-ons page with four add-ons |
| `end` | The end card |

For an X thread: `auto`, `cost-test`, `creator-card`, `addons`.

## Post copy

**X** (277 characters, the link counted as 23):

> Spend less. Make more.
>
> Auto: cheaper models draft, the frontier model refines only where it counts.
>
> Creator mode: a prompt becomes a connection, a panel or an app in Liner Code. Nothing's added until you say yes.
>
> Liner Code 0.2, free and open source: github.com/lynnarize/liner-code

**X, shorter** (259):

> Your models. Your bill. Your app.
>
> Meet Auto and Creator mode in Liner Code 0.2.
>
> Spend less with a cheaper model on the easy parts, and make Liner Code into what you need, from a notes app to a Linear connection.
>
> What will you make?
>
> github.com/lynnarize/liner-code

**X, for the Creator mode cut** (277):

> Liner Code, made into what you need.
>
> Meet Creator mode in Liner Code 0.2: ask for a connection, a panel or a whole app, and an agent builds it into Liner Code. A card shows what it can touch, and nothing's added until you say yes.
>
> What will you make?
>
> github.com/lynnarize/liner-code

One line per image, for a thread:

- `auto`: A typo goes to DeepSeek alone. A new test gets GPT-6-Luna and an Opus check. A refactor: DeepSeek drafts, Opus refines.
- `cost-test`: Don't take our word for it. The cost test runs one task each way from the same commit, on your code.
- `creator-card`: Ask for what Liner Code doesn't have. It shows what the add-on can touch, and adds nothing until you say yes.
- `addons`: Connections, panels and apps, each in a sealed frame, with every version kept.

**Reddit** (headline, then body):

> Liner Code 0.2: route easy messages to cheaper models, and build your own add-ons with Creator mode

> We read our own usage log: 70% of the bill was the frontier model, even for "hello". Auto gives
> each message the least work likely to do it well: a quick model alone for a typo, a cheaper
> model checked by another maker for a test, and the frontier model only to refine the hard
> parts. The cost test runs one task each way on your own code, so you can see the difference.
>
> Creator mode turns a prompt into an add-on: a connection (an MCP server), a panel in the right
> dock, or a full app on a page of its own. A card shows what it can touch before it's added,
> it runs in a sealed frame, and every version is kept. It drives the Claude Code, Codex,
> OpenCode and Hermes you already have, or DeepSeek, Kimi, GLM and others through API keys:
> no server, no telemetry. Free and open source, alpha, for Mac and Windows.

Call to action: Download (or Learn more), linking to https://github.com/lynnarize/liner-code.

Fine print, if the platform wants it for the tool names: "Tool and model names belong to their
owners; Liner Code isn't made or endorsed by any of them. Costs shown are illustrative."

## Making it again

`source/ad.html` is the whole ad: one page whose every frame is a function of time. Open it in
Chrome to watch it loop, add `?t=26.5` to hold one moment, or `?cut=creator` for the Creator
mode cut (its `?t=` counts from the cut's start). `source/render.mjs` films it frame
by frame (needs `playwright-core`, Google Chrome and ffmpeg):

    node source/render.mjs video video/silent.mp4 30
    node source/render.mjs video video/creator-silent.mp4 30 --cut creator
    node source/render.mjs stills screenshots/png 26.6 48.3

Then make the sound and put it in (needs numpy and scipy). The times in `sound.py` follow
`ad.html`'s timeline, so a change to one goes in the other:

    python3 source/sound.py soundtrack.wav
    python3 source/sound.py creator.wav --cut creator
    ffmpeg -i video/silent.mp4 -i soundtrack.wav -map 0:v -map 1:a -c:v copy \
      -af "loudnorm=I=-14:TP=-2:LRA=11,alimiter=limit=0.8:level=false" -c:a aac -b:a 192k -shortest -movflags +faststart \
      video/liner-code-ad-16x9.mp4
