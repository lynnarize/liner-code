/*
  Settings' places: their ids, names and groups, the words a search finds each by, and where every old place went.
  Kept apart from Settings.tsx (no React here) so a test can read it. Thirteen places since 2026-12-25: each is one page of groups, whose
  names are a list of their own in the bar over the page (settings/Jumps.tsx). They come as one with no heading, two named ones, and the last at
  the foot of the list.
*/

import { endpointRef, type ProviderId } from "../../../../contracts/src/index.ts";

export type SettingsPage = "general" | "appearance" | "tools" | "agents" | "permissions" | "vault" | "bots" | "projects" | "computers" | "connections" | "plan" | "maintenance" | "about";
/** "" is the first group of places, "foot" the last; neither shows a heading. */
export type PlaceGroup = "" | "Agents" | "Where work happens" | "foot";

/**
  One group of a page: `at` is the anchor its section wears (parts.tsx), or, starting with @, a page of its own inside the
  place, which isn't among the page's groups and is found by a search through the row that opens it (parts.tsx OpenRow `to`). `words`: what a search finds it by beside its name and its
  rows' own words. `finds`: what is set by a picture there, which has no row of its own, so a search has a line for it. `needs`: the page shows
  it only once another computer is added, so until then it isn't named in the bar and no search finds it.
*/
export type PlacePart = { at: string; label: string; words: string; finds?: { label: string; words: string }[]; needs?: "computers" };
/** `tag`: New for a place that just arrived, Soon for one that says what is coming and does nothing yet. */
export type Place = { id: SettingsPage; label: string; group: PlaceGroup; words: string; tag?: "new" | "soon"; parts: PlacePart[] };

/** Pages inside a place, which open over its own page and go back to it. */
export const KEYBOARD_PAGE = "@keyboard";
export const THEMES_PAGE = "@themes";
export const CLASSES_PAGE = "@classes";
export const MODEL_PAGE = "@add-model";
export const ACCOUNT_PAGE = "@add-account";
export const AGENT_PAGE = "@add-agent";
export const LOOSE_PAGE = "@loose-models";
export const GITHUB_PAGE = "@github";
export const GITLAB_PAGE = "@gitlab";
export const BITBUCKET_PAGE = "@bitbucket";
export const LINEAR_PAGE = "@linear";
export const HOSTS_PAGE = "@hosts";
export const COPIES_PAGE = "@copies";
export const IN_USE_PAGE = "@in-use";
export const REACH_PAGE = "@reach";
export const PING_PAGE = "@ping";
export const LEVELS_PAGE = "@levels";
export const RULES_PAGE = "@cleanup-rules";
export const FREED_PAGE = "@freed";
export const RUNNING_PAGE = "@running";
export const VERSIONS_PAGE = "@tool-versions";
export const ARCHIVE_PAGE = "@archive";

/** "On this Mac", or on a PC. Plain Node (a test) has no window and reads the Mac's. */
const ON_HERE = (globalThis as { window?: { linerShell?: { platform?: string } } }).window?.linerShell?.platform === "win32" ? "On this PC" : "On this Mac";

