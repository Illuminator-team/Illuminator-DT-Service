"""A postcode only gets the values of its own network operator."""

import contextlib
import hashlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "region-data"))

from make_energy_file import Row, number, row_of  # noqa: E402
from update_alkmaar_energy import main as update  # noqa: E402
from set_alkmaar_values import main as fill_map  # noqa: E402
from set_alkmaar_values import values  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "policy-tool-frontend" / "data"


class RowOfTest(unittest.TestCase):  # noqa: D101
    def test_own_operator_and_narrowest_range(self):
        def row(first, last, operator):
            return Row(number(first), number(last), operator, 10, 1000.0, 0.0)

        wide = row("2614MH", "2625EB", "Westland")
        range_, single = row("2624AA", "2624AF", "Stedin"), row("2624AB", "2624AB", "Stedin")
        codes = {"2624AA": "Stedin", "2624AB": "Stedin", "2624ZZ": "Stedin", "2614PA": "Westland"}
        self.assertEqual(
            row_of([wide, range_, single], codes, codes),
            {"2624AA": range_, "2624AB": single, "2624ZZ": None, "2614PA": wide},
        )


class AlkmaarValuesTest(unittest.TestCase):
    @staticmethod
    def address(numid, gas, connections, weight="10", power="2000"):
        return {
            "numid": numid, "p6_gasm3_2023": gas, "gas_ean_count": connections,
            "p6_gas_aansluitingen_2023": weight, "p6_kwh_2023": power, "p6_kwh_productie_2023": "100",
        }  # fmt: skip

    def test_addresses_without_gas_do_not_lower_the_average(self):
        self.assertEqual(
            values([self.address("1", "1200", "1"), self.address("2", "0", "0")]), (1200.0, 2000.0, 100.0)
        )

    def test_no_connection_is_zero_and_no_published_value_is_empty(self):
        self.assertEqual(values([self.address("1", "0", "0")])[0], 0)
        self.assertIsNone(values([self.address("1", "0", "1")])[0])
        self.assertEqual(values([self.address("1", "0", "1", power="0")]), (None, None, None))

    def test_an_address_of_two_operators_counts_once(self):
        rows = [self.address("1", "1000", "1", "30"), self.address("1", "2000", "1", "10"), self.address("2", "500", "1")]
        self.assertEqual(values(rows)[0], 875.0)

    def test_the_script_fills_the_map(self):
        # Invented addresses, with the columns that the script reads.
        columns = ("numid", "postcode", "gas_ean_count", "p6_gasm3_2023", "p6_gas_aansluitingen_2023", "p6_kwh_2023", "p6_kwh_productie_2023")
        rows = [
            ("1", "1000 AA", "1", "1200", "10", "2000", "100"),
            ("2", "1000 AA", "3", "800", "10", "2000", "100"),
            ("3", "1000 AA", "0", "0", "0", "2000", "100"),
            ("4", "1000 AB", "0", "0", "0", "3000", "0"),
            ("5", "1000 AC", "1", "0", "0", "0", "0"),
        ]
        line = '{ "type": "Feature", "properties": { "postcode6": "%s", "p6_gasm3_2023": 1, "p6_kwh_2023": 2, "p6_kwh_productie_2023": 3 }, "geometry": null }'
        with tempfile.TemporaryDirectory() as folder:
            source, target = Path(folder) / "energy.csv", Path(folder) / "map.geojson"
            source.write_text("\n".join(";".join(row) for row in (columns, *rows)) + "\n", encoding="utf-8")
            target.write_text(
                '{ "type": "FeatureCollection", "features": [\n' + ",\n".join(line % p for p in ("1000AA", "1000AB", "1000AC")) + "\n] }\n"
            )
            with contextlib.redirect_stdout(io.StringIO()):
                fill_map(str(source), str(target))
            found = [f["properties"] for f in json.loads(target.read_text())["features"]]
        self.assertEqual(
            [tuple(p.values()) for p in found],
            [("1000AA", 900.0, 2000.0, 100.0), ("1000AB", 0.0, 3000.0, 0.0), ("1000AC", None, None, None)],
        )

    def test_the_map_of_alkmaar_did_not_change(self):
        # The source is no longer in the repository, so its values are fixed by their checksum.
        features = json.loads((DATA / "alkmaar_energy_map.geojson").read_text())["features"]
        values_ = sorted((p["postcode6"], p["p6_gasm3_2023"], p["p6_kwh_2023"], p["p6_kwh_productie_2023"]) for p in (f["properties"] for f in features))
        self.assertEqual(hashlib.sha256(json.dumps(values_).encode()).hexdigest(), "2f4f0f1bbfcfa6bc2656d155dd78bee85a43e42e8e0243f1fdebefb9c590b172")


