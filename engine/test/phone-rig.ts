/*
  What the tests of the phone's door share (engine/src/phone). Not a test file itself.

  `phoneRig()` is an engine with bots as bots-stand-in.ts makes it, with Claude Code faked, and a real door before it on any free port of
  127.0.0.1. The door is asked as whatever forwards an https address to it asks: plain http with the public name as Host and the page's
  Origin, so there is no other way in for tests. Tailscale is a stand-in, the page a folder with three files.
*/
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { request, type IncomingHttpHeaders } from "node:http";
import { join } from "node:path";
import { after } from "node:test";
import type { Bot, Item, PhoneChat, PhoneDo, PhoneDone, PhoneEvent, PhoneState } from "../../contracts/src/index.ts";
import { PhoneListener, type DoorOptions } from "../src/phone/door.ts";
import type { TunnelDeps } from "../src/tunnel.ts";
import { boot, fake, makeBot, tick, until, type Engine } from "./bots-stand-in.ts";
import { tmpdir } from "./temp.ts";

export const HOST = "phone.example.test";
export const ORIGIN = `https://${HOST}`;
export type Got = { status: number; headers: IncomingHttpHeaders; body: string; json: <T>() => T };

/** One request as it comes from a forwarder; `host` null sends none of its own. */
export function hit(port: number, method: string, path: string, o: { host?: string; origin?: string | null; cookie?: string; body?: string; type?: string; headers?: Record<string, string> } = {}): Promise<Got> {
  return new Promise((done, fail) => {
    const headers: Record<string, string> = { host: o.host ?? HOST, ...(o.cookie ? { cookie: o.cookie } : {}), ...(method === "POST" ? { "content-type": o.type ?? "application/json" } : {}), ...(o.origin === null || (method !== "POST" && o.origin === undefined) ? {} : { origin: o.origin ?? ORIGIN }), ...o.headers };
    const req = request({ host: "127.0.0.1", port, method, path, headers, agent: false }, (res) => {
      const got: Buffer[] = [];
      res.on("data", (c: Buffer) => got.push(c));
      res.on("end", () => ((body) => done({ status: res.statusCode ?? 0, headers: res.headers, body, json: <T>() => JSON.parse(body) as T }))(Buffer.concat(got).toString("utf8")));
    });
    req.on("error", fail);
    req.end(o.body);
  });
}

export type Heard = { events: PhoneEvent[]; ended: () => boolean; beats: () => number; close: () => void; until: (ok: (e: PhoneEvent) => boolean, what: string) => Promise<PhoneEvent>; first: string };
/** A phone's stream, read as it comes. */
export function hear(port: number, cookie: string, since: number | string): Promise<Heard> {
  return new Promise((done, fail) => {
    const events: PhoneEvent[] = [];
    let held = "";
    let ended = false;
    let beats = 0;
    const heard: Heard = { events, ended: () => ended, beats: () => beats, close: () => req.destroy(), first: "", until: async (ok, what) => (await until(() => events.some(ok), what), events.find(ok)!) };
    const req = request({ host: "127.0.0.1", port, path: `/p/events?since=${since}`, headers: { host: HOST, cookie }, agent: false }, (res) => {
      if (res.statusCode !== 200) return void (res.resume(), fail(new Error(`The stream answered ${res.statusCode}`)));
      res.setEncoding("utf8");
      res.on("data", (c: string) => {
        held += c;
        const lines = held.split("\n");
        held = lines.pop()!;
        for (const l of lines) {
          if (!heard.first) heard.first = l;
          if (l.trim()) events.push(JSON.parse(l) as PhoneEvent);
          else beats++;
        }
      });
      const over = () => void (ended = true);
      res.on("end", over);
      res.on("close", over);
      res.on("error", over);
      done(heard);
    });
    req.on("error", (e) => ((ended = true), fail(e)));
    req.end();
  });
}

