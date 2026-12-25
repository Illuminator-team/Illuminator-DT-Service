"""Make the list of CBS neighbourhoods (buurten) with their postcodes, for the congestion view.

usage: make_neighbourhoods.py CBS.zip MUNICIPALITY_CODE OUT.json [OLDER_CBS.zip]

CBS.zip is "Buurt, wijk en gemeente 2026 voor postcode huisnummer" (state of 1 August 2026):
https://www.cbs.nl/nl-nl/maatwerk/2026/38/buurt-wijk-en-gemeente-2026-voor-postcode-huisnummer
A postcode in several neighbourhoods belongs to the one with most of its house numbers, as CBS does.
The older edition only adds postcodes that no longer exist but are still in the energy data (2024 edition used).
"""

import collections
import io
import json
import re
import sys
import zipfile


def rows(archive, start):
    name = next(n for n in archive.namelist() if n.startswith(start) and n.endswith(".csv"))
    with archive.open(name) as raw:
        lines = io.TextIOWrapper(raw, "utf-8-sig")
        next(lines)
        for line in lines:
            yield re.split("[;,]", line.strip()) if start == "pc6hnr" else line.strip().split(";")


def houses(archive, municipality):
    counts = collections.defaultdict(collections.Counter)
    for postcode, _, neighbourhood, _, code in rows(archive, "pc6hnr"):
        if code == municipality:
            counts[postcode][neighbourhood] += 1
    return counts


def main(source, municipality, out, older=None):
    archive = zipfile.ZipFile(source)
    names = {code: name for code, name in rows(archive, "buurt")}
    counts = houses(archive, municipality)
    if older:
        for postcode, found in houses(zipfile.ZipFile(older), municipality).items():
            if postcode not in counts and set(found) <= set(names):
                counts[postcode] = found
    groups = collections.defaultdict(list)
    for postcode, found in sorted(counts.items()):
        groups[min(found, key=lambda code: (-found[code], code))].append(postcode)
    result = {
        "source": "CBS, Buurt, wijk en gemeente 2026 voor postcode huisnummer",
        "neighbourhoods": [
            {"id": f"BU{code}", "name": names[code], "postcodes": groups[code]} for code in sorted(groups)
        ],
    }
    with open(out, "w", encoding="utf-8") as file:
        json.dump(result, file, ensure_ascii=False, separators=(",", ":"))
    split = sum(len(found) > 1 for found in counts.values())
    print(f"{len(groups)} neighbourhoods, {len(counts)} postcodes, {split} in several neighbourhoods")


if __name__ == "__main__":
    main(*sys.argv[1:])
