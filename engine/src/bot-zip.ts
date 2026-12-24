/*
  Reading an archive somebody handed over, for Import bots: into memory only, never onto the disk, and refused whole rather than
  read in part. Refused: more than IMPORT_FILES_MAX files or IMPORT_BYTES_MAX unpacked (counted as it unpacks, so a small archive
  that unpacks to a huge one stops there), an archive inside it, a .env, a link, a path that is absolute or goes up, a name
  twice, anything encrypted, and what it says of itself that isn't so. Of an archive of another program's whole folder only the files
  asked for are opened and counted (`want`): the rest is passed over by its name, a .env too, but a link or a bad path anywhere in it
  still refuses it whole.
*/
import { crc32, inflateRawSync } from "node:zlib";
import { IMPORT_BYTES_MAX, IMPORT_FILES_MAX } from "../../contracts/src/index.ts";

const no = (why: string): never => {
  throw new Error(`${why} Nothing was read.`);
};

const ARCHIVE = /\.(zip|tar|tgz|gz|bz2|tbz2?|xz|txz|zst|7z|rar|jar|war|dmg|iso|cab|ar|cpio|lz4?|lzma)$/i;
/** A Word or a spreadsheet file is an archive by its bytes, and is a document. */
const OFFICE = /\.(docx|xlsx|pptx|odt|ods|odp|epub|pages|numbers|key)$/i;
const archiveBytes = (b: Buffer) => /^(PK\x03\x04|PK\x05\x06|\x1f\x8b|7z\xbc\xaf|Rar!|\xfd7zXZ|BZh)/.test(b.subarray(0, 8).toString("latin1"));

/** Why a path can't be one at all, or nothing: asked of every file of an archive, the ones passed over too. */
function wrongPath(path: string): string | undefined {
  if (!path || path.length > 400 || /[\\\u0000-\u001f\u007f]/.test(path) || path.startsWith("/") || /^[a-z]:/i.test(path)) return "It holds a file whose path can't be used.";
  if (path.split("/").some((p) => p === ".." || p === "." || p === "")) return "It holds a path that goes out of its own folder.";
  return undefined;
}
/** Why a path inside an import can't be taken, or nothing. The same for a folder's own files and an archive's. */
export function pathProblem(path: string): string | undefined {
  const wrong = wrongPath(path);
  if (wrong) return wrong;
  const name = path.split("/").at(-1)!;
  if (/(^|\.)env(rc)?$|^\.env/i.test(name)) return "It holds a .env file, which is where keys are kept. Take it out first.";
  if (ARCHIVE.test(name)) return `It holds another archive (${name.slice(0, 80)}). Take it out first.`;
  return undefined;
}
/** What a Mac puts into an archive by itself, which is nobody's file. */
const macs = (path: string) => /(^|\/)(__MACOSX\/|\.DS_Store$|\._[^/]*$)/.test(path);

/** An archive's files by their path. Throws, in the person's words, when any of it may not be read. `want`: asked of each file's path, once, in the archive's order; one it says no to isn't opened. */
export function readZip(b: Buffer, want?: (path: string) => boolean): Map<string, Buffer> {
  if (b.length > IMPORT_BYTES_MAX) no("That file is too big.");
  // The end record sits in the last 64 KB, past which its comment can't reach.
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65_535); i--)
    if (b.readUInt32LE(i) === 0x06054b50 && i + 22 + b.readUInt16LE(i + 20) === b.length) {
      end = i;
      break;
    }
  if (end < 0) no("That isn't a .zip file, or it is cut off.");
  const count = b.readUInt16LE(end + 10);
  let at = b.readUInt32LE(end + 16);
  if (b.readUInt16LE(end + 4) !== 0 || count === 0xffff || at === 0xffffffff) no("That .zip is of a kind Liner Code doesn't read.");
  const out = new Map<string, Buffer>();
  const seen = new Set<string>();
  let bytes = 0;
  let files = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || b.readUInt32LE(at) !== 0x02014b50) no("That .zip is damaged.");
    const flags = b.readUInt16LE(at + 8);
    const method = b.readUInt16LE(at + 10);
    const crc = b.readUInt32LE(at + 16);
    const packed = b.readUInt32LE(at + 20);
    const size = b.readUInt32LE(at + 24);
    const nameLen = b.readUInt16LE(at + 28);
    const next = at + 46 + nameLen + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
    const mode = (b.readUInt32LE(at + 38) >>> 16) & 0o170000;
    const local = b.readUInt32LE(at + 42);
    if (next > end) no("That .zip is damaged.");
    const path = b.subarray(at + 46, at + 46 + nameLen).toString("utf8").normalize("NFC");
    at = next;
    if (mode === 0o120000) no("It holds a link to another file.");
    if (path.endsWith("/")) {
      const why = (want ? wrongPath : pathProblem)(path.slice(0, -1));
      if (why && !macs(path)) no(why);
      continue;
    }
    if (macs(path)) continue;
    if (mode && mode !== 0o100000) no("It holds something that isn't a file.");
    const wrong = wrongPath(path);
    if (wrong) no(wrong);
    if (seen.has(path.toLowerCase())) no("It holds two files of one name.");
    seen.add(path.toLowerCase());
    if (want && !want(path)) continue;
    const why = pathProblem(path);
    if (why) no(why);
    if (++files > IMPORT_FILES_MAX) no(`It holds more than ${IMPORT_FILES_MAX} files.`);
    if ((flags & 1) !== 0) no("It is locked with a password.");
    if (method !== 0 && method !== 8) no("That .zip is of a kind Liner Code doesn't read.");
    if (packed === 0xffffffff || size === 0xffffffff || bytes + size > IMPORT_BYTES_MAX) no(`It unpacks to more than ${IMPORT_BYTES_MAX / 1_000_000} MB.`);
    bytes += size;
    if (local + 30 > b.length || b.readUInt32LE(local) !== 0x04034b50) no("That .zip is damaged.");
    const from = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    if (from + packed > b.length) no("That .zip is damaged.");
    const raw = b.subarray(from, from + packed);
    let data: Buffer;
    try {
      // Never more than it said it is: one that lies about its size stops here.
      data = method === 0 ? Buffer.from(raw) : size === 0 ? Buffer.alloc(0) : inflateRawSync(raw, { maxOutputLength: size });
    } catch {
      return no("That .zip is damaged, or isn't the size it says.");
    }
    if (data.length !== size || crc32(data) !== crc) no("That .zip is damaged, or isn't the size it says.");
    if (archiveBytes(data) && !OFFICE.test(path)) no(`It holds another archive (${path.split("/").at(-1)!.slice(0, 80)}). Take it out first.`);
    out.set(path, data);
  }
  return out;
}
/** Whether bytes are a .zip, by how they start. */
export const isZip = (b: Buffer) => b.length > 22 && b.readUInt32LE(0) === 0x04034b50;
