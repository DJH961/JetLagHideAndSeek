# Lake Constance game: what it needs

State: 28 December 2026. The map is in the app: outline and stations, to explore and edit.
Everything else on this page is research and ideas for later.

## What is built

- Area picker at the top of the map: "Lake Constance" beside "Draw game area".
- It brings its own outline (zones Ost and West, 203 points) and 238 stations, 2 of them ferry piers.
  Data: `src/maps/lakeConstance.json`. No map server is needed for them.
- Stations, tab Setup: switch any station off or on, add a missing one by tapping the map, remove added ones.
  Stations in the list itself can be switched off, not moved or renamed; for that, change the data file.
- Every station has a type: Train (125), Train halt (95), Light rail (14), Ferry (4), Funicular (2).
  Romanshorn and Friedrichshafen Hafen count as Train and Ferry. Under "Station types and sources" a type can be
  switched off or on as a whole. "Still possible" is grouped by type here, as no lines are known.
  - Light rail is the line Appenzell/Teufen, St. Gallen, Trogen (S20, S21, S22). The map only marks Marktplatz and
    Spisertor as light rail; the other 12 stops got it from the line.
  - S15 (Frauenfeld to Wil), S25 (Rorschach to Heiden) and S26 (Rheineck to Walzenhausen) stay trains, as on the map.
  - Ferry means the two ferries of the ticket. Piers of excursion ships are not marked.
- Six stations start switched off, as they only have trains on some days in season: Bad Wurzach, Göggingen,
  Krauchenwies, Menningen-Leitishofen, Mühlingen-Zoznegg, Zizenhausen.
- Leaving the area brings back the stations you had before. Your edits here are kept for the next time.
- Game size and zone radius stay as they are: choose "large" (1 km) yourself.
- **Lines are switched off here on purpose**, see "Lines with the same number" below. Line badges and
  line questions therefore do nothing in this area yet.

How the outline was made: borders of Vorarlberg (without Kleinwalsertal), Liechtenstein and the districts Konstanz,
Bodenseekreis, Ravensburg and Lindau, and for the rest the area closer to a place inside the ticket zones than to one outside.
It is a good approximation, not the legal border. Every station lies more than 1 km inside, so zones are not cut.

## The ticket

It is the **Bodensee Ticket**, zones **Ost + West**. Prices valid from 13 December 2026, same number in EUR and CHF:

| Ost + West | Full | Reduced | Small group (1 to 2 adults, up to 4 children) |
| --- | --- | --- | --- |
| 1 day | 34 | 26 | 58 |
| 3 days in a row | 58 | 45 | 99 |

- Reduced: Deutschlandticket, BahnCard, Halbtax, GA, Vorteilscard, Klimaticket.
- Two adults on one small group ticket pay 29 each, but must stay together.
- Valid until the end of service, at the latest 05:00 the next morning.
- Trains, buses and two ferries: Konstanz-Staad to Meersburg, and Friedrichshafen to Romanshorn.
- **Not** valid: excursion boats, the Konstanz to Friedrichshafen catamaran, and ICE/IC/EC inside Germany
  (exceptions: released ICs Engen to Konstanz, and long-distance trains Lindau to Bregenz).
- Zone Süd (Appenzell, Gossau, Wil, Herisau, Altstätten, Buchs) is only sold with the other two: 48 for one day.
  Trains between St. Gallen and Weinfelden via Gossau, or St. Gallen and Wil, therefore leave the ticket area.

## The game area

- 238 stations: Schaffhausen, Engen and Bad Saulgau to Leutkirch, Oberstaufen, Langen am Arlberg and Schruns.
- 132 km between the two furthest stations. Switzerland 116, Germany about 80, Austria 38, Liechtenstein 2.
- This is a "large" game: 1 km zone, 180 minutes to hide, all thermometers up to 75 km.
- 58 stations have another one within 1 km, mostly in St. Gallen.
- Räuberbahn, Moorbahn and Biberbahn only run on some days in season; the Räuberbahn stops beyond Altshausen are not in the list.

## Before choosing a date: closures in 2027

| Line | Closed | How sure |
| --- | --- | --- |
| Aulendorf to Kißlegg | until about the end of March 2027 | DB press release, 30 November 2026 |
| Ulm to Friedrichshafen to Lindau | 14 May to 9 July 2027 | newspaper, July 2026; check with DB |
| Radolfzell to Friedrichshafen | 4 months, in sections, dates unknown | passenger association, March 2026 |
| Offenburg to Engen | several shorter closures, dates unknown | newspaper, July 2026 |

April to early May looks best so far, if the Radolfzell to Friedrichshafen dates allow it.

## What still has to change in the app

### 1. Must be fixed, or answers can be wrong

1. **Lines with the same number become one line.** `src/maps/lines.ts` names a line by type and number only.
   In this area S1 is Schaffhausen to Wil and also Lindau to Bludenz. S2 and S4 are double as well.
   A "same line" question would keep or remove the wrong stations. Fix: tell them apart by network,
   but keep one line with two operators (IR13) together. Show it as "S1 Vorarlberg".
   Until then `withoutLines` in `src/maps/lines.ts` loads no lines for this area; remove it with the fix.
2. **Ferries are not lines.** The line search only asks for bus, tram, train, light rail and subway.
   Add ferry as its own transport type, limited to the two ferries of the ticket. Add funicular for Mühlegg.
