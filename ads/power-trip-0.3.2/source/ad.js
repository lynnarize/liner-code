/*
  Liner Code 0.3.2, cut to "Power Trip" from 0:14 in the shape of the reference the owner gave: the
  app's sidebar drawn large on the left, a card with big type on the right, a band of square dots
  along its foot that moves to the song, words that come into focus and leave in squares.

  Beat 0 is the song's bar 8 (14.5 s in), the drums come in on beat 32 and the drop is beat 64.
  What is shared with the other ad (the clock, the band, the takes, the sidebar) is in engine.js;
  here is only what happens on which beat.
*/
E.cardLeft = edges([[0, FULL], [8.5, SPLIT], [48.4, WIDE], [60.5, SPLIT], [72, FULL, 0.5], [90.3, SPLIT, 0.4], [96.3, FULL, 0.8]]);
E.lookAt = [[-9, "dark"], [90, "light"], [91, "night"], [92, "rose"], [93, "sea"], [95.6, "dark"]];
E.sea = (t, b) => (b >= 93 && b < 95.8 ? clamp((t - tb(93)) / 0.3) * (1 - ramp(b, 95.3, 95.8)) : 0);
E.seaTime = (t) => t - tb(93) + 0.9;

const MORE = [
  { b: "claudecode", t: "Fix the label for times past noon", u: "Finished", m: "14m", s: "review" },
  { b: "codex", t: "Update the README with the feed's limits", u: "1 file to review", m: "22m", s: "review", wt: 1 },
  { b: "opencode", t: "Support tide heights in feet", u: "Approve the edit?", m: "31m", s: "ask" },
  { b: "hermes", t: "Cache the feed for an hour", u: "Finished", m: "1h", s: "review" },
];

/* Beats 0 to 8, the card across the whole frame: what this is. */
say("big intro", "Liner Code 0.3.2", 357, 392, 0, 7.3, { abs: true, stagger: 0.12, inDur: 0.42 });
say("big intro", "puts your agents on one team", 357, 526, 4, 7.3, { abs: true, stagger: 0.1, inDur: 0.42 });

/* Beats 8 to 22: the tools, one every two beats, each a session in the sidebar. */
{
  const s = scene("sA", 7.9, 22.2);
  s.innerHTML = `${topRow()}<div class="hd" style="top:156px;width:774px">Sessions<span class="r">${ic("sliders", 36)}</span></div><div class="rows" style="top:236px;width:858px">${TOOLS.map((r) => rowHtml(r, "A")).join("")}</div>`;
  [...s.querySelectorAll(".row")].forEach((r, k) => it(r, 8 + k * 2, null, { child: true, inDur: 0.26, dy: 22, blur: 12, out: "cut" }));
  TOOLS.forEach((r, k) => {
    const a = 8 + k * 2, b = a + 1.62;
    say("", tile(r.b), 84, 236, a, b, { how: "blur", inDur: 0.2, dy: 0, blur: 14, outDur: 0.15 });
    say("big name", r.n, 78, 436, a, b, { how: "blur", inDur: 0.22, dy: 0, blur: 26, outDur: 0.15, max: 880 });
    say("sub", `${r.l1}<i>${r.l2}</i>`, 84, 672, a + 0.3, b, { how: "blur", inDur: 0.26, dy: 10, blur: 12, outDur: 0.15, max: 870 });
  });
}