/** Each place: its name, where it sits, its groups in the page's order, and the words a search finds them by (every setting has some, here or on its row). */
export const PLACES: Place[] = [
  {
    id: "general",
    label: "General",
    group: "",
    words: "",
    parts: [
      { at: "basics", label: "Basics", words: "your name user name profile language bahasa indonesia english inggris translate translation opens open launch design security canvas front end" },
      { at: "sessions", label: "New sessions", words: "start starts starting work style lead coder team model worktree checkout where they work permissions" },
      { at: "notifications", label: "Notifications", words: "notifications notify alert dock badge sound sounds feedback taskbar tray menu bar notification area tell me when a session needs me" },
      { at: "limits", label: "Limits", words: "budget spend spending limit usage carry on reset go on opencode go key sign-in limits hermes" },
      { at: "writing", label: "Writing", words: "enter queue steer writing a message send check precheck prompt draft split tasks unrelated subject quick haiku edits changed files share between turns" },
      { at: "voice", label: "Voice", words: "voice dictation dictate microphone mic speech speak talk listen language downloaded" },
      { at: "finished", label: "Finished sessions", words: "done settle settled merge tidying tidy tidy up archive when quiet" },
      { at: "keyboard", label: "Keyboard", words: "keyboard shortcut shortcuts keys hotkey command keybindings json record all shortcuts" },
      { at: KEYBOARD_PAGE, label: "All shortcuts", words: "keyboard shortcut shortcuts keys hotkey command keybindings json record" },
    ],
  },
  {
    id: "appearance",
    label: "Appearance",
    group: "",
    words: "",
    parts: [
      {
        at: "theme",
        label: "Theme",
        words: "theme themes vs code mode sidebar colour color left tab sheet main button buttons",
        finds: [
          { label: "Light, dark or system", words: "look mode theme dark light system night" },
          { label: "Canvas", words: "canvas colour color grey white black midnight warm left tab sheet sidebar" },
          { label: "Highlights", words: "accent colour color blue violet teal orange rose links picked" },
          { label: "Main buttons", words: "main button buttons action send primary red ink colour color" },
        ],
      },
      { at: THEMES_PAGE, label: "Your themes", words: "theme themes vs code import json paste make colours colors" },
      {
        at: "background",
        label: "Background",
        words: "background wallpaper picture glass blur",
        finds: [
          { label: "Behind Home", words: "sea whale ascii ocean fish home behind dots dot dither dithered halftone mosaic pixel pixels wallpaper moon dusk aurora words shows in dark only light only" },
          { label: "Message box", words: "composer message box glass tint tinted clear solid" },
          { label: "Behind the work", words: "background wallpaper picture image photo blur desktop see-through shows through" },
        ],
      },
      { at: "faces", label: "Bot faces", words: "bot faces bots face border square around blink faces move", finds: [{ label: "Matrix, Sticker or Flat", words: "bot faces matrix led panel sticker stickers holographic flat plain colour bloub" }] },
      { at: "layout", label: "Layout", words: "motion animation animations animate move moves movement slide fade quick full reduce designs design page pages html panel inline chat carry on pick up cards recent uncommitted import app icon icons logo bend white sky cobalt pull request" },
    ],
  },
  {
    id: "tools",
    label: "Agent tools",
    group: "Agents",
    words: "models model tools provider",
    parts: [
      { at: "here", label: ON_HERE, words: "claude codex opencode hermes cursor grok antigravity agy gemini install sign in check checks doctor test health broken read only manual obey added by you is it working technical details check again sees pictures text only models you added model id preview fine-tune router goose amp" },
      { at: "add", label: "Add more", words: "accounts account work personal router agents you added acp registry goose amp endpoints endpoint deepseek kimi glm minimax openrouter lm studio ollama api key pictures ai pictures image" },
      { at: MODEL_PAGE, label: "Model from an API key", words: "endpoint endpoints deepseek kimi glm minimax openrouter lm studio ollama api key address protocol service" },
      { at: ACCOUNT_PAGE, label: "Another account", words: "accounts account work personal router config folder variables second sign-in" },
      { at: AGENT_PAGE, label: "Another agent", words: "agents you added acp registry goose amp gemini command of your own" },
      { at: LOOSE_PAGE, label: "Models without their tool", words: "models you added tools that aren't here remove" },
      { at: "@pictures", label: "AI pictures", words: "pictures ai pictures image takes pictures liner design" },
      { at: "keys", label: "Keys", words: "key keys api billing bills plan anthropic openai voucher promo code redeem" },
    ],
  },
  {
    id: "agents",
    label: "Agents and modes",
    group: "Agents",
    words: "",
    parts: [
      { at: "fusion", label: "Fusion", words: "fusion and review agentic features fusion pair best fast start frontier cheaper reviewer review check rounds small changes read each change", finds: [{ label: "Lead, Sidekick and Reviewer", words: "fusion lead sidekick reviewer model models best fast frontier cheaper astra opus sonnet sol luna deepseek glm kimi qwen chinese opencode go hermes read each change" }] },
      { at: "brief", label: "How the lead briefs", words: "brief briefs hand over hands work sidekick does tests builds most edits all the code only when asked your mix place them fine-tuning class classes", finds: [{ label: "What a sidekick gets", words: "brief briefs exact goal files class strong medium small place them" }] },
      { at: CLASSES_PAGE, label: "Models by class", words: "class classes strong medium small frontier mid place them not placed yet move moved sidekick automatic" },
      { at: "agents", label: "Agents", words: "agent agents team helm forge lead coder soul effort new agent run helpers escalate opus" },
      { at: "modes", label: "Modes", words: "mode modes preset presets standard workshop creator cordis custom default new task build make add-on addons plugin panel app" },
      { at: "crew", label: "Teamwork and Swarm", words: "teamwork swarm team helpers subagent subagents parallel concurrency workers readers hibernate stall monitor", finds: [{ label: "Workers and readers at once", words: "teamwork swarm subagent subagents parallel concurrency workers readers helpers side by side" }] },
    ],
  },
  {
    id: "permissions",
    label: "Permissions",
    group: "Agents",
    words: "",
    parts: [
      { at: "level", label: "Level", words: "safety permission permissions access guard destructive rm force push sudo publish commit merge always asks", finds: [{ label: "Permission level", words: "access auto manual full read only reviewer decides" }] },
      { at: "rules", label: "Rules", words: "rules rule glob globs deny allow ask command path" },
    ],
  },
  {
    id: "vault",
    label: "Vault",
    group: "Agents",
    tag: "new",
    words: "",
    parts: [{ at: "vault", label: "Keys and logins", words: "vault secret secrets key keys api password passwords login logins sign-in site token tokens credential credentials env environment variable variables keychain hidden" }],
  },
  {
    id: "bots",
    label: "Bots",
    group: "Agents",
    tag: "new",
    words: "bot bots",
    parts: [
      { at: "app", label: "In the app", words: "show hide sidebar icon" },
      { at: "setup", label: "Set up", words: "import bring transfer setup other apps first time" },
      { at: "starts", label: "Sessions they start", words: "defaults model stronger tricky jobs asks before a session" },
      { at: "between", label: "Between bots", words: "message each other pause" },
      { at: "plans", label: "Plans", words: "backup model limit" },
    ],
  },
  {
    id: "projects",
    label: "Projects and git",
    group: "Where work happens",
    words: "",
    parts: [
      { at: "projects", label: "Projects", words: "project projects folder repository add remove forget finder explorer starts with start with setup set up install worktree worktrees hook trust worktree-setup.sh scripts script run keys rules agents.md claude.md memory memory.md facts clean up its worktrees never its own folder not found find it moved relocate" },
      { at: "hosts", label: "Code hosts", words: "source control & issues source control git github gitlab bitbucket azure devops forgejo gitea tea fj cursor origin gh glab az cli sign in signed token app password linear issues issue tracker refresh" },
      { at: GITHUB_PAGE, label: "GitHub", words: "github gh pull requests issues inbox refresh signed in account projects on github" },
      { at: GITLAB_PAGE, label: "GitLab", words: "gitlab glab" },
      { at: BITBUCKET_PAGE, label: "Bitbucket", words: "bitbucket token app password" },
      { at: LINEAR_PAGE, label: "Linear", words: "linear issues api key tracker" },
      { at: HOSTS_PAGE, label: "More hosts", words: "azure devops forgejo gitea tea fj cursor origin az" },
      { at: "commits", label: "Commits and pull requests", words: "pull request pull requests pr prs merge method squash rebase last commit commits message messages style conventional template templates branch names branch prefix default branch keep pulled pull fast-forward scan new pull requests security" },
      { at: "worktrees", label: "Worktrees", words: "git worktree worktrees start in a worktree layout inside the repo liner's folder where they live drive folder in use snapshot snapshots checkpoint undo refs repositories git init", finds: [{ label: "Your folder, or a copy each", words: "git worktree worktrees start in a worktree layout inside the repo liner's folder branch" }] },
      { at: COPIES_PAGE, label: "Copies kept on", words: "where worktrees live folder drive disk another drive" },
      { at: IN_USE_PAGE, label: "Worktrees in use", words: "worktree worktrees in use show branch sessions" },
    ],
  },
  {
    id: "computers",
    label: "Computers and devices",
    group: "Where work happens",
    words: "",
    parts: [
      {
        at: "computers",
        label: "Where work runs",
        words: "environments environment computers computer other computer headless bot bot's computer grok bot server remote pair pairing code awake asleep sleeps mirror sessions elsewhere endpoints keys keep keys answer asks forget machine cloud your server vps linux where bots live new sessions run on new bots live on default where new start usual sessions from apps liner mcp ask me each time map where sessions run standby offline in use ssh",
        finds: [{ label: "Your computers", words: "environments environment map lines where sessions run server cloud vps sleep move computers headless standby offline" }],
      },
      { at: "add", label: "Add a computer", words: "instabox add a computer add environment ssh over ssh ssh config host user@host server servers devbox tunnel node pair pairing code cloud vps linux", finds: [{ label: "Instabox", words: "instabox add a computer cloud computer in the cloud api key sign in connect make" }, { label: "Your own server", words: "add a computer add environment ssh over ssh ssh config host user@host server servers devbox tunnel node vps linux" }] },
    ],
  },
  {
    id: "connections",
    label: "MCP and add-ons",
    group: "Where work happens",
    words: "",
    parts: [
      { at: "servers", label: "MCP servers", words: "addon addons add-on add-ons connection connections connect a service mcp server servers linear sentry by hand manifest version versions restore remove keys" },
      { at: "bot-apps", label: "Apps for bots", words: "composio gmail google calendar drive docs sheets outlook slack notion mail email calendar documents connect an app apps bots use sign out key" },
      { at: "panels", label: "Panels", words: "addon addons add-on add-ons panel panels app apps plugin extension version versions restore remove safe mode start without agents may offer internet network where they live" },
      { at: "apps", label: "Other apps", words: "liner mcp server outside agents outside liner code terminal claude code codex let them in apps app grok bot muse claude chatgpt connector connectors this mac internet tunnel tailscale funnel cloudflare address key keys revoke level levels read only asks first trusted webhook oauth sign-in reach let other apps in how they reach it setup command ping notify phone rename technical details tools stdio checks" },
      { at: REACH_PAGE, label: "The way in", words: "from the internet tunnel tailscale funnel cloudflare own address checks steps try again" },
      { at: PING_PAGE, label: "Ping an app", words: "webhook ping notify phone address secret tell an app" },
      { at: LEVELS_PAGE, label: "What each level allows", words: "levels read only asks first trusted technical details tools stdio" },
    ],
  },
  { id: "plan", label: "Liner plan", group: "foot", tag: "soon", words: "", parts: [{ at: "plans", label: "Plans", words: "liner plan cloud computer price plus pro soon" }] },
  {
    id: "maintenance",
    label: "Maintenance",
    group: "foot",
    words: "maintenance upkeep about and upkeep",
    parts: [
      { at: "storage", label: "Storage", words: "clean clean up cleanup tidy tidy up free space disk delete worktree worktrees merged idle not used every hour what it freed copy copies", finds: [{ label: "Free up space", words: "clean clean up cleanup tidy tidy up free space disk storage delete worktree worktrees" }] },
      { at: RULES_PAGE, label: "More rules", words: "clean up cleanup tidy delete worktree worktrees settled unchanged no commits keep uncommitted undo points snapshots pictures sent in sessions attachments screenshots engine logs" },
      { at: "updates", label: "Updates", words: "updates update upgrade version release releases new versions auto automatic every day" },
      { at: VERSIONS_PAGE, label: "Tool versions", words: "update all upgrade version versions look for versions all tools claude codex opencode hermes grok cli install" },
      { at: "running", label: "While agents work", words: "carry on after a restart restart crash awake sleep keep awake lid background checks battery saver locked balanced always processes" },
      { at: RUNNING_PAGE, label: "What’s running", words: "running processes process stop cpu memory load busy slow failures failed this week" },
      { at: "archive", label: "Archive", words: "archive archived sessions restore bring back put away" },
      { at: ARCHIVE_PAGE, label: "Archived sessions", words: "archive archived sessions restore bring back delete for good put away" },
    ],
  },
  {
    id: "about",
    label: "About",
    group: "foot",
    words: "about",
    parts: [
      { at: "version", label: "Version", words: "version update updates check for updates look again download install restart github release releases new versions" },
      { at: "data", label: "Your data", words: "data storage folder log engine log logs keychain keys on this mac sessions projects settings anonymous usage counts analytics telemetry tokens install id" },
      { at: "start", label: "Getting started", words: "setup first run demo run the setup again" },
    ],
  },
];

