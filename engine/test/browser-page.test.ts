/*
  How the Browser asks the page in its frame for what an agent wants (ui/src/app/browser-page.ts), with a stand-in for the frame:
  nothing is asked before a page is there to hear it, why there is none is said at once and in words that are true, and a click is
  never done twice. Run with `node --test engine/test/browser-page.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { AGAIN_MAX, CLOSED, NO_PAGE, PageTalk, type Stand } from "../../ui/src/app/browser-page.ts";

type Sent = { to: string } & Record<string, unknown>;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A Browser with nothing in it yet, whose engine gives a new address on each reload unless told not to. */
function browser(at: Partial<Stand> = {}, o: { moved?: boolean } = {}) {
  let stand: Stand = { turn: 0, looked: true, at: "index.html", file: true, failed: null, down: null, frame: null, ...at };
  const sent: Sent[] = [];
  const reloads: boolean[] = [];
  const show = (to: Partial<Stand>) => ((stand = { ...stand, ...to }), talk.stir());
  const talk: PageTalk = new PageTalk(
    () => stand,
    (message, to) => void (stand.frame && sent.push({ to, ...message })),
    async (anyway) => {
      reloads.push(anyway);
      if (!anyway && !o.moved) return false;
      show({ turn: stand.turn + 1, frame: {} });
      return true;
    },
  );
  /** A page comes up in the frame there: it speaks, then has loaded. */
  const page = (doc: string, frame = stand.frame!) => (talk.heard(frame, doc), talk.loaded(frame));
  const answer = (value: unknown = { text: "Tides" }) => talk.answered(String(sent.at(-1)!.reqId), { ok: true, value });
  return { talk, sent, reloads, show, page, answer, frame: () => stand.frame! };
}
const soon = (ms = 3000) => Date.now() + ms;
const said = (p: Promise<unknown>) => p.then(() => assert.fail("it went ahead"), (e: Error) => e.message);

test("A read that opens the Browser itself waits for the page it opens, instead of asking a frame that isn't there yet", async () => {
  const b = browser({ looked: false, at: null, file: false });
  let ready = false;
  const wait = b.talk.ready({ by: soon() }).then(() => (ready = true));
  // The look for servers and pages comes back, the folder's page is picked, and its frame is drawn: no word from it yet.
  await pause(20);
  b.show({ looked: true, at: "index.html", file: true });
  b.show({ frame: {} });
  await pause(20);
  assert.equal(ready, false, "asked before the page could hear it");
  b.page("one");
  await wait;
  const read = b.talk.ask("read", {}, soon());
  assert.equal(b.sent.length, 1);
  b.answer();
  assert.deepEqual(await read, { text: "Tides" });
});

test("A page that stands there and speaks is asked at once", async () => {
  const b = browser({ frame: {} });
  b.page("one");
  const from = Date.now();
  await b.talk.ready({ by: soon() });
  assert.ok(Date.now() - from < 50);
});

test("With no page open an agent hears so at once, and what to open", async () => {
  const b = browser({ at: null, file: false });
  const from = Date.now();
  assert.equal(await said(b.talk.ready({ by: soon() })), NO_PAGE);
  assert.ok(Date.now() - from < 50);
  assert.match(NO_PAGE, /browser_open/);
});

