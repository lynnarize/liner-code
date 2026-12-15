/*
  The session details card and the right panel (the person, 2026-12-15: "when session detail was opened, hide it when user
  open side (right panel) and open again when right panel closed"). The card's choice stays as it was left; what shows
  follows the panel (ui/src/app/pinned.ts), and an ask for the card while the panel is open shows it beside the panel
  until the panel next moves.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cardOverIn, cardShows, detailsNow, panelMoved, setSessionPinned, showDetails, toggleDetails } from "../../ui/src/app/pinned.ts";

const shows = (panel: boolean) => cardShows({ pinned: detailsNow().shown, panel, over: detailsNow().over });
/** Both at rest: the card off, no ask over a panel. */
const reset = () => (setSessionPinned(false), panelMoved());

test("An open details card hides while the right panel is open and is back when the panel closes", () => {
  reset();
  toggleDetails(false);
  panelMoved();
  assert.equal(shows(false), true, "the card doesn't show with the panel shut");
  // The panel opens.
  panelMoved();
  assert.equal(shows(true), false, "the card stays up beside the panel");
  assert.equal(detailsNow().shown, true, "opening the panel turned the card off, so it can't come back");
  // The panel closes.
  panelMoved();
  assert.equal(shows(false), true, "the card doesn't come back when the panel closes");
});

test("A card that was never open stays away whatever the panel does", () => {
  reset();
  assert.equal(shows(false), false);
  panelMoved();
  assert.equal(shows(true), false);
  panelMoved();
  assert.equal(shows(false), false, "closing the panel opened a card nobody asked for");
});

test("The details toggle brings a card that stepped aside back beside the panel, and the next press shuts it", () => {
  reset();
  toggleDetails(false);
  panelMoved();
  assert.equal(shows(true), false);
  toggleDetails(true);
  assert.deepEqual([detailsNow().shown, shows(true)], [true, true], "the press shut the card instead of showing it");
  toggleDetails(true);
  assert.deepEqual([detailsNow().shown, shows(true)], [false, false], "a second press doesn't shut it");
  // Turned on while the panel is open, it shows there at once.
  toggleDetails(true);
  assert.equal(shows(true), true, "turned on beside the panel, the card stays hidden");
});

test("A card asked for over the panel steps aside again the next time the panel opens", () => {
  reset();
  toggleDetails(false);
  panelMoved();
  toggleDetails(true);
  assert.equal(shows(true), true);
  // The panel closes, then opens again.
  panelMoved();
  assert.equal(shows(false), true);
  panelMoved();
  assert.equal(shows(true), false, "one ask keeps the card beside every panel after it");
});

test("Asking for the session's details by name shows the card beside an open panel", () => {
  reset();
  toggleDetails(false);
  panelMoved();
  assert.equal(shows(true), false);
  showDetails();
  assert.equal(shows(true), true, "⌘K's Show session details does nothing while the panel is open");
  reset();
  showDetails({ context: true });
  assert.equal(shows(true), true, "the context ring opens nothing while the panel is open");
});

test("The session tells the card each time its panel opens or closes, before the frame is drawn", () => {
  const session = readFileSync(new URL("../../ui/src/app/Session.tsx", import.meta.url), "utf8");
  assert.match(session, /const panelWas = useRef\(dock\.open\);\s*useLayoutEffect\(\(\) => \{\s*if \(panelWas\.current === dock\.open\) return;\s*panelWas\.current = dock\.open;\s*panelMoved\(\);\s*\}, \[dock\.open\]\);/);
  assert.match(session, /const cardShown = cardShows\(\{ pinned: sessionOpen, panel: dock\.open, over: cardOver \}\) && !thread\.remote;/);
  // Lit while the card shows: stepped aside it reads as off, so the press that brings it back looks like what it does.
  assert.match(session, /const detailsOn = cardShown;/);
});

test("A card asked for over one session's panel doesn't show beside another session's open panel", () => {
  reset();
  setSessionPinned(true);
  // In session a, with its panel open, the toggle brings the card back beside the panel.
  toggleDetails(true, "a");
  assert.equal(cardOverIn("a"), true, "the ask doesn't hold in the session it was made in");
  // Session b opens with its own panel already open: nothing moved there, and nobody asked there.
  assert.equal(cardOverIn("b"), false, "another session shows a card nobody asked for beside its panel");
  // A link that opens session b with its details names b, so the card shows there.
  showDetails({ session: "b" });
  assert.deepEqual([cardOverIn("b"), cardOverIn("a")], [true, false]);
  const session = readFileSync(new URL("../../ui/src/app/Session.tsx", import.meta.url), "utf8");
  assert.match(session, /const cardOver = useCardOver\(thread\.id\);/, "the session doesn't say which session it asks for");
});