export const PAGE_IDS = PLACES.map((p) => p.id);

/**
  Where every old place went, and a few other names a place may be asked for by: an `lc:open-settings` event or a link from anywhere in the
  app still lands on the right page, and on the group the old place became (`at`, a Section's anchor, or the page inside the place that it opens).
*/
export const MOVED: Record<string, { page: SettingsPage; at?: string }> = {
  keyboard: { page: "general", at: KEYBOARD_PAGE },
  language: { page: "general", at: "basics" },
  notifications: { page: "general", at: "notifications" },
  themes: { page: "appearance", at: THEMES_PAGE },
  models: { page: "tools" },
  team: { page: "agents", at: "agents" },
  modes: { page: "agents", at: "modes" },
  fusion: { page: "agents", at: "fusion" },
  agentic: { page: "agents", at: "fusion" },
  safety: { page: "permissions" },
  source: { page: "projects", at: "hosts" },
  sourcecontrol: { page: "projects", at: "hosts" },
  "source-control": { page: "projects", at: "hosts" },
  worktrees: { page: "projects", at: "worktrees" },
  git: { page: "projects", at: "worktrees" },
  // The place was Liner MCP: what apps outside Liner Code may do, now the last group of MCP and add-ons.
  mcp: { page: "connections", at: "apps" },
  "liner-mcp": { page: "connections", at: "apps" },
  outside: { page: "connections", at: "apps" },
  addons: { page: "connections" },
  // About and upkeep was one place, and Maintenance before it: what it held is in the two at the foot of the list.
  upkeep: { page: "maintenance" },
  "about-and-upkeep": { page: "maintenance" },
  tidy: { page: "maintenance", at: "storage" },
  cleanup: { page: "maintenance", at: "storage" },
  // A notice's Details, and the menu's Check for Updates…: the version you have and its one button.
  updates: { page: "about", at: "version" },
  "tool-updates": { page: "maintenance", at: VERSIONS_PAGE },
  running: { page: "maintenance", at: RUNNING_PAGE },
  archive: { page: "maintenance", at: ARCHIVE_PAGE },
  data: { page: "about", at: "data" },
  // AI pictures is a page inside Agent tools (settings/AgentTools.tsx PICTURES_PAGE): Settings opens it there.
  pictures: { page: "tools", at: "@pictures" },
  // The model picker's + (Add a tool): Agent tools, at its Add more group.
  "add-tool": { page: "tools", at: "add" },
  computer: { page: "computers" },
  // Home's Add a computer: at the ways there are to add one, for the person to pick among.
  "add-computer": { page: "computers", at: "add" },
  headless: { page: "computers" },
  // Environments became Computers and devices: a link by any of its names lands there.
  environments: { page: "computers" },
  environment: { page: "computers" },
  devices: { page: "computers" },
};

