"""Combine BAG addresses and VNG DEGO building records into the per-address energy file that
congestion-backend/scripts/build_scenario_package.py reads.

usage: make_energy_file.py NAME CAPACITY_MAP_PC6_CSV AREA_ID[,AREA_ID...]|all OUT.csv

- Gas per connection is the published average of the postcode, or of the postcode range that the
  grid operator published it for; see postcode_values.
- The number of gas connections is known per building. It is spread over the addresses, homes first.
- Floor area and use come from the BAG as it is today; energy label from the building score.
"""
import collections, csv, json, sys
from pathlib import Path

LABELS = {1: "G", 2: "F", 3: "E", 4: "D", 5: "C", 6: "B", 7: "A", 8: "A+", 9: "A++", 10: "A+++", 11: "A++++"}
COLUMNS = ["numid", "pid", "postcode", "oppervlakte", "woningequivalent", "gebruiksdoelen", "energieklasse",
           "gas_ean_count", "p6_gasm3_2023", "p6_gas_aansluitingen_2023"]

def lines(path):
    with open(path) as f:
        return [json.loads(x) for x in f]

def spread(count, addresses):
    """Connections per address: one each, homes first, and the rest again from the start."""
    order = sorted(addresses, key=lambda b: ("woonfunctie" not in b["gebruiksdoel"], b["identificatie"]))
    out = collections.Counter()
    for i in range(count):
        out[order[i % len(order)]["identificatie"]] += 1
    return out

def postcode_values(records, by_building, report, *fields):
    """The published values of a postcode: those of the report that most of its own buildings carry.

    A report covers a range of postcodes, but only those of its own network operator: a wide range of
    one operator can span postcodes of another. The range alone therefore only decides without buildings,
    and then the narrowest one that fits.
    """
    own, ranges = collections.defaultdict(collections.Counter), {}
    for p in {(p["pand"], p[report]): p for p in records if p.get(report) and float(p.get(fields[0]) or 0) > 0}.values():
        first, last = p[report].split("-")[-2:]
        value = tuple(float(p.get(f) or 0) for f in fields)
        ranges[first, last] = value
        for pc6 in {b["postcode"] for b in by_building.get(p["pand"], ())}:
            if first <= pc6 <= last:
                own[pc6][value] += 1
    number = lambda pc6: int(pc6[:4]) * 676 + (ord(pc6[4]) - 65) * 26 + ord(pc6[5]) - 65
    def value(pc6):
        if own[pc6]:
            return own[pc6].most_common(1)[0][0]
        fits = [(number(b) - number(a), v) for (a, b), v in ranges.items() if a <= pc6 <= b]
        return min(fits)[1] if fits else (0.0,) * len(fields)
    return value

def main(name, pc6_csv, area_ids, out):
    source = Path("source")
    wanted = None if area_ids == "all" else set(area_ids.split(","))
    with open(pc6_csv, encoding="utf-8-sig") as f:
        area = {r["postcode"].replace(" ", ""): r["voedingsgebied_id"] for r in csv.DictReader(f, delimiter=";")}
    by_building = collections.defaultdict(list)
    for b in lines(source / f"{name}-bag.jsonl"):
        if b["postcode"] and b["status"].startswith(("Verblijfsobject in gebruik", "Verbouwing")):
            by_building[b["pandidentificatie"].split(",")[0]].append(b)
    buildings, records = {}, lines(source / f"{name}-panden.jsonl")
    for p in records:
        b = buildings.setdefault(p["pand"], {"gas": 0, "score": None})
        b["gas"] = max(b["gas"], int(p.get("pand_gas_ean_aansluitingen") or 0))
        b["score"] = p.get("energieklasse_score") or b["score"]
    gas = postcode_values(records, by_building, "g_report_id", "p6_gasm3", "p6_gas_aansluitingen")
    rows = []
    for pid, addresses in by_building.items():
        info = buildings.get(pid, {"gas": 0, "score": None}); count = spread(info["gas"], addresses)
        for b in addresses:
            pc6 = b["postcode"]
            if wanted is not None and area.get(pc6) not in wanted: continue
            value = gas(pc6)
            home = "woonfunctie" in b["gebruiksdoel"]
            rows.append([b["identificatie"], pid, pc6, b["oppervlakte"], 1 if home else 0, b["gebruiksdoel"],
                         LABELS.get(info["score"], ""), count[b["identificatie"]], value[0], value[1]])
    with open(out, "w", newline="") as f:
        w = csv.writer(f, delimiter=";", lineterminator="\n"); w.writerow(COLUMNS); w.writerows(sorted(rows, key=lambda r: (r[2], r[0])))
    print(out, "addresses", len(rows), "postcodes", len({r[2] for r in rows}), "gas connections", sum(r[7] for r in rows))

if __name__ == "__main__":
    main(*sys.argv[1:])
