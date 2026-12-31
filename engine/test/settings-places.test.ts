// Settings' thirteen places (ui/src/app/settings/places.ts): every old place still opens the group its settings went to, every place sits
// in one of the four groups of the list, a search finds a setting by every word it ever did, the list of places never changes shape, and the bar names the group you're at.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { partShown } from "../../ui/src/app/settings/part-shown.ts";
import { ACCOUNT_PAGE, AGENT_PAGE, ARCHIVE_PAGE, BITBUCKET_PAGE, CLASSES_PAGE, COPIES_PAGE, findHits, findPlaces, findsFor, fitter, FREED_PAGE, GITHUB_PAGE, GITLAB_PAGE, groupsNow, HOSTS_PAGE, IN_USE_PAGE, insideOf, isInside, KEYBOARD_PAGE, LEVELS_PAGE, LINEAR_PAGE, LOOSE_PAGE, MODEL_PAGE, MOVED, PAGE_IDS, partsNow, PING_PAGE, PLACES, placeOf, REACH_PAGE, RULES_PAGE, RUNNING_PAGE, THEMES_PAGE, toolAsked, VERSIONS_PAGE } from "../../ui/src/app/settings/places.ts";

const ui = (p: string) => readFileSync(fileURLToPath(new URL(`../../ui/src/app/${p}`, import.meta.url)), "utf8");
/** Everything a place's page is written in, to look for an anchor in. */
const pages = [...["General", "Voice", "Keyboard", "Appearance", "Permissions", "Vault", "Plan", "Maintenance", "AppUpdates", "About", "Agents", "AgentTools", "Bots", "ProjectsAndGit", "Projects", "SourceControl", "Worktrees", "Computers", "Connections", "Addons", "LinerMcp"].map((f) => `settings/${f}.tsx`), "Agentic.tsx", "Modes.tsx", "bots/BotDefaults.tsx"].map(ui).join("\n");

test("There are thirteen places, in four groups, in the approved order, with Maintenance and About two of them.", () => {
  assert.deepEqual(PLACES.map((p) => p.label), ["General", "Appearance", "Agent tools", "Agents and modes", "Permissions", "Vault", "Bots", "Projects and git", "Computers and devices", "MCP and add-ons", "Liner plan", "Maintenance", "About"]);
  const order = ["", "Agents", "Where work happens", "foot"];
  const groups = PLACES.map((p) => order.indexOf(p.group));
  assert.ok(groups.every((g) => g >= 0));
  assert.deepEqual(groups, [...groups].sort((a, b) => a - b), "each group's places sit together, in the groups' order");
  assert.deepEqual(PLACES.filter((p) => p.group === "foot").map((p) => p.id), ["plan", "maintenance", "about"]);
  assert.equal(new Set(PAGE_IDS).size, PAGE_IDS.length);
  const st = ui("Settings.tsx");
  for (const id of PAGE_IDS) {
    assert.match(st, id === "about" ? /return <AboutPlace / : new RegExp(`if \\(id === "${id}"\\) return <`), `Settings draws ${id}`);
    assert.match(st, new RegExp(`  ${id}: <I\\.\\w+ size=\\{18\\} \\/>,`), `${id} has an icon in the list`);
  }
});

