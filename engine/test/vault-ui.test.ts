/*
  What the message box catches (contracts/src/vault.ts keysIn), and the words of Vault's page, cards and catch
  (ui/src/app/settings/vault-words.ts, vault-catch.ts). The keys here are made up in pieces, so no scanner takes this file for a leak.
  Run with `node --test engine/test/vault-ui.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { askingOf, keysIn, toVaultName, type VaultEntry, withoutKeys } from "../../contracts/src/index.ts";
import { swapped } from "../../ui/src/app/key-gate.ts";
import { catchWords, whereOf } from "../../ui/src/app/vault-catch.ts";
import { answeredWords, askWords, rowsOf, staysLine, valueWarning, whoLine } from "../../ui/src/app/settings/vault-words.ts";
import { placeOf } from "../../ui/src/app/settings/places.ts";
import { answersHere } from "../../ui/src/app/card-live-logic.ts";

/** Letters and digits as mixed as a real key's, the same each run. */
const body = (n: number, from = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789") => {
  let out = "";
  for (let i = 0; out.length < n; i++) for (const b of createHash("sha256").update(`${n}:${i}`).digest()) out += from[b % from.length];
  return out.slice(0, n);
};
const hex = (n: number) => body(n, "0123456789abcdef");

test("a key with its maker's mark is found wherever it stands in a message, with a name to save it under", () => {
  const cases: [string, string][] = [
    [`sk_live_${body(24)}`, "STRIPE_LIVE_KEY"],
    [`sk_test_${body(99)}`, "STRIPE_TEST_KEY"],
    [`sk-ant-api03-${body(90)}`, "APP_ANTHROPIC_KEY"],
    [`sk-proj-${body(60)}`, "OPENAI_KEY"],
    [`sk-or-v1-${hex(64)}`, "OPENROUTER_KEY"],
    [`ghp_${body(36)}`, "GITHUB_TOKEN"],
    [`github_pat_${body(22)}_${body(59)}`, "GITHUB_TOKEN"],
    [`xoxb-584920175533-6029481175520-${body(24)}`, "SLACK_TOKEN"],
    [`AIza${body(35)}`, "GOOGLE_KEY"],
    [`npm_${body(36)}`, "NPM_TOKEN"],
    [`hf_${body(34)}`, "HF_TOKEN"],
    [`postgres://app:${body(14)}@db.foreshore.app:5432/tides`, "DATABASE_URL"],
    [`-----BEGIN RSA PRIVATE KEY-----\n${body(64)}\n${body(64)}\n-----END RSA PRIVATE KEY-----`, "PRIVATE_KEY"],
  ];
  for (const [key, name] of cases)
    for (const text of [key, `use ${key} for this`, `"${key}",`, `(${key})`]) {
      const [k, ...more] = keysIn(text);
      assert.ok(k, `${name}: ${text.slice(0, 20)}`);
      assert.deepEqual([text.slice(k.from, k.to), k.name, more.length], [key, name, 0]);
    }
});

test("a key given a name in the text is offered under that name, unless a secret can't have it", () => {
  const key = `sk_test_${body(24)}`;
  assert.equal(keysIn(`PAYMENTS_KEY="${key}"`)[0].name, "PAYMENTS_KEY");
  const ant = keysIn(`ANTHROPIC_API_KEY=sk-ant-api03-${body(90)}`)[0];
  assert.equal(ant.name, "APP_ANTHROPIC_KEY");
  const aws = `export AWS_SECRET_ACCESS_KEY=${body(30)}/${body(9)}`;
  assert.deepEqual([keysIn(aws)[0].name, aws.slice(keysIn(aws)[0].from)], ["AWS_SECRET_ACCESS_KEY", aws.split("=")[1]]);
});

test("no alarm for hashes, ids, public keys, code that reads a key, or a docs' own examples", () => {
  for (const text of [
    `commit ${hex(40)} and sha256:${hex(64)}`,
    "session it_mk3f9a2b0cq7 of thread th_mxynfnhteinllo, uuid 0b0f1c2e-6b7a-4c1d-9e8f-1a2b3c4d5e6f",
    `pk_live_${body(24)} is publishable`,
    "const API_KEY = process.env.STRIPE_API_KEY_FOR_TESTS_2;",
    "ANTHROPIC_API_KEY=sk-ant-api03-your-key-here-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    `sk_test_${"4eC39HqLyjWDarjtT1zdp7dc"} from the docs`,
    "AKIAIOSFODNN7EXAMPLE",
    "sk_" + "live_xxxxxxxxxxxxxxxxxxxxxxxx",
    "postgres://postgres:postgres@localhost:5432/app",
    "postgres://user:password@db.example.com/app",
    "postgres://app:$DB_PASSWORD@db.foreshore.app/tides",
    "CACHE_KEY=week-view-of-tide-table-2 and SSH_KEY=/Users/me/.ssh/id_ed25519.pub",
    `integrity sha512-${body(86)}==`,
    "see https://github.com/acme/tide/pull/42#discussion_r1234567890 and task-sk-123",
    `data:image/png;base64,${body(400)}`,
  ])
    assert.deepEqual(keysIn(text).map((k) => text.slice(k.from, k.to)), [], text.slice(0, 60));
});

