/*
  Liner Security's Demo: with the Demo tool (never a real account), the face shows the mockup's sample: Sample project
  (Foreshore), liner-site and harbour-notes, the four open problems (each with its short name and how to fix it), the scan
  history, a fix of the admin role check ready to review with its whole session, and a scripted scan that asks, finds and
  finishes as the boards show, of a branch or of the whole project (the Demo provider's "## Security scan" turn, demoScan
  below, played through Liner's own tools exactly as any agent calls them).

  The sample is put in place once (seedDemo), when the Demo is shown (Settings › showDemo, the six taps) and Security has
  nothing of its own yet, and only into the Demo's own folders: the Sample project the engine makes for the Demo, and two
  empty folders under the engine's home (Demo projects/liner-site, Demo projects/harbour-notes) that stand in for the
  mockup's other projects. Nothing goes into a project of yours. The dates are laid out from today so the Overview's line
  reads as board A draws it: the quick checks found an API key 24 days ago (fixed yesterday), a branch scan found one 5 days
  ago (not a problem since 3 days ago, a risk you accept), and today's scan of the whole project found 4. A home seeded by an
  earlier build is given what a new seed has (demoUpgrade): each finding's short name and how to fix it.

  The names on the sample's findings ("found by Claude", "confirmed by Codex") are the mockup's words, labels only: the
  Demo plays them, as it plays Claude's agents elsewhere. Its scripted scan's second look runs through the same quiet read
  as a real one, on the Demo, and is named as the Demo, the second look Start a scan offered.
*/
import { existsSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { FileChange, FindingEvent, FindingFixHow, Item, NewFinding, ScanRecord, ScanTarget, SecurityFinding } from "../../contracts/src/index.ts";
import { fixName, noSeverities, scanName } from "../../contracts/src/index.ts";
import { capture, changes } from "./checkpoints.ts";
import { run } from "./exec.ts";
import type { OpenOptions, TurnSink } from "./providers/types.ts";
import type { Security } from "./security.ts";
import { FIX_STARTED, fixPrompt, lookedText } from "./security-scan.ts";
import type { TargetInfo } from "./security-targets.ts";
import { uid } from "./store.ts";

/** Who looked again at the sample's seeded findings: Codex, as board F draws it. A label on sample data only; no Codex is run. */
export const DEMO_LOOK_BY = "codex:gpt-5.5";
/** Who the sample's scans were by, as the boards name them. Labels only. */
const CLAUDE = "claude:claude-opus-5-5";
/** The branch board C and D read: six files on fix/tide-midnight. */
const DEMO_FILES = ["src/components/AlertCard.tsx", "src/db/alerts.sql", "src/pages/alerts.tsx", "src/routes/alerts.js", "src/tides.js", "src/tides.test.js"];
const DAY = 86_400_000;
const HOUR = 3_600_000;

const SECURITY_MD = `# Security

Foreshore shows the coast's tide tables to anyone, and lets people who sign up save alerts for a station.

## The API
Every route checks who is calling before it reads or changes anything.

## Sign-in
Only signed-in people save alerts; only staff change a station.

## Saved alerts
An alert is its owner's alone: nobody else reads, changes or deletes it.

## File uploads
Uploaded tide files are checked before they are read, and never served as pages.
`;

const markerOf = (sec: Security) => join(sec.store.home, "security", "demo.json");
const sampleOf = (sec: Security) => resolve(sec.store.home, "Sample project");
const demoHome = (sec: Security) => join(sec.store.home, "Demo projects");

/** For the Demo's Sample project, the branch boards C and D read (fix/tide-midnight, six files); undefined anywhere else. */
export function demoBranch(sec: Security, projectId: string): { name: string; base: string; files: string[] } | undefined {
  if (sec.store.settings.showDemo !== true) return undefined;
  const p = sec.store.projects.find((x) => x.id === projectId);
  if (!p || resolve(p.path) !== sampleOf(sec)) return undefined;
  return { name: "fix/tide-midnight", base: "main", files: DEMO_FILES };
}

/** Whether the Demo's sample should be shown: Settings show the Demo, it wasn't put in place before, and Security has nothing of its own yet. */
export function demoWanted(sec: Security): boolean {
  if (sec.store.settings.showDemo !== true || existsSync(markerOf(sec))) return false;
  return sec.projects().every((p) => !sec.findings(p.id).length && !sec.scans(p.id).length);
}

/** The sample being put in place, by engine: asked again meanwhile, it isn't put in place twice. */
const seeding = new WeakMap<Security, Promise<void>>();
/** Called as Security is used: puts the sample in place once when it's wanted, or gives an older one what it lacks; never throws. */
export function demoOnUse(sec: Security) {
  try {
    demoUpgrade(sec);
    if (seeding.has(sec) || !demoWanted(sec)) return;
  } catch {
    return;
  }
  seeding.set(
    sec,
    seedDemo(sec)
      .catch((e) => console.error("[security] the Demo's sample:", e))
      .finally(() => seeding.delete(sec)),
  );
}

/**
  Each of the sample's findings' short name and how to fix it, by title: what the seed gives them, what the scripted scans
  report (through the tool, as any agent does), and what an older seed's findings are given (demoUpgrade). A change is a few
  lines of the file the finding names, as the boards draw "How to fix it".
*/
const PARTS: Record<string, { short: string; fix: FindingFixHow }> = {
  "An API key is written in config.sample.js": { short: "API key in config", fix: { how: "Take the key out of the file, put it in an environment variable, and change the key: the old one stays in git's history.", change: { file: "config.sample.js", start: 3, lines: [{ op: "del", text: "  tideFeedKey: \"TIDE••••••••\"," }, { op: "add", text: "  tideFeedKey: process.env.TIDE_FEED_KEY," }] } } },
  "Anyone can make as many saved alerts as they like": { short: "alert limit", fix: { how: "Cap how many alerts one person can save, and refuse a new one past the cap.", change: { file: "src/routes/alerts.js", start: 11, lines: [{ op: "ctx", text: "export async function saveAlert(req, res) {" }, { op: "add", text: "  if ((await db.alerts.count({ owner: req.user.id })) >= 50) return res.status(429).end();" }, { op: "ctx", text: "  const alert = await db.alerts.insert({ ...req.body, owner: req.user.id });" }] } } },
  "The station id goes into the database query as text": { short: "station id query", fix: { how: "Hand the id to the database as a value of its own, never as part of the text.", change: { file: "src/routes/station.js", start: 40, lines: [{ op: "ctx", text: "router.get(\"/api/station/:id\", async (req, res) => {" }, { op: "del", text: "  const rows = await db.query(`SELECT * FROM stations WHERE id = '${req.params.id}'`);" }, { op: "add", text: "  const rows = await db.query(\"SELECT * FROM stations WHERE id = $1\", [req.params.id]);" }, { op: "ctx", text: "  res.json(rows[0] ?? null);" }] } } },
  "The admin page checks your role in the browser only": { short: "admin role check", fix: { how: "Check the role on the server, before either admin route runs, and refuse anyone who isn't an admin. The page's own check can stay, for looks only.", change: { file: "src/routes/admin.js", start: 7, lines: [{ op: "del", text: "// Only the admin page calls these." }, { op: "add", text: "// Only an admin may call these: the server asks on every request, whatever the page says." }, { op: "add", text: "router.use(\"/api/admin\", (req, res, next) => (req.user?.role === \"admin\" ? next() : res.status(403).end()));" }, { op: "ctx", text: "router.post(\"/api/admin/station\", saveStation);" }, { op: "ctx", text: "router.delete(\"/api/admin/alert/:id\", deleteAlert);" }] } } },
  "lodash 4.17.20 has a known problem": { short: "lodash", fix: { how: "Update lodash to 4.17.21 or later.", update: { name: "lodash", to: "4.17.21" }, change: { file: "package.json", start: 15, lines: [{ op: "ctx", text: "    \"express\": \"^4.19.2\"," }, { op: "del", text: "    \"lodash\": \"4.17.20\"," }, { op: "add", text: "    \"lodash\": \"4.17.21\"," }] } } },
  "Error pages show where in the code it failed": { short: "error page details", fix: { how: "Send a plain message when something fails, and keep the details in the server's log.", change: { file: "server.js", start: 86, lines: [{ op: "ctx", text: "app.use((err, req, res, next) => {" }, { op: "ctx", text: "  console.error(err);" }, { op: "del", text: "  res.status(500).send(`<pre>${err.stack}</pre>`);" }, { op: "add", text: "  res.status(500).send(\"Something went wrong.\");" }, { op: "ctx", text: "});" }] } } },
  "Anyone signed in can read another person's alert": { short: "alert owner check", fix: { how: "Load an alert only when its owner is the person asking, and answer as if it isn't there otherwise.", change: { file: "src/routes/alerts.js", start: 25, lines: [{ op: "ctx", text: "router.get(\"/api/alerts/:id\", signedIn, async (req, res) => {" }, { op: "del", text: "  const alert = await db.alerts.find(req.params.id);" }, { op: "add", text: "  const alert = await db.alerts.find({ id: req.params.id, owner: req.user.id });" }, { op: "add", text: "  if (!alert) return res.status(404).end();" }, { op: "ctx", text: "  res.json(alert);" }] } } },
  "An alert's text may reach the page as HTML": { short: "alert text as HTML", fix: { how: "Keep the note as text all the way to the page: have formatNote hand back its links as parts React draws, never as a string of HTML." } },
  "SQL built from the harbour id": { short: "harbour id query", fix: { how: "Hand the harbour id to the database as a value of its own, never as part of the query's text.", change: { file: "src/alerts/store.ts", start: 41, lines: [{ op: "ctx", text: "export function alertsFor(harbour: string) {" }, { op: "del", text: "  return db.all(`SELECT * FROM alerts WHERE harbour = '${harbour}'`);" }, { op: "add", text: "  return db.all(\"SELECT * FROM alerts WHERE harbour = ?\", [harbour]);" }, { op: "ctx", text: "}" }] } } },
  "Alert text drawn without escaping": { short: "alert note as HTML", fix: { how: "Draw the note as text, not with dangerouslySetInnerHTML.", change: { file: "src/alerts/AlertCard.tsx", start: 18, lines: [{ op: "del", text: "    <p className=\"note\" dangerouslySetInnerHTML={{ __html: alert.note }} />" }, { op: "add", text: "    <p className=\"note\">{alert.note}</p>" }] } } },
  "The footer's links open other sites without rel=noopener": { short: "footer link rel", fix: { how: "Add rel=\"noopener noreferrer\" to every footer link that opens in a new tab.", change: { file: "src/components/Footer.astro", start: 12, lines: [{ op: "del", text: "  <a href={link.href} target=\"_blank\">{link.label}</a>" }, { op: "add", text: "  <a href={link.href} target=\"_blank\" rel=\"noopener noreferrer\">{link.label}</a>" }] } } },
  "Alerts read without the harbour": { short: "harbour alert list", fix: { how: "Read only the alerts of the signed-in harbour master's own harbour.", change: { file: "src/alerts/list.ts", start: 16, lines: [{ op: "ctx", text: "export async function listAlerts(user: User) {" }, { op: "del", text: "  return db.all(\"SELECT * FROM alerts\");" }, { op: "add", text: "  return db.all(\"SELECT * FROM alerts WHERE harbour = ?\", [user.harbour]);" }] } } },
};
/** A sample finding's short name and how to fix it, as a scripted scan hands them to security_report_finding. */
const partsOf = (title: string) => (PARTS[title] ? { short: PARTS[title].short, fix: PARTS[title].fix } : {});

/** Puts the Demo's sample findings and scans in place (once; never over anything real). */
export async function seedDemo(sec: Security): Promise<void> {
  mkdirSync(join(sec.store.home, "security"), { recursive: true });
  writeFileSync(markerOf(sec), JSON.stringify({ at: Date.now() }));
  const now = Date.now();
  const today = new Date(now).setHours(0, 0, 0, 0);
  const day = (n: number, h = 0, m = 0) => today - n * DAY + h * HOUR + m * 60_000;
  const sample = await sec.host.call("project.add", { path: "@sample" });
  const folder = async (name: string) => {
    const dir = join(demoHome(sec), name);
    mkdirSync(dir, { recursive: true });
    if (!existsSync(join(dir, "README.md"))) writeFileSync(join(dir, "README.md"), `# ${name}\n\nA folder Liner Code's Demo made, to stand in for a project in Liner Security's sample.\n`);
    const p = await sec.host.call("project.add", { path: dir });
    // Marked as the Demo's (Project.demoFor): shown in the Security face while the Demo is, never in Code's or Design's lists.
    return p.demoFor === "security" ? p : sec.store.putProject({ ...p, demoFor: "security" });
  };
  const site = await folder("liner-site");
  await folder("harbour-notes");

  // The threat model, written 12 Nov as board C says (five days before the mockup's today).
  const model = join(sample.path, "SECURITY.md");
  if (!existsSync(model)) {
    writeFileSync(model, SECURITY_MD);
    const at = new Date(day(5, 14));
    utimesSync(model, at, at);
  }

  /** A scan as it ended, at its time, named by what it read (scanName). */
  const scan = (projectId: string, r: { depth: ScanRecord["depth"]; branch?: string; at: number; ms: number; found?: Partial<ScanRecord["counts"]["bySeverity"]>; reader?: ScanRecord["reader"]; secondLook?: string; summary?: string; areasRead?: string[] }) => {
    const s = sec.newScan({ projectId, depth: r.depth, title: scanName(r), ...(r.branch ? { branch: r.branch } : {}), startedAt: r.at, state: "done", ...(r.reader ? { reader: r.reader } : {}), ...(r.secondLook ? { secondLook: r.secondLook } : {}) });
    const bySeverity = { ...noSeverities(), ...r.found };
    const found = Object.values(bySeverity).reduce((a, b) => a + b, 0);
    return sec.patchScan(s.id, { finishedAt: Math.min(r.at + r.ms, now), counts: { found, fresh: found, already: 0, leftOut: 0, bySeverity }, ...(r.summary ? { summary: r.summary } : {}), ...(r.areasRead ? { areasRead: r.areasRead } : {}), stopsAfter: r.depth === "checks" ? undefined : r.depth === "branch" ? 10 : 30 });
  };
  /** A finding, with its short name and how to fix it, then its history and its parts laid out as the boards show them. */
  const finding = (projectId: string, n: NewFinding, by: string, shape: (f: SecurityFinding) => Partial<SecurityFinding> & { activity: FindingEvent[] }) => {
    const parts = PARTS[n.title];
    const f = sec.add(projectId, { ...n, ...(parts ? { short: parts.short, explain: n.explain && { ...n.explain, fix: parts.fix } } : {}) }, by).finding;
    return sec.update(f.id, (x) => ({ ...x, ...shape(x) }), true);
  };

  // 24 Oct: the quick checks find an API key in config.sample.js; it is fixed yesterday.
  const checks1 = scan(sample.id, { depth: "checks", at: day(24, 10, 12), ms: 8_000, found: { medium: 1 } });
  finding(sample.id, { title: "An API key is written in config.sample.js", severity: "medium", source: "checks", file: "config.sample.js", line: 3, rule: "secret/generic-secret", scan: checks1.id, explain: { lead: "Anyone who can read the repository can use the tide feed's API key, on your account.", wrong: "config.sample.js holds a real API key for the tide feed (TIDE…, masked here), not a placeholder. Every copy of the repository carries it.", who: "Anyone who can read the repository, or a copy of it.", gets: "Calls to the tide feed on your account, until the key is changed." } }, "free checks", () => ({
    foundAt: day(24, 10, 12),
    state: "fixed",
    activity: [
      { at: day(24, 10, 12), kind: "found", text: "Found by the quick checks", by: "free checks", scan: checks1.id },
      { at: day(1, 16), kind: "fixed", text: "Fixed: the fix was merged" },
    ],
  }));

  // 12 Nov: a scan of the branch finds one, which you said on 14 Nov isn't a problem: a risk you accept.
  const branch = scan(sample.id, { depth: "branch", branch: "fix/tide-midnight", at: day(5, 14, 30), ms: 3 * 60_000, found: { low: 1 }, reader: { kind: "own", agent: `@${CLAUDE}` }, areasRead: ["Saved alerts"] });
  const many = finding(sample.id, { title: "Anyone can make as many saved alerts as they like", severity: "low", source: "agent", file: "src/routes/alerts.js", line: 12, area: "Saved alerts", scan: branch.id, explain: { lead: "Someone signed in can save thousands of alerts, and each one sends mail.", wrong: "saveAlert in src/routes/alerts.js saves whatever it is sent, with no limit on how many alerts one person has." } }, CLAUDE, (x) => ({ foundAt: day(5, 14, 32), activity: [{ at: day(5, 14, 32), kind: "found", text: "Found by a scan", by: CLAUDE, scan: branch.id }], dismissed: x.dismissed }));
  sec.dismiss(many.id, "accepted-risk", "The mail provider caps what one account sends");
  sec.update(many.id, (x) => ({ ...x, dismissed: { reason: "accepted-risk", note: "The mail provider caps what one account sends", at: day(3, 11) }, activity: [...x.activity.filter((e) => e.kind !== "dismissed"), { at: day(3, 11), kind: "dismissed", text: "Not a problem: The mail provider caps what one account sends", by: "you" }] }), true);

  // Yesterday: liner-site's quick checks, clean.
  const siteChecks = scan(site.id, { depth: "checks", at: day(1, 18), ms: 6_000 });
  sec.setChecks({ projectId: site.id, results: (["secrets", "packages", "files"] as const).map((check) => ({ check, state: "clean", count: 0, at: day(1, 18) })), added: 0, at: day(1, 18), scan: siteChecks.id });

  // Today, two hours ago: the whole project, by Claude, double-checked by Codex. It found 4.
  const at = Math.min(Math.max(now - 2 * HOUR, today + 60_000), now - 60_000);
  const whole = scan(sample.id, { depth: "project", at, ms: 25 * 60_000, found: { high: 1, medium: 2, low: 1 }, reader: { kind: "own", agent: `@${CLAUDE}` }, secondLook: DEMO_LOOK_BY, summary: "Anyone can read the database through a station's address, and anyone signed in can change any station.", areasRead: ["The API", "Sign-in", "Saved alerts", "File uploads"] });
  const t = (min: number) => Math.min(at + min * 60_000, now);
  const looked = (min: number, confirmed: boolean): FindingEvent => ({ at: t(min), kind: "looked", text: lookedText(confirmed ? "confirmed" : "unconfirmed"), by: DEMO_LOOK_BY, scan: whole.id });

  finding(sample.id, {
    title: "The station id goes into the database query as text",
    severity: "high",
    source: "agent",
    file: "src/routes/station.js",
    line: 41,
    rule: "CWE-89",
    area: "The API",
    scan: whole.id,
    explain: {
      lead: "Anyone can read or change every saved alert, and the station table, by putting a piece of SQL in a station's address.",
      wrong: "The station route builds its query by pasting `req.params.id` into the text of the SQL, so whatever the address holds becomes part of the query. `db.query` is never handed the id as a value of its own.",
      where: [{ file: "src/routes/station.js", start: 40, lines: ["router.get(\"/api/station/:id\", async (req, res) => {", "  const rows = await db.query(`SELECT * FROM stations WHERE id = '${req.params.id}'`);", "  res.json(rows[0] ?? null);"], hit: [41] }],
      who: "Anyone who can open the site. The station pages are public, so they need no account.",
      gets: "Every row of every table the app's database user can read, saved alerts and email addresses among them, and the power to change them.",
      see: ["Open a station page and note its address, like /api/station/dover.", "Ask for a station whose id ends the query early:\n```\ncurl \"localhost:3000/api/station/x'%20OR%20'1'='1\"\n```", "It answers with the first station in the table instead of nothing: the query ran your words."],
    },
  }, CLAUDE, (x) => ({
    foundAt: t(6),
    sources: ["agent", "github"],
    look: { state: "confirmed", by: DEMO_LOOK_BY, words: "It read station.js and db.js: the id reaches the query as text, and nothing on the way checks it.", at: t(24) },
    activity: [{ at: t(6), kind: "found", text: "Found by a scan", by: CLAUDE, scan: whole.id }, { at: t(9), kind: "raised-again", text: "Raised again by GitHub", by: "gh" }, looked(24, true)],
    explain: x.explain,
  }));

  const admin = finding(sample.id, {
    title: "The admin page checks your role in the browser only",
    severity: "medium",
    source: "agent",
    file: "src/pages/admin.tsx",
    line: 12,
    area: "Sign-in",
    scan: whole.id,
    explain: {
      lead: "Anyone with an account can change any station and delete other people's saved alerts, by calling the admin addresses directly.",
      wrong: "The role check is in the wrong place. `AdminPage` hides its controls unless `localStorage.role` is `\"admin\"`, but the browser keeps that value, so a visitor can set it, or skip the page altogether. The server never asks: the two routes in `src/routes/admin.js` are registered with no check of who is calling, beyond being signed in.",
      where: [
        { file: "src/pages/admin.tsx", start: 11, lines: ["export function AdminPage() {", "  if (localStorage.role !== \"admin\") return <NotAllowed />;", "  return <StationEditor />;"], hit: [12] },
        { file: "src/routes/admin.js", start: 7, lines: ["// Only the admin page calls these.", "router.post(\"/api/admin/station\", saveStation);", "router.delete(\"/api/admin/alert/:id\", deleteAlert);"], hit: [8, 9] },
      ],
      who: "Mallory signs up like anyone else. She never opens the admin page; she sends the request that page would send, with her own session.\n- She needs an account. Signing up is open to everyone.\n- She needs the two addresses. They are in the page's script, which every visitor downloads.\n- She does not need an admin's password or a leaked key.",
      gets: "She can change any station's details, so the tide table every visitor reads can be made wrong. She can delete any saved alert by its number, and the numbers count up, so she can delete all of them.",
      see: ["Sign in as an ordinary user and copy the session cookie.", "Send the request the admin page would send:\n```\ncurl -X POST localhost:3000/api/admin/station \\\n  -b \"session=YOUR-COOKIE\" -d \"id=dover&name=Calais\"\n```", "It answers `200` and the station changes, as it would for an admin."],
    },
  }, CLAUDE, (x) => ({
    foundAt: t(11),
    look: { state: "confirmed", by: DEMO_LOOK_BY, words: "It read admin.js and the sign-in code: no route in admin.js checks the role, and nothing in front of them does. It read only; it ran nothing.", at: t(24) },
    activity: [{ at: t(11), kind: "found", text: "Found by a scan", by: CLAUDE, scan: whole.id }, { at: t(12), kind: "note", text: "Ranked Medium: it takes an account, and signing up is open to everyone", by: CLAUDE, scan: whole.id }, looked(24, true)],
    explain: x.explain,
  }));

  finding(sample.id, {
    title: "lodash 4.17.20 has a known problem",
    severity: "medium",
    source: "checks",
    file: "package.json",
    rule: "GHSA-35jh-r3h4-6jhm",
    scan: whole.id,
    explain: {
      lead: "lodash's `template` can run code it is handed, so a page that ever passes it text a visitor wrote would run that text on the server.",
      wrong: "The lockfile pins lodash 4.17.20. `npm audit` lists GHSA-35jh-r3h4-6jhm against it: `_.template` builds a function from its options without checking them. It is fixed in 4.17.21. GitHub's alerts raised the same advisory, so it shows once.",
      where: [{ file: "package.json", start: 14, lines: ["  \"dependencies\": {", "    \"express\": \"^4.19.2\",", "    \"lodash\": \"4.17.20\","], hit: [16] }],
      see: ["Run the check yourself in the project's folder:\n```\nnpm audit --omit=dev\n```", "It names lodash and the advisory, and says `npm audit fix` moves it to 4.17.21."],
    },
  }, "free checks", () => ({
    foundAt: t(0),
    sources: ["checks", "github"],
    activity: [{ at: t(0), kind: "found", text: "Found by the quick checks", by: "free checks", scan: whole.id }, { at: t(1), kind: "raised-again", text: "Raised again by GitHub", by: "gh" }],
  }));

  finding(sample.id, {
    title: "Error pages show where in the code it failed",
    severity: "low",
    source: "agent",
    file: "server.js",
    line: 88,
    area: "The API",
    scan: whole.id,
    explain: {
      lead: "A visitor who makes a request fail is shown the file names and lines of the code that failed, which makes the other problems easier to find.",
      wrong: "The last handler in `server.js` sends `err.stack` back as the page whenever something throws. It is meant for this Mac, but nothing turns it off when the site runs for everyone.",
      where: [{ file: "server.js", start: 86, lines: ["app.use((err, req, res, next) => {", "  console.error(err);", "  res.status(500).send(`<pre>${err.stack}</pre>`);", "});"], hit: [88] }],
      who: "Anyone who can open the site and send it something it does not expect.",
      gets: "The layout of the code and the names of its packages. Nothing on its own; a map for the next step.",
      see: ["Ask for a station with an id the database cannot read, like a very long one.", "The page that comes back lists the files and lines the request went through."],
    },
  }, CLAUDE, (x) => ({
    foundAt: t(17),
    look: { state: "unconfirmed", by: DEMO_LOOK_BY, words: "It read server.js and found the handler, but could not tell from the code whether the site runs with NODE_ENV set to production, which a host often sets.", at: t(24) },
    activity: [{ at: t(17), kind: "found", text: "Found by a scan", by: CLAUDE, scan: whole.id }, looked(24, false)],
    explain: x.explain,
  }));

  sec.setChecks({ projectId: sample.id, results: [{ check: "secrets", state: "clean", count: 0, at }, { check: "packages", state: "found", count: 1, note: "from npm audit", at }, { check: "files", state: "clean", count: 0, at }], added: 0, at, scan: whole.id });

  // A fix of the admin role check, ready to review, as boards A and F draw it: a Demo session in a separate copy of its own,
  // with the whole of its turn (your brief, its work and words, the files it changed). The station id query, the worst,
  // is left for you to fix.
  try {
    await seedFix(sec, sample.name, admin, now);
  } catch (e) {
    console.error("[security] the Demo's fix session:", e);
  }
  sec.changed(["findings", "scans", "checks", "model", "projects"]);
}

/** The admin page and its routes as the scan read them (src/pages/admin.tsx:12, src/routes/admin.js:8-9), and the fix's. */
const ADMIN_PAGE = `import { NotAllowed } from "../components/NotAllowed.tsx";
import { StationEditor } from "../components/StationEditor.tsx";

/*
  The admin page: change a station's details, or remove an alert.
  Staff only. The routes it calls are in src/routes/admin.js.
*/

// The sign-in page keeps the person's role in the browser.

export function AdminPage() {
  if (localStorage.role !== "admin") return <NotAllowed />;
  return <StationEditor />;
}
`;
const ADMIN_ROUTES = `import { Router } from "express";
import { signedIn } from "../auth.js";
import { saveStation, deleteAlert } from "../admin.js";

const router = Router();
router.use(signedIn);
// Only the admin page calls these.
router.post("/api/admin/station", saveStation);
router.delete("/api/admin/alert/:id", deleteAlert);

export default router;
`;
const ADMIN_FIXED = ADMIN_ROUTES.replace(
  "// Only the admin page calls these.\n",
  "// Only an admin may call these: the server asks on every request, whatever the page says.\nrouter.use(\"/api/admin\", (req, res, next) => (req.user?.role === \"admin\" ? next() : res.status(403).end()));\n",
);
const ADMIN_TEST = `import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { app } from "../../server.js";
import { signInAs } from "../test-helpers.js";

test("an ordinary user can't change a station through the admin API", async () => {
  const cookie = await signInAs("mallory", { role: "user" });
  const res = await request(app).post("/api/admin/station").set("Cookie", cookie).send({ id: "dover", name: "Calais" });
  assert.equal(res.status, 403);
});

test("an ordinary user can't delete someone's alert through the admin API", async () => {
  const cookie = await signInAs("mallory", { role: "user" });
  const res = await request(app).delete("/api/admin/alert/41").set("Cookie", cookie);
  assert.equal(res.status, 403);
});

test("an admin still can", async () => {
  const cookie = await signInAs("harbour", { role: "admin" });
  const res = await request(app).post("/api/admin/station").set("Cookie", cookie).send({ id: "dover", name: "Dover" });
  assert.equal(res.status, 200);
});
`;

/**
  The sample's fix of the admin role check, ready to review: a Demo session in a worktree of its own, holding its one turn
  as a real fix's would read (your brief as your message, its plan, reads and edits, its words, the files it changed), its
  changes really in its copy. The two files the finding names aren't in the sample, so its branch gets them first, in a
  commit of their own; the fix is the change on top, snapshotted before and after as a turn is, so Review opens it.
*/
async function seedFix(sec: Security, project: string, f: SecurityFinding, now: number) {
  const thread = await sec.host.call("thread.create", { projectId: f.projectId, agent: "@demo:demo", access: "edits", worktree: true, title: fixName(f), security: { kind: "fix", finding: f.id } });
  const id = thread.id;
  const started = now - 5 * 60_000;
  const seconds = 160;
  const ended = started + seconds * 1000;
  sec.update(f.id, (x) => ({ ...x, fix: { threadId: id, state: "ready", at: ended }, activity: [...x.activity, { at: started, kind: "fix-started", text: FIX_STARTED, by: "you" }] }), true);
  const cwd = thread.worktree?.path;
  let files: FileChange[] = [
    { path: "src/routes/admin.js", status: "modified", added: 2, removed: 1 },
    { path: "src/routes/admin.test.js", status: "added", added: ADMIN_TEST.split("\n").length - 1, removed: 0 },
  ];
  let snaps: { from: string; to: string } | undefined;
  if (cwd) {
    try {
      const write = (path: string, text: string) => {
        mkdirSync(dirname(join(cwd, path)), { recursive: true });
        writeFileSync(join(cwd, path), text);
      };
      write("src/pages/admin.tsx", ADMIN_PAGE);
      write("src/routes/admin.js", ADMIN_ROUTES);
      const env = { ...sec.env, GIT_AUTHOR_NAME: "Liner Code", GIT_AUTHOR_EMAIL: "demo@liner.local", GIT_COMMITTER_NAME: "Liner Code", GIT_COMMITTER_EMAIL: "demo@liner.local" };
      await run("git", ["add", "--", "src/pages/admin.tsx", "src/routes/admin.js"], { cwd, env });
      const made = await run("git", ["-c", "commit.gpgsign=false", "commit", "-q", "--no-verify", "-m", "The admin page and its routes"], { cwd, env });
      const from = made.code === 0 ? await capture(cwd, `${id}/1-before`) : null;
      write("src/routes/admin.js", ADMIN_FIXED);
      write("src/routes/admin.test.js", ADMIN_TEST);
      const to = from ? await capture(cwd, `${id}/1-after`) : null;
      const got = from && to ? await changes(cwd, from, to, { turn: true }) : [];
      if (from && to && got.length) {
        files = got;
        snaps = { from, to };
      }
    } catch (e) {
      console.error("[security] the Demo's fix session's files:", e);
    }
  }
  const title = f.title;
  const put = (item: Unturned<Item>) => sec.store.putItem(id, { ...item, id: uid("it"), turn: 1 } as Item);
  const step = (s: number) => started + s * 1000;
  const plan = (done: number) => ["Read the admin page and its routes", "Check the role on the server", "Add a test that fails without the fix", "Run the tests"].map((t, i) => ({ title: t, status: i < done ? ("completed" as const) : i === done ? ("in_progress" as const) : ("pending" as const) }));
  put({ kind: "user", at: started, text: fixPrompt(project, f, true), shown: { text: `Fix this: ${title}` } });
  put({ kind: "turn", at: started, agent: "@demo:demo", model: "demo:demo", status: "done", seconds });
  put({ kind: "reasoning", at: step(1), text: "The brief: the admin routes trust the page to check the role. I'll read the page and its two routes, make the server refuse anyone who isn't an admin, and add a test that asks as an ordinary user.", streaming: false, seconds: 4 });
  put({ kind: "plan", at: step(6), entries: plan(4) });
  put({ kind: "tool", at: step(8), tool: "Read", toolKind: "read", title: "Read src/pages/admin.tsx", path: "src/pages/admin.tsx", status: "done", output: ADMIN_PAGE, seconds: 1 });
  put({ kind: "tool", at: step(12), tool: "Read", toolKind: "read", title: "Read src/routes/admin.js", path: "src/routes/admin.js", status: "done", output: ADMIN_ROUTES, seconds: 1 });
  put({ kind: "text", at: step(20), text: "The page hides its controls unless `localStorage.role` is \"admin\", but the two routes behind it never ask: anyone signed in can call them. I'll make the server refuse anyone who isn't an admin, before either route runs.", streaming: false });
  put({ kind: "tool", at: step(60), tool: "Edit", toolKind: "edit", title: "Edit src/routes/admin.js", path: "src/routes/admin.js", status: "done", output: "Refuse anyone who isn't an admin, before either admin route runs", seconds: 2 });
  put({ kind: "tool", at: step(100), tool: "Write", toolKind: "write", title: "Write src/routes/admin.test.js", path: "src/routes/admin.test.js", status: "done", output: "Three tests: an ordinary user is refused twice, an admin still gets through", seconds: 2 });
  put({ kind: "tool", at: step(140), tool: "Bash", toolKind: "exec", title: "Run npm test", input: "npm test", status: "done", output: "✔ an ordinary user can't change a station through the admin API\n✔ an ordinary user can't delete someone's alert through the admin API\n✔ an admin still can\n✔ finds the next high tide\nℹ tests 4\nℹ pass 4\nℹ fail 0", seconds: 6 });
  put({ kind: "text", at: step(150), text: "The admin routes now ask the server who you are on every request and refuse anyone who isn't an admin, instead of trusting what the page sends. I added `src/routes/admin.test.js`: it calls the admin API as an ordinary user and expects a refusal. It failed before the change and passes now.", streaming: false });
  put({ kind: "checkpoint", at: ended, files, ...(snaps ?? {}), seconds });
  sec.store.patchThread(id, { status: "done", turns: 1, toReview: new Set(files.map((x) => x.path)).size, turnBy: "@demo:demo" });
}

/** An item of the timeline as it is put, before its id and turn: each kind of Item without those two. */
type Unturned<T> = T extends unknown ? Omit<T, "id" | "turn"> : never;

/**
  An older seed's findings, given what a new seed gives them: their short names (an older name made right) and how to fix them,
  by title, in the Demo's own projects only, once an engine. A seed is made once (its marker), so a home seeded by an earlier build gets these
  without losing the scans and fixes made since.
*/
const upgraded = new WeakSet<Security>();
export function demoUpgrade(sec: Security) {
  if (upgraded.has(sec) || sec.store.settings.showDemo !== true || !existsSync(markerOf(sec))) return;
  upgraded.add(sec);
  for (const p of sec.projects()) {
    if (!demoProject(sec, p.id)) continue;
    const n = sec.updateMany(p.id, (f) => {
      const want = PARTS[f.title];
      if (!want || !f.explain || (f.explain.fix && f.short === want.short && (!want.fix.update || f.explain.fix.update))) return null;
      return { ...f, short: want.short, explain: { ...f.explain, fix: { ...(f.explain.fix ?? want.fix), ...(want.fix.update ? { update: want.fix.update } : {}) } } };
    });
    if (n) sec.changed(["findings"], p.id);
  }
}

/* ---------- The Demo's scripted scan, played by the Demo provider ---------- */

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new Error("stopped"));
    const stop = () => (clearTimeout(t), reject(new Error("stopped")));
    const t = setTimeout(() => (signal.removeEventListener("abort", stop), resolve()), ms);
    signal.addEventListener("abort", stop, { once: true });
  });
