# Source data

Everything in `policy-tool-frontend/` can be downloaded from the site, and this repository is public. Data with a row
per address does not belong in either. `tests/test_no_address_data.py` checks that.

## Energy data of Alkmaar (`alkmaar-vng`)

The first map of Alkmaar came from the energy data of the Common Data Factory of VNG, for GM0361 with the use of
2023: one row per address, with floor area, energy label, and the average gas and electricity use of the postcode. The
files were removed from this repository in December 2026. Their licence was not recorded.

- To get them again: ask VNG (Common Data Factory) for the export "energiedata" of the municipality GM0361. A newer
  export can differ; compare the checksums below.
- `scripts/region-data/set_alkmaar_values.py` reads that CSV to fill the postcode map.
- `alkmaar-vng/scripts/` made the first version of the map. They are kept for reference and expect the files in
  `alkmaar-vng/data/`, which Git ignores.

| File | SHA-256 |
|---|---|
| `alkmaar_pc6.geojson` | `08e7ab1cf58d0d33174bcc571f54579920a48f4256a472e3c34612d32a4e3325` |
| `energiedata-match-gemeentecode=[GM0361].csv` | `c45fa1af984fb83f70e196422fb8639be8635e8eda96565f052c75469ce66e5e` |
| `pc6_lookup.json` | `1c06ff426da3d820b1232e957e619c011025d73f3f5aef98e85db21312dce1c8` |
| `vng jsons/bedrijventerrein.json` | `074c1e0521d41f033e279871cbaf8a3391d193caa92543db9a622c9ddbd70af1` |
| `vng jsons/cbs_grid.json` | `57793fd09c2dae0b943d6269d98a9f45bca2ed09358b3e11947b7ce3de07c258` |
| `vng jsons/cbs.json` | `84e6f6df63c3b58b5143ba027f9edaf56e94f9e3e2a2204e0e9fdb6dffa3ac6e` |
| `vng jsons/ds.bovag.commondatafactory.nl.json` | `314b2d913872aaa33a73f1ac3a05797111faf57c2bb72bfe454a399fccf9a8eb` |
| `vng jsons/ds.sbicodes.commondatafactory.nl.json` | `350ad5efd156ebb928865c4f2d21d57a8670e632faad36e3798d0c6eca8da449` |
| `vng jsons/ds.vboenergie.commondatafactory.nl.alkmaar..json` | `444c320d510015c5094f2c1f9314335660ef2d7a7bce6376c9bacc28a63acc35` |
| `vng jsons/ds.vboenergie.commondatafactory.nl.json` | `6761a8c67b0d365a0998a387e641d9f7d0e61f6aa346ae4cf649a1448ea2759a` |
| `vng jsons/epanden.json` | `346eb395b9c7ddb31de7bd108bd6c8b4231d46d3cea994f7c550e821f269c8e3` |
| `vng jsons/pc6.json` | `6035d03d5e4789baac337326242f5700937262bd81aed928e5f42f0c162a55cc` |
| `vng jsons/puntjes.json` | `6329e0244bb5efc5192efbb010ba206b3269bf271fdd7c590c5683c4b13f80d2` |
