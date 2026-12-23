"""Make the map of the current heating method of homes, per CBS neighbourhood (buurt).

usage: make_heating_map.py CBS.xlsx MUNICIPALITY_CODE OUT.geojson WEST SOUTH EAST NORTH

CBS.xlsx is "Hoofdverwarmingsinstallaties woningen, 2025":
https://www.cbs.nl/nl-nl/maatwerk/2026/30/hoofdverwarmingsinstallaties-woningen-2025
A value that CBS does not publish ('.') stays empty (null).
"""
import json, re, sys, urllib.parse, urllib.request, zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
BORDERS = "https://service.pdok.nl/cbs/wijkenbuurten/2025/wfs/v1_0"
# property: the columns of table 2 that it sums
METHODS = {
    "gas_boiler": ("Individuele CV",),
    "block_heating": ("Blok- verwarming",),
    "district_heating": ("Stadsverwarming met hoog gasverbruik", "Stadsverwarming met laag gasverbruik",
                         "Stadsverwarming zonder gasverbruik"),
    "electric": ("Hoofdzakelijk elektrisch verwarmd met hoog gasverbruik",
                 "Hoofdzakelijk elektrisch verwarmd met laag gasverbruik",
                 "Hoofdzakelijk elektrisch verwarmd zonder gasverbruik"),
    "unknown": ("Type installaties onbekend",),
}

def table(path, name):
    """Rows of one sheet as dicts, with the column names of its header row."""
    book = zipfile.ZipFile(path)
    texts = ["".join(t.text or "" for t in s.iter(f"{{{NS['m']}}}t")) for s in ET.fromstring(book.read("xl/sharedStrings.xml"))]
    names = [s.get("name") for s in ET.fromstring(book.read("xl/workbook.xml")).iter(f"{{{NS['m']}}}sheet")]
    sheet, header = ET.fromstring(book.read(f"xl/worksheets/sheet{names.index(name) + 1}.xml")), None
    for row in sheet.iter(f"{{{NS['m']}}}row"):
        cells = {}
        for c in row:
            v = c.find("m:v", NS)
            if v is not None:
                cells[re.match("[A-Z]+", c.get("r"))[0]] = texts[int(v.text)] if c.get("t") == "s" else v.text
        if header:
            yield {title: cells.get(column, "") for column, title in header.items()}
        elif "Regio" in cells.values():
            header = {column: " ".join(title.split()) for column, title in cells.items()}

def share(row, columns):
    values = [row[c].replace(",", ".") for c in columns]
    # An empty cell means none; a dot means not published.
    return None if "." in values else sum(int(float(v or 0)) for v in values)

def main(path, municipality, out, *box):
    rows = {r["Regio"]: r for r in table(path, "Tabel 2") if r["RegioType"] == "Buurt"}
    w, s, e, n = box
    query = dict(service="WFS", version="2.0.0", request="GetFeature", typeNames="wijkenbuurten:buurten", outputFormat="application/json",
                 srsName="EPSG:4326", count=1000, bbox=f"{w},{s},{e},{n},urn:ogc:def:crs:OGC:1.3:CRS84")
    with urllib.request.urlopen(BORDERS + "?" + urllib.parse.urlencode(query), timeout=60) as r:
        borders = [f for f in json.load(r)["features"] if f["properties"]["gemeentecode"] == municipality and f["properties"]["water"] == "NEE"]
    def rounded(c):
        return [round(c[0], 5), round(c[1], 5)] if isinstance(c[0], (int, float)) else [rounded(x) for x in c]
    features = []
    for f in sorted(borders, key=lambda f: f["properties"]["buurtcode"]):
        code = f["properties"]["buurtcode"]
        shares = {name: share(rows[code], columns) for name, columns in METHODS.items()}
        features.append({"type": "Feature", "properties": {"buurt_code": code, "buurt_name": f["properties"]["buurtnaam"], **shares},
                         "geometry": {"type": f["geometry"]["type"], "coordinates": rounded(f["geometry"]["coordinates"])}})
    Path(out).write_text(json.dumps({"type": "FeatureCollection", "features": features}, separators=(",", ":"), ensure_ascii=False))
    print(out, len(features), "neighbourhoods,", sum(f["properties"]["gas_boiler"] is None for f in features), "without figures,", Path(out).stat().st_size, "bytes")

if __name__ == "__main__":
    main(*sys.argv[1:])
