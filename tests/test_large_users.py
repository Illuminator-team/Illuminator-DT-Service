"""Large use is the rest after the small connections of the same neighbourhood."""

import collections
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "region-data"))

from make_large_users import large, number, small  # noqa: E402


class LargeUsersTest(unittest.TestCase):  # noqa: D101
    def test_a_range_is_spread_by_addresses(self):
        places = {
            "1811AA": collections.Counter(BU1=3), "1811AB": collections.Counter(BU2=1), "1811AD": collections.Counter(BU2=9),
        }  # fmt: skip
        rows = [(number("1811AA"), number("1811AB"), 400.0), (number("1900AA"), number("1900AB"), 1000.0)]
        self.assertEqual(small(rows, places, {"BU1", "BU2"}), {"BU1": 300.0, "BU2": 100.0})

    def test_a_small_rest_is_none_and_an_unpublished_total_stays_unknown(self):
        self.assertEqual(large(5_000_000, 1_000_000), 4_000_000)
        self.assertEqual(large(11_400_000, 10_000_000), 0)
        self.assertEqual(large(11_600_000, 10_000_000), 1_600_000)
        self.assertEqual(large(150_000, 100_000), 0)
        self.assertEqual(large(900_000, 1_000_000), 0)
        self.assertIsNone(large(None, 1_000_000))


if __name__ == "__main__":
    unittest.main()
