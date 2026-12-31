/*
  changed (builder D, for the screens): added the event { type: "instabox"; state } (InstaboxEvent), "instabox.terminal", InstaboxBox.setUp
  and InstaboxBox.working, InstaboxState.signInError (what the sign-in page came to when it didn't work), and `resting` on ServerLink (servers.ts) and SshLink (computers.ts): an Instabox computer nothing uses now,
  whose line is down on purpose, so it is no fault to show. "instabox.state" answers what is known at once; the event follows with the rest.

  changed, round two (builder D): InstaboxBox.late with "instabox.seen", InstaboxProblem.maybe, and `bots` on "instabox.forget" for one that is
  gone. ServerFacts.running (servers.ts) is how many turns really run; `busy` counts those that wait for the person too, as before. A server's
  page says it was opened by the person with `/events?opened=1`, its first time alone (ui/src/app/engine.ts connect); a reconnect says nothing.

  changed, round three (builder D): InstaboxStands `elsewhere`, for one of an account or workspace that isn't the one connected now.

  changed, round four (2026-12-27): InstaboxState.others and "instabox.use", for a computer the person has there already, made on Instabox's own
  page. Such a one can have any size and any idle time: InstaboxBox.spec says what it really has (`size` is unset where it isn't one of ours),
  `idle` how long it waits and `yours` that it wasn't made here. InstaboxRun.there, InstaboxAccount.shared and InstaboxProblem.command.
  Then: InstaboxBox.apart, the problem kinds `taken` and `gone` and `take` on "instabox.finish", for one that runs sessions for another computer;
  `wake` on "instabox.forget" and InstaboxOther.keys, for the keys it was given; a GPU in InstaboxSpec, `endsAt`, and InstaboxOther.staysOn and `private`.

  Instabox (instabox.sh): Linux computers in the cloud on the person's own account there, which Liner Code makes and looks after through
  its API (engine/src/instabox/). One made here, or one they had there and added, is a computer like any other of yours once it is set up: sessions run on it
  (computers.ts) and bots live on it (servers.ts), and an Instabox record says which machine it is, so it can also be woken, put to
  sleep, resized and deleted. Billed by Instabox to the person; Liner Code never pays, buys or changes a plan.

  It pauses when nothing runs, which an account on the free plan can't switch off, and it has no timer to wake itself: something here
  has to. So nothing Liner Code does by itself may keep one awake (no tunnel held open, no poll that counts as use), or it would cost
  the person money while nobody works.
*/

export const INSTABOX_API = "https://api.instabox.sh";
/** Where a key is made, where the account and its bills are, and where one machine's screen is watched. */
export const INSTABOX_KEYS = "https://dashboard.instabox.sh/api-keys";
export const INSTABOX_HOME = "https://dashboard.instabox.sh";
export const INSTABOX_PLANS = "https://dashboard.instabox.sh/billing/plans";
/** What the keychain and runtime.keys know the key by. */
export const INSTABOX_KEY = "instabox";

export type InstaboxTier = "free" | "pro" | "builder" | "team" | "enterprise";
/** The sizes offered here, smallest first; the free plan has the middle one alone. */
export const INSTABOX_SIZES = [
  { id: "small", vcpus: 2, memMiB: 4096 },
  { id: "medium", vcpus: 4, memMiB: 8192 },
  { id: "large", vcpus: 8, memMiB: 16384 },
] as const;
export type InstaboxSize = (typeof INSTABOX_SIZES)[number]["id"];
/** What a computer really has. One made at Instabox's own page can have a size that isn't offered here. */
export type InstaboxSpec = { vcpus: number; memMiB: number; /** Its GPUs, and what they are called there ("l4"). One with any is none of the sizes above, and costs more than its cores and memory say. */ gpus?: number; gpuType?: string };
/** Its list prices in USD (its pricing page, 2026-12-25), for the line under New computer: an hour of one vCPU and of one GiB of memory. What a month really cost is asked of it (InstaboxAccount.month). */
export const INSTABOX_PRICE = { vcpuHour: 0.004, gibHour: 0.00225 } as const;
export const instaboxHour = (size: InstaboxSize | InstaboxSpec) => {
  const s = typeof size === "string" ? INSTABOX_SIZES.find((x) => x.id === size)! : size;
  return s.vcpus * INSTABOX_PRICE.vcpuHour + (s.memMiB / 1024) * INSTABOX_PRICE.gibHour;
};
/** How long it waits with nothing running before it pauses, where it does. */
export const INSTABOX_IDLE_SEC = 1800;

/** The account as last read. `error`: one plain sentence when it couldn't be, with what was known before still here. */
export type InstaboxAccount = {
  /** How it was connected: a pasted key, or its own sign-in page. */
  by: "key" | "signin";
  name?: string;
  tier: InstaboxTier;
  /** It lets a computer stay on. */
  staysOn: boolean;
  sizes: InstaboxSize[];
  /** How many computers it may have, and has. Unset: no limit, or it didn't say. */
  max?: number;
  have?: number;
  /** This month's cost so far, in USD, as Instabox says it; unset on the free plan or where it didn't say. */
  month?: number;
  /** A new account it wants a card from first (it charges nothing for that): only its own page can take one. */
  needsCard?: boolean;
  /** It is a workspace shared with others, whose computers are listed with the person's own: Instabox doesn't say whose is whose. */
  shared?: true;
  at: number;
  error?: string;
};

