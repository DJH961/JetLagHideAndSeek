#!/usr/bin/env python3
"""Builds public/areas/<area>/service.json from a GTFS timetable.

    python -I scripts/areas/build_service.py <area> path/to/gtfs.zip

`src/areas/<area>/build.json` may give `schoolWords`, a pattern for the names
of school buses. Name the timetable's source in the pack's `timetable.credit`.
Standard library only. A folder of the unpacked files works as well.
"""

import argparse
import collections
import csv
import datetime as dt
import io
import json
import math
import os
import re
import sys
import zipfile

# The school rule. A route is a school route if it never runs at weekends, and
# either its name or a headsign says school and it rests for much of the school
# holidays (schools abroad have other ones), or it rests for nearly all of them
# and has only a few trips at school times.
SCHOOL_WORDS = re.compile(
    r"lyc[eé]e|lyzeum|[eé]cole|schoul|schule|scolaire|school|campus|geessekn"
    r"|cnfpc|athen[eé]e|\bL\.?T\.?C\b|\bLT[A-Z]\w*",
    re.IGNORECASE,
)
SCHOOL_ROUTE_TYPES = {"712"}
SCHOOL_HOLIDAY_SHARE = 0.1
NAMED_HOLIDAY_SHARE = 0.6
FEW_TRIPS_A_DAY = 8
SCHOOL_HOURS = (5, 19)

# A weekday with fewer routes than this share of a busy one is a holiday
HOLIDAY_ROUTE_SHARE = 0.75
DAYS = 21
NORMAL_WEEKS = 3
GROUP_METRES = 400
DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz"


class Feed:
    def __init__(self, path):
        self.zip = None if os.path.isdir(path) else zipfile.ZipFile(path)
        self.path = path

    def has(self, name):
        if self.zip:
            return name in self.zip.namelist()
        return os.path.exists(os.path.join(self.path, name))

    def rows(self, name):
        if not self.has(name):
            return
        raw = (
            self.zip.open(name)
            if self.zip
            else open(os.path.join(self.path, name), "rb")
        )
        with io.TextIOWrapper(raw, "utf-8-sig", newline="") as text:
            yield from csv.DictReader(text)

    def made(self):
        """The date the files were written."""
        if self.zip:
            return max(dt.date(*x.date_time[:3]) for x in self.zip.infolist())
        stamp = os.path.getmtime(os.path.join(self.path, "stops.txt"))
        return dt.date.fromtimestamp(stamp)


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


def date_of(text):
    return dt.datetime.strptime(text, "%Y%m%d").date()


def minutes_of(text):
    hours, minutes = text.strip().split(":")[:2]
    return int(hours) * 60 + int(minutes)


def metres(a, b):
    x = math.radians(b[1] - a[1]) * math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot(x, math.radians(b[0] - a[0])) * 6371000


def read_calendar(feed):
    """Service id to the dates it runs on, exceptions included."""
    runs = collections.defaultdict(set)
    week = "monday tuesday wednesday thursday friday saturday sunday".split()
    for row in feed.rows("calendar.txt"):
        day, end = date_of(row["start_date"]), date_of(row["end_date"])
        while day <= end:
            if row[week[day.weekday()]] == "1":
                runs[row["service_id"]].add(day)
            day += dt.timedelta(1)
    for row in feed.rows("calendar_dates.txt"):
        day = date_of(row["date"])
        if row["exception_type"] == "1":
            runs[row["service_id"]].add(day)
        else:
            runs[row["service_id"]].discard(day)
    return runs


