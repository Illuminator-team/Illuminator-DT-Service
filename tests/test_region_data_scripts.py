"""A postcode only gets the values of its own network operator."""

import collections
import csv
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "region-data"))

from make_energy_file import Row, number, row_of  # noqa: E402
from set_alkmaar_values import values  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "policy-tool-frontend" / "data"
SOURCE = ROOT / "source-data" / "alkmaar-vng" / "data"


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

    def test_the_map_has_the_values_of_the_source(self):
        rows = collections.defaultdict(list)
        with open(SOURCE / "energiedata-match-gemeentecode=[GM0361].csv", encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f, delimiter=";"):
                rows[row["postcode"].replace(" ", "")].append(row)
        features = json.loads((DATA / "alkmaar_energy_map.geojson").read_text())["features"]
        for p in (f["properties"] for f in features):
            shown = (p["p6_gasm3_2023"], p["p6_kwh_2023"], p["p6_kwh_productie_2023"])
            self.assertEqual(shown, values(rows[p["postcode6"]]), p["postcode6"])


if __name__ == "__main__":
    unittest.main()
