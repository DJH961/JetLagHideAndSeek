# Area packs

A pack is what the app knows about a place beyond the map. It is one folder,
`src/areas/<id>/`, with an `area.json`. The app finds it by itself: no code to
change. `tests/areas.test.ts` checks every pack.

The two packs there now are good examples:

- `luxembourg`: border, zone levels, offline zones and stations, lines,
  timetable, curse cards.
- `lake-constance`: a ready-made game area with its own station list. The place
  search finds it by its name or one of its `aliases`, like any other place.

## What works without a pack

Any place in OpenStreetMap can be played. Questions, zones of every OSM level,
stations, lines and line questions come from the map server. Lines which are
switched on are drawn along rails and streets. "All train stations" takes every
station and halt of the game area. Rest times use the phone's time zone.

A pack adds: names for zone levels, data which needs no map server, a timetable,
local curse cards, its own time zone and a ready-made game area.

## Add an area

1. Make `src/areas/<id>/area.json`. The id is lower case letters, digits and
   dashes, the same as the folder.
2. Add a `border`: the outline as `[lng, lat]` pairs, the last one equal to the
   first. About 100 m of precision is enough. You can export one from
   OpenStreetMap or draw one, for example on geojson.io.
3. Add what you want from the table below.
4. For data files, add `build.json` and run the scripts.
5. Run `npx vitest run --dir tests areas`.

## Minimal example

`src/areas/liechtenstein/area.json` (the outline here is only a rough box):

```json
{
    "id": "liechtenstein",
    "name": "Liechtenstein",
    "version": "2026-12-29",
    "border": [
        [9.47, 47.05],
        [9.64, 47.05],
        [9.64, 47.27],
        [9.47, 47.27],
        [9.47, 47.05]
    ],
    "cards": true
}
```

`src/areas/liechtenstein/cards.json`:

```json
[
    {
        "id": "li-1",
        "name": "Castle View",
        "cost": "Discard 1 card",
        "blocks": true,
        "task": "Take a photo of a castle."
    },
    {
        "id": "li-2",
        "name": "Quiet Ride",
        "cost": "You only need to know about it",
        "blocks": false,
        "task": "Do not talk on the bus for {10/20/30} minutes.",
        "minutes": [10, 20, 30]
    }
]
```

## area.json

| Field                   | Meaning                                                                                                                                                                                                                                                                                                                                |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `name`, `version` | Required. The name appears in the app.                                                                                                                                                                                                                                                                                                 |
| `credits`               | Where the data is from.                                                                                                                                                                                                                                                                                                                |
| `border`                | Outline. Needed for levels, data files and cards; without it the outline of `ready` counts. A game belongs to the pack when the middle of its area is inside.                                                                                                                                                                          |
| `country`               | ISO code, such as `LU`.                                                                                                                                                                                                                                                                                                                |
| `relation`              | OpenStreetMap relation of the whole area. Needed for `stations`.                                                                                                                                                                                                                                                                       |
| `timeZone`              | Such as `Europe/Vienna`. New rest times use it.                                                                                                                                                                                                                                                                                        |
| `levels`                | `[{ "level": 8, "label": "Commune", "noun": "commune" }]`. Optional per level: `note` (shown after the label), `missing` (message where a point has no such zone), `abroad` (its zones also count beyond the border). Only listed levels are offered.                                                                                  |
| `defaultLevel`          | Level a new zone question starts with.                                                                                                                                                                                                                                                                                                 |
| `zones`                 | `true`: `zones.json` is in the folder.                                                                                                                                                                                                                                                                                                 |
| `stations`              | `true`: `stations.json` is in the folder, for a game over the whole `relation`.                                                                                                                                                                                                                                                        |
| `lineData`              | `{ "version": "2026-12-28" }`: `public/areas/<id>/lines.json` exists. Change the version with the file. `"modes": ["train"]` says that it holds only those.                                                                                                                                                                            |
| `timetable`             | `{ "credit": "Timetable: ..., CC BY" }`: `public/areas/<id>/service.json` exists.                                                                                                                                                                                                                                                      |
| `cards`                 | `true`: `cards.json` is in the folder, the regional curses. A game has them when more than half of its area is inside; only then are they loaded. Each has `id` (never change or reuse it), `name`, `cost`, `blocks`, `task` (at most 300 characters; `{a/b/c}` for small, medium, large), and optionally `minutes`, `region`, `spec`. |
| `cardRegions`           | `{ "city": { "label": "...", "bbox": [w, s, e, n], "maxKm": 20 } }`: cards with `"region": "city"` show only for a game within it.                                                                                                                                                                                                     |
| `ready`                 | A game area to pick: `outline`, `stations` (`id`, `name`, `lat`, `lng`, `types`, `seasonal`), `aliases`, `detail`, `start` (`size`, and `minutes` of hiding, in place of what the app suggests by size and stations). Types: Train, Train halt, Light rail, Funicular, Ferry.                                                          |

