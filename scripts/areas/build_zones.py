#!/usr/bin/env python3
"""Builds src/areas/<area>/zones.json: the admin zones of an area, so that
questions about them need no map server.

    python -I scripts/areas/build_zones.py <area> --query
    python -I scripts/areas/build_zones.py <area> answer.json ... [--water lake.json]

`src/areas/<area>/build.json` gives `iso` (country code) or `relation`, and
`zoneLevels`, such as [2, 6, 8]. Zones share their border lines, simplified to
5 m, so neighbours never overlap or leave a gap. Source: OpenStreetMap
contributors, ODbL. Standard library only.

A pack with neither lies across borders. It gets every zone that reaches into
its outline, of the levels in area.json (or `zoneLevels`):

- Zones are kept whole, except where they leave a frame MARGIN km around the
  outline. The nearest border of a place is always one of its own zone, so
  neighbours beyond are not needed. The frame's edge is in `open`, as it is no
  border; the script stops unless every place in the outline is nearer to a
  real border than to the frame, as only then the cut can change no answer.
- Borders which the map calls disputed or technical are in `open` too: they
  tell zones apart but do not count as borders. `divisions` has the zones
  joined across them.
- A zone without zones of the next level stands in for them, so a country
  without states is a state of its own.
- Stations, ship stops and piers (`ready.stations` and `ships` of area.json, and
  every place of the sets `PIERS` in places.json) may stand in the water beside
  their town. The town's border then goes around them. Build again after adding
  some.
- With `--water` (an answer with that lake's relation), `land` has the
  countries without the water that nobody agreed on.
"""

import argparse
import datetime as dt
import json
import math
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SIMPLIFY = 5
WIDE_SIMPLIFY = 15
"""The same for a pack across borders, which has far more of them."""
MARGIN = 70
DISPUTED = re.compile("strittig|umstritten|disputed", re.IGNORECASE)
PIERS = ("pier",)
PIER_REACH, PIER_SIDES = 0.8, (0.06, 0.04, 0.025, 0.015, 0.008)
"""In km: how far off the shore a pier may be, and the room left around it, the
first with which the line crosses no other."""
KM = 111.195


def query_of(config):
    levels = "|".join(str(x) for x in config["zoneLevels"])
    if "iso" in config:
        area = f'area["ISO3166-1"="{config["iso"]}"][admin_level=2]->.a;'
    else:
        area = f"area({3600000000 + config['relation']})->.a;"
    return f"""[out:json][timeout:180];
{area}
rel(area.a)[boundary=administrative][admin_level~"^({levels})$"];
out geom;"""


def simplify(path, tolerance=SIMPLIFY):
    """Douglas-Peucker on [lat, lon] pairs; both ends stay."""
    if len(path) < 3:
        return path
    east = 111195 * math.cos(math.radians(path[0][0]))
    flat = [(lon * east, lat * 111195) for lat, lon in path]
    keep = {0, len(path) - 1}
    todo = [(0, len(path) - 1)]
    while todo:
        first, last = todo.pop()
        (ax, ay), (bx, by) = flat[first], flat[last]
        dx, dy = bx - ax, by - ay
        size = dx * dx + dy * dy
        worst, at = tolerance, None
        for i in range(first + 1, last):
            x, y = flat[i]
            t = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / size)) if size else 0
            off = math.hypot(x - ax - t * dx, y - ay - t * dy)
            if off > worst:
                worst, at = off, i
        if at is not None:
            keep.add(at)
            todo += [(first, at), (at, last)]
    return [path[i] for i in sorted(keep)]


