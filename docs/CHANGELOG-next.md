## Next (not released)

Notes for the next release are collected here, then moved into `CHANGELOG.md` when it ships
(the website is built from `CHANGELOG.md`).

### Liner Design

- A frame the agent draws without a height fits its page, so the canvas no longer cuts a tall board or long page off at 800 px. The agent picks each frame's size for what it holds, and can resize a cut-off frame to fit without drawing it again.
