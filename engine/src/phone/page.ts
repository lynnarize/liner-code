/*
  The phone's page as files, read whole as the door opens and answered by exact name from memory: no path of a request ever comes near the
  disk, so there is nothing to climb out of. Only plain files of the kinds a page is made of, in the folder itself and in its assets.
*/
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { gzipSync } from "node:zlib";
import { PHONE_PATH } from "../../../contracts/src/index.ts";

const TYPES: Record<string, string> = { ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".ico": "image/x-icon" };
export type PageFile = { type: string; bytes: Buffer; gzip?: Buffer; /** Its name changes with what is in it. */ keeps: boolean };

/** Every address of the page with its file, or nothing where the folder has no page. */
export function pageFiles(dir: string): Map<string, PageFile> | undefined {
  const read = (path: string) => (lstatSync(path).isFile() ? readFileSync(path) : undefined);
  const file = (bytes: Buffer, type: string, keeps: boolean): PageFile => ((gzip) => ({ type, bytes, keeps, ...(gzip && gzip.length < bytes.length ? { gzip } : {}) }))(/^text|svg/.test(type) ? gzipSync(bytes, { level: 9 }) : undefined);
  const out = new Map<string, PageFile>();
  try {
    const page = read(join(dir, "phone.html"));
    if (!page) return undefined;
    out.set(`${PHONE_PATH}/`, file(page, "text/html; charset=utf-8", false));
  } catch {
    return undefined;
  }
  try {
    for (const name of readdirSync(join(dir, "assets"))) {
      const type = Object.hasOwn(TYPES, extname(name)) ? TYPES[extname(name)] : undefined;
      const bytes = type && /^[\w.-]{1,120}$/.test(name) ? read(join(dir, "assets", name)) : undefined;
      if (type && bytes) out.set(`${PHONE_PATH}/assets/${name}`, file(bytes, type, true));
    }
  } catch {
    // A page with no files beside it.
  }
  return out;
}