test("keys in the ways files write them are found: small letters, YAML, an Azure address, a header, a private key with no END line", () => {
  const cases: [string, string, string][] = [
    ["aws_secret_access_key = ", `${body(24)}/${body(15)}`, "AWS_SECRET_ACCESS_KEY"],
    ["  api_key: ", body(40), "API_KEY"],
    ["DefaultEndpointsProtocol=https;AccountName=x;AccountKey=", `${body(86)}==`, "ACCOUNT_KEY"],
    ["Authorization: Bearer ", body(40), "ACCESS_TOKEN"],
    ["TWILIO_AUTH_TOKEN=", hex(32), "TWILIO_AUTH_TOKEN"],
    ["", `-----BEGIN PRIVATE KEY-----\n${body(64)}\n${body(64)}\n${body(30)}`, "PRIVATE_KEY"],
    ["", `postgres://svc:${body(12)}@db:5432/app`, "DATABASE_URL"],
    ["", `postgres://svc:${body(12)}@sample-db.prod.internal:5432/app`, "DATABASE_URL"],
    ["**", `sk_live_${body(24)}`, "STRIPE_LIVE_KEY"],
    ["_", `sk_live_${body(24)}`, "STRIPE_LIVE_KEY"],
  ];
  for (const [before, key, name] of cases) {
    const text = `${before}${key}${before.startsWith("*") || before === "_" ? before : ""}`;
    assert.deepEqual(keysIn(text).map((k) => [text.slice(k.from, k.to), k.name]), [[key, name]], text.slice(0, 50));
  }
});

test("the marks of more makers are known", () => {
  for (const key of [
    `sk-kimi-${body(64)}`, `sk-lf-${hex(8)}-${hex(4)}-${hex(5).slice(1)}-${hex(6).slice(2)}-${hex(12)}`, `sk_${hex(48)}`, `hvs.${body(90)}`, `glsa_${body(32)}_${hex(8)}`, `NRAK-${body(27).toUpperCase()}`, `ATATT3x${body(180)}`,
    `PMAK-${hex(24)}-${hex(34)}`, `gldt-${body(20)}`, `glrt-${body(20)}`, `csk-${body(48).toLowerCase()}`, `tvly-dev-${body(32)}`, `fw_${body(24)}`, `vcp_${body(56)}`, `${body(14)}.atlasv1.${body(67)}`,
    `M${body(25)}.${body(6)}.${body(38)}`, `EAAA${body(60)}`,
  ])
    assert.equal(keysIn(`it is ${key} ok`)[0]?.to, 6 + key.length, key.slice(0, 12));
});

test("no alarm for a path or a name under a key's name, a checksum behind key-, a site key or a public sign-in token", () => {
  const part = (x: object) => Buffer.from(JSON.stringify(x)).toString("base64url");
  for (const text of ["S3_KEY=uploads/2026/12/hero-image-final-01", "QUERY_KEY=users/list/2026/active-members", `key-${hex(32)}`, "RECAPTCHA_SITE_KEY=6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI", `NEXT_PUBLIC_SUPABASE_ANON_KEY=${part({ alg: "HS256", typ: "JWT" })}.${part({ iss: "supabase", role: "anon" })}.${body(43)}`, "const apiKey = config.providers.v2.primaryKey2;", "tokenKey: settings_page_2_row_14_label"])
    assert.deepEqual(keysIn(text).map((k) => text.slice(k.from, k.to)), [], text.slice(0, 50));
  const own = `SUPABASE_SERVICE=${part({ alg: "HS256", typ: "JWT" })}.${part({ iss: "supabase", role: "service_role" })}.${body(43)}`;
  assert.equal(keysIn(own).length, 1, "the service's own one is a key");
});