def build(answers, levels):
    zones, ways = {}, {}
    for name in answers:
        with open(name, encoding="utf-8") as file:
            for element in json.load(file)["elements"]:
                if element["type"] != "relation":
                    continue
                tags = element.get("tags", {})
                level = int(tags.get("admin_level", 0))
                if level not in levels or not tags.get("name"):
                    continue
                outer, inner = [], []
                for member in element["members"]:
                    if member["type"] != "way" or not member.get("geometry"):
                        continue
                    ref = str(member["ref"])
                    if ref not in ways:
                        path = simplify(
                            [(g["lat"], g["lon"]) for g in member["geometry"]]
                        )
                        ways[ref] = [
                            round(x, 5) for lat, lon in path for x in (lon, lat)
                        ]
                    (inner if member["role"] == "inner" else outer).append(member["ref"])
                if not outer:
                    continue
                zone = {
                    "id": element["id"],
                    "level": level,
                    "name": tags["name"],
                    "outer": outer,
                }
                if inner:
                    zone["inner"] = inner
                zones[element["id"]] = zone
    return {
        "credit": f"© OpenStreetMap contributors, ODbL, {dt.date.today()}",
        "zones": list(zones.values()),
        "ways": ways,
    }


# Packs across borders. Points are (lng, lat) from here on, and a ring is a list
# of way ids, negative where the way runs backwards. Zones lie to its left.


def wide_query(outline, levels):
    poly = " ".join(f"{lat} {lng}" for lng, lat in outline[:-1])
    return f"""[out:json][timeout:300][maxsize:900000000];
rel(poly:"{poly}")[boundary=administrative][admin_level~"^({"|".join(map(str, levels))})$"];
out geom;
way(r)[note];
out tags;"""


def area_of(path):
    x0, y0 = path[0]
    return sum(
        (ax - x0) * (by - y0) - (bx - x0) * (ay - y0)
        for (ax, ay), (bx, by) in zip(path, path[1:])
    )


def holds(rings, point):
    x, y = point
    found = False
    for ring in rings:
        for (ax, ay), (bx, by) in zip(ring, ring[1:]):
            if (ay > y) != (by > y) and x < ax + (y - ay) / (by - ay) * (bx - ax):
                found = not found
    return found


def km_to_line(point, a, b):
    scale = math.cos(math.radians(point[1])) * KM
    ax, ay = (a[0] - point[0]) * scale, (a[1] - point[1]) * KM
    dx, dy = (b[0] - a[0]) * scale, (b[1] - a[1]) * KM
    size = dx * dx + dy * dy
    t = max(0, min(1, -(ax * dx + ay * dy) / size)) if size else 0
    return math.hypot(ax + t * dx, ay + t * dy)


class Ways:
    """Lines by id. New ones, such as parts of a cut way, count from 1."""

    def __init__(self):
        self.at = {}
        self.new = 0

    def add(self, path):
        self.new += 1
        self.at[self.new] = path
        return self.new

    def path(self, ref):
        return self.at[ref] if ref > 0 else self.at[-ref][::-1]

    def ring(self, refs):
        path = self.path(refs[0])[:1]
        for ref in refs:
            path = path + self.path(ref)[1:]
        return path


def chained(refs, ways):
    """Ways joined to rings; None if one stays open."""
    ends = {}
    for ref in refs:
        for end in (ways.at[ref][0], ways.at[ref][-1]):
            ends.setdefault(end, []).append(ref)
    left, rings = set(refs), []
    while left:
        first = min(left)
        left.remove(first)
        ring = [first]
        while ways.path(ring[-1])[-1] != ways.path(first)[0]:
            at = ways.path(ring[-1])[-1]
            following = next((x for x in ends[at] if x in left), None)
            if following is None:
                return None
            left.remove(following)
            ring.append(following if ways.at[following][0] == at else -following)
        # Two parts which touch at a point, such as Jungholz, are two rings
        open_part = []
        for ref in ring:
            open_part.append(ref)
            at = ways.path(ref)[-1]
            for i, x in enumerate(open_part):
                if ways.path(x)[0] == at:
                    rings.append(open_part[i:])
                    del open_part[i:]
                    break
    return rings


def turned(ring, left, ways):
    """With its inside on the left, or on the right."""
    if (area_of(ways.ring(ring)) > 0) == left:
        return ring
    return [-ref for ref in reversed(ring)]


def short_name(tags):
    """`Schweiz` for `Schweiz / Suisse / Svizzera / Svizra`; a name in only one
    language, such as `Prättigau/Davos`, stays."""
    name = tags["name"]
    forms = {value for key, value in tags.items() if key.startswith("name:")}
    for part in re.split(r"\s*/\s*", name) if "/" in name else []:
        if part in forms:
            return part
    return name