/**
  One tool's own page, asked for from outside Settings as "tool:" and its id ("tool:opencode.api-fireworks", what a refused key's card
  asks for): the id, or undefined for any other name. An endpoint's id from when it ran through another tool is the endpoint's as it is now.
*/
export const toolAsked = (name: unknown): ProviderId | undefined => {
  const id = typeof name === "string" ? /^tool:([a-z]+(?:\.[\w-]+)?)$/.exec(name.trim())?.[1] : undefined;
  return id === undefined ? undefined : endpointRef(id as ProviderId);
};

/** One computer's own page, asked for from the message box, a stopped session's card or Where bots live as "computer:" and its id: the id, or undefined for any other name. */
export const computerAsked = (name: unknown): string | undefined => (typeof name === "string" ? /^computer:([\w-]{1,80})$/.exec(name.trim())?.[1] : undefined);

/** The place, and the group of it or the page inside it, that a name asks for: a place's own id, an old one, one tool's page, one computer's, or General for anything else. */
export function placeOf(name: unknown): { page: SettingsPage; at?: string } {
  const tool = toolAsked(name);
  if (tool) return { page: "tools", at: tool };
  const computer = computerAsked(name);
  if (computer) return { page: "computers", at: computer };
  const id = typeof name === "string" ? name.trim() : "";
  if ((PAGE_IDS as string[]).includes(id)) return { page: id as SettingsPage };
  return Object.hasOwn(MOVED, id) ? MOVED[id] : { page: "general" };
}

