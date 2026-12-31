import gzip
import json
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "policy-tool-backend"))

from transformer_baseline import BaselineUnavailable, TransformerBaselineStore  # noqa: E402
from profile_cache_init import _resolve_pv_capacity_output, source_identity  # noqa: E402


def baseline_document():
    count = 35040
    return {
        "schema_version": "transformer-profile-baseline-v1",
        "profile_year": 2023,
        "resolution": "PT15M",
        "start": "2022-12-31T23:00:00Z",
        "end": "2023-12-31T23:00:00Z",
        "timestamps": [f"2023-profile-{index}" for index in range(count)],
        "shapes": {
            "demand_kw_per_kwh": [0.001] * count,
            "pv_residential_kw_per_kwp": [0.2] * count,
            "pv_commercial_kw_per_kwp": [0.1] * count,
        },
        "sources": {
            "pc6": {
                "1483AA": {
                    "lv_mv": [{"transformer_id": "lv-1", "share": 0.75}],
                    "mv_hv": [{"transformer_id": "mv-1", "share": 1.0}],
                }
            },
            "cbs_buurt": {
                "BU03610302": {
                    "lv_mv": [{"transformer_id": "lv-1", "share": 0.25}],
                    "mv_hv": [{"transformer_id": "mv-1", "share": 1.0}],
                }
            },
        },
        "targets": {
            "lv_mv": {
                "lv-1": {
                    "transformer_name": "LV one",
                    "demand_annual_kwh": 1000.0,
                    "pv_residential_kwp": 20.0,
                    "pv_commercial_kwp": 10.0,
                    "datacompleetheid": 1,
                    "contributor_counts": {"consumption_pc6": 4, "pv_cbs_buurt": 2},
                }
            },
            "mv_hv": {
                "mv-1": {
                    "transformer_name": "MV one",
                    "demand_annual_kwh": 3000.0,
                    "pv_residential_kwp": 40.0,
                    "pv_commercial_kwp": 30.0,
                    "datacompleetheid": 1,
                    "contributor_counts": {"consumption_pc6": 12, "pv_cbs_buurt": 5},
                }
            },
        },
        "overall_datacompleetheid": 1,
        "source_models": [{"model": "consumption"}, {"model": "pv"}, {"model": "grid"}],
        "limitations": [{"code": "pv_weather_calendar_projected_to_2023"}],
        "cache_fingerprint": "fixture-cache",
    }


def write_baseline(path: Path) -> None:
    with gzip.open(path, "wt", encoding="utf-8") as handle:
        json.dump(baseline_document(), handle)


class TransformerBaselineTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.tmp_path = Path(directory.name)

    def test_baseline_returns_complete_connected_transformer_totals(self):
        path = self.tmp_path / "baseline.json.gz"
        write_baseline(path)

        response = TransformerBaselineStore(path).response_for("pc6", "1483aa")

        self.assertEqual(response["feature"]["source_feature_id"], "1483AA")
        self.assertEqual(response["profile"]["scope"], "complete_connected_transformer_baseline")
        self.assertEqual(response["profile"]["profile_year"], 2023)
        self.assertEqual(response["result"]["persistence"], "precomputed_baseline")
        lv_target = response["result"]["source_to_lv_mv"]["targets"][0]
        self.assertEqual(lv_target["selected_source_share"], 0.75)
        self.assertEqual(
            lv_target["contributor_counts"],
            {
                "consumption_pc6": 4,
                "pv_cbs_buurt": 2,
            },
        )
        self.assertEqual(len(lv_target["points"]), 35040)
        self.assertEqual(
            lv_target["points"][0],
            {
                "timestamp": "2023-profile-0",
                "demand_power_kw": 1.0,
                "production_power_kw": -5.0,
                "net_power_kw": -4.0,
            },
        )

    def test_baseline_returns_same_transformer_total_for_pv_selection(self):
        path = self.tmp_path / "baseline.json.gz"
        write_baseline(path)
        store = TransformerBaselineStore(path)

        pc6 = store.response_for("pc6", "1483AA")
        pv = store.response_for("cbs_buurt", "BU03610302")

        self.assertEqual(
            pc6["result"]["source_to_lv_mv"]["targets"][0]["points"],
            pv["result"]["source_to_lv_mv"]["targets"][0]["points"],
        )
        self.assertEqual(pv["result"]["source_to_lv_mv"]["targets"][0]["selected_source_share"], 0.25)

    def test_baseline_fails_closed_for_unmapped_source(self):
        path = self.tmp_path / "baseline.json.gz"
        write_baseline(path)

        with self.assertRaisesRegex(BaselineUnavailable, "No fixed-year transformer baseline"):
            TransformerBaselineStore(path).response_for("pc6", "9999ZZ")

    def test_source_identity_tracks_the_latest_pv_capacity_artifact(self):
        (self.tmp_path / "state.json").write_text(
            json.dumps(
                {
                    "dataset_id": "consumption-dataset",
                    "state_fingerprint": "consumption-state",
                    "source_cache_sha256": "consumption-cache",
                    "residential_pc6_profile_feature_count": 42,
                }
            ),
            encoding="utf-8",
        )

        class StubClient:
            def __init__(self, responses):
                self.responses = responses

            def json(self, method, path, **kwargs):
                assert method == "GET"
                return self.responses[path]

        grid = StubClient(
            {
                "/ready": {
                    "grid_data_version": "grid-data-v1",
                    "data_mode": "real_source",
                }
            }
        )
        pv = StubClient(
            {
                "/ready": {"model_version": "0.3.0", "config_fingerprint": "config-v1"},
                "/metadata": {
                    "release_commit": "release-v1",
                    "container_image": "image-v1",
                    "links": {"latest_output": "/outputs/capacity-v2"},
                },
                "/outputs/capacity-v2": {
                    "output_id": "capacity-v2",
                    "sha256": "artifact-v2",
                },
            }
        )

        identity = source_identity(self.tmp_path, grid, pv)

        self.assertEqual(identity["pv"]["capacity_output_id"], "capacity-v2")
        self.assertEqual(identity["pv"]["capacity_artifact_sha256"], "artifact-v2")
        # A change in how the baseline is built must invalidate a ready cache.
        self.assertEqual(
            identity["method"],
            {
                "baseline_method_version": 2,
                "pv_partial_upstream_coverage": "report_assigned_part",
            },
        )

    def test_missing_latest_pv_output_uses_the_standard_capacity_run(self):
        class StubClient:
            def __init__(self):
                self.requests = []

            def json(self, method, path, **kwargs):
                self.requests.append((method, path, kwargs.get("json")))
                if (method, path) == ("GET", "/metadata"):
                    return {"model_id": "pv-capacity-model", "links": {}}
                if (method, path) == ("POST", "/runs"):
                    return {"status": "succeeded", "output_ids": ["capacity-output"]}
                if (method, path) == ("GET", "/outputs/capacity-output"):
                    return {"output_id": "capacity-output", "sha256": "artifact-sha"}
                raise AssertionError(f"Unexpected request: {method} {path}")

        client = StubClient()
        metadata, output = _resolve_pv_capacity_output(client, wait_seconds=0)

        self.assertEqual(metadata["model_id"], "pv-capacity-model")
        self.assertEqual(output["sha256"], "artifact-sha")
        self.assertIn(
            ("POST", "/runs", {"spatial_selection": {"type": "all"}, "parameters": {}}),
            client.requests,
        )


if __name__ == "__main__":
    unittest.main()
