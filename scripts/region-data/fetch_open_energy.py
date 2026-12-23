"""Fetch the open sources of an address file: BAG addresses (PDOK) and VNG DEGO building tiles.

usage: fetch_open_energy.py NAME WEST SOUTH EAST NORTH   (WGS84 box) -> source/NAME-bag.jsonl, source/NAME-panden.jsonl
"""
import concurrent.futures as cf, gzip, json, math, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path
import mapbox_vector_tile

BAG = "https://service.pdok.nl/lv/bag/wfs/v2_0"
TILES = "https://object.previder.nl/vng/tiles/kvenergie202406v3/{z}/{x}/{y}.pbf"
ZOOM, WORKERS, PAGE = 16, 4, 1000

def get(url):
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (204, 404):
                return b""
            if attempt == 3: raise
        except OSError:
            if attempt == 3: raise
        time.sleep(1 + attempt)

def bag(box, start):
    w, s, e, n = box
    q = dict(service="WFS", version="2.0.0", request="GetFeature", typeNames="bag:verblijfsobject",
             outputFormat="application/json", srsName="EPSG:4326", count=PAGE, startIndex=start, sortBy="identificatie",
             bbox=f"{w},{s},{e},{n},urn:ogc:def:crs:OGC:1.3:CRS84")
    return [f["properties"] | {"lonlat": f["geometry"]["coordinates"]} for f in json.loads(get(BAG + "?" + urllib.parse.urlencode(q)))["features"]]

def split(box, k):
    w, s, e, n = box
    return [(w+(e-w)*i/k, s+(n-s)*j/k, w+(e-w)*(i+1)/k, s+(n-s)*(j+1)/k) for i in range(k) for j in range(k)]

def bag_cell(box):
    out, start = [], 0
    while True:
        # A page can hold fewer rows than asked for, so only an empty page is the end.
        page = bag(box, start); out += page; start += PAGE
        if not page: return out

def tile(t):
    raw = get(TILES.format(z=ZOOM, x=t[0], y=t[1]))
    if raw[:2] == b"\x1f\x8b": raw = gzip.decompress(raw)
    return [f["properties"] | {"pand": f"{f['id']:016d}"} for f in mapbox_vector_tile.decode(raw).get("panden2024", {}).get("features", [])] if raw else []

def tiles(box):
    w, s, e, n = box; k = 2**ZOOM
    y = lambda lat: int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * k)
    x = lambda lon: int((lon + 180) / 360 * k)
    return [(a, b) for a in range(x(w), x(e)+1) for b in range(y(n), y(s)+1)]

name, box = sys.argv[1], tuple(map(float, sys.argv[2:6])); out = Path("source"); t0 = time.time()
with cf.ThreadPoolExecutor(WORKERS) as ex:
    rows = {}
    for part in ex.map(bag_cell, split(box, 6)):
        for r in part: rows[r["identificatie"]] = r
    (out / f"{name}-bag.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows.values()))
    print(name, "addresses", len(rows), round(time.time()-t0), "s"); print(next(iter(rows.values())))
    seen = {}
    for part in ex.map(tile, tiles(box)):
        for p in part: seen[json.dumps(p, sort_keys=True)] = p
    (out / f"{name}-panden.jsonl").write_text("".join(json.dumps(p) + "\n" for p in seen.values()))
    print(name, "buildings", len({p["pand"] for p in seen.values()}), "records", len(seen), round(time.time()-t0), "s"); print(sorted({k for p in seen.values() for k in p}))
