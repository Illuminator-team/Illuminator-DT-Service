"""Fetch the BAG addresses of an area from PDOK.

usage: fetch_bag.py OUT.jsonl WEST SOUTH EAST NORTH   (WGS84 box)
"""
import concurrent.futures as cf, json, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path

BAG = "https://service.pdok.nl/lv/bag/wfs/v2_0"
WORKERS, PAGE = 4, 1000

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

out, box = Path(sys.argv[1]), tuple(map(float, sys.argv[2:6]))
with cf.ThreadPoolExecutor(WORKERS) as ex:
    rows = {}
    for part in ex.map(bag_cell, split(box, 6)):
        for r in part: rows[r["identificatie"]] = r
    out.write_text("".join(json.dumps(r) + "\n" for r in rows.values()))
    print(out, "addresses", len(rows))
