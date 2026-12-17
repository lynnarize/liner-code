# Liner Code — Nocturne

Two 1920 × 1080, 24 fps films live in `video/`. Both use H.264 with stereo AAC. The 53.625-second film follows the camera timing of the supplied reference from the opening move through the logo and the final black frames. The 15-second edit ends on the logo.

The session list, plan, agent panel, review controls and inline question come from the main Liner Code v0.3.8 interface. The capture uses a local sample project, an isolated app home and the **On the line** mark setting. **GPT-6.3 Astra** is a display label staged for the film. The sample session runs on the app's demo provider. No provider settings in the real app were changed.

The music comes from the supplied Lonely Loop recording. The long edit joins strings from the opening to the last vocal passage and saxophone outro. The short edit uses the instrumental ending. Commercial music clearance has not been verified.

## Edit and render

The files in `source/frames/` hold the UI captures and their bounds. Adjust the shot timing, focus and layer movement in `source/cut.js`. The WebGL renderer in `source/film.js` runs in Chrome using the site's Playwright installation. The two WAV mixes are included. Run `bash music.sh "/path/to/song.m4a"` from `source/` only to rebuild the mixes.

From `source/` run the following commands with Node, Chrome, FFmpeg and Python with NumPy installed.

```sh
bash preview.sh
bash preview.sh "0.5,2.2,5.4,8.6,11.6,13.1" short
bash export.sh
python3 check.py
```

Preview images go to a temporary folder printed by the script. The export replaces the two MP4s and the ten stills. The check decodes both streams, verifies timing and checks the moving shots, logo and black tail.