test("Every place Settings ever had opens the group its settings moved to, so a saved place or an old link lands right.", () => {
  const went: Record<string, { page: string; at?: string }> = {
    general: { page: "general" }, appearance: { page: "appearance" }, keyboard: { page: "general", at: KEYBOARD_PAGE }, tools: { page: "tools" }, agents: { page: "agents" }, fusion: { page: "agents", at: "fusion" }, permissions: { page: "permissions" },
    projects: { page: "projects" }, source: { page: "projects", at: "hosts" }, worktrees: { page: "projects", at: "worktrees" }, mcp: { page: "connections", at: "apps" }, computers: { page: "computers" }, addons: { page: "connections" },
    // About and upkeep was one place, and Maintenance before it. What it held is in the two at the foot of the list.
    maintenance: { page: "maintenance" }, about: { page: "about" }, upkeep: { page: "maintenance" }, tidy: { page: "maintenance", at: "storage" }, cleanup: { page: "maintenance", at: "storage" }, running: { page: "maintenance", at: RUNNING_PAGE }, archive: { page: "maintenance", at: ARCHIVE_PAGE }, updates: { page: "about", at: "version" }, "tool-updates": { page: "maintenance", at: VERSIONS_PAGE }, data: { page: "about", at: "data" },
    notifications: { page: "general", at: "notifications" }, models: { page: "tools" }, agentic: { page: "agents", at: "fusion" }, modes: { page: "agents", at: "modes" }, team: { page: "agents", at: "agents" }, safety: { page: "permissions" }, git: { page: "projects", at: "worktrees" },
    outside: { page: "connections", at: "apps" }, "liner-mcp": { page: "connections", at: "apps" }, sourcecontrol: { page: "projects", at: "hosts" }, "source-control": { page: "projects", at: "hosts" }, pictures: { page: "tools", at: "@pictures" }, computer: { page: "computers" }, "add-tool": { page: "tools", at: "add" }, headless: { page: "computers" }, environments: { page: "computers" }, environment: { page: "computers" }, devices: { page: "computers" },
  };
  for (const [was, now] of Object.entries(went)) assert.deepEqual(placeOf(was), now, was);
  // Every group a name asks for is one its place has.
  for (const [was, to] of Object.entries(MOVED)) if (to.at) assert.ok(PLACES.find((p) => p.id === to.page)!.parts.some((p) => p.at === to.at), `${was} asks for ${to.at}, which ${to.page} doesn't have`);
});

test("Every name the app asks Settings for is one it knows, so no link lands on General by mistake.", () => {
  const files = ["App.tsx", "Projects.tsx", "Models.tsx", "Home.tsx", "Session.tsx", "worklists-parts.tsx", "Dots.tsx", "Modes.tsx", "LoadWatch.tsx", "Updates.tsx", "bots/NewBot.tsx", "settings/AddEnvironment.tsx", "settings/Computers.tsx", "settings/LinerMcp.tsx", "design/Pictures.tsx", "design/panel/Pictures.tsx", "security/StartScan.tsx"].filter((f) => existsSync(fileURLToPath(new URL(`../../ui/src/app/${f}`, import.meta.url))));
  let seen = 0;
  for (const f of files) {
    for (const m of ui(f).matchAll(/"lc:open-settings", \{ detail: "([^"]+)" \}|openPlace\("([^"]+)"\)/g)) {
      const name = m[1] ?? m[2];
      seen++;
      assert.ok((PAGE_IDS as string[]).includes(name) || Object.hasOwn(MOVED, name), `${f} asks for "${name}", which Settings doesn't know`);
    }
  }
  assert.ok(seen >= 12, "the links weren't found");
});

test("Every group of these places is on its page under its own name, and every page inside one is opened by a row and drawn.", () => {
  // "On this Mac" is said by what this computer is, so its name is made there.
  const says = (g: { label: string; at: string }) => [`<Section title="${g.label}" anchor="${g.at}"`, `<Group title="${g.label}" anchor="${g.at}"`, ...(g.at === "here" ? ["<Section title={`On ${os.here}`} anchor=\"here\""] : [])];
  for (const p of PLACES) for (const g of p.parts.filter((x) => !isInside(x.at))) assert.ok(says(g).some((x) => pages.includes(x)), `${p.label} has no group ${g.label} (${g.at})`);
  const inside = { KEYBOARD_PAGE, THEMES_PAGE, RULES_PAGE, FREED_PAGE, RUNNING_PAGE, VERSIONS_PAGE, ARCHIVE_PAGE, CLASSES_PAGE, MODEL_PAGE, ACCOUNT_PAGE, AGENT_PAGE, LOOSE_PAGE, GITHUB_PAGE, GITLAB_PAGE, BITBUCKET_PAGE, LINEAR_PAGE, HOSTS_PAGE, COPIES_PAGE, IN_USE_PAGE, REACH_PAGE, PING_PAGE, LEVELS_PAGE };
  assert.deepEqual(PLACES.flatMap((p) => p.parts.map((x) => x.at)).filter((at) => isInside(at) && at !== "@pictures").sort(), Object.values(inside).filter((at) => at !== FREED_PAGE).sort(), "a page a search finds is one of these, and each of them is found");
  for (const [name, at] of Object.entries(inside)) {
    assert.ok(isInside(at));
    assert.match(pages, new RegExp(`open === ${name}\\) return <`), `${name} is drawn nowhere`);
    assert.match(pages, new RegExp(`(?:onOpen\\(${name}\\)|host\\("\\w+", ${name}, |onVersions=\\{\\(\\) => onOpen\\(${name}\\))`), `no row opens ${name}`);
  }
});

