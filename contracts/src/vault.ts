/*
  Vault (Settings › Vault): the secrets a person gives Liner Code for the commands its sessions run, by name. What crosses to the
  app is here, and it is names and facts only: no type in this file can carry a value back. A value goes one way, into the engine
  (vault.add, vault.replace, vault.answer), which keeps it sealed (engine/src/vault-box.ts) and hides it wherever Liner Code shows
  or saves text (engine/src/vault-hide.ts). The API keys and service keys kept in their own places show beside them (VaultKeyRow),
  each opening the place it is set in.

  The small rules both sides share are here too: which names a secret may have, how a hidden value reads, and what text has the
  shape of a real key (keysIn), for the catch in the message box.
*/

/** Before an agent gets it: never asks, the first time each project and bot would get it, or every time. */
export type VaultAskFirst = "never" | "first" | "each";

/** Who a use was for, and when: the last few of each secret are kept, on this computer only. */
export type VaultUse = { at: number; threadId: string; /** The session's title then, for one deleted since. */ title: string; botId?: string; /** The app that started the session, by its name. */ app?: string; /** You pressed yes for it, that once. */ once?: true };

/** A secret as the app is told of it. There is no field for its value, on purpose. */
export type VaultEntry = {
  id: string;
  /** The variable it goes in as: STRIPE_TEST_KEY. */
  name: string;
  /** What it is for, in the person's words. Agents that may use it are told it beside the name. */
  note?: string;
  /** The projects it may be used in, by id. None: nowhere yet. */
  projects: string[];
  /** The bots whose work may use it there, by id, or every bot. */
  bots: string[] | "all";
  /** The sessions the person starts there may use it. */
  mine: boolean;
  ask: VaultAskFirst;
  createdAt: number;
  replacedAt?: number;
  uses: VaultUse[];
  /** Its value is too short to be hidden in chats (HIDE_MIN). */
  bare?: true;
  /** Why no session gets it: its name, saved by an earlier version, is one a secret can't have any more. It is still hidden. */
  unusable?: string;
};

/** A key that is kept somewhere else in Settings, shown in Vault as a row that opens its place. Never a value, only that it is there. */
export type VaultKeyRow = {
  /** As the engine names it: "anthropic", "endpoint.x", "addon.linear.TOKEN", "scm.linear". */
  id: string;
  label: string;
  kind: "api" | "service";
  /** What it is for, in a few words, and whose it is: "Claude Code", "MCP server · for mcp.linear.app". "goes only to" is said only of a key Liner Code itself sends, to that one address. */
  what: string;
  /**
    When it was last given to a session or sent to its service, and whose session it was (`botId`: that bot's work, `app`: one that app
    started, `you`: one you started; none of them when Liner Code itself sent it). Not there until Liner Code has seen a use: it may have been used before that was noted.
  */
  used?: { at: number; botId?: string; app?: string; you?: true };
  /** The place in Settings that sets it (ui settings/places.ts). */
  place: string;
};

/**
  What keeps the values on this computer: `keychain` (sealed with a key the system's keychain holds, as API keys are), `file`
  (an engine run without the app, from source: sealed, with its key in a file only this account can read), or `off`, when nothing
  can be saved now and `why` says so.
*/
export type VaultKeeper = "keychain" | "file" | "off";

export type VaultView = {
  keeper: VaultKeeper;
  /** Why nothing can be saved or used now, in words, with `keeper` "off". */
  why?: string;
  /** The saved values can't be opened with the key this computer has now. `why` says it, and starting over sets the old file aside. */
  locked?: true;
  entries: VaultEntry[];
  /** The logins Liner Code can fill in the Browser (engine/src/vault-login.ts), by site. */
  logins: VaultLogin[];
  keys: VaultKeyRow[];
};

/** A login as the app is told of it: the site, the user name and who may ask for it. There is no field for its password, on purpose. */
export type VaultLogin = {
  id: string;
  /** The one origin it is filled on: scheme, host and port (https://github.com, http://localhost:5173). */
  origin: string;
  user: string;
  projects: string[];
  bots: string[] | "all";
  mine: boolean;
  createdAt: number;
  /** When its password was last replaced. */
  replacedAt?: number;
  uses: VaultUse[];
};

/** An agent asking for a secret by name (secret_ask), on its card. The agent's own words are `reason`, shown as its words. */
export type SecretAsk = {
  name: string;
  /** It is in Vault, but not for this project and bot yet, or asks first: the card asks for a yes, not a value. */
  have: boolean;
  /** The project it would be allowed for, by its name. */
  project: string;
  /** The bot whose work asks. */
  botId?: string;
  /** Why it needs it, in the agent's words (one line). */
  reason?: string;
  /** How you answered: kept in Vault for this project, or this once. */
  how?: "save" | "once";
  /** Saying yes for good is not offered: a session an app outside started, or a secret set to ask every time. */
  onceOnly?: true;
};

