/*
  Your attachments, as the tools take them. Every file is saved under the Liner Code home and
  named in the message, so any agent can open it; images (and PDFs, for Claude Code) also go to
  the model as they are, where the tool takes them, so it sees them without a step to read them.
*/
import { readFileSync, statSync } from "node:fs";
import { basename, extname } from "node:path";

const IMAGE: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp" };

/** An image the models read, by its name: its media type, or nothing for any other file. */
export const imageType = (path: string): string | undefined => IMAGE[extname(path).toLowerCase()];
export const isPdf = (path: string) => extname(path).toLowerCase() === ".pdf";
/** What you called a file you attached: it is saved as "<time>-name.pdf", a second one of the message as "<time>-1-name.pdf" (api.ts). */
export const attachedName = (path: string) => basename(path).replace(/^[0-9a-z]{8,9}(?:-\d{1,2})?-/, "");

/** What an image's bytes say it is, or nothing for anything else (an empty file, a page saved as .png). */
export function imageKind(b: Buffer): string | undefined {
  const head = b.subarray(0, 12).toString("latin1");
  if (head.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (head.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (head.startsWith("GIF87a") || head.startsWith("GIF89a")) return "image/gif";
  if (head.startsWith("RIFF") && head.slice(8) === "WEBP") return "image/webp";
  return undefined;
}

/** A file's bytes, or null when it's gone or bigger than `max`. */
export function readUpTo(path: string, max: number): Buffer | null {
  try {
    if (statSync(path).size > max) return null;
    return readFileSync(path);
  } catch {
    return null;
  }
}

/**
  A saved image as the model gets it: named an image, no bigger than the tool's `max`, and labelled by what its bytes are, not
  its name (a JPEG saved as .png, an empty or HTML file named .png). An API refuses an image that isn't what it's labelled, and a
  conversation holding one can fail on every turn after. Null for anything else, which goes by its path alone.
*/
export function imagePart(path: string, max: number): { mimeType: string; bytes: Buffer } | null {
  const bytes = imageType(path) ? readUpTo(path, max) : null;
  const mimeType = bytes ? imageKind(bytes) : undefined;
  return bytes && mimeType ? { mimeType, bytes } : null;
}

/** A saved image as a data URL, for tools that take images that way (Codex). */
export function dataUrl(path: string, max = 20 * 1024 * 1024): string | null {
  const image = imagePart(path, max);
  return image ? `data:${image.mimeType};base64,${image.bytes.toString("base64")}` : null;
}

/** What base64 makes of `n` bytes, with a little for its framing. */
export const base64Size = (n: number) => 4 * Math.ceil(n / 3) + 128;

/**
  How many pages a PDF has, or null when it can't say for sure. Claude reads at most 100 pages of
  documents in a conversation, so a PDF only goes to it whole when its pages are known; otherwise
  the agent gets its path and reads it itself. Only a plain page tree is counted: compressed
  object streams hide their pages, so a
  PDF with them, or whose page count and pages disagree, is "don't know".
*/
export function pdfPages(bytes: Buffer): number | null {
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-" || !bytes.subarray(-1024).includes("%%EOF")) return null;
  const text = bytes.toString("latin1");
  if (/\/ObjStm\b|\/XRef\b|\/Encrypt\b/.test(text)) return null;
  const pages = (text.match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
  const count = Math.max(0, ...[...text.matchAll(/\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)|\/Count\s+(\d+)[^>]*?\/Type\s*\/Pages\b/g)].map((m) => Number(m[1] ?? m[2])));
  return pages > 0 && count === pages ? pages : null;
}

/** The line that names your attachments in the message, so the agent can open them. */
export const attachNote = (files: string[]) => (files.length ? `I attached: ${files.join(", ")}` : "");

/** The most of one attached text file that goes in the message itself (attachedText). */
const TEXT_MAX = 60_000;
/**
  The text files you attached, in the message itself, for an agent with nothing to open a file with (a bot's chat on Codex or
  OpenCode, which has no shell and no reading there): each fenced as a file, cut at TEXT_MAX. A picture goes to the model as it is; any other file
  (a PDF, an archive) is said to be one this chat can't read, rather than named as if it could be opened.
*/
export function attachedText(files: string[]): string {
  return files
    .filter((f) => !imageType(f))
    .map((f) => {
      const name = basename(f);
      const bytes = readUpTo(f, 2 * 1024 * 1024);
      if (!bytes || bytes.subarray(0, 8192).includes(0) || isPdf(f)) return `(I attached ${name}, which this chat can't read. Say so, and that work in a project can.)`;
      const text = bytes.toString("utf8");
      const fence = "`".repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
      return `I attached ${name}:\n${fence}\n${text.slice(0, TEXT_MAX).trimEnd()}\n${fence}${text.length > TEXT_MAX ? "\n(The rest of the file is left out: it is too long for this chat.)" : ""}`;
    })
    .join("\n\n");
}
