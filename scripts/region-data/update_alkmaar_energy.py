"""Bring the address file and the postcode map of Alkmaar to the operators' open data of 1 January 2026.

usage: update_alkmaar_energy.py OLD_ENERGY.csv LIANDER_USE.csv LIANDER_FEED_IN.csv STEDIN.csv MAP.geojson NEW_ENERGY.csv ROWS.json PACKAGE_VERSION

OLD_ENERGY.csv is the address file of the package of 2023; it gives the addresses and which of them had gas.
- An operator publishes one row per product for at least 10 connections: a postcode or a range of postcodes, with
  the number of connections and their average standard annual use.
- The operator of a 4-digit area is the one with rows for single postcodes there. Without such rows the old file decides.
- A postcode without gas in 2023 stays without gas, also inside a range, unless it now has a row of its own.
- A postcode that had gas but has no row now keeps its connections without a value: "not available", not "no gas".
- Homes that had gas come first when the connections of a row are given to addresses. A row of one postcode gives the
  number of the file. A range never gives more than in 2023, because it can cover postcodes outside the municipality;
  the reduction is spread over its postcodes.
- ROWS.json names the postcodes whose average comes from a range or from fewer than 20 connections, for the page.
The script stops when the totals differ more than LIMITS from the rows it used.
"""

import collections
import csv
import json
import sys

from make_energy_file import number, row_of
from set_alkmaar_values import main as fill_map

Row = collections.namedtuple("Row", "first last operator count use start end")
LIMITS = {"connections": 0.01, "gas": 0.015}
FEW = 20


def decimal(text):
    return float(text.strip().replace(",", ".") or 0)


def liander(path, product, column):
    with open(path, encoding="utf-8-sig") as f:
        lines = [[cell.strip() for cell in line.strip().strip('"').split("\t")] for line in f]
    rows = (dict(zip(lines[0], cells)) for cells in lines[1:])
    return [
        Row(number(r["POSTCODE"]), number(r["POSTCODE_EIND"]), "Liander", round(decimal(r["AANSLUITINGEN_AANTAL"])), decimal(r[column]), r["POSTCODE"], r["POSTCODE_EIND"])
        for r in rows
        if r["PRODUCTSOORT"] == product and len(r["POSTCODE"]) == len(r["POSTCODE_EIND"]) == 6
    ]


def stedin(path, product, column):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return [
            Row(number(r["POSTCODE_VAN"].strip()), number(r["POSTCODE_TOT"].strip()), "Stedin", round(decimal(r["AANSLUITINGEN_AANTAL"]) * decimal(r["FYSIEKE_STATUS_PERC"]) / 100),
                decimal(r[column]), r["POSTCODE_VAN"].strip(), r["POSTCODE_TOT"].strip())
            for r in csv.DictReader(f, delimiter=";")
            if r["PRODUCTSOORT"].strip() == product
        ]  # fmt: skip


def operators(rows, old):
    """The operator of each postcode: by the single-postcode rows of its 4-digit area, otherwise as in the old file."""
    single = collections.defaultdict(collections.Counter)
    for row in rows:
        if row.first == row.last:
            single[row.start[:4]][row.operator] += 1
    return {pc: single[pc[:4]].most_common(1)[0][0] if single.get(pc[:4]) else operator for pc, operator in old.items()}


def old_operator(addresses, product):
    names = {r["netbeheerder"] for r in addresses}
    only_stedin = names <= {"stedin", ""} and "stedin" in names
    return "Stedin" if only_stedin or (product == "GAS" and any("gas:stedin" in name for name in names)) else "Liander"


def place(row, postcodes, by_postcode):
    """The addresses that get a connection of this row."""
    had, home, where = {}, {}, {}
    for pc in postcodes:
        for r in by_postcode[pc]:
            key = r["numid"]
            had[key] = had.get(key, False) or float(r["gas_ean_count"] or 0) > 0
            home[key], where[key] = "woonfunctie" in r["gebruiksdoelen"], pc
    size = collections.Counter(where[key] for key in had if had[key])
    seen, order = collections.Counter(), []
    for key in sorted(had, key=lambda k: (not had[k], not home[k], k)):
        seen[where[key]] += 1
        spread = (seen[where[key]] - 0.5) / size[where[key]] if had[key] else 0
        order.append((not had[key], spread, not home[key], key))
    limit = row.count if row.first == row.last else min(row.count, sum(had.values()))
    return {item[-1] for item in sorted(order)[:limit]}


