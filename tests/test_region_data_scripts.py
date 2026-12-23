"""A postcode only gets the values of its own network operator."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "region-data"))

from make_energy_file import Row, number, row_of  # noqa: E402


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


if __name__ == "__main__":
    unittest.main()
