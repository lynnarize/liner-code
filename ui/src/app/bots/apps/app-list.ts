/*
  The apps the pop-up Connect an app shows before anything is typed: the ones people ask for most, by kind, each with the short name
  Composio knows it by, the name it gives it, and a plain word on what it is for. All of them connect with a sign-in alone: one that
  needs a developer's own app set up first isn't here. Any other of Composio's 1,500 or so is found by its name (apps.look). No React
  and no alias imports, so plain Node can test it (engine/test/apps-ui-words.test.ts).
*/
export type KnownApp = { slug: string; name: string; line: string };
export type AppKind = { kind: string; apps: KnownApp[] };

const app = (slug: string, name: string, line: string): KnownApp => ({ slug, name, line });
export const APP_KINDS: AppKind[] = [
  { kind: "Mail and calendar", apps: [app("gmail", "Gmail", "Read, write and sort mail"), app("googlecalendar", "Google Calendar", "Events and invitations"), app("outlook", "Outlook", "Mail and calendar"), app("calendly", "Calendly", "Bookings")] },
  { kind: "Documents and files", apps: [app("googledrive", "Google Drive", "Files and folders"), app("googledocs", "Google Docs", "Documents"), app("googlesheets", "Google Sheets", "Spreadsheets"), app("excel", "Excel", "Spreadsheets"), app("notion", "Notion", "Pages and databases"), app("airtable", "Airtable", "Tables"), app("dropbox", "Dropbox", "Files and folders"), app("one_drive", "OneDrive", "Files and folders")] },
  { kind: "Messages and meetings", apps: [app("slack", "Slack", "Channels and messages"), app("microsoft_teams", "Microsoft Teams", "Chats and meetings"), app("discordbot", "Discord Bot", "Servers and channels"), app("zoom", "Zoom", "Meetings")] },
  { kind: "Projects and tasks", apps: [app("linear", "Linear", "Issues and projects"), app("jira", "Jira", "Issues and projects"), app("asana", "Asana", "Tasks and projects"), app("trello", "Trello", "Boards and cards"), app("clickup", "ClickUp", "Tasks and documents"), app("todoist", "Todoist", "To-do lists"), app("github", "GitHub", "Code and issues")] },
  { kind: "Customers and sales", apps: [app("hubspot", "HubSpot", "Contacts and deals"), app("salesforce", "Salesforce", "Contacts and deals"), app("stripe", "Stripe", "Payments and customers"), app("zendesk", "Zendesk", "Support tickets"), app("mailchimp", "Mailchimp", "Newsletters")] },
  { kind: "Design and social", apps: [app("figma", "Figma", "Designs and comments"), app("canva", "Canva", "Designs"), app("linkedin", "LinkedIn", "Posts and pages"), app("instagram", "Instagram", "Posts and messages"), app("youtube", "YouTube", "Videos and comments")] },
];
export const KNOWN_APPS: KnownApp[] = APP_KINDS.flatMap((k) => k.apps);
/** The few that the list at the foot of the bots shows before anything is typed (AppsPill.tsx), and the three whose logos say what the button is for. */
const FIRST = ["gmail", "notion", "slack", "googledrive", "github", "linear", "figma", "stripe"];
export const FIRST_APPS: KnownApp[] = FIRST.map((slug) => KNOWN_APPS.find((a) => a.slug === slug)!);
/**
  Where the person opens an app themselves, for Open Slack in its menu: a page of this list alone, opened in their browser on their press.
  An app that isn't here has no such row, as nothing Composio says of it is an address to send a person to.
*/
export const APP_SITES: Record<string, string> = {
  gmail: "https://mail.google.com/",
  googlecalendar: "https://calendar.google.com/",
  outlook: "https://outlook.office.com/mail/",
  calendly: "https://calendly.com/",
  googledrive: "https://drive.google.com/",
  googledocs: "https://docs.google.com/document/",
  googlesheets: "https://docs.google.com/spreadsheets/",
  excel: "https://excel.cloud.microsoft/",
  notion: "https://www.notion.so/",
  airtable: "https://airtable.com/",
  dropbox: "https://www.dropbox.com/home",
  one_drive: "https://onedrive.live.com/",
  slack: "https://app.slack.com/",
  microsoft_teams: "https://teams.microsoft.com/",
  discordbot: "https://discord.com/app",
  zoom: "https://zoom.us/",
  linear: "https://linear.app/",
  jira: "https://www.atlassian.com/software/jira",
  asana: "https://app.asana.com/",
  trello: "https://trello.com/",
  clickup: "https://app.clickup.com/",
  todoist: "https://app.todoist.com/",
  github: "https://github.com/",
  hubspot: "https://app.hubspot.com/",
  salesforce: "https://login.salesforce.com/",
  stripe: "https://dashboard.stripe.com/",
  zendesk: "https://www.zendesk.com/login/",
  mailchimp: "https://login.mailchimp.com/",
  figma: "https://www.figma.com/files/",
  canva: "https://www.canva.com/",
  linkedin: "https://www.linkedin.com/",
  instagram: "https://www.instagram.com/",
  youtube: "https://www.youtube.com/",
};
/** Where an app's own sign-in is on another site of its maker's, beside the one above: what stands under a sign-in page says whose it is by these (app-words.ts pageNote). */
export const APP_SIGN_INS: Record<string, string[]> = {
  notion: ["notion.com"],
  outlook: ["microsoftonline.com", "live.com"],
  excel: ["microsoftonline.com", "live.com"],
  one_drive: ["microsoftonline.com"],
  microsoft_teams: ["microsoftonline.com", "live.com"],
};