test("A name no place has, or none at all, opens General.", () => {
  assert.equal(placeOf("nowhere").page, "general");
  assert.equal(placeOf(undefined).page, "general");
  assert.equal(placeOf(42).page, "general");
  assert.equal(placeOf("constructor").page, "general", "a word every object has is no place");
});

test("Every moved name leads to a place that exists, and no place's own id is also an old name.", () => {
  for (const [was, to] of Object.entries(MOVED)) {
    assert.ok(PAGE_IDS.includes(to.page), `${was} → ${to.page}`);
    assert.ok(!PAGE_IDS.includes(was as never), `${was} is a place of its own`);
  }
});

/** Every word the list knew a setting by before 2026-12-25, by the place it was in: a search still finds something for each. */
const BEFORE: Record<string, string> = {
  general: "general opens open start starts launch design security canvas front end work style lead coder team model worktree checkout enter queue steer setup first run done settle settled merge budget spend spending limit usage carry on reset send check precheck prompt draft split tasks unrelated subject quick haiku edits changed files share between turns anonymous counts analytics telemetry tokens install id opencode go key sign-in limits hermes demo starting where they writing a message tidying tidy up more language bahasa indonesia english inggris translate translation notifications notify alert dock badge sound sounds feedback taskbar tray menu bar notification area tell me when session needs keyboard shortcut shortcuts keys hotkey command keybindings json record all",
  appearance: "appearance bot faces bots face border square around matrix led panel sticker stickers holographic blink move carry on pick up cards recent uncommitted sea whale ascii ocean fish home behind dots dot dither dithered halftone mosaic pixel pixels wallpaper moon dusk aurora words shows in dark only light theme themes vs code mode system canvas black white midnight warm sidebar colour color left tab sheet accent glass tint clear solid composer message box background picture image photo blur desktop see-through main button buttons action send primary red design designs page pages html inline chat motion animation animations animate moves movement slide fade quick full reduce app icon icons logo bend sky cobalt",
  tools: "agent tools models model provider claude codex opencode hermes cursor grok antigravity agy gemini install sign in key keys api billing bills plan anthropic openai voucher promo code redeem check checks doctor test health broken read only manual obey accounts account work personal router agents you added acp registry goose amp endpoints endpoint deepseek kimi glm minimax openrouter lm studio ollama pictures ai image takes id preview fine-tune add more by is it working technical details again sees text",
  agents: "agents and modes agent team helm forge lead coder soul effort new run helpers escalate opus mode preset presets standard workshop creator cordis custom default task build make add-on addons plugin panel app fusion review agentic features pair sidekick best fast start model frontier cheaper astra sonnet sol luna deepseek glm kimi qwen chinese opencode go hermes reviewer check rounds small changes subagent subagents parallel concurrency workers teamwork swarm fine-tuning brief briefs hand over place them",
  permissions: "permissions safety permission access auto manual full read only reviewer decides destructive guard rm force push sudo publish commit merge always asks rules rule glob globs deny allow ask command path",
  vault: "vault secret secrets key keys api password passwords login logins sign-in site token tokens credential credentials env environment variable variables keychain hidden",
  bots: "bots bot defaults model stronger tricky jobs backup asks before a session message each other pause show hide sidebar icon",
  projects: "projects and git project folder repository add remove forget finder explorer starts with start setup set up install worktree worktrees hook trust worktree-setup.sh scripts script run keys rules agents.md claude.md memory memory.md facts clean its never own not found find it moved relocate source control issues & github gitlab bitbucket azure devops forgejo gitea tea fj cursor origin gh glab az cli sign in signed token app password linear issue tracker pull request requests pr prs merge method squash rebase last commit commits message messages style conventional template templates branch names prefix default keep pulled fast-forward refresh scan new security a layout inside the repo liner's where they live drive use snapshot snapshots checkpoint undo refs repositories init",
  computers: "computers and devices environments environment add ssh over config host user@host server servers devbox tunnel node computer other headless bot bot's grok remote pair pairing code awake asleep sleeps mirror sessions elsewhere endpoints keys keep answer asks forget machine cloud a your vps linux where bots live new run on default start usual map lines standby offline in use from apps liner mcp ask me each time",
  connections: "mcp and add-ons servers addon addons add-on connection connections connect a service server linear sentry by hand manifest version versions restore remove keys panels apps panel app plugin extension safe mode start without agents may offer internet network where they live your bots use composio gmail google calendar drive docs sheets outlook slack notion mail email documents an sign out key let other in liner outside code terminal claude codex them grok bot muse chatgpt connector connectors this mac tunnel tailscale funnel cloudflare address revoke level levels read only asks first trusted webhook oauth sign-in reach how it setup command ping notify phone rename technical details tools stdio checks",
  plan: "liner plan cloud computer price plus pro soon",
  about: "about and upkeep version updates update all upgrade release releases new versions look for tools download install restart github cli claude codex opencode hermes grok auto automatic every day tidy up maintenance clean cleanup free space disk delete worktree worktrees merged idle not used settled unchanged no commits keep uncommitted undo points snapshots pictures sent in sessions attachments screenshots engine logs hour what it freed running processes process stop cpu memory load busy slow failures failed this week carry on after a crash awake sleep lid background checks battery saver locked balanced always archive archived restore bring back good put away your data storage folder log keychain keys mac projects settings",
};