def group_stops(feed):
    """Platforms of one stop place: by parent, else by name and distance."""
    rows = list(feed.rows("stops.txt"))
    names = {r["stop_id"]: r["stop_name"] for r in rows}
    by_key = collections.defaultdict(list)
    for r in rows:
        if r.get("location_type") not in (None, "", "0"):
            continue
        parent = r.get("parent_station")
        key = ("id", parent) if parent else ("name", r["stop_name"])
        by_key[key].append(r)
    places, place_of = [], {}
    for (kind, value), members in by_key.items():
        groups = []
        for r in members:
            at = (float(r["stop_lat"]), float(r["stop_lon"]))
            near = [
                g
                for g in groups
                if kind == "id"
                or any(metres(at, x[1]) <= GROUP_METRES for x in g)
            ]
            merged = [(r["stop_id"], at)]
            for g in near:
                merged += g
                groups.remove(g)
            groups.append(merged)
        for g in groups:
            for stop_id, _ in g:
                place_of[stop_id] = len(places)
            places.append(
                {
                    "name": names.get(value, value) if kind == "id" else value,
                    "lat": sum(x[1][0] for x in g) / len(g),
                    "lng": sum(x[1][1] for x in g) / len(g),
                }
            )
    return places, place_of


def find_holidays(dates, trips, runs):
    """Weekdays on which far fewer routes run than on a busy one."""
    routes_on = collections.defaultdict(set)
    by_service = collections.defaultdict(set)
    for trip in trips.values():
        by_service[trip["service"]].add(trip["route"])
    for service, routes in by_service.items():
        for day in runs.get(service, ()):
            routes_on[day] |= routes
    weekdays = [d for d in dates if d.weekday() < 5]
    counts = sorted(len(routes_on[d]) for d in weekdays)
    busy = counts[int(len(counts) * 0.9)]
    return {d for d in weekdays if len(routes_on[d]) < busy * HOLIDAY_ROUTE_SHARE}


def school_routes(routes, trips, runs, holidays):
    """Route id to "named" or "pattern", for the school routes."""
    by_route = collections.defaultdict(list)
    for trip in trips.values():
        by_route[trip["route"]].append(trip)
    found = {}
    for route_id, own in by_route.items():
        route = routes[route_id]
        dates = set().union(*(runs.get(t["service"], set()) for t in own))
        if route.get("route_type") in SCHOOL_ROUTE_TYPES:
            found[route_id] = "named"
            continue
        if not dates or any(d.weekday() >= 5 for d in dates):
            continue
        school_days = dates - holidays
        if not school_days:
            continue
        share = len(dates & holidays) / max(len(holidays), 1)
        text = [route.get(k) or "" for k in ("route_short_name", "route_long_name", "route_desc")]
        text += [t["headsign"] for t in own]
        if share <= NAMED_HOLIDAY_SHARE and any(SCHOOL_WORDS.search(x) for x in text):
            found[route_id] = "named"
            continue
        if share > SCHOOL_HOLIDAY_SHARE:
            continue
        a_day = sum(
            len(runs.get(t["service"], set()) & school_days) for t in own
        ) / len(school_days)
        early, late = SCHOOL_HOURS
        if a_day <= FEW_TRIPS_A_DAY and all(
            early * 60 <= t["start"] < late * 60 for t in own if "start" in t
        ):
            found[route_id] = "pattern"
    return found


def normal_dates(start, holidays, last):
    """Three school weeks, from a Monday at least two weeks ahead."""
    monday = start + dt.timedelta(14)
    monday += dt.timedelta((-monday.weekday()) % 7)
    weeks = []
    while monday <= last and len(weeks) < NORMAL_WEEKS:
        week = [monday + dt.timedelta(i) for i in range(5)]
        if not holidays.intersection(week) and week[-1] <= last:
            weeks.append(week)
        monday += dt.timedelta(7)
    return [d for week in weeks for d in week]


