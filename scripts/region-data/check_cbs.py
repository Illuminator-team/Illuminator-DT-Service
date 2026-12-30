"""Compare the gas use of homes in an address file with CBS table 85618NED (2023), for a whole municipality.

usage: check_cbs.py ENERGY.csv CAPACITY_MAP_PC6_CSV MUNICIPALITY GM_CODE     e.g. all.csv congestie_pc6.csv Delft GM0503

CBS gives the average per home, homes without gas included, so it is multiplied by the housing stock.
ENERGY.csv has to hold every supply area of the municipality (make_energy_file.py with `all`); a file
of a few supply areas gives a ratio that is far too low.
"""
import csv, json, sys, urllib.parse, urllib.request

energy, capacity_map, name, code = sys.argv[1:5]
with open(capacity_map, encoding="utf-8-sig") as f:
    town = {r["postcode"].replace(" ", "") for r in csv.DictReader(f, delimiter=";") if r["Gemeentenaam"] == name}
with open(energy, encoding="utf-8-sig") as f:
    homes = {r["numid"]: r for r in csv.DictReader(f, delimiter=";")
             if "woonfunctie" in r["gebruiksdoelen"] and r["postcode"] in town}
missing = town - {r["postcode"] for r in homes.values()}
connections = sum(int(r["gas_ean_count"]) for r in homes.values())
gas = sum(int(r["gas_ean_count"]) * float(r["p6_gasm3_2023"] or 0) for r in homes.values())

query = urllib.parse.urlencode({"$filter": f"startswith(WijkenEnBuurten,'{code}')"})
with urllib.request.urlopen("https://opendata.cbs.nl/ODataApi/odata/85618NED/TypedDataSet?" + query, timeout=60) as reply:
    cbs = json.load(reply)["value"][0]
stock, average = cbs["Woningvoorraad_35"], cbs["GemiddeldAardgasverbruikTotaal_56"]
print(f"{name}: {len(homes)} homes (CBS {stock}), {connections} gas connections of homes, "
      f"{len(missing)} of {len(town)} postcodes without homes in the file")
print(f"gas of homes {gas / 1e6:.2f} million m3, CBS {average * stock / 1e6:.2f} ({average} per home), "
      f"ratio {gas / (average * stock):.2f}")
if len(homes) < 0.9 * stock:
    print("WARNING: homes are missing in the file, so the ratio says nothing about the method")
