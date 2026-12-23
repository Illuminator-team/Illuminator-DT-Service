"""Make the figures of large use and large feed-in per neighbourhood (buurt).

usage: make_large_users.py PROFILES_INDEX.json USE.csv FEED_IN.csv KEYS.zip AREAS.csv SITES.json OUT.json

PROFILES_INDEX.json  yearly figures of all connections together; make_profiles.py makes it.
USE.csv, FEED_IN.csv Liander open data of small connections (verbruiksdata-kv, terugleverdata-kv).
KEYS.zip             CBS postcode, house number and neighbourhood of the same year as the borders.
AREAS.csv            capacity map: the supply area of each postcode.
SITES.json           known locations, collected by hand; the output adds the station of their postcode.

Large = all connections together minus the small connections. The small ones are published per range of
postcodes; a range is spread over its neighbourhoods by the number of addresses. A rest that is small next to
the small connections can be an error of this method, so it counts as "little or none" (see LEAST).
"""
import collections, csv, io, json, sys, zipfile
from pathlib import Path

# The rest is only a figure when it is above both: a part of the small connections, and an amount in kWh.
# In neighbourhoods with only homes the rest runs from 3% to 14%.
LEAST = (0.15, 100_000)


def number(postcode):
    """A postcode as a number, in the order of the alphabet."""
    value = int(postcode[:4])
    for letter in postcode[4:6]:
        value = value * 26 + ord(letter) - 65
    return value


def ranges(path, column):
    """(first, last, kWh) per row of electricity. Each line of the file is quoted as a whole."""
    lines = Path(path).read_text(encoding="utf-8-sig").splitlines()
    for row in csv.DictReader((line.strip().strip('"') for line in lines), delimiter="\t"):
        if row["PRODUCTSOORT"] == "ELK":
            yield number(row["POSTCODE"]), number(row["POSTCODE_EIND"]), float(row[column].replace(",", "."))


def addresses(path, codes):
    """{postcode: {neighbourhood: addresses}} of all postcodes in the four digits these neighbourhoods use."""
    counts, wanted = collections.defaultdict(collections.Counter), set()
    with zipfile.ZipFile(path) as archive:
        with archive.open(archive.namelist()[0]) as f:
            for row in csv.reader(io.TextIOWrapper(f, "utf-8-sig"), delimiter=";"):
                counts[row[0][:6]][f"BU{row[1]}"] += 1
    for postcode, places in counts.items():
        if codes & set(places):
            wanted.add(postcode[:4])
    return {p: places for p, places in counts.items() if p[:4] in wanted}


def small(rows, places, codes):
    """kWh of the small connections per neighbourhood."""
    order = sorted((number(p), p) for p in places)
    total = collections.Counter()
    for first, last, kwh in rows:
        if last < order[0][0] or first > order[-1][0]:
            continue
        inside = collections.Counter()
        for value, postcode in order:
            if first <= value <= last:
                inside.update(places[postcode])
        for code, count in inside.items():
            if code in codes:
                total[code] += kwh * count / sum(inside.values())
    return total


def large(all_kwh, small_kwh):
    """The rest in kWh, 0 for little or none, None when the total is not published."""
    if all_kwh is None:
        return None
    rest = all_kwh - small_kwh
    return round(rest) if rest > max(LEAST[0] * small_kwh, LEAST[1]) else 0


def main(index, use, feed_in, keys, areas, sites, out):
    totals = json.loads(Path(index).read_text())
    codes = set(totals)
    places = addresses(keys, codes)
    used, fed = (small(ranges(path, column), places, codes) for path, column in ((use, "TOT_E"), (feed_in, "TOT_E_INV")))
    with open(areas, encoding="utf-8-sig", newline="") as f:
        area_of = {row["postcode"]: row["voedingsgebied_naam"] for row in csv.DictReader(f, delimiter=";")}
    postcodes = collections.defaultdict(collections.Counter)
    for postcode, where in places.items():
        for code in codes & set(where):
            postcodes[code][area_of.get(postcode, "")] += 1
    result = {
        code: {
            "large_use_kwh": large(total["import_kwh"], used[code]), "small_use_kwh": round(used[code]),
            "large_feed_in_kwh": large(total["feed_in_kwh"], fed[code]), "small_feed_in_kwh": round(fed[code]),
            "postcodes": dict(postcodes[code].most_common()),
        }
        for code, total in totals.items()
    }  # fmt: skip
    places_known = [{**site, "station": area_of.get(site["postcode"])} for site in json.loads(Path(sites).read_text())]
    Path(out).write_text(json.dumps({"neighbourhoods": result, "sites": places_known}, indent=1, ensure_ascii=False) + "\n")
    print(out, len(result), "neighbourhoods,", {key: round(sum(v[key] or 0 for v in result.values()) / 1e6, 1) for key in ("large_use_kwh", "small_use_kwh", "large_feed_in_kwh", "small_feed_in_kwh")}, "GWh")


if __name__ == "__main__":
    main(*sys.argv[1:])
