#!/usr/bin/env python3
"""Builds the `points` of public/areas/<area>/places.json: the places the
regional questions ask about, so that the app needs no map server for them.

    python -I scripts/areas/build_places.py <area> --query
    python -I scripts/areas/build_places.py <area> answer.json ...

The files are answers of the Overpass API to the query which `--query` prints.
Only places inside the area's outline are kept (`border`, or `ready.outline`).
What else is already in places.json, such as `lines`, stays.

Settings from `src/areas/<area>/places-build.json`: `version`, `leaveOut` (tag
conditions which drop a place of any set) and `sets`. Each set has:

    filters   list of tag conditions, one of them must hold. A condition is
              {tag: pattern}, all of its tags must match (case ignored)
    leaveOut  more conditions which drop a place
    drop      {id: reason}, places taken out by hand
    keep      {id: reason}, doubtful places looked at and left in
    names     {id: name}, names set by hand
    merge     metres within which all places are one (default: only equal names)
    unnamedMerge  metres within which a nameless place adds nothing to another
    unnamed   the name for nameless places, before the settlement; without it
              they are left out
    byTown    true: every place is named after its settlement
    chains    names of chains: the place is called "<chain>, <settlement>"

The bounding box comes from `build.json` (`bbox`, or `placesBbox`).
Source: OpenStreetMap contributors, ODbL. Standard library only.
"""

import argparse
import collections
import json
import math
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SAME = 100
"""Metres within which two places of one name are one."""
SETTLEMENTS = ("city", "town", "village", "suburb", "hamlet")


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as file:
        return json.load(file)


def metres(a, b):
    """Between two (lat, lng)."""
    x = (a[1] - b[1]) * math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot(x, a[0] - b[0]) * 111195


def outline_of(area):
    pack = read("src", "areas", area, "area.json")
    outline = pack.get("border") or pack.get("ready", {}).get("outline")
    if not outline:
        sys.exit(f"src/areas/{area}/area.json needs `border` or `ready.outline`")
    return outline


def inside(point, outline):
    """Is (lat, lng) within the ring of [lng, lat] pairs?"""
    y, x = point
    found = False
    for (ax, ay), (bx, by) in zip(outline, outline[1:] + outline[:1]):
        if (ay > y) != (by > y) and x < ax + (y - ay) / (by - ay) * (bx - ax):
            found = not found
    return found


def box_of(area):
    build = read("src", "areas", area, "build.json")
    box = build.get("placesBbox") or build.get("bbox")
    if box:
        return box
    outline = outline_of(area)
    lngs, lats = [p[0] for p in outline], [p[1] for p in outline]
    return [min(lats), min(lngs), max(lats), max(lngs)]


def overpass(condition):
    """One condition as tag filters of the map server."""
    out = ""
    for tag, pattern in condition.items():
        text = pattern.replace("\\", "\\\\").replace('"', '\\"')
        out += f'["{tag}"~"{text}",i]'
    return out


def query_of(sets, box):
    wanted = "\n".join(
        f"  nwr{overpass(c)};" for s in sets.values() for c in s["filters"]
    )
    places = "|".join(SETTLEMENTS)
    return f"""[out:json][timeout:180][bbox:{",".join(str(x) for x in box)}];
(
{wanted}
  node["place"~"^({places})$"]["name"];
);
out body center qt;"""


def holds(tags, condition):
    return all(
        tag in tags and re.search(pattern, tags[tag], re.IGNORECASE)
        for tag, pattern in condition.items()
    )


def load(answers):
    """Every element once, by "node/1" and the like, and the settlements."""
    elements = {}
    for name in answers:
        with open(name, encoding="utf-8") as file:
            for element in json.load(file)["elements"]:
                elements[f"{element['type']}/{element['id']}"] = element
    settlements = [
        (e["tags"]["place"], e["tags"]["name"], (e["lat"], e["lon"]))
        for _, e in sorted(elements.items())
        if e["type"] == "node"
        and e.get("tags", {}).get("place") in SETTLEMENTS
        and "name" in e["tags"]
    ]
    return elements, settlements


def settlement(point, settlements, kinds=("city", "town", "village")):
    """The name of the nearest one. A city or town reaches farther than its
    middle: a village must be clearly nearer to win over it."""
    weight = {"city": 0.4, "town": 0.6}
    return min(
        (metres(point, p) * weight.get(kind, 1), name)
        for kind, name, p in settlements
        if kind in kinds
    )[1]


def chain_of(tags, chains):
    for chain in chains:
        for key in ("brand", "name"):
            if re.search(rf"\b{re.escape(chain)}\b", tags.get(key, ""), re.IGNORECASE):
                return chain
    return None


def candidates(elements, own, leave_out, outline, left):
    """The places of a set which the filters and the outline allow."""
    out = []
    for id_, element in sorted(elements.items()):
        tags = element.get("tags", {})
        if not any(holds(tags, c) for c in own["filters"]):
            continue
        at = element.get("center", element)
        if "lat" not in at:
            continue
        point = (at["lat"], at["lon"])
        if not inside(point, outline):
            continue
        name = " ".join(tags.get("name", "").split())
        if id_ in own.get("drop", {}):
            left.append((id_, name, own["drop"][id_], "by hand"))
            continue
        rule = next(
            (c for c in leave_out + own.get("leaveOut", []) if holds(tags, c)), None
        )
        if rule:
            left.append((id_, name, json.dumps(rule, ensure_ascii=False), "by rule"))
            continue
        out.append({"id": id_, "name": name, "tags": tags, "point": point})
    return out


