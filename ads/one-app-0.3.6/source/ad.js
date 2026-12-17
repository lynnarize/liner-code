/*
  Introducing Liner Code: a slow film on the slow song. It opens on "Introducing" and the name,
  then shows the app being used, each part after its word and a line (Code., Design., Secure., and
  "You can do it in Grok Bot"). Code is shown close, the window moving in slowly on what is
  happening; Design and Security show the whole window, held still. It ends on the name, "Now
  available." and where to get it.

  The song gives 112 beats of 0.68 s, and a bar before them for the opening: four bars of its build (beats 0 to 16), the drop (16 to 80:
  the ask is sent on its first kick), four quiet bars (80 to 96) and its four last, fuller ones
  (96 to 112). No whale: the owner is drawing it anew, and the app has it off by default.
*/

/*
  Each part opens on its word and a line saying what it is, alone on the card, as the earlier ads
  had them: the word comes into focus, the line follows, and both go before the window arrives.
*/
function title(word, line, a, b) {
  say("big head", word, 300, 300, a, b, { abs: true, how: "blur", inDur: 0.8, dy: 14, blur: 22, out: "fade", outDur: 0.5 });
  say("sub", line, 306, 524, a + 0.6, b, { abs: true, how: "blur", inDur: 0.8, dy: 10, blur: 12, out: "fade", outDur: 0.5 });
}

/* Beats -4 to 3: the opening, a bar ahead of the count. A small word, then the mark and the name come into focus, and go. */
say("intro-word", "Introducing", 0, 330, -3.2, 2.2, { center: true, how: "blur", inDur: 0.9, dy: 10, blur: 14, out: "fade", outDur: 0.55 });
{
  const name = say("end", `${MARK(150)}<span>Liner<b>Code</b></span>`, 0, 420, -2, 2.2, { center: true, how: "cut", out: "fade", outDur: 0.55 });
  [...name.children].forEach((c, k) => it(c, -2 + k * 0.6, null, { child: true, inDur: 1.0, dy: 16, blur: 22, out: "cut" }));
}

/*
  Beats 3 to 28: Code. Its word, then the window rises on Home as the ask is typed (1.1 times its
  real pace), the window moving in on the message box; it is sent on the drop, and the session
  takes its place: the lead hands a brief to its sidekick, reads the diff back and ends on the file
  it changed.
*/
title("Code.", "Every coding agent you already have,<br>in pairs and in teams.", 3, 8.0);
shot("ask", 9, 16, { fin: 1.0, lights: 1040, pts: [[9, "send-5.2"], [16, "send"]], view: [[9, 0.5, 0.5, 1], [10.4, 0.5, 0.5, 1], [15.2, 0.62, 0.36, 1.36], [16, 0.62, 0.36, 1.36]] });
shot("ask", 16, 28, { enter: false, lights: 1040, pts: [[16, "send"], [28, "finished+1.5"]], view: [[16, 0.62, 0.36, 1.36], [20, 0.62, 0.37, 1.36], [28, 0.62, 0.64, 1.36]] });

/*
  Beats 28 to 44: the sidebar while three sessions run at once. Their rows come in, each saying
  what its session is doing; one asks to run the tests, in its row; Run it is pressed there, on
  beat 38, and the row goes back to work and finishes.
*/
shot("live", 28, 44, { enter: false, mix: 0.7, fout: 0.5, lights: 1040, pts: [[28, 0.3], [38, "run"], [44, "done-0.2"]], view: [[28, 0, 0.42, 1.3], [34, 0, 0.5, 1.9], [44, 0, 0.5, 1.9]] });

