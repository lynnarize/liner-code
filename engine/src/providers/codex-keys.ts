/*
  Codex's own sandbox, told which places hold keys. Codex runs a command it judges read-only inside its sandbox without asking,
  and on a Mac that sandbox reads the whole disk, so `cat ~/.ssh/id_rsa` never came to Liner Code as a step it could judge. Codex
  0.173 takes permission profiles (a `[permissions.<id>]` table in its config, chosen per thread and per turn), whose filesystem
  entries can close a place to reading. Liner Code hands it two profiles that read and write as the old sandboxes did, with the
  places Liner Code treats as keys for every tool (acp.ts, CREDENTIAL; risk.ts, namesSecret) closed: Codex's Seatbelt refuses the
  read however the command spells it (a pattern, a cd, a link, a script), and a step Codex then asks to take outside its sandbox
  comes as a card, judged as every tool's is. Full access gets no profile: it reads everything, as you chose.
*/
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import type { Access } from "../../../contracts/src/index.ts";

/** The profiles' ids: one that only reads (Read only, Ask first), one that writes in the project as Codex's workspace-write did. */
export const CODEX_READS = "liner-read";
export const CODEX_WRITES = "liner-write";

/**
  Whether Codex's sandbox here can close a place to reading: a Mac, where it's Seatbelt. Codex on Windows refuses to run a command
  under read restrictions its sandbox can't enforce, and on Linux it walks the disk for each pattern, so both keep the old sandbox.
*/
export const keepsKeys = (platform: NodeJS.Platform = process.platform) => platform === "darwin";

/** The profile a level runs under: none at Full access, which reads everything. */
export const codexProfile = (access: Access) => (access === "full" ? null : access === "read" || access === "ask" ? CODEX_READS : CODEX_WRITES);

/** Folders of keys and sign-ins under home, closed whole (acp.ts, CREDENTIAL and KEY_FOLDERS). */
const KEY_FOLDERS = [".ssh", ".gnupg", ".aws", ".azure", ".kube", ".docker", ".password-store", "Library/Keychains", "Library/Cookies", ".codex/shell_snapshots", ".config/gh", ".config/gcloud", ".config/op", ".config/hub", ".config/github-copilot", ".config/git/credentials"];
/** Files of keys and sign-ins under home: the tools' own sign-ins by their files, not their whole homes, and the shells' histories, where tokens get typed. */
const KEY_FILES = [".netrc", ".npmrc", ".pypirc", ".git-credentials", ".pgpass", ".my.cnf", ".terraformrc", ".codex/auth.json", ".claude.json", ".claude/.credentials.json", ".local/share/opencode/auth.json", ".hermes/auth.json", ".gemini/oauth_creds.json", ".gemini/google_accounts.json", ".gemini/mcp-oauth-tokens.json", ".grok/user-settings.json", ".cursor/cli-config.json", ".liner-headless/keys.json", ".liner-headless/pairing.json", ".zsh_history", ".bash_history", ".sh_history", ".python_history", ".node_repl_history", ".psql_history", ".mysql_history", ".sqlite_history", ".irb_history", ".rediscli_history", ".zhistory", ".lesshst", ".local/share/fish/fish_history"];
/** Liner Code's own keys in its home (acp.ts, linerKey), and Liner Code headless's endpoint keys and pairing where LINER_HOME is its home. And the chats of the person's customers (telegram/customers.ts): a stranger's words, for no agent. And what bots would send in the person's apps, and what those answered (apps-composio/service.ts). And what agy keeps of bots' chats and work, whole (agy-chat.ts). */
const LINER_KEYS = ["outside.json", "dev-token", "surface-keys", "mcp-apps.json", "computers.json", "keys.json", "pairing.json", "headless.json", "vault", "servers", "instabox", "token", "server-keys.json", "telegram-keys.json", "composio-keys.json", "bots/*/telegram", "bots/*/telegram/**", "bots/*/apps.json", "agy", "bots/*/agy", "bots/*/agy/**"];

/** A name in any case, as a pattern: the Mac's disk doesn't tell `.ENV` from `.env`, and Seatbelt matches by letters. */
const anyCase = (s: string) => s.replace(/[a-z]/gi, (c) => `[${c.toLowerCase()}${c.toUpperCase()}]`);
/** Files that hold keys by their name wherever they are: .env files (risk.ts, namesSecret) and key files (acp.ts, CREDENTIAL). */
const KEY_NAMES = `{${[".env", ".env.*", "*.env", ".envrc", "id_rsa*", "id_ed25519*", "id_ecdsa*", "id_dsa*", "*.pem", "*.key", "*.p12", "*.pfx", "*.keychain", "*.keychain-db", "*.kdbx"].map(anyCase).join(",")}}`;
/** What a pattern would read as more than its letters: a name with one of these can't be written into one. */
const SPECIAL = /[[\]{}*?\\!,]/;

