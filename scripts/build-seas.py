"""Builds public/seas.json: the seas and oceans which the IHO lists.

Input: ne_10m_geography_marine_polys.geojson of Natural Earth (public domain).
Smaller waters, such as a bay or a lagoon, become part of the listed sea they
touch, so that there are no gaps.

    python scripts/build-seas.py <input> public/seas.json
"""

import json
import sys

LISTED = """Baltic Sea|Gulf of Bothnia|Gulf of Finland|Gulf of Riga|Kattegat
Skagerrak|North Sea|Greenland Sea|Norwegian Sea|Barents Sea|White Sea|Kara Sea
Laptev Sea|East Siberian Sea|Chukchi Sea|Beaufort Sea
The North Western Passages|Davis Strait|Baffin Bay|Lincoln Sea|Hudson Bay
Hudson Strait|Arctic Ocean|Inner Seas|Irish Sea|Bristol Channel|English Channel
Bay of Biscay|Strait of Gibraltar|Alboran Sea|Balearic Sea|Ligurian Sea
Tyrrhenian Sea|Ionian Sea|Adriatic Sea|Aegean Sea|Sea of Marmara|Black Sea
Sea of Azov|Mediterranean Sea|North Atlantic Ocean|Gulf of Saint Lawrence
Bay of Fundy|Gulf of Mexico|Caribbean Sea|South Atlantic Ocean|Río de la Plata
Gulf of Guinea|Gulf of Suez|Gulf of Aqaba|Red Sea|Gulf of Aden|Arabian Sea
Gulf of Oman|Persian Gulf|Laccadive Sea|Bay of Bengal|Andaman Sea|INDIAN OCEAN
Mozambique Channel|Strait of Malacca|Strait of Singapore|Gulf of Thailand
Gulf of Tomini|Molucca Sea|Halmahera Sea|Ceram Sea|Banda Sea|Arafura Sea
Timor Sea|Flores Sea|Bali Sea|Makassar Strait|Java Sea|Savu Sea
Sulu Sea|Celebes Sea|South China Sea|East China Sea|Yellow Sea|Sea of Japan
Inner Sea|Sea of Okhotsk|Bering Sea|Philippine Sea|North Pacific Ocean
Gulf of Alaska|Golfo de California|South Pacific Ocean|Great Australian Bight
Bass Strait|Tasman Sea|Coral Sea|Solomon Sea|Bismarck Sea|Labrador Sea
SOUTHERN OCEAN"""
NAMES = {x.strip() for x in LISTED.replace("\n", "|").split("|")}
# Not connected to any sea
INLAND = {"Caspian Sea", "Garabogaz Bay", "Lago de Maracaibo", "Husky Lakes"}
SHOWN = {
    "INDIAN OCEAN": "Indian Ocean",
    "SOUTHERN OCEAN": "Southern Ocean",
    "Inner Seas": "Inner Seas off the West Coast of Scotland",
    "Inner Sea": "Seto Inland Sea",
    "Golfo de California": "Gulf of California",
}


def polygons(feature):
    geometry = feature["geometry"]
    coordinates = geometry["coordinates"]
    return [coordinates] if geometry["type"] == "Polygon" else coordinates


def thin(points, tolerance):
    """Douglas and Peucker, without recursion."""
    keep = {0, len(points) - 1}
    todo = [(0, len(points) - 1)]
    while todo:
        a, b = todo.pop()
        (x1, y1), (x2, y2) = points[a][:2], points[b][:2]
        dx, dy = x2 - x1, y2 - y1
        size = dx * dx + dy * dy
        far, at = 0, None
        for i in range(a + 1, b):
            x, y = points[i][:2]
            t = 0 if not size else ((x - x1) * dx + (y - y1) * dy) / size
            t = min(1, max(0, t))
            off = (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2
            if off > far:
                far, at = off, i
        if at is not None and far > tolerance**2:
            keep.add(at)
            todo += [(a, at), (at, b)]
    return [points[i] for i in sorted(keep)]


def ring(points):
    # A closed ring has no longest side to start from: cut it in two
    half = len(points) // 2
    found = thin(points[: half + 1], 0.004)[:-1] + thin(points[half:], 0.004)
    return [[round(x, 3), round(y, 3)] for x, y, *_ in found]


def main(source, target):
    with open(source, encoding="utf-8") as file:
        features = json.load(file)["features"]
    seas = {}
    corners = {}
    rest = []
    for feature in features:
        name = feature["properties"]["name"]
        if name in INLAND:
            continue
        if name not in NAMES:
            rest.append(feature)
            continue
        seas.setdefault(name, []).extend(polygons(feature))
        for polygon in polygons(feature):
            for part in polygon:
                for x, y, *_ in part:
                    corners.setdefault((round(x, 4), round(y, 4)), name)
    missing = NAMES - set(seas)
    if missing:
        print("Not in the data:", sorted(missing))
    # Those which touch a listed sea first, then those behind them
    while rest:
        later = []
        for feature in rest:
            own = {
                (round(x, 4), round(y, 4))
                for polygon in polygons(feature)
                for part in polygon
                for x, y, *_ in part
            }
            count = {}
            for corner in own:
                if corner in corners:
                    name = corners[corner]
                    count[name] = count.get(name, 0) + 1
            if not count:
                later.append(feature)
                continue
            name = max(count, key=count.get)
            seas[name].extend(polygons(feature))
            for corner in own:
                corners.setdefault(corner, name)
        if len(later) == len(rest):
            print("Left out:", [f["properties"]["name"] for f in rest])
            break
        rest = later
    result = [
        {
            "name": SHOWN.get(name, name),
            "polygons": [
                [r for r in map(ring, polygon) if len(r) > 3]
                for polygon in parts
                if len(ring(polygon[0])) > 3
            ],
        }
        for name, parts in sorted(seas.items())
    ]
    with open(target, "w", encoding="utf-8") as file:
        json.dump(result, file, ensure_ascii=False, separators=(",", ":"))


main(*sys.argv[1:])
