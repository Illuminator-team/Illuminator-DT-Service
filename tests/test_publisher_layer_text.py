"""Every layer names its source, period and licence, and only layers of the manifest are in OGC API Features."""

import copy
import json
import os
import re
import sys
import unittest
from pathlib import Path
from unittest import mock
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "layer-publisher"))

from layer_text import NO_LICENCE, layer_abstract  # noqa: E402

MANIFEST = json.loads((ROOT / "layer-publisher/layer-manifest.json").read_text())

try:
    with mock.patch.dict(
        os.environ,
        {
            "PUBLISHER_MANIFEST_PATH": str(ROOT / "layer-publisher/layer-manifest.json"),
            **dict.fromkeys(
                re.findall(r'required_env\("(\w+)"\)', (ROOT / "layer-publisher/main.py").read_text()), "test"
            ),
            "GEOSERVER_DB_USER": "test_reader",
        },
    ):
        import main as publisher
except ImportError:  # needs layer-publisher/requirements.txt (installed in CI)
    publisher = None


class LayerTextTest(unittest.TestCase):  # noqa: D101
    def test_every_layer_has_source_period_and_licence(self):
        for layer in MANIFEST["layers"]:
            with self.subTest(layer["geoserver_layer"]):
                self.assertEqual(set(layer["origin"]), {"period", "credit", "licence"})
                self.assertTrue(layer["origin"]["period"] and layer["origin"]["credit"].endswith("."))
                text = layer_abstract(layer)
                self.assertIn(layer["description"], text)
                self.assertNotIn("None", text)
                self.assertEqual(layer["origin"]["licence"] is None, NO_LICENCE in text)

    def test_image_ships_the_module(self):
        self.assertIn(" layer_text.py ", (ROOT / "layer-publisher/Dockerfile").read_text())


class FakeGeoServer:
    """Keeps JSON documents by path; a PUT of XML is stored as its fields."""

    def __init__(self, documents):
        self.documents, self.puts = documents, []

    def __call__(self, method, path, **kwargs):
        response = mock.Mock(status_code=200)
        if method == "GET":
            response.json.return_value = copy.deepcopy(self.documents[path.removesuffix(".json")])
        else:
            self.puts.append(path)
            if "json" in kwargs:
                self.documents[path] = kwargs["json"]
            else:
                for field in ElementTree.fromstring(kwargs["data"]):
                    value = {"string": [s.text for s in field]} if len(field) else field.text
                    self.documents[path]["featureType"][field.tag] = value
        return response


@unittest.skipIf(publisher is None, "the publisher's requirements are not installed")
class PublisherSettingsTest(unittest.TestCase):  # noqa: D101
    def serve(self, documents):
        server = FakeGeoServer(documents)
        patch = mock.patch.object(publisher, "geoserver_request", server)
        patch.start()
        self.addCleanup(patch.stop)
        return server

    def test_settings_keep_what_someone_else_set(self):
        wfs = {"wfs": {"serviceLevel": "COMPLETE", "maxFeatures": 1000000, "featureBounding": True, "metadata": {"entry": 1}}}
        server = self.serve({"services/wfs/settings": wfs, "settings": {"global": {"settings": {"numDecimals": 4}, "x": 1}}})
        for _ in range(2):
            publisher.ensure_wfs_settings()
            publisher.ensure_forwarded_links()
        self.assertEqual(server.puts, ["services/wfs/settings", "settings"])  # the second time changes nothing
        saved = server.documents["services/wfs/settings"]["wfs"]
        self.assertEqual((saved["serviceLevel"], saved["maxFeatures"]), ("BASIC", 50000))
        self.assertEqual((saved["featureBounding"], saved["metadata"]), (True, {"entry": 1}))
        self.assertEqual(server.documents["settings"]["global"]["x"], 1)
        self.assertEqual(server.documents["settings"]["global"]["settings"]["numDecimals"], 4)

    def test_a_layer_gets_its_text_and_an_unknown_layer_leaves_features(self):
        base = f"workspaces/{publisher.WORKSPACE}/datastores/{publisher.DATASTORE}/featuretypes/"
        names = ("grid_lines", publisher.SOLAR_LAYER)
        server = self.serve({base + name: {"featureType": {"name": name}} for name in names})
        for _ in range(2):
            for name in names:
                publisher.ensure_layer_text(name)
        self.assertEqual(server.puts, [base + name for name in names])
        self.assertIn("Liander", server.documents[base + "grid_lines"]["featureType"]["abstract"])
        self.assertNotIn("disabledServices", server.documents[base + "grid_lines"]["featureType"])
        self.assertEqual(server.documents[base + publisher.SOLAR_LAYER]["featureType"]["disabledServices"], {"string": ["Features"]})


if __name__ == "__main__":
    unittest.main()
