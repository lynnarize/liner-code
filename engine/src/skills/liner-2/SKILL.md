---
name: liner-2
description: Liner 2.0, Liner Code's own look, for anything an agent makes inside Liner Code (a panel in the dock, a tab beside Chat, a page from the left sidebar). Read it before writing an add-on's HTML or CSS, so what you make looks like part of the app and not a web page dropped into it.
---

# Liner 2.0

Liner 2.0 is the look of Liner Code itself: one flat sheet, tone and space before lines, 0.5px rules,
picks in ink, one red main button, and text that does the work. What you make sits in the app beside
its own panels, so draw it with the app's tokens and parts below. No glass, blur or frosted frames.

## Colour: the tokens, never a hex

- Surfaces: `--bg` (the window's ground) < `--surface` (the sheet; the body is this already) < `--well`
  (a card, a field, a menu: white in the light look) < `--plate` (a step darker than the sheet).
- Ink: `--ink` text, `--ink-2` quieter text and most controls, `--ink-3` notes, labels and icons,
  `--ink-4` counts and placeholders. Words never lighter than `--ink-4`.
- Lines are 0.5px, never 1px: `--hair` inside a surface, `--line` at a card's or a field's edge
  (`box-shadow: 0 0 0 0.5px var(--line)`). Space separates first; never a rule round every box.
- Washes, see-through, for hover and picks: `--wash` (a hover, a field's fill), `--wash-2` (a pick, a
  soft button), `--wash-3` (a soft button under the pointer).
- `--act` with `--act-ink`, the app's red: the one main button and a switch that's on. Nothing else.
- `--accent`: the focus ring, a link, a New tag's tint. Never a pick, never a fill.
- Status only from `--ok`, `--warn`, `--danger`: the words in it, a 6px dot, or a tag's 12–16% tint.

## Type

- `--font` for everything (the system's own face), `--font-mono` at 12px for paths, ids and code;
  headings in `--font-display` with letter-spacing -0.012em, body text with none.
- Sizes, seven and no others: headline 28px/34 · page title 20px/28 · dialog title 16px/22 · reading 14px/22 · controls 13px/18 · notes 12px/16 · tags 11px/14.
- Weights 400 text, 500 a label or a row's title, 600 titles only. Sentence case everywhere (no
  uppercase labels). Numbers tabular: `font-variant-numeric: tabular-nums`.

## Shape and space

- Corners: ticks 4px · tags 6px · controls 8px · cards 12px · sheets 16px · round 999px.
- A tick is a checkbox or a swatch; a control is a button, a row, a field or a menu row; a card is
  also a menu or a dialog. An inner one is the outer less its inset, never larger.
- Heights: 28 a button, row, chip, icon button or field in a row; 32 a field and its buttons in a form;
  24 a small button; 18 a tag. A row with a note under its title about 44.
- Space on a 4px step: 4, 6, 8, 10, 12, 16, 20, 24. A dock panel pads 12–16px; a page 24px.
- A page fills its whole column: html and body at 100%, never a small card centred on a big ground.

## The parts

- **Header**: one row 44px tall, 16px in: the title 13px weight 500 in `--ink`, a count beside it
  13px in `--ink-4`, its controls at the end, 8 apart. No fill and no rule under it.
- **Button**: 28 tall, padding 0 12px, corner 8, 13px weight 500, gap 6 to a 16px icon. Soft (most):
  `--wash-2` fill, `--ink`, hover `--wash-3`. Main, one per view: `--act` fill, `--act-ink`, hover
  `filter: brightness(1.08)`. Outline: no fill, the 0.5px `--line` ring, `--ink-2`. Ghost: words alone
  in `--ink-2`, padding 0 10px. Small: 24 tall, 12px, padding 0 8px. Pressed `scale(0.97)`; disabled
  `opacity: 0.45`.
- **Icon button**: 28 square, corner 8, a 16px icon in `--ink-3`; hover or open `--wash-2` with
  `--ink`. An `aria-label` always.
- **Row** (in a list or a menu): 28 tall, padding 0 8px, corner 8; a 14px icon column in `--ink-3`,
  8 to the title (13px, 400 in a menu, 500 in a list, `--ink`), a value or count at the end in 12px
  `--ink-3`; a note under the title in 12px `--ink-3`. One line each, with an ellipsis. Hover the
  wash. Picked shows a tick in ink, no fill. Keep 4px inside a scrolling list's edge for the ring.
- **Section label**: 12px, weight 400, `--ink-4`, 22px tall, its words on the rows' words.
- **Card**: `--well` with the 0.5px `--line` ring, corner 12, padding 12–16px, no shadow.
- **Field**: 28 tall (32 in a form), corner 8, padding 0 10px, `--wash` fill with the 0.5px `--line`
  ring, 13px, placeholder `--ink-3`. Typing, `box-shadow: inset 0 0 0 1px color-mix(in oklab,
  var(--accent) 70%, transparent), 0 0 0 3px color-mix(in oklab, var(--accent) 18%, transparent)`.
  A textarea starts 76px tall, padding 8px 10px.
- **Focus**, every other control: `outline: 2px solid color-mix(in oklab, var(--accent) 60%,
  transparent); outline-offset: 2px`, on `:focus-visible` only.
- **A pick is ink**: a tab, a segment, a mode card picked takes `--wash-2` and `--ink`; at rest no
  fill, hover the wash. Never the accent, a ring or a raised plate. A picture tile picked: an inset
  1px ring in `--ink-3`.
- **Segmented**: a `--wash` track 2px in, options 24 tall at 13px 400, corner 8, the picked one 500 on
  `--wash-2`; one plate glides between them.
- **Switch**: 26 by 16, off `color-mix(in oklab, var(--ink) 10%, var(--surface))`, on `--act`, a white
  knob with a hairline shadow.
- **Checkbox**: 16 square, corner 4, an inset 1px `--ink-4` ring; ticked, `--ink` with a `--surface`
  tick. **Radio**: 16 round; picked, a 5px `--ink` ring round a `--well` dot.
- **Chip** (a filter, a picker): like a ghost button at 13px 400 `--ink-2`, padding 0 8px; open or
  picked `--wash-2` and `--ink`; its icon 14 and caret 12 in `--ink-3`, a count in `--ink-4`.
- **Tag** (tells, never pressed): 18 tall, padding 0 6px, corner 6, 11px weight 500, `--wash-2` with
  `--ink-2`; a status one on its colour's tint, in its colour.
- **Menu or popover**, what floats: `--well`, corner 12, padding 4, its rows touching, rules 0.5px
  edge to edge, `box-shadow: 0 0 0 0.5px var(--line), 0 6px 18px rgb(0 0 0 / 0.04), 0 1px 1px
  rgb(0 0 0 / 0.05)`.
- **Empty state**: a 16px icon in `--ink-4`, 8, what's missing at 13px 500 `--ink`, 4, one 12px line
  in `--ink-3`, 12, at most one small button. Centred in a page, at the left in a list. No pictures.
- **Icons**: Phosphor's regular weight (phosphoricons.com) as inline SVG, `fill: currentColor`, 16px
  (14 in rows and menus), one colour. One you draw yourself matches it: a 24 viewBox, stroke 1.5,
  round caps and joins, no fill.

## Motion

- Curves without overshoot: out `cubic-bezier(0, 0, 0.2, 1)`, in `cubic-bezier(0.4, 0, 1, 1)`. Hovers
  change colour and background only, in 140ms.
- A menu comes out of its trigger in 200ms (a fade, 4px and 0.96 to rest) and goes back in 140ms.
  A dialog 225ms in, 160ms out; a fold 240ms. Exits are shorter than entrances.
- Text and cards arrive with a short fade, 120–200ms: no blur, never typed out, no caret or dots.
- Nothing changes size in one frame: hold room for what loads.
- Under `prefers-reduced-motion: reduce`, nothing moves: a 100ms fade at most.

## Light and dark

Both, from the tokens alone; they're applied for you and follow `liner.on("theme")`. Never choose a
colour by reading the theme yourself.

## Words

Plain and specific, sentence case, warm, no exclamation marks. The answer first, the detail after. A
button says what it does ("New note", "Send to chat", not "Submit" or "OK"). An error says what
happened and what to do next. Counts in words: "3 notes · Saved". No emoji in place of icons.

## Never

No gradients, glows, glass or blur; no shadows but on what floats; no 1px rules; no coloured icons or
rainbow tags; no uppercase labels; no accent for a pick; no borders round every box; no fixed colours
or fonts of your own; no sizes or weights off the scale; no small card centred on a page.

## Before you add it

Look at addon_check's picture against this list: tokens only, one main button at most, a header that
matches, rows, fields and buttons 28 tall with corner 8, picks in ink, sentence case, nothing under
11px, and an empty state for each list.