/**
  How a computer stands: `asleep` paused by itself or by you, `off` stopped, `gone` no longer in the account it was made in. `elsewhere`: it
  belongs to another account than the one connected now, which can't say how it is: `why` says so, and connecting that one again is the way.
*/
export type InstaboxStands = "making" | "awake" | "sleeping" | "asleep" | "waking" | "off" | "gone" | "elsewhere" | "error";
/** One computer there that is in Liner Code's list: made here, or the person's own from before ("instabox.use"). */
export type InstaboxBox = {
  /** Instabox's own id for it (m_…). */
  id: string;
  name: string;
  /** Which of ours it is, or unset for one with another size: `spec` says what every one has. */
  size?: InstaboxSize;
  spec: InstaboxSpec;
  /** It never pauses by itself. */
  staysOn: boolean;
  /** How many seconds it waits with nothing running before it pauses, where Instabox said. For one that stays on: what it waited before, and goes back to. */
  idle?: number;
  /** When Instabox deletes it by itself, as whoever made it set it to. */
  endsAt?: number;
  /** The person made it themselves, so what is on it is theirs from before Liner Code came: Delete takes all of that too. */
  yours?: true;
  stands: InstaboxStands;
  /** Why it can't be used now, in one sentence (a cooldown of the free plan, an error of its own). */
  why?: string;
  /** Until when it can't be woken. */
  until?: number;
  /** What it is here: where your sessions run (Computer.id) and where bots live (BotServer.id). Each is unset until that part is set up. */
  computerId?: string;
  serverId?: string;
  /** Both parts are set up. Unset: a run that stopped left it so, and "instabox.finish" goes on with it. */
  setUp?: true;
  /**
    Your sessions can't run there though it is set up: it runs those of another computer now (`taken`), or it doesn't know this one any more
    (`lost`). "instabox.finish" links it again, with `take` for the first. Bots there aren't touched by it.
  */
  apart?: "taken" | "lost";
  /** A session or a bot works there now, as far as this Mac was last told. */
  working?: true;
  /**
    It turned up by itself: it was asked for, and the run that asked was stopped or lost before Instabox answered. It is in the account and
    billed, so the person has to hear of it. Until "instabox.seen", a press on it, or "instabox.putAway".
  */
  late?: true;
  createdAt: number;
};

/**
  One of the account's computers that isn't in the list here and can be: made on Instabox's own page, or forgotten here. Only read, which wakes
  none. Left out are those nothing of ours runs on (a Mac, Windows), one that runs a job of GitHub's, and one that is being deleted.
*/
export type InstaboxOther = {
  id: string;
  name: string;
  spec: InstaboxSpec;
  stands: InstaboxStands;
  staysOn: boolean;
  /** Only the person can open it, also in a workspace shared with others. */
  private?: true;
  /** InstaboxBox.endsAt. */
  endsAt?: number;
  /** Which of the person's keys, by name, are still on it from when it was in the list here: it slept as it was forgotten. */
  keys?: string[];
  /** Why it can't be used now, in one sentence, and until when, where that is known. Unset: "instabox.use" may be pressed. */
  why?: string;
  until?: number;
};

/** The steps of making one, in the order the pop-up lists them. For one that is there already (InstaboxRun.there) `make` only wakes it. */
export const INSTABOX_STEPS = ["make", "install", "link", "tools"] as const;
export type InstaboxStepKey = (typeof INSTABOX_STEPS)[number];
export type InstaboxStep = { key: InstaboxStepKey; state: "waiting" | "working" | "done" | "failed"; fact?: string };
/**
  Why making one stopped. `account`: the key or the sign-in is no longer good; `card`: the account needs a card first; `limit`: it has as
  many computers as the plan allows, or is out of starts or money; `busy`: Instabox is busy, try again; `package`: this Liner Code
  carries no package to put on it. `boxId` is set where a computer was made all the same, so the person can go on with it or delete it: a
  run that fails never deletes one by itself. `maybe`: it isn't known yet whether one was made; if it was, it comes to the list by itself (`late`).
  `command`: one line the person runs on that computer themselves, which the message asks for. `taken`: it runs sessions for another computer, and nothing
  was changed; "instabox.finish" with `take` ends those there. `gone`: it was deleted at Instabox meanwhile.
*/
export type InstaboxProblem = { kind: "account" | "card" | "limit" | "busy" | "package" | "taken" | "gone" | "other"; message: string; boxId?: string; maybe?: true; command?: string };
/** `there`: the computer was there before this run, which makes none: it is woken and set up ("instabox.use", "instabox.finish"). */
export type InstaboxRun = { id: string; name: string; steps: InstaboxStep[]; boxId?: string; there?: true; done?: true; problem?: InstaboxProblem };