test("Find a setting finds something for every word it ever did, and for more than one word in any order.", () => {
  const lost: string[] = [];
  for (const [place, words] of Object.entries(BEFORE)) for (const w of words.split(/\s+/)) if (!findHits(w).length) lost.push(`${place}: ${w}`);
  assert.deepEqual(lost, []);
  const fits = fitter("Text  CONTRAST");
  assert.ok(fits("softer contrast for text") && !fits("text alone"));
  assert.ok(fitter("")("anything"));
});

test("A search says which place a setting is in now, and has a line for what a picture sets, which goes to its group.", () => {
  const where = (q: string) => findHits(q).flatMap((h) => (h.parts.length ? h.parts.map((p) => `${h.place.id}/${p.at}`) : [h.place.id]));
  assert.ok(where("dock").includes("general/notifications"));
  assert.ok(where("branch prefix").includes("projects/commits"));
  assert.ok(where("snapshot").includes("projects/worktrees"));
  assert.ok(where("soul").includes("agents/agents"));
  assert.ok(where("outside").includes("connections/apps"));
  assert.ok(where("engine log").includes("about/data"));
  for (const q of ["telemetry", "anonymous"]) assert.deepEqual(where(q), ["about/data"], q);
  for (const q of ["clean up", "disk"]) assert.ok(where(q).includes("maintenance/storage"), q);
  for (const q of ["awake", "carry on after a restart", "lid"]) {
    assert.ok(where(q).includes("maintenance/running"), q);
    assert.ok(!findPlaces(q).some((p) => p.id === "general"), `${q} finds General, which doesn't hold it`);
  }
  const finds = (q: string) => findsFor(q).map((f) => `${f.label} > ${f.page}/${f.at}`);
  assert.deepEqual(finds("whale"), ["Behind Home > appearance/background"]);
  assert.deepEqual(finds("free up space"), ["Free up space > maintenance/storage"]);
  assert.ok(finds("sidekick").includes("Lead, Sidekick and Reviewer > agents/fusion"));
  assert.deepEqual(finds("full access"), ["Permission level > permissions/level"]);
  assert.deepEqual(finds(""), []);
  assert.equal(findPlaces("").length, PLACES.length);
  assert.deepEqual(findPlaces("zzzz"), []);
});

