# Icon sets for Liner Design

[Real provider results](./RESULTS.md) · [Compare all 27 drawings](./results.html) · [Production prompt and geometry validation](../../../contracts/src/icon-sets.ts)

The native feature now lives in Liner Design under **Icon sets**. The mockup and build prompt below record the earlier proposal. The production feature uses existing agent tools and local validation. The original prototype's example artwork is separate from the evaluated outputs.

[Open the offline mockup](./index.html) · [Desktop preview](./preview.png) · [18 editable SVGs](./coastal.zip) · [Implementation prompt](./BUILD.md)

A designer has a tide guide with twelve nautical icons. The next release needs a ferry, binoculars and a flag. Let them draw those three in the existing style, check a tiny version beside the originals, then put just the ferry into the station row. The other twelve drawings and every previously placed instance stay intact.

![Coastal in Liner Design with Lighthouse selected](./preview.png)

## Try the workflow

1. Open `index.html` directly. Choose **16 px**, then compare the three versions of **Lighthouse**. The simpler middle one drops the stripes and rays to keep its silhouette readable. Choose **Outline** to check that the shape survives without color.
2. Change the stroke or accent. The whole set changes together. The only object changed by choosing a version is the selected icon.
3. Press the arrow beside the prefilled request. Review three drawings at two sizes, then choose **Add 3 icons**. The additions are already selected for ZIP export. Checkboxes control the export group. The blue outline identifies the single icon in the inspector.
4. Choose **Place in frame**. The sample North Harbour row now holds an independent 24 px copy. Change the set color, try **Replace in frame**, then undo. **Set** returns to the family. Use **Copy JSX** to get a JSX element, or export plain SVG.
5. For an unscripted addition, enter “Add a harbour bell, a tide marker and a beach hut” and choose **Model brief**. Copy the generated instructions to a model of your choice, then paste the JSON back and choose **Preview reply**. [This hand-authored example](./sample-reply.json) works without an account. **Redraw** requests one version with the same ID.

The standalone file is an interactive proposal. It has no remote dependencies. Its sample generator matches a small vocabulary to hand-drawn paths. New sets start from three examples. The manual model handoff, path validation, style controls, version picker, SVG and JSX copying, and ZIP creation run locally. No project files are written. Reload resets the session. The frame is illustrative. The separate tests use the actual Liner HTML editor.

## Research and product decisions

On 17 December 2026 I read the [launch post and thread](https://x.com/QuiverAI/status/2132904801696391255), tried the [public composer](https://app.quiver.ai/), then inspected the [Icons workspace](https://app.quiver.ai/icons) and Sunday collection signed in. The sample opened read-only. No generation was submitted and no credits were spent. I did not benchmark Arrow against a coding model. Quiver describes its generation, version review, and integration options in its [launch article](https://quiver.ai/blog/introducing-arrow-2-5-and-icons).

| Observed or documented in Quiver | What to bring into Liner |
| --- | --- |
| The Icon set shortcut seeds a brief. Icons offers styles, reference uploads and prompt examples. | Open from the Design rail or panel +. Start with a short brief, or choose existing compatible SVGs in a drawn frame. Show which references will go to the model. |
| Selecting House moon opened an editor above the collection. Artwork, Outlines, Code and a grid were available. | Keep peers visible. Inspect one master at large scale and in a row of real pixel sizes. Reuse Liner’s panel and JSX converter. |
| Size and name controls were available. Stroke and color were disabled in the read-only sample. The article describes editable set styling and selective redraws. | Keep style separate from paths. Change it locally without another generation. Let a designer compare versions one icon at a time. |
| Checking House arrow exposed Download selected and Copy CLI command. | Distinguish focus from export selection. Preselect accepted additions. Hand off directly to the selected frame or copy SVG/JSX without requiring a new CLI. |

**The Liner-specific advantage is the last step.** Preview the actual target row with the same CSS, theme and neighbors it will have after placement. A recognisable 56 px compass can lose its needle at 16 px. Show the designer both before any write.

## Accuracy and scope

Start with a 24-unit outline and an optional flat accent. This covers interface glyphs whose line weight must be adjustable. Keep a stable set style and two or three approved references across batches. Have the agent supply only geometry. Let Liner compute all styling, file names and serialization. A user can swap models without rebuilding the collection.

For a fresh family, generate three representative subjects first, including the hardest silhouette. Ask the designer to approve one direction before expanding. For larger requests, carry the same approved anchors into every batch. Send only missing or rejected subjects back for correction. A whole-set recolor, stroke change or preview resize takes zero model calls.

The output checker tests structure and bounds. It cannot determine whether a drawing clearly means “harbour” or feels balanced. Inspect at 16, 20, 24 and 32 px on both themes and in the selected row. Reject ambiguous silhouettes, collapsed gaps, inaccurate subjects and unintended weight changes. The mockup uses fixed dark ink on a light background. Production needs contrast checks, a selectable ink token and a deliberate dark-theme preview.

Defer automatic vectorization of photos, arbitrary SVG editing, node handles, gradients, live-linked updates, public libraries and service-specific integrations. Existing filled outlines, including Phosphor’s, do not become editable strokes by setting stroke width. Ask for a compatible reference or begin a fresh family. Do not imply that a general model reproduces Arrow’s quality.

## Evidence

Run `node --test docs/research/icon-sets/prototype.test.mjs` from the checkout. The tests exercise the exact path validator and archive writer used in the mockup, plus Liner’s real `stamp`, `outline` and `applyOps`. A stored drawing survives insertion and replacement as one SVG layer. Undo restores both earlier documents exactly. The 18-file [sample archive](./coastal.zip) contains 12 initial icons, three scripted additions and three JSON examples. Each file has its own 24-unit viewBox.

The artwork is original to this prototype. Interface controls use the project’s Phosphor icons, with the MIT notice embedded in the HTML. Foreshore is sample content. The [build handoff](./BUILD.md) specifies production boundaries and acceptance tests.
