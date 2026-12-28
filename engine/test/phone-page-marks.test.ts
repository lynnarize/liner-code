/*
  A bot's words on the phone (ui/src/phone/marks.ts): bold, lists, code and links, everything else as it was written, and no link that
  leads anywhere but to a page of the web, or that says it leads somewhere else.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bitsOf, blocksOf, pageAt, type Bit } from "../../ui/src/phone/marks.ts";

const read = (f: string) => readFileSync(new URL(`../../ui/src/phone/${f}`, import.meta.url), "utf8");
const t = (text: string): Bit => ({ is: "text", text });

test("Bold, code, lists and links are read, and what is none of them stays as it was written", () => {
  assert.deepEqual(bitsOf("The **launch *date*** is in `a **b**`, _really_ and 2 * 3 * 4"), [t("The "), { is: "bold", bits: [t("launch *date")] }, t("* is in "), { is: "code", text: "a **b**" }, t(", _really_ and 2 * 3 * 4")]);
  assert.deepEqual(bitsOf("**a `b` [c](https://c.test)** d"), [{ is: "bold", bits: [t("a "), { is: "code", text: "b" }, t(" "), { is: "link", to: "https://c.test/", text: "c", host: "c.test" }] }, t(" d")]);
  assert.deepEqual(bitsOf("** not bold ** and an open `tick"), [t("** not bold ** and an open `tick")]);
  assert.deepEqual(blocksOf("One\ntwo\n\nthree"), [{ is: "words", bits: [t("One\ntwo")] }, { is: "words", bits: [t("three")] }]);
  assert.deepEqual(blocksOf("To do:\n1. The date\n2) The place\n   by the sea\n  - or not\n\nDone"), [
    { is: "words", bits: [t("To do:")] },
    { is: "list", items: [{ bits: [t("The date")], deep: 0, n: 1 }, { bits: [t("The place\nby the sea")], deep: 0, n: 2 }, { bits: [t("or not")], deep: 1 }] },
    { is: "words", bits: [t("Done")] },
  ]);
  assert.deepEqual(blocksOf("## A **big** thing ##\nand more"), [{ is: "words", bits: [{ is: "bold", bits: [t("A big thing")] }] }, { is: "words", bits: [t("and more")] }]);
  assert.deepEqual(blocksOf("| a | b |\n> quoted"), [{ is: "words", bits: [t("| a | b |\n> quoted")] }]);
});

test("Code in a block is kept to the letter, and one that is still being written is code to its end", () => {
  assert.deepEqual(blocksOf("Run:\n```sh\nnpm  run <b>x</b>\n\n**not bold**\n```\nThen"), [{ is: "words", bits: [t("Run:")] }, { is: "code", text: "npm  run <b>x</b>\n\n**not bold**" }, { is: "words", bits: [t("Then")] }]);
  assert.deepEqual(blocksOf("```\nhalf"), [{ is: "code", text: "half" }]);
});

test("Only a page of the web is a link: no script, no file, no name or password in it", () => {
  for (const no of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,x", "file:///etc/passwd", "//a.test", "https:a.test", "/p/do", "mailto:a@b.test", "tel:123", "https://", "https://me:pw@a.test/", "https://bank.test@evil.test/", "intent://x"]) {
    assert.equal(pageAt(no), undefined, no);
    assert.deepEqual(bitsOf(`[press](${no})`).filter((b) => b.is === "link"), [], no);
  }
  assert.equal(pageAt("HTTPS://A.test/x"), "https://a.test/x");
  assert.deepEqual(bitsOf("[<img src=x onerror=1>](https://a.test)"), [{ is: "link", to: "https://a.test/", text: "<img src=x onerror=1>", host: "a.test" }], "and a label is words");
});

test("An address in the words is a link without the marks round it", () => {
  const links = (s: string) => bitsOf(s).flatMap((b) => (b.is === "link" ? [[b.text, b.to, b.host]] : []));
  assert.deepEqual(links("See https://a.test/x_(y), or (https://b.test/z)."), [["https://a.test/x_(y)", "https://a.test/x_(y)", undefined], ["https://b.test/z", "https://b.test/z", undefined]]);
  assert.deepEqual(links("**https://a.test/x**"), []);
  assert.deepEqual((bitsOf("**https://a.test/x**")[0] as { bits: Bit[] }).bits, [{ is: "link", to: "https://a.test/x", text: "https://a.test/x" }]);
  assert.deepEqual(links("xhttps://a.test"), []);
});

test("The site a link really opens stands after its words, whatever they are, unless they are that very site or that very address", () => {
  const host = (s: string) => bitsOf(s).flatMap((b) => (b.is === "link" ? [b.host] : []))[0];
  for (const words of ["Open paypal.com", "paypal.com", "https://paypal.com/login", "evil.example → paypal.com", "evil.example/→paypal.com", "evil.example/paypal.com", "paypal.com (evil.example)", "the plan", "evil.example.", "evi1.example", "evil\u200b.example.org", "\u202emoc.lapyap"]) assert.equal(host(`[${words}](https://evil.example/in)`), "evil.example", words);
  assert.equal(host("[evil.example](https://evil.example/in)"), undefined);
  assert.equal(host("[Evil.example/in](https://evil.example/in)"), undefined);
  assert.equal(host("[https://evil.example/in](https://evil.example/in)"), undefined);
  assert.equal(host("[evil.example](https://evil.example:8443/in)"), "evil.example:8443", "a port is another place");
  // A Cyrillic а is one letter to the eye and another site to the web: said as the web writes it, also where the address stands as it is.
  assert.equal(host("[paypal.com](https://p\u0430ypal.com/)"), "xn--pypal-4ve.com");
  assert.equal(host("See https://p\u0430ypal.com/ now"), "xn--pypal-4ve.com");
  assert.equal(host("[p\u0430ypal.com](https://p\u0430ypal.com/)"), "xn--pypal-4ve.com");
  assert.match(read("Marks.tsx"), /<bdi className="ph-host" dir="ltr">\s*<P\.out size=\{11\} \/>\s*\{b\.host\}/, "drawn as a mark of its own, with a sign no words can draw, kept from what turns the letters round it");
  assert.equal(bitsOf("[\u202emoc.lapyap](https://evil.example)").flatMap((b) => (b.is === "link" ? [b.text] : []))[0], "moc.lapyap");
});

test("A long text full of marks that never close is read in no time", () => {
  const nasty = ["*".repeat(20_000), "`".repeat(20_000), "[".repeat(20_000), "[a](".repeat(5_000), "**a ".repeat(5_000), "https://".repeat(3_000), "- ".repeat(10_000), "`a``b".repeat(4_000)];
  for (const s of nasty) {
    const began = performance.now();
    blocksOf(s);
    assert.ok(performance.now() - began < 1500, `${s.slice(0, 8)}… took ${Math.round(performance.now() - began)} ms`);
  }
});

test("What a bot wrote is built as elements: nothing on the page is ever put in as HTML", () => {
  const dir = new URL("../../ui/src/phone/", import.meta.url);
  for (const f of ["Marks.tsx", "Cards.tsx", "ChatPage.tsx", "App.tsx", "main.tsx", "start.ts", "Grows.tsx", "PhoneFace.tsx"]) assert.doesNotMatch(readFileSync(new URL(f, dir), "utf8"), /dangerouslySetInnerHTML|innerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/, f);
  assert.match(readFileSync(new URL("Marks.tsx", dir), "utf8"), /target="_blank" rel="noopener noreferrer nofollow"/);
});
