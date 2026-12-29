# Handover: hider deck in the app (draft, 29 December 2026)

Complete enough to play with, but a draft until Daniel decides. Not to be merged into `master`, which would deploy it.

## Where it is

Branch `feat/hider-deck`, with `master` up to `6b62ea4` (PR 40) merged into it. A draft pull request is open, and stays open: a draft, not merged. How the real cards and the show look, with timings, colours and screenshots: [hider-deck-design.md](hider-deck-design.md).

## What was asked for

- Draw from the fixed deck: each card a set number of times, discards never back in the same round, a hand size, no real cards needed.
- A switch in Settings, OFF by default, for those who have the real cards.
- Cards which feel like cards: between the real ones, the show and this app.
- All odd operations right, such as discards for curses.
- Three moments of a card which feel different, but speak one language: pulling is a pack opening, the hand is quick and calm, casting has the full animation. The big curse star comes when a curse is pulled and when it is cast, not when it is looked at in the hand.
- The star is for the hider only; seekers get the calmer purple sheet, which another session makes on `master`.

## What is built

- `src/lib/game/hiderDeck.ts`: cards and counts, shuffle, draw, keep, discard, prices, played cards, curses which change the deck, worth of the hand. Tests in `tests/hiderDeck.test.ts`.
- `src/components/deck/`: `GameCard` (faces), `CardTile` (a card on a tray, choosing), `DeckDraw` (draw, keep, too many), `Opening` (the pack opening), `Hand`, `DeckTask` (Empty Mind, Prophet), `CurseStar` and `Stage` (the hand held up, a curse being sent), `SendOff` (other cards being played), `BonusCards` (end screen), `DeckSettings`, `deck.css`.
- Settings > Hider cards > "Cards in the app". Expansion and Luxembourg curses are separate switches; a change of sets counts from the next round once cards were drawn.
- "Card animations", below it and on by default, for this phone only. Off, or when the phone itself asks for less motion: no pack opening and no star, all drawn cards appear at once, and a played card shows still for a second (`motion.ts`).
- Cards in the app off: the screens are as before. On: "Draw" replaces "I have drawn it", and the hand replaces "Play a curse" and "Powerup".
- A new round (new `hidingFrom`) means a newly shuffled deck. The hand stays on the phone (`hiderDeck`, `hiderDeckSets`) and never enters the room.

## How the odd cases work

- **Paying for a curse:** the sheet of `master` (`PlayCurse`, `castCost`, `CastConfirm`) asks the hand for the price. Sending waits until it is paid.
- **Discard me** pays any price in cards, also "Discard your hand", and then only that card goes. **Nothing** cannot pay.
- **A die says "no effect"** (Gambler's Feet and others): "Discard it" spends the card without sending. So does leaving the sheet, else one could roll again.
- **Undone, withdrawn or replaced plays:** each played card remembers which record it became (`played`). Once that record is gone, "Take back" returns the card and its price. An undone Veto or Randomize comes back by itself.
- **A time trap which goes off at 0 min** stays in the records as used while the app deals; else its card would be offered back.
- **Several hiders:** one phone deals for all. It says so in the room (`q:dealer`, only who, never which cards), and the others show "Ana has your cards in the app and plays them there." Turning the switch on takes over. A dealer who becomes a seeker no longer counts.
- **Without a room** the reminder to draw comes too, if the app deals.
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

- All tests, types, lint and a production build, on the committed code.
- Two rounds in a live room with a local room server and three simulated phones (hiders Ana and Ben, seeker Sam, then Ana seeks and Ben deals):
    - drawing, also twice for a question asked again, Empty Mind opening by itself, Veto and Randomize with undo, a die with and without effect, 5-Minute King, Sniper and its 5 cards, a time trap, Move, sending curses;
    - the second hider sees who has the cards, and the seekers' room records never hold a card of the hand (by a test);
    - the end screens agree on all three phones, and the second round starts with 100 fresh cards.
- Draws on a phone without a room. Reduced motion goes straight to choosing. 375 and 320 px, dark and light.
- Before that, on one phone offline: paying for Egg Partner, Void and Prophet, sorting for Prophet, choosing for Empty Mind.

## Not checked

- Real phones, so also not how smooth the animations run there: the hidden test browser draws about one frame a second.
- A round played in Luxembourg. In New York its curses stay out, as they should.
- The phone buzzes when a card turns over (Android only); never felt.

## Left to do, if it goes on

1. Try it on two or three real phones.
2. Two hiders share one hand, but only one phone holds it. Showing it on both needs a way which seekers' phones cannot read, as they receive the room records.
3. Taking single cards out of the deck, such as a curse which does not suit the place. The house rules can do so for the Luxembourg curses only.

## Open questions

- Must seekers be told that a hider uses cards in the app?
- With the expansion on, all cards go in. The community project aims for a mix of 50 % time bonuses, 25 % powerups, 25 % curses. Is that wanted?