/**
  An agent asking to sign in on the page its session's Browser shows (browser_login), on its card. Every fill has a card of its own:
  there is no yes for good. `logins`: the ones saved for this site that this session may ask for, none when the person has to add one.
*/
export type LoginAsk = {
  origin: string;
  logins: { id: string; user: string }[];
  /** What the page has a field for now: a sign-in in two steps asks for the user name first. */
  part: "both" | "user" | "password";
  project: string;
  botId?: string;
  reason?: string;
  /** The user name of the login you said yes to. */
  as?: string;
};

/**
  The tools Liner Code hands secrets to, by family: those whose commands were seen to have a variable their process was given
  (Claude Code 2.1, Codex 0.179 and OpenCode 2.6 run for real; Hermes read in its code, which keeps a few names such as GH_TOKEN
  from its commands). Any other tool gets none, rather than a promise nobody checked. The Demo runs no commands; it asks, for show.
*/
export const TAKES_SECRETS: readonly string[] = ["claude", "codex", "opencode", "hermes", "demo"];
export const takesSecrets = (provider: string) => TAKES_SECRETS.includes(provider.split(".")[0]);
/**
  Names Hermes reads for itself and keeps from the commands it runs (its own list of model providers' and services' keys): one of
  these in its process could change what it signs in with or bills, and no command would have it. So a Hermes session isn't given them.
*/
const HERMES_OWN = /^(?:(?:GEMINI|GOOGLE|DEEPSEEK|MISTRAL|GROQ|TOGETHER|PERPLEXITY|COHERE|FIREWORKS|XAI|HELICONE|PARALLEL|FIRECRAWL|NOUS|QWEN|DAYTONA|CUSTOM|KIMI|MOONSHOT|MINIMAX|GLM|ZAI|DASHSCOPE)_(?:API_KEY|BASE_URL)|GOOGLE_APPLICATION_CREDENTIALS|GH_TOKEN|GITHUB_APP_\w+|HF_TOKEN|HUGGING_?FACE\w*|VERCEL_(?:OIDC_)?TOKEN|MODAL_TOKEN_\w+)$/;
/** Whether a tool that takes secrets takes one of this name. */
export const takesNamed = (provider: string, name: string) => takesSecrets(provider) && !(provider.split(".")[0] === "hermes" && HERMES_OWN.test(name));

/* ---------------------------------------------------------------- names */

export const VAULT_NAME_MAX = 100;
export const VAULT_NOTE_MAX = 160;
/** Longer than a private key with its whole certificate chain; shorter than what a system takes in an environment. */
export const VAULT_VALUE_MAX = 32 * 1024;
export const VAULT_ENTRIES_MAX = 200;
/** All its values together: each is kept in every way it can be written (engine/src/vault-hide.ts), and made ready again at each change. */
export const VAULT_ALL_MAX = 1024 * 1024;
/** A value shorter than this is not hidden in chats: hiding every "yes" or "3000" would garble the text and protect nothing. */
export const HIDE_MIN = 6;

