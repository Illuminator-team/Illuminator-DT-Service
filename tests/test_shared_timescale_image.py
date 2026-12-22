"""timescale and timescale-guard must run the same locally built image.

The image is built from ./images/timescaledb and named after the Compose project. A service
that uses it without a `build:` makes Compose try to pull it from a registry, and
`docker compose pull --ignore-buildable` in the deploy runbook skips only services with a build.

Reads the compose text directly: the CI test step installs no YAML parser.
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BUILD = "./images/timescaledb"


def service_block(compose: str, service: str) -> str:
    start = re.search(rf"^  {re.escape(service)}:\n", compose, re.MULTILINE)
    if start is None:
        raise AssertionError(f"service {service} is missing")
    rest = compose[start.end():]
    end = re.search(r"^  \S", rest, re.MULTILINE)
    return rest[: end.start()] if end else rest


def service_line(block: str, key: str) -> str:
    match = re.search(rf"^    {key}:\s*(.+?)\s*$", block, re.MULTILINE)
    if match is None:
        raise AssertionError(f"{key} is missing")
    return match.group(1)


class SharedTimescaleImageTest(unittest.TestCase):
    def setUp(self):
        compose = (ROOT / "docker-compose.yml").read_text(encoding="utf-8")
        self.timescale = service_block(compose, "timescale")
        self.guard = service_block(compose, "timescale-guard")

    def test_guard_uses_the_timescale_image(self):
        self.assertEqual(service_line(self.timescale, "image"),
                         "&timescale-image ${COMPOSE_PROJECT_NAME}-timescaledb-ha")
        self.assertEqual(service_line(self.guard, "image"), "*timescale-image")

    def test_both_services_build_it_locally(self):
        self.assertEqual(service_line(self.timescale, "build"), BUILD)
        self.assertEqual(service_line(self.guard, "build"), BUILD)


if __name__ == "__main__":
    unittest.main()