async function stream(say: (t: string) => void, text: string, signal: AbortSignal, ms = 26) {
  const words = text.match(/\S+\s*/g) ?? [];
  for (let i = 0; i < words.length; i += 2) {
    say(words.slice(i, i + 2).join(""));
    await wait(ms, signal);
  }
}
/** One of Liner Code's tools, called the way mcp.ts calls it for any agent. */
async function liner(o: OpenOptions, tool: string, args: Record<string, unknown>, signal: AbortSignal): Promise<{ text: string; failed: boolean }> {
  try {
    if (!o.mcp) throw new Error("Liner Code's tools aren't with this session.");
    const r = await fetch(o.mcp.env.LINER_SURFACE_URL, { method: "POST", headers: { "content-type": "application/json", "x-liner-surface": o.mcp.key ?? "" }, body: JSON.stringify({ tool, args }), signal });
    const b = (await r.json()) as { ok: boolean; result?: { content: { type: string; text?: string }[]; isError?: boolean }; error?: string };
    return { text: b.result?.content.find((c) => c.type === "text")?.text ?? b.error ?? "", failed: !b.ok || Boolean(b.result?.isError) };
  } catch (e) {
    if (signal.aborted) throw e;
    return { text: e instanceof Error ? e.message : String(e), failed: true };
  }
}