def single(places, merge, nameless=None):
    """Drops doubles. A named place wins over a nameless one, an outline over a
    node of it."""
    order = {"relation": 0, "way": 1, "node": 2}
    places = sorted(
        places,
        key=lambda p: (not p["name"], order[p["id"].split("/")[0]], p["id"]),
    )
    kept = []
    for place in places:
        for other in kept:
            far = metres(place["point"], other["point"])
            if merge and far <= merge:
                break
            same = not place["name"] or place["name"].lower() == other["name"].lower()
            reach = nameless if nameless and not place["name"] else SAME
            if same and far <= reach:
                break
        else:
            kept.append(place)
    return kept


def told_apart(places, settlements):
    """Gives places with one name the settlement, then the street or quarter,
    then a number."""

    def twice():
        groups = collections.defaultdict(list)
        for place in places:
            if not place["fixed"]:
                groups[place["name"].lower()].append(place)
        return [g for g in groups.values() if len(g) > 1]

    for group in twice():
        for place in group:
            town = place["town"]
            if town.lower() not in place["name"].lower():
                place["name"] += f", {town}"
    for group in twice():
        for place in group:
            part = place["tags"].get("addr:street") or settlement(
                place["point"], settlements, SETTLEMENTS
            )
            if part.lower() not in place["name"].lower():
                place["name"] += f" ({part})"
    for group in twice():
        group.sort(key=lambda p: (p["point"], p["id"]))
        for number, place in enumerate(group, 1):
            place["name"] += f" {number}"


def build_set(elements, settlements, own, leave_out, outline):
    left = []
    places = candidates(elements, own, leave_out, outline, left)
    chains = own.get("chains")
    for place in places:
        if chains:
            place["name"] = chain_of(place["tags"], chains) or ""
    if not (own.get("unnamed") or own.get("byTown")):
        for place in places:
            if not place["name"] and place["id"] not in own.get("names", {}):
                left.append((place["id"], "", "no name", "nameless"))
        places = [p for p in places if p["name"] or p["id"] in own.get("names", {})]
    before = len(places)
    places = single(places, own.get("merge"), own.get("unnamedMerge"))
    for place in places:
        place["town"] = settlement(place["point"], settlements)
        if own.get("byTown"):
            place["name"] = place["town"]
        elif chains:
            place["name"] += f", {place['town']}"
        elif not place["name"]:
            place["name"] = f"{own.get('unnamed', '')}, {place['town']}"
        place["fixed"] = place["id"] in own.get("names", {})
        if place["fixed"]:
            place["name"] = own["names"][place["id"]]
    told_apart(places, settlements)
    rows = sorted(
        (
            [p["id"], p["name"], round(p["point"][0], 5), round(p["point"][1], 5)]
            for p in places
        ),
        key=lambda r: (r[1].lower(), r[2], r[3], r[0]),
    )
    return rows, left, before - len(places), places


def write(path, version, points):
    data = {}
    if os.path.exists(path):
        with open(path, encoding="utf-8") as file:
            data = json.load(file)
    data = {**data, "version": version, "points": points}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as file:
        json.dump(data, file, ensure_ascii=False, separators=(",", ":"))


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    args = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    args.add_argument("area", help="the folder in src/areas")
    args.add_argument("answers", nargs="*")
    args.add_argument("--query", action="store_true", help="only print the query")
    args.add_argument("--out")
    args.add_argument("--report", help="writes every kept and dropped place there")
    options = args.parse_args()
    config = read("src", "areas", options.area, "places-build.json")
    if options.query:
        print(query_of(config["sets"], box_of(options.area)))
        return
    if not options.answers:
        sys.exit("No answers of the map server given")
    elements, settlements = load(options.answers)
    outline = outline_of(options.area)
    points, report = {}, {}
    for key, own in config["sets"].items():
        rows, left, doubles, places = build_set(
            elements, settlements, own, config.get("leaveOut", []), outline
        )
        points[key] = rows
        nameless = sum(x[3] == "nameless" for x in left)
        print(
            f"{key}: {len(rows)} places; {len(left) - nameless} left out, "
            f"{nameless} nameless, {doubles} doubles"
        )
        for id_ in {*own.get("drop", {}), *own.get("names", {}), *own.get("keep", {})}:
            if id_ not in elements:
                print(f"    {id_} of the settings is not in the answers")
        report[key] = {
            "kept": [
                {"id": p["id"], "name": p["name"], "town": p["town"], "tags": p["tags"]}
                for p in sorted(places, key=lambda p: p["name"])
            ],
            "left": left,
        }
    out = options.out or os.path.join(
        ROOT, "public", "areas", options.area, "places.json"
    )
    write(out, config["version"], points)
    if options.report:
        with open(options.report, "w", encoding="utf-8") as file:
            json.dump(report, file, ensure_ascii=False, indent=1)
    print(f"Wrote {out}: {os.path.getsize(out) / 1000:.0f} kB")


if __name__ == "__main__":
    main()