def find_lines(places, served_by, trips, runs, routes, school, days, normal):
    """Which lines call at each stop place, over all days and on each day.

    Lines and lists of lines are stored once. Days on which every stop has the
    same lines are one kind of day.
    """
    mode_of = {"0": 1, "2": 0}
    key_of = {
        r: (route.get("route_short_name") or r, mode_of.get(route.get("route_type"), 2))
        for r, route in routes.items()
    }
    # A number shared with a public route is no school line
    public = {key_of[r] for r in routes if r not in school}
    keys = sorted({key_of[r] for r in routes})
    number = {key: i for i, key in enumerate(keys)}
    table = [[ref, mode, 0 if (ref, mode) in public else 1] for ref, mode in keys]

    sets, set_ids = [], {}

    def stored(own):
        own = tuple(sorted(own))
        if own not in set_ids:
            set_ids[own] = len(sets)
            sets.append(list(own))
        return set_ids[own]

    unions, per_day = [], []
    for index in range(len(places)):
        calls = {
            (number[key_of[trips[t]["route"]]], trips[t]["service"])
            for t in served_by[index]
        }
        on = [{n for n, s in calls if day in runs.get(s, ())} for day in days]
        usual = {n for n, s in calls if not runs.get(s, set()).isdisjoint(normal)}
        unions.append(stored(usual.union(*on)))
        per_day.append([stored(x) for x in on])

    kinds, kind_ids, pattern = [], {}, []
    for at in range(len(days)):
        column = tuple(own[at] for own in per_day)
        if column not in kind_ids:
            kind_ids[column] = len(kinds)
            kinds.append(column)
        pattern.append(DIGITS[kind_ids[column]])
    stop_lines = []
    for index, union in enumerate(unions):
        own = [kind[index] for kind in kinds]
        # Only the union where every day has all of them
        stop_lines.append([union] if all(x == union for x in own) else [union, *own])
    return table, sets, "".join(pattern), stop_lines


