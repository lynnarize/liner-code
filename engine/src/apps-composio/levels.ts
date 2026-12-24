/*
  What a tool of an app does, decided here from its name and its app and never from what a model or Composio says of it: it only reads,
  it changes something of the person's own, or it sends (sends, publishes, shares, pays, deletes, and all that nobody here knows).
  Data and plain functions, so the whole of the gate can be read and tried in one place (apps-levels.test.ts).

  A name is a row of words: GMAIL_LIST_THREADS. It reads only when its first verb is a known reading one and no word of it is one that
  changes or sends, however it is meant there: GMAIL_GET_DRAFT asks, as a name can't say which it is. What a tool is given can only make
  it stricter: a look that names a web address may carry out what a bot read by the address itself, and an event with guests writes to
  them. So may Composio's own tags.

  Where the person lets a bot change things by itself, that is a list of tools by name (BY_ITSELF) and no rule: of some 25,000 that
  change something nobody can say which ones share, pay or publish, so one that isn't on it asks all the same.
*/
import type { AppLevel } from "../../../contracts/src/index.ts";

const words = (s: string) => new Set(s.trim().split(/\s+/));

/** Verbs that only look. */
const READING = words("GET GETS LIST FETCH FETCHES SEARCH FIND FINDS READ COUNT RETRIEVE RETRIEVES LOOKUP SHOW VIEW DESCRIBE DOWNLOAD WHOAMI");
/** Verbs that add or change something of the person's own. */
const CHANGING = words(`
  CREATE CREATES ADD ADDS UPDATE UPDATES EDIT SET UNSET MOVE LABEL DRAFT UPLOAD PATCH PUT INSERT INSERTS APPEND
  WRITE WRITES SAVE RENAME RENAMES COPY DUPLICATE CLONE MODIFY MODIFIES CHANGE UPSERT REPLACE RESTORE UNTRASH UNARCHIVE MUTATE
  REORDER REOPEN COMPLETE MARK UNMARK STAR UNSTAR PIN UNPIN TAG UNTAG SORT FORMAT RESIZE HIDE UNHIDE SNOOZE UNSNOOZE CLOSE UNMERGE POPULATE
`);
/** Of those, the ones that are as often the name of a thing: as anything but the verb of a name they say nothing. */
const ALSO_THINGS = words("CHANGE MARK STAR PIN TAG SORT FORMAT COMPLETE COPY DUPLICATE CLOSE CLONE");
/** Verbs that send, publish, share, pay, delete or start something: one anywhere in a name is enough. */
const SENDING = words(`
  SEND SENDS RESEND REPLY RESPOND FORWARD POST REPOST TWEET RETWEET PUBLISH UNPUBLISH BROADCAST NOTIFY INVITE UNINVITE SHARE UNSHARE
  DELETE DELETES REMOVE REMOVES DESTROY PURGE ERASE WIPE CLEAR CLEARS TRASH EMPTY ARCHIVE DISCARD DROP TRUNCATE CANCEL VOID REVOKE EXPIRE
  PAY PAYOUT REFUND CHARGE TRANSFER WITHDRAW DEPOSIT BUY SELL PURCHASE CHECKOUT CAPTURE REDEEM DONATE TIP
  SUBMIT APPROVE REJECT ACCEPT DECLINE CONFIRM SIGN SUBSCRIBE UNSUBSCRIBE FOLLOW UNFOLLOW LIKE UNLIKE REACT VOTE UPVOTE DOWNVOTE
  BLOCK UNBLOCK BAN UNBAN KICK GRANT AUTHORIZE ENABLE DISABLE ACTIVATE DEACTIVATE SUSPEND LEAVE JOIN LOCK UNLOCK MERGE DEPLOY REVERT
  ROLLBACK ROTATE REGENERATE TERMINATE KILL SHUTDOWN REBOOT RESTART TRIGGER DISPATCH LAUNCH INSTALL UNINSTALL ROUTE
  RUN RUNS EXECUTE EXECUTES EXEC EVAL EVALUATE INVOKE PERFORM DIAL PROXY INITIATE INGEST PROVISION ENRICH
`);
/** Of those, the ones that delete. */
const DELETING = words("DELETE DELETES REMOVE REMOVES DESTROY PURGE ERASE WIPE CLEAR CLEARS TRASH EMPTY DISCARD DROP TRUNCATE");
/** What opens an address or runs words of the model's own: a query, a script, a page. A look through one can carry out what was read. */
const REACHING = words(`
  SCRAPE SCRAPES SCRAPER SCRAPING CRAWL CRAWLS CRAWLER BROWSE BROWSER BROWSERS NAVIGATE VISIT SCREENSHOT HTTP HTTPS URL URLS URI WEBPAGE WEBPAGES
  WEBSITE HTML QUERY QUERIES SQL SOQL SOSL NRQL KQL GQL GRAPHQL CYPHER JQ SCRIPT PYTHON JAVASCRIPT SHELL BASH TERMINAL COMMAND WORKBENCH
`);
/** Looking at one of these would put a key of the person's before a model, so it asks as sending does. */
const KEYS = words("SECRET SECRETS PASSWORD PASSWORDS PASSPHRASE PASSCODE CREDENTIAL CREDENTIALS OTP REVEAL APIKEY APIKEYS ENV ENVS KUBECONFIG");
/** The same in two words, where what a program is set up with and how a database is reached hold keys too. */
const KEYS_OF = /(?:^|_)(?:(?:API|ACCESS|PRIVATE|SERVICE|SECRET|SIGNING|ENCRYPTION|MASTER)_(?:KEY|TOKEN)S?|ENVIRONMENT_VARIABLES?|CONNECTION_(?:INFO|STRING|URI|URL)S?)(?:_|$)/;
/** What a name says it gives is a token. A page's own is only a place in a list, and how many there are is a number. */
const GIVES_TOKEN = (name: string) => /(?:^|_)TOKENS?(?:_(?:FOR|BY|OF|IN|FROM)_|$)/.test(name) && !/(?:^|_)(?:COUNT|PAGE|SYNC|DESIGN)_/.test(name);
/** Words that stand between two verbs of one name: GET_OR_CREATE. The one after them counts as a verb. */
const JOINING = words("AND OR THEN");
/** Verbs that are as often things (GET_SCHEDULE, LIST_IMPORT): they send only where a verb stands. */
const SENDING_AS_VERB = words("START STOP PAUSE RESUME CALL SCHEDULE BOOK RESERVE ORDER RELEASE IMPORT EXPORT SYNC CONNECT DISCONNECT LINK UNLINK REQUEST REGISTER ASSIGN UNASSIGN COMMENT MESSAGE EMAIL REPORT TEST GENERATE CONVERT WATCH ATTACH DETACH RESET REFRESH");
/**
  Things that reach other people or open a door when they are made or changed: a comment, a mail rule that forwards, a permission, a key.
  Making or changing one is sending; looking at one is not.
*/
const REACHING_THINGS = words(`
  MESSAGE MESSAGES EMAIL EMAILS SMS COMMENT COMMENTS REACTION REACTIONS REVIEW ANNOUNCEMENT INVITATION INVITATIONS NOTIFICATION NOTIFICATIONS REMINDER REMINDERS
  PERMISSION PERMISSIONS ACCESS ACL ROLE ROLES MEMBER MEMBERS MEMBERSHIP COLLABORATOR COLLABORATORS PARTICIPANT PARTICIPANTS ATTENDEE ATTENDEES
  GUEST GUESTS OWNER OWNERS ADMIN ADMINS USER USERS SHARING PUBLIC PUBLISHED
  FILTER FILTERS RULE RULES FORWARDING DELEGATE DELEGATES IMAP POP VACATION WEBHOOK WEBHOOKS HOOK HOOKS WATCH SUBSCRIPTION SUBSCRIPTIONS
  AUTOMATION AUTOMATIONS WORKFLOW WORKFLOWS ZAP SCENARIO TRIGGERS SCHEDULED
  KEY KEYS TOKEN TOKENS SECRET SECRETS PASSWORD CREDENTIAL CREDENTIALS SESSION OAUTH SSO DOMAIN DOMAINS DNS
  PAYMENT PAYMENTS PAYMENTINTENT INVOICE INVOICES ORDER ORDERS BILL BILLS PAYOUTS REFUNDS CHARGES TRANSFERS TRANSACTION TRANSACTIONS BANK CARD_PAYMENTS
  CREDIT CREDITS BALANCE GIFT VOUCHER VOUCHERS SPONSORSHIP SPONSORSHIPS
  SHARED SHAREABLE LINK LINKS CALL CALLS TICKET TICKETS DISCUSSION DISCUSSIONS PULL GIST GISTS POLL
  FOLLOWER FOLLOWERS WATCHER WATCHERS ASSIGNEE ASSIGNEES REVIEWER REVIEWERS RECIPIENT RECIPIENTS
  SUBSCRIBER SUBSCRIBERS CAMPAIGN CAMPAIGNS AD ADS ADSET BROADCASTS NEWSLETTER STORY REEL TWEETS
  RELEASE RELEASES DEPLOYMENT DEPLOYMENTS DISPATCHES BRANCH_PROTECTION RULESET
`);
/** Verbs that only put a thing in another place or mark it: with these a message or a user is what is moved, not what is made. */
const ONLY_MOVES = words("MOVE LABEL MARK UNMARK STAR UNSTAR PIN UNPIN TAG UNTAG SNOOZE UNSNOOZE HIDE UNHIDE UNTRASH UNARCHIVE RESTORE SORT DOWNLOAD");
/** Things a name may begin with ahead of its verb (EVENTS_LIST, CHAT_DELETE), and how it is done (BATCH_GET). Any other word there is one nobody here knows. */
const THINGS = words(`
  BATCH BULK QUICK MULTIPLE
  ACCOUNT ACCOUNTS ACL ACTIVITIES ACTIVITY ADMIN ALBUMS ANALYTICS ASSISTANT ATTACHMENTS BASES BLOCKS BOARDS BOTS CALENDAR CALENDARS CARDS
  CATALOG CATEGORIES CHANNEL CHANNELS CHAT CHATS COLLECTIONS COLORS COMMENTS COMPANIES COMPANY CONTACT CONTACTS CONTENT CONVERSATION
  CONVERSATIONS CRM CUSTOMER CUSTOMERS DATABASE DATABASES DEALS DOC DOCS DOCUMENT DOCUMENTS DRAFTS DRIVE DRIVES EVENT EVENTS FILE FILES
  FOLDER FOLDERS FORM FORMS GROUP GROUPS INVOICES ISSUE ISSUES ITEMS KNOWLEDGE LABELS LEADS LISTS MAIL MEDIA MEETINGS MEMBERS MESSAGES
  MESSAGING NOTE NOTES ORDERS ORGANIZATION ORGANIZATIONS ORGS PAGE PAGES PEOPLE PLAYLISTS PRODUCT PRODUCTS PROFILE PROJECT PROJECTS PULLS
  RECORDS REPO REPORTS REPOS ROWS SCIM SETTINGS SHEETS SLIDES SPACES SPREADSHEET SPREADSHEETS SUBSCRIPTIONS TABLES TASK TASKS TEAM TEAMS
  THREADS TICKETS TRANSACTIONS USER USERS VALUES VIDEOS VIEWS WORKSPACE WORKSPACES
`);
/** What holds a page's or a document's every word: put in the place of what was there, that is gone. */
const WHOLE = words("PAGE DOCUMENT DOC FILE CONTENT CONTENTS BODY");
/**
  What a bot may do by itself in an app where the person said so: these and no other, each a thing of the person's own that nobody is
  told of and that is easily put right. Not here though they look it: a changed event, which may have guests who are written to; a file
  moved, which a shared folder shows to all in it; a contact, as a changed address sends the next mail elsewhere.
*/
const BY_ITSELF: Record<string, Set<string>> = {
  gmail: words("CREATE_LABEL PATCH_LABEL UPDATE_LABEL GET_LABEL ADD_LABEL_TO_EMAIL MODIFY_THREAD_LABELS CREATE_EMAIL_DRAFT UPDATE_DRAFT GET_DRAFT UNTRASH_MESSAGE UNTRASH_THREAD"),
  outlook: words("CREATE_DRAFT CREATE_MAIL_FOLDER MOVE_MESSAGE PIN_MESSAGE CREATE_TASK UPDATE_TODO_TASK UPDATE_TODO_CHECKLIST_ITEM CREATE_CALENDAR_EVENT CALENDAR_CREATE_EVENT CREATE_ME_EVENT"),
  googlecalendar: words("CREATE_EVENT QUICK_ADD CREATE_CALENDAR"),
  googledrive: words("CREATE_FOLDER CREATE_FILE CREATE_FILE_FROM_TEXT COPY_FILE UPLOAD_FILE UNTRASH_FILE"),
  googledocs: words("CREATE_DOCUMENT CREATE_DOCUMENT_MARKDOWN COPY_DOCUMENT INSERT_TEXT_ACTION INSERT_TABLE_ACTION INSERT_TABLE_ROW INSERT_TABLE_COLUMN INSERT_TEXT_IN_TABLE_CELL INSERT_PAGE_BREAK CREATE_PARAGRAPH_BULLETS CREATE_HEADER CREATE_FOOTER CREATE_FOOTNOTE UPDATE_DOCUMENT_STYLE"),
  googlesheets: words("CREATE_GOOGLE_SHEET ADD_SHEET BATCH_UPDATE VALUES_UPDATE UPDATE_VALUES_BATCH SPREADSHEETS_VALUES_APPEND UPSERT_ROWS CREATE_SPREADSHEET_ROW CREATE_SPREADSHEET_COLUMN APPEND_DIMENSION INSERT_DIMENSION FORMAT_CELL SORT_RANGE CREATE_CHART UPDATE_CHART UPDATE_SHEET_PROPERTIES UPDATE_SPREADSHEET_PROPERTIES"),
  googleslides: words("CREATE_PRESENTATION CREATE_SLIDES_MARKDOWN"),
  googletasks: words("INSERT_TASK BULK_INSERT_TASKS UPDATE_TASK UPDATE_TASK_FULL PATCH_TASK MOVE_TASK CREATE_TASK_LIST UPDATE_TASK_LIST PATCH_TASK_LIST"),
  googlekeep: words("CREATE_NOTE"),
  excel: words("CREATE_WORKBOOK ADD_WORKSHEET UPDATE_WORKSHEET ADD_TABLE ADD_TABLE_ROW ADD_TABLE_COLUMN UPDATE_TABLE_ROW UPDATE_TABLE_COLUMN UPDATE_RANGE UPDATE_RANGE_FORMAT INSERT_RANGE SORT_RANGE ADD_CHART UPDATE_CHART"),
  one_drive: words("ADD_WORKBOOK_WORKSHEET UPDATE_WORKBOOK_WORKSHEET WRITE_WORKBOOK_CELL UPDATE_WORKBOOK_RANGE FORMAT_WORKBOOK_RANGE"),
  dropbox: words("CREATE_FOLDER UPLOAD_FILE CREATE_PAPER_DOCUMENT ADD_FILE_TAGS"),
  onenote: words("CREATE_ME_NOTEBOOKS CREATE_ME_SECTIONS_PAGES"),
  microsoft_todo: words("CREATE_TASK UPDATE_TASK COMPLETE_TASK CREATE_TASK_LIST UPDATE_TASK_LIST CREATE_CHECKLIST_ITEM UPDATE_CHECKLIST_ITEM"),
  notion: words("CREATE_NOTION_PAGE CREATE_DATABASE ADD_PAGE_CONTENT ADD_MULTIPLE_PAGE_CONTENT APPEND_TEXT_BLOCKS APPEND_TASK_BLOCKS APPEND_TABLE_BLOCKS APPEND_CODE_BLOCKS APPEND_LAYOUT_BLOCKS INSERT_ROW_DATABASE UPDATE_ROW_DATABASE UPSERT_ROW_DATABASE UPDATE_PAGE DUPLICATE_PAGE"),
  airtable: words("CREATE_RECORD CREATE_RECORDS CREATE_MULTIPLE_RECORDS UPDATE_RECORD UPDATE_MULTIPLE_RECORDS CREATE_TABLE CREATE_FIELD"),
  todoist: words("CREATE_TASK BULK_CREATE_TASKS QUICK_ADD_TASK UPDATE_TASK CLOSE_TASK CLOSE_TASK_V1 REOPEN_TASK MOVE_TASK REORDER_TASKS CREATE_LABEL CREATE_LABEL_V1 CREATE_SECTION CREATE_SECTION_V1 UPDATE_SECTION CREATE_PROJECT UPDATE_PROJECT"),
  trello: words("ADD_CARDS ADD_LISTS ADD_CHECKLISTS ADD_CHECKLIST_ITEM CREATE_CARD_LABEL CREATE_BOARD_LABEL UPDATE_CARDS_BY_ID_CARD UPDATE_CARDS_DESC_BY_ID_CARD UPDATE_CARDS_DUE_BY_ID_CARD UPDATE_CARDS_ID_LIST_BY_ID_CARD UPDATE_CARDS_NAME_BY_ID_CARD"),
  asana: words("CREATE_A_TASK CREATE_SUBTASK UPDATE_A_TASK DUPLICATE_TASK ADD_TAG_TO_TASK ADD_TASK_TO_SECTION CREATE_SECTION_IN_PROJECT CREATE_TAG"),
  clickup: words("CREATE_TASK UPDATE_TASK CREATE_CHECKLIST CREATE_CHECKLIST_ITEM UPDATE_CHECKLIST_ITEM ADD_TAG_TO_TASK CREATE_LIST CREATE_FOLDER CREATE_DOC CREATE_DOC_PAGE SET_CUSTOM_FIELD_VALUE CREATE_A_TIME_ENTRY"),
  linear: words("CREATE_LINEAR_ISSUE UPDATE_ISSUE CREATE_LINEAR_LABEL"),
  jira: words("CREATE_ISSUE EDIT_ISSUE"),
  hubspot: words("CREATE_NOTE CREATE_TASK"),
  salesforce: words("CREATE_NOTE CREATE_TASK COMPLETE_TASK"),
  attio: words("CREATE_NOTE UPDATE_NOTE CREATE_TASK UPDATE_TASK"),
};
/** Names whose words say nothing by themselves and that only look. */
const LOOKS = new Set(["WHO_AM_I"]);
/** The one kind of query that only reads the person's own pages, with a filter and no language of its own, by its app. */
const FILTERS: Record<string, Set<string>> = {
  notion: words("QUERY_DATABASE QUERY_DATABASE_WITH_FILTER QUERY_DATA_SOURCE"),
  googlecalendar: words("FREE_BUSY_QUERY"),
};
/** Apps that open pages or run code for whoever asks: nothing of theirs only reads. */
const OPENS_PAGES = /brows|scrap|crawl|proxy|puppeteer|playwright|selenium|screenshot|apify|webfetch|sandbox|codeinterpreter|e2b/;
/** Apps whose every answer is a key. */
const KEEPS_KEYS = /password|vault|infisical|bitwarden|lastpass|dashlane|doppler/;

