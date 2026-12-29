// The week on the home page: five bots and what each did, as an example. `at` and `long` are in days from Monday's start; a job with
// a routine behind it (`due`) shows its place in the week before it is done.
export type Job = { at: number; long: number; did: string; said: string; due?: boolean };

const fixed = (day: number, issue: number): Job => ({ at: day + 0.28, long: 0.66, did: `Fixed #${issue}`, said: `Rivet fixed #${issue}.`, due: true });

export const week = [
  { name: 'Rivet', wakes: 'Weekday mornings', shape: 'hex', tint: 'red', jobs: [fixed(0, 214), fixed(1, 209), fixed(2, 221), fixed(3, 198), fixed(4, 230)] },
  { name: 'Keel', wakes: 'New pull requests', shape: 'shield', tint: 'teal', jobs: [
    { at: 1.27, long: 0.68, did: 'Left 2 notes', said: 'Keel left 2 notes on a pull request.' },
    { at: 3.08, long: 0.6, did: 'All clear', said: 'Keel found nothing wrong.' },
  ] },
  { name: 'Harbor', wakes: 'New messages', shape: 'cloud', tint: 'sky', jobs: [
    { at: 0.12, long: 0.76, did: 'Reply drafted', said: 'Harbor drafted a reply.' },
    { at: 6.16, long: 0.76, did: 'Reply drafted', said: 'Harbor drafted a reply.' },
  ] },
  { name: 'Beacon', wakes: 'Failed builds', shape: 'triangle', tint: 'amber', jobs: [
    { at: 2.2, long: 0.6, did: 'Fix ready', said: 'Beacon has a fix ready.' },
    { at: 5.1, long: 0.72, did: 'Cause found', said: 'Beacon found what broke the build.' },
  ] },
  { name: 'Quill', wakes: 'Fridays', shape: 'ghost', tint: 'lavender', jobs: [{ at: 4.015, long: 0.97, did: '4 pages corrected', said: 'Quill corrected 4 pages.', due: true }] },
] satisfies { name: string; wakes: string; shape: string; tint: string; jobs: Job[] }[];

export const weekSaid = 'One week with five bots. Rivet fixes a bug every weekday morning. Keel reads two pull requests. Harbor drafts two replies to customers. Beacon looks into two failed builds, one of them on Saturday. Quill corrects the docs on Friday.';
