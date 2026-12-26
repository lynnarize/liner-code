/*
  Which page a change of face keeps, in its own file so the engine's tests can read it: face.ts brings React
  and a stylesheet with it, which Node cannot load (plans/layout L02).
*/
// The pages a face draws itself: its Home and a session. Every other page (Add-ons, Usage, the Library, an app) is reached
// from Liner Code's sidebar, so a change of face leaves it: the paper would otherwise keep it under another face's sidebar.
export const keptOnFaceChange = (kind: string) => kind === "home" || kind === "session";

/*
  Whether a design shows in Liner Design, for ⌘W (File › Close Design): the face draws its own page, on a design's tab (not
  Design Home), with no Settings over it. Add-ons is reached from Liner Design's sidebar too, and the Library by its key, and over them the
  design is out of sight: ⌘W there closes the window as ever, never a tab nobody sees.
*/
export const designOnScreen = (face: string, view: { kind: string }, o: { settings: boolean; tab: string; home: string }) => face === "design" && keptOnFaceChange(view.kind) && !o.settings && o.tab !== o.home;

/*
  The sessions the paper draws, so a notification for one of them can wait: a face keeps a Code session as its view while it
  draws its own (Liner Security its scan or none, Liner Design its tab's session or Design Home), so a Code session counts as
  on screen only in Code, either side of Open beside.
*/
export function shownSessions(face: string, view: { kind: string; id?: string }, o: { besideId?: string; designThreadId?: string; secThreadId?: string; botChatId?: string }): string[] {
  // Under Security and Design only Home and a session are the face's own pages (App.tsx); any other page shows no session.
  const own = view.kind === "home" || view.kind === "session";
  // A bot's page in Code shows its chat (`botChatId`, the chat of the bot it shows), and a group's page its group chat.
  const ids = face === "security" && own ? [o.secThreadId] : face === "design" && own ? [o.designThreadId] : view.kind === "session" ? [view.id, o.besideId] : view.kind === "bot" || view.kind === "group" ? [o.botChatId] : [];
  return ids.filter((x): x is string => Boolean(x));
}