/** Tailscale as the door runs it: what it was told, and what it says back. What it serves goes on as the engine that asked for it dies, as `serving` in `set`. */
export function fakeTailscale(o: { missing?: boolean; running?: boolean; serving?: unknown; funnel?: { code: number; stderr: string }; /** "off" does nothing and says so. */ offFails?: boolean; self?: Record<string, unknown> } = {}) {
  const ran: string[] = [];
  const deps: TunnelDeps = {
    platform: "linux",
    which: async (n) => (n === "tailscale" && !o.missing ? "/fake/tailscale" : null),
    run: async (_c, args) => {
      ran.push(args.join(" "));
      if (args[0] === "status") return { code: 0, stdout: JSON.stringify(o.running === false ? { BackendState: "NeedsLogin" } : { BackendState: "Running", Self: { DNSName: "main.tail1234.ts.net.", ...o.self } }), stderr: "" };
      if (args[0] === "funnel" && o.running === false) return { code: 1, stdout: "", stderr: "Tailscale is stopped." };
      const at = "main.tail1234.ts.net:443";
      const web = () => ((o.serving as { Web?: Record<string, { Handlers: Record<string, unknown> }> } | undefined)?.Web?.[at]?.Handlers ?? {});
      if (args[0] === "funnel" && args[1] === "status") return { code: 0, stdout: JSON.stringify(o.serving ?? {}), stderr: "" };
      if (args[0] === "funnel" && args[1] === "--bg" && o.funnel) return { code: o.funnel.code, stdout: "", stderr: o.funnel.stderr };
      if (args[0] === "funnel" && args[1] === "--bg") o.serving = { ...(o.serving as object), Web: { [at]: { Handlers: { ...web(), "/": { Proxy: `http://127.0.0.1:${args[2]}` } } } }, AllowFunnel: { [at]: true } };
      if (args[0] === "funnel" && args.at(-1) === "off") {
        if (o.offFails) return { code: 1, stdout: "", stderr: "no" };
        const { "/": _gone, ...rest } = web();
        o.serving = args.includes("--set-path=/") && Object.keys(rest).length ? { Web: { [at]: { Handlers: rest } }, AllowFunnel: { [at]: true } } : {};
      }
      return { code: 0, stdout: args[0] === "version" ? "1.90.0\n" : "", stderr: "" };
    },
    spawn: () => {
      throw new Error("Nothing here keeps running.");
    },
  };
  return { deps, ran, set: o };
}

export function pageFolder() {
  const dir = mkdtempSync(join(tmpdir(), "lc-phone-page-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "phone.html"), "<!doctype html><title>Bots</title><script src=./assets/app-1a2b.js></script>");
  writeFileSync(join(dir, "assets", "app-1a2b.js"), `document.title = "Bots"; // ${"x".repeat(2000)}`);
  writeFileSync(join(dir, "assets", "app-3c4d.css"), "body { margin: 0 }");
  return dir;
}

/** Every door made in the file, shut as its tests are over: one that failed in the middle would keep the process going. */
const doors = new Set<PhoneListener>();
after(async () => void (await Promise.all([...doors].map((d) => d.stop()))));

export type Rig = Awaited<ReturnType<typeof phoneRig>>;
export async function phoneRig(o: { home?: string; engine?: Engine; options?: Partial<DoorOptions>; page?: string } = {}) {
  const e = o.engine ?? boot(o.home);
  const calls: { method: string; params: unknown }[] = [];
  const logs: string[] = [];
  const page = o.page ?? pageFolder();
  const ts = fakeTailscale();
  const make = (more: Partial<DoorOptions> = {}) => {
    const d = new PhoneListener({
      store: e.store, bots: e.bots, computer: "ip-10-0-0-7", env: { HOME: "/home/ana" }, page, port: 0, tunnel: ts.deps, log: (l) => void logs.push(l),
      call: (method, params) => (calls.push({ method, params }), e.call(method, params)),
      waits: { gatherMs: 15 }, ...o.options, ...more,
    });
    doors.add(d);
    return d;
  };
  const door = make();
  const at = () => door.state().port!;
  const rig = {
    e, door, calls, logs, page, ts, make,
    get port() { return at(); },
    hit: (method: string, path: string, x: Parameters<typeof hit>[3] = {}) => hit(at(), method, path, x),
    /** The way in opened, and one phone added; gives its cookie. */
    async pair(name = "iPhone"): Promise<string> {
      if (!door.state().open) await door.open({ hosts: [HOST] });
      const { code } = door.code();
      const r = await hit(at(), "POST", "/p/pair", { body: JSON.stringify({ code, name }) });
      if (r.status !== 200) throw new Error(`Not added: ${r.status} ${r.body}`);
      return String(r.headers["set-cookie"]?.[0]).split(";")[0];
    },
    state: async (cookie: string) => (await hit(at(), "GET", "/p/state", { cookie })).json<PhoneState>(),
    chat: async (cookie: string, bot: string, before?: string) => (await hit(at(), "GET", `/p/chat?bot=${bot}${before ? `&before=${before}` : ""}`, { cookie })).json<PhoneChat>(),
    do: async (cookie: string, body: PhoneDo) => (await hit(at(), "POST", "/p/do", { cookie, body: JSON.stringify(body) })).json<PhoneDone>(),
    hear: (cookie: string, since: number | string) => hear(at(), cookie, since),
    put: (b: Bot, it: Item) => e.store.putItem(b.threadId, it),
    stop: () => door.stop(),
  };
  return rig;
}
export { boot, fake, makeBot, tick, until };
