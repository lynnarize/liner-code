/*
  A daily routine's time zone (WakeWhen.daily.zone): the app sends its own with every daily time it adds or changes, so 7:00 is
  the person's 7:00 on a server whose clock runs on UTC; a time kept in another zone than the app's is shown with that zone's
  short name. No React and no alias imports, so plain Node can test it (engine/test/servers-ui-zone.test.ts).
*/
import type { WakeWhen } from "../../../../contracts/src/index.ts";
import { locale } from "../lang.ts";

/** The app's own time zone (IANA, "Asia/Jakarta"), as the system says it. */
export function appZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** A zone's short name at a moment ("CET", "GMT+7"), or the zone itself when the system can't name it. */
export function zoneShort(zone: string, at = Date.now()): string {
  try {
    return new Intl.DateTimeFormat(locale("en-GB"), { timeZone: zone, timeZoneName: "short" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? zone;
  } catch {
    return zone;
  }
}

/** A daily time with a zone: one that has none gets `zone` (the app's); others go as they are. */
export const zoned = (when: WakeWhen, zone = appZone()): WakeWhen => (when.kind === "daily" && !when.zone ? { ...when, zone } : when);

/** The zone a daily time is read in when it isn't the app's own, else nothing: the words then add its short name. */
export const otherZone = (when: WakeWhen, here = appZone()): string | undefined => (when.kind === "daily" && when.zone && when.zone !== here ? when.zone : undefined);
