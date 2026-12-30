# Expert Mode (Hide + Seek), rules and cards (paraphrased)

**Status, 29 Dec 2026:** the question rules are fairly solid (several fans who appear to own the pack agree). The deck is not: 12 curses are readable, but the full 50-card list is not public and no copy counts are known. No official text was seen first-hand. Check against the physical pack before relying on it.

Where nothing was found, this file says "unknown". Card texts are in our own words.

## 1. Sources and labels

| Label        | What it is                                                                                                                                                          | How far to trust it                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| WIKI         | Three Jet Lag wiki pages the user saved as PDF (main, Questions, Curses)                                                                                            | Seen in the show. A large game; the published pack can differ. "(?)" and "TBA" are the wiki's own marks                                    |
| BOOK         | [butlerx/jetlag](https://github.com/butlerx/jetlag) `game_modes.toml` and `src/pages/*.rs`: a copy of the Expert investigation book as a web app, since 11 Dec 2026 | Good for questions. Unofficial; nothing on cards                                                                                           |
| RULEBOOK-FAN | [nick-pruitt-003 PR 6](https://github.com/nick-pruitt-003/JetLagHideAndSeek/pull/6), `src/lib/expert-mode.ts`                                                       | Good. Cites page numbers of the printed rule book (p.N below)                                                                              |
| DECK-CODE    | [nick-pruitt-003 PR 7](https://github.com/nick-pruitt-003/JetLagHideAndSeek/pull/7), `src/lib/virtual-deck/engine.ts`                                               | Rules visible in public code. The author keeps the card texts encrypted on purpose; they were not opened. Numbers in its tests are made up |
| DAMIEN       | [DamienVG99 PRs 119, 120, 123](https://github.com/DamienVG99/JetLagHideAndSeek/pull/119) (Dutch)                                                                    | Mechanics only. The author says cards and numbers in examples are invented                                                                 |
| STORE        | Nebula store photos, as read by [benwhale PR 10](https://github.com/benwhale/geo-game-helper/pull/10)                                                               | Official card faces, second-hand. The store page itself refused us (429)                                                                   |
| SHOW         | Season 20 screenshots, as read by [benwhale PRs 15 and 17](https://github.com/benwhale/geo-game-helper/pull/15)                                                     | Seen in the show; the printed card may differ                                                                                              |
| ANDRII       | [andriivedmid/jet-lag-the-game-tools](https://github.com/andriivedmid/jet-lag-the-game-tools)                                                                       | Questions match BOOK (perhaps copied from it). Its deck is, by its own words, a reconstruction                                             |
| TILDES       | [Viewer discussion](https://tildes.net/~hobbies/1wwn/jet_lag_season_20_hide_seek_italy)                                                                             | Viewers' remarks                                                                                                                           |

Ignored: the "expert" set in sonnenfell/jetlag-hide-and-seek. It is that author's own invention and contradicts every other source.

## 2. Questions

### Categories and cards drawn

| Category                     | Answer             | Draw  | Keep | Sources                       | Confidence         |
| ---------------------------- | ------------------ | ----- | ---- | ----------------------------- | ------------------ |
| Matching, Radar, Thermometer | Yes / closer       | 2     | 1    | WIKI, BOOK, DECK-CODE, ANDRII | High               |
| Matching, Radar, Thermometer | No / further       | 4     | 2    | same                          | High               |
| Weather                      | either             | 2     | 1    | same                          | High               |
| Photo                        | photo sent         | 1     | 1    | same                          | High               |
| Photo                        | cannot be answered | 2 (?) | 1    | only ANDRII                   | Low, see conflicts |
| Measuring, Tentacles         | removed            | -     | -    | BOOK, RULEBOOK-FAN p.2        | High               |

### Distances

Metric figures are the book's own, not conversions.

| Question            | Small                 | Medium        | Large                    | Sources                                    | Confidence                          |
| ------------------- | --------------------- | ------------- | ------------------------ | ------------------------------------------ | ----------------------------------- |
| Radar, miles        | 1/4, 1/2, 1, 3, 5     | same as small | 1/4, 5, 10, 25, 50       | BOOK, RULEBOOK-FAN p.42-43; WIKI for large | High                                |
| Radar, metric       | 500 m, 1, 2, 5, 10 km | same as small | 500 m, 10, 15, 40, 80 km | BOOK, RULEBOOK-FAN                         | High                                |
| Thermometer, miles  | 2, 5                  | 5, 10         | 25, 50                   | BOOK, ANDRII; WIKI for large               | High for large, medium for the rest |
| Thermometer, metric | 3, 10 km              | 10, 15 km     | 40, 80 km                | BOOK                                       | Medium, see conflicts               |

The 1/4 mile radar is in every size. The free "choose a distance" radar and the 100 mile radar are not listed. The thermometer is "at least" the distance (WIKI).

### Matching (21 subjects, BOOK)

No size limits are given.

| Group       | Subjects                                                                     | What is known beyond the name                                                                                                                                                                         |
| ----------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Divisions   | 1st, 2nd, 3rd, 4th administrative division                                   |                                                                                                                                                                                                       |
| Divisions   | Foreign country (new)                                                        | Read as nearest foreign country. Exact definition unknown                                                                                                                                             |
| Divisions   | Major city (new)                                                             | Definition unknown. ANDRII uses 1 million people, its own choice                                                                                                                                      |
| Coordinates | Degree of latitude, degree of longitude (new)                                | Same number before the decimal point, no rounding. Small and medium: same first decimal too (0.1 degree). East and west (north and south) of zero are different (RULEBOOK-FAN p.37-38; DAMIEN agrees) |
| Natural     | Landmass                                                                     |                                                                                                                                                                                                       |
| Natural     | Elevation band (new)                                                         | Hiders' height within 30 % above or below the seekers' (DAMIEN only, medium)                                                                                                                          |
| Natural     | Terrestrial ecoregion (new)                                                  | Which map to use: unknown                                                                                                                                                                             |
| Natural     | Major external body of water (new)                                           | Seas and oceans as listed by the IHO (RULEBOOK-FAN, DAMIEN; medium)                                                                                                                                   |
| Transit     | Commercial airport, transit line                                             |                                                                                                                                                                                                       |
| Places      | Park, movie theater, zoo or aquarium (now one question), golf course, museum |                                                                                                                                                                                                       |
| Utilities   | Hospital, library                                                            |                                                                                                                                                                                                       |

Gone compared with the standard game: station name length, street or path, mountain, amusement park, separate zoo and aquarium, foreign consulate.

### Weather (new)

| Point                 | Rule                                                                      | Source                  | Confidence                                        |
| --------------------- | ------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------- |
| Question              | Is the hider's value higher or lower than the seekers'?                   | all                     | High                                              |
| Subjects              | Temperature, humidity, wind speed, chance of rain, air quality; all sizes | BOOK, RULEBOOK-FAN      | High                                              |
| Chance of rain        | Percentage for the whole current day, not this hour                       | RULEBOOK-FAN p.30       | High                                              |
| Equal values          | The hider may pick either answer                                          | BOOK, DAMIEN            | High                                              |
| Rounding              | unknown (fan apps use their own margins)                                  | -                       | -                                                 |
| Whose place           | Each side's own current place                                             | wording of the question | Medium: exact spot, station or zone is not stated |
| Weather app or source | unknown. Every fan app chose Open-Meteo by itself                         | -                       | -                                                 |
| Air quality scale     | unknown. Fans use US AQI (two) or the European index (one)                | -                       | -                                                 |
| Time to answer        | 5 minutes                                                                 | BOOK                    | Medium                                            |
| Pages                 | p.29-31                                                                   | RULEBOOK-FAN            | -                                                 |

### Photo

20 subjects in BOOK. Time to answer: 10, 10, 20 minutes, as in the standard game (BOOK).

| Size     | Subject                                                    | Conditions                                                                                                   |
| -------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| All      | Sky timelapse                                              | 5 minutes, 3/4 of the picture is sky, 0.5x lens                                                              |
| All      | Nearest street                                             | Both sides                                                                                                   |
| All      | Selfie from above; in front; from below (three questions)  | Arm straight, normal lens; from below: at most 20 % of the picture is you                                    |
| All      | Three trees nearest the station                            | From an entrance, whole trees, several photos allowed                                                        |
| All      | Tallest structure in sight                                 | Top in the upper third, full width                                                                           |
| All      | Tallest building above three stories seen from the station | From an entrance, roof and full width, top in the upper third                                                |
| All      | Random location                                            | Draw a direction and distance from the station and a direction to face. Dice and range: in the book, unknown |
| All      | Any building seen from the station                         | From an entrance, bottom, full width, up to four stories                                                     |
| + Medium | Widest street                                              | Straight across, eye level, 0.5x lens                                                                        |
| + Medium | Station platform                                           | Eye level, zoom at most 2x                                                                                   |
| + Medium | Roundabout                                                 | From the edge towards the center, 0.5x lens                                                                  |
| + Medium | Coastline                                                  | Where water meets land, zoom at most 3x                                                                      |
| + Medium | Largest inland water                                       | Both banks or the horizon, zoom at most 3x                                                                   |
| + Medium | Three buildings seen from the station                      | As "any building"                                                                                            |
| + Large  | Station interior                                           | As much of the largest room as possible, 0.5x lens                                                           |
| + Large  | Sports field                                               | From the edge to the center, normal lens                                                                     |
| + Large  | Every other rail stop in the zone                          | Each entrance, with some doorframe                                                                           |
| + Large  | Tallest mountain seen from the station                     | From an entrance, zoom at most 3x, top in the upper third                                                    |

### Asking again

| Rule                                                                                                                                | Source         | Confidence                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------- |
| A question may not be repeated until every question of its category (for this size) has been asked; then the category starts afresh | ANDRII, DAMIEN | Medium                                                                 |
| Vetoed and randomized questions do not count as asked                                                                               | ANDRII, DAMIEN | Medium. Differs from the standard game, where a vetoed question counts |

## 3. Set-up and other rules

| Point                                       | Expert mode                                                                                | Standard (RULES-FACTS.md) | Source                          | Confidence                       |
| ------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------- | ------------------------------- | -------------------------------- |
| Hiding time                                 | 4 hours in the show; pack: unknown                                                         | 30 / 60 / 180 min         | WIKI                            | High for the show                |
| Zone radius                                 | 1/4, 1/4, 1/2 mile                                                                         | same                      | RULEBOOK-FAN p.6                | High                             |
| Start hand                                  | One Veto                                                                                   | empty                     | WIKI, DECK-CODE, ANDRII, DAMIEN | High                             |
| Is that Veto extra?                         | Extra, and it leaves the round once used (DECK-CODE); taken from the deck (ANDRII, DAMIEN) | -                         | -                               | Conflict                         |
| Hand limit                                  | 6                                                                                          | 6                         | DECK-CODE                       | Medium                           |
| Unkept and discarded cards                  | Shuffled back into the deck                                                                | not recorded              | DECK-CODE                       | Low: may be that author's choice |
| Endgame: questions which cannot be answered | "Cannot answer" is allowed and still gives cards                                           | same for photos           | DAMIEN                          | Low                              |
| Endgame: photos                             | Must be newly taken                                                                        | not recorded              | DAMIEN                          | Low                              |
| Endgame: how it stops                       | Only once all seekers have been out of the zone for some minutes; number unknown           | not recorded              | DAMIEN                          | Low                              |
| Move, finding the hider, scoring            | unknown whether anything changes                                                           | see RULES-FACTS.md        | -                               | -                                |

## 4. The deck

### What the box holds

| Fact                                                                | Source                        | Confidence |
| ------------------------------------------------------------------- | ----------------------------- | ---------- |
| 50 cards, an Expert investigation book, 2 rulebooks                 | Store listing (search result) | High       |
| Full card list                                                      | not public                    | -          |
| Whether the 50 cards replace the standard deck or are mixed into it | unknown, see conflicts        | -          |

### Curses that can be read

All are new: none is in the standard game, Volume 1 or `curseSpecs.ts`. Copies: unknown for all. "Same" means no different values per size were seen; the show is a large game, so small and medium values may exist.

| Curse            | Values S / M / L    | Effect                                                                                                                                                                    | Casting cost                                                                                                 | Source                       | Confidence                  |
| ---------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------- | --------------------------- |
| Pocketwatch      | none                | Rest of round: any number of drawn time bonuses may be kept; together they count as one kept card                                                                         | Hand limit goes down by 1                                                                                    | STORE, ANDRII, DECK-CODE     | Official photo, second-hand |
| Sandman          | none                | Rest of round: only time bonuses stay in the deck                                                                                                                         | Discard all but time bonuses from the hand                                                                   | STORE, ANDRII, DECK-CODE     | Official photo, second-hand |
| Bermuda Triangle | none seen           | Only photo and radar questions until a radar is answered yes                                                                                                              | In place of a cost: during the curse any radar may be asked again and again, for draw 2 keep 1, also on a no | WIKI, SHOW, DAMIEN           | Seen in the show            |
| Rail Tycoon      | none seen           | Draw and keep 1 card for each station the seekers stop at until they next get off                                                                                         | Discard 1 random card                                                                                        | WIKI, SHOW                   | Seen in the show            |
| Rochambeau       | cost ? / ? / 30 min | Seekers may not leave their train until they beat the hider at rock paper scissors; one try between stops                                                                 | Discard time bonuses worth at least 30 minutes                                                               | WIKI, SHOW                   | Seen in the show            |
| Connoisseur      | none seen           | Hider picks a category; rest of round: draw 1 more there, keep the same number                                                                                            | Discard 1 card                                                                                               | WIKI, SHOW                   | Seen in the show            |
| Thirsty Toad     | none seen           | Rest of round: seekers hold a hand in water when they ask; water they carry along does not count                                                                          | Discard 2 curses                                                                                             | WIKI, SHOW                   | Seen in the show            |
| Beholder         | none seen           | Rest of round: keep 1 more card on every question but photos                                                                                                              | Photo questions are free for the rest of the round                                                           | WIKI, SHOW                   | Seen in the show            |
| Snack Zone       | ? / ? / 15 min      | No question until the seekers get a snack made in the country and, without agreeing first, describe it with the same single word. One try every 15 minutes, no word twice | Eat a snack made in the country                                                                              | WIKI, SHOW                   | Seen in the show            |
| Fortuna          | none seen           | Rest of round: after answering and before drawing, the hider may roll a die. 4 to 6 doubles the reward, 1 to 3 gives nothing                                              | Discard 1 random card                                                                                        | SHOW, DECK-CODE; not in WIKI | Seen in the show            |
| Gearhead         | none seen           | No question until the seekers photograph at least as many motor vehicles as are in the hider's picture                                                                    | Photo from the zone with motor vehicles                                                                      | WIKI                         | Seen in the show            |
| William Tell     | ? / ? / 10 min      | No question until the seekers knock an apple off a partner's head from 10 feet (3 m). One try every 10 minutes                                                            | Take a bite of an apple                                                                                      | WIKI                         | Seen in the show            |

### Curses only seen as a mechanic in fan code

Names, texts and numbers are missing. Do not build these as cards yet.

| Working name                        | Effect                                                                                                                                   | Casting cost                           | Source            | Confidence                            |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ----------------- | ------------------------------------- |
| "Concussion" (name taken from code) | Rest of round: after every no, the seekers may not ask for some minutes; differs per size, values unknown                                | unknown                                | DECK-CODE, DAMIEN | Likely exists                         |
| Unnamed: bigger hand                | Hand limit goes up for the round; by how much is unknown (both fans test with 3)                                                         | The seekers' next question is free     | DECK-CODE, DAMIEN | Likely exists                         |
| Unnamed: search the deck            | Hider takes any one card from the deck                                                                                                   | Discard the whole hand                 | DECK-CODE, DAMIEN | Likely exists                         |
| Unnamed: secret question            | Hider picks a question in secret; if the seekers ask it, a curse of some minutes begins                                                  | A minimum number of answered questions | DECK-CODE, DAMIEN | Likely exists, details unknown        |
| Unnamed: guess                      | Seekers must guess something (DAMIEN hints at wind direction or a number). Wrong: they may not ask for a while and the hider draws cards | unknown                                | DECK-CODE, DAMIEN | Exists in some form; may be two cards |

### Time bonuses and power-ups

| Card                                                             | Type     | Copies              | Values S / M / L                                 | Effect                                                                      | New?                 | Source                                                                    | Confidence                                     |
| ---------------------------------------------------------------- | -------- | ------------------- | ------------------------------------------------ | --------------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------- | ---------------------------------------------- |
| Time bonus                                                       | Time     | unknown             | 4 / 6 / 10 min                                   | Counts if in hand at the end                                                | Value exists already | STORE                                                                     | Official photo, second-hand                    |
| Random time bonus                                                | Time     | unknown             | One die times a number per size; numbers unknown | Rolled at the end of the round. DECK-CODE rolls again for a Duplicate of it | New                  | DECK-CODE, DAMIEN; STORE shows a half-hidden title starting "Ra... Ti..." | Likely exists                                  |
| Time bonus of 45 min                                             | Time     | unknown             | ? / ? / 45                                       | Counts if in hand                                                           | New value            | TILDES                                                                    | Mentioned by viewers; perhaps only in the show |
| Time bonus 2 / 3 / 5                                             | Time     | -                   | -                                                | Taken out in Expert mode                                                    | -                    | ANDRII, DAMIEN (example)                                                  | Low to medium                                  |
| Other time bonuses (6/9/15, 8/12/20, 12/18/30)                   | Time     | unknown             | as printed                                       | -                                                                           | Existing             | ANDRII                                                                    | Guess                                          |
| Veto                                                             | Power-up | 4 seen in one round | -                                                | As standard                                                                 | Existing             | TILDES                                                                    | Medium                                         |
| Duplicate                                                        | Power-up | 2 seen in one round | -                                                | As standard                                                                 | Existing             | TILDES                                                                    | Medium                                         |
| Randomize                                                        | Power-up | unknown             | -                                                | As standard                                                                 | Existing             | TILDES                                                                    | Medium                                         |
| Move; Discard 1 draw 2; Discard 2 draw 3; Draw 1 and expand hand | Power-up | unknown             | Move: standard 10 / 20 / 60 min                  | As standard                                                                 | Existing             | ANDRII                                                                    | Guess                                          |

The 21 time bonuses, 18 power-ups and 11 curses of ANDRII are a reconstruction which fills the gaps with nine curses of the standard game. Do not use these counts as fact.

## 5. Conflicts

| Subject                              | Versions                                                                                                                                                                    | Reading to use                                                                                                                                                     |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Is the Expert deck 50 cards or more? | ANDRII: 50 in all, with 11 curses, nine of them standard. DAMIEN's set-up: take all standard curses and the smallest time bonus out of the standard deck, then add the pack | The second. At least 12 new curses have been seen, more than ANDRII's 11 in all, and the 4 Vetos and 2 Duplicates seen match the standard deck. Still an inference |
| Start Veto                           | Extra card, or one from the deck                                                                                                                                            | Open                                                                                                                                                               |
| Photo that cannot be answered        | ANDRII: draw 2 keep 1. WIKI, BOOK, DECK-CODE: draw 1 keep 1, no special case                                                                                                | Draw 1 keep 1 until the rule book is seen                                                                                                                          |
| Thermometer per size                 | BOOK, ANDRII: two distances per size. RULEBOOK-FAN p.32: larger sizes also keep the shorter ones                                                                            | Two per size; the show's large menu has only 25 and 50                                                                                                             |
| Thermometer in metric                | BOOK has km figures. RULEBOOK-FAN says the rule book has miles only                                                                                                         | BOOK's figures; low risk                                                                                                                                           |
| Fifth weather subject                | WIKI: TBA, and "precipitation". BOOK: air quality, and chance of rain                                                                                                       | BOOK                                                                                                                                                               |
| Matching list                        | WIKI has coastline, garden and bank and lacks landmass, movie theater and museum                                                                                            | BOOK. The wiki seems to read icons, and marks major city and altitude with (?)                                                                                     |
| Photo list                           | WIKI has "three nearest buildings (?)" and "tallest visible object" and lacks the sky timelapse and "any building"                                                          | BOOK                                                                                                                                                               |
| Amusement park matching              | Kept by RULEBOOK-FAN's app, absent in BOOK and WIKI                                                                                                                         | Absent                                                                                                                                                             |
| Fortuna "doubled"                    | One reward of twice the size (draw 8, keep 4: TILDES) or the same reward twice (DECK-CODE)                                                                                  | Open                                                                                                                                                               |

## 6. Open gaps

| Gap                                                                                  | What would close it                                                                |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Full deck, copies, values per size, texts of the unnamed cards                       | Photos of all 50 cards, face up, so that the small print can be read               |
| Which standard cards leave the deck; start Veto; hand limit                          | Rule book p.2-6 and the page on the hider deck (page number unknown)               |
| Weather: source or app, rounding, whose spot, air quality scale                      | Rule book p.29-31                                                                  |
| Repeat rule, photo which cannot be answered, endgame, hiding time                    | Rule book: the pages on asking questions, photos and the endgame (numbers unknown) |
| Thermometer sizes                                                                    | Rule book p.32                                                                     |
| Definitions of foreign country, major city, elevation band, ecoregion, body of water | Rule book p.34-41                                                                  |
| Random location photo: dice and distances                                            | Notes page of the investigation book                                               |
| Pocketwatch, Sandman and the "Ra... Ti..." card at first hand                        | Product photos on the Nebula store page                                            |
