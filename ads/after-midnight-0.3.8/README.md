# After Midnight · Liner Code v0.3.8

Two 16:9 product ads with original music. Both are H.264 MP4, 1920 × 1080 at 24 fps, Rec. 709, with stereo AAC at 48 kHz. Both end on the Liner Code mark and linercode.dev.

- [Full film, 53.625 seconds](video/Liner-Code-v0.3.8-After-Midnight.mp4) follows the supplied reference's shot lengths and holds on black for the last 3.54 seconds while the music fades.
- [Short ad, 15 seconds](video/Liner-Code-v0.3.8-After-Midnight-15s.mp4) follows one request from chat through a review finding to an inline question. It ends with three seconds of branding.
- [Eight stills](stills/) follow the order of the full film.

## Full film

| First frame | Seconds | Action |
| --- | ---: | --- |
| 0 | 0.00 | Light moves from the ribbon mark down a strip of app icons. |
| 124 | 5.17 | A review finding opens on lines 7 and 8 of the tide lookup. |
| 206 | 8.58 | Inbox moves from a pull request to a related issue, then to the midnight fix. |
| 388 | 16.17 | Focus travels from the sidebar to chat and across to the pull request. |
| 539 | 22.46 | The usage ring opens to plan limits and costs. |
| 720 | 30.00 | The permissions menu opens above Auto. |
| 866 | 36.08 | A question appears on line 6 of the diff. |
| 1077 | 44.88 | Liner Code and linercode.dev. |
| 1202 | 50.08 | Black with a musical tail. |

## What was filmed

The UI came from checkout 8584973. The running demo engine reported version 0.3.8. Chrome rendered the app in its Mac layout in an isolated profile at four pixels per point. The built-in Demo ran the sample tide project. The Inbox uses its example issues and pull requests. The review attributed to a model, branch status, usage figures and extra project names are staged examples. No external model performed the review. No private projects or account figures were used.

The icon strip is a title graphic. Depth, focus changes, panel movement, bar fills, hover lighting and typing are animated for the film. The original score uses synthesized sounds. No frames or audio from the reference are in the exports.

## Re-render

From this folder, run the following in the same checkout with Node, the site's Playwright installation, Chrome, Python with NumPy and SciPy, and FFmpeg available.

```sh
cd source
python3 score.py
bash previews.sh
bash export.sh
bash short.sh
```

The master and short edit share the camera paths in `cut.js`. The WebGL renderer in `film.js`, the capture helpers, and the export scripts adapt the local In Focus production tools. The PNGs under `source/frames` and the WAV stay local under this repository's ignore rules. Keep them with the source for a repeatable render. The PNGs are sufficient for the visuals, so no running app is needed to render them.

To recapture plates from a fresh demo, run `bash rig/studio.sh` in source. In a second terminal in source, export D with the temporary directory printed by the studio, then run `node rig/setup.mjs` and `node rig/capture.mjs`. Stop the studio with Ctrl+C. Check the saved rectangles against the shot positions before rendering a different UI build.

## Suggested post

What happens after the last high tide of the day? Follow one bug from a review finding to the exact lines that need a second look. Liner Code v0.3.8 is free and open source. [linercode.dev](https://linercode.dev)
