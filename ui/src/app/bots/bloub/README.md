# bloub's core, as Liner Code uses it

The drawing and the motion of bots' faces are bloub's, by MeowSora and Jérémy Perret: https://github.com/meowsora/bloub
(`packages/core/src`, commit `1b73d065f87e78923bdadbf9df95dff69d6f027e`, 2026-12-27), MIT, see `LICENSE` here. Keep
bloub's own style in this folder, and take a newer version by copying its files over and making the changes below again.

**Here:** the geometry, the outlines, the resting expressions, the blends between states, the clips `work`, `think`, `sleep` and
`hop`, the WebGL programs, and the finishes flat, matrix and sticker.
**Left out:** the player (ours is `../face-live.ts` and `../face-paint.ts`), speech, plush, materials and shapes a host defines, the
colour catalogue and the outline `spark`.

**Changed**, besides `.js` endings, which are `.ts`:

- `geometry/profiles.ts` reads an outline by visiting only the directions near each point: the same radii, several times sooner.
- `animation/playback.ts` has no speech, `catalog/expressions.ts` only the built-in ones, `webgl/surface.ts` only the types.
- `drawing.ts` and `materials/matrix`: `lamp`, the diodes' colour when it isn't to come from the body's (the black and white bot's
  eyes are white), and `onDark`, a rim that shows on a dark page at small sizes.
- `webgl/primitives.ts`: `fit`, the side of the square being drawn, so a face can be drawn into one cell of a larger picture.
- `constants.ts` and `materials/sticker`: the light, the stars and the fold go at 1.08, 2.16 and 2.16 radians a second (were 1.08, 2.15
  and 1.6), so all three come round in one time and a loop of ready pictures has no seam in the light. `../face-strip.ts` also lets
  the light run up to a tenth slower or faster, to fit whole rounds of it into whole rounds of the clip.
- `materials/sticker/body.frag.ts`: a grey bot's foil is more silver (`SILVER_TINT` .15, was .32).