def read_wide(answers, levels, ways):
    zones, disputed = [], set()
    for name in answers:
        with open(name, encoding="utf-8") as file:
            elements = json.load(file)["elements"]
        for element in elements:
            tags = element.get("tags", {})
            if element["type"] == "way" and DISPUTED.search(tags.get("note", "")):
                disputed.add(element["id"])
            if element["type"] != "relation" or not tags.get("name"):
                continue
            if not tags.get("admin_level", "").isdigit():
                continue
            level = int(tags["admin_level"])
            if level not in levels:
                continue
            parts = {"outer": [], "inner": []}
            for member in element["members"]:
                if member["type"] != "way" or not member.get("geometry"):
                    continue
                ways.at[member["ref"]] = [
                    (g["lon"], g["lat"]) for g in member["geometry"]
                ]
                parts["inner" if member["role"] == "inner" else "outer"].append(
                    member["ref"]
                )
            outer = chained(parts["outer"], ways)
            inner = chained(parts["inner"], ways)
            # The border between two countries is a relation as well
            if not outer or inner is None:
                print(f"Left out, not closed: {element['id']} {tags['name']}")
                continue
            zones.append(
                {
                    "id": element["id"],
                    "level": level,
                    "name": short_name(tags),
                    "en": tags.get("name:en", tags["name"]),
                    "rings": [turned(x, True, ways) for x in outer]
                    + [turned(x, False, ways) for x in inner],
                }
            )
    return zones, disputed


def middle_of(zone, ways):
    """A point inside, halfway along a line through the zone."""
    rings = [ways.ring(x) for x in zone["rings"]]
    lats = [y for _, y in max(rings, key=lambda x: abs(area_of(x)))]
    lat = (min(lats) + max(lats)) / 2 + 1e-7
    cuts = sorted(
        ax + (lat - ay) / (by - ay) * (bx - ax)
        for ring in rings
        for (ax, ay), (bx, by) in zip(ring, ring[1:])
        if (ay > lat) != (by > lat)
    )
    west, east = max(zip(cuts[::2], cuts[1::2]), key=lambda x: x[1] - x[0])
    return ((west + east) / 2, lat)


def stand_in(zones, levels, ways):
    """Adds each zone without a finer one inside to the next level as well."""
    for before, level in zip(levels, levels[1:]):
        middles = [middle_of(z, ways) for z in zones if z["level"] == level]
        for zone in [z for z in zones if z["level"] == before]:
            rings = [ways.ring(x) for x in zone["rings"]]
            if not any(holds(rings, middle) for middle in middles):
                print(f"Stands in at level {level}: {zone['name']}")
                zones.append({**zone, "level": level})


def drop_specks(zones, ways):
    """Leaves out rings below a hectare or so which no other zone shares, such
    as jetties and harbour basins."""
    for zone in zones:
        others = {
            abs(ref)
            for z in zones
            if z is not zone and z["level"] == zone["level"]
            for ring in z["rings"]
            for ref in ring
        }
        zone["rings"] = [
            ring
            for ring in zone["rings"]
            if abs(area_of(ways.ring(ring))) / 2 * KM * KM * 0.68 > 0.01
            or any(abs(ref) in others for ref in ring)
        ]


def places_of(area, pack):
    """(name, (lng, lat)) of all which must lie in a zone."""
    found = [(x["name"], x) for x in pack.get("ready", {}).get("stations", [])]
    found += [(y["name"], y) for x in pack.get("ships", []) for y in x["stops"]]
    found = [(name, (x["lng"], x["lat"])) for name, x in found]
    file = os.path.join(ROOT, "public", "areas", area, "places.json")
    if os.path.exists(file):
        with open(file, encoding="utf-8") as places:
            points = json.load(places).get("points", {})
        found += [(x[1], (x[3], x[2])) for key in PIERS for x in points.get(key, [])]
    return found


