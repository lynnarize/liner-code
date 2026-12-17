// A stand-in for a bot's own computer running Liner Code headless ("Grok Bot"), for the computers takes. It speaks the
// Mac's door protocol (contracts/src/computers.ts) exactly as the real headless reporter does (engine/src/headless/
// reporter.ts): it pairs once with a code the Mac made, then pushes its sessions and their items to /computers/v1/events
// (each session as it stands, items whole, an answer being written sent again as it grows), holds one long-poll on its
// inbox, runs what the Mac asks (an answer to an ask) and acks it. What is staged: the sessions and their steps are
// scripted here, no model runs and nothing is attacked; the pairing, the mirrors, the Settings page, and an ask answered
// on the Mac going back through the inbox are the app's own, unchanged.
// The real headless daemon could not be used: its sessions need an OpenCode runner fetched from the internet and a real
// model key, and this rig spends and downloads nothing.
//
//   node bot.mjs pair     turns the Mac's listener on (Settings › Liner MCP's "outside"), makes a code, pairs as "Grok Bot"
//   node bot.mjs seed     pushes its finished sessions once (two done, one waiting to start)
//   node bot.mjs forget   forgets it on the Mac and drops the pairing here
import { rpc } from './rpc.mjs';
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
export const HOME = '/private/tmp/claude-501/s/693465145334/scratchpad/app036/bot';
const PAIRING = HOME + '/pairing.json';
const W = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(HOME, { recursive: true });

// What `liner start` says of a Grok Bot computer (the real one's check: Debian 13 x86_64, 8 cores, 15 GiB, Node 24).
export const FACTS = { platform: 'linux', arch: 'x64', os: 'Debian GNU/Linux 13 (trixie)', cores: 8, memoryTotal: 16 * 2 ** 30, memoryFree: 4.6 * 2 ** 30, node: 'v24.22.1', git: '2.47.3', version: '0.3.6', runners: ['opencode'], maxAgents: 3 };
// Its sessions run on OpenCode Go through OpenCode, as a paired computer's do.
export const AGENT = '@opencode:opencode-go/kimi-k3', MODEL = 'opencode-go/kimi-k3';

async function door() {
  const st = (await rpc('state.get')).result;
  if (st.settings?.outside !== true) { await rpc('settings.save', { outside: true }); await W(1500); }
  return st;
}

export async function pair() {
  await door();
  const p = await rpc('computers.pair', {});
  if (!p.ok) throw new Error(JSON.stringify(p));
  const { code, to } = p.result;
  const r = await fetch(to + '/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, name: 'Grok Bot', facts: FACTS }) });
  const j = await r.json();
  if (!r.ok) throw new Error(JSON.stringify(j));
  writeFileSync(PAIRING, JSON.stringify({ to, ...j, epoch: randomUUID(), seq: 0 }, null, 1));
  console.log('paired', to, j.computerId);
}

export class Bot {
  constructor() { Object.assign(this, JSON.parse(readFileSync(PAIRING, 'utf8'))); this.threads = new Map(); this.polling = false; this.handlers = []; this.log = []; }
  save() { writeFileSync(PAIRING, JSON.stringify({ to: this.to, computerId: this.computerId, key: this.key, epoch: this.epoch, seq: this.seq }, null, 1)); }
  async call(path, o = {}) {
    for (let i = 0; i < 5; i++) {
      const r = await fetch(this.to + path, { method: o.body ? 'POST' : 'GET', headers: { authorization: `Bearer ${this.key}`, 'content-type': 'application/json' }, ...(o.body ? { body: JSON.stringify(o.body) } : {}), signal: o.signal });
      if (r.status === 429) { await W(700); continue; }
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`${path} ${r.status} ${JSON.stringify(j)}`);
      return j;
    }
    throw new Error(path + ' kept answering 429');
  }
  // One push: the sessions named, as they stand, and the events in order.
  async push(events, ids = []) {
    const evs = events.map((event) => ({ seq: ++this.seq, event }));
    const named = new Set([...ids, ...events.map((e) => e.threadId ?? e.thread?.id).filter(Boolean)]);
    const threads = [...named].map((id) => this.threads.get(id)).filter(Boolean);
    const r = await this.call('/events', { body: { epoch: this.epoch, facts: FACTS, threads, events: evs } });
    this.save();
    return r;
  }
  thread(id, patch) { const t = { ...(this.threads.get(id) ?? {}), ...patch, id, updatedAt: Date.now() }; this.threads.set(id, t); return t; }
  // The inbox, one long-poll at a time (a second one reads on the Mac as another copy of the key); each command acked once run.
  awake() {
    if (this.polling) return; this.polling = true; this.ctl = new AbortController();
    (async () => {
      while (this.polling) {
        try {
          const { commands = [] } = await this.call('/inbox?wait=1', { signal: this.ctl.signal });
          for (const c of commands) { this.log.push(c); for (const h of this.handlers) await h(c); }
          if (commands.length) await this.call('/inbox/ack', { body: { ids: commands.map((c) => c.id) } });
        } catch (e) { if (!this.polling) break; console.log('inbox', e.message.slice(0, 200)); await W(1000); }
      }
    })();
  }
  sleep() { this.polling = false; this.ctl?.abort(); }
  on(fn) { this.handlers.push(fn); }
  next(kind) { return new Promise((res) => this.on((c) => { if (c.kind === kind) res(c); })); }
}

