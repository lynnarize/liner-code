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
