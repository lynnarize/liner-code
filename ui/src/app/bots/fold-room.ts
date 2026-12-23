/**
  How tall the picture of a part that went starts (leaving.tsx foldAway), so that nothing under it moves in the first frame: the room
  the part had, less what its list grew by already for what came in its place (the line that says how a card ended). `room`: the
  part with its margins. `was` and `now`: the list's height with the part, and with the picture at its full size and what came.
*/
export const startRoom = (room: number, was: number, now: number) => Math.max(0, room - Math.max(0, now - was));
