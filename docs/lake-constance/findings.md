# Lake Constance game: where it stands

State: 31 December 2026, branch `feat/lake-constance-game`. **Not live yet.**
The next game is a large one, probably at the end of April or on 1 and 2 May 2027.

## What is built

### Area and stations

- Pick "Lake Constance" as the game area. It brings its outline (ticket zones Ost and West) and 238 stations.
- Types: Train 123, Train halt 95, Light rail 14, Funicular 2, Ferry only 2, Train and Ferry 2
  (Romanshorn, Friedrichshafen Hafen).
- Six stations start switched off, as trains stop there only on some days: Bad Wurzach, Göggingen,
  Krauchenwies, Menningen-Leitishofen, Mühlingen-Zoznegg, Zizenhausen. That leaves 232 in play.
- Stations can be switched off or added. Listed ones cannot be moved or renamed. Added ones have no type.
- Choose "large" (1 km zone) yourself. The app does not offer it with the area.

### Lines, zones and borders

- Train, ferry and funicular lines come with the app. Lines which share a number are told apart,
  such as "S1 (Vorarlberg)" and "S1 (Ostwind)".
- Ferry and funicular are transport types of their own.
- Night trains, IC 4, IC 87 and IC1 are out. EC 98, EC 99, RJ, RJX, IC5, IC8 and IC81 stay.
  The reasons are in `src/areas/lake-constance/build.json`.
- Some lines have no colour: several trains (such as RE 5 and S6), the funicular and all ships.
- Zones of the four countries come with the app. Liechtenstein also counts as its own state or canton.
- A national border is as far as the next country's land. The open Obersee has none.

### How the outline was made

Borders of Vorarlberg (without Kleinwalsertal), Liechtenstein and the districts Konstanz, Bodenseekreis,
Ravensburg and Lindau. For the rest, the area closer to a place inside the ticket zones than to one outside.
A good approximation, not the legal border. Every listed station lies more than 1 km inside.

## Ships

The two car ferries are in the ticket and always on. The six other lines have a switch each,
are marked "extra ticket" and are off at first. Switching one on adds its piers and its line.
A pier beside a station joins it. There is no live timetable. Each line links to its operator.

| Line                                      | Season                                                  | Trips                                         | Price (year)                  | At first |
| ----------------------------------------- | ------------------------------------------------------- | --------------------------------------------- | ----------------------------- | -------- |
| Car ferry Konstanz-Meersburg              | All year                                                | Several an hour                               | In the ticket                 | On       |
| Car ferry Friedrichshafen-Romanshorn      | All year                                                | Hourly                                        | In the ticket                 | On       |
| Whole lake: Konstanz, Überlingen, Bregenz | Daily, 26 March to 10 October 2027                      | 2 a day end to end (4 h), more on short parts | Day pass 25 to 47.50 € (2027) | Off      |
| Rorschach-Lindau                          | Weekends from 26 March 2027, daily from 6 May           | 5 a day, about 1 h                            | **Not found**                 | Off      |
| Kreuzlingen-Schaffhausen                  | Thursday to Sunday from 26 March 2027, daily from 1 May | 3 a day, 4 on Sundays                         | Day pass CHF 49.50 (2027)     | Off      |
| Radolfzell-Reichenau                      | Wednesday to Sunday from 26 March 2027                  | 4 a day                                       | 8.60 €, day 17.20 € (2027)    | Off      |
| Wallhausen-Überlingen                     | Daily, 3 April to 3 October 2027                        | 9 a day, 7 on weekends                        | 6 € (2026)                    | Off      |
| Catamaran Konstanz-Friedrichshafen        | All year                                                | About hourly (**unverified**, tourism page)   | 14.30 € (2026), no discount   | Off      |

- Mainau and Büsingen start switched off, also with their line on. Büsingen is a stop on request.
  Mainau charges admission (**unverified**, from memory).
- The operators of the whole lake, Rorschach-Lindau and Kreuzlingen-Schaffhausen give 25% off with
  the Bodensee Ticket. Whether that covers day passes is open.
- Choose ships before the start. During a game, switching a line on does not add Mainau or Büsingen.

## Regional questions

One row "Lake Constance" on the Questions page switches them on. It shows only for a game in this area.
Each question stands with its kind and has its own switch. Places: see [places.md](places.md).

| Question                                                   | Asked as                            |
| ---------------------------------------------------------- | ----------------------------------- |
| Döner place, Bakery, Ice cream parlour, Bathing spot       | Tentacle 2 km                       |
| Castle, Ship pier, Aldi or Hofer                           | Matching, measuring                 |
| Brewery                                                    | Tentacle 25 km, matching, measuring |
| Lake shore                                                 | Measuring                           |
| Place name ending (fixed list, such as -ingen, -wil, -ach) | Matching                            |

The distances of the tentacles are the usual ones; they follow the house rules if those are changed.

That is 15 questions, plus 3 photos (Döner menu board, village fountain or statue, bakery counter): 18 in all.
"Nearest foreign country" is switched on as well. There are no regional curses.

