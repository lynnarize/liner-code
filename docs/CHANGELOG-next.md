## Next (not released)

Notes for the next release are collected here, then moved into `CHANGELOG.md` when it ships
(the website is built from `CHANGELOG.md`).

### Added

- This Mac backs up the bots that live on your server. About once a day it copies each one that changed, with its chat, memory,
  routines, skills, files and what customers wrote on Telegram, while the bot goes on working there. After your Mac was asleep it
  catches up as soon as the server answers. Where bots live shows when each was last backed up, why one wasn't, and Back up now. The last
  three are kept, on this Mac only.
- If you lose a server, Forget it anyway now brings each bot back from its last backup, not from before it moved. A routine that was
  due since then isn't run, and nobody is written to by itself. A customer's card says that they may have had an answer already. The bot
  asks for its Telegram token again, and is connected the way it was.
- A bot you made on a server that is gone from there, after the server was set up afresh say, can be woken on this Mac from its backup, or
  deleted with it. Forgetting that server asks you first.
- Update Liner Code on your server once before the first backup. Until then the app says so.

### Fixed

- A routine that waits for your plan's week to start afresh no longer runs right after its bot moved to or from a server, days too early.
