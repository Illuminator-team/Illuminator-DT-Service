# Source data that the page does not use

Everything in `policy-tool-frontend/` can be downloaded from the site. Files that only a script or a test needs
belong here, because no container serves this folder.

`alkmaar-vng/data/` is the energy data of Alkmaar (GM0361, 2023) from the Common Data Factory of VNG. The large CSV has
one row per address. Its licence is not recorded.

- `scripts/region-data/set_alkmaar_values.py` reads the CSV to fill the postcode map of Alkmaar.
- `alkmaar-vng/scripts/` made the first version of that map. They are kept for reference.
