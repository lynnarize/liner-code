/*
  A stand-in for Telegram's Bot API on 127.0.0.1, with the people in it: the owner of a shop and the customers who write. Tests start
  it from code (telegramFake), and it runs by hand too, so the app can be tried without the real Telegram or a real token:

    node engine/test/telegram-fake.ts --port 7801
    LINER_TELEGRAM_API=http://127.0.0.1:7801 … start the engine

  It prints the made-up token to paste. Then play the people, with JSON (or nothing) as the body:

    POST /start    {"code":"…","from":"owner"}          the owner opens t.me/<bot>?start=<code> and presses Start (no code: a plain /start)
    POST /connect  {"user":"owner","reply":true}        the bot is added to the owner's account; "enabled":false takes it off again
    POST /say      {"from":"Rina","text":"Hi!"}         a customer writes: to the owner's account when it is connected, else to the bot ("way":"account"|"bot")
                   {"from":"owner","to":"Rina","text"}  the owner answers a customer in Telegram themselves
                   {"from":"owner","text","reply":12}   the owner writes to the bot, as a reply to its message 12 ("reply":true: its newest)
                   "media":"photo"|"voice"|…            they send something that isn't words ("text" is its caption)
                   "ago":90000                          they wrote it that many seconds ago
    POST /edit     {"from":"Rina","text":"…"}           a customer changes their last message; POST /delete {"from":"Rina"} takes it back
    POST /press    {"button":"Send"}                    the owner presses a button under the bot's newest message that has it ("message":12, "from":"Rina" for another)
    POST /secretary {"on":false}                        Secretary Mode in @BotFather; POST /webhook {"url":"https://…"}; POST /revoke {}
    POST /fault    {"method":"sendMessage","status":429,"after":3,"times":1}   the next calls answer so; "status":"hang" never answers,
                   "lost" does it and never answers, "cut" closes the line; "to":"customer" only for what goes to one, "to":"owner" for the
                   phone; POST /fault {"clear":true}
    GET  /state    every chat as it is now, and the calls so far

  Nothing here is real: the token is made up in pieces, and no word leaves this computer.
*/
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";

/** The made-up token of the first bot, and of any other by its number: shaped as Telegram's are, and nobody's. */
export const fakeToken = (n = 1) => [String(7_000_000_000 + n), ["FAKE", "stand-in", "token", "for", "tests", String(n).padStart(4, "0")].join("_")].join(":");

export type Person = { id: number; is_bot: boolean; first_name: string; last_name?: string; username?: string };
export type Msg = { message_id: number; date: number; chat: { id: number; type: string; first_name?: string }; from: Person; text?: string; caption?: string; business_connection_id?: string; sender_business_bot?: Person; reply_to_message?: { message_id: number; date: number; chat: { id: number; type: string } }; reply_markup?: any; edited?: number; [k: string]: unknown };
export type Call = { method: string; params: Record<string, any>; at: number };
/** How the next calls of a method go wrong. `hang`: it isn't done and never answered; `lost`: it is done and never answered; `cut`: the line closes. */
export type Fault = { method: string; status: number | "hang" | "lost" | "cut"; after?: number; description?: string; times?: number; /** Only for what goes to a customer, or to the owner's own chat. */ to?: "customer" | "owner" };
type Connection = { id: string; user: Person; user_chat_id: number; date: number; rights?: Record<string, true>; is_enabled: boolean };
type Shop = { token: string; me: Person; secretary: boolean; webhook: string; gone: boolean; updates: { update_id: number; [k: string]: any }[]; nextUpdate: number; nextMessage: number; connections: Connection[]; chats: Map<string, Msg[]>; poll?: { end: (status: number, body: unknown) => void; wake: () => void } };

const MEDIA: Record<string, unknown> = {
  photo: [{ file_id: "f1", file_unique_id: "u1", width: 90, height: 90 }],
  voice: { file_id: "f2", file_unique_id: "u2", duration: 4 },
  video: { file_id: "f3", file_unique_id: "u3", width: 90, height: 90, duration: 4 },
  document: { file_id: "f4", file_unique_id: "u4", file_name: "invoice.pdf" },
  sticker: { file_id: "f5", file_unique_id: "u5", type: "regular", width: 90, height: 90, is_animated: false, is_video: false, emoji: "👍" },
  location: { latitude: -6.9, longitude: 107.6 },
  contact: { phone_number: "0000", first_name: "Someone" },
};

export type TelegramFake = Awaited<ReturnType<typeof telegramFake>>;