/** The quick checks, as the plan's first step names them. */
const CHECKS_STEP = "Quick checks: passwords and keys, packages, files that shouldn't be in git";
/** The files a whole-project scan reads first, to see how the project is laid out. */
const WHOLE_FILES = ["server.js", "src/db.js", "src/routes/station.js", "src/routes/alerts.js", "src/routes/admin.js", "src/pages/admin.tsx", "src/components/AlertCard.tsx", "src/routes/upload.js"];
/**
  The plan boards D and E show, ticked off as the script goes: for a branch, what it changed; for the whole project, every
  area in turn. "Which you asked for first" only when you did. Its last step names who double-checks, when someone does.
*/
const planOf = (steps: string[], lookBy?: string) => (done: number) => [...steps, ...(lookBy ? [`Hand what I found to ${lookBy} to double-check`] : [])].map((title, i) => ({ title, status: i < done ? ("completed" as const) : i === done ? ("in_progress" as const) : ("pending" as const) }));

/** The three questions of board D, each with the scan's guess first and why it guessed it. */
export const DEMO_QUESTIONS = [
  { question: "Can anyone sign up, or only people you invite?", header: "Sign-up", answers: ["Anyone can sign up", "Only people you invite", "Only your staff"], guess_reason: "the sign-up form asks for no invite" },
  { question: "Should one person ever see another person's alerts?", header: "Alerts", answers: ["No, never", "Yes, when its owner shares it", "Only your staff may"], guess_reason: "every alert is saved with its owner" },
  { question: "May an alert's text hold links or formatting?", header: "Alert text", answers: ["No, plain text only", "Yes, links", "Yes, any formatting"], guess_reason: "the alert form has a plain text box" },
];

