"""Checks SCENARIO_MAX_VIEW on the deployed congestion image, with its invented test data.

The live server releases only the lowest view; this shows that every cap refuses what is above it.
"""

from __future__ import annotations

import re
import subprocess
from pathlib import Path

COMPOSE = Path(__file__).resolve().parents[1] / "docker-compose.yml"
VIEWS = ("added_load", "metrics", "full")

# Runs inside the container, so no port is opened. Prints one HTTP status per view.
PROBE = """
import json, time, urllib.error, urllib.request
base = "http://127.0.0.1:8080"
for attempt in range(60):
    try:
        urllib.request.urlopen(base + "/ready", timeout=3)
        break
    except OSError:
        time.sleep(1)
for view in ("added_load", "metrics", "full"):
    body = {"postcodes": ["9999XC"], "electrified_fraction": 0.5, "view": view}
    request = urllib.request.Request(
        base + "/scenarios/electrification", json.dumps(body).encode(),
        {"Content-Type": "application/json"})
    try:
        print(urllib.request.urlopen(request, timeout=30).status)
    except urllib.error.HTTPError as error:
        print(error.code)
"""


def docker(*arguments: str) -> str:
    return subprocess.run(
        ["docker", *arguments], check=True, capture_output=True, text=True, timeout=300
    ).stdout.strip()


def statuses(image: str, cap: str) -> list[int]:
    container = docker(
        "run", "--detach", "--rm", "--network", "none", "--memory", "512m",
        "--env", "CONGESTION_ADAPTER_MODE=fixture", "--env", f"SCENARIO_MAX_VIEW={cap}", image,
    )
    try:
        return [int(line) for line in docker("exec", container, "python", "-c", PROBE).split()]
    finally:
        docker("stop", "--time", "2", container)


def main() -> None:
    image = re.search(
        r"image: (ghcr\.io/jortgroen/congestion-backend@sha256:[0-9a-f]{64})", COMPOSE.read_text()
    ).group(1)
    for index, cap in enumerate(VIEWS):
        expected = [200 if i <= index else 403 for i in range(len(VIEWS))]
        actual = statuses(image, cap)
        if actual != expected:
            raise SystemExit(f"Cap {cap}: expected {expected}, got {actual}")
        print(f"Cap {cap}: {actual}")


if __name__ == "__main__":
    main()
