"""The layer-size check reads GeoServer's answers and fails near the feature limit (no network)."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import smoke_layer_sizes as sizes  # noqa: E402

CAPABILITIES = b"""<?xml version="1.0"?>
<wfs:WFS_Capabilities xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns="http://www.opengis.net/wfs/2.0">
  <FeatureTypeList>
    <FeatureType xmlns:rdp="http://rdp"><Name>rdp:grid_lines</Name><Title>Grid lines</Title></FeatureType>
    <FeatureType xmlns:rdp="http://rdp"><Name>rdp:public_wind_turbines</Name></FeatureType>
  </FeatureTypeList>
</wfs:WFS_Capabilities>"""


def hits(value: str) -> bytes:
    return (f'<wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs/2.0" '
            f'numberMatched="{value}" numberReturned="0"/>').encode()


class LayerSizeTests(unittest.TestCase):
    def test_reads_layer_names(self):
        self.assertEqual(sizes.layer_names(CAPABILITIES), ["rdp:grid_lines", "rdp:public_wind_turbines"])

    def test_reads_number_matched(self):
        self.assertEqual(sizes.number_matched(hits("28057")), 28057)
        self.assertIsNone(sizes.number_matched(hits("unknown")))

    def test_below_the_limit_passes(self):
        self.assertEqual(sizes.problems({"rdp:grid_lines": 39_999}, 40_000), [])

    def test_at_the_limit_fails_and_names_the_layer(self):
        found = sizes.problems({"rdp:grid_lines": 40_000, "rdp:public_wind_turbines": 4}, 40_000)
        self.assertEqual(len(found), 1)
        self.assertIn("rdp:grid_lines", found[0])

    def test_missing_count_fails(self):
        found = sizes.problems({"rdp:grid_lines": None}, 40_000)
        self.assertIn("rdp:grid_lines", found[0])


if __name__ == "__main__":
    unittest.main()
