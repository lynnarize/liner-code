/*
  Files only the person's account can read, from their first byte, written whole or not at all: customers' words and tokens. What
  can't be written is said in words a person can act on: a system's own error names folders of theirs, and these words go to the app
  and to their phone.
*/
import { randomBytes } from "node:crypto";
import { closeSync, fsyncSync, mkdirSync, openSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** Something couldn't be written here, in a sentence with no path in it. `full`: there is no room left. */
export class DiskError extends Error {
  readonly full: boolean;
  constructor(e: unknown) {
    const code = String((e as NodeJS.ErrnoException)?.code ?? "");
    const full = code === "ENOSPC" || code === "EDQUOT";
    super(full ? "Your disk is full, so this couldn't be saved." : code === "EACCES" || code === "EPERM" || code === "EROFS" ? "Liner Code isn't allowed to write in its own folder, so this couldn't be saved." : "This couldn't be saved on your computer.");
    this.full = full;
  }
}
/** Whether something went wrong with the disk, whoever's words it comes in: told apart from a thing that is broken in itself. */
export const isDisk = (e: unknown) => e instanceof DiskError || typeof (e as NodeJS.ErrnoException)?.syscall === "string";
/** An error as a person may read it, on their screen or their phone. */
export const plainError = (e: unknown, other: string) => (e instanceof DiskError ? e.message : isDisk(e) ? new DiskError(e).message : e instanceof Error && e.message ? e.message : other);

/**
  `sync`: flushed to the disk before it takes its name, so what was saved before a message went out is there after a power cut too.
  `folder`: makes its folder, the person's alone.
*/
export function writePrivate(file: string, text: string, o: { folder?: boolean; sync?: boolean } = {}) {
  const tmp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    if (o.folder) mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const fd = openSync(tmp, "wx", 0o600);
    try {
      writeFileSync(fd, text);
      if (o.sync) fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, file);
  } catch (e) {
    try {
      rmSync(tmp, { force: true });
    } catch {
      // the same fault that kept it from being written
    }
    throw new DiskError(e);
  }
}

/** Flushes one written without `sync`; one that has gone since needs none. */
export function flushFile(file: string) {
  let fd: number;
  try {
    fd = openSync(file, "r");
  } catch {
    return;
  }
  try {
    fsyncSync(fd);
  } catch (e) {
    throw new DiskError(e);
  } finally {
    closeSync(fd);
  }
}
