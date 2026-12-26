/*
  A daily routine keeps the person's own clock wherever its bot lives (bots step 5): the app sends its time zone with every
  daily time it adds or changes and with an offer it adds, and a time kept in another zone is shown with that zone's name.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appZone, otherZone, zoned, zoneShort } from "../../ui/src/app/bots/zone.ts";
import { whenWords } from "../../ui/src/app/bots/wake-words.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const here = appZone();
/** A zone that is surely not the one these tests run in. */
const away = here === "Asia/Jakarta" ? "America/Lima" : "Asia/Jakarta";

test("A daily time goes with the app's zone, one that has a zone keeps it, and other kinds go as they are", () => {
  assert.ok(here.length > 0);
  assert.deepEqual(zoned({ kind: "daily", at: "07:00" }, "Asia/Jakarta"), { kind: "daily", at: "07:00", zone: "Asia/Jakarta" });
  assert.deepEqual(zoned({ kind: "daily", at: "07:00", zone: "Europe/Paris" }, "Asia/Jakarta"), { kind: "daily", at: "07:00", zone: "Europe/Paris" });
  assert.deepEqual(zoned({ kind: "every", minutes: 60 }, "Asia/Jakarta"), { kind: "every", minutes: 60 });
  assert.equal(zoned({ kind: "daily", at: "07:00" }).kind === "daily" && (zoned({ kind: "daily", at: "07:00" }) as { zone?: string }).zone, here);
});

test("A daily time in another zone than the app's reads with that zone's short name; the app's own reads as before", () => {
  assert.equal(otherZone({ kind: "daily", at: "07:00", zone: here }), undefined);
  assert.equal(otherZone({ kind: "daily", at: "07:00" }), undefined);
  assert.equal(otherZone({ kind: "daily", at: "07:00", zone: away }), away);
  assert.equal(whenWords({ kind: "daily", at: "07:00", zone: here }), "Every day at 7:00");
  const short = zoneShort(away, Date.UTC(2026, 11, 18));
  assert.ok(short && short !== "", "the system names the zone");
  assert.equal(whenWords({ kind: "daily", at: "07:00", days: [1, 2, 3, 4, 5], zone: away }, Date.UTC(2026, 11, 18)), `Weekdays at 7:00 ${short}`);
  assert.equal(zoneShort("Not/AZone"), "Not/AZone", "a zone the system can't name is said as it is");
});

test("The New routine pop-up and an offer's Add send the app's zone, and a routine kept in another zone keeps its own", () => {
  const pop = ui("bots/NewRoutine.tsx");
  assert.match(pop, /const keptZone = routine\?\.when\.kind === "daily" \? routine\.when\.zone : undefined;/);
  assert.match(pop, /when: zoned\(when, keptZone \?\? appZone\(\)\)/);
  assert.match(ui("bots/ChatItems.tsx"), /rpc\("bots\.answerRoutine", \{ threadId, item: it\.id, yes, zone: appZone\(\) \}\)/);
});
