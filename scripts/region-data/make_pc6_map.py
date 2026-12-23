"""Make the postcode map of a region: CBS PC6 areas (PDOK) with the annual use per connection
of the grid operators. A value that is not published stays empty (null).

usage: make_pc6_map.py ENERGY_CSV OUT.geojson WEST SOUTH EAST NORTH CAPACITY_MAP_PC6_CSV OPERATOR=FILE.csv...
"""
import csv, json, sys, urllib.parse, urllib.request
from pathlib import Path
from make_energy_file import capacity_map, operator_rows, row_of

energy, out = sys.argv[1:3]; w, s, e, n = map(float, sys.argv[3:7])
URL = "https://service.pdok.nl/cbs/postcode6/2024/wfs/v1_0"
with open(energy) as f:
    rows = list(csv.DictReader(f, delimiter=";"))
gas = {r["postcode"]: float(r["p6_gasm3_2023"]) for r in rows}
electricity = row_of(operator_rows(sys.argv[8:], "ELK"), gas, capacity_map(sys.argv[7], "RNB_postcode"))
def rounded(c):
    return [round(c[0], 6), round(c[1], 6)] if isinstance(c[0], (int, float)) else [rounded(x) for x in c]
found, start = {}, 0
while True:
    q = dict(service="WFS", version="2.0.0", request="GetFeature", typeNames="postcode6:postcode6", outputFormat="application/json",
             srsName="EPSG:4326", count=1000, startIndex=start, bbox=f"{w},{s},{e},{n},urn:ogc:def:crs:OGC:1.3:CRS84")
    page = json.load(urllib.request.urlopen(URL + "?" + urllib.parse.urlencode(q), timeout=60))["features"]
    if not page: break
    for f in page: found[f["properties"]["postcode6"]] = f["geometry"]
    start += 1000
features = []
for pc in sorted(gas):
    g = found.get(pc)
    if not g: continue
    c = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
    row = electricity[pc]; k, p = (row.use, row.feed_in) if row else (None, None)
    features.append({"type": "Feature", "properties": {"postcode6": pc, "p6_gasm3_2023": gas[pc] or None, "p6_kwh_2023": k, "p6_kwh_productie_2023": p},
                     "geometry": {"type": "MultiPolygon", "coordinates": rounded(c)}})
Path(out).write_text(json.dumps({"type": "FeatureCollection", "features": features}, separators=(",", ":")))
xy = [p for f in features for poly in f["geometry"]["coordinates"] for ring in poly for p in ring]
print(len(features), "of", len(gas), "postcodes have an area; missing", [p for p in gas if p not in found][:12], "| no gas", sum(v == 0 for v in gas.values()), "no electricity", sum(f["properties"]["p6_kwh_2023"] is None for f in features), "no feed-in", sum(f["properties"]["p6_kwh_productie_2023"] is None for f in features))
print("bounds", min(p[0] for p in xy), min(p[1] for p in xy), max(p[0] for p in xy), max(p[1] for p in xy), Path(out).stat().st_size, "bytes")