/** Names a system, a shell, a runtime or a build tool reads for itself: a secret under one would change what every command runs, or how. */
const TAKEN = new Set([
  "PATH", "HOME", "USER", "LOGNAME", "SHELL", "TERM", "PWD", "OLDPWD", "TMPDIR", "TMP", "TEMP", "LANG", "TZ", "DISPLAY", "EDITOR", "VISUAL", "PAGER", "MANPAGER", "LESSOPEN", "LESSCLOSE", "BROWSER",
  "IFS", "ENV", "BASH_ENV", "ZDOTDIR", "PROMPT_COMMAND", "PS1", "PS4", "SHELLOPTS", "BASHOPTS", "CDPATH", "GLOBIGNORE",
  "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "FTP_PROXY", "SSL_CERT_FILE", "SSL_CERT_DIR", "CURL_CA_BUNDLE", "REQUESTS_CA_BUNDLE", "CURL_HOME", "OPENSSL_CONF", "OPENSSL_MODULES",
  "NODE_OPTIONS", "NODE_PATH", "NODE_EXTRA_CA_CERTS", "NODE_TLS_REJECT_UNAUTHORIZED", "PYTHONPATH", "PYTHONSTARTUP", "PYTHONHOME", "PYTHONINSPECT", "PYTHONBREAKPOINT", "PYTHONUSERBASE", "PYTHONWARNINGS", "PYTHONEXECUTABLE",
  "RUBYOPT", "RUBYLIB", "PERL5OPT", "PERL5LIB", "PERL5DB", "PERLLIB", "LUA_INIT", "LUA_PATH", "LUA_CPATH", "JAVA_TOOL_OPTIONS", "JDK_JAVA_OPTIONS", "_JAVA_OPTIONS", "JAVA_HOME", "CLASSPATH", "MAVEN_OPTS", "MAVEN_ARGS", "GRADLE_OPTS", "GRADLE_USER_HOME",
  "CC", "CXX", "LD", "AR", "CFLAGS", "LDFLAGS", "MAKEFLAGS", "MFLAGS", "GOFLAGS", "GOPROXY", "GOPATH", "CGO_CFLAGS", "CGO_LDFLAGS", "RUSTC", "RUSTFLAGS", "RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER", "CARGO_HOME", "CARGO_BUILD_RUSTC", "CARGO_BUILD_RUSTC_WRAPPER",
  "KUBECONFIG", "DOCKER_HOST", "DOCKER_CONFIG", "AWS_CONFIG_FILE", "AWS_SHARED_CREDENTIALS_FILE", "AWS_ENDPOINT_URL", "GH_HOST", "PGSERVICEFILE", "PSQLRC", "WGETRC", "RIPGREP_CONFIG_PATH", "SSLKEYLOGFILE", "GCONV_PATH", "VIMINIT", "PHPRC",
  "GEM_HOME", "GEM_PATH", "BUNDLE_GEMFILE", "YARN_RC_FILENAME", "BUN_INSTALL", "DENO_DIR", "GOPRIVATE", "NODE_REPL_EXTERNAL_MODULE", "CLAUDECODE",
  "SSH_AUTH_SOCK", "SSH_ASKPASS", "SSH_ASKPASS_REQUIRE", "SUDO_ASKPASS", "COMSPEC", "PATHEXT", "SYSTEMROOT", "WINDIR", "APPDATA", "LOCALAPPDATA", "USERPROFILE",
]);
const TAKEN_STARTS = ["LD_", "DYLD_", "GIT_", "NPM_CONFIG_", "PIP_", "UV_", "XDG_", "LINER_", "ELECTRON_", "XPC_", "LC_"];
/**
  Names the agent tools that take secrets sign in, run or bill with: one of these in a session would move that. A key of another
  provider (GEMINI_API_KEY, GROQ_API_KEY) isn't one: a person's own app may need it, and only Hermes reads those (HERMES_OWN).
*/
const TOOLS_OWN = new Set(["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "OPENAI_API_KEY", "OPENAI_BASE_URL", "OPENROUTER_API_KEY", "AWS_BEARER_TOKEN_BEDROCK"]);
const TOOLS_START = ["CLAUDE_", "ANTHROPIC_", "CODEX_", "OPENCODE_", "HERMES_"];

/** Why a secret can't have this name, as a sentence for the person; undefined when it can. */
export function vaultNameProblem(name: string): string | undefined {
  if (!name) return "Give it a name, like STRIPE_TEST_KEY.";
  if (name.length > VAULT_NAME_MAX) return `A name is at most ${VAULT_NAME_MAX} characters.`;
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) return "Use capital letters, numbers and _, starting with a letter: STRIPE_TEST_KEY.";
  if (TOOLS_OWN.has(name) || TOOLS_START.some((s) => name.startsWith(s))) return `The agent tools read ${name} themselves, so it could change what they sign in with or bill. Use another name, like APP_${name}. A key for the tools goes in Agent tools.`;
  if (TAKEN.has(name) || TAKEN_STARTS.some((s) => name.startsWith(s))) return `${name} already means something to the system or to the programs a command runs. Use another name.`;
  return undefined;
}

/** What was typed, made into a name: "stripe test key" becomes STRIPE_TEST_KEY. */
export const toVaultName = (typed: string) => typed.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^[_0-9]+/, "").slice(0, VAULT_NAME_MAX);

/* ---------------------------------------------------------------- logins */

export const VAULT_LOGINS_MAX = 200;
export const VAULT_USER_MAX = 200;
export const VAULT_PASSWORD_MAX = 1024;

