/*
  Settings' places: their ids, names and groups, the words a search finds each by, and where every old place went.
  Kept apart from Settings.tsx (no React here) so a test can read it. Twelve places since 2026-12-22: those that do one
  job together became one page, whose parts are named here (a row of jumps at the page's top, and a search that opens the
  right one). The groups: a first and a last with no heading (the last at the foot of the column), and two named ones between.
*/

export type SettingsPage = "general" | "appearance" | "tools" | "agents" | "permissions" | "vault" | "bots" | "projects" | "computers" | "connections" | "plan" | "about";
/** "" is the first group, "foot" the last; neither shows a heading. */
export type PlaceGroup = "" | "Agents" | "Where work happens" | "foot";

/**
  One part of a page: `at` is the anchor its section wears (parts.tsx), or, starting with @, a page of its own inside the
  place. `jump` is its name in the row of jumps; one without it is found by a search only. `needs`: the page shows it only once
  another computer is added, so until then it has no jump and no search finds it.
*/
export type PlacePart = { at: string; label: string; words: string; jump?: string; needs?: "computers" };
/** `tag`: New for a place that just arrived, Soon for one that says what is coming and does nothing yet. */
export type Place = { id: SettingsPage; label: string; group: PlaceGroup; words: string; tag?: "new" | "soon"; parts?: PlacePart[] };

/** Pages inside a place, which open over its own page and go back to it: the shortcuts in General, AI pictures in Agent tools, Archive in About and upkeep. */
export const KEYBOARD_PAGE = "@keyboard";
export const ARCHIVE_PAGE = "@archive";