def around_piers(zones, levels, places, ways):
    """Takes the border around places in the water, the finest level first, as
    the coarser ones mostly share that line."""
    for level in reversed(levels):
        own = [z for z in zones if z["level"] == level]
        used = {ref for z in own for ring in z["rings"] for ref in ring}
        single = {abs(x) for x in used if -x not in used}

        def drawn():
            rings = [[ways.ring(x) for x in z["rings"]] for z in own]
            return [
                (min(y for x in r for _, y in x), max(y for x in r for _, y in x), r)
                for r in rings
            ]

        flat = drawn()
        for name, place in places:
            east = KM * math.cos(math.radians(place[1]))
            dry = any(a < place[1] < b and holds(r, place) for a, b, r in flat)
            best = min(
                (km_to_line(place, a, b), ref, i)
                for ref in single
                for i, (a, b) in enumerate(zip(ways.at[ref], ways.at[ref][1:]))
            )
            # Right at the edge it could end up outside once lines are simpler
            if dry and best[0] > PIER_SIDES[-1] / 2:
                continue
            if best[0] > PIER_REACH:
                print(f"In no zone of level {level}: {name}, {best[0]:.2f} km off")
                continue
            _, ref, at = best
            path = [
                ((x - place[0]) * east, (y - place[1]) * KM) for x, y in ways.at[ref]
            ]
            (ax, ay), (bx, by) = path[at], path[at + 1]
            size = (bx - ax) ** 2 + (by - ay) ** 2
            t = max(0, min(1, -(ax * (bx - ax) + ay * (by - ay)) / size)) if size else 0
            foot = (ax + t * (bx - ax), ay + t * (by - ay))

            def walk(points, far):
                """The place on the shore that far on, and what follows it."""
                now, left = foot, far
                for i, p in enumerate(points):
                    step = math.dist(now, p)
                    if step > left:
                        f = left / step
                        on = (now[0] + f * (p[0] - now[0]), now[1] + f * (p[1] - now[1]))
                        return on, points[i:]
                    now, left = p, left - step
                return points[-1], []

            near = [
                (a, b)
                for other in {abs(x) for x in used} - {ref}
                for line in [ways.at[other]]
                if math.dist(line[0], place) < 1 or math.dist(line[-1], place) < 1
                for a, b in zip(line, line[1:])
                if math.dist(a, place) < 0.02 or math.dist(b, place) < 0.02
            ]
            near = [
                tuple(((x - place[0]) * east, (y - place[1]) * KM) for x, y in line)
                for line in near
            ]
            far = math.dist((0, 0), foot) or 1e-9
            out = far if dry else -far
            ux, uy = foot[0] / out, foot[1] / out
            for room, wide in [(x, y) for y in (1, 2, 4) for x in PIER_SIDES]:
                start, before = walk(path[at::-1], room * wide)
                end, after = walk(path[at + 1 :], room * wide)
                corners = [
                    (room * (ux * f - uy * g), room * (uy * f + ux * g))
                    for f, g in ((0, 1), (1, 1), (1, -1), (0, -1))
                ]
                if math.dist(corners[0], start) > math.dist(corners[-1], start):
                    corners.reverse()
                new = [*before[::-1], start, *corners, end, *after]
                lines = list(zip(new, new[1:]))
                first = len(before)
                if not any(
                    crossing(*lines[i], *line)
                    for i in range(first, min(first + 5, len(lines)))
                    for line in [*lines, *near]
                ):
                    break
            else:
                print(f"Look at {name}: its line crosses another")
            ways.at[ref] = [(x / east + place[0], y / KM + place[1]) for x, y in new]
            flat = drawn()
            print(
                f"Border of level {level} led around {name}, "
                f"{best[0]:.2f} km off, {room * 1000:.0f} m of room"
            )


