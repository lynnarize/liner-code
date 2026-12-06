/*
  A stand-in for the Mac's door (contracts/src/computers.ts), on 127.0.0.1, for the headless tests: it pairs with one code,
  hands out a config, keeps what's pushed and acks it, and serves an inbox the test fills. `down` makes it answer 503,
  `refuse` 401. Not a test file itself.
*/
import { createServer, type IncomingMessage } from "node:http";
import type { ComputerConfig, InboxCommand, PushRequest } from "../../contracts/src/computers.ts";
import { COMPUTERS_PATH, PACKAGE_FILE, PACKAGE_PATH } from "../../contracts/src/computers.ts";
import { createHash } from "node:crypto";
import { VERSION } from "../src/version.ts";

export type FakeDoor = {
  url: string;
  key: string;
  config: ComputerConfig;
  pushes: PushRequest[];
  acks: string[][];
  inbox: InboxCommand[];
  /** Answers 503 to everything while set. */
  down: boolean;
  /** Answers 401 to everything with a key while set. */
  refuse: boolean;
  /** A key the Mac forgot: everything answers 401 but the inbox, which answers with a forget, as the real door does for 7 days. */
  forgotten: boolean;
  /** Pushes heavier than this many bytes are answered 413, as the door counts them. */
  maxBytes?: number;
  /** How many pushes were refused as too large. */
  tooLarge: number;
  /** The package it hands out (PACKAGE_PATH), and the SHA-256 it says it has (the real one unless a test lies). */
  pkg?: Buffer;
  pkgSha?: string;
  /** The pairings it took. */
  pairs: { code: string; name: string }[];
  close: () => Promise<void>;
};

const raw = async (req: IncomingMessage) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
};
const read = async (req: IncomingMessage) => {
  const b = await raw(req);
  return b.length ? JSON.parse(b.toString("utf8")) : {};
};

export async function fakeDoor(o: { code?: string; config?: Partial<ComputerConfig>; pollMs?: number } = {}): Promise<FakeDoor> {
  const door: FakeDoor = {
    url: "",
    key: "lcc_fake_key_for_tests",
    config: { name: "Bot's computer", endpoints: [], keys: {}, botAnswers: false, keepKeys: true, access: "ask", opencodeGo: false, version: VERSION, ...o.config },
    pushes: [],
    acks: [],
    inbox: [],
    down: false,
    refuse: false,
    forgotten: false,
    tooLarge: 0,
    pairs: [],
    close: async () => {},
  };
  const waiting = new Set<() => void>();
  const server = createServer((req, res) => {
    void (async () => {
      const path = (req.url ?? "").split("?")[0].slice(COMPUTERS_PATH.length);
      const json = (status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
      if (door.down) return json(503, { error: "asleep" });
      if (path === "/pair" && req.method === "POST") {
        const b = (await read(req)) as { code: string; name: string };
        if (b.code !== (o.code ?? "ABCD-EFGH")) return json(400, { error: "That code isn't valid." });
        door.pairs.push({ code: b.code, name: b.name });
        return json(200, { computerId: "cmp_test", key: door.key });
      }
      if (door.forgotten && path === "/inbox") return json(200, { commands: [{ id: "forget-1", kind: "forget" }] });
      if (door.forgotten && path === "/inbox/ack") {
        door.acks.push(((await read(req)) as { ids: string[] }).ids);
        return json(200, {});
      }
      if (req.headers.authorization !== `Bearer ${door.key}` || door.refuse || door.forgotten) return json(401, { error: "That key isn't valid." });
      if (path === "/config") return json(200, door.config);
      if (path === `${PACKAGE_PATH}/${PACKAGE_FILE}` && req.method === "GET") {
        if (!door.pkg) return json(404, { error: "no package" });
        return void res.writeHead(200, { "content-type": "application/gzip", "x-liner-sha256": door.pkgSha ?? createHash("sha256").update(door.pkg).digest("hex") }).end(door.pkg);
      }
      if (path === "/events" && req.method === "POST") {
        const body = await raw(req);
        if (door.maxBytes !== undefined && body.length > door.maxBytes) {
          door.tooLarge++;
          return json(413, { error: "That's too large." });
        }
        const b = JSON.parse(body.toString("utf8")) as PushRequest;
        door.pushes.push(b);
        return json(200, { ack: b.events.at(-1)?.seq ?? 0 });
      }
      if (path === "/inbox" && req.method === "GET") {
        if (!door.inbox.length) {
          await new Promise<void>((r) => {
            const t = setTimeout(done, o.pollMs ?? 300);
            function done() {
              clearTimeout(t);
              waiting.delete(done);
              r();
            }
            waiting.add(done);
          });
        }
        return json(200, { commands: door.inbox.splice(0) });
      }
      if (path === "/inbox/ack" && req.method === "POST") {
        door.acks.push(((await read(req)) as { ids: string[] }).ids);
        return json(200, {});
      }
      json(404, { error: "no" });
    })().catch(() => res.writeHead(500).end());
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const a = server.address();
  door.url = `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}${COMPUTERS_PATH}`;
  door.close = () =>
    new Promise((r) => {
      for (const w of [...waiting]) w();
      server.closeAllConnections();
      server.close(() => r());
    });
  return door;
}

/** Waits until `ok` holds, up to `ms`. */
export async function until(ok: () => boolean, ms = 5000, what = "the condition") {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}
