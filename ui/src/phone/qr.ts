/*
  The picture a phone is added with (AddPhone.tsx): a QR code of the link, made here, since the link holds a code that must reach
  nobody but the person's camera, and a service that draws one would be given it. Only what a link needs: its bytes as they are, at
  level M, which still reads with a seventh of the picture gone, in the smallest of the forty sizes that holds them.

  The steps and the numbers are the standard's (ISO/IEC 18004). No React and no words here, so plain Node can test it
  (engine/test/phone-page-qr.test.ts, against pictures macOS drew of the same words).
*/

/** For level M, by size: how many bytes of repair each block has, and how many blocks there are. */
const REPAIR = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];

/** How many bytes the squares of a size hold, words and repair together: all of it but the marks, the lines and what the picture says of itself. */
function room(size: number): number {
  let bits = (16 * size + 128) * size + 64;
  if (size >= 2) {
    const n = Math.floor(size / 7) + 2;
    bits -= (25 * n - 10) * n - 55;
    if (size >= 7) bits -= 36;
  }
  return Math.floor(bits / 8);
}
const words = (size: number) => room(size) - REPAIR[size] * BLOCKS[size];

/** Where the small marks sit, along a side. */
function marks(size: number): number[] {
  if (size === 1) return [];
  const n = Math.floor(size / 7) + 2;
  const step = Math.floor((size * 8 + n * 3 + 5) / (n * 4 - 4)) * 2;
  const out = [6];
  for (let at = size * 4 + 10; out.length < n; at -= step) out.splice(1, 0, at);
  return out;
}

/* ---------- The repair bytes ---------- */

/** Two bytes multiplied in the field the standard counts in. */
function times(a: number, b: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) z = ((z << 1) ^ ((z >>> 7) * 0x11d)) ^ (((b >>> i) & 1) * a);
  return z & 255;
}
function divisor(n: number): number[] {
  const out = Array<number>(n).fill(0);
  out[n - 1] = 1;
  let root = 1;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) out[j] = times(out[j], root) ^ (out[j + 1] ?? 0);
    root = times(root, 2);
  }
  return out;
}
function repairOf(data: readonly number[], by: readonly number[]): number[] {
  const out = by.map(() => 0);
  for (const b of data) {
    const k = b ^ out.shift()!;
    out.push(0);
    by.forEach((c, i) => (out[i] ^= times(c, k)));
  }
  return out;
}

/** The bytes in the order they go into the picture: cut into blocks, each with its repair, and dealt out one from each in turn. */
function dealt(data: readonly number[], size: number): number[] {
  const n = BLOCKS[size];
  const all = room(size);
  const short = n - (all % n);
  const long = Math.floor(all / n);
  const by = divisor(REPAIR[size]);
  const blocks: { data: number[]; repair: number[] }[] = [];
  for (let i = 0, at = 0; i < n; i++) {
    const part = data.slice(at, (at += long - REPAIR[size] + (i < short ? 0 : 1)));
    blocks.push({ data: part, repair: repairOf(part, by) });
  }
  const out: number[] = [];
  for (const k of ["data", "repair"] as const) for (let i = 0; i < Math.max(...blocks.map((b) => b[k].length)); i++) for (const b of blocks) if (i < b[k].length) out.push(b[k][i]);
  return out;
}