3. **Types and the questions.** Listed stations have a type since 29 December 2026. Not checked yet: whether
   "transit type" uses it. Stations added by hand still have none.
4. **Useless questions are still offered.** See the table below.

### 2. Needed to set it up

5. **Ship the lines with the app** too, as for Luxembourg's timetable. From the map server, lines with buses are 6.3 MB and 11 s,
   trains and ferries only 0.65 MB and 1.4 s. The app gives up on a map server after 20 s.
6. **Ship the places for questions** (museums, zoos and so on). "Prepare area" still downloads those.
   It worked in 1.4 s on 28 December, but the map servers had bad days before.
7. **Choose large game and 1 km** together with the area, if wanted.
8. **Move or rename a listed station** in the app, and a "back to the original list" button.

### 3. Good to have

9. Colours for lines without one in OpenStreetMap (S5, S6, RE 5 and others).
10. Draw lines along the track. Now they go straight from stop to stop, across the lake or hills.
11. Zone names per country: canton, Land, Landkreis, Bezirk. Now it says "zone, level 6".
12. Curse cards: the Luxembourg ones are left out here on their own. Own Lake Constance cards are possible.
13. A room keeps at most 500 records. Test whether a long day or three days fits.

## Is a different map needed?

No. The Transport map the app already uses covers all four countries, and so does OpenStreetMap, where stations and lines come from.
What is missing is data preparation, not a map. A timetable is not needed either: with trains only, the seasonal lines can be left out by hand.
OpenStreetMap does not yet have every change of December 2026: REX1 is still drawn only to Lindau, but was announced to run to Friedrichshafen.

## Questions

Measured against 240 stations, two of which were doubles and have gone since. "Largest group" is how many stations share the most common answer.

| Question | Here | Verdict |
| --- | --- | --- |
| Country | CH 118, DE about 80, AT 38, LI 2 | very good |
| State or canton | Baden-Württemberg 71, Thurgau 60, Vorarlberg 38, St. Gallen 35, others | very good |
| District | about 25, largest 26 stations | very good |
| Level 5 | Germany only | hide |
| Nearest airport | 5 airports, largest group 92 | good |
| Nearest zoo, cinema, hospital, golf course | 18 to 59 different answers | good; check the list, "zoo" includes small animal parks |
| Nearest consulate | 8 answers, largest 64 | fine |
| Nearest museum, library | over 100 answers | good for the end, weak early |
| Nearest amusement park | 18 answers, but includes trampoline halls | clean up the list |
| Aquarium, nearest | only Sea Life Konstanz, same for all | hide for matching, good for measuring |
| Major city over 1 million | none in the area | hide |
| High-speed line | none that is useful | hide |
| Coastline | the sea, hundreds of km away | replace by **distance to the lake shore** |
| Park, mountain | about 1,800 and 2,900 in the surrounding box; the app stops at 1,000 | only with a chosen list, such as peaks with a cable car |
| Line family 10 to 19 | needs plain numbers, S and RE lines have none | replace by **line type: S, RE/REX, IR/IC, ferry** |
| First letter, name length | S has 46 stations, otherwise well spread | good |
| Radar 160 km | larger than the area | already blocked |

New ones worth adding: distance to the lake shore, ticket zone Ost or West, and "is your station on the lake".

## Ideas for later

- Other ready-made areas in the same way, such as Luxembourg, so that nobody has to search and prepare.
- Zone Süd as an extra switch, for the 48 ticket.
- A smaller variant for a shorter day, only Ost or only West (29 each).
- Ferry times on the pier: a missed ferry costs far more than a missed train.
- A warning at stations where the last train leaves early, from the public timetables.
- A note with the closures of the chosen day.
- Photo questions for the lake: a pier, a lighthouse, the Alps across the water.

## Order of work

1. Explore the map and correct the stations.
2. Lines with the same number, ferries as lines, type of own stations (with tests).
3. Lines and places shipped with the app.
4. Questions: hide the useless ones, add lake shore, zone and line type.
5. Test round with simulated phones, then real phones with Swiss mobile data (check roaming: Switzerland is not in the EU).

## Not checked

- The station list was built by matching names to the ticket's place list and has not been checked one by one.
- Closure dates marked above, and the bodo part of the zone map.

## Sources

- Tariff, places and zones: https://www.bodensee-ticket.com/zonen/ and https://www.bodensee-ticket.com/preise/ (T 791, valid from 13 December 2026)
- Stations, lines, places: OpenStreetMap contributors, ODbL, 28 December 2026
- Aulendorf to Kißlegg: https://www.deutschebahn.com/de/presse/presse-regional/pr-stuttgart-de/aktuell/presseinformationen/Bahnstrecke-zwischen-Aulendorf-und-Kisslegg-bleibt-laenger-gesperrt-14105208
- Südbahn, Schwarzwaldbahn: https://www.schwaebische.de/regional/baden-wuerttemberg/monatelange-vollsperrungen-der-suedbahn-nicht-weit-von-hier-machen-sie-s-besser-und-vertraeglicher-4686370
- Radolfzell to Friedrichshafen, REX1: https://pro-bahn-bw.de/files/260328_Vortrag_Bodensee-S-Bahn.pdf