/*
  Beats 44 to 88: Liner Design and Liner Security, each after its word. They are one take of the app
  being used, shown whole and held still: nothing here is moved by the ad, only played faster where
  the person waits, and parted once for Security's word. From Home the name at the sidebar's foot
  opens the three faces and Design is chosen; the ask is typed and sent; the agent draws the first
  frame, the canvas is drawn back with the wheel and the other six arrive; then in on the desktop
  frame, and its big time is picked, which opens the inspector (48.4 to 69.6). The same name again,
  and Security: the Overview's answer, See the problem, Fix it, Start the fix, and the fix's own
  session gets to work (74.2 to 87.8, into the song's quiet).
*/
title("Design.", "A canvas your agents draw on.", 44.2, 47.3);
shot("faces", 48.4, 69.6, { fin: 1.0, fout: 0.5, lights: 1160, view: [[48.4, 0.5, 0.5, 1], [69.6, 0.5, 0.5, 1]], pts: [
  [48.4, 1.2], [49.6, "designmenu+0.35"], [51, "design+0.5"], [52.5, "focus"], [55, "typed+0.1"], [56, "send"], [57, "first+0.3"], [58, "second+0.3"],
  [61, "placed"], [64, "finished+0.16"], [67, "zoomed"], [68.2, "pick+0.04"], [69.6, "pick+1.2"],
] });
title("Secure.", "They hunt the bugs.<br>A second model double-checks.", 69.9, 73.1);
shot("faces", 74.2, 87.8, { fin: 1.0, fout: 0.5, lights: 1160, view: [[74.2, 0.5, 0.5, 1], [87.8, 0.5, 0.5, 1]], pts: [
  [74.2, "securitymenu-0.6"], [75.3, "securitymenu+0.35"], [76.3, "security+0.4"], [78.3, "overview+0.1"], [79.8, "open+0.1"], [82.8, "fixit"], [85, "go"], [87.8, "go+2"],
] });

/*
  Beats 88 to 104: a Grok Bot. First the words, set as the opening was: "You can do it in" and the
  Grok Bot app's own icon beside its name, with a line under them. Then that app opens: its whole
  window, recorded on the owner's Mac, the ask put into a bot's message box. Then the bot's own
  computer, where Liner runs, reads the code and asks; the ask waits for the Mac. Each is held in
  one framing. The wait between the ask's two halves and the one before the bot's verdict are
  passed over quickly.
*/
say("intro-word", "You can do it in", 0, 262, 88.3, 92.2, { center: true, how: "blur", inDur: 0.8, dy: 10, blur: 14, out: "fade", outDur: 0.5 });
{
  const bot = say("end", `<img src="grok-bot-icon.png" width="196" height="196" alt=""><span>Grok Bot</span>`, 0, 340, 89, 92.2, { center: true, how: "cut", out: "fade", outDur: 0.5 });
  [...bot.children].forEach((c, k) => it(c, 89 + k * 0.5, null, { child: true, inDur: 0.9, dy: 16, blur: 22, out: "cut" }));
}
say("sub mid", "Its own computer does the work.<br>You watch and answer from your Mac.", 0, 590, 89.9, 92.2, { center: true, how: "blur", inDur: 0.8, dy: 10, blur: 12, out: "fade", outDur: 0.5 });
shot("bot-chat", 93.3, 96.4, { fin: 1.0, pts: [[93.3, "part-1.2"], [94.7, "part+0.3"], [95.1, "typed-0.05"], [96.4, "typed+1.0"]], view: [[93.3, 0.5, 0.5, 1], [96.4, 0.5, 0.5, 1]] });
shot("bot-box", 96.4, 104, { enter: false, mix: 0.7, fout: 0.55, pts: [[96.4, "enter-0.3"], [97.3, "id+0.4"], [98.6, "work+0.3"], [100.4, "list+0.6"], [101.2, "verdict-0.2"], [102.5, "ask+0.4"], [104, "ask+1.6"]], view: [[96.4, 0.5, 0.45, 1.14], [104, 0.5, 0.45, 1.14]] });

/* Beat 104 on: the name again, that it is out, and where to get it, to the song's own last bars. */
{
  const name = say("end", `${MARK(150)}<span>Liner<b>Code</b></span>`, 0, 352, 104.3, null, { center: true, how: "cut" });
  [...name.children].forEach((c, k) => it(c, 104.3 + k * 0.4, null, { child: true, inDur: 0.8, dy: 14, blur: 20, out: "cut" }));
}
say("tag", "Now available.", 0, 572, 105.3, null, { center: true, stagger: 0.12, inDur: 0.6 });
say("url", "linercode.dev", 0, 664, 106, null, { how: "blur", inDur: 0.7, center: true });
say("facts", "Free and open source, for Mac and Windows", 0, 770, 106.6, null, { how: "blur", inDur: 0.7, center: true });
start();
