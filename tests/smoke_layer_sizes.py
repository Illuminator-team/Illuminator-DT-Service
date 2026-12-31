"""Fail when a published WFS layer comes near GeoServer's feature limit.

GeoServer answers at most maxFeatures (50,000) features per request. A layer that grows past it is
cut off without an error, and the map then silently misses features. This check asks every layer
in the rdp workspace for its count (resultType=hits) and fails at 40,000, naming the layer.

usage: python tests/smoke_layer_sizes.py --base-url http://127.0.0.1:18080
       python tests/smoke_layer_sizes.py --base-url https://reformers01.ewi.tudelft.nl
"""

from __future__ import annotations

import argparse
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

DEFAULT_LIMIT = 40_000
WFS_PATH = "/geoserver/rdp/ows"
WFS_NS = "{http://www.opengis.net/wfs/2.0}"


def layer_names(capabilities: bytes) -> list[str]:
    """The feature type names in a WFS 2.0 GetCapabilities answer."""
    root = ET.fromstring(capabilities)
    names = []
    for feature_type in root.iter(f"{WFS_NS}FeatureType"):
        name = feature_type.find(f"{WFS_NS}Name")
        if name is not None and name.text and name.text.strip():
            names.append(name.text.strip())
    return sorted(names)


def number_matched(hits: bytes) -> int | None:
    """numberMatched of a resultType=hits answer; None when GeoServer gives no number."""
    value = ET.fromstring(hits).attrib.get("numberMatched", "")
    return int(value) if value.isdigit() else None


def problems(counts: dict[str, int | None], limit: int) -> list[str]:
    found = []
    for name, count in sorted(counts.items()):
        if count is None:
            found.append(f"{name}: GeoServer gave no feature count")
        elif count >= limit:
            found.append(
                f"{name}: {count:,} features, at or above {limit:,}; raise maxFeatures or split the layer"
            )
    return found


def _get(base_url: str, host_header: str | None, params: dict[str, str], timeout: int) -> bytes:
    url = f"{base_url}{WFS_PATH}?{urllib.parse.urlencode(params)}"
    headers = {"User-Agent": "rdp-layer-size-check/1.0"}
    if host_header:
        headers["Host"] = host_header
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=timeout) as response:
        return response.read()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--base-url", default="http://127.0.0.1")
    parser.add_argument("--host-header", default=None)
    parser.add_argument("--limit", type=int, default=DEFAULT_LIMIT)
    parser.add_argument("--timeout", type=int, default=120)
    args = parser.parse_args()
    base = args.base_url.rstrip("/")

    capabilities = _get(base, args.host_header,
                        {"service": "WFS", "version": "2.0.0", "request": "GetCapabilities"}, args.timeout)
    names = layer_names(capabilities)
    if not names:
        print("No WFS layers found in the rdp workspace", file=sys.stderr)
        return 1
    counts: dict[str, int | None] = {}
    for name in names:
        hits = _get(base, args.host_header, {
            "service": "WFS", "version": "2.0.0", "request": "GetFeature",
            "typeNames": name, "resultType": "hits",
        }, args.timeout)
        counts[name] = number_matched(hits)
        shown = "?" if counts[name] is None else f"{counts[name]:,}"
        print(f"{shown:>10}  {name}")
    found = problems(counts, args.limit)
    for problem in found:
        print(f"layer-size error: {problem}", file=sys.stderr)
    if not found:
        print(f"All {len(names)} layers are below {args.limit:,} features.")
    return 1 if found else 0


if __name__ == "__main__":
    raise SystemExit(main())