/**
  The scan boards D, E and F show, on the Demo: it lists what's known, reads SECURITY.md and the code (what the branch changed,
  or the whole project area by area, as its message says), asks its three questions and waits for you, finds two problems in
  the alerts API (lodash, open already, isn't raised again), and ends with what it read and what it didn't get to. Every
  step is a call to Liner's own tools, so the engine records it as it would a real scan's; the double-check follows from the
  engine, after the turn.
*/
export async function demoScan(o: OpenOptions, sink: TurnSink, signal: AbortSignal, t: string, text = "") {
  // A pull request's or an issue's scan (security-targets.ts names its target on a line of its own): the sample's own script.
  if (/^Target: (?:pull request|issue) \S+$/m.test(text)) return demoTargetScan(o, sink, signal, t, text);
  const lookBy = /^When you finish, (.+?) gives what you found a second look/m.exec(text)?.[1];
  // What its message asks it to read (scanPrompt): the whole project, or what a branch changed; and what to look at first.
  const whole = /You read the whole project, area by area/.test(text);
  const first = /^The person asked you to look at this first: (.+)$/m.exec(text)?.[1]?.trim();
  const alertsFirst = Boolean(first && /alert/i.test(first));
  const steps = whole
    ? [CHECKS_STEP, "Read SECURITY.md and how the project is laid out", alertsFirst ? "Saved alerts, which you asked for first, then the API" : "The API and saved alerts", "Sign-in and file uploads"]
    : [CHECKS_STEP, `Read SECURITY.md and the ${DEMO_FILES.length} files this branch changed`, alertsFirst ? "The new alerts API, which you asked for first" : "The new alerts API", "The tide times this branch changed"];
  const planAt = planOf(steps, lookBy);
  const call = async (key: string, title: string, tool: string, args: Record<string, unknown>, ms = 350) => {
    const row = { key: `${t}-${key}`, tool: `mcp__liner__${tool}`, toolKind: "other" as const, title, input: JSON.stringify(args) };
    sink.tool({ ...row, status: "running" });
    await wait(ms, signal);
    const r = await liner(o, tool, args, signal);
    sink.tool({ ...row, status: r.failed ? "failed" : "done", output: r.text.slice(0, 2000) });
    return r;
  };
  const read = async (key: string, path: string, ms: number) => {
    sink.tool({ key: `${t}-${key}`, tool: "Read", toolKind: "read", title: `Read ${path}`, path, status: "running" });
    await wait(ms, signal);
    sink.tool({ key: `${t}-${key}`, tool: "Read", toolKind: "read", title: `Read ${path}`, path, status: "done" });
  };
  await stream(
    (d) => sink.reasoning(d, `${t}-r`),
    whole
      ? `A scan of the whole project, area by area${alertsFirst ? ", saved alerts first" : ""}. I'll see what's known already, read SECURITY.md and how the project is laid out, and ask what SECURITY.md doesn't say before I rank anything.`
      : `A scan of what this branch changed${alertsFirst ? ", with the new alerts API first" : ""}. I'll see what's known already, read SECURITY.md and the six files, and ask what SECURITY.md doesn't say before I rank anything.`,
    signal,
    18,
  );
  sink.plan(planAt(0));
  await call("known", "List what's known already", "security_list_findings", {});
  sink.plan(planAt(1));
  const model = await call("model", "Read SECURITY.md", "security_read_model", {});
  // What SECURITY.md answers already (an earlier scan's answers) isn't asked again.
  const open = DEMO_QUESTIONS.filter((q) => !model.text.includes(q.question));
  if (whole) for (const [i, f] of WHOLE_FILES.entries()) await read(`f${i}`, f, 200);
  else {
    for (const [i, f] of DEMO_FILES.entries()) await read(`f${i}`, f, 260);
    await call("u1", "Sign-in: not touched", "security_note_area", { area: "Sign-in", state: "untouched" }, 120);
    await call("u2", "File uploads: not touched", "security_note_area", { area: "File uploads", state: "untouched" }, 120);
  }
  let said = model.text;
  if (open.length) {
    const many = ["One answer", "Two answers", "Three answers"][open.length - 1];
    await stream((d) => sink.text(d, `${t}-a`), `${many} would change how I rank what I find, and SECURITY.md does not give ${open.length === 1 ? "it" : "them"}. I have guessed ${open.length === 1 ? "it" : "each one"} from the code: take my guess, pick another, or skip. Where you skip, I go by my guess and say so in the problem.`, signal);
    said = (await call("ask", `Ask ${open.length === 1 ? "1 question" : `${open.length} questions`}`, "security_ask", { questions: open }, 200)).text;
  } else await stream((d) => sink.text(d, `${t}-a`), "SECURITY.md already says what would change how I rank things here, from your answers last time, so I won't ask again.", signal);
  const shares = /another person's alerts\? Yes/.test(said);
  sink.plan(planAt(2));
  await call("r1", "Reading The API", "security_note_area", { area: "The API", state: "reading" }, 120);
  await call("r2", "Reading Saved alerts", "security_note_area", { area: "Saved alerts", state: "reading" }, 120);
  await call("lodash", "Report a problem: lodash 4.17.20 has a known problem", "security_report_finding", { title: "lodash 4.17.20 has a known problem", severity: "medium", file: "package.json", rule: "GHSA-35jh-r3h4-6jhm", lead: "A crafted object sent to the server can change how every object in it behaves.", wrong: "package.json still asks for lodash 4.17.20, which npm audit reports.", ...partsOf("lodash 4.17.20 has a known problem") }, 200);
  await stream((d) => sink.text(d, `${t}-b`), `The quick checks found nothing new: lodash is still open from the last scan, so I'm not raising it again. In ${whole ? "saved alerts" : "the alerts API"} I have one problem so far.`, signal);
  await read("a1", "src/routes/alerts.js", 900);
  const owner = "Anyone signed in can read another person's alert";
  await call("f1", `Report a problem: ${owner}`, "security_report_finding", {
    title: owner,
    severity: shares ? "low" : "medium",
    file: "src/routes/alerts.js",
    line: 27,
    area: "Saved alerts",
    rule: "CWE-639",
    lead: "Anyone with an account can read any saved alert, the station it watches and the address it mails, by changing the number in its address.",
    wrong: "getAlert in src/routes/alerts.js loads an alert by the number in the address and sends it back. It checks that someone is signed in, but never compares the alert's owner with who is asking.",
    where: [{ file: "src/routes/alerts.js", start: 25, lines: ["router.get(\"/api/alerts/:id\", signedIn, async (req, res) => {", "  const alert = await db.alerts.find(req.params.id);", "  res.json(alert);", "});"], hit: [26, 27] }],
    who: "Mallory signs up like anyone else and asks for alerts by number.\n- She needs an account. Signing up is open to everyone.\n- She needs an alert's number. They count up, so she can try them in turn.",
    gets: "Every saved alert: whose it is, the station it watches, and the e-mail address it goes to.",
    see: ["Sign in as an ordinary user and save an alert; note its number.", "Ask for the alert one number lower:\n```\ncurl localhost:3000/api/alerts/41 -b \"session=YOUR-COOKIE\"\n```", "It answers with someone else's alert."],
    ...partsOf(owner),
    why: shares ? "You said an owner may share an alert, but nothing here asks the owner, so I still report it, as Low." : "You said nobody should see another person's alerts, so I rank it Medium.",
  });
  await stream((d) => sink.text(d, `${t}-c`), `getAlert loads an alert by the number in the address and never compares its owner with who is asking. ${shares ? "You said an owner may share one, but nothing asks the owner, so I rank it Low." : "You said nobody should see another person's alerts, so I rank it Medium."} I am now checking the two other routes.`, signal);
  await read("a2", "src/routes/alerts.js", 700);
  await read("a3", "src/components/AlertCard.tsx", 800);
  const html = "An alert's text may reach the page as HTML";
  await call("f2", `Report a problem: ${html}`, "security_report_finding", {
    title: html,
    severity: "low",
    file: "src/components/AlertCard.tsx",
    line: 19,
    area: "Saved alerts",
    lead: "Someone who saves an alert with markup in its text might have it drawn as HTML where alerts are listed.",
    wrong: "AlertCard passes the alert's note through formatNote, which turns links into anchors with a string replace, and draws what comes back as the card's text. If that reached the page as HTML, a note could carry a script.",
    where: [{ file: "src/components/AlertCard.tsx", start: 18, lines: ["  const note = formatNote(alert.note);", "  return <p className=\"note\">{note}</p>;"], hit: [19] }],
    who: "Anyone signed in, who can save an alert.",
    gets: "Possibly a script running in the page of whoever reads the alert.",
    ...partsOf(html),
    why: "You said an alert's text is plain, so markup in it is never meant to show: Low, until it's checked.",
  });
  await call("d1", "Read The API", "security_note_area", { area: "The API", state: "read" }, 120);
  await call("d2", "Read Saved alerts", "security_note_area", { area: "Saved alerts", state: "read" }, 120);
  sink.plan(planAt(3));
  if (whole) {
    await call("r3", "Reading Sign-in", "security_note_area", { area: "Sign-in", state: "reading" }, 120);
    await read("s1", "src/auth.js", 600);
    await call("d3", "Read Sign-in", "security_note_area", { area: "Sign-in", state: "read" }, 120);
    await call("r4", "Reading File uploads", "security_note_area", { area: "File uploads", state: "reading" }, 120);
    await read("s2", "src/routes/upload.js", 600);
    await call("d4", "Read File uploads", "security_note_area", { area: "File uploads", state: "read" }, 120);
    await stream((d) => sink.text(d, `${t}-d`), "Sign-in has nothing new: the admin page's role check is open already, so I'm not raising it again. File uploads hold up: each file is checked before it's read, and none is served as a page.", signal);
  } else await read("tides", "src/tides.js", 700);
  sink.plan(planAt(lookBy ? 5 : 4));
  const summary = whole ? "Anyone who is signed in can read another person's alerts, by changing the number in its address." : "This branch lets anyone who is signed in read another person's alerts.";
  const readList = whole
    ? ["The API: every route, and what each one checks before it answers.", "Saved alerts: the alert routes and the card that shows them.", "Sign-in and file uploads: nothing new. The admin page's role check is open already.", "The quick checks: nothing new. lodash is still open, so it is not raised again."]
    : ["The alerts API: its three routes and everything they call.", "The tide times change: it only reads, and takes nothing from a visitor.", "The quick checks: nothing new. lodash is still open, so it is not raised again."];
  const missed = whole ? ["The e-mail an alert sends. It goes through a package whose code is not here."] : ["The e-mail an alert sends. It goes through a package whose code is not here.", "Sign-in and file uploads. This branch did not touch them; a scan of the whole project reads them."];
  await call("end", "Say how the scan ended", "security_finish", { summary, read: readList, missed }, 200);
  await stream((d) => sink.text(d, `${t}-z`), `\n\n${summary} A second, smaller problem may let an alert's text reach the page as HTML.${lookBy ? ` ${lookBy} double-checks both next.` : ""}\n\n**What I read**\n\n${readList.map((l) => `- ${l}`).join("\n")}\n\n**What I did not get to**\n\n${missed.map((l) => `- ${l}`).join("\n")}`, signal, 20);
  sink.usage({ inputTokens: whole ? 14200 : 9400, outputTokens: 1300, cacheReadTokens: 6100, costUsd: 0, contextTokens: whole ? 28000 : 21000, contextWindow: 200000 });
}