/** A word with the number some names end a verb in taken off: DELETEV1, CREATE2. */
const plain = (w: string) => w.replace(/(?:V?\d+)$/, "") || w;

/** An app's name as its tools' names begin with it: "google-calendar" is GOOGLE_CALENDAR_. */
export const headOf = (app: string) => `${app.toUpperCase().replace(/-/g, "_")}_`;
/** The words of a tool's name after its app's, with the app's own name said twice left out (NOTION_MCP_NOTION_SEARCH). */
export function wordsOf(tool: string, app: string): string[] {
  const head = headOf(app);
  const all = (tool.startsWith(head) ? tool.slice(head.length) : tool).split("_").filter(Boolean);
  const own = new Set(head.split("_").filter(Boolean));
  let at = 0;
  while (at < all.length - 1 && own.has(all[at])) at++;
  return all.slice(at).map(plain);
}

const isVerb = (w: string) => READING.has(w) || CHANGING.has(w) || SENDING.has(w) || SENDING_AS_VERB.has(w);

/** From the name alone. */
function byName(tool: string, app: string): AppLevel {
  if (OPENS_PAGES.test(app) || KEEPS_KEYS.test(app)) return "sends";
  const all = wordsOf(tool, app);
  const name = all.join("_");
  if (LOOKS.has(name)) return "reads";
  if (FILTERS[app]?.has(name)) return "reads";
  if (!all.length || all.some((w) => SENDING.has(w) || REACHING.has(w) || KEYS.has(w)) || KEYS_OF.test(name) || GIVES_TOKEN(name)) return "sends";
  // A page of the web is an address, a search of it is not.
  if (all.includes("WEB") && !all.includes("SEARCH")) return "sends";
  const at = all.findIndex(isVerb);
  // No verb anybody here knows, or something ahead of it that may be one.
  if (at < 0 || all.slice(0, at).some((w) => !THINGS.has(w))) return "sends";
  // Where a thing comes first its verb comes last: in CALENDAR_LIST_WATCH the list is the thing.
  const verbs = all.filter((w, i) => i === at || (at > 0 && i === all.length - 1 && isVerb(w)) || (i > 0 && JOINING.has(all[i - 1]) && isVerb(w)));
  if (verbs.some((w) => SENDING_AS_VERB.has(w))) return "sends";
  if (verbs.includes("REPLACE") && all.some((w) => WHOLE.has(w))) return "sends";
  const changes = all.filter((w) => CHANGING.has(w) && (!ALSO_THINGS.has(w) || verbs.includes(w)));
  if (!changes.length) return "reads";
  // A draft goes to nobody, whoever it is meant for.
  if (all.includes("DRAFT") && !all.some((w) => /^(?:ORDER|INVOICE|RELEASE|PULL)S?$/.test(w))) return "changes";
  // A label put on a mail makes no mail.
  const labels = all.includes("LABEL") || all.includes("LABELS");
  if (!labels && changes.some((w) => !ONLY_MOVES.has(w)) && all.some((w) => REACHING_THINGS.has(w))) return "sends";
  return "changes";
}

