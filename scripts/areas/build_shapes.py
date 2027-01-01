#!/usr/bin/env python3
"""Builds one of the `lines` of public/areas/<area>/places.json from an
OpenStreetMap relation, such as the shore of a lake with its islands.

    python -I scripts/areas/build_shapes.py <area> <key> <relation> --query
    python -I scripts/areas/build_shapes.py <area> <key> <relation> answer.json

Everything else in places.json stays as it is. Lines are simplified to
TOLERANCE metres, which is also the most a distance to them can be off. Rings
smaller than SMALLEST hectares are left out: stones and harbour poles, no shore
that anyone would name. Source: OpenStreetMap contributors, ODbL. Standard
library only.
"""

import argparse
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from build_zones import KM, ROOT, area_of, simplify

TOLERANCE = 15
SMALLEST = 0.2


def rings_of(relation):
    """The ways of the relation, joined where they meet."""
    paths = [
        [(g["lat"], g["lon"]) for g in member["geometry"]]
        for member in relation["members"]
        if member["type"] == "way" and member.get("geometry")
    ]
    rings = []
    while paths:
        path = paths.pop()
        while path[0] != path[-1]:
            for i, other in enumerate(paths):
                if path[-1] in (other[0], other[-1]):
                    step = other if other[0] == path[-1] else other[::-1]
                    path = path + step[1:]
                    del paths[i]
                    break
            else:
                break
        rings.append(path)
    return rings


def hectares(ring):
    if ring[0] != ring[-1]:
        return math.inf
    size = abs(area_of([(lng, lat) for lat, lng in ring])) / 2
    return size * KM * KM * math.cos(math.radians(ring[0][0])) * 100


def main():
    args = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    args.add_argument("area", help="the folder in public/areas")
    args.add_argument("key", help='the name in `lines`, such as "shore"')
    args.add_argument("relation", type=int)
    args.add_argument("answer", nargs="?")
    args.add_argument("--query", action="store_true", help="only print the query")
    options = args.parse_args()
    if options.query or not options.answer:
        print(f"[out:json][timeout:180];rel({options.relation});out geom;")
        return
    with open(options.answer, encoding="utf-8") as file:
        relation = next(
            x for x in json.load(file)["elements"] if x["id"] == options.relation
        )
    lines = [
        [[round(lng, 5), round(lat, 5)] for lat, lng in simplify(ring, TOLERANCE)]
        for ring in rings_of(relation)
        if hectares(ring) >= SMALLEST
    ]
    target = os.path.join(ROOT, "public", "areas", options.area, "places.json")
    with open(target, encoding="utf-8") as file:
        places = json.load(file)
    places.setdefault("lines", {})[options.key] = lines
    with open(target, "w", encoding="utf-8", newline="\n") as file:
        json.dump(places, file, ensure_ascii=False, separators=(",", ":"))
    size = len(json.dumps(lines, separators=(",", ":")))
    print(f"{len(lines)} lines, {sum(map(len, lines))} points, {size / 1000:.0f} kB")


if __name__ == "__main__":
    main()
