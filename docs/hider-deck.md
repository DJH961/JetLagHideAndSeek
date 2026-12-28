# Handover: hider deck in the app (draft, 28 December 2026)

An exploration, not a finished feature. It is parked here on purpose: no further work or merge until that is decided.

## Where it is

Branch `feat/hider-deck`, on top of `master` at `47c9fbb` (PR 23). The code is commit `9bd7113`. No pull request, not merged.

## What was asked for

- Draw from the fixed deck: each card a set number of times, discards never back in the same round, a hand size, no real cards needed.
- A switch in Settings, OFF by default, for those who have the real cards.
- A draft in its own branch.

## What is built

- `src/lib/game/hiderDeck.ts`: cards and counts, shuffle, draw, keep, discard, prices of curses, worth of the hand. Tests in `tests/hiderDeck.test.ts`.
- `src/components/deck/`: card, hand, draw and discard sheets, settings.
- Settings > Hider cards > "Cards in the app". Expansion and Luxembourg curses are separate switches; a change of sets counts from the next round once cards were drawn.
- Off: the screens are as before. On: "Draw" replaces "I have drawn it", and the hand replaces "Play a curse" and "Time trap".
- Hand of 6, more with the expand cards. Above it: discard, or play one.
- Curses are paid from the hand. Veto and Randomize need the card. Duplicate plays as a copy, and at the end copies the best time bonus.
- "Take back" returns a discard until the next draw; a played card only if what it did was undone.
- The end screen is filled in from the hand and can still be changed.
- A new round (new `hidingFrom`) means a newly shuffled deck. The hand stays on the phone (`hiderDeck`, `hiderDeckSets`) and never enters the room.

## Where the numbers come from

- Base 100 (55 time bonuses, 21 powerups, 24 curses), expansion 80: `cards/source/composition.csv` in github.com/monolu/jetlag-stockholm. A community list, not official: compare with the real cards.
- No rule was found for an empty deck. The app then draws what is left, without reshuffling.

## Checked

- All 897 tests, types and lint on the committed code.
- On one simulated phone, offline, with made-up game data: the switch, draw 3 keep 1, hand limit, Discard 1 draw 2, paying for Egg Partner, Veto with a Duplicate, bonus on the end screen.

## Not checked

- A live room, real phones, a production build.
- On screen: Move, time traps, expand cards, Randomize, "Take back", the expansion and Luxembourg sets, a second round, a question which draws twice, 320 px width.

## Left to do, if it goes on

1. Play a whole round in a live room on simulated phones, with the list above.
2. Two hiders: only one phone has the cards, the other still gets the reminder for real cards. Sharing needs a way which seekers' phones cannot read, as they receive the room records.
3. Empty Mind, Prophet, 5-Minute King and Sniper are not dealt (`NOT_DEALT`): they choose from, sort or thin out the deck, or draw at the end.
4. Taking single cards out of the deck, such as a curse which does not suit the place.
5. Draws without a room: the reminder only exists in a room.
6. The rulebook in the app does not mention the switch.

## Open questions

- Must seekers be told that a hider uses cards in the app?
- With the expansion on, all cards go in. The community project aims for a mix of 50 % time bonuses, 25 % powerups, 25 % curses. Is that wanted?
