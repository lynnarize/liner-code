# Liner Code · In Plain Sight

A film about the small details that let you follow an agent's work. Captured with Liner Code v0.3.8, checkout 8584973.

- [42-second film](video/Liner-Code-In-Plain-Sight-42s.mp4) opens on the square dots in Home. The camera finds the prompt, the marks on the session line, three agents at work and their timeline. Chat sits alongside Changes, where a question is typed directly on line 7. A wipe compares the two themes before three built-in Home backdrops appear.
- [15-second ad](video/Liner-Code-In-Plain-Sight-15s.mp4) cuts straight from Home to the running session, the agents, the diff, and the three backdrops.
- [Stills](stills/) come from the long cut.

Both exports are 1920 × 1080, 30 fps, H.264 with stereo AAC at 48 kHz. The end card holds the Liner Code wordmark and linercode.dev.

## Creative notes

The session sidebar uses Sessions → State mark → On the line. The capture checks the rendered sidebar for this setting with the session line enabled. The rotating light in the mark follows the eight outer positions at 150 milliseconds per step, matching the app. Aurora, Moon and Ridges are the app's own Home backgrounds. Camera moves, focus, typography, text reveals and the light/dark wipe are part of the edit.

The app ran in an isolated demo profile. The project is presented as Foreshore. GPT-6.3 Astra is a requested display label in the film. The built-in scripted demo supplied the session content, including its example subagent names. These scenes do not establish the availability or performance of a model. The installed app and personal settings are unchanged.

The supplied track is Lonely Loop — Hôn Vào Đây Đi New Jazz. The long edit blends the opening strings into the last chorus and holds through the saxophone ending. The short edit uses the end of the instrumental. Music clearance for advertising has not been verified.

## Production

The timeline and camera paths live in `source/cut.js`. The Three.js renderer in `source/film.js` adapts the local After Midnight rig. The PNG captures in `source/frames` are 3840 × 2400. Keep the captures, WAVs, and finished videos with the project locally, since the repository ignores those files.

To re-render, run these commands in the ad directory with the site's Playwright installation, Chrome, Node, and FFmpeg available.

```sh
cd source
bash music.sh
bash preview.sh
bash export.sh
```

The WAV files are already prepared. The music step accepts the original audio path as its first argument if it has moved.

To film a new set of screens, run `bash rig/studio.sh` in source and leave it running. From a second terminal in source, export D as the temporary directory printed by the studio and run `node rig/setup.mjs` followed by `bash rig/capture.sh`. Stop the studio with Ctrl+C. A new recording will have different live timings, so check the frames before exporting.

## Suggested post

Three agents are working on the same request. See who’s still running, follow the plan, and ask about a line of code right where it changed. [Liner Code](https://linercode.dev) is free and open source for Mac and Windows.