Run on 31 December with `python -I scripts/areas/check_questions.py lake-constance` (232 stations).
"Left" is how much of the circle remains after a hit. Small is strong.

- Tentacles at 2 km, left: bakery 38%, Döner 50%, ice cream 65%, bathing spot 67%, castle 83%.
- Brewery at 25 km: 17% left, 9 in reach at a middle station.
- No tentacle for castles, piers or Aldi: too strong at 25 km (5%, 9%, 8% left).
- Matching, different nearest places: castle 129, Aldi or Hofer 66, ship pier 45, brewery 37.
  The most common one is shared by at most 29 stations (piers).
- The place name endings were not measured by the script.

### Switched off with the regional game

12 usual questions. Each can be switched on again.

| Question                                  | Why                                 |
| ----------------------------------------- | ----------------------------------- |
| Tentacle cinema                           | None within 2 km at 69% of stations |
| Tentacle hospital                         | None within 2 km at 69% of stations |
| Tentacle aquarium                         | Only Sea Life Konstanz              |
| Tentacle metro line                       | None, the nearest is in Zurich      |
| Matching aquarium                         | Same answer for all                 |
| Matching major city, measuring major city | None in the area                    |
| Matching sea, measuring coastline         | The sea is hundreds of km away      |
| Measuring high-speed line                 | None that is useful                 |
| Matching landmass                         | No reason measured                  |
| Measuring 7-Eleven                        | No reason measured                  |

The cinema and hospital figures are from the plan and were not run again.
Every game, not only here, now has a switch for each tentacle, one for its other distance (off at first), and
switches for the custom questions.

## The ticket

It is the **Bodensee Ticket**, zones **Ost + West**. Prices valid from 13 December 2026, same number in EUR and CHF:

| Ost + West      | Full | Reduced | Small group (1 to 2 adults, up to 4 children) |
| --------------- | ---- | ------- | --------------------------------------------- |
| 1 day           | 34   | 26      | 58                                            |
| 3 days in a row | 58   | 45      | 99                                            |

- Reduced: Deutschlandticket, BahnCard, Halbtax, GA, Vorteilscard, Klimaticket.
- Two adults on one small group ticket pay 29 each, but must stay together. Players buy their own tickets.
- Valid until the end of service, at the latest 05:00 the next morning.
- Trains, buses and the two car ferries.
- **Not** valid: excursion boats, the catamaran, and ICE/IC/EC inside Germany
  (exceptions: released ICs Engen to Konstanz, and long-distance trains Lindau to Bregenz).
- Zone Süd (Appenzell, Gossau, Wil, Herisau, Altstätten, Buchs) is only sold with the other two: 48 for one day.
  Trains between St. Gallen and Weinfelden via Gossau, or St. Gallen and Wil, therefore leave the ticket area.

## Rail closures in 2027

| Line                             | Closed                                  | How sure                            |
| -------------------------------- | --------------------------------------- | ----------------------------------- |
| Aulendorf to Kißlegg             | until about the end of March 2027       | DB press release, 30 November 2026  |
| Ulm to Friedrichshafen to Lindau | 14 May to 9 July 2027                   | newspaper, July 2026; check with DB |
| Radolfzell to Friedrichshafen    | 4 months, in sections, dates unknown    | passenger association, March 2026   |
| Offenburg to Engen               | several shorter closures, dates unknown | newspaper, July 2026                |

April to early May looks best, if the Radolfzell to Friedrichshafen dates allow it.

## Open

Before going live:

- The owner's yes on the new pictures.
- Merge with the new look (`feat/show-look`).

Before the game:

- Publish the room server (`npx wrangler deploy` in `worker/`).
- Check mobile data in Switzerland (not in the EU).
- Look at the closures again in March.
- Test outside with real phones.

Not decided: an offer "large game, 1 km" with the area, and switches for division levels,
radar and thermometer as a whole.

Later, perhaps: regional curses, zone Süd, a warning for last trains, moving or renaming listed stations,
small ferries (Höri, Allensbach-Reichenau).

## Not checked

- The station list was built by matching names to the ticket's place list and has not been checked one by one.
- Closure dates marked above, and the bodo part of the zone map.

## Sources

- Tariff, places and zones: https://www.bodensee-ticket.com/zonen/ and https://www.bodensee-ticket.com/preise/ (T 791, valid from 13 December 2026)
- Stations, lines, zones, places: OpenStreetMap contributors, ODbL, December 2026
- Ships: the operators' pages, linked in `src/areas/lake-constance/area.json`
- Aulendorf to Kißlegg: https://www.deutschebahn.com/de/presse/presse-regional/pr-stuttgart-de/aktuell/presseinformationen/Bahnstrecke-zwischen-Aulendorf-und-Kisslegg-bleibt-laenger-gesperrt-14105208
- Südbahn, Schwarzwaldbahn: https://www.schwaebische.de/regional/baden-wuerttemberg/monatelange-vollsperrungen-der-suedbahn-nicht-weit-von-hier-machen-sie-s-besser-und-vertraeglicher-4686370
- Radolfzell to Friedrichshafen: https://pro-bahn-bw.de/files/260328_Vortrag_Bodensee-S-Bahn.pdf
