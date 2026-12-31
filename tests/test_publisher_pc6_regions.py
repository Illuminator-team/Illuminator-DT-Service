"""An error in the Delft layer must not hold up the other layers, and must be retried."""

import os
import re
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "layer-publisher"))

try:
    with mock.patch.dict(
        os.environ,
        {
            "PUBLISHER_MANIFEST_PATH": str(ROOT / "layer-publisher/layer-manifest.json"),
            **dict.fromkeys(
                re.findall(r'required_env\("(\w+)"\)', (ROOT / "layer-publisher/main.py").read_text()),
                "test",
            ),
            "GEOSERVER_DB_USER": "test_reader",
        },
    ):
        import main as publisher
except ImportError:  # needs layer-publisher/requirements.txt (installed in CI)
    publisher = None


@unittest.skipIf(publisher is None, "the publisher's requirements are not installed")
class PublishPc6Test(unittest.TestCase):  # noqa: D101
    def setUp(self):
        self.publish_source = publisher.publish_pc6_source
        self.failing = set()
        self.published = []
        self.signature = (1, 1)

        def publish(path, config):
            if config["table"] in self.failing:
                raise RuntimeError("broken source")
            self.published.append(config["table"])

        for patch in (
            mock.patch.object(publisher, "publish_pc6_source", publish),
            mock.patch.object(publisher, "source_signature", lambda path: self.signature),
            mock.patch.dict(publisher.PC6_PUBLISHED, clear=True),
        ):
            patch.start()
            self.addCleanup(patch.stop)
        self.alkmaar, self.delft = (config["table"] for _, config in publisher.PC6_SOURCES)

    def test_delft_error_is_logged_and_retried(self):
        self.failing = {self.delft}
        with self.assertLogs(publisher.LOGGER, "ERROR"):
            publisher.publish_pc6()
        self.assertEqual(self.published, [self.alkmaar])
        self.failing = set()
        publisher.publish_pc6()
        self.assertEqual(self.published, [self.alkmaar, self.delft])

    def test_reader_can_read_a_new_table_before_it_is_published(self):
        order = []
        steps = {
            "load_pc6_records": [], "grant_reader_tables": None, "ensure_feature_type": None,
            "sync_pc6_records": {"total": 0, "changed": 0, "deleted": 0},
        }  # fmt: skip
        for name, result in steps.items():
            def step(*_, name=name, result=result):
                order.append(name)
                return result

            patch = mock.patch.object(publisher, name, step)
            patch.start()
            self.addCleanup(patch.stop)
        self.publish_source(*publisher.PC6_SOURCES[1])
        self.assertEqual(
            order, ["load_pc6_records", "sync_pc6_records", "grant_reader_tables", "ensure_feature_type"]
        )

    def test_alkmaar_error_still_stops(self):
        self.failing = {self.alkmaar}
        with self.assertRaises(RuntimeError):
            publisher.publish_pc6()

    def test_only_changed_sources_are_published_again(self):
        publisher.publish_pc6()
        publisher.publish_pc6()
        self.assertEqual(self.published, [self.alkmaar, self.delft])
        self.signature = (2, 2)
        publisher.publish_pc6()
        self.assertEqual(len(self.published), 4)


if __name__ == "__main__":
    unittest.main()
