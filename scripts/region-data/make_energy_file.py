"""Combine BAG addresses with the yearly open data of the grid operators into the per-address energy
file that congestion-backend/scripts/build_scenario_package.py reads.

usage: make_energy_file.py BAG.jsonl CAPACITY_MAP_PC6_CSV AREA_ID[,AREA_ID...]|all OUT.csv OPERATOR=FILE.csv...

- An operator publishes one row per product for at least 10 connections: a postcode or a range of
  postcodes, with the number of connections and their average standard annual use.
- A row only counts for postcodes of its own operator (RNB_postcode in the capacity map), because a
  wide range of one operator can span postcodes of another. Without a row a postcode has no value.
- Connections that are not in use do not count.
- The connections of a row are spread over the addresses of its postcodes, at most one each: first
  buildings of up to 20 addresses, homes before other uses. Large blocks come last, because those
  without own gas connections are mostly large.
- Floor area and use come from the BAG. The energy label stays empty; the model then uses label D,
  which only affects the heat of homes without gas.
- The column names carry 2023 because the builder expects them; the values are those of the files given.
"""
import collections, csv, json, sys

COLUMNS = ["numid", "pid", "postcode", "oppervlakte", "woningequivalent", "gebruiksdoelen", "energieklasse",
           "gas_ean_count", "p6_gasm3_2023", "p6_gas_aansluitingen_2023"]
Row = collections.namedtuple("Row", "first last operator count use feed_in")

def number(pc6):
    return int(pc6[:4]) * 676 + (ord(pc6[4]) - 65) * 26 + ord(pc6[5]) - 65

def capacity_map(path, column):
    with open(path, encoding="utf-8-sig") as f:
        return {r["postcode"].replace(" ", ""): r[column] for r in csv.DictReader(f, delimiter=";")}

def operator_rows(operators, product):
    """Rows of one product (GAS or ELK). feed_in is None when the operator does not publish it."""
    names = {"first": ("POSTCODE_VAN", "Postcode Van"), "last": ("POSTCODE_TOT", "Postcode Tot"),
             "product": ("PRODUCTSOORT", "Productsoort"), "count": ("AANSLUITINGEN_AANTAL", "Aantal Aansluitingen"),
             "active": ("FYSIEKE_STATUS_PERC", "%fysieke Status"), "use": ("SJA_GEMIDDELD", "Sjv")}
    decimal = lambda text: float(text.replace(",", "."))
    out = []
    for operator, path in (item.split("=", 1) for item in operators):
        with open(path, encoding="utf-8-sig", newline="") as f:
            reader = csv.DictReader(f, delimiter=";")
            column = {k: next(n for n in options if n in reader.fieldnames) for k, options in names.items()}
            for r in reader:
                if r[column["product"]].strip() != product: continue
                feed_in = decimal(r["SJI_GEMIDDELD"]) if "SJI_GEMIDDELD" in r else None
                out.append(Row(number(r[column["first"]].strip()), number(r[column["last"]].strip()), operator,
                               round(int(r[column["count"]]) * decimal(r[column["active"]]) / 100), decimal(r[column["use"]]), feed_in))
    return out

def row_of(rows, codes, operator_of):
    """The row of each postcode from its own operator; with several, the narrowest range."""
    numbers = {pc6: number(pc6) for pc6 in codes}
    low, high = min(numbers.values()), max(numbers.values())
    near = sorted((r for r in rows if r.last >= low and r.first <= high), key=lambda r: r.last - r.first)
    return {pc6: next((r for r in near if r.first <= n <= r.last and r.operator == operator_of.get(pc6)), None) for pc6, n in numbers.items()}

def bag_addresses(path):
    with open(path) as f:
        return [b for b in map(json.loads, f)
                if b["postcode"] and b["status"].startswith(("Verblijfsobject in gebruik", "Verbouwing"))]

def main(bag, pc6_csv, area_ids, out, *operators):
    wanted = None if area_ids == "all" else set(area_ids.split(","))
    area = capacity_map(pc6_csv, "voedingsgebied_id")
    addresses = bag_addresses(bag)
    building = lambda b: b["pandidentificatie"].split(",")[0]
    size = collections.Counter(map(building, addresses))
    codes = {b["postcode"] for b in addresses}
    gas = row_of(operator_rows(operators, "GAS"), codes, capacity_map(pc6_csv, "RNB_postcode"))
    groups = collections.defaultdict(list)
    for b in addresses:
        if gas[b["postcode"]]: groups[gas[b["postcode"]]].append(b)
    connected, left = set(), 0
    for row, group in groups.items():
        group.sort(key=lambda b: (size[building(b)] > 20, "woonfunctie" not in b["gebruiksdoel"], b["identificatie"]))
        connected.update(b["identificatie"] for b in group[:row.count]); left += max(0, row.count - len(group))
    rows = []
    for b in addresses:
        if wanted is not None and area.get(b["postcode"]) not in wanted: continue
        row = gas[b["postcode"]]
        rows.append([b["identificatie"], building(b), b["postcode"], b["oppervlakte"], int("woonfunctie" in b["gebruiksdoel"]), b["gebruiksdoel"],
                     "", int(b["identificatie"] in connected), row.use if row else 0.0, row.count if row else 0])
    with open(out, "w", newline="") as f:
        w = csv.writer(f, delimiter=";", lineterminator="\n"); w.writerow(COLUMNS); w.writerows(sorted(rows, key=lambda r: (r[2], r[0])))
    print(out, "addresses", len(rows), "postcodes", len({r[2] for r in rows}), "gas connections", sum(r[7] for r in rows), "not placed", left)

if __name__ == "__main__":
    main(*sys.argv[1:])
