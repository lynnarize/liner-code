# cli.linercode.dev

The page of [Liner Code Cli](https://github.com/lynnarize/Liner-Code-CLI). Plain HTML, CSS and one small script, with no build: what is in
`public/` is what is served.

- Look at it: `npx wrangler dev` in this folder, which also serves `_redirects`.
- `/install.sh` and `/install.ps1` send on to the installers in the CLI's repository, so they are never a copy that grows old.
- The numbers are written out in `public/index.html`: the headline, the squares, the comparison and the head's description.
  They come from one test of all four tools, whose conditions stand under the tables. Keep them beside the numbers.
  `node --test page.test.ts` checks that they agree, and that every file the page names is there.
- `public/og.png` is a picture of `og.html`, 1200 by 630.
