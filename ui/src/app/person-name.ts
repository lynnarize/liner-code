/*
  The person's name as the window draws it (Settings.name): the letter on their tile in the rail and at the foot of Settings, and the first
  name in "Lynn's workspace". No React and no alias imports, so plain Node can test it (engine/test/person-name.test.ts).
*/

const marks = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The one character that stands for a name: its first letter, number or picture, whole however many codes it is made of ("👩‍🚀", "é"), in upper case where it has one. */
export function initialOf(name: string): string {
  const all = [...marks.segment(name.trim())].map((x) => x.segment);
  const first = all.find((x) => /[\p{L}\p{N}\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(x)) ?? all[0] ?? "";
  // One letter stays one: "ß" would become "SS".
  const upper = first.toLocaleUpperCase();
  return [...marks.segment(upper)].length === 1 ? upper : first;
}

/** What comes before the first space: a name written with none is whole. */
export const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? "";