test("Enter in Find a setting goes to the first row on screen: it follows one that is a way somewhere, goes to where any other lives, and works none of them.", async () => {
  const { followFirst, named } = await import("../../ui/src/app/settings/enter-search.ts");
  const did: string[] = [];
  const row = (name: string, x: { place?: string; at?: string; way?: boolean; hidden?: boolean; named?: string }) => ({
    offsetParent: x.hidden ? null : {},
    dataset: { place: x.place, at: x.at, named: x.named },
    querySelector: (what: string) => (assert.equal(what, ".lc-st-link", "nothing else of a row is pressed"), x.way ? { click: () => void did.push(`press ${name}`) } : null),
  });
  const go = (page: string, at?: string) => void did.push(at ? `${page}/${at}` : page);
  // A group's own line gives way to a row beside it: drawn, and not seen.
  assert.equal(followFirst([row("Limits", { hidden: true, way: true }), row("Monthly budget", { place: "general", at: "limits" }), row("Plans", { way: true })], go), true);
  assert.equal(followFirst([row("All shortcuts", { place: "general", at: "keyboard", way: true })], go), true);
  assert.equal(followFirst([], go), false);
  assert.deepEqual(did, ["general/limits", "press All shortcuts"]);
  // "Engine log" was found under More rules first, whose words have it too: the one of that name comes first, on screen and for Enter.
  did.length = 0;
  followFirst([row("More rules", { way: true }), row("Engine logs", { place: "maintenance", named: "start" }), row("Engine log", { place: "about", at: "data", named: "all" })], go);
  followFirst([row("More rules", { way: true }), row("Engine log", { place: "about", named: "all", hidden: true }), row("Engine logs", { place: "maintenance", named: "start" })], go);
  assert.deepEqual(did, ["about/data", "maintenance"]);
  assert.deepEqual([named("Engine log", " engine LOG"), named("Engine log", "eng"), named("Engine log", "log"), named("Engine log", "")], ["all", "start", undefined, undefined]);
  assert.match(ui("settings.css"), /\.lc-st-hits \.lc-st-row\[data-named="all"\] \{\s*order: -2;\s*\}\s*\.lc-st-hits \.lc-st-row\[data-named="start"\] \{\s*order: -1;/);
  const st = ui("Settings.tsx");
  assert.match(st, /if \(followed\.current === entered \|\| query !== typed \|\| !box\.current\) return;/, "Enter goes by rows of what was typed before");
  assert.doesNotMatch(st + ui("settings/places.ts"), /firstOf/);
});

test("A place is found by its own name and by what it was called, with a line that gives way to anything found in it.", () => {
  const own = (q: string) => PLACES.filter((p) => fitter(q)(`${p.label} ${p.words}`)).map((p) => p.id);
  assert.deepEqual(own("upkeep"), ["maintenance"]);
  assert.deepEqual(own("about and upkeep"), ["maintenance"]);
  assert.deepEqual(own("provider"), ["tools"]);
  assert.ok(findHits("Check for updates").some((h) => h.place.id === "about" && h.parts.some((p) => p.at === "version")));
  assert.match(ui("Settings.tsx"), /\{fits\(`\$\{p\.label\} \$\{p\.words\}`\) && \(\s*<SearchIn value=\{\{ \.\.\.inThis, place: whose \}\}>\s*<OpenRow go title=\{p\.label\} onOpen=\{\(\) => go\(p\.id\)\} \/>/);
  assert.match(ui("settings.css"), /\.lc-st-hitplace:has\(> \* \.lc-st-row\) > \.lc-st-row\[data-go\] \{\s*display: none;/);
});

test("A search leaves the open page as it is behind it, a form half written there too, out of reach of the eye, the keyboard and a screen reader, and comes back to where it stood.", () => {
  const st = ui("Settings.tsx");
  const page = st.slice(st.indexOf('<div ref={scroller} className="lc-st-scroll">'), st.indexOf("</main>"));
  // Not drawn in the search's place: beside it, always, so React keeps what was typed in it.
  assert.match(page, /<div className="lc-st-col" key=\{page\} data-page=\{page\} hidden=\{Boolean\(query\)\} inert=\{Boolean\(query\)\}>/);
  assert.doesNotMatch(page, /query \? \(/, "a search takes the page's place");
  assert.match(page, /\{query && <Found /);
  assert.match(ui("settings.css"), /\.lc-st-paper \.lc-st-col\[hidden\] \{\s*display: none;/, "the column's own display would show it");
  assert.match(st, /if \(typed && !query\) left\.current = scroller\.current\?\.scrollTop \?\? 0;/);
});

test("A search starts nothing: it draws every page, and measures no disk, lists no process, asks no code host and checks no tool.", () => {
  const m = ui("settings/Maintenance.tsx");
  assert.match(m, /const StorageBar = \(p: \{ onFreed: \(\) => void \}\) => \(useContext\(SearchIn\) \? null : <Storage \{\.\.\.p\} \/>\);/);
  assert.equal(m.match(/<Storage /g)!.length, 1, "it is drawn some other way too");
  assert.match(m, /const searching = Boolean\(useContext\(SearchIn\)\);\s*useEffect\(\(\) => \{\s*if \(searching\) return;/);
  assert.match(m, /const measure = \(\) => \(measuring \?\?= rpc\("maintenance\.room", \{\}\)/, "two pages at once would measure twice");
  assert.equal(m.match(/rpc\("maintenance\.room"/g)!.length, 1);
  assert.match(ui("settings/SourceControl.tsx"), /useEffect\(\(\) => void \(!searching && look\(false\)\), \[keyed, searching\]\);/);
  assert.match(ui("settings/AgentTools.tsx"), /if \(ids\.length && !search\) void run\(1, ids\);/);
});

test("The bar names the group you're at: the last one under the bar, the last at the page's end, and the one you pressed until you scroll by hand.", () => {
  const at = (...tops: number[]) => tops.map((top, i) => ({ at: "abc"[i], top }));
  const o = { line: 60, end: false };
  assert.equal(partShown(at(130, 500, 900), o), "a", "before any reached the line, the first");
  assert.equal(partShown(at(-400, 50, 460), o), "b");
  assert.equal(partShown(at(-900, -300, 300), { ...o, end: true }), "c", "a short last group never reaches the line");
  assert.equal(partShown(at(-900, 200, 400), { ...o, end: true, pressed: "b" }), "b", "the one you pressed, not its neighbour");
  assert.equal(partShown(at(-900, 200, 400), { ...o, pressed: "a" }), "a", "still gliding up to it, no other lights");
  assert.equal(partShown(at(-900, 200, 400), { ...o, pressed: "gone" }), "a", "one the page doesn't have any more is let go");
  assert.equal(partShown([], o), undefined);
  // A scroll by the wheel, a finger, the scroll bar or a key lets go of the press.
  const list = ui("settings/Jumps.tsx");
  for (const by of ["wheel", "touchmove", "pointerdown"]) assert.match(list, new RegExp(`addEventListener\\("${by}", byHand`));
});

test("Settings opens over the app as a dialog that keeps the app's keys working, and the app under it takes none.", () => {
  const app = ui("App.tsx");
  assert.match(app, /className="lc-side" inert=\{settings \|\| undefined\}/, "the rail and the list under Settings take no focus");
  assert.match(app, /className="lc-paper"[^>]*inert=\{settings \|\| undefined\}/, "the page under Settings takes no focus");
  // Drawn while it shows and while it fades out (usePresence, the motion study of 2026-11-27).
  assert.match(app, /\{settingsLife\.mounted && \((?:\s*\/\/[^\n]*\n)+\s*<Boundary label="Settings"/, "Settings is drawn over the app, not in place of it");
  assert.match(app, /const settingsLife = usePresence\(settings, MOTION\.sheetOut\);/);
  const keys = ui("menu-keys.ts");
  assert.match(keys, /\[role='dialog'\]:not\(\.lc-st-sheet\)/, "⌘, ⌘K and ⌘N still work over Settings");
  const st = ui("Settings.tsx");
  assert.match(st, /className="lc-st-sheet" role="dialog" aria-modal="true"/);
  assert.match(st, /className="lc-st-side"/, "keymap.ts's settings context looks for .lc-st-side");
});

test("Settings opened at a group lands on it however often it is measured, from the page's own scroll and under what is pinned there.", () => {
  // A second run (React runs a layout effect twice while developing) used to measure from the spot the first had scrolled to, find the group there, and go back to the top.
  assert.match(ui("settings/Jumps.tsx"), /const top = scroller\.scrollTop \+ el\.getBoundingClientRect\(\)\.top - scroller\.getBoundingClientRect\(\)\.top - pinned\(scroller\);/);
  assert.match(ui("Settings.tsx"), /sc\.scrollTop = stood \?\? \(at \? \(topOf\(sc, at\.part\) \?\? 0\) : 0\);/);
});

test("Carry on after a restart and Keep the Mac awake are in Maintenance, with their settings and defaults, and not in General.", () => {
  assert.doesNotMatch(ui("settings/General.tsx"), /continueAfterRestart|keepAwake/, "General still has a row that moved");
  const m = ui("settings/Maintenance.tsx");
  assert.match(m, /<SettingSwitch title="Carry on after a restart" [^\n]*keys="continueAfterRestart" read=\{\(s\) => s\.continueAfterRestart \?\? true\} \/>/);
  assert.match(m, /<SettingSwitch title=\{`Keep the \$\{os\.machine\} awake`\} [^\n]*keys="keepAwake" read=\{\(s\) => s\.keepAwake !== false\} \/>/);
});

test("Restore defaults on General leaves the language as it is.", () => {
  // What it does with Sounds, Enter, the look and the icon is in settings-restore.test.ts.
  assert.doesNotMatch(ui("Settings.tsx"), /chooseLanguage/);
});

test("The model picker's Add a tool opens Agent tools at its Add more group.", () => {
  assert.deepEqual(placeOf("add-tool"), { page: "tools", at: "add" });
  assert.match(ui("settings/AgentTools.tsx"), /<Section title="Add more"[^>]* anchor="add"/);
});

test("Home's Add a computer opens Computers and devices at the ways to add one, Instabox among them.", () => {
  assert.deepEqual(placeOf("add-computer"), { page: "computers", at: "add" });
  assert.match(ui("settings/Computers.tsx"), /<Section title="Add a computer" anchor="add">\s*<Picture className="lc-ways">\s*<WayCard icon=\{<InstaboxMark /);
});

test("A page inside a place has its name in the bar after the place's, a way back, and Escape goes back to the place before it closes Settings.", () => {
  const st = ui("Settings.tsx");
  assert.match(st, /aria-label=\{`Back to \$\{place\.label\}`\}[^\n]*onClick=\{\(\) => openTool\(null\)\}/);
  assert.match(st, /page === "projects" \? \(s\.projects\.find\(\(p\) => p\.id === tool\)\?\.name \?\? ""\)/, "the bar names the open project");
  assert.match(st, /if \(asking\.current\) return \(e\.preventDefault\(\), setQuery\(""\), find\.current\?\.focus\(\)\);\s*if \(toolNow\.current\) return \(e\.preventDefault\(\), openTool\(null\)\);\s*closing\.current\(\);/, "a search is let go first, then the page inside, then Settings");
  assert.match(ui("settings/Vault.tsx"), /function SecretPage\([^\n]*\n  useInsideName\(e\.name\);/);
  const pj = ui("settings/Projects.tsx");
  assert.match(pj, /if \(gone\) onOpen\(null\);/, "a project removed while its page is open goes back to the list");
  assert.match(pj, /rpc\("project\.relocate", \{ id: p\.id, path \}\)/, "a project whose folder is gone can be pointed at it again");
});

test("The bar lists the open place's groups alone, none for a page of one, and a group that waits for another computer isn't there or found before it.", () => {
  const at = (id: string, computers = 0) => groupsNow(PLACES.find((p) => p.id === id)!, { computers }).map((p) => p.at);
  assert.deepEqual(at("maintenance"), ["storage", "updates", "running", "archive"]);
  assert.deepEqual(at("general"), ["basics", "sessions", "notifications", "limits", "writing", "voice", "finished", "keyboard"]);
  assert.deepEqual(at("vault"), [], "a page of one group is read whole");
  const later = { id: "computers", label: "C", group: "", words: "", parts: [{ at: "a", label: "A", words: "" }, { at: "map", label: "Map", words: "", needs: "computers" }, { at: "b", label: "B", words: "" }] } as const;
  assert.deepEqual(partsNow(later as never, { computers: 0 }).map((p) => p.at), ["a", "b"]);
  assert.deepEqual(groupsNow(later as never, { computers: 1 }).map((p) => p.at), ["a", "map", "b"]);
});

test("While a search is on, Agent tools says what was checked before and starts no check.", () => {
  const at = ui("settings/AgentTools.tsx");
  assert.match(at, /const search = Boolean\(useContext\(SearchIn\)\);/);
  assert.match(at, /if \(ids\.length && !search\) void run\(1, ids\);/, "every search would start each tool's checks");
});

test("General says what a choice really does: each level with its one line in the list, whose key OpenCode Go's limits read, and that line counts go along with the changed files' names.", () => {
  const g = ui("settings/General.tsx");
  assert.match(g, /options=\{ACCESS_LEVELS\.map\(\(l\) => \(\{ value: l\.id, label: l\.label, hint: l\.id === "full" && !guard \? "Never asks" : l\.brief \}\)\)\}/);
  assert.match(g, /title="OpenCode Go limits" note="[^"]*the key OpenCode or Hermes saved\."/);
  assert.match(g, /title="Send changed file names" note="Names and line counts, never what is in them\."/);
});

test("Archive's list of projects is as wide as every other pop-up: it asks for no width of its own.", () => {
  const menu = ui("settings/Archive.tsx").split("\n").find((l) => l.includes('<Pop label="Which project"'))!;
  assert.doesNotMatch(menu, /width=/);
});

test("The list of places is the same whichever is open: nothing of the open one stands in it, and its groups are the last thing in the bar, at a page of two or more, not in a page inside it or a search", () => {
  const st = ui("Settings.tsx");
  const list = st.slice(st.indexOf('className="lc-st-nav"'), st.indexOf("</nav>"));
  // A row for each place and nothing that comes or goes with the open one: only its plate moves.
  assert.match(list, /<li key=\{p\.id\}>\s*<button [^\n]*data-walk aria-current=\{on \? "page" : undefined\}[^\n]*>[\s\S]*?<\/button>\s*<\/li>/, "something stands under a place's row");
  assert.doesNotMatch(list, /groups|parts=/i);
  assert.doesNotMatch(ui("settings.css"), /\.lc-st-subs|\.lc-st-subb/, "the groups' old look is still written");
  // Search first, then a page inside, then the place: only there, after the heading, is the group.
  const bar = st.slice(st.indexOf('<div className="lc-st-crumbs">'), st.indexOf('<span className="lc-grow" />'));
  assert.match(bar, /\{query \? \([\s\S]*Search[\s\S]*\) : tool \? \([\s\S]*\) : \([\s\S]*<h1 ref=\{heading\} tabIndex=\{-1\}>\s*\{place\.label\}\s*<\/h1>\s*\{groups\.length > 0 && \([\s\S]*<GroupCrumb key=\{page\}/);
  assert.equal(st.match(/<GroupCrumb /g)!.length, 1);
  // A pop-up of the app's own, ticked where you are, which gives the keyboard back.
  const crumb = ui("settings/Jumps.tsx");
  assert.match(crumb, /<Pop\s+label=\{`On this page: \$\{here\}`\}\s+menu/);
  assert.match(crumb, /<Row key=\{p\.at\} title=\{p\.label\} first=\{p\.at === at\} on=\{p\.at === at\} onPick=\{\(\) => \(close\(\), bring\(p\.at\)\)\} \/>/);
});

test("One tool's page is asked for by its id from outside, an old id is the same endpoint's, and nothing looser than that is let through", () => {
  assert.deepEqual(placeOf("tool:opencode.api-fireworks"), { page: "tools", at: "opencode.api-fireworks" });
  for (const was of ["claude", "codex"]) assert.deepEqual(placeOf(`tool:${was}.api-fireworks`), { page: "tools", at: "opencode.api-fireworks" }, `${was}.api-fireworks is an endpoint's id from before`);
  for (const id of ["claude", "claude.work", "acp.goose_2"]) assert.equal(toolAsked(`tool:${id}`), id);
  for (const no of ["tool:", "tool:../x", "tool:a b", "tool:@pictures", "tool:Claude", "tool:claude.work.more", "tools:claude", "claude", "tool:claude\nx", undefined, 7]) assert.equal(toolAsked(no), undefined, String(no));
  assert.deepEqual(placeOf("tool:../x"), { page: "general" });
  // It opens as a page inside the place, as the places' own inside pages do; a group of the place is brought up on it.
  assert.equal(insideOf(placeOf("tool:opencode.api-fireworks")), "opencode.api-fireworks");
  assert.equal(insideOf(placeOf("pictures")), "@pictures");
  assert.equal(insideOf(placeOf("add-tool")), null);
  assert.equal(insideOf(placeOf("bots")), null);
  const st = ui("Settings.tsx");
  // Both ways in: what App wrote before Settings was drawn, and an ask while it is open.
  assert.match(st, /const said = textRead\(sessionStorage, "lc:settings", null\);\s*return placeOf\(wordRead\(sessionStorage, "lc:settings", \[[^\]]*\], said !== null && \(toolAsked\(said\) \|\| computerAsked\(said\)\) \? said : initial\)\);/);
  assert.match(st, /useState<string \| null>\(insideOf\(ask\)\)/);
  assert.match(st, /setTool\(insideOf\(to\)\);/);
  // One that isn't there any more is the list, before a page of nothing is seen.
  assert.match(ui("settings/AgentTools.tsx"), /const gone = !p && !account && !endpoint && !agent;\s*useLayoutEffect\(\(\) => \{\s*if \(gone\) onBack\(\);/);
});
