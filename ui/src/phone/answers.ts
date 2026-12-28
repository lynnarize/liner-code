/*
  A bot's question on the phone: what is picked on each page, and what goes back (PhoneDo "answer"): for each question the labels as they
  were given, or the person's own words as one more; an empty list passes it over. No React and no words here, so plain Node can test it
  (engine/test/phone-page-rules.test.ts).
*/
import type { PhoneItem } from "../../../contracts/src/phone.ts";

export type Question = Extract<PhoneItem, { kind: "ask" }>["questions"][number];
export type Picked = { labels: readonly string[]; own: string };
export const NONE: Picked = { labels: [], own: "" };

/** A press on an answer. One that takes several turns it on or off; one that takes one has only that. */
export const pick = (q: Question, p: Picked, label: string): Picked => (q.several ? { ...p, labels: p.labels.includes(label) ? p.labels.filter((x) => x !== label) : [...p.labels, label] } : { labels: [label], own: "" });
/** Words of the person's own. With one answer to give, they are it. */
export const write = (q: Question, p: Picked, own: string): Picked => ({ labels: q.several || !own.trim() ? p.labels : [], own });
export const hasAny = (p: Picked) => p.labels.length > 0 || Boolean(p.own.trim());

/** What goes back, in the questions' own order, the labels in the order they stand. */
export const answersOf = (qs: readonly Question[], picked: readonly Picked[]): string[][] => qs.map((q, i) => [...q.options.map((o) => o.label).filter((l) => picked[i]?.labels.includes(l)), ...(picked[i]?.own.trim() ? [picked[i].own.trim()] : [])]);
/** A press on an answer that takes no more is done with its page: it goes on, or sends. */
export const goesOn = (q: Question, p: Picked) => !q.several && p.labels.length === 1;
