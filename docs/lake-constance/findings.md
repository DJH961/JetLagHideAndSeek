# Lake Constance game: what it needs

State: 28 December 2026. Research only, no app code changed yet.
Station list: `stations.json` in this folder (draft, 240 entries).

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

- About 240 stations: Schaffhausen, Engen and Bad Saulgau to Leutkirch, Oberstaufen, Langen am Arlberg and Schruns.
- 132 km between the two furthest stations. Switzerland 118, Germany about 80, Austria 38, Liechtenstein 2.
- This is a "large" game: 1 km zone, 180 minutes to hide, all thermometers up to 75 km.
- 58 stations have another one within 1 km, mostly in St. Gallen.
- Leave out: Räuberbahn, Moorbahn and Biberbahn stations, which only have trains on some days in season.
  Bad Wurzach and five Biberbahn stops (Göggingen, Krauchenwies, Menningen-Leitishofen, Mühlingen-Zoznegg, Zizenhausen) are still in the draft list.

## Before choosing a date: closures in 2027

| Line | Closed | How sure |
| --- | --- | --- |
| Aulendorf to Kißlegg | until about the end of March 2027 | DB press release, 30 November 2026 |
| Ulm to Friedrichshafen to Lindau | 14 May to 9 July 2027 | newspaper, July 2026; check with DB |
| Radolfzell to Friedrichshafen | 4 months, in sections, dates unknown | passenger association, March 2026 |
| Offenburg to Engen | several shorter closures, dates unknown | newspaper, July 2026 |

April to early May looks best so far, if the Radolfzell to Friedrichshafen dates allow it.

## What has to change in the app

### 1. Must be fixed, or answers can be wrong

1. **Lines with the same number become one line.** `src/maps/lines.ts` names a line by type and number only.
   In this area S1 is Schaffhausen to Wil and also Lindau to Bludenz. S2 and S4 are double as well.
   A "same line" question would keep or remove the wrong stations. Fix: tell them apart by network,
   but keep one line with two operators (IR13) together. Show it as "S1 Vorarlberg".
2. **Ferries are not lines.** The line search only asks for bus, tram, train, light rail and subway.
   Add ferry as its own transport type, limited to the two ferries of the ticket. Add funicular for Mühlegg.
3. **Own stations lose their type.** `customStationPlaces` in `src/maps/stations.ts` keeps only id, name and place,
   so trains are not found there and "transit type" says bus. Keep the type.
4. **Useless questions are still offered.** See the table below.

### 2. Needed to set it up

5. **A ready-made "Lake Constance" area**: one tap for outline, station list, large game and 1 km.
   The outline has to be one ring with few points: `findPlacesInZone` joins several rings into one,
   and the outline is part of every request address.
6. **Load only what is played.** "Prepare area" loads all stop types; the box around the area has 21,115 bus stops.
   Line data with buses: 6.3 MB and 11 s. Trains and ferries only: 0.65 MB and 1.4 s.
   The app gives up on a map server after 20 s. Best: ship stations and lines with the app, as for Luxembourg.
7. **Names.** Stations such as "Konstanz-Staad (ferry)"; two entries each for Marktplatz and Spisertor in St. Gallen.

### 3. Good to have

8. Colours for lines without one in OpenStreetMap (S5, S6, RE 5 and others).
9. Draw lines along the track. Now they go straight from stop to stop, across the lake or hills.
10. Zone names per country: canton, Land, Landkreis, Bezirk. Now it says "zone, level 6".
11. Curse cards: the Luxembourg ones are left out here on their own. Own Lake Constance cards are possible.
12. A room keeps at most 500 records. Test whether a long day or three days fits.

## Is a different map needed?

No. The Transport map the app already uses covers all four countries, and so does OpenStreetMap, where stations and lines come from.
What is missing is data preparation, not a map. A timetable is not needed either: with trains only, the seasonal lines can be left out by hand.
OpenStreetMap does not yet have every change of December 2026: REX1 is still drawn only to Lindau, but was announced to run to Friedrichshafen.

## Questions

Measured against the 240 stations. "Largest group" is how many stations share the most common answer.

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

## Order of work

1. Lines with the same number, ferries as lines, type of own stations (with tests).
2. Lake Constance data file: outline, checked stations, lines.
3. One-tap set-up and smaller download.
4. Questions: hide the useless ones, add lake shore, zone and line type.
5. Test round with simulated phones, then real phones with Swiss mobile data (check roaming: Switzerland is not in the EU).

## Not checked

- The station list was built by matching names to the ticket's place list and has not been checked one by one.
- Closure dates marked above, and the bodo part of the zone map.
- Nothing was tried in the running app with this area yet.

## Sources

- Tariff, places and zones: https://www.bodensee-ticket.com/zonen/ and https://www.bodensee-ticket.com/preise/ (T 791, valid from 13 December 2026)
- Stations, lines, places: OpenStreetMap contributors, ODbL, 28 December 2026
- Aulendorf to Kißlegg: https://www.deutschebahn.com/de/presse/presse-regional/pr-stuttgart-de/aktuell/presseinformationen/Bahnstrecke-zwischen-Aulendorf-und-Kisslegg-bleibt-laenger-gesperrt-14105208
- Südbahn, Schwarzwaldbahn: https://www.schwaebische.de/regional/baden-wuerttemberg/monatelange-vollsperrungen-der-suedbahn-nicht-weit-von-hier-machen-sie-s-besser-und-vertraeglicher-4686370
- Radolfzell to Friedrichshafen, REX1: https://pro-bahn-bw.de/files/260328_Vortrag_Bodensee-S-Bahn.pdf