/**
  The one origin a typed site address names: github.com, https://github.com/login, localhost:5173 or 5173. https everywhere, or http on
  this computer for a project of the person's own. The Browser shows 127.0.0.1 and [::1] as localhost, so they are kept as that.
*/
export function loginOrigin(typed: string): { origin: string } | { problem: string } {
  const t = typed.trim();
  if (!t) return { problem: "Type the site's address, like github.com or localhost:5173." };
  const bad = { problem: "That isn't a site's address. Type it like github.com or localhost:5173." };
  const local = /^(?:localhost|127\.0\.0\.1|\[::1\])(?=[:/?#]|$)/i;
  let u: URL;
  try {
    u = new URL(/^\d{2,5}$/.test(t) ? `http://localhost:${t}` : /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `${local.test(t) ? "http" : "https"}://${t}`);
  } catch {
    return bad;
  }
  if (u.username || u.password) return { problem: "Leave the user name and password out of the address: they have fields of their own." };
  const here = u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
  if (here) u.hostname = "localhost";
  if (u.protocol === "http:" && !here) return { problem: "Only a site on https, or one on this computer (localhost): anyone between you and a plain http site could read the password." };
  if ((u.protocol !== "https:" && u.protocol !== "http:") || (!here && !u.hostname.includes("."))) return bad;
  return { origin: u.origin };
}
/** A site as a row and a card say it: github.com, localhost:5173. The scheme is said only where it isn't what goes without saying. */
export const siteOf = (origin: string) => (/^https:\/\/localhost(?::|$)/.test(origin) ? origin : origin.replace(/^https?:\/\//, ""));
/** A site on this computer: the Browser opens it, and whoever writes its page's code can read what is typed there. */
export const siteHere = (origin: string) => /^http:\/\/localhost(?::|$)/.test(origin);

/**
  Why a password can't be kept, for the person; undefined when it can. Its letters are taken out of everything an agent reads
  through Liner Code, so one too short to look for would be readable, and an ordinary word would be blanked out of every chat.
*/
export function passwordProblem(password: string): string | undefined {
  if (!password.trim()) return "Type or paste its password.";
  if (/[\r\n\0]/.test(password)) return "A password is one line.";
  if (password.length > VAULT_PASSWORD_MAX) return `That password is too long: ${VAULT_PASSWORD_MAX} characters at most.`;
  if (password.trim().length < HIDE_MIN) return `Shorter than ${HIDE_MIN} characters, so Liner Code couldn't hide it from agents. Use a longer one for this account.`;
  if (/^[A-Za-z]?[a-z]{5,10}$|^[A-Z]{6,11}$/.test(password.trim())) return "An ordinary word, which Liner Code would have to blank out of every chat to hide it. Use another password for this account.";
  return undefined;
}

/** A password made up at random: 20 letters and digits, none that reads as another, with at least one of each kind. Offered as a login is added, since an agent can try the ones people pick. */
export function madeUpPassword(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const all = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (;;) {
    // Bytes past the last whole round of the alphabet are left out, so no letter comes more often than another.
    const s = [...random(64)].filter((b) => b < 256 - (256 % all.length)).map((b) => all[b % all.length]).slice(0, 20).join("");
    if (s.length === 20 && /[a-z]/.test(s) && /[A-Z]/.test(s) && /[2-9]/.test(s)) return s;
  }
}

/* ---------------------------------------------------------------- how a hidden value reads */

/** Four dots and the name, in place of the value: plain text, so it reads the same on screen, copied and in an export. */
export const HIDDEN_DOTS = "••••";
export const hiddenAs = (name: string) => `${HIDDEN_DOTS} ${name}`;

/* ---------------------------------------------------------------- the shape of a key */

/** A key found in text: where it is, what it looks like, and the name it could be saved under. */
export type KeyFound = { from: number; to: number; what: string; name: string };

type Shape = { what: string; name: string; re: RegExp; /** The part that is the key, when the pattern holds more. */ part?: number; /** The part looked at for a stand-in, when it isn't the whole key (an address's password). */ stand?: number; /** A last look at the match. */ ok?: (m: RegExpExecArray) => boolean };

/** Before a key and after it: not in the middle of a longer word. A _ or a - may stand there, as emphasis in Markdown does. */
const B = String.raw`(?<![A-Za-z0-9])`;
const E = String.raw`(?![A-Za-z0-9])`;
const shape = (what: string, name: string, body: string, ok?: Shape["ok"]): Shape => ({ what, name, re: new RegExp(`${B}${body}${E}`, "g"), ...(ok ? { ok } : {}) });

const count = (s: string, re: RegExp) => s.match(re)?.length ?? 0;
/** Words, versions or short numbers with - _ . or / between them (my-cache-key-for-week-2, uploads/2026/12), which a name or a path has and a random key hasn't. */
export function wordy(s: string): boolean {
  const parts = s.split(/[-_./]+/).filter(Boolean);
  return parts.length > 2 && parts.every((p) => /^[a-z]{1,16}\d{0,4}$/i.test(p) || /^\d{1,4}$/.test(p));
}
/** A path rather than a key: something between its slashes, and no part that mixes capitals, small letters and digits as a random one does. */
const pathy = (s: string) => /[^/]\/[^/]/.test(s) && !s.split("/").some((p) => /[a-z]/.test(p) && /[A-Z]/.test(p) && /[0-9]/.test(p) && !/\.\w{1,5}$/.test(p));
/** A value that looks made at random: letters and digits well mixed, or a long run of hex. Asked only of what a name already calls a secret. */
const random = (s: string) => {
  const digits = count(s, /[0-9]/g);
  if (/^[0-9a-f]{32,}$/i.test(s)) return digits > 2 && digits < s.length;
  return digits >= 2 && /[a-z]/i.test(s) && !wordy(s) && !pathy(s);
};
/** The whole name a match's first part ends, read back from it: aws_secret_access_key from its key. */
const nameBefore = (m: RegExpExecArray) => /[A-Za-z][A-Za-z0-9_-]*$/.exec(m.input.slice(Math.max(0, m.index - 60), m.index + m[1].length))?.[0] ?? m[1];
/** What a sign-in token says it is for: a service's public one (Supabase's anon key) is meant to be in a web page. */
const publicToken = (jwt: string) => {
  try {
    const role = (JSON.parse(atob(jwt.split(".")[1].replaceAll("-", "+").replaceAll("_", "/"))) as { role?: unknown }).role;
    return role === "anon" || role === "public";
  } catch {
    return false;
  }
};

/**
  Keys by the marks their makers put on them: a prefix and a length, never randomness alone, which a git hash, a session id or a
  checksum has too. What a maker calls publishable (pk_live_, a site key, a Google Analytics id) isn't here: it is meant to be seen.
*/
const SHAPES: Shape[] = [
  shape("a Stripe key", "STRIPE_LIVE_KEY", "(?:sk|rk)_live_[A-Za-z0-9]{16,}"),
  shape("a Stripe test key", "STRIPE_TEST_KEY", "(?:sk|rk)_test_[A-Za-z0-9]{16,}"),
  { what: "a webhook secret", name: "WEBHOOK_SECRET", re: new RegExp(`${B}whsec_[A-Za-z0-9+/]{24,}={0,2}`, "g") },
  shape("an ElevenLabs key", "ELEVENLABS_KEY", "sk_[0-9a-f]{48}"),
  shape("an Anthropic key", "APP_ANTHROPIC_KEY", "sk-ant-[a-z0-9]{2,12}-[A-Za-z0-9_-]{40,}"),
  shape("an OpenRouter key", "OPENROUTER_KEY", "sk-or-v1-[0-9a-f]{40,}"),
  shape("an OpenAI key", "OPENAI_KEY", "sk-(?:proj|svcacct|admin|None)-[A-Za-z0-9_-]{32,}"),
  shape("a Kimi key", "KIMI_KEY", "sk-kimi-[A-Za-z0-9]{32,}"),
  shape("a Langfuse key", "LANGFUSE_KEY", "sk-lf-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"),
  // The older OpenAI shape, which DeepSeek, Moonshot and others copied: the prefix, one unbroken run, letters and digits both.
  shape("an API key", "API_KEY", "sk-[A-Za-z0-9]{32,64}", (m) => /[0-9]/.test(m[0]) && /[a-z]/i.test(m[0].slice(3))),
  shape("a GitHub token", "GITHUB_TOKEN", "gh[pousr]_[A-Za-z0-9]{36,}"),
  shape("a GitHub token", "GITHUB_TOKEN", "github_pat_[A-Za-z0-9]{20,}_[A-Za-z0-9]{40,}"),
  shape("a GitLab token", "GITLAB_TOKEN", "gl(?:pat|dt|rt|cbt|ptt|agent)-[A-Za-z0-9_-]{20,}"),
  shape("a Slack token", "SLACK_TOKEN", "(?:xox[abeoprs]|xapp)-[0-9A-Za-z-]{24,}", (m) => /[0-9]{6,}/.test(m[0])),
  { what: "a Slack webhook", name: "SLACK_WEBHOOK_URL", re: /https:\/\/hooks\.slack\.com\/(?:services|workflows|triggers)\/[A-Za-z0-9/_-]{30,}/g },
  { what: "a Discord webhook", name: "DISCORD_WEBHOOK_URL", re: /https:\/\/(?:\w{1,20}\.)?discord(?:app)?\.com\/api\/webhooks\/\d{15,}\/[A-Za-z0-9_-]{50,}/g },
  shape("a Discord bot token", "DISCORD_BOT_TOKEN", "[MNO][A-Za-z0-9_-]{23,27}\\.[A-Za-z0-9_-]{6}\\.[A-Za-z0-9_-]{27,}"),
  shape("an AWS access key", "AWS_ACCESS_KEY_ID", "(?:AKIA|ASIA)[A-Z2-7]{16}"),
  shape("a Google API key", "GOOGLE_KEY", "AIza[0-9A-Za-z_-]{35}"),
  shape("a Google client secret", "GOOGLE_CLIENT_SECRET", "GOCSPX-[0-9A-Za-z_-]{24,}"),
  shape("a Google sign-in token", "GOOGLE_TOKEN", "ya29\\.[0-9A-Za-z_-]{40,}"),
  shape("an npm token", "NPM_TOKEN", "npm_[A-Za-z0-9]{36}"),
  shape("a PyPI token", "PYPI_TOKEN", "pypi-[A-Za-z0-9_-]{60,}"),
  shape("a SendGrid key", "SENDGRID_KEY", "SG\\.[A-Za-z0-9_-]{20,24}\\.[A-Za-z0-9_-]{40,50}"),
  shape("a Resend key", "RESEND_KEY", "re_[A-Za-z0-9]{6,12}_[A-Za-z0-9]{20,}"),
  shape("a Linear key", "LINEAR_KEY", "lin_(?:api|oauth)_[A-Za-z0-9]{32,}"),
  shape("a Notion key", "NOTION_KEY", "(?:ntn_[A-Za-z0-9]{40,}|secret_[A-Za-z0-9]{43})"),
  shape("a Figma token", "FIGMA_TOKEN", "figd_[A-Za-z0-9_-]{36,}"),
  shape("a Supabase key", "SUPABASE_KEY", "(?:sbp_[0-9a-f]{40}|sb_secret_[A-Za-z0-9_-]{20,})"),
  shape("a DigitalOcean token", "DIGITALOCEAN_TOKEN", "do[opr]_v1_[0-9a-f]{64}"),
  shape("a Hugging Face token", "HF_TOKEN", "hf_[A-Za-z0-9]{30,}"),
  shape("a Groq key", "GROQ_KEY", "gsk_[A-Za-z0-9]{40,}"),
  shape("an xAI key", "XAI_KEY", "xai-[A-Za-z0-9]{60,}"),
  shape("a Cerebras key", "CEREBRAS_KEY", "csk-[a-z0-9]{40,}"),
  shape("a Fireworks key", "FIREWORKS_KEY", "fw_[A-Za-z0-9]{22,}", (m) => /[0-9]/.test(m[0])),
  shape("a Tavily key", "TAVILY_KEY", "tvly-(?:dev-|prod-)?[A-Za-z0-9_-]{28,}"),
  shape("a Replicate token", "REPLICATE_TOKEN", "r8_[A-Za-z0-9]{36,}"),
  shape("a Perplexity key", "PERPLEXITY_KEY", "pplx-[A-Za-z0-9]{40,}"),
  shape("a Shopify token", "SHOPIFY_TOKEN", "shp(?:at|ca|pa|ss)_[0-9a-fA-F]{32}"),
  shape("a Square token", "SQUARE_TOKEN", "(?:EAAA[A-Za-z0-9_-]{56,}|sq0(?:atp|csp)-[A-Za-z0-9_-]{22,})"),
  shape("a Twilio key", "TWILIO_KEY", "SK[0-9a-f]{32}"),
  // key- and an md5 is also how caches name their entries: only where the message says whose it is.
  shape("a Mailgun key", "MAILGUN_KEY", "key-[0-9a-f]{32}", (m) => /mailgun/i.test(m.input)),
  shape("a Databricks token", "DATABRICKS_TOKEN", "dapi[0-9a-f]{32}"),
  shape("a Docker token", "DOCKER_TOKEN", "dckr_[a-z]{3}_[A-Za-z0-9_-]{24,}"),
  shape("a Sentry token", "SENTRY_TOKEN", "sntry[su]_[A-Za-z0-9_+/=-]{40,}"),
  shape("a Grafana token", "GRAFANA_TOKEN", "gls?a_[A-Za-z0-9]{32}_[0-9a-f]{8}"),
  shape("a New Relic key", "NEW_RELIC_KEY", "NRAK-[A-Z0-9]{27}"),
  shape("an Atlassian token", "ATLASSIAN_TOKEN", "ATATT3x[A-Za-z0-9_=-]{60,}"),
  shape("a Postman key", "POSTMAN_KEY", "PMAK-[0-9a-f]{24}-[0-9a-f]{34}"),
  shape("a HashiCorp Vault token", "HASHICORP_VAULT_TOKEN", "hv[sb]\\.[A-Za-z0-9_-]{24,}"),
  shape("a Terraform token", "TERRAFORM_TOKEN", "[A-Za-z0-9]{14}\\.atlasv1\\.[A-Za-z0-9_-]{60,}"),
  shape("a Vercel token", "VERCEL_TOKEN", "vc[pkrai]_[A-Za-z0-9]{24,}"),
  shape("a Telegram bot token", "TELEGRAM_BOT_TOKEN", "\\d{8,10}:AA[A-Za-z0-9_-]{32,34}"),
  shape("an age key", "AGE_KEY", "AGE-SECRET-KEY-1[0-9A-Z]{50,}"),
  // A sign-in token whose two first parts both open as JSON ("eyJ" is `{"` in base64).
  shape("a sign-in token", "ACCESS_TOKEN", "eyJ[A-Za-z0-9_-]{10,}\\.eyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{20,}", (m) => !publicToken(m[0])),
  // An address with a password in it, to somewhere that isn't this computer. The whole address is what a program reads.
  {
    what: "an address with a password in it",
    name: "DATABASE_URL",
    stand: 2,
    re: /(?<![A-Za-z0-9_-])[a-z][a-z0-9+.-]{1,20}:\/\/([^\s:/@"'`<>]{0,80}):([^\s/@"'`<>]{6,200})@([^\s/:"'`<>?]{1,200})(?::\d+)?[^\s"'`<>)\]]*/g,
    ok: (m) => !PLACEHOLDER_WORD.test(m[2]) && !/^\$|^%|^\{|^\[/.test(m[2]) && !/^(?:localhost$|127\.|0\.0\.0\.0|host$|hostname$)|(?:^|\.)example(?:\.(?:com|org|net))?$/.test(m[3]),
  },
  { what: "a sign-in token", name: "ACCESS_TOKEN", part: 1, re: /(?<![A-Za-z0-9])[Bb]earer[ \t]+([A-Za-z0-9._~+/=-]{20,})(?![A-Za-z0-9._~+/=(<-])/g, ok: (m) => random(m[1]) && !(m[1].startsWith("eyJ") && publicToken(m[1])) },
  // A name that says it is a secret, given a long value that looks made at random: AWS_SECRET_ACCESS_KEY=wJalr…, api_key: …, AccountKey=…
  // Found by the name's end, and the rest of the name read back from there (nameBefore), so a long run of letters is gone through once.
  {
    what: "a secret",
    name: "",
    part: 2,
    re: /(key|token|secret|password|passwd|pwd)["']?[ \t]{0,20}[=:][ \t]{0,20}["']?([A-Za-z0-9+/_=.~-]{20,})(?![A-Za-z0-9+/_=.~(<-])/gi,
    ok: (m) => {
      const name = nameBefore(m);
      return (
        random(m[2]) &&
        !(m[2].startsWith("eyJ") && publicToken(m[2])) &&
        // Code that names where the key is: process.env.STRIPE_KEY_2, config.keys.v2Primary.
        !/^(?:[A-Za-z_]\w*\.)+[A-Za-z_]\w*$/.test(m[2].replace(/=+$/, "")) &&
        !/^[./~]|\/\/|\.(?:json|pem|pub|ts|tsx|js|py|key|txt|ya?ml|crt|png|jpe?g|svg|webp)$/i.test(m[2]) &&
        !/public|publishable|(?:^|[_-])(?:site|anon|cache|sort|query|primary|foreign|partition|idempotency|object|route)[_-]|(?:cache|query|sort|primary|foreign|partition|idempotency|site|anon)key$/i.test(name) &&
        // A name in small letters is also how code names a variable: its value has to look the part more plainly.
        (/^[A-Z0-9_]+$/.test(name) || count(m[2], /[0-9]/g) >= 3)
      );
    },
  },
];

const PLACEHOLDER_WORD = /^(?:pass(?:word)?|secret|changeme|change_me|postgres|root|admin|user|mypassword|yourpassword|your[-_]?password|example|x+|\*+|\.+|test(?:test)?|password\d{0,3})$/i;
/** Keys the makers print in their own docs, which are in a thousand README files and open nothing. In two parts where a code host would take one for real and refuse the push. */
const PRINTED = ["sk_" + "test_4eC39HqLyjWDarjtT1zdp7dc", "sk_" + "test_BQokikJOvBiI2HlWgH4olfQ2", "AKIAIOSFODNN7EXAMPLE", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", "SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c"];

/**
  Whether a match is only a stand-in: a docs' own key, "your-key-here", a row of x or dots, or a body with hardly any
  different characters or straight up the alphabet, as someone types to fill the space.
*/
function standIn(key: string): boolean {
  if (PRINTED.some((p) => key.includes(p))) return true;
  if (/example|your[-_ ]?|placeholder|dummy|sample|redacted|changeme|insert|replace|x{5,}|\*{3,}|•|…|\.{3}|<|>|(.)\1{6,}/i.test(key)) return true;
  if (/abcdefghij|bcdefghijk|0123456789|1234567890|9876543210/i.test(key)) return true;
  const body = key.replace(/^[A-Za-z]+[-_][a-z]*[-_]?/, "");
  return body.length >= 16 && new Set(body).size < 8;
}

/**
  Private keys, found by going from one ----- to the next, so a text of nothing but BEGIN lines costs no more than any other. One whose
  END line was left out goes as far as its lines do.
*/
function privateKeys(text: string): KeyFound[] {
  const out: KeyFound[] = [];
  const begin = /-----BEGIN (?:[A-Z0-9]{1,20} ){0,4}PRIVATE KEY(?: BLOCK)?-----/y;
  for (let at = text.indexOf("-----BEGIN "); at >= 0; at = text.indexOf("-----BEGIN ", at)) {
    begin.lastIndex = at;
    const head = begin.exec(text)?.[0];
    if (!head) {
      at += 11;
      continue;
    }
    const body = at + head.length;
    const next = text.indexOf("-----", body);
    let to = next < 0 ? text.length : next;
    if (next >= 0 && text.startsWith("-----END ", next)) {
      const end = text.indexOf("-----", next + 9);
      if (end >= 0 && end - next < 80) to = end + 5;
    } else {
      // Only what can be a key's lines: base64, a header or two, and line ends as they are or as JSON writes them.
      const run = /(?:[A-Za-z0-9+/=]{16,}|[A-Za-z0-9-]{2,24}: [^\r\n]{0,120}|[A-Za-z0-9+/=]{1,15}(?=[\s"'\\]|$)|\\[nr]|[\s])*/y;
      run.lastIndex = body;
      to = Math.min(to, body + (run.exec(text.slice(0, Math.min(to, body + 16_384)))?.[0].trimEnd().length ?? 0));
    }
    const inside = text.slice(body, Math.min(to, body + 4096));
    if (count(inside, /[A-Za-z0-9+/]/g) >= 40 && !/x{5,}|\.{3}|…|your|redacted/i.test(inside.slice(0, 400))) out.push({ from: at, to, what: "a private key", name: nameFor(text, at, "PRIVATE_KEY") });
    at = Math.max(to, body);
  }
  return out;
}

/**
  The keys in a text, in their order, never overlapping: what the message box catches before it is sent. Goes by the makers'
  marks (SHAPES), so a hash, an id or a key from someone's docs raises no alarm, and a key with no mark of its own isn't found.
*/
export function keysIn(text: string): KeyFound[] {
  if (text.length < 16) return [];
  const found = privateKeys(text);
  const taken = (from: number, to: number) => found.some((f) => from < f.to && to > f.from);
  for (const s of SHAPES) {
    s.re.lastIndex = 0;
    for (let m = s.re.exec(text); m; m = s.re.exec(text)) {
      if (!m[0]) {
        s.re.lastIndex++;
        continue;
      }
      const key = s.part ? m[s.part] : m[0];
      if (standIn(s.stand ? m[s.stand] : key) || (s.ok && !s.ok(m))) continue;
      const from = s.part ? m.index + m[0].lastIndexOf(key) : m.index;
      const to = from + key.length;
      if (!taken(from, to)) found.push({ from, to, what: s.what, name: nameFor(text, from, s.part === 2 ? named(nameBefore(m)) : s.name) });
      // More than anyone writes: what is found holds the message all the same.
      if (found.length >= 100) return found.sort((a, b) => a.from - b.from);
    }
  }
  return found.sort((a, b) => a.from - b.from);
}

/** A name as code or a file writes it, as a variable's: aws_secret_access_key, accountKey. */
const named = (n: string) => toVaultName(n.replace(/([a-z0-9])([A-Z])/g, "$1_$2"));

/** The name a found key is offered under: the one it was given in the text (NAME=key), if a secret may have it, else its maker's. */
function nameFor(text: string, from: number, usual: string): string {
  const given = /(?:^|[^A-Za-z0-9_])([A-Z][A-Z0-9_]{2,60})["']?[ \t]*[=:][ \t]*["']?$/.exec(text.slice(Math.max(0, from - 80), from))?.[1];
  for (const n of [given, usual]) if (n && !vaultNameProblem(n)) return n;
  return usual && !vaultNameProblem(`APP_${usual}`) ? `APP_${usual}` : "SECRET_KEY";
}

/** The text with each found key taken out, and each value in `known`, for what is kept while it waits (a draft saved for the next start). */
export function withoutKeys(text: string, by = "[key taken out]", known: Iterable<string> = []): string {
  let out = "";
  let at = 0;
  for (const k of keysIn(text)) {
    out += text.slice(at, k.from) + by;
    at = k.to;
  }
  out += text.slice(at);
  for (const v of known) if (v) out = out.split(v).join(by);
  return out;
}