/** Whether a part's `at` names a page of its own inside the place, rather than a group to bring up on it. */
export const isInside = (at: string | undefined): at is string => at !== undefined && at.startsWith("@");
/** The page inside its place that is asked for, or null for the place itself or a group of it: one places.ts names, or a tool's own, which goes by its id and so is no group of the place. */
export const insideOf = (to: { page: SettingsPage; at?: string }): string | null => (to.at === undefined || (!isInside(to.at) && PLACES.some((p) => p.id === to.page && p.parts.some((x) => x.at === to.at))) ? null : to.at);

/** A place's groups and inside pages that its page has now. */
export const partsNow = (place: Place, now: { computers: number }): PlacePart[] => place.parts.filter((p) => p.needs !== "computers" || now.computers > 0);
/** Those of them that the bar names one of and lists: the page's groups, when there is more than one. */
export const groupsNow = (place: Place, now: { computers: number }): PlacePart[] => {
  const groups = partsNow(place, now).filter((p) => !isInside(p.at));
  return groups.length > 1 ? groups : [];
};

/** What was typed, as a test of some words: every word of it is in them, in any order and in any case. Nothing typed fits everything. */
export function fitter(query: string): (words: string) => boolean {
  const asked = query.toLowerCase().split(/\s+/).filter(Boolean);
  return (words) => {
    const said = words.toLowerCase();
    return asked.every((x) => said.includes(x));
  };
}

