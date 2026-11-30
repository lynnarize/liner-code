/*
  Liner Code, the whole app, to someone who has never seen it: "Give them one app." In the same
  look as the 0.3.2 ad (a card, big type, the band of dots moving to the song), told another way:
  first the trouble in words (you already have the agents, each in a terminal of its own), then on
  the drop one word a time, each followed by the whole app doing it, filmed live on the Demo build.

  It is cut from the song's bar 56 (100.5 s in): eight quiet bars (beats 0 to 32), then the long
  drop (beats 32 to 96, a word every eight), then the name as the drop falls away. The clock, the
  band, the takes and the drawings are the first ad's (../../power-trip-0.3.2/source/engine.js).
*/
E.cardLeft = edges([[0, FULL], [82, SPLIT, 0.5], [88, FULL, 0.5]]);
E.lookAt = [[-9, "dark"], [82, "light"], [83, "night"], [84, "rose"], [85, "sea"], [87.6, "dark"]];
E.sea = (t, b) => (b >= 85 && b < 87.9 ? clamp((t - tb(85)) / 0.3) * (1 - ramp(b, 87.4, 87.9)) : 0);
E.seaTime = (t) => t - tb(85) + 0.9;

/* Beats 0 to 16: you already have the agents. The tools arrive one a beat. */
say("big intro", "You already have", 357, 236, 0, 15.5, { abs: true, stagger: 0.12, inDur: 0.42 });
say("big intro", "the agents.", 357, 370, 3, 15.5, { abs: true, stagger: 0.12, inDur: 0.42 });
{
  const row = say("tools", TOOLS.map((r) => `<div>${tile(r.b)}<span class="nm">${r.n}</span></div>`).join(""), 357, 610, 7.5, 15.5, { abs: true, how: "cut" });
  [...row.children].forEach((d, k) => it(d, 8 + k, null, { child: true, inDur: 0.24, dy: 26, blur: 14, out: "cut" }));
}

/* Beats 16 to 24: each in a terminal of its own. Seven of them pile up, two a beat. */
say("big intro", "Each in a terminal", 357, 392, 16, 23.4, { abs: true, stagger: 0.1, inDur: 0.4 });
say("big intro", "of its own.", 357, 526, 18.5, 23.4, { abs: true, stagger: 0.1, inDur: 0.4 });
[["claude", 1378, 96], ["codex", 1512, 236], ["opencode", 1316, 372], ["hermes", 1548, 512], ["cursor-agent", 1340, 640], ["grok", 1196, 760], ["agy", 1520, 800]].forEach(([cmd, x, y], k) =>
  say("", `<div class="term"><i><b></b><b></b><b></b></i><u>$</u> ${cmd}<s></s></div>`, x, y, 17 + k * 0.5, 23.4, { abs: true, how: "blur", inDur: 0.2, dy: 18, blur: 10 }));

/* Beats 24 to 32: the answer, before the drop. */
say("big huge", "Give them\none app.", 351, 268, 24, 31.4, { abs: true, how: "pix", inDur: 0.34 });

/*
  Beats 32 to 80: six words, eight beats each. The word alone for a beat and a half, then the whole
  window doing it, with the word under it. Each take plays faster than it was filmed: the ask 2.2
  times, the team 2, the changes 2, the Wall 2.4, the drawing 5.5, the scan 2.6.
*/
const WORDS = [
  { w: "Ask.", low: "Ask", sub: "One ask, and a pair gets to work", take: "ask", mark: "send", at: 4, speed: 2.2 },
  { w: "Team up.", low: "Team up", sub: "A coordinator, a writer, an auditor", take: "team", from: 0.45, to: 6.4 },
  { w: "Review.", low: "Review", sub: "Every change as a diff you can take back", take: "changes", mark: "open", at: 2.5, speed: 2 },
  { w: "Watch.", low: "Watch", sub: "Every live session on one wall", take: "wall", mark: "run", at: 3, speed: 2.4 },
  { w: "Design.", low: "Design", sub: "A canvas your agents draw on", take: "design", mark: "placed", at: 1.48, speed: 5.45 },
  { w: "Secure.", low: "Secure", sub: "Scans, with a second look", take: "sec", from: 0.9, to: 8.45 },
];
WORDS.forEach((s, k) => {
  const a = 32 + k * 8, w = a + 1.5, b = a + 8;
  say("big giant", s.w, 150, 330, a, a + 1.42, { abs: true, how: "blur", inDur: 0.13, dy: 0, blur: 30, outDur: 0.13, max: 1640 });
  shot(s.take, w, b, s.mark ? { mark: s.mark, at: a + s.at, speed: s.speed } : { from: s.from, to: s.to });
  say("big low", s.low, 191, 916, w, b, { abs: true, how: "blur", inDur: 0.16, dy: 0, blur: 22, out: "cut" });
  say("lowsub", s.sub, 0, 916, w + 0.3, b, { right: 191, how: "blur", inDur: 0.22, dy: 8, blur: 10, out: "cut" });
});

/* Beats 80 to 88: yours. The looks, one a beat, then Home's whale. */
say("big giant", "Yours.", 150, 330, 80, 81.42, { abs: true, how: "blur", inDur: 0.13, dy: 0, blur: 30, outDur: 0.13 });
{
  const s = scene("", 81.6, 87.5, { in: "pix", inDur: 0.2 });
  s.innerHTML = codeSidebar();
}
say("big head", "In your\nlook", 78, 262, 81.8, 87.5, { how: "pix", inDur: 0.22 });
[["Dark", 81.9, 82], ["Light", 82, 83], ["A VS Code theme", 83, 84], ["One of your own", 84, 85], ["And a whale on Home", 85, 87.5]].forEach(([w, a, b], k) => say("cap", w, 86, 672, a, b, { how: "blur", inDur: 0.14, dy: 8, blur: 8, out: k === 4 ? "pix" : "cut" }));

/* Beats 88 to 96: what it costs and where it runs, a word every two beats, the last bar with no kick under it. */
say("big giant", "Free.", 150, 330, 88, 89.6, { abs: true, how: "blur", inDur: 0.13, dy: 0, blur: 30, outDur: 0.13 });
say("big giant", "Open source.", 150, 330, 90, 91.6, { abs: true, how: "blur", inDur: 0.13, dy: 0, blur: 30, outDur: 0.13, max: 1640 });
say("big giant", "Mac. Windows.", 150, 330, 92, 95.5, { abs: true, how: "blur", inDur: 0.13, dy: 0, blur: 30, outDur: 0.16, max: 1640 });

/* Beat 96 on: the name, what it is in one line, and where to get it. */
say("end", `${MARK(150)}<span>Liner<b>Code</b></span>`, 0, 372, 96, null, { how: "pix", inDur: 0.34, center: true });
say("tag", "One desktop app for the coding agents you already have.", 0, 592, 100, null, { center: true, stagger: 0.07, inDur: 0.36 });
say("url", "linercode.dev", 0, 690, 103, null, { how: "blur", inDur: 0.4, center: true });
start();