def main(old, use, feed_in, stedin_file, target, out, rows_file, version):
    with open(old, encoding="utf-8-sig", newline="") as f:
        addresses = list(csv.DictReader(f, delimiter=";"))
    by_postcode = collections.defaultdict(list)
    for r in addresses:
        by_postcode[r["postcode"].replace(" ", "")].append(r)
    found = {}
    for name, product, path, columns in (
        ("gas", "GAS", use, ("SJA GEMIDDELD", "SJA_GEMIDDELD")),
        ("electricity", "ELK", use, ("SJA GEMIDDELD", "SJA_GEMIDDELD")),
        ("feed-in", "ELK", feed_in, ("SJI GEMIDDELD", "SJI_GEMIDDELD")),
    ):
        rows = liander(path, product, columns[0]) + stedin(stedin_file, product, columns[1])
        near = [r for r in rows if r.last >= number("1400AA") and r.first <= number("1999ZZ")]
        operator = operators(near, {pc: old_operator(group, product) for pc, group in by_postcode.items()})
        found[name] = row_of(near, by_postcode, operator)
    had = {pc: any(float(r["gas_ean_count"] or 0) > 0 for r in group) for pc, group in by_postcode.items()}
    single = {pc: row is not None and row.first == row.last for pc, row in found["gas"].items()}
    gas = {pc: row if row and (had[pc] or single[pc]) else None for pc, row in found["gas"].items()}
    groups = collections.defaultdict(list)
    for pc, row in gas.items():
        if row:
            groups[row].append(pc)
    connected = set().union(*(place(row, postcodes, by_postcode) for row, postcodes in groups.items()))
    totals = collections.Counter()
    for pc, group in by_postcode.items():
        row, power, back = gas[pc], found["electricity"][pc], found["feed-in"][pc]
        for r in group:
            if row:
                r["gas_ean_count"] = str(int(r["numid"] in connected))
            r["p6_gasm3_2023"] = f"{row.use:.3f}" if row else "0"
            r["p6_gas_aansluitingen_2023"] = str(row.count) if row else "0"
            r["p6_kwh_2023"] = f"{power.use:.3f}" if power else "0"
            r["p6_kwh_productie_2023"] = f"{back.use:.3f}" if back else ""
        if row:
            placed = len({r["numid"] for r in group} & connected)
            totals["placed"] += placed
            totals["placed gas"] += placed * row.use
    used = {row for row in set(found["gas"].values()) if row}
    totals["file"], totals["file gas"] = sum(r.count for r in used), sum(r.count * r.use for r in used)
    gap = {"connections": totals["placed"] / totals["file"] - 1, "gas": totals["placed gas"] / totals["file gas"] - 1}
    print("in the rows", totals["file"], "connections; placed", totals["placed"], {k: f"{v:+.2%}" for k, v in gap.items()},
          "| without a gas value now", sum(had[pc] and not gas[pc] for pc in gas), "| gas since 2023", sum(not had[pc] and bool(gas[pc]) for pc in gas))  # fmt: skip
    for name, limit in LIMITS.items():
        if abs(gap[name]) > limit:
            raise SystemExit(f"The total of {name} differs {gap[name]:+.2%} from the source; the limit is {limit:.1%}.")
    with open(out, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, list(addresses[0]), delimiter=";", lineterminator="\n")
        writer.writeheader()
        writer.writerows(addresses)
    fill_map(out, target)
    marks = {}
    for pc in sorted(by_postcode):
        mark = {
            name: [row.start, row.end, row.count]
            for name, row in (("gas", gas[pc]), ("electricity", found["electricity"][pc]))
            if row and (row.first != row.last or row.count < FEW)
        }
        if mark:
            marks[pc] = mark
    with open(rows_file, "w", encoding="utf-8") as f:
        body = ",\n".join(f"{json.dumps(pc)}: {json.dumps(mark)}" for pc, mark in marks.items())
        f.write(f'{{"as_of": "2026-01-01", "package_version": {json.dumps(version)}, "postcodes": {{\n{body}\n}}}}\n')
    print(rows_file, len(marks), "postcodes with a range or fewer than", FEW, "connections")


if __name__ == "__main__":
    main(*sys.argv[1:])