/** Each place: its name, where it sits, its parts, and the words a search finds it by (every setting on its page has some here, or in its part). */
export const PLACES: Place[] = [
  {
    id: "general",
    label: "General",
    group: "",
    words: "opens open start starts launch design security canvas front end work style lead coder team model worktree checkout enter queue steer setup first run done settle settled merge budget spend spending limit usage carry on reset send check precheck prompt draft split tasks unrelated subject quick haiku edits changed files share between turns anonymous usage counts analytics telemetry tokens install id opencode go key sign-in limits hermes demo starting where they work writing a message tidying tidy tidy up more",
    parts: [
      { at: "language", label: "Language", words: "language bahasa indonesia english inggris translate translation" },
      { at: "notifications", label: "Notifications", words: "notifications notify alert dock badge sound sounds feedback taskbar tray menu bar notification area tell me when a session needs me" },
      { at: "@keyboard", label: "Keyboard", words: "keyboard shortcut shortcuts keys hotkey command keybindings json record all shortcuts" },
    ],
  },
  { id: "appearance", label: "Appearance", group: "", words: "bot faces bots face border square around matrix led panel sticker stickers holographic blink faces move carry on pick up cards recent uncommitted sea whale ascii ocean fish home behind dots dot dither dithered halftone mosaic pixel pixels wallpaper moon dusk aurora words shows in dark only light only theme themes vs code dark light mode system canvas black white midnight warm sidebar colour color left tab sheet accent color colour glass tint clear solid composer message box background wallpaper picture image photo blur desktop see-through main button buttons action send primary red design designs page pages html panel inline chat motion animation animations animate move moves movement slide fade quick full reduce app icon icons logo bend white sky cobalt" },
  { id: "tools", label: "Agent tools", group: "Agents", words: "models model tools provider claude codex opencode hermes cursor grok antigravity agy gemini install sign in key keys api billing bills plan anthropic openai voucher promo code redeem check checks doctor test health broken read only manual obey accounts account work personal router agents you added acp registry goose amp endpoints endpoint deepseek kimi glm minimax openrouter lm studio ollama pictures ai pictures image takes pictures models you added model id preview fine-tune add more added by you is it working technical details check again sees pictures text only" },
  {
    id: "agents",
    label: "Agents and modes",
    group: "Agents",
    words: "",
    parts: [
      { at: "agents", label: "Agents", jump: "Agents", words: "agent agents team helm forge lead coder soul effort new agent run helpers escalate opus" },
      { at: "modes", label: "Modes", jump: "Modes", words: "mode modes preset presets standard workshop creator cordis custom default new task build make add-on addons plugin panel app" },
      { at: "fusion", label: "Fusion and review", jump: "Fusion and review", words: "agentic features fusion pair lead sidekick best fast start model frontier cheaper astra opus sonnet sol luna deepseek glm kimi qwen chinese opencode go hermes reviewer review check rounds small changes subagent subagents parallel concurrency workers teamwork swarm team helpers fine-tuning brief briefs hand over place them" },
    ],
  },
  { id: "permissions", label: "Permissions", group: "Agents", words: "safety permission permissions access auto manual full read only reviewer decides destructive guard rm force push sudo publish commit merge always asks rules rule glob globs deny allow ask command path" },
  { id: "vault", label: "Vault", group: "Agents", tag: "new", words: "vault secret secrets key keys api password passwords login logins sign-in site token tokens credential credentials env environment variable variables keychain hidden" },
  { id: "bots", label: "Bots", group: "Agents", tag: "new", words: "bot bots defaults model stronger tricky jobs backup asks before a session message each other pause show hide sidebar icon" },
  {
    id: "projects",
    label: "Projects and git",
    group: "Where work happens",
    words: "",
    parts: [
      { at: "projects", label: "Projects", jump: "Projects", words: "project projects folder repository add remove forget finder explorer starts with start with setup set up install worktree worktrees hook trust worktree-setup.sh scripts script run keys rules agents.md claude.md memory memory.md facts clean up its worktrees never its own folder not found find it moved relocate" },
      { at: "source", label: "Source control and issues", jump: "Source control", words: "source control & issues source control git github gitlab bitbucket azure devops forgejo gitea tea fj cursor origin gh glab az cli sign in signed token app password linear issues issue tracker pull request pull requests pr prs merge method squash rebase last commit commits message messages style conventional template templates branch names branch prefix default branch keep pulled pull fast-forward refresh scan new pull requests security" },
      { at: "worktrees", label: "Worktrees", jump: "Worktrees", words: "git worktree worktrees start in a worktree layout inside the repo liner's folder where they live drive folder in use snapshot snapshots checkpoint undo refs repositories git init" },
    ],
  },
  {
    id: "computers",
    label: "Computers and devices",
    group: "Where work happens",
    words: "",
    parts: [
      { at: "computers", label: "Computers", jump: "Computers", words: "environments environment add environment ssh over ssh ssh config host user@host server servers devbox tunnel node computers computer other computer headless bot bot's computer grok bot server remote pair pairing code awake asleep sleeps mirror sessions elsewhere endpoints keys keep keys answer asks forget machine cloud add a computer your server vps linux where bots live" },
      { at: "new-on", label: "New sessions", jump: "New sessions", words: "new sessions run on new bots live on default computer server where new start usual" },
      { at: "map", label: "Where sessions run", jump: "Where sessions run", needs: "computers", words: "map where sessions run lines standby offline in use" },
      { at: "app-sessions", label: "Sessions from apps", jump: "Sessions from apps", words: "sessions from apps liner mcp start run on ask me each time" },
    ],
  },
  {
    id: "connections",
    label: "MCP and add-ons",
    group: "Where work happens",
    words: "",
    parts: [
      { at: "servers", label: "MCP servers", jump: "MCP servers", words: "addon addons add-on add-ons connection connections connect a service mcp server servers linear sentry by hand manifest version versions restore remove keys" },
      { at: "panels", label: "Panels and apps", jump: "Panels and apps", words: "addon addons add-on add-ons panel panels app apps plugin extension version versions restore remove safe mode start without agents may offer internet network where they live" },
      { at: "bot-apps", label: "Apps your bots use", jump: "Apps your bots use", words: "composio gmail google calendar drive docs sheets outlook slack notion mail email calendar documents connect an app apps bots use sign out key" },
      { at: "apps", label: "Let other apps in", jump: "Let other apps in", words: "liner mcp server outside agents outside liner code terminal claude code codex let them in apps app grok bot muse claude chatgpt connector connectors this mac internet tunnel tailscale funnel cloudflare address key keys revoke level levels read only asks first trusted webhook oauth sign-in reach let other apps in how they reach it setup command ping notify phone rename technical details tools stdio checks" },
    ],
  },
  { id: "plan", label: "Liner plan", group: "foot", tag: "soon", words: "liner plan cloud computer price plus pro soon" },
  {
    id: "about",
    label: "About and upkeep",
    group: "foot",
    words: "about version",
    parts: [
      { at: "updates", label: "Updates", jump: "Updates", words: "updates update all upgrade version release releases new versions look for versions all tools download install restart github cli claude codex opencode hermes grok auto automatic every day" },
      { at: "tidy", label: "Tidy up", jump: "Tidy up", words: "maintenance upkeep clean clean up cleanup tidy free space disk delete worktree worktrees merged idle not used settled unchanged no commits keep uncommitted undo points snapshots pictures sent in sessions attachments screenshots engine logs every hour what it freed running processes process stop cpu memory load busy slow failures failed this week carry on after a restart restart crash awake sleep keep awake lid background checks battery saver locked balanced always" },
      { at: "@archive", label: "Archive", jump: "Archive", words: "archive archived sessions restore bring back delete for good put away" },
      { at: "data", label: "Your data", jump: "Your data", words: "data storage folder log engine log keychain keys on this mac sessions projects settings" },
    ],
  },
];

export const PAGE_IDS = PLACES.map((p) => p.id);