test("A file is never said to have a dev server, and a server that stopped is named with the tool that runs it", async () => {
  const file = await said(browser({ frame: {} }).talk.ready({ by: soon(60) }));
  assert.match(file, /^index\.html is still loading\./);
  assert.doesNotMatch(file, /server/);
  assert.match(await said(browser({ at: "localhost:5173", file: false, frame: {} }).talk.ready({ by: soon(60) })), /^localhost:5173 is still loading: its dev server hasn't sent the page yet/);
  const down = await said(browser({ at: "localhost:5173", file: false, down: { name: "web", starting: false } }).talk.ready({ by: soon() }));
  assert.match(down, /its dev server web has stopped\. server_start with the name web/);
  assert.match(await said(browser({ at: "localhost:80", file: false, failed: "That isn't a port on this Mac." }).talk.ready({ by: soon() })), /couldn't open localhost:80: That isn't a port/);
});

test("A page that loads without a word is loaded again once, at an address asked for afresh, and then used", async () => {
  const b = browser({ frame: {} });
  // The engine started again on other ports: the browser's own error page loaded, with nothing of ours in it.
  b.talk.loaded(b.frame());
  const wait = b.talk.ready({ by: soon() });
  await pause(1100);
  assert.deepEqual(b.reloads, [true]);
  b.page("two");
  await wait;
  // Silent a second time too, it is said, and not loaded a third time.
  const c = browser({ frame: {} });
  c.talk.loaded(c.frame());
  const no = said(c.talk.ready({ by: soon(5000) }));
  await pause(1100);
  c.talk.loaded(c.frame());
  assert.match(await no, /without the script Liner Code reads a page by, a second time too/);
  assert.deepEqual(c.reloads, [true]);
});

test("A page that went on to another site is left there, where the person may be signing in, and a picture of it can still be taken", async () => {
  const b = browser({ at: "localhost:5173/login", file: false, frame: {} });
  b.page("one");
  b.talk.loaded(b.frame());
  const frame = b.frame();
  assert.match(await said(b.talk.ready({ by: soon() })), /went on from localhost:5173\/login to a page Liner Code can't read or work, on another site/);
  await b.talk.ready({ by: soon(), sight: true });
  assert.equal(b.frame(), frame, "it was loaded again over the person's sign-in");
});

test("A page just opened is waited for, not the one that stood there before it", async () => {
  const b = browser({ frame: {} });
  b.page("old");
  const past = { turn: 0, frame: b.frame() };
  let ready = false;
  const wait = b.talk.ready({ by: soon(), past }).then(() => (ready = true));
  b.talk.stir();
  await pause(20);
  assert.equal(ready, false, "the page before was taken for the one that was opened");
  b.show({ turn: 1, frame: {} });
  b.page("new");
  await wait;
});

test("A dev server's page kept from last time isn't read until it is known whether its server still runs", async () => {
  const b = browser({ looked: false, at: "localhost:5999", file: false, frame: {} });
  b.page("the proxy's note that nothing answers");
  let ready = false;
  const wait = b.talk.ready({ by: soon() }).then(() => (ready = true));
  await pause(30);
  assert.equal(ready, false);
  b.show({ looked: true, at: "index.html", file: true, frame: {} });
  b.page("index");
  await wait;
});

test("A read under way when the page loads again is asked of the page that took its place", async () => {
  const b = browser({ frame: {} });
  b.page("one");
  const read = b.talk.ask("read", {}, soon());
  b.talk.heard(b.frame(), "two");
  assert.equal(b.sent.length, 2);
  assert.equal(b.sent[0].reqId, b.sent[1].reqId);
  b.answer();
  assert.deepEqual(await read, { text: "Tides" });
});

test("A click, words, a key or a login goes to the page once: another page that loads before it was taken up never gets it, and nobody claims it wasn't done", async () => {
  for (const op of ["click", "type", "press", "fill"]) {
    const b = browser({ frame: {} });
    b.page("one");
    const done = said(b.talk.ask(op, { target: "Buy" }, soon()));
    b.talk.heard(b.frame(), "two");
    const why = await done;
    assert.equal(b.sent.length, 1, `${op} went to the next page as well`);
    assert.match(why, /^Another page loaded in the Browser just then\./, op);
    // A page can make up another page's name while the click is on its way: that nothing was done is more than is known.
    assert.doesNotMatch(why, /Nothing was done/, op);
    if (op !== "fill") assert.match(why, /isn't known whether it was done before that: look with browser_read before you do it again/, op);
  }
  // What only looks is asked again.
  for (const op of ["read", "shown", "form"]) {
    const b = browser({ frame: {} });
    b.page("one");
    const look = b.talk.ask(op, {}, soon());
    b.talk.heard(b.frame(), "two");
    assert.equal(b.sent.length, 2, op);
    b.answer();
    await look;
  }
});

test("A page that keeps loading again, or says it does, is asked a few times and no more, and that is said", async () => {
  const b = browser({ frame: {} });
  b.page("one");
  const read = said(b.talk.ask("read", {}, soon(20_000)));
  for (let i = 0; i < 500; i++) b.talk.heard(b.frame(), `made up ${i}`);
  assert.equal(b.sent.length, 1 + AGAIN_MAX);
  assert.match(await read, /^index\.html keeps loading again before it can answer/);
});

test("A click that was done stays done when the page can't be read after it", async () => {
  const b = browser({ frame: {} });
  b.page("one");
  const shown: unknown[] = [];
  const done = b.talk.does("click", { target: "Next" }, soon(), async (answer) => void shown.push(answer), async () => assert.fail("The Browser went on to another site."));
  b.answer({ did: "clicked", at: { x: 1, y: 2 } });
  assert.equal(await said(done), "Clicked, so don't do it again. The Browser went on to another site.");
  assert.deepEqual(shown, [{ did: "clicked", at: { x: 1, y: 2 } }]);
  // One the page refused wasn't done: its own words, and nothing is read.
  const no = b.talk.does("click", { target: "9" }, soon(), async () => assert.fail("shown"), async () => assert.fail("read"));
  b.talk.answered(String(b.sent.at(-1)!.reqId), { ok: false, error: "Nothing on the page matches 9." });
  assert.equal(await said(no), "Nothing on the page matches 9.");
});

test("A Browser put away in the middle of a look says so at once, and one that comes back is waited for again", async () => {
  const b = browser({ frame: {} });
  b.page("one");
  const from = Date.now();
  const read = said(b.talk.ask("read", {}, soon(20_000)));
  const click = said(b.talk.ask("click", { target: "Buy" }, soon(20_000)));
  const taken = said(b.talk.ask("click", { target: "Next" }, soon(20_000)));
  b.talk.took(String(b.sent.at(-1)!.reqId));
  b.show({ turn: 1, frame: {} });
  const wait = said(b.talk.ready({ by: soon(20_000) }));
  b.talk.open(false);
  assert.equal(await read, CLOSED);
  assert.equal(await wait, CLOSED);
  assert.match(await click, /closed[\s\S]*isn't known whether it was done/);
  assert.match(await taken, /closed[\s\S]*It was done, so don't do it again/);
  assert.equal(await said(b.talk.ready({ by: soon(20_000) })), CLOSED);
  assert.ok(Date.now() - from < 500);
  b.talk.open(true);
  b.page("two");
  await b.talk.ready({ by: soon() });
});

test("A click that led to another page is done, though the page it was made on went before it could say so", async () => {
  const b = browser({ frame: {} });
  b.page("one");
  const click = b.talk.ask("click", { target: "Next" }, soon());
  b.talk.took(String(b.sent[0].reqId));
  b.talk.heard(b.frame(), "two");
  await click;
  assert.equal(b.sent.length, 1);
});

test("A page too busy to hear a click is given a time it must be taken up by, and the agent hears that nothing was done", async () => {
  const b = browser({ frame: {} });
  b.page("one");
  const by = soon(80);
  const why = await said(b.talk.ask("click", { target: "Buy" }, by));
  assert.equal(b.sent[0].until, by);
  assert.match(why, /too busy to answer[^.]*\. Nothing was done on it, and nothing will be/);
});

test("A click the page took up and never came back from is said to be done, so it isn't done again", async () => {
  const b = browser({ frame: {} });
  b.page("one");
  const click = said(b.talk.ask("click", { target: "Start" }, soon(80)));
  b.talk.took(String(b.sent[0].reqId));
  assert.match(await click, /It was done, so don't do it again\./);
});