class UpdateTest(unittest.TestCase):
    """Invented addresses and rows: a single postcode, a range of two, and a postcode whose row is gone."""

    COLUMNS = ("numid", "postcode", "gebruiksdoelen", "netbeheerder", "gas_ean_count", "p6_gasm3_2023", "p6_gas_aansluitingen_2023", "p6_kwh_2023", "p6_kwh_productie_2023")

    def run_update(self, folder, count):
        folder = Path(folder)
        rows = [(f"{pc}{i:02}", pc, "woonfunctie", "liander", "1", "1000", "12", "2000", "0") for pc in ("1811AA", "1811AB", "1811AC", "1811AE") for i in range(12)]
        rows += [(f"1811AD{i}", "1811AD", "woonfunctie", "liander", "0", "0", "0", "2000", "0") for i in range(3)]
        (folder / "old.csv").write_text("\n".join(";".join(r) for r in (self.COLUMNS, *rows)) + "\n")

        def liander(name, column, *found):
            head = ("AANSLUITINGEN_AANTAL", "POSTCODE", "POSTCODE_EIND", "PRODUCTSOORT", column)
            (folder / name).write_text("\n".join('"' + "\t".join(r) + '"' for r in (head, *found)) + "\n")

        liander("use.csv", "SJA GEMIDDELD", (count, "1811AA", "1811AA", "GAS", "900.0"), ("20", "1811AB", "1811AD", "GAS", "800.0"), ("51", "1811AA", "1811AE", "ELK", "2500.0"))
        liander("feed.csv", "SJI GEMIDDELD", ("51", "1811AA", "1811AE", "ELK", "0.0"))
        (folder / "stedin.csv").write_text("POSTCODE_VAN;POSTCODE_TOT;PRODUCTSOORT;AANSLUITINGEN_AANTAL;FYSIEKE_STATUS_PERC;SJA_GEMIDDELD;SJI_GEMIDDELD\n")
        line = '{ "type": "Feature", "properties": { "postcode6": "%s", "p6_gasm3_2023": 1, "p6_kwh_2023": 2, "p6_kwh_productie_2023": 3 }, "geometry": null }'
        (folder / "map.geojson").write_text('{ "type": "FeatureCollection", "features": [\n' + ",\n".join(line % f"1811A{x}" for x in "ABCDE") + "\n] }\n")
        files = [str(folder / name) for name in ("old.csv", "use.csv", "feed.csv", "stedin.csv", "map.geojson", "new.csv", "rows.json")]
        with contextlib.redirect_stdout(io.StringIO()):
            update(*files, "invented-1")
        found = [tuple(f["properties"].values()) for f in json.loads((folder / "map.geojson").read_text())["features"]]
        return found, json.loads((folder / "rows.json").read_text())

    def test_values_and_marks(self):
        with tempfile.TemporaryDirectory() as folder:
            found, rows = self.run_update(folder, "12")
        self.assertEqual(
            found,
            [("1811AA", 900.0, 2500.0, 0.0), ("1811AB", 800.0, 2500.0, 0.0), ("1811AC", 800.0, 2500.0, 0.0), ("1811AD", 0.0, 2500.0, 0.0), ("1811AE", None, 2500.0, 0.0)],
        )
        self.assertEqual(rows["package_version"], "invented-1")
        self.assertEqual(rows["postcodes"]["1811AA"]["gas"], ["1811AA", "1811AA", 12])
        self.assertEqual(rows["postcodes"]["1811AB"]["gas"], ["1811AB", "1811AD", 20])
        self.assertNotIn("gas", rows["postcodes"]["1811AD"])

    def test_it_stops_when_connections_get_lost(self):
        with tempfile.TemporaryDirectory() as folder, self.assertRaisesRegex(SystemExit, "total of connections"):
            self.run_update(folder, "30")


if __name__ == "__main__":
    unittest.main()
