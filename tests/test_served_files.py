"""Everything in policy-tool-frontend can be downloaded, so it may only hold what the page or a container uses."""

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGE = ROOT / "policy-tool-frontend"


def unused_files(page: Path, compose: str) -> list[str]:
    """Files that no page file, and no mount of a container, names by their path in the folder."""
    files = {p.relative_to(page).as_posix() for p in page.rglob("*") if p.is_file()}
    # index.html is what the browser asks for first.
    used, new = set(), {"index.html"} & files
    while new:
        used |= new
        text = "".join((page / name).read_text() for name in new if name.endswith((".html", ".js", ".css")))
        new = {name for name in files - used if re.search(rf"(?<![\w/]){re.escape(name)}(?![\w.-])", text)}
        # The page builds these addresses itself: a folder per region, and in it the neighbourhoods of index.json.
        for folder in re.findall(r"data/profiles/[\w-]+/", text):
            index = folder + "index.json"
            if index in files:
                codes = json.loads((page / index).read_text())
                new |= {index, *(f"{folder}{code}.bin.gz" for code in codes)} & files - used
    mounted = {name for name in files if f"./{page.name}/{name}:" in compose}
    return sorted(files - used - mounted)


class ServedFilesTest(unittest.TestCase):  # noqa: D101
    def test_every_file_is_used(self):
        compose = (ROOT / "docker-compose.yml").read_text()
        self.assertEqual(unused_files(PAGE, compose), [], "move these out of the folder that the site serves")

    def test_an_unused_file_is_found(self):
        import tempfile

        with tempfile.TemporaryDirectory() as folder:
            page = Path(folder) / "page"
            (page / "data").mkdir(parents=True)
            (page / "index.html").write_text('<script src="a.js?v=1"></script>')
            (page / "a.js").write_text("fetch('data/used.json')")
            for name in ("used.json", "mounted.json", "per_address.csv", "used.json.bak"):
                (page / "data" / name).write_text("{}")
            (page / "b.js").write_text("fetch('data/per_address.csv')")  # not on the page itself
            self.assertEqual(
                unused_files(page, "- ./page/data/mounted.json:/data/x.json:ro"),
                ["b.js", "data/per_address.csv", "data/used.json.bak"],
            )


if __name__ == "__main__":
    unittest.main()
