/*
  What a tool of an app does, in the window's language. The engine takes a tool's title from its name, in English (apps-composio/levels.ts
  titleOf: GMAIL_SEND_EMAIL is "Send email"), and there are far more tools than anybody could list. So a title is said here only where every
  word of it is known, one of these verbs and then one of these things; any other stays whole as the app calls it, never half in each language.
  Apart from React and with no alias imports, so plain Node can test it (engine/test/lang-walk.test.ts).
*/
import { LANG } from "../../lang.ts";

const DOES: Record<string, (what: string) => string> = {
  send: (what) => `Send ${what}`,
  "reply to": (what) => `Reply to ${what}`,
  forward: (what) => `Forward ${what}`,
  create: (what) => `Create ${what}`,
  add: (what) => `Add ${what}`,
  insert: (what) => `Insert ${what}`,
  append: (what) => `Append ${what}`,
  update: (what) => `Update ${what}`,
  edit: (what) => `Edit ${what}`,
  patch: (what) => `Update ${what}`,
  delete: (what) => `Delete ${what}`,
  remove: (what) => `Remove ${what}`,
  get: (what) => `Get ${what}`,
  fetch: (what) => `Get ${what}`,
  read: (what) => `Read ${what}`,
  list: (what) => `List ${what}`,
  find: (what) => `Find ${what}`,
  search: (what) => `Search ${what}`,
  download: (what) => `Download ${what}`,
  upload: (what) => `Upload ${what}`,
  copy: (what) => `Copy ${what}`,
  move: (what) => `Move ${what}`,
  share: (what) => `Share ${what}`,
};
const THING: Record<string, { label: string }> = {
  email: { label: "email" }, "email draft": { label: "email draft" }, draft: { label: "draft" }, thread: { label: "thread" }, attachment: { label: "attachment" }, message: { label: "message" }, "chat message": { label: "chat message" },
  event: { label: "event" }, calendar: { label: "calendar" }, "calendar event": { label: "event" }, meeting: { label: "meeting" }, task: { label: "task" }, "task list": { label: "task list" }, reminder: { label: "reminder" },
  file: { label: "file" }, folder: { label: "folder" }, document: { label: "document" }, page: { label: "page" }, note: { label: "note" }, comment: { label: "comment" }, label: { label: "label" }, contact: { label: "contact" },
  spreadsheet: { label: "spreadsheet" }, sheet: { label: "sheet" }, row: { label: "row" }, column: { label: "column" }, record: { label: "record" }, table: { label: "table" }, database: { label: "database" }, chart: { label: "chart" }, text: { label: "text" },
  order: { label: "order" }, invoice: { label: "invoice" }, payment: { label: "payment" }, product: { label: "product" }, customer: { label: "customer" }, project: { label: "project" }, issue: { label: "issue" }, channel: { label: "channel" }, post: { label: "post" },
};
const SHAPE = new RegExp(`^(${Object.keys(DOES).join("|")}) (?:an? |the )?(.+)$`, "i");

export function toolTitle(title: string): string {
  if (LANG === "en") return title;
  const [, does, what] = SHAPE.exec(title) ?? [];
  const thing = what && (THING[what.toLowerCase()] ?? THING[what.toLowerCase().replace(/s$/, "")]);
  return thing ? DOES[does.toLowerCase()](thing.label) : title;
}
/** What a bot asks to do with an app, as the engine writes it outside its card ("Send email with Gmail?"), where its tool's name is known; anything else as it came. */
export function askTitle(line: string): string {
  const [, title, app] = /^(.+) with (.+)\?$/.exec(line) ?? [];
  const said = title ? toolTitle(title) : title;
  return said === title ? line : `${said} with ${app}?`;
}
