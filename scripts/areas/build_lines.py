#!/usr/bin/env python3
"""Builds public/areas/<area>/lines.json: every train, tram and bus line of an
area with its stops and its way along rails and streets, so that the app needs
no map server for them.

    python -I scripts/areas/build_lines.py <area> --query
    python -I scripts/areas/build_lines.py <area> rail.json bus.json [--gtfs gtfs.zip]

The files are answers of the Overpass API to the query which `--query` prints;
more than one is fine, as the buses of a country can be 60 MB. A timetable only
fills in lines the map does not have. Settings from
`src/areas/<area>/build.json`: `iso` (country code), `relation` or `bbox`, and
`linesBbox` [south, west, north, east], beyond which lines are cut off.
Also from there, all optional:
- `leaveOut`: lines not to take, each with the reason. `kept` only records why
  others stay.
- `colours`: `lines`, `colour` and `source` for lines without one on the map.
- `routes`: ferries, funiculars and ships, which the map hardly has as lines:
  `id` (made up, unique over all areas), `route`, `ref`, `colour`, and the map's
  numbers of the `stops` (nodes) and `ways` in order.
Source: OpenStreetMap contributors, ODbL. Standard library only.
"""

import argparse
import collections
import csv
import io
import json
import math
import os
import re
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def config_of(area):
    """What `src/areas/<area>/build.json` says; nothing without the file."""
    path = os.path.join(ROOT, "src", "areas", area, "build.json")
    if not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8") as file:
        return json.load(file)


def out_of(area, name):
    folder = os.path.join(ROOT, "public", "areas", area)
    os.makedirs(folder, exist_ok=True)
    return os.path.join(folder, name)


def query_of(config):
    routes = config.get("routes", [])
    if not routes:
        return routes_query(config)
    ids = {
        key: ",".join(str(x) for x in sorted({x for r in routes for x in r[key]}))
        for key in ("stops", "ways")
    }
    return f"""{routes_query(config)}
node(id:{ids["stops"]});
out;
way(id:{ids["ways"]});
out geom;"""


def routes_query(config):
    modes = "|".join(config.get("modes", ["bus", "tram", "train", "light_rail", "subway"]))
    if "bbox" in config:
        box = ",".join(str(x) for x in config["bbox"])
        return f"""[out:json][timeout:180];
rel({box})[type=route][route~"^({modes})$"];
out geom({box});"""
    if "iso" in config:
        area = f'area["ISO3166-1"="{config["iso"]}"][admin_level=2]->.a;'
    else:
        area = f"area({3600000000 + config['relation']})->.a;"
    return f"""[out:json][timeout:180];
{area}
rel(area.a)[type=route][route~"^({modes})$"];
out geom;"""


# Lines may leave the area; what is farther out is of no use to a game
SOUTH, WEST, NORTH, EAST = -90.0, -180.0, 90.0, 180.0
SIMPLIFY = 6
"""Metres a drawn line may be off."""
JOIN = 25
"""Metres between two ways which still are one: no longer gap is drawn."""
APART = {"train": 150, "tram": 60, "bus": 45, "ferry": 150, "funicular": 60}
"""Metres from the main way at which another direction is one of its own."""
BRANCH = 200
"""Shorter side ways are left out, such as the other side of a square."""

LAT = 111195.0
LNG = LAT


def set_bbox(south, west, north, east):
    global SOUTH, WEST, NORTH, EAST, LNG
    SOUTH, WEST, NORTH, EAST = south, west, north, east
    LNG = LAT * math.cos(math.radians((south + north) / 2))


def flat(p):
    return p[1] * LNG, p[0] * LAT


def metres(a, b):
    return math.hypot((a[1] - b[1]) * LNG, (a[0] - b[0]) * LAT)


def off(p, a, b):
    """Metres from a point to a straight piece."""
    (x, y), (ax, ay), (bx, by) = flat(p), flat(a), flat(b)
    dx, dy = bx - ax, by - ay
    size = dx * dx + dy * dy
    t = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / size)) if size else 0
    return math.hypot(x - ax - t * dx, y - ay - t * dy)


def length(path):
    return sum(metres(a, b) for a, b in zip(path, path[1:]))