def build(path, start, normal=None):
    feed = Feed(path)
    if list(feed.rows("frequencies.txt")):
        print("Warning: frequencies.txt is not read", file=sys.stderr)
    runs = read_calendar(feed)
    routes = {r["route_id"]: r for r in feed.rows("routes.txt")}
    trips = {
        r["trip_id"]: {
            "route": r["route_id"],
            "service": r["service_id"],
            "headsign": r.get("trip_headsign") or "",
        }
        for r in feed.rows("trips.txt")
    }
    places, place_of = group_stops(feed)

    calls = collections.defaultdict(list)
    for r in feed.rows("stop_times.txt"):
        time = r.get("departure_time") or r.get("arrival_time")
        calls[r["trip_id"]].append(
            (
                int(r["stop_sequence"]),
                r["stop_id"],
                minutes_of(time) if time else None,
                r.get("pickup_type") == "1" and r.get("drop_off_type") == "1",
            )
        )
    served_by = collections.defaultdict(set)  # place -> trips
    departures = collections.defaultdict(list)  # place -> (service, minute)
    for trip_id, own in calls.items():
        trip = trips[trip_id]
        own.sort()
        if own[0][2] is not None:
            trip["start"] = own[0][2]
        for i, (_, stop_id, minute, closed) in enumerate(own):
            if closed or stop_id not in place_of:
                continue
            place = place_of[stop_id]
            served_by[place].add(trip_id)
            # The last call of a trip is an arrival
            if minute is not None and i < len(own) - 1:
                departures[place].append((trip["service"], minute))

    every = sorted(set().union(*runs.values()))
    holidays = find_holidays(every, trips, runs)
    school = school_routes(routes, trips, runs, holidays)
    last = min(start + dt.timedelta(DAYS - 1), every[-1])
    if last < start:
        sys.exit(f"The timetable ended on {every[-1]}")
    days = [start + dt.timedelta(i) for i in range((last - start).days + 1)]
    normal = normal or normal_dates(start, holidays, every[-1])
    if not normal:
        sys.exit("No school weeks in the timetable to judge the stops by")
    in_normal = {s for s, dates in runs.items() if not dates.isdisjoint(normal)}

    profiles = [[0, 0, 0, ""]]
    profile_ids = {(): 0}
    stops, lines = [], []
    for index, place in enumerate(places):
        used = {
            trips[t]["route"]
            for t in served_by[index]
            if trips[t]["service"] in in_normal
        }
        kind = 0
        if used and all(r in school for r in used):
            kind = 2 if any(school[r] == "pattern" for r in used) else 1
        own, pattern, by_date = [], [], {}
        for day in days + normal:
            times = tuple(
                sorted(m for s, m in departures[index] if day in runs.get(s, ()))
            )
            if times not in profile_ids:
                profile_ids[times] = len(profiles)
                hours = [0] * (times[-1] // 60 - times[0] // 60 + 1)
                for m in times:
                    hours[m // 60 - times[0] // 60] += 1
                profiles.append(
                    [
                        len(times),
                        times[0],
                        times[-1],
                        "".join(DIGITS[min(n, 35)] for n in hours),
                    ]
                )
            by_date[day] = profile_ids[times]
        for day in days:
            found = by_date[day]
            if found not in own:
                own.append(found)
            pattern.append(DIGITS[own.index(found)])
        stops.append(
            [
                place["name"],
                round(place["lat"], 5),
                round(place["lng"], 5),
                kind,
                # A usual school day, to tell a pause from no service at all
                collections.Counter(by_date[d] for d in normal).most_common(1)[0][0],
                own,
                "".join(pattern),
            ]
        )
        lines.append(sorted({routes[r].get("route_short_name") or r for r in used}))

    # Two equal profiles can come from different times
    unique, remap, new_ids = [], [], {}
    for profile in profiles:
        key = tuple(profile)
        if key not in new_ids:
            new_ids[key] = len(unique)
            unique.append(profile)
        remap.append(new_ids[key])
    for stop in stops:
        stop[4] = remap[stop[4]]
        stop[5] = [remap[i] for i in stop[5]]

    table, line_sets, kinds, stop_lines = find_lines(
        places, served_by, trips, runs, routes, school, days, normal
    )
    for stop, own in zip(stops, stop_lines):
        stop.append(own)

    data = {
        "made": feed.made().isoformat(),
        "lines": table,
        "lineSets": line_sets,
        "lineDays": kinds,
        "until": last.isoformat(),
        "days": [d.isoformat() for d in days],
        "holidays": "".join("1" if d in holidays else "0" for d in days),
        "profiles": unique,
        "stops": stops,
    }
    findings = {
        "routes": routes,
        "school": school,
        "holidays": holidays,
        "normal": normal,
        "lines": lines,
        "trips": trips,
        "runs": runs,
    }
    return data, findings


def report(data, findings):
    routes, school = findings["routes"], findings["school"]
    normal = findings["normal"]
    name = lambda r: routes[r].get("route_short_name") or r
    print("Route types:", dict(collections.Counter(r.get("route_type") for r in routes.values())))
    print(f"Stops judged on {len(normal)} school days, {normal[0]} to {normal[-1]}")
    monday = lambda d: d - dt.timedelta(d.weekday())
    for week in sorted({monday(d) for d in normal}):
        running = {
            t["route"]
            for t in findings["trips"].values()
            if t["route"] in school
            and any(monday(d) == week and d in normal for d in findings["runs"].get(t["service"], ()))
        }
        print(f"  week of {week}: {len(running)} of {len(school)} school routes run")
    print("Holiday weekdays:", ", ".join(d.isoformat() for d in sorted(findings["holidays"])))
    for how in ("named", "pattern"):
        found = sorted(name(r) for r, h in school.items() if h == how)
        print(f"School routes ({how}): {len(found)}:", " ".join(found))
    kinds = collections.Counter(s[3] for s in data["stops"])
    print(
        f"Stops: {len(data['stops'])}, school only: {kinds[1]} by name, "
        f"{kinds[2]} probably"
    )


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    args = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    args.add_argument("area", help="the folder in src/areas")
    args.add_argument("gtfs", help="the zip file, or its unpacked folder")
    args.add_argument("--start", type=dt.date.fromisoformat, default=dt.date.today())
    args.add_argument("--out")
    options = args.parse_args()
    global SCHOOL_WORDS
    words = config_of(options.area).get("schoolWords")
    if words:
        SCHOOL_WORDS = re.compile(words, re.IGNORECASE)
    options.out = options.out or out_of(options.area, "service.json")
    data, findings = build(options.gtfs, options.start)
    with open(options.out, "w", encoding="utf-8", newline="\n") as file:
        json.dump(data, file, ensure_ascii=False, separators=(",", ":"))
    report(data, findings)
    size = os.path.getsize(options.out) / 1000
    print(f"Wrote {options.out}: {size:.0f} kB, {data['days'][0]} to {data['until']}")


if __name__ == "__main__":
    main()