def crossing(a, b, c, d):
    """Whether two lines cross; to touch does not count."""

    def side(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

    return (
        side(a, b, c) * side(a, b, d) < 0 and side(c, d, a) * side(c, d, b) < 0
    )


def cut_ways(ways, box, used):
    """Cuts ways at the frame: for each cut one the parts inside, in order."""
    west, south, east, north = box

    def inside(p):
        return west < p[0] < east and south < p[1] < north

    def crossings(a, b):
        found = []
        for axis, limit in ((0, west), (0, east), (1, south), (1, north)):
            if (a[axis] - limit) * (b[axis] - limit) < 0:
                t = (limit - a[axis]) / (b[axis] - a[axis])
                other = a[1 - axis] + t * (b[1 - axis] - a[1 - axis])
                low, high = (south, north) if axis == 0 else (west, east)
                if low < other < high:
                    found.append((t, (limit, other) if axis == 0 else (other, limit)))
        return [point for _, point in sorted(found)]

    parts = {}
    for ref in used:
        path = ways.at[ref]
        if all(map(inside, path)):
            continue
        pieces, now = [], [path[0]] if inside(path[0]) else None
        for a, b in zip(path, path[1:]):
            for point in crossings(a, b):
                if now is None:
                    now = [point]
                else:
                    pieces.append(now + [point])
                    now = None
            if now is not None:
                now.append(b)
        if now:
            pieces.append(now)
        parts[ref] = [ways.add(piece) for piece in pieces]
    return parts


def frame(zones, ways, box):
    """Cuts all zones at the frame and closes them along it. Gives the ids of
    the frame's own lines."""
    west, south, east, north = box
    wide, high = east - west, north - south
    corners = [
        (0, (west, south)),
        (wide, (east, south)),
        (wide + high, (east, north)),
        (2 * wide + high, (west, north)),
    ]

    def along(p):
        """How far around the frame, counterclockwise; None if not on it."""
        if p[1] == south:
            return p[0] - west
        if p[0] == east:
            return wide + p[1] - south
        if p[1] == north:
            return wide + high + east - p[0]
        if p[0] == west:
            return 2 * wide + high + north - p[1]
        return None

    parts = cut_ways(ways, box, {abs(r) for z in zones for x in z["rings"] for r in x})
    stops = sorted(
        (along(p), p)
        for refs in parts.values()
        for ref in refs
        for p in (ways.at[ref][0], ways.at[ref][-1])
        if along(p) is not None
    )
    stops = [x for i, x in enumerate(stops) if not i or x[0] != stops[i - 1][0]]
    edges = {}
    around = 2 * (wide + high)
    for i, (start, a) in enumerate(stops):
        end, b = stops[(i + 1) % len(stops)]
        end += around if end <= start else 0
        between = [
            p
            for turn in (0, around)
            for at, p in corners
            if start < at + turn < end
        ]
        edges[a] = (ways.add([a, *between, b]), b)

    for zone in zones:
        whole, open_parts = [], []
        for ring in zone["rings"]:
            pieces = []
            for ref in ring:
                if abs(ref) not in parts:
                    pieces.append(ref)
                elif ref > 0:
                    pieces += parts[ref]
                else:
                    pieces += [-x for x in reversed(parts[-ref])]
            chains = []
            for ref in pieces:
                if chains and ways.path(chains[-1][-1])[-1] == ways.path(ref)[0]:
                    chains[-1].append(ref)
                else:
                    chains.append([ref])
            if not chains:
                continue
            first, last = ways.path(chains[0][0])[0], ways.path(chains[-1][-1])[-1]
            if first == last and along(first) is None:
                if len(chains) == 1:
                    whole.append(chains[0])
                    continue
                chains[0] = chains.pop() + chains[0]
            open_parts += chains
        starts = {ways.path(chain[0])[0]: chain for chain in open_parts}
        while starts:
            begin = next(iter(starts))
            ring, at = [], begin
            while at != begin or not ring:
                chain = starts.pop(at)
                ring += chain
                at = ways.path(chain[-1])[-1]
                while at not in starts and at != begin:
                    ref, at = edges[at]
                    ring.append(ref)
            whole.append(ring)
        zone["rings"] = whole
    return {ref for ref, _ in edges.values()}


def thinned(ways, used, tolerance, places):
    """Simplified and rounded, without lines that cross afterwards. Less so
    beside a place, which would else end up in another zone."""
    fine = {
        ref: SIMPLIFY / 2
        if any(
            km_to_line(p, a, b) < 2 * tolerance / 1000
            for _, p in places
            if math.dist(p, ways.at[ref][0]) < 0.2
            for a, b in zip(ways.at[ref], ways.at[ref][1:])
            if math.dist(p, a) < 0.05
        )
        else tolerance
        for ref in used
    }
    done = {}

    def thin(ref):
        path = [(lat, lng) for lng, lat in ways.at[ref]]
        path = simplify(path, fine[ref]) if fine[ref] >= 1 else path
        points = [(round(lng, 5), round(lat, 5)) for lat, lng in path]
        kept = [p for i, p in enumerate(points) if not i or p != points[i - 1]]
        done[ref] = kept if len(kept) > 1 else [points[0], points[-1]]

    def crossed():
        cells, found, size = {}, set(), 0.005
        for ref in used:
            path = done[ref]
            for i, (a, b) in enumerate(zip(path, path[1:])):
                x1, x2 = sorted((int(a[0] / size), int(b[0] / size)))
                y1, y2 = sorted((int(a[1] / size), int(b[1] / size)))
                if x2 - x1 > 20 or y2 - y1 > 20:
                    continue
                for x in range(x1, x2 + 1):
                    for y in range(y1, y2 + 1):
                        cells.setdefault((x, y), []).append((ref, i, a, b))
        for lines in cells.values():
            for k, (ref, i, a, b) in enumerate(lines):
                for other, j, c, d in lines[:k]:
                    if crossing(a, b, c, d):
                        found |= {ref, other}
        return found

    for ref in used:
        thin(ref)
    for _ in range(6):
        again = {ref for ref in crossed() if fine[ref] >= 1}
        for ref in again:
            fine[ref] /= 2
            thin(ref)
        if not again:
            break
    print(f"Lines which still cross: {sorted(crossed())}")
    ways.at.update(done)


def traced(edges, ways):
    """The rings to the left of directed ways, tightest turn first."""
    starts = {}

    def heading(ref):
        (ax, ay), (bx, by) = ways.path(ref)[:2]
        return math.atan2(by - ay, (bx - ax) * math.cos(math.radians(ay)))

    for ref in edges:
        starts.setdefault(ways.path(ref)[0], []).append((heading(ref), ref))
    left, rings = set(edges), []
    for first in sorted(edges):
        if first not in left:
            continue
        ring, ref = [], first
        while ref in left:
            left.remove(ref)
            ring.append(ref)
            back = heading(-ref)
            # Clockwise from the way back, which itself comes last
            ref = min(
                starts[ways.path(ref)[-1]],
                key=lambda x: (back - x[0]) % (2 * math.pi) or 7,
            )[1]
        if ref != ring[0]:
            sys.exit(f"Borders do not close at {ways.path(ref)[0]}")
        rings.append(ring)
    return rings


def nested(rings, ways):
    """Rings as polygons: each outer one with its holes."""
    flat = [(ring, ways.ring(ring)) for ring in rings]
    outer = [(x, path) for x, path in flat if area_of(path) > 0]
    found = [[x] for x, _ in outer]
    for ring, path in flat:
        if area_of(path) > 0:
            continue
        (ax, ay), (bx, by) = path[:2]
        middle = ((ax + bx) / 2, (ay + by) / 2)
        around = [i for i, (_, x) in enumerate(outer) if holds([x], middle)]
        if around:
            found[min(around, key=lambda i: area_of(outer[i][1]))].append(ring)
    return found


def division(zones, unborder, ways):
    """For distances to borders: the zones joined where no border counts, the
    gaps between zones, and the outline around all of them."""
    owner = {ref: z["id"] for z in zones for ring in z["rings"] for ref in ring}
    outside = traced([-ref for ref in owner if -ref not in owner], ways)
    outline = []
    for i, ring in enumerate(outside):
        if area_of(ways.ring(ring)) > 0:
            owner.update({ref: f"gap {i}" for ref in ring})
        else:
            outline.append([-ref for ref in reversed(ring)])
    joined = {x: x for x in owner.values()}

    def group(x):
        while joined[x] != x:
            x = joined[x]
        return x

    for ref in owner:
        if abs(ref) in unborder and -ref in owner:
            joined[group(owner[ref])] = group(owner[-ref])
    groups = {}
    for x in joined:
        groups.setdefault(group(x), []).append(x)
    result = {"without": [], "zones": [], "outline": nested(outline, ways)}
    for members in groups.values():
        if len(members) == 1 and isinstance(members[0], int):
            continue
        result["without"] += [x for x in members if isinstance(x, int)]
        own = [
            ref
            for ref, x in owner.items()
            if x in members and not (abs(ref) in unborder and -ref in owner)
        ]
        result["zones"].append(nested(traced(own, ways), ways))
    return result


def land_of(zones, disputed, lake, ways):
    """Countries whose disputed borders are replaced by their own shore."""
    members = [m for m in lake["members"] if m.get("geometry")]
    for member in members:
        ways.at[member["ref"]] = [(g["lon"], g["lat"]) for g in member["geometry"]]

    def rings(role):
        refs = [m["ref"] for m in members if m["role"] == role]
        return [ways.ring(x) for x in chained(refs, ways)]

    shore = max(rings("outer"), key=lambda x: abs(area_of(x)))[:-1]
    islands = [x for x in rings("inner") if abs(area_of(x)) * KM * KM / 2 > 0.005]
    land = []

    def close(a, b):
        return km_to_line(a, b, b)

    for zone in zones:
        paths = [ways.ring(x) for x in zone["rings"]]
        result, dry = [], []
        for ring in zone["rings"]:
            marks = [abs(ref) in disputed for ref in ring]
            if not any(marks):
                result.append(ring)
                dry.append(ways.ring(ring))
                continue
            # From the end of the disputed run on
            at = next(i for i, x in enumerate(marks) if x and not marks[i - 1])
            ring = ring[at:] + ring[:at]
            run = [ref for ref in ring if abs(ref) in disputed]
            if [abs(x) in disputed for x in ring] != [True] * len(run) + [False] * (
                len(ring) - len(run)
            ):
                sys.exit(f"{zone['name']}: disputed borders in several places")
            start, end = ways.path(run[0])[0], ways.path(run[-1])[-1]
            near = {
                x: min(
                    (i for i, p in enumerate(shore) if close(p, x) < 5 and holds(paths, p)),
                    key=lambda i: close(shore[i], x),
                )
                for x in (start, end)
            }
            a, b = near[start], near[end]
            forward = shore[a:] + shore[: b + 1] if a > b else shore[a : b + 1]
            back = (shore[b:] + shore[: a + 1] if b > a else shore[b : a + 1])[::-1]
            own = max(
                (forward, back),
                key=lambda x: sum(holds(paths, p) for p in x[::20]) / len(x[::20]),
            )
            path = [start, *own, end]
            thin = simplify([(y, x) for x, y in path], WIDE_SIMPLIFY)
            ref = ways.add([(round(x, 5), round(y, 5)) for y, x in thin])
            result.append([ref, *ring[len(run) :]])
            dry.append(ways.ring(result[-1]))
        for island in islands:
            if holds(paths, island[0]) and not holds(dry, island[0]):
                thin = simplify([(y, x) for x, y in island], WIDE_SIMPLIFY)
                ref = ways.add([(round(x, 5), round(y, 5)) for y, x in thin])
                result.append(turned([ref], True, ways))
        land.append({"name": zone["en"], "polygons": nested(result, ways)})
    return land


def check_frame(zones, unborder, outline, box, ways):
    """Stops unless places in the outline are nearer to a border than to the
    frame. Looks along the outline and in a grid of 3 km within it."""
    west, south, east, north = box
    xs, ys = [p[0] for p in outline], [p[1] for p in outline]
    step = 3 / KM
    spots = list(outline)
    for i in range(int((max(xs) - min(xs)) / step / 1.5) + 1):
        for j in range(int((max(ys) - min(ys)) / step) + 1):
            spot = (min(xs) + i * step * 1.5, min(ys) + j * step)
            if holds([outline], spot):
                spots.append(spot)
    edge = min(
        min(
            (p[1] - south) * KM,
            (north - p[1]) * KM,
            (p[0] - west) * KM * math.cos(math.radians(north)),
            (east - p[0]) * KM * math.cos(math.radians(north)),
        )
        for p in outline
    )
    for level in sorted({z["level"] for z in zones}):
        refs = {
            abs(ref)
            for z in zones
            if z["level"] == level
            for ring in z["rings"]
            for ref in ring
        } - unborder
        lines = [x for r in refs for x in zip(ways.at[r], ways.at[r][1:])]
        # Every few lines first, for a limit
        farthest = max(
            min(km_to_line(p, a, b) for a, b in lines[:: 1 + len(lines) // 3000])
            for p in spots
        )
        print(
            f"Level {level}: a border within {farthest:.1f} km everywhere, "
            f"the frame at {edge:.1f} km or more"
        )
        if farthest >= edge:
            sys.exit("Raise MARGIN: the frame could be nearer than a border")


def build_wide(answers, levels, outline, places, water):
    ways = Ways()
    zones, disputed = read_wide(answers, levels, ways)
    stand_in(zones, levels, ways)
    drop_specks(zones, ways)
    around_piers(zones, levels, places, ways)
    xs, ys = [p[0] for p in outline], [p[1] for p in outline]
    up = MARGIN / KM
    along = up / math.cos(math.radians(max(ys) + up))
    box = [
        round(x, 2)
        for x in (min(xs) - along, min(ys) - up, max(xs) + along, max(ys) + up)
    ]
    unborder = disputed | frame(zones, ways, box)
    used = {abs(r) for z in zones for ring in z["rings"] for r in ring}
    thinned(ways, used, WIDE_SIMPLIFY, places)
    unborder &= used
    check_frame(zones, unborder, outline, box, ways)
    result = {
        "credit": f"© OpenStreetMap contributors, ODbL, {dt.date.today()}",
        "zones": [],
        "open": sorted(unborder),
        "divisions": {
            level: division(
                [z for z in zones if z["level"] == level], unborder, ways
            )
            for level in levels
        },
    }
    if water:
        with open(water, encoding="utf-8") as file:
            lake = next(
                x for x in json.load(file)["elements"] if x["type"] == "relation"
            )
        countries = [z for z in zones if z["level"] == levels[0]]
        result["land"] = land_of(countries, disputed, lake, ways)
        used |= {
            abs(ref)
            for x in result["land"]
            for polygon in x["polygons"]
            for ring in polygon
            for ref in ring
        }
    for zone in zones:
        sides = {True: [], False: []}
        for ring in zone["rings"]:
            sides[area_of(ways.ring(ring)) > 0] += [abs(ref) for ref in ring]
        entry = {
            "id": zone["id"],
            "level": zone["level"],
            "name": zone["name"],
            "outer": sides[True],
        }
        if sides[False]:
            entry["inner"] = sides[False]
        result["zones"].append(entry)
    result["ways"] = {
        ref: [x for point in ways.at[ref] for x in point] for ref in sorted(used)
    }
    return result


def main():
    args = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    args.add_argument("area", help="the folder in src/areas")
    args.add_argument("answers", nargs="*")
    args.add_argument("--query", action="store_true", help="only print the query")
    args.add_argument("--out")
    args.add_argument("--water", help="answer with a lake whose borders are disputed")
    options = args.parse_args()
    folder = os.path.join(ROOT, "src", "areas", options.area)
    with open(os.path.join(folder, "build.json"), encoding="utf-8") as file:
        config = json.load(file)
    wide = "iso" not in config and "relation" not in config
    if wide:
        with open(os.path.join(folder, "area.json"), encoding="utf-8") as file:
            pack = json.load(file)
        outline = [tuple(x) for x in pack.get("border") or pack["ready"]["outline"]]
        levels = sorted(
            config.get("zoneLevels") or [x["level"] for x in pack["levels"]]
        )
    if options.query:
        print(wide_query(outline, levels) if wide else query_of(config))
        return
    if not options.answers:
        sys.exit("No answers of the map server given")
    if wide:
        data = build_wide(
            options.answers,
            levels,
            outline,
            places_of(options.area, pack),
            options.water,
        )
    else:
        data = build(options.answers, set(config["zoneLevels"]))
    out = options.out or os.path.join(folder, "zones.json")
    with open(out, "w", encoding="utf-8", newline="\n") as file:
        json.dump(data, file, ensure_ascii=False, separators=(",", ":"))
    print(f"Wrote {out}: {len(data['zones'])} zones")


if __name__ == "__main__":
    main()
