"""The frequency crawler must give up on a source that accepts the request but never answers."""

import importlib.util
import socket
import sys
import time
import types
import unittest
from pathlib import Path
from unittest import mock

try:
    import requests
except ImportError:
    requests = None

SOURCE = Path(__file__).resolve().parents[1] / "frequency-data-service" / "src" / "frequency_data_crawler.py"


def load_crawler():
    """Load the crawler with small stand-ins for the base image's data_crawler package."""
    class GenericHTTPSourceAPI:
        def __init__(self, source_parameters, **kwargs):
            self.session = requests.Session()
            self.session.trust_env = False  # no proxy: the test server is on this machine

    names = ("data_crawler", "data_crawler.sources", "data_crawler.sources.abc",
             "data_crawler.sources.abc.http_cache", "data_crawler.access", "data_crawler.access.jsonpath")
    modules = {name: types.ModuleType(name) for name in names}
    for name in names[1:]:
        parent, child = name.rsplit(".", 1)
        setattr(modules[parent], child, modules[name])
    modules["data_crawler.sources.abc.http_cache"].GenericHTTPSourceAPI = GenericHTTPSourceAPI
    spec = importlib.util.spec_from_file_location("frequency_data_crawler_under_test", SOURCE)
    module = importlib.util.module_from_spec(spec)
    with mock.patch.dict(sys.modules, modules):
        spec.loader.exec_module(module)
    return module.FrequencyDataCrawler


@unittest.skipIf(requests is None, "requests is not installed")
class FrequencyTimeoutTest(unittest.TestCase):
    def test_limit_fits_in_one_polling_cycle(self):
        self.assertLessEqual(sum(load_crawler().REQUEST_TIMEOUT_S), 60)

    def test_silent_source_raises_instead_of_hanging(self):
        crawler_class = load_crawler()
        with socket.create_server(("127.0.0.1", 0)) as server:  # accepts, never answers
            crawler = crawler_class({"base_url": f"http://127.0.0.1:{server.getsockname()[1]}"})
            crawler.REQUEST_TIMEOUT_S = (1, 1)
            started = time.monotonic()
            with self.assertRaises(requests.exceptions.Timeout):
                crawler.fetch_data()
            self.assertLess(time.monotonic() - started, 10)


if __name__ == "__main__":
    unittest.main()
