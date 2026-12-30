/*
  What the person's own computer does for the computers of bots on their servers: sets a server up for them (setup-script.ts), over the same
  ssh as the rest and as its administrator, and fills a sign-in of their Vault into the page in front there. The account Liner Code runs as
  on a server can't do the first, on purpose; and the second never leaves a password there, as it goes from here straight into the page.
*/
import { spawn } from "node:child_process";
import { gzipSync } from "node:zlib";
import type { DeskRpc, DeskSetup } from "../../../contracts/src/index.ts";
import type { Servers } from "../servers.ts";
import { lastLine, saidOf, shq, sshArgs, type SshEnv } from "../ssh-env.ts";
import type { Vault } from "../vault.ts";
import type { OwnSsh } from "../vps/own.ts";
import type { Desks } from "./service.ts";
import { deskScript } from "./setup-script.ts";

type P<M extends keyof DeskRpc> = DeskRpc[M][0];
type R<M extends keyof DeskRpc> = DeskRpc[M][1];

const STEPS = new Set(["packages", "chrome", "accounts", "fence"]);
const WHY: Record<string, string> = {
  root: "The account there may not change the system.",
  account: "Liner Code's own account wasn't found there.",
  system: "A desktop can be put on Ubuntu and Debian only for now, and this server runs something else.",
  disk: "The server has less than 2 GB of disk left, and a desktop with Chrome needs about 1 GB of it.",
  packages: "The server's package program couldn't put the desktop in.",
  chrome: "Chrome couldn't be put on this server.",
  taken: "The server has an account called liner-desk that Liner Code didn't make.",
  accounts: "The accounts for the bots' computers couldn't be made.",
  fence: "The server can't fence the bots' computers off from its own network, so nothing was switched on.",
  right: "The server didn't take the rule that lets Liner Code start them.",
};
const WAIT_MS = 25 * 60_000;

export type DeskHelpOptions = {
  desks: () => Desks;
  servers?: () => Pick<Servers, "list" | "rpcVia">;
  environments?: () => Pick<SshEnv, "route" | "before">;
  own?: OwnSsh;
  vault: () => Pick<Vault, "logins" | "ready">;
  env: NodeJS.ProcessEnv;
  /** For tests. */
  ssh?: string;
};

export class DeskHelp {
  private o: DeskHelpOptions;
  private runs = new Map<string, DeskSetup>();
  private kids = new Set<ReturnType<typeof spawn>>();

  constructor(o: DeskHelpOptions) {
    this.o = o;
  }
  stop() {
    for (const k of this.kids) k.kill("SIGTERM");
  }

  /* ---------------------------------------------------------------- Vault */

  private site(p: { botId: string; view: string; serverId?: string }) {
    return p.serverId ? (this.o.servers!().rpcVia(p.serverId, "desk.site", { botId: p.botId, view: p.view }) as Promise<R<"desk.site">>) : this.o.desks().site(p);
  }
  async logins(p: P<"desk.logins">): Promise<R<"desk.logins">> {
    await this.o.vault().ready();
    const { origin } = await this.site(p);
    return { ...(origin ? { origin } : {}), logins: origin ? this.o.vault().logins.kept.filter((l) => l.origin === origin).map(({ id, user }) => ({ id, user })) : [] };
  }
  /** The person's own press, while they have control: no bot can ask for it, and none hears more than that they did what it asked. */
  async signIn(p: P<"desk.signIn">): Promise<R<"desk.signIn">> {
    await this.o.vault().ready();
    const { origin } = await this.site(p);
    const l = this.o.vault().logins.kept.find((x) => x.id === p.login);
    if (!l) throw new Error("That login isn't in Vault any more.");
    if (l.origin !== origin) throw new Error("The page is another site's now, so nothing was filled.");
    const what = { botId: p.botId, view: p.view, origin, user: l.user, password: l.password };
    return p.serverId ? ((await this.o.servers!().rpcVia(p.serverId, "desk.fill", what, 30_000)) as R<"desk.fill">) : this.o.desks().fill(what);
  }

  /* ---------------------------------------------------------------- setting a server up */

  /** Asked again it says how that goes; with `again`, or for one never set up from here, it begins. */
  setUp(p: P<"desk.setUp">): DeskSetup {
    const s = this.o.servers?.().list().servers.find((x) => x.id === p?.serverId);
    if (!s) throw new Error("That server isn't in Liner Code's list.");
    const had = this.runs.get(s.id);
    const over = had && ["done", "failed", "terminal"].includes(had.step);
    if (had && !(over && p.again)) return { ...had };
    const run: DeskSetup = { serverId: s.id, step: "look" };
    this.runs.set(s.id, run);
    void this.go(run, s.id, s.target).catch((e: unknown) => Object.assign(run, { step: "failed", why: (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 300) }));
    return { ...run };
  }

