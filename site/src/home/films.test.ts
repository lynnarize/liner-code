/*
  The films of the app on the home page. A film of 30 frames a second makes the pointer and the scrolling step, which reads as a slow
  app. Run with `node --test site/src/home/films.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const folder = new URL("../assets/home/films/", import.meta.url);
const films = readdirSync(folder).filter((f) => f.endsWith(".mp4"));

/** Frames and seconds, from the film's own tables: `mdhd` has its length, `stsz` one size for each frame. */
function count(film: Buffer): { frames: number; seconds: number } {
  const mdhd = film.indexOf("mdhd") + 4, stsz = film.indexOf("stsz") + 4;
  assert.equal(film[mdhd], 0, "the length is written the short way");
  return { frames: film.readUInt32BE(stsz + 8), seconds: film.readUInt32BE(mdhd + 16) / film.readUInt32BE(mdhd + 12) };
}

test("Each film of the app has 60 frames a second, so the pointer glides and doesn't step", () => {
  assert.ok(films.length, "the home page has films");
  for (const name of films) {
    const { frames, seconds } = count(readFileSync(new URL(name, folder)));
    assert.ok(frames / seconds > 59, `${name} has ${(frames / seconds).toFixed(1)} frames a second`);
  }
});