def simplify(path, tolerance=SIMPLIFY):
    if len(path) < 3:
        return path
    keep = {0, len(path) - 1}
    stack = [(0, len(path) - 1)]
    while stack:
        a, b = stack.pop()
        best, at = 0, None
        for i in range(a + 1, b):
            d = off(path[i], path[a], path[b])
            if d > best:
                best, at = d, i
        if at is not None and best > tolerance:
            keep.add(at)
            stack += [(a, at), (at, b)]
    return [path[i] for i in sorted(keep)]


class Near:
    """How far a point is from everything added so far."""

    CELL = 200.0

    def __init__(self, paths=()):
        self.cells = collections.defaultdict(list)
        for path in paths:
            self.add(path)

    def add(self, path):
        for a, b in zip(path, path[1:]):
            (ax, ay), (bx, by) = flat(a), flat(b)
            steps = max(1, math.ceil(math.hypot(bx - ax, by - ay) / (self.CELL / 2)))
            for key in {
                (
                    int((ax + (bx - ax) * i / steps) // self.CELL),
                    int((ay + (by - ay) * i / steps) // self.CELL),
                )
                for i in range(steps + 1)
            }:
                self.cells[key].append((a, b))

    def far(self, p):
        """Metres, exact up to 200."""
        x, y = flat(p)
        x, y = int(x // self.CELL), int(y // self.CELL)
        return min(
            (
                off(p, a, b)
                for i in (-1, 0, 1)
                for j in (-1, 0, 1)
                for a, b in self.cells.get((x + i, y + j), ())
            ),
            default=math.inf,
        )


def around(ring, start, end):
    """A roundabout from where a line comes in to where it leaves, clockwise or
    not as it is drawn: in Luxembourg that is the way of the traffic."""
    ring = ring[:-1]
    i = min(range(len(ring)), key=lambda k: metres(ring[k], start))
    j = min(range(len(ring)), key=lambda k: metres(ring[k], end))
    out = [ring[i]]
    while i != j:
        i = (i + 1) % len(ring)
        out.append(ring[i])
    return out


def chain(ways):
    """The ways of one direction, in the order of the relation, as unbroken
    paths. Where a way does not go on from the last one, a new path begins."""
    paths, current = [], []
    for index, way in enumerate(ways):
        after = ways[index + 1] if index + 1 < len(ways) else None
        ring = len(way) > 3 and way[0] == way[-1]
        if ring:
            start = current[-1] if current else way[0]
            ends = [after[0], after[-1]] if after else [start]
            end = min(ends, key=lambda p: min(metres(p, q) for q in way))
            if current and min(metres(start, q) for q in way) > JOIN:
                paths.append(current)
                current = []
            part = around(way, start, end)
            current = current + part if current else part
            continue
        if not current:
            # Turned so that the next one goes on from its end
            if after and min(metres(way[0], q) for q in after) < min(
                metres(way[-1], q) for q in after
            ):
                way = way[::-1]
            current = list(way)
            continue
        if metres(current[-1], way[-1]) < metres(current[-1], way[0]):
            way = way[::-1]
        if metres(current[-1], way[0]) <= JOIN:
            current += way
            continue
        paths.append(current)
        if after and min(metres(way[0], q) for q in after) < min(
            metres(way[-1], q) for q in after
        ):
            way = way[::-1]
        current = list(way)
    if current:
        paths.append(current)
    clean = []
    for path in paths:
        path = [p for i, p in enumerate(path) if i == 0 or p != path[i - 1]]
        if len(path) > 1:
            clean.append(path)
    return clean


def inside(p):
    return SOUTH <= p[0] <= NORTH and WEST <= p[1] <= EAST


def clip(path):
    out, current = [], []
    for p in path:
        if inside(p):
            current.append(p)
        elif current:
            out.append(current)
            current = []
    out.append(current)
    return [x for x in out if len(x) > 1]


def branches(paths, near, apart, shortest=BRANCH):
    """The parts which lead away from what is drawn already, tied to it."""
    out = []
    for path in paths:
        # Long straight pieces are looked at along their way too
        dense = [path[0]]
        for a, b in zip(path, path[1:]):
            steps = max(1, math.ceil(metres(a, b) / 50))
            dense += [
                (a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps)
                for i in range(1, steps + 1)
            ]
        away = [near.far(p) > apart for p in dense]
        i = 0
        while i < len(dense):
            if not away[i]:
                i += 1
                continue
            j = i
            while j + 1 < len(dense) and away[j + 1]:
                j += 1
            # Back to where it left the main way
            a, b = i, j
            while a > 0 and near.far(dense[a]) > 8 and i - a < 60:
                a -= 1
            while b < len(dense) - 1 and near.far(dense[b]) > 8 and b - j < 60:
                b += 1
            if length(dense[i : j + 1]) >= shortest:
                out.append(dense[a : b + 1])
            i = b + 1
    return out


def encode(path):
    """Google's polyline format with five digits."""
    out, before = [], (0, 0)
    for p in path:
        now = (round(p[0] * 1e5), round(p[1] * 1e5))
        for value in (now[0] - before[0], now[1] - before[1]):
            value = ~(value << 1) if value < 0 else value << 1
            while value >= 0x20:
                out.append(chr((0x20 | (value & 0x1F)) + 63))
                value >>= 5
            out.append(chr(value + 63))
        before = now
    return "".join(out)


def mode_of(route):
    return route if route in ("bus", "tram", "ferry", "funicular") else "train"


def own_routes(config, nodes, ways):
    """The `routes` of the settings, as the map's own relations look."""
    out = {}
    for r in config.get("routes", []):
        missing = [x for x in r["stops"] if x not in nodes] + [
            x for x in r["ways"] if x not in ways
        ]
        if missing:
            sys.exit(f"{r['ref']}: not in the answers of the map server: {missing}")
        out[r["id"]] = {
            "id": r["id"],
            "tags": {"route": r["route"], "ref": r["ref"], "colour": r.get("colour", "")},
            "members": [
                {"type": "node", "ref": x, "role": "stop", **nodes[x]} for x in r["stops"]
            ]
            + [
                {"type": "way", "ref": x, "role": "", "geometry": ways[x]}
                for x in r["ways"]
            ],
        }
    return out


def ref_of(tags):
    """As `refOf` in src/maps/lines.ts."""
    return tags.get("ref", "").strip() or tags.get("name", "").split(":")[0].strip()


def draw(ways_of, calls, mode):
    """The main way first, then what the others add to it. Buses of different
    towns share a number: what never meets the first is a main way as well."""
    apart = APART[mode]
    main, side = [], []
    near = Near()
    for paths in ways_of:
        own = [p for x in paths for p in clip(x)]
        if all(near.far(p) > apart for x in own for p in x):
            more, into = own, main
        else:
            more, into = branches(own, near, apart), side
        for path in more:
            into.append(path)
            near.add(path)
    # Short ways to a stop which the main way passes at some distance
    for paths, stops in zip(ways_of, calls):
        missed = [p for p in stops if inside(p) and near.far(p) > 60]
        if not missed:
            continue
        for path in branches([p for x in paths for p in clip(x)], near, 25, 40):
            own = Near([path])
            if any(own.far(p) < near.far(p) - 10 for p in missed):
                side.append(path)
                near.add(path)
    return main + side, len(main)


def read_timetable(path):
    """Line id to the ways of its most usual trips, by the timetable."""
    if not path:
        return {}, {}
    file = zipfile.ZipFile(path)

    def rows(name):
        with io.TextIOWrapper(file.open(name), "utf-8-sig", newline="") as text:
            yield from csv.DictReader(text)

    modes = {"0": "tram", "2": "train"}
    line_of = {
        r["route_id"]: f"{modes.get(r['route_type'], 'bus')} {r['route_short_name'].strip()}"
        for r in rows("routes.txt")
    }
    count = collections.defaultdict(collections.Counter)
    trip_of = {}
    for r in rows("trips.txt"):
        line = line_of[r["route_id"]]
        if r["shape_id"]:
            count[line][r["shape_id"]] += 1
            trip_of.setdefault(r["shape_id"], r["trip_id"])
    shapes = collections.defaultdict(list)
    for r in rows("shapes.txt"):
        shapes[r["shape_id"]].append(
            (int(r["shape_pt_sequence"]), float(r["shape_pt_lat"]), float(r["shape_pt_lon"]))
        )
    shapes = {k: [(a, b) for _, a, b in sorted(v)] for k, v in shapes.items()}
    places = {
        r["stop_id"]: (float(r["stop_lat"]), float(r["stop_lon"]))
        for r in rows("stops.txt")
    }
    wanted = {t: s for s, t in trip_of.items()}
    calls = collections.defaultdict(list)
    for r in rows("stop_times.txt"):
        if r["trip_id"] in wanted:
            calls[wanted[r["trip_id"]]].append(
                (int(r["stop_sequence"]), places[r["stop_id"]])
            )
    ways = {
        line: [(shapes[s], [p for _, p in sorted(calls[s])]) for s, _ in own.most_common()]
        for line, own in count.items()
    }
    return ways, count


STATION_REACH = 400
"""Metres, as in src/maps/lines.ts: trains stop some way from their station."""


def at_stations(relations, stations):
    """Only the lines which stop at a station of the ready-made area."""
    near = collections.defaultdict(list)
    for s in stations:
        x, y = flat((s["lat"], s["lng"]))
        near[int(x // STATION_REACH), int(y // STATION_REACH)].append((s["lat"], s["lng"]))

    def stops_here(relation):
        for m in relation["members"]:
            if m["type"] != "node" or "lat" not in m:
                continue
            p = (m["lat"], m["lon"])
            x, y = (int(v // STATION_REACH) for v in flat(p))
            for i in (-1, 0, 1):
                for j in (-1, 0, 1):
                    if any(metres(p, q) <= STATION_REACH for q in near.get((x + i, y + j), ())):
                        return True
        return False

    return {k: r for k, r in relations.items() if stops_here(r)}


def tell_apart(relations, names):
    """One number may stand for a line of each association: "S1 (Ostwind)".
    `names` holds what to call an association; its keys are matched as they are
    in the map's `network`."""
    groups = collections.defaultdict(list)
    for id_ in sorted(relations):
        tags = relations[id_]["tags"]
        ref = ref_of(tags)
        if not ref:
            continue
        own = {x.strip() for x in tags.get("network", "").split(";") if x.strip()}
        same, others = [], []
        for group in groups[mode_of(tags["route"]), ref]:
            (same if not own or not group[0] or own & group[0] else others).append(group)
        joined = (own.union(*(g[0] for g in same)), sum((g[1] for g in same), []) + [id_])
        groups[mode_of(tags["route"]), ref] = others + [joined]
    for (_, ref), found in groups.items():
        if len(found) < 2:
            continue
        for networks, ids in found:
            known = [names[x] for x in names if x in networks]
            name = known[0] if known else sorted(networks)[0]
            print(f"{ref} ({name}): {len(ids)} directions")
            for id_ in ids:
                relations[id_]["tags"]["ref"] = f"{ref} ({name})"


def build(files, timetable, config=None, stations=()):
    config = config or {}
    relations, places, ways_by_id = {}, {}, {}
    for name in files:
        with open(name, encoding="utf-8") as file:
            for element in json.load(file)["elements"]:
                if element["type"] == "relation":
                    relations[element["id"]] = element
                elif element["type"] == "node":
                    places[element["id"]] = {"lat": element["lat"], "lon": element["lon"]}
                elif element["type"] == "way":
                    ways_by_id[element["id"]] = element["geometry"]
    if config.get("onlyAtStations"):
        relations = at_stations(relations, stations)
    if "networks" in config:
        tell_apart(relations, config["networks"])
    out = config.get("leaveOut", {})
    relations = {k: r for k, r in relations.items() if ref_of(r["tags"]) not in out}
    relations.update(own_routes(config, places, ways_by_id))
    colours = {x: c["colour"] for c in config.get("colours", []) for x in c["lines"]}
    nodes, node_at, kept = [], {}, []
    by_line = collections.defaultdict(list)
    for id_ in sorted(relations):
        tags, members = relations[id_]["tags"], relations[id_]["members"]
        ref = ref_of(tags)
        if not ref:
            continue
        mode = mode_of(tags["route"])
        stops = []
        for m in members:
            if m["type"] != "node" or "lat" not in m or not inside((m["lat"], m["lon"])):
                continue
            if m["ref"] not in node_at:
                node_at[m["ref"]] = len(nodes)
                nodes.append([m["ref"], round(m["lat"], 5), round(m["lon"], 5)])
            stops.append(node_at[m["ref"]])
        ways = [
            [(g["lat"], g["lon"]) for g in m["geometry"] if g]
            for m in members
            if m["type"] == "way" and "platform" not in m["role"] and m.get("geometry")
        ]
        paths = chain([w for w in ways if len(w) > 1])
        colour = colours.get(ref) or tags.get("colour", "")
        colour = colour if re.fullmatch(r"#[\da-fA-F]{6}", colour) else ""
        kept.append([id_, tags["route"], ref, colour, stops])
        by_line[f"{mode} {ref}"].append((len(stops), paths, stops))

    timed, _ = read_timetable(timetable)
    lines, checks = {}, []
    for line in sorted(set(by_line) | set(timed)):
        mode = line.split(" ")[0]
        own = sorted(by_line.get(line, ()), key=lambda x: -x[0])
        source = "map"
        if own:
            ways = [x[1] for x in own]
            calls = [[nodes[i][1:] for i in x[2]] for x in own]
        elif mode == "train":
            # "RB" and "RE" of the timetable are no lines but kinds of train
            continue
        else:
            source = "timetable"
            ways = [[shape] for shape, _ in timed[line]]
            calls = [x for _, x in timed[line]]
        drawn, main = draw(ways, calls, mode)
        if not drawn:
            continue
        lines[line] = [main, *(encode(simplify(p)) for p in drawn)]
        checks.append(check(line, source, drawn, main, ways, calls, timed.get(line)))
    data = {"nodes": nodes, "relations": kept, "shapes": lines}
    return data, checks


def check(line, source, drawn, main, ways, calls, timed):
    """What is wrong with the way of a line, measured on what is drawn."""
    simple = [simplify(p) for p in drawn]
    near = Near(simple)
    raw = Near(p for x in ways for p in x)
    # Farther off than half a kilometre would hide everything else
    far = sorted((near.far(p) for x in calls for p in x), reverse=True)
    # A piece without a bend is right when the street has none either
    jump = max(
        (
            metres(a, b)
            for path in simple
            for a, b in zip(path, path[1:])
            if any(
                raw.far((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) > 15
                for t in (0.25, 0.5, 0.75)
            )
        ),
        default=0,
    )
    first = [p for p in calls[0] if inside(p)]
    direct = length(first)
    now = [p for _, x in (timed or [])[:4] for p in x if inside(p)]
    return {
        "line": line,
        "from": source,
        "pieces": main,
        "branches": len(drawn) - main,
        "jump": round(jump),
        "stops": len(far),
        "far": sum(x > 60 for x in far),
        "farthest": None if not far else round(min(far[0], 9999)),
        "ratio": round(sum(length(p) for p in simple[:main]) / direct, 2) if direct else None,
        "timetable off": round(sum(near.far(p) > 80 for p in now) / len(now), 2) if now else None,
    }


def report(checks):
    for mode in APART:
        own = [c for c in checks if c["line"].startswith(mode + " ")]
        bad = [c for c in own if not good(c)]
        if not own and mode in ("ferry", "funicular"):
            continue
        print(f"{mode}: {len(own)} lines, {len(own) - len(bad)} ok")
        for c in bad:
            print("   ", {k: v for k, v in c.items() if v is not None})


def good(c):
    return (
        c["jump"] <= 60
        and c["far"] <= max(1, 0.1 * c["stops"])
        and (c["ratio"] is None or 0.85 <= c["ratio"] <= 2.2)
    )


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    args = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    args.add_argument("area", help="the folder in src/areas")
    args.add_argument("files", nargs="*", help="answers to the query")
    args.add_argument("--gtfs", help="the timetable, as a zip file")
    args.add_argument("--query", action="store_true", help="only print the query")
    args.add_argument("--out")
    args.add_argument("--checks", help="writes all measurements there")
    options = args.parse_args()
    config = config_of(options.area)
    if not {"iso", "relation", "bbox"} & set(config):
        sys.exit(f"src/areas/{options.area}/build.json needs `iso`, `relation` or `bbox`")
    if options.query:
        print(query_of(config))
        return
    if not options.files:
        sys.exit("No answers of the map server given")
    if "linesBbox" in config:
        set_bbox(*config["linesBbox"])
    options.out = options.out or out_of(options.area, "lines.json")
    with open(
        os.path.join(ROOT, "src", "areas", options.area, "area.json"), encoding="utf-8"
    ) as file:
        stations = json.load(file).get("ready", {}).get("stations", [])
    data, checks = build(options.files, options.gtfs, config, stations)
    with open(options.out, "w", encoding="utf-8", newline="\n") as file:
        json.dump(data, file, ensure_ascii=False, separators=(",", ":"))
    if options.checks:
        with open(options.checks, "w", encoding="utf-8") as file:
            json.dump(checks, file, ensure_ascii=False, indent=1)
    report(checks)
    print(f"Wrote {options.out}: {os.path.getsize(options.out) / 1000:.0f} kB")


if __name__ == "__main__":
    main()
