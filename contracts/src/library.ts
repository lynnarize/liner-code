/*
  The Library: what your agents made that you can open and look at, across your projects, one entry per thing (an app they
  run, a page they showed you, a design, a document, a picture), never the sessions themselves and never every file they
  changed. The engine keeps the list (engine/src/library.ts); the Library page shows it (ui/src/app/LibraryPage.tsx).
*/
export type LibraryKind = "app" | "page" | "design" | "document" | "picture";

/**
  One thing in the Library. `id` is the same for every version of it. `at`: when it was last made or changed. `fresh`: made or
  changed since the Library was first there and not opened since (the sidebar counts these). `from`: the session that made it,
  unset once that session is deleted. `botId`: the bot whose work made it, kept when its session is gone. What it is follows its kind:
  - app: a dev server of the folder's .claude/launch.json that has run. `app.url` is its address while it runs; `shot` is when
    its picture was last taken, unset when there is none.
  - page: an HTML page shown in a chat (`shown`), or an .html file an agent added (`path`).
  - design: a design file of a project (`design.file`), or one a Code session showed (`design.threadId` and `design.id`).
  - document, picture: a file an agent added, `path` from its folder, `ext` without its dot, in lower case.
*/
export type LibraryItem = {
  id: string;
  kind: LibraryKind;
  name: string;
  projectId: string;
  at: number;
  fresh?: true;
  from?: { threadId: string; title: string; archived?: true };
  botId?: string;
  path?: string;
  ext?: string;
  shown?: true;
  design?: { file: string } | { threadId: string; id: string };
  app?: {
    state: "running" | "starting" | "stopped";
    port: number;
    url?: string;
    /** Why it ended, when it ended badly. */
    ended?: string;
    /**
      The port it answers on is its own: the one its entry names or the one the launcher gave it, never one it only printed and
      never the engine's. Only then may the app load it to take a picture by itself.
    */
    own?: true;
  };
  shot?: number;
};

/**
  What one thing holds, for its preview. html: a page, drawn only in the sealed frame (Page.tsx). text: a document in words
  (`cut`: only its start). data: a picture, or an app's last picture, as base64. none: nothing the app can draw (a PDF, a
  spreadsheet); it still opens in the app this computer has for it.
*/
export type LibraryContent = { kind: "html"; html: string } | { kind: "text"; text: string; cut?: true } | { kind: "data"; mime: string; data: string } | { kind: "none" };

/**
  The still picture of a page in a file, or of one frame of a design that draws itself by script (`part`, the frame's id): what
  the Library shows in place of a page that would run there. The desktop app takes it out of sight, and the engine keeps it.
  `data`: the last one, a JPEG as base64. `stale`: none yet, or what it shows may have changed since. `at`: the engine's time as
  it answered, handed back with a picture taken then, so a change made while it was being taken makes that one stale. `url`: where
  a page's file is served on this computer, for taking it (the app knows a design's address itself).
*/
export type LibraryPicture = { at: number; data?: string; stale?: true; url?: string };
