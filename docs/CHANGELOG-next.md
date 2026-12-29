## Next (not released)

Notes for the next release are collected here, then moved into `CHANGELOG.md` when it ships
(the website is built from `CHANGELOG.md`).

- Add a server of your own with its address, username and password, and no terminal. Liner Code uses the password to set the server up and never
  saves it: a key of its own takes over, an account just for Liner Code is made there, sessions and bots are both set up, and the server says hello
  with a real answer. Without a password, one line pasted in your provider's console does the same.
- Make it safer, on a server you added that way: password sign-in goes off, with an undo that runs by itself if the key doesn't work, and the
  waiting updates go in.
- Adding or updating a server again after its connection dropped in the middle of an install no longer fails because the first install still runs there.