/**
  Every name but `name`, as patterns of one path part: one that differs at its first letter, at its second, and so on, one that goes
  on past it, and each shorter start of it. A pattern can't say "not", and this is "not" spelled out a letter at a time.
*/
export function otherNames(name: string) {
  const c = [...name];
  const out = [`[!${c[0]}]*`];
  for (let i = 1; i < c.length; i++) out.push(`${c.slice(0, i).join("")}[!${c[i]}]*`, c.slice(0, i).join(""));
  out.push(`${name}?*`);
  return out;
}

/**
  Where a .env or key file under home is closed, as patterns: everywhere under home but the project. A file of the project's own
  (its .env, a test's .pem) is its work and reads as before; one in another project, or anywhere else under home, is closed.
  The folders on the way down to the project close their own such files and every other folder in them; a project outside home
  leaves all of home closed, and so does one whose path a pattern can't spell, rather than leave a folder open.
*/
export function keyNamesAround(home: string, project: string) {
  const rel = relative(home, project);
  if (rel === "") return [];
  const whole = [`${home}/**/${KEY_NAMES}`];
  if (SPECIAL.test(home)) return [];
  if (rel.startsWith("..") || isAbsolute(rel)) return whole;
  const parts = rel.split(sep);
  if (parts.some((p) => SPECIAL.test(p))) return whole;
  const out: string[] = [];
  let at = home;
  for (const part of parts) {
    out.push(`${at}/${KEY_NAMES}`, ...otherNames(part).map((n) => `${at}/${n}/**/${KEY_NAMES}`));
    at = join(at, part);
  }
  return out;
}

/** A path and where it really leads, when that's somewhere else (a home that's a link): Seatbelt goes by the real one. */
function both(path: string) {
  try {
    const real = realpathSync.native(path);
    return real === path ? [path] : [path, real];
  } catch {
    return [path];
  }
}

/**
  The places closed to reading, as Codex's filesystem entries: the key folders and files under home (and where CODEX_HOME,
  XDG_DATA_HOME and LINER_HOME move theirs), browsers' cookies and saved logins, and .env and key files under home outside the project.
*/
export function keyPlaces(o: { cwd: string; env: NodeJS.ProcessEnv }) {
  const home = o.env.HOME || homedir();
  const homes = both(home);
  const at = (base: string, names: string[]) => names.map((n) => join(base, n));
  const paths = [
    ...homes.flatMap((h) => [...at(h, KEY_FOLDERS), ...at(h, KEY_FILES)]),
    ...(o.env.CODEX_HOME ? [join(o.env.CODEX_HOME, "auth.json")] : []),
    ...(o.env.XDG_DATA_HOME ? [join(o.env.XDG_DATA_HOME, "opencode", "auth.json")] : []),
    ...at(o.env.LINER_HOME || join(home, ".liner-code"), LINER_KEYS),
    // The app's own home and a server's, whichever engine runs this: servers' tokens and the bundles of moves going, a server's token and keys.
    ...homes.flatMap((h) => [".liner-code", ".liner-server"].flatMap((d) => at(join(h, d), LINER_KEYS))),
  ].flatMap(both);
  const project = both(o.cwd).at(-1)!;
  const patterns = homes.flatMap((h) => [`${h}/Library/Application Support/**/{Cookies,Login Data,cookies.sqlite}`, ...keyNamesAround(h, project)]);
  return Object.fromEntries([...new Set([...paths, ...patterns])].map((p) => [p, "deny"]));
}

/**
  The two profiles, as config overrides for the thread (thread/start's `config`). The writing one is Codex's workspace-write
  spelled out: the project writable but for git's own folder and Codex's settings there (Codex keeps those read-only), the
  temporary folders writable, the network off; a profile built on Codex's own `:workspace` drops those carve-outs.
*/
export function codexProfiles(o: { cwd: string; env: NodeJS.ProcessEnv }): Record<string, unknown> {
  const closed = keyPlaces(o);
  return {
    [`permissions.${CODEX_READS}`]: { filesystem: { ":root": "read", ...closed } },
    [`permissions.${CODEX_WRITES}`]: { filesystem: { ":root": "read", ":project_roots": { ".": "write", ".git": "read", ".codex": "read", ".agents": "read" }, ":tmpdir": "write", ":slash_tmp": "write", ...closed } },
  };
}
