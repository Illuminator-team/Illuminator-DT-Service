"""Put the average use per connection in the postcode map of Alkmaar.

usage: set_alkmaar_values.py ENERGY.csv MAP.geojson

ENERGY.csv is the address file: the VNG energy data (gemeentecode GM0361), or that file after update_alkmaar_energy.py. The first map took the mean over
all addresses and counted addresses without gas as zero, so a postcode with few gas connections looked almost gas
free. This gives the same average per gas connection as the scenario (congestion-backend) and the map of Delft:
- gas: average over the gas connections; 0 without any gas connection; null with connections but no published value
- electricity and feed-in: the published average; null when the source has 0 for electricity
"""
import collections, csv, json, re, sys


def values(rows):
    """(gas, electricity, feed-in) of one postcode from its addresses."""
    # An address can be listed once per network operator.
    number = lambda text: float(text or 0)
    connected = [(number(r["p6_gasm3_2023"]), number(r["gas_ean_count"]), number(r["p6_gas_aansluitingen_2023"]), r["numid"])
                 for r in rows if number(r["gas_ean_count"]) > 0]
    addresses = collections.defaultdict(list)
    for gas, count, weight, address in connected:
        if gas > 0:
            addresses[address].append((gas, weight, count))
    known = []
    for found in addresses.values():
        total = sum(weight for _, weight, _ in found)
        gas = found[0][0] if len(found) == 1 else sum(g * w for g, w, _ in found) / total
        known.append((gas, found[0][2]))
    gas = 0.0 if not connected else None
    if known:
        gas = round(sum(g * n for g, n in known) / sum(n for _, n in known), 3)
    published = [r for r in rows if number(r["p6_kwh_2023"]) > 0]
    # An empty cell is not published; that differs from 0.
    given = lambda field: [number(r[field]) for r in published if r[field] != ""]
    mean = lambda field: round(sum(given(field)) / len(given(field)), 3) if given(field) else None
    return gas, mean("p6_kwh_2023"), mean("p6_kwh_productie_2023")


def main(energy, target):
    by_postcode = collections.defaultdict(list)
    with open(energy, encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f, delimiter=";"):
            by_postcode[row["postcode"].replace(" ", "")].append(row)
    with open(target, encoding="utf-8", newline="") as f:
        text = f.read()
    changed = 0
    # Only the three values change, so the rest of the file stays as it is.
    def update(match):
        nonlocal changed
        line, postcode = match[0], match[1]
        new = line
        for field, value in zip(("p6_gasm3_2023", "p6_kwh_2023", "p6_kwh_productie_2023"), values(by_postcode[postcode])):
            new, count = re.subn(rf'("{field}": )[^,}}\s]+', lambda m: m[1] + json.dumps(value), new)
            assert count == 1, (postcode, field)
        changed += new != line
        return new
    text = re.sub(r'\{ "type": "Feature", "properties": \{ "postcode6": "(\w+)".*', update, text)
    with open(target, "w", encoding="utf-8", newline="") as f:
        f.write(text)
    properties = [f["properties"] for f in json.loads(text)["features"]]
    print(target, len(properties), "postcodes,", changed, "changed,", sum(p["p6_gasm3_2023"] == 0 for p in properties), "without a gas connection,",
          sum(p["p6_gasm3_2023"] is None for p in properties), "without a gas value,", sum(p["p6_kwh_2023"] is None for p in properties), "without an electricity value")


if __name__ == "__main__":
    main(*sys.argv[1:])
