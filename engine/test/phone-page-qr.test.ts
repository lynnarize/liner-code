/*
  The picture a phone is added with (ui/src/phone/qr.ts), against pictures macOS drew of the same words (CIQRCodeGenerator, level M), each
  row written as one number. One wrong square in the marks, the repair, the pattern or its choice makes another picture.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { qr, qrPath } from "../../ui/src/phone/qr.ts";

const rows = (m: boolean[][]) => m.map((r) => BigInt(`0b${r.map((x) => (x ? 1 : 0)).join("")}`).toString(36)).join(" ");
const code = "aB3-".repeat(8);
const DRAWN: [string, number, string][] = [
  ["https://a.test/p/#c=abc", 25, "jvi4f a77sx ej525 el271 ejvx9 a5npd jvfy7 23uo eaa8b 37yf6 hd65s 10c4s da3fb 89181 6fn9y d6zqp 1jz7j 1gr9 jvdjr a7vv5 ej9q2 ekau7 el2ae a5wno jvldr"],
  [`https://harbour.tail1234.ts.net/p/#c=${code}&n=harbour`, 37, "1qpi36v3 w2l9o3l 1a2j28gt 1a0pvzh9 1a0bmp99 wa9tjr5 1qt5f2wv 52y48w 1ay4448s 625585i vhveolv 2aruzpd tazz7xb xvhceg0 1nzp5ke1 jrh3x6a 185cgapx 12ofagbu 3nnj52b 16tmm3ep 122v01qw 8awgfbe 109bso1l b98r08g ld8ng7p xxyaq08 197ocghb 14o9mpmi 101xt14m 6gtwrd 1qr3a3x3 waq9l3v 1a08ju9h 1a0fpj2x 1a0dr37r w39cswp 1qrzgzxb"],
  // As long as Instabox's address with its token is: a size that says which it is (7 and up), two counts of a block's length, and many small marks.
  [`https://7328-main-4f0c.box.example.test/p/?_token=${"k9_Q".repeat(16)}#c=${code}&n=main`, 53, "2g8p27z2sn3 199bkg1hge9 1sns8nw2ue5 1sjpqdvwpr1 1spzc0zzh3x 193gvqokp4x 2g85mwsc2v3 1bsevpkow 1jeiokh99jr 1xx54dc24xa 2c7r664khoc barurtth0p 184d3s0tnua 1xf2bdx8k6p 2b17zz15acl 18fipt8ewn3 c92nbpgxgd t6zuztd8tb bt16gwawrl 1i7mx8627li 1dbx6djyz3m 1h9rcisxl9z stu1l4w20c a2054k0urv 25kdrr4dnge e3e9174r2t 1hn6t0qval5 1gv37u4a8f1 188wuvwlzp4 2fppiljkb9s 570z0t3sqp 101ok7vek4k r98qkmgz38 ujvwnhaa7o 283atpt6z7i 1xvseck5hyy 26khc96ii3v 161akvsq3tr 216tc4secbn 1kyxqhecazi 1j101757b0j wgfgqvxw4y 255yeyl5j63 xljjt2mczz 6jbyxdjqwm 6i45ho3z2 2ga52krb8lw 19d2y0vpq1k 1smrsj0hzhs 1srcwq9wi06 1si7p82kbq2 1945jew6a1x 2g6t4sr63mo"],
  ["Straße 7, 東京, 🐙", 25, "juni7 a6tdt el0f1 ekdi5 eji3h a5u81 jvfy7 1jpc a6yfi jp3x2 dw8n3 600o9 hqdl hlxqa ekz7n e4pqy elw55 1j4j juvdd a5p92 ejoqb ejatn ejuv9 a64mh jv53t"],
];

test("The picture of a link is the one macOS draws of it, square for square, short or as long as Instabox's address with its token", () => {
  for (const [text, side, drawn] of DRAWN) {
    const m = qr(text);
    assert.equal(m.length, side, text);
    assert.ok(m.every((r) => r.length === side));
    assert.equal(rows(m), drawn, text);
  }
});

test("A link of any length gets the smallest picture that holds it, and one no picture holds is refused rather than cut", () => {
  // The most bytes each size holds at level M, by the standard's own table.
  for (const [size, most] of [[1, 14], [2, 26], [6, 106], [7, 122], [9, 180], [10, 213], [20, 666], [40, 2331]]) {
    assert.equal(qr("a".repeat(most)).length, size * 4 + 17, `${most} bytes`);
    if (size < 40) assert.equal(qr("a".repeat(most + 1)).length, size * 4 + 21, `${most + 1} bytes`);
  }
  assert.throws(() => qr("a".repeat(2332)), /too long/);
});

test("The path drawn for a picture covers its dark squares and no other", () => {
  const m = qr(DRAWN[1][0]);
  const seen = m.map((r) => r.map(() => 0));
  for (const [, x, y, w, back] of qrPath(m).matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)) {
    assert.equal(w, back);
    for (let i = 0; i < Number(w); i++) seen[Number(y)][Number(x) + i]++;
  }
  assert.deepEqual(seen, m.map((r) => r.map((on) => (on ? 1 : 0))));
});