/** Starts it. `bots`: how many, each with its own token (fakeToken(1), fakeToken(2), …). `echo`: what the bot sends as the account comes back to it, marked as its own. */
export async function telegramFake(o: { port?: number; bots?: number; echo?: boolean; now?: () => number } = {}) {
  /** Telegram's own clock: `ahead` moves it, as when a day goes by there. */
  const clock = { ahead: 0 };
  const now = () => (o.now ?? Date.now)() + clock.ahead;
  const calls: Call[] = [];
  const faults: Fault[] = [];
  const open = new Set<ServerResponse>();
  const owner: Person = { id: 500_100, is_bot: false, first_name: "Sari", username: "sari_owns_it" };
  const people = new Map<string, Person>([["owner", owner]]);
  const shops: Shop[] = Array.from({ length: o.bots ?? 1 }, (_, i) => ({
    token: fakeToken(i + 1),
    me: { id: 7_000_000_001 + i, is_bot: true, first_name: i ? `Your Shop ${i + 1}` : "Your Shop", username: i ? `yourshop${i + 1}_bot` : "yourshop_bot" },
    secretary: true,
    webhook: "",
    gone: false,
    updates: [],
    nextUpdate: 1000 * (i + 1),
    nextMessage: 1,
    connections: [],
    chats: new Map(),
  }));

  /** Someone by name; a name nobody has yet is a new customer. */
  const person = (who: string | Person = "Rina"): Person => {
    if (typeof who !== "string") return who;
    const key = who.toLowerCase();
    if (!people.has(key)) people.set(key, { id: 600_000 + people.size, is_bot: false, first_name: who, username: `${key.replace(/\W/g, "_")}_buys` });
    return people.get(key)!;
  };
  const chatKey = (chat: number, conn?: string) => `${conn ?? "bot"}/${chat}`;
  const linesOf = (s: Shop, chat: number, conn?: string) => s.chats.get(chatKey(chat, conn)) ?? [];
  const shopOf = (n = 1) => shops[n - 1]!;
  const connOf = (s: Shop) => s.connections.findLast((c) => c.is_enabled && c.user.id === owner.id);

  function push(s: Shop, update: Record<string, unknown>) {
    s.updates.push({ update_id: s.nextUpdate++, ...update });
    s.poll?.wake();
    return s.updates.at(-1)!;
  }
  function put(s: Shop, chat: Person, from: Person, more: Partial<Msg>, conn?: string): Msg {
    const m: Msg = { message_id: s.nextMessage++, date: Math.floor(now() / 1000), chat: { id: chat.id, type: "private", first_name: chat.first_name }, from, ...(conn ? { business_connection_id: conn } : {}), ...more };
    const k = chatKey(chat.id, conn);
    s.chats.set(k, [...(s.chats.get(k) ?? []), m]);
    return m;
  }

  /* ---- the people ---- */
  const say = (p: { from?: string | Person; to?: string | Person; text?: string; media?: string; way?: "account" | "bot"; ago?: number; reply?: number | true; bot?: number; conn?: string; chat?: Record<string, unknown>; extra?: Record<string, unknown> } = {}): Msg => {
    const s = shopOf(p.bot);
    const from = person(p.from);
    const conn = p.conn ?? (p.way === "bot" || (from.id === owner.id && !p.to) ? undefined : connOf(s)?.id);
    if (p.way === "account" && !conn) throw new Error("The bot isn't connected to the owner's account: POST /connect first.");
    const chat = p.to ? person(p.to) : from;
    const theirs = linesOf(s, chat.id, conn);
    const replied = p.reply === true ? theirs.findLast((m) => m.from.is_bot) : p.reply ? theirs.find((m) => m.message_id === p.reply) : undefined;
    const words = p.media ? { [p.media]: MEDIA[p.media] ?? {}, ...(p.text ? { caption: p.text } : {}) } : { text: p.text ?? "Hi!" };
    const m = put(s, chat, from, { ...words, ...(p.ago ? { date: Math.floor(now() / 1000) - p.ago } : {}), ...(replied ? { reply_to_message: { message_id: replied.message_id, date: replied.date, chat: replied.chat } } : {}), ...(p.chat ? { chat: { id: chat.id, type: "private", ...p.chat } } : {}), ...p.extra }, conn);
    push(s, conn ? { business_message: m } : { message: m });
    return m;
  };
  const start = (p: { from?: string | Person; code?: string; bot?: number } = {}) => say({ from: p.from ?? "owner", text: p.code ? `/start ${p.code}` : "/start", way: "bot", bot: p.bot });
  const connect = (p: { user?: string | Person; reply?: boolean; enabled?: boolean; bot?: number } = {}): Connection => {
    const s = shopOf(p.bot);
    const user = person(p.user ?? "owner");
    const was = s.connections.findLast((c) => c.user.id === user.id && c.is_enabled);
    const c: Connection = was ?? { id: `conn_${user.id}_${s.connections.length + 1}`, user, user_chat_id: user.id, date: Math.floor(now() / 1000), is_enabled: true };
    c.is_enabled = p.enabled !== false;
    c.rights = p.reply === false ? {} : { can_reply: true };
    if (!was) s.connections.push(c);
    push(s, { business_connection: { ...c } });
    return c;
  };
  const press = (p: { button?: string; message?: number; from?: string | Person; data?: string; bot?: number } = {}) => {
    const s = shopOf(p.bot);
    const from = person(p.from ?? "owner");
    const lines = linesOf(s, owner.id);
    const has = (m: Msg) => (m.reply_markup?.inline_keyboard ?? []).flat().find((b: { text: string }) => !p.button || b.text.toLowerCase() === p.button.toLowerCase());
    const m = p.message ? lines.find((x) => x.message_id === p.message) : lines.findLast((x) => has(x));
    const data = p.data ?? (m && has(m)?.callback_data);
    if (!m || !data) throw new Error(`No message of the bot's has the button ${p.button ?? "asked for"}.`);
    const id = `cb${s.nextUpdate}`;
    push(s, { callback_query: { id, from, message: { ...m, reply_markup: undefined }, chat_instance: "1", data } });
    return { id, data: String(data), message: m.message_id };
  };
  const edit = (p: { from?: string | Person; text: string; way?: "account" | "bot"; message?: number; bot?: number }) => {
    const s = shopOf(p.bot);
    const from = person(p.from);
    const conn = p.way === "bot" ? undefined : connOf(s)?.id;
    const m = linesOf(s, from.id, conn).findLast((x) => x.from.id === from.id && (!p.message || x.message_id === p.message));
    if (!m) throw new Error("They wrote nothing yet.");
    m.text = p.text;
    m.edited = Math.floor(now() / 1000);
    push(s, { [conn ? "edited_business_message" : "edited_message"]: { ...m, edit_date: m.edited } });
    return m;
  };
  const remove = (p: { from?: string | Person; message?: number; bot?: number }) => {
    const s = shopOf(p.bot);
    const from = person(p.from);
    const conn = connOf(s)?.id;
    const m = linesOf(s, from.id, conn).findLast((x) => x.from.id === from.id && (!p.message || x.message_id === p.message));
    if (!conn || !m) throw new Error("Only a message to the owner's account can be taken back, and they wrote none.");
    s.chats.set(chatKey(from.id, conn), linesOf(s, from.id, conn).filter((x) => x !== m));
    push(s, { deleted_business_messages: { business_connection_id: conn, chat: m.chat, message_ids: [m.message_id] } });
    return m;
  };

  /* ---- Telegram ---- */
  const bad = (status: number, description: string, parameters?: Record<string, unknown>) => ({ status, body: { ok: false, error_code: status, description, ...(parameters ? { parameters } : {}) } });
  const good = (result: unknown) => ({ status: 200, body: { ok: true, result } });

  /** What a method answers; getUpdates is held apart. */
  function does(s: Shop, method: string, p: Record<string, any>): { status: number; body: unknown } {
    if (method === "getMe") return good({ ...s.me, can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: s.secretary });
    if (method === "getWebhookInfo") return good({ url: s.webhook, has_custom_certificate: false, pending_update_count: s.updates.length });
    if (method === "getBusinessConnection") {
      const c = s.connections.find((x) => x.id === p.business_connection_id);
      return c ? good(c) : bad(400, "Bad Request: BUSINESS_CONNECTION_INVALID");
    }
    if (method === "forwardMessage") {
      const m = linesOf(s, Number(p.from_chat_id)).find((x) => x.message_id === Number(p.message_id));
      if (!m) return bad(400, "Bad Request: message to forward not found");
      const lines = linesOf(s, Number(p.chat_id));
      if (!lines.length) return bad(400, "Bad Request: chat not found");
      const { message_id: _i, date: _d, chat: _c, from, reply_markup: _r, ...what } = m;
      return good({ ...put(s, lines.find((x) => !x.from.is_bot)!.from, s.me, { ...what, forward_origin: { type: "user", sender_user: from, date: m.date } }) });
    }
    if (method === "sendChatAction" || method === "answerCallbackQuery") return good(true);
    if (method === "sendMessage") {
      const text = String(p.text ?? "");
      if (!text.trim()) return bad(400, "Bad Request: message text is empty");
      if (text.length > 4096) return bad(400, "Bad Request: message is too long");
      const conn = p.business_connection_id as string | undefined;
      const lines = linesOf(s, Number(p.chat_id), conn);
      if (conn) {
        const c = s.connections.find((x) => x.id === conn);
        if (!c?.is_enabled) return bad(400, "Bad Request: BUSINESS_CONNECTION_INVALID");
        if (!c.rights?.can_reply) return bad(403, "Forbidden: BOT_ACCESS_FORBIDDEN");
        const theirs = lines.findLast((m) => m.from.id === Number(p.chat_id));
        if (!theirs || now() / 1000 - theirs.date > 86_400) return bad(400, "Bad Request: BUSINESS_PEER_USAGE_MISSING");
        const m = put(s, theirs.from, c.user, { text, sender_business_bot: s.me }, conn);
        if (o.echo !== false) push(s, { business_message: { ...m } });
        return good(m);
      }
      if (!lines.length) return bad(400, "Bad Request: chat not found");
      const m = put(s, lines.find((x) => !x.from.is_bot)!.from, s.me, { text, ...(p.reply_markup ? { reply_markup: p.reply_markup } : {}) });
      return good({ ...m });
    }
    if (method === "editMessageText") {
      const m = linesOf(s, Number(p.chat_id), p.business_connection_id).find((x) => x.message_id === Number(p.message_id));
      if (!m) return bad(400, "Bad Request: message to edit not found");
      if (m.text === p.text && JSON.stringify(m.reply_markup ?? null) === JSON.stringify(p.reply_markup ?? null)) return bad(400, "Bad Request: message is not modified: specified new message content and reply markup are exactly the same");
      m.text = String(p.text);
      if (p.reply_markup) m.reply_markup = p.reply_markup;
      else delete m.reply_markup;
      m.edited = Math.floor(now() / 1000);
      return good({ ...m });
    }
    return bad(404, "Not Found: method not found");
  }

  /** getUpdates, held open until something comes or its time is up. A newer one ends an older, as Telegram's does. */
  function poll(s: Shop, p: Record<string, any>, answer: (status: number, body: unknown) => void, res: ServerResponse) {
    if (s.webhook) return answer(409, bad(409, "Conflict: can't use getUpdates method while webhook is active; use deleteWebhook to delete the webhook first").body);
    s.poll?.end(409, bad(409, "Conflict: terminated by other getUpdates request; make sure that only one bot instance is running").body);
    const offset = Number(p.offset ?? 0);
    if (offset > 0) s.updates = s.updates.filter((u) => u.update_id >= offset);
    const allowed: string[] | undefined = Array.isArray(p.allowed_updates) && p.allowed_updates.length ? p.allowed_updates : undefined;
    const waiting = () => s.updates.filter((u) => !allowed || allowed.some((k) => k in u)).slice(0, Number(p.limit ?? 100));
    let timer: NodeJS.Timeout | undefined;
    const mine = {
      end: (status: number, body: unknown) => {
        clearTimeout(timer);
        if (s.poll === mine) s.poll = undefined;
        answer(status, body);
      },
      wake: () => {
        if (waiting().length) mine.end(200, good(waiting()).body);
      },
    };
    s.poll = mine;
    res.on("close", () => {
      clearTimeout(timer);
      if (s.poll === mine) s.poll = undefined;
    });
    if (waiting().length || !Number(p.timeout)) return mine.end(200, good(waiting()).body);
    timer = setTimeout(() => mine.end(200, good([]).body), Number(p.timeout) * 1000);
  }

  const read = async (req: IncomingMessage) => {
    let body = "";
    for await (const c of req) body += String(c);
    return body ? (JSON.parse(body) as Record<string, any>) : {};
  };
  const server = createServer((req, res) => {
    open.add(res);
    res.on("close", () => open.delete(res));
    const answer = (status: number, body: unknown) => {
      if (res.writableEnded || res.destroyed) return;
      res.writeHead(status, { "content-type": "application/json", date: new Date(now()).toUTCString() }).end(JSON.stringify(body));
    };
    void (async () => {
      const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      const p = await read(req);
      const bot = /^\/bot([^/]+)\/(\w+)$/.exec(path);
      if (bot) {
        const s = shops.find((x) => x.token === decodeURIComponent(bot[1]!));
        const method = bot[2]!;
        calls.push({ method, params: p, at: now() });
        const fault = faults.find((f) => (f.method === method || f.method === "*") && (!f.to || (f.to === "owner") === (Number(p.chat_id) === owner.id)));
        if (fault) {
          if (fault.times !== undefined && --fault.times <= 0) faults.splice(faults.indexOf(fault), 1);
          if (fault.status === "hang") return;
          if (fault.status === "cut") return void res.destroy();
          if (fault.status === "lost") return void (s && does(s, method, p));
          const said = fault.description ?? (fault.status === 429 ? `Too Many Requests: retry after ${fault.after ?? 1}` : fault.status === 409 ? "Conflict: terminated by other getUpdates request; make sure that only one bot instance is running" : fault.status === 401 ? "Unauthorized" : "Internal Server Error");
          return answer(fault.status, bad(fault.status, said, fault.status === 429 ? { retry_after: fault.after ?? 1 } : undefined).body);
        }
        if (!s || s.gone) return answer(401, bad(401, "Unauthorized").body);
        if (method === "getUpdates") return poll(s, p, answer, res);
        const r = does(s, method, p);
        return answer(r.status, r.body);
      }
      if (path === "/state") return answer(200, state());
      if (req.method !== "POST") return answer(404, { ok: false });
      const s = shopOf(p.bot);
      if (path === "/say") return answer(200, say(p));
      if (path === "/start") return answer(200, start(p));
      if (path === "/connect") return answer(200, connect(p));
      if (path === "/press") return answer(200, press(p));
      if (path === "/edit") return answer(200, edit(p as { text: string }));
      if (path === "/delete") return answer(200, remove(p));
      if (path === "/secretary") return answer(200, { secretary: (s.secretary = p.on !== false) });
      if (path === "/webhook") return answer(200, { webhook: (s.webhook = String(p.url ?? "")) });
      if (path === "/revoke") return answer(200, { gone: (s.gone = p.on !== false) });
      if (path === "/fault") {
        if (p.clear) faults.length = 0;
        else faults.push(p as Fault);
        return answer(200, { faults });
      }
      answer(404, { ok: false, error: "There's nothing here by that name." });
    })().catch((e) => answer(400, { ok: false, error: e instanceof Error ? e.message : String(e) }));
  });
  /** Every chat as it is now: "bot/<person>" with the bot itself, "<connection>/<person>" on the owner's account. */
  const state = () => ({
    bots: shops.map((s) => ({ username: s.me.username, secretary: s.secretary, webhook: s.webhook, connections: s.connections, chats: Object.fromEntries(s.chats), waiting: s.updates.length })),
    people: Object.fromEntries(people),
    faults,
    calls: calls.filter((c) => c.method !== "getUpdates").slice(-100),
  });
  await new Promise<void>((ok, no) => server.once("error", no).listen(o.port ?? 0, "127.0.0.1", ok));
  const port = (server.address() as AddressInfo).port;

  return {
    url: `http://127.0.0.1:${port}`,
    port,
    clock,
    calls,
    faults,
    shops,
    owner,
    person,
    say,
    start,
    connect,
    press,
    edit,
    remove,
    push: (update: Record<string, unknown>, bot?: number) => push(shopOf(bot), update),
    state,
    /** The calls of one method so far, or since `from` (an index into calls). */
    of: (method: string, from = 0) => calls.slice(from).filter((c) => c.method === method),
    fault: (f: Fault) => void faults.push(f),
    /** What a customer has in their chat: on the owner's account when it is connected, else with the bot. */
    chat: (who: string | Person, bot?: number) => linesOf(shopOf(bot), person(who).id, connOf(shopOf(bot))?.id),
    /** The owner's own chat with the bot. */
    phone: (bot?: number) => linesOf(shopOf(bot), owner.id),
    close: () => {
      for (const r of open) r.destroy();
      server.closeAllConnections();
      return new Promise<void>((ok) => server.close(() => ok()));
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const at = process.argv.indexOf("--port");
  const f = await telegramFake({ port: at > 0 ? Number(process.argv[at + 1]) : 7801, bots: 2 });
  console.log(`A stand-in for Telegram on ${f.url}\n\n  LINER_TELEGRAM_API=${f.url}\n  Tokens to paste, both made up:\n    @yourshop_bot   ${fakeToken(1)}\n    @yourshop2_bot  ${fakeToken(2)}   ("bot":2 in the calls below)\n\n  curl -X POST ${f.url}/connect\n  curl -X POST ${f.url}/say -d '{"from":"Rina","text":"Hi! How long is shipping to Bandung?"}'\n  curl -X POST ${f.url}/press -d '{"button":"Send"}'\n  curl ${f.url}/state\n\nThe head of this file lists the rest. Ctrl-C ends it.`);
  process.on("SIGINT", () => void f.close().then(() => process.exit(0)));
  process.on("SIGTERM", () => void f.close().then(() => process.exit(0)));
}
