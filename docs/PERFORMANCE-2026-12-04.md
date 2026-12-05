# Liner Code speed and weight, 4 December 2026

Measured on this Mac, quiet, against the installed 0.3.5 and a build of branch `ui-polish` (`build/Liner Code.app`, not
installed), both from the same copied Demo home of 23 sessions. Warm launches; the first launch of a freshly signed app
(2.2 s) is macOS checking it, not the app.

## Before and after

| | 0.3.5 | ui-polish | Change |
|---|---|---|---|
| Window on screen | 261–279 ms | 261–277 ms | same |
| Session rows painted | 484–509 ms | 477–495 ms | about −15 ms, near noise |
| Memory after 9 s (all processes) | 331–369 MB | 331–364 MB | same |
| Idle on Home, focused | 8.0% CPU | 7.0% CPU | −1 point |
| Idle on Home, another app in front | 5.1% CPU | 0.2% CPU | −96% |
| First JS loaded | 1,504 KB | 1,347 KB | −11% (unused icon weights dropped) |
| First CSS loaded | 462 KB | 464 KB | same |
| Restyled elements per streamed line | 107–270 | about 75 | `:has()` on the thread replaced |
| Session switch, ⌘K, Settings, Home | 41–84 ms | 38–80 ms | within noise |

For reference, the peer desktop agent app measured the same way earlier: window about 490 ms, UI about 1.2 s, about
880 MB. Liner already started faster and lighter; it still does.

## What was done

- The whale on Home draws one still frame and stops while the window is in the background or hidden (0 fps), and its
  calm area under the words is drawn by its own loop instead of a CSS mask on a moving canvas.
- The engine starts before Electron is ready, so its own start runs beside Electron's. Measured gain is small (about
  15 ms): Electron's own start and the keychain read, which the engine must wait for, take about as long as the engine.
- Phosphor's unused weights (thin, light, duotone) are dropped at build time.
- The thread no longer uses `:has()` to know a card is pinned; streaming an answer stops restyling the chat.
- Pull requests and Issues are fetched at idle with Settings, so their first open doesn't wait.

## Where the time still goes

- Launch, about 480 ms to rows: Electron ready (about 190 ms), the keychain read and the engine's ready line, then the
  page: HTML, 1.35 MB of JS parsed, `state.get`, first paint (about 140 ms).
- Focused Home: each frame's fixed cost (canvas commit, compositing, GPU present). A build that draws no dots costs the
  same, so only fewer frames would lower it, and that changes how the whale moves.
- Memory: Chromium's processes. The engine is a small share.

## Rewrite plan: no Rust, no rewrite

A rewrite of the engine in Rust (or the shell in Tauri/GPUI) would not buy what you'd feel:

- The engine starts in about 125 ms and sits at 0% idle; it is not on the slow path.
- Memory is Chromium's, and any web UI pays it. Tauri's WebKit view would save memory but cost the Mac addon, the
  panel's network rules, the browser panel and Windows parity, a months-long port with real risk.
- Interactions already land in 40–80 ms, under one 60 Hz frame budget for most.

Levers left, in order of value for the effort (none built; each needs a measurement before and after):

1. **Code cache for the app's JS.** Electron can keep V8's compiled code between launches; the page then skips most of
   parsing 1.35 MB. Expected 30–60 ms off launch. Small, contained in `desktop/src`.
2. **Split `app.css`** (464 KB, about 4,750 rules) so Design, Security, Settings and the panel load their own rules.
   Cuts style work on every session switch (10–14 ms of each). Medium: move rule blocks into per-face files.
3. **Keychain read earlier or cached** for the engine's keys, if the security model allows (it must stay sealed).
   Possibly 20–40 ms off launch. Needs a security read first.
4. **Selector clean-up**: the `::highlight()` rules in `models.css` are tried on every element (about 9% of selector
   time); rules ending in `> *` and `+ *`. Small wins on every switch.
5. **The whale's frame rate while focused**: 24 fps now. 20 fps would save about a fifth of its cost, with slightly
   slower motion. A design call, not a code one.