/** The link's bytes with what the picture has to say of them before and after. */
function filled(bytes: Uint8Array, size: number): number[] {
  const bits: number[] = [];
  const put = (v: number, n: number) => {
    for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1);
  };
  put(4, 4);
  put(bytes.length, size < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const max = words(size) * 8;
  put(0, Math.min(4, max - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let pad = 0xec; out.length < max / 8; pad ^= 0xec ^ 0x11) out.push(pad);
  return out;
}

/* ---------- The picture ---------- */

/** The eight patterns, one of which is laid over the picture so that no large plain part is left in it. */
const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** How badly a picture reads, by the standard's four rules: long runs, plain blocks, what looks like a corner's mark, too much of one colour. */
function badness(m: readonly boolean[][]): number {
  const n = m.length;
  let bad = 0;
  let dark = 0;
  for (const turned of [false, true]) {
    for (let y = 0; y < n; y++) {
      let run = 0;
      let was: boolean | undefined;
      let line = "";
      for (let x = 0; x < n; x++) {
        const on = turned ? m[x][y] : m[y][x];
        run = on === was ? run + 1 : 1;
        was = on;
        if (run === 5) bad += 3;
        else if (run > 5) bad++;
        line += on ? "1" : "0";
        if (!turned && on) dark++;
      }
      for (const mark of ["10111010000", "00001011101"]) for (let at = line.indexOf(mark); at >= 0; at = line.indexOf(mark, at + 1)) bad += 40;
    }
  }
  for (let y = 1; y < n; y++) for (let x = 1; x < n; x++) if (m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) bad += 3;
  return bad + Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10;
}

/** Bits with their own repair after them, for what the picture says of itself. */
function checked(v: number, by: number, n: number): number {
  let rest = v;
  for (let i = 0; i < n; i++) rest = (rest << 1) ^ ((rest >>> (n - 1)) * by);
  return (v << n) | (rest & ((1 << n) - 1));
}

/** The QR code of a text, as rows of squares, true for a dark one, without the empty border it needs round it (QUIET). `mask`: only the tests say which. */
export function qr(text: string, mask?: number): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  let size = 1;
  while (size <= 40 && 4 + (size < 10 ? 8 : 16) + bytes.length * 8 > words(size) * 8) size++;
  if (size > 40) throw new Error("This link is too long for a picture.");
  const n = size * 4 + 17;
  const m = Array.from({ length: n }, () => Array<boolean>(n).fill(false));
  // What isn't the words': the marks, the two lines, and what the picture says of itself.
  const own = Array.from({ length: n }, () => Array<boolean>(n).fill(false));
  const set = (x: number, y: number, on: boolean) => {
    if (x < 0 || y < 0 || x >= n || y >= n) return;
    m[y][x] = on;
    own[y][x] = true;
  };
  for (let i = 0; i < n; i++) (set(6, i, i % 2 === 0), set(i, 6, i % 2 === 0));
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]])
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const far = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, far !== 2 && far !== 4);
      }
  const at = marks(size);
  at.forEach((cx, i) =>
    at.forEach((cy, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === at.length - 1) || (i === at.length - 1 && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }),
  );
  const says = (which: number) => {
    // Level M is 00 in the standard's own order.
    const bits = checked(which, 0x537, 10) ^ 0x5412;
    const bit = (i: number) => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
    set(8, n - 8, true);
  };
  says(0);
  if (size >= 7) {
    const bits = checked(size, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      const on = ((bits >>> i) & 1) === 1;
      const a = n - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, on);
      set(b, a, on);
    }
  }
  // The words go in by twos, up and down in turn from the right, past the upright line.
  const data = dealt(filled(bytes, size), size);
  let i = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let k = 0; k < n; k++)
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? n - 1 - k : k;
        if (own[y][x] || i >= data.length * 8) continue;
        m[y][x] = ((data[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
        i++;
      }
  }
  const laid = (which: number) => {
    says(which);
    return m.map((row, y) => row.map((on, x) => (own[y][x] ? on : on !== MASKS[which](x, y))));
  };
  if (mask !== undefined) return laid(mask);
  const all = MASKS.map((_f, which) => laid(which));
  const bad = all.map(badness);
  return all[bad.indexOf(Math.min(...bad))];
}

/** The empty border a camera needs round the picture, in squares. */
export const QUIET = 4;
/** The dark squares as one path, a square being 1 by 1: a row's squares side by side are one piece, so no hair shows between them. */
export const qrPath = (m: readonly boolean[][]): string =>
  m
    .map((row, y) => {
      let out = "";
      for (let x = 0; x < row.length; x++) {
        if (!row[x]) continue;
        let w = 1;
        while (row[x + w]) w++;
        out += `M${x} ${y}h${w}v1h-${w}z`;
        x += w;
      }
      return out;
    })
    .join("");
