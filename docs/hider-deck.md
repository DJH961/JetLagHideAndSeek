# Handover: hider deck in the app (draft, 29 December 2026)

An exploration, not a finished feature. Not to be merged into `master`, which would deploy it.

## Where it is

Branch `feat/hider-deck`, with `master` up to `6b62ea4` (PR 40) merged into it. No pull request. How the real cards and the show look, with timings, colours and screenshots: [hider-deck-design.md](hider-deck-design.md).

## What was asked for

- Draw from the fixed deck: each card a set number of times, discards never back in the same round, a hand size, no real cards needed.
- A switch in Settings, OFF by default, for those who have the real cards.
- Cards which feel like cards: between the real ones, the show and this app.
- All odd operations right, such as discards for curses.

## What is built

- `src/lib/game/hiderDeck.ts`: cards and counts, shuffle, draw, keep, discard, prices, played cards, curses which change the deck, worth of the hand. Tests in `tests/hiderDeck.test.ts`.
- `src/components/deck/`: `GameCard` (faces), `CardTile` (a card on a tray, choosing), `DeckDraw` (draw, keep, too many), `Hand`, `DeckTask` (Empty Mind, Prophet), `CurseStar` and `Stage` (a card held up, a curse being sent), `BonusCards` (end screen), `DeckSettings`, `deck.css`.
- Settings > Hider cards > "Cards in the app". Expansion and Luxembourg curses are separate switches; a change of sets counts from the next round once cards were drawn.
- Off: the screens are as before. On: "Draw" replaces "I have drawn it", and the hand replaces "Play a curse" and "Powerup".
- A new round (new `hidingFrom`) means a newly shuffled deck. The hand stays on the phone (`hiderDeck`, `hiderDeckSets`) and never enters the room.

## How the odd cases work

- **Paying for a curse:** the sheet of `master` (`PlayCurse`, `castCost`, `CastConfirm`) asks the hand for the price. Sending waits until it is paid.
- **Discard me** pays any price in cards, also "Discard your hand", and then only that card goes. **Nothing** cannot pay.
- **A die says "no effect"** (Gambler's Feet and others): "Discard it" spends the card without sending.
- **Undone, withdrawn or replaced plays:** each played card remembers which record it became (`played`). Once that record is gone, "Take back" returns the card and its price.
- **A slip:** "Undo discard" until the next draw.
- **Answered again after an undo:** the cards of one question are drawn once (`drawId`: question and time asked).
- **Move** discards the whole hand. Everywhere else in the app it needs the card.
- **Duplicate** plays as a copy of a curse, trap, Move or draw card, can go in place of a Veto or Randomize in the hand, and copies the best bonus at the end.
- **Empty Mind:** any 3 cards of the deck, then no more draws, also not by powerups. It must be played when drawn, so it opens at once.
- **Prophet:** order of the top 10. **5-Minute King:** the red bonuses leave the deck. **Sniper:** after its minute, draw 5 and no limit. **Open Mind:** no limit until the end of the round.
- **Rest:** cards can be looked at, not played.

## Where the numbers come from

- Base 100 (55 time bonuses, 21 powerups, 24 curses), expansion 80: `cards/source/composition.csv` in github.com/monolu/jetlag-stockholm. A community list, not official: compare with the real cards.
- No rule was found for an empty deck. The app then draws what is left, without reshuffling.
- "5 minute bonus" of the 5-Minute King is read as the red card at every size, as red is only worth 5 minutes in a large game. A guess.

## Changed for everybody, also with the switch off

- The text of Empty Mind said that its 3 cards are played at once. On the card they go into the hand.

## Checked

- All 1147 tests, types, lint and a production build on the committed code.

- On one simulated phone, offline, with made-up data: paying for Egg Partner, Void and Prophet, sending a curse, drawing, Discard 2 draw 3, keeping 2 of 4, sorting for Prophet, choosing for Empty Mind, "Take back" of a curse which was not played, the sheets of Move and the time trap, the end screen. At 375 and 320 px, dark and light.

## Not checked

- A live room and real phones, so also not how smooth the curse star runs there: the hidden test browser draws about one frame a second.
- On screen: sending Move, laying a trap, Randomize, Sniper, 5-Minute King, Empty Mind opening by itself when it is drawn, a die which says "no effect", the Luxembourg set, a second round, a question which draws twice, reduced motion.

## Left to do, if it goes on

1. Play a whole round in a live room, with the list above.
2. Two hiders: only one phone has the cards. Sharing needs a way which seekers' phones cannot read, as they receive the room records.
3. Taking single cards out of the deck, such as a curse which does not suit the place.
4. Draws without a room: the reminder only exists in a room.
5. The rulebook in the app does not mention the switch.

## Open questions

- Should the seekers see the curse star too, when a curse reaches them? Now only the hider does.
- Must seekers be told that a hider uses cards in the app?
- With the expansion on, all cards go in. The community project aims for a mix of 50 % time bonuses, 25 % powerups, 25 % curses. Is that wanted?