test("a text made of the starts of keys costs no more to look through than any other", () => {
  for (const s of ["-----BEGIN PRIVATE KEY-----\n".repeat(8000), "A".repeat(200_000), "key=".repeat(50_000), "a://b:".repeat(40_000), "eyJaaaaaaaaaaaa.".repeat(12_000)]) {
    const from = performance.now();
    keysIn(s);
    assert.ok(performance.now() - from < 400, s.slice(0, 20));
  }
});

test("looking for keys keeps up with typing, in the longest message a box holds", () => {
  const long = `${body(60)} lorem a://b:c@d key: `.repeat(1200);
  const from = performance.now();
  for (let i = 0; i < 10; i++) keysIn(long);
  assert.ok(performance.now() - from < 1500);
});

test("a draft kept for the next start has the key taken out of it", () => {
  const key = `sk_live_${body(24)}`;
  assert.equal(withoutKeys(`use ${key} now`), "use [key taken out] now");
  assert.equal(withoutKeys(`use ${key} now`, ""), "use  now");
  const box = readFileSync(new URL("../../ui/src/app/Composer.tsx", import.meta.url), "utf8");
  assert.match(box, /function keepDraft\(key: string, text: string\) \{\n[^\n]*\n\s*text = withoutKeys\(text, undefined, typedKnown\);/);
  assert.match(box, /JSON\.stringify\(\[\{ text: withoutKeys\(text, undefined, typedKnown\), at: Date\.now\(\) \}/);
});

test("the message box asks the catch before anything leaves it or reads it: a message, an answer to an ask, a plan's changes, the prompt check", () => {
  const box = readFileSync(new URL("../../ui/src/app/Composer.tsx", import.meta.url), "utf8");
  const send = box.slice(box.indexOf("const send = async"), box.indexOf("sending.current = true"));
  assert.ok(send.indexOf("caught.holds") >= 0 && send.indexOf("caught.holds") < send.indexOf("ask.takeSend()"), "before a plan takes the words");
  const go = send.indexOf("if (!(await caught.mayGo(box.current.text))");
  assert.ok(go >= 0 && go < send.indexOf("check.beforeSend()"), "before the prompt check hands the words to its model, and also after Send anyway");
  const keys = box.slice(box.indexOf('e.key === "Enter" && !e.shiftKey && caught.holds'));
  assert.ok(keys.indexOf("caught.point()") < keys.indexOf("ask?.onKey(e)"), "Enter reaches no ask while a key waits");
  assert.match(box, /if \(caught\.holds\) return caught\.point\(\), undefined;/);
});

test("the catch says what it found, offers its name, and changes only the key", () => {
  const text = `Use this key: sk_live_${body(24)} please`;
  const [k] = keysIn(text);
  const w = catchWords([k], { who: "Pilot", vault: true, where: "session" });
  assert.deepEqual([w.title, w.save], ["That looks like a Stripe key", "Save as STRIPE_LIVE_KEY"]);
  assert.match(w.line, /Pilot gets it by name\. Nothing is sent until you choose\.$/);
  assert.equal(swapped(text, k, "STRIPE_LIVE_KEY"), "Use this key: $STRIPE_LIVE_KEY please");
  assert.deepEqual(w.covers(text), [{ from: k.from + 12, to: k.to }], "its start still shows, so you know which key it is");
  assert.equal(catchWords([k], { who: "Pilot", vault: false, where: "session" }).save, undefined, "no Vault to save it in on a server's window");
  assert.match(catchWords([k], { who: "Cursor", vault: true, where: "tool" }).line, /Cursor can't take it by name yet/);
  assert.equal(catchWords([{ from: 0, to: 9, what: "", name: "DB_PASS", known: true }], { who: "Pilot", vault: true, where: "session" }).save, "Use $DB_PASS");
  assert.equal(catchWords([{ from: 0, to: 9, what: "", name: "[OpenRouter key]", known: true }], { who: "Pilot", vault: true, where: "session" }).save, undefined);
});

const entry = (over: Partial<VaultEntry> = {}): VaultEntry => ({ id: "s", name: "A_KEY", projects: ["p"], bots: [], mine: true, ask: "first", createdAt: 1, uses: [], ...over });
const names = (id: string) => ({ p: "foreshore", b1: "Pilot", b2: "Keel" })[id];

test("the catch says what is true where the words go, never that a chat, a side chat or another computer gets a secret", () => {
  const [k] = keysIn(`x sk_live_${body(24)}`);
  const line = (where: Parameters<typeof catchWords>[1]["where"]) => catchWords([k], { who: "Pilot", vault: true, where }).line;
  assert.match(line("bot"), /this chat runs no commands, but the work Pilot starts can ask for it by name/);
  assert.match(line("side"), /a side chat gets no secrets/);
  assert.match(line("remote"), /on another computer gets nothing/);
  for (const w of ["bot", "side", "remote"] as const) assert.doesNotMatch(line(w), /Pilot gets it by name/);
  const of = (t: object | undefined, tool = "claude") => whereOf(t as never, () => tool);
  assert.deepEqual([of(undefined), of({}), of({}, "cursor"), of({ bot: "b" }), of({ sideOf: "t" }), of({ remote: { computerId: "c" } })], ["session", "session", "tool", "bot", "side", "remote"], "the same for the check in front of every other box");
  const box = readFileSync(new URL("../../ui/src/app/Composer.tsx", import.meta.url), "utf8");
  assert.match(box, /where: mirrored \? "remote" : bot \|\| handed\.length \? "bot" : aside \? "side" : takesSecrets\(keyTool\) \? "session" : "tool"/);
});

test("a row says where a secret may be used and by whom, never more than is so", () => {
  assert.equal(whoLine(entry(), names, names), "foreshore · your sessions");
  assert.equal(whoLine(entry({ mine: false, bots: ["b1", "b2", "gone"] }), names, names), "foreshore · Pilot, Keel");
  assert.equal(whoLine(entry({ bots: "all" }), names, names), "foreshore · you, every bot");
  assert.equal(whoLine(entry({ mine: false }), names, names), "foreshore · nobody yet");
  assert.equal(whoLine(entry({ projects: [], bots: "all" }), names, names), "no project yet");
  assert.deepEqual(rowsOf([entry()], [{ id: "anthropic", label: "Anthropic API key", kind: "api", what: "Claude Code", place: "tools" }], "all", "key").map((r) => r.kind), ["api", "env"]);
  assert.deepEqual(rowsOf([entry()], [], "api"), []);
});

test("the ask's card and its answered row say what was asked and what was given", () => {
  const s = { name: "HOOK_SECRET", have: false, project: "foreshore" };
  assert.deepEqual([askWords(s, "Pilot").stands, askWords({ ...s, have: true }, "Pilot").stands], ["Not in your Vault", "In your Vault, not allowed for foreshore yet"]);
  assert.match(askWords(s, "Pilot").line, /a command it runs can read the value/);
  assert.match(askWords({ ...s, onceOnly: true }, "Pilot").line, /not kept/);
  assert.deepEqual([answeredWords("approved", { ...s, how: "once" }), answeredWords("denied", s).before], [{ before: "You allowed", after: "once" }, "You said no to"]);
  assert.equal(askingOf({ kind: "approval", tool: "secret_ask", title: "", fields: [], secret: s }), "Needs HOOK_SECRET");
  assert.equal(answersHere({ risk: "medium", secret: s } as never), false, "never answered from a sidebar card, which has no field for it");
});

test("a value too short to hide, or an ordinary word, is said while it is typed", () => {
  assert.match(valueWarning("3000")!, /won't hide/);
  assert.match(valueWarning("postgres")!, /ordinary word/);
  assert.equal(valueWarning("zq81-value"), undefined);
});

test("moving a bot to a server says which of its secrets stay behind, and nothing when it uses none", () => {
  const list = [entry({ bots: ["b1"] }), entry({ name: "B_KEY", bots: "all" }), entry({ name: "C_KEY" })];
  assert.equal(staysLine(list, [{ id: "b1", name: "Pilot" }], "harbor", "this Mac"), "Secrets stay on this Mac: on harbor Pilot will work without A_KEY, B_KEY.");
  assert.equal(staysLine([entry()], [{ id: "b1", name: "Pilot" }], "harbor", "this Mac"), undefined);
  const login = { id: "l", origin: "http://localhost:5173", user: "u", projects: ["p"], bots: ["keel"], mine: false, createdAt: 1, uses: [] };
  assert.equal(staysLine([], [{ id: "keel", name: "Keel" }], "box", "this Mac", [login]), "Logins stay on this Mac: on box Keel will work without your login for localhost:5173.");
  assert.equal(staysLine([], [{ id: "gull", name: "Gull" }], "box", "this Mac", [login]), undefined);
});

test("Settings opens Vault by its name, and a typed name becomes a variable's", () => {
  assert.equal(placeOf("vault").page, "vault");
  assert.equal(toVaultName("stripe test-key"), "STRIPE_TEST_KEY");
  assert.equal(toVaultName("1st_key"), "ST_KEY");
});
