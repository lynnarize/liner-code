/*
  Folders for the tests of sessions that go on on a server. Each test makes two computers with a home, a repository and saved disks, and a
  kill test hundreds of them, so all of one file's lie in one folder, inside the test process's own (temp.ts), which goes when the file is done.
*/
import { mkdtempSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "./temp.ts";

const all = realpathSync(mkdtempSync(join(tmpdir(), "lc-trips-")));
export const temp = (name: string) => mkdtempSync(join(all, `${name}-`));