  private ssh(args: string[], input: string, ms: number, heard?: (out: string) => void): Promise<{ code: number; out: string; err: string }> {
    return new Promise((ok) => {
      let out = "";
      let err = "";
      const k = spawn(this.o.ssh ?? "ssh", args, { env: this.o.env, stdio: ["pipe", "pipe", "pipe"], detached: true });
      this.kids.add(k);
      const timer = setTimeout(() => k.kill("SIGKILL"), ms);
      const end = (code: number) => (clearTimeout(timer), this.kids.delete(k), ok({ code, out, err }));
      k.stdout!.on("data", (b: Buffer) => out.length < 1024 * 1024 && ((out += b.toString("utf8")), heard?.(out)));
      k.stderr!.on("data", (b: Buffer) => err.length < 64 * 1024 && (err += b.toString("utf8")));
      k.on("error", () => end(-1));
      k.on("close", (c) => end(c ?? -2));
      k.stdin!.on("error", () => {});
      k.stdin!.end(input);
    });
  }

  private async go(run: DeskSetup, id: string, target: string) {
    // What it is set up for has to be there first.
    await this.o.servers!().rpcVia(id, "desk.status", {}).catch((e: unknown) => {
      throw new Error(/unknown|no method|isn't a method/i.test(String(e)) ? "Update Liner Code on this server first, then set this up." : e instanceof Error ? e.message : String(e));
    });
    const env = this.o.environments?.();
    const route = env?.route(target);
    const plain = async (remote: string[]) => (route ? [...(await route.args(target)), ...remote] : sshArgs(target, remote, env?.before(target) ?? []));
    const who = await this.ssh(await plain(["sh", "-s"]), 'echo "LINER user=$(id -un)"\necho "LINER uid=$(id -u)"\necho "LINER sudo=$(sudo -n true >/dev/null 2>&1 && echo free)"\n', 60_000);
    const said = saidOf(who.out);
    if (!said.user) throw new Error(`The server didn't answer${lastLine(who.err) ? `: ${lastLine(who.err)}` : "."}`);
    const script = deskScript(said.user);
    // As the administrator the person gave, where the server was added with its address; else as the account that is used there.
    const own = this.o.own?.of(target);
    const admin = own && `${own.admin}@${own.host}`;
    const args = own?.root && admin ? sshArgs(admin, own.root === "sudo" ? ["sudo", "-n", "sh", "-s"] : ["sh", "-s"], this.o.own!.way(own.admin, own.host, own.port)) : said.uid === "0" ? await plain(["sh", "-s"]) : said.sudo === "free" ? await plain(["sudo", "-n", "sh", "-s"]) : undefined;
    if (!args) {
      // Only the person can say yes there, with a password this never sees: one line for their Terminal, with the whole script in it.
      const packed = gzipSync(script, { level: 9 }).toString("base64");
      const remote = `echo ${packed} | base64 -d | gunzip | sudo sh`;
      const to = own && admin ? [...this.o.own!.way(own.admin, own.host, own.port), "-t", "--", admin] : route ? [...(await route.args(target)).filter((a) => a !== "RequestTTY=no"), "-t"] : ["-t", "--", target];
      Object.assign(run, { step: "terminal", line: `ssh ${[...to, remote].map((a) => (/^[A-Za-z0-9._@:/=-]+$/.test(a) ? a : shq(a))).join(" ")}` });
      return;
    }
    const r = await this.ssh(args, script, WAIT_MS, (out) => {
      const step = [...out.matchAll(/^LINER step=(\w+)$/gm)].at(-1)?.[1];
      if (step && STEPS.has(step)) run.step = step as DeskSetup["step"];
    });
    const end = saidOf(r.out);
    if (end.desk !== "1") throw new Error(`${WHY[end.fail ?? ""] ?? "It stopped before it was done."}${lastLine(r.err) && ["packages", "chrome"].includes(end.fail ?? "") ? ` It said: ${lastLine(r.err).slice(0, 160)}` : ""}`);
    // It looks at itself now rather than in half a minute.
    await this.o.servers!().rpcVia(id, "desk.status", {}).catch(() => {});
    run.step = "done";
  }
}