/* Beats 22 to 48: one session's team. It starts, one agent opens, the writer's branch is landed. */
const SESSION = "Add an alert for spring tides";
const steps = [];
let stepsBox, landPill;
{
  const s = scene("sB", 23.1, 47.45);
  s.innerHTML = `${topRow()}<div class="title"><span>${SESSION}</span><i class="cv">${ic("chevD", 30)}</i></div>
    <div class="tcard"><div class="th"><i class="cv">${ic("chevD", 30)}</i>Teamwork<small class="su" style="flex:1;position:relative;height:40px"></small><span class="r"></span></div><div class="body"></div></div>`;
  turns(s.querySelector(".th small"), [["2 working, 1 waits for a slot", 23.6, 41], ["1 working, 2 finished", 41, 43.5], ["3 finished", 43.5, null]]);
  turns(s.querySelector(".th .r"), [["Pause", 23.6, 43.5]]);
  const body = s.querySelector(".body");
  /** One member: its marks in turn, its name, what it is doing in turn, and what stands at its right end. */
  const member = (inset, name, marks, doing, glyph, a) => {
    const r = el(`<div class="trow${inset ? " in" : ""}"><span class="lead"></span><div class="tx"><div class="ti">${name}</div><div class="su"></div></div><div class="rt">${glyph ? brand(glyph, 28) : ""}</div></div>`);
    body.appendChild(r);
    for (const [kind, from, to] of marks) { const m = el(st(kind)); m.style.gridArea = "1 / 1"; r.querySelector(".lead").appendChild(m); it(m, from, to, { child: true, in: "cut", out: "cut" }); }
    turns(r.querySelector(".su"), doing);
    it(r, a, null, { child: true, inDur: 0.26, dy: 20, blur: 12, out: "cut" });
    return r;
  };
  member(false, "Coordinator", [["work", 24, 43.5], ["tick", 43.5, null]], [["Coordinating 2 active", 24, 41], ["Coordinating 1 active", 41, 43.5], ["Rests, with a branch to land", 43.5, 44.3], ["Rests: all landed", 44.3, null]], "claudecode", 24);
  const writer = member(true, "Writes the alert", [["work", 25, 40.5], ["tick", 40.5, null]],
    [["Starts in its own worktree", 25, 33], ["Search for tideHeight", 33, 34], ["Read src/tides.js", 34, 35], ["Edit src/alerts.js", 35, 36.5], ["Run npm test", 36.5, 40.5], ['<span class="mono" style="position:static">liner/alert <b class="plus">+42</b> <b class="minus">−3</b></span>', 40.5, null]], "codex", 25);
  const wr = writer.querySelector(".rt");
  wr.insertAdjacentHTML("afterbegin", '<span class="mono"></span>');
  counters.push({ el: wr.querySelector(".mono"), a: 25, b: 40.5 });
  it(wr, 25, 41.8, { child: true, in: "cut", out: "fade", outDur: 0.12 });
  const landed = el(`<span class="pill done">${ic("check", 30)}Landed</span>`);
  landPill = el('<span class="pill">Land into checkout</span>');
  writer.append(landPill, landed);
  it(landPill, 42, 44.22, { child: true, inDur: 0.2, dy: 8, blur: 8, out: "cut" });
  it(landed, 44.22, null, { child: true, inDur: 0.16, dy: 0, blur: 8, out: "cut" });
  // The writer's steps, which open under its row and close again.
  stepsBox = el('<div class="steps"></div>');
  body.appendChild(stepsBox);
  [["Search for tideHeight", 33, 34], ["Read src/tides.js", 34, 35], ["Edit src/alerts.js", 35, 36.5], ["Run npm test: 14 passed", 36.5, 38.5]].forEach(([words, a, done]) => {
    const row = el(`<div class="step"><span class="lead" style="width:31px;height:31px;display:grid"></span>${words}</div>`);
    for (const [kind, from, to] of [["work", a, done], ["tick", done, null]]) { const m = el(st(kind)); m.style.gridArea = "1 / 1"; row.querySelector(".lead").appendChild(m); it(m, from, to, { child: true, in: "cut", out: "cut" }); }
    stepsBox.appendChild(row);
    it(row, a, null, { child: true, inDur: 0.2, dy: 10, blur: 8, out: "cut" });
    steps.push(a);
  });
  const reader = member(true, "Reads the feed", [["work", 26, 38], ["tick", 38, null]], [["Read src/tides.js", 26, 29], ["Fetch tidesandcurrents.noaa.gov", 29, 33], ["Read src/feed.js", 33, 38], ["Reported: 2 places to change", 38, null]], "opencode", 26);
  reader.querySelector(".rt").insertAdjacentHTML("afterbegin", '<span class="mono"></span>');
  counters.push({ el: reader.querySelector(".mono"), a: 26, b: 38 });
  member(true, "Checks the writer", [["ring", 27, 41], ["work", 41, 43.5], ["tick", 43.5, null]], [["Waits for a slot", 27, 41], ["Reads the writer's worktree", 41, 43.5], ["Nothing to fix", 43.5, null]], "claudecode", 27);

  say("big head", "Start\na team", 78, 262, 24, 31.4, { how: "pix", inDur: 0.3 });
  say("sub", "/teamwork, on every tool", 84, 668, 26, 31.4);
  say("big head", "Open any\nagent", 78, 262, 32, 39.4, { how: "pix", inDur: 0.26 });
  say("sub", "Its steps, as it works", 84, 668, 34, 39.4);
  say("big head", "Only you\nland it", 78, 262, 40, 47.3, { how: "pix", inDur: 0.26 });
  say("sub", "Each writer in its own worktree", 84, 668, 42, 47.3, { max: 870 });
}

