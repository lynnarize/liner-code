// The cut: seven shots of the app and the name, each a slow drift over the lit sheet with one thing happening on it.
// The shots change on the sound's beats (sound.py has the same BEAT and CUTS). Each shot says which take it plays,
// how the film's seconds map to the take's, which pieces of the window stand off the sheet and where the lens is.
// Lengths are the app's points (the window is 1280 by 800); z is the height off the sheet.
(() => {
  const BEAT = 60 / 70, B = (n) => n * BEAT;
  const K = window.TAKES;
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, p) => a + (b - a) * p;
  const span = (x, a, b) => clamp((x - a) / (b - a));
  const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
  const out = (p) => 1 - Math.pow(1 - p, 3);
  const soft = (p) => p * p * (3 - 2 * p);
  // The lens between two places: every number and pair of numbers goes its part of the way.
  const between = (a, b, p) => { const o = { ...a }; for (const k in b) o[k] = Array.isArray(b[k]) ? b[k].map((v, i) => lerp(a[k]?.[i] ?? v, v, p)) : typeof b[k] === "number" ? lerp(a[k] ?? b[k], b[k], p) : b[k]; return o; };
  // Through a list of [second, lens] the lens goes smoothly, resting at each; a later place only says what changes.
  const path = (keys, s) => { const full = []; keys.forEach(([t, c], i) => full.push([t, i ? { ...full[i - 1][1], ...c } : c])); if (s <= full[0][0]) return full[0][1]; for (let i = 1; i < full.length; i++) if (s <= full[i][0]) return between(full[i - 1][1], full[i][1], soft(span(s, full[i - 1][0], full[i][0]))); return full[full.length - 1][1]; };
  const mid = (r, fx = 0.5, fy = 0.5) => [r[0] + r[2] * fx, r[1] + r[3] * fy];
  const grow = (r, m) => [r[0] - m, r[1] - m, r[2] + 2 * m, r[3] + 2 * m];
  const WIN = [0, 0, 1280, 800];
  // Each shot comes up out of the dark and goes back into it, quickly; the first takes its time.
  const dip = (dur, up = 0.3, down = 0.26) => (s) => Math.min(soft(span(s, 0, up)), 1 - soft(span(s, dur - down, dur)));
  const shots = [];
  const shot = (take, from, to, make) => { if (!K[take]) return; const k = K[take], M = k.marks, R = k.rects; const o = make(M, R, B(to) - B(from)); shots.push({ take, at: B(from), dur: B(to) - B(from), fade: dip(B(to) - B(from), from === 0 ? 1.6 : 0.3), ...o }); };

  const SHEET = [256, 8, 1016, 784], PAPER = "#101012", DARK = "#070707";
  const LENS = { tilt: 57, spin: -24, fov: 24, ap: 70, amb: 0.07, vig: 0.5, exp: 1.45 };
  // The ground every shot stands on: the window's own dark, and the sidebar drawn on it. The sheets are lifted off it,
  // and nothing of them is left beneath to show double past their edges.
  const SIDE = [0, 0, 256, 800];
  const ground = (holes = []) => [{ rect: WIN, r: 14, z: 0, color: DARK }, { rect: SIDE, r: 14, z: 0.2, holes }];

  // 1. The sidebar comes on a row at a time: every session with its state mark, the live one moving.
  shot("rows", 0, 6, (M, R, D) => {
    const rows = R.rows, sb = R.sidebar;
    return { time: (s) => 0.4 + s,
      draw(s) {
        const layers = [{ rect: sb, r: 14, z: 0, color: DARK, rim: 0.07 }, { rect: SHEET, r: 14, z: 10, gain: 0.5, rim: 0.1, shadow: 0.4, op: soft(span(s, 0.2, 1.6)) }];
        rows.forEach((r, i) => { const p = out(span(s, 0.45 + i * 0.17, 1.15 + i * 0.17)); layers.push({ rect: r, r: 8, z: 0.3 + (1 - p) * 9, op: p }); });
        const cam = path([[0, { ...LENS, at: [150, 120], dist: 880, focus: [110, 95], lr: 446 }], [D, { at: [165, 330], dist: 960, focus: [120, 300] }]], s);
        return { layers, cam };
      } };
  });

  // 2. The pull request's Overview: a finding of the Reviewer opens to the lines of code it is about.
  shot("finding", 6, 13, (M, R, D) => {
    const lead = 2.3, chat = R.chat, panel = R.panel, f = R.finding, code = R.code;
    return { plate: M.plate, time: (s) => M.open - lead + s,
      draw(s, sec) {
        const up = out(span(sec, M.open + 0.05, M.open + 0.8));
        const layers = [...ground(), { rect: chat, r: 14, z: 10, rim: 0.1, shadow: 0.4 }, { rect: panel, r: 14, z: 24, rim: 0.13, shadow: 0.5, over: 10, holes: up > 0.02 ? [grow(code, 4)] : [] }];
        if (up > 0.02) layers.push({ rect: code, r: 10, z: 24 + 22 * up, rim: 0.2, shadow: 0.6 * up, over: 24 });
        const cam = path([[0, { ...LENS, at: [985, 400], dist: 1120, focus: [900, 400, 24], lr: 567 }], [lead + 0.1, { at: [1000, 440], dist: 1080, focus: [900, 420, 24] }], [lead + 1.5, { at: [1010, 520], dist: 1020, focus: [930, 545, 46] }], [D, { at: [1020, 530], dist: 960, focus: [930, 550, 46] }]], s);
        return { layers, cam };
      } };
  });

  // 3. The Inbox: what needs you first, and each one picked opens beside the list.
  shot("inbox", 13, 20, (M, R, D) => {
    const lead = 1.0, list = R.list, det = R.detail;
    const rate = (M.pick2 + 2.3 - (M.pick1 - lead)) / D, at = (m) => (m - (M.pick1 - lead)) / rate;
    return { time: (s) => M.pick1 - lead + s * rate,
      draw(s, sec) {
        const open = out(span(sec, M.pick1 + 0.05, M.pick1 + 0.8));
        const layers = [...ground(), { rect: [256, 8, det[0] - 256, 784], r: 14, z: 10, rim: 0.1, shadow: 0.4 }, { rect: [det[0], 8, 1272 - det[0], 784], r: 14, z: 10 + 18 * open, rim: 0.13, shadow: 0.5 * open + 0.2, over: 10 }];
        const cam = path([[0, { ...LENS, at: [500, 250], dist: 1400, focus: [450, 255, 10], lr: 702 }], [at(M.pick1) + 0.2, { at: [560, 260], dist: 1380, focus: [450, 255, 10] }], [at(M.pick1) + 1.9, { at: [900, 250], dist: 1340, focus: [860, 200, 28] }], [D, { at: [930, 300], dist: 1260, focus: [870, 230, 28] }]], s);
        return { layers, cam };
      } };
  });

  // 4. The whole window as three sheets: the sidebar, the chat with a turn running, the pull request beside it.
  shot("layers", 20, 28, (M, R, D) => {
    const lead = 1.3, sb = R.sidebar, chat = R.chat, panel = R.panel;
    const rate = Math.max(1, (M.finished + 0.6 - (M.send - lead)) / D);
    return { time: (s) => M.send - lead + s * rate,
      draw(s) {
        const inn = (i) => out(span(s, 0.05 + i * 0.38, 1.5 + i * 0.38));
        const layers = [SIDE, chat, panel].map((r, i) => { const p = inn(i); return { rect: r, r: 16, z: i * 34 * p - (1 - p) * 24, dx: (1 - p) * -40, op: p, rim: 0.13, shadow: i ? 0.5 * p : 0, over: (i - 1) * 34 }; });
        const cam = path([[0, { ...LENS, tilt: 55, at: [520, 300], dist: 1800, focus: [520, 300, 34], ap: 62, lr: 1100, vig: 0.5 }], [D, { at: [600, 290], dist: 1680, focus: [640, 330, 34] }]], s);
        return { layers, cam };
      } };
  });

  // 5. Liner Security's Problems: the answer first, a card for each severity, and the worst one opened.
  shot("problems", 28, 35, (M, R, D) => {
    const lead = 2.4, cards = R.cards, cardsOpen = R.cardsOpen ?? [], det = R.detail;
    return { time: (s) => M.open - lead + s,
      draw(s, sec) {
        const open = out(span(sec, M.open + 0.1, M.open + 0.9)), was = 1 - soft(span(sec, M.open - 0.3, M.open - 0.02)), now = out(span(sec, M.open + 0.45, M.open + 1.3));
        const dr = [det[0], 8, 1272 - det[0], 784];
        const layers = [...ground(), { rect: SHEET, r: 14, z: 10, rim: 0.1, shadow: 0.4, fill: PAPER, holes: was > 0.02 ? cards : now > 0.02 ? [...cardsOpen, dr] : open > 0.02 ? [dr] : [] }];
        if (was > 0.02) cards.forEach((c, i) => { const p = out(span(s, 0.15 + i * 0.2, 1.0 + i * 0.2)) * was; layers.push({ rect: c, r: 14, z: 10 + 8 * p, rim: 0.16 * p, shadow: 0.45 * p, over: 10 }); });
        if (now > 0.02) cardsOpen.forEach((c) => layers.push({ rect: c, r: 14, z: 10 + 10 * now, rim: 0.14 * now, shadow: 0.4 * now, over: 10 }));
        if (open > 0.02) layers.push({ rect: dr, r: 14, z: 10 + 26 * open, rim: 0.15, shadow: 0.55 * open, over: 10 });
        const cam = path([[0, { ...LENS, at: [700, 300], dist: 1420, focus: [560, 290, 24], lr: 729 }], [lead, { at: [740, 330], dist: 1360, focus: [560, 300, 24] }], [lead + 1.6, { at: [960, 240], dist: 1300, focus: [1000, 150, 36] }], [D, { at: [990, 280], dist: 1220, focus: [1010, 190, 36] }]], s);
        return { layers, cam };
      } };
  });

  // 6. The usage ring at the sidebar's foot, pressed: the day's spend and every tool's limits.
  shot("ring", 35, 42, (M, R, D) => {
    const lead = 1.9, ring = R.ring, pop = R.popup, rr = R.popupRadius ?? 12;
    return { plate: M.plate, time: (s) => M.open - lead + s,
      draw(s, sec) {
        const up = out(span(sec, M.open + 0.04, M.open + 0.75)), holes = up > 0.02 ? [grow(pop, 30)] : [];
        const layers = [...ground(holes), { rect: SHEET, r: 14, z: 10, rim: 0.1, shadow: 0.4, holes }];
        if (up > 0.02) layers.push({ rect: pop, r: rr, z: 10 + 30 * up, rim: 0.22, shadow: 0.7 * up, over: 10 });
        const cam = path([[0, { ...LENS, at: [250, 690], dist: 1000, focus: mid(ring), lr: 459 }], [lead, { at: [270, 670], dist: 1040, focus: mid(ring) }], [lead + 1.0, { at: [370, 560], dist: 1180, focus: [300, 520, 40], lr: 594 }], [D, { at: [380, 570], dist: 1100, focus: [300, 540, 40], lr: 594 }]], s);
        return { layers, cam };
      } };
  });

  // 7. An ask typed and sent; the turn runs to its end in front of the lens.
  shot("turn", 42, 52, (M, R, D) => {
    const box = R.composer, t0 = M.focus - 0.3;
    const rate = Math.max(1, (M.finished + 1.2 - t0) / D), at = (m) => (m - t0) / rate;
    return { time: (s) => t0 + s * rate,
      draw(s) {
        const sent = at(M.send);
        const layers = [...ground(), { rect: SHEET, r: 14, z: 10, rim: 0.1, shadow: 0.4, holes: [box], fill: PAPER }, { rect: box, r: 18, z: 30, rim: 0.2, shadow: 0.6, over: 10 }];
        const cam = path([[0, { ...LENS, at: [640, 745], dist: 980, focus: [470, 700, 30], lr: 567 }], [sent, { at: [700, 725], dist: 1000, focus: [560, 700, 30] }], [sent + 2.4, { at: [760, 330], dist: 1380, focus: [740, 340, 10], lr: 800, ap: 48 }], [D, { at: [770, 350], dist: 1300, focus: [740, 360, 10], lr: 800, ap: 48 }]], s);
        return { layers, cam };
      } };
  });

  // The name, small and centred, comes on the strike of the last chord and goes before the sound does.
  const NAME = B(52);
  window.FILM = { BEAT, duration: B(62), shots, end(t, el) { el.style.opacity = String(Math.min(soft(span(t, NAME + 0.1, NAME + 1.0)), 1 - soft(span(t, B(59.4), B(60.6))))); } };
})();