/**
  Where every old place went (the sixteen places of 2026-12, and the fifteen before them), and a few other names a place may be
  asked for by: an `lc:open-settings` event or a link from anywhere in the app still lands on the right page, and on the part the
  old place became (`at`, a Section's anchor, or the page inside the place that it opens).
*/
export const MOVED: Record<string, { page: SettingsPage; at?: string }> = {
  keyboard: { page: "general", at: KEYBOARD_PAGE },
  notifications: { page: "general", at: "notifications" },
  models: { page: "tools" },
  team: { page: "agents", at: "agents" },
  modes: { page: "agents", at: "modes" },
  fusion: { page: "agents", at: "fusion" },
  agentic: { page: "agents", at: "fusion" },
  safety: { page: "permissions" },
  source: { page: "projects", at: "source" },
  sourcecontrol: { page: "projects", at: "source" },
  "source-control": { page: "projects", at: "source" },
  worktrees: { page: "projects", at: "worktrees" },
  git: { page: "projects", at: "worktrees" },
  // The place was Liner MCP: what apps outside Liner Code may do, now the last part of MCP and add-ons.
  mcp: { page: "connections", at: "apps" },
  "liner-mcp": { page: "connections", at: "apps" },
  outside: { page: "connections", at: "apps" },
  addons: { page: "connections" },
  updates: { page: "about", at: "updates" },
  data: { page: "about", at: "data" },
  archive: { page: "about", at: ARCHIVE_PAGE },
  maintenance: { page: "about", at: "tidy" },
  // Maintenance's cards, for a link straight to one (the low-memory notice opens What's running).
  cleanup: { page: "about", at: "cleanup" },
  running: { page: "about", at: "running" },
  // AI pictures is a page inside Agent tools (settings/AgentTools.tsx PICTURES_PAGE): Settings opens it there.
  pictures: { page: "tools", at: "@pictures" },
  // The model picker's + (Add a tool): Agent tools, at its Add more group.
  "add-tool": { page: "tools", at: "add" },
  computer: { page: "computers" },
  headless: { page: "computers" },
  // Environments became Computers and devices: a link by any of its names lands there.
  environments: { page: "computers" },
  environment: { page: "computers" },
  devices: { page: "computers" },
};

/** The place, and the part of it, that a name asks for: a place's own id, an old one, or General for anything else. */
export function placeOf(name: unknown): { page: SettingsPage; at?: string } {
  const id = typeof name === "string" ? name.trim() : "";
  if ((PAGE_IDS as string[]).includes(id)) return { page: id as SettingsPage };
  return Object.hasOwn(MOVED, id) ? MOVED[id] : { page: "general" };
}

/** Whether a part's `at` names a page of its own inside the place, rather than a group to bring up on it. */
export const isInside = (at: string | undefined): at is string => at !== undefined && at.startsWith("@");

/** A place's parts that its page shows now. */
export const partsNow = (place: Place, now: { computers: number }): PlacePart[] => (place.parts ?? []).filter((p) => p.needs !== "computers" || now.computers > 0);

export type PlaceHit = { place: Place; parts: PlacePart[] };
/** What a search finds, in the places' order: each place whose name, words or parts hold what was typed, with the parts that do. */
export function findHits(query: string, now: { computers: number } = { computers: 1 }): PlaceHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return PLACES.map((place) => ({ place, parts: [] }));
  const has = (x: { label: string; words: string }) => `${x.label} ${x.words}`.toLowerCase().includes(q);
  return PLACES.map((place) => ({ place, parts: partsNow(place, now).filter(has) })).filter((h) => h.parts.length > 0 || has(h.place));
}
/** The places a search finds, in their order. */
export const findPlaces = (query: string): Place[] => findHits(query).map((h) => h.place);

/**
  Where Enter goes from a search: the place whose name starts with what was typed, else the part whose name or old name does, else
  the first thing found, at its part when only a part holds the words.
*/
export function firstOf(query: string, now?: { computers: number }): { page: SettingsPage; at?: string } | undefined {
  const q = query.trim().toLowerCase();
  const hits = findHits(query, now);
  if (!q || !hits.length) return undefined;
  const named = hits.find((h) => h.place.label.toLowerCase().startsWith(q));
  if (named) return { page: named.place.id };
  // A part by its name, then by the first of its words, which is what the place it was used to be called.
  for (const said of ["label", "words"] as const) {
    for (const h of hits) {
      const part = h.parts.find((p) => p[said].toLowerCase().startsWith(q));
      if (part) return { page: h.place.id, at: part.at };
    }
  }
  const { place, parts } = hits[0];
  const own = `${place.label} ${place.words}`.toLowerCase().includes(q);
  return own || !parts.length ? { page: place.id } : { page: place.id, at: parts[0].at };
}
