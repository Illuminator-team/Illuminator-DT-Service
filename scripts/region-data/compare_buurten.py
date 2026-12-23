"""Gas of homes per buurt against CBS 85984NED (2024). usage: BAG.jsonl ENERGY_ALL.csv CBS.json"""
import collections, csv, json, sys, urllib.parse, urllib.request
q = dict(service="WFS", version="2.0.0", request="GetFeature", typeNames="wijkenbuurten:buurten", outputFormat="application/json", srsName="EPSG:4326",
         count=1000, bbox="4.325,51.965,4.385,52.01,urn:ogc:def:crs:OGC:1.3:CRS84")
F = json.load(urllib.request.urlopen("https://service.pdok.nl/cbs/wijkenbuurten/2024/wfs/v1_0?" + urllib.parse.urlencode(q), timeout=60))["features"]
def inside(p, ring):
    c = False
    for (x1, y1, *_), (x2, y2, *_) in zip(ring, ring[1:]):
        if (y1 > p[1]) != (y2 > p[1]) and p[0] < (x2 - x1) * (p[1] - y1) / (y2 - y1) + x1: c = not c
    return c
areas = []
for f in F:
    if not f["properties"]["buurtcode"].startswith(("BU050324", "BU050325")): continue
    g = f["geometry"]; polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
    areas.append((f["properties"]["buurtcode"], f["properties"]["buurtnaam"], polys))
where = lambda p: next(((c, n) for c, n, polys in areas for poly in polys if inside(p, poly[0]) and not any(inside(p, h) for h in poly[1:])), None)
R = {r["numid"]: r for r in csv.DictReader(open(sys.argv[2]), delimiter=";") if "woonfunctie" in r["gebruiksdoelen"]}
C = {r["WijkenEnBuurten"].strip(): r for r in json.load(open(sys.argv[3]))}
size = collections.Counter(r["pid"] for r in R.values()); o = collections.defaultdict(lambda: [0, 0, 0., 0])
for line in open(sys.argv[1]):
    b = json.loads(line); r = R.get(b["identificatie"]); w = r and where(b["lonlat"])
    if not w: continue
    x = o[w]; c = int(r["gas_ean_count"]); x[0] += 1; x[1] += c; x[2] += c * float(r["p6_gasm3_2023"]); x[3] += size[r["pid"]] > 20
for (k, name), (n, g, m, big) in sorted(o.items()):
    c = C.get(k, {}); s, a = c.get("Woningvoorraad_35"), c.get("GemiddeldAardgasverbruik_55")
    t = (s or 0) * (a or 0)
    print(f"{name:26} homes {n:5} CBS {s}, >20: {big:5}, conn {g:5} avg {m/max(g,1):5.0f}, ours {m/1e6:.2f} CBS {t/1e6:.2f} gap {(t-m)/1e6:5.2f} ratio {m/t if t else 0:.2f} | district {c.get('PercentageWoningenMetStadsverwarming_56')}% gas homes {c.get('Aardgaswoningen_58')}%")