// ---- The sessions it has run: a bug hunt on its own copy of the tide tables, scripted ----
const T0 = Date.now();
const base = (id, title, status, extra = {}) => ({ id, title, agent: AGENT, model: MODEL, status, access: 'ask', turns: 1, usage: { inputTokens: 182_000, outputTokens: 9_400, cacheReadTokens: 120_000, costUsd: 0 }, createdAt: T0 - 3_600_000, ...extra });
let n = 0;
const item = (turn, kind, x) => ({ id: `it_bot${Date.now().toString(36)}${(n++).toString(36)}`, turn, at: Date.now(), kind, ...x });
const tool = (turn, toolName, toolKind, title, extra = {}) => item(turn, 'tool', { tool: toolName, toolKind, title, status: 'done', ...extra });

export function finished(t, id, title, ask, steps, said, ago) {
  t.thread(id, base(id, title, 'done', { createdAt: Date.now() - ago, turns: 1 }));
  const its = [item(1, 'user', { text: ask }), item(1, 'turn', { agent: AGENT, model: MODEL, status: 'done', seconds: 400 + (ago % 300) }), ...steps.map((s) => tool(1, ...s)), item(1, 'text', { text: said, streaming: false })];
  return [{ type: 'thread', thread: t.threads.get(id) }, { type: 'timeline', threadId: id, items: its }];
}

export async function seed(t) {
  const ev = [
    ...finished(t, 'th_replay', "Replay last week's attack against staging", "Replay last week's attack against staging from the logs in ops/incident-11-28, and tell me which requests still get through.", [
      ['Read', 'read', 'Read ops/incident-11-28/requests.log'],
      ['Bash', 'exec', 'Run node tools/replay.js --to staging --from ops/incident-11-28', { output: '412 requests replayed · 409 refused · 3 answered 200' }],
      ['Grep', 'search', 'Search for station_id in src/routes'],
    ], 'Of the 412 requests in the log, 409 are now refused. Three still get through, all to `/api/station/:id` with a quote in the id: the route still pastes the id into its SQL. That is the next thing to fix.', 2 * 3_600_000),
    ...finished(t, 'th_fuzz', 'Fuzz the station id route', 'Fuzz /api/station/:id on my copy for an hour and keep every input that changes the answer.', [
      ['Bash', 'exec', 'Run npx fuzz-http --route /api/station/:id --minutes 60', { output: '18,240 inputs · 6 answers that differ · 0 crashes' }],
      ['Write', 'write', 'Write fuzz/station-id.findings.json'],
    ], 'An hour of inputs, 18,240 of them: six change the answer, and every one carries a quote or a comment marker into the query. I kept them in `fuzz/station-id.findings.json` for the fix to test against.', 5 * 3_600_000),
  ];
  await t.push(ev);
}

