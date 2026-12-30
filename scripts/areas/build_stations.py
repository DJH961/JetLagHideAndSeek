#!/usr/bin/env python3
"""Builds src/areas/<area>/stations.json: the train stations of a whole area, so
that a game there starts without a map server.

    python -I scripts/areas/build_stations.py <area> --query
    python -I scripts/areas/build_stations.py <area> answer.json

`src/areas/<area>/build.json` gives `iso` (country code) or `relation`. Source:
OpenStreetMap contributors, ODbL. Standard library only.
"""

import argparse
import datetime as dt
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def query_of(config):
    if "iso" in config:
        area = f'area["ISO3166-1"="{config["iso"]}"][admin_level=2]->.a;'
    else:
        area = f"area({3600000000 + config['relation']})->.a;"
    return f"""[out:json][timeout:180];
{area}
(nwr[railway=station](area.a);nwr[railway=halt](area.a););
out center;"""


def main():
    args = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    args.add_argument("area", help="the folder in src/areas")
    args.add_argument("answer", nargs="?")
    args.add_argument("--query", action="store_true", help="only print the query")
    args.add_argument("--out")
    options = args.parse_args()
    folder = os.path.join(ROOT, "src", "areas", options.area)
    with open(os.path.join(folder, "build.json"), encoding="utf-8") as file:
        config = json.load(file)
    if options.query:
        print(query_of(config))
        return
    if not options.answer:
        sys.exit("No answer of the map server given")
    with open(options.answer, encoding="utf-8") as file:
        elements = json.load(file)["elements"]
    data = {
        "credit": f"© OpenStreetMap contributors, ODbL, {dt.date.today()}",
        "elements": elements,
    }
    out = options.out or os.path.join(folder, "stations.json")
    with open(out, "w", encoding="utf-8", newline="\n") as file:
        json.dump(data, file, ensure_ascii=False, separators=(",", ":"))
    print(f"Wrote {out}: {len(elements)} stations")


if __name__ == "__main__":
    main()
