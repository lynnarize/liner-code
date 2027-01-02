/*
  The Liner Code Cli of Liner Code's own, on the person's computer, or on another of theirs: fetched by a press in Settings (headless/runners.ts, checked
  against the SHA-256 this version names), kept in Liner Code's folder, and gone again when it is removed there. That it is
  there is what turns it on: nothing else is kept of it. What runs on it is providers/liner-cli-own.ts.
*/
import { accessSync, constants, readdirSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { binVar } from "./exec.ts";
import { KeyRelay } from "./headless/relay.ts";
import { binIn, linerCliSystem, Runners } from "./headless/runners.ts";
import { cliHome } from "./providers/liner-cli-own.ts";

const runs = (p: string) => {
  try {
    accessSync(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

export class OwnCli {
  private home: string;
  private runners: Runners;
  private env: NodeJS.ProcessEnv;
  /** Set where the person started Liner Code with a program of their own choice for it: nothing is fetched or removed then. */
  private byHand: boolean;
  /**
    Where its sessions send their calls on this computer: the commands an agent runs have all of its program's environment, so that is
    given a token that only works here and only while this engine runs, and the key goes in on the way out (headless/relay.ts).
  */
  private relay?: KeyRelay;
  private relaying?: Promise<void>;

  constructor(home: string, env: NodeJS.ProcessEnv, runners = new Runners(home, env)) {
    this.home = home;
    this.env = env;
    this.runners = runners;
    this.byHand = Boolean(env[binVar("liner-cli")]);
  }

  /** Whether it can run here at all: it has a build for this system. */
  get possible() {
    return this.byHand || linerCliSystem() !== undefined;
  }

  /** Whether it is installed now. */
  get here() {
    return Boolean(this.env[binVar("liner-cli")]);
  }

  /** The relay's listening, before the first session asks for it. */
  private listen() {
    this.relaying ??= new KeyRelay().start().then(
      (r) => {
        this.relay = r.unref();
        // It keeps each service's model list under the service's address, which is the relay's here and another at every start: those of before would only pile up.
        rmSync(join(cliHome(this.home), "models.json"), { force: true });
      },
      (e) => ((this.relaying = undefined), console.error("[liner-cli] relay:", e instanceof Error ? e.message : e)),
    );
    return this.relaying;
  }
  /**
    What a session is given in place of an endpoint's address and key. Undefined where the way out is a proxy named in the
    environment: the engine's own calls know none, and its program does, so there it has the key itself.
  */
  lend(id: string, url: string, key: string): { url: string; token: string } | undefined {
    if (["HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"].some((k) => this.env[k])) return undefined;
    if (!this.relay) throw new Error("Liner Code's engine isn't ready to run it yet. Try again in a moment.");
    return this.relay.set(id, url, key);
  }

  private folders(): string[] {
    try {
      return readdirSync(this.runners.dir).filter((n) => n.startsWith("liner-cli-")).map((n) => join(this.runners.dir, n));
    } catch {
      return [];
    }
  }

  /**
    One fetched before is used from the start. After an update of Liner Code that names a newer one, the older goes on being
    used until the newer is here, and then goes: a launch with no internet still has it.
  */
  start() {
    if (this.here) void this.listen();
    if (this.byHand || !this.possible) return;
    const now = binIn(this.runners.dir, "liner-cli");
    const old = this.folders().map((d) => join(d, basename(now))).filter(runs);
    const use = runs(now) ? now : old[0];
    if (!use) return;
    this.env[binVar("liner-cli")] = use;
    void this.listen();
    if (use !== now) void this.install().catch((e) => console.error("[liner-cli]", e instanceof Error ? e.message : e));
  }

  /** Fetches it, or throws a sentence that says why it couldn't be. */
  async install() {
    if (this.byHand) return;
    await this.listen();
    await this.runners.ensure(["liner-cli"]);
    const s = this.runners.states.get("liner-cli");
    if (s?.state === "failed") throw new Error(s.error);
  }

  /** Its program goes. Its conversations stay in Liner Code's folder, so a session on it goes on once it is installed again. One set by hand is the person's, and stays. */
  remove() {
    if (this.byHand) return;
    for (const d of this.folders()) rmSync(d, { recursive: true, force: true });
    this.runners.states.delete("liner-cli");
    delete this.env[binVar("liner-cli")];
  }
}
