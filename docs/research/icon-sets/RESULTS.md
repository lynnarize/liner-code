# Icon sets in Liner Design

**For this coastal set I would keep GPT-6.3 Astra's first six icons.** At small sizes the separate hull, lantern, curved anchor arms and round binocular lenses make the subjects easier to distinguish. Sonnet 5.5 is a good choice for quick drafts. The selected design model remains the default when available.

[Compare the 27 outputs in a browser](./results.html) · Download SVGs from [Astra](./codex_gpt-6.3-astra.zip), [Sonnet](./claude_claude-sonnet-5-5.zip) or [Luna](./codex_gpt-6-luna.zip). Each archive includes three repeat drawings with a `-repeat` suffix.

![All nine drawings per model at 78 px and 16 px](./results.png)

## What was tested

Nine real calls through the production `icons.draw` handler in an isolated local design. Two models ran via Codex CLI and one via Claude Code. No Quiver credentials or image API were used. Each model made three batches of three. All nine replies passed on the first attempt. Each supplied the requested ordered IDs, valid paths, distinct outlines within each batch, and nonempty accent geometry. No geometric corrections or curated retries were made beyond the production parser's command normalization.

1. Draw a sailboat, lighthouse and anchor from a written brief on a 24-unit grid.
2. Draw a ferry, binoculars and flag using that model's first three icons as pinned examples.
3. Repeat step 2 with the exact same inputs, without showing the first attempt.

All calls used the same navy ink, blue accent, 1.5-unit stroke and round ends. The guidance was “Nautical wayfinding for a tide guide. Bold simple silhouettes. Use a small sky blue accent in every icon.” The [saved inputs and normalized paths](./runs/) include elapsed milliseconds. The native [prompt and renderer](../../../contracts/src/icon-sets.ts) keep styling and SVG markup under app control.

## Results

| Model | Clear subjects in my review | Repeat overlap ↑ | Area variation ↓ | Mean time per 3 |
| --- | ---: | ---: | ---: | ---: |
| GPT-6.3 Astra | 9/9 | 63.2% | 15.9% | 19.0 s |
| Claude Sonnet 5.5 | 7/9 | 56.2% | 13.2% | 4.3 s |
| GPT-6 Luna | 6/9 | 51.0% | 23.1% | 9.9 s |

**Subject accuracy.** I reviewed the enlarged and 16 px renderings with the requested labels visible. I counted a drawing as clear if its silhouette and distinguishing parts were readable without relying on the accent. A generic ship or passenger boat counts for ferry. I marked ambiguous shapes down. This is a qualitative assessment by one reviewer with known labels. A blind recognition rate would require independent reviewers.

- **Astra** retained the most distinct structural details across sizes. Both ferries have a cabin and a pointed bow. Both binoculars have clear lenses. The blue fill moves from the ferry hull to the windows in the repeat, and the flag loses its base.
- **Sonnet** used consistent, restrained silhouettes. Both binoculars could be two bottles at 16 px. The flag and anchor held up well. Both ferries read as boats, though the second loses the portholes.
- **Luna** produced recognizable sails, anchors and flags. Both ferries read as abstract badges above waves, and the second binoculars resemble an M. Small patches of blue disappear behind the dark strokes, especially in the lighthouse and anchor.

**Repeat overlap.** Render each icon as a binary foreground mask at 192 × 192 with an alpha threshold of 128, including stroke and accent. Average intersection divided by union across the three repeat pairs. A higher value means closer geometry at the same position. Shifting a good drawing by one unit can lower this number considerably. This measure does not score meaning or accent color.

**Area variation.** Population standard deviation of the foreground pixel counts divided by their mean across the first six subjects. This is one indicator of visual density. The app itself fixes stroke and palette. The model chooses the area, spacing, silhouette, detail and placement of color. These measurements cover only six distinct subjects and one repeat per addition. Reference images differ between models, so this measures each complete workflow. It does not isolate the effect of adding references or establish a general model ranking.

## Using the feature

Open **Icon sets** in the canvas toolbar or **+ → Icons** in the panel. Start with three examples, inspect the 16 px samples, then keep the clearest ones. Unchecked subjects stay in the composer for another try. An advisory warns when the accent has less than two pixel-equivalents of visible area at 16 px, is missing, or matches the stroke color. It does not estimate color contrast or recognize subjects. Pin versions that define the family. Redraw keeps the previous version available. Changing the set style and exporting do not call a model.

Select a drawn frame, container or SVG before previewing an insertion or replacement. Preview pauses scripts. Placement writes an independent SVG with undo. Later style edits affect the set only. Live frames are excluded. Import supports simple absolute paths on a 24 × 24 viewBox. Limits are twelve names per call, three pinned examples, twelve versions per icon, 120 icons per set and 2 MiB per file. Drafts are temporary until kept.

Implementation entry points are the [React workspace](../../../ui/src/app/design/IconSets.tsx), [engine handlers](../../../engine/src/icon-sets.ts), [validation and prompt](../../../contracts/src/icon-sets.ts) and [production tests](../../../engine/test/icon-sets.test.ts).

## Verification and reproduction

The app smoke test separately generated whale, shell and sunset through Claude Code with three Astra references. All three saved and survived reload. The shell looked closer to a jellyfish. These additional drawings and manual fixtures are excluded from the controlled comparison. I also exercised version selection, style saving, placement into a test frame, selective acceptance, the accent warning, redraw history, undo, narrow layout and reopening the last set. A transient dock error during development hot reload did not recur in the reloaded canvas.

Run `node docs/research/icon-sets/compare.mjs` from the checkout to verify the stored runs and regenerate the HTML and ZIP files offline. Open the HTML to calculate the metrics locally. The PNG is a static capture. Real calls are opt-in, use signed-in tools and incur normal usage.

```sh
node docs/research/icon-sets/evaluate.mjs codex:gpt-6-luna codex:gpt-6.3-astra claude:claude-sonnet-5-5
node docs/research/icon-sets/evaluate.mjs --repeat codex:gpt-6-luna codex:gpt-6.3-astra claude:claude-sonnet-5-5
```

Each command writes to a fresh temporary folder and prints its path. By default the repeat uses the archived starter examples in `runs/`. To repeat a fresh experiment, replace the matching starter files in a working copy of `runs/` with the first command's output before using `--repeat`.

Type checking and the production UI build passed. Vite warned about large chunks. The targeted regression run passed 201 tests including the Electron panel checks, the earlier prototype tests, and the new production tests. Other model adapters, a packaged desktop installation and independent blind recognition testing were outside this run.