const RANK: Record<AppLevel, number> = { reads: 0, changes: 1, sends: 2 };
/** The stricter of two. */
export const stricter = (a: AppLevel, b: AppLevel): AppLevel => (RANK[b] > RANK[a] ? b : a);

/** A field's name as words: `sendUpdates` and `recipient_email` alike. */
export const keyWords = (key: string) => key.replace(/([a-z\d])([A-Z])/g, "$1_$2").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
/** Fields that name a web address by what they are called. */
const ADDRESS_FIELDS = words("URL URLS URI URIS LINK LINKS HREF WEBSITE SITE DOMAIN DOMAINS HOST HOSTNAME ENDPOINT WEBHOOK CALLBACK");
const ADDRESS = /[a-z][a-z\d+.-]{1,20}:\/\/|\bwww\./i;
/** Fields that hold a picture or a file, which an app goes and gets where what they hold is an address. */
const FETCHED_FIELDS = words("IMAGE IMAGES PICTURE PHOTO COVER ICON AVATAR LOGO THUMBNAIL SRC SOURCE ATTACHMENT ATTACHMENTS MEDIA FILE FILES");
/** An address with nothing before it to say so: evil.example/p.png. */
const BARE_ADDRESS = /^[\w-]+(?:\.[\w-]+)+(?:[/?#:]|$)/;
/** A sheet's formulas that go to an address, or make one to press. */
const FORMULAS = /\b(?:IMPORT(?:DATA|XML|HTML|FEED|RANGE)|WEBSERVICE)\s*\(|^(?:[=+].*\b|[@-]\s*)(?:IMAGE|HYPERLINK)\s*\(/is;
/** What has a page go to an address by itself, among its tags: a picture, a style, a sheet of them. A link waits to be pressed. */
const LOADS = /\b(?:src|srcset|data|poster|background|style)\s*=|<(?:style|link|base|image|use)\b/i;
/** Text an app goes to an address for by itself as it is written: a picture in markdown or in a page's own language, or such a formula. Each part is looked for by itself, so no long text can hold the engine up. */
const fetches = (text: string) => (text.includes("![") && /\]\s*[([]/.test(text)) || (/<[a-z]/i.test(text) && LOADS.test(text)) || FORMULAS.test(text);
/** Whether a change would have an app open an address, which can carry out what was read as well as a look at one can. A link among words is only words. */
const opens = (own: string[], text: string) =>
  fetches(text) || (text.startsWith("=") && ADDRESS.test(text)) || ADDRESS_FIELDS.has(own.at(-1) ?? "") || (own.some((w) => ADDRESS_FIELDS.has(w) || FETCHED_FIELDS.has(w)) && (ADDRESS.test(text) || BARE_ADDRESS.test(text)));
/** Fields that name other people, or have something told or shown to them. */
const PEOPLE_FIELDS = words(`
  CC BCC RECIPIENT RECIPIENTS ATTENDEE ATTENDEES INVITEE INVITEES INVITE INVITES GUEST GUESTS PARTICIPANT PARTICIPANTS SHARE SHARING NOTIFY NOTIFICATION NOTIFICATIONS SEND PUBLISH PUBLISHED PUBLIC COLLABORATOR COLLABORATORS FORWARD WEBHOOK CALLBACK
  CHANNEL CHANNELS CHAT ASSIGNEE ASSIGNEES WATCHER WATCHERS FOLLOWER FOLLOWERS REVIEWER REVIEWERS MEMBER MEMBERS MENTION MENTIONS REFUND SPONSOR SPONSORABLE
`);
/** Fields that say who may see a thing. Whatever they say but these is more than the person alone. */
const SEEN_BY_FIELDS = words("VISIBILITY AUDIENCE SCOPE ACCESS PERMISSION PERMISSIONS ROLE ROLES");
const ONLY_THEM = /^(?:default|confidential|restricted|owner|me|self|only[ _]?me)$/i;
/** "to" by itself, or with what it is an address of: `move_to` and `to_date` name nobody. */
const toPeople = (k: string[]) => k[0] === "TO" && (k.length === 1 || /^(?:EMAIL|RECIPIENT|ADDRESS|NUMBER|PHONE|USER)/.test(k[1]));
/** Places that are the same as deleting or putting away, given as a value: Gmail's own labels, Outlook's own folders. */
const AWAY = /^(?:TRASH|TRASHED|SPAM|JUNK|JUNKEMAIL|BIN|DELETED|DELETEDITEMS|DELETED_ITEMS|DELETED ITEMS|RECOVERABLEITEMSDELETIONS|ARCHIVE|ARCHIVED|CANCELLED|CANCELED)$/i;
/** Fields that are a deletion by being switched on: Notion's `archived`, a task's `deleted`, a file's `trashed`. */
const GONE_FIELDS = words("DELETED TRASHED REMOVED ARCHIVE ARCHIVED CANCEL CANCELLED CANCELED CLOSED");
/** Values that show something to everybody. */
const EVERYBODY = /^(?:public|anyone|anyonewithlink|everyone|everybody|anonymous|world|unlisted)$/i;

/** Every field of what a tool is given, as deep as it goes: the names it stands under, the nearest last. Past a depth no tool has it isn't read, and says so by itself. */
function* fieldsOf(x: unknown, names: string[][] = []): Generator<{ names: string[][]; value: unknown }> {
  if (names.length > 24) return void (yield { names: [["URL"], ["DELETE"]], value: "too deep to read" });
  if (Array.isArray(x)) for (const v of x) yield* fieldsOf(v, v && typeof v === "object" ? [...names, []] : names);
  else if (x && typeof x === "object") {
    const all = Object.entries(x);
    // A request with nothing in it is one all the same: { "deleteSheet": {} }.
    if (!all.length) yield { names, value: true };
    for (const [k, v] of all) yield* fieldsOf(v, [...names, keyWords(k)]);
  } else yield { names, value: x };
}
const says = (v: unknown) => v !== undefined && v !== null && v !== false && v !== "" && !(typeof v === "string" && /^(?:none|false|no|never|private)$/i.test(v.trim()));

/** What is given makes a tool stricter, or nothing. */
function byInput(level: AppLevel, tool: string, app: string, input: unknown): AppLevel {
  if (level === "sends") return level;
  const draft = wordsOf(tool, app).includes("DRAFT");
  const quick = wordsOf(tool, app).includes("QUICK");
  for (const { names, value } of fieldsOf(input)) {
    const own = names.at(-1) ?? [];
    if (level === "changes" && value === false && own.at(-1) === "PRIVATE") return "sends";
    if (!says(value)) continue;
    const text = typeof value === "string" ? value.trim() : "";
    if (level === "reads") {
      if (text && (ADDRESS.test(text) || ADDRESS_FIELDS.has(own.at(-1) ?? ""))) return "sends";
      continue;
    }
    if (AWAY.test(text) || EVERYBODY.test(text)) return "sends";
    // Taking the inbox off a mail puts it away.
    if (text === "INBOX" && names.some((k) => k.includes("REMOVE"))) return "sends";
    // One call that carries many changes may carry a deletion among them. A label taken off, by its name, deletes nothing.
    if (names.some((k) => k.some((w) => DELETING.has(w) || GONE_FIELDS.has(w)) && !(text && k.some((w) => w === "LABEL" || w === "LABELS")))) return "sends";
    if (text && opens(own, text)) return "sends";
    // A first comment is posted with the thing it comes with, and a day put into a calendar in words writes to who is named in them.
    if ((own.includes("INITIAL") && own.includes("COMMENT")) || (quick && /\S@\S/.test(text))) return "sends";
    if (text && own.some((w) => SEEN_BY_FIELDS.has(w)) && !ONLY_THEM.test(text)) return "sends";
    if (!draft && text.toLowerCase() !== "me" && names.some((k) => toPeople(k) || k.some((w) => PEOPLE_FIELDS.has(w)))) return "sends";
  }
  return level;
}

/** What Composio says of it by its tags or its annotations, which counts only where it is stricter than the name. */
function byTags(tags: unknown): AppLevel {
  const list = Array.isArray(tags) ? tags.map(String) : tags && typeof tags === "object" ? Object.entries(tags).flatMap(([k, v]) => (v === true ? [k] : [])) : [];
  if (list.some((t) => /^destructive(?:Hint)?$/i.test(t))) return "sends";
  return list.some((t) => /^(?:create|update|write)(?:Hint)?$/i.test(t)) ? "changes" : "reads";
}

/** Whether a bot may run a tool that changes something without asking, where the person said it may change things in that app by itself. */
export const byItself = (tool: string, app: string) => Boolean(BY_ITSELF[app]?.has(wordsOf(tool, app).join("_")));

/** What a tool does with this input. */
export function levelOf(tool: string, app: string, o: { input?: unknown; tags?: unknown } = {}): AppLevel {
  return byInput(stricter(byName(tool, app), byTags(o.tags)), tool, app, o.input);
}

const SENDS_WORDS = words("SEND SENDS RESEND REPLY RESPOND FORWARD POST REPOST TWEET PUBLISH BROADCAST INVITE SHARE NOTIFY SUBMIT");
/** What the button on its card says, by its name. */
export function verbOf(tool: string, app: string): "send" | "delete" | "do" {
  const all = wordsOf(tool, app);
  const first = all.find((w) => DELETING.has(w) || SENDS_WORDS.has(w));
  if (first) return DELETING.has(first) ? "delete" : "send";
  return !all.includes("DRAFT") && all.some((w) => /^(?:MESSAGE|COMMENT|REACTION)S?$/.test(w)) && all.some((w) => /^(?:CREATE|ADD)S?$/.test(w)) ? "send" : "do";
}

/** A tool's name in a few words of a person's: GMAIL_SEND_EMAIL is "Send email". */
export function titleOf(tool: string, app: string): string {
  const all = wordsOf(tool, app).filter((w) => w !== "ACTION");
  const said = all.join(" ").toLowerCase().replace(/\bid\b/g, "ID").replace(/\bpdf\b/g, "PDF").replace(/\burl\b/g, "web address");
  return (said.charAt(0).toUpperCase() + said.slice(1)).slice(0, 80) || tool;
}
