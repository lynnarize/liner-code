import { iconSvg, type IconDrawing, type IconStyle } from "../../../../contracts/src/icon-sets.ts";

// STORE entries need no compression library. Every path is a validated, unique ASCII slug.
export function iconZip(icons: IconDrawing[], style: IconStyle) {
  const bytes: number[] = [], central: number[] = [];
  const encode = (t: string) => new TextEncoder().encode(t);
  function words(arr: number[], ...values: number[]) {
    for (const v of values) arr.push(v & 255, (v >>> 8) & 255);
  }
  function longs(arr: number[], ...values: number[]) {
    for (const v of values) words(arr, v, v >>> 16);
  }
  for (const icon of icons) {
    const data = encode(iconSvg(icon, style)), name = encode(icon.id + ".svg"), pos = bytes.length, header: number[] = [];
    let crc = -1;
    for (const t of data) {
      crc ^= t;
      for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    words(header, 20, 0, 0, 0, 33);
    longs(header, ~crc, data.length, data.length);
    words(header, name.length, 0);
    longs(bytes, 0x04034b50);
    bytes.push(...header, ...name, ...data);
    longs(central, 0x02014b50);
    words(central, 20);
    central.push(...header);
    words(central, 0, 0, 0);
    longs(central, 0, pos);
    central.push(...name);
  }
  const start = bytes.length;
  bytes.push(...central);
  longs(bytes, 0x06054b50);
  words(bytes, 0, 0, icons.length, icons.length);
  longs(bytes, central.length, start);
  words(bytes, 0);
  return new Uint8Array(bytes);
}
