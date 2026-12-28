/*
  A bot's chat that opens in the place of another one, at the newest message from its first moment (ServerFrame.tsx, ServerPage.tsx). A long one
  finds its height only as it is laid out, and by itself it would run down after that, which is seen as a jump where one takes the other's place.
*/

/** How many frames it is held at most, so one whose end goes on moving (a reply that comes in) is let go of. */
const HELD_FRAMES = 12;

/** Holds the chat in `root` at its end until that stops moving, two frames alike, and then says so; after HELD_FRAMES in any case. Returns the stop. */
export function atItsEnd(root: ParentNode, done?: () => void): () => void {
  let frame = 0;
  let last = -1;
  let left = HELD_FRAMES;
  const look = () => {
    const el = root.querySelector<HTMLElement>(".lc-botchat .lc-scroll");
    const end = el ? el.scrollHeight - el.clientHeight : -1;
    if (el) el.scrollTop = end;
    if (!left-- || (el && end === last)) return done?.();
    last = end;
    frame = requestAnimationFrame(look);
  };
  look();
  return () => cancelAnimationFrame(frame);
}

let left: string | undefined;
/** The page of this bot goes now. Its chat here, drawn in the same moment as the bot is back, takes its place (BotChat.tsx): the word holds only for that moment. */
export function pageGoes(bot: string) {
  left = bot;
  queueMicrotask(() => (left = undefined));
}
export const takesItsPlace = (bot: string) => left === bot;
