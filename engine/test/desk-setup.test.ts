/*
  What the person's own computer does for bots' computers on a server (engine/src/desk/setup.ts), with an ssh that is a script here: setting it
  up as its administrator, one line for the Terminal where only the person can say yes, and a login of their Vault for the page in front.
*/
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { DeskHelp } from "../src/desk/setup.ts";
import { until } from "./bots-stand-in.ts";
import { tmpdir } from "./temp.ts";

/** An ssh that answers the first look with `who`, and runs nothing of the second but says what `end` says. */
function helper(who: string, end: string, o: { site?: string; status?: () => Promise<unknown>; route?: string[] } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "lc-desk-")));
  const ssh = join(dir, "ssh");
  writeFileSync(ssh, `#!/bin/sh\nin=$(cat)\nprintf '%s\\n' "$*" >> ${dir}/args\ncase "$in" in *'LINER user='*) printf '${who}';; *) printf '%s' "$in" > ${dir}/script; printf '${end}';; esac\n`);
  chmodSync(ssh, 0o755);
  const asked: { method: string; params: Record<string, unknown> }[] = [];
  const h = new DeskHelp({
    desks: () => assert.fail("nothing of it is on this computer") as never,
    servers: () => ({
      list: () => ({ servers: [{ id: "srv_1", target: "ana@box.example" }] }),
      rpcVia: async (_id: string, method: string, params: Record<string, unknown>) => (asked.push({ method, params }), method === "desk.site" ? { origin: o.site } : method === "desk.fill" ? { user: true, password: true } : ((await o.status?.()) ?? { list: [] })),
    }) as never,
    vault: () => ({ ready: async () => {}, logins: { kept: [{ id: "log_1", origin: "https://shop.example", user: "me", password: "pw-1" }, { id: "log_2", origin: "https://bank.example", user: "me", password: "pw-2" }] } }) as never,
    env: { PATH: "/usr/bin:/bin" },
    ...(o.route ? { environments: () => ({ route: () => ({ args: async () => o.route }), before: () => [] }) as never } : {}),
    ssh,
  });
  const goes = async () => {
    h.setUp({ serverId: "srv_1", again: true });
    await until(() => ["done", "failed", "terminal"].includes(h.setUp({ serverId: "srv_1" }).step), "it ends");
    return h.setUp({ serverId: "srv_1" });
  };
  return { h, dir, asked, goes, args: () => readFileSync(join(dir, "args"), "utf8") };
}

test("A server whose account may change the system is set up in one press, and looks at itself after", async () => {
  const x = helper("LINER user=ana\\nLINER uid=1000\\nLINER sudo=free\\n", "LINER step=packages\\nLINER step=fence\\nLINER desk=1\\n");
  assert.equal((await x.goes()).step, "done");
  assert.match(x.args(), /sudo -n sh -s/);
  assert.match(readFileSync(join(x.dir, "script"), "utf8"), /ana ALL=\(liner-desk1/);
  assert.equal(x.asked.filter((a) => a.method === "desk.status").length, 2);
});

test("Where the administrator needs a password it is one line for the Terminal, and nothing was changed there", async () => {
  const x = helper("LINER user=ana\\nLINER uid=1000\\nLINER sudo=\\n", "");
  const r = await x.goes();
  assert.equal(r.step, "terminal");
  assert.match(r.line!, /^ssh .*-t.* ana@box\.example .*sudo sh/);
  assert.equal(x.args().trim().split("\n").length, 1, "only the look");
});

test("What stopped it is said in words, and pressed again it begins anew", async () => {
  const x = helper("LINER user=ana\\nLINER uid=0\\nLINER sudo=\\n", "LINER fail=disk\\n");
  const r = await x.goes();
  assert.equal(r.step, "failed");
  assert.match(r.why!, /less than 2 GB of disk/);
  assert.equal(x.h.setUp({ serverId: "srv_1", again: true }).step, "look");
  await until(() => x.h.setUp({ serverId: "srv_1" }).step === "failed", "it ends again");
  const old = helper("", "", { status: () => Promise.reject(new Error("Unknown method desk.status")) });
  assert.match((await old.goes()).why!, /Update Liner Code on this server first/);
  assert.throws(() => x.h.setUp({ serverId: "srv_other" }), /isn't in Liner Code's list/);
});

test("A window hears only which logins there are for the site in front, and one for another site is never sent there", async () => {
  const x = helper("", "", { site: "https://shop.example" });
  const at = { botId: "bot_1", view: "dv_1", serverId: "srv_1" };
  assert.deepEqual(await x.h.logins(at), { origin: "https://shop.example", logins: [{ id: "log_1", user: "me" }] });
  await assert.rejects(x.h.signIn({ ...at, login: "log_2" }), /another site's/);
  assert.ok(!x.asked.some((a) => a.method === "desk.fill"));
  assert.deepEqual(await x.h.signIn({ ...at, login: "log_1" }), { user: true, password: true });
  assert.equal(x.asked.at(-1)!.params.origin, "https://shop.example");
  assert.deepEqual((await helper("", "").h.logins(at)).logins, []);
});

test("On an Instabox computer the line asks ssh for the terminal before it names the computer, or it would be run there as a command", async () => {
  const x = helper("LINER user=ana\\nLINER uid=1000\\nLINER sudo=\\n", "", { route: ["-F", "/keys/box 1.conf", "--", "box1"] });
  const r = await x.goes();
  assert.equal(r.step, "terminal");
  assert.match(r.line!, /^ssh -t -F '\/keys\/box 1\.conf' -- box1 'echo [^']+sudo sh'$/);
});
