/*
  Liner Design's settings that decide whether money is spent: each design file's `pictures`
  (when the person is asked before a picture, and which picture model it uses, null for no one).
  They live in the engine's own state under the app's home (design-pictures.json), keyed by folder
  and design slug, never in design.json: that file sits where the agent writes freely, and a
  setting it could write would let it turn the consent off. canvas.ts puts them on the DesignFile
  it hands out and takes them from canvas.save's patch; pictures.ts reads them from there.

  Beside them, the record of every AI picture made in a design (design-pictures-made.json): who made it, from what words,
  when, how long, and which pictures are takes of one ask, keyed by the picture file's own path and held with its hash and
  size, so a file the agent wrote over or put there by hand is never taken for one a maker made.
*/
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { DesignFile, PictureInfo } from "../../contracts/src/index.ts";
import { writeAtomic } from "./atomic.ts";

export type PicturesPref = NonNullable<DesignFile["pictures"]>;

const fileOf = (home: string) => join(home, "design-pictures.json");
const keyOf = (cwd: string, slug: string) => `${resolve(cwd)}\n${slug}`;

/** The file as last read, by its place, size and times: every design file read (canvas.ts readFile) asks, so it's read again only when it changed. */
const read = new Map<string, { stamp: string; map: Record<string, PicturesPref> }>();

function all(home: string): Record<string, PicturesPref> {
  const file = fileOf(home);
  const st = statSync(file, { throwIfNoEntry: false });
  const stamp = st ? `${st.ino}:${st.size}:${st.mtimeMs}:${st.ctimeMs}` : "";
  const had = read.get(file);
  if (had && had.stamp === stamp) return { ...had.map };
  let map: Record<string, PicturesPref> = {};
  try {
    const v = JSON.parse(readFileSync(file, "utf8"));
    map = v && typeof v === "object" ? (v as Record<string, PicturesPref>) : {};
  } catch {
    // none yet, or unreadable: no settings
  }
  read.set(file, { stamp, map });
  return { ...map };
}

/** A design file's picture setting as the engine holds it; undefined when the person never set one. */
export function picturesPref(home: string, cwd: string, slug: string): PicturesPref | undefined {
  const p = all(home)[keyOf(cwd, slug)];
  if (!p || !["first", "always", "never"].includes(p.ask)) return undefined;
  return { ask: p.ask, ...(p.model === null ? { model: null } : typeof p.model === "string" ? { model: p.model } : {}) };
}

/** Keeps (or with undefined, forgets) a design file's picture setting, written whole through a temp file. */
export function setPicturesPref(home: string, cwd: string, slug: string, pref: PicturesPref | undefined) {
  const map = all(home);
  if (pref) map[keyOf(cwd, slug)] = { ask: pref.ask, ...(pref.model !== undefined ? { model: pref.model } : {}) };
  else delete map[keyOf(cwd, slug)];
  writeAtomic(fileOf(home), JSON.stringify(map, null, 2), { mkdir: true });
}

// The record of pictures made.

/** One picture as the engine recorded it when it saved it: PictureInfo's facts, without what is read from the file itself. */
export type PictureRecord = Omit<PictureInfo, "path" | "bytes" | "w" | "h" | "layers"> & { sha: string; size: number };

const madeOf = (home: string) => join(home, "design-pictures-made.json");
const made = new Map<string, { stamp: string; map: Record<string, PictureRecord> }>();

function allMade(home: string): Record<string, PictureRecord> {
  const file = madeOf(home);
  const st = statSync(file, { throwIfNoEntry: false });
  const stamp = st ? `${st.ino}:${st.size}:${st.mtimeMs}:${st.ctimeMs}` : "";
  const had = made.get(file);
  if (had && had.stamp === stamp) return { ...had.map };
  let map: Record<string, PictureRecord> = {};
  try {
    const v = JSON.parse(readFileSync(file, "utf8"));
    map = v && typeof v === "object" ? (v as Record<string, PictureRecord>) : {};
  } catch {
    // none yet, or unreadable: no record
  }
  made.set(file, { stamp, map });
  return { ...map };
}

/** A picture's hash, as the record holds it. */
export const pictureSha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/**
  Each picture file's hash as last read, by its place, size and times: pictures.list asks after every change to a frame, and
  a file whose stamp hasn't moved is the same file, so its bytes aren't read again. The change time is in it too: a write
  that puts the modified time back (touch -r) still moves that.
*/
const hashed = new Map<string, { stamp: string; sha: string }>();
const stampOf = (st: { ino: number; size: number; mtimeMs: number; ctimeMs: number }) => `${st.ino}:${st.size}:${st.mtimeMs}:${st.ctimeMs}`;

/** Records pictures just saved (by their absolute paths and bytes); records of files that are gone are let go on the way. */
export function recordPictures(home: string, rows: { abs: string; bytes: Buffer; rec: Omit<PictureRecord, "sha" | "size"> }[]) {
  const map = allMade(home);
  for (const k of Object.keys(map)) if (!existsSync(k)) delete map[k];
  for (const r of rows) {
    const sha = pictureSha(r.bytes);
    map[resolve(r.abs)] = { ...r.rec, sha, size: r.bytes.length };
    const st = statSync(r.abs, { throwIfNoEntry: false });
    if (st) hashed.set(resolve(r.abs), { stamp: stampOf(st), sha });
  }
  writeAtomic(madeOf(home), JSON.stringify(map), { mkdir: true });
}

/** The record of a picture file, only while the file is still the one recorded (its size, then its hash, read again only when its stamp moved). */
export function pictureRecord(home: string, abs: string, read: () => Buffer): PictureRecord | undefined {
  const key = resolve(abs);
  const r = allMade(home)[key];
  if (!r) return undefined;
  const st = statSync(abs, { throwIfNoEntry: false });
  if (!st?.isFile() || st.size !== r.size) return undefined;
  const stamp = stampOf(st);
  let sha = hashed.get(key)?.stamp === stamp ? hashed.get(key)!.sha : undefined;
  if (!sha) {
    sha = pictureSha(read());
    hashed.set(key, { stamp, sha });
  }
  return sha === r.sha ? r : undefined;
}