/** The double-check, on the Demo: the first problem holds, the others it couldn't confirm, in board E's words. */
export async function demoLook(text: string, sink: TurnSink, signal: AbortSignal, t: string) {
  const ids = [...text.matchAll(/^### (\S+)$/gm)].map((m) => m[1]);
  const words = "I read alerts.js and the sign-in code myself. The first problem holds: nothing compares an alert's owner with who is asking. I couldn't confirm the second: React escapes the text on its way to the page.";
  const findings = ids.map((id, i) => ({ id, verdict: i === 0 ? "confirmed" : "unconfirmed", why: i === 0 ? "getAlert never compares the alert's owner with who is asking; nothing in front of the route does either." : "React escapes the text on its way to the page, and formatNote returns text, not HTML." }));
  await wait(1200, signal);
  await stream((d) => sink.text(d, `${t}-l`), `${words}\n\n<second-look>${JSON.stringify({ words, findings })}</second-look>`, signal, 10);
  sink.usage({ inputTokens: 5200, outputTokens: 400, cacheReadTokens: 0, costUsd: 0 });
}

/** A question about a finding, on the Demo: a short, plain answer about the finding named in the message. */
export async function demoAbout(text: string, sink: TurnSink, signal: AbortSignal, t: string) {
  const title = /<finding>\n(.+?) \((?:Critical|High|Medium|Low)\)/.exec(text)?.[1] ?? "this problem";
  await stream((d) => sink.reasoning(d, `${t}-r`), "They want to know about a problem. I'll read the code it names and say whether it holds, how bad it is here, and how it would be fixed.", signal, 18);
  sink.tool({ key: `${t}-1`, tool: "Read", toolKind: "read", title: "Read the code it names", status: "running" });
  await wait(700, signal);
  sink.tool({ key: `${t}-1`, tool: "Read", toolKind: "read", title: "Read the code it names", status: "done" });
  await stream((d) => sink.text(d, `${t}-a`), `“${title}” holds as the scan describes it: the check it needs happens in the wrong place, or not at all. It matters here because signing up is open to everyone, so anyone can be the person it describes.\n\nThe fix is to make the server decide, on every request, whether the person asking may do this, and to add a test that tries it as someone who may not. Press Fix it on the problem to start that in a separate copy. This session only reads, so I've changed nothing.`, signal);
  sink.usage({ inputTokens: 2100, outputTokens: 240, cacheReadTokens: 800, costUsd: 0 });
}


/**
  A fix, on the Demo: it reads the file the finding names and says the change it needs, about that finding. The sample
  doesn't hold the mockup's files, so it changes nothing and says so.
*/
export async function demoFix(text: string, sink: TurnSink, signal: AbortSignal, t: string) {
  const title = /<finding>\n(.+?) \((?:Critical|High|Medium|Low)\)/.exec(text)?.[1] ?? "this problem";
  const where = /^Where: (\S+?)(?::(\d+))?(?:-\d+)?$/m.exec(text);
  const file = where?.[1];
  await stream((d) => sink.reasoning(d, `${t}-r`), `The brief: ${title}. I'll read where it starts, close it there, and add a test that fails without the fix.`, signal, 18);
  sink.plan([{ title: `Read ${file ?? "the code it names"}`, status: "in_progress" }, { title: "Close it where it starts", status: "pending" }, { title: "Add a test that fails without the fix", status: "pending" }]);
  sink.tool({ key: `${t}-1`, tool: "Read", toolKind: "read", title: `Read ${file ?? "the code it names"}`, ...(file ? { path: file } : {}), status: "running" });
  await wait(800, signal);
  sink.tool({ key: `${t}-1`, tool: "Read", toolKind: "read", title: `Read ${file ?? "the code it names"}`, ...(file ? { path: file } : {}), status: "done", output: "(not in the Demo's sample project)" });
  sink.plan([{ title: `Read ${file ?? "the code it names"}`, status: "completed" }, { title: "Close it where it starts", status: "pending" }, { title: "Add a test that fails without the fix", status: "pending" }]);
  await stream(
    (d) => sink.text(d, `${t}-a`),
    `The fix for “${title}” belongs ${file ? `in ${file}${where?.[2] ? ` at line ${where[2]}` : ""}` : "where the problem starts"}: the server has to decide, on every request, whether the person asking may do this, rather than trusting what the page sends. A test beside the project's own would ask as someone who may not, and expect a refusal.\n\nThis is the Demo, and its sample project doesn't hold that file, so I've changed nothing.`,
    signal,
  );
  sink.usage({ inputTokens: 2400, outputTokens: 300, cacheReadTokens: 900, costUsd: 0 });
}


/* ---------- The sample's pull requests and issues (security-targets.ts) ---------- */

/**
  Whether a project is one of the Demo's own while the Demo is shown (its Sample project, a folder it made for Security's
  sample, or one added as the Demo's): a scan of its pull requests and issues is played by the Demo, never sent to GitHub.
*/
export function demoProject(sec: Security, projectId: string): boolean {
  if (sec.store.settings.showDemo !== true) return false;
  const p = sec.store.projects.find((x) => x.id === projectId);
  return Boolean(p) && (resolve(p!.path) === sampleOf(sec) || p!.demoFor === "security" || p!.agent === "demo" || resolve(p!.path).startsWith(demoHome(sec)));
}

/** The pull request the boards scan: Foreshore's #131, nine files, 342 lines in and 58 out. */
const PR_131 = {
  title: "Store tide alerts per harbour",
  body: "Alerts were one list for every harbour. This keeps them per harbour in SQLite, so a harbour master sees only theirs, and adds a page to edit them.",
  head: "liner/alerts",
  base: "main",
  files: [
    { path: "src/alerts/store.ts", additions: 128, deletions: 12 },
    { path: "src/alerts/AlertCard.tsx", additions: 64, deletions: 20 },
    { path: "src/pages/harbour-admin.tsx", additions: 97, deletions: 0 },
    { path: "db/0007_alerts.sql", additions: 22, deletions: 0 },
    { path: "src/alerts/list.ts", additions: 11, deletions: 9 },
    { path: "src/routes/alerts.js", additions: 8, deletions: 6 },
    { path: "src/alerts/store.test.ts", additions: 9, deletions: 0 },
    { path: "src/pages/alerts.tsx", additions: 2, deletions: 8 },
    { path: "README.md", additions: 1, deletions: 3 },
  ],
};
/** The sample's other pull requests and issues, by number, as the lists show them (their titles only). */
const DEMO_PRS: Record<number, string> = { 128: "A wind slider and falling leaves", 129: "Fix the tide time after midnight", 126: "Read tides from the new harbour API", 58: "The site's footer drawn like the page", 124: "Bump vite from 7.1.4 to 7.2.0" };
const DEMO_ISSUES: Record<string, { title: string; body: string }> = {
  "#42": { title: "Harbour alerts show for the wrong harbour", body: "Signed in as the Whitby harbour master, I can see Scarborough's storm alerts too, and edit them. Started after last week's release." },
  "#35": { title: "Script in an alert's text runs on the editor page", body: "I put a script tag in an alert's note and it ran when the harbour master opened the editor." },
  "#40": { title: "The tide chart is blank on Safari 18", body: "The chart draws nothing on Safari 18; the table under it is fine." },
  "#37": { title: "Tide times in Spanish", body: "Could the tide times be shown in Spanish?" },
};

/** A sample pull request or issue as the scan reads it, when the lists' own Demo path doesn't answer. */
export function demoTarget(target: ScanTarget): TargetInfo {
  if (target.kind === "pr") {
    if (target.number === 131) return { target, ...PR_131, demo: true };
    const title = DEMO_PRS[target.number] ?? `Pull request #${target.number}`;
    return { target, title, body: "", head: `liner/pr-${target.number}`, base: "main", files: [{ path: "src/tides.js", additions: 12, deletions: 1 }], draft: target.number === 126, demo: true };
  }
  const known = DEMO_ISSUES[target.key];
  return { target, title: known?.title ?? `Issue ${target.key}`, body: known?.body ?? "", demo: true };
}

/**
  A pull request's or an issue's scan on the Demo, as boards PullRequests, ScanDone and Issues show it: #131 finds the SQL
  built from the harbour id (high) and alert text drawn without escaping (low); #58 one low; issue #42 is real (medium) and
  #35 real (low); the rest find nothing. Every step is a call to Liner's own tools, as for any agent.
*/
async function demoTargetScan(o: OpenOptions, sink: TurnSink, signal: AbortSignal, t: string, text: string) {
  const m = /^Target: (pull request|issue) (\S+)$/m.exec(text)!;
  const pr = m[1] === "pull request";
  const name = m[2];
  const lookBy = /^When you finish, (.+?) gives what you found a second look/m.exec(text)?.[1];
  const call = async (key: string, title: string, tool: string, args: Record<string, unknown>, ms = 400) => {
    const row = { key: `${t}-${key}`, tool: `mcp__liner__${tool}`, toolKind: "other" as const, title, input: JSON.stringify(args) };
    sink.tool({ ...row, status: "running" });
    await wait(ms, signal);
    const r = await liner(o, tool, args, signal);
    sink.tool({ ...row, status: r.failed ? "failed" : "done", output: r.text.slice(0, 2000) });
    return r;
  };
  const read = async (key: string, path: string, ms: number) => {
    sink.tool({ key: `${t}-${key}`, tool: "Read", toolKind: "read", title: `Read ${path}`, path, status: "running" });
    await wait(ms, signal);
    sink.tool({ key: `${t}-${key}`, tool: "Read", toolKind: "read", title: `Read ${path}`, path, status: "done" });
  };
  const steps = pr ? ["Read what it changes", "Look for injection, access and escaping", ...(lookBy ? [`Hand what I found to ${lookBy} to double-check`] : [])] : ["Read the issue and the code it names", "Decide whether it's real, where, and how bad"];
  const plan = (done: number) => sink.plan(steps.map((title, i) => ({ title, status: i < done ? ("completed" as const) : i === done ? ("in_progress" as const) : ("pending" as const) })));
  await stream((d) => sink.reasoning(d, `${t}-r`), pr ? `A scan of ${name}. I'll see what's known already, read the files it changes as the pull request has them, and look at how each one takes what a visitor sends.` : `An issue to check against the code. I'll read what it says, find the code it's about, and decide whether it holds.`, signal, 18);
  plan(0);
  await call("known", "List what's known already", "security_list_findings", {});
  await call("model", "Read SECURITY.md", "security_read_model", {});
  const alertCard = {
    title: "Alert text drawn without escaping",
    severity: "low",
    file: "src/alerts/AlertCard.tsx",
    line: 18,
    area: "Saved alerts",
    lead: "A harbour master who saves an alert with markup in its note has it drawn as HTML on the alerts page.",
    wrong: "AlertCard sets the note with `dangerouslySetInnerHTML`, so whatever the note holds is drawn as HTML. Only the admin page writes a note, which needs a signed-in harbour master.",
    where: [{ file: "src/alerts/AlertCard.tsx", start: 17, lines: ["  return (", "    <p className=\"note\" dangerouslySetInnerHTML={{ __html: alert.note }} />"], hit: [18] }],
    who: "A signed-in harbour master, who can write an alert's note.",
    gets: "A script running in the page of whoever reads that harbour's alerts.",
    why: "Only the admin page writes it, so it takes an account: Low.",
    ...partsOf("Alert text drawn without escaping"),
  };
  if (pr && name === "#131") {
    for (const [i, f] of PR_131.files.slice(0, 4).entries()) await read(`f${i}`, f.path, 700);
    plan(1);
    await call("f1", "Report a problem: SQL built from the harbour id", "security_report_finding", {
      title: "SQL built from the harbour id",
      severity: "high",
      file: "src/alerts/store.ts",
      line: 42,
      rule: "CWE-89",
      area: "Saved alerts",
      lead: "Anyone who can name a harbour can read every harbour's alerts, by putting a piece of SQL in the harbour's id.",
      wrong: "`alertsFor` in src/alerts/store.ts pastes the harbour id from the address into the text of its query, so whatever the address holds becomes part of the SQL. The id is never handed to `db.all` as a value of its own.",
      where: [{ file: "src/alerts/store.ts", start: 41, lines: ["export function alertsFor(harbour: string) {", "  return db.all(`SELECT * FROM alerts WHERE harbour = '${harbour}'`);", "}"], hit: [42] }],
      who: "Anyone who can open the alerts page. A harbour's id is in its address.",
      gets: "Every saved alert of every harbour, and the e-mail addresses they go to.",
      see: ["Open a harbour's alerts and note its address, like /alerts/whitby.", "Ask for a harbour whose id ends the query early, like /alerts/x' OR '1'='1.", "The page lists every harbour's alerts."],
      why: "It needs no account and reaches every harbour's data: High.",
      ...partsOf("SQL built from the harbour id"),
    }, 300);
    await read("f4", "src/alerts/AlertCard.tsx", 900);
    await call("f2", "Report a problem: Alert text drawn without escaping", "security_report_finding", alertCard, 300);
    plan(lookBy ? 2 : 3);
    const summary = "Anyone who can name a harbour can read every harbour's alerts: the id goes straight into a SQL string.";
    await call("end", "Say how the scan ended", "security_finish", { summary, read: ["The four files that hold the change, and what they call.", "The quick checks on the lines it adds: no secrets."], missed: ["The five smaller files: tests, a page's markup and the README."] }, 200);
    await stream((d) => sink.text(d, `${t}-z`), `${summary} A smaller one: an alert's note is drawn as HTML, though only the admin page writes it.${lookBy ? ` ${lookBy} double-checks both next.` : ""}`, signal, 20);
  } else if (pr && name === "#58") {
    await read("f0", "src/components/Footer.astro", 900);
    plan(1);
    await call("f1", "Report a problem: The footer's links open other sites without rel=noopener", "security_report_finding", { title: "The footer's links open other sites without rel=noopener", severity: "low", file: "src/components/Footer.astro", line: 12, lead: "A site the footer links to can move this tab to a page of its own when it opens.", wrong: "The footer's outside links use `target=\"_blank\"` without `rel=\"noopener\"`, so the page they open gets a handle on this one.", who: "Whoever runs a site the footer links to.", gets: "The tab the visitor came from, sent to a page of their choosing.", ...partsOf("The footer's links open other sites without rel=noopener") }, 300);
    plan(lookBy ? 2 : 3);
    await call("end", "Say how the scan ended", "security_finish", { summary: "Nothing in it lets someone in; one small problem with the footer's links." }, 200);
    await stream((d) => sink.text(d, `${t}-z`), "Nothing in it lets someone in. One small problem: the footer's links open other sites without rel=noopener.", signal, 20);
  } else if (pr) {
    await read("f0", "src/tides.js", 1200);
    plan(lookBy ? 2 : 3);
    const summary = "It lets nobody do anything they couldn't before: nothing worth acting on.";
    await call("end", "Say how the scan ended", "security_finish", { summary }, 200);
    await stream((d) => sink.text(d, `${t}-z`), summary, signal, 20);
  } else if (name === "#42" || name === "#35") {
    const real42 = name === "#42";
    await read("f0", real42 ? "src/alerts/list.ts" : "src/alerts/AlertCard.tsx", 1400);
    plan(1);
    if (real42)
      await call("f1", "Report a problem: Alerts read without the harbour", "security_report_finding", { title: "Alerts read without the harbour", severity: "medium", file: "src/alerts/list.ts", line: 17, area: "Saved alerts", lead: "Anyone signed in sees and edits every harbour's alerts, not only their own harbour's.", wrong: "`listAlerts` in src/alerts/list.ts reads every alert and never filters by the signed-in person's harbour; the edit page trusts that list. #131 fixes it, and brings a SQL hole of its own.", where: [{ file: "src/alerts/list.ts", start: 16, lines: ["export async function listAlerts(user: User) {", "  return db.all(\"SELECT * FROM alerts\");"], hit: [17] }], who: "Anyone with an account: a harbour master of another harbour.", gets: "Every harbour's alerts, and the power to change them.", ...partsOf("Alerts read without the harbour") }, 300);
    else await call("f1", "Report a problem: Alert text drawn without escaping", "security_report_finding", alertCard, 300);
    const summary = real42 ? "It's real, and it is about access, not display: the alert list is read without the harbour, so anyone signed in sees and edits every harbour's alerts." : "It's real: an alert's note is drawn as HTML, though only a signed-in harbour master can write one.";
    await call("end", "Say how the scan ended", "security_finish", { summary, verdict: "real", severity: real42 ? "medium" : "low" }, 200);
    await stream((d) => sink.text(d, `${t}-z`), summary, signal, 20);
  } else {
    await read("f0", "src/tides.js", 1000);
    plan(1);
    const summary = "It isn't a security problem: nothing it describes lets someone reach what isn't theirs.";
    await call("end", "Say how the scan ended", "security_finish", { summary, verdict: "not-real" }, 200);
    await stream((d) => sink.text(d, `${t}-z`), summary, signal, 20);
  }
  sink.usage({ inputTokens: 6200, outputTokens: 700, cacheReadTokens: 3100, costUsd: 0, contextTokens: 14000, contextWindow: 200000 });
}
