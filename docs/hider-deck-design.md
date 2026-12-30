# How the real cards and the show look

Reference for the hider deck in the app. All of it was read from pictures and frames on 29 December 2026. Timings are about ±0.1 s, colours are single pixels of compressed video.

## Screenshots

They are frames of a copyrighted show, so they are not in the repository. On Daniel's PC they lie in the main project folder, in `design-references/` (left out of git by `.git/info/exclude`). Start with `01-curse-large.jpg`. Without that folder, open the videos at the times below.

| File                     | What                                               | Where                                                                             |
| ------------------------ | -------------------------------------------------- | --------------------------------------------------------------------------------- |
| 01-curse-large           | A curse at full size: star, ribbons, torn card     | [U.K. ep 2, 29:48](https://www.youtube.com/watch?v=yiNoK1oj4SI&t=1788s)           |
| 02-curse-star-bursts-out | 0.25 s after it starts                             | 29:43                                                                             |
| 03-curse-card-tumbles    | 0.9 s after it starts                              | 29:44                                                                             |
| 04-draw-tray-choosing    | Red tray: two kept and glowing, two falling away   | 27:53                                                                             |
| 05-hand-tray             | Blue tray with six cards                           | 29:42                                                                             |
| 06-active-curse-badge    | Badge over the seekers while a curse runs          | 30:56                                                                             |
| 11 to 19                 | The same moments frame by frame, seconds in yellow | U.K. ep 2                                                                         |
| 21 to 26                 | The same in an older season                        | [Japan ep 1](https://www.youtube.com/watch?v=PHjkSKQSzv4), 16:04 and 8:48 to 9:52 |

## The printed cards

From the official product photo.

- White, rounded corners. Titles in heavy black capitals. Not in italics.
- Curses: title, text and "Casting cost: …" at the foot in deep purple, about `#4a2f7c`.
- Time bonus: hexagon as a clock with thick navy outline, ticks and a coloured wedge, large number at the foot. Values per game size as small S / M / L chips in yellow, orange and red.
- Time trap: the hexagon clock with jaws.
- Back: navy `#1f2f43` with a white edge and a white hexagon emblem.

## The cards in the show

Simpler than the printed ones: everything navy, `#212f3d`, on white. Upright wide capitals (like Montserrat Black or Gotham), light text, nearly square corners.

- Time bonus: hexagon clock with a round number badge at the lower left, "15 MINUTE BONUS".
- Discard and draw: stack of cards with a badge −1 at the upper right and +2 at the lower left.
- Veto: a card struck through. Randomize: a die with a question mark.

## Trays

Cards lie on felt over the lower 45 % of the picture, with a thin blue line on top (`#3f6184`). Straight rows, never a fan, soft shadows.

- Red `#a8585b`: drawing and choosing. The deck lies at the right.
- Blue-grey `#788699` to `#8c9aaa`: the hand, with six slots. Empty ones are a little darker.
- Slides up in 0.25 s.

## Motion

- **Draw:** one card after another, no flip. Each pops up in place: tiny, 125 %, a little under 100 %, still. 0.4 s.
- **Talking about a card:** it grows to 130 % over its neighbours, then back.
- **Choice, 1.2 s:** kept cards glow white and grow to 125 %, while the others slide down and fade in 0.25 s. The kept ones shrink to nothing, the blue tray replaces the red one, and they pop up in the next free slots.
- **Paying for a curse:** the paid card glows, slides down and fades in 0.3 s, the curse 0.4 s later. Their slots stay empty.

Only curses get the whole screen.

### A curse

A flat purple star `#4c2c63` with five wobbly arms and a thick pale blue rim `#81afc0`. The picture stays visible between the arms: it is not a purple screen. Behind the card, four groups of three wavy ribbons, navy with a purple edge. The card has torn edges which flicker, and fills 85 to 90 % of the height. No glow, smoke or sparks.

| Seconds     | What moves                                                                     |
| ----------- | ------------------------------------------------------------------------------ |
| 0 to 0.35   | Star shoots out as thin spikes, a tiny card back in the middle                 |
| 0.35 to 0.5 | Arms get fat. The back tips over its horizontal axis until only its edge shows |
| 0.5 to 0.8  | Back again, at 60 % of the height. Ribbons grow out from behind it             |
| 0.85 to 1.4 | Tips over once more and comes up as the curse, still growing                   |
| from 1.4    | Still, apart from the star and ribbons: they turn by 15° a second, clockwise   |
| exit, 0.6   | Card drops out at the bottom, then the star shrinks back into spikes           |

While a curse runs, a small torn purple label with its name and a skull stays at the upper right of the seekers' picture.

## What the app takes from where

- **Printed cards:** the faces, with upright titles, purple curses, wedges and size chips.
- **Show:** the two trays, slots, pop, glow, falling away, and all of the curse star.
- **Card games on phones:** cards are turned over one by one. The show has nothing like it.
- **App:** the sheets, buttons, wording and system font. The emblem on the back is the app's own pin, not the plane of the show.
- Colour never stands alone: a tick marks what is chosen, and words say whether it is a draw or the hand.
- With reduced motion in the phone's settings, or "Card animations" off in the app's, everything appears without moving.

## The three moments

One language: flat hexagons, torn paper, hard edges, navy, white and curse purple. No blur, no glow, no sparks.

| Moment      | Feels like             | What moves                                                                                                                        |
| ----------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Pulling     | A pack opening         | The back flies in, trembles, turns over. Common: a few hexagons. Good: navy rays and many hexagons. Curse: longest wait, the star |
| In the hand | Leafing through a hand | Almost nothing: it grows from the tray in 0.2 s, then a swipe, the arrows or the neighbour's edge lead on. Buttons never move     |
| Playing     | It leaves you          | A curse: the full animation of the show. Others: held up for a second, then off to the top                                        |

Every step of the opening can be skipped with a tap, and "Show all" ends it: the game goes on meanwhile. Good means a time bonus with few copies, a powerup or a trap (`rankOf`).

Code: `src/components/deck/`: `GameCard.tsx` (faces), `CurseStar.tsx` (star, ribbons, torn edges), `Opening.tsx` (pulling), `Stage.tsx` (the hand held up, a curse being sent), `SendOff.tsx` (other cards being played), `deck.css` (trays and motion).

## Not seen

- How a curse ends, or its label leaves.
- The time bonuses being added up at the end of a round.
- Sound: the videos were muted.
- Other seasons than Japan and U.K.
