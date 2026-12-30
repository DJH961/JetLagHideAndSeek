#!/usr/bin/env python3
"""Builds src/areas/<area>/zones.json: the admin zones of an area, so that
questions about them need no map server.

    python -I scripts/areas/build_zones.py <area> --query
    python -I scripts/areas/build_zones.py <area> answer.json

`src/areas/<area>/build.json` gives `iso` (country code) or `relation`, and
`zoneLevels`, such as [2, 6, 8]. Zones share their border lines, simplified to
5 m, so neighbours never overlap or leave a gap. Source: OpenStreetMap
contributors, ODbL. Standard library only.
"""

import argparse
import datetime as dt
import json
import math
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SIMPLIFY = 5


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


def simplify(path):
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
        worst, at = SIMPLIFY, None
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


def main():
    args = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    args.add_argument("area", help="the folder in src/areas")
    args.add_argument("answers", nargs="*")
    args.add_argument("--query", action="store_true", help="only print the query")
    args.add_argument("--out")
    options = args.parse_args()
    folder = os.path.join(ROOT, "src", "areas", options.area)
    with open(os.path.join(folder, "build.json"), encoding="utf-8") as file:
        config = json.load(file)
    if options.query:
        print(query_of(config))
        return
    if not options.answers:
        sys.exit("No answers of the map server given")
    data = build(options.answers, set(config["zoneLevels"]))
    out = options.out or os.path.join(folder, "zones.json")
    with open(out, "w", encoding="utf-8", newline="\n") as file:
        json.dump(data, file, ensure_ascii=False, separators=(",", ":"))
    print(f"Wrote {out}: {len(data['zones'])} zones")


if __name__ == "__main__":
    main()