/** A line a search has for what is no row on a page: something a picture sets (`label`). */
export type Find = { page: SettingsPage; place: string; at: string; label: string };
/** What a search finds that isn't a row: what the pictures set, by its name and words. */
export function findsFor(query: string, now: { computers: number } = { computers: 1 }): Find[] {
  if (!query.trim()) return [];
  const fits = fitter(query);
  return PLACES.flatMap((place) =>
    partsNow(place, now).flatMap((p) => (p.finds ?? []).filter((f) => fits(`${f.label} ${f.words} ${p.label} ${place.label}`)).map((f) => ({ page: place.id, place: place.label, at: p.at, label: f.label }))),
  );
}

export type PlaceHit = { place: Place; parts: PlacePart[] };
/** The places a search finds, in their order, each with the groups and pages of it that hold what was typed. */
export function findHits(query: string, now: { computers: number } = { computers: 1 }): PlaceHit[] {
  if (!query.trim()) return PLACES.map((place) => ({ place, parts: [] }));
  const fits = fitter(query);
  const has = (x: { label: string; words: string }) => fits(`${x.label} ${x.words}`);
  return PLACES.map((place) => ({ place, parts: partsNow(place, now).filter((p) => has(p) || (p.finds ?? []).some(has)) })).filter((h) => h.parts.length > 0 || has(h.place));
}
/** The places a search finds, in their order. */
export const findPlaces = (query: string): Place[] => findHits(query).map((h) => h.place);