/* Beats 48 to 60: every session and what its row says, the list a size up and moving. */
const FOCUS = ["status", "needs", "tool", "worktree", "time"];
let detail, listWords;
{
  const s = scene("sC", 48.1, 59.5);
  const rows = [...TOOLS.map((r, i) => ({ ...r, wt: i === 0 || i === 2 || i === 5 })), ...MORE];
  s.innerHTML = `<div class="hd" style="top:34px;width:896px;left:48px;font-size:42px">Sessions<span class="r">${ic("sliders", 42)}</span></div>
    <div style="position:absolute;left:0;top:118px;width:990px;height:838px;overflow:hidden"><div class="rows sC" style="top:0;width:990px">${rows.map((r) => rowHtml(r, "C")).join("")}</div></div>${foot("Code", 990)}`;
  detail = s;
  rise([...s.querySelectorAll(".row")], 48.1, 0.04);
  say("big head2", "Every session\nevery detail", 70, 236, 48, 59.5, { how: "pix", inDur: 0.3, max: 770 });
  listWords = [...say("list", ["status", "what it needs", "tool", "worktree", "time"].map((w) => `<div>${w}</div>`).join(""), 72, 560, 49, 59.5, { how: "blur" }).children];
}

/* Beats 60 to 72: the riser, then the drop. Who works, four ways. */
const WAYS = [
  { n: "Pair", sub: "A lead and its sidekick", note: "a lead and its sidekick", rows: [[0, "Lead", "work", "Plans, decides, reads the work", "claudecode"], [0, "Sidekick", "work", "Works the brief beside it", "codex"]] },
  { n: "Teamwork", sub: "Sized to the job, audited at the end", note: "2 working, 1 waits for a slot", rows: [[0, "Coordinator", "work", "Coordinating 2 active", "claudecode"], [1, "Writes the alert", "work", "In its own worktree", "codex"], [1, "Reads the feed", "work", "Read src/tides.js", "opencode"], [1, "Checks the writer", "ring", "Waits for a slot", "claudecode"]] },
  { n: "Swarm", sub: "Agents run among themselves", note: "4 on one board", rows: [[0, "Looks at the feed", "work", "Posts to the board", "claudecode"], [0, "Writes fixtures", "work", "Woken when someone names it", "opencode"], [0, "Runs the tests", "work", "Posts to the board", "hermes"], [0, "Writes the alert", "work", "In its own worktree", "codex"]] },
  { n: "Reviewer", sub: "Another maker's model reads it", note: "reads every change", rows: [[0, "Lead", "tick", "Changed src/alerts.js", "claudecode"], [0, "Reviewer", "work", "Reads it against five criteria", "gemini"]] },
];
{
  const s = scene("sB", 62, 71.6);
  s.innerHTML = `${topRow()}<div class="title"><span>${SESSION}</span><i class="cv">${ic("chevD", 30)}</i></div>`;
  WAYS.forEach((w, k) => {
    const a = 64 + k * 2;
    const c = el(`<div class="tcard"><div class="th"><i class="cv">${ic("chevD", 30)}</i>${w.n}<small>${w.note}</small></div>${w.rows.map(([inset, name, kind, doing, glyph]) => `<div class="trow${inset ? " in" : ""}"><span class="lead">${st(kind)}</span><div class="tx"><div class="ti">${name}</div><div class="su">${doing}</div></div><div class="rt">${brand(glyph, 28)}</div></div>`).join("")}</div>`);
    s.appendChild(c);
    it(c, a, k === 3 ? null : a + 2, { child: true, in: "cut", out: "cut" });
    rise([...c.children], a, 0.03, { inDur: 0.16 });
    say("big name", w.n, 78, 376, a, a + 1.66, { how: "blur", inDur: 0.14, dy: 0, blur: 26, outDur: 0.13, max: 880 });
    say("sub", w.sub, 84, 600, a, a + 1.66, { how: "blur", inDur: 0.2, dy: 10, blur: 10, outDur: 0.13, max: 870 });
  });
  say("lbl", "Run it your way", 86, 300, 61, 71.5, { stagger: 0.1 });
  // The bar before the drop: the four names go by in grey, two a beat, as the song winds up.
  WAYS.forEach((w, k) => say("big name tease", w.n, 78, 376, 62 + k * 0.5, 62.5 + k * 0.5, { how: "cut", out: "cut", max: 880 }));
}

