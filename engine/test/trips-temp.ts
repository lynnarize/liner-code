/*
  Folders for the tests of sessions that go on on a server. Each test makes two computers with a home, a repository and saved disks, and a
  kill test hundreds of them, so all of one file's lie in one folder that goes when the file is done: left behind, a day of runs fills a disk.
*/
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const all = realpathSync(mkdtempSync(join(tmpdir(), "lc-trips-")));
process.once("exit", () => {
  try {
    rmSync(all, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  } catch {
    // A folder a test locked on purpose stays: that is no fault of what it tested.
  }
});
export const temp = (name: string) => mkdtempSync(join(all, `${name}-`));
