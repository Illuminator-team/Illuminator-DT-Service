"""This repository is public: no data with a row per address, and no large data file that nobody looked at."""

import re
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_TYPES = {".csv", ".tsv", ".txt", ".json", ".geojson", ".ndjson", ".jsonl", ".xml", ".sql"}
PACKED = {".zip", ".7z", ".tar", ".tgz", ".parquet", ".xlsx", ".xls", ".gpkg", ".sqlite", ".db"}
# A house number as a field: "huisnummer": in JSON, or a column in the first line of a table.
FIELD = re.compile(r'"(huisnummer|house_?number|numid)"\s*:', re.IGNORECASE)
COLUMN = re.compile(r'(^|[;,\t|])"?(huisnummer|house_?number|numid)"?([;,\t|]|$)', re.IGNORECASE)
LIMIT = 1_000_000
LARGE = {"policy-tool-frontend/data/alkmaar_energy_map.geojson"}  # one feature per postcode, with its border
IGNORED = {".git", "node_modules", "geo", "illuminator-output"}  # not data, or files that a service writes


def problems(root: Path) -> list[str]:
    found = []
    for path in sorted(p for p in root.rglob("*") if p.is_file()):
        name = path.relative_to(root)
        if IGNORED & set(name.parts) or name.parts[0] == "source-data" and "data" in name.parts:
            continue  # the last one is ignored by Git
        if path.suffix.lower() in PACKED:
            found.append(f"{name}: packed data cannot be checked")
        if path.suffix.lower() not in DATA_TYPES:
            continue
        if path.stat().st_size > LIMIT and name.as_posix() not in LARGE:
            found.append(f"{name}: larger than {LIMIT} bytes")
        text = path.read_text(encoding="utf-8", errors="replace")
        if FIELD.search(text) or COLUMN.search(text.split("\n", 1)[0]):
            found.append(f"{name}: has a house number per row")
    return found


class NoAddressDataTest(unittest.TestCase):  # noqa: D101
    def test_the_repository_has_none(self):
        self.assertEqual(problems(ROOT), [])

    def test_the_check_finds_them(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "a.csv").write_text("numid;postcode;huisnummer\n1;1000AA;1\n")
            (root / "b.json").write_text('[{"postcode": "1000AA", "huisnummer": 1}]')
            (root / "c.geojson").write_text(" " * (LIMIT + 1))
            (root / "d.zip").write_bytes(b"PK")
            (root / "fine.json").write_text('{"source": "CBS postcode and huisnummer", "1000AA": 3}')
            self.assertEqual([p.split(":")[0] for p in problems(root)], ["a.csv", "b.json", "c.geojson", "d.zip"])


if __name__ == "__main__":
    unittest.main()