export type InstaboxState = {
  /** Unset until one is connected. */
  account?: InstaboxAccount;
  boxes: InstaboxBox[];
  /** The account's other computers, which can be added here, newest first; empty while none is connected. */
  others: InstaboxOther[];
  /** The run under way, or the last one until it is put away, so a pop-up closed and opened again finds it. */
  run?: InstaboxRun;
  /** Its own sign-in page can be offered: this build has the app's id there (engine/src/instabox/oauth.ts). Without one, a key is the way. */
  signIn: boolean;
  /** Why the last sign-in didn't work, in one sentence, until another begins or an account is connected. */
  signInError?: string;
};

/** Whether bots on it are something Instabox's plan is made for: on the free one it pauses, runs a few hours at a time and nothing there wakes it. They may be tried there all the same. */
export const botsSuit = (a: Pick<InstaboxAccount, "tier"> | undefined) => a !== undefined && a.tier !== "free";

/** Sent whenever the state changes, as "servers" and "computers" are. */
export type InstaboxEvent = { type: "instabox"; state: InstaboxState };

export type InstaboxRpc = {
  "instabox.state": [{ /** Asks Instabox again now; otherwise what was last read. Asking never wakes a computer. */ fresh?: true }, InstaboxState];
  /** Tries the key first, and keeps it only when it is good. null: takes the account away here; its computers stay there and here. */
  "instabox.key": [{ key: string | null }, InstaboxState];
  /** Opens nothing itself: the page to open in the person's browser. It ends in the state: `account`, or `signInError`. */
  "instabox.signIn": [Record<string, never>, { url: string }];
  "instabox.signInCancel": [Record<string, never>, null];
  /** Makes one and sets it up. It costs the person money, so only their own press may call this, once for each. */
  "instabox.make": [{ name: string; size: InstaboxSize; staysOn: boolean; /** As in "servers.add": kept once the computer is up. So in the two below. */ told?: true }, InstaboxRun];
  /**
    Takes one of InstaboxState.others into the list and sets it up as one made here is: woken by this press, Liner Code put on it, linked.
    Nothing is made, so a full plan is no hindrance, and nothing that was on it, nor how it pauses, is changed.
  */
  "instabox.use": [{ id: string; told?: true }, InstaboxRun];
  /** Goes on with one a failed or stopped run left, or links one again (InstaboxBox.apart). `take`: also where it runs another computer's sessions, which end there. */
  "instabox.finish": [{ id: string; take?: true; told?: true }, InstaboxRun];
  /** Stops the run under way. The computer, where one was made, stays in the list. */
  "instabox.stop": [Record<string, never>, null];
  "instabox.putAway": [Record<string, never>, null];
  /** The person opened one that turned up by itself (InstaboxBox.late), so nothing more is said of it. */
  "instabox.seen": [{ id: string }, null];
  "instabox.wake": [{ id: string }, InstaboxBox];
  "instabox.sleep": [{ id: string }, InstaboxBox];
  /** Restarts it, so refused while something works there. */
  "instabox.size": [{ id: string; size: InstaboxSize }, InstaboxBox];
  "instabox.staysOn": [{ id: string; on: boolean }, InstaboxBox];
  /** A page to watch it, or take over: its own viewer's address, good for a short while, or its page in the dashboard where the key can't have one. */
  "instabox.screen": [{ id: string }, { url: string }];
  /**
    For signing in to a tool there, in the person's own Terminal: the ssh command up to and including the destination, already quoted for a
    shell, to be followed by one quoted remote command (`<ssh> '<tool login>'`). It wakes the computer, as this is the person's own press.
    Its certificate is good for a few minutes, so it is asked for as the button is pressed, never kept.
  */
  "instabox.terminal": [{ id: string }, { ssh: string }];
  /**
    Takes it off the lists here. It goes on being in the account, and on being billed. Refused while bots live there, but for one that stands
    `gone`: for each bot of this Mac's that went there (Bot.lives.on is its serverId), `bots` then says what becomes of it, as with
    "servers.forget": its copy here awake again, or deleted. One that was made there (BotServer.bots with no bot of that id here) is asked for the same way
    where this Mac has a backup of it (servers.backups), also of one that isn't `gone` and has no bots any more; without a backup it was only there, and is lost with it. Left out while there are any, it fails with their names and changes nothing.
    What Liner Code runs there for your sessions, and the keys it was given, are taken off it first where it is awake. One that sleeps keeps them (InstaboxOther.keys).
  */
  "instabox.forget": [{ id: string; bots?: Record<string, "here" | "delete">; /** This press may wake it, to take what it was given off it. */ wake?: true }, null];
  /** Deletes it and its files there for good. `name` as the person sees it, to be sure which. Refused while bots live there. */
  "instabox.delete": [{ id: string; name: string }, null];
};
