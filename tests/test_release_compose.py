import copy
import unittest

from scripts.check_release_compose import (
    LOOPBACK_PORTS,
    PINNED_MODEL_SERVICES,
    REQUIRED_SERVICES,
    validate_release_compose,
)


PINNED_IMAGE = "ghcr.io/example/model@sha256:" + ("a" * 64)


def valid_release_config() -> dict:
    services = {service: {} for service in REQUIRED_SERVICES}
    for service in PINNED_MODEL_SERVICES:
        services[service]["image"] = PINNED_IMAGE
    services["layer-publisher"]["environment"] = {
        "GRID_EXPECTED_DATA_MODE": "real_source"
    }
    for service, ports in LOOPBACK_PORTS.items():
        services.setdefault(service, {})["ports"] = [
            {"published": port, "target": port, "host_ip": "127.0.0.1"}
            for port in sorted(ports)
        ]
    return {"services": services}


class ReleaseComposeContractTests(unittest.TestCase):
    def test_valid_release_contract_passes(self):
        self.assertEqual(validate_release_compose(valid_release_config()), [])

    def test_fixture_command_fails(self):
        config = valid_release_config()
        config["services"]["grid-init"]["command"] = ["initialize", "--fixture"]
        errors = validate_release_compose(config)
        self.assertTrue(any("fixture marker" in error for error in errors))

    def test_mutable_model_image_fails(self):
        config = valid_release_config()
        config["services"]["pv-api"]["image"] = "ghcr.io/example/model:latest"
        errors = validate_release_compose(config)
        self.assertTrue(any("pv-api" in error for error in errors))

    def _with_route(self, service, router, rule, middlewares, extra=None):
        config = copy.deepcopy(valid_release_config())
        labels = {
            "traefik.enable": "true",
            f"traefik.http.routers.{router}.rule": rule,
            f"traefik.http.routers.{router}.middlewares": middlewares,
            "traefik.http.middlewares.limit.ratelimit.average": "240",
            "traefik.http.middlewares.body.buffering.maxRequestBodyBytes": "1048576",
            "traefik.http.middlewares.tu.ipallowlist.sourcerange": "131.180.0.0/16",
        }
        labels.update(extra or {})
        config["services"][service]["labels"] = labels
        return validate_release_compose(config)

    def test_read_only_rate_limited_model_route_passes(self):
        rule = "PathPrefix(`/models/pv`) && (Method(`GET`) || Method(`HEAD`))"
        self.assertEqual(self._with_route("pv-api", "pv-api", rule, "limit,strip"), [])

    def test_model_route_without_method_fails(self):
        errors = self._with_route("pv-api", "pv-api", "PathPrefix(`/models/pv`)", "limit")
        self.assertTrue(any("GET and HEAD only" in error for error in errors))

    def test_model_route_without_request_limit_fails(self):
        rule = "PathPrefix(`/models/grid`) && (Method(`GET`) || Method(`HEAD`))"
        errors = self._with_route("grid-api", "grid-api", rule, "strip")
        self.assertTrue(any("request limit" in error for error in errors))

    def test_scenario_post_route_passes_with_body_limit(self):
        rule = "Path(`/models/congestion/scenarios/electrification`) && Method(`POST`)"
        errors = self._with_route(
            "congestion-backend", "congestion-scenario", rule, "limit,body,strip"
        )
        self.assertEqual(errors, [])

    def test_scenario_post_route_without_body_limit_fails(self):
        rule = "Path(`/models/congestion/scenarios/electrification`) && Method(`POST`)"
        errors = self._with_route("congestion-backend", "congestion-scenario", rule, "limit")
        self.assertTrue(any("request body" in error for error in errors))

    def test_post_on_other_model_route_fails(self):
        rule = "PathPrefix(`/models/congestion`) && Method(`POST`)"
        errors = self._with_route("congestion-backend", "congestion-api", rule, "limit")
        self.assertTrue(any("GET and HEAD only" in error for error in errors))

    def test_allowlisted_model_route_may_accept_post(self):
        rule = "PathPrefix(`/models/congestion/ogc`)"
        errors = self._with_route("congestion-backend", "congestion-ogc", rule, "tu,limit")
        self.assertEqual(errors, [])

    def test_policy_route_without_allowlist_fails(self):
        errors = self._with_route("policy-tool-backend", "policy-router", "PathPrefix(`/policy-api`)", "limit")
        self.assertTrue(any("IP allowlist" in error for error in errors))

    def test_policy_route_with_allowlist_passes(self):
        errors = self._with_route(
            "policy-tool-backend", "policy-router", "PathPrefix(`/policy-api`)", "tu,limit"
        )
        self.assertEqual(errors, [])

    def _with_geo_routes(self, routers):
        config = copy.deepcopy(valid_release_config())
        labels = {
            "traefik.enable": "true",
            "traefik.http.middlewares.ows-limit.ratelimit.average": "600",
            "traefik.http.middlewares.tu.ipallowlist.sourcerange": "131.180.0.0/16",
        }
        for name, (rule, middlewares) in routers.items():
            labels[f"traefik.http.routers.{name}.rule"] = rule
            labels[f"traefik.http.routers.{name}.middlewares"] = middlewares
        config["services"]["geo"]["labels"] = labels
        return validate_release_compose(config)

    def test_rate_limited_public_geoserver_route_passes(self):
        errors = self._with_geo_routes({
            "geoserver-ows": ("Path(`/geoserver/wfs`)", "ows-limit,anonymous"),
            "geoserver": ("PathPrefix(`/geoserver`)", "tu"),
        })
        self.assertEqual(errors, [])

    def test_public_geoserver_route_without_request_limit_fails(self):
        errors = self._with_geo_routes({"geoserver-ows": ("Path(`/geoserver/wfs`)", "anonymous")})
        self.assertTrue(any("request limit" in error for error in errors))

    def test_public_ogc_api_route_must_only_read(self):
        errors = self._with_geo_routes({
            "geoserver-ogc": ("PathPrefix(`/geoserver/rdp/ogc/features/v1`)", "ows-limit"),
        })
        self.assertTrue(any("GET and HEAD only" in error for error in errors))
        errors = self._with_geo_routes({
            "geoserver-ogc": (
                "PathPrefix(`/geoserver/rdp/ogc/features/v1`) && (Method(`GET`) || Method(`HEAD`))",
                "ows-limit",
            ),
        })
        self.assertEqual(errors, [])

    def test_allowlisted_ogc_api_route_passes(self):
        errors = self._with_geo_routes({"geoserver": ("PathPrefix(`/geoserver`)", "tu")})
        self.assertEqual(errors, [])

    def test_public_diagnostic_port_fails(self):
        config = copy.deepcopy(valid_release_config())
        config["services"]["timescale"]["ports"][0].pop("host_ip")
        errors = validate_release_compose(config)
        self.assertTrue(any("port 5432" in error for error in errors))


if __name__ == "__main__":
    unittest.main()