// The live one: a hunt for injection bugs in the tide feed, a few steps a second apart as its turn streams, ending on an
// ask that waits for the Mac (a session there starts at Asks first, so running the replay against staging asks).
export async function hunt(t, { onAsk, pace = 1, gate } = {}) {
  const id = 'th_hunt' + Date.now().toString(36), title = 'Hunt injection bugs in the tide feed';
  const P = (ms) => W(ms * pace);
  const th = (status, doing) => t.thread(id, base(id, title, status, { createdAt: Date.now() - 20_000, turns: 1, ...(doing ? { doing: { text: doing } } : {}) }));
  const ask = 'Hunt for injection bugs in the tide feed: every place a station id or a date from the request reaches a query or a shell.';
  th('running', 'Reading the feed');
  const turn = item(1, 'turn', { agent: AGENT, model: MODEL, status: 'running' });
  await t.push([{ type: 'thread', thread: t.threads.get(id) }, { type: 'item', threadId: id, item: item(1, 'user', { text: ask }) }, { type: 'item', threadId: id, item: turn }]);
  if (gate) await gate;
  const think = item(1, 'reasoning', { text: '', streaming: true });
  const words = 'The feed takes a station id and a date from the address. I will follow both from the routes to every query and shell call, then try each place with the inputs the fuzzer kept.';
  const send = (its, doing) => { th('running', doing); return t.push([{ type: 'thread', thread: t.threads.get(id) }, ...its.map((x) => ({ type: 'item', threadId: id, item: x }))]); };
  // The answer as it grows, whole each time, as the reporter sends a streaming item.
  for (const k of [0.35, 0.7, 1]) { think.text = words.slice(0, Math.round(words.length * k)); think.streaming = k < 1; await send([think], 'Thinking'); await P(700); }
  const steps = [
    ['Read', 'read', 'Read src/routes/station.js', 'Reading src/routes/station.js'],
    ['Read', 'read', 'Read src/feed/tides.js', 'Reading src/feed/tides.js'],
    ['Grep', 'search', 'Search for db.query( and exec( in src', 'Searching for db.query('],
  ];
  for (const [tl, k, title2, doing] of steps) { const x = tool(1, tl, k, title2, { status: 'running' }); await send([x], doing); await P(650); x.status = 'done'; await send([x], doing); await P(250); }
  const said = item(1, 'text', { text: '', streaming: true });
  const out = 'Two places take the request as it is: `/api/station/:id` puts the id into its SQL, and the feed puts the date into a shell call to `tidecalc`. I will replay the fuzzer\'s six inputs against staging to see which still get through.';
  for (const k of [0.4, 0.75, 1]) { said.text = out.slice(0, Math.round(out.length * k)); said.streaming = k < 1; await send([said], 'Writing'); await P(600); }
  const ap = item(1, 'approval', { tool: 'Bash', title: 'Run node tools/replay.js --to staging --inputs fuzz/station-id.findings.json', risk: 'medium', fields: [{ label: 'Command', value: 'node tools/replay.js --to staging --inputs fuzz/station-id.findings.json' }], state: 'asking', why: [{ kind: 'network', text: 'It sends requests to staging.' }] });
  th('waiting', null); t.threads.get(id).doing = undefined;
  await t.push([{ type: 'thread', thread: t.threads.get(id) }, { type: 'item', threadId: id, item: ap }, { type: 'notify', threadId: id, kind: 'waiting', title, body: 'It asks to run a command' }]);
  onAsk?.();
  // The Mac's answer, from its inbox.
  const c = await t.next('approval');
  ap.state = c.allow ? 'approved' : 'denied'; ap.answeredAt = Date.now();
  const run = tool(1, 'Bash', 'exec', 'Run node tools/replay.js --to staging --inputs fuzz/station-id.findings.json', { status: 'running', input: 'node tools/replay.js --to staging --inputs fuzz/station-id.findings.json' });
  await send([ap, run], 'Replaying 6 inputs against staging');
  await P(1400);
  run.status = 'done'; run.output = '6 inputs · 4 refused · 2 answered 200 (station id with a quote)'; run.seconds = 1;
  await send([run], 'Replaying 6 inputs against staging');
  await P(500);
  // Its last word, and the turn ends.
  const last = item(1, 'text', { text: 'Two of the six still get through, both a station id with a quote in it: `/api/station/:id` is the one to fix first. The date reaches `tidecalc` too, but staging refuses every one of those.', streaming: false });
  turn.status = 'done'; turn.seconds = 41;
  t.thread(id, { ...t.threads.get(id), status: 'done', doing: undefined });
  await t.push([{ type: 'thread', thread: t.threads.get(id) }, { type: 'item', threadId: id, item: last }, { type: 'item', threadId: id, item: turn }, { type: 'notify', threadId: id, kind: 'done', title, body: 'Two inputs still get through' }]);
  return { id, ap };
}

if (process.argv[1]?.endsWith('bot.mjs')) {
  const cmd = process.argv[2];
  if (cmd === 'pair') await pair();
  if (cmd === 'seed') { const t = new Bot(); await seed(t); console.log('seeded'); }
  if (cmd === 'forget') { const t = existsSync(PAIRING) && new Bot(); for (const c of (await rpc('computers.list')).result ?? []) console.log('forget', c.name, (await rpc('computers.forget', { id: c.id })).ok); if (t) rmSync(PAIRING, { force: true }); }
  if (cmd === 'list') console.log(JSON.stringify((await rpc('computers.list')).result, null, 1));
}
