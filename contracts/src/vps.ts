/*
  A server of the person's own added with its address, username and password, with no terminal ("I have a VPS" in Add a computer).

  The password signs in once, over the person's own ssh program, to put a key of Liner Code's own there; it is never written
  down, never on a command line or in an environment, and is forgotten once the key works. From then on the server is an
  environment for sessions (computers.ts) and a server for bots (servers.ts) as any other, reached with that key and with known
  hosts of Liner Code's own: the person's ~/.ssh is neither read nor written for it.

  Nothing is sent to a server before the person said that its fingerprint is theirs (vps.look, then vps.start with its lookId).
*/

/** What stopped a look at an address, a run, or making it safer. The form shows `reach`, `password` and `listed` under a box of its own; the app words each kind (ui/src/app/settings/vps-words.ts), `message` is the engine's plain sentence for what is no kind of its own. */
export type VpsProblemKind =
  /** Not an address, or not a username, that ssh can be given. */
  | "address"
  | "user"
  /** Nothing answered there. */
  | "reach"
  /** The server is in the list already; `message` holds its name. */
  | "listed"
  /** Its fingerprint isn't the one the person said yes to before. */
  | "changed"
  /** The server didn't take the password. */
  | "password"
  /** It didn't take the password for root, which many servers never do, however right it is: another username, or the pasted line. */
  | "root-password"
  /** It takes no passwords at all, only keys. */
  | "keys-only"
  /** It wants its password changed before it lets anyone work. */
  | "expired"
  /** It didn't take Liner Code's key, on the way with the pasted line. */
  | "key"
  /** The connection dropped halfway: Try again goes on from there. */
  | "dropped"
  | "other";
export type VpsProblem = { kind: VpsProblemKind; message: string; /** A line to paste in the provider's web console, where only the person can put it right. */ command?: string };

/** What answered at an address. `known`: the person said yes to this very fingerprint before, so it isn't asked again. Kept ten minutes. */
export type VpsLook = { lookId: string; address: string; user: string; fingerprint: string; known: boolean };

export const VPS_STEPS = ["signin", "key", "ready", "install", "stay", "hello"] as const;
export type VpsStepKey = (typeof VPS_STEPS)[number];
export type VpsStep = { key: VpsStepKey; state: "waiting" | "working" | "done" | "failed" };

/** The answer a model gave from the server, or why there is none though the server itself is ready. */
export type VpsHello = { text: string; /** The model that answered, as the app names it, and its id for its mark. */ model: string; label: string } | { none: "no-model" | "failed"; why?: string };

/**
  Make it safer: password sign-in off, and the updates that wait put in, with a restart where they need one.
  `ask`: offered. `keys`: password sign-in goes off, with an undo on the server that runs by itself unless Liner Code's key was
  seen to work after it. `updates`, `restart`: under way. `done`: `updates` were put in, `restarted` if it had to. `failed`: `problem`; `keysOnly` says whether
  password sign-in is off all the same.
*/
export type VpsSafer = {
  at: "ask" | "keys" | "updates" | "restart" | "done" | "failed";
  /** Password sign-in is off, seen to be. In `ask` too, where it was off before anyone pressed. */
  keysOnly?: boolean;
  /** With `failed`: it went off, wasn't proven, and couldn't be put back at once: the server does that by itself within minutes. */
  returning?: true;
  /** With `failed`: whether it is on or off there couldn't be seen, as the server doesn't answer. */
  unsure?: true;
  /** Its own settings still let certain accounts sign in with a password (a Match block), which was left as it is. */
  exceptions?: true;
  /** How many updates wait, or were put in. Unset: the server has no apt, so only password sign-in is offered. */
  updates?: number;
  restarted?: boolean;
  /** The updates are in and some take hold only after a restart, which was left out as something worked there. */
  restartOwed?: true;
  problem?: VpsProblem;
};

/** What the ready screen shows. */
export type VpsReady = {
  /** Its two entries in the lists. */
  computerId: string;
  serverId: string;
  /** "Ubuntu 24.04", its cores and its memory in bytes. */
  system: string;
  cores?: number;
  memory?: number;
  /** How many sessions, and how many bots, its memory holds at work at once. Unset: it can't tell. */
  sessions?: number;
  bots?: number;
  hello: VpsHello;
  /** Unset: Liner Code has no right there to change the system, so it isn't offered. */
  safer?: VpsSafer;
};

/** One run. It ends with `ready` or `problem`; kept while the app runs an hour after it ends. Never holds the password. */
export type VpsRun = {
  id: string;
  address: string;
  user: string;
  way: "password" | "key";
  steps: VpsStep[];
  /** Agents work there as the person's own account, as none could be made for them. Said once `ready` is done. */
  ownAccount?: true;
  problem?: VpsProblem;
  /** Trying again needs the password anew (vps.again's `password`): it stopped before the key worked. */
  needsPassword?: true;
  ready?: VpsReady;
};