### Regional game and ships

Both are offered only while the game is played in the area; elsewhere nothing
shows of them.

- `placeData`: `{ "version": "2026-12-31" }` says that
  `public/areas/<id>/places.json` exists: `points` by set (`[id, name, lat, lng]`)
  and `lines` by set (lists of `[lng, lat]`).
- `questions`: questions about the place. `id` (never change or reuse it), `name`,
  `plural`, `group` (`Transit`, `Places of interest` or `Natural`, its place in the
  menu), `about` (`points`, `lines` such as a shore, or `ending` of station
  names), `set` or `endings`, and `kinds`: `{ "kind": "tentacles", "reach": 25 }`,
  `matching` or `measuring`, each with a switch; `"off": true` starts it off.
  `reach` (km) only says whether it is a small tentacle (up to 5) or a large one;
  how far it reaches is the distance of the house rules for that size.
- `swapsOut`: questions with no use here, such as `"measuring:coastline"`. They
  start off with the regional game, and each can be switched on again.
- `swapsIn`: the opposite, such as `"matching:foreign-country"`.
- `photos`: photo questions: `id`, `name`, `must`, `note`.
- `ships`: lines of ships which can be added one by one: `id`, `name`, `ticket`
  (`included` or `extra`), `season`, `trips`, `price`, `link`, `lines` (their names
  in `lines.json`) and `stops`. A stop with `at` belongs to that listed station;
  one with `"off": true` stays off when its line is switched on.

`spec` holds what the app adds to a card: `details` (finer rules), `tools`,
`shots`, `noTransit` and so on, as in `src/lib/game/curseSpecs.ts`.

## Data files

`build.json`, next to `area.json`:

```json
{
    "iso": "LU",
    "linesBbox": [49.33, 5.65, 50.25, 6.72],
    "zoneLevels": [2, 6, 8, 9]
}
```

Use `relation` instead of `iso` for an area which is not a country, or `bbox`
(south, west, north, east) for one across borders, as `lake-constance` does.
There, `modes` limits what is asked for, `onlyAtStations` keeps the lines of the
listed stations, and `networks` names lines which share a number: "S1 (Ostwind)". Each script
prints its map server query with `--query`; save the answer as JSON (for example
from overpass-turbo.eu) and pass it in.

```sh
python -I scripts/areas/build_zones.py <id> --query
python -I scripts/areas/build_zones.py <id> zones-answer.json
python -I scripts/areas/build_stations.py <id> stations-answer.json
python -I scripts/areas/build_lines.py <id> lines-answer.json --gtfs gtfs.zip
python -I scripts/areas/build_service.py <id> gtfs.zip
```

`build_service.py` reads any GTFS feed. It was made for Luxembourg's: the words
it takes for school buses can be replaced with `schoolWords` in `build.json`.
Check its report for a new feed.