/*
  Beats 72 to 90: the three faces, six beats each, the whole window filmed live on the Demo build.
  Code is a Teamwork session starting (about 2.2 times its real pace), Design is the agent drawing
  seven frames (about 5.8 times), Security goes from Findings into a finding (about 2.8 times).
*/
[
  { n: "Code", sub: "A team at work on your code", take: "team", from: 0.45, to: 6.4 },
  { n: "Design", sub: "A canvas your agents draw on", take: "design", from: 5.9, to: 21.5 },
  { n: "Security", sub: "Scans, with a second look", take: "sec", from: 0.9, to: 8.4 },
].forEach((f, k) => {
  const a = 72 + k * 6, b = a + 6;
  shot(f.take, a, b, { from: f.from, to: f.to });
  say("big low", f.n, 191, 916, a, k === 2 ? 89.7 : b, { abs: true, how: "blur", inDur: 0.16, dy: 0, blur: 22, out: k === 2 ? "pix" : "cut", outDur: 0.14 });
  say("lowsub", f.sub, 0, 916, a + 0.3, k === 2 ? 89.7 : b, { right: 191, how: "blur", inDur: 0.22, dy: 8, blur: 10, out: k === 2 ? "pix" : "cut", outDur: 0.14 });
});

/* Beats 90 to 96: the looks, one a beat, then Home's whale. */
{
  const s = scene("", 90, 95.5, { in: "pix", inDur: 0.2 });
  s.innerHTML = codeSidebar();
}
say("big head", "In your\nlook", 78, 262, 90, 95.5, { how: "pix", inDur: 0.22 });
[["Light", 90.2, 91], ["A VS Code theme", 91, 92], ["One of your own", 92, 93], ["And a whale on Home", 93, 95.5]].forEach(([w, a, b], k) => say("cap", w, 86, 672, a, b, { how: "blur", inDur: 0.14, dy: 8, blur: 8, out: k === 3 ? "pix" : "cut" }));

/* Beat 96 on, the card whole again: the name and where to get it. */
say("end", `${MARK(150)}<span>Liner<b>Code</b></span>`, 0, 412, 96, null, { how: "pix", inDur: 0.34, center: true });
say("url", "linercode.dev", 0, 626, 100, null, { how: "blur", inDur: 0.4, center: true });

/* What a frame needs beyond what comes and goes. */
const detailRows = detail.querySelector(".rows");
const parts = { status: ".row .mk", needs: ".row .su", tool: ".row .tl", worktree: ".row .wt", time: ".row .tm" };
const partNodes = Object.fromEntries(Object.entries(parts).map(([k, sel]) => [k, [...detail.querySelectorAll(sel)]]));
const titles = [...detail.querySelectorAll(".row .ti")];
E.frame = (t, b) => {
  // The writer's steps open as each arrives and close when it is done.
  let open = 0;
  for (const a of steps) open += eo(ramp(b, a - 0.5, a + 0.2));
  stepsBox.style.height = open * 62 * (1 - eio(ramp(b, 40, 41))) + "px";
  // Land is pressed on beat 44.
  landPill.style.scale = b >= 43.8 && b < 44.22 ? 1 - 0.07 * Math.sin(ramp(b, 43.8, 44.22) * Math.PI) : 1;

  // The list of sessions moves up, and each word of "every detail" lights its part of the rows.
  detailRows.style.transform = `translateY(${-ramp(b, 48.4, 60) * 148 * 4.6}px)`;
  const lit = Math.floor((b - 50) / 2), cur = clamp(lit, 0, 4), pc = eo(ramp(b, 50 + cur * 2, 50 + cur * 2 + 0.35));
  listWords.forEach((d, i) => {
    d.style.color = `color-mix(in oklab, var(--ink) ${eo(ramp(b, 50 + i * 2, 50 + i * 2 + 0.35)) * 100}%, var(--ink3))`;
    // The word just lit steps a little to the right, and the one before it steps back.
    d.style.transform = `translateX(${(b < 50 ? 0 : i === cur ? pc : i === cur - 1 ? 1 - pc : 0) * 14}px)`;
  });
  FOCUS.forEach((k, i) => {
    const on = b < 50 || i === cur ? 1 : 0.3, was = b < 52 || i === cur - 1 ? 1 : 0.3;
    const p = b < 50 ? 1 : ramp(b, 50 + cur * 2, 50 + cur * 2 + 0.3);
    for (const n of partNodes[k]) n.style.opacity = lerp(was, on, p);
  });
  for (const n of titles) n.style.opacity = lerp(1, 0.55, ramp(b, 50, 50.4));
};
start();
