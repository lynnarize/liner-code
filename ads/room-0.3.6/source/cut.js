// The cut: what the laptop shows on which beat. Each line names a take and pairs of [beat, moment of the take],
// where a moment is a second into the take or one of its named marks ("send+0.3" is 0.3 s after Send was pressed).
// Between two pairs the take plays evenly, so a click can sit on a beat and a long run can go by faster than it
// happened. The song's beat is 0.68212 s; the drop is beat 16.
window.SCREEN = [
  // Home, lit on the drop.
  { from: 16, to: 20, take: "ask", pts: [[16, 0.2], [20, 1.4]] },
  // Code: the ask is typed, Send falls on beat 22, then the lead hands the work to its sidekick and reads what comes back.
  { from: 20, to: 24, take: "ask", pts: [[20, "focus"], [21.7, "typed"], [22, "send"], [24, "send+1.5"]] },
  { from: 24, to: 28, take: "ask", pts: [[24, "brief-0.4"], [27.3, "done"], [28, "done"]] },
  // Design: the ask is typed, sent on beat 30, and the seven frames arrive.
  { from: 28, to: 32, take: "design", pts: [[28, "focus"], [29.7, "typed"], [30, "send"], [32, "placed"]] },
  { from: 32, to: 36, take: "design", pts: [[32, "placed"], [35.5, "done"], [36, "done"]] },
  // Security: the Overview's answer, Problems on beat 37, a problem opened on 38.5, its double-check on 42.
  { from: 36, to: 40, take: "sec", pts: [[36, 0.3], [37, "problems"], [38.5, "open"], [40, "open+1.6"]] },
  { from: 40, to: 44, take: "sec", pts: [[40, "open+1.6"], [41, "scrolled"], [42, "double"], [44, "done"]] },
  // The Grok Bot app, as it is: the chat with the bot while the lens shows the two computers, and the ask typed to it.
  { from: 44, to: 52, take: "bot-chat", own: true, pts: [[44, 0.5], [52, 2.5]] },
  { from: 52, to: 54, take: "bot-chat", own: true, pts: [[52, "part-0.25"], [52.5, "part+0.3"], [52.9, "typed-0.1"], [53.1, "typed+0.2"], [54, "typed+1.5"]] },
  // The bot's own computer, seen in the Grok Bot app: Liner runs there, reads the code, and on beat 58 asks, and the ask waits for the Mac.
  { from: 54, to: 56, take: "bot-box", own: true, pts: [[54, "enter-1.2"], [54.5, "enter"], [55, "id+0.3"], [55.2, "work-0.2"], [56, "list-0.6"]] },
  { from: 56, to: 60, take: "bot-box", own: true, pts: [[56, "list-0.6"], [57, "list+0.4"], [57.4, "verdict-0.3"], [58, "ask"], [58.4, "ask+0.6"], [60, "ask+2.5"]] },
  // The fill bar: each face once more, a beat each.
  { from: 60, to: 61, take: "team", pts: [[60, "done"], [61, "done"]] },
  { from: 61, to: 62, take: "design", pts: [[61, "done"], [62, "done"]] },
  { from: 62, to: 63, take: "sec", pts: [[62, "done"], [63, "done"]] },
  { from: 63, to: 64, take: "bot-box", own: true, pts: [[63, "ask+2"], [64, "ask+2"]] },
  { from: 64, to: 71, mark: true },
];
