#!/usr/bin/env python3
"""Says which regional questions are too strong or useless in an area, measured
from every station which is in play all year.

    python -I scripts/areas/check_questions.py <area> [--reach 2 25] [--ships]
    python -I scripts/areas/check_questions.py <area> --query
    python -I scripts/areas/check_questions.py <area> answer.json ...

The places come from public/areas/<area>/places.json. Answers to the query
which `--query` prints add the sets of `compare` in places-build.json, the
tentacles the app has anyway, with their named places.

A tentacle's "left" is the sum of the squared shares of its answers: the part of
the circle which remains after a hit, for the middle one of the stations with a
place in reach. Too strong: under 10 % left at 25 km. Useless: fewer than 20 % of the stations have two or more
places in reach. Standard library only.
"""

import argparse
import collections
import math
import os
import random
import statistics
import sys

from_here = os.path.dirname(os.path.abspath(__file__))
# -I keeps the script's folder off the path
sys.path.insert(0, from_here)
sys.dont_write_bytecode = True
import build_places as places_of  # noqa: E402

STRONG = 0.10
USELESS = 0.20
POINTS = 600
SEED = 1


def flat(points, middle):
    """(lat, lng) as kilometres east and north."""
    east = 111.195 * math.cos(math.radians(middle))
    return [(lng * east, lat * 111.195) for lat, lng in points]


def nearest(point, places):
    x, y = point
    best, at = math.inf, None
    for i, (px, py) in enumerate(places):
        d = (px - x) * (px - x) + (py - y) * (py - y)
        if d < best:
            best, at = d, i
    return at


def left_of(hiders, places):
    """Sum of the squared shares of the answers."""
    if len(places) < 2 or not hiders:
        return 1.0
    count = collections.Counter(nearest(p, places) for p in hiders)
    return sum((n / len(hiders)) ** 2 for n in count.values())


def circle(reach):
    """Random points of a circle around nothing, the same every run."""
    dice = random.Random(SEED)
    out = []
    for _ in range(POINTS):
        r, angle = reach * math.sqrt(dice.random()), dice.random() * math.tau
        out.append((r * math.cos(angle), r * math.sin(angle)))
    return out


def tentacle(stations, places, reach):
    counts, lefts = [], []
    scattered = circle(reach) if reach < 10 else None
    for sx, sy in stations:
        own = [p for p in places if math.hypot(p[0] - sx, p[1] - sy) <= reach]
        counts.append(len(own))
        # A hit needs a place in reach
        if len(own) < 2:
            lefts += [1.0] * len(own)
            continue
        hiders = (
            [(sx + x, sy + y) for x, y in scattered]
            if scattered
            else [p for p in stations if math.hypot(p[0] - sx, p[1] - sy) <= reach]
        )
        lefts.append(left_of(hiders, own))
    share = lambda test: sum(map(test, counts)) / len(counts)
    return {
        "median": statistics.median(counts),
        "max": max(counts),
        "none": share(lambda n: n == 0),
        "one": share(lambda n: n == 1),
        "more": share(lambda n: n >= 2),
        "left": statistics.median(lefts or [1.0]),
    }


def verdict(found, reach):
    if found["more"] < USELESS:
        return "useless"
    if reach >= 25 and found["left"] < STRONG:
        return "too strong"
    return "keep"


def matching(stations, places):
    count = collections.Counter(nearest(s, places) for s in stations)
    return len(count), max(count.values())


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    args = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    args.add_argument("area", help="the folder in src/areas")
    args.add_argument("answers", nargs="*", help="answers for the compared sets")
    args.add_argument("--reach", type=float, nargs="+", default=[2, 25])
    args.add_argument("--ships", action="store_true", help="their piers count too")
    args.add_argument("--places", help="another places.json")
    args.add_argument("--query", action="store_true", help="only print the query")
    options = args.parse_args()
    config = places_of.read("src", "areas", options.area, "places-build.json")
    compare = {k: {"filters": [c]} for k, c in config.get("compare", {}).items()}
    if options.query:
        print(places_of.query_of(compare, places_of.box_of(options.area)))
        return

    pack = places_of.read("src", "areas", options.area, "area.json")
    stations = [
        (s["lat"], s["lng"])
        for s in pack["ready"]["stations"]
        if not s.get("seasonal")
    ]
    if options.ships:
        piers = {
            s["id"]: (s["lat"], s["lng"])
            for ship in pack.get("ships", [])
            for s in ship["stops"]
            if not s.get("at") and not s.get("off")
        }
        stations += piers.values()
    path = options.places or os.path.join(
        places_of.ROOT, "public", "areas", options.area, "places.json"
    )
    data = places_of.read(path)["points"]
    sets = {k: [(r[2], r[3]) for r in rows] for k, rows in data.items()}
    if options.answers:
        elements, _ = places_of.load(options.answers)
        outline = places_of.outline_of(options.area)
        for key, own in compare.items():
            found = places_of.candidates(
                elements, own, config.get("leaveOut", []), outline, []
            )
            found = places_of.single([p for p in found if p["name"]], None)
            sets[key] = [p["point"] for p in found]

    middle = statistics.median(s[0] for s in stations)
    stations = flat(stations, middle)
    sets = {k: flat(v, middle) for k, v in sets.items() if v}
    print(f"{len(stations)} stations")
    for reach in options.reach:
        print(f"\nTentacles, {reach:g} km")
        print(
            f"{'set':15}{'places':>7}{'median':>7}{'max':>5}{'none':>6}{'one':>5}"
            f"{'2+':>5}{'left':>6}  verdict"
        )
        for key, places in sets.items():
            f = tentacle(stations, places, reach)
            print(
                f"{key:15}{len(places):7}{f['median']:7g}{f['max']:5}"
                f"{f['none']:6.0%}{f['one']:5.0%}{f['more']:5.0%}{f['left']:6.0%}"
                f"  {verdict(f, reach)}"
            )
    print("\nMatching (and the nearest one for measuring)")
    print(f"{'set':15}{'answers':>8}{'largest':>8}")
    for key, places in sets.items():
        answers, largest = matching(stations, places)
        print(f"{key:15}{answers:8}{largest:8}")


if __name__ == "__main__":
    main()
